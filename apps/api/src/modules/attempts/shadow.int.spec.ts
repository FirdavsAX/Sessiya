// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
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
    attempts = new AttemptsService(db.prisma);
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
    await attempts.finish(userId, a.id, { answers: [{ questionId: q.questionId, selectedOptionIds: [right], answeredAtSeconds: 0 }] });
    return { id: a.id, first: q.questionId, right };
  }

  it('repeats the latest finished Practice: same questions, order and options, original answers and times', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const s = await shadow.start(user.id, subject.id);
    const original = await attempts.view(user.id, p.id);
    const view = await attempts.view(user.id, s.id);
    expect(view.mode).toBe('SHADOW');
    expect(view.instantFeedback).toBe(false);
    expect(view.questions.map((q) => q.questionId)).toEqual(original.questions.map((q) => q.questionId));
    expect(view.questions.map((q) => q.options.map((o) => o.id))).toEqual(original.questions.map((q) => q.options.map((o) => o.id)));
    expect(view.questions[0]!.selectedOptionIds).toEqual([p.right]);
    expect(view.questions[0]!.original).toEqual({ selectedOptionIds: [p.right], answeredAtSeconds: 0 });
    expect(view.questions[1]!.original).toEqual({ selectedOptionIds: [], answeredAtSeconds: null });
    // starting again continues the same unfinished Shadow
    expect((await shadow.start(user.id, subject.id)).id).toBe(s.id);
  });

  it('keeps the Practice untouched, awards no points and reports the source result', async () => {
    const { user, subject } = await setup();
    const p = await finishedPractice(user.id, subject.id);
    const before = await db.prisma.testAttempt.findUniqueOrThrow({ where: { id: p.id }, include: { questions: { orderBy: { position: 'asc' } } } });
    const s = await shadow.start(user.id, subject.id);
    const result = await attempts.finish(user.id, s.id, { answers: [] }); // the student dropped every answer
    expect(result.mode).toBe('SHADOW');
    expect(result.score).toBe(0);
    expect(result.pointsAwarded).toBe(0);
    expect(result.source).toMatchObject({ id: p.id, score: 1.2, maxScore: 12, scorePercent: 10 });
    const after = await db.prisma.testAttempt.findUniqueOrThrow({ where: { id: p.id }, include: { questions: { orderBy: { position: 'asc' } } } });
    expect(after).toEqual(before);
    const overview = await shadow.overview(user.id, subject.id);
    expect(overview).toMatchObject({ source: { id: p.id }, inProgressId: null, result: { id: s.id, score: 0 } });
  });

  it('an unfinished Shadow keeps the old result; a finished one replaces it', async () => {
    const { user, subject } = await setup();
    await finishedPractice(user.id, subject.id);
    const first = await shadow.start(user.id, subject.id);
    await attempts.finish(user.id, first.id, { answers: [] });
    const second = await shadow.start(user.id, subject.id);
    expect(second.id).not.toBe(first.id);
    expect(await db.prisma.testAttempt.count({ where: { id: first.id } })).toBe(1);
    expect((await shadow.overview(user.id, subject.id)).result?.id).toBe(first.id);
    await attempts.finish(user.id, second.id, { answers: [] });
    expect(await db.prisma.testAttempt.count({ where: { id: first.id } })).toBe(0);
    expect((await shadow.overview(user.id, subject.id)).result?.id).toBe(second.id);
  });

  it('a finished new Practice replaces the Shadow and becomes the only source; an unfinished one does not', async () => {
    const { user, subject } = await setup();
    const p1 = await finishedPractice(user.id, subject.id);
    const s = await shadow.start(user.id, subject.id);
    await attempts.finish(user.id, s.id, { answers: [] });
    const open = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    expect((await shadow.overview(user.id, subject.id)).source?.id).toBe(p1.id);
    expect((await shadow.overview(user.id, subject.id)).result?.id).toBe(s.id);
    await attempts.finish(user.id, open.id, { answers: [] });
    const overview = await shadow.overview(user.id, subject.id);
    expect(overview.source?.id).toBe(open.id);
    expect(overview.result).toBeNull();
    expect(await db.prisma.testAttempt.count({ where: { id: s.id } })).toBe(0);
    await expect(attempts.view(user.id, s.id)).rejects.toThrow(NotFoundException);
  });

  it('still shows a question archived after the Practice', async () => {
    const { user, subject, qs } = await setup();
    await finishedPractice(user.id, subject.id);
    await db.prisma.question.update({ where: { id: qs[0]!.id }, data: { status: 'ARCHIVED' } });
    const s = await shadow.start(user.id, subject.id);
    expect((await attempts.view(user.id, s.id)).questions).toHaveLength(10);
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
