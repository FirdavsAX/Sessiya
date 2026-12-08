import { describe, expect, it } from 'vitest';
import { devLoginEnabled, loadEnv, webOrigins } from './env.js';

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv({ DATABASE_URL: 'postgresql://localhost/sessiya' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
  });

  it('fails fast without DATABASE_URL', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('enables dev login only in development with the flag on', () => {
    const db = { DATABASE_URL: 'postgresql://localhost/sessiya' };
    expect(devLoginEnabled(loadEnv(db))).toBe(false);
    expect(devLoginEnabled(loadEnv({ ...db, AUTH_DEV_LOGIN_ENABLED: 'true' }))).toBe(true);
    expect(devLoginEnabled(loadEnv({ ...db, NODE_ENV: 'production', AUTH_DEV_LOGIN_ENABLED: 'true' }))).toBe(false);
  });

  it('allows the site address and its extra addresses for the Duel socket', () => {
    const db = { DATABASE_URL: 'postgresql://localhost/sessiya' };
    expect(webOrigins(loadEnv(db))).toEqual(['http://localhost:3000', 'http://localhost:3001']);
    expect(webOrigins(loadEnv({ ...db, NODE_ENV: 'production' }))).toEqual([]);
    expect(
      webOrigins(loadEnv({ ...db, WEB_URL: 'https://asosan.uz/', WEB_EXTRA_ORIGINS: ' https://sessiya.vercel.app , https://asosan.uz' })),
    ).toEqual(['https://asosan.uz', 'https://sessiya.vercel.app']);
    expect(() => loadEnv({ ...db, WEB_EXTRA_ORIGINS: 'not a url' })).toThrow(/WEB_EXTRA_ORIGINS/);
  });
});
