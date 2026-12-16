// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and calls /api/collections with session cookies, like the website.
import { StandardSchemaValidationPipe, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { QuestionsAdminService } from "../questions/questions-admin.service.js";

const url = process.env.TEST_DATABASE_URL;

interface Detail {
  id: string;
  status: string;
  code?: string;
  title: string;
  description: string | null;
  purposes: string[];
  questionCount: number;
  publishedAt: string | null;
  createdBy: { id: string };
  questions: { position: number; question: { id: string; number: number; status: string } }[];
  items: Detail[];
  total: number;
}

describe.skipIf(!url)("Collections over HTTP", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  const cookie: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let subjectId: string;
  let otherSubjectId: string;
  /** Published questions of `subjectId`, numbers 1..6 */
  let q: string[];
  let otherSubjectQuestion: string;

  async function call(who: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Detail }> {
    const headers: Record<string, string> = {};
    if (who) headers.cookie = `__Host-sid=${cookie[who]}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as Detail };
  }
  const order = (d: Detail) => d.questions.map((x) => x.question.id);
  const create = (who: string, extra: Record<string, unknown> = {}) =>
    call(who, "POST", "/collections", { subjectId, title: "Yakuniy tayyorgarlik", purposes: ["PREPARATION"], ...extra });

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

    const sessions = app.get(SessionsService);
    for (const [who, role] of [
      ["STUDENT", "STUDENT"],
      ["AGENT", "AGENT"],
      ["TEACHER", "TEACHER"],
      ["TEACHER2", "TEACHER"],
      ["LONE_TEACHER", "TEACHER"],
      ["ADMIN", "ADMIN"],
      ["SUPER_ADMIN", "SUPER_ADMIN"],
    ] as const) {
      const u = await f.user(role, who.toLowerCase().replace("_", ""));
      ids[who] = u.id;
      cookie[who] = (await sessions.create(u.id, {})).token;
    }
    subjectId = (await f.subject("Fizika")).id;
    otherSubjectId = (await f.subject("Kimyo")).id;
    q = [];
    for (let n = 1; n <= 6; n++) q.push((await f.question(subjectId, n, [true, false])).id);
    otherSubjectQuestion = (await f.question(otherSubjectId, 1, [true, false])).id;
    // An admin assigns the subject: that is what makes a teacher a collection author here
    for (const who of ["TEACHER", "TEACHER2"]) {
      await f.prisma.teacherSubject.create({ data: { teacherId: ids[who]!, subjectId, assignedById: ids.ADMIN! } });
    }
  });

  afterAll(async () => {
    await app?.close();
    await f?.cleanup();
  });

  it("lets only admins and teachers assigned to the subject create collections", async () => {
    expect((await call(null, "GET", "/collections")).status).toBe(401);
    expect((await create("STUDENT")).status).toBe(403);
    expect((await create("AGENT")).status).toBe(403);
    // A teacher without the subject (e.g. one who only picked "O'qituvchiman" in onboarding)
    const lone = await create("LONE_TEACHER");
    expect(lone.status).toBe(403);
    expect(lone.body.code).toBe("SUBJECT_NOT_ASSIGNED");
    // No Savolchi activation needed: this is the website, not /teacher/*
    const mine = await create("TEACHER", { purposes: ["PREPARATION", "ASSESSMENT"], description: "  " });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({ status: "DRAFT", purposes: ["PREPARATION", "ASSESSMENT"], description: null, questionCount: 0 });
    expect(mine.body.createdBy.id).toBe(ids.TEACHER);
    expect((await create("ADMIN")).status).toBe(201);
    expect((await create("SUPER_ADMIN")).status).toBe(201);
  });

  it("lists the subjects and published questions a caller may build collections from", async () => {
    const subjects = (await call("TEACHER", "GET", "/collections/subjects")).body as unknown as { id: string; place: string }[];
    expect(subjects.map((s) => s.id)).toEqual([subjectId]);
    expect(subjects[0]!.place).toMatch(/kurs/);
    expect((await call("LONE_TEACHER", "GET", "/collections/subjects")).body).toEqual([]);
    const all = (await call("ADMIN", "GET", "/collections/subjects")).body as unknown as { id: string }[];
    expect(all.map((s) => s.id)).toEqual(expect.arrayContaining([subjectId, otherSubjectId]));
    expect((await call("STUDENT", "GET", "/collections/subjects")).status).toBe(403);

    type QPage = { items: { id: string; number: number; options: unknown[] }[]; total: number };
    const draft = await f.question(subjectId, 7, [true, false]);
    await f.prisma.question.update({ where: { id: draft.id }, data: { status: "DRAFT" } });
    try {
      const page = (await call("TEACHER", "GET", `/collections/subjects/${subjectId}/questions`)).body as unknown as QPage;
      expect(page.items.map((x) => x.id)).toEqual(q);
      expect(page.total).toBe(6);
      expect(page.items[0]!.options).toHaveLength(2);
      const byNumber = (await call("TEACHER", "GET", `/collections/subjects/${subjectId}/questions?q=3`)).body as unknown as QPage;
      expect(byNumber.items.map((x) => x.number)).toContain(3);
      const lone = await call("LONE_TEACHER", "GET", `/collections/subjects/${subjectId}/questions`);
      expect(lone.status).toBe(403);
      expect((await call("TEACHER", "GET", `/collections/subjects/${otherSubjectId}/questions`)).status).toBe(403);
    } finally {
      await f.prisma.questionOption.deleteMany({ where: { questionId: draft.id } });
      await f.prisma.question.delete({ where: { id: draft.id } });
    }
  });

  it("validates title, purposes and questions", async () => {
    expect((await create("ADMIN", { title: "   " })).status).toBe(400);
    expect((await create("ADMIN", { purposes: [] })).status).toBe(400);
    expect((await create("ADMIN", { purposes: ["ASSESSMENT", "ASSESSMENT"] })).status).toBe(400);
    expect((await create("ADMIN", { purposes: ["EXAM"] })).status).toBe(400);
    expect((await create("ADMIN", { questionIds: [q[0], q[0]] })).status).toBe(400);
    const foreign = await create("ADMIN", { questionIds: [q[0], otherSubjectQuestion] });
    expect(foreign.status).toBe(400);
    expect(foreign.body.code).toBe("QUESTION_NOT_ADDABLE");
    expect((await create("TEACHER", { subjectId: otherSubjectId })).status).toBe(403);
    // Nothing was written by the refused calls
    expect(await f.prisma.collection.count({ where: { subjectId: otherSubjectId } })).toBe(0);
  });

  it("keeps a teacher to their own collections; admins see all", async () => {
    const theirs = await create("TEACHER", { title: "Faqat menga" });
    const id = theirs.body.id;
    expect((await call("TEACHER2", "GET", `/collections/${id}`)).status).toBe(404);
    expect((await call("TEACHER2", "PATCH", `/collections/${id}`, { title: "X" })).status).toBe(404);
    expect((await call("ADMIN", "GET", `/collections/${id}`)).status).toBe(200);
    expect((await call("ADMIN", "PATCH", `/collections/${id}`, { title: "Admin tuzatdi" })).body.title).toBe("Admin tuzatdi");

    const list2 = await call("TEACHER2", "GET", `/collections?subjectId=${subjectId}`);
    expect(list2.body.items.some((c) => c.id === id)).toBe(false);
    const list1 = await call("TEACHER", "GET", `/collections?subjectId=${subjectId}`);
    expect(list1.body.items.length).toBeGreaterThan(0);
    expect(list1.body.items.every((c) => c.createdBy.id === ids.TEACHER)).toBe(true);
    const all = await call("ADMIN", "GET", `/collections?subjectId=${subjectId}&purpose=ASSESSMENT`);
    expect(all.body.items.every((c) => c.purposes.includes("ASSESSMENT"))).toBe(true);
    expect(all.body.items.some((c) => c.createdBy.id === ids.TEACHER)).toBe(true);

    // Taking the subject away takes the rights away at once
    await f.prisma.teacherSubject.delete({ where: { teacherId_subjectId: { teacherId: ids.TEACHER2!, subjectId } } });
    const gone = await create("TEACHER2");
    expect(gone.status).toBe(403);
    await f.prisma.teacherSubject.create({ data: { teacherId: ids.TEACHER2!, subjectId, assignedById: ids.ADMIN! } });
  });

  it("adds, orders and removes questions with positions 1..n", async () => {
    const c = await create("TEACHER", { questionIds: [q[0], q[1], q[2]] });
    const id = c.body.id;
    expect(order(c.body)).toEqual([q[0], q[1], q[2]]);
    expect(c.body.questions.map((x) => x.question.number)).toEqual([1, 2, 3]);

    // Insert in the middle
    let r = await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [q[4], q[3]], position: 2 });
    expect(r.status).toBe(200);
    expect(order(r.body)).toEqual([q[0], q[4], q[3], q[1], q[2]]);
    expect(r.body.questions.map((x) => x.position)).toEqual([1, 2, 3, 4, 5]);

    // Append by default; a position past the end appends too
    r = await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [q[5]], position: 99 });
    expect(order(r.body).at(-1)).toBe(q[5]);

    // A question already there, or from another subject, is refused
    r = await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [q[0]] });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("QUESTION_ALREADY_IN_COLLECTION");
    r = await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [otherSubjectQuestion] });
    expect(r.status).toBe(400);

    // Reorder: exactly the same set, each once
    const reversed = [q[5], q[2], q[1], q[3], q[4], q[0]];
    r = await call("TEACHER", "PUT", `/collections/${id}/questions/order`, { questionIds: reversed });
    expect(r.status).toBe(200);
    expect(order(r.body)).toEqual(reversed);
    r = await call("TEACHER", "PUT", `/collections/${id}/questions/order`, { questionIds: reversed.slice(1) });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("ORDER_MISMATCH");

    // Remove from the middle: the rest move up
    r = await call("TEACHER", "DELETE", `/collections/${id}/questions/${q[1]}`);
    expect(order(r.body)).toEqual([q[5], q[2], q[3], q[4], q[0]]);
    expect(r.body.questions.map((x) => x.position)).toEqual([1, 2, 3, 4, 5]);
    expect((await call("TEACHER", "DELETE", `/collections/${id}/questions/${q[1]}`)).status).toBe(404);

    // One question may sit in many collections
    const other = await create("ADMIN", { questionIds: [q[0]] });
    expect(other.status).toBe(201);
    expect(await f.prisma.collectionQuestion.count({ where: { questionId: q[0] } })).toBeGreaterThanOrEqual(2);
  });

  it("moves through draft, publish and archive", async () => {
    const c = await create("TEACHER", { purposes: ["ASSESSMENT"] });
    const id = c.body.id;
    let r = await call("TEACHER", "POST", `/collections/${id}/publish`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("COLLECTION_EMPTY");

    await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [q[2]] });
    r = await call("TEACHER", "POST", `/collections/${id}/publish`);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PUBLISHED");
    expect(r.body.publishedAt).not.toBeNull();
    expect((await call("TEACHER", "POST", `/collections/${id}/publish`)).status).toBe(409);

    // A published collection keeps at least one question and cannot be deleted
    r = await call("TEACHER", "DELETE", `/collections/${id}/questions/${q[2]}`);
    expect(r.status).toBe(409);
    expect(order((await call("TEACHER", "GET", `/collections/${id}`)).body)).toEqual([q[2]]);
    expect((await call("TEACHER", "DELETE", `/collections/${id}`)).status).toBe(409);
    // Its title and purposes can still be edited
    r = await call("TEACHER", "PATCH", `/collections/${id}`, { purposes: ["ASSESSMENT", "PREPARATION"] });
    expect(r.body.purposes).toEqual(["ASSESSMENT", "PREPARATION"]);

    r = await call("TEACHER", "POST", `/collections/${id}/archive`);
    expect(r.body.status).toBe("ARCHIVED");
    expect((await call("TEACHER", "PATCH", `/collections/${id}`, { title: "Y" })).status).toBe(409);
    expect((await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [q[3]] })).status).toBe(409);
    expect((await call("TEACHER", "POST", `/collections/${id}/archive`)).status).toBe(409);

    r = await call("TEACHER", "POST", `/collections/${id}/restore`);
    expect(r.body).toMatchObject({ status: "DRAFT", questionCount: 1 });
    expect(r.body.publishedAt).not.toBeNull();
    // Restored but published once: archive it again instead of deleting
    expect((await call("TEACHER", "DELETE", `/collections/${id}`)).status).toBe(409);

    // A draft that was never published can be deleted
    const draft = await create("TEACHER", { questionIds: [q[4]] });
    expect((await call("TEACHER", "DELETE", `/collections/${draft.body.id}`)).status).toBe(200);
    expect(await f.prisma.collection.count({ where: { id: draft.body.id } })).toBe(0);
    expect(await f.prisma.collectionQuestion.count({ where: { collectionId: draft.body.id } })).toBe(0);
  });

  it("follows question fixes, archives and permanent deletes", async () => {
    const questions = app.get(QuestionsAdminService);
    const extra = [];
    for (let n = 20; n <= 22; n++) extra.push((await f.question(subjectId, n, [true, false])).id);
    const c = await create("TEACHER", { questionIds: extra });
    const id = c.body.id;

    // A fix (D53) puts the new version in the same place
    const fixed = await questions.fix(extra[1]!, { text: "Tuzatilgan savol", options: [{ text: "A", correct: true }, { text: "B", correct: false }] }, { id: ids.ADMIN! });
    let d = (await call("TEACHER", "GET", `/collections/${id}`)).body;
    expect(order(d)).toEqual([extra[0], fixed.id, extra[2]]);
    expect(d.questions[1]!.question.number).toBe(21);

    // An archived question stays listed with its status, and blocks publishing
    await questions.archive(extra[0]!, ids.ADMIN!);
    d = (await call("TEACHER", "GET", `/collections/${id}`)).body;
    expect(d.questions[0]!.question.status).toBe("ARCHIVED");
    const pub = await call("TEACHER", "POST", `/collections/${id}/publish`);
    expect(pub.status).toBe(409);
    expect(pub.body.code).toBe("COLLECTION_HAS_UNPUBLISHED");
    expect((await call("TEACHER", "POST", `/collections/${id}/questions`, { questionIds: [extra[0]] })).status).toBe(409);

    // A permanent delete takes it out of every collection; the rest move up
    await questions.remove(extra[0]!, ids.ADMIN!);
    d = (await call("TEACHER", "GET", `/collections/${id}`)).body;
    expect(order(d)).toEqual([fixed.id, extra[2]]);
    expect(d.questions.map((x) => x.position)).toEqual([1, 2]);
    expect((await call("TEACHER", "POST", `/collections/${id}/publish`)).status).toBe(200);
  });

  it("goes with its subject when the subject is removed without history (D109)", async () => {
    const { SubjectsAdminService } = await import("../academic/subjects-admin.service.js");
    const subjects = app.get(SubjectsAdminService);
    const lone = await f.subject("Biologiya");
    const qq = await f.question(lone.id, 1, [true, false]);
    const c = await call("ADMIN", "POST", "/collections", { subjectId: lone.id, title: "B", purposes: ["PREPARATION"], questionIds: [qq.id] });
    expect(c.status).toBe(201);
    await f.prisma.subject.update({ where: { id: lone.id }, data: { archivedAt: new Date() } });
    const removed = await subjects.remove(lone.id, ids.ADMIN!);
    expect(removed.removed).toBe(true);
    expect(await f.prisma.collection.count({ where: { id: c.body.id } })).toBe(0);
  });

  it("takes no changes in an archived subject", async () => {
    const c = await create("ADMIN", { questionIds: [q[0]] });
    const mine = await create("TEACHER");
    await f.prisma.subject.update({ where: { id: subjectId }, data: { archivedAt: new Date() } });
    try {
      const r = await call("ADMIN", "PATCH", `/collections/${c.body.id}`, { title: "Z" });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("SUBJECT_ARCHIVED");
      expect((await call("ADMIN", "GET", `/collections/${c.body.id}`)).status).toBe(200);
      expect((await create("ADMIN")).status).toBe(403);
      expect((await call("TEACHER", "PATCH", `/collections/${mine.body.id}`, { title: "Z" })).status).toBe(403);
    } finally {
      await f.prisma.subject.update({ where: { id: subjectId }, data: { archivedAt: null } });
    }
  });
});
