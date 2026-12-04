import { Body, Controller, Headers, HttpCode, Inject, Logger, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { ENV, telegramConfig, type Env } from '../../config/env.js';
import { requestMeta } from './auth.controller.js';
import { Public } from './public.decorator.js';
import { readCookie, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './session-token.js';
import { telegramUpdateSchema } from './telegram-bot.js';
import { LOGIN_REQUEST_TTL_MS, TelegramLoginService } from './telegram-login.service.js';

/** Holds the login request secret in the browser that started it. */
export const LOGIN_COOKIE = '__Host-tglogin';
const LOGIN_COOKIE_OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

@Controller()
export class TelegramLoginController {
  private readonly logger = new Logger(TelegramLoginController.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly login: TelegramLoginService,
  ) {}

  @Public()
  @Post('auth/telegram/start')
  @HttpCode(200)
  async start(@Res({ passthrough: true }) res: Response): Promise<{ url: string }> {
    const { secret, url } = await this.login.start();
    res.cookie(LOGIN_COOKIE, secret, { ...LOGIN_COOKIE_OPTIONS, maxAge: LOGIN_REQUEST_TTL_MS });
    return { url };
  }

  /** 202 while waiting, 204 with the session cookie when confirmed, 410 when expired or used. */
  @Public()
  @Post('auth/telegram/check')
  async check(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ status: string } | void> {
    const secret = readCookie(req.headers.cookie, LOGIN_COOKIE);
    const result = secret ? await this.login.check(secret, requestMeta(req)) : ({ status: 'gone' } as const);
    if (result.status === 'pending') {
      res.status(202);
      return { status: 'pending' };
    }
    res.clearCookie(LOGIN_COOKIE, LOGIN_COOKIE_OPTIONS);
    if (result.status === 'gone') {
      res.status(410);
      return { status: 'gone' };
    }
    res.cookie(SESSION_COOKIE, result.token, { ...SESSION_COOKIE_OPTIONS, expires: result.expiresAt });
    res.status(204);
  }

  /** Telegram calls this with the secret it was given in setWebhook. Always 200 for valid calls. */
  @Public()
  @Post('telegram/webhook')
  @HttpCode(200)
  async webhook(@Headers('x-telegram-bot-api-secret-token') token: string | undefined, @Body() body: unknown): Promise<void> {
    const expected = telegramConfig(this.env)?.webhookSecret;
    if (!expected || !token || !safeEqual(token, expected)) throw new UnauthorizedException();
    const update = telegramUpdateSchema.safeParse(body);
    if (!update.success) return;
    try {
      await this.login.handleUpdate(update.data);
    } catch (err) {
      // Telegram retries non-2xx answers; a retry would only repeat the same failure.
      this.logger.error(`Telegram update ${update.data.update_id} failed: ${String(err)}`);
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
