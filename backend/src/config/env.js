import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvLocalPath = path.resolve(__dirname, '../../../.env.local');

dotenv.config({ path: backendEnvPath });
if (process.env.NODE_ENV !== 'test' && fs.existsSync(rootEnvLocalPath)) {
  dotenv.config({ path: rootEnvLocalPath, override: true });
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().default('Arobix Sign MVP'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_UNPOOLED: z.string().optional().default(''),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  QUEUE_PREFIX: z.string().default('arobix'),
  FRONTEND_URL: z.string().url().default('http://localhost:3001'),
  CORS_ORIGINS: z.string().default('http://localhost:3001,http://localhost:3000'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).optional(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  SIGNER_SESSION_SECRET: z.string().min(32, 'SIGNER_SESSION_SECRET must be at least 32 characters'),
  WEBHOOK_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'WEBHOOK_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
  OTP_HMAC_SECRET: z.string().min(32, 'OTP_HMAC_SECRET must be at least 32 characters'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_ROOT: z.string().default('./storage/private'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === 'true')
    .default(true),
  EMAIL_DRIVER: z.enum(['smtp', 'brevo', 'console']).default('console'),
  BREVO_API_KEY: z.string().optional().default(''),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === 'true')
    .default(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('no-reply@arobixsign.local'),
  SMS_DRIVER: z.enum(['sandbox', 'msg91', 'twilio']).default('sandbox'),
  ESIGN_DRIVER: z.enum(['pending_onboarding', 'sandbox', 'protean', 'emudhra']).default('pending_onboarding'),
  BILLING_DRIVER: z.enum(['sandbox', 'razorpay', 'stripe']).default('sandbox'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const isHttpsFrontend = parsed.data.FRONTEND_URL.startsWith('https://');
const cookieSameSite =
  parsed.data.COOKIE_SAMESITE ||
  (parsed.data.NODE_ENV === 'production' && isHttpsFrontend ? 'none' : 'lax');
const cookieSecure = isHttpsFrontend || cookieSameSite === 'none';

export const env = {
  ...parsed.data,
  cookieSameSite,
  cookieSecure,
  corsOriginsList: parsed.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};
