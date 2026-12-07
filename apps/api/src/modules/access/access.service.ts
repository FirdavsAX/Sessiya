import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma, SubjectAccess } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

type Db = Prisma.TransactionClient;

/** Test modes (docs/05). The attempts table arrives in M7. */
export type TestMode = 'PRACTICE' | 'SHADOW' | 'ENDLESS' | 'EXAM_SIMULATION';

/** FULL: every mode and question. SAMPLE: Practice with `isSample` questions only (D37). */
export type ModeAccess = 'FULL' | 'SAMPLE' | 'DENIED';

/** An access row opens the subject while it is not revoked and not past its end date. */
export function isActive(row: Pick<SubjectAccess, 'revokedAt' | 'expiresAt'> | null, now = new Date()): boolean {
  return !!row && !row.revokedAt && (!row.expiresAt || row.expiresAt > now);
}

/**
 * A subject an admin has not archived or deleted. Only such a subject is open:
 * archiving closes it for everyone while purchases and access rows stay, so
 * restoring opens it again (D109).
 */
export const OPEN_SUBJECT = { archivedAt: null, deletedAt: null } as const;

/** Without access a student may only practise the free samples. */
export function modeAccess(hasAccess: boolean, mode: TestMode): ModeAccess {
  if (hasAccess) return 'FULL';
  return mode === 'PRACTICE' ? 'SAMPLE' : 'DENIED';
}

/** True when the subject belongs to a school (D111), whatever its state. */
export async function isSchoolSubject(db: Db, subjectId: string): Promise<boolean> {
  const hit = await db.subject.count({
    where: { id: subjectId, programTerm: { program: { university: { kind: 'SCHOOL' } } } },
  });
  return hit > 0;
}

/** 422 for actions that sell or grant a subject (codes, manual grants): school subjects are free (D112). */
export async function assertSellable(db: Db, subjectId: string): Promise<void> {
  if (await isSchoolSubject(db, subjectId))
    throw new UnprocessableEntityException('School subjects are free: no codes, grants or sales');
}

/** Listed in the catalog: published, in an active term of an active programme (and not archived/deleted). */
export const LISTED_SUBJECT = {
  isPublished: true,
  ...OPEN_SUBJECT,
  programTerm: { isActive: true, program: { isActive: true } },
} as const satisfies Prisma.SubjectWhereInput;

/**
 * School subjects a user may use for free (D112): listed subjects of the school
 * the user's profile points at. Matches nothing for a university profile.
 */
function freeSchoolSubjects(schoolId: string): Prisma.SubjectWhereInput {
  return {
    ...LISTED_SUBJECT,
    programTerm: { isActive: true, program: { isActive: true, universityId: schoolId, university: { kind: 'SCHOOL' } } },
  };
}

/**
 * The single check "can this user use this subject?" (docs/06). For university
 * subjects only `subject_access` answers it; purchases and codes only open or close
 * rows there. School subjects are the one exception (D112): they are free for users
 * whose profile is in that school, computed here, with no row written.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async hasAccess(userId: string, subjectId: string, db: Db = this.prisma): Promise<boolean> {
    const row = await db.subjectAccess.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      select: { revokedAt: true, expiresAt: true, subject: { select: { archivedAt: true, deletedAt: true } } },
    });
    if (isActive(row) && !row?.subject.archivedAt && !row?.subject.deletedAt) return true;
    return this.hasSchoolAccess(userId, subjectId, db);
  }

  /** D112: a listed school subject is open to users whose profile is in that school. */
  private async hasSchoolAccess(userId: string, subjectId: string, db: Db): Promise<boolean> {
    const profile = await db.studentProfile.findUnique({ where: { userId }, select: { universityId: true } });
    if (!profile) return false;
    const hit = await db.subject.count({ where: { id: subjectId, ...freeSchoolSubjects(profile.universityId) } });
    return hit > 0;
  }

  /**
   * Throws 403 when the mode is closed; otherwise says whether only samples may be used.
   * Samples come only from a subject listed in the catalog: a hidden subject is not
   * found for a student without access, as on its page (catalog).
   */
  async forMode(userId: string, subjectId: string, mode: TestMode, db: Db = this.prisma): Promise<'FULL' | 'SAMPLE'> {
    const has = await this.hasAccess(userId, subjectId, db);
    // A school subject outside the user's school is not found, not even its samples (D112)
    if (!has && (await isSchoolSubject(db, subjectId))) throw new NotFoundException('Subject not found');
    const access = modeAccess(has, mode);
    if (access === 'DENIED') throw new ForbiddenException('Buy the subject to use this mode');
    if (access === 'SAMPLE' && !(await this.isListed(subjectId, db))) throw new NotFoundException('Subject not found');
    return access;
  }

  /** Shown in the catalog: published, not archived, in an active term of an active program. */
  async isListed(subjectId: string, db: Db = this.prisma): Promise<boolean> {
    return (await db.subject.count({ where: { id: subjectId, ...LISTED_SUBJECT } })) > 0;
  }

  /** Subjects the user can use now, for "my subjects" (M6). */
  async subjectIds(userId: string, db: Db = this.prisma): Promise<string[]> {
    const now = new Date();
    const rows = await db.subjectAccess.findMany({
      where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], subject: OPEN_SUBJECT },
      select: { subjectId: true },
    });
    const ids = rows.map((r) => r.subjectId);
    const profile = await db.studentProfile.findUnique({ where: { userId }, select: { universityId: true } });
    if (!profile) return ids;
    const school = await db.subject.findMany({ where: freeSchoolSubjects(profile.universityId), select: { id: true } });
    return [...new Set([...ids, ...school.map((s) => s.id)])];
  }
}
