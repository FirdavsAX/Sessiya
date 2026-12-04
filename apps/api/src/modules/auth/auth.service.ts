import { ForbiddenException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { checkTelegramLogin, type TelegramLogin } from './telegram.js';
import { SessionsService, type SessionMeta } from './sessions.service.js';

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  async loginWithTelegram(data: TelegramLogin, meta: SessionMeta): Promise<{ token: string; expiresAt: Date }> {
    if (!this.env.TELEGRAM_BOT_TOKEN) throw new ServiceUnavailableException('Telegram login is not configured');
    if (checkTelegramLogin(data, this.env.TELEGRAM_BOT_TOKEN) !== 'ok') throw new UnauthorizedException();

    const now = new Date();
    const displayName = [data.first_name, data.last_name].filter(Boolean).join(' ');
    const telegramUsername = data.username ?? null;
    const avatarUrl = data.photo_url ?? null;
    // The display name comes from Telegram only on the first login; the
    // student may change it later (docs/04 §5).
    const user = await this.prisma.user.upsert({
      where: { telegramId: BigInt(data.id) },
      create: { telegramId: BigInt(data.id), displayName, telegramUsername, avatarUrl, lastLoginAt: now },
      update: { telegramUsername, avatarUrl },
    });
    if (user.status !== 'ACTIVE') throw new ForbiddenException('User is blocked');

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
    return this.sessions.create(user.id, meta, now);
  }
}
