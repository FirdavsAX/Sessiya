import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RATE_LIMIT, RateLimiter, USER_DEFAULT, clientIp, type RateRule } from './rate-limit.js';
import type { AuthContext } from './sessions.service.js';

/**
 * Global guard after AuthGuard (D112): every signed-in user gets USER_DEFAULT
 * over all routes, and a route may add its own @RateLimit rules. Public routes
 * have only their own rules. Over the limit: 429 with Retry-After.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const userId = req.auth?.user.id;
    const route = `${context.getClass().name}.${context.getHandler().name}`;
    const rules = this.reflector.getAllAndOverride<RateRule[] | undefined>(RATE_LIMIT, [context.getHandler(), context.getClass()]) ?? [];

    const checks: { key: string; rule: RateRule }[] = userId ? [{ key: `*:user:${userId}`, rule: USER_DEFAULT }] : [];
    for (const rule of rules) {
      const who = rule.by === 'user' ? userId : rule.by === 'ip' ? clientIp(req) : '*';
      if (who) checks.push({ key: `${route}:${rule.by}:${who}`, rule });
    }
    for (const { key, rule } of checks) {
      const wait = this.limiter.hit(key, rule.limit, rule.windowMs);
      if (wait) {
        const retryAfterSeconds = Math.ceil(wait / 1000);
        context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfterSeconds));
        throw new HttpException({ message: 'Too many requests, try again later', retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);
      }
    }
    return true;
  }
}
