// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { UserRole } from '../../generated/prisma/client.js';
import { loadEnv } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { UsersAdminService } from './users-admin.service.js';

const url = process.env.TEST_DATABASE_URL;
const missing = '00000000-0000-4000-8000-000000000000';

describe.skipIf(!url)('UsersAdminService (database)', () => {
  let prisma: PrismaService;
  let users: UsersAdminService;
  const tag = `u${Date.now()}`;
  let seq = 0;
  const ids: string[] = [];

  const make = async (role: UserRole, name: string) => {
    const u = await prisma.user.create({
      data: {
        telegramId: BigInt(Date.now()) * 100n + BigInt(seq++),
        role,
        displayName: `${tag} ${name}`,
        telegramUsername: `${tag}_${name.toLowerCase()}`,
      },
    });
    ids.push(u.id);
    return u;
  };

  beforeAll(() => {
    prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
    users = new UsersAdminService(prisma);
  });
  afterAll(async () => {
    await prisma.adminAction.deleteMany({ where: { adminId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it('finds users by name or @username, admins first', async () => {
    const student = await make('STUDENT', 'Ali');
    const admin = await make('ADMIN', 'Vali');
    expect((await users.list({ q: tag })).map((u) => u.id)).toEqual([admin.id, student.id]);
    expect((await users.list({ q: `@${tag}_ALI` })).map((u) => u.id)).toEqual([student.id]);
    expect((await users.list({ q: tag, role: 'ADMIN' })).map((u) => u.id)).toEqual([admin.id]);
  });

  it('lets any admin make a student an agent and back; agents list on their own (D104)', async () => {
    const admin = await make('ADMIN', 'A4');
    const superAdmin = await make('SUPER_ADMIN', 'S4');
    const student = await make('STUDENT', 'St4');

    expect(await users.setRole(admin, student.id, { role: 'AGENT' })).toMatchObject({ role: 'AGENT' });
    expect((await users.list({ q: tag, role: 'AGENT' })).map((u) => u.id)).toEqual([student.id]);
    expect(await users.setRole(admin, student.id, { role: 'STUDENT' })).toMatchObject({ role: 'STUDENT' });
    expect(await users.setRole(admin, student.id, { role: 'AGENT' })).toMatchObject({ role: 'AGENT' });
    // An agent can become an admin; taking admin away, also to agent, is the super admin's.
    expect(await users.setRole(admin, student.id, { role: 'ADMIN' })).toMatchObject({ role: 'ADMIN' });
    await expect(users.setRole(admin, student.id, { role: 'AGENT' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(await users.setRole(superAdmin, student.id, { role: 'AGENT' })).toMatchObject({ role: 'AGENT' });

    // Admins first, then agents, then students.
    await make('STUDENT', 'St5');
    const rank = { SUPER_ADMIN: 4, ADMIN: 3, TEACHER: 2, AGENT: 1, STUDENT: 0 } as const;
    const ranks = (await users.list({ q: tag })).map((u) => rank[u.role]);
    expect(ranks).toEqual([...ranks].sort((x, y) => y - x));
    expect(ranks).toEqual(expect.arrayContaining([1, 0]));
  });

  it('lets any admin promote a student, but only the super admin demote an admin (D67)', async () => {
    const admin = await make('ADMIN', 'A1');
    const superAdmin = await make('SUPER_ADMIN', 'S1');
    const student = await make('STUDENT', 'St1');

    expect(await users.setRole(admin, student.id, { role: 'ADMIN' })).toMatchObject({ role: 'ADMIN' });
    await expect(users.setRole(admin, student.id, { role: 'STUDENT' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(await users.setRole(superAdmin, student.id, { role: 'STUDENT' })).toMatchObject({ role: 'STUDENT' });
    const journal = await prisma.adminAction.findMany({ where: { targetUserId: student.id }, orderBy: { createdAt: 'asc' } });
    expect(journal.map((j) => [j.adminId, j.action, j.details])).toEqual([
      [admin.id, 'CHANGE_ROLE', { from: 'STUDENT', to: 'ADMIN' }],
      [superAdmin.id, 'CHANGE_ROLE', { from: 'ADMIN', to: 'STUDENT' }],
    ]);
  });

  it('never changes a super admin or the actor themselves', async () => {
    const admin = await make('ADMIN', 'A2');
    const superAdmin = await make('SUPER_ADMIN', 'S2');
    const other = await make('SUPER_ADMIN', 'S3');

    await expect(users.setRole(admin, superAdmin.id, { role: 'STUDENT' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(users.setRole(superAdmin, other.id, { role: 'ADMIN' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(users.setRole(superAdmin, superAdmin.id, { role: 'STUDENT' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(users.setRole(admin, admin.id, { role: 'STUDENT' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(users.setRole(admin, missing, { role: 'ADMIN' })).rejects.toBeInstanceOf(NotFoundException);
  });
});
