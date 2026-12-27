// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AssessmentAttemptsService } from '../assessment-attempts/assessment-attempts.service.js';
import { AssessmentResultsService } from '../assessment-results/assessment-results.service.js';
import { hashIdentityCode, newAccessCode, newAccessToken } from '../assessments/assessment-codes.js';
import { DuelService } from '../duel/duel.service.js';
import { QuestionImportService } from '../questions/question-import.service.js';
import { QuestionsAdminService } from '../questions/questions-admin.service.js';
import { AttemptsService } from './attempts.service.js';
import type { Area } from './hotspot.js';
import { ShadowService } from './shadow.service.js';

const url = process.env.TEST_DATABASE_URL;
const area: Area = { shape: 'rect', left: 27, top: 49, width: 50, height: 21 };
const inside = { x: 50, y: 60 };
const outside = { x: 5, y: 5 };
const MIN = 60_000;

describe.skipIf(!url)('HOTSPOT questions (database)', () => {
  let db: DbFixture;
  let importer: QuestionImportService;
  let questions: QuestionsAdminService;
  let attempts: AttemptsService;
  let imageId: string;

  beforeAll(async () => {
    db = new DbFixture(url!);
    const images = testImages(db.prisma);
    importer = new QuestionImportService(db.prisma, images);
    questions = new QuestionsAdminService(db.prisma, images, importer);
    attempts = new AttemptsService(db.prisma, images);
    imageId = (
      await db.prisma.questionImage.create({ data: { sha256: randomBytes(32).toString('hex'), width: 854, height: 970, bytes: 1 } })
    ).id;
  });
  afterAll(async () => {
    const { prisma } = db;
    // Children first; the picture is not the fixture's
    await prisma.assessmentAttemptQuestion.deleteMany({ where: { question: { imageId } } });
    await prisma.attemptQuestion.deleteMany({ where: { question: { imageId } } });
    await prisma.assessmentResultQuestion.deleteMany({ where: { question: { imageId } } });
    await prisma.assessmentQuestion.deleteMany({ where: { question: { imageId } } });
    await prisma.collectionQuestion.deleteMany({ where: { question: { imageId } } });
    await prisma.question.updateMany({ where: { imageId }, data: { replacesId: null } });
    await prisma.question.deleteMany({ where: { imageId } });
    await prisma.questionImage.delete({ where: { id: imageId } });
    await db.cleanup();
  });

  /** A subject open to a student, with one hotspot question and one choice question. */
  async function setup() {
    const [admin, student, subject] = [await db.user('ADMIN'), await db.user(), await db.subject('Anatomiya', 50_000, true)];
    await db.grant(student.id, subject.id);
    const hotspot = await questions.createHotspot(subject.id, { text: 'Pardani belgilang', imageId, areas: [area] }, admin.id);
    const choice = await db.question(subject.id, 2, [true, false]);
    return { admin, student, subject, hotspot, choice };
  }

  it('reads one from a web export and publishes it with its areas', async () => {
    const [admin, subject] = [await db.user('ADMIN'), await db.subject()];
    const item = (over: object) => ({ id: 'q_662', question: 'Mark it', images: [{ path: 'images/a.jpg' }], answers: [], hotspot: { unit: 'percent', areas: [area] }, ...over });
    const file = {
      originalname: 'q.json',
      buffer: Buffer.from(
        JSON.stringify([item({}), item({ images: [] }), item({ hotspot: undefined }), item({ hotspot: { areas: [{ ...area, left: 90 }] } })]),
      ),
      images: { 'images/a.jpg': imageId },
    };
    const preview = await importer.preview(subject.id, file);
    expect(preview.errors.map((e) => e.at)).toEqual([2, 3, 4]);
    expect(preview.questions).toMatchObject([{ at: 1, type: 'HOTSPOT', options: 0 }]);
    expect(await importer.commit(subject.id, file, [], admin.id)).toMatchObject({ created: 1 });
    expect((await questions.list(subject.id, {})).items).toMatchObject([{ type: 'HOTSPOT', sourceId: 'q_662', areas: [area], options: [] }]);
  });

  it('is made and fixed by an admin; the same one again is refused', async () => {
    const { admin, subject, hotspot } = await setup();
    expect(hotspot).toMatchObject({ position: 1, type: 'HOTSPOT', status: 'PUBLISHED', areas: [area] });
    const again = { text: 'Pardani belgilang', imageId, areas: [area] };
    await expect(questions.createHotspot(subject.id, again, admin.id)).rejects.toBeInstanceOf(ConflictException);

    const kept = await questions.fix(hotspot.id, { text: 'Pardani toping', options: [] }, admin);
    expect(kept).toMatchObject({ position: 1, areas: [area], image: { id: imageId } });
    const moved: Area = { ...area, shape: 'ellipse', left: 10 };
    expect((await questions.fix(kept.id, { text: 'Pardani toping', options: [], areas: [moved] }, admin)).areas).toEqual([moved]);
    const live = (await questions.list(subject.id, { q: '1', status: 'PUBLISHED' })).items[0]!;
    await expect(questions.fix(live.id, { text: 'x', options: [], imageId: null }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('is scored in an exam without ever sending the areas before the end', async () => {
    const { student, subject, hotspot, choice } = await setup();
    const { id } = await attempts.start({
      userId: student.id,
      subjectId: subject.id,
      mode: 'EXAM_SIMULATION',
      questionIds: [hotspot.id, choice.id],
      config: { totalPoints: 10, passPercent: 50, timeLimitMinutes: 10 },
    });
    const view = await attempts.view(student.id, id);
    expect(view.questions[0]).toMatchObject({ type: 'HOTSPOT', correctCount: 1, options: [], selectedPoint: null });
    expect(JSON.stringify(view)).not.toMatch(/Areas|"shape"/);

    const answer = (questionId: string, over: object) => ({ answers: [{ questionId, selectedOptionIds: [] as string[], ...over }] });
    await expect(attempts.finish(student.id, id, answer(choice.id, { point: inside }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(attempts.finish(student.id, id, answer(hotspot.id, { selectedOptionIds: [choice.options[0]!.id] }))).rejects.toBeInstanceOf(BadRequestException);
    const result = await attempts.finish(student.id, id, answer(hotspot.id, { point: inside }));
    expect(result).toMatchObject({ score: 5, passed: true });
    expect(result.questions[0]).toMatchObject({ selectedPoint: inside, correctAreas: [area], isFullyCorrect: true, score: 5 });
    expect(result.questions[1]).toMatchObject({ selectedPoint: null, correctAreas: null });
    // No point is a database NULL, not a JSON null
    expect(await db.prisma.$queryRaw`SELECT count(*)::int AS n FROM attempt_questions WHERE attempt_id = ${id}::uuid AND selected_point IS NULL`).toEqual([{ n: 1 }]);
  });

  it('gives the areas with a Practice, and a Shadow only the old point', async () => {
    const { student, subject, hotspot } = await setup();
    const { id } = await attempts.start({ userId: student.id, subjectId: subject.id, mode: 'PRACTICE', questionIds: [hotspot.id], config: { totalPoints: 1 } });
    expect((await attempts.view(student.id, id)).questions[0]!.correctAreas).toEqual([area]);
    const result = await attempts.finish(student.id, id, { answers: [{ questionId: hotspot.id, selectedOptionIds: [], point: outside }] });
    expect(result.questions[0]).toMatchObject({ isFullyCorrect: false, selectedPoint: outside });

    const shadow = await new ShadowService(db.prisma, new AccessService(db.prisma), attempts).start(student.id, subject.id);
    const view = await attempts.view(student.id, shadow.id);
    expect(view.questions[0]).toMatchObject({ selectedPoint: null, original: { selectedOptionIds: [], selectedPoint: outside } });
    expect(JSON.stringify(view)).not.toContain('correctAreas');
  });

  it('comes again in an Endless until it is right', async () => {
    const { student, subject, hotspot } = await setup();
    const { id } = await attempts.start({ userId: student.id, subjectId: subject.id, mode: 'ENDLESS', questionIds: [], config: { totalPoints: 0 } });
    const { questions: batch } = await attempts.endlessNext(student.id, id);
    expect(batch.find((q) => q.questionId === hotspot.id)).toMatchObject({ correctCount: 1, correctAreas: [area] });
    const put = (point?: object) => ({ questionId: hotspot.id, selectedOptionIds: [], ...(point && { point: point as typeof inside }) });
    await expect(attempts.finish(student.id, id, { answers: [put()] })).rejects.toBeInstanceOf(BadRequestException);
    const result = await attempts.finish(student.id, id, { answers: [put(outside), put(inside)] });
    expect(result.endless).toEqual({ answered: 2, correct: 1, bestStreak: 1 });
  });

  it('does not count for a Duel', async () => {
    const { student, subject } = await setup();
    await db.profile(student.id);
    // 25 published questions, one of them a hotspot: one short
    for (let n = 3; n <= 25; n++) await db.question(subject.id, n, [true, false]);
    const duels = new DuelService(db.prisma, new AccessService(db.prisma), testImages(db.prisma));
    await expect(duels.create(student.id, subject.id)).rejects.toBeInstanceOf(BadRequestException);
    await db.question(subject.id, 26, [true, false]);
    await expect(duels.create(student.id, subject.id)).resolves.toBeDefined();
  });

  it('is answered, frozen and graded in an assessment', async () => {
    const { admin, student, subject, hotspot, choice } = await setup();
    const now = Date.now();
    const pool = [hotspot.id, choice.id].map((questionId, i) => ({ questionId, position: i + 1 }));
    const collection = await db.prisma.collection.create({
      data: { subjectId: subject.id, title: 'T', purposes: ['ASSESSMENT'], status: 'PUBLISHED', createdById: admin.id, questions: { create: pool.map((p) => ({ ...p, addedById: admin.id })) } },
    });
    const startsAt = new Date(now - 10 * MIN);
    const a = await db.prisma.assessment.create({
      data: {
        subjectId: subject.id,
        collectionId: collection.id,
        title: 'Nazorat',
        questionCount: 2,
        durationMinutes: 30,
        startsAt,
        endsAt: new Date(now + 60 * MIN),
        createdById: admin.id,
        totalPoints: 10,
        status: 'IN_PROGRESS',
        accessCode: newAccessCode(),
        accessToken: newAccessToken(),
        identityCodeHash: hashIdentityCode('x'.repeat(32), 'AAAA-BBBB'),
        identityCodeHint: 'BBBB',
        publishedAt: new Date(now - 11 * MIN),
      },
    });
    await db.prisma.assessmentQuestion.createMany({ data: pool.map((p) => ({ ...p, assessmentId: a.id })) });
    const joinedAt = new Date(now - MIN);
    await db.prisma.assessmentParticipant.create({
      data: { assessmentId: a.id, userId: student.id, joinedAt, startedAt: joinedAt, deadlineAt: new Date(joinedAt.getTime() + 30 * MIN) },
    });

    const images = testImages(db.prisma);
    const engine = new AssessmentAttemptsService(db.prisma, images);
    const { attempt } = await engine.start(student.id, a.id);
    expect(JSON.stringify(attempt)).not.toMatch(/Areas|"shape"/);
    expect(attempt.questions.find((q) => q.questionId === hotspot.id)).toMatchObject({ type: 'HOTSPOT', correctCount: 1, options: [] });

    await expect(engine.answer(student.id, attempt.id, choice.id, { selectedOptionIds: [], point: inside })).rejects.toBeInstanceOf(BadRequestException);
    expect(await engine.answer(student.id, attempt.id, hotspot.id, { selectedOptionIds: [], point: inside })).toMatchObject({ selectedPoint: inside });
    expect((await engine.answer(student.id, attempt.id, hotspot.id, { selectedOptionIds: [], point: null })).selectedPoint).toBeNull();
    expect((await engine.view(student.id, attempt.id)).answeredCount).toBe(0);
    await engine.answer(student.id, attempt.id, hotspot.id, { selectedOptionIds: [], point: inside });
    // The frozen areas cannot be changed
    await expect(
      db.prisma.assessmentAttemptQuestion.updateMany({ where: { attemptId: attempt.id, questionId: hotspot.id }, data: { correctAreas: [{ ...area, left: 0 }] } }),
    ).rejects.toThrow();
    await engine.submit(student.id, attempt.id);

    const results = new AssessmentResultsService(db.prisma, engine, images);
    const actor = { id: admin.id, role: admin.role };
    const mine = await results.participantResult(actor, a.id, student.id);
    expect(mine.result).toMatchObject({ score: 5, correctCount: 1, unansweredCount: 1 });
    expect(mine.questions.find((q) => q.questionId === hotspot.id)).toMatchObject({ selectedPoint: inside, correctAreas: [area], isCorrect: true });
    const report = await results.report(actor, a.id);
    expect(report.questions.find((q) => q.questionId === hotspot.id)).toMatchObject({ correctAreas: [area], points: [inside], correct: 1 });
    expect(report.questions.find((q) => q.questionId === choice.id)).toMatchObject({ correctAreas: null, points: [] });
  });
});
