export interface StorageObject {
  bucket: string;
  key: string;
  size: number;
  lastModified?: Date;
  etag?: string;
}

export interface BucketSummary {
  bucket: string;
  objectCount: number;
  totalSize: number;
  /** Set when this bucket couldn't be scanned (e.g. wrong region endpoint) — other buckets still complete. */
  error?: string;
}

export interface StorageSummary {
  buckets: BucketSummary[];
  bucketCount: number;
  objectCount: number;
  totalSize: number;
}

export interface ListObjectsPage {
  objects: StorageObject[];
  isTruncated: boolean;
  nextContinuationToken?: string;
}

/** One MySQL table/column pair holding file keys/paths to reconcile against Object Storage. */
export interface TableColumnMapping {
  table: string;
  column: string;
  /** Optional identifier column included in the report to help trace a row back to the database (defaults to "id"). */
  idColumn?: string;
}

export interface ReconciliationRequest {
  /** Buckets to scan. Defaults to every bucket the credential can list. */
  buckets?: string[];
  /** Only consider objects under this prefix. */
  prefix?: string;
  mappings: TableColumnMapping[];
  /** Database schema the mappings' tables live in. Falls back to DB_DATABASE from env if unset. */
  database?: string;
  /** Object Storage provider key (see GET /storage/providers). Falls back to the configured default. */
  provider?: string;
}

export interface ReconciliationProgress {
  phase: "database" | "storage";
  completed: number;
  total: number;
  /** table.column for the "database" phase, bucket name for the "storage" phase. */
  label: string;
  /** Set when this bucket/mapping failed and was skipped — the run continues regardless. */
  error?: string;
}

export interface DbFileReference {
  table: string;
  column: string;
  id: string | number | null;
  value: string;
}

export interface MatchedFile {
  path: string;
  bucket: string;
  size: number;
  lastModified?: Date;
  table: string;
  column: string;
  id: string | number | null;
}

export interface MissingFile {
  path: string;
  table: string;
  column: string;
  id: string | number | null;
}

export interface OrphanFile {
  path: string;
  bucket: string;
  size: number;
  lastModified?: Date;
}

export interface ReconciliationResult {
  matched: MatchedFile[];
  missing: MissingFile[];
  orphan: OrphanFile[];
  summary: {
    matchedCount: number;
    missingCount: number;
    orphanCount: number;
    databaseFileCount: number;
    storageObjectCount: number;
  };
}
