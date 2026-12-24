import { Body, Controller, Headers, HttpCode, Inject, Logger, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ENV, telegramConfig, type Env } from '../../config/env.js';
import { requestMeta } from './auth.controller.js';
import { Public } from './public.decorator.js';
import { RateLimit, perMinute } from './rate-limit.js';
import { readCookie, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './session-token.js';
import { telegramUpdateSchema } from './telegram-bot.js';
import { LOGIN_REQUEST_TTL_MS, TelegramLoginService } from './telegram-login.service.js';

/** Holds the login request secret in the browser that started it. */
export const LOGIN_COOKIE = '__Host-tglogin';
const LOGIN_COOKIE_OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

const miniAppBodySchema = z.object({ initData: z.string().min(1).max(8192) });

@Controller()
export class TelegramLoginController {
  private readonly logger = new Logger(TelegramLoginController.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly login: TelegramLoginService,
  ) {}

  @Public()
  @Post('auth/telegram/start')
  // Each call writes a login request row (D112). Every visit to /login starts
  // one, and many students can share one address (university Wi-Fi, CGNAT).
  @RateLimit(perMinute('ip', 60), perMinute('all', 300))
  @HttpCode(200)
  async start(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response): Promise<{ url: string; webUrl: string }> {
    // `next` is optional and only a hint: an unsafe value is dropped, never an error.
    const next = startBodySchema.safeParse(body).data?.next;
    const { secret, url, webUrl } = await this.login.start(new Date(), next, req.headers['user-agent']);
    res.cookie(LOGIN_COOKIE, secret, { ...LOGIN_COOKIE_OPTIONS, maxAge: LOGIN_REQUEST_TTL_MS });
    return { url, webUrl };
  }

  /**
   * 202 while waiting, 200 with the session cookie and the page to open
   * (D102) when confirmed, 410 when expired or used.
   */
  @Public()
  @Post('auth/telegram/check')
  // The page polls every 2 s (30 a minute). Students on one university Wi-Fi
  // or one mobile operator's shared address (CGNAT) poll together, and a 429
  // leaves the page spinning, so the limit fits about 30 logins at once (D112).
  @RateLimit(perMinute('ip', 900))
  async check(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ status: string; next?: string }> {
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
    res.status(200);
    return { status: 'ok', next: result.returnTo };
  }

  /**
   * The bot's "Saytga qaytish" button (D102): exchanges its one-time token for
   * a session in whatever browser Telegram opened. 200 with the page to open,
   * 410 when the token is unknown, used or expired.
   */
  @Public()
  @Post('auth/telegram/handoff')
  @RateLimit(perMinute('ip', 60), perMinute('all', 300))
  async handoff(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response): Promise<{ status: string; next?: string }> {
    const parsed = handoffBodySchema.safeParse(body);
    const result = parsed.success ? await this.login.handoff(parsed.data.token, requestMeta(req)) : ({ status: 'gone' } as const);
    if (result.status === 'gone') {
      res.status(410);
      return { status: 'gone' };
    }
    res.cookie(SESSION_COOKIE, result.token, { ...SESSION_COOKIE_OPTIONS, expires: result.expiresAt });
    res.status(200);
    return { status: 'ok', next: result.returnTo };
  }

  /**
   * The site opened inside Telegram (D137): exchanges the signed `initData`
   * for a session. 200 when signed in (already or now), 401 when the data is
   * not genuine or too old, 403 when the user is blocked.
   */
  @Public()
  @Post('auth/telegram/miniapp')
  @HttpCode(200)
  // Called at every opening, by many students on one address (see `check`).
  @RateLimit(perMinute('ip', 300))
  async miniApp(
    @Req() req: Request,
    @Body({ schema: miniAppBodySchema }) body: z.infer<typeof miniAppBodySchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ status: string }> {
    const result = await this.login.miniApp(body.initData, readCookie(req.headers.cookie, SESSION_COOKIE), requestMeta(req));
    if ('token' in result) res.cookie(SESSION_COOKIE, result.token, { ...SESSION_COOKIE_OPTIONS, expires: result.expiresAt });
    return { status: 'ok' };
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

const startBodySchema = z.object({ next: z.string().max(512).optional() }).optional();
const handoffBodySchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
