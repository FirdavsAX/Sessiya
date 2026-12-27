import { z } from 'zod';

const SEMVER = /^\d+\.\d+\.\d+$/;

// Only what the app uses today. Each task adds its own variables.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  // Telegram bot login (D62). Without all three, login answers 503.
  // Token and username from @BotFather; the webhook secret is any random
  // string (A-Z, a-z, 0-9, _ and -) that Telegram sends back on every update.
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  TELEGRAM_BOT_USERNAME: z.string().regex(/^[A-Za-z0-9_]{5,32}$/).optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/).optional(),
  // Set by Render. When present, the API registers its Telegram webhook at startup.
  RENDER_EXTERNAL_URL: z.url().optional(),
  // The site's address (e.g. https://asosan.uz). After a login is confirmed,
  // the bot shows a "Saytga qaytish" button that opens it, and the bot opens
  // it as a Mini App (D137, https only). Optional.
  WEB_URL: z.url().optional(),
  // Other addresses the same site is served on, comma-separated (e.g. the old
  // *.vercel.app address while moving to asosan.uz). Only the Duel Socket.IO
  // origin check uses them; the bot's button keeps opening WEB_URL. Optional.
  WEB_EXTRA_ORIGINS: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
  // Local test login without Telegram (P5). Only honoured when NODE_ENV=development.
  AUTH_DEV_LOGIN_ENABLED: z.stringbool().default(false),
  // Sessiya Savolchi desktop app version notice (D126). All optional.
  SAVOLCHI_LATEST_VERSION: z.string().regex(SEMVER).optional(),
  SAVOLCHI_MIN_VERSION: z.string().regex(SEMVER).optional(),
  SAVOLCHI_DOWNLOAD_URL: z.url().optional(),
  SAVOLCHI_SHA256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  SAVOLCHI_RELEASED_AT: z.iso.datetime({ offset: true }).optional(),
  // Savolchi setup codes (D127): secret key for the code hashes (32+ random
  // characters, e.g. `openssl rand -base64 32`). Without it in production the
  // desktop code routes answer 503. Never logged.
  SAVOLCHI_CODE_PEPPER: z.string().min(32).optional(),
  SAVOLCHI_CODE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  // Assessment participant identity codes (D132): secret key for their hashes
  // (32+ random characters). Without it in production, making or renewing an
  // assessment's codes answers 503. Never logged.
  ASSESSMENT_CODE_PEPPER: z.string().min(32).optional(),
  // Question images in Cloudflare R2 (D140). Without all four, uploads answer
  // 503. Endpoint: https://<account id>.r2.cloudflarestorage.com. Keys never logged.
  R2_ENDPOINT: z.url().optional(),
  R2_BUCKET: z.string().regex(/^[a-z0-9-]{3,63}$/).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');

export interface TelegramConfig {
  botToken: string;
  botUsername: string;
  webhookSecret: string;
}

/** Telegram login settings, or null when any of them is missing. */
export function telegramConfig(env: Env): TelegramConfig | null {
  const { TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_BOT_USERNAME: botUsername, TELEGRAM_WEBHOOK_SECRET: webhookSecret } = env;
  return botToken && botUsername && webhookSecret ? { botToken, botUsername, webhookSecret } : null;
}

export interface R2Config {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Image storage settings, or null when any of them is missing. */
export function r2Config(env: Env): R2Config | null {
  const { R2_ENDPOINT, R2_BUCKET: bucket, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!R2_ENDPOINT || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint: new URL(R2_ENDPOINT).origin, bucket, accessKeyId, secretAccessKey };
}

/**
 * Origins allowed to open the Duel Socket.IO connection: WEB_URL and
 * WEB_EXTRA_ORIGINS; in development without them, the local web ports.
 */
export function webOrigins(env: Env): string[] {
  const urls = [...(env.WEB_URL ? [env.WEB_URL] : []), ...env.WEB_EXTRA_ORIGINS];
  if (urls.length === 0) return env.NODE_ENV === 'development' ? ['http://localhost:3000', 'http://localhost:3001'] : [];
  return [...new Set(urls.map((u) => new URL(u).origin))];
}

/** The dev login route exists only in development and only when switched on. */
export function devLoginEnabled(env: Env): boolean {
  return env.NODE_ENV === 'development' && env.AUTH_DEV_LOGIN_ENABLED;
}

export interface SavolchiVersion {
  latestVersion: string;
  minVersion: string;
  downloadUrl: string | null;
  sha256: string | null;
  releasedAt: string | null;
}

/** What the desktop app compares itself with; "0.0.0" and nulls when not set. */
export function savolchiVersion(env: Env): SavolchiVersion {
  return {
    latestVersion: env.SAVOLCHI_LATEST_VERSION ?? '0.0.0',
    minVersion: env.SAVOLCHI_MIN_VERSION ?? '0.0.0',
    downloadUrl: env.SAVOLCHI_DOWNLOAD_URL ?? null,
    sha256: env.SAVOLCHI_SHA256?.toLowerCase() ?? null,
    releasedAt: env.SAVOLCHI_RELEASED_AT ?? null,
  };
}

/** Only for development and tests: a fixed key, so local codes work without setup. */
const DEV_CODE_PEPPER = 'dev-only-savolchi-code-pepper-not-secret';

/** The key for setup-code hashes (D127), or null in production when it is not set. */
export function savolchiCodePepper(env: Env): string | null {
  return env.SAVOLCHI_CODE_PEPPER ?? (env.NODE_ENV === 'production' ? null : DEV_CODE_PEPPER);
}
