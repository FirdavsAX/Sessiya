// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { loadEnv } from "../../config/env.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { SubjectsAdminService } from "./subjects-admin.service.js";

const url = process.env.TEST_DATABASE_URL;
const missing = "00000000-0000-4000-8000-000000000000";

describe.skipIf(!url)("SubjectsAdminService (database)", () => {
  let prisma: PrismaService;
  let subjects: SubjectsAdminService;
  const tag = `t${Date.now()}`;
  let universityId: string;
  let termId: string;

  beforeAll(async () => {
    prisma = new PrismaService(
      loadEnv({ NODE_ENV: "test", DATABASE_URL: url }),
    );
    subjects = new SubjectsAdminService(prisma);
    const uni = await prisma.university.create({
      data: { slug: `${tag}-s`, name: `${tag} S`, city: "Termiz" },
    });
    universityId = uni.id;
    const program = await prisma.program.create({
      data: { universityId, name: "Davolash ishi" },
    });
    termId = (
      await prisma.programTerm.create({
        data: { programId: program.id, course: 1, semester: 1 },
      })
    ).id;
  });
  afterAll(async () => {
    const where = { programTerm: { program: { universityId } } };
    await prisma.topic.deleteMany({ where: { subject: where } });
    await prisma.subject.deleteMany({ where });
    await prisma.programTerm.deleteMany({
      where: { program: { universityId } },
    });
    await prisma.program.deleteMany({ where: { universityId } });
    await prisma.university.delete({ where: { id: universityId } });
    await prisma.$disconnect();
  });

  it("creates an unpublished subject with the default exam settings", async () => {
    const subject = await subjects.createSubject(termId, {
      name: "Anatomiya",
      priceAmount: 50_000,
    });
    expect(subject).toMatchObject({
      programTermId: termId,
      name: "Anatomiya",
      code: null,
      priceAmount: 50_000,
      isPublished: false,
      examQuestionCount: 25,
      examTotalPoints: 30,
      examPassPercent: 70,
      examTimeLimitMinutes: 25,
      examMaxMultipleChoice: 12,
      freeSampleCount: 10,
      topicCount: 0,
      questionCount: 0,
    });
    expect((await subjects.listSubjects(termId)).map((s) => s.id)).toEqual([
      subject.id,
    ]);
  });

  it("answers 409 on a duplicate name in the term and 404 on an unknown term or subject", async () => {
    await expect(
      subjects.createSubject(termId, { name: "Anatomiya", priceAmount: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      subjects.createSubject(missing, { name: "X", priceAmount: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(subjects.listSubjects(missing)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(subjects.getSubject(missing)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      subjects.updateSubject(missing, { name: "X" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      subjects.updateSubject(missing, { examQuestionCount: 30 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("derives total points and the 70% pass mark from the question count (D85)", async () => {
    const [subject] = await subjects.listSubjects(termId);
    const id = subject!.id;
    const changed = await subjects.updateSubject(id, {
      examQuestionCount: 26,
      examTimeLimitMinutes: 30,
    });
    expect(changed).toMatchObject({
      examTotalPoints: 31.2,
      examPassPercent: 70,
      examTimeLimitMinutes: 30,
    });
    await expect(
      subjects.updateSubject(id, { examTotalPoints: 30 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      subjects.updateSubject(id, { examPassPercent: 60 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await subjects.updateSubject(id, { examQuestionCount: 25 });
  });

  it("keeps multiple-choice questions at most half of the exam (D26)", async () => {
    await expect(
      subjects.createSubject(termId, {
        name: "Fiziologiya",
        priceAmount: 1,
        examQuestionCount: 20,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const [subject] = await subjects.listSubjects(termId);
    await expect(
      subjects.updateSubject(subject!.id, { examQuestionCount: 23 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      subjects.updateSubject(subject!.id, { examMaxMultipleChoice: 13 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      await subjects.updateSubject(subject!.id, {
        examQuestionCount: 20,
        examMaxMultipleChoice: 10,
      }),
    ).toMatchObject({
      examQuestionCount: 20,
      examMaxMultipleChoice: 10,
      isPublished: false,
    });
    // D69: no published questions yet, so it cannot be published
    await expect(
      subjects.updateSubject(subject!.id, { isPublished: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("adds, renames and reorders topics", async () => {
    const [subject] = await subjects.listSubjects(termId);
    const a = await subjects.createTopic(subject!.id, { name: "Suyaklar" });
    const b = await subjects.createTopic(subject!.id, { name: "Muskullar" });
    const c = await subjects.createTopic(subject!.id, { name: "Bo‘g‘imlar" });
    expect([a.position, b.position, c.position]).toEqual([1, 2, 3]);
    await expect(
      subjects.createTopic(subject!.id, { name: "Suyaklar" }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      subjects.createTopic(missing, { name: "X" }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(
      await subjects.renameTopic(b.id, { name: "Mushaklar" }),
    ).toMatchObject({ name: "Mushaklar" });
    await expect(
      subjects.renameTopic(b.id, { name: "Suyaklar" }),
    ).rejects.toBeInstanceOf(ConflictException);

    const names = (list: { name: string }[]) => list.map((t) => t.name);
    expect(names(await subjects.moveTopic(c.id, { direction: "up" }))).toEqual([
      "Suyaklar",
      c.name,
      "Mushaklar",
    ]);
    expect(names(await subjects.moveTopic(a.id, { direction: "up" }))).toEqual([
      "Suyaklar",
      c.name,
      "Mushaklar",
    ]);
    expect(
      names(await subjects.moveTopic(a.id, { direction: "down" })),
    ).toEqual([c.name, "Suyaklar", "Mushaklar"]);
    await expect(
      subjects.moveTopic(missing, { direction: "up" }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const detail = await subjects.getSubject(subject!.id);
    expect(detail).toMatchObject({
      topicCount: 3,
      term: {
        id: termId,
        course: 1,
        semester: 1,
        program: { name: "Davolash ishi" },
      },
      university: { id: universityId },
    });
    expect(names(detail.topics)).toEqual([c.name, "Suyaklar", "Mushaklar"]);
  });
});
