import { createHash, createHmac } from 'node:crypto';
import { checkTelegramLogin, telegramLoginSchema, type TelegramLogin } from './telegram.js';

const BOT_TOKEN = '123456:test-token';
const NOW = new Date('2026-12-04T12:00:00Z');
const nowSeconds = Math.floor(NOW.getTime() / 1000);

function sign(fields: Record<string, string | number>): TelegramLogin {
  const check = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secret = createHash('sha256').update(BOT_TOKEN).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return telegramLoginSchema.parse({ ...fields, hash });
}

const base = { id: 42, first_name: 'Ali', username: 'ali', auth_date: nowSeconds - 60 };

describe('checkTelegramLogin', () => {
  it('accepts correctly signed fresh data', () => {
    expect(checkTelegramLogin(sign(base), BOT_TOKEN, NOW)).toBe('ok');
  });

  it('includes unknown signed fields in the check', () => {
    expect(checkTelegramLogin(sign({ ...base, allows_write_to_pm: 'true' }), BOT_TOKEN, NOW)).toBe('ok');
  });

  it('rejects tampered data', () => {
    const data = { ...sign(base), id: 43 };
    expect(checkTelegramLogin(data, BOT_TOKEN, NOW)).toBe('bad_signature');
  });

  it('rejects a signature made with another bot token', () => {
    expect(checkTelegramLogin(sign(base), '999:other', NOW)).toBe('bad_signature');
  });

  it('rejects auth_date older than 24 hours', () => {
    const old = sign({ ...base, auth_date: nowSeconds - 24 * 60 * 60 - 1 });
    expect(checkTelegramLogin(old, BOT_TOKEN, NOW)).toBe('expired');
  });
});
