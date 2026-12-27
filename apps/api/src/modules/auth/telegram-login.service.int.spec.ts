// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { loadEnv } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SessionsService } from './sessions.service.js';
import { INIT_DATA_TTL_MS } from './telegram-init-data.js';
import { signInitData } from '../../test/telegram-init-data.js';
import type { TelegramBot, TelegramUpdate } from './telegram-bot.js';
import { BOT_TEXT, LOGIN_REQUEST_TTL_MS, TelegramLoginService } from './telegram-login.service.js';

const url = process.env.TEST_DATABASE_URL;

class FakeBot {
  sent: { chatId: number; text: string; button?: string; app?: string }[] = [];
  answers: string[] = [];
  edits: { text: string; url?: string }[] = [];
  async sendMessage(chatId: number, text: string, markup?: { inline_keyboard: { callback_data?: string; web_app?: { url: string } }[][] }) {
    const button = markup?.inline_keyboard[0]?.[0];
    this.sent.push({ chatId, text, button: button?.callback_data, app: button?.web_app?.url });
  }
  async answerCallbackQuery(_id: string, text?: string) {
    this.answers.push(text ?? '');
  }
  async editMessageText(_chat: number, _message: number, text: string, markup?: { inline_keyboard: { url?: string }[][] }) {
    this.edits.push({ text, url: markup?.inline_keyboard[0]?.[0]?.url });
  }
  async setWebhook() {}
}

describe.skipIf(!url)('TelegramLoginService (database)', () => {
  let prisma: PrismaService;
  let bot: FakeBot;
  let login: TelegramLoginService;
  const telegramId = 900_000_000 + Math.floor(Math.random() * 1_000_000);
  const from = { id: telegramId, first_name: 'Ali', last_name: 'Valiyev', username: 'ali' };
  const base = new Date('2026-12-04T12:00:00Z');
  const at = (ms: number) => new Date(base.getTime() + ms);

  const startCommand = (code: string): TelegramUpdate => ({
    update_id: 1,
    message: { message_id: 1, chat: { id: telegramId, type: 'private' }, from, text: `/start ${code}` },
  });
  const pressConfirm = (data: string): TelegramUpdate => ({
    update_id: 2,
    callback_query: { id: 'q', from, data, message: { message_id: 5, chat: { id: telegramId } } },
  });
  const codeOf = (loginUrl: string) => new URL(loginUrl).searchParams.get('start')!;

  beforeAll(() => {
    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL: url,
      TELEGRAM_BOT_TOKEN: '1:test',
      TELEGRAM_BOT_USERNAME: 'sessiya_test_bot',
      TELEGRAM_WEBHOOK_SECRET: 'test-secret-0123456789',
      WEB_URL: 'https://sessiya.example',
    });
    prisma = new PrismaService(env);
    bot = new FakeBot();
    login = new TelegramLoginService(env, prisma, new SessionsService(prisma), bot as unknown as TelegramBot);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { telegramId: BigInt(telegramId) } });
    await prisma.$disconnect();
  });
  beforeEach(() => {
    bot.sent = [];
    bot.answers = [];
    bot.edits = [];
  });

  it('still brings the button back to the site when the tap was too old to answer', async () => {
    const { url: link } = await login.start(base);
    vi.spyOn(bot, 'answerCallbackQuery').mockRejectedValueOnce(new Error('query is too old'));
    await expect(login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(1000))).rejects.toThrow('query is too old');
    expect(bot.edits).toEqual([{ text: BOT_TEXT.confirmed, url: expect.stringMatching(/#h=/) }]);
  });

  it('logs in after the student confirms in the bot, exactly once', async () => {
    const { secret, url: link } = await login.start(base, undefined, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36');
    expect(link).toMatch(/^https:\/\/t\.me\/sessiya_test_bot\?start=[A-Za-z0-9_-]{22}$/);
    expect(await login.check(secret, {}, at(1000))).toEqual({ status: 'pending' });

    await login.handleUpdate(startCommand(codeOf(link)), at(2000));
    // The confirm message names the browser that asked and when, in Tashkent time (D113)
    expect(bot.sent[0]).toMatchObject({ text: BOT_TEXT.confirm('Chrome · Windows', '17:00'), button: `login:${codeOf(link)}` });
    expect(await login.check(secret, {}, at(3000))).toEqual({ status: 'pending' });

    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(4000));
    expect(bot.answers).toEqual([BOT_TEXT.confirmed]);
    // The confirmed message gets a button back to the site's login page, with a one-time handoff token.
    expect(bot.edits).toEqual([{ text: BOT_TEXT.confirmed, url: expect.stringMatching(/^https:\/\/sessiya\.example\/login#h=[A-Za-z0-9_-]{43}$/) }]);

    const result = await login.check(secret, {}, at(5000));
    expect(result.status).toBe('ok');
    const user = await prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
    expect(user).toMatchObject({ displayName: 'Ali Valiyev', telegramUsername: 'ali' });

    // The same secret cannot be used again, and the link cannot be confirmed again.
    expect(await login.check(secret, {}, at(6000))).toEqual({ status: 'gone' });
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(7000));
    expect(bot.answers.at(-1)).toBe(BOT_TEXT.expired);
    expect(bot.edits.at(-1)).toEqual({ text: BOT_TEXT.expired, url: undefined });
  });

  const handoffOf = () => new URLSearchParams(new URL(bot.edits.at(-1)!.url!).hash.slice(1)).get('h')!;

  it('signs in the browser the bot button opens, once, and returns to the wanted page (D102)', async () => {
    const { secret, url: link } = await login.start(base, '/fanlar/abc?tab=katalog');
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(1000));
    const handoff = handoffOf();

    const result = await login.handoff(handoff, {}, at(2000));
    expect(result).toMatchObject({ status: 'ok', returnTo: '/fanlar/abc?tab=katalog' });
    expect(await login.handoff(handoff, {}, at(3000))).toEqual({ status: 'gone' });
    // The browser that started the login still finishes it with its own cookie.
    expect((await login.check(secret, {}, at(4000))).status).toBe('ok');
  });

  it('drops an unsafe return path and expires the handoff token (D102)', async () => {
    const { url: link } = await login.start(base, 'https://evil.example/');
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(1000));
    const handoff = handoffOf();
    expect(await login.handoff(handoff, {}, at(1000 + LOGIN_REQUEST_TTL_MS))).toEqual({ status: 'gone' });
    expect(await login.handoff('x'.repeat(43), {}, at(2000))).toEqual({ status: 'gone' });

    const second = await login.start(base, '//evil.example');
    await login.handleUpdate(pressConfirm(`login:${codeOf(second.url)}`), at(1000));
    expect(await login.handoff(handoffOf(), {}, at(2000))).toMatchObject({ status: 'ok', returnTo: '/' });
  });

  it('rejects expired requests and unknown secrets', async () => {
    const { secret, url: link } = await login.start(base);
    const late = at(LOGIN_REQUEST_TTL_MS + 1);
    await login.handleUpdate(startCommand(codeOf(link)), late);
    expect(bot.sent[0]?.text).toBe(BOT_TEXT.expired);
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), late);
    expect(bot.answers).toEqual([BOT_TEXT.expired]);
    expect(await login.check(secret, {}, late)).toEqual({ status: 'gone' });
    expect(await login.check('unknown', {}, base)).toEqual({ status: 'gone' });
  });

  it('gives a Telegram Web link with the same start code (D110)', async () => {
    const { secret, url: link, webUrl } = await login.start(base);
    const address = new URL(decodeURIComponent(new URL(webUrl).hash.slice('#?tgaddr='.length)));
    expect(webUrl.startsWith('https://web.telegram.org/k/#?tgaddr=')).toBe(true);
    expect(address.searchParams.get('domain')).toBe('sessiya_test_bot');
    expect(address.searchParams.get('start')).toBe(codeOf(link));

    await login.handleUpdate(startCommand(address.searchParams.get('start')!), at(1000));
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(2000));
    expect(await login.check(secret, {}, at(3000))).toMatchObject({ status: 'ok' });
  });

  it('answers a bare /start with the Mini App button and ignores other text (D137)', async () => {
    await login.handleUpdate({ ...startCommand(''), message: { ...startCommand('').message!, text: '/start' } }, base);
    await login.handleUpdate({ ...startCommand(''), message: { ...startCommand('').message!, text: 'salom' } }, base);
    expect(bot.sent).toEqual([{ chatId: telegramId, text: BOT_TEXT.welcome, button: undefined, app: 'https://sessiya.example/tg' }]);
  });

  it('keeps a renamed display name on later logins', async () => {
    await prisma.user.update({ where: { telegramId: BigInt(telegramId) }, data: { displayName: 'Ali V.' } });
    const { secret, url: link } = await login.start(base);
    await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(1000));
    expect((await login.check(secret, {}, at(2000))).status).toBe('ok');
    const user = await prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
    expect(user.displayName).toBe('Ali V.');
  });

  it('tells the student in the bot which device a login over the limit signed out (D35)', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
    await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: base, revokeReason: 'LOGOUT' } });
    const sessions = new SessionsService(prisma);
    const phone = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
    await sessions.create(user.id, { userAgent: phone }, at(0));
    await sessions.create(user.id, {}, at(1000));

    const first = await login.start(base);
    await login.handleUpdate(pressConfirm(`login:${codeOf(first.url)}`), at(2000));
    expect((await login.check(first.secret, {}, at(3000))).status).toBe('ok');
    expect(bot.sent).toEqual([]); // the third device closes nothing

    const fourth = await login.start(base);
    await login.handleUpdate(pressConfirm(`login:${codeOf(fourth.url)}`), at(4000));
    const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
    expect((await login.check(fourth.secret, { userAgent: firefox }, at(5000))).status).toBe('ok');
    expect(bot.sent).toEqual([{ chatId: telegramId, text: BOT_TEXT.evicted('Firefox · Windows', ['Chrome · Android']), button: undefined }]);
  });

  it('counts the page and the bot button of one login as one device (D35, D102)', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
    await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: base, revokeReason: 'LOGOUT' } });

    // Two logins, each finished both by the polling page and by the bot's button: 4 sessions, 2 devices.
    for (const t of [0, 10_000]) {
      const { secret, url: link } = await login.start(at(t));
      await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(t + 1000));
      expect((await login.check(secret, {}, at(t + 2000))).status).toBe('ok');
      expect((await login.handoff(handoffOf(), {}, at(t + 3000))).status).toBe('ok');
    }
    expect(await prisma.session.count({ where: { userId: user.id, revokedAt: null } })).toBe(4);
    expect(bot.sent).toEqual([]);

    // A third login still fits; a fourth closes both sessions of the oldest one.
    for (const t of [20_000, 30_000]) {
      const { secret, url: link } = await login.start(at(t));
      await login.handleUpdate(pressConfirm(`login:${codeOf(link)}`), at(t + 1000));
      expect((await login.check(secret, {}, at(t + 2000))).status).toBe('ok');
    }
    const open = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null } });
    expect(open).toHaveLength(4);
    expect(new Set(open.map((x) => x.loginId)).size).toBe(3);
    expect(open.every((x) => x.createdAt.getTime() >= at(10_000).getTime())).toBe(true);
  });

  describe('Mini App (D137)', () => {
    const PHONE = { userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36' };
    const initData = (user: object = from, when = base) => signInitData('1:test', user, when);
    const open = () => prisma.session.findMany({ where: { user: { telegramId: BigInt(telegramId) }, revokedAt: null } });
    const tokenOf = (r: Awaited<ReturnType<TelegramLoginService['miniApp']>>) => ('token' in r ? r.token : undefined);

    beforeEach(() => prisma.session.deleteMany({ where: { user: { telegramId: BigInt(telegramId) } } }));

    it('creates a new Telegram user and signs them in', async () => {
      const newcomer = telegramId + 2_000_000;
      const result = await login.miniApp(initData({ id: newcomer, first_name: 'Vali' }), undefined, PHONE, at(1000));
      const auth = await new SessionsService(prisma).validate(tokenOf(result)!, at(2000));
      expect(auth?.user).toMatchObject({ telegramId: BigInt(newcomer), displayName: 'Vali', role: 'STUDENT' });
      await prisma.user.delete({ where: { id: auth!.user.id } });
    });

    it('keeps the session of the same person, even with old data, and replaces one of another account', async () => {
      const token = tokenOf(await login.miniApp(initData(), undefined, PHONE, at(1000)));
      expect(await login.miniApp(initData(), token, PHONE, at(INIT_DATA_TTL_MS * 3))).toEqual({ alreadySignedIn: true });
      expect(await open()).toHaveLength(1);

      const other = telegramId + 3_000_000;
      const switched = tokenOf(await login.miniApp(initData({ id: other, first_name: 'Boshqa' }), token, PHONE, at(2000)));
      expect(switched).toBeDefined();
      expect((await new SessionsService(prisma).validate(switched!, at(3000)))?.user.telegramId).toBe(BigInt(other));
      await prisma.user.deleteMany({ where: { telegramId: BigInt(other) } });
    });

    it('counts repeated openings on one phone as one device and closes nothing else (D35)', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
      const sessions = new SessionsService(prisma);
      await sessions.create(user.id, {}, at(0));
      await sessions.create(user.id, {}, at(1));
      for (let i = 0; i < 5; i++) await login.miniApp(initData(), undefined, PHONE, at(1000 + i));
      expect(await open()).toHaveLength(7);
      expect(bot.sent).toEqual([]);
      expect((await sessions.list({ sessionId: '', user }, at(2000))).map((d) => d.device)).toContain('Telegram · Android');
    });

    it('refuses forged and old data, and a blocked user', async () => {
      await expect(login.miniApp(signInitData('2:other', from, base), undefined, PHONE, at(1000))).rejects.toThrow('Invalid Telegram data');
      await expect(login.miniApp(initData(), undefined, PHONE, at(INIT_DATA_TTL_MS + 1000))).rejects.toThrow('Telegram data expired');
      const where = { telegramId: BigInt(telegramId) };
      await prisma.user.update({ where, data: { status: 'BLOCKED' } });
      await expect(login.miniApp(initData(), undefined, PHONE, at(1000))).rejects.toThrow('User is blocked');
      await prisma.user.update({ where, data: { status: 'ACTIVE' } });
      expect(await open()).toHaveLength(0);
    });
  });
});
