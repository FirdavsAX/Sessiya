// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and takes assessments over /api/assessment-attempts with session cookies, like the website.
import { StandardSchemaValidationPipe, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { AssessmentStatus } from "../../generated/prisma/client.js";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { assessmentCodePepper, hashIdentityCode, newAccessCode, newAccessToken } from "../assessments/assessment-codes.js";
import { participantTime } from "../participation/participant-time.js";
import { loadEnv } from "../../config/env.js";
import { AssessmentAttemptsService } from "./assessment-attempts.service.js";

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

describe.skipIf(!url)("Assessment attempts over HTTP", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  let sessions: SessionsService;
  let service: AssessmentAttemptsService;
  let subjectId: string;
  let collectionId: string;
  let organiserId: string;
  /** Question id → its option ids and the correct ones */
  const bank = new Map<string, { options: string[]; correct: string[] }>();
  const pepper = assessmentCodePepper(loadEnv({ NODE_ENV: "test", DATABASE_URL: "x" }))!;

  async function call(cookie: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Body; text: string }> {
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = `__Host-sid=${cookie}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  }

  async function person(): Promise<{ id: string; cookie: string }> {
    const u = await f.user("STUDENT", `p${Math.random().toString(36).slice(2, 8)}`);
    return { id: u.id, cookie: (await sessions.create(u.id, {})).token };
  }

  /** A published assessment on the whole bank, times in minutes from now. */
  async function assessment(opts: { startsIn?: number; endsIn?: number; duration?: number; count?: number; status?: AssessmentStatus } = {}) {
    const { startsIn = -1, duration = 60, count = 3, status = "PUBLISHED" } = opts;
    const endsIn = opts.endsIn ?? startsIn + 120;
    const now = Date.now();
    return f.prisma.assessment.create({
      data: {
        subjectId,
        collectionId,
        title: "Oraliq nazorat",
        questionCount: count,
        durationMinutes: duration,
        startsAt: new Date(now + startsIn * MIN),
        endsAt: new Date(now + endsIn * MIN),
        createdById: organiserId,
        status,
        accessCode: newAccessCode(),
        accessToken: newAccessToken(),
        identityCodeHash: hashIdentityCode(pepper, "4FQX-82NK"),
        identityCodeHint: "82NK",
        publishedAt: status === "DRAFT" ? null : new Date(now),
        cancelledAt: status === "CANCELLED" ? new Date(now) : null,
        questions: { create: [...bank.keys()].map((questionId, i) => ({ questionId, position: i + 1 })) },
      },
    });
  }

  /** Registers the user as participation does (D133), `joinedIn` minutes from now. */
  async function join(userId: string, a: { id: string; startsAt: Date; endsAt: Date; durationMinutes: number }, joinedIn = 0) {
    const joinedAt = new Date(Date.now() + joinedIn * MIN);
    const t = participantTime(a, joinedAt)!;
    return f.prisma.assessmentParticipant.create({
      data: { assessmentId: a.id, userId, joinedAt, startedAt: t.startedAt, deadlineAt: t.deadlineAt },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    f = new DbFixture(url!);
    const { AppModule } = await import("../../app.module.js");
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
    sessions = app.get(SessionsService);
    service = app.get(AssessmentAttemptsService);
    organiserId = (await f.user("TEACHER", "organiser")).id;
    subjectId = (await f.subject("Kimyo")).id;
    const keys = [
      [true, false, false, false],
      [false, true, false, false],
      [true, true, false, false],
      [false, false, true, false],
      [false, true, false, true],
      [false, false, false, true],
    ];
    for (const [i, correct] of keys.entries()) {
      const q = await f.question(subjectId, i + 1, correct);
      bank.set(q.id, { options: q.options.map((o) => o.id), correct: q.options.filter((o) => o.isCorrect).map((o) => o.id) });
    }
    collectionId = (
      await f.prisma.collection.create({ data: { subjectId, title: "Nazorat", createdById: organiserId, purposes: ["ASSESSMENT"] } })
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    if (f) {
      const assessment = { subjectId };
      await f.prisma.assessmentResultQuestion.deleteMany({ where: { result: { assessment } } });
      await f.prisma.assessmentResult.deleteMany({ where: { assessment } });
      await f.prisma.assessmentAttemptQuestion.deleteMany({ where: { attempt: { assessment } } });
      await f.prisma.assessmentAttempt.deleteMany({ where: { assessment } });
      await f.prisma.assessmentParticipant.deleteMany({ where: { assessment } });
      await f.prisma.assessment.deleteMany({ where: assessment });
      await f.cleanup();
    }
  });

  it("needs a signed-in participant whose assessment has started", async () => {
    const a = await assessment();
    expect((await call(null, "POST", "/assessment-attempts", { assessmentId: a.id })).status).toBe(401);
    const s = await person();
    const outsider = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(outsider.status).toBe(404);
    expect(outsider.body.code).toBe("NOT_A_PARTICIPANT");
    expect((await call(s.cookie, "POST", "/assessment-attempts", {})).status).toBe(400);

    const early = await assessment({ startsIn: 30 });
    await join(s.id, early);
    const r = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: early.id });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ASSESSMENT_NOT_STARTED");
    expect(await f.prisma.assessmentAttempt.count({ where: { assessmentId: early.id } })).toBe(0);
  });

  it("starts one attempt with the configured number of random questions and no key", async () => {
    const a = await assessment({ count: 4 });
    const s = await person();
    const p = await join(s.id, a, -5);
    const r = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "IN_PROGRESS", questionCount: 4, answeredCount: 0, assessment: { id: a.id } });
    expect(new Date(r.body.deadlineAt).getTime()).toBe(p.deadlineAt.getTime());
    expect(r.body.questions.map((q: Body) => q.position)).toEqual([1, 2, 3, 4]);
    const ids: string[] = r.body.questions.map((q: Body) => q.questionId);
    expect(new Set(ids).size).toBe(4);
    for (const q of r.body.questions) {
      const known = bank.get(q.questionId)!;
      expect(known).toBeDefined();
      expect(q.options.map((o: Body) => o.id).sort()).toEqual([...known.options].sort());
      expect(q.correctCount).toBe(known.correct.length);
      expect(Object.keys(q.options[0]).sort()).toEqual(["id", "text"]);
    }
    for (const leak of ["correctOptionIds", "isCorrect", "explanation", "identityCode"]) expect(r.text).not.toContain(leak);

    // The snapshot in the database: the same questions, order and options, with the key
    const snap = await f.prisma.assessmentAttemptQuestion.findMany({ where: { attemptId: r.body.id }, orderBy: { position: "asc" } });
    expect(snap.map((x) => x.questionId)).toEqual(ids);
    expect(snap.map((x) => x.optionOrder)).toEqual(r.body.questions.map((q: Body) => q.options.map((o: Body) => o.id)));
    for (const x of snap) expect([...x.correctOptionIds].sort()).toEqual([...bank.get(x.questionId)!.correct].sort());

    // Reconnecting gives the same attempt, unchanged
    const again = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(r.body.id);
    expect(again.body.questions).toEqual(r.body.questions);
    const read = await call(s.cookie, "GET", `/assessment-attempts/${r.body.id}`);
    expect(read.status).toBe(200);
    expect(read.body.questions).toEqual(r.body.questions);
  });

  it("makes one attempt of parallel starts", async () => {
    const a = await assessment();
    const s = await person();
    await join(s.id, a);
    const all = await Promise.all(Array.from({ length: 6 }, () => call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id })));
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
    expect(await f.prisma.assessmentAttempt.count({ where: { assessmentId: a.id } })).toBe(1);
    expect(await f.prisma.assessmentAttemptQuestion.count({ where: { attempt: { assessmentId: a.id } } })).toBe(3);
  });

  it("shuffles questions and options per student", async () => {
    const a = await assessment({ count: 6 });
    const orders = new Set<string>();
    const optionOrders = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const s = await person();
      await join(s.id, a);
      const r = await service.start(s.id, a.id);
      orders.add(r.attempt.questions.map((q) => q.questionId).join());
      optionOrders.add(r.attempt.questions.find((q) => q.questionId === [...bank.keys()][0])!.options.map((o) => o.id).join());
    }
    // 6 students: all 720 orders the same by chance is ~1e-14
    expect(orders.size).toBeGreaterThan(1);
    expect(optionOrders.size).toBeGreaterThan(1);
  });

  it("gives a normal participant the full duration and a late one only the time left", async () => {
    // Registered before the start: the time starts with the assessment
    const normal = await assessment({ startsIn: -1, duration: 30, endsIn: 120 });
    const s1 = await person();
    await join(s1.id, normal, -10);
    const r1 = await service.start(s1.id, normal.id);
    expect(r1.attempt.deadlineAt.getTime()).toBe(normal.startsAt.getTime() + 30 * MIN);

    // Joined 50 minutes into a 60-minute window: 10 minutes, not 60
    const late = await assessment({ startsIn: -50, duration: 60, endsIn: 10 });
    const s2 = await person();
    await join(s2.id, late);
    const r2 = await service.start(s2.id, late.id);
    expect(r2.attempt.deadlineAt.getTime()).toBe(late.endsAt.getTime());
    expect(r2.attempt.remainingSeconds).toBeLessThanOrEqual(10 * 60);
    expect(r2.attempt.remainingSeconds).toBeGreaterThan(9 * 60);
  });

  it("refuses a start once the participant's time is over", async () => {
    const a = await assessment({ startsIn: -100, duration: 30, endsIn: 20 });
    const s = await person();
    await join(s.id, a, -90); // 30 minutes from -90: over at -60
    const r = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("TIME_UP");
  });

  it("saves answers as they are given, checks them and keeps them across reconnects", async () => {
    const a = await assessment();
    const s = await person();
    await join(s.id, a);
    const { body: t } = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    const q = t.questions[0];
    const path = `/assessment-attempts/${t.id}/answers/${q.questionId}`;

    const first = await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[0].id] });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ questionId: q.questionId, selectedOptionIds: [q.options[0].id] });
    for (const leak of ["correct\"", "isCorrect", "correctOptionIds"]) expect(first.text).not.toContain(leak);
    const changed = await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[1].id] });
    expect(changed.body.selectedOptionIds).toEqual([q.options[1].id]);
    // The same answer again changes nothing
    expect((await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[1].id] })).status).toBe(200);

    const resumed = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(resumed.body.questions[0].selectedOptionIds).toEqual([q.options[1].id]);
    expect(resumed.body.answeredCount).toBe(1);

    expect((await call(s.cookie, "PUT", path, { selectedOptionIds: [] })).body.selectedOptionIds).toEqual([]);
    expect((await call(s.cookie, "GET", `/assessment-attempts/${t.id}`)).body.answeredCount).toBe(0);

    const foreign = bank.get([...bank.keys()].find((id) => !t.questions.some((x: Body) => x.questionId === id))!)!;
    expect((await call(s.cookie, "PUT", path, { selectedOptionIds: [foreign.options[0]] })).status).toBe(400);
    expect((await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[0].id, q.options[0].id] })).status).toBe(400);
    const tooMany = q.options.slice(0, q.correctCount + 1).map((o: Body) => o.id);
    expect((await call(s.cookie, "PUT", path, { selectedOptionIds: tooMany })).status).toBe(400);
    expect((await call(s.cookie, "PUT", path, { selected: [] })).status).toBe(400);
    const notIn = [...bank.keys()].find((id) => !t.questions.some((x: Body) => x.questionId === id))!;
    const missing = await call(s.cookie, "PUT", `/assessment-attempts/${t.id}/answers/${notIn}`, { selectedOptionIds: [] });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("QUESTION_NOT_IN_ATTEMPT");

    // Someone else's attempt does not exist for them
    const other = await person();
    expect((await call(other.cookie, "GET", `/assessment-attempts/${t.id}`)).status).toBe(404);
    expect((await call(other.cookie, "PUT", path, { selectedOptionIds: [] })).status).toBe(404);
    expect((await call(other.cookie, "POST", `/assessment-attempts/${t.id}/submit`)).status).toBe(404);
  });

  it("submits once and then takes no answer changes", async () => {
    const a = await assessment();
    const s = await person();
    await join(s.id, a);
    const { body: t } = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    const q = t.questions[0];
    const path = `/assessment-attempts/${t.id}/answers/${q.questionId}`;
    await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[0].id] });

    const both = await Promise.all([call(s.cookie, "POST", `/assessment-attempts/${t.id}/submit`), call(s.cookie, "POST", `/assessment-attempts/${t.id}/submit`)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0].body.status).toBe("SUBMITTED");
    expect(both[1].body.finishedAt).toBe(both[0].body.finishedAt);
    expect(both[0].body.remainingSeconds).toBe(0);
    expect(both[0].text).not.toContain("correctOptionIds");
    const again = await call(s.cookie, "POST", `/assessment-attempts/${t.id}/submit`);
    expect(again.body.finishedAt).toBe(both[0].body.finishedAt);

    const late = await call(s.cookie, "PUT", path, { selectedOptionIds: [q.options[1].id] });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("ATTEMPT_SUBMITTED");
    // Starting again returns the submitted attempt, not a new one
    const restart = await call(s.cookie, "POST", "/assessment-attempts", { assessmentId: a.id });
    expect(restart.status).toBe(200);
    expect(restart.body).toMatchObject({ id: t.id, status: "SUBMITTED" });
    expect(restart.body.questions[0].selectedOptionIds).toEqual([q.options[0].id]);

    // The database refuses too
    await expect(
      f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: t.id, position: 1 } },
        data: { selectedOptionIds: [q.options[1].id] },
      }),
    ).rejects.toThrow(/closed for answers/);
    await expect(f.prisma.assessmentAttempt.update({ where: { id: t.id }, data: { status: "IN_PROGRESS", finishedAt: null } })).rejects.toThrow(
      /already finished/,
    );
  });

  it("expires at the deadline on the server's clock, keeping the saved answers", async () => {
    const a = await assessment({ startsIn: -100, duration: 30, endsIn: 20 });
    const s = await person();
    await join(s.id, a, -90);
    // Started and answered 80 minutes ago, inside the participant's time (-90 to -60)
    const past = new Date(Date.now() - 80 * MIN);
    const { attempt } = await service.start(s.id, a.id, past);
    const q = attempt.questions[0]!;
    await f.prisma.$executeRaw`ALTER TABLE assessment_attempt_questions DISABLE TRIGGER assessment_attempt_questions_answer`;
    try {
      await f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: attempt.id, position: 1 } },
        data: { selectedOptionIds: [q.options[0]!.id], answeredAt: past },
      });
    } finally {
      await f.prisma.$executeRaw`ALTER TABLE assessment_attempt_questions ENABLE TRIGGER assessment_attempt_questions_answer`;
    }

    // Nothing ran in the background: the first request closes it, at its deadline
    const read = await call(s.cookie, "GET", `/assessment-attempts/${attempt.id}`);
    expect(read.body).toMatchObject({ status: "EXPIRED", remainingSeconds: 0 });
    expect(new Date(read.body.finishedAt).getTime()).toBe(attempt.deadlineAt.getTime());
    expect(read.body.questions[0].selectedOptionIds).toEqual([q.options[0]!.id]);

    const answer = await call(s.cookie, "PUT", `/assessment-attempts/${attempt.id}/answers/${q.questionId}`, { selectedOptionIds: [] });
    expect(answer.status).toBe(409);
    expect(answer.body.code).toBe("ATTEMPT_EXPIRED");
    // A late submit (a client timer that lies) does not turn it into a submission
    const submit = await call(s.cookie, "POST", `/assessment-attempts/${attempt.id}/submit`);
    expect(submit.status).toBe(200);
    expect(submit.body.status).toBe("EXPIRED");
  });

  it("expires overdue attempts in bulk, and refuses answers past the deadline in the database", async () => {
    const a = await assessment({ startsIn: -100, duration: 30, endsIn: 20 });
    const s = await person();
    await join(s.id, a, -90);
    const { attempt } = await service.start(s.id, a.id, new Date(Date.now() - 80 * MIN));
    // Still IN_PROGRESS in the table, but its time is over: the database will not take an answer
    await expect(
      f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: attempt.id, position: 1 } },
        data: { selectedOptionIds: [] },
      }),
    ).rejects.toThrow(/closed for answers/);
    // ...nor a submission
    await expect(
      f.prisma.assessmentAttempt.update({ where: { id: attempt.id }, data: { status: "SUBMITTED", finishedAt: new Date() } }),
    ).rejects.toThrow(/ran out of time/);
    expect(await service.expireDue({ assessmentId: a.id })).toEqual([attempt.id]);
    expect(await service.expireDue({ assessmentId: a.id })).toEqual([]);
    const row = await f.prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(row.status).toBe("EXPIRED");
    expect(row.finishedAt?.getTime()).toBe(row.deadlineAt.getTime());
  });

  it("stops answers when the assessment is cancelled", async () => {
    const a = await assessment();
    const s = await person();
    await join(s.id, a);
    const { attempt } = await service.start(s.id, a.id);
    await f.prisma.assessment.update({ where: { id: a.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    const q = attempt.questions[0]!;
    const r = await call(s.cookie, "PUT", `/assessment-attempts/${attempt.id}/answers/${q.questionId}`, { selectedOptionIds: [] });
    expect(r.status).toBe(410);
    expect(r.body.code).toBe("ASSESSMENT_CANCELLED");
    expect((await call(s.cookie, "POST", `/assessment-attempts/${attempt.id}/submit`)).status).toBe(410);
  });

  it("keeps the snapshot and the attempt's terms frozen in the database", async () => {
    const a = await assessment();
    const s = await person();
    const p = await join(s.id, a);
    const { attempt } = await service.start(s.id, a.id);
    // A second attempt for the same participant
    await expect(
      f.prisma.assessmentAttempt.create({
        data: { assessmentId: a.id, participantId: p.id, userId: s.id, deadlineAt: p.deadlineAt, questionCount: 1 },
      }),
    ).rejects.toThrow();
    // More time than the participant has
    await expect(f.prisma.assessmentAttempt.update({ where: { id: attempt.id }, data: { deadlineAt: a.endsAt } })).rejects.toThrow(
      /cannot be changed/,
    );
    const first = await f.prisma.assessmentAttemptQuestion.findFirstOrThrow({ where: { attemptId: attempt.id, position: 1 } });
    await expect(
      f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: attempt.id, position: 1 } },
        data: { optionOrder: [...first.optionOrder].reverse() },
      }),
    ).rejects.toThrow(/snapshot cannot be changed/);
    await expect(
      f.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_position: { attemptId: attempt.id, position: 1 } },
        data: { correctOptionIds: first.optionOrder },
      }),
    ).rejects.toThrow();
    // A wrong key or options at insert
    const other = await person();
    const p2 = await join(other.id, a);
    const t2 = await f.prisma.assessmentAttempt.create({
      data: { assessmentId: a.id, participantId: p2.id, userId: other.id, deadlineAt: p2.deadlineAt, questionCount: 1 },
    });
    const [qid, known] = [...bank.entries()][0]!;
    await expect(
      f.prisma.assessmentAttemptQuestion.create({
        data: { attemptId: t2.id, position: 1, questionId: qid, optionOrder: known.options, correctOptionIds: known.options.slice(1, 2).concat(known.options.slice(2, 3)) },
      }),
    ).rejects.toThrow(/does not match/);
    // A participant's deadline is the only one allowed
    const third = await person();
    const p3 = await join(third.id, a);
    await expect(
      f.prisma.assessmentAttempt.create({
        data: { assessmentId: a.id, participantId: p3.id, userId: third.id, deadlineAt: a.endsAt, questionCount: 1 },
      }),
    ).rejects.toThrow(/does not match participant/);
  });
});
