// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the whole API and calls it like the Sessiya Savolchi desktop app does
// (D126): plain HTTP from Node, only the session cookie, no Origin header.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import sharp from "sharp";
import { DbFixture } from "../../test/db-fixtures.js";
import { SessionsService } from "../auth/sessions.service.js";
import { DesktopAccessService } from "../desktop/desktop-access.service.js";
import { MAX_PENDING } from "./submissions.service.js";

const url = process.env.TEST_DATABASE_URL;

type Q = { text: string; options: { text: string; correct: boolean }[] };
const q = (text: string, correct = [true, false]): Q => ({
  text,
  options: correct.map((c, i) => ({ text: `${text} v${i + 1}`, correct: c })),
});
/** The response fields the tests read; the rest is checked with toMatchObject. */
interface Note {
  at: number;
  decision: string;
  number?: number;
  questionId?: string;
  comment?: string;
}
interface Body {
  id: string;
  status: string;
  code?: string;
  message?: string;
  total: number;
  firstNumber: number;
  lastNumber: number;
  items: Body[];
  teacher?: { id: string };
  subject: { id: string };
  archived: boolean;
  reviewNotes: Note[];
  review: { questions: unknown[] };
}

const json = (questions: unknown[]) =>
  JSON.stringify({ format: "sessiya.questions.v1", questions });

describe.skipIf(!url)("Teacher role and review queue over HTTP (D126)", () => {
  let app: INestApplication;
  let base: string;
  let f: DbFixture;
  const cookie: Record<string, string> = {};
  /** Activation tokens of the PCs activated for the teacher-route callers (D127) */
  const activation: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let subjectId: string;
  let otherSubjectId: string;
  let archivedSubjectId: string;
  /** Stands in for R2: takes every upload */
  let storage: Server;
  const madeImages: string[] = [];

  async function call(
    who: string | null,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: Body & Body[]; headers: Headers }> {
    const headers: Record<string, string> = {};
    if (who) headers.cookie = `__Host-sid=${cookie[who]}`;
    if (who && activation[who]) headers["x-savolchi-activation"] = activation[who];
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, body: parsed as Body & Body[], headers: res.headers };
  }

  function form(content: string, fields: Record<string, string> = {}, name = "savollar.json") {
    const fd = new FormData();
    fd.append("file", new Blob([content], { type: "application/json" }), name);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fd;
  }
  const submit = (
    who: string,
    content: string,
    clientRequestId: string = randomUUID(),
    subject = subjectId,
  ) =>
    call(who, "POST", `/teacher/subjects/${subject}/submissions`, form(content, { clientRequestId, title: "Qoralama 1" }));

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    storage = createServer((req, res) => req.resume().on("end", () => res.end()));
    await new Promise<void>((done) => storage.listen(0, "127.0.0.1", done));
    vi.stubEnv("R2_ENDPOINT", `http://127.0.0.1:${(storage.address() as AddressInfo).port}`);
    vi.stubEnv("R2_BUCKET", "test-images");
    vi.stubEnv("R2_ACCESS_KEY_ID", "test");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "test");
    f = new DbFixture(url!);
    const { AppModule } = await import("../../app.module.js");
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    const address = app.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${address.port}`;

    const sessions = app.get(SessionsService);
    for (const role of ["STUDENT", "AGENT", "TEACHER", "ADMIN", "SUPER_ADMIN"] as const) {
      const u = await f.user(role, role.toLowerCase().replace("_", ""));
      ids[role] = u.id;
      cookie[role] = (await sessions.create(u.id, {})).token;
    }
    const t2 = await f.user("TEACHER", "teacher2");
    ids.TEACHER2 = t2.id;
    cookie.TEACHER2 = (await sessions.create(t2.id, {})).token;

    // Teacher routes need an activated Savolchi PC (D127)
    const desktop = app.get(DesktopAccessService);
    for (const who of ["TEACHER", "TEACHER2", "SUPER_ADMIN"]) {
      const user = await f.prisma.user.findUniqueOrThrow({ where: { id: ids[who] } });
      const { code } = await desktop.issue({ id: ids.SUPER_ADMIN, role: "SUPER_ADMIN" }, user.id, {});
      activation[who] = (await desktop.activate(user, { code, deviceId: randomUUID() }, {})).activationToken;
    }

    subjectId = (await f.subject("Fizika")).id;
    otherSubjectId = (await f.subject("Kimyo")).id;
    archivedSubjectId = (await f.subject("Tarix")).id;
    await f.question(subjectId, 1, [true, false]);
  });

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
    await new Promise((done) => storage.close(done));
    // A hotspot question cannot lose its picture, so its rows go first
    const withImage = { imageId: { in: madeImages } };
    await f?.prisma.questionOption.deleteMany({ where: { question: withImage } });
    await f?.prisma.question.deleteMany({ where: withImage });
    await f?.prisma.questionImage.deleteMany({ where: { id: { in: madeImages } } });
    await f?.cleanup();
  });

  it("admin makes a user a teacher and assigns subjects", async () => {
    const assign = (s: string) =>
      call("ADMIN", "PUT", `/admin/teachers/${ids.TEACHER}/subjects/${s}`);
    expect((await assign(subjectId)).status).toBe(200);
    expect((await assign(archivedSubjectId)).status).toBe(200);
    await f.prisma.subject.update({ where: { id: archivedSubjectId }, data: { archivedAt: new Date() } });
    // Only a TEACHER gets subjects; an archived subject cannot be given
    const notTeacher = await call("ADMIN", "PUT", `/admin/teachers/${ids.AGENT}/subjects/${subjectId}`);
    expect(notTeacher.status).toBe(422);
    expect(notTeacher.body.code).toBe("NOT_A_TEACHER");
    const archived = await call("ADMIN", "PUT", `/admin/teachers/${ids.TEACHER2}/subjects/${archivedSubjectId}`);
    expect(archived.status).toBe(422);
    expect(archived.body.code).toBe("SUBJECT_NOT_LIVE");

    const adminView = await call("ADMIN", "GET", `/admin/teachers/${ids.TEACHER}/subjects`);
    expect(adminView.body.map((r: Body) => [r.subject.id, r.archived])).toEqual(
      expect.arrayContaining([[subjectId, false], [archivedSubjectId, true]]),
    );
    const journal = await f.prisma.adminAction.count({
      where: { adminId: ids.ADMIN, action: "ASSIGN_TEACHER_SUBJECT" },
    });
    expect(journal).toBe(2);
  });

  it("signs a native client in with only the cookie: /me says TEACHER", async () => {
    const me = await call("TEACHER", "GET", "/me");
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: ids.TEACHER, role: "TEACHER", profileCompleted: false });
  });

  it("guards every teacher and review route by role and assignment", async () => {
    expect((await call(null, "GET", "/teacher/subjects")).status).toBe(401);
    for (const who of ["STUDENT", "AGENT", "ADMIN"])
      expect((await call(who, "GET", "/teacher/subjects")).status).toBe(403);
    expect((await call("SUPER_ADMIN", "GET", "/teacher/subjects")).status).toBe(200);
    for (const path of ["/admin/submissions", `/admin/teachers/${ids.TEACHER}/subjects`])
      expect((await call("TEACHER", "GET", path)).status).toBe(403);

    const mine = await call("TEACHER", "GET", "/teacher/subjects");
    expect(mine.status).toBe(200);
    expect(mine.body).toEqual([
      expect.objectContaining({
        subject: { id: subjectId, name: expect.stringContaining("Fizika") },
        isSchool: false,
        archived: false,
        liveQuestionCount: 1,
      }),
    ]);

    const list = await call("TEACHER", "GET", `/teacher/subjects/${subjectId}/questions`);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, pageSize: 50 });
    expect((await call("TEACHER", "GET", `/teacher/questions/${list.body.items[0].id}`)).status).toBe(200);
    expect((await call("TEACHER2", "GET", `/teacher/questions/${list.body.items[0].id}`)).status).toBe(403);

    for (const s of [otherSubjectId, archivedSubjectId]) {
      const res = await call("TEACHER", "GET", `/teacher/subjects/${s}/questions`);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ statusCode: 403, error: "Forbidden", code: "SUBJECT_NOT_ASSIGNED" });
    }
    expect((await call("TEACHER", "GET", `/teacher/subjects/${randomUUID()}/questions`)).status).toBe(404);
  });

  it("the super admin works with every live subject, without assignments", async () => {
    const mine = await call("SUPER_ADMIN", "GET", "/teacher/subjects");
    expect(mine.status).toBe(200);
    const listed = mine.body.map((r: Body) => r.subject.id);
    expect(listed).toEqual(expect.arrayContaining([subjectId, otherSubjectId]));
    expect(listed).not.toContain(archivedSubjectId);
    expect((await call("SUPER_ADMIN", "GET", `/teacher/subjects/${otherSubjectId}/questions`)).status).toBe(200);
    const archived = await call("SUPER_ADMIN", "GET", `/teacher/subjects/${archivedSubjectId}/questions`);
    expect(archived.status).toBe(403);
    expect(archived.body.code).toBe("SUBJECT_NOT_ASSIGNED");
    // Still only from an activated PC
    const noPc = await fetch(`${base}/api/teacher/subjects`, { headers: { cookie: `__Host-sid=${cookie.SUPER_ADMIN}` } });
    expect(noPc.status).toBe(403);
  });

  it("previews like the admin import and counts pending submissions", async () => {
    const res = await call(
      "TEACHER",
      "POST",
      `/teacher/subjects/${subjectId}/submissions/preview`,
      form(json([q("Yangi 1"), q("Yangi 1"), { text: "Buzuq", options: [] }])),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      format: "json",
      valid: 2,
      duplicates: [{ at: 2, firstAt: 1 }],
      errors: [{ at: 3 }],
      pendingSubmissions: 0,
    });
    expect(await f.prisma.questionSubmission.count({ where: { teacherId: ids.TEACHER } })).toBe(0);
  });

  it("rejects whole-file errors, files without valid questions and non-JSON files", async () => {
    const broken = await submit("TEACHER", "{ not json");
    expect(broken.status).toBe(400);
    expect(broken.body.message).toBe("JSON o'qib bo'lmadi: fayl tuzilishi buzilgan");
    const empty = await submit("TEACHER", json([{ text: "x", options: [] }]));
    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe("NO_VALID_QUESTIONS");
    const text = await call(
      "TEACHER",
      "POST",
      `/teacher/subjects/${subjectId}/submissions`,
      form("## Savol?\n+ha\n-yo'q", { clientRequestId: randomUUID() }, "savollar.txt"),
    );
    expect(text.status).toBe(400);
    expect(text.body.code).toBe("JSON_ONLY");
    const noId = await call("TEACHER", "POST", `/teacher/subjects/${subjectId}/submissions`, form(json([q("a")])));
    expect(noId.status).toBe(400);
  });

  it("stores a submission once per clientRequestId, and only for its own bytes", async () => {
    const id = randomUUID();
    const content = json([q("Idem 1"), q("Idem 2")]);
    const first = await submit("TEACHER", content, id);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      status: "PENDING",
      questionCount: 2,
      clientRequestId: id,
      title: "Qoralama 1",
      reviewNotes: null,
      subject: { id: subjectId, isSchool: false },
    });
    expect(first.body.teacher).toBeUndefined();
    const again = await submit("TEACHER", content, id);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    const other = await submit("TEACHER", json([q("Boshqa")]), id);
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("CLIENT_REQUEST_ID_REUSED");

    // Own only: another teacher sees 404; the file comes back as sent
    expect((await call("TEACHER2", "GET", `/teacher/submissions/${first.body.id}`)).status).toBe(404);
    const file = await call("TEACHER", "GET", `/teacher/submissions/${first.body.id}/file`);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toContain("attachment");
    expect(JSON.stringify(file.body)).toBe(content);

    const withdrawn = await call("TEACHER", "POST", `/teacher/submissions/${first.body.id}/withdraw`);
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.status).toBe("WITHDRAWN");
    const twice = await call("TEACHER", "POST", `/teacher/submissions/${first.body.id}/withdraw`);
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe("SUBMISSION_NOT_PENDING");
    const late = await call("ADMIN", "POST", `/admin/submissions/${first.body.id}/publish`, {});
    expect(late.status).toBe(409);
  });

  it("publishes all: gap-free numbers, the teacher as author, numbers per position", async () => {
    const sent = await submit("TEACHER", json([q("Pub 1"), q("Pub 2", [true, true, false])]));
    const queue = await call("ADMIN", "GET", "/admin/submissions?status=PENDING");
    expect(queue.body.items.map((r: Body) => r.id)).toContain(sent.body.id);
    expect(queue.body.items.find((r: Body) => r.id === sent.body.id)?.teacher?.id).toBe(ids.TEACHER);

    const detail = await call("ADMIN", "GET", `/admin/submissions/${sent.body.id}`);
    expect(detail.body.review.questions[1]).toMatchObject({
      at: 2,
      type: "MULTIPLE_CHOICE",
      text: "Pub 2",
      options: [{ correct: true }, { correct: true }, { correct: false }],
      duplicate: false,
    });

    const [a, b] = await Promise.all([
      call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/publish`, { comments: [{ at: 1, comment: "Yaxshi" }] }),
      call("SUPER_ADMIN", "POST", `/admin/submissions/${sent.body.id}/publish`, {}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const done = a.status === 200 ? a.body : b.body;
    expect(done).toMatchObject({ status: "PUBLISHED", createdCount: 2, firstNumber: 2, lastNumber: 3 });

    const view = await call("TEACHER", "GET", `/teacher/submissions/${sent.body.id}`);
    expect(view.body.status).toBe("PUBLISHED");
    expect(view.body.reviewNotes).toEqual([
      { at: 1, decision: "PUBLISHED", number: 2, questionId: expect.any(String), ...(a.status === 200 && { comment: "Yaxshi" }) },
      { at: 2, decision: "PUBLISHED", number: 3, questionId: expect.any(String) },
    ]);
    const made = await f.prisma.question.findUniqueOrThrow({ where: { id: view.body.reviewNotes[0].questionId } });
    expect(made).toMatchObject({ createdById: ids.TEACHER, status: "PUBLISHED", position: 2, subjectId });
    expect(await f.prisma.adminAction.count({ where: { targetId: sent.body.id, action: "PUBLISH_SUBMISSION" } })).toBe(1);
  });

  it("publishes part: admin skips, duplicates that appeared meanwhile, broken ones", async () => {
    const sent = await submit(
      "TEACHER",
      json([q("Part 1"), q("Part 2"), q("Part 3"), { text: "Buzuq", options: [] }, q("Part 5")]),
    );
    // The bank gets "Part 3" after the submit: it is skipped as a duplicate
    await call(
      "ADMIN",
      "POST",
      `/admin/subjects/${subjectId}/import/commit`,
      form(json([q("Part 3"), q("Part 5")])),
    );
    const res = await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/publish`, {
      skip: [2],
      includeDuplicates: [5],
      adminComment: "Ikkinchisi xato",
      comments: [{ at: 2, comment: "Javob noto'g'ri" }],
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "PARTIALLY_PUBLISHED", createdCount: 2, adminComment: "Ikkinchisi xato" });
    expect(res.body.reviewNotes.map((n: Note) => [n.at, n.decision, n.comment])).toEqual([
      [1, "PUBLISHED", undefined],
      [2, "SKIPPED_BY_ADMIN", "Javob noto'g'ri"],
      [3, "SKIPPED_DUPLICATE", undefined],
      [4, "SKIPPED_ERROR", undefined],
      [5, "PUBLISHED", undefined],
    ]);
    const numbers = res.body.reviewNotes.filter((n: Note) => n.number).map((n: Note) => n.number);
    expect(numbers).toEqual([res.body.firstNumber, res.body.lastNumber]);
    expect(res.body.lastNumber - res.body.firstNumber).toBe(1);
  });

  it("refuses to publish nothing; rejecting needs a comment", async () => {
    const sent = await submit("TEACHER", json([q("Rej 1")]));
    const nothing = await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/publish`, { skip: [1] });
    expect(nothing.status).toBe(422);
    expect(nothing.body.code).toBe("NOTHING_TO_PUBLISH");
    expect((await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/reject`, {})).status).toBe(400);
    const rejected = await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/reject`, {
      adminComment: "Mavzuga mos emas",
      comments: [{ at: 1, comment: "Qayta yozing" }],
    });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({
      status: "REJECTED",
      adminComment: "Mavzuga mos emas",
      reviewNotes: [{ at: 1, decision: "SKIPPED_BY_ADMIN", comment: "Qayta yozing" }],
    });
    expect((await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/reject`, { adminComment: "x" })).status).toBe(409);
  });

  it("takes a file with pictures: uploaded first, shown to the admin, published (D143)", async () => {
    const source = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#c81e1e" } })
      .withMetadata({ exif: { IFD0: { ImageDescription: randomUUID() } } })
      .jpeg()
      .toBuffer();
    const picture = () => {
      const fd = new FormData();
      fd.append("file", new Blob([new Uint8Array(source)]), "img_001.jpg");
      return fd;
    };
    expect((await call("STUDENT", "POST", "/teacher/images", picture())).status).toBe(403);
    const image = await call("TEACHER", "POST", "/teacher/images", picture());
    expect(image.status).toBe(201);
    madeImages.push(image.body.id);
    expect((await call("TEACHER", "POST", "/teacher/images", picture())).body.id).toBe(image.body.id);

    const area = { shape: "rect", left: 10, top: 10, width: 20, height: 20 };
    const content = json([
      { ...q("Rasmli"), id: "a1", image: "images/img_001.jpg" },
      { type: "HOTSPOT", text: "Belgilang", image: "images/img_001.jpg", hotspot: { areas: [area] } },
      { ...q("Rasmi yo'q"), image: "images/img_002.jpg" },
    ]);
    const images = JSON.stringify({ "images/img_001.jpg": image.body.id });
    const path = `/teacher/subjects/${subjectId}/submissions`;
    const preview = await call("TEACHER", "POST", `${path}/preview`, form(content, { images }));
    expect(preview.body).toMatchObject({
      valid: 2,
      errors: [{ at: 3, message: "Rasm yuklanmagan: images/img_002.jpg" }],
      questions: [{ at: 1, image: { width: 40, height: 20 } }, { at: 2 }],
    });
    expect((await call("TEACHER", "POST", `${path}/preview`, form(content, { images: "[1]" }))).status).toBe(400);
    const unknown = JSON.stringify({ "images/img_001.jpg": randomUUID() });
    expect((await call("TEACHER", "POST", `${path}/preview`, form(content, { images: unknown }))).status).toBe(400);

    const clientRequestId = randomUUID();
    const more = JSON.stringify({ ...JSON.parse(images), "images/img_002.jpg": image.body.id });
    const sent = await call("TEACHER", "POST", path, form(content, { images, clientRequestId }));
    expect(sent.status).toBe(201);
    expect((await call("TEACHER", "POST", path, form(content, { images, clientRequestId }))).status).toBe(200);
    expect((await call("TEACHER", "POST", path, form(content, { images: more, clientRequestId }))).status).toBe(409);

    const review = await call("ADMIN", "GET", `/admin/submissions/${sent.body.id}`);
    expect(review.body.review.questions).toMatchObject([
      { at: 1, image: { width: 40 }, areas: null },
      { at: 2, image: { width: 40 }, areas: [area] },
    ]);
    const done = await call("ADMIN", "POST", `/admin/submissions/${sent.body.id}/publish`, {});
    expect(done.status).toBe(200);
    const rows = await f.prisma.question.findMany({
      where: { id: { in: done.body.reviewNotes.flatMap((n) => n.questionId ?? []) } },
      orderBy: { position: "asc" },
      select: { imageId: true, type: true, sourceId: true },
    });
    expect(rows).toEqual([
      { imageId: image.body.id, type: "SINGLE_CHOICE", sourceId: "a1" },
      { imageId: image.body.id, type: "HOTSPOT", sourceId: null },
    ]);
  });

  it(`caps pending submissions at ${MAX_PENDING} per teacher`, async () => {
    await call("ADMIN", "PUT", `/admin/teachers/${ids.TEACHER2}/subjects/${subjectId}`);
    for (let i = 0; i < MAX_PENDING; i++)
      expect((await submit("TEACHER2", json([q(`Cap ${i}`)]))).status).toBe(201);
    const over = await submit("TEACHER2", json([q("Cap over")]));
    expect(over.status).toBe(409);
    expect(over.body.code).toBe("TOO_MANY_PENDING");
    const page = await call("TEACHER2", "GET", "/teacher/submissions?status=PENDING");
    expect(page.body.total).toBe(MAX_PENDING);
  });

  it("taking the teacher role away removes subjects and withdraws pending files", async () => {
    const res = await call("ADMIN", "PATCH", `/admin/users/${ids.TEACHER2}/role`, { role: "STUDENT" });
    expect(res.status).toBe(200);
    expect(await f.prisma.teacherSubject.count({ where: { teacherId: ids.TEACHER2 } })).toBe(0);
    expect(
      await f.prisma.questionSubmission.count({ where: { teacherId: ids.TEACHER2, status: "PENDING" } }),
    ).toBe(0);
    expect(
      await f.prisma.questionSubmission.count({ where: { teacherId: ids.TEACHER2, status: "WITHDRAWN" } }),
    ).toBe(MAX_PENDING);
  });

  it("answers the desktop version notice without a session", async () => {
    const res = await call(null, "GET", "/desktop/savolchi/version");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(res.body).toHaveProperty("minVersion");
  });
});
