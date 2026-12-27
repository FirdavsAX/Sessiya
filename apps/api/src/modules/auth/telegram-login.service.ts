import { ForbiddenException, Inject, Injectable, Logger, Optional, ServiceUnavailableException, UnauthorizedException, type OnApplicationBootstrap } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { ENV, telegramConfig, type Env, type TelegramConfig } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { deviceLabel, tashkentTime } from './device-label.js';
import { safeReturnPath } from './return-path.js';
import { hashSessionToken, newSessionToken } from './session-token.js';
import { SessionsService, type SessionMeta } from './sessions.service.js';
import { MINI_APP_AGENT, miniAppLoginId, readInitData } from './telegram-init-data.js';
import { TelegramBot, telegramWebLink, type InlineKeyboard, type TelegramUpdate, type TelegramUser } from './telegram-bot.js';

export const LOGIN_REQUEST_TTL_MS = 5 * 60 * 1000;
const CONFIRM_PREFIX = 'login:';
const START_COMMAND = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/;

export const BOT_TEXT = {
  help: "Asosan'ga kirish uchun saytda «Telegram orqali kirish» tugmasini bosing.",
  /** Answer to a bare /start when the Mini App is available (D137). */
  welcome:
    "Asosan — imtihonlarga tayyorlanish platformasi.\n\n" +
    "Ilovani shu yerning o'zida ochish uchun pastdagi tugmani bosing: alohida kirish shart emas.",
  openButton: '📚 Asosanni ochish',
  menuButton: 'Asosan',
  startCommand: 'Asosanni ochish',
  /**
   * Names the browser that asked and when (D113): someone who sent the student
   * their own login link would get the student's account on confirm.
   */
  confirm: (device: string, time: string) =>
    `Asosan saytiga kirish so'rovi.\n\nQurilma: ${device}\nVaqt: ${time} (Toshkent)\n\n` +
    "Faqat hozir saytda «Telegram orqali kirish» tugmasini o'zingiz bosgan bo'lsangiz va qurilma sizniki bo'lsa, tasdiqlang. " +
    "Bu havolani sizga kimdir yuborgan bo'lsa, tasdiqlamang: tasdiqlasangiz, u sizning hisobingizga kiradi.",
  confirmButton: '✅ Kirishni tasdiqlash',
  confirmed: "✅ Kirish tasdiqlandi. Saytga qaytish uchun pastdagi tugmani bosing.",
  backButton: '🌐 Saytga qaytish',
  expired: 'Bu havola eskirgan. Saytda «Telegram orqali kirish» tugmasini qaytadan bosing.',
  blocked: 'Hisobingiz bloklangan.',
  /**
   * After a login that went over the 3-device limit (D35): the closed device
   * is named, so a student whose account someone else uses sees it at once.
   */
  evicted: (device: string, closed: string[]) =>
    `🔐 Hisobingizga yangi qurilmadan kirildi: ${device}.\n\n` +
    `Bir vaqtda ko'pi bilan 3 ta qurilmada kirish mumkin, shuning uchun ${closed.join(', ')} qurilmasidagi sessiya yopildi.\n\n` +
    "Bu siz bo'lmasangiz, saytda Profil → «Qurilmalarim» bo'limida begona qurilmalarni chiqaring.",
};

export type CheckResult = { status: 'pending' } | { status: 'gone' } | { status: 'ok'; token: string; expiresAt: Date; returnTo: string };
export type HandoffResult = { status: 'gone' } | { status: 'ok'; token: string; expiresAt: Date; returnTo: string };

export type MiniAppResult = { token: string; expiresAt: Date } | { alreadySignedIn: true };

/** Telegram bot login (D62) and Mini App login (D137). See TelegramLoginRequest in schema.prisma. */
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

  /** On Render, points the bot's webhook and its Mini App button at this deployment on every start. */
  onApplicationBootstrap(): void {
    const base = this.env.RENDER_EXTERNAL_URL;
    if (!this.config || !this.bot || !base) return;
    this.bot
      .setWebhook(`${base}/api/telegram/webhook`, this.config.webhookSecret)
      .then(() => this.logger.log('Telegram webhook registered'))
      .catch((err: unknown) => this.logger.error(`Telegram webhook registration failed: ${String(err)}`));

    const app = this.miniAppUrl();
    if (!app) return;
    Promise.all([
      this.bot.setMenuButton(BOT_TEXT.menuButton, app),
      this.bot.setCommands([{ command: 'start', description: BOT_TEXT.startCommand }]),
    ])
      .then(() => this.logger.log('Telegram Mini App button set'))
      .catch((err: unknown) => this.logger.error(`Telegram Mini App button failed: ${String(err)}`));
  }

  /** The site's Mini App entry page, or null: Telegram opens only https addresses. */
  private miniAppUrl(): string | null {
    const site = this.env.WEB_URL;
    return site?.startsWith('https://') ? new URL('/tg', site).toString() : null;
  }

  /**
   * Signs in a student who opened the site inside Telegram (D137). Telegram
   * itself vouches for them in `initData`, so there is no link or confirmation.
   * A web view already signed in as the same person keeps its session; one
   * left signed in as another Telegram account gets a new one.
   */
  async miniApp(initData: string, currentToken: string | undefined, meta: SessionMeta, now = new Date()): Promise<MiniAppResult> {
    if (!this.config) throw new ServiceUnavailableException('Telegram login is not configured');
    const data = readInitData(initData, this.config.botToken, now);
    if (!data) throw new UnauthorizedException('Invalid Telegram data');

    const current = currentToken ? await this.sessions.validate(currentToken, now) : null;
    if (current?.user.telegramId === BigInt(data.user.id)) return { alreadySignedIn: true };
    // After a reload the web view still has the data of its first opening.
    if (!data.fresh) throw new UnauthorizedException('Telegram data expired');

    const user = await this.saveUser(data.user);
    if (user.status !== 'ACTIVE') throw new ForbiddenException('User is blocked');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
    const userAgent = MINI_APP_AGENT + (meta.userAgent ?? '');
    return this.openSession(user, { ...meta, userAgent, loginId: miniAppLoginId(user.id, deviceLabel(userAgent)) }, now);
  }

  /**
   * Starts a login. The secret goes to the browser cookie, the URL opens the
   * bot (`webUrl`: the same in Telegram Web, D110). `returnTo` is the page the student wanted (D102); unsafe values are dropped.
   */
  async start(now = new Date(), returnTo?: unknown, userAgent?: string): Promise<{ secret: string; url: string; webUrl: string; expiresAt: Date }> {
    if (!this.config) throw new ServiceUnavailableException('Telegram login is not configured');
    const secret = newSessionToken();
    const startCode = randomBytes(16).toString('base64url');
    const expiresAt = new Date(now.getTime() + LOGIN_REQUEST_TTL_MS);
    await this.prisma.telegramLoginRequest.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } } });
    await this.prisma.telegramLoginRequest.create({
      data: { secretHash: hashSessionToken(secret), startCode, expiresAt, returnTo: safeReturnPath(returnTo), requestedFrom: deviceLabel(userAgent), createdAt: now },
    });
    return {
      secret,
      url: `https://t.me/${this.config.botUsername}?start=${startCode}`,
      webUrl: telegramWebLink(this.config.botUsername, startCode),
      expiresAt,
    };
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
    const session = await this.openSession(user, { ...meta, loginId: request.id }, now);
    return { status: 'ok', token: session.token, expiresAt: session.expiresAt, returnTo: request.returnTo ?? '/' };
  }

  /**
   * The bot's "Saytga qaytish" button (D102). Telegram opens it in whatever
   * browser it likes, usually not the one that started the login, so the
   * button carries its own one-time token. It works once, for
   * LOGIN_REQUEST_TTL_MS after the confirmation, independently of the
   * starting browser's cookie, and only the student who confirmed sees it.
   */
  async handoff(token: string, meta: SessionMeta, now = new Date()): Promise<HandoffResult> {
    const request = await this.prisma.telegramLoginRequest.findUnique({ where: { handoffHash: hashSessionToken(token) } });
    if (!request?.confirmedAt || !request.userId || request.handoffUsedAt) return { status: 'gone' };
    if (request.confirmedAt.getTime() + LOGIN_REQUEST_TTL_MS <= now.getTime()) return { status: 'gone' };

    const { count } = await this.prisma.telegramLoginRequest.updateMany({
      where: { id: request.id, handoffUsedAt: null },
      data: { handoffUsedAt: now },
    });
    if (count === 0) return { status: 'gone' };

    const user = await this.prisma.user.update({ where: { id: request.userId }, data: { lastLoginAt: now } });
    if (user.status !== 'ACTIVE') throw new ForbiddenException('User is blocked');
    const session = await this.openSession(user, { ...meta, loginId: request.id }, now);
    return { status: 'ok', token: session.token, expiresAt: session.expiresAt, returnTo: request.returnTo ?? '/' };
  }

  /**
   * Opens the session and, when it closed another device (D35), tells the
   * student in the bot. The login neither waits for the message nor fails with it.
   */
  private async openSession(user: { id: string; telegramId: bigint | null }, meta: SessionMeta, now: Date) {
    const session = await this.sessions.create(user.id, meta, now);
    if (session.evicted.length > 0 && this.bot && user.telegramId !== null) {
      void this.bot
        .sendMessage(Number(user.telegramId), BOT_TEXT.evicted(deviceLabel(meta.userAgent), session.evicted))
        .catch((err: unknown) => this.logger.warn(`Device limit notice failed: ${String(err)}`));
    }
    return session;
  }

  /** Handles one webhook update: `/start <code>` and the confirm button. */
  async handleUpdate(update: TelegramUpdate, now = new Date()): Promise<void> {
    if (!this.bot) return;
    const message = update.message;
    if (message?.text && message.from && message.chat.type === 'private') {
      const match = START_COMMAND.exec(message.text.trim());
      if (!match) return;
      const code = match[1];
      if (!code) {
        const app = this.miniAppUrl();
        if (!app) return this.bot.sendMessage(message.chat.id, BOT_TEXT.help);
        return this.bot.sendMessage(message.chat.id, BOT_TEXT.welcome, {
          inline_keyboard: [[{ text: BOT_TEXT.openButton, web_app: { url: app } }]],
        });
      }
      const request = await this.openRequest(code, now);
      if (!request) return this.bot.sendMessage(message.chat.id, BOT_TEXT.expired);
      const text = BOT_TEXT.confirm(request.requestedFrom ?? deviceLabel(undefined), tashkentTime(request.createdAt));
      return this.bot.sendMessage(message.chat.id, text, {
        inline_keyboard: [[{ text: BOT_TEXT.confirmButton, callback_data: CONFIRM_PREFIX + code }]],
      });
    }

    const query = update.callback_query;
    if (query?.data?.startsWith(CONFIRM_PREFIX) && !query.from.is_bot) {
      const { reply, handoff } = await this.confirm(query.data.slice(CONFIRM_PREFIX.length), query.from, now);
      // Together: Telegram refuses to answer a tap older than a few seconds (the API was asleep), and the button back must still come
      await Promise.all([
        this.bot.answerCallbackQuery(query.id, reply),
        query.message && this.bot.editMessageText(query.message.chat.id, query.message.message_id, reply, this.backToSite(handoff)),
      ]);
    }
  }

  /** The user of this Telegram account, created on the first login. */
  private saveUser(from: TelegramUser) {
    const displayName = [from.first_name, from.last_name].filter(Boolean).join(' ');
    const telegramUsername = from.username ?? null;
    // The display name comes from Telegram only on the first login; the
    // student may change it later (docs/04 §5).
    return this.prisma.user.upsert({
      where: { telegramId: BigInt(from.id) },
      create: { telegramId: BigInt(from.id), displayName, telegramUsername },
      update: { telegramUsername },
    });
  }

  private async confirm(code: string, from: TelegramUser, now: Date): Promise<{ reply: string; handoff?: string }> {
    const request = await this.openRequest(code, now);
    if (!request) return { reply: BOT_TEXT.expired };

    const user = await this.saveUser(from);
    if (user.status !== 'ACTIVE') return { reply: BOT_TEXT.blocked };

    const handoff = newSessionToken();
    const { count } = await this.prisma.telegramLoginRequest.updateMany({
      where: { id: request.id, confirmedAt: null, expiresAt: { gt: now } },
      data: { userId: user.id, confirmedAt: now, handoffHash: hashSessionToken(handoff) },
    });
    return count === 1 ? { reply: BOT_TEXT.confirmed, handoff } : { reply: BOT_TEXT.expired };
  }

  /**
   * After a confirmed login, a button that opens the site's login page with
   * the one-time handoff token: whichever browser Telegram opens it in gets
   * signed in and goes on to the page the student wanted (D102).
   */
  private backToSite(handoff: string | undefined): InlineKeyboard | undefined {
    const site = this.env.WEB_URL;
    if (!handoff || !site) return undefined;
    // In the fragment (#h=), not the query: a fragment never reaches a server,
    // so the token stays out of Vercel's request logs (security audit L9).
    const url = new URL('/login', site);
    url.hash = `h=${handoff}`;
    return { inline_keyboard: [[{ text: BOT_TEXT.backButton, url: url.toString() }]] };
  }

  private async openRequest(startCode: string, now: Date) {
    const request = await this.prisma.telegramLoginRequest.findUnique({ where: { startCode } });
    return request && !request.confirmedAt && !request.consumedAt && request.expiresAt > now ? request : null;
  }
}
