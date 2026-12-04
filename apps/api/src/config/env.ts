import { z } from 'zod';

// Only what the app uses today. Each task adds its own variables.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  // From @BotFather. Without it Telegram login answers 503 (docs/02 §5).
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  // Local test login without Telegram (P5). Only honoured when NODE_ENV=development.
  AUTH_DEV_LOGIN_ENABLED: z.stringbool().default(false),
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

/** The dev login route exists only in development and only when switched on. */
export function devLoginEnabled(env: Env): boolean {
  return env.NODE_ENV === 'development' && env.AUTH_DEV_LOGIN_ENABLED;
}
