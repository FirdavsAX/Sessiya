// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService } from './attempts.service.js';
import { EndlessService } from './endless.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('EndlessService (database)', () => {
  let db: DbFixture;
  let service: EndlessService;
  let attempts: AttemptsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    attempts = new AttemptsService(db.prisma, testImages(db.prisma));
    service = new EndlessService(db.prisma, new AccessService(db.prisma), attempts);
  });
  afterAll(() => db.cleanup());

  async function setup(withAccess: boolean) {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    if (withAccess) await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    const qs = [];
    for (let n = 1; n <= 5; n++) qs.push(await db.question(subject.id, n, [true, false]));
    return { user, subject, qs };
  }

  it('needs access to the subject (no samples)', async () => {
    const { user, subject } = await setup(false);
    await expect(service.start(user.id, subject.id)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('serves questions in batches, no time limit, and continues the open run (D116)', async () => {
    const { user, subject } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const empty = await attempts.view(user.id, id);
    expect(empty).toMatchObject({ mode: 'ENDLESS', deadlineAt: null, instantFeedback: true, totalQuestions: 5, questions: [] });
    const batch = await attempts.endlessNext(user.id, id);
    expect(batch.total).toBe(5);
    expect(new Set(batch.questions.map((q) => q.questionId)).size).toBe(5);
    // The view now has the served questions, as they were served
    expect((await attempts.view(user.id, id)).questions).toEqual(batch.questions);
    expect((await service.start(user.id, subject.id)).id).toBe(id);
    expect((await service.overview(user.id, subject.id)).active).toEqual({ id });
  });

  it('serves at most 30 at a time, the next batch only 3 seconds a question later, never one twice (D116)', async () => {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    await db.grant(user.id, subject.id);
    for (let n = 1; n <= 70; n++) await db.question(subject.id, n, [true, false]);
    const { id } = await service.start(user.id, subject.id);
    const t0 = new Date();
    const at = (ms: number) => new Date(t0.getTime() + ms);
    const first = await attempts.endlessNext(user.id, id, t0);
    expect(first.questions).toHaveLength(30);
    expect(first.total).toBe(70);
    await expect(attempts.endlessNext(user.id, id, at(89_000))).rejects.toMatchObject({ status: 429, response: { retryAfterSeconds: 1 } });
    const second = await attempts.endlessNext(user.id, id, at(90_000));
    expect(second.questions).toHaveLength(30);
    const third = await attempts.endlessNext(user.id, id, at(180_000));
    expect(third.questions).toHaveLength(10);
    // The last batch had 10: the next call may come 30 seconds later, and finds nothing new
    expect(await attempts.endlessNext(user.id, id, at(210_000))).toEqual({ questions: [], total: 70 });
    const all = [...first.questions, ...second.questions, ...third.questions].map((q) => q.questionId);
    expect(new Set(all).size).toBe(70);
    for (const q of first.questions) expect(q.correctOptionIds).toHaveLength(1);
  });

  it('opens at most 5 new runs of a subject a Tashkent day (D116)', async () => {
    const { user, subject } = await setup(true);
    for (let i = 0; i < 5; i++) {
      const { id } = await service.start(user.id, subject.id);
      await attempts.finish(user.id, id, { answers: [] });
    }
    await expect(service.start(user.id, subject.id)).rejects.toMatchObject({ status: 429 });
  });

  it('finishes with answered, correct and best streak', async () => {
    const { user, subject, qs } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const view = await attempts.endlessNext(user.id, id);
    const byId = new Map(qs.map((q) => [q.id, q]));
    const pick = (i: number, right: boolean) => {
      const q = byId.get(view.questions[i]!.questionId)!;
      return { questionId: q.id, selectedOptionIds: [q.options.find((o) => o.isCorrect === right)!.id] };
    };
    // right, right, wrong, right; the 5th is never reached
    const r = await attempts.finish(user.id, id, { answers: [pick(0, true), pick(1, true), pick(2, false), pick(3, true)] });
    expect(r).toMatchObject({ status: 'COMPLETED', passed: null, endless: { answered: 4, correct: 3, bestStreak: 2 } });

    const o = await service.overview(user.id, subject.id);
    expect(o.active).toBeNull();
    expect(o.history[0]).toMatchObject({ id, answered: 4, correct: 3, bestStreak: 2 });
    expect((await service.start(user.id, subject.id)).id).not.toBe(id);
  });

  it('accepts answers only to served questions and keeps no question rows after the finish (D99, D116)', async () => {
    const { user, subject, qs } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const ans = (i: number, right: boolean) => ({ questionId: qs[i]!.id, selectedOptionIds: [qs[i]!.options.find((o) => o.isCorrect === right)!.id] });
    await expect(attempts.finish(user.id, id, { answers: [ans(0, true)] })).rejects.toThrow(BadRequestException);
    await attempts.endlessNext(user.id, id);
    await expect(attempts.finish(user.id, id, { answers: [ans(0, true), ans(0, true)] })).rejects.toThrow(BadRequestException);
    // q0 wrong, q1 right, q0 wrong again, q0 right, q2 right, q3 right
    const r = await attempts.finish(user.id, id, { answers: [ans(0, false), ans(1, true), ans(0, false), ans(0, true), ans(2, true), ans(3, true)] });
    expect(r.endless).toEqual({ answered: 6, correct: 4, bestStreak: 3 });
    expect(r.questions).toEqual([]);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: id } })).toBe(0);
    expect((await attempts.view(user.id, id)).questions).toEqual([]);
    await expect(attempts.endlessNext(user.id, id)).rejects.toMatchObject({ status: 409 });
  });
});
