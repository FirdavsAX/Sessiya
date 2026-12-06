// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AgentCodesService } from './agent-codes.service.js';
import { AgentFinanceService } from './agent-finance.service.js';
import { CodesService } from './codes.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('AgentFinanceService (database)', () => {
  let db: DbFixture;
  let codes: CodesService;
  let agentCodes: AgentCodesService;
  let finance: AgentFinanceService;

  beforeAll(() => {
    db = new DbFixture(url!);
    codes = new CodesService(db.prisma);
    agentCodes = new AgentCodesService(db.prisma);
    finance = new AgentFinanceService(db.prisma);
  });
  afterAll(() => db.cleanup());

  /** An agent with 4 codes at 30 000: one sold by hand, one redeemed without a sale, two unsold. */
  async function setup() {
    const [admin, agent, student, subject] = await Promise.all([
      db.user('ADMIN', 'Admin'),
      db.user('AGENT', 'Agent'),
      db.user(),
      db.subject('Anatomiya', 30_000),
    ]);
    await db.profile(student.id);
    const made = await codes.create(admin.id, subject.id, { count: 4 });
    await agentCodes.assign(admin.id, {
      agentId: agent.id,
      codeIds: made.map((c) => c.id),
    });
    await agentCodes.recordSale(agent.id, made[0].id, { note: 'Ali' });
    await codes.redeem(student.id, {
      code: made[1].code,
      subjectId: subject.id,
    });
    return { admin, agent, student, subject, made };
  }

  it('sums sold, unconfirmed and handed over; balance counts automatic sales too', async () => {
    const { admin, agent, subject } = await setup();
    const s = await finance.summary(agent.id, {});
    expect(s).toMatchObject({
      soldAmount: 60_000,
      soldCount: 2,
      manualCount: 1,
      autoCount: 1,
      unconfirmedAmount: 30_000,
      unconfirmedCount: 1,
      redeemedCount: 1,
      handedOver: 0,
      balance: 60_000,
      unsold: 2,
      expiredUnsold: 0,
    });
    expect(s.bySubject).toEqual([
      {
        subject: { id: subject.id, name: subject.name },
        count: 2,
        amount: 60_000,
      },
    ]);
    expect(s.byDay).toHaveLength(1);

    await finance.recordHandover(admin.id, agent.id, {
      amount: 25_000,
      note: 'naqd',
    });
    const row = (await finance.agents()).find((a) => a.id === agent.id)!;
    expect(row).toMatchObject({
      active: true,
      soldAmount: 60_000,
      handedOver: 25_000,
      balance: 35_000,
      unsold: 2,
    });

    const log = await db.prisma.adminAction.findMany({
      where: { adminId: admin.id, action: 'RECORD_HANDOVER' },
    });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      targetUserId: agent.id,
      details: { amount: 25_000 },
    });
  });

  it('never takes more than the agent owes, even from two admins at once', async () => {
    const { admin, agent } = await setup();
    const other = await db.user('ADMIN', 'Admin 2');
    await expect(finance.recordHandover(admin.id, agent.id, { amount: 60_001 })).rejects.toBeInstanceOf(ConflictException);
    const results = await Promise.allSettled([
      finance.recordHandover(admin.id, agent.id, { amount: 40_000 }),
      finance.recordHandover(other.id, agent.id, { amount: 40_000 }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await finance.summary(agent.id, {})).balance).toBe(20_000);
  });

  it('reverses a handover once with a negative row; a reversal is not reversed', async () => {
    const { admin, agent } = await setup();
    const h = await finance.recordHandover(admin.id, agent.id, {
      amount: 10_000,
    });
    const r = await finance.reverseHandover(admin.id, h.id, {
      reason: 'xato summa',
    });
    expect(r).toMatchObject({
      amount: -10_000,
      reversesId: h.id,
      note: 'xato summa',
    });
    await expect(finance.reverseHandover(admin.id, h.id, { reason: 'yana' })).rejects.toBeInstanceOf(ConflictException);
    await expect(finance.reverseHandover(admin.id, r.id, { reason: 'yana' })).rejects.toBeInstanceOf(ConflictException);
    expect((await finance.summary(agent.id, {})).balance).toBe(60_000);
    const list = await finance.handovers(agent.id);
    expect(list.find((x) => x.id === h.id)?.reversedBy).toEqual({ id: r.id });
  });

  it('refuses a handover from a user with no sales', async () => {
    const admin = await db.user('ADMIN', 'Admin');
    const agent = await db.user('AGENT', 'New agent');
    await expect(finance.recordHandover(admin.id, agent.id, { amount: 1 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('lists sales with masked codes, filters unconfirmed, and keeps a cancelled sale out of the totals', async () => {
    const { admin, agent, student, made } = await setup();
    await agentCodes.recordSale(agent.id, made[2].id, {});
    const third = (await finance.sales(agent.id, {})).find((s) => s.code.id === made[2].id)!;
    await agentCodes.cancelSale(admin.id, third.id, { reason: 'xato' });

    const sales = await finance.sales(agent.id, {});
    expect(sales).toHaveLength(3);
    expect(sales.every((s) => s.code.code.includes('••••'))).toBe(true);
    expect(sales.find((s) => s.id === third.id)?.cancelReason).toBe('xato');
    const unconfirmed = await finance.sales(agent.id, { unconfirmed: true });
    expect(unconfirmed.map((s) => s.source)).toEqual(['REDEMPTION']);
    expect((await finance.summary(agent.id, {})).soldAmount).toBe(60_000);

    const customers = await finance.customers(agent.id);
    expect(customers).toHaveLength(1);
    expect(customers[0].customer).toMatchObject({
      id: student.id,
      university: expect.any(String),
    });
  });

  it('groups by Tashkent day and filters by period', async () => {
    const { agent } = await setup();
    // 20:30 UTC on 1 Dec is 01:30 on 2 Dec in Tashkent.
    await db.prisma.agentSale.updateMany({
      where: { agentId: agent.id },
      data: { soldAt: new Date('2026-12-01T20:30:00Z') },
    });
    const s = await finance.summary(agent.id, {
      from: '2026-12-02',
      to: '2026-12-02',
    });
    expect(s.byDay).toEqual([{ day: '2026-12-02', count: 2, amount: 60_000 }]);
    expect((await finance.summary(agent.id, { to: '2026-12-01' })).soldCount).toBe(0);
    expect((await finance.summary(agent.id, { to: '2026-12-01' })).balance).toBe(60_000);
  });
});
