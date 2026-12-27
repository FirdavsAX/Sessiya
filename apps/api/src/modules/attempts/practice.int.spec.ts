// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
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
    attempts = new AttemptsService(db.prisma, testImages(db.prisma));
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

  it('without a range it picks the chosen count at random from the whole subject, shown in number order (D98)', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 20, random: false, instantFeedback: true });
    const nums = await numbers(user.id, a.id);
    expect(nums).toHaveLength(20);
    expect(new Set(nums).size).toBe(20);
    expect(nums).toEqual([...nums].sort((x, y) => x - y));
    const view = await attempts.view(user.id, a.id);
    expect(view.mode).toBe('PRACTICE');
    expect(view.instantFeedback).toBe(true);
  });

  it('a range and a count together pick that many from the range (D98)', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { range: { from: 11, to: 30 }, count: 5, random: false, instantFeedback: true });
    const nums = await numbers(user.id, a.id);
    expect(nums).toHaveLength(5);
    expect(nums.every((n) => n >= 11 && n <= 30)).toBe(true);
    expect(nums).toEqual([...nums].sort((x, y) => x - y));
    const all = await practice.start(user.id, subject.id, { range: { from: 1, to: 1000 }, random: false, instantFeedback: true });
    expect(await numbers(user.id, all.id)).toHaveLength(40);
  });

  it('more than 200 questions without a count is refused; with a count it starts (D98)', async () => {
    const { user, subject } = await setup(true);
    for (let from = 41; from <= 210; from += 50) {
      await Promise.all(Array.from({ length: Math.min(50, 211 - from) }, (_, k) => db.question(subject.id, from + k, [true, false])));
    }
    await expect(practice.start(user.id, subject.id, { random: false, instantFeedback: true })).rejects.toThrow(BadRequestException);
    await expect(practice.start(user.id, subject.id, { range: { from: 5, to: 300 }, random: false, instantFeedback: true })).rejects.toThrow(BadRequestException);
    const a = await practice.start(user.id, subject.id, { range: { from: 5, to: 300 }, count: 200, random: true, instantFeedback: true });
    expect(await numbers(user.id, a.id)).toHaveLength(200);
  });

  it('sends the answer key only with instant feedback (D96, D98)', async () => {
    const { user, subject } = await setup(true);
    const on = await attempts.view(user.id, (await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true })).id);
    const q = await db.prisma.question.findUniqueOrThrow({ where: { id: on.questions[0]!.questionId }, include: { options: true } });
    expect(on.questions[0]!.correctOptionIds).toEqual(q.options.filter((o) => o.isCorrect).map((o) => o.id));
    expect(on.questions[0]).toHaveProperty('explanation');
    const off = await attempts.view(user.id, (await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: false })).id);
    expect(JSON.stringify(off)).not.toContain('correctOptionIds');
  });

  it('a new Practice closes the unfinished one of the subject as ABANDONED (D98)', async () => {
    const { user, subject } = await setup(true);
    const other = await db.subject('Fiziologiya', 50_000, true);
    await db.grant(user.id, other.id);
    await db.question(other.id, 1, [true, false]);
    const old = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    const elsewhere = await practice.start(user.id, other.id, { random: false, instantFeedback: true });
    const done = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    await attempts.finish(user.id, done.id, { answers: [] });
    await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    const status = async (id: string) => (await db.prisma.testAttempt.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(old.id)).toBe('ABANDONED');
    expect(await status(elsewhere.id)).toBe('IN_PROGRESS');
    expect(await status(done.id)).toBe('COMPLETED');
    const row = await db.prisma.attemptQuestion.findFirstOrThrow({ where: { attemptId: old.id } });
    expect(row.selectedOptionIds).toEqual([]);
    await expect(attempts.finish(user.id, old.id, { answers: [] })).rejects.toThrow(ConflictException);
    expect((await practice.summary(user.id, subject.id)).last?.id).toBe(done.id);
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
    await expect(attempts.view(user.id, a.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempts.finish(user.id, a.id, { answers: [] })).rejects.toBeInstanceOf(ForbiddenException);
    const s = await practice.start(user.id, subject.id, { random: false, instantFeedback: true });
    expect((await attempts.view(user.id, s.id)).questions).toHaveLength(10);
    expect((await attempts.finish(user.id, s.id, { answers: [] })).status).toBe('COMPLETED');
  });

  it('turning feedback off keeps the key back; an empty range is rejected', async () => {
    const { user, subject } = await setup(true);
    const a = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: false });
    const view = await attempts.view(user.id, a.id);
    expect(view.instantFeedback).toBe(false);
    expect(JSON.stringify(view)).not.toContain('correctOptionIds');
    await expect(practice.start(user.id, subject.id, { range: { from: 90, to: 95 }, random: false, instantFeedback: true })).rejects.toThrow(BadRequestException);
  });

  it('keeps a summary, not a history: attempts, total score and only the latest result (D100)', async () => {
    const { user, subject } = await setup(true);
    const first = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    expect(await practice.summary(user.id, subject.id)).toEqual({ attempts: 0, totalScore: 0, last: null });
    const view = await attempts.view(user.id, first.id);
    const q = view.questions[0]!;
    await attempts.finish(user.id, first.id, { answers: [{ questionId: q.questionId, selectedOptionIds: q.correctOptionIds! }] });
    expect(await practice.summary(user.id, subject.id)).toMatchObject({
      attempts: 1,
      totalScore: 1.2,
      last: { id: first.id, mode: 'PRACTICE', totalQuestions: 10, score: 1.2, maxScore: 12, scorePercent: 10, fullyCorrect: 1, partial: 0, wrong: 9 },
    });
    const second = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    const v2 = await attempts.view(user.id, second.id);
    await attempts.finish(user.id, second.id, {
      answers: v2.questions.slice(0, 2).map((x) => ({ questionId: x.questionId, selectedOptionIds: x.correctOptionIds! })),
    });
    expect(await practice.summary(user.id, subject.id)).toMatchObject({ attempts: 2, totalScore: 3.6, last: { id: second.id, score: 2.4, fullyCorrect: 2 } });
    // The older result is gone with its answers
    expect(await db.prisma.testAttempt.count({ where: { id: first.id } })).toBe(0);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: first.id } })).toBe(0);
  });
});
