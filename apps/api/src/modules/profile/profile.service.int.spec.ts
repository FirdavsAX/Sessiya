// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { loadEnv } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ProfileService } from './profile.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('ProfileService (database)', () => {
  let prisma: PrismaService;
  let profiles: ProfileService;
  const tag = `t${Date.now()}`;
  const ids = { user: '', uniA: '', uniB: '', uniOff: '', facA: '', progA: '', progB: '', progOff: '' };

  beforeAll(async () => {
    prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
    profiles = new ProfileService(prisma);
    const uni = (slug: string, isActive: boolean) =>
      prisma.university.create({ data: { slug: `${tag}-${slug}`, name: `${tag} ${slug}`, city: 'Toshkent', isActive } });
    const [a, b, off] = await Promise.all([uni('a', true), uni('b', true), uni('off', false)]);
    const facA = await prisma.faculty.create({ data: { universityId: a.id, name: 'IT' } });
    const facB = await prisma.faculty.create({ data: { universityId: b.id, name: 'IT' } });
    const facOff = await prisma.faculty.create({ data: { universityId: off.id, name: 'IT' } });
    const progA = await prisma.program.create({ data: { facultyId: facA.id, name: 'Dasturiy injiniring' } });
    await prisma.program.create({ data: { facultyId: facA.id, name: 'Yopiq', isActive: false } });
    const progB = await prisma.program.create({ data: { facultyId: facB.id, name: 'Dasturiy injiniring' } });
    const progOff = await prisma.program.create({ data: { facultyId: facOff.id, name: 'Dasturiy injiniring' } });
    const user = await prisma.user.create({ data: { telegramId: BigInt(Date.now()), displayName: 'Test' } });
    Object.assign(ids, {
      user: user.id, uniA: a.id, uniB: b.id, uniOff: off.id, facA: facA.id, progA: progA.id, progB: progB.id, progOff: progOff.id,
    });
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: ids.user } });
    const unis = [ids.uniA, ids.uniB, ids.uniOff];
    await prisma.program.deleteMany({ where: { faculty: { universityId: { in: unis } } } });
    await prisma.faculty.deleteMany({ where: { universityId: { in: unis } } });
    await prisma.university.deleteMany({ where: { id: { in: unis } } });
    await prisma.$disconnect();
  });

  it('lists only active universities, faculties and programmes', async () => {
    const names = (await profiles.listUniversities()).map((u) => u.name);
    expect(names).toContain(`${tag} a`);
    expect(names).not.toContain(`${tag} off`);
    expect((await profiles.listPrograms(ids.facA)).map((p) => p.name)).toEqual(['Dasturiy injiniring']);
    await expect(profiles.listFaculties(ids.uniOff)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists the active programmes of a whole university', async () => {
    const facA2 = await prisma.faculty.create({ data: { universityId: ids.uniA, name: 'Iqtisod' } });
    await prisma.program.create({ data: { facultyId: facA2.id, name: 'Buxgalteriya' } });
    const facClosed = await prisma.faculty.create({ data: { universityId: ids.uniA, name: 'Yopiq', isActive: false } });
    await prisma.program.create({ data: { facultyId: facClosed.id, name: 'Yopiq fakultet' } });
    expect((await profiles.listUniversityPrograms(ids.uniA)).map((p) => p.name)).toEqual([
      'Buxgalteriya',
      'Dasturiy injiniring',
    ]);
    await expect(profiles.listUniversityPrograms(ids.uniOff)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates and then updates the profile', async () => {
    expect(await profiles.get(ids.user)).toBeNull();
    const created = await profiles.upsert(ids.user, { universityId: ids.uniA, programId: ids.progA, courseYear: 2 });
    expect(created).toMatchObject({ university: { id: ids.uniA }, faculty: { id: ids.facA }, courseYear: 2 });
    const updated = await profiles.upsert(ids.user, { universityId: ids.uniB, programId: ids.progB, courseYear: 3 });
    expect(updated).toMatchObject({ university: { id: ids.uniB }, program: { id: ids.progB }, courseYear: 3 });
  });

  it('rejects a programme of another or inactive university', async () => {
    await expect(
      profiles.upsert(ids.user, { universityId: ids.uniA, programId: ids.progB, courseYear: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      profiles.upsert(ids.user, { universityId: ids.uniOff, programId: ids.progOff, courseYear: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('renames the user', async () => {
    await profiles.rename(ids.user, 'Yangi ism');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.user } })).displayName).toBe('Yangi ism');
  });
});
