// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and calls /api/assessments with session cookies, like the website.
import { StandardSchemaValidationPipe, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { QuestionsAdminService } from "../questions/questions-admin.service.js";
import { hashIdentityCode, verifyIdentityCode } from "./assessment-codes.js";

const url = process.env.TEST_DATABASE_URL;
const PEPPER = "dev-only-assessment-code-pepper-not-secret";

interface View {
  id: string;
  status: string;
  code?: string;
  message?: string;
  title: string;
  description: string | null;
  questionCount: number;
  totalPoints: number;
  rankingEnabled: boolean;
  passPoints: number | null;
  gradeScale: { label: string; minPercent: number }[] | null;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  accessCode: string;
  accessLink: string;
  accessToken?: string;
  identityCode?: string;
  identityCodeHint: string;
  identityCodeHash?: string;
  poolSize: number | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  subject: { id: string };
  collection: { id: string };
  createdBy: { id: string };
  items: View[];
  total: number;
}

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

describe.skipIf(!url)("Assessments over HTTP", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  const cookie: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let subjectId: string;
  let q: string[];
  /** Published ASSESSMENT collections: the teacher's (4 questions) and the admin's (3) */
  let teacherCollection: string;
  let adminCollection: string;

  async function call(who: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: View }> {
    const headers: Record<string, string> = {};
    if (who) headers.cookie = `__Host-sid=${cookie[who]}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as View };
  }
  const create = (who: string, extra: Record<string, unknown> = {}) =>
    call(who, "POST", "/assessments", {
      collectionId: teacherCollection,
      title: "Oraliq nazorat",
      questionCount: 3,
      durationMinutes: 30,
      startsAt: at(HOUR),
      endsAt: at(3 * HOUR),
      ...extra,
    });
  /** Moves the window so the assessment is running now (or over, with `over`) */
  const shift = (id: string, over = false) =>
    f.prisma.assessment.update({
      where: { id },
      data: over
        ? { startsAt: new Date(Date.now() - 3 * HOUR), endsAt: new Date(Date.now() - HOUR) }
        : { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) },
    });
  async function collection(who: string, questionIds: string[], purposes = ["ASSESSMENT"]): Promise<string> {
    const c = await call(who, "POST", "/collections", { subjectId, title: "To'plam", purposes, questionIds });
    expect(c.status).toBe(201);
    expect((await call(who, "POST", `/collections/${c.body.id}/publish`)).status).toBe(200);
    return c.body.id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    process.env.WEB_URL = "https://asosan.example";
    f = new DbFixture(url!);
    const { AppModule } = await import("../../app.module.js");
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

    const sessions = app.get(SessionsService);
    for (const [who, role] of [
      ["STUDENT", "STUDENT"],
      ["AGENT", "AGENT"],
      ["TEACHER", "TEACHER"],
      ["TEACHER2", "TEACHER"],
      ["LONE_TEACHER", "TEACHER"],
      ["CREATOR", "TEACHER"],
      ["ADMIN", "ADMIN"],
      ["SUPER_ADMIN", "SUPER_ADMIN"],
    ] as const) {
      const u = await f.user(role, who.toLowerCase().replace("_", ""));
      ids[who] = u.id;
      cookie[who] = (await sessions.create(u.id, {})).token;
    }
    subjectId = (await f.subject("Fizika")).id;
    q = [];
    for (let n = 1; n <= 8; n++) q.push((await f.question(subjectId, n, [true, false])).id);
    // Authorized Teachers (D131): an assessment grant, which also lets them make collections
    for (const who of ["TEACHER", "TEACHER2"]) {
      await f.prisma.assessmentGrant.create({ data: { teacherId: ids[who]!, subjectId, assignedById: ids.ADMIN! } });
    }
    // A Question Creator only (teacher_subjects): collections, but no assessments
    await f.prisma.teacherSubject.create({ data: { teacherId: ids.CREATOR!, subjectId, assignedById: ids.ADMIN! } });
    teacherCollection = await collection("TEACHER", [q[0]!, q[1]!, q[2]!, q[3]!]);
    adminCollection = await collection("ADMIN", [q[4]!, q[5]!, q[6]!]);
  });

  afterAll(async () => {
    await app?.close();
    await f?.cleanup();
  });

  it("lets only admins and assigned teachers create, with codes and a link", async () => {
    expect((await call(null, "GET", "/assessments")).status).toBe(401);
    expect((await create("STUDENT")).status).toBe(403);
    expect((await create("AGENT")).status).toBe(403);
    const lone = await create("LONE_TEACHER");
    expect(lone.status).toBe(403);
    expect(lone.body.code).toBe("ASSESSMENT_NOT_AUTHORIZED");
    const creatorCollection = await collection("CREATOR", [q[0]!]);
    const creator = await create("CREATOR", { collectionId: creatorCollection, questionCount: 1 });
    expect(creator.status).toBe(403);
    expect(creator.body.code).toBe("ASSESSMENT_NOT_AUTHORIZED");

    const r = await create("TEACHER", { description: "  " });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "DRAFT", questionCount: 3, durationMinutes: 30, description: null, poolSize: null });
    expect(r.body.createdBy.id).toBe(ids.TEACHER);
    expect(r.body.subject.id).toBe(subjectId);
    expect(r.body.accessCode).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect(r.body.accessLink).toMatch(/^https:\/\/asosan\.example\/assessments\/join\/[\w-]{22}$/);
    // The identity code is separate from the access code, shown once, stored only as a hash
    expect(r.body.identityCode).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect(r.body.identityCode).not.toBe(r.body.accessCode);
    expect(r.body.identityCodeHint).toBe(r.body.identityCode!.replace("-", "").slice(-4));
    expect(r.body.identityCodeHash).toBeUndefined();
    expect(r.body.accessToken).toBeUndefined();
    const row = await f.prisma.assessment.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row.identityCodeHash).toBe(hashIdentityCode(PEPPER, r.body.identityCode!));
    expect(verifyIdentityCode(PEPPER, r.body.identityCode!.toLowerCase().replace("-", " "), row.identityCodeHash)).toBe(true);
    expect(JSON.stringify(row)).not.toContain(r.body.identityCode!);
    // Reading it again never shows the identity code
    expect((await call("TEACHER", "GET", `/assessments/${r.body.id}`)).body.identityCode).toBeUndefined();

    expect((await create("ADMIN", { collectionId: adminCollection })).status).toBe(201);
    expect((await create("SUPER_ADMIN")).status).toBe(201);
  });

  it("lists the collections a new assessment can use", async () => {
    type Usable = { id: string; liveQuestionCount: number }[];
    const prep = await collection("ADMIN", [q[7]!], ["PREPARATION"]);
    const teacher = (await call("TEACHER", "GET", "/assessments/collections")).body as unknown as Usable;
    // Any published ASSESSMENT collection of the subject, whoever made it
    expect(teacher.map((c) => c.id)).toEqual(expect.arrayContaining([teacherCollection, adminCollection]));
    expect(teacher.some((c) => c.id === prep)).toBe(false);
    expect(teacher.find((c) => c.id === teacherCollection)!.liveQuestionCount).toBe(4);
    // A Question Creator runs no assessments
    expect((await call("CREATOR", "GET", "/assessments/collections")).body).toEqual([]);
    expect((await call("STUDENT", "GET", "/assessments/collections")).status).toBe(403);
  });

  it("validates the collection, question count and schedule", async () => {
    const tooMany = await create("TEACHER", { questionCount: 5 });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.code).toBe("QUESTION_COUNT_TOO_HIGH");
    expect((await create("TEACHER", { questionCount: 4 })).status).toBe(201);
    expect((await create("TEACHER", { questionCount: 0 })).status).toBe(400);
    expect((await create("TEACHER", { durationMinutes: 0 })).status).toBe(400);
    expect((await create("TEACHER", { title: "  " })).status).toBe(400);
    expect((await create("TEACHER", { startsAt: "tomorrow" })).status).toBe(400);
    // The window must fit one full attempt
    expect((await create("TEACHER", { durationMinutes: 180, startsAt: at(HOUR), endsAt: at(3 * HOUR) })).status).toBe(400);
    expect((await create("TEACHER", { endsAt: at(-HOUR), startsAt: at(-3 * HOUR) })).body.code).toBe("SCHEDULE_PASSED");

    // Preparation-only and draft collections cannot be used
    const prep = await collection("TEACHER", [q[0]!], ["PREPARATION"]);
    expect((await create("TEACHER", { collectionId: prep })).body.code).toBe("COLLECTION_NOT_USABLE");
    const draft = await call("TEACHER", "POST", "/collections", { subjectId, title: "D", purposes: ["ASSESSMENT"], questionIds: [q[0]] });
    expect((await create("TEACHER", { collectionId: draft.body.id, questionCount: 1 })).body.code).toBe("COLLECTION_NOT_USABLE");
    // Any published ASSESSMENT collection of the subject will do, whoever made it (D131)
    const other = await create("TEACHER2", { questionCount: 1 });
    expect(other.status).toBe(201);
    expect(other.body.createdBy.id).toBe(ids.TEACHER2);
    expect((await create("TEACHER", { collectionId: "00000000-0000-4000-8000-000000000000" })).status).toBe(404);
  });

  it("keeps a teacher to their own assessments; admins see all", async () => {
    const mine = await create("TEACHER", { title: "Faqat menga" });
    const id = mine.body.id;
    expect((await call("TEACHER2", "GET", `/assessments/${id}`)).status).toBe(404);
    expect((await call("TEACHER2", "PATCH", `/assessments/${id}`, { title: "X" })).status).toBe(404);
    expect((await call("TEACHER2", "POST", `/assessments/${id}/publish`)).status).toBe(404);
    expect((await call("ADMIN", "PATCH", `/assessments/${id}`, { title: "Admin tuzatdi" })).body.title).toBe("Admin tuzatdi");

    const list2 = await call("TEACHER2", "GET", `/assessments?subjectId=${subjectId}`);
    expect(list2.body.items.some((a) => a.id === id)).toBe(false);
    const list1 = await call("TEACHER", "GET", `/assessments?subjectId=${subjectId}&status=DRAFT`);
    expect(list1.body.items.length).toBeGreaterThan(0);
    expect(list1.body.items.every((a) => a.createdBy.id === ids.TEACHER && a.status === "DRAFT")).toBe(true);
    const all = await call("ADMIN", "GET", `/assessments?subjectId=${subjectId}`);
    expect(all.body.items.some((a) => a.createdBy.id === ids.TEACHER)).toBe(true);
    expect(all.body.items.some((a) => a.createdBy.id === ids.ADMIN)).toBe(true);

    // Taking the grant away takes the rights away at once
    await f.prisma.assessmentGrant.delete({ where: { teacherId_subjectId: { teacherId: ids.TEACHER!, subjectId } } });
    try {
      const r = await call("TEACHER", "GET", `/assessments/${id}`);
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("ASSESSMENT_NOT_AUTHORIZED");
      expect((await call("TEACHER", "GET", "/assessments")).body.items).toEqual([]);
    } finally {
      await f.prisma.assessmentGrant.create({ data: { teacherId: ids.TEACHER!, subjectId, assignedById: ids.ADMIN! } });
    }
  });

  it("publishes with a frozen question pool that collection edits do not reach", async () => {
    const a = await create("TEACHER", { questionCount: 2 });
    const id = a.body.id;
    let r = await call("TEACHER", "POST", `/assessments/${id}/publish`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "PUBLISHED", poolSize: 4 });
    expect(r.body.publishedAt).not.toBeNull();
    expect((await call("TEACHER", "POST", `/assessments/${id}/publish`)).body.code).toBe("ASSESSMENT_STATUS");

    // The collection changes afterwards: the pool does not
    await call("TEACHER", "DELETE", `/collections/${teacherCollection}/questions/${q[3]}`);
    const pool = await f.prisma.assessmentQuestion.findMany({ where: { assessmentId: id }, orderBy: { position: "asc" } });
    expect(pool.map((p) => p.questionId)).toEqual([q[0], q[1], q[2], q[3]]);
    await call("TEACHER", "POST", `/collections/${teacherCollection}/questions`, { questionIds: [q[3]] });

    // Before the start: schedule, length and count change (count within the pool), collection does not
    r = await call("TEACHER", "PATCH", `/assessments/${id}`, { questionCount: 4, durationMinutes: 45, endsAt: at(4 * HOUR) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ questionCount: 4, durationMinutes: 45 });
    expect((await call("TEACHER", "PATCH", `/assessments/${id}`, { questionCount: 5 })).body.code).toBe("QUESTION_COUNT_TOO_HIGH");
    r = await call("ADMIN", "PATCH", `/assessments/${id}`, { collectionId: adminCollection });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ASSESSMENT_LOCKED");
    // A published assessment is cancelled, not deleted
    expect((await call("TEACHER", "DELETE", `/assessments/${id}`)).body.code).toBe("ASSESSMENT_STATUS");
  });

  it("refuses to publish when the collection no longer fits", async () => {
    const c = await collection("TEACHER", [q[6]!, q[7]!]);
    const a = await create("TEACHER", { collectionId: c, questionCount: 2 });
    // An admin archives one of the questions: only one is left to ask
    await f.prisma.question.update({ where: { id: q[7] }, data: { status: "ARCHIVED" } });
    try {
      const r = await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("QUESTION_COUNT_TOO_HIGH");
    } finally {
      await f.prisma.question.update({ where: { id: q[7] }, data: { status: "PUBLISHED" } });
    }
    await call("TEACHER", "POST", `/collections/${c}/archive`);
    expect((await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`)).body.code).toBe("COLLECTION_NOT_USABLE");
    await call("TEACHER", "POST", `/collections/${c}/restore`);
    await call("TEACHER", "POST", `/collections/${c}/publish`);

    // An end time that has passed meanwhile
    await f.prisma.assessment.update({
      where: { id: a.body.id },
      data: { startsAt: new Date(Date.now() - 3 * HOUR), endsAt: new Date(Date.now() - HOUR) },
    });
    expect((await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`)).body.code).toBe("SCHEDULE_PASSED");
    expect((await call("TEACHER", "GET", `/assessments/${a.body.id}`)).body.status).toBe("DRAFT");
  });

  it("lets the creator and an admin set the grading rule until the start (D138)", async () => {
    const plain = await create("TEACHER");
    expect(plain.body).toMatchObject({ totalPoints: 100, passPoints: 70, gradeScale: null });
    expect((await create("TEACHER", { totalPoints: 30 })).body).toMatchObject({ totalPoints: 30, passPoints: 21 });

    const gradeScale = [
      { label: "2", minPercent: 0 },
      { label: "5", minPercent: 90 },
      { label: "3", minPercent: 60 },
    ];
    const a = await create("TEACHER", { totalPoints: 50, passPoints: 30, gradeScale });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ totalPoints: 50, passPoints: 30 });
    expect(a.body.gradeScale!.map((l) => l.label)).toEqual(["5", "3", "2"]);

    const path = `/assessments/${a.body.id}`;
    // An admin corrects a teacher's rule; another teacher cannot see it
    const byAdmin = await call("ADMIN", "PATCH", path, { passPoints: 45 });
    expect(byAdmin.body).toMatchObject({ totalPoints: 50, passPoints: 45 });
    expect((await call("TEACHER2", "PATCH", path, { passPoints: 30 })).status).toBe(404);

    // Parts that do not fit together are refused and nothing changes
    for (const bad of [{ passPoints: 35 }, { totalPoints: 40 }, { gradeScale: null, passPoints: 60 }]) {
      const r = await call("TEACHER", "PATCH", path, bad);
      expect([r.status, r.body.code]).toEqual([400, "GRADING_INVALID"]);
    }
    expect((await call("TEACHER", "PATCH", path, { totalPoints: 0 })).status).toBe(400);
    expect((await call("TEACHER", "PATCH", path, { gradeScale: null, passPoints: null })).body).toMatchObject({
      totalPoints: 50,
      passPoints: null,
      gradeScale: null,
    });
    // Published but not started: still open
    await call("TEACHER", "POST", `${path}/publish`);
    expect((await call("TEACHER", "PATCH", path, { totalPoints: 60, passPoints: 42 })).body).toMatchObject({ totalPoints: 60, passPoints: 42 });
  });

  it("has a ranking only when the creator or an admin turns it on (D139)", async () => {
    const off = await create("TEACHER");
    expect(off.body.rankingEnabled).toBe(false);
    const path = `/assessments/${off.body.id}`;
    expect((await call("ADMIN", "PATCH", path, { rankingEnabled: true })).body.rankingEnabled).toBe(true);
    await call("TEACHER", "POST", `${path}/publish`);
    expect((await call("TEACHER", "PATCH", path, { rankingEnabled: false })).body.rankingEnabled).toBe(false);
    expect((await create("TEACHER", { rankingEnabled: true })).body.rankingEnabled).toBe(true);
  });

  it("runs by the clock and protects running attempts", async () => {
    const a = await create("TEACHER");
    const id = a.body.id;
    await call("TEACHER", "POST", `/assessments/${id}/publish`);
    await shift(id);
    let r = await call("TEACHER", "GET", `/assessments/${id}`);
    expect(r.body.status).toBe("IN_PROGRESS");
    // The stored status follows, so lists filter on it
    expect((await f.prisma.assessment.findUniqueOrThrow({ where: { id } })).status).toBe("IN_PROGRESS");
    const running = await call("TEACHER", "GET", `/assessments?status=IN_PROGRESS&subjectId=${subjectId}`);
    expect(running.body.items.map((x) => x.id)).toContain(id);

    for (const change of [
      { questionCount: 2 },
      { durationMinutes: 20 },
      { startsAt: at(-2 * HOUR) },
      { endsAt: at(HOUR / 2) },
      { totalPoints: 50, passPoints: 35 },
      { passPoints: 60 },
      { rankingEnabled: true },
    ]) {
      const refused = await call("TEACHER", "PATCH", `/assessments/${id}`, change);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe("ASSESSMENT_LOCKED");
    }
    // Title, description and a later end are fine
    r = await call("TEACHER", "PATCH", `/assessments/${id}`, { title: "Yangi nom", description: "Izoh", endsAt: at(2 * HOUR) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ title: "Yangi nom", description: "Izoh", status: "IN_PROGRESS" });
    // Sending the current values is not a change
    expect((await call("TEACHER", "PATCH", `/assessments/${id}`, { questionCount: 3, durationMinutes: 30 })).status).toBe(200);

    // Access ends at the end time
    await shift(id, true);
    r = await call("TEACHER", "GET", `/assessments/${id}`);
    expect(r.body.status).toBe("COMPLETED");
    expect((await call("TEACHER", "PATCH", `/assessments/${id}`, { title: "Z" })).body.code).toBe("ASSESSMENT_STATUS");
    expect((await call("TEACHER", "POST", `/assessments/${id}/cancel`)).body.code).toBe("ASSESSMENT_STATUS");
    expect((await call("TEACHER", "POST", `/assessments/${id}/access-code`)).body.code).toBe("ASSESSMENT_STATUS");
  });

  it("starts at once when published with a start in the past", async () => {
    const a = await create("TEACHER", { startsAt: at(-HOUR), endsAt: at(HOUR) });
    const r = await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`);
    expect(r.body.status).toBe("IN_PROGRESS");
  });

  it("cancels published assessments and deletes drafts", async () => {
    const draft = await create("TEACHER");
    expect((await call("TEACHER", "POST", `/assessments/${draft.body.id}/cancel`)).body.code).toBe("ASSESSMENT_STATUS");
    expect((await call("TEACHER", "DELETE", `/assessments/${draft.body.id}`)).status).toBe(200);
    expect(await f.prisma.assessment.count({ where: { id: draft.body.id } })).toBe(0);

    const a = await create("TEACHER");
    await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`);
    await shift(a.body.id);
    const r = await call("TEACHER", "POST", `/assessments/${a.body.id}/cancel`);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("CANCELLED");
    expect(r.body.cancelledAt).not.toBeNull();
    expect((await call("TEACHER", "PATCH", `/assessments/${a.body.id}`, { title: "Z" })).body.code).toBe("ASSESSMENT_STATUS");
    expect((await call("TEACHER", "POST", `/assessments/${a.body.id}/publish`)).body.code).toBe("ASSESSMENT_STATUS");
  });

  it("renews the access code, link and identity code", async () => {
    const a = await create("TEACHER");
    const id = a.body.id;
    const before = await f.prisma.assessment.findUniqueOrThrow({ where: { id } });
    const access = await call("TEACHER", "POST", `/assessments/${id}/access-code`);
    expect(access.status).toBe(200);
    expect(access.body.accessCode).not.toBe(a.body.accessCode);
    expect(access.body.accessLink).not.toBe(a.body.accessLink);
    expect(access.body.identityCode).toBeUndefined();

    const identity = await call("TEACHER", "POST", `/assessments/${id}/identity-code`);
    expect(identity.status).toBe(200);
    expect(identity.body.identityCode).toBeDefined();
    expect(identity.body.identityCode).not.toBe(a.body.identityCode);
    const after = await f.prisma.assessment.findUniqueOrThrow({ where: { id } });
    expect(verifyIdentityCode(PEPPER, a.body.identityCode!, after.identityCodeHash)).toBe(false);
    expect(verifyIdentityCode(PEPPER, identity.body.identityCode!, after.identityCodeHash)).toBe(true);
    expect(before.identityCodeHash).not.toBe(after.identityCodeHash);
    expect((await call("TEACHER2", "POST", `/assessments/${id}/identity-code`)).status).toBe(404);
  });

  it("gives question fixes to assessments that have not started, not to running ones", async () => {
    const questions = app.get(QuestionsAdminService);
    const extra = [];
    for (let n = 30; n <= 32; n++) extra.push((await f.question(subjectId, n, [true, false])).id);
    const c = await collection("ADMIN", extra);
    const later = await create("ADMIN", { collectionId: c });
    const now = await create("ADMIN", { collectionId: c });
    await call("ADMIN", "POST", `/assessments/${later.body.id}/publish`);
    await call("ADMIN", "POST", `/assessments/${now.body.id}/publish`);
    await shift(now.body.id);

    const fixed = await questions.fix(extra[1]!, { text: "Tuzatilgan", options: [{ text: "A", correct: true }, { text: "B", correct: false }] }, { id: ids.ADMIN! });
    const pool = async (id: string) =>
      (await f.prisma.assessmentQuestion.findMany({ where: { assessmentId: id }, orderBy: { position: "asc" } })).map((p) => p.questionId);
    expect(await pool(later.body.id)).toEqual([extra[0], fixed.id, extra[2]]);
    expect(await pool(now.body.id)).toEqual(extra);

    // The old version is history of the running assessment: a permanent delete only hides it
    const removed = await questions.remove(extra[1]!, ids.ADMIN!);
    expect(removed.removed).toBe(false);
    expect(await pool(now.body.id)).toEqual(extra);
  });

  it("takes no changes in an archived subject", async () => {
    const a = await create("ADMIN", { collectionId: adminCollection });
    await f.prisma.subject.update({ where: { id: subjectId }, data: { archivedAt: new Date() } });
    try {
      const r = await call("ADMIN", "PATCH", `/assessments/${a.body.id}`, { title: "Z" });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("SUBJECT_ARCHIVED");
      expect((await call("ADMIN", "GET", `/assessments/${a.body.id}`)).status).toBe(200);
      expect((await create("ADMIN", { collectionId: adminCollection })).status).toBe(403);
    } finally {
      await f.prisma.subject.update({ where: { id: subjectId }, data: { archivedAt: null } });
    }
  });

  it("goes with its subject when the subject is removed without history, stays with a published one", async () => {
    const { SubjectsAdminService } = await import("../academic/subjects-admin.service.js");
    const subjects = app.get(SubjectsAdminService);
    async function setup() {
      const s = await f.subject("Biologiya");
      const qq = await f.question(s.id, 1, [true, false]);
      const c = await call("ADMIN", "POST", "/collections", { subjectId: s.id, title: "B", purposes: ["ASSESSMENT"], questionIds: [qq.id] });
      await call("ADMIN", "POST", `/collections/${c.body.id}/publish`);
      const a = await create("ADMIN", { collectionId: c.body.id, questionCount: 1 });
      expect(a.status).toBe(201);
      return { s, a: a.body.id };
    }
    const lone = await setup();
    await f.prisma.subject.update({ where: { id: lone.s.id }, data: { archivedAt: new Date() } });
    expect((await subjects.remove(lone.s.id, ids.ADMIN!)).removed).toBe(true);
    expect(await f.prisma.assessment.count({ where: { id: lone.a } })).toBe(0);

    const held = await setup();
    await call("ADMIN", "POST", `/assessments/${held.a}/publish`);
    await f.prisma.subject.update({ where: { id: held.s.id }, data: { archivedAt: new Date() } });
    expect((await subjects.remove(held.s.id, ids.ADMIN!)).removed).toBe(false);
    expect(await f.prisma.assessment.count({ where: { id: held.a } })).toBe(1);
  });
});
