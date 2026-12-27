// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { ConflictException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { CodesService } from '../access/codes.service.js';
import { SHADOW_USABLE } from '../attempts/attempts.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { QuestionImportService } from '../questions/question-import.service.js';
import { QuestionsAdminService } from '../questions/questions-admin.service.js';
import { QuestionsBulkService } from '../questions/questions-bulk.service.js';
import { AcademicAdminService } from './academic-admin.service.js';
import { SubjectsAdminService } from './subjects-admin.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Archive and permanent delete (database)', () => {
  let db: DbFixture;
  let subjects: SubjectsAdminService;
  let questions: QuestionsAdminService;
  let bulk: QuestionsBulkService;
  let access: AccessService;
  let catalog: CatalogService;
  let codes: CodesService;
  let academic: AcademicAdminService;

  beforeAll(() => {
    db = new DbFixture(url!);
    subjects = new SubjectsAdminService(db.prisma);
    questions = new QuestionsAdminService(db.prisma, testImages(db.prisma), new QuestionImportService(db.prisma, testImages(db.prisma)));
    bulk = new QuestionsBulkService(db.prisma);
    access = new AccessService(db.prisma);
    catalog = new CatalogService(db.prisma, access);
    codes = new CodesService(db.prisma);
    academic = new AcademicAdminService(db.prisma);
  });
  afterAll(() => db.cleanup());

  const attemptWith = (userId: string, subjectId: string, questionId: string, optionIds: string[]) =>
    db.prisma.testAttempt.create({
      data: {
        userId,
        subjectId,
        mode: 'PRACTICE',
        status: 'COMPLETED',
        configSnapshot: {},
        totalQuestions: 1,
        maxScore: 1.2,
        score: 1.2,
        scorePercent: 100,
        finishedAt: new Date(),
        questions: { create: { position: 1, questionId, optionOrder: optionIds, selectedOptionIds: [optionIds[0]] } },
      },
    });

  it('archiving closes a bought subject everywhere; restoring opens it again; purchases stay', async () => {
    const [admin, student] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    await db.profile(student.id);
    const subject = await db.subject('Fiziologiya', 50_000, true);
    const purchase = await db.prisma.purchase.create({
      data: { userId: student.id, subjectId: subject.id, amount: 50_000, source: 'MANUAL' },
    });
    await db.prisma.subjectAccess.create({
      data: { userId: student.id, subjectId: subject.id, source: 'PURCHASE', purchaseId: purchase.id },
    });
    expect(await access.hasAccess(student.id, subject.id)).toBe(true);

    expect((await subjects.archive(subject.id, admin.id)).archivedAt).not.toBeNull();
    expect(await access.hasAccess(student.id, subject.id)).toBe(false);
    expect(await access.isListed(subject.id)).toBe(false);
    expect((await catalog.mine(student.id)).map((s) => s.id)).not.toContain(subject.id);
    expect((await catalog.catalog(student.id)).map((s) => s.id)).not.toContain(subject.id);
    await expect(catalog.subject(student.id, subject.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(access.forMode(student.id, subject.id, 'EXAM_SIMULATION')).rejects.toBeInstanceOf(ForbiddenException);
    // Admins: not editable, not in pickers, listed in the archive
    await expect(subjects.updateSubject(subject.id, { name: 'X' })).rejects.toBeInstanceOf(ConflictException);
    expect((await subjects.options()).map((s) => s.id)).not.toContain(subject.id);
    expect((await subjects.archived()).map((s) => s.id)).toContain(subject.id);
    await expect(subjects.archive(subject.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
    // Records are untouched
    expect(await db.prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } })).toMatchObject({ status: 'PAID' });
    expect(
      await db.prisma.subjectAccess.findUniqueOrThrow({
        where: { userId_subjectId: { userId: student.id, subjectId: subject.id } },
      }),
    ).toMatchObject({ revokedAt: null });

    expect((await subjects.restore(subject.id, admin.id)).archivedAt).toBeNull();
    expect(await access.hasAccess(student.id, subject.id)).toBe(true);
    expect((await catalog.mine(student.id)).map((s) => s.id)).toContain(subject.id);
    const log = await db.prisma.adminAction.findMany({ where: { adminId: admin.id }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => [l.action, l.targetId])).toEqual([
      ['ARCHIVE_SUBJECT', subject.id],
      ['RESTORE_SUBJECT', subject.id],
    ]);
  });

  it('refuses codes and grants for an archived subject', async () => {
    const [admin, student] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    const subject = await db.subject('Kimyo');
    const [c] = await codes.create(admin.id, subject.id, { count: 1 });
    await subjects.archive(subject.id, admin.id);
    await expect(codes.create(admin.id, subject.id, { count: 1 })).rejects.toBeInstanceOf(ConflictException);
    const err = await codes.redeem(student.id, { code: c.code, subjectId: subject.id }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(410);
    expect(await db.prisma.purchase.count({ where: { userId: student.id } })).toBe(0);
  });

  it('deletes a subject only when archived: removed without history, hidden for good with it', async () => {
    const [admin, student] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    const empty = await db.subject('Bo‘sh');
    const topic = await db.prisma.topic.create({ data: { subjectId: empty.id, name: 'T', position: 1 } });
    await db.question(empty.id, 1, [true, false], null, { topicId: topic.id });
    await expect(subjects.remove(empty.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
    await subjects.archive(empty.id, admin.id);
    expect(await subjects.remove(empty.id, admin.id)).toEqual({ id: empty.id, removed: true });
    expect(await db.prisma.subject.count({ where: { id: empty.id } })).toBe(0);
    expect(await db.prisma.question.count({ where: { subjectId: empty.id } })).toBe(0);

    const sold = await db.subject('Sotilgan');
    const q = await db.question(sold.id, 1, [true, false]);
    const purchase = await db.prisma.purchase.create({
      data: { userId: student.id, subjectId: sold.id, amount: 50_000, source: 'MANUAL' },
    });
    await db.prisma.subjectAccess.create({
      data: { userId: student.id, subjectId: sold.id, source: 'PURCHASE', purchaseId: purchase.id },
    });
    const attempt = await attemptWith(student.id, sold.id, q.id, q.options.map((o) => o.id));
    await subjects.archive(sold.id, admin.id);
    expect(await subjects.remove(sold.id, admin.id)).toEqual({ id: sold.id, removed: false });
    expect((await db.prisma.subject.findUniqueOrThrow({ where: { id: sold.id } })).deletedAt).not.toBeNull();
    expect(await db.prisma.purchase.count({ where: { id: purchase.id } })).toBe(1);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: attempt.id } })).toBe(1);
    expect(await access.hasAccess(student.id, sold.id)).toBe(false);
    expect((await subjects.archived()).map((s) => s.id)).not.toContain(sold.id);
    await expect(subjects.getSubject(sold.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(subjects.restore(sold.id, admin.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(subjects.remove(sold.id, admin.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('questions: archive, restore, and delete only when archived; history keeps a used one', async () => {
    const [admin, student] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    const subject = await db.subject('Biologiya');
    const unused = await db.question(subject.id, 1, [true, false]);
    const used = await db.question(subject.id, 2, [true, false]);
    const attempt = await attemptWith(student.id, subject.id, used.id, used.options.map((o) => o.id));

    await expect(questions.remove(unused.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
    await questions.archive(unused.id, admin.id);
    expect(await questions.restore(unused.id, admin.id)).toMatchObject({ status: 'PUBLISHED' });
    await expect(questions.restore(unused.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
    await questions.archive(unused.id, admin.id);
    expect(await questions.remove(unused.id, admin.id)).toEqual({ id: unused.id, removed: true });
    expect(await db.prisma.question.count({ where: { id: unused.id } })).toBe(0);

    await questions.archive(used.id, admin.id);
    expect(await questions.remove(used.id, admin.id)).toEqual({ id: used.id, removed: false });
    const kept = await db.prisma.question.findUniqueOrThrow({ where: { id: used.id }, include: { options: true } });
    expect(kept.deletedAt).not.toBeNull();
    expect(kept.options).toHaveLength(2);
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: attempt.id, questionId: used.id } })).toBe(1);
    expect((await questions.list(subject.id, {})).items.map((x) => x.id)).not.toContain(used.id);
    await expect(questions.restore(used.id, admin.id)).rejects.toBeInstanceOf(NotFoundException);

    const actions = await db.prisma.adminAction.findMany({ where: { adminId: admin.id }, select: { action: true } });
    expect(actions.map((a) => a.action).sort()).toEqual(
      ['ARCHIVE_QUESTION', 'ARCHIVE_QUESTION', 'ARCHIVE_QUESTION', 'DELETE_QUESTION', 'DELETE_QUESTION', 'RESTORE_QUESTION'].sort(),
    );
  });

  it('many selected questions: archive, restore and delete, skipping what does not apply', async () => {
    const [admin, student] = await Promise.all([db.user('ADMIN', 'Admin'), db.user()]);
    const [subject, other] = [await db.subject('Anatomiya'), await db.subject('Boshqa')];
    const [q1, q2, q3] = [
      await db.question(subject.id, 1, [true, false]),
      await db.question(subject.id, 2, [true, false]),
      await db.question(subject.id, 3, [true, false]),
    ];
    const foreign = await db.question(other.id, 1, [true, false]);
    const attempt = await attemptWith(student.id, subject.id, q2.id, q2.options.map((o) => o.id));
    const ids = [q1.id, q2.id, q3.id, foreign.id];
    const run = (action: 'ARCHIVE' | 'RESTORE' | 'DELETE', list = ids) => bulk.run(subject.id, { action, ids: list }, admin.id);

    expect((await questions.listIds(subject.id, { status: 'PUBLISHED' })).map((q) => q.id).sort()).toEqual([q1.id, q2.id, q3.id].sort());
    // Delete is only for archived ones; another subject's question is never touched
    expect(await run('DELETE')).toEqual({ done: 0, skipped: 4 });
    expect(await run('ARCHIVE')).toEqual({ done: 3, skipped: 1 });
    expect(await run('ARCHIVE')).toEqual({ done: 0, skipped: 4 });
    expect(await questions.get(foreign.id)).toMatchObject({ status: 'PUBLISHED' });
    expect(await questions.listIds(subject.id, { status: 'PUBLISHED' })).toEqual([]);

    // Number 1 is taken by a new live question; of two archived with number 3 one comes back
    await db.question(subject.id, 1, [true, false]);
    const twin = await db.question(subject.id, 3, [true, false]);
    await questions.archive(twin.id, admin.id);
    expect(await run('RESTORE', [...ids, twin.id])).toEqual({ done: 2, skipped: 3 });
    expect(await questions.get(twin.id)).toMatchObject({ status: 'PUBLISHED' });
    expect(await questions.get(q3.id)).toMatchObject({ status: 'ARCHIVED' });

    // The unused ones are removed, the one in an attempt is only hidden; the collection closes its gap
    const collection = await db.prisma.collection.create({
      data: { subjectId: subject.id, title: 'T', purposes: ['PREPARATION'], createdById: admin.id },
    });
    await db.prisma.collectionQuestion.createMany({
      data: [q1.id, q2.id, twin.id].map((questionId, i) => ({ collectionId: collection.id, questionId, position: i + 1, addedById: admin.id })),
    });
    await run('ARCHIVE', [q2.id]);
    expect(await run('DELETE', [q1.id, q2.id, q3.id, twin.id])).toEqual({ done: 3, skipped: 1 });
    expect(await db.prisma.question.count({ where: { id: { in: [q1.id, q3.id] } } })).toBe(0);
    expect((await db.prisma.question.findUniqueOrThrow({ where: { id: q2.id } })).deletedAt).not.toBeNull();
    expect(await db.prisma.attemptQuestion.count({ where: { attemptId: attempt.id, questionId: q2.id } })).toBe(1);
    expect(await db.prisma.collectionQuestion.findMany({ where: { collectionId: collection.id }, select: { questionId: true, position: true } })).toEqual([
      { questionId: twin.id, position: 1 },
    ]);
    const journal = await db.prisma.adminAction.groupBy({ by: ['action'], where: { adminId: admin.id }, _count: true, orderBy: { action: 'asc' } });
    expect(Object.fromEntries(journal.map((j) => [j.action, j._count]))).toEqual({ ARCHIVE_QUESTION: 5, RESTORE_QUESTION: 2, DELETE_QUESTION: 3 });

    // An archived subject is read-only; a missing one is 404
    await subjects.archive(subject.id, admin.id);
    await expect(run('ARCHIVE')).rejects.toBeInstanceOf(ConflictException);
    await expect(bulk.run(admin.id, { action: 'DELETE', ids }, admin.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not restore a question a fix replaced, nor over a live one with its number', async () => {
    const admin = await db.user('ADMIN', 'Admin');
    const subject = await db.subject('Tarix');
    const q = await db.question(subject.id, 1, [true, false]);
    const fixed = await questions.fix(q.id, { text: 'Tuzatilgan?', options: [{ text: 'a', correct: true }, { text: 'b', correct: false }] }, { id: admin.id });
    await expect(questions.restore(q.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
    // A replaced question still serves a Shadow (D53); an admin-archived one does not
    const other = await db.question(subject.id, 2, [true, false]);
    await questions.archive(other.id, admin.id);
    const usable = await db.prisma.question.findMany({ where: { subjectId: subject.id, ...SHADOW_USABLE }, select: { id: true } });
    expect(usable.map((u) => u.id).sort()).toEqual([q.id, fixed.id].sort());
    // Number 2 taken by a new live question: restore refused
    await db.question(subject.id, 2, [true, false]);
    await expect(questions.restore(other.id, admin.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('the term subject count leaves out archived and deleted subjects', async () => {
    const admin = await db.user('ADMIN', 'Admin');
    const subject = await db.subject('Gistologiya');
    const { program } = await db.prisma.programTerm.findUniqueOrThrow({
      where: { id: subject.programTermId },
      select: { program: { select: { id: true, universityId: true } } },
    });
    const count = async () => {
      const programs = await academic.listPrograms(program.universityId);
      const term = programs.find((p) => p.id === program.id)!.terms.find((t) => t.id === subject.programTermId)!;
      const listed = await subjects.listSubjects(subject.programTermId);
      // The tab label and the list below it must agree
      expect(term.subjectCount).toBe(listed.length);
      return term.subjectCount;
    };

    const before = await count();
    await subjects.archive(subject.id, admin.id);
    expect(await count()).toBe(before - 1);
    await subjects.restore(subject.id, admin.id);
    expect(await count()).toBe(before);
    // A purchase keeps the row: it only gets deleted_at
    const student = await db.user();
    await db.prisma.purchase.create({ data: { userId: student.id, subjectId: subject.id, amount: 50_000, source: 'MANUAL' } });
    await subjects.archive(subject.id, admin.id);
    expect(await subjects.remove(subject.id, admin.id)).toMatchObject({ removed: false });
    expect(await count()).toBe(before - 1);
  });
});
