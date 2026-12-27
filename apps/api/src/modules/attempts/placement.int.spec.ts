// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// Matching and ordering questions (D142) from the import through every mode.
import { BadRequestException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { AssessmentAttemptsService } from '../assessment-attempts/assessment-attempts.service.js';
import { hashIdentityCode, newAccessCode, newAccessToken } from '../assessments/assessment-codes.js';
import { DuelService } from '../duel/duel.service.js';
import { QuestionImportService } from '../questions/question-import.service.js';
import { QuestionsAdminService } from '../questions/questions-admin.service.js';
import { EMPTY_PLACE } from './answer-check.js';
import { AttemptsService } from './attempts.service.js';
import { EndlessService } from './endless.service.js';

const url = process.env.TEST_DATABASE_URL;

const MATCHING = {
  type: 'MATCHING',
  text: 'Match each region with its pairs of spinal nerves.',
  pairs: [
    { left: 'Cervical', right: '8' },
    { left: 'Thoracic', right: '12' },
    { left: 'Lumbar', right: '5' },
    { left: 'Coccygeal', right: '1' },
  ],
};
const ORDERING = { type: 'ORDERING', text: 'Arrange the layers.', items: ['Epidural space', 'Dura mater', 'Arachnoid mater', 'Pia mater'] };

describe.skipIf(!url)('Matching and ordering questions (database)', () => {
  let db: DbFixture;
  let attempts: AttemptsService;
  let importer: QuestionImportService;
  let admin: QuestionsAdminService;

  beforeAll(() => {
    db = new DbFixture(url!);
    const images = testImages(db.prisma);
    attempts = new AttemptsService(db.prisma, images);
    importer = new QuestionImportService(db.prisma, images);
    admin = new QuestionsAdminService(db.prisma, images, importer);
  });
  afterAll(() => db.cleanup());

  async function setup(questions: object[] = [MATCHING, ORDERING]) {
    const [student, editor, subject] = await Promise.all([db.user(), db.user('ADMIN'), db.subject('Anatomiya', 50_000, true)]);
    await db.grant(student.id, subject.id);
    const buffer = Buffer.from(JSON.stringify({ format: 'sessiya.questions.v1', questions }));
    const done = await importer.commit(subject.id, { originalname: 'q.json', buffer }, [], editor.id);
    expect(done).toMatchObject({ created: questions.length, skippedErrors: 0 });
    const { items } = await admin.list(subject.id, {});
    /** Option ids in their right places, by question */
    const key = new Map(items.map((q) => [q.id, q.options.map((o) => o.id)]));
    return { student, editor, subject, items, key };
  }

  it('gives a point for each right place, in a practice and its result', async () => {
    const { student, subject, items, key } = await setup();
    const [m, o] = [items[0]!, items[1]!];
    const input = { userId: student.id, subjectId: subject.id, mode: 'PRACTICE' as const, questionIds: [m.id, o.id], config: { totalPoints: 2 } };
    const { id } = await attempts.start(input);
    const [vm, vo] = (await attempts.view(student.id, id)).questions;
    expect(vm).toMatchObject({ type: 'MATCHING', correctCount: 4, prompts: ['Cervical', 'Thoracic', 'Lumbar', 'Coccygeal'], correctOptionIds: key.get(m.id) });
    expect(vo).toMatchObject({ type: 'ORDERING', correctCount: 4, correctOptionIds: key.get(o.id) });
    expect(vo!.prompts).toBeUndefined();
    // Never shown already in order
    expect(vo!.options.map((x) => x.id)).not.toEqual(key.get(o.id));

    const [a, b, c, d] = key.get(m.id)!;
    const swapped = [a!, c!, b!, d!];
    const answers = [
      { questionId: m.id, selectedOptionIds: [a!, EMPTY_PLACE, c!, EMPTY_PLACE] },
      { questionId: o.id, selectedOptionIds: key.get(o.id)! },
    ];
    await expect(
      attempts.finish(student.id, id, { answers: [{ questionId: m.id, selectedOptionIds: [a!, b!] }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const result = await attempts.finish(student.id, id, { answers });
    expect(result).toMatchObject({ score: 1.5, scorePercent: 75 });
    expect(result.questions).toMatchObject([
      { score: 0.5, isFullyCorrect: false, selectedOptionIds: answers[0]!.selectedOptionIds, correctOptionIds: key.get(m.id) },
      { score: 1, isFullyCorrect: true },
    ]);

    const again = await attempts.start(input);
    const second = await attempts.finish(student.id, again.id, { answers: [{ questionId: m.id, selectedOptionIds: swapped }] });
    expect(second.questions[0]).toMatchObject({ score: 0.5, isFullyCorrect: false });
  });

  it('counts in an Endless only when every place is right', async () => {
    const { student, subject, items, key } = await setup();
    const { id } = await new EndlessService(db.prisma, new AccessService(db.prisma), attempts).start(student.id, subject.id);
    await attempts.endlessNext(student.id, id);
    const right = key.get(items[1]!.id)!;
    const answer = (selectedOptionIds: string[]) => ({ questionId: items[1]!.id, selectedOptionIds });
    const result = await attempts.finish(student.id, id, { answers: [answer([...right].reverse()), answer(right)] });
    expect(result.endless).toEqual({ answered: 2, correct: 1, bestStreak: 1 });
  });

  it('is played in a Duel, where a full answer must be in place', async () => {
    const { student, subject, key } = await setup(Array.from({ length: 25 }, (_, i) => ({ ...ORDERING, text: `Arrange ${i}` })));
    const rival = await db.user();
    await Promise.all([db.profile(student.id), db.profile(rival.id), db.grant(rival.id, subject.id)]);
    const duels = new DuelService(db.prisma, new AccessService(db.prisma), testImages(db.prisma));
    const { id, inviteCode } = await duels.create(student.id, subject.id);
    await duels.join(rival.id, inviteCode!);
    await duels.ready(student.id, id);
    const { current } = await duels.ready(rival.id, id);
    const row = await db.prisma.duelQuestion.findFirstOrThrow({ where: { duelId: id, position: 1 } });
    const right = key.get(row.questionId)!;
    expect(current!.options.map((o) => o.id)).not.toEqual(right);

    const send = (userId: string, optionIds: string[]) => duels.answer(userId, id, { position: 1, optionIds });
    await expect(send(student.id, [...right.slice(1), EMPTY_PLACE])).rejects.toBeInstanceOf(BadRequestException);
    await send(student.id, right);
    const { revealed } = await send(rival.id, [...right].reverse());
    expect(revealed[0]).toMatchObject({ correctOptionIds: right, you: { isCorrect: false }, opponent: { isCorrect: true } });
  });

  it('is saved, graded and never given away in an assessment', async () => {
    const { student, editor, subject, items, key } = await setup();
    const now = Date.now();
    const at = (minutes: number) => new Date(now + minutes * 60_000);
    const assessment = await db.prisma.assessment.create({
      data: {
        subjectId: subject.id,
        collectionId: (await db.prisma.collection.create({ data: { subjectId: subject.id, title: 'N', createdById: editor.id, purposes: ['ASSESSMENT'] } })).id,
        title: 'Nazorat',
        questionCount: 2,
        durationMinutes: 60,
        startsAt: at(-1),
        endsAt: at(100),
        createdById: editor.id,
        status: 'PUBLISHED',
        accessCode: newAccessCode(),
        accessToken: newAccessToken(),
        identityCodeHash: hashIdentityCode('p'.repeat(32), '4FQX-82NK'),
        identityCodeHint: '82NK',
        publishedAt: at(0),
        questions: { create: items.map((q, i) => ({ questionId: q.id, position: i + 1 })) },
      },
    });
    await db.prisma.assessmentParticipant.create({
      data: { assessmentId: assessment.id, userId: student.id, joinedAt: at(0), startedAt: at(0), deadlineAt: at(60) },
    });
    const service = new AssessmentAttemptsService(db.prisma, testImages(db.prisma));
    const { attempt } = await service.start(student.id, assessment.id);
    expect(JSON.stringify(attempt)).not.toContain('correctOptionIds');

    const [m, o] = [items[0]!.id, items[1]!.id];
    const partly = [key.get(m)![0]!, EMPTY_PLACE, EMPTY_PLACE, EMPTY_PLACE];
    expect((await service.answer(student.id, attempt.id, m, { selectedOptionIds: partly })).selectedOptionIds).toEqual(partly);
    await service.answer(student.id, attempt.id, o, { selectedOptionIds: key.get(o)! });
    await service.submit(student.id, attempt.id);
    const graded = await db.prisma.assessmentResultQuestion.findMany({ where: { attemptId: attempt.id } });
    expect(graded.find((g) => g.questionId === m)).toMatchObject({ isCorrect: false, answered: true });
    expect(graded.find((g) => g.questionId === o)).toMatchObject({ isCorrect: true, answered: true });
    expect(Number((await db.prisma.assessmentResult.findUniqueOrThrow({ where: { attemptId: attempt.id } })).scorePercent)).toBe(62.5);
  });

  it('keeps its type when it is fixed', async () => {
    const { editor, items } = await setup();
    const options = [
      { prompt: 'Cervical', text: '8', correct: true },
      { prompt: 'Sacral', text: '5', correct: true },
    ];
    const fixed = await admin.fix(items[0]!.id, { text: 'Match.', options }, editor);
    expect(fixed).toMatchObject({ type: 'MATCHING', options: [{ prompt: 'Cervical', text: '8' }, { prompt: 'Sacral', text: '5' }] });
    const noLeft = options.map(({ text, correct }) => ({ text, correct }));
    await expect(admin.fix(fixed.id, { text: 'Match.', options: noLeft }, editor)).rejects.toBeInstanceOf(BadRequestException);
  });
});
