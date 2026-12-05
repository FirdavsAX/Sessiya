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
 * Competitive points (D54, D83, D93): passed exams (`test_attempts.points_awarded`)
 * plus Duels won (`duels.winner_points`). Subjects with no points are left out.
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
    const duels = await this.prisma.duel.groupBy({
      by: ['subjectId'],
      where: { winnerId: userId, status: 'COMPLETED', winnerPoints: { gt: 0 } },
      _sum: { winnerPoints: true },
    });
    const duelPoints = new Map(duels.map((d) => [d.subjectId, Math.round(Number(d._sum.winnerPoints ?? 0) * 100)]));
    const subjectIds = [...new Set([...groups.map((g) => g.subjectId), ...duelPoints.keys()])];
    if (subjectIds.length === 0) return { total: 0, subjects: [] };

    const subjects = await this.prisma.subject.findMany({
      where: { id: { in: subjectIds } },
      select: { id: true, name: true, code: true },
    });
    const byId = new Map(subjects.map((s) => [s.id, s]));
    const exams = new Map(groups.map((g) => [g.subjectId, g]));
    const rows = subjectIds
      .map((id): SubjectPoints => {
        const g = exams.get(id);
        const hundredths = Math.round(Number(g?._sum.pointsAwarded ?? 0) * 100) + (duelPoints.get(id) ?? 0);
        return {
          subjectId: id,
          name: byId.get(id)?.name ?? '',
          code: byId.get(id)?.code ?? null,
          points: hundredths / 100,
          passedExams: g?._count._all ?? 0,
        };
      })
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    // Sum in hundredths: points keep two decimals, so this avoids float drift
    const total = rows.reduce((sum, r) => sum + Math.round(r.points * 100), 0) / 100;
    return { total, subjects: rows };
  }
}
