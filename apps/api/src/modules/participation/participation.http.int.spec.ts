// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and calls /api/participations with session cookies, like the website.
import { StandardSchemaValidationPipe, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { AssessmentStatus } from "../../generated/prisma/client.js";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { assessmentCodePepper, hashIdentityCode, newAccessCode, newAccessToken } from "../assessments/assessment-codes.js";
import { loadEnv } from "../../config/env.js";

const url = process.env.TEST_DATABASE_URL;
const IDENTITY = "4FQX-82NK";
const MIN = 60_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

describe.skipIf(!url)("Assessment participation over HTTP", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  let sessions: SessionsService;
  let subjectId: string;
  let collectionId: string;
  let organiserId: string;
  const pepper = assessmentCodePepper(loadEnv({ NODE_ENV: "test", DATABASE_URL: "x" }))!;

  async function call(cookie: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Body; text: string }> {
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = `__Host-sid=${cookie}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  }

  /** A fresh signed-in user: each test gets its own, so rate limits do not carry over. */
  async function person(role: "STUDENT" | "TEACHER" = "STUDENT"): Promise<{ id: string; cookie: string }> {
    const u = await f.user(role, `p${Math.random().toString(36).slice(2, 8)}`);
    return { id: u.id, cookie: (await sessions.create(u.id, {})).token };
  }

  /** An assessment written straight to the database, `startsIn`/`endsIn` minutes from now. */
  async function assessment(opts: { startsIn?: number; endsIn?: number; duration?: number; status?: AssessmentStatus } = {}) {
    const { startsIn = 10, duration = 60, status = "PUBLISHED" } = opts;
    const endsIn = opts.endsIn ?? startsIn + 120;
    const now = Date.now();
    return f.prisma.assessment.create({
      data: {
        subjectId,
        collectionId,
        title: "Yakuniy nazorat",
        questionCount: 1,
        durationMinutes: duration,
        startsAt: new Date(now + startsIn * MIN),
        endsAt: new Date(now + endsIn * MIN),
        createdById: organiserId,
        status,
        accessCode: newAccessCode(),
        accessToken: newAccessToken(),
        identityCodeHash: hashIdentityCode(pepper, IDENTITY),
        identityCodeHint: "82NK",
        publishedAt: status === "DRAFT" ? null : new Date(now),
        cancelledAt: status === "CANCELLED" ? new Date(now) : null,
      },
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
    organiserId = (await f.user("TEACHER", "organiser")).id;
    subjectId = (await f.subject("Fizika")).id;
    await f.question(subjectId, 1, [true, false]);
    collectionId = (
      await f.prisma.collection.create({ data: { subjectId, title: "Nazorat", createdById: organiserId, purposes: ["ASSESSMENT"] } })
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    if (f) {
      await f.prisma.assessmentParticipant.deleteMany({ where: { assessment: { subjectId } } });
      await f.prisma.assessment.deleteMany({ where: { subjectId } });
      await f.cleanup();
    }
  });

  it("needs a signed-in user", async () => {
    const a = await assessment();
    expect((await call(null, "POST", "/participations/lookup", { accessCode: a.accessCode })).status).toBe(401);
    expect((await call(null, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY })).status).toBe(401);
    expect((await call(null, "GET", "/participations")).status).toBe(401);
  });

  it("finds the assessment by its link or typed access code, without its codes", async () => {
    const a = await assessment();
    const s = await person();
    const typed = a.accessCode.toLowerCase().replace("-", " ");
    const byCode = await call(s.cookie, "POST", "/participations/lookup", { accessCode: typed });
    expect(byCode.status).toBe(200);
    expect(byCode.body).toMatchObject({
      assessment: { id: a.id, title: "Yakuniy nazorat", durationMinutes: 60, questionCount: 1, status: "PUBLISHED", subject: { id: subjectId } },
      participation: null,
    });
    const byLink = await call(s.cookie, "POST", "/participations/lookup", { accessToken: a.accessToken });
    expect(byLink.body.assessment.id).toBe(a.id);
    for (const leak of [a.identityCodeHash, a.identityCodeHint, a.accessToken, a.accessCode, "identityCode"]) {
      expect(byCode.text).not.toContain(leak);
    }
  });

  it("validates the request", async () => {
    const a = await assessment();
    const s = await person();
    expect((await call(s.cookie, "POST", "/participations/lookup", {})).status).toBe(400);
    expect((await call(s.cookie, "POST", "/participations/lookup", { accessCode: a.accessCode, accessToken: a.accessToken })).status).toBe(400);
    expect((await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode })).status).toBe(400);
    expect((await call(s.cookie, "POST", "/participations", { accessToken: "short", identityCode: IDENTITY })).status).toBe(400);
    expect((await call(s.cookie, "GET", "/participations/not-a-uuid")).status).toBe(400);
  });

  it("hides drafts and unknown codes", async () => {
    const draft = await assessment({ status: "DRAFT" });
    const s = await person();
    const r = await call(s.cookie, "POST", "/participations/lookup", { accessCode: draft.accessCode });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("ASSESSMENT_NOT_FOUND");
    expect((await call(s.cookie, "POST", "/participations", { accessCode: draft.accessCode, identityCode: IDENTITY })).status).toBe(404);
    expect((await call(s.cookie, "POST", "/participations/lookup", { accessCode: "2222-2222" })).status).toBe(404);
    expect((await call(s.cookie, "POST", "/participations/lookup", { accessCode: "nonsense!" })).status).toBe(404);
  });

  it("refuses a wrong identity code without echoing it, and writes nothing", async () => {
    const a = await assessment();
    const s = await person();
    const r = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: "ZZZZ-9999" });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("IDENTITY_CODE_INVALID");
    expect(r.text).not.toContain("ZZZZ");
    expect(await f.prisma.assessmentParticipant.count({ where: { assessmentId: a.id } })).toBe(0);
  });

  it("stops guessing after 5 wrong codes", async () => {
    const a = await assessment();
    const s = await person();
    for (let i = 0; i < 5; i++) {
      expect((await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: "ZZZZ-9999" })).status).toBe(403);
    }
    const blocked = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY });
    expect(blocked.status).toBe(429);
    expect(blocked.body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("registers before the start; the time starts with the assessment", async () => {
    const a = await assessment({ startsIn: 10 });
    const s = await person();
    const r = await call(s.cookie, "POST", "/participations", { accessToken: a.accessToken, identityCode: "4fqx 82nk" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ state: "WAITING", allottedSeconds: 3600, remainingSeconds: 3600, assessment: { id: a.id } });
    expect(new Date(r.body.startedAt)).toEqual(a.startsAt);
    expect(new Date(r.body.deadlineAt)).toEqual(new Date(a.startsAt.getTime() + 60 * MIN));
    expect(r.text).not.toContain(a.identityCodeHash);
  });

  it("returns the same participation on repeated joins", async () => {
    const a = await assessment();
    const s = await person();
    const first = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY });
    const second = await call(s.cookie, "POST", "/participations", { accessToken: a.accessToken, identityCode: IDENTITY });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.deadlineAt).toBe(first.body.deadlineAt);
    expect(await f.prisma.assessmentParticipant.count({ where: { assessmentId: a.id } })).toBe(1);
  });

  it("makes one participant of parallel joins", async () => {
    const a = await assessment();
    const s = await person();
    const all = await Promise.all(
      Array.from({ length: 6 }, () => call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY })),
    );
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
    expect(await f.prisma.assessmentParticipant.count({ where: { assessmentId: a.id } })).toBe(1);
  });

  it("lets anyone with the codes join, with no list; many people per assessment", async () => {
    const a = await assessment();
    const teacher = await person("TEACHER");
    const student = await person();
    expect((await call(teacher.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY })).status).toBe(201);
    expect((await call(student.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY })).status).toBe(201);
    expect(await f.prisma.assessmentParticipant.count({ where: { assessmentId: a.id } })).toBe(2);
  });

  it("gives the full duration while it fits, and a late joiner only what is left", async () => {
    const roomy = await assessment({ startsIn: -30, endsIn: 120, duration: 60 });
    const late = await assessment({ startsIn: -50, endsIn: 20, duration: 60 });
    const s = await person();
    const r1 = await call(s.cookie, "POST", "/participations", { accessCode: roomy.accessCode, identityCode: IDENTITY });
    expect(r1.status).toBe(201);
    expect(r1.body.state).toBe("ACTIVE");
    expect(r1.body.assessment.status).toBe("IN_PROGRESS");
    expect(r1.body.allottedSeconds).toBe(3600);
    const r2 = await call(s.cookie, "POST", "/participations", { accessCode: late.accessCode, identityCode: IDENTITY });
    expect(r2.status).toBe(201);
    expect(new Date(r2.body.deadlineAt)).toEqual(late.endsAt);
    expect(r2.body.remainingSeconds).toBeLessThanOrEqual(20 * 60);
    expect(r2.body.remainingSeconds).toBeGreaterThan(19 * 60);
  });

  it("refuses joining after the end or a cancelled assessment, but still shows an existing participation", async () => {
    const ended = await assessment({ startsIn: -180, endsIn: -60, duration: 60 });
    const cancelled = await assessment({ status: "CANCELLED" });
    const s = await person();
    const r = await call(s.cookie, "POST", "/participations", { accessCode: ended.accessCode, identityCode: IDENTITY });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ASSESSMENT_ENDED");
    const c = await call(s.cookie, "POST", "/participations", { accessCode: cancelled.accessCode, identityCode: IDENTITY });
    expect(c.status).toBe(410);
    expect(c.body.code).toBe("ASSESSMENT_CANCELLED");
    expect(await f.prisma.assessmentParticipant.count({ where: { assessmentId: { in: [ended.id, cancelled.id] } } })).toBe(0);

    // Joined in time; the assessment has since ended: the same participation comes back
    const a = await assessment({ startsIn: -59, endsIn: 1, duration: 60 });
    expect((await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY })).status).toBe(201);
    await f.prisma.$executeRaw`ALTER TABLE assessment_participants DISABLE TRIGGER assessment_participants_freeze`;
    try {
      await f.prisma.$executeRaw`UPDATE assessments SET starts_at = starts_at - interval '2 hours', ends_at = ends_at - interval '2 hours' WHERE id = ${a.id}::uuid`;
    } finally {
      await f.prisma.$executeRaw`ALTER TABLE assessment_participants ENABLE TRIGGER assessment_participants_freeze`;
    }
    const again = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY });
    expect(again.status).toBe(200);
    expect(again.body.assessment.status).toBe("COMPLETED");
  });

  it("shows a user only their own participations", async () => {
    const a = await assessment();
    const s = await person();
    const other = await person();
    const joined = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY });
    const mine = await call(s.cookie, "GET", `/participations/${a.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.id).toBe(joined.body.id);
    expect((await call(s.cookie, "GET", "/participations")).body.map((p: Body) => p.id)).toEqual([joined.body.id]);
    const theirs = await call(other.cookie, "GET", `/participations/${a.id}`);
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe("NOT_A_PARTICIPANT");
    expect((await call(other.cookie, "GET", "/participations")).body).toEqual([]);
    const look = await call(s.cookie, "POST", "/participations/lookup", { accessCode: a.accessCode });
    expect(look.body.participation.id).toBe(joined.body.id);
  });

  describe("database rules", () => {
    it("allows one participant per user and assessment", async () => {
      const a = await assessment();
      const s = await person();
      const startedAt = a.startsAt;
      const row = { assessmentId: a.id, userId: s.id, joinedAt: new Date(), startedAt, deadlineAt: new Date(startedAt.getTime() + 60 * MIN) };
      await f.prisma.assessmentParticipant.create({ data: row });
      await expect(f.prisma.assessmentParticipant.create({ data: row })).rejects.toMatchObject({ code: "P2002" });
    });

    it("refuses joins the schedule does not allow and keeps rows unchanged", async () => {
      const s = await person();
      const ended = await assessment({ startsIn: -180, endsIn: -60 });
      const now = new Date();
      await expect(
        f.prisma.assessmentParticipant.create({
          data: { assessmentId: ended.id, userId: s.id, joinedAt: now, startedAt: now, deadlineAt: new Date(now.getTime() + MIN) },
        }),
      ).rejects.toThrow(/has ended/);
      const draft = await assessment({ status: "DRAFT" });
      await expect(
        f.prisma.assessmentParticipant.create({
          data: { assessmentId: draft.id, userId: s.id, joinedAt: now, startedAt: draft.startsAt, deadlineAt: new Date(draft.startsAt.getTime() + 60 * MIN) },
        }),
      ).rejects.toThrow(/not open/);
      // More time than the schedule gives
      const a = await assessment({ startsIn: -50, endsIn: 20 });
      await expect(
        f.prisma.assessmentParticipant.create({
          data: { assessmentId: a.id, userId: s.id, joinedAt: now, startedAt: now, deadlineAt: new Date(now.getTime() + 60 * MIN) },
        }),
      ).rejects.toThrow(/does not match/);

      const ok = await call(s.cookie, "POST", "/participations", { accessCode: a.accessCode, identityCode: IDENTITY });
      expect(ok.status).toBe(201);
      await expect(
        f.prisma.assessmentParticipant.update({ where: { id: ok.body.id }, data: { deadlineAt: new Date(Date.now() + 999 * MIN) } }),
      ).rejects.toThrow(/cannot be changed/);
    });
  });
});
