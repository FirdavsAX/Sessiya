import { describe, expect, it } from 'vitest';
import { devLoginEnabled, loadEnv } from './env.js';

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
});
