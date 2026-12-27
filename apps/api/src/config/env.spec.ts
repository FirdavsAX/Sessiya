import { describe, expect, it } from 'vitest';
import { devLoginEnabled, loadEnv, r2Config, savolchiVersion, webOrigins } from './env.js';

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

  it('has image storage only when every R2 value is set (D140)', () => {
    const r2 = {
      DATABASE_URL: 'postgresql://localhost/sessiya',
      R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com/',
      R2_BUCKET: 'asosan-images',
      R2_ACCESS_KEY_ID: 'key',
    };
    expect(r2Config(loadEnv(r2))).toBeNull();
    expect(r2Config(loadEnv({ ...r2, R2_SECRET_ACCESS_KEY: 'secret' }))).toEqual({
      endpoint: 'https://acc.r2.cloudflarestorage.com',
      bucket: 'asosan-images',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
    });
  });

  it('reads the Savolchi version notice, with defaults (D126)', () => {
    const db = { DATABASE_URL: 'postgresql://localhost/sessiya' };
    expect(savolchiVersion(loadEnv(db))).toEqual({ latestVersion: '0.0.0', minVersion: '0.0.0', downloadUrl: null, sha256: null, releasedAt: null });
    const env = loadEnv({
      ...db,
      SAVOLCHI_LATEST_VERSION: '1.2.0',
      SAVOLCHI_MIN_VERSION: '1.0.0',
      SAVOLCHI_DOWNLOAD_URL: 'https://example.com/savolchi.exe',
      SAVOLCHI_SHA256: 'A'.repeat(64),
      SAVOLCHI_RELEASED_AT: '2026-12-09T10:00:00Z',
    });
    expect(savolchiVersion(env)).toEqual({
      latestVersion: '1.2.0',
      minVersion: '1.0.0',
      downloadUrl: 'https://example.com/savolchi.exe',
      sha256: 'a'.repeat(64),
      releasedAt: '2026-12-09T10:00:00Z',
    });
    expect(() => loadEnv({ ...db, SAVOLCHI_MIN_VERSION: 'v1' })).toThrow(/SAVOLCHI_MIN_VERSION/);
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
