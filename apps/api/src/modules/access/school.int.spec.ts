// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// School section (D119–D124): free subjects open to their own institution, paid ones
// (any institution) need a purchase; school subjects are not found outside the school.
import { ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DbFixture, testImages } from '../../test/db-fixtures.js';
import { AttemptsService } from '../attempts/attempts.service.js';
import { PracticeService } from '../attempts/practice.service.js';
import { AcademicAdminService } from '../academic/academic-admin.service.js';
import { SubjectsAdminService } from '../academic/subjects-admin.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { AccessAdminService } from './access-admin.service.js';
import { AccessService } from './access.service.js';
import { CodesService } from './codes.service.js';
import { DuelService } from '../duel/duel.service.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('School section (database)', () => {
  let school: DbFixture;
  let otherSchool: DbFixture;
  let uni: DbFixture;
  let access: AccessService;
  let catalog: CatalogService;

  beforeAll(() => {
    school = new DbFixture(url!, 'SCHOOL');
    otherSchool = new DbFixture(url!, 'SCHOOL');
    uni = new DbFixture(url!);
    access = new AccessService(school.prisma);
    catalog = new CatalogService(school.prisma, access);
  });
  afterAll(async () => {
    await school.cleanup();
    await otherSchool.cleanup();
    await uni.cleanup();
  });

  it('opens a published school subject to pupils of that school only, with no access row', async () => {
    const subject = await school.subject('English 8 Advanced', 0, true);
    await school.question(subject.id, 1, [true, false], 'Izoh');
    const [pupil, stranger, student] = await Promise.all([school.user(), otherSchool.user(), uni.user()]);
    await school.profile(pupil.id);
    await otherSchool.profile(stranger.id);
    await uni.profile(student.id);

    expect(await access.hasAccess(pupil.id, subject.id)).toBe(true);
    expect(await access.forMode(pupil.id, subject.id, 'EXAM_SIMULATION')).toBe('FULL');
    expect(await school.prisma.subjectAccess.count({ where: { userId: pupil.id } })).toBe(0);

    const [card] = await catalog.catalog(pupil.id);
    expect(card).toMatchObject({ id: subject.id, isFree: true, isSchool: true, hasAccess: true, programName: 'P', priceAmount: 0 });
    expect((await catalog.mine(pupil.id)).map((s) => s.id)).toEqual([subject.id]);
    expect(await catalog.subject(pupil.id, subject.id)).toMatchObject({ isFree: true, hasAccess: true });

    // Another school or a university: not found, not even the samples
    for (const user of [stranger, student]) {
      expect(await access.hasAccess(user.id, subject.id)).toBe(false);
      await expect(catalog.subject(user.id, subject.id)).rejects.toThrow(NotFoundException);
      await expect(access.forMode(user.id, subject.id, 'PRACTICE')).rejects.toThrow(NotFoundException);
      expect(await catalog.mine(user.id)).toEqual([]);
    }
  });

  it('a free subject is tested from start to result with no access row, until the profile moves away (D120)', async () => {
    const subject = await school.subject('Biology 8', 0, true);
    for (let n = 1; n <= 5; n++) await school.question(subject.id, n, [true, false]);
    const pupil = await school.user();
    await school.profile(pupil.id);
    const attempts = new AttemptsService(school.prisma, testImages(school.prisma));
    const practice = new PracticeService(school.prisma, access, attempts);
    const settings = { count: 5, random: false, instantFeedback: true };

    const first = await practice.start(pupil.id, subject.id, settings);
    expect((await attempts.view(pupil.id, first.id)).questions).toHaveLength(5);
    expect(await attempts.finish(pupil.id, first.id, { answers: [] })).toMatchObject({ status: 'COMPLETED', score: 0 });

    const second = await practice.start(pupil.id, subject.id, settings);
    await school.prisma.studentProfile.delete({ where: { userId: pupil.id } });
    await expect(attempts.view(pupil.id, second.id)).rejects.toThrow(ForbiddenException);
    expect(await attempts.getResult(pupil.id, first.id)).toMatchObject({ status: 'COMPLETED' });
  });

  it('closes school subjects at once when the profile moves to a university (D120)', async () => {
    const subject = await school.subject('Physics 9', 0, true);
    const pupil = await school.user();
    await school.profile(pupil.id);
    expect(await access.hasAccess(pupil.id, subject.id)).toBe(true);

    const uniProfile = await uni.profile((await uni.user()).id);
    await school.prisma.studentProfile.update({
      where: { userId: pupil.id },
      data: { universityId: uniProfile.universityId, programTermId: uniProfile.programTermId },
    });
    expect(await access.hasAccess(pupil.id, subject.id)).toBe(false);
    expect(await access.subjectIds(pupil.id)).not.toContain(subject.id);
  });

  it('starts a Duel only in a subject of the creator\'s own institution (D125)', async () => {
    const duels = new DuelService(school.prisma, access, testImages(school.prisma));
    const [schoolSubject, uniSubject] = await Promise.all([school.subject('Duel 8', 0, true), uni.subject('Duel uni', 30_000, true)]);
    const pupil = await school.user();
    await school.profile(pupil.id);
    await school.grant(pupil.id, uniSubject.id); // bought a subject of another institution
    for (let i = 1; i <= 25; i++) {
      await school.question(schoolSubject.id, i, [true, false]);
      await uni.question(uniSubject.id, i, [true, false]);
    }
    await expect(duels.create(pupil.id, uniSubject.id)).rejects.toThrow(ForbiddenException);
    expect((await duels.create(pupil.id, schoolSubject.id)).inviteCode).toBeTruthy();
    const mine = await catalog.mine(pupil.id);
    expect(mine.find((s) => s.id === uniSubject.id)).toMatchObject({ isOwn: false, hasAccess: true });
    expect(mine.find((s) => s.id === schoolSubject.id)).toMatchObject({ isOwn: true });
  });

  it('keeps an unpublished or archived school subject closed', async () => {
    const [hidden, archived] = await Promise.all([school.subject('Hidden', 0, false), school.subject('Old', 0, true)]);
    await school.prisma.subject.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const pupil = await school.user();
    await school.profile(pupil.id);
    expect(await access.hasAccess(pupil.id, hidden.id)).toBe(false);
    expect(await access.hasAccess(pupil.id, archived.id)).toBe(false);
  });

  it('refuses codes and manual grants for a free subject, allows them for a paid school subject', async () => {
    const [free, paid, admin, pupil] = await Promise.all([
      school.subject('Math 7', 0, true),
      school.subject('English 8 for Certificate', 30_000, true),
      school.user('ADMIN'),
      school.user(),
    ]);
    await school.profile(pupil.id);
    const codes = new CodesService(school.prisma);
    const grants = new AccessAdminService(school.prisma);
    await expect(codes.create(admin.id, free.id, { count: 1 })).rejects.toThrow(UnprocessableEntityException);
    await expect(grants.grant(admin.id, pupil.id, { subjectId: free.id, amount: 0 })).rejects.toThrow(
      UnprocessableEntityException,
    );

    // Paid school subject: the pupil sees it with samples only, until a code or grant opens it
    expect(await access.hasAccess(pupil.id, paid.id)).toBe(false);
    expect(await catalog.subject(pupil.id, paid.id)).toMatchObject({ isFree: false, hasAccess: false, priceAmount: 30_000 });
    expect(await access.forMode(pupil.id, paid.id, 'PRACTICE')).toBe('SAMPLE');
    expect(await codes.create(admin.id, paid.id, { count: 1 })).toHaveLength(1);
    await grants.grant(admin.id, pupil.id, { subjectId: paid.id });
    expect(await access.hasAccess(pupil.id, paid.id)).toBe(true);
  });

  it('opens a free university subject to students of that university only', async () => {
    const subject = await uni.subject('Bepul kurs', 0, true);
    const [own, pupil] = await Promise.all([uni.user(), school.user()]);
    await uni.profile(own.id);
    await school.profile(pupil.id);
    expect(await access.hasAccess(own.id, subject.id)).toBe(true);
    expect(await access.hasAccess(pupil.id, subject.id)).toBe(false);
  });

  it('gives a school grade one hidden term; any subject is free or costs at least 2 000', async () => {
    const academic = new AcademicAdminService(school.prisma);
    const subjects = new SubjectsAdminService(school.prisma);
    const schoolId = await school.institution();

    const grade = await academic.createProgram(schoolId, { name: '8-sinf' });
    expect(grade.terms.map((t) => [t.course, t.semester])).toEqual([[1, 1]]);
    await expect(academic.createTerm(grade.id, { course: 2, semester: 1 })).rejects.toThrow(UnprocessableEntityException);
    await expect(academic.updateTerm(grade.terms[0]!.id, { course: 2 })).rejects.toThrow(UnprocessableEntityException);

    const termId = grade.terms[0]!.id;
    const free = await subjects.createSubject(termId, { name: 'English 8', priceAmount: 0 });
    expect(free.priceAmount).toBe(0);
    const paid = await subjects.updateSubject(free.id, { priceAmount: 2000 });
    expect(paid.priceAmount).toBe(2000);
    expect((await subjects.options()).find((o) => o.id === free.id)).toMatchObject({ isFree: false, place: `${school.tag} · 8-sinf` });

    // University subjects may be free too
    const uniProgram = await academic.createProgram(await uni.institution(), { name: 'Iqtisod' });
    expect(uniProgram.terms).toEqual([]);
    const uniTerm = await academic.createTerm(uniProgram.id, { course: 1, semester: 2 });
    expect((await subjects.createSubject(uniTerm.id, { name: 'Bepul', priceAmount: 0 })).priceAmount).toBe(0);
  });
});
