// Test helper: signs `initData` the way Telegram does for a Mini App.
import { createHmac } from 'node:crypto';

export function signInitData(botToken: string, user: object, when: Date, extra: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    query_id: 'AAE',
    user: JSON.stringify(user),
    auth_date: String(Math.floor(when.getTime() / 1000)),
    signature: 'x_-',
    ...extra,
  };
  const text = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(text).digest('hex') }).toString();
}
