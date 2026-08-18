# Object Storage & MySQL Reconciler

Audits S3-compatible Object Storage usage and reconciles stored objects against file
references kept in MySQL. Built with [Bun](https://bun.sh), TypeScript, and
[Elysia](https://elysiajs.com). Runs locally, read-only against both systems.

Supports any S3-compatible provider: AWS S3, DigitalOcean Spaces, Wasabi, MinIO, etc.

## Stack

- **Runtime:** Bun
- **Framework:** Elysia (+ `@elysiajs/cors`)
- **Object Storage:** `@aws-sdk/client-s3` (S3-compatible API)
- **Database:** MySQL via `mysql2` (raw, read-only queries — no ORM/migrations)
- **Report:** `exceljs` (`.xlsx`)

## Getting started

1. Install dependencies:
   ```bash
   bun install
   ```
2. Copy `.env.example` to `.env` and fill in your Object Storage credential and MySQL
   connection details.
3. Start the dev server:
   ```bash
   bun run dev
   ```
   The API listens on `http://localhost:3000` by default (`PORT` in `.env`).

## Project structure

```
src/
  index.ts              # app entrypoint, wires routes together
  routes/
    storage.ts           # GET /storage/buckets, /storage/summary, /storage/:bucket/objects
    reconciliation.ts     # POST /reconciliation, GET /reports/:filename
  services/
    storage.service.ts    # list buckets/objects, paginate, summarize usage
    mysql.service.ts      # stream file-reference values out of MySQL tables/columns
    reconciliation.service.ts  # Set-based matching -> matched / missing / orphan
    excel.service.ts      # build storage-report.xlsx / reconciliation-report.xlsx
  providers/
    s3.provider.ts        # S3Client, configured for any S3-compatible endpoint
  config/
    env.ts                # env var loading + validation
  database/
    mysql.ts               # mysql2 connection pool
  types/
    index.ts               # shared types
reports/                   # generated .xlsx reports (gitignored)
```

## Environment configuration

See `.env.example`. Object Storage credentials only need **read/list** permission —
the tool never calls `PutObject`, `DeleteObject`, or writes to the database.

## API

### Object Storage

| Method | Path | Description |
|---|---|---|
| GET | `/storage/buckets` | List buckets accessible to the credential |
| GET | `/storage/summary` | Object count + total size per bucket. Query: `buckets` (comma-separated, default = all), `prefix`, `export=true` to also save `storage-report.xlsx` |
| GET | `/storage/:bucket/objects` | Paginated object listing. Query: `prefix`, `maxKeys`, `continuationToken` |

### Reconciliation

| Method | Path | Description |
|---|---|---|
| POST | `/reconciliation` | Runs Object Storage ↔ MySQL reconciliation, saves `reconciliation-report.xlsx` |
| GET | `/reports/:filename` | Download a previously generated report |

`POST /reconciliation` body:

```json
{
  "buckets": ["scola-prod"],
  "prefix": "images/",
  "mappings": [
    { "table": "students", "column": "photo" },
    { "table": "documents", "column": "file_url", "idColumn": "id" }
  ]
}
```

- `buckets` — optional, defaults to every bucket the credential can list.
- `prefix` — optional, restricts the Object Storage scan.
- `mappings` — one or more `{ table, column }` pairs to read file paths/keys from.
  Table/column names are validated against a strict identifier pattern before use.

Response:

```json
{
  "status": true,
  "data": {
    "summary": {
      "matchedCount": 1200,
      "missingCount": 3,
      "orphanCount": 47,
      "databaseFileCount": 1203,
      "storageObjectCount": 1247
    },
    "reportFile": "reconciliation-report-1755000000000.xlsx"
  }
}
```

Fetch the file via `GET /reports/reconciliation-report-1755000000000.xlsx`.

## Reconciliation statuses

- **Matched** — object exists in storage and is referenced in the database.
- **Missing** — database references the file, but it's not in storage (deleted, moved,
  or stale path).
- **Orphan** — object exists in storage but has no database reference. Useful for
  finding unused files as a cleanup/cost candidate. Nothing is deleted automatically.

## Performance notes

- Bucket listings are paginated (`ContinuationToken`) and streamed rather than buffered.
- MySQL file references are streamed row-by-row (`mysql2` query streaming), not loaded
  with `SELECT *` into memory.
- Bucket summaries scan multiple buckets concurrently (bounded worker pool).
- Reconciliation matching uses `Set`/`Map` lookups (O(1) average) instead of nested loops.

## Read-only by design

This tool is for **audit only**. It never deletes, modifies, or uploads objects, and
never writes to the database. Use a credential scoped to `ListBucket`/`GetObject`
permissions only.
