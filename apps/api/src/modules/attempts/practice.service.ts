import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AttemptsService, QUESTION_VALUE, shuffle } from './attempts.service.js';

/** Most questions in one Practice (D98) */
export const MAX_PRACTICE_QUESTIONS = 200;

export const startPracticeSchema = z
  .object({
    /** How many questions; without it every question of the range (D98) */
    count: z.int().min(1).max(MAX_PRACTICE_QUESTIONS).optional(),
    /** Question numbers inside the subject; without it the whole subject (D98) */
    range: z.object({ from: z.int().min(1), to: z.int().min(1) }).optional(),
    /** Show the picked questions shuffled; by default in number order (D98) */
    random: z.boolean().default(false),
    /** "Show the right answer at once" (D22, D79) */
    instantFeedback: z.boolean().default(true),
  })
  .refine((v) => !v.range || v.range.from <= v.range.to, { message: 'Range must be from <= to', path: ['range'] });
export type StartPractice = z.infer<typeof startPracticeSchema>;

export interface PracticeHistoryItem {
  id: string;
  startedAt: Date;
  totalQuestions: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  isSample: boolean;
}

@Injectable()
export class PracticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  /**
   * Starts "Yangi mashq" (D98): the range (or the whole subject), then `count`
   * questions picked at random from it, or all of them when no count is given
   * and there are at most 200. Shown in number order unless `random`. Without
   * access only the free samples are used (D37). The student's unfinished
   * Practice of this subject is closed as ABANDONED, with no answers and no result.
   */
  async start(userId: string, subjectId: string, input: StartPractice): Promise<{ id: string }> {
    const kind = await this.access.forMode(userId, subjectId, 'PRACTICE');
    const sample = kind === 'SAMPLE';
    const pool = await this.prisma.question.findMany({
      where: {
        subjectId,
        status: 'PUBLISHED',
        ...(sample ? { isSample: true } : {}),
        ...(input.range ? { position: { gte: input.range.from, lte: input.range.to } } : {}),
      },
      select: { id: true, position: true },
      orderBy: { position: 'asc' },
    });
    if (pool.length === 0) throw new BadRequestException('No questions match');
    if (!input.count && pool.length > MAX_PRACTICE_QUESTIONS) {
      throw new BadRequestException(`Choose at most ${MAX_PRACTICE_QUESTIONS} questions`);
    }
    const picked = input.count && input.count < pool.length ? shuffle(pool).slice(0, input.count) : pool;
    const ordered = input.random ? shuffle(picked) : [...picked].sort((a, b) => a.position - b.position);

    await this.prisma.testAttempt.updateMany({
      where: { userId, subjectId, mode: 'PRACTICE', status: 'IN_PROGRESS' },
      data: { status: 'ABANDONED', finishedAt: new Date() },
    });
    return this.attempts.start({
      userId,
      subjectId,
      mode: 'PRACTICE',
      questionIds: ordered.map((q) => q.id),
      isSample: sample,
      config: { totalPoints: Math.round(ordered.length * QUESTION_VALUE * 100) / 100, instantFeedback: input.instantFeedback },
    });
  }

  /** The student's finished Practice attempts of a subject, newest first. */
  async history(userId: string, subjectId: string): Promise<PracticeHistoryItem[]> {
    const rows = await this.prisma.testAttempt.findMany({
      where: { userId, subjectId, mode: 'PRACTICE', status: 'COMPLETED' },
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({
      id: r.id,
      startedAt: r.startedAt,
      totalQuestions: r.totalQuestions,
      score: Number(r.score ?? 0),
      maxScore: Number(r.maxScore),
      scorePercent: Number(r.scorePercent ?? 0),
      isSample: r.isSample,
    }));
  }
}
