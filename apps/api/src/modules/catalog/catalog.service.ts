import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService, isOutsideSchool, OPEN_SUBJECT } from '../access/access.service.js';

/** One row of the catalog or of "my subjects" (Figma S·01, S·02). */
export interface SubjectCard {
  id: string;
  name: string;
  code: string | null;
  priceAmount: number;
  course: number;
  semester: number;
  questionCount: number;
  hasAccess: boolean;
  /** Free subject (price 0, D116): open to its own university or school, no code form */
  isFree: boolean;
  /** The subject belongs to a school (D111): then `programName` is its grade */
  isSchool: boolean;
  /** In the user's own university or school: only these can start a Duel (D117) */
  isOwn: boolean;
  /** Programme name; for a school subject the grade, e.g. "8-sinf" */
  programName: string;
}

/** The subject page (Figma S·03, S·04). Never carries questions or answers. */
export interface SubjectView extends SubjectCard {
  description: string | null;
  sampleCount: number;
  exam: { questionCount: number; timeLimitMinutes: number; passPercent: number };
}

const cardSelect = {
  id: true,
  name: true,
  code: true,
  priceAmount: true,
  programTerm: { select: { course: true, semester: true, program: { select: { name: true, universityId: true, university: { select: { kind: true } } } } } },
} satisfies Prisma.SubjectSelect;

type CardRow = Prisma.SubjectGetPayload<{ select: typeof cardSelect }>;

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * Published subjects of the student's university, by name. Course and
   * semester do not filter or order it: any subject may be bought (D34).
   */
  async catalog(userId: string): Promise<SubjectCard[]> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { universityId: true },
    });
    if (!profile) return [];
    const rows = await this.prisma.subject.findMany({
      // Listed while the subject, its programme and its term are all visible.
      where: {
        isPublished: true,
        ...OPEN_SUBJECT,
        programTerm: { isActive: true, program: { isActive: true, universityId: profile.universityId } },
      },
      select: cardSelect,
      orderBy: { name: 'asc' },
    });
    return this.cards(userId, rows);
  }

  /** Subjects the student can use now, published or not (unpublishing keeps access, D34). */
  async mine(userId: string): Promise<SubjectCard[]> {
    const ids = await this.access.subjectIds(userId);
    if (ids.length === 0) return [];
    const rows = await this.prisma.subject.findMany({
      where: { id: { in: ids } },
      select: cardSelect,
      orderBy: { name: 'asc' },
    });
    return this.cards(userId, rows, new Set(ids));
  }

  /** Visible when listed, or when the student has access to it. */
  async subject(userId: string, subjectId: string): Promise<SubjectView> {
    const row = await this.prisma.subject.findUnique({
      // An archived or deleted subject is gone for students, buyers included
      where: { id: subjectId, ...OPEN_SUBJECT },
      select: {
        ...cardSelect,
        description: true,
        isPublished: true,
        examQuestionCount: true,
        examTimeLimitMinutes: true,
        examPassPercent: true,
        programTerm: {
          select: {
            course: true,
            semester: true,
            isActive: true,
            program: { select: { isActive: true, name: true, universityId: true, university: { select: { kind: true } } } },
          },
        },
      },
    });
    const hasAccess = !!row && (await this.access.hasAccess(userId, subjectId));
    const isListed = !!row && row.isPublished && row.programTerm.isActive && row.programTerm.program.isActive;
    // A school subject is visible only inside its school, unless the user has access (D112)
    const outside = !!row && !hasAccess && (await isOutsideSchool(this.prisma, userId, subjectId));
    if (!row || (!isListed && !hasAccess) || outside) throw new NotFoundException('Subject not found');

    const published = { subjectId, status: 'PUBLISHED' } as const;
    const [questionCount, sampleCount] = await Promise.all([
      this.prisma.question.count({ where: published }),
      this.prisma.question.count({ where: { ...published, isSample: true } }),
    ]);

    return {
      ...toCard(row, questionCount, hasAccess, await this.ownInstitution(userId)),
      description: row.description,
      sampleCount,
      exam: {
        questionCount: row.examQuestionCount,
        timeLimitMinutes: row.examTimeLimitMinutes,
        passPercent: row.examPassPercent,
      },
    };
  }

  private async cards(userId: string, rows: CardRow[], accessIds?: Set<string>): Promise<SubjectCard[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [counts, open, own] = await Promise.all([
      this.prisma.question.groupBy({
        by: ['subjectId'],
        where: { subjectId: { in: ids }, status: 'PUBLISHED' },
        _count: { _all: true },
      }),
      accessIds ?? this.access.subjectIds(userId).then((list) => new Set(list)),
      this.ownInstitution(userId),
    ]);
    const perSubject = new Map(counts.map((c) => [c.subjectId, c._count._all]));
    return rows.map((r) => toCard(r, perSubject.get(r.id) ?? 0, open.has(r.id), own));
  }

  /** The university or school of the user's profile, if any. */
  private async ownInstitution(userId: string): Promise<string | null> {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId }, select: { universityId: true } });
    return profile?.universityId ?? null;
  }
}

function toCard(row: CardRow, questionCount: number, hasAccess: boolean, ownInstitution: string | null): SubjectCard {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    priceAmount: row.priceAmount,
    course: row.programTerm.course,
    semester: row.programTerm.semester,
    questionCount,
    hasAccess,
    isFree: row.priceAmount === 0,
    isSchool: row.programTerm.program.university.kind === 'SCHOOL',
    isOwn: row.programTerm.program.universityId === ownInstitution,
    programName: row.programTerm.program.name,
  };
}
