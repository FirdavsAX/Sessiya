import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service.js';
import { requestMeta } from './auth.controller.js';
import { Public } from './public.decorator.js';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './session-token.js';
import { SessionsService } from './sessions.service.js';

const devLoginSchema = z.object({
  telegramId: z.number().int().positive().default(1),
  displayName: z.string().min(1).max(100).default('Dev Student'),
  role: z.enum(['STUDENT', 'AGENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN']).default('STUDENT'),
});

/**
 * Local test login (P5): Telegram's widget does not work on localhost.
 * Registered only when devLoginEnabled(env) is true, so in production the
 * route does not exist at all.
 */
@Controller('auth/dev')
export class DevAuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @Post()
  @HttpCode(204)
  async login(
    @Body({ schema: devLoginSchema }) body: z.infer<typeof devLoginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: BigInt(body.telegramId) },
      create: { telegramId: BigInt(body.telegramId), displayName: body.displayName, role: body.role },
      update: { role: body.role },
    });
    const { token, expiresAt } = await this.sessions.create(user.id, requestMeta(req));
    res.cookie(SESSION_COOKIE, token, { ...SESSION_COOKIE_OPTIONS, expires: expiresAt });
  }
}
