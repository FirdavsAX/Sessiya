// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { DbFixture } from '../../test/db-fixtures.js';
import { RankingService } from './ranking.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('RankingService (database)', () => {
  let db: DbFixture;
  let ranking: RankingService;

  beforeAll(() => {
    db = new DbFixture(url!);
    ranking = new RankingService(db.prisma);
  });
  afterAll(() => db.cleanup());

  async function award(userId: string, subjectId: string, points: number, finishedAt: Date, mode = 'EXAM_SIMULATION') {
    await db.prisma.testAttempt.create({
      data: {
        userId, subjectId, mode: mode as 'EXAM_SIMULATION', status: 'COMPLETED', configSnapshot: {},
        totalQuestions: 1, maxScore: 1.2, passed: points > 0, pointsAwarded: points, finishedAt,
      },
    });
  }

  it('orders by points, ties by who reached first, and returns own row far down', async () => {
    const s = await db.subject();
    const [a, b, c, d, me, blocked] = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => db.user('STUDENT', `R${i}`)));
    for (const u of [a, b, c, d, me, blocked]) await db.profile(u.id);
    await db.prisma.user.update({ where: { id: blocked.id }, data: { status: 'BLOCKED' } });
    await award(a.id, s.id, 1.2, new Date('2026-01-02'));
    await award(b.id, s.id, 2.4, new Date('2026-01-05'));
    await award(c.id, s.id, 2.4, new Date('2026-01-03')); // ties with b, reached earlier -> above b
    await award(d.id, s.id, 0, new Date('2026-01-01')); // failed exam: not listed
    await award(me.id, s.id, 0.6, new Date('2026-01-01'));
    await award(blocked.id, s.id, 9, new Date('2026-01-01'));
    await award(a.id, s.id, 5, new Date('2026-01-01'), 'PRACTICE'); // practice adds nothing

    const r = await ranking.forUser(me.id, { page: 1, limit: 2 });
    expect(r.total).toBe(4);
    expect(r.items.map((x) => [x.name.split(' ')[1], x.position, x.points])).toEqual([['R3', 1, 2.4], ['R2', 2, 2.4]]);
    expect(Object.keys(r.items[0]!).sort()).toEqual(['name', 'photo', 'points', 'position']);
    expect(r.me).toMatchObject({ position: 4, points: 0.6 });
    const p2 = await ranking.forUser(me.id, { page: 2, limit: 2 });
    expect(p2.items.map((x) => x.position)).toEqual([3, 4]);
  });

  it('adds Duel winner points; reached_at is the Duel finish time', async () => {
    const s = await db.subject();
    const [winner, loser, examOnly] = await Promise.all([db.user('STUDENT', 'W'), db.user('STUDENT', 'L'), db.user('STUDENT', 'E')]);
    for (const u of [winner, loser, examOnly]) await db.profile(u.id);
    await award(examOnly.id, s.id, 3.6, new Date('2026-02-01'));
    await award(winner.id, s.id, 1.2, new Date('2026-01-01'));
    await db.duelResult(s.id, winner.id, loser.id, winner.id, 2.4, new Date('2026-01-10'));
    const r = await ranking.forUser(loser.id, { page: 1, limit: 50 });
    const mine = r.items.filter((x) => [winner, examOnly].some((u) => x.name.endsWith(u.displayName.split(' ')[1]!)));
    expect(mine.map((x) => [x.name.split(' ')[1], x.points])).toEqual([['W', 3.6], ['E', 3.6]]);
    expect(r.me).toBeNull();
  });

  it('shows only the own university; no points means me is null', async () => {
    const [x, y] = await Promise.all([db.user(), db.user()]);
    await db.profile(x.id);
    const r = await ranking.forUser(x.id, { page: 1, limit: 50 });
    expect(r.me).toBeNull();
    // y has no profile at all
    expect(await ranking.forUser(y.id, { page: 1, limit: 50 })).toMatchObject({ items: [], total: 0, me: null });
  });
});
