import { Injectable, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Request limits (D112). Kept in memory, like the activation code counter:
 * the API runs as one instance and there is no Redis (CLAUDE.md); a restart
 * only resets the counters.
 *
 * `by`: `ip` counts per visitor address (public routes only: the Next.js
 * server calls the API from Vercel's own addresses, so an IP limit on a route
 * it uses would hit every student at once), `user` per signed-in user, `all`
 * across everyone (a backstop when addresses are spoofed).
 */
export interface RateRule {
  by: 'ip' | 'user' | 'all';
  limit: number;
  windowMs: number;
}

export const RATE_LIMIT = 'rateLimit';

/** Limits for one route, on top of the default limit of every signed-in user. */
export const RateLimit = (...rules: RateRule[]): MethodDecorator & ClassDecorator => SetMetadata(RATE_LIMIT, rules);

const MINUTE = 60_000;
export const perMinute = (by: RateRule['by'], limit: number): RateRule => ({ by, limit, windowMs: MINUTE });

/** Every signed-in user, over all routes together: far above what a person clicks. */
export const USER_DEFAULT: RateRule = perMinute('user', 300);

/**
 * The visitor's address: the first `X-Forwarded-For` entry, which Vercel sets
 * to the visitor's IP when it forwards the /api rewrite; otherwise the socket.
 * A client calling the API directly can forge it, which is why public routes
 * also have an `all` limit.
 */
export function clientIp(req: Pick<Request, 'headers' | 'ip'>): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || req.ip;
}

/** Fixed-window counters by key. */
@Injectable()
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly maxKeys = 50_000) {}

  /** Counts one request; returns 0, or the milliseconds to wait when the limit is reached (not counted). */
  hit(key: string, limit: number, windowMs: number, now = Date.now()): number {
    let w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      this.sweep(now);
      w = { count: 0, resetAt: now + windowMs };
      this.windows.set(key, w);
    }
    if (w.count >= limit) return w.resetAt - now;
    w.count++;
    return 0;
  }

  /** Drops finished windows once the map grows; never lets it pass `maxKeys`. */
  private sweep(now: number): void {
    if (this.windows.size < this.maxKeys) return;
    for (const [key, w] of this.windows) if (w.resetAt <= now) this.windows.delete(key);
    // Still full of live windows (a flood of distinct keys): forget the oldest ones.
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }

  get size(): number {
    return this.windows.size;
  }
}
