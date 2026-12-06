import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service.js';

export const rankingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type RankingQuery = z.infer<typeof rankingQuerySchema>;

export interface RankingRow {
  position: number;
  name: string;
  photo: string | null;
  points: number;
}

export interface RankingView {
  items: RankingRow[];
  total: number;
  page: number;
  limit: number;
  /** The caller's own row; null while they have no points. Shown even if far down the list. */
  me: RankingRow | null;
}

interface RawRow {
  position: bigint;
  user_id: string;
  name: string;
  photo: string | null;
  points: string;
}

/**
 * University ranking (D91): points of passed exams plus Duels won (D93) per
 * ACTIVE student over the caller's own profile university. Only students with points > 0 are listed.
 * Order: points desc, then who reached their score first (finish time of their
 * last points-awarding attempt), then user id, so positions are unique and stable.
 */
@Injectable()
export class RankingService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string, { page, limit }: RankingQuery): Promise<RankingView> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { universityId: true },
    });
    if (!profile) return { items: [], total: 0, page, limit, me: null };

    const ranked = (extra: string) => `
      WITH earned AS (
        SELECT a.user_id, a.points_awarded AS points, a.finished_at
        FROM test_attempts a
        WHERE a.mode = 'EXAM_SIMULATION' AND a.status = 'COMPLETED' AND a.points_awarded > 0
        UNION ALL
        SELECT d.winner_id, d.winner_points, d.finished_at
        FROM duels d
        WHERE d.status = 'COMPLETED' AND d.winner_points > 0
      ), totals AS (
        SELECT e.user_id, SUM(e.points) AS points, MAX(e.finished_at) AS reached_at
        FROM earned e
        JOIN student_profiles p ON p.user_id = e.user_id
        JOIN users u ON u.id = e.user_id
        WHERE p.university_id = $1::uuid AND u.status = 'ACTIVE'
        GROUP BY e.user_id
      ), ranked AS (
        SELECT ROW_NUMBER() OVER (ORDER BY t.points DESC, t.reached_at ASC, t.user_id ASC) AS position,
               t.user_id, u.display_name AS name, u.avatar_url AS photo, t.points::text AS points
        FROM totals t JOIN users u ON u.id = t.user_id
      )
      SELECT * FROM ranked ${extra}`;

    const offset = (page - 1) * limit;
    const [rows, mine, count] = await Promise.all([
      this.prisma.$queryRawUnsafe<RawRow[]>(
        ranked('WHERE position > $2 AND position <= $2 + $3 ORDER BY position'),
        profile.universityId, offset, limit,
      ),
      this.prisma.$queryRawUnsafe<RawRow[]>(ranked('WHERE user_id = $2::uuid'), profile.universityId, userId),
      this.prisma.$queryRawUnsafe<{ n: bigint }[]>(ranked('').replace('SELECT * FROM ranked', 'SELECT COUNT(*) AS n FROM ranked'), profile.universityId),
    ]);
    const toRow = (r: RawRow): RankingRow => ({
      position: Number(r.position),
      name: r.name,
      photo: r.photo,
      points: Number(r.points),
    });
    return {
      items: rows.map(toRow),
      total: Number(count[0]?.n ?? 0),
      page,
      limit,
      me: mine[0] ? toRow(mine[0]) : null,
    };
  }
}
