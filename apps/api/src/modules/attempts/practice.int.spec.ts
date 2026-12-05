// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService } from './attempts.service.js';
import { PracticeService } from './practice.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PracticeService (database)', () => {
  let db: DbFixture;
  let practice: PracticeService;
  let attempts: AttemptsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    attempts = new AttemptsService(db.prisma);
    practice = new PracticeService(db.prisma, new AccessService(db.prisma), attempts);
  });
  afterAll(() => db.cleanup());

  async function setup(withAccess: boolean) {
    const [user, subject] = await Promise.all([db.user(), db.subject('Anatomiya', 50_000, true)]);
    if (withAccess) await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    for (let n = 1; n <= 40; n++) await db.question(subject.id, n, [true, false], null, { isSample: n % 4 === 0 });
    return { user, subject };
  }
  const numbers = async (userId: string, id: string) => (await attempts.view(userId, id)).questions.map((q) => q.number);

  it('a number range is given in number order, or shuffled with random', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { range: { from: 26, to: 35 }, random: false, instantFeedback: true });
    expect(await numbers(user.id, a.id)).toEqual([26, 27, 28, 29, 30, 31, 32, 33, 34, 35]);
    const b = await practice.start(user.id, subject.id, { range: { from: 1, to: 40 }, random: true, instantFeedback: true });
    const nums = await numbers(user.id, b.id);
    expect([...nums].sort((x, y) => x - y)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(nums).not.toEqual([...nums].sort((x, y) => x - y));
  });

  it('without a range it picks the chosen count at random from the whole subject', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 20, random: false, instantFeedback: true });
    const nums = await numbers(user.id, a.id);
    expect(nums).toHaveLength(20);
    expect(new Set(nums).size).toBe(20);
    const view = await attempts.view(user.id, a.id);
    expect(view.mode).toBe('PRACTICE');
    expect(view.instantFeedback).toBe(true);
  });

  it('without access only the free samples are served and the attempt is a sample', async () => {
    const { user, subject } = await setup(false);
    const a = await practice.start(user.id, subject.id, { count: 30, random: false, instantFeedback: true });
    expect((await numbers(user.id, a.id)).every((n) => n % 4 === 0)).toBe(true);
    const row = await db.prisma.testAttempt.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.isSample).toBe(true);
  });

  it('a subject hidden from the catalog gives no samples to a student without access', async () => {
    const { user, subject } = await setup(false);
    await db.prisma.subject.update({ where: { id: subject.id }, data: { isPublished: false } });
    await expect(practice.start(user.id, subject.id, { random: false, instantFeedback: true })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('an unfinished attempt stops when access closes; a sample one goes on', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    await db.prisma.subjectAccess.updateMany({ where: { userId: user.id, subjectId: subject.id }, data: { revokedAt: new Date() } });
    const q = (await db.prisma.attemptQuestion.findFirstOrThrow({ where: { attemptId: a.id } })).questionId;
    await expect(attempts.view(user.id, a.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempts.check(user.id, a.id, { questionId: q, selectedOptionIds: [] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempts.finish(user.id, a.id, { answers: [] })).rejects.toBeInstanceOf(ForbiddenException);
    const s = await practice.start(user.id, subject.id, { random: false, instantFeedback: true });
    expect((await attempts.view(user.id, s.id)).questions).toHaveLength(10);
    expect((await attempts.finish(user.id, s.id, { answers: [] })).status).toBe('COMPLETED');
  });

  it('turning feedback off closes /check; an empty range is rejected', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: false });
    const view = await attempts.view(user.id, a.id);
    expect(view.instantFeedback).toBe(false);
    await expect(attempts.check(user.id, a.id, { questionId: view.questions[0]!.questionId, selectedOptionIds: [] })).rejects.toThrow(ForbiddenException);
    await expect(practice.start(user.id, subject.id, { range: { from: 90, to: 95 }, random: false, instantFeedback: true })).rejects.toThrow(BadRequestException);
  });

  it('lists finished practice attempts newest first', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    expect(await practice.history(user.id, subject.id)).toEqual([]);
    await attempts.finish(user.id, a.id, { answers: [] });
    const h = await practice.history(user.id, subject.id);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ id: a.id, totalQuestions: 10, score: 0, maxScore: 12, isSample: false });
  });
});
