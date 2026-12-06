const BASE = 'https://sessiya.invalid';
const MAX_LENGTH = 512;

/**
 * The path to open after login (D102), or null when the value is not a plain
 * path on this site. Only `/x?y` survives: no other origin (`//host`,
 * `/\host`, `https:`), no control characters, and never the login page or the
 * API, so a crafted link cannot send the student anywhere else.
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  if (url.pathname === '/login' || url.pathname.startsWith('/login/') || url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return null;
  }
  return url.pathname + url.search;
}
