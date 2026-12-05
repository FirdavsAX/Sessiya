// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, NotFoundException } from "@nestjs/common";
import { loadEnv } from "../../config/env.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AcademicAdminService } from "./academic-admin.service.js";

const url = process.env.TEST_DATABASE_URL;
const missing = "00000000-0000-4000-8000-000000000000";

describe.skipIf(!url)("AcademicAdminService (database)", () => {
  let prisma: PrismaService;
  let academic: AcademicAdminService;
  const tag = `t${Date.now()}`;
  const created: string[] = [];

  beforeAll(() => {
    prisma = new PrismaService(
      loadEnv({ NODE_ENV: "test", DATABASE_URL: url }),
    );
    academic = new AcademicAdminService(prisma);
  });
  afterAll(async () => {
    await prisma.programTerm.deleteMany({
      where: { program: { universityId: { in: created } } },
    });
    await prisma.program.deleteMany({
      where: { universityId: { in: created } },
    });
    await prisma.university.deleteMany({ where: { id: { in: created } } });
    await prisma.$disconnect();
  });

  it("creates a university hidden from students until it is activated", async () => {
    const uni = await academic.createUniversity({
      slug: `${tag}-a`,
      name: `${tag} A`,
      city: "Termiz",
    });
    created.push(uni.id);
    expect(uni).toMatchObject({ slug: `${tag}-a`, isActive: false });
    expect((await academic.listUniversities()).map((u) => u.id)).toContain(
      uni.id,
    );

    const updated = await academic.updateUniversity(uni.id, {
      name: `${tag} A2`,
      isActive: true,
    });
    expect(updated).toMatchObject({ name: `${tag} A2`, isActive: true });
  });

  it("answers 409 on a duplicate slug and 404 on an unknown university", async () => {
    await expect(
      academic.createUniversity({ slug: `${tag}-a`, name: "x", city: "y" }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      academic.updateUniversity(missing, { name: "x" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(academic.listPrograms(missing)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      academic.createProgram(missing, { name: "x" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("adds programmes and their terms one by one, in order, without duplicates", async () => {
    const [uniId] = created as [string];
    const program = await academic.createProgram(uniId, {
      name: "Davolash ishi",
    });
    expect(program).toMatchObject({
      name: "Davolash ishi",
      isActive: true,
      terms: [],
    });
    await expect(
      academic.createProgram(uniId, { name: "Davolash ishi" }),
    ).rejects.toBeInstanceOf(ConflictException);

    const second = await academic.createTerm(program.id, {
      course: 1,
      semester: 2,
    });
    await academic.createTerm(program.id, { course: 1, semester: 1 });
    await expect(
      academic.createTerm(program.id, { course: 1, semester: 2 }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      academic.createTerm(missing, { course: 1, semester: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(
      await academic.updateTerm(second.id, { isActive: false }),
    ).toMatchObject({ isActive: false, subjectCount: 0 });
    await expect(
      academic.updateTerm(second.id, { semester: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);

    const [listed] = await academic.listPrograms(uniId);
    expect(
      listed!.terms.map((t) => [t.course, t.semester, t.isActive]),
    ).toEqual([
      [1, 1, true],
      [1, 2, false],
    ]);
    expect(
      await academic.updateProgram(program.id, { isActive: false }),
    ).toMatchObject({ isActive: false });
  });
});
