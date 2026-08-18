import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { env } from "../config/env";
import { buildObjectUrl } from "../providers/s3.provider";
import type { ReconciliationResult, StorageSummary } from "../types";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(2)} ${units[exponent]}`;
}

function styleHeaderRow(sheet: ExcelJS.Worksheet): void {
  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.commit();
}

function todayDateStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** One bucket -> its name; several -> joined; none/"all buckets" -> "all-buckets". */
export function bucketsLabel(buckets?: string[]): string {
  if (!buckets || buckets.length === 0) return "all-buckets";
  if (buckets.length <= 3) return buckets.join("+");
  return `${buckets.length}-buckets`;
}

/** Builds a `part-part-...-YYYY-MM-DD.xlsx` filename, skipping empty parts. */
export function buildReportFileName(parts: Array<string | undefined>): string {
  const segments = parts
    .filter((p): p is string => !!p && p.length > 0)
    .map((p) => p.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean);
  segments.push(todayDateStamp());
  return `${segments.join("-")}.xlsx`;
}

/**
 * Writes to a temp file and renames it into place, so a concurrent read (e.g. downloading a
 * partial report mid-scan) always sees either the previous or the fully-written new version,
 * never a torn/corrupt file from an in-progress write.
 */
async function saveWorkbook(workbook: ExcelJS.Workbook, fileName: string): Promise<string> {
  await mkdir(env.reportsDir, { recursive: true });
  const filePath = path.join(env.reportsDir, fileName);
  const tmpPath = path.join(env.reportsDir, `.${fileName}.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  await workbook.xlsx.writeFile(tmpPath);
  await rename(tmpPath, filePath);
  return fileName;
}

/**
 * `fileName`, when passed, overwrites that exact file instead of generating a new one —
 * used to write partial progress to a stable path during a long-running scan.
 */
export async function generateStorageReport(
  summary: StorageSummary,
  fileName = buildReportFileName(["storage"]),
): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Storage Summary");

  sheet.columns = [
    { header: "Bucket", key: "bucket", width: 30 },
    { header: "Object Count", key: "objectCount", width: 16, style: { numFmt: "#,##0" } },
    { header: "Total Size (Bytes)", key: "totalSizeBytes", width: 20, style: { numFmt: "#,##0" } },
    { header: "Total Size", key: "totalSize", width: 16 },
    { header: "Error", key: "error", width: 40 },
  ];

  for (const bucket of summary.buckets) {
    const row = sheet.addRow({
      bucket: bucket.bucket,
      objectCount: bucket.objectCount,
      totalSizeBytes: bucket.totalSize,
      totalSize: formatBytes(bucket.totalSize),
      error: bucket.error ?? "",
    });
    if (bucket.error) {
      row.getCell("error").font = { color: { argb: "FFCC0000" } };
    }
  }

  sheet.addRow({});
  sheet.addRow({
    bucket: "TOTAL",
    objectCount: summary.objectCount,
    totalSizeBytes: summary.totalSize,
    totalSize: formatBytes(summary.totalSize),
  }).font = { bold: true };

  styleHeaderRow(sheet);

  return saveWorkbook(workbook, fileName);
}

export async function generateReconciliationReport(
  result: ReconciliationResult,
  fileName = buildReportFileName(["reconciliation"]),
  provider?: string,
): Promise<string> {
  const workbook = new ExcelJS.Workbook();

  const matchedSheet = workbook.addWorksheet("Matched");
  matchedSheet.columns = [
    { header: "Path", key: "path", width: 60 },
    { header: "Bucket", key: "bucket", width: 20 },
    { header: "Size (Bytes)", key: "size", width: 14, style: { numFmt: "#,##0" } },
    { header: "Last Modified", key: "lastModified", width: 22 },
    { header: "Table", key: "table", width: 16 },
    { header: "Column", key: "column", width: 16 },
    { header: "Row ID", key: "id", width: 12 },
  ];
  for (const file of result.matched) {
    const url = buildObjectUrl(provider, file.bucket, file.path);
    matchedSheet.addRow({
      path: { text: url, hyperlink: url },
      bucket: file.bucket,
      size: file.size,
      lastModified: file.lastModified,
      table: file.table,
      column: file.column,
      id: file.id,
    });
  }
  styleHeaderRow(matchedSheet);

  const missingSheet = workbook.addWorksheet("Missing");
  missingSheet.columns = [
    { header: "Path", key: "path", width: 50 },
    { header: "Table", key: "table", width: 16 },
    { header: "Column", key: "column", width: 16 },
    { header: "Row ID", key: "id", width: 12 },
  ];
  for (const file of result.missing) {
    missingSheet.addRow(file);
  }
  styleHeaderRow(missingSheet);

  const orphanSheet = workbook.addWorksheet("Orphan");
  orphanSheet.columns = [
    { header: "Path", key: "path", width: 60 },
    { header: "Bucket", key: "bucket", width: 20 },
    { header: "Size (Bytes)", key: "size", width: 14, style: { numFmt: "#,##0" } },
    { header: "Last Modified", key: "lastModified", width: 22 },
  ];
  for (const file of result.orphan) {
    const url = buildObjectUrl(provider, file.bucket, file.path);
    orphanSheet.addRow({ ...file, path: { text: url, hyperlink: url } });
  }
  styleHeaderRow(orphanSheet);

  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [
    { header: "Metric", key: "metric", width: 30 },
    { header: "Value", key: "value", width: 16 },
  ];
  summarySheet.addRows([
    { metric: "Matched", value: result.summary.matchedCount },
    { metric: "Missing", value: result.summary.missingCount },
    { metric: "Orphan", value: result.summary.orphanCount },
    { metric: "Database File References", value: result.summary.databaseFileCount },
    { metric: "Object Storage Objects", value: result.summary.storageObjectCount },
  ]);
  styleHeaderRow(summarySheet);

  return saveWorkbook(workbook, fileName);
}
