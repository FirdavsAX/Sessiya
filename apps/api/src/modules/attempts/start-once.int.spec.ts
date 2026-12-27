// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService } from './attempts.service.js';
import { EndlessService } from './endless.service.js';
import { ExamService } from './exam.service.js';
import { PracticeService } from './practice.service.js';
import { ShadowService } from './shadow.service.js';

const url = process.env.TEST_DATABASE_URL;

/** A double tap or a retry sends the same start several times at once: one open attempt must come out (D59, D84, D86). */
describe.skipIf(!url)('parallel starts (database)', () => {
  let db: DbFixture;
  let attempts: AttemptsService;
  let exam: ExamService;
  let endless: EndlessService;
  let shadow: ShadowService;
  let practice: PracticeService;

  beforeAll(() => {
    db = new DbFixture(url!);
    const access = new AccessService(db.prisma);
    attempts = new AttemptsService(db.prisma, testImages(db.prisma));
    exam = new ExamService(db.prisma, access, attempts);
    endless = new EndlessService(db.prisma, access, attempts);
    shadow = new ShadowService(db.prisma, access, attempts);
    practice = new PracticeService(db.prisma, access, attempts);
  });
  afterAll(() => db.cleanup());

  async function setup() {
    const [user, subject] = await Promise.all([db.user(), db.subject()]);
    await db.prisma.subject.update({ where: { id: subject.id }, data: { examQuestionCount: 5, examTotalPoints: 6, examMaxMultipleChoice: 2 } });
    await db.prisma.subjectAccess.create({ data: { userId: user.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    for (let n = 1; n <= 10; n++) await db.question(subject.id, n, [true, false]);
    return { user, subject };
  }

  const open = (userId: string, subjectId: string, mode: 'EXAM_SIMULATION' | 'ENDLESS' | 'SHADOW') =>
    db.prisma.testAttempt.count({ where: { userId, subjectId, mode, status: 'IN_PROGRESS' } });

  it('opens one exam', async () => {
    const { user, subject } = await setup();
    const ids = await Promise.all([1, 2, 3, 4].map(() => exam.start(user.id, subject.id)));
    expect(new Set(ids.map((r) => r.id)).size).toBe(1);
    expect(await open(user.id, subject.id, 'EXAM_SIMULATION')).toBe(1);
  });

  it('opens one Endless', async () => {
    const { user, subject } = await setup();
    const ids = await Promise.all([1, 2, 3, 4].map(() => endless.start(user.id, subject.id)));
    expect(new Set(ids.map((r) => r.id)).size).toBe(1);
    expect(await open(user.id, subject.id, 'ENDLESS')).toBe(1);
  });

  it('opens one Shadow', async () => {
    const { user, subject } = await setup();
    const p = await practice.start(user.id, subject.id, { count: 10, random: false, instantFeedback: true });
    await attempts.finish(user.id, p.id, { answers: [] });
    const ids = await Promise.all([1, 2, 3, 4].map(() => shadow.start(user.id, subject.id)));
    expect(new Set(ids.map((r) => r.id)).size).toBe(1);
    expect(await open(user.id, subject.id, 'SHADOW')).toBe(1);
  });

  /**
   * More students at once than the API has database connections (10): each
   * start holds one connection and must not need a second, or all of them wait
   * for each other until they time out.
   */
  it('lets a whole class start at the same moment', async () => {
    const { subject } = await setup();
    const students = await Promise.all(Array.from({ length: 25 }, () => db.user()));
    await db.prisma.subjectAccess.createMany({
      data: students.map((u) => ({ userId: u.id, subjectId: subject.id, source: 'ADMIN_GRANT' as const })),
    });
    const started = async (start: (userId: string) => Promise<{ id: string }>) =>
      new Set((await Promise.all(students.map((u) => start(u.id)))).map((r) => r.id)).size;

    expect(await started((id) => exam.start(id, subject.id))).toBe(25);
    expect(await started((id) => endless.start(id, subject.id))).toBe(25);
    for (const u of students) {
      const p = await practice.start(u.id, subject.id, { count: 10, random: false, instantFeedback: true });
      await attempts.finish(u.id, p.id, { answers: [] });
    }
    expect(await started((id) => shadow.start(id, subject.id))).toBe(25);
  }, 15_000);

  it('does not hold different students back from each other', async () => {
    const { user, subject } = await setup();
    const other = await db.user();
    await db.prisma.subjectAccess.create({ data: { userId: other.id, subjectId: subject.id, source: 'ADMIN_GRANT' } });
    const [a, b] = await Promise.all([exam.start(user.id, subject.id), exam.start(other.id, subject.id)]);
    expect(a.id).not.toBe(b.id);
  });
});
