export interface S3ProviderConfig {
  key: string;
  label: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
}

const PROVIDER_DEFS = [
  { key: "aws", prefix: "S3_AWS", label: "AWS S3" },
  { key: "wasabi", prefix: "S3_WASABI", label: "Wasabi" },
  { key: "do", prefix: "S3_DO", label: "DigitalOcean Spaces" },
] as const;

function readS3Provider(key: string, prefix: string, label: string): S3ProviderConfig | null {
  const accessKeyId = process.env[`${prefix}_ACCESS_KEY`];
  const secretAccessKey = process.env[`${prefix}_SECRET_KEY`];
  if (!accessKeyId || !secretAccessKey) return null;

  const endpoint = process.env[`${prefix}_ENDPOINT`] || undefined;
  return {
    key,
    label,
    accessKeyId,
    secretAccessKey,
    region: process.env[`${prefix}_REGION`] || "us-east-1",
    endpoint,
    forcePathStyle: process.env[`${prefix}_FORCE_PATH_STYLE`]
      ? process.env[`${prefix}_FORCE_PATH_STYLE`] === "true"
      : Boolean(endpoint),
  };
}

// Every provider with both an access key and secret key set in .env shows up here — configure
// as many as you use (S3, Wasabi, DO, ...) and switch between them per-request instead of
// editing .env each time. See .env.example for the S3_<PROVIDER>_* variable names.
const s3Providers: Record<string, S3ProviderConfig> = {};
for (const { key, prefix, label } of PROVIDER_DEFS) {
  const config = readS3Provider(key, prefix, label);
  if (config) s3Providers[key] = config;
}

const defaultS3ProviderKey =
  process.env.S3_DEFAULT_PROVIDER && s3Providers[process.env.S3_DEFAULT_PROVIDER]
    ? process.env.S3_DEFAULT_PROVIDER
    : Object.keys(s3Providers)[0];

export const env = {
  port: Number(process.env.PORT ?? 3000),

  s3: {
    providers: s3Providers,
    defaultProviderKey: defaultS3ProviderKey,
  },

  db: {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    // Optional: reconciliation can target a database picked per-request instead
    // (see /reconciliation/auto/stream), so there's no single fixed schema required.
    database: process.env.DB_DATABASE || undefined,
  },

  reportsDir: process.env.REPORTS_DIR || "reports",
};
