// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, HttpException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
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
    expect(await codes.redeem(user.id, { code: typed, subjectId: subject.id })).toEqual({ subjectId: subject.id, subjectName: subject.name });
    expect(await access.hasAccess(user.id, subject.id)).toBe(true);
    const purchase = await db.prisma.purchase.findFirstOrThrow({ where: { userId: user.id } });
    expect(purchase).toMatchObject({ source: 'ACTIVATION_CODE', amount: 40_000, status: 'PAID' });

    await expect(codes.redeem(other.id, { code: c.code, subjectId: subject.id })).rejects.toBeInstanceOf(ConflictException);
    const [used] = await codes.list(subject.id, { status: 'used' });
    expect(used).toMatchObject({ code: c.code, redeemedBy: { id: user.id } });
    expect(await codes.list(subject.id, { status: 'unused' })).toEqual([]);
  });

  it('works once under parallel requests', async () => {
    const [a, subject, ...users] = await Promise.all([db.user('ADMIN', 'Admin'), db.subject(), db.user(), db.user(), db.user()]);
    const [c] = await codes.create(a.id, subject.id, { count: 1 });
    const results = await Promise.allSettled(users.map((u) => codes.redeem(u.id, { code: c.code, subjectId: subject.id })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.purchase.count({ where: { subjectId: subject.id } })).toBe(1);
  });

  it('keeps the code unused when the student already has the subject', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c1, c2] = await codes.create(a.id, subject.id, { count: 2 });
    await codes.redeem(user.id, { code: c1.code, subjectId: subject.id });
    await expect(codes.redeem(user.id, { code: c2.code, subjectId: subject.id })).rejects.toBeInstanceOf(ConflictException);
    expect(await db.prisma.activationCode.findUniqueOrThrow({ where: { id: c2.id } })).toMatchObject({ redeemedAt: null });
  });

  it('refuses expired codes and stops a user after 5 wrong codes', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c] = await codes.create(a.id, subject.id, { count: 1, expiresAt: new Date(Date.now() + 60_000) });
    await db.prisma.activationCode.update({ where: { id: c.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await expect(codes.redeem(user.id, { code: c.code, subjectId: subject.id })).rejects.toMatchObject({ status: 410 });
    for (let i = 0; i < 4; i++) {
      await expect(codes.redeem(user.id, { code: 'SES-2222-2222', subjectId: subject.id })).rejects.toBeInstanceOf(NotFoundException);
    }
    const blocked = await codes.redeem(user.id, { code: 'SES-2222-2222', subjectId: subject.id }).catch((e: HttpException) => e);
    expect(blocked).toMatchObject({ status: 429 });
  });

  it('lets only 5 of many parallel wrong codes through (security audit L1)', async () => {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => codes.redeem(user.id, { code: 'SES-2222-2222', subjectId: subject.id })),
    );
    const statuses = results.map((r) => (r.status === 'rejected' ? (r.reason as HttpException).getStatus() : 200));
    expect(statuses.filter((s) => s === 404)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
  });

  it('does not count a right code as a wrong one', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    for (let i = 0; i < 4; i++) {
      await expect(codes.redeem(user.id, { code: 'SES-2222-2222', subjectId: subject.id })).rejects.toBeInstanceOf(NotFoundException);
    }
    const [c] = await codes.create(a.id, subject.id, { count: 1 });
    await codes.redeem(user.id, { code: c.code, subjectId: subject.id });
    // Still one wrong try left: the right code took no slot.
    await expect(codes.redeem(user.id, { code: 'SES-2222-2222', subjectId: subject.id })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a code of another subject and opens nothing (D103)', async () => {
    const [a, user, anatomy, histology] = await Promise.all([
      db.user('ADMIN', 'Admin'),
      db.user(),
      db.subject('Anatomiya'),
      db.subject('Gistologiya'),
    ]);
    const [c] = await codes.create(a.id, anatomy.id, { count: 1 });
    await expect(codes.redeem(user.id, { code: c.code, subjectId: histology.id })).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(await access.hasAccess(user.id, histology.id)).toBe(false);
    expect(await access.hasAccess(user.id, anatomy.id)).toBe(false);
    expect(await db.prisma.purchase.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.prisma.activationCode.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ redeemedAt: null });

    await codes.redeem(user.id, { code: c.code, subjectId: anatomy.id });
    expect(await access.hasAccess(user.id, anatomy.id)).toBe(true);
    expect(await access.hasAccess(user.id, histology.id)).toBe(false);
  });

  it('charges the price the code was made with, not today\'s price', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject('Fiziologiya', 40_000)]);
    const [c] = await codes.create(a.id, subject.id, { count: 1 });
    expect(c.priceAmount).toBe(40_000);
    await db.prisma.subject.update({ where: { id: subject.id }, data: { priceAmount: 90_000 } });
    await codes.redeem(user.id, { code: c.code, subjectId: subject.id });
    const purchase = await db.prisma.purchase.findFirstOrThrow({ where: { userId: user.id } });
    expect(purchase.amount).toBe(40_000);
    const [made] = await codes.create(a.id, subject.id, { count: 1 });
    expect(made.priceAmount).toBe(90_000);
  });

  it('revokes unused codes all or none, and a revoked code never opens', async () => {
    const [a, user, other, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.user(), db.subject()]);
    const [c1, c2, c3] = await codes.create(a.id, subject.id, { count: 3 });
    await codes.redeem(other.id, { code: c3.code, subjectId: subject.id });

    // One used code in the list: nothing is revoked.
    await expect(codes.revoke(a.id, { codeIds: [c1.id, c3.id], reason: 'yo\'qoldi' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await db.prisma.activationCode.count({ where: { id: c1.id, revokedAt: { not: null } } })).toBe(0);

    expect(await codes.revoke(a.id, { codeIds: [c1.id, c2.id], reason: 'yo\'qoldi' })).toEqual({ revoked: 2 });
    await expect(codes.revoke(a.id, { codeIds: [c1.id], reason: 'yana' })).rejects.toBeInstanceOf(ConflictException);
    await expect(codes.redeem(user.id, { code: c1.code, subjectId: subject.id })).rejects.toMatchObject({ status: 410 });
    expect(await access.hasAccess(user.id, subject.id)).toBe(false);

    expect((await codes.list(subject.id, { status: 'revoked' })).map((c) => c.id).sort()).toEqual([c1.id, c2.id].sort());
    expect((await codes.list(subject.id, { status: 'unused' })).length).toBe(0);
    const log = await db.prisma.adminAction.findMany({ where: { adminId: a.id, action: 'REVOKE_CODES' } });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ targetId: subject.id, note: "yo'qoldi", details: { count: 2 } });
    expect(JSON.stringify(log[0].details)).not.toContain(c1.code);
  });

  it('extends an expired unused code so it works again; not a used one', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c, used] = await codes.create(a.id, subject.id, { count: 2 });
    await db.prisma.activationCode.update({ where: { id: c.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await expect(codes.redeem(user.id, { code: c.code, subjectId: subject.id })).rejects.toMatchObject({ status: 410 });

    const later = new Date(Date.now() + 86_400_000);
    expect(await codes.setExpiry(a.id, c.id, { expiresAt: later })).toMatchObject({ expiresAt: later });
    await codes.redeem(user.id, { code: c.code, subjectId: subject.id });
    expect(await access.hasAccess(user.id, subject.id)).toBe(true);

    await expect(codes.setExpiry(a.id, c.id, { expiresAt: null })).rejects.toBeInstanceOf(ConflictException);
    expect(await codes.setExpiry(a.id, used.id, { expiresAt: null })).toMatchObject({ expiresAt: null });
    expect(await db.prisma.adminAction.count({ where: { adminId: a.id, action: 'EXTEND_CODE' } })).toBe(2);
  });

  it('never opens a code whose end passes between the check and the write', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const [c] = await codes.create(a.id, subject.id, { count: 1, expiresAt: new Date(Date.now() + 60_000) });
    // Expire it while the request is between its first read and the transaction.
    const original = db.prisma.$transaction.bind(db.prisma);
    const spy = vi.spyOn(db.prisma, '$transaction').mockImplementationOnce(async (...args: unknown[]) => {
      await db.prisma.activationCode.update({ where: { id: c.id }, data: { expiresAt: new Date(Date.now() - 1) } });
      return (original as (...a: unknown[]) => unknown)(...args);
    });
    await expect(codes.redeem(user.id, { code: c.code, subjectId: subject.id })).rejects.toBeInstanceOf(ConflictException);
    spy.mockRestore();
    expect(await access.hasAccess(user.id, subject.id)).toBe(false);
    expect(await db.prisma.purchase.count({ where: { userId: user.id } })).toBe(0);
  });
});
