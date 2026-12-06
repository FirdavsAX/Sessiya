import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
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
 * The single check "can this user use this subject?" (docs/06). Only
 * `subject_access` answers it; purchases and codes only open or close rows there.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async hasAccess(userId: string, subjectId: string, db: Db = this.prisma): Promise<boolean> {
    const row = await db.subjectAccess.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      select: { revokedAt: true, expiresAt: true, subject: { select: { archivedAt: true, deletedAt: true } } },
    });
    return isActive(row) && !row?.subject.archivedAt && !row?.subject.deletedAt;
  }

  /**
   * Throws 403 when the mode is closed; otherwise says whether only samples may be used.
   * Samples come only from a subject listed in the catalog: a hidden subject is not
   * found for a student without access, as on its page (catalog).
   */
  async forMode(userId: string, subjectId: string, mode: TestMode, db: Db = this.prisma): Promise<'FULL' | 'SAMPLE'> {
    const access = modeAccess(await this.hasAccess(userId, subjectId, db), mode);
    if (access === 'DENIED') throw new ForbiddenException('Buy the subject to use this mode');
    if (access === 'SAMPLE' && !(await this.isListed(subjectId, db))) throw new NotFoundException('Subject not found');
    return access;
  }

  /** Shown in the catalog: published, not archived, in an active term of an active program. */
  async isListed(subjectId: string, db: Db = this.prisma): Promise<boolean> {
    const row = await db.subject.findUnique({
      where: { id: subjectId, ...OPEN_SUBJECT },
      select: { isPublished: true, programTerm: { select: { isActive: true, program: { select: { isActive: true } } } } },
    });
    return !!row && row.isPublished && row.programTerm.isActive && row.programTerm.program.isActive;
  }

  /** Subjects the user can use now, for "my subjects" (M6). */
  async subjectIds(userId: string, db: Db = this.prisma): Promise<string[]> {
    const now = new Date();
    const rows = await db.subjectAccess.findMany({
      where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], subject: OPEN_SUBJECT },
      select: { subjectId: true },
    });
    return rows.map((r) => r.subjectId);
  }
}
