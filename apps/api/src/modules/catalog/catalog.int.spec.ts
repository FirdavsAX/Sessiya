// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { CatalogService } from './catalog.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('CatalogService (database)', () => {
  let db: DbFixture;
  let catalog: CatalogService;

  beforeAll(() => {
    db = new DbFixture(url!);
    catalog = new CatalogService(db.prisma, new AccessService(db.prisma));
  });
  afterAll(() => db.cleanup());

  async function question(subjectId: string, position: number, extra: { topicId?: string; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; isSample?: boolean } = {}) {
    return db.prisma.question.create({
      data: {
        subjectId,
        position,
        type: 'SINGLE_CHOICE',
        status: extra.status ?? 'PUBLISHED',
        text: `Q${position}`,
        contentHash: `${db.tag}-${subjectId}-${position}`,
        topicId: extra.topicId,
        isSample: extra.isSample ?? false,
        options: { create: [{ position: 1, text: 'a', isCorrect: true }, { position: 2, text: 'b', isCorrect: false }] },
      },
    });
  }

  it('lists published subjects of the student university with counts and access', async () => {
    const [student, published, hidden, opened] = await Promise.all([
      db.user(),
      db.subject('Biologiya'),
      db.subject('Yashirin'),
      db.subject('Anatomiya'),
    ]);
    await db.prisma.subject.updateMany({ where: { id: { in: [published.id, opened.id] } }, data: { isPublished: true } });
    await db.profile(student.id);
    const topic = await db.prisma.topic.create({ data: { subjectId: published.id, name: 'Hujayra', position: 1 } });
    await question(published.id, 1, { topicId: topic.id, isSample: true });
    await question(published.id, 2);
    await question(published.id, 3, { status: 'DRAFT' });
    await question(published.id, 4, { status: 'ARCHIVED' });
    await db.prisma.subjectAccess.create({ data: { userId: student.id, subjectId: opened.id, source: 'ADMIN_GRANT' } });

    const list = await catalog.catalog(student.id);
    expect(list.map((s) => s.id)).toEqual([opened.id, published.id]);
    expect(list[1]).toMatchObject({ questionCount: 2, topicCount: 1, hasAccess: false, course: 1, semester: 1 });
    expect(list[0]).toMatchObject({ questionCount: 0, hasAccess: true });
    expect(list.some((s) => s.id === hidden.id)).toBe(false);

    const page = await catalog.subject(student.id, published.id);
    expect(page).toMatchObject({ questionCount: 2, sampleCount: 1, hasAccess: false });
    expect(page.topics).toEqual([{ id: topic.id, name: 'Hujayra', questionCount: 1 }]);
    expect(JSON.stringify(page)).not.toContain('isCorrect');

    await expect(catalog.subject(student.id, hidden.id)).rejects.toThrow(NotFoundException);
  });

  it('keeps an unpublished subject in "my subjects" and its page while access is open', async () => {
    const [student, subject] = await Promise.all([db.user(), db.subject('Kimyo')]);
    await db.prisma.subjectAccess.create({ data: { userId: student.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });

    expect((await catalog.mine(student.id)).map((s) => s.id)).toEqual([subject.id]);
    expect(await catalog.subject(student.id, subject.id)).toMatchObject({ hasAccess: true });

    await db.prisma.subjectAccess.updateMany({ where: { userId: student.id }, data: { revokedAt: new Date() } });
    expect(await catalog.mine(student.id)).toEqual([]);
    await expect(catalog.subject(student.id, subject.id)).rejects.toThrow(NotFoundException);
  });

  it('returns an empty catalog without a profile', async () => {
    expect(await catalog.catalog((await db.user()).id)).toEqual([]);
  });
});
