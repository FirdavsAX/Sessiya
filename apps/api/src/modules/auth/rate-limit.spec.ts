import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RATE_LIMIT, RateLimiter, USER_DEFAULT, clientIp, perMinute, type RateRule } from './rate-limit.js';
import { RateLimitGuard } from './rate-limit.guard.js';

describe('RateLimiter', () => {
  it('lets `limit` requests through per window, then answers the wait', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 3; i++) expect(limiter.hit('k', 3, 60_000, 1_000)).toBe(0);
    expect(limiter.hit('k', 3, 60_000, 21_000)).toBe(40_000);
    expect(limiter.hit('other', 3, 60_000, 21_000)).toBe(0);
    // A new window starts once the old one is over
    expect(limiter.hit('k', 3, 60_000, 61_000)).toBe(0);
  });

  it('never keeps more than maxKeys counters', () => {
    const limiter = new RateLimiter(100);
    for (let i = 0; i < 1_000; i++) limiter.hit(`ip:${i}`, 5, 60_000, 1_000);
    expect(limiter.size).toBeLessThanOrEqual(100);
  });
});

describe('clientIp', () => {
  it('takes the first X-Forwarded-For entry, else the socket address', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': ' 1.2.3.4, 10.0.0.1' }, ip: '9.9.9.9' })).toBe('1.2.3.4');
    expect(clientIp({ headers: {}, ip: '9.9.9.9' })).toBe('9.9.9.9');
  });
});

describe('RateLimitGuard', () => {
  function call(guard: RateLimitGuard, opts: { rules?: RateRule[]; userId?: string; ip?: string; handler?: () => void }) {
    const handler = opts.handler ?? ((): void => undefined);
    if (opts.rules) Reflect.defineMetadata(RATE_LIMIT, opts.rules, handler);
    const headers: Record<string, string> = {};
    const req = { headers: { 'x-forwarded-for': opts.ip ?? '1.1.1.1' }, ip: '127.0.0.1', auth: opts.userId ? { user: { id: opts.userId } } : undefined };
    const ctx = {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => class Ctl {},
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ setHeader: (k: string, v: string) => (headers[k] = v) }) }),
    } as unknown as ExecutionContext;
    return { run: () => guard.canActivate(ctx), headers };
  }

  it('limits a public route per address, with 429 and Retry-After', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimiter());
    const handler = (): void => undefined;
    const rules = [perMinute('ip', 2)];
    expect(call(guard, { rules, handler }).run()).toBe(true);
    expect(call(guard, { rules, handler }).run()).toBe(true);
    const third = call(guard, { rules, handler });
    try {
      third.run();
      expect.unreachable();
    } catch (e) {
      expect((e as HttpException).getStatus()).toBe(429);
      expect(Number(third.headers['Retry-After'])).toBeGreaterThan(0);
    }
    // Another address has its own counter
    expect(call(guard, { rules, handler, ip: '2.2.2.2' }).run()).toBe(true);
  });

  it('caps a public route for everyone with an `all` rule, whatever the address', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimiter());
    const handler = (): void => undefined;
    const rules = [perMinute('ip', 100), perMinute('all', 3)];
    for (let i = 0; i < 3; i++) expect(call(guard, { rules, handler, ip: `10.0.0.${i}` }).run()).toBe(true);
    expect(() => call(guard, { rules, handler, ip: '10.0.0.9' }).run()).toThrow(HttpException);
  });

  it('gives every signed-in user the default limit over all routes, and nothing to a public route without rules', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimiter());
    for (let i = 0; i < USER_DEFAULT.limit; i++) expect(call(guard, { userId: 'u1' }).run()).toBe(true);
    expect(() => call(guard, { userId: 'u1' }).run()).toThrow(HttpException);
    expect(call(guard, { userId: 'u2' }).run()).toBe(true);
    for (let i = 0; i < 1_000; i++) expect(call(guard, {}).run()).toBe(true);
  });

  it('adds a route rule per user on top of the default', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimiter());
    const handler = (): void => undefined;
    const rules = [perMinute('user', 2)];
    expect(call(guard, { rules, handler, userId: 'u1' }).run()).toBe(true);
    expect(call(guard, { rules, handler, userId: 'u1' }).run()).toBe(true);
    expect(() => call(guard, { rules, handler, userId: 'u1' }).run()).toThrow(HttpException);
    expect(call(guard, { rules, handler, userId: 'u2' }).run()).toBe(true);
  });

  it('leaves Socket.IO alone', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimiter());
    const ctx = { getType: () => 'ws' } as unknown as ExecutionContext;
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
