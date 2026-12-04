import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  /** Browser origin(s) allowed by CORS, comma separated. */
  WEB_ORIGIN: z.string().default('http://localhost:3001'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  AUTH_MAX_ACTIVE_SESSIONS: z.coerce.number().int().min(1).default(3),
  /** Secure cookies need HTTPS; defaults to true in production. */
  COOKIE_SECURE: bool.optional(),

  /** Token from @BotFather. Telegram login is disabled until it is set. */
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  /** Reject Telegram login payloads older than this. */
  TELEGRAM_AUTH_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86_400),

  /** Enables POST /api/auth/dev-login. Never honoured in production. */
  AUTH_DEV_LOGIN_ENABLED: bool.default(false),
});

export type Env = z.infer<typeof envSchema> & { COOKIE_SECURE: boolean };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  return {
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    AUTH_DEV_LOGIN_ENABLED: env.AUTH_DEV_LOGIN_ENABLED && env.NODE_ENV !== 'production',
  };
}

export const ENV = Symbol('ENV');
