import { ListBucketsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getS3Client } from "../providers/s3.provider";
import type { BucketSummary, ListObjectsPage, StorageObject, StorageSummary } from "../types";

const MAX_KEYS_PER_PAGE = 1000;
const BUCKET_SUMMARY_CONCURRENCY = 4;

export async function listBuckets(provider?: string): Promise<string[]> {
  const result = await getS3Client(provider).send(new ListBucketsCommand({}));
  return (result.Buckets ?? []).map((bucket) => bucket.Name!).filter(Boolean);
}

/** One page of objects for a bucket, for API consumers that want to paginate themselves. */
export async function listObjectsPage(
  bucket: string,
  options: {
    prefix?: string;
    maxKeys?: number;
    continuationToken?: string;
    provider?: string;
  } = {},
): Promise<ListObjectsPage> {
  const result = await getS3Client(options.provider).send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: options.prefix,
      MaxKeys: options.maxKeys ?? MAX_KEYS_PER_PAGE,
      ContinuationToken: options.continuationToken,
    }),
  );

  const objects: StorageObject[] = (result.Contents ?? []).map((object) => ({
    bucket,
    key: object.Key!,
    size: object.Size ?? 0,
    lastModified: object.LastModified,
    etag: object.ETag,
  }));

  return {
    objects,
    isTruncated: result.IsTruncated ?? false,
    nextContinuationToken: result.NextContinuationToken,
  };
}

/** Streams every object in a bucket, following pagination, without buffering the full listing in memory. */
export async function* iterateBucketObjects(
  bucket: string,
  prefix?: string,
  provider?: string,
): AsyncGenerator<StorageObject> {
  let continuationToken: string | undefined;

  do {
    const page = await listObjectsPage(bucket, { prefix, continuationToken, provider });
    for (const object of page.objects) {
      yield object;
    }
    continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (continuationToken);
}

export async function getBucketSummary(
  bucket: string,
  prefix?: string,
  provider?: string,
): Promise<BucketSummary> {
  let objectCount = 0;
  let totalSize = 0;

  for await (const object of iterateBucketObjects(bucket, prefix, provider)) {
    objectCount += 1;
    totalSize += object.size;
  }

  return { bucket, objectCount, totalSize };
}

export interface BucketScanProgress {
  completed: number;
  total: number;
  bucket: BucketSummary;
}

/**
 * True when the S3-compatible provider rejected the request because this bucket lives behind
 * a different region-specific endpoint than the one configured (S3 error code
 * `PermanentRedirect`). Common on multi-region accounts where a single credential can list
 * buckets across regions but must query each one through its own endpoint. These buckets are
 * excluded from reports entirely rather than shown as failures — a single-endpoint scan can't
 * do anything about them.
 */
export function isRegionMismatchError(message: string): boolean {
  return /must be addressed using the specified endpoint/i.test(message);
}

export interface GetStorageSummaryOptions {
  buckets?: string[];
  prefix?: string;
  provider?: string;
  onBucketDone?: (progress: BucketScanProgress) => unknown;
}

/**
 * Summarizes every accessible bucket, bounding concurrent bucket scans so listing doesn't
 * overwhelm the provider. A single bucket failing (e.g. it lives behind a different
 * region-specific endpoint) is recorded on that bucket's entry instead of aborting the
 * whole scan, so callers still get results for every other bucket.
 */
export async function getStorageSummary(options: GetStorageSummaryOptions): Promise<StorageSummary> {
  const { prefix, provider, onBucketDone } = options;
  const targetBuckets = options.buckets ?? (await listBuckets(provider));
  const summaries: BucketSummary[] = new Array(targetBuckets.length);
  let completed = 0;

  let cursor = 0;
  async function worker() {
    while (cursor < targetBuckets.length) {
      const index = cursor++;
      const bucket = targetBuckets[index];
      let summary: BucketSummary;
      try {
        summary = await getBucketSummary(bucket, prefix, provider);
      } catch (error) {
        summary = {
          bucket,
          objectCount: 0,
          totalSize: 0,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      summaries[index] = summary;
      completed += 1;
      await onBucketDone?.({ completed, total: targetBuckets.length, bucket: summary });
    }
  }

  const workers = Array.from(
    { length: Math.min(BUCKET_SUMMARY_CONCURRENCY, targetBuckets.length) },
    worker,
  );
  await Promise.all(workers);

  const reportable = summaries.filter((s) => !(s.error && isRegionMismatchError(s.error)));

  return {
    buckets: reportable,
    bucketCount: reportable.length,
    objectCount: reportable.reduce((sum, bucket) => sum + bucket.objectCount, 0),
    totalSize: reportable.reduce((sum, bucket) => sum + bucket.totalSize, 0),
  };
}
