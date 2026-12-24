import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { tashkentDayStart } from '../profile/points-limits.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AttemptsService } from './attempts.service.js';
import { examTotalFor } from '../academic/exam-rules.js';

/** New Endless runs of one subject a student may start per Tashkent day (D116). */
export const ENDLESS_STARTS_PER_DAY = 5;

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
        // D116: at most ENDLESS_STARTS_PER_DAY new runs of a subject a Tashkent day; continuing one is always allowed
        const today = await this.prisma.testAttempt.count({
          where: { userId, subjectId, mode: 'ENDLESS', startedAt: { gte: tashkentDayStart(new Date()) } },
        });
        if (today >= ENDLESS_STARTS_PER_DAY) {
          throw new HttpException({ message: 'Endless start limit for today', limit: ENDLESS_STARTS_PER_DAY }, HttpStatus.TOO_MANY_REQUESTS);
        }
        const pool = await this.prisma.question.findMany({ where: { subjectId, status: 'PUBLISHED' }, select: { id: true } });
        if (pool.length === 0) throw new BadRequestException('No questions');
        return {
          userId,
          subjectId,
          mode: 'ENDLESS',
          // Only counted here: questions are served in batches later (D116)
          questionIds: pool.map((q) => q.id),
          config: { totalPoints: examTotalFor(pool.length) },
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
    return {
      active: await this.findOpen(userId, subjectId),
      history: rows.map((r) => ({
        id: r.id,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        answered: r.endlessAnswered ?? 0,
        correct: r.endlessCorrect ?? 0,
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
