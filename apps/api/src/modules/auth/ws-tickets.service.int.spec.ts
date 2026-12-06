// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { PrismaService } from '../../prisma/prisma.service.js';
import { loadEnv } from '../../config/env.js';
import { SessionsService } from './sessions.service.js';
import { WS_TICKET_TTL_MS } from './session-token.js';
import { WsTicketsService } from './ws-tickets.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('WsTicketsService (database)', () => {
  let prisma: PrismaService;
  let sessions: SessionsService;
  let tickets: WsTicketsService;
  let userId: string;

  beforeAll(() => {
    prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
    sessions = new SessionsService(prisma);
    tickets = new WsTicketsService(prisma, sessions);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    const user = await prisma.user.create({
      data: { telegramId: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)), displayName: 'Test' },
    });
    userId = user.id;
  });
  afterEach(async () => {
    await prisma.user.delete({ where: { id: userId } });
  });

  async function session(): Promise<string> {
    const { token } = await sessions.create(userId, {});
    return (await sessions.validate(token))!.sessionId;
  }

  it('lets a ticket through once and stores only its hash', async () => {
    const sessionId = await session();
    const { ticket } = await tickets.issue(sessionId);
    expect(await prisma.wsTicket.count({ where: { ticketHash: ticket } })).toBe(0);

    const auth = await tickets.consume(ticket);
    expect(auth).toEqual(expect.objectContaining({ sessionId }));
    expect(auth?.user.id).toBe(userId);
    expect(await tickets.consume(ticket)).toBeNull();
    expect(await tickets.consume('unknown')).toBeNull();
  });

  it('lets only one of two parallel handshakes through', async () => {
    const { ticket } = await tickets.issue(await session());
    const results = await Promise.all([tickets.consume(ticket), tickets.consume(ticket)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('rejects an expired ticket', async () => {
    const now = new Date();
    const { ticket } = await tickets.issue(await session(), now);
    expect(await tickets.consume(ticket, new Date(now.getTime() + WS_TICKET_TTL_MS))).toBeNull();
  });

  it('rejects a ticket of a logged-out session or a blocked user', async () => {
    const sessionId = await session();
    const a = await tickets.issue(sessionId);
    const b = await tickets.issue(sessionId);
    await prisma.user.update({ where: { id: userId }, data: { status: 'BLOCKED' } });
    expect(await tickets.consume(a.ticket)).toBeNull();
    await prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } });
    await sessions.revoke(sessionId);
    expect(await tickets.consume(b.ticket)).toBeNull();
  });

  it('clears the session’s spent and expired tickets when issuing a new one', async () => {
    const sessionId = await session();
    const now = new Date();
    const used = await tickets.issue(sessionId, now);
    await tickets.consume(used.ticket, now);
    await tickets.issue(sessionId, now);
    await tickets.issue(sessionId, new Date(now.getTime() + WS_TICKET_TTL_MS));
    expect(await prisma.wsTicket.count({ where: { sessionId } })).toBe(1);
  });
});
