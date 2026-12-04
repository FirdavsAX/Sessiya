import { ForbiddenException, Inject, Injectable, Logger, Optional, ServiceUnavailableException, type OnApplicationBootstrap } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { ENV, telegramConfig, type Env, type TelegramConfig } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { hashSessionToken, newSessionToken } from './session-token.js';
import { SessionsService, type SessionMeta } from './sessions.service.js';
import { TelegramBot, type InlineKeyboard, type TelegramUpdate, type TelegramUser } from './telegram-bot.js';

export const LOGIN_REQUEST_TTL_MS = 5 * 60 * 1000;
const CONFIRM_PREFIX = 'login:';
const START_COMMAND = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/;

export const BOT_TEXT = {
  help: "Sessiya'ga kirish uchun saytda «Telegram orqali kirish» tugmasini bosing.",
  confirm:
    "Sessiya saytiga kirish so'rovi.\n\nAgar hozir saytda «Telegram orqali kirish» tugmasini o'zingiz bosgan bo'lsangiz, tasdiqlang. Aks holda bu xabarga e'tibor bermang.",
  confirmButton: '✅ Kirishni tasdiqlash',
  confirmed: "✅ Kirish tasdiqlandi. Saytga qayting, sahifa o'zi ochiladi.",
  backButton: '🌐 Saytga qaytish',
  expired: 'Bu havola eskirgan. Saytda «Telegram orqali kirish» tugmasini qaytadan bosing.',
  blocked: 'Hisobingiz bloklangan.',
};

export type CheckResult = { status: 'pending' } | { status: 'gone' } | { status: 'ok'; token: string; expiresAt: Date };

/** Telegram bot login (D62). See TelegramLoginRequest in schema.prisma. */
@Injectable()
export class TelegramLoginService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramLoginService.name);
  private readonly config: TelegramConfig | null;
  private readonly bot: TelegramBot | null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    // Tests pass a fake; the app builds the real one from the env.
    @Optional() bot?: TelegramBot,
  ) {
    this.config = telegramConfig(env);
    this.bot = bot ?? (this.config ? new TelegramBot(this.config.botToken) : null);
  }

  /** On Render, points the bot's webhook at this API on every start. */
  onApplicationBootstrap(): void {
    const base = this.env.RENDER_EXTERNAL_URL;
    if (!this.config || !this.bot || !base) return;
    this.bot
      .setWebhook(`${base}/api/telegram/webhook`, this.config.webhookSecret)
      .then(() => this.logger.log('Telegram webhook registered'))
      .catch((err: unknown) => this.logger.error(`Telegram webhook registration failed: ${String(err)}`));
  }

  /** Starts a login. The secret goes to the browser cookie, the URL opens the bot. */
  async start(now = new Date()): Promise<{ secret: string; url: string; expiresAt: Date }> {
    if (!this.config) throw new ServiceUnavailableException('Telegram login is not configured');
    const secret = newSessionToken();
    const startCode = randomBytes(16).toString('base64url');
    const expiresAt = new Date(now.getTime() + LOGIN_REQUEST_TTL_MS);
    await this.prisma.telegramLoginRequest.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } } });
    await this.prisma.telegramLoginRequest.create({ data: { secretHash: hashSessionToken(secret), startCode, expiresAt } });
    return { secret, url: `https://t.me/${this.config.botUsername}?start=${startCode}`, expiresAt };
  }

  /** Called by the browser until the student confirms; a confirmed request gives one session. */
  async check(secret: string, meta: SessionMeta, now = new Date()): Promise<CheckResult> {
    const request = await this.prisma.telegramLoginRequest.findUnique({ where: { secretHash: hashSessionToken(secret) } });
    if (!request || request.consumedAt || request.expiresAt <= now) return { status: 'gone' };
    if (!request.confirmedAt || !request.userId) return { status: 'pending' };

    const { count } = await this.prisma.telegramLoginRequest.updateMany({
      where: { id: request.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (count === 0) return { status: 'gone' };

    const user = await this.prisma.user.update({ where: { id: request.userId }, data: { lastLoginAt: now } });
    if (user.status !== 'ACTIVE') throw new ForbiddenException('User is blocked');
    return { status: 'ok', ...(await this.sessions.create(user.id, meta, now)) };
  }

  /** Handles one webhook update: `/start <code>` and the confirm button. */
  async handleUpdate(update: TelegramUpdate, now = new Date()): Promise<void> {
    if (!this.bot) return;
    const message = update.message;
    if (message?.text && message.from && message.chat.type === 'private') {
      const match = START_COMMAND.exec(message.text.trim());
      if (!match) return;
      const code = match[1];
      if (!code) return this.bot.sendMessage(message.chat.id, BOT_TEXT.help);
      const request = await this.openRequest(code, now);
      if (!request) return this.bot.sendMessage(message.chat.id, BOT_TEXT.expired);
      return this.bot.sendMessage(message.chat.id, BOT_TEXT.confirm, {
        inline_keyboard: [[{ text: BOT_TEXT.confirmButton, callback_data: CONFIRM_PREFIX + code }]],
      });
    }

    const query = update.callback_query;
    if (query?.data?.startsWith(CONFIRM_PREFIX) && !query.from.is_bot) {
      const reply = await this.confirm(query.data.slice(CONFIRM_PREFIX.length), query.from, now);
      await this.bot.answerCallbackQuery(query.id, reply);
      if (query.message) {
        await this.bot.editMessageText(query.message.chat.id, query.message.message_id, reply, this.backToSite(reply));
      }
    }
  }

  private async confirm(code: string, from: TelegramUser, now: Date): Promise<string> {
    const request = await this.openRequest(code, now);
    if (!request) return BOT_TEXT.expired;

    const displayName = [from.first_name, from.last_name].filter(Boolean).join(' ');
    const telegramUsername = from.username ?? null;
    // The display name comes from Telegram only on the first login; the
    // student may change it later (docs/04 §5).
    const user = await this.prisma.user.upsert({
      where: { telegramId: BigInt(from.id) },
      create: { telegramId: BigInt(from.id), displayName, telegramUsername },
      update: { telegramUsername },
    });
    if (user.status !== 'ACTIVE') return BOT_TEXT.blocked;

    const { count } = await this.prisma.telegramLoginRequest.updateMany({
      where: { id: request.id, confirmedAt: null, expiresAt: { gt: now } },
      data: { userId: user.id, confirmedAt: now },
    });
    return count === 1 ? BOT_TEXT.confirmed : BOT_TEXT.expired;
  }

  /** After a confirmed login, a button that opens the site's login page, which finishes the sign-in. */
  private backToSite(reply: string): InlineKeyboard | undefined {
    const site = this.env.WEB_URL;
    if (reply !== BOT_TEXT.confirmed || !site) return undefined;
    return { inline_keyboard: [[{ text: BOT_TEXT.backButton, url: new URL('/login', site).toString() }]] };
  }

  private async openRequest(startCode: string, now: Date) {
    const request = await this.prisma.telegramLoginRequest.findUnique({ where: { startCode } });
    return request && !request.confirmedAt && !request.consumedAt && request.expiresAt > now ? request : null;
  }
}
