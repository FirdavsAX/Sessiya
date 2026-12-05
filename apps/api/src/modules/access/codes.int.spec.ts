// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from './access.service.js';
import { CodesService } from './codes.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('CodesService (database)', () => {
  let db: DbFixture;
  let codes: CodesService;
  let access: AccessService;

  beforeAll(() => {
    db = new DbFixture(url!);
    codes = new CodesService(db.prisma);
    access = new AccessService(db.prisma);
  });
  afterAll(() => db.cleanup());

  it('makes N unique codes and journals the batch', async () => {
    const [a, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.subject()]);
    const made = await codes.create(a.id, subject.id, { count: 30 });
    expect(new Set(made.map((c) => c.code)).size).toBe(30);
    expect(made.every((c) => c.redeemedAt === null && c.expiresAt === null)).toBe(true);
    const log = await db.prisma.adminAction.findMany({ where: { adminId: a.id } });
    expect(log.map((l) => [l.action, l.targetId, (l.details as { count: number }).count])).toEqual([
      ['CREATE_CODES', subject.id, 30],
    ]);
  });

  it('redeems a code once: purchase, access and who used it', async () => {
    const [a, user, other, subject] = await Promise.all([
      db.user('ADMIN', 'Admin'),
      db.user(),
      db.user('STUDENT', 'Vali'),
      db.subject('Gistologiya', 40_000),
    ]);
    const [c] = await codes.create(a.id, subject.id, { count: 1 });
    const typed = c.code.toLowerCase().replace(/-/g, ' ');
    expect(await codes.redeem(user.id, { code: typed })).toEqual({ subjectId: subject.id, subjectName: subject.name });
    expect(await access.hasAccess(user.id, subject.id)).toBe(true);
    const purchase = await db.prisma.purchase.findFirstOrThrow({ where: { userId: user.id } });
    expect(purchase).toMatchObject({ source: 'ACTIVATION_CODE', amount: 40_000, status: 'PAID' });

    await expect(codes.redeem(other.id, { code: c.code })).rejects.toBeInstanceOf(ConflictException);
    const [used] = await codes.list(subject.id, { status: 'used' });
    expect(used).toMatchObject({ code: c.code, redeemedBy: { id: user.id } });
    expect(await codes.list(subject.id, { status: 'unused' })).toEqual([]);
  });

  it('works once under parallel requests', async () => {
    const [a, subject, ...users] = await Promise.all([db.user('ADMIN', 'Admin'), db.subject(), db.user(), db.user(), db.user()]);
    const [c] = await codes.create(a.id, subject.id, { count: 1 });
    const results = await Promise.allSettled(users.map((u) => codes.redeem(u.id, { code: c.code })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.purchase.count({ where: { subjectId: subject.id } })).toBe(1);
  });

  it('keeps the code unused when the student already has the subject', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c1, c2] = await codes.create(a.id, subject.id, { count: 2 });
    await codes.redeem(user.id, { code: c1.code });
    await expect(codes.redeem(user.id, { code: c2.code })).rejects.toBeInstanceOf(ConflictException);
    expect(await db.prisma.activationCode.findUniqueOrThrow({ where: { id: c2.id } })).toMatchObject({ redeemedAt: null });
  });

  it('refuses expired codes and stops a user after 5 wrong codes', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c] = await codes.create(a.id, subject.id, { count: 1, expiresAt: new Date(Date.now() + 60_000) });
    await db.prisma.activationCode.update({ where: { id: c.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await expect(codes.redeem(user.id, { code: c.code })).rejects.toMatchObject({ status: 410 });
    for (let i = 0; i < 4; i++) {
      await expect(codes.redeem(user.id, { code: 'SES-2222-2222' })).rejects.toBeInstanceOf(NotFoundException);
    }
    const blocked = await codes.redeem(user.id, { code: 'SES-2222-2222' }).catch((e: HttpException) => e);
    expect(blocked).toMatchObject({ status: 429 });
  });
});
