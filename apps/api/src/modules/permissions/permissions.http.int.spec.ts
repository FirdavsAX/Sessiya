// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API: Assessment grants (D131) and what they open in /api/collections.
import { StandardSchemaValidationPipe, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { loadSubjectScope, participantInScope } from "./academic-scope.js";

const url = process.env.TEST_DATABASE_URL;

interface Body {
  id?: string;
  code?: string;
  createdBy?: { id: string };
  items?: { id: string }[];
  subject?: { id: string };
}

describe.skipIf(!url)("Collection and Assessment permissions over HTTP", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  const cookie: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let subjectId: string;
  let otherSubjectId: string;
  let questionId: string;

  async function call(who: string, method: string, path: string, body?: unknown): Promise<{ status: number; body: Body & Body[] }> {
    const headers: Record<string, string> = { cookie: `__Host-sid=${cookie[who]}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as Body & Body[] };
  }
  const grantPath = (who: string, subject = subjectId) => `/admin/teachers/${ids[who]}/assessment-subjects/${subject}`;
  const createCollection = (who: string, subject = subjectId) =>
    call(who, "POST", "/collections", { subjectId: subject, title: "Nazorat", purposes: ["ASSESSMENT"] });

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
      ["CREATOR", "TEACHER"], // Question Creator only (teacher_subjects)
      ["AUTHORIZED", "TEACHER"], // Authorized Teacher only (assessment_grants)
      ["BOTH", "TEACHER"], // both grants in the same subject
      ["PLAIN_TEACHER", "TEACHER"], // no grant
      ["ADMIN", "ADMIN"],
      ["SUPER_ADMIN", "SUPER_ADMIN"],
    ] as const) {
      const u = await f.user(role, who.toLowerCase().replace("_", ""));
      ids[who] = u.id;
      cookie[who] = (await sessions.create(u.id, {})).token;
    }
    subjectId = (await f.subject("Tarix")).id;
    otherSubjectId = (await f.subject("Geografiya")).id;
    questionId = (await f.question(subjectId, 1, [true, false])).id;
    for (const who of ["CREATOR", "BOTH"]) {
      await f.prisma.teacherSubject.create({ data: { teacherId: ids[who]!, subjectId, assignedById: ids.ADMIN! } });
    }
  });

  afterAll(async () => {
    await app?.close();
    await f?.cleanup();
  });

  it("lets only admins give Assessment grants, and only to teachers in live subjects", async () => {
    expect((await call("STUDENT", "PUT", grantPath("AUTHORIZED"))).status).toBe(403);
    expect((await call("AGENT", "PUT", grantPath("AUTHORIZED"))).status).toBe(403);
    // A teacher cannot grant themselves the right
    expect((await call("AUTHORIZED", "PUT", grantPath("AUTHORIZED"))).status).toBe(403);
    expect((await call("CREATOR", "PUT", grantPath("CREATOR"))).status).toBe(403);

    const toStudent = await call("ADMIN", "PUT", grantPath("STUDENT"));
    expect(toStudent.status).toBe(422);
    expect(toStudent.body.code).toBe("NOT_A_TEACHER");
    expect((await call("ADMIN", "PUT", `/admin/teachers/${ids.AUTHORIZED}/assessment-subjects/${crypto.randomUUID()}`)).status).toBe(404);

    const given = await call("ADMIN", "PUT", grantPath("AUTHORIZED"));
    expect(given.status).toBe(200);
    expect(given.body.map((r) => r.subject!.id)).toEqual([subjectId]);
    // Giving twice changes nothing and writes one journal row
    expect((await call("SUPER_ADMIN", "PUT", grantPath("AUTHORIZED"))).status).toBe(200);
    expect(await f.prisma.adminAction.count({ where: { targetUserId: ids.AUTHORIZED, action: "ASSIGN_ASSESSMENT_SUBJECT" } })).toBe(1);
    expect((await call("ADMIN", "PUT", grantPath("BOTH"))).status).toBe(200);

    // The grants are separate: an Assessment grant is not a Savolchi subject and the other way round
    expect((await call("ADMIN", "GET", `/admin/teachers/${ids.AUTHORIZED}/subjects`)).body).toEqual([]);
    expect((await call("ADMIN", "GET", `/admin/teachers/${ids.CREATOR}/assessment-subjects`)).body).toEqual([]);

    const archived = await f.subject("Arxiv");
    await f.prisma.subject.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const r = await call("ADMIN", "PUT", grantPath("AUTHORIZED", archived.id));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("SUBJECT_NOT_LIVE");
  });

  it("loads one scope per subject, with each grant on its own", async () => {
    const db = f.prisma;
    const scopeOf = (who: string, role: "TEACHER" | "ADMIN" = "TEACHER") => loadSubjectScope(db, { id: ids[who]!, role }, subjectId);
    expect(await scopeOf("CREATOR")).toMatchObject({ writesQuestions: true, runsAssessments: false, archived: false });
    expect(await scopeOf("AUTHORIZED")).toMatchObject({ writesQuestions: false, runsAssessments: true });
    expect(await scopeOf("BOTH")).toMatchObject({ writesQuestions: true, runsAssessments: true });
    expect(await scopeOf("PLAIN_TEACHER")).toMatchObject({ writesQuestions: false, runsAssessments: false });
    // Grants count only for a teacher
    expect(await scopeOf("ADMIN", "ADMIN")).toMatchObject({ writesQuestions: false, runsAssessments: false });
    expect(await loadSubjectScope(db, { id: ids.ADMIN!, role: "ADMIN" }, crypto.randomUUID())).toBeNull();
  });

  it("opens Collections to Question Creators and Authorized Teachers, each to their own", async () => {
    expect((await createCollection("STUDENT")).status).toBe(403);
    expect((await createCollection("AGENT")).status).toBe(403);
    const plain = await createCollection("PLAIN_TEACHER");
    expect(plain.status).toBe(403);
    expect(plain.body.code).toBe("SUBJECT_NOT_ASSIGNED");

    const byCreator = await createCollection("CREATOR");
    const byAuthorized = await createCollection("AUTHORIZED");
    const byBoth = await createCollection("BOTH");
    for (const r of [byCreator, byAuthorized, byBoth]) expect(r.status).toBe(201);

    // Each changes their own collection
    expect((await call("AUTHORIZED", "POST", `/collections/${byAuthorized.body.id}/questions`, { questionIds: [questionId] })).status).toBe(200);
    expect((await call("AUTHORIZED", "POST", `/collections/${byAuthorized.body.id}/publish`)).status).toBe(200);
    // ... and never another teacher's: it is hidden
    expect((await call("AUTHORIZED", "GET", `/collections/${byCreator.body.id}`)).status).toBe(404);
    expect((await call("CREATOR", "PATCH", `/collections/${byAuthorized.body.id}`, { title: "X" })).status).toBe(404);
    expect((await call("BOTH", "DELETE", `/collections/${byCreator.body.id}`)).status).toBe(404);
    const list = await call("AUTHORIZED", "GET", `/collections?subjectId=${subjectId}`);
    expect(list.body.items!.map((c) => c.id)).toEqual([byAuthorized.body.id]);

    // Admins see and change all of them
    expect((await call("ADMIN", "PATCH", `/collections/${byCreator.body.id}`, { title: "Admin" })).status).toBe(200);
    expect((await call("SUPER_ADMIN", "GET", `/collections/${byAuthorized.body.id}`)).status).toBe(200);

    // A grant in one subject opens nothing in another
    expect((await createCollection("AUTHORIZED", otherSubjectId)).status).toBe(403);
  });

  it("closes the teacher's collections at once when the grant is taken back", async () => {
    const own = await createCollection("AUTHORIZED");
    expect(own.status).toBe(201);
    expect((await call("ADMIN", "DELETE", grantPath("AUTHORIZED"))).status).toBe(200);
    expect(await f.prisma.adminAction.count({ where: { targetUserId: ids.AUTHORIZED, action: "UNASSIGN_ASSESSMENT_SUBJECT" } })).toBe(1);

    const r = await call("AUTHORIZED", "PATCH", `/collections/${own.body.id}`, { title: "Z" });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("SUBJECT_NOT_ASSIGNED");
    expect((await call("AUTHORIZED", "GET", `/collections/${own.body.id}`)).status).toBe(403);
    expect((await call("AUTHORIZED", "GET", "/collections")).body.items).toEqual([]);
    // The admin still has it
    expect((await call("ADMIN", "GET", `/collections/${own.body.id}`)).status).toBe(200);

    // A teacher with both grants keeps Collections through the Question Creator one
    expect((await call("ADMIN", "DELETE", grantPath("BOTH"))).status).toBe(200);
    expect((await createCollection("BOTH")).status).toBe(201);
    expect((await call("ADMIN", "PUT", grantPath("BOTH"))).status).toBe(200);
  });

  it("takes the Assessment grants away with the teacher role", async () => {
    expect((await call("ADMIN", "PUT", grantPath("BOTH"))).status).toBe(200);
    expect((await call("ADMIN", "PATCH", `/admin/users/${ids.BOTH}/role`, { role: "STUDENT" })).status).toBe(200);
    expect(await f.prisma.assessmentGrant.count({ where: { teacherId: ids.BOTH } })).toBe(0);
    expect(await f.prisma.teacherSubject.count({ where: { teacherId: ids.BOTH } })).toBe(0);
    const journal = await f.prisma.adminAction.findMany({
      where: { targetUserId: ids.BOTH, action: "UNASSIGN_ASSESSMENT_SUBJECT" },
      select: { details: true },
    });
    expect(journal.at(-1)?.details).toMatchObject({ subjectId, reason: "role" });
  });

  it("puts a participant in academic scope by their profile's university", async () => {
    expect(await participantInScope(f.prisma, ids.STUDENT!, subjectId)).toBe(false);
    await f.profile(ids.STUDENT!);
    expect(await participantInScope(f.prisma, ids.STUDENT!, subjectId)).toBe(true);
    const elsewhere = new DbFixture(url!);
    try {
      const foreign = await elsewhere.subject("Boshqa OTM");
      expect(await participantInScope(f.prisma, ids.STUDENT!, foreign.id)).toBe(false);
    } finally {
      await elsewhere.cleanup();
    }
  });
});
