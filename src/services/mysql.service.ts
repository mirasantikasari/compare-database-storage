import mysql from "mysql2/promise";
import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../database/mysql";
import type { DbFileReference, TableColumnMapping } from "../types";

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const BATCH_SIZE = 5000;

function assertValidIdentifier(name: string, label: string): void {
  if (!IDENTIFIER_PATTERN.test(name)) {
    throw new Error(`Invalid ${label} name: "${name}"`);
  }
}

interface FileReferenceRow extends RowDataPacket {
  id: string | number | null;
  value: string;
}

/**
 * Reads non-empty values from a table/column in id-ordered batches (keyset pagination)
 * instead of one big SELECT, so tables with millions of rows stay memory-safe.
 */
export async function* fetchFileReferences(
  mapping: TableColumnMapping,
  database?: string,
): AsyncGenerator<DbFileReference> {
  const idColumn = mapping.idColumn ?? "id";
  assertValidIdentifier(mapping.table, "table");
  assertValidIdentifier(mapping.column, "column");
  assertValidIdentifier(idColumn, "id column");
  if (database) assertValidIdentifier(database, "database");

  const table = database
    ? `${mysql.escapeId(database)}.${mysql.escapeId(mapping.table)}`
    : mysql.escapeId(mapping.table);
  const column = mysql.escapeId(mapping.column);
  const id = mysql.escapeId(idColumn);

  let lastId: string | number | null = null;
  let hasMore = true;

  while (hasMore) {
    const cursorClause: string = lastId !== null ? `AND ${id} > ?` : "";
    const sql: string = `
      SELECT ${id} AS id, ${column} AS value
      FROM ${table}
      WHERE ${column} IS NOT NULL AND ${column} <> ''
        ${cursorClause}
      ORDER BY ${id} ASC
      LIMIT ${BATCH_SIZE}
    `;
    const params: Array<string | number> = lastId !== null ? [lastId] : [];
    const [rows]: [FileReferenceRow[], unknown] = await pool.query<FileReferenceRow[]>(sql, params);

    for (const row of rows) {
      yield { table: mapping.table, column: mapping.column, id: row.id, value: row.value };
      lastId = row.id;
    }

    hasMore = rows.length === BATCH_SIZE;
  }
}

const STRING_DATA_TYPES = new Set([
  "varchar",
  "char",
  "text",
  "tinytext",
  "mediumtext",
  "longtext",
]);

// Column names that plausibly hold a stored asset (image/attachment/document/...).
const ASSET_COLUMN_PATTERN =
  /(image|photo|avatar|attachment|logo|banner|cover|picture|thumbnail|document|foto|gambar|lampiran|dokumen|file)/i;
// "url"/"path" alone are too generic (nav links, API endpoints, external CDN refs) — only
// trust them when the table itself is clearly a file/attachment/media table.
const GENERIC_PATH_COLUMN_PATTERN = /^(url|path)$/i;
const ASSET_TABLE_HINT_PATTERN = /(file|document|attachment|media|asset)/i;
// Metadata columns that happen to contain an asset keyword but aren't themselves a path
// (sizes, extensions, flags, timestamps, foreign keys into a separate files table, ...).
const EXCLUDE_COLUMN_PATTERN =
  /(size|extension|limit|style|count|status|width|height|duration|mime|position|alignment|logout|^type$|_type$|_by$|_at$|^uploaded$|^total_|^max_|^show_|^print_|^id_|_id$)/i;
const EXCLUDE_TABLE_PATTERN = /menu/i;

interface ColumnInfoRow extends RowDataPacket {
  tableName: string;
  columnName: string;
  dataType: string;
}

interface PrimaryKeyRow extends RowDataPacket {
  tableName: string;
  columnName: string;
}

/**
 * Introspects a database's `information_schema` for columns that look like they store an
 * Object Storage key/path, using column name + type heuristics (see patterns above). This is
 * best-effort: a false positive just shows up as noise in the reconciliation report (extra
 * "missing" rows for values that were never real object keys), and a false negative just means
 * reduced coverage — neither corrupts the result, so a wide net is an acceptable trade-off for
 * not having to hand-configure every table/column on every database.
 */
export async function discoverFileColumns(database: string): Promise<TableColumnMapping[]> {
  assertValidIdentifier(database, "database");

  const [columns] = await pool.query<ColumnInfoRow[]>(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, DATA_TYPE AS dataType
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ?
     ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    [database],
  );

  const [primaryKeys] = await pool.query<PrimaryKeyRow[]>(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY'
     ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    [database],
  );
  const primaryKeyByTable = new Map<string, string>();
  for (const row of primaryKeys) {
    if (!primaryKeyByTable.has(row.tableName)) {
      primaryKeyByTable.set(row.tableName, row.columnName);
    }
  }

  const mappings: TableColumnMapping[] = [];
  for (const col of columns) {
    if (!STRING_DATA_TYPES.has(col.dataType.toLowerCase())) continue;
    if (EXCLUDE_TABLE_PATTERN.test(col.tableName)) continue;
    if (EXCLUDE_COLUMN_PATTERN.test(col.columnName)) continue;

    const isAssetColumn = ASSET_COLUMN_PATTERN.test(col.columnName);
    const isGenericPathInAssetTable =
      GENERIC_PATH_COLUMN_PATTERN.test(col.columnName) &&
      ASSET_TABLE_HINT_PATTERN.test(col.tableName);

    if (isAssetColumn || isGenericPathInAssetTable) {
      mappings.push({
        table: col.tableName,
        column: col.columnName,
        idColumn: primaryKeyByTable.get(col.tableName) ?? "id",
      });
    }
  }

  return mappings;
}
