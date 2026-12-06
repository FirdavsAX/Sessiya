// The page to open after login (D102). Same rules as the API's
// safeReturnPath (apps/api/src/modules/auth/return-path.ts): keep them in step.

const BASE = 'https://sessiya.invalid';
const MAX_LENGTH = 512;

/** Header that proxy.ts sets to the requested path, for the login redirect. */
export const PATH_HEADER = 'x-sessiya-path';

/** A plain path on this site, or null: no other origin, never the login page or the API. */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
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

/** `/login`, with `?next=` when there is a page to come back to. */
export function loginHref(next: string | null | undefined): string {
  const path = safeReturnPath(next);
  return path && path !== '/' ? `/login?next=${encodeURIComponent(path)}` : '/login';
}
