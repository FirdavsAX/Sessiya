// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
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
    attempts = new AttemptsService(db.prisma);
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

  it('uses every question once, no time limit, and continues the open run', async () => {
    const { user, subject } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const view = await attempts.view(user.id, id);
    expect(view.mode).toBe('ENDLESS');
    expect(view.deadlineAt).toBeNull();
    expect(view.instantFeedback).toBe(true);
    expect(new Set(view.questions.map((q) => q.questionId)).size).toBe(5);
    expect((await service.start(user.id, subject.id)).id).toBe(id);
    expect((await service.overview(user.id, subject.id)).active).toEqual({ id });
  });

  it('finishes with answered, correct and best streak, and no points', async () => {
    const { user, subject, qs } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const view = await attempts.view(user.id, id);
    const byId = new Map(qs.map((q) => [q.id, q]));
    const pick = (i: number, right: boolean) => {
      const q = byId.get(view.questions[i]!.questionId)!;
      return { questionId: q.id, selectedOptionIds: [q.options.find((o) => o.isCorrect === right)!.id] };
    };
    // right, right, wrong, right; the 5th is never reached
    const r = await attempts.finish(user.id, id, { answers: [pick(0, true), pick(1, true), pick(2, false), pick(3, true)] });
    expect(r).toMatchObject({ status: 'COMPLETED', pointsAwarded: 0, passed: null, endless: { answered: 4, correct: 3, bestStreak: 2 } });

    const o = await service.overview(user.id, subject.id);
    expect(o.active).toBeNull();
    expect(o.history[0]).toMatchObject({ id, answered: 4, correct: 3, bestStreak: 2 });
    expect((await service.start(user.id, subject.id)).id).not.toBe(id);
  });

  it('keeps no question rows and sends the key with every question (D99)', async () => {
    const { user, subject, qs } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: id } })).toBe(0);
    const view = await attempts.view(user.id, id);
    expect(view.questions).toHaveLength(5);
    for (const q of view.questions) {
      const src = qs.find((x) => x.id === q.questionId)!;
      expect(q.correctOptionIds).toEqual(src.options.filter((o) => o.isCorrect).map((o) => o.id));
      expect(q.number).toBe(src.position);
    }
  });

  it('counts repeated wrong answers and refuses a solved question again (D99)', async () => {
    const { user, subject, qs } = await setup(true);
    const { id } = await service.start(user.id, subject.id);
    const ans = (i: number, right: boolean) => ({ questionId: qs[i]!.id, selectedOptionIds: [qs[i]!.options.find((o) => o.isCorrect === right)!.id] });
    await expect(attempts.finish(user.id, id, { answers: [ans(0, true), ans(0, true)] })).rejects.toThrow(BadRequestException);
    // q0 wrong, q1 right, q0 wrong again, q0 right, q2 right, q3 right
    const r = await attempts.finish(user.id, id, { answers: [ans(0, false), ans(1, true), ans(0, false), ans(0, true), ans(2, true), ans(3, true)] });
    expect(r.endless).toEqual({ answered: 6, correct: 4, bestStreak: 3 });
    expect(r.questions).toEqual([]);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: id } })).toBe(0);
    expect((await attempts.view(user.id, id)).questions).toEqual([]);
  });

  it('still shows the statistics of a run started before D99', async () => {
    const { user, subject, qs } = await setup(true);
    const old = await db.prisma.testAttempt.create({
      data: {
        userId: user.id,
        subjectId: subject.id,
        mode: 'ENDLESS',
        status: 'COMPLETED',
        configSnapshot: { totalPoints: 2.4 },
        totalQuestions: 2,
        maxScore: 2.4,
        bestStreak: 1,
        finishedAt: new Date(),
        questions: {
          create: [
            { position: 1, questionId: qs[0]!.id, optionOrder: qs[0]!.options.map((o) => o.id), selectedOptionIds: [qs[0]!.options[0]!.id], isFullyCorrect: true, score: 1.2 },
            { position: 2, questionId: qs[1]!.id, optionOrder: qs[1]!.options.map((o) => o.id), isFullyCorrect: false, score: 0 },
          ],
        },
      },
    });
    expect((await attempts.getResult(user.id, old.id)).endless).toEqual({ answered: 1, correct: 1, bestStreak: 1 });
    expect((await service.overview(user.id, subject.id)).history.find((h) => h.id === old.id)).toMatchObject({ answered: 1, correct: 1 });
  });
});
