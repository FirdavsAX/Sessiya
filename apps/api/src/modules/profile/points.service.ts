import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface SubjectPoints {
  subjectId: string;
  name: string;
  code: string | null;
  points: number;
  passedExams: number;
}

export interface PointsView {
  total: number;
  subjects: SubjectPoints[];
}

/**
 * Competitive points (D54, D83): the sum of `test_attempts.points_awarded`.
 * Only a passed exam writes a non-zero value, so a plain SUM is enough.
 * Subjects the student has no passed exam in are left out.
 */
@Injectable()
export class PointsService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string): Promise<PointsView> {
    const groups = await this.prisma.testAttempt.groupBy({
      by: ['subjectId'],
      where: { userId, mode: 'EXAM_SIMULATION', status: 'COMPLETED', passed: true },
      _sum: { pointsAwarded: true },
      _count: { _all: true },
    });
    if (groups.length === 0) return { total: 0, subjects: [] };

    const subjects = await this.prisma.subject.findMany({
      where: { id: { in: groups.map((g) => g.subjectId) } },
      select: { id: true, name: true, code: true },
    });
    const byId = new Map(subjects.map((s) => [s.id, s]));
    const rows = groups
      .map((g): SubjectPoints => ({
        subjectId: g.subjectId,
        name: byId.get(g.subjectId)?.name ?? '',
        code: byId.get(g.subjectId)?.code ?? null,
        points: Number(g._sum.pointsAwarded ?? 0),
        passedExams: g._count._all,
      }))
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    // Sum in hundredths: points keep two decimals, so this avoids float drift
    const total = rows.reduce((sum, r) => sum + Math.round(r.points * 100), 0) / 100;
    return { total, subjects: rows };
  }
}
