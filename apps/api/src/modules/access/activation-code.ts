import { randomInt } from 'node:crypto';

/** No 0/O, 1/I/L: letters that look alike are left out. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** A new random code, e.g. SES-7K2M-9QXA (31^8 ≈ 8.5·10^11 variants). */
export function newCode(): string {
  const part = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return `SES-${part()}-${part()}`;
}

/**
 * Accepts what a student types: any case, spaces or dashes, with or without
 * the SES prefix. Returns the stored form, or null when it cannot be a code.
 */
export function normalizeCode(input: string): string | null {
  let s = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.length === 11 && s.startsWith('SES')) s = s.slice(3);
  if (s.length !== 8 || [...s].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return `SES-${s.slice(0, 4)}-${s.slice(4)}`;
}

/**
 * Wrong codes per user: 5 in 15 minutes, then wait (docs/06). Kept in memory:
 * the API runs as one instance and there is no Redis (CLAUDE.md); a restart
 * only resets the counters.
 */
export class FailedAttempts {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly limit = 5,
    private readonly windowMs = 15 * 60_000,
  ) {}

  /** Milliseconds until the user may try again; 0 when they may try now. */
  waitMs(userId: string, now = Date.now()): number {
    const recent = this.recent(userId, now);
    return recent.length < this.limit ? 0 : recent[0] + this.windowMs - now;
  }

  /**
   * Counts a try before any await (security audit L1): parallel requests each
   * take a slot at once, so they cannot all pass the check before the first
   * wrong code is written. Returns 0 and counts the try, or the milliseconds
   * to wait (not counted). A try that was not a wrong code is given back with
   * `forgive`.
   */
  take(userId: string, now = Date.now()): number {
    const wait = this.waitMs(userId, now);
    if (!wait) this.failures.set(userId, [...this.recent(userId, now), now]);
    return wait;
  }

  /** Gives back the try that `take` counted at `at`. */
  forgive(userId: string, at: number): void {
    const list = this.failures.get(userId);
    const i = list?.indexOf(at) ?? -1;
    if (i < 0) return;
    list!.splice(i, 1);
    if (!list!.length) this.failures.delete(userId);
  }

  private recent(userId: string, now: number): number[] {
    const list = (this.failures.get(userId) ?? []).filter((t) => t > now - this.windowMs);
    if (list.length) this.failures.set(userId, list);
    else this.failures.delete(userId);
    return list;
  }
}

export type CodeState = 'CREATED' | 'ASSIGNED' | 'SOLD' | 'REDEEMED' | 'EXPIRED' | 'REVOKED';

/**
 * The state of a code, worked out from its dates (no state column, no job to
 * expire codes; D103, D104). `hasLiveSale` = a sale that is not cancelled.
 */
export function codeState(
  code: { redeemedAt: Date | null; revokedAt: Date | null; expiresAt: Date | null; agentId: string | null },
  hasLiveSale: boolean,
  now = new Date(),
): CodeState {
  if (code.redeemedAt) return 'REDEEMED';
  if (code.revokedAt) return 'REVOKED';
  if (code.expiresAt && code.expiresAt <= now) return 'EXPIRED';
  if (hasLiveSale) return 'SOLD';
  if (code.agentId) return 'ASSIGNED';
  return 'CREATED';
}

/** SES-7K2M-9QXA → SES-••••-9QXA, for codes nobody needs to type any more. */
export const maskCode = (code: string): string => `SES-••••-${code.slice(-4)}`;
