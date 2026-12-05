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
    const topic = await db.prisma.topic.create({ data: { subjectId: subject.id, name: 'Mavzu 1', position: 1 } });
    const ids: string[] = [];
    for (let n = 1; n <= 5; n++) ids.push((await db.question(subject.id, n, [true, false], null, { topicId: topic.id })).id);
    return { user, subject, topic, ids };
  }

  it('needs access to the subject', async () => {
    const { user, subject, topic } = await setup(false);
    await expect(service.topics(user.id, subject.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.start(user.id, subject.id, { topicId: topic.id })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows the topic questions in number order and opens at the saved place', async () => {
    const { user, subject, topic, ids } = await setup(true);
    const { id } = await service.start(user.id, subject.id, { topicId: topic.id });
    const first = await attempts.view(user.id, id);
    expect(first.mode).toBe('ALL_QUESTIONS');
    expect(first.deadlineAt).toBeNull();
    expect(first.instantFeedback).toBe(true);
    expect(first.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(first.startIndex).toBe(0);

    await service.saveProgress(user.id, subject.id, { topicId: topic.id, questionId: ids[3]! });
    expect((await service.topics(user.id, subject.id))[0]).toMatchObject({ questionCount: 5, lastPosition: 4 });
    const again = await service.start(user.id, subject.id, { topicId: topic.id });
    expect((await attempts.view(user.id, again.id)).startIndex).toBe(3);
  });

  it('rejects an empty topic and a question from another topic', async () => {
    const { user, subject, ids } = await setup(true);
    const empty = await db.prisma.topic.create({ data: { subjectId: subject.id, name: 'Bo‘sh', position: 2 } });
    await expect(service.start(user.id, subject.id, { topicId: empty.id })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.saveProgress(user.id, subject.id, { topicId: empty.id, questionId: ids[0]! })).rejects.toThrow();
  });
});
