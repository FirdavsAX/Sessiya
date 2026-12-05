import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AttemptsService, QUESTION_VALUE } from './attempts.service.js';

export const saveProgressSchema = z.object({ questionId: z.uuid() });
export type SaveProgress = z.infer<typeof saveProgressSchema>;

export interface AllQuestionsOverview {
  /** Published questions of the subject */
  questionCount: number;
  /** Permanent number of the last viewed question, null when never opened */
  lastPosition: number | null;
}

/**
 * All Questions (D39, D90): the subject's published questions in number order;
 * the last place is kept. There are no topics in the MVP (D90), so the mode
 * covers the whole subject.
 */
@Injectable()
export class AllQuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  async overview(userId: string, subjectId: string): Promise<AllQuestionsOverview> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const [questionCount, progress] = await Promise.all([
      this.prisma.question.count({ where: { subjectId, status: 'PUBLISHED' } }),
      this.prisma.allQuestionsProgress.findUnique({ where: { userId_subjectId: { userId, subjectId } } }),
    ]);
    return { questionCount, lastPosition: progress?.lastPosition ?? null };
  }

  /** Starts the attempt. The screen opens at `startIndex` (the saved place, else the first question). */
  async start(userId: string, subjectId: string): Promise<{ id: string }> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const questions = await this.prisma.question.findMany({
      where: { subjectId, status: 'PUBLISHED' },
      select: { id: true },
      orderBy: { position: 'asc' },
    });
    if (questions.length === 0) throw new BadRequestException('No questions');
    return this.attempts.start({
      userId,
      subjectId,
      mode: 'ALL_QUESTIONS',
      questionIds: questions.map((q) => q.id),
      config: { totalPoints: Math.round(questions.length * QUESTION_VALUE * 100) / 100, instantFeedback: true },
    });
  }

  /** Remembers the last viewed question of the subject. */
  async saveProgress(userId: string, subjectId: string, input: SaveProgress): Promise<void> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const q = await this.prisma.question.findFirst({
      where: { id: input.questionId, subjectId, status: { in: ['PUBLISHED', 'ARCHIVED'] } },
      select: { position: true },
    });
    if (!q) throw new NotFoundException('Question is not in this subject');
    await this.prisma.allQuestionsProgress.upsert({
      where: { userId_subjectId: { userId, subjectId } },
      create: { userId, subjectId, lastPosition: q.position },
      update: { lastPosition: q.position },
    });
  }
}
