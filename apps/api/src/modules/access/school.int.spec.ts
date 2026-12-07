// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
// School section (D111–D115): free subjects, access computed from the profile.
import { BadRequestException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AcademicAdminService } from '../academic/academic-admin.service.js';
import { SubjectsAdminService } from '../academic/subjects-admin.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { AccessAdminService } from './access-admin.service.js';
import { AccessService } from './access.service.js';
import { CodesService } from './codes.service.js';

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
    expect(card).toMatchObject({ id: subject.id, isFree: true, hasAccess: true, programName: 'P', priceAmount: 0 });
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

  it('closes school subjects at once when the profile moves to a university (D112)', async () => {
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

  it('keeps an unpublished or archived school subject closed', async () => {
    const [hidden, archived] = await Promise.all([school.subject('Hidden', 0, false), school.subject('Old', 0, true)]);
    await school.prisma.subject.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const pupil = await school.user();
    await school.profile(pupil.id);
    expect(await access.hasAccess(pupil.id, hidden.id)).toBe(false);
    expect(await access.hasAccess(pupil.id, archived.id)).toBe(false);
  });

  it('refuses codes and manual grants for a school subject', async () => {
    const [subject, admin, pupil] = await Promise.all([school.subject('Math 7', 0, true), school.user('ADMIN'), school.user()]);
    await expect(new CodesService(school.prisma).create(admin.id, subject.id, { count: 1 })).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(
      new AccessAdminService(school.prisma).grant(admin.id, pupil.id, { subjectId: subject.id, amount: 0 }),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('gives a school grade one hidden term and keeps prices at 0', async () => {
    const academic = new AcademicAdminService(school.prisma);
    const subjects = new SubjectsAdminService(school.prisma);
    const schoolId = await school.institution();

    const grade = await academic.createProgram(schoolId, { name: '8-sinf' });
    expect(grade.terms.map((t) => [t.course, t.semester])).toEqual([[1, 1]]);
    await expect(academic.createTerm(grade.id, { course: 2, semester: 1 })).rejects.toThrow(UnprocessableEntityException);
    await expect(academic.updateTerm(grade.terms[0]!.id, { course: 2 })).rejects.toThrow(UnprocessableEntityException);

    const termId = grade.terms[0]!.id;
    await expect(subjects.createSubject(termId, { name: 'English 8', priceAmount: 1000 })).rejects.toThrow(
      UnprocessableEntityException,
    );
    const free = await subjects.createSubject(termId, { name: 'English 8', priceAmount: 0 });
    expect(free.priceAmount).toBe(0);
    await expect(subjects.updateSubject(free.id, { priceAmount: 5 })).rejects.toThrow(UnprocessableEntityException);
    expect((await subjects.options()).find((o) => o.id === free.id)).toMatchObject({ isFree: true, place: `${school.tag} · 8-sinf` });

    // University subjects still need a price
    const uniProgram = await academic.createProgram(await uni.institution(), { name: 'Iqtisod' });
    expect(uniProgram.terms).toEqual([]);
    const uniTerm = await academic.createTerm(uniProgram.id, { course: 1, semester: 2 });
    await expect(subjects.createSubject(uniTerm.id, { name: 'Bepul', priceAmount: 0 })).rejects.toThrow(BadRequestException);
  });
});
