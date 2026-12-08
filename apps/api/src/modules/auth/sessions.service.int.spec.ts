// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { PrismaService } from '../../prisma/prisma.service.js';
import { loadEnv } from '../../config/env.js';
import { SessionsService } from './sessions.service.js';
import { ADMIN_SESSION_TTL_MS, LAST_USED_UPDATE_MS, SESSION_TTL_MS } from './session-token.js';

const url = process.env.TEST_DATABASE_URL;
const LAPTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

describe.skipIf(!url)('SessionsService (database)', () => {
  let prisma: PrismaService;
  let sessions: SessionsService;
  let userId: string;

  beforeAll(() => {
    prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
    sessions = new SessionsService(prisma);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    const user = await prisma.user.create({
      data: { telegramId: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)), displayName: 'Test' },
    });
    userId = user.id;
  });
  afterEach(async () => {
    await prisma.user.delete({ where: { id: userId } });
  });

  const active = () => prisma.session.count({ where: { userId, revokedAt: null } });

  it('validates a fresh session and rejects unknown, revoked and expired ones', async () => {
    const now = new Date();
    const { token } = await sessions.create(userId, {}, now);
    const auth = await sessions.validate(token, now);
    expect(auth?.user.id).toBe(userId);

    expect(await sessions.validate('unknown', now)).toBeNull();
    expect(await sessions.validate(token, new Date(now.getTime() + SESSION_TTL_MS))).toBeNull();

    await sessions.revoke(auth!.sessionId);
    expect(await sessions.validate(token)).toBeNull();
    const row = await prisma.session.findUniqueOrThrow({ where: { id: auth!.sessionId } });
    expect(row.revokeReason).toBe('LOGOUT');
  });

  it("gives an admin a day-long session, and ends a student's older session a day after it was made once they become admin (D113)", async () => {
    const now = new Date();
    const later = (ms: number) => new Date(now.getTime() + ms);
    const student = await sessions.create(userId, {}, now);
    expect(student.expiresAt.getTime()).toBe(now.getTime() + SESSION_TTL_MS);

    await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
    const admin = await sessions.create(userId, {}, now);
    expect(admin.expiresAt.getTime()).toBe(now.getTime() + ADMIN_SESSION_TTL_MS);

    expect(await sessions.validate(admin.token, later(ADMIN_SESSION_TTL_MS - 1000))).not.toBeNull();
    expect(await sessions.validate(admin.token, later(ADMIN_SESSION_TTL_MS))).toBeNull();
    // Made as a student: still a day once the role is admin
    expect(await sessions.validate(student.token, later(ADMIN_SESSION_TTL_MS))).toBeNull();
  });

  it('rejects sessions of a blocked user', async () => {
    const { token } = await sessions.create(userId, {});
    await prisma.user.update({ where: { id: userId }, data: { status: 'BLOCKED' } });
    expect(await sessions.validate(token)).toBeNull();
  });

  it('updates last_used_at only after 5 minutes', async () => {
    const t0 = new Date();
    const { token } = await sessions.create(userId, {}, t0);
    const auth = await sessions.validate(token, new Date(t0.getTime() + 60_000));
    let row = await prisma.session.findUniqueOrThrow({ where: { id: auth!.sessionId } });
    expect(row.lastUsedAt.getTime()).toBe(t0.getTime());

    const later = new Date(t0.getTime() + LAST_USED_UPDATE_MS);
    await sessions.validate(token, later);
    row = await prisma.session.findUniqueOrThrow({ where: { id: auth!.sessionId } });
    expect(row.lastUsedAt.getTime()).toBe(later.getTime());
  });

  it('revokes the least recently used session on the 4th login', async () => {
    const base = Date.now();
    const t = (min: number) => new Date(base + min * 60_000);
    const first = await sessions.create(userId, {}, t(0));
    await sessions.create(userId, { userAgent: PHONE }, t(1));
    await sessions.create(userId, {}, t(2));
    // The first session is used again, so the second becomes least recently used.
    await sessions.validate(first.token, t(10));
    const fourth = await sessions.create(userId, {}, t(11));
    expect(fourth.evicted).toEqual(['Chrome · Android']);

    expect(await active()).toBe(3);
    const revoked = await prisma.session.findMany({ where: { userId, revokedAt: { not: null } } });
    expect(revoked).toHaveLength(1);
    expect(revoked[0]?.revokeReason).toBe('SESSION_LIMIT');
    expect(revoked[0]?.createdAt.getTime()).toBe(t(1).getTime());
    expect(await sessions.validate(first.token, t(11))).not.toBeNull();
  });

  it("lists the user's live devices, this one first, without IP or User-Agent", async () => {
    const base = Date.now();
    const t = (min: number) => new Date(base + min * 60_000);
    const laptop = await sessions.create(userId, { userAgent: LAPTOP, ipAddress: '10.0.0.1' }, t(0));
    const phone = await sessions.create(userId, { userAgent: PHONE }, t(1));
    const closed = await sessions.create(userId, {}, t(2));
    const closedAuth = await sessions.validate(closed.token, t(2));
    await sessions.revoke(closedAuth!.sessionId);

    const laptopAuth = (await sessions.validate(laptop.token, t(3)))!;
    const list = await sessions.list(laptopAuth, t(3));
    expect(list.map((d) => [d.device, d.current])).toEqual([
      ['Chrome · Windows', true],
      ['Chrome · Android', false],
    ]);
    expect(Object.keys(list[0]!).sort()).toEqual(['createdAt', 'current', 'device', 'id', 'lastUsedAt']);
    expect(list.find((d) => d.id === closedAuth!.sessionId)).toBeUndefined();
    expect(await sessions.validate(phone.token, t(3))).not.toBeNull();
  });

  it("signs out another device of the user's, but not this one or someone else's", async () => {
    const mine = (await sessions.validate((await sessions.create(userId, {})).token))!;
    const phone = await sessions.create(userId, { userAgent: PHONE });
    const phoneId = (await sessions.validate(phone.token))!.sessionId;

    const other = await prisma.user.create({ data: { telegramId: BigInt(Date.now()) * 1000n + 999n, displayName: 'Other' } });
    try {
      const theirs = (await sessions.validate((await sessions.create(other.id, {})).token))!;
      await expect(sessions.revokeOwn(mine, theirs.sessionId)).rejects.toThrow('Session not found');
      await expect(sessions.revokeOwn(mine, mine.sessionId)).rejects.toThrow();
      expect(await sessions.validateById(theirs.sessionId)).not.toBeNull();
    } finally {
      await prisma.user.delete({ where: { id: other.id } });
    }

    await sessions.revokeOwn(mine, phoneId);
    expect(await sessions.validate(phone.token)).toBeNull();
    expect((await prisma.session.findUniqueOrThrow({ where: { id: phoneId } })).revokeReason).toBe('REVOKED_BY_USER');
    await expect(sessions.revokeOwn(mine, phoneId)).rejects.toThrow('Session not found');
    expect(await sessions.validateById(mine.sessionId)).not.toBeNull();
    expect(await active()).toBe(1);
  });

  it('signs out every other device at once', async () => {
    const mine = (await sessions.validate((await sessions.create(userId, {})).token))!;
    await sessions.create(userId, {});
    await sessions.create(userId, {});
    expect(await sessions.revokeOthers(mine)).toBe(2);
    expect(await active()).toBe(1);
    expect(await sessions.validate((await sessions.create(userId, {})).token)).not.toBeNull();
  });

  it('keeps at most 3 active sessions under parallel logins', async () => {
    await Promise.all(Array.from({ length: 8 }, () => sessions.create(userId, {})));
    expect(await active()).toBe(3);
  });
});
