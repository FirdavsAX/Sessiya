// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Boots the API on a random port and talks to it with socket.io-client.
import type { INestApplication } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';
import { DbFixture } from '../../test/db-fixtures.js';
import { SessionsService } from '../auth/sessions.service.js';
import { WsTicketsService } from '../auth/ws-tickets.service.js';
import { DuelIoAdapter } from './duel-io.adapter.js';
import type { DuelRoomAck, DuelStateEvent } from './duel.gateway.js';
import { DuelService } from './duel.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('DuelGateway (socket)', () => {
  let app: INestApplication;
  let db: DbFixture;
  let base: string;
  let duels: DuelService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = 'test';
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../../app.module.js');
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api');
    app.useWebSocketAdapter(new DuelIoAdapter(app, ['http://localhost:3000']));
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
    duels = app.get(DuelService);
    db = new DbFixture(url!);
  });
  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await app?.close();
    await db?.cleanup();
  });

  async function ticketFor(userId: string): Promise<string> {
    const { token } = await app.get(SessionsService).create(userId, {});
    const auth = await app.get(SessionsService).validate(token);
    return (await app.get(WsTicketsService).issue(auth!.sessionId)).ticket;
  }

  function connect(ticket: string | null): Promise<Socket> {
    const s = io(`${base}/duel`, { auth: ticket ? { ticket } : {}, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    return new Promise((resolve, reject) => {
      s.once('connect', () => resolve(s));
      s.once('connect_error', reject);
    });
  }

  const emit = (s: Socket, event: string, body: unknown) => s.emitWithAck(event, body) as Promise<DuelRoomAck>;
  const nextState = (s: Socket) => new Promise<DuelStateEvent>((resolve) => s.once('duel:state', resolve));

  async function match() {
    const subject = await db.subject('Socket', 50_000, true);
    for (let i = 1; i <= 25; i++) await db.question(subject.id, i, [true, false, false]);
    const [a, b, c] = await Promise.all([db.user('STUDENT', 'A'), db.user('STUDENT', 'B'), db.user('STUDENT', 'C')]);
    // D125: the creator plays a subject of their own university
    await Promise.all([db.profile(a.id), db.grant(a.id, subject.id), db.grant(b.id, subject.id)]);
    const created = await duels.create(a.id, subject.id);
    await duels.join(b.id, created.inviteCode);
    return { a, b, c, duelId: created.id };
  }

  it('refuses a connection without a valid, unused ticket', async () => {
    await expect(connect(null)).rejects.toThrow('Unauthorized');
    await expect(connect('forged')).rejects.toThrow('Unauthorized');
    const u = await db.user();
    const ticket = await ticketFor(u.id);
    await connect(ticket);
    await expect(connect(ticket)).rejects.toThrow('Unauthorized');
  });

  it('closes the socket of a player who is blocked after connecting, and sends it nothing more (D115)', async () => {
    const { a, b, duelId } = await match();
    const sa = await connect(await ticketFor(a.id));
    const sb = await connect(await ticketFor(b.id));
    await emit(sa, 'duel:join-room', { duelId });
    await emit(sb, 'duel:join-room', { duelId });

    await db.prisma.user.update({ where: { id: b.id }, data: { status: 'BLOCKED' } });
    let leaked = false;
    sb.on('duel:state', () => (leaked = true));
    const closed = new Promise<void>((resolve) => sb.once('disconnect', () => resolve()));
    const toA = nextState(sa);
    await duels.ready(a.id, duelId);
    await toA;
    await closed;
    expect(leaked).toBe(false);
    expect(sb.connected).toBe(false);
  });

  it('lets only players into the room and pushes each player its own state', async () => {
    const { a, b, c, duelId } = await match();
    const sa = await connect(await ticketFor(a.id));
    const sb = await connect(await ticketFor(b.id));
    const sc = await connect(await ticketFor(c.id));

    expect(await emit(sc, 'duel:join-room', { duelId })).toEqual({ error: 'Duel topilmadi' });
    expect(await emit(sc, 'duel:join-room', { duelId: 'x' })).toEqual({ error: 'Invalid duelId' });
    const joined = await emit(sa, 'duel:join-room', { duelId });
    expect('state' in joined && joined.state.status).toBe('READY');
    await emit(sb, 'duel:join-room', { duelId });

    let leaked = false;
    sc.on('duel:state', () => (leaked = true));

    const readyA = Promise.all([nextState(sa), nextState(sb)]);
    await duels.ready(a.id, duelId);
    expect((await readyA).map((e) => e.changes)).toEqual([['ready-updated'], ['ready-updated']]);
    const start = Promise.all([nextState(sa), nextState(sb)]);
    await duels.ready(b.id, duelId);
    const [ea, eb] = await start;
    expect(ea.changes).toEqual(['ready-updated', 'started']);
    expect(ea.state.current).toEqual(eb.state.current);
    const va = ea.state;
    expect(va.status).toBe('IN_PROGRESS');

    // A's answer reaches B only as "the opponent answered".
    const seen = nextState(sb);
    const right = (await db.prisma.questionOption.findMany({ where: { id: { in: va.current!.options.map((o) => o.id) }, isCorrect: true } })).map((o) => o.id);
    await duels.answer(a.id, duelId, { position: 1, optionIds: right });
    const told = await seen;
    expect(told.changes).toEqual(['answer-accepted']);
    expect(told.state.current).toMatchObject({ position: 1, yourAnswer: null, opponentAnswered: true });
    expect(told.state.revealed).toHaveLength(0);
    expect(JSON.stringify(told)).not.toContain('correctOptionIds');

    // B drops and comes back with a new ticket; the state is restored without A's answer.
    sb.disconnect();
    const sb2 = await connect(await ticketFor(b.id));
    const synced = await emit(sb2, 'duel:sync', { duelId });
    if (!('state' in synced)) throw new Error(synced.error);
    expect(synced.state.current).toMatchObject({ position: 1, yourAnswer: null, opponentAnswered: true });
    expect(synced.state.revealed).toHaveLength(0);

    // Repeated and simultaneous room events are harmless: same state, one push per change.
    const again = await Promise.all([emit(sa, 'duel:join-room', { duelId }), emit(sa, 'duel:sync', { duelId }), emit(sa, 'duel:join-room', { duelId })]);
    expect(new Set(again.map((x) => ('state' in x ? JSON.stringify({ ...x.state, serverTime: null }) : x.error))).size).toBe(1);
    let pushesToA = 0;
    sa.on('duel:state', () => pushesToA++);

    // B answers: both get the reveal of question 1, the same for both, and no question 2 yet.
    const revealA = nextState(sa);
    const revealB = nextState(sb2);
    await duels.answer(b.id, duelId, { position: 1, optionIds: right });
    const [ra, rb] = await Promise.all([revealA, revealB]);
    expect(ra.changes).toEqual(['answer-accepted', 'revealed']);
    expect(ra.state.you).toBe('PLAYER_ONE');
    expect(rb.state.you).toBe('PLAYER_TWO');
    expect(rb.state.revealed[0]).toMatchObject({ you: { isCorrect: true }, opponent: { isCorrect: true } });
    expect(rb.state.current).toBeNull();
    expect(rb.state.revealing).toEqual(ra.state.revealing);
    expect(rb.state.revealing!.position).toBe(1);

    // A reconnects during the reveal stage and gets it back.
    sa.disconnect();
    const sa2 = await connect(await ticketFor(a.id));
    const back = await emit(sa2, 'duel:sync', { duelId });
    if (!('state' in back)) throw new Error(back.error);
    expect(back.state.current).toBeNull();
    expect(back.state.revealing!.position).toBe(1);

    // The server's timer starts question 2 for both after the reveal stage.
    const [na, nb] = await Promise.all([nextState(sa2), nextState(sb2)]);
    expect(na.changes).toEqual(['next-question']);
    expect(nb.changes).toEqual(['next-question']);
    expect(na.state.current).toEqual(nb.state.current);
    expect(na.state.current!.position).toBe(2);
    expect(Date.parse(String(na.state.current!.startedAt))).toBeGreaterThanOrEqual(Date.parse(String(ra.state.revealing!.nextAt)));
    expect(pushesToA).toBe(1);
    expect(leaked).toBe(false);
  }, 20_000);
});
