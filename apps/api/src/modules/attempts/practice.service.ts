import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { shuffle } from './answer-check.js';
import { AttemptsService } from './attempts.service.js';
import { examTotalFor } from '../academic/exam-rules.js';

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

/** Practice of a subject (D100): a summary, not a history. */
export interface PracticeSummaryView {
  /** Finished Practice and Shadow attempts */
  attempts: number;
  /** Their scores added up */
  totalScore: number;
  /** The latest finished Practice or Shadow; its result replaces the one before */
  last: {
    id: string;
    mode: 'PRACTICE' | 'SHADOW';
    finishedAt: Date | null;
    totalQuestions: number;
    score: number;
    maxScore: number;
    scorePercent: number;
    isSample: boolean;
    fullyCorrect: number;
    partial: number;
    wrong: number;
  } | null;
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
      config: { totalPoints: examTotalFor(ordered.length), instantFeedback: input.instantFeedback },
    });
  }

  /** Attempts, total score and the latest result of a subject (D100). */
  async summary(userId: string, subjectId: string): Promise<PracticeSummaryView> {
    const row = await this.prisma.practiceSummary.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      include: { lastAttempt: { include: { questions: { select: { score: true, isFullyCorrect: true } } } } },
    });
    if (!row) return { attempts: 0, totalScore: 0, last: null };
    const a = row.lastAttempt;
    const fullyCorrect = a.questions.filter((q) => q.isFullyCorrect).length;
    const partial = a.questions.filter((q) => !q.isFullyCorrect && Number(q.score ?? 0) > 0).length;
    return {
      attempts: row.attemptsCount,
      totalScore: Number(row.totalScore),
      last: {
        id: a.id,
        mode: a.mode === 'SHADOW' ? 'SHADOW' : 'PRACTICE',
        finishedAt: a.finishedAt,
        totalQuestions: a.totalQuestions,
        score: Number(a.score ?? 0),
        maxScore: Number(a.maxScore),
        scorePercent: Number(a.scorePercent ?? 0),
        isSample: a.isSample,
        fullyCorrect,
        partial,
        wrong: a.questions.length - fullyCorrect - partial,
      },
    };
  }
}
