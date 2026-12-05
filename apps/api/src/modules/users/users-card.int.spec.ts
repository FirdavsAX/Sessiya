// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessAdminService } from '../access/access-admin.service.js';
import { SessionsService } from '../auth/sessions.service.js';
import { UsersAdminService } from './users-admin.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('UsersAdminService card and blocking (database)', () => {
  let db: DbFixture;
  let users: UsersAdminService;
  let access: AccessAdminService;
  let sessions: SessionsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    users = new UsersAdminService(db.prisma);
    access = new AccessAdminService(db.prisma);
    sessions = new SessionsService(db.prisma);
  });
  afterAll(() => db.cleanup());

  it('finds a user by Telegram id', async () => {
    const user = await db.user();
    expect((await users.list({ q: user.telegramId.toString() })).map((u) => u.id)).toEqual([user.id]);
  });

  it('shows purchases, access and the journal on the card', async () => {
    const [a, user, subject] = await Promise.all([db.user('ADMIN', 'Admin'), db.user(), db.subject()]);
    const purchase = await access.grant(a.id, user.id, { subjectId: subject.id, note: 'naqd' });
    const card = await users.card(user.id);
    expect(card.telegramId).toBe(user.telegramId.toString());
    expect(card.purchases).toMatchObject([{ id: purchase.id, subject: { name: subject.name }, createdBy: { id: a.id } }]);
    expect(card.subjectAccess).toMatchObject([{ subject: { id: subject.id }, revokedAt: null }]);
    expect(card.journal).toMatchObject([{ action: 'GRANT_ACCESS', admin: { id: a.id }, note: 'naqd' }]);
    expect(() => JSON.stringify(card)).not.toThrow();
  });

  it('blocks a user, closes their sessions, and unblocks', async () => {
    const [a, user] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    const { token } = await sessions.create(user.id, {});
    expect(await sessions.validate(token)).not.toBeNull();

    expect(await users.block(a, user.id, { note: 'spam' })).toMatchObject({ status: 'BLOCKED' });
    expect(await sessions.validate(token)).toBeNull();
    expect(await db.prisma.session.findFirst({ where: { userId: user.id } })).toMatchObject({ revokeReason: 'USER_BLOCKED' });
    await expect(users.block(a, user.id, {})).rejects.toBeInstanceOf(ConflictException);

    expect(await users.unblock(a, user.id, {})).toMatchObject({ status: 'ACTIVE' });
    expect((await users.card(user.id)).journal.map((j) => j.action)).toEqual(['UNBLOCK_USER', 'BLOCK_USER']);
  });

  it('lets only the super admin block an admin; nobody blocks themselves or the super admin', async () => {
    const [a, other, sa] = await Promise.all([db.user('ADMIN', 'A1'), db.user('ADMIN', 'A2'), db.user('SUPER_ADMIN', 'S')]);
    await expect(users.block(a, a.id, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(users.block(a, other.id, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(users.block(a, sa.id, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(await users.block(sa, other.id, {})).toMatchObject({ status: 'BLOCKED' });
  });
});
