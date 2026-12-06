// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { UsersAdminService } from '../users/users-admin.service.js';
import { AccessService } from './access.service.js';
import { AgentCodesService } from './agent-codes.service.js';
import { AgentFinanceService } from './agent-finance.service.js';
import { CodesService } from './codes.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AgentCodesService (database)', () => {
  let db: DbFixture;
  let codes: CodesService;
  let agentCodes: AgentCodesService;
  let access: AccessService;

  beforeAll(() => {
    db = new DbFixture(url!);
    codes = new CodesService(db.prisma);
    agentCodes = new AgentCodesService(db.prisma);
    access = new AccessService(db.prisma);
  });
  afterAll(() => db.cleanup());

  async function setup(count = 3, price = 50_000) {
    const [admin, agent, student, subject] = await Promise.all([
      db.user('ADMIN', 'Admin'),
      db.user('AGENT', 'Agent'),
      db.user(),
      db.subject('Anatomiya', price),
    ]);
    const made = await codes.create(admin.id, subject.id, { count });
    return { admin, agent, student, subject, made };
  }

  it('assigns the oldest free codes of a subject, all or none, only to an active agent', async () => {
    const { admin, agent, student, subject, made } = await setup(3);
    await expect(agentCodes.assign(admin.id, { agentId: student.id, subjectId: subject.id, count: 1 })).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(agentCodes.assign(admin.id, { agentId: agent.id, subjectId: subject.id, count: 4 })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await agentCodes.assign(admin.id, { agentId: agent.id, subjectId: subject.id, count: 2 })).toEqual({ assigned: 2 });
    const mine = await agentCodes.list(agent.id, { state: 'all' });
    expect(mine.map((c) => c.state)).toEqual(['ASSIGNED', 'ASSIGNED']);
    expect(mine.every((c) => made.some((m) => m.code === c.code))).toBe(true);
    expect((await new AgentFinanceService(db.prisma).agents()).find((a) => a.id === agent.id)?.unsold).toBe(2);

    const log = await db.prisma.adminAction.findMany({ where: { adminId: admin.id, action: 'ASSIGN_CODES' } });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ targetUserId: agent.id, details: { count: 2 } });
    expect(JSON.stringify(log[0].details)).not.toContain(made[0].code);
  });

  it('lets an agent sell only their own code, once, at the code price', async () => {
    const { admin, agent, subject, made } = await setup(2, 40_000);
    const other = await db.user('AGENT', 'Other');
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    await db.prisma.subject.update({ where: { id: subject.id }, data: { priceAmount: 99_000 } });

    await expect(agentCodes.recordSale(other.id, made[0].id, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(agentCodes.recordSale(agent.id, made[1].id, {})).rejects.toBeInstanceOf(NotFoundException);
    const sale = await agentCodes.recordSale(agent.id, made[0].id, { note: 'naqd' });
    expect(sale).toMatchObject({ source: 'AGENT', amount: 40_000, note: 'naqd', redeemedAt: null });
    expect(sale.cashConfirmedAt).not.toBeNull();
    await expect(agentCodes.recordSale(agent.id, made[0].id, {})).rejects.toBeInstanceOf(ConflictException);
    expect(await agentCodes.list(other.id, { state: 'all' })).toEqual([]);
  });

  it('two parallel sale requests leave one sale', async () => {
    const { admin, agent, made } = await setup(1);
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    const results = await Promise.allSettled([1, 2, 3].map(() => agentCodes.recordSale(agent.id, made[0].id, {})));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.agentSale.count({ where: { codeId: made[0].id } })).toBe(1);
  });

  it('a sold code redeemed later gets the customer, no second sale', async () => {
    const { admin, agent, student, subject, made } = await setup(1);
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    const sale = await agentCodes.recordSale(agent.id, made[0].id, {});
    await codes.redeem(student.id, { code: made[0].code, subjectId: subject.id });
    const sales = await db.prisma.agentSale.findMany({ where: { codeId: made[0].id } });
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ id: sale.id, source: 'AGENT', customerId: student.id });
    expect(sales[0].redeemedAt).not.toBeNull();
    const [row] = await agentCodes.list(agent.id, { state: 'REDEEMED' });
    expect(row.code).toMatch(/^SES-••••-/);
    expect(row.customer?.displayName).toBe(student.displayName);
  });

  it('redeeming an unsold agent code writes a REDEMPTION sale without cash; the agent confirms once', async () => {
    const { admin, agent, student, subject, made } = await setup(1, 30_000);
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    await codes.redeem(student.id, { code: made[0].code, subjectId: subject.id });
    expect(await access.hasAccess(student.id, subject.id)).toBe(true);
    const sale = await db.prisma.agentSale.findFirstOrThrow({ where: { codeId: made[0].id } });
    expect(sale).toMatchObject({ source: 'REDEMPTION', agentId: agent.id, amount: 30_000, customerId: student.id, cashConfirmedAt: null });

    const other = await db.user('AGENT', 'Other2');
    await expect(agentCodes.confirmCash(other.id, sale.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await agentCodes.confirmCash(agent.id, sale.id)).cashConfirmedAt).not.toBeNull();
    await expect(agentCodes.confirmCash(agent.id, sale.id)).rejects.toBeInstanceOf(ConflictException);
    expect((await db.prisma.agentSale.findUniqueOrThrow({ where: { id: sale.id } })).source).toBe('REDEMPTION');
  });

  it('a code an admin hands out without an agent makes no sale', async () => {
    const { student, subject, made } = await setup(1);
    await codes.redeem(student.id, { code: made[0].code, subjectId: subject.id });
    expect(await db.prisma.agentSale.count({ where: { codeId: made[0].id } })).toBe(0);
  });

  it('a sale and a redemption at the same moment leave exactly one live sale', async () => {
    for (let i = 0; i < 3; i++) {
      const { admin, agent, student, subject, made } = await setup(1);
      await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
      await Promise.allSettled([
        agentCodes.recordSale(agent.id, made[0].id, {}),
        codes.redeem(student.id, { code: made[0].code, subjectId: subject.id }),
      ]);
      const sales = await db.prisma.agentSale.findMany({ where: { codeId: made[0].id, cancelledAt: null } });
      expect(sales).toHaveLength(1);
      expect(sales[0].customerId).toBe(student.id);
    }
  });

  it('only unsold codes move between agents or go back; sold ones are not revoked', async () => {
    const { admin, agent, made } = await setup(2);
    const other = await db.user('AGENT', 'B');
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id, made[1].id] });
    await agentCodes.recordSale(agent.id, made[0].id, {});

    await expect(agentCodes.assign(admin.id, { agentId: other.id, codeIds: [made[0].id, made[1].id] })).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(agentCodes.unassign(admin.id, { codeIds: [made[0].id] })).rejects.toBeInstanceOf(ConflictException);
    await expect(codes.revoke(admin.id, { codeIds: [made[0].id], reason: 'x' })).rejects.toBeInstanceOf(ConflictException);

    expect(await agentCodes.assign(admin.id, { agentId: other.id, codeIds: [made[1].id] })).toEqual({ assigned: 1 });
    expect((await agentCodes.list(other.id, { state: 'ASSIGNED' })).map((c) => c.id)).toEqual([made[1].id]);
    expect((await agentCodes.list(agent.id, { state: 'all' })).map((c) => c.id)).toEqual([made[0].id]);
    expect(await agentCodes.unassign(admin.id, { codeIds: [made[1].id] })).toEqual({ unassigned: 1 });
    expect(await agentCodes.list(other.id, { state: 'all' })).toEqual([]);
  });

  it('an admin cancels a sale only before redemption; the code can be sold again', async () => {
    const { admin, agent, student, subject, made } = await setup(1);
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    const sale = await agentCodes.recordSale(agent.id, made[0].id, {});
    const cancelled = await agentCodes.cancelSale(admin.id, sale.id, { reason: 'xato bosildi' });
    expect(cancelled.cancelledAt).not.toBeNull();
    await expect(agentCodes.cancelSale(admin.id, sale.id, { reason: 'yana' })).rejects.toBeInstanceOf(ConflictException);
    expect((await agentCodes.list(agent.id, { state: 'all' }))[0].state).toBe('ASSIGNED');

    const again = await agentCodes.recordSale(agent.id, made[0].id, {});
    await codes.redeem(student.id, { code: made[0].code, subjectId: subject.id });
    await expect(agentCodes.cancelSale(admin.id, again.id, { reason: 'kech' })).rejects.toBeInstanceOf(ConflictException);
    expect(await db.prisma.adminAction.count({ where: { adminId: admin.id, action: 'CANCEL_SALE' } })).toBe(1);
  });

  it('an agent with unsold codes keeps the role until they are taken back', async () => {
    const { admin, agent, made } = await setup(1);
    const users = new UsersAdminService(db.prisma);
    await agentCodes.assign(admin.id, { agentId: agent.id, codeIds: [made[0].id] });
    await expect(users.setRole(admin, agent.id, { role: 'STUDENT' })).rejects.toBeInstanceOf(ConflictException);
    await agentCodes.unassign(admin.id, { codeIds: [made[0].id] });
    expect(await users.setRole(admin, agent.id, { role: 'STUDENT' })).toMatchObject({ role: 'STUDENT' });
  });
});
