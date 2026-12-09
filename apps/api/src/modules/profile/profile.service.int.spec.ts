// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { loadEnv } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ProfileService, TERMS_VERSION } from './profile.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('ProfileService (database)', () => {
  let prisma: PrismaService;
  let profiles: ProfileService;
  const tag = `t${Date.now()}`;
  const ids = { user: '', uniA: '', uniB: '', uniOff: '', progA: '', termA: '', termB: '', termOff: '', termClosed: '' };

  beforeAll(async () => {
    prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
    profiles = new ProfileService(prisma);
    const uni = (slug: string, isActive: boolean) =>
      prisma.university.create({ data: { slug: `${tag}-${slug}`, name: `${tag} ${slug}`, city: 'Toshkent', isActive } });
    const [a, b, off] = await Promise.all([uni('a', true), uni('b', true), uni('off', false)]);
    const program = (universityId: string, name: string, isActive = true) =>
      prisma.program.create({ data: { universityId, name, isActive } });
    const term = (programId: string, course: number, semester: number, isActive = true) =>
      prisma.programTerm.create({ data: { programId, course, semester, isActive } });

    const progA = await program(a.id, 'Dasturiy injiniring');
    const termA = await term(progA.id, 1, 2);
    await term(progA.id, 1, 1);
    const termClosed = await term(progA.id, 2, 1, false);
    await program(a.id, 'Buxgalteriya');
    await program(a.id, 'Yopiq', false);
    const termB = await term((await program(b.id, 'Dasturiy injiniring')).id, 1, 1);
    const termOff = await term((await program(off.id, 'Dasturiy injiniring')).id, 1, 1);
    const user = await prisma.user.create({ data: { telegramId: BigInt(Date.now()), displayName: 'Test' } });
    Object.assign(ids, {
      user: user.id, uniA: a.id, uniB: b.id, uniOff: off.id, progA: progA.id,
      termA: termA.id, termB: termB.id, termOff: termOff.id, termClosed: termClosed.id,
    });
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: ids.user } });
    const unis = [ids.uniA, ids.uniB, ids.uniOff];
    await prisma.programTerm.deleteMany({ where: { program: { universityId: { in: unis } } } });
    await prisma.program.deleteMany({ where: { universityId: { in: unis } } });
    await prisma.university.deleteMany({ where: { id: { in: unis } } });
    await prisma.$disconnect();
  });

  it('lists active universities, programmes and their active terms in order', async () => {
    const names = (await profiles.listUniversities()).map((u) => u.name);
    expect(names).toContain(`${tag} a`);
    expect(names).not.toContain(`${tag} off`);
    const programs = await profiles.listPrograms(ids.uniA);
    expect(programs.map((p) => p.name)).toEqual(['Buxgalteriya', 'Dasturiy injiniring']);
    expect(programs[0]!.terms).toEqual([]);
    expect(programs[1]!.terms.map((t) => [t.course, t.semester])).toEqual([[1, 1], [1, 2]]);
    await expect(profiles.listPrograms(ids.uniOff)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates the profile only with the terms accepted, then updates it without them (D111)', async () => {
    expect(await profiles.get(ids.user)).toBeNull();
    await expect(profiles.upsert(ids.user, { universityId: ids.uniA, programTermId: ids.termA })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await profiles.get(ids.user)).toBeNull();

    const created = await profiles.upsert(ids.user, { universityId: ids.uniA, programTermId: ids.termA, acceptTerms: true });
    expect(created).toMatchObject({
      university: { id: ids.uniA },
      program: { id: ids.progA },
      term: { id: ids.termA, course: 1, semester: 2 },
    });
    const accepted = await prisma.user.findUniqueOrThrow({ where: { id: ids.user } });
    expect(accepted.termsAcceptedAt).toBeInstanceOf(Date);
    expect(accepted.termsVersion).toBe(TERMS_VERSION);

    const updated = await profiles.upsert(ids.user, { universityId: ids.uniB, programTermId: ids.termB });
    expect(updated).toMatchObject({ university: { id: ids.uniB }, term: { id: ids.termB } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: ids.user } });
    expect(after.termsAcceptedAt).toEqual(accepted.termsAcceptedAt);
  });

  it('rejects a term of another or inactive university, or an inactive term', async () => {
    const bad = (universityId: string, programTermId: string) =>
      expect(profiles.upsert(ids.user, { universityId, programTermId })).rejects.toBeInstanceOf(BadRequestException);
    await bad(ids.uniA, ids.termB);
    await bad(ids.uniOff, ids.termOff);
    await bad(ids.uniA, ids.termClosed);
  });

  it('renames the user', async () => {
    await profiles.rename(ids.user, 'Yangi ism');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.user } })).displayName).toBe('Yangi ism');
  });

  it('registers a teacher with only a university, and only on the first profile (D128)', async () => {
    const t = await prisma.user.create({ data: { telegramId: BigInt(Date.now()) + 7n, displayName: 'Ustoz' } });
    try {
      await expect(profiles.upsert(t.id, { universityId: ids.uniA, asTeacher: true })).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        profiles.upsert(t.id, { universityId: ids.uniA, programTermId: ids.termA, asTeacher: true, acceptTerms: true }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(profiles.upsert(t.id, { universityId: ids.uniOff, asTeacher: true, acceptTerms: true })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      const view = await profiles.upsert(t.id, { universityId: ids.uniA, asTeacher: true, acceptTerms: true });
      expect(view).toMatchObject({ university: { id: ids.uniA }, program: null, term: null });
      expect((await prisma.user.findUniqueOrThrow({ where: { id: t.id } })).role).toBe('TEACHER');
      // Editing: a teacher changes only the place, and cannot register again
      expect((await profiles.upsert(t.id, { universityId: ids.uniB })).university.id).toBe(ids.uniB);
      await expect(profiles.upsert(t.id, { universityId: ids.uniA, asTeacher: true })).rejects.toBeInstanceOf(BadRequestException);
      // A student still needs a term
      await expect(profiles.upsert(ids.user, { universityId: ids.uniA, acceptTerms: true })).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      await prisma.user.delete({ where: { id: t.id } });
    }
  });
});
