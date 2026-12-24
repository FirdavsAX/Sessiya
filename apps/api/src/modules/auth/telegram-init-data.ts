import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { telegramUserSchema, type TelegramUser } from './telegram-bot.js';

/** `initData` older than this opens no new session: a leaked copy soon stops working (D137). */
export const INIT_DATA_TTL_MS = 10 * 60 * 1000;
/** Clocks may differ a little; anything further in the future is not genuine. */
const CLOCK_SKEW_MS = 60 * 1000;

export type InitData = { user: TelegramUser; fresh: boolean };

/**
 * Verifies the `initData` Telegram gives a Mini App: `hash` must be the
 * HMAC-SHA256 of all the other fields under a key made from the bot token
 * (https://core.telegram.org/bots/webapps, "Validating data"). Null when it is
 * not signed for this bot or names no person.
 */
export function readInitData(initData: string, botToken: string, now = new Date()): InitData | null {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return null;
  params.delete('hash');
  // A repeated field would let the signed text and the values read below differ.
  if (new Set(params.keys()).size !== [...params.keys()].length) return null;

  const signed = [...params].map(([key, value]) => `${key}=${value}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', key).update(signed).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;

  const authDate = Number(params.get('auth_date')) * 1000;
  const age = now.getTime() - authDate;
  if (!Number.isFinite(age) || authDate <= 0) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(params.get('user') ?? '');
  } catch {
    return null;
  }
  const user = telegramUserSchema.safeParse(raw);
  if (!user.success || user.data.is_bot) return null;
  return { user: user.data, fresh: age <= INIT_DATA_TTL_MS && age >= -CLOCK_SKEW_MS };
}

/** Marks a Mini App session's stored User-Agent, so "Qurilmalarim" says "Telegram · Android". */
export const MINI_APP_AGENT = 'TelegramMiniApp ';

/**
 * The login id of a user's Mini App sessions on one kind of device (D137). A
 * phone whose web view forgets cookies signs in at every opening; with the
 * same login id those sessions take one of the 3 device slots, not all (D35).
 */
export function miniAppLoginId(userId: string, device: string): string {
  const hex = createHash('sha256').update(`miniapp:${userId}:${device}`).digest('hex');
  return hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
