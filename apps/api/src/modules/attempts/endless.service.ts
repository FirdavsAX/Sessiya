import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService, QUESTION_VALUE } from './attempts.service.js';

export interface EndlessStats {
  answered: number;
  correct: number;
  bestStreak: number;
}

export interface EndlessHistoryItem extends EndlessStats {
  id: string;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface EndlessOverview {
  /** The unfinished Endless to continue, if any (D59) */
  active: { id: string } | null;
  history: EndlessHistoryItem[];
}

/**
 * Endless (D41, D59, D99): the subject's published questions with their key;
 * the browser keeps the queue (a wrong answer goes back to its end, a correct
 * one is done) and sends every answer once at the end. No time limit; the
 * student stops it, or it ends when every question is answered correctly.
 * Only the final statistics are stored. No points (D83).
 */
@Injectable()
export class EndlessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  /** Continues the unfinished Endless of this subject, or starts a new one. */
  async start(userId: string, subjectId: string): Promise<{ id: string }> {
    await this.access.forMode(userId, subjectId, 'ENDLESS');
    return this.attempts.startOnce(
      { userId, subjectId, mode: 'ENDLESS' },
      () => this.findOpen(userId, subjectId),
      async () => {
        const pool = await this.prisma.question.findMany({ where: { subjectId, status: 'PUBLISHED' }, select: { id: true } });
        if (pool.length === 0) throw new BadRequestException('No questions');
        return {
          userId,
          subjectId,
          mode: 'ENDLESS',
          // Only counted: an Endless keeps no question rows (D99)
          questionIds: pool.map((q) => q.id),
          config: { totalPoints: Math.round(pool.length * QUESTION_VALUE * 100) / 100 },
        };
      },
    );
  }

  /** The unfinished Endless and the finished ones with their statistics, newest first. */
  async overview(userId: string, subjectId: string): Promise<EndlessOverview> {
    await this.access.forMode(userId, subjectId, 'ENDLESS');
    const rows = await this.prisma.testAttempt.findMany({
      where: { userId, subjectId, mode: 'ENDLESS', status: 'COMPLETED' },
      orderBy: { startedAt: 'desc' },
      take: 50,
      select: { id: true, startedAt: true, finishedAt: true, bestStreak: true, endlessAnswered: true, endlessCorrect: true },
    });
    // Runs before D99 have no stored statistics: count them from their question rows
    const legacy = rows.filter((r) => r.endlessAnswered === null).map((r) => r.id);
    const counts = legacy.length
      ? await this.prisma.attemptQuestion.groupBy({
          by: ['attemptId', 'isFullyCorrect'],
          where: { attemptId: { in: legacy }, isFullyCorrect: { not: null }, selectedOptionIds: { isEmpty: false } },
          _count: { _all: true },
        })
      : [];
    const stats = new Map<string, { answered: number; correct: number }>(
      rows.filter((r) => r.endlessAnswered !== null).map((r) => [r.id, { answered: r.endlessAnswered!, correct: r.endlessCorrect ?? 0 }]),
    );
    for (const c of counts) {
      const s = stats.get(c.attemptId) ?? { answered: 0, correct: 0 };
      s.answered += c._count._all;
      if (c.isFullyCorrect) s.correct += c._count._all;
      stats.set(c.attemptId, s);
    }
    return {
      active: await this.findOpen(userId, subjectId),
      history: rows.map((r) => ({
        id: r.id,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        answered: stats.get(r.id)?.answered ?? 0,
        correct: stats.get(r.id)?.correct ?? 0,
        bestStreak: r.bestStreak ?? 0,
      })),
    };
  }

  private findOpen(userId: string, subjectId: string): Promise<{ id: string } | null> {
    return this.prisma.testAttempt.findFirst({
      where: { userId, subjectId, mode: 'ENDLESS', status: 'IN_PROGRESS' },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
  }
}
