// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { DbFixture } from '../../test/db-fixtures.js';
import { AttemptsService } from '../attempts/attempts.service.js';
import { PointsService } from './points.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PointsService (database)', () => {
  let db: DbFixture;
  let attempts: AttemptsService;
  let points: PointsService;

  beforeAll(() => {
    db = new DbFixture(url!);
    attempts = new AttemptsService(db.prisma);
    points = new PointsService(db.prisma);
  });
  afterAll(() => db.cleanup());

  async function finished(userId: string, subjectId: string, mode: 'PRACTICE' | 'EXAM_SIMULATION', correct: boolean) {
    const q = await db.question(subjectId, 1, [true, false]);
    const { id } = await attempts.start({
      userId, subjectId, mode, questionIds: [q.id], config: { totalPoints: 1.2, passPercent: 70 },
    });
    // Taken over a minute, not in a few milliseconds (D114)
    await db.prisma.testAttempt.update({ where: { id }, data: { startedAt: new Date(Date.now() - 60_000) } });
    const pick = q.options.filter((o) => o.isCorrect === correct).map((o) => o.id).slice(0, 1);
    await attempts.finish(userId, id, { answers: [{ questionId: q.id, selectedOptionIds: pick }] });
  }

  it('is empty for a new student', async () => {
    const user = await db.user();
    expect(await points.forUser(user.id)).toEqual({ total: 0, subjects: [] });
  });

  it('sums passed exams per subject; failed exams and Practice add nothing', async () => {
    const [user, a, b] = await Promise.all([db.user(), db.subject(), db.subject()]);
    await Promise.all([db.grant(user.id, a.id), db.grant(user.id, b.id)]);
    await finished(user.id, a.id, 'EXAM_SIMULATION', true);
    await finished(user.id, a.id, 'EXAM_SIMULATION', true);
    await finished(user.id, a.id, 'EXAM_SIMULATION', false);
    await finished(user.id, a.id, 'PRACTICE', true);
    await finished(user.id, b.id, 'EXAM_SIMULATION', false);
    const r = await points.forUser(user.id);
    expect(r.total).toBe(2.4);
    expect(r.subjects).toEqual([{ subjectId: a.id, name: a.name, code: a.code, points: 2.4, passedExams: 2 }]);
  });

  it('adds Duels won (D93); lost, drawn and cancelled Duels add nothing', async () => {
    const [user, rival, a, b] = await Promise.all([db.user(), db.user(), db.subject(), db.subject()]);
    await db.grant(user.id, a.id);
    await finished(user.id, a.id, 'EXAM_SIMULATION', true);
    await db.duelResult(a.id, user.id, rival.id, user.id, 40.8);
    await db.duelResult(b.id, rival.id, user.id, user.id, 2.4);
    await db.duelResult(b.id, user.id, rival.id, rival.id, 24);
    await db.duelResult(b.id, user.id, rival.id, null, 0);
    await db.duelResult(b.id, user.id, rival.id, user.id, 9, new Date(), 'CANCELLED');
    const r = await points.forUser(user.id);
    expect(r.total).toBe(44.4);
    expect(r.subjects).toEqual([
      { subjectId: a.id, name: a.name, code: a.code, points: 42, passedExams: 1 },
      { subjectId: b.id, name: b.name, code: b.code, points: 2.4, passedExams: 0 },
    ]);
  });
});
