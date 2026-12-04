import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://localhost/sessiya',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv({ ...base });
    expect(env.PORT).toBe(4000);
    expect(env.AUTH_MAX_ACTIVE_SESSIONS).toBe(3);
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('never enables dev login in production', () => {
    const env = loadEnv({ ...base, NODE_ENV: 'production', AUTH_DEV_LOGIN_ENABLED: 'true' });
    expect(env.AUTH_DEV_LOGIN_ENABLED).toBe(false);
    expect(env.COOKIE_SECURE).toBe(true);
  });
});
