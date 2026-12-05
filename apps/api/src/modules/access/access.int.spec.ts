// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from './access.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AccessService (database)', () => {
  let db: DbFixture;
  let access: AccessService;

  beforeAll(() => {
    db = new DbFixture(url!);
    access = new AccessService(db.prisma);
  });
  afterAll(() => db.cleanup());

  it('answers from subject_access only', async () => {
    const [user, open, revoked, none] = await Promise.all([db.user(), db.subject(), db.subject(), db.subject()]);
    await db.prisma.subjectAccess.createMany({
      data: [
        { userId: user.id, subjectId: open.id, source: 'ADMIN_GRANT' },
        { userId: user.id, subjectId: revoked.id, source: 'ADMIN_GRANT', revokedAt: new Date() },
      ],
    });
    expect(await access.hasAccess(user.id, open.id)).toBe(true);
    expect(await access.hasAccess(user.id, revoked.id)).toBe(false);
    expect(await access.hasAccess(user.id, none.id)).toBe(false);
    expect(await access.subjectIds(user.id)).toEqual([open.id]);

    expect(await access.forMode(user.id, open.id, 'EXAM_SIMULATION')).toBe('FULL');
    // Samples only from a subject listed in the catalog
    await expect(access.forMode(user.id, none.id, 'PRACTICE')).rejects.toThrow(NotFoundException);
    await db.prisma.subject.update({ where: { id: none.id }, data: { isPublished: true } });
    expect(await access.forMode(user.id, none.id, 'PRACTICE')).toBe('SAMPLE');
    await expect(access.forMode(user.id, revoked.id, 'ENDLESS')).rejects.toThrow(ForbiddenException);
  });

  it('keeps one row per user and subject (D16)', async () => {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    const row = { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' as const };
    await db.prisma.subjectAccess.create({ data: row });
    await expect(db.prisma.subjectAccess.create({ data: row })).rejects.toMatchObject({ code: 'P2002' });
  });
});
