// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { loadEnv } from "../../config/env.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { testImages } from "../../test/db-fixtures.js";
import { SubjectsAdminService } from "../academic/subjects-admin.service.js";
import { QuestionImportService } from "./question-import.service.js";
import { QuestionsAdminService } from "./questions-admin.service.js";

const url = process.env.TEST_DATABASE_URL;
const missing = "00000000-0000-4000-8000-000000000000";

/** n questions; every third has two correct answers; topics switch every 10. */
function textFile(n: number, offset = 0): string {
  const out: string[] = [];
  for (let i = 1 + offset; i <= n + offset; i++) {
    if ((i - 1) % 10 === 0) out.push(`# Mavzu ${Math.ceil(i / 10)}`);
    out.push(
      `## Savol ${i}?`,
      "+to‘g‘ri",
      i % 3 === 0 ? "+ham to‘g‘ri" : "-yo‘q",
      "-noto‘g‘ri",
    );
  }
  return out.join("\n");
}
const file = (content: string, name = "savollar.txt") => ({
  originalname: name,
  buffer: Buffer.from(content),
});

describe.skipIf(!url)("Question import and admin (database)", () => {
  let prisma: PrismaService;
  let importer: QuestionImportService;
  let questions: QuestionsAdminService;
  let subjects: SubjectsAdminService;
  let universityId: string;
  let subjectId: string;
  let adminId: string;
  let agentId: string;
  const admin = () => ({ id: adminId });

  beforeAll(async () => {
    prisma = new PrismaService(
      loadEnv({ NODE_ENV: "test", DATABASE_URL: url }),
    );
    importer = new QuestionImportService(prisma, testImages(prisma));
    questions = new QuestionsAdminService(prisma, testImages(prisma), importer);
    subjects = new SubjectsAdminService(prisma);
    const tag = `q${Date.now()}`;
    adminId = (
      await prisma.user.create({
        data: { displayName: "Admin", role: "ADMIN" },
      })
    ).id;
    agentId = (
      await prisma.user.create({
        data: { displayName: "Agent", role: "AGENT" },
      })
    ).id;
    universityId = (
      await prisma.university.create({
        data: { slug: tag, name: tag, city: "Termiz" },
      })
    ).id;
    const program = await prisma.program.create({
      data: { universityId, name: "P" },
    });
    const term = await prisma.programTerm.create({
      data: { programId: program.id, course: 1, semester: 1 },
    });
    subjectId = (
      await subjects.createSubject(term.id, {
        name: "Anatomiya",
        priceAmount: 1000,
      })
    ).id;
  });
  afterAll(async () => {
    const where = { subject: { programTerm: { program: { universityId } } } };
    await prisma.questionOption.deleteMany({ where: { question: where } });
    await prisma.question.updateMany({ where, data: { replacesId: null } });
    await prisma.question.deleteMany({ where });
    await prisma.topic.deleteMany({ where });
    await prisma.agentSubject.deleteMany({ where: { agentId } });
    await prisma.subject.deleteMany({
      where: { programTerm: { program: { universityId } } },
    });
    await prisma.programTerm.deleteMany({
      where: { program: { universityId } },
    });
    await prisma.program.deleteMany({ where: { universityId } });
    await prisma.university.delete({ where: { id: universityId } });
    await prisma.adminAction.deleteMany({ where: { adminId } });
    await prisma.user.deleteMany({ where: { id: { in: [adminId, agentId] } } });
    await prisma.$disconnect();
  });

  it("previews without writing anything", async () => {
    const preview = await importer.preview(
      subjectId,
      file(`${textFile(3)}\n## Broken\n-a\n-b`),
    );
    expect(preview).toMatchObject({
      format: "text",
      valid: 3,
      duplicates: [],
    });
    expect(preview.errors).toEqual([{ at: 14, message: "To'g'ri javob yo'q" }]);
    expect(preview.questions[2]).toMatchObject({
      type: "MULTIPLE_CHOICE",
      options: 3,
      duplicate: false,
    });
    expect(await prisma.question.count({ where: { subjectId } })).toBe(0);
  });

  it("publishes valid questions at once, numbers them and draws fixed samples (D69, D70)", async () => {
    const result = await importer.commit(
      subjectId,
      file(`${textFile(30)}\n## Broken\n+a`),
      [],
      adminId,
    );
    expect(result).toEqual({
      created: 30,
      skippedErrors: 1,
      skippedDuplicates: 0,
      firstNumber: 1,
      lastNumber: 30,
    });

    const page = await questions.list(subjectId, {});
    expect(page.total).toBe(30);
    expect(page.items.every((q) => q.status === "PUBLISHED")).toBe(true);
    expect(page.items.map((q) => q.position).slice(0, 3)).toEqual([1, 2, 3]);
    expect(page.items[0]!.options.map((o) => [o.text, o.isCorrect])).toEqual([
      ["to‘g‘ri", true],
      ["yo‘q", false],
      ["noto‘g‘ri", false],
    ]);
    expect(await prisma.topic.count({ where: { subjectId } })).toBe(0); // no topics in the MVP (D90)

    const samples = await prisma.question.findMany({
      where: { subjectId, isSample: true },
      select: { id: true },
    });
    expect(samples).toHaveLength(10);
    await importer.commit(subjectId, file(textFile(5, 30)), [], adminId);
    const after = await prisma.question.findMany({
      where: { subjectId, isSample: true },
      select: { id: true },
    });
    expect(after.map((q) => q.id).sort()).toEqual(
      samples.map((q) => q.id).sort(),
    );
  });

  it("skips duplicates unless the admin includes them, and continues the numbering", async () => {
    const content = `${textFile(2)}\n## Yangi savol?\n+ha\n-yo'q`;
    const preview = await importer.preview(subjectId, file(content));
    expect(preview.duplicates).toEqual([
      { at: 2, firstAt: null },
      { at: 6, firstAt: null },
    ]);
    expect(
      await importer.commit(subjectId, file(content), [6], adminId),
    ).toMatchObject({
      created: 2,
      skippedDuplicates: 1,
      firstNumber: 36,
      lastNumber: 37,
    });
  });

  it("finds questions by number or text", async () => {
    expect(
      (await questions.list(subjectId, { q: "#12" })).items.map(
        (q) => q.position,
      ),
    ).toEqual([12]);
    expect(
      (await questions.list(subjectId, { q: "savol 2" })).total,
    ).toBeGreaterThan(1);
    await expect(questions.list(missing, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("fixes a published question by copy, keeping its number and sample mark (D53)", async () => {
    const [old] = (await questions.list(subjectId, { q: "5" })).items;
    const fixed = await questions.fix(
      old!.id,
      {
        text: "Savol 5 (tuzatilgan)?",
        explanation: "Izoh",
        options: [
          { text: "A", correct: true },
          { text: "B", correct: true },
          { text: "C", correct: false },
        ],
      },
      admin(),
    );
    expect(fixed).toMatchObject({
      position: 5,
      status: "PUBLISHED",
      type: "MULTIPLE_CHOICE",
      replacesId: old!.id,
      createdBy: { id: adminId, role: "ADMIN" },
    });
    expect(fixed.isSample).toBe(old!.isSample);
    expect(await questions.get(old!.id)).toMatchObject({
      status: "ARCHIVED",
      text: old!.text,
    });
    expect(
      (
        await questions.list(subjectId, { q: "5", status: "PUBLISHED" })
      ).items.map((q) => q.id),
    ).toEqual([fixed.id]);

    await expect(
      questions.fix(
        old!.id,
        {
          text: "x",
          options: fixed.options.map((o) => ({
            text: o.text,
            correct: o.isCorrect,
          })),
        },
        admin(),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      questions.fix(
        fixed.id,
        {
          text: "x",
          options: [
            { text: "a", correct: false },
            { text: "b", correct: false },
          ],
        },
        admin(),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("archives a sample and draws another one; never archives twice", async () => {
    const sample = await prisma.question.findFirstOrThrow({
      where: { subjectId, isSample: true, status: "PUBLISHED" },
    });
    expect(await questions.archive(sample.id, adminId)).toMatchObject({
      status: "ARCHIVED",
      isSample: false,
    });
    expect(
      await prisma.question.count({
        where: { subjectId, isSample: true, status: "PUBLISHED" },
      }),
    ).toBe(10);
    await expect(questions.archive(sample.id, adminId)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("lets an admin choose the samples: the full number, only live questions (D144)", async () => {
    const live = await prisma.question.findMany({
      where: { subjectId, status: "PUBLISHED" },
      orderBy: { position: "asc" },
    });
    const ids = live.slice(0, 10).map((q) => q.id);
    const chosen = async () =>
      (await questions.list(subjectId, { status: "PUBLISHED", sample: true })).items.map((q) => q.id);

    const page = await questions.chooseSamples(subjectId, { questionIds: ids });
    expect(page.items.map((q) => q.id)).toEqual(ids);
    expect(await prisma.question.count({ where: { subjectId, isSample: true } })).toBe(10);

    const choose = (questionIds: string[]) => questions.chooseSamples(subjectId, { questionIds });
    await expect(choose(ids.slice(1))).rejects.toBeInstanceOf(BadRequestException);
    await expect(choose([...ids.slice(1), ids[1]!])).rejects.toBeInstanceOf(BadRequestException);
    const archived = await prisma.question.findFirstOrThrow({ where: { subjectId, status: "ARCHIVED" } });
    await expect(choose([...ids.slice(1), archived.id])).rejects.toBeInstanceOf(ConflictException);
    await expect(questions.chooseSamples(missing, { questionIds: [] })).rejects.toBeInstanceOf(NotFoundException);
    expect(await chosen()).toEqual(ids);

    // Archiving a chosen one leaves the other nine as they are
    await questions.archive(ids[0]!, adminId);
    const after = await chosen();
    expect(after).toHaveLength(10);
    expect(after).toEqual(expect.arrayContaining(ids.slice(1)));
    await questions.restore(ids[0]!, adminId);
  });

  it("publishes the subject only with enough questions; sample count changes re-sync", async () => {
    await expect(
      subjects.updateSubject(subjectId, {
        isPublished: true,
        examQuestionCount: 50,
        examMaxMultipleChoice: 10,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      await subjects.updateSubject(subjectId, { isPublished: true }),
    ).toMatchObject({ isPublished: true, questionCount: 36 });
    await subjects.updateSubject(subjectId, { freeSampleCount: 4 });
    expect(
      await prisma.question.count({ where: { subjectId, isSample: true } }),
    ).toBe(4);
  });

  it("refuses a file that is not UTF-8 and a broken JSON file on commit", async () => {
    await expect(
      importer.preview(subjectId, {
        originalname: "a.txt",
        buffer: Buffer.from([0xff, 0xfe, 0x00]),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      importer.commit(subjectId, file("{", "a.json"), [], adminId),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
