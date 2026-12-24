// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API. Attempts are written straight to the database the way
// the test engine starts them (fixed questions and picks instead of random
// ones), answered while open, then submitted or expired by the engine.
import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Prisma } from '../../generated/prisma/client.js';
import { DbFixture } from '../../test/db-fixtures.js';
import { SessionsService } from '../auth/sessions.service.js';
import { hashIdentityCode, newAccessCode, newAccessToken } from '../assessments/assessment-codes.js';
import { AssessmentAttemptsService } from '../assessment-attempts/assessment-attempts.service.js';
import { AssessmentResultsService } from './assessment-results.service.js';
import { finalizeAttempt } from './finalize.js';
import { ANSWER_KEY_DELAY_MS } from './visibility.js';

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;
type Q = Awaited<ReturnType<DbFixture['question']>>;

describe.skipIf(!url)('Assessment grading and results over HTTP', () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  let sessions: SessionsService;
  let results: AssessmentResultsService;
  let engine: AssessmentAttemptsService;
  let subjectId: string;
  let collectionId: string;
  let owner: { id: string; cookie: string };
  let qs: Q[];

  async function call(cookie: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Body; text: string }> {
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = `__Host-sid=${cookie}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  }

  async function person(role: 'STUDENT' | 'TEACHER' | 'ADMIN' = 'STUDENT', name = 'S'): Promise<{ id: string; cookie: string }> {
    const u = await f.user(role, `${name}${Math.random().toString(36).slice(2, 7)}`);
    return { id: u.id, cookie: (await sessions.create(u.id, {})).token };
  }

  /** A running assessment of the three questions, started `startedAgo` minutes ago, `endsIn` minutes from now. */
  async function assessment(opts: { startedAgo?: number; endsIn?: number; duration?: number; createdById?: string; grading?: Pick<Prisma.AssessmentUncheckedCreateInput, 'totalPoints' | 'passPoints' | 'gradeScale'>; rankingEnabled?: boolean } = {}) {
    const { startedAgo = 30, endsIn = 90, duration = 60, createdById = owner.id, grading = { totalPoints: 3 }, rankingEnabled = false } = opts;
    const now = Date.now();
    const a = await f.prisma.assessment.create({
      data: {
        subjectId,
        collectionId,
        title: 'Oraliq nazorat',
        questionCount: 3,
        durationMinutes: duration,
        startsAt: new Date(now - startedAgo * MIN),
        endsAt: new Date(now + endsIn * MIN),
        createdById,
        ...grading,
        rankingEnabled,
        status: 'IN_PROGRESS',
        accessCode: newAccessCode(),
        accessToken: newAccessToken(),
        identityCodeHash: hashIdentityCode('x'.repeat(32), 'AAAA-BBBB'),
        identityCodeHint: 'BBBB',
        publishedAt: new Date(now - startedAgo * MIN - MIN),
      },
    });
    await f.prisma.assessmentQuestion.createMany({ data: qs.map((q, i) => ({ assessmentId: a.id, questionId: q.id, position: i + 1 })) });
    return a;
  }

  /**
   * A participant with an attempt holding the three questions (options
   * reversed, as a shuffle would) and the given picks by question index.
   */
  async function attempt(
    a: { id: string; startsAt: Date; endsAt: Date; durationMinutes: number },
    userId: string,
    picks: (number[] | null)[],
    opts: { joinedAgo?: number } = {},
  ) {
    const joinedAt = new Date(Math.max(Date.now() - (opts.joinedAgo ?? 20) * MIN, a.startsAt.getTime()));
    const startedAt = joinedAt;
    const deadlineAt = new Date(Math.min(startedAt.getTime() + a.durationMinutes * MIN, a.endsAt.getTime()));
    const p = await f.prisma.assessmentParticipant.create({
      data: { assessmentId: a.id, userId, joinedAt, startedAt, deadlineAt },
    });
    const at = await f.prisma.assessmentAttempt.create({
      data: {
        assessmentId: a.id,
        participantId: p.id,
        userId,
        questionCount: 3,
        startedAt,
        deadlineAt,
        questions: {
          create: qs.map((q, i) => ({
            position: i + 1,
            questionId: q.id,
            optionOrder: q.options.map((o) => o.id).reverse(),
            correctOptionIds: q.options.filter((o) => o.isCorrect).map((o) => o.id),
          })),
        },
      },
    });
    // Answers are saved while the attempt is open (the snapshot starts unanswered)
    for (const [i, pick] of picks.entries()) {
      if (!pick) continue;
      await f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: at.id, position: i + 1 } },
        data: { selectedOptionIds: pick.map((k) => qs[i]!.options[k]!.id), answeredAt: new Date() },
      });
    }
    return at;
  }

  /** The participant hands the attempt in through the test engine. */
  async function submit(attempt: { id: string; userId: string }) {
    await engine.submit(attempt.userId, attempt.id);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = 'test';
    f = new DbFixture(url!);
    const { AppModule } = await import('../../app.module.js');
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
    sessions = app.get(SessionsService);
    results = app.get(AssessmentResultsService);
    engine = app.get(AssessmentAttemptsService);
    owner = await person('TEACHER', 'owner');
    subjectId = (await f.subject('Kimyo')).id;
    await f.prisma.assessmentGrant.create({ data: { teacherId: owner.id, subjectId, assignedById: owner.id } });
    // Single answer (2nd right), single answer (1st right), multiple answer (1st and 3rd right)
    qs = [
      await f.question(subjectId, 1, [false, true, false, false], 'Sababi'),
      await f.question(subjectId, 2, [true, false, false]),
      await f.question(subjectId, 3, [true, false, true, false]),
    ];
    collectionId = (
      await f.prisma.collection.create({ data: { subjectId, title: 'Nazorat', createdById: owner.id, purposes: ['ASSESSMENT'], status: 'PUBLISHED' } })
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    await f?.cleanup();
  });

  it('grades a submitted attempt once, from its frozen key, and never changes it', async () => {
    const a = await assessment();
    const s = await person();
    // Q1 right, Q2 wrong, Q3 half (one of two correct)
    const at = await attempt(a, s.id, [[1], [2], [0]]);

    // Still running: nothing is graded
    expect(await f.prisma.$transaction((tx) => finalizeAttempt(tx, at.id))).toBe(false);
    expect(await f.prisma.assessmentResult.count({ where: { attemptId: at.id } })).toBe(0);

    await submit(at);
    const r = await f.prisma.assessmentResult.findUniqueOrThrow({ where: { attemptId: at.id }, include: { questions: { orderBy: { position: 'asc' } } } });
    expect(r).toMatchObject({ totalQuestions: 3, correctCount: 1, incorrectCount: 2, unansweredCount: 0, userId: s.id, assessmentId: a.id });
    expect(Number(r.score)).toBe(1.5);
    expect(Number(r.maxScore)).toBe(3);
    expect(Number(r.scorePercent)).toBe(50);
    expect(r.questions.map((q) => [q.position, Number(q.score), q.isCorrect, q.answered])).toEqual([
      [1, 1, true, true],
      [2, 0, false, true],
      [3, 0.5, false, true],
    ]);

    // Repeated and parallel finalization: one result, unchanged
    const again = await Promise.all(Array.from({ length: 5 }, () => f.prisma.$transaction((tx) => finalizeAttempt(tx, at.id))));
    expect(again.every((x) => x === false)).toBe(true);
    expect(await f.prisma.assessmentResultQuestion.count({ where: { attemptId: at.id } })).toBe(3);
    await submit(at); // a second submit is a no-op

    // The database refuses to change a result
    await expect(f.prisma.assessmentResult.update({ where: { attemptId: at.id }, data: { correctCount: 3 } })).rejects.toThrow();
    await expect(
      f.prisma.assessmentResultQuestion.update({ where: { attemptId_position: { attemptId: at.id, position: 2 } }, data: { isCorrect: true } }),
    ).rejects.toThrow();
  });

  it("grades by the organiser's points, pass mark and grade scale (D138)", async () => {
    const gradeScale = [
      { label: "A'lo", minPercent: 90 },
      { label: 'Yaxshi', minPercent: 70 },
      { label: 'Qoniqarsiz', minPercent: 0 },
    ];
    const a = await assessment({ grading: { totalPoints: 100, passPoints: 70, gradeScale } });
    const [best, half] = [await person(), await person()];
    await submit(await attempt(a, best.id, [[1], [0], [0, 2]]));
    await submit(await attempt(a, half.id, [[1], [2], [0]]));

    // 100 points over 3 questions: 33.33 each, but all correct is exactly 100
    const mine = await call(best.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(mine.body.result).toMatchObject({ score: 100, maxScore: 100, scorePercent: 100, passed: true, grade: "A'lo" });
    expect(mine.body.assessment).toMatchObject({ totalPoints: 100, passPoints: 70, gradeScale });
    const other = await call(half.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(other.body.result).toMatchObject({ score: 50, passed: false, grade: 'Qoniqarsiz' });

    const report = await call(owner.cookie, 'GET', `/assessments/${a.id}/report`);
    expect(report.body.counts).toMatchObject({ graded: 2, passed: 1 });
    expect(report.body.averageScore).toBe(75);
  });

  it('parallel finishing of different attempts grades each once', async () => {
    const a = await assessment();
    const ats = await Promise.all(Array.from({ length: 4 }, async () => attempt(a, (await person()).id, [[1], [0], [0, 2]])));
    await Promise.all(ats.flatMap((at) => [submit(at), submit(at)]));
    const rows = await f.prisma.assessmentResult.findMany({ where: { assessmentId: a.id } });
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => Number(r.scorePercent) === 100 && r.correctCount === 3)).toBe(true);
  });

  it('refuses a result for a running attempt in the database', async () => {
    const a = await assessment();
    const s = await person();
    const at = await attempt(a, s.id, [null, null, null]);
    await expect(
      f.prisma.assessmentResult.create({
        data: { attemptId: at.id, assessmentId: a.id, userId: s.id, totalQuestions: 3, correctCount: 0, incorrectCount: 0, unansweredCount: 3, score: 0, maxScore: 3, scorePercent: 0 },
      }),
    ).rejects.toThrow(/submitted or expired/);
  });

  it('expires an overdue attempt on read and grades its saved answers', async () => {
    const a = await assessment({ duration: 10 });
    const s = await person();
    const at = await attempt(a, s.id, [[1], null, [0, 2]], { joinedAgo: 5 });
    // Read after the deadline and the network allowance
    const later = new Date(at.deadlineAt.getTime() + MIN);
    const mine = await results.myResult(s.id, a.id, later);
    expect(mine).toMatchObject({
      attempt: { status: 'EXPIRED' },
      disclosure: { result: true, answers: false },
      result: { correctCount: 2, incorrectCount: 0, unansweredCount: 1, score: 2, maxScore: 3, scorePercent: 66.67 },
      questions: null,
    });
    const row = await f.prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: at.id } });
    expect(row.finishedAt?.getTime()).toBe(row.deadlineAt.getTime());
    // Over HTTP the stored result comes back unchanged
    const res = await call(s.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(res.body.result).toMatchObject({ correctCount: 2, scorePercent: 66.67 });
  });

  it('never sends the answer key to a participant while the assessment runs', async () => {
    const a = await assessment();
    await f.prisma.assessment.update({ where: { id: a.id }, data: { answerVisibility: 'AFTER_END' } });
    const s = await person();
    const at = await attempt(a, s.id, [[1], [0], [0, 2]]);
    await submit(at);
    const res = await call(s.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(res.body.result.scorePercent).toBe(100);
    expect(res.body.questions).toBeNull();
    expect(res.body.disclosure.answersAvailableAt).toBe(new Date(a.endsAt.getTime() + ANSWER_KEY_DELAY_MS).toISOString());
    for (const q of qs) for (const o of q.options.filter((x) => x.isCorrect)) expect(res.text).not.toContain(o.id);
    const list = await call(s.cookie, 'GET', '/assessment-results');
    for (const q of qs) for (const o of q.options) expect(list.text).not.toContain(o.id);

    // After the end and the margin the key comes with the result
    const after = await results.myResult(s.id, a.id, new Date(a.endsAt.getTime() + ANSWER_KEY_DELAY_MS + 1000));
    expect(after.disclosure.answers).toBe(true);
    expect(after.questions![0]).toMatchObject({
      position: 1,
      questionId: qs[0]!.id,
      explanation: 'Sababi',
      selectedOptionIds: [qs[0]!.options[1]!.id],
      correctOptionIds: [qs[0]!.options[1]!.id],
      isCorrect: true,
      score: 1,
    });
    // Options in the order the participant saw them
    expect(after.questions![0]!.options.map((o) => o.id)).toEqual(qs[0]!.options.map((o) => o.id).reverse());
  });

  it('keeps the score hidden as the organiser chose, separately from the key', async () => {
    const a = await assessment();
    const s = await person();
    await submit(await attempt(a, s.id, [[1], [0], [0, 2]]));

    const settings = await call(owner.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, { resultVisibility: 'AFTER_END' });
    expect(settings.status).toBe(200);
    expect(settings.body).toMatchObject({ resultVisibility: 'AFTER_END', answerVisibility: 'HIDDEN' });
    let mine = await call(s.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(mine.body).toMatchObject({ disclosure: { result: false, resultAvailableAt: a.endsAt.toISOString() }, result: null });
    expect(mine.text).not.toContain('scorePercent');

    await call(owner.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, { resultVisibility: 'HIDDEN', answerVisibility: 'AFTER_END' });
    const late = await results.myResult(s.id, a.id, new Date(a.endsAt.getTime() + 10 * MIN));
    expect(late).toMatchObject({ result: null, questions: null, disclosure: { result: false, answers: false } });

    await call(owner.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, { resultVisibility: 'ON_FINISH', answerVisibility: 'HIDDEN' });
    mine = await call(s.cookie, 'GET', `/assessment-results/${a.id}`);
    expect(mine.body.result.scorePercent).toBe(100);
    const ended = await results.myResult(s.id, a.id, new Date(a.endsAt.getTime() + 10 * MIN));
    expect(ended.questions).toBeNull();

    expect((await call(owner.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, {})).status).toBe(400);
    expect((await call(owner.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, { answerVisibility: 'NOW' })).status).toBe(400);
  });

  it('shows a participant only their own results', async () => {
    const a = await assessment();
    const s1 = await person();
    const s2 = await person();
    const outsider = await person();
    await submit(await attempt(a, s1.id, [[1], [0], [0, 2]]));
    await attempt(a, s2.id, [null, null, null]);

    const list = await call(s2.cookie, 'GET', '/assessment-results');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ assessment: { id: a.id }, attempt: { status: 'IN_PROGRESS' }, result: null });
    expect((await call(outsider.cookie, 'GET', `/assessment-results/${a.id}`)).status).toBe(404);
    expect((await call(outsider.cookie, 'GET', '/assessment-results')).body).toEqual([]);
    expect((await call(null, 'GET', '/assessment-results')).status).toBe(401);
    // Organiser routes are closed to participants
    expect((await call(s1.cookie, 'GET', `/assessments/${a.id}/report`)).status).toBe(403);
    expect((await call(s1.cookie, 'GET', `/assessments/${a.id}/results/${s1.id}`)).status).toBe(403);
  });

  it('gives the owner and admins the report; other teachers get 404', async () => {
    const a = await assessment();
    const [s1, s2, s3, s4, s5] = await Promise.all([person(), person(), person(), person(), person()]);
    await submit(await attempt(a, s1.id, [[1], [0], [0, 2]])); // 3 of 3
    await submit(await attempt(a, s2.id, [[0], [0], [0]])); // 1.5 of 3
    await submit(await attempt(a, s4.id, [[1], [1], null])); // 1 of 3
    await attempt(a, s3.id, [[1], null, null]); // still answering
    const now = new Date();
    await f.prisma.assessmentParticipant.create({ // joined, not started
      data: { assessmentId: a.id, userId: s5.id, joinedAt: now, startedAt: now, deadlineAt: new Date(Math.min(now.getTime() + 60 * MIN, a.endsAt.getTime())) },
    });

    const res = await call(owner.cookie, 'GET', `/assessments/${a.id}/report`);
    expect(res.status).toBe(200);
    const r = res.body;
    expect(r.counts).toEqual({ participants: 5, started: 4, inProgress: 1, submitted: 3, expired: 0, notStarted: 1, graded: 3, passed: null });
    // 100, 50 and 33.33 percent
    expect(r.averagePercent).toBe(61.11);
    expect(r.averageScore).toBe(1.83);
    expect(r.highestPercent).toBe(100);
    expect(r.lowestPercent).toBe(33.33);
    const byUser = new Map(r.participants.map((p: Body) => [p.user.id, p]));
    expect(byUser.get(s1.id)).toMatchObject({ status: 'SUBMITTED', result: { score: 3, scorePercent: 100 } });
    expect(byUser.get(s3.id)).toMatchObject({ status: 'IN_PROGRESS', result: null });
    expect(byUser.get(s5.id)).toMatchObject({ status: 'NOT_STARTED', startedAt: null, result: null });
    expect(r.questions.map((q: Body) => q.questionId)).toEqual(qs.map((q) => q.id));
    expect(r.questions[0]).toMatchObject({ served: 3, answered: 3, correct: 2, incorrect: 1, unanswered: 0, correctPercent: 66.67, averageScore: 0.67 });
    expect(r.questions[2]).toMatchObject({ served: 3, answered: 2, correct: 1, incorrect: 1, unanswered: 1, averageScore: 0.5 });
    // Picks of graded attempts only (the running one is left out)
    expect(r.questions[2].options.map((o: Body) => [o.isCorrect, o.picked])).toEqual([
      [true, 2],
      [false, 0],
      [true, 1],
      [false, 0],
    ]);
    expect(res.text).not.toContain('identityCode');
    expect(res.text).not.toContain(a.accessToken);

    // One participant's answers with the key, even while the assessment runs
    const one = await call(owner.cookie, 'GET', `/assessments/${a.id}/results/${s2.id}`);
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ user: { id: s2.id }, result: { score: 1.5 } });
    expect(one.body.questions[0]).toMatchObject({ correctOptionIds: [qs[0]!.options[1]!.id], isCorrect: false });
    const stranger = await person();
    expect((await call(owner.cookie, 'GET', `/assessments/${a.id}/results/${stranger.id}`)).status).toBe(404);

    const admin = await person('ADMIN');
    expect((await call(admin.cookie, 'GET', `/assessments/${a.id}/report`)).body.counts.participants).toBe(5);
    expect((await call(admin.cookie, 'GET', `/assessments/${a.id}/results/${s1.id}`)).status).toBe(200);

    // Another Authorized Teacher of the same subject, and a teacher without a grant
    const other = await person('TEACHER');
    await f.prisma.assessmentGrant.create({ data: { teacherId: other.id, subjectId, assignedById: owner.id } });
    expect((await call(other.cookie, 'GET', `/assessments/${a.id}/report`)).status).toBe(404);
    expect((await call(other.cookie, 'GET', `/assessments/${a.id}/results/${s1.id}`)).status).toBe(404);
    expect((await call(other.cookie, 'PATCH', `/assessments/${a.id}/result-settings`, { resultVisibility: 'HIDDEN' })).status).toBe(404);
    const plain = await person('TEACHER');
    expect((await call(plain.cookie, 'GET', `/assessments/${a.id}/report`)).status).toBe(404);
    expect((await call(owner.cookie, 'GET', `/assessments/${crypto.randomUUID()}/report`)).status).toBe(404);
  });

  it('an owner who lost the grant loses the results', async () => {
    const t = await person('TEACHER');
    await f.prisma.assessmentGrant.create({ data: { teacherId: t.id, subjectId, assignedById: owner.id } });
    const a = await assessment({ createdById: t.id });
    expect((await call(t.cookie, 'GET', `/assessments/${a.id}/report`)).status).toBe(200);
    await f.prisma.assessmentGrant.delete({ where: { teacherId_subjectId: { teacherId: t.id, subjectId } } });
    expect((await call(t.cookie, 'GET', `/assessments/${a.id}/report`)).status).toBe(403);
  });

  it('counts expired attempts in the report after expiring them', async () => {
    const a = await assessment({ duration: 10 });
    const s = await person();
    const at = await attempt(a, s.id, [[1], [0], null], { joinedAgo: 5 });
    const r = await results.report({ id: owner.id, role: 'TEACHER' }, a.id, new Date(at.deadlineAt.getTime() + MIN));
    expect(r.counts).toMatchObject({ participants: 1, started: 1, expired: 1, inProgress: 0, graded: 1 });
    expect(r.participants[0]!.result).toMatchObject({ correctCount: 2, unansweredCount: 1 });
  });

  it('stays the same after a question is fixed (old version kept)', async () => {
    const a = await assessment();
    const s = await person();
    await submit(await attempt(a, s.id, [[1], [0], [0, 2]]));
    const before = (await call(owner.cookie, 'GET', `/assessments/${a.id}/results/${s.id}`)).body;

    // A fix: a new version with another key replaces the first question (D53)
    const fix = await f.question(subjectId, 100, [true, false, false, false], null, { replacesId: qs[0]!.id });
    await f.prisma.question.update({ where: { id: qs[0]!.id }, data: { status: 'ARCHIVED' } });
    try {
      const after = (await call(owner.cookie, 'GET', `/assessments/${a.id}/results/${s.id}`)).body;
      expect(after).toEqual(before);
      expect(after.questions[0]).toMatchObject({ questionId: qs[0]!.id, text: qs[0]!.text, isCorrect: true });
      const report = (await call(owner.cookie, 'GET', `/assessments/${a.id}/report`)).body;
      expect(report.questions[0]).toMatchObject({ questionId: qs[0]!.id, correct: 1 });
    } finally {
      await f.prisma.question.update({ where: { id: qs[0]!.id }, data: { status: 'PUBLISHED' } });
      await f.prisma.question.update({ where: { id: fix.id }, data: { replacesId: null } });
    }
  });

  describe('ranking (D139)', () => {
    /** Four participants: b and c share a score but c was quicker; d expired unanswered; e never started. */
    async function ranked(opts: Parameters<typeof assessment>[0] = {}) {
      const a = await assessment({ rankingEnabled: true, ...opts });
      const [b, c, d, top, e] = await Promise.all(['B', 'C', 'D', 'T', 'E'].map((n) => person('STUDENT', n)));
      await submit(await attempt(a, b!.id, [[1], [0], null], { joinedAgo: 25 }));
      await submit(await attempt(a, c!.id, [null, [0], [0, 2]], { joinedAgo: 5 }));
      await submit(await attempt(a, top!.id, [[1], [0], [0, 2]], { joinedAgo: 28 }));
      await attempt(a, d!.id, [null, null, null]);
      const joined = new Date(Date.now() - 10 * MIN);
      await f.prisma.assessmentParticipant.create({
        data: { assessmentId: a.id, userId: e!.id, joinedAt: joined, startedAt: joined, deadlineAt: new Date(Math.min(joined.getTime() + a.durationMinutes * MIN, a.endsAt.getTime())) },
      });
      return { a, b: b!, c: c!, d: d!, e: e!, top: top! };
    }
    /** The clock as if the assessment ended `ago` ms ago. */
    const end = (id: string, ago: number) =>
      f.prisma.$executeRaw`UPDATE assessments SET ends_at = ${new Date(Date.now() - ago)}, duration_minutes = 1 WHERE id = ${id}::uuid`;

    it('orders this assessment’s graded participants by score, then by time spent, after the end', async () => {
      const { a, b, c, d, e, top } = await ranked();
      // Another assessment of the same subject does not count here
      const other = await assessment({ rankingEnabled: true });
      await submit(await attempt(other, d.id, [[1], [0], [0, 2]]));

      const early = await call(b.cookie, 'GET', `/assessment-results/${a.id}`);
      expect(early.body.ranking).toMatchObject({ open: false, availableAt: new Date(a.endsAt.getTime() + ANSWER_KEY_DELAY_MS).toISOString() });
      expect((await call(b.cookie, 'GET', `/assessment-results/${a.id}/ranking`)).status).toBe(404);

      const later = new Date(a.endsAt.getTime() + ANSWER_KEY_DELAY_MS);
      const view = await results.ranking(d.id, a.id, { page: 1, limit: 50 }, later);
      const names = await f.prisma.user.findMany({ where: { id: { in: [top.id, c.id, b.id, d.id] } }, select: { id: true, displayName: true } });
      const name = (id: string) => names.find((n) => n.id === id)!.displayName;
      expect(view.items.map((r) => [r.position, r.name, r.score])).toEqual([
        [1, name(top.id), 3],
        [2, name(c.id), 2],
        [3, name(b.id), 2],
        [4, name(d.id), 0],
      ]);
      expect(Object.keys(view.items[0]!).sort()).toEqual(['name', 'photo', 'position', 'score', 'scorePercent']);
      expect(view.me).toMatchObject({ position: 4 });

      // The own row comes even when it is on another page; someone without an attempt has none
      const page = await results.ranking(b.id, a.id, { page: 1, limit: 1 }, later);
      expect(page).toMatchObject({ total: 4, items: [{ position: 1 }], me: { position: 3 } });
      expect((await results.ranking(e.id, a.id, { page: 1, limit: 50 }, later)).me).toBeNull();
      // Not a participant: nothing to see
      await expect(results.ranking(owner.id, a.id, { page: 1, limit: 50 }, later)).rejects.toMatchObject({ status: 404 });

      const report = await call(owner.cookie, 'GET', `/assessments/${a.id}/report`);
      expect(report.body.assessment.rankingEnabled).toBe(true);
      const places = Object.fromEntries(report.body.participants.map((p: Body) => [p.user.id, p.position]));
      expect(places).toMatchObject({ [top.id]: 1, [c.id]: 2, [b.id]: 3, [e.id]: null });
    });

    it('is absent when off, when results are hidden and after a cancellation; blocked users are left out', async () => {
      const off = await ranked({ rankingEnabled: false });
      expect((await call(off.b.cookie, 'GET', `/assessment-results/${off.a.id}`)).body.ranking).toBeNull();
      const later = new Date(off.a.endsAt.getTime() + ANSWER_KEY_DELAY_MS);
      await expect(results.ranking(off.b.id, off.a.id, { page: 1, limit: 50 }, later)).rejects.toMatchObject({ status: 404 });
      const report = await call(owner.cookie, 'GET', `/assessments/${off.a.id}/report`);
      expect(report.body.participants.every((p: Body) => p.position === null)).toBe(true);

      const on = await ranked();
      await f.prisma.user.update({ where: { id: on.top.id }, data: { status: 'BLOCKED' } });
      const after = new Date(on.a.endsAt.getTime() + ANSWER_KEY_DELAY_MS);
      expect((await results.ranking(on.b.id, on.a.id, { page: 1, limit: 50 }, after)).items.map((r) => r.position)).toEqual([1, 2, 3]);
      await f.prisma.assessment.update({ where: { id: on.a.id }, data: { resultVisibility: 'HIDDEN' } });
      expect((await results.myResult(on.b.id, on.a.id, after)).ranking).toBeNull();
      await f.prisma.assessment.update({ where: { id: on.a.id }, data: { resultVisibility: 'ON_FINISH', status: 'CANCELLED', cancelledAt: new Date() } });
      expect((await results.myResult(on.b.id, on.a.id, after)).ranking).toBeNull();
    });

    it('opens over HTTP a minute after the end', async () => {
      const { a, b } = await ranked({ startedAgo: 60, endsIn: 1 });
      await end(a.id, ANSWER_KEY_DELAY_MS + 5000);
      const r = await call(b.cookie, 'GET', `/assessment-results/${a.id}/ranking?limit=2`);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ page: 1, limit: 2, items: [{ position: 1 }, { position: 2 }], me: { position: 3 } });
    });
  });
});
