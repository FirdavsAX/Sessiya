import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export const rankingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type RankingQuery = z.infer<typeof rankingQuerySchema>;

export interface RankingRow {
  position: number;
  name: string;
  photo: string | null;
  score: number;
  scorePercent: number;
}

export interface RankingView {
  items: RankingRow[];
  total: number;
  page: number;
  limit: number;
  /** The caller's own row, even if far down the list; null without a graded attempt */
  me: RankingRow | null;
}

export type Place = RankingRow & { userId: string };

/**
 * The places of one assessment (D139): its graded participants only, passed or
 * not, best score first; on equal scores the one who spent less time. Every
 * place is one person's (the user id decides a full tie). Users who are
 * blocked or deleted are left out. Nothing outside the assessment counts.
 */
export async function assessmentPlaces(db: Tx, assessmentId: string): Promise<Place[]> {
  const rows = await db.assessmentResult.findMany({
    where: { assessmentId, user: { status: 'ACTIVE' } },
    select: {
      userId: true,
      score: true,
      scorePercent: true,
      user: { select: { displayName: true, avatarUrl: true } },
      attempt: { select: { startedAt: true, finishedAt: true } },
    },
  });
  return rows
    .map((r) => ({
      userId: r.userId,
      name: r.user.displayName,
      photo: r.user.avatarUrl,
      score: Number(r.score),
      scorePercent: Number(r.scorePercent),
      spentMs: (r.attempt.finishedAt ?? r.attempt.startedAt).getTime() - r.attempt.startedAt.getTime(),
    }))
    .sort((x, y) => y.score - x.score || x.spentMs - y.spentMs || (x.userId < y.userId ? -1 : 1))
    .map(({ spentMs: _spent, ...r }, i) => ({ position: i + 1, ...r }));
}

/** One page of the places, without user ids, and the caller's own row. */
export function rankingPage(places: Place[], userId: string, { page, limit }: RankingQuery): RankingView {
  const row = ({ userId: _id, ...r }: Place): RankingRow => r;
  const me = places.find((p) => p.userId === userId);
  return {
    items: places.slice((page - 1) * limit, page * limit).map(row),
    total: places.length,
    page,
    limit,
    me: me ? row(me) : null,
  };
}
