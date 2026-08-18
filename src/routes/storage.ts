import { Elysia, t } from "elysia";
import { bucketsLabel, buildReportFileName, generateStorageReport } from "../services/excel.service";
import { listS3Providers } from "../providers/s3.provider";
import {
  getStorageSummary,
  isRegionMismatchError,
  listBuckets,
  listObjectsPage,
} from "../services/storage.service";

export const storageRoutes = new Elysia({ prefix: "/storage" })
  .get("/providers", () => {
    return { status: true, data: { providers: listS3Providers() } };
  })
  .get(
    "/buckets",
    async ({ query }) => {
      const buckets = await listBuckets(query.provider);
      return { status: true, data: { buckets, count: buckets.length } };
    },
    {
      query: t.Object({
        provider: t.Optional(t.String()),
      }),
    },
  )
  .get(
    "/summary",
    async ({ query }) => {
      const buckets = query.buckets ? query.buckets.split(",").map((b) => b.trim()) : undefined;
      const summary = await getStorageSummary({
        buckets,
        prefix: query.prefix,
        provider: query.provider,
      });

      let reportFile: string | undefined;
      if (query.export === "true") {
        reportFile = await generateStorageReport(
          summary,
          buildReportFileName(["storage", bucketsLabel(buckets)]),
        );
      }

      return { status: true, data: { ...summary, reportFile } };
    },
    {
      query: t.Object({
        buckets: t.Optional(t.String()),
        prefix: t.Optional(t.String()),
        export: t.Optional(t.String()),
        provider: t.Optional(t.String()),
      }),
    },
  )
  .get(
    "/summary/stream",
    ({ query }) => {
      const buckets = query.buckets ? query.buckets.split(",").map((b) => b.trim()) : undefined;
      const encoder = new TextEncoder();
      const shouldExport = query.export === "true";
      const reportFile = shouldExport
        ? buildReportFileName(["storage", bucketsLabel(buckets)])
        : undefined;

      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: string, data: unknown) => {
            try {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            } catch {
              // client disconnected; the scan keeps running so the incrementally-saved
              // report is still complete for whoever downloads it later, but there's no
              // one left to stream events to.
            }
          };

          // Keeps the connection visibly alive on both ends. Without this, a scan can go
          // silent for a long stretch while a single bucket is being paginated, which looks
          // identical to a dead connection to the client — and on a flaky network, the
          // connection genuinely can die silently with no error on either side. A steady
          // heartbeat lets the client detect that case and fail fast instead of hanging forever.
          const heartbeat = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(`: heartbeat\n\n`));
            } catch {
              clearInterval(heartbeat);
            }
          }, 15000);

          // Buckets already completed, in completion order. Rewritten to `reportFile` after
          // each one finishes, so the report is already usable if the scan is interrupted or
          // a later bucket errors out (e.g. wrong region endpoint).
          const completedBuckets: Awaited<ReturnType<typeof getStorageSummary>>["buckets"] = [];
          let writeQueue: Promise<unknown> = Promise.resolve();
          let summaryFinal: Awaited<ReturnType<typeof getStorageSummary>>;

          try {
            summaryFinal = await getStorageSummary({
              buckets,
              prefix: query.prefix,
              provider: query.provider,
              onBucketDone: (progress) => {
                const isRegionMismatch =
                  !!progress.bucket.error && isRegionMismatchError(progress.bucket.error);
                if (!isRegionMismatch) {
                  completedBuckets.push(progress.bucket);
                }

                if (shouldExport) {
                  const partialSummary = {
                    buckets: completedBuckets,
                    bucketCount: completedBuckets.length,
                    objectCount: completedBuckets.reduce((sum, b) => sum + b.objectCount, 0),
                    totalSize: completedBuckets.reduce((sum, b) => sum + b.totalSize, 0),
                  };
                  writeQueue = writeQueue.then(() =>
                    generateStorageReport(partialSummary, reportFile),
                  );
                }

                send("progress", {
                  completed: progress.completed,
                  total: progress.total,
                  percent: Math.round((progress.completed / progress.total) * 100),
                  bucket: progress.bucket.bucket,
                  objectCount: progress.bucket.objectCount,
                  totalSize: progress.bucket.totalSize,
                  error: progress.bucket.error,
                  reportFile,
                });

                return writeQueue;
              },
            });

            await writeQueue;
            send("done", { ...summaryFinal, reportFile });
          } catch (error) {
            send("error", { message: error instanceof Error ? error.message : String(error) });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    },
    {
      query: t.Object({
        buckets: t.Optional(t.String()),
        prefix: t.Optional(t.String()),
        export: t.Optional(t.String()),
        provider: t.Optional(t.String()),
      }),
    },
  )
  .get(
    "/:bucket/objects",
    async ({ params, query }) => {
      const page = await listObjectsPage(params.bucket, {
        prefix: query.prefix,
        maxKeys: query.maxKeys ? Number(query.maxKeys) : undefined,
        continuationToken: query.continuationToken,
        provider: query.provider,
      });
      return { status: true, data: page };
    },
    {
      params: t.Object({ bucket: t.String() }),
      query: t.Object({
        prefix: t.Optional(t.String()),
        maxKeys: t.Optional(t.String()),
        continuationToken: t.Optional(t.String()),
        provider: t.Optional(t.String()),
      }),
    },
  );
