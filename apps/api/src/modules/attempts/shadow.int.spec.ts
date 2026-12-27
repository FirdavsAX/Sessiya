// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService } from './attempts.service.js';
import { PracticeService } from './practice.service.js';
import { ShadowService } from './shadow.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('ShadowService (database)', () => {
  let db: DbFixture;
  let practice: PracticeService;
  let shadow: ShadowService;
  let attempts: AttemptsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    attempts = new AttemptsService(db.prisma, testImages(db.prisma));
    const access = new AccessService(db.prisma);
    practice = new PracticeService(db.prisma, access, attempts);
    shadow = new ShadowService(db.prisma, access, attempts);
  });
  afterAll(() => db.cleanup());

  async function setup(withAccess = true) {
    const [user, subject] = await Promise.all([db.user(), db.subject('Anatomiya', 50_000, true)]);
    if (withAccess) await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    const qs = [];
    for (let n = 1; n <= 12; n++) qs.push(await db.question(subject.id, n, [true, false], null, { isSample: n <= 10 }));
    return { user, subject, qs };
  }

  /** A finished Practice that answers the first question correctly */
  async function finishedPractice(userId: string, subjectId: string) {
    const a = await practice.start(userId, subjectId, { count: 10, random: false, instantFeedback: true });
    const view = await attempts.view(userId, a.id);
    const q = view.questions[0]!;
    const right = (await db.prisma.questionOption.findFirstOrThrow({ where: { questionId: q.questionId, isCorrect: true } })).id;
    await attempts.finish(userId, a.id, { answers: [{ questionId: q.questionId, selectedOptionIds: [right] }] });
    return { id: a.id, first: q.questionId, right };
  }

  it('repeats the latest finished Practice: same questions, order and options, nothing chosen, the old answer as a reminder', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const s = await shadow.start(user.id, subject.id);
    const original = await attempts.view(user.id, p.id);
    const view = await attempts.view(user.id, s.id);
    expect(view.mode).toBe('SHADOW');
    // no instant feedback, whatever the Practice had: the key is not sent (D100)
    expect(view.instantFeedback).toBe(false);
    expect(JSON.stringify(view)).not.toContain('correctOptionIds');
    expect(view.questions.map((q) => q.questionId)).toEqual(original.questions.map((q) => q.questionId));
    expect(view.questions.map((q) => q.options.map((o) => o.id))).toEqual(original.questions.map((q) => q.options.map((o) => o.id)));
    expect(view.questions.every((q) => q.selectedOptionIds.length === 0)).toBe(true);
    expect(view.questions[0]!.original).toEqual({ selectedOptionIds: [p.right], selectedPoint: null });
    expect(view.questions[1]!.original).toEqual({ selectedOptionIds: [], selectedPoint: null });
    // starting again continues the same unfinished Shadow
    expect((await shadow.start(user.id, subject.id)).id).toBe(s.id);
  });

  it('finishing scores it, compares with the result it repeats and replaces that result: one stored result', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const s = await shadow.start(user.id, subject.id);
    const view = await attempts.view(user.id, s.id);
    const keys = await db.prisma.questionOption.findMany({ where: { questionId: { in: view.questions.slice(0, 3).map((q) => q.questionId) }, isCorrect: true } });
    const answers = keys.map((k) => ({ questionId: k.questionId, selectedOptionIds: [k.id] }));
    const result = await attempts.finish(user.id, s.id, { answers });
    expect(result.mode).toBe('SHADOW');
    expect(result.status).toBe('COMPLETED');
    expect(result.score).toBe(3.6);
    expect(result.source).toMatchObject({ id: p.id, score: 1.2, maxScore: 12, scorePercent: 10 });
    // the Practice it repeated is gone; the comparison still works from the Shadow itself
    expect(await db.prisma.testAttempt.count({ where: { id: p.id } })).toBe(0);
    expect((await attempts.getResult(user.id, s.id)).source).toMatchObject({ score: 1.2 });
    expect(await db.prisma.testAttempt.count({ where: { userId: user.id, subjectId: subject.id, status: 'COMPLETED' } })).toBe(1);
    expect(await practice.summary(user.id, subject.id)).toMatchObject({ attempts: 2, totalScore: 4.8, last: { id: s.id, mode: 'SHADOW', score: 3.6, fullyCorrect: 3 } });
    expect(await shadow.overview(user.id, subject.id)).toMatchObject({ source: { id: s.id }, inProgressId: null });
  });

  it('a Shadow of a Shadow repeats the same questions and reminds of the latest answers; only the newest result stays', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const ids = (await attempts.view(user.id, p.id)).questions.map((q) => q.questionId);
    const first = await shadow.start(user.id, subject.id);
    await attempts.finish(user.id, first.id, { answers: [] });
    const second = await shadow.start(user.id, subject.id);
    expect(second.id).not.toBe(first.id);
    // unfinished: the old result stays (D49)
    expect((await practice.summary(user.id, subject.id)).last?.id).toBe(first.id);
    const view = await attempts.view(user.id, second.id);
    expect(view.questions.map((q) => q.questionId)).toEqual(ids);
    expect(view.questions[0]!.original).toEqual({ selectedOptionIds: [], selectedPoint: null });
    await attempts.finish(user.id, second.id, { answers: [] });
    expect(await db.prisma.testAttempt.count({ where: { id: { in: [p.id, first.id] } } })).toBe(0);
    expect(await practice.summary(user.id, subject.id)).toMatchObject({ attempts: 3, last: { id: second.id } });
  });

  it('a finished new Practice becomes the source and removes the older results; an unfinished one does not', async () => {
    const { user, subject } = await setup();
    const p1 = await finishedPractice(user.id, subject.id);
    const s = await shadow.start(user.id, subject.id);
    const open = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    expect((await shadow.overview(user.id, subject.id)).source?.id).toBe(p1.id);
    expect((await shadow.overview(user.id, subject.id)).inProgressId).toBe(s.id);
    await attempts.finish(user.id, open.id, { answers: [] });
    expect(await shadow.overview(user.id, subject.id)).toEqual(expect.objectContaining({ source: expect.objectContaining({ id: open.id }), inProgressId: null }));
    expect(await db.prisma.testAttempt.count({ where: { id: { in: [p1.id, s.id] } } })).toBe(0);
    await expect(attempts.view(user.id, s.id)).rejects.toThrow(NotFoundException);
  });

  it('still shows a question a fix replaced after the Practice (D53)', async () => {
    const { user, subject, qs } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const old = qs.find((q) => q.id === p.first)!;
    await db.prisma.question.update({ where: { id: old.id }, data: { status: 'ARCHIVED' } });
    await db.question(subject.id, old.position, [true, false], null, { replacesId: old.id });
    const s = await shadow.start(user.id, subject.id);
    expect((await attempts.view(user.id, s.id)).questions.map((q) => q.questionId)).toContain(old.id);
  });

  it('leaves out a question an admin archived; each kept one is worth the same', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const source = await db.prisma.testAttempt.findUniqueOrThrow({ where: { id: p.id } });
    await db.prisma.question.update({ where: { id: p.first }, data: { status: 'ARCHIVED' } });
    const s = await shadow.start(user.id, subject.id);
    const view = await attempts.view(user.id, s.id);
    expect(view.questions).toHaveLength(9);
    expect(view.questions.map((q) => q.questionId)).not.toContain(p.first);
    const row = await db.prisma.testAttempt.findUniqueOrThrow({ where: { id: s.id } });
    expect(Number(row.maxScore)).toBeCloseTo((Number(source.maxScore) / 10) * 9, 2);
  });

  it('is rejected without a finished Practice, and when access closed for a non-sample source', async () => {
    const { user, subject } = await setup();
    await expect(shadow.start(user.id, subject.id)).rejects.toThrow(BadRequestException);
    // questions 11-12 are not samples
    const a = await practice.start(user.id, subject.id, { range: { from: 11, to: 12 }, random: false, instantFeedback: true });
    await attempts.finish(user.id, a.id, { answers: [] });
    await db.prisma.subjectAccess.updateMany({ where: { userId: user.id, subjectId: subject.id }, data: { revokedAt: new Date() } });
    expect((await shadow.overview(user.id, subject.id)).source).toBeNull();
    await expect(shadow.start(user.id, subject.id)).rejects.toThrow(BadRequestException);
  });

  it('works from the free sample Practice without access', async () => {
    const { user, subject } = await setup(false);
    await expect(shadow.start(user.id, subject.id)).rejects.toThrow(BadRequestException);
    const a = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    await attempts.finish(user.id, a.id, { answers: [] });
    const s = await shadow.start(user.id, subject.id);
    expect((await attempts.view(user.id, s.id)).questions).toHaveLength(10);
  });
});
