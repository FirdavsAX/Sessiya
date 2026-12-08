// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AttemptsService } from './attempts.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AttemptsService (database)', () => {
  let db: DbFixture;
  let svc: AttemptsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    svc = new AttemptsService(db.prisma);
  });
  afterAll(() => db.cleanup());

  const backdate = (id: string) => db.prisma.testAttempt.update({ where: { id }, data: { startedAt: new Date(Date.now() - 60_000) } });

  async function setup(mode: 'PRACTICE' | 'EXAM_SIMULATION' = 'EXAM_SIMULATION', timeLimitMinutes?: number) {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    await db.grant(user.id, subject.id);
    const single = await db.question(subject.id, 1, [true, false, false]);
    const multi = await db.question(subject.id, 2, [true, true, false, false], 'Izoh');
    const { id } = await svc.start({
      userId: user.id,
      subjectId: subject.id,
      mode,
      questionIds: [single.id, multi.id],
      config: { totalPoints: 2.4, passPercent: 70, ...(timeLimitMinutes ? { timeLimitMinutes } : {}) },
    });
    // A real student takes at least 5 seconds a question; finishing faster gives no points (D114)
    await backdate(id);
    const ids = (q: typeof single) => q.options.filter((o) => o.isCorrect).map((o) => o.id);
    return { user, subject, single, multi, id, ids };
  }

  it('shows shuffled options without correct answers', async () => {
    const { user, id, single } = await setup();
    const view = await svc.view(user.id, id);
    expect(view.questions).toHaveLength(2);
    expect(view.questions[0]!.options.map((o) => o.id).sort()).toEqual(single.options.map((o) => o.id).sort());
    expect(JSON.stringify(view)).not.toContain('isCorrect');
    expect(Math.abs(view.serverTime.getTime() - Date.now())).toBeLessThan(5_000);
    await expect(svc.view((await db.user()).id, id)).rejects.toThrow(NotFoundException);
  });

  it('no longer serves old All Questions attempts (D97)', async () => {
    const { user, subject, single } = await setup();
    const old = await db.prisma.testAttempt.create({
      data: {
        userId: user.id,
        subjectId: subject.id,
        mode: 'ALL_QUESTIONS',
        configSnapshot: { totalPoints: 1.2 },
        totalQuestions: 1,
        maxScore: 1.2,
        questions: { create: [{ position: 1, questionId: single.id, optionOrder: single.options.map((o) => o.id) }] },
      },
    });
    await expect(svc.view(user.id, old.id)).rejects.toThrow(NotFoundException);
    await expect(svc.finish(user.id, old.id, { answers: [] })).rejects.toThrow(NotFoundException);
  });

  it('scores partial credit once and returns the same result on repeat', async () => {
    const { user, id, single, multi, ids } = await setup();
    const answers = [
      { questionId: single.id, selectedOptionIds: ids(single) },
      { questionId: multi.id, selectedOptionIds: [ids(multi)[0]!] },
    ];
    const r = await svc.finish(user.id, id, { answers });
    expect(r).toMatchObject({ status: 'COMPLETED', score: 1.8, maxScore: 2.4, scorePercent: 75, passed: true, pointsAwarded: 1.8 });
    expect(r.questions.map((q) => q.score)).toEqual([1.2, 0.6]);
    const again = await svc.finish(user.id, id, { answers: [] });
    expect(again.score).toBe(1.8);
  });

  it('gives no points for an exam finished faster than 5 seconds a question; the result stays (D114)', async () => {
    const { user, subject, single, multi, ids } = await setup();
    const { id } = await svc.start({
      userId: user.id,
      subjectId: subject.id,
      mode: 'EXAM_SIMULATION',
      questionIds: [single.id, multi.id],
      config: { totalPoints: 2.4, passPercent: 70 },
    });
    const answers = [
      { questionId: single.id, selectedOptionIds: ids(single) },
      { questionId: multi.id, selectedOptionIds: ids(multi) },
    ];
    const r = await svc.finish(user.id, id, { answers });
    expect(r).toMatchObject({ status: 'COMPLETED', score: 2.4, passed: true, pointsAwarded: 0 });
  });

  it('gives points for at most 8 passed exams of a subject a Tashkent day (D114)', async () => {
    const { user, subject, single, multi, ids, id: first } = await setup();
    const answers = [
      { questionId: single.id, selectedOptionIds: ids(single) },
      { questionId: multi.id, selectedOptionIds: ids(multi) },
    ];
    const results = [await svc.finish(user.id, first, { answers })];
    for (let i = 1; i < 9; i++) {
      const { id } = await svc.start({
        userId: user.id,
        subjectId: subject.id,
        mode: 'EXAM_SIMULATION',
        questionIds: [single.id, multi.id],
        config: { totalPoints: 2.4, passPercent: 70 },
      });
      await backdate(id);
      results.push(await svc.finish(user.id, id, { answers }));
    }
    expect(results.map((r) => r.pointsAwarded)).toEqual([2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 0]);
    expect(results.every((r) => r.passed && r.score === 2.4)).toBe(true);
  });

  it('stores every question of a large attempt in one finish', async () => {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    await db.grant(user.id, subject.id);
    const qs = await Promise.all(Array.from({ length: 60 }, (_, k) => db.question(subject.id, k + 1, k % 2 === 0 ? [true, false] : [true, true, false])));
    const { id } = await svc.start({ userId: user.id, subjectId: subject.id, mode: 'PRACTICE', questionIds: qs.map((q) => q.id), config: { totalPoints: 72 } });
    const correct = (q: (typeof qs)[number]) => q.options.filter((o) => o.isCorrect).map((o) => o.id);
    // Answer the first 40: odd ones fully, even ones half; leave 20 unanswered
    const answers = qs.slice(0, 40).map((q, i) => ({ questionId: q.id, selectedOptionIds: i % 2 === 0 ? correct(q) : [correct(q)[0]!] }));
    const r = await svc.finish(user.id, id, { answers });
    expect(r.score).toBe(20 * 1.2 + 20 * 0.6);
    const rows = await db.prisma.attemptQuestion.findMany({ where: { attemptId: id }, orderBy: { position: 'asc' } });
    expect(rows).toHaveLength(60);
    expect(rows[0]).toMatchObject({ selectedOptionIds: correct(qs[0]!), isFullyCorrect: true });
    expect(Number(rows[0]!.score)).toBe(1.2);
    expect(rows[1]).toMatchObject({ selectedOptionIds: [correct(qs[1]!)[0]], isFullyCorrect: false });
    expect(Number(rows[1]!.score)).toBe(0.6);
    expect(rows[59]).toMatchObject({ selectedOptionIds: [], isFullyCorrect: false });
    expect(Number(rows[59]!.score)).toBe(0);
  });

  it('adds no points below the pass mark and keeps real score (D83)', async () => {
    const { user, id, single } = await setup();
    const r = await svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: single.options.filter((o) => !o.isCorrect).map((o) => o.id).slice(0, 1) }] });
    expect(r).toMatchObject({ score: 0, passed: false, pointsAwarded: 0 });
  });

  it('gives no points in Practice (D83)', async () => {
    const { user, id, single, ids } = await setup('PRACTICE');
    const r = await svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: ids(single) }] });
    expect(r.pointsAwarded).toBe(0);
  });

  it('rejects foreign options, duplicates and too many picks', async () => {
    const { user, id, single, multi } = await setup();
    const [a, b] = single.options;
    await expect(svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: [a!.id, b!.id] }] })).rejects.toThrow(BadRequestException);
    await expect(svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: [multi.options[0]!.id] }] })).rejects.toThrow(BadRequestException);
    await expect(
      svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: [] }, { questionId: single.id, selectedOptionIds: [] }] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('closes as EXPIRED without a result after the deadline (D80)', async () => {
    const { user, id, single, ids } = await setup('EXAM_SIMULATION', 25);
    await db.prisma.testAttempt.update({ where: { id }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    const r = await svc.finish(user.id, id, { answers: [{ questionId: single.id, selectedOptionIds: ids(single) }] });
    expect(r).toMatchObject({ status: 'EXPIRED', score: null, scorePercent: null, passed: null, pointsAwarded: 0 });
    const rows = await db.prisma.attemptQuestion.findMany({ where: { attemptId: id } });
    for (const row of rows) expect(row).toMatchObject({ selectedOptionIds: [], score: null, isFullyCorrect: null });
  });

  it('sends the key in practice, never in an exam (D96)', async () => {
    const p = await setup('PRACTICE');
    const multi = (await svc.view(p.user.id, p.id)).questions.find((q) => q.questionId === p.multi.id)!;
    expect(multi.explanation).toBe('Izoh');
    expect([...multi.correctOptionIds!].sort()).toEqual(p.ids(p.multi).sort());
    const e = await setup('EXAM_SIMULATION');
    expect(JSON.stringify(await svc.view(e.user.id, e.id))).not.toContain('correctOptionIds');
  });
});
