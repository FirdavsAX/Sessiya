import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AttemptsService, QUESTION_VALUE, shuffle } from './attempts.service.js';

/** Largest number range a student can ask for (D70) */
const MAX_RANGE = 100;

export const startPracticeSchema = z
  .object({
    /** 10 / 20 / 30 questions; default 25 (D70) */
    count: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
    topicIds: z.array(z.uuid()).max(100).optional(),
    /** Question numbers inside the subject (D70) */
    range: z.object({ from: z.int().min(1), to: z.int().min(1) }).optional(),
    /** With a range: shuffle it. Without one the pick is always random */
    random: z.boolean().default(false),
    /** "Show the right answer at once" (D22, D79) */
    instantFeedback: z.boolean().default(true),
  })
  .refine((v) => !v.range || (v.range.from <= v.range.to && v.range.to - v.range.from < MAX_RANGE), {
    message: `Range must be from <= to and at most ${MAX_RANGE} questions`,
    path: ['range'],
  });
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

  /** Starts "Yangi mashq". Without access only the free samples are used (D37). */
  async start(userId: string, subjectId: string, input: StartPractice): Promise<{ id: string }> {
    const kind = await this.access.forMode(userId, subjectId, 'PRACTICE');
    const sample = kind === 'SAMPLE';
    const pool = await this.prisma.question.findMany({
      where: {
        subjectId,
        status: 'PUBLISHED',
        ...(sample ? { isSample: true } : {}),
        ...(input.topicIds?.length ? { topicId: { in: input.topicIds } } : {}),
        ...(input.range ? { position: { gte: input.range.from, lte: input.range.to } } : {}),
      },
      select: { id: true, position: true },
      orderBy: { position: 'asc' },
    });
    if (pool.length === 0) throw new BadRequestException('No questions match');

    let picked: { id: string }[];
    if (input.range) picked = input.random ? shuffle(pool) : pool;
    else picked = shuffle(pool).slice(0, sample ? pool.length : (input.count ?? 25));

    return this.attempts.start({
      userId,
      subjectId,
      mode: 'PRACTICE',
      questionIds: picked.map((q) => q.id),
      isSample: sample,
      config: { totalPoints: Math.round(picked.length * QUESTION_VALUE * 100) / 100, instantFeedback: input.instantFeedback },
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
