import { describe, expect, it } from 'vitest';
import { telegramWebLink } from './telegram-bot.js';

describe('telegramWebLink', () => {
  it('opens the bot with its start code in Telegram Web K', () => {
    const link = telegramWebLink('sessiya_test_bot', 'AbC-12_x');
    expect(link).toBe('https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3Dsessiya_test_bot%26start%3DAbC-12_x');
    const address = decodeURIComponent(new URL(link).hash.slice('#?tgaddr='.length));
    const parsed = new URL(address);
    expect(parsed.searchParams.get('domain')).toBe('sessiya_test_bot');
    expect(parsed.searchParams.get('start')).toBe('AbC-12_x');
  });
});
