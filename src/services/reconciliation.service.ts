import { isRegionMismatchError, iterateBucketObjects, listBuckets } from "./storage.service";
import { fetchFileReferences } from "./mysql.service";
import type {
  DbFileReference,
  MatchedFile,
  MissingFile,
  OrphanFile,
  ReconciliationProgress,
  ReconciliationRequest,
  ReconciliationResult,
  StorageObject,
} from "../types";

/**
 * DB columns don't always store a raw object key. Common variants seen in practice:
 *  - a leading slash the S3 key never has
 *  - a full URL through a CDN in front of the bucket (path == key, once host is stripped)
 *  - a full URL straight to the provider, with the bucket name as the first path segment
 * Bare filenames with no folder structure at all can't be recovered generically (the app
 * must be reconstructing the real key from other columns) — those are left as-is and will
 * legitimately show up as missing.
 */
function normalizePath(value: string, buckets: string[]): string {
  const trimmed = value.trim();

  if (!/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^\/+/, "");
  }

  try {
    const url = new URL(trimmed);
    let pathname = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    for (const bucket of buckets) {
      if (pathname === bucket || pathname.startsWith(`${bucket}/`)) {
        pathname = pathname.slice(bucket.length).replace(/^\/+/, "");
        break;
      }
    }
    return pathname;
  } catch {
    return trimmed.replace(/^\/+/, "");
  }
}

export async function runReconciliation(
  request: ReconciliationRequest,
  onProgress?: (progress: ReconciliationProgress) => unknown,
): Promise<ReconciliationResult> {
  const buckets = request.buckets ?? (await listBuckets(request.provider));
  const dbFiles = new Map<string, DbFileReference>();
  let databaseFileCount = 0;

  for (let i = 0; i < request.mappings.length; i++) {
    const mapping = request.mappings[i];
    let mappingError: string | undefined;
    try {
      for await (const ref of fetchFileReferences(mapping, request.database)) {
        databaseFileCount += 1;
        const normalized = normalizePath(ref.value, buckets);
        if (!dbFiles.has(normalized)) {
          dbFiles.set(normalized, ref);
        }
      }
    } catch (error) {
      // One bad table/column (missing permission, renamed column, ...) shouldn't throw away
      // everything already read from the other mappings.
      mappingError = error instanceof Error ? error.message : String(error);
    }
    await onProgress?.({
      phase: "database",
      completed: i + 1,
      total: request.mappings.length,
      label: `${mapping.table}.${mapping.column}`,
      error: mappingError,
    });
  }

  const storageObjects = new Map<string, StorageObject>();
  let storageObjectCount = 0;

  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i];
    let bucketError: string | undefined;
    try {
      for await (const object of iterateBucketObjects(bucket, request.prefix, request.provider)) {
        storageObjectCount += 1;
        storageObjects.set(object.key, object);
      }
    } catch (error) {
      // Same story as storage.service.ts's bucket summary scan: a bucket living behind a
      // different region endpoint (or any other per-bucket failure) shouldn't abort a
      // reconciliation run that's already read through hundreds of other buckets/tables.
      const message = error instanceof Error ? error.message : String(error);
      if (!isRegionMismatchError(message)) bucketError = message;
    }
    await onProgress?.({
      phase: "storage",
      completed: i + 1,
      total: buckets.length,
      label: bucket,
      error: bucketError,
    });
  }

  const matched: MatchedFile[] = [];
  const missing: MissingFile[] = [];

  for (const [path, ref] of dbFiles) {
    const object = storageObjects.get(path);
    if (object) {
      matched.push({
        path,
        bucket: object.bucket,
        size: object.size,
        lastModified: object.lastModified,
        table: ref.table,
        column: ref.column,
        id: ref.id,
      });
    } else {
      missing.push({ path, table: ref.table, column: ref.column, id: ref.id });
    }
  }

  const orphan: OrphanFile[] = [];
  for (const [key, object] of storageObjects) {
    if (!dbFiles.has(key)) {
      orphan.push({
        path: key,
        bucket: object.bucket,
        size: object.size,
        lastModified: object.lastModified,
      });
    }
  }

  return {
    matched,
    missing,
    orphan,
    summary: {
      matchedCount: matched.length,
      missingCount: missing.length,
      orphanCount: orphan.length,
      databaseFileCount,
      storageObjectCount,
    },
  };
}
