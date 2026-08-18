import { existsSync } from "node:fs";
import path from "node:path";
import { Elysia, t } from "elysia";
import { env } from "../config/env";
import {
  bucketsLabel,
  buildReportFileName,
  generateReconciliationReport,
} from "../services/excel.service";
import { discoverFileColumns } from "../services/mysql.service";
import { runReconciliation } from "../services/reconciliation.service";

export const reconciliationRoutes = new Elysia()
  .get(
    "/reconciliation/auto/stream",
    ({ query }) => {
      const buckets = query.buckets ? query.buckets.split(",").map((b) => b.trim()) : undefined;
      const encoder = new TextEncoder();

      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: string, data: unknown) => {
            try {
              controller.enqueue(
                encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
              );
            } catch {
              // client disconnected
            }
          };

          const heartbeat = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(`: heartbeat\n\n`));
            } catch {
              clearInterval(heartbeat);
            }
          }, 15000);

          // Computed upfront (depends only on the request, not the scan's outcome) and sent
          // with every event from here on, so a client that stalls or disconnects mid-scan
          // still knows which filename to poll GET /reports/:filename for — the scan itself
          // keeps running server-side regardless of whether anyone is still listening.
          const reportFile = buildReportFileName([query.database, bucketsLabel(buckets)]);

          try {
            const mappings = await discoverFileColumns(query.database);
            send("discovered", {
              mappingCount: mappings.length,
              mappings: mappings.map((m) => `${m.table}.${m.column}`),
              reportFile,
            });

            if (mappings.length === 0) {
              throw new Error(
                `No candidate file-reference columns found in database "${query.database}"`,
              );
            }

            const result = await runReconciliation(
              {
                buckets,
                prefix: query.prefix,
                mappings,
                database: query.database,
                provider: query.provider,
              },
              (progress) => {
                send("progress", {
                  phase: progress.phase,
                  completed: progress.completed,
                  total: progress.total,
                  percent: Math.round((progress.completed / progress.total) * 100),
                  label: progress.label,
                  error: progress.error,
                  reportFile,
                });
              },
            );

            await generateReconciliationReport(result, reportFile, query.provider);
            send("done", { summary: result.summary, mappings: mappings.length, reportFile });
          } catch (error) {
            send("error", {
              message: error instanceof Error ? error.message : String(error),
              reportFile,
            });
          } finally {
            clearInterval(heartbeat);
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
        database: t.String(),
        buckets: t.Optional(t.String()),
        prefix: t.Optional(t.String()),
        provider: t.Optional(t.String()),
      }),
    },
  )
  .post(
    "/reconciliation",
    async ({ body, set }) => {
      if (body.mappings.length === 0) {
        set.status = 400;
        return { status: false, message: "At least one table/column mapping is required" };
      }

      const result = await runReconciliation(body);
      const reportFile = await generateReconciliationReport(
        result,
        buildReportFileName([body.database, bucketsLabel(body.buckets)]),
        body.provider,
      );

      return { status: true, data: { summary: result.summary, reportFile } };
    },
    {
      body: t.Object({
        buckets: t.Optional(t.Array(t.String())),
        prefix: t.Optional(t.String()),
        mappings: t.Array(
          t.Object({
            table: t.String(),
            column: t.String(),
            idColumn: t.Optional(t.String()),
          }),
        ),
        database: t.Optional(t.String()),
        provider: t.Optional(t.String()),
      }),
    },
  )
  .get(
    "/reports/:filename",
    async ({ params, set }) => {
      const filename = path.basename(params.filename);
      const filePath = path.join(env.reportsDir, filename);

      if (!filename.endsWith(".xlsx") || !existsSync(filePath)) {
        set.status = 404;
        return { status: false, message: "Report not found" };
      }

      const file = Bun.file(filePath);
      set.headers["Content-Type"] =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      set.headers["Content-Disposition"] = `attachment; filename="${filename}"`;
      return file;
    },
    {
      params: t.Object({ filename: t.String() }),
    },
  );
