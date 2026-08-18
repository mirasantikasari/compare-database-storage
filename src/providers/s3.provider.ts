import { S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env";

const clientCache = new Map<string, S3Client>();

export function listS3Providers(): Array<{ key: string; label: string; isDefault: boolean }> {
  return Object.values(env.s3.providers).map((provider) => ({
    key: provider.key,
    label: provider.label,
    isDefault: provider.key === env.s3.defaultProviderKey,
  }));
}

/** Lazily creates (and caches) one S3Client per configured provider, keyed by provider key. */
export function getS3Client(providerKey?: string): S3Client {
  const key = providerKey || env.s3.defaultProviderKey;
  if (!key) {
    throw new Error(
      "No Object Storage provider is configured. Set S3_<PROVIDER>_ACCESS_KEY / _SECRET_KEY in .env (see .env.example).",
    );
  }

  const cached = clientCache.get(key);
  if (cached) return cached;

  const config = env.s3.providers[key];
  if (!config) {
    const available = Object.keys(env.s3.providers).join(", ") || "(none configured)";
    throw new Error(`Unknown storage provider "${key}". Available: ${available}`);
  }

  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  clientCache.set(key, client);
  return client;
}

/** Builds the full public object URL (path-style or virtual-hosted, per the provider's config). */
export function buildObjectUrl(providerKey: string | undefined, bucket: string, key: string): string {
  const resolvedKey = providerKey || env.s3.defaultProviderKey;
  const config = resolvedKey ? env.s3.providers[resolvedKey] : undefined;
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");

  if (!config) return `${bucket}/${encodedKey}`;

  if (config.endpoint) {
    const url = new URL(config.endpoint);
    return config.forcePathStyle
      ? `${url.origin}/${bucket}/${encodedKey}`
      : `${url.protocol}//${bucket}.${url.host}/${encodedKey}`;
  }

  const host = config.region === "us-east-1" ? "s3.amazonaws.com" : `s3.${config.region}.amazonaws.com`;
  return `https://${bucket}.${host}/${encodedKey}`;
}
