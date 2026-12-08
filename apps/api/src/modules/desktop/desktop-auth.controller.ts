import { Body, Controller, ForbiddenException, Get, HttpCode, HttpException, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, webOrigins, type Env } from '../../config/env.js';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Public } from '../auth/public.decorator.js';
import { clientIp, perMinute, RateLimit } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { activationToken } from './desktop-activation.guard.js';
import {
  activateSchema,
  codeSchema,
  DesktopAccessService,
  type ActivateInput,
  type Activated,
  type CodeCheck,
  type CodeInput,
  type CurrentActivation,
} from './desktop-access.service.js';

/**
 * The Savolchi app's activation (D127). Sign-in itself is the unchanged
 * Telegram flow; these routes only link a PC to the signed-in user with a
 * one-time setup code. Native client: no Origin header is fine; a browser
 * Origin must be the site's own. Bodies and the activation header are never logged.
 */
/** Sets Retry-After on a 429 from the journal-based limits. */
async function retryAfter<T>(res: Response, run: Promise<T>): Promise<T> {
  try {
    return await run;
  } catch (err) {
    const body = err instanceof HttpException ? (err.getResponse() as { retryAfterSeconds?: number }) : null;
    if (body?.retryAfterSeconds) res.setHeader('Retry-After', String(body.retryAfterSeconds));
    throw err;
  }
}

@Controller('auth/desktop')
export class DesktopAuthController {
  constructor(
    private readonly desktop: DesktopAccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private meta(req: Request) {
    const origin = req.headers.origin;
    if (origin && !webOrigins(this.env).includes(origin)) throw new ForbiddenException();
    return { ip: clientIp(req), userAgent: req.headers['user-agent'] };
  }

  /** In-memory backstop (D112) on top of the journal-based limits. */
  @Public()
  @RateLimit(perMinute('ip', 20), perMinute('all', 600))
  @Post('code/check')
  @HttpCode(200)
  check(
    @Body({ schema: codeSchema }) body: CodeInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CodeCheck> {
    return retryAfter(res, this.desktop.check(body, this.meta(req)));
  }

  @RateLimit(perMinute('user', 20))
  @Post('activate')
  async activate(
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: activateSchema }) body: ActivateInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Activated> {
    res.setHeader('Cache-Control', 'no-store');
    return retryAfter(res, this.desktop.activate(auth.user, body, this.meta(req)));
  }

  @Get('activation')
  activation(@CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<CurrentActivation> {
    return this.desktop.current(auth.user.id, activationToken(req), this.meta(req));
  }
}
