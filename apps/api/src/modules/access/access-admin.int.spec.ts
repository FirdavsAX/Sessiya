// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessAdminService } from './access-admin.service.js';
import { SubjectsAdminService } from '../academic/subjects-admin.service.js';
import { UsersAdminService } from '../users/users-admin.service.js';
import { AccessService } from './access.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AccessAdminService (database)', () => {
  let db: DbFixture;
  let admin: AccessAdminService;
  let access: AccessService;
  let subjects: SubjectsAdminService;
  let users: UsersAdminService;

  beforeAll(() => {
    db = new DbFixture(url!);
    admin = new AccessAdminService(db.prisma);
    access = new AccessService(db.prisma);
    subjects = new SubjectsAdminService(db.prisma);
    users = new UsersAdminService(db.prisma);
  });
  afterAll(() => db.cleanup());

  const journal = (targetUserId: string) =>
    db.prisma.adminAction.findMany({ where: { targetUserId }, orderBy: { createdAt: 'asc' } });

  it('opens a subject with a MANUAL purchase at the subject price, and refuses a second time', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject('Fiziologiya', 70_000)]);
    const purchase = await admin.grant(a.id, user.id, { subjectId: subject.id, note: 'naqd' });
    expect(purchase).toMatchObject({ amount: 70_000, source: 'MANUAL', status: 'PAID', createdById: a.id, note: 'naqd' });
    expect(await access.hasAccess(user.id, subject.id)).toBe(true);

    await expect(admin.grant(a.id, user.id, { subjectId: subject.id })).rejects.toBeInstanceOf(ConflictException);
    expect(await db.prisma.purchase.count({ where: { userId: user.id } })).toBe(1);
    expect((await journal(user.id)).map((j) => [j.action, j.targetId])).toEqual([['GRANT_ACCESS', purchase.id]]);
  });

  it('closes and reopens the same access row with a new purchase', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    await admin.grant(a.id, user.id, { subjectId: subject.id, amount: 0 });
    await admin.revoke(a.id, user.id, subject.id, { note: 'xato' });
    expect(await access.hasAccess(user.id, subject.id)).toBe(false);
    await expect(admin.revoke(a.id, user.id, subject.id, {})).rejects.toBeInstanceOf(NotFoundException);

    const second = await admin.grant(a.id, user.id, { subjectId: subject.id, amount: 1000 });
    const rows = await db.prisma.subjectAccess.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ purchaseId: second.id, revokedAt: null, source: 'ADMIN_GRANT' });
    expect((await journal(user.id)).map((j) => j.action)).toEqual(['GRANT_ACCESS', 'REVOKE_ACCESS', 'GRANT_ACCESS']);
  });

  it('refunds the whole purchase once and closes its access in the same step', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const purchase = await admin.grant(a.id, user.id, { subjectId: subject.id });
    const refunded = await admin.refund(a.id, purchase.id, { reason: 'fikridan qaytdi' });
    expect(refunded).toMatchObject({ status: 'REFUNDED', refundedById: a.id, refundReason: 'fikridan qaytdi' });
    expect(await access.hasAccess(user.id, subject.id)).toBe(false);

    await expect(admin.refund(a.id, purchase.id, { reason: 'yana' })).rejects.toBeInstanceOf(ConflictException);
    await expect(
      admin.refund(a.id, '00000000-0000-4000-8000-000000000000', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await journal(user.id)).map((j) => j.action)).toEqual(['GRANT_ACCESS', 'REFUND']);
  });

  it('does not close a newer access when an old purchase is refunded', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const old = await admin.grant(a.id, user.id, { subjectId: subject.id });
    await admin.revoke(a.id, user.id, subject.id, {});
    await admin.grant(a.id, user.id, { subjectId: subject.id });
    await admin.refund(a.id, old.id, { reason: 'eski' });
    expect(await access.hasAccess(user.id, subject.id)).toBe(true);
  });

  it('opens a subject only once under parallel requests', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const results = await Promise.allSettled([1, 2, 3].map(() => admin.grant(a.id, user.id, { subjectId: subject.id })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.purchase.count({ where: { userId: user.id } })).toBe(1);
  });

  it('404s for a missing user or subject', async () => {
    const [a, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.subject()]);
    await expect(
      admin.grant(a.id, '00000000-0000-4000-8000-000000000000', { subjectId: subject.id }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['archived', 'deleted'] as const)(
    'closes access to a %s subject, keeps the purchase, and the card marks the subject',
    async (state) => {
      const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
      const purchase = await admin.grant(a.id, user.id, { subjectId: subject.id });
      await subjects.archive(subject.id, a.id);
      // With a purchase it is history: permanent delete only sets deleted_at
      if (state === 'deleted') expect(await subjects.remove(subject.id, a.id)).toEqual({ id: subject.id, removed: false });
      expect((await users.list({ q: user.telegramId!.toString() }))[0]?._count.subjectAccess).toBe(0);

      await admin.revoke(a.id, user.id, subject.id, { note: 'fan yopildi' });
      const row = await db.prisma.subjectAccess.findUniqueOrThrow({
        where: { userId_subjectId: { userId: user.id, subjectId: subject.id } },
      });
      expect(row.revokedAt).not.toBeNull();
      expect(await db.prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } })).toMatchObject({ status: 'PAID' });
      await expect(admin.revoke(a.id, user.id, subject.id, {})).rejects.toBeInstanceOf(NotFoundException);
      expect((await journal(user.id)).map((j) => j.action)).toEqual(['GRANT_ACCESS', 'REVOKE_ACCESS']);

      const card = await users.card(user.id);
      const marks = { archivedAt: expect.any(Date), deletedAt: state === 'deleted' ? expect.any(Date) : null };
      expect(card.subjectAccess).toMatchObject([{ subject: { id: subject.id, ...marks } }]);
      expect(card.purchases).toMatchObject([{ id: purchase.id, subject: marks }]);
    },
  );
});
