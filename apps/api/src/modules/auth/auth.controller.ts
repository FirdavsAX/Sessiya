import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CurrentAuth } from './auth.guard.js';
import { RateLimit, clientIp, perMinute } from './rate-limit.js';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './session-token.js';
import { SessionsService, type AuthContext, type DeviceView } from './sessions.service.js';
import { WsTicketsService } from './ws-tickets.service.js';

export function requestMeta(req: Request): { userAgent?: string; ipAddress?: string } {
  return { userAgent: req.headers['user-agent'], ipAddress: clientIp(req) };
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
    private readonly sessions: SessionsService,
    private readonly prisma: PrismaService,
    private readonly wsTickets: WsTicketsService,
  ) {}

  /** One-time ticket for the Duel Socket.IO handshake, valid for 30 seconds (D52). */
  @Post('auth/ws-ticket')
  @HttpCode(201)
  @RateLimit(perMinute('user', 30))
  async wsTicket(@CurrentAuth() auth: AuthContext): Promise<{ ticket: string; expiresAt: string }> {
    const { ticket, expiresAt } = await this.wsTickets.issue(auth.sessionId);
    return { ticket, expiresAt: expiresAt.toISOString() };
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
    res.clearCookie(SESSION_COOKIE, SESSION_COOKIE_OPTIONS);
  }

  /** "Qurilmalarim": the user's active sessions, this device first (docs/04 §2). */
  @Get('me/sessions')
  devices(@CurrentAuth() auth: AuthContext): Promise<DeviceView[]> {
    return this.sessions.list(auth);
  }

  @Delete('me/sessions/:id')
  @HttpCode(204)
  @RateLimit(perMinute('user', 20))
  async revokeDevice(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.sessions.revokeOwn(auth, id);
  }

  @Post('me/sessions/revoke-others')
  @HttpCode(200)
  @RateLimit(perMinute('user', 10))
  async revokeOtherDevices(@CurrentAuth() auth: AuthContext): Promise<{ revoked: number }> {
    return { revoked: await this.sessions.revokeOthers(auth) };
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
