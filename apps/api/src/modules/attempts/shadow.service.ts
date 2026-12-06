import { BadRequestException, Injectable } from '@nestjs/common';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AttemptsService, SHADOW_USABLE } from './attempts.service.js';
import { questionValue } from './scoring.js';

export interface ShadowOverview {
  /** The latest finished Practice or Shadow of the subject: the only possible source (D84, D100). null when there is none or access is closed */
  source: { id: string; startedAt: Date; totalQuestions: number; score: number; maxScore: number; scorePercent: number; isSample: boolean } | null;
  /** Unfinished Shadow of that source, if any */
  inProgressId: string | null;
}

/**
 * Practice → "Qayta ishlash": the questions of the subject's one Practice result
 * again, answered from scratch, without instant feedback (D84, D100). Its result
 * replaces that Practice result.
 */
@Injectable()
export class ShadowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  /**
   * The latest finished Practice or Shadow the student may repeat now (D100).
   * A Shadow has the questions, order and options of the Practice it came from,
   * so repeating it repeats that Practice. A subject without access allows only
   * the sample attempt (D37).
   */
  private async source(userId: string, subjectId: string) {
    const kind = await this.access.forMode(userId, subjectId, 'PRACTICE');
    const summary = await this.prisma.practiceSummary.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      include: { lastAttempt: true },
    });
    const latest = summary?.lastAttempt;
    if (!latest || latest.status !== 'COMPLETED' || (kind === 'SAMPLE' && !latest.isSample)) return null;
    return latest;
  }

  async overview(userId: string, subjectId: string): Promise<ShadowOverview> {
    const source = await this.source(userId, subjectId);
    if (!source) return { source: null, inProgressId: null };
    const open = await this.prisma.testAttempt.findFirst({
      where: { userId, subjectId, mode: 'SHADOW', sourceAttemptId: source.id, status: 'IN_PROGRESS' },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
    return {
      source: {
        id: source.id,
        startedAt: source.startedAt,
        totalQuestions: source.totalQuestions,
        score: Number(source.score ?? 0),
        maxScore: Number(source.maxScore),
        scorePercent: Number(source.scorePercent ?? 0),
        isSample: source.isSample,
      },
      inProgressId: open?.id ?? null,
    };
  }

  /** Starts a Shadow of the latest result, or continues the unfinished one. The old result stays until the new one is finished (D49). */
  async start(userId: string, subjectId: string): Promise<{ id: string }> {
    const source = await this.source(userId, subjectId);
    if (!source) throw new BadRequestException('No finished Practice to repeat');
    return this.attempts.startOnce(
      { userId, subjectId, mode: 'SHADOW' },
      () =>
        this.prisma.testAttempt.findFirst({
          where: { userId, subjectId, mode: 'SHADOW', sourceAttemptId: source.id, status: 'IN_PROGRESS' },
          select: { id: true },
        }),
      async () => {
        const all = await this.prisma.attemptQuestion.findMany({
          where: { attemptId: source.id },
          orderBy: { position: 'asc' },
          select: { questionId: true, optionOrder: true },
        });
        // Questions an admin archived or deleted since are left out; each kept one is worth as much as before
        const usable = await this.prisma.question.findMany({
          where: { id: { in: all.map((r) => r.questionId) }, ...SHADOW_USABLE },
          select: { id: true },
        });
        const keep = new Set(usable.map((q) => q.id));
        const rows = all.filter((r) => keep.has(r.questionId));
        if (rows.length === 0) throw new BadRequestException('No questions of that result are available any more');
        const totalPoints =
          rows.length === all.length
            ? Number(source.maxScore)
            : Math.round(questionValue(Number(source.maxScore), all.length) * rows.length * 100) / 100;
        return {
          userId,
          subjectId,
          mode: 'SHADOW',
          questionIds: rows.map((r) => r.questionId),
          optionOrders: new Map(rows.map((r) => [r.questionId, r.optionOrder])),
          sourceAttemptId: source.id,
          isSample: source.isSample,
          // No instant feedback; the result it repeats is copied for the comparison, as that attempt is deleted at finish (D100)
          config: {
            totalPoints,
            previous: {
              id: source.id,
              startedAt: source.startedAt.toISOString(),
              score: Number(source.score ?? 0),
              maxScore: Number(source.maxScore),
              scorePercent: Number(source.scorePercent ?? 0),
            },
          },
        };
      },
    );
  }
}
