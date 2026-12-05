// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AllQuestionsService } from './all-questions.service.js';
import { AttemptsService } from './attempts.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AllQuestionsService (database)', () => {
  let db: DbFixture;
  let service: AllQuestionsService;
  let attempts: AttemptsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    attempts = new AttemptsService(db.prisma);
    service = new AllQuestionsService(db.prisma, new AccessService(db.prisma), attempts);
  });
  afterAll(() => db.cleanup());

  async function setup(withAccess: boolean) {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    if (withAccess) await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    const ids: string[] = [];
    for (let n = 1; n <= 5; n++) ids.push((await db.question(subject.id, n, [true, false])).id);
    return { user, subject, ids };
  }

  it('needs access to the subject', async () => {
    const { user, subject } = await setup(false);
    await expect(service.info(user.id, subject.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.start(user.id, subject.id)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows all questions in number order and opens at the saved place', async () => {
    const { user, subject, ids } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const first = await attempts.view(user.id, id);
    expect(first.mode).toBe('ALL_QUESTIONS');
    expect(first.deadlineAt).toBeNull();
    expect(first.instantFeedback).toBe(true);
    expect(first.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(first.startIndex).toBe(0);

    await service.saveProgress(user.id, subject.id, { questionId: ids[3]! });
    expect(await service.info(user.id, subject.id)).toEqual({ questionCount: 5, lastPosition: 4 });
    const again = await service.start(user.id, subject.id);
    expect((await attempts.view(user.id, again.id)).startIndex).toBe(3);
  });

  it('rejects an empty subject and a foreign question', async () => {
    const { user, subject } = await setup(true);
    const other = await db.subject();
    const q = await db.question(other.id, 1, [true, false]);
    await expect(service.saveProgress(user.id, subject.id, { questionId: q.id })).rejects.toThrow();
    await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: other.id, source: 'ADMIN_GRANT' } });
    await db.prisma.question.update({ where: { id: q.id }, data: { status: 'ARCHIVED' } });
    await expect(service.start(user.id, other.id)).rejects.toBeInstanceOf(BadRequestException);
  });
});
