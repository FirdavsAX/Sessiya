import { hashSessionToken, newSessionToken, readCookie } from './session-token.js';

describe('session token', () => {
  it('creates distinct url-safe tokens and stable hashes', () => {
    const a = newSessionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSessionToken()).not.toBe(a);
    expect(hashSessionToken(a)).toBe(hashSessionToken(a));
    expect(hashSessionToken(a)).not.toContain(a);
  });

  it('reads a cookie from the header', () => {
    expect(readCookie('a=1; __Host-sid=abc; b=2', '__Host-sid')).toBe('abc');
    expect(readCookie('a=1', '__Host-sid')).toBeUndefined();
    expect(readCookie(undefined, '__Host-sid')).toBeUndefined();
    expect(readCookie('__Host-sid=', '__Host-sid')).toBeUndefined();
  });
});
