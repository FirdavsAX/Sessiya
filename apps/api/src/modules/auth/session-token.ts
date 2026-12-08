import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions } from 'express';

/** `__Host-` makes browsers require Secure, Path=/ and no Domain (D52). */
export const SESSION_COOKIE = '__Host-sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** An admin's session lives a day (D113): the panel makes codes and admins. */
export const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** How long a session of this role may live from its creation. */
export function sessionTtlMs(role: string): number {
  return role === 'ADMIN' || role === 'SUPER_ADMIN' ? ADMIN_SESSION_TTL_MS : SESSION_TTL_MS;
}
/** `last_used_at` is written at most this often (D52). */
export const LAST_USED_UPDATE_MS = 5 * 60 * 1000;
export const MAX_ACTIVE_SESSIONS = 3;
export const SESSION_COOKIE_OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this hash is stored; the token itself lives only in the cookie. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Reads one cookie from a raw `Cookie` header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || undefined;
  }
  return undefined;
}

/** A Duel ws-ticket lives this long and works once (D52). */
export const WS_TICKET_TTL_MS = 30 * 1000;
