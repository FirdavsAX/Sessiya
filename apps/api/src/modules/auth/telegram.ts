import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/**
 * Data the Telegram Login Widget sends after the user confirms the login.
 * Unknown fields are kept: they are part of the signed data.
 * https://core.telegram.org/widgets/login#checking-authorization
 */
export const telegramLoginSchema = z
  .object({
    id: z.number().int().positive(),
    first_name: z.string().min(1).max(256),
    last_name: z.string().max(256).optional(),
    username: z.string().max(64).optional(),
    photo_url: z.url().max(1024).optional(),
    auth_date: z.number().int().positive(),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .catchall(z.union([z.string(), z.number()]));

export type TelegramLogin = z.infer<typeof telegramLoginSchema>;

/** Login data older than this is rejected (docs/04 §1). */
export const TELEGRAM_AUTH_MAX_AGE_SECONDS = 24 * 60 * 60;

export type TelegramCheck = 'ok' | 'bad_signature' | 'expired';

/**
 * Checks the widget signature: HMAC-SHA256 of the sorted "key=value" lines,
 * keyed with SHA-256 of the bot token, and the age of `auth_date`.
 */
export function checkTelegramLogin(
  data: TelegramLogin,
  botToken: string,
  now: Date = new Date(),
): TelegramCheck {
  const { hash, ...fields } = data;
  const dataCheckString = Object.keys(fields)
    .filter((key) => fields[key] !== undefined)
    .sort()
    .map((key) => `${key}=${String(fields[key])}`)
    .join('\n');
  const secret = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return 'bad_signature';

  const ageSeconds = Math.floor(now.getTime() / 1000) - data.auth_date;
  if (ageSeconds > TELEGRAM_AUTH_MAX_AGE_SECONDS) return 'expired';
  return 'ok';
}
