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

/**
 * Pricing (D116): a subject is free (price 0) or paid with at least 2 000 so'm,
 * whatever its institution. The admin decides; anything below the minimum is free.
 */
export const MIN_PAID_PRICE = 2000;
export const isValidPrice = (price: number): boolean => price === 0 || price >= MIN_PAID_PRICE;

/**
 * True when the subject belongs to a school and the user's profile is not in that
 * school: such a subject is not found for the user, not even its samples (D112).
 */
export async function isOutsideSchool(db: Db, userId: string, subjectId: string): Promise<boolean> {
  const hit = await db.subject.count({
    where: {
      id: subjectId,
      programTerm: { program: { university: { kind: 'SCHOOL', students: { none: { userId } } } } },
    },
  });
  return hit > 0;
}

/** True when the subject belongs to the university or school of the user's profile (D117). */
export async function isOwnInstitution(db: Db, userId: string, subjectId: string): Promise<boolean> {
  const hit = await db.subject.count({
    where: { id: subjectId, programTerm: { program: { university: { students: { some: { userId } } } } } },
  });
  return hit > 0;
}

/** 422 for actions that sell or grant a subject (codes, manual grants): a free subject is open already (D112). */
export async function assertSellable(db: Db, subjectId: string): Promise<void> {
  const free = await db.subject.count({ where: { id: subjectId, priceAmount: 0 } });
  if (free > 0) throw new UnprocessableEntityException('Free subjects need no codes, grants or sales');
}

/** Listed in the catalog: published, in an active term of an active programme (and not archived/deleted). */
export const LISTED_SUBJECT = {
  isPublished: true,
  ...OPEN_SUBJECT,
  programTerm: { isActive: true, program: { isActive: true } },
} as const satisfies Prisma.SubjectWhereInput;

/**
 * Free subjects a user may use without a purchase (D112): listed subjects with price 0
 * of the university or school the user's profile points at. Matches nothing without a
 * profile. One query: the profile is joined through `universities.students`.
 */
function freeSubjectsOf(userId: string): Prisma.SubjectWhereInput {
  return {
    ...LISTED_SUBJECT,
    priceAmount: 0,
    programTerm: {
      isActive: true,
      program: { isActive: true, university: { students: { some: { userId } } } },
    },
  };
}

/**
 * The single check "can this user use this subject?" (docs/06). For a paid subject
 * only `subject_access` answers it; purchases and codes only open or close rows there.
 * Free subjects are the one exception (D112): open to users whose profile is in the
 * subject's university or school, computed here, with no row written.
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
    return this.hasFreeAccess(userId, subjectId, db);
  }

  /** D112: a listed free subject is open to users whose profile is in its institution. */
  private async hasFreeAccess(userId: string, subjectId: string, db: Db): Promise<boolean> {
    return (await db.subject.count({ where: { id: subjectId, ...freeSubjectsOf(userId) } })) > 0;
  }

  /**
   * Throws 403 when the mode is closed; otherwise says whether only samples may be used.
   * Samples come only from a subject listed in the catalog: a hidden subject is not
   * found for a student without access, as on its page (catalog).
   */
  async forMode(userId: string, subjectId: string, mode: TestMode, db: Db = this.prisma): Promise<'FULL' | 'SAMPLE'> {
    const has = await this.hasAccess(userId, subjectId, db);
    // A school subject outside the user's school is not found, not even its samples (D112)
    if (!has && (await isOutsideSchool(db, userId, subjectId))) throw new NotFoundException('Subject not found');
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
    const free = await db.subject.findMany({ where: freeSubjectsOf(userId), select: { id: true } });
    return [...new Set([...rows.map((r) => r.subjectId), ...free.map((s) => s.id)])];
  }
}
