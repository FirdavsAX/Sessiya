import { z } from 'zod';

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
  // The site's address (e.g. https://sessiya.uz). After a login is confirmed,
  // the bot shows a "Saytga qaytish" button that opens it. Optional.
  WEB_URL: z.url().optional(),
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

/** The dev login route exists only in development and only when switched on. */
export function devLoginEnabled(env: Env): boolean {
  return env.NODE_ENV === 'development' && env.AUTH_DEV_LOGIN_ENABLED;
}
