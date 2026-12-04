import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CurrentAuth } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { Public } from './public.decorator.js';
import { SESSION_COOKIE } from './session-token.js';
import { SessionsService, type AuthContext } from './sessions.service.js';
import { telegramLoginSchema, type TelegramLogin } from './telegram.js';

const cookieOptions: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

function requestMeta(req: Request): { userAgent?: string; ipAddress?: string } {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return { userAgent: req.headers['user-agent'], ipAddress: first || req.ip };
}

export interface MeResponse {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  avatarUrl: string | null;
  role: string;
  profileCompleted: boolean;
}

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('auth/telegram')
  @HttpCode(204)
  async telegram(
    @Body({ schema: telegramLoginSchema }) body: TelegramLogin,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { token, expiresAt } = await this.auth.loginWithTelegram(body, requestMeta(req));
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
    res.clearCookie(SESSION_COOKIE, cookieOptions);
  }

  @Get('me')
  async me(@CurrentAuth() { user }: AuthContext): Promise<MeResponse> {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: user.id }, select: { userId: true } });
    return {
      id: user.id,
      displayName: user.displayName,
      telegramUsername: user.telegramUsername,
      avatarUrl: user.avatarUrl,
      role: user.role,
      profileCompleted: profile !== null,
    };
  }
}
