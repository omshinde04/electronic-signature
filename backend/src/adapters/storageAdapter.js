import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

const storageRoot = path.resolve(env.LOCAL_STORAGE_ROOT);

/**
 * Validates that a logical storage key is clean and free of traversal sequences.
 */
function normalizeSafeStorageKey(storageKey) {
  if (!storageKey || typeof storageKey !== 'string' || storageKey.includes('\0')) {
    throw new AppError(400, 'Invalid storage key', 'INVALID_STORAGE_KEY');
  }
  const normalized = storageKey.replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (!normalized || segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new AppError(403, 'Storage key escapes private root', 'FORBIDDEN_STORAGE_PATH');
  }
  return normalized;
}

/**
 * Resolves a storage key strictly within LOCAL_STORAGE_ROOT to prevent path traversal.
 */
function resolveSafeLocalPath(storageKey) {
  const normalized = normalizeSafeStorageKey(storageKey);
  const resolved = path.resolve(storageRoot, normalized);
  if (!resolved.startsWith(storageRoot + path.sep)) {
    throw new AppError(403, 'Storage key escapes private root', 'FORBIDDEN_STORAGE_PATH');
  }
  return resolved;
}

class LocalPrivateStorageAdapter {
  async putObject({ key, buffer }) {
    const targetPath = resolveSafeLocalPath(key);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      storageKey: key,
      sizeBytes: buffer.length,
      sha256Hash,
    };
  }

  async getObjectBuffer(key) {
    const targetPath = resolveSafeLocalPath(key);
    try {
      return await fs.readFile(targetPath);
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new AppError(404, 'Stored document file not found', 'FILE_NOT_FOUND');
      }
      throw err;
    }
  }

  async deleteObject(key) {
    const targetPath = resolveSafeLocalPath(key);
    await fs.unlink(targetPath).catch((err) => {
      if (err.code !== 'ENOENT') throw err;
    });
  }
}

/**
 * S3-compatible private object storage adapter (AWS S3, Cloudflare R2, Supabase S3, MinIO).
 */
export class S3PrivateStorageAdapter {
  constructor(config = {}) {
    this.bucket = config.bucket ?? env.S3_BUCKET;
    this.region = config.region ?? env.S3_REGION ?? 'auto';
    this.endpoint = config.endpoint ?? env.S3_ENDPOINT;
    this.accessKeyId = config.accessKeyId ?? env.S3_ACCESS_KEY_ID;
    this.secretAccessKey = config.secretAccessKey ?? env.S3_SECRET_ACCESS_KEY;
    this.forcePathStyle = config.forcePathStyle ?? env.S3_FORCE_PATH_STYLE;
    this.client = config.client || null;
  }

  getClient() {
    if (this.client) return this.client;
    if (!this.bucket || !this.accessKeyId || !this.secretAccessKey) {
      throw new AppError(
        503,
        'S3 storage driver selected but S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are not configured',
        'STORAGE_NOT_CONFIGURED'
      );
    }
    this.client = new S3Client({
      region: this.region || 'auto',
      ...(this.endpoint ? { endpoint: this.endpoint } : {}),
      forcePathStyle: Boolean(this.forcePathStyle),
      credentials: {
        accessKeyId: this.accessKeyId,
        secretAccessKey: this.secretAccessKey,
      },
    });
    return this.client;
  }

  async putObject({ key, buffer, contentType = 'application/pdf' }) {
    const safeKey = normalizeSafeStorageKey(key);
    const client = this.getClient();
    await client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
        Body: buffer,
        ContentType: contentType,
      })
    );
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      storageKey: safeKey,
      sizeBytes: buffer.length,
      sha256Hash,
    };
  }

  async getObjectBuffer(key) {
    const safeKey = normalizeSafeStorageKey(key);
    const client = this.getClient();
    try {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        })
      );
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        throw new AppError(404, 'Stored document file not found', 'FILE_NOT_FOUND');
      }
      throw err;
    }
  }

  async deleteObject(key) {
    const safeKey = normalizeSafeStorageKey(key);
    const client = this.getClient();
    await client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
  }
}

/**
 * Active private object storage adapter resolved from STORAGE_DRIVER.
 */
export const storageAdapter =
  env.STORAGE_DRIVER === 's3' ? new S3PrivateStorageAdapter() : new LocalPrivateStorageAdapter();

/**
 * Creates a short-lived HMAC-signed download token bound to (organizationId, documentId, fileType).
 */
export function createSignedDownloadToken({ organizationId, documentId, fileType, ttlSeconds = 60 }) {
  const payload = {
    orgId: organizationId,
    docId: documentId,
    fileType,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.SIGNER_SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

/**
 * Verifies a short-lived HMAC-signed download token and returns its bound resource claims.
 */
export function verifySignedDownloadToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    throw new AppError(401, 'Invalid download link', 'INVALID_DOWNLOAD_TOKEN');
  }
  const [encodedPayload, providedSig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', env.SIGNER_SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigBufA = Buffer.from(providedSig);
  const sigBufB = Buffer.from(expectedSig);
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    throw new AppError(401, 'Invalid download signature', 'INVALID_DOWNLOAD_TOKEN');
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new AppError(401, 'Malformed download token', 'INVALID_DOWNLOAD_TOKEN');
  }

  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) {
    throw new AppError(401, 'Download link has expired', 'DOWNLOAD_TOKEN_EXPIRED');
  }

  return claims;
}
