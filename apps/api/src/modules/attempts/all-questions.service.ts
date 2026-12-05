import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AttemptsService, QUESTION_VALUE } from './attempts.service.js';

export const startAllQuestionsSchema = z.object({ topicId: z.uuid() });
export const saveProgressSchema = z.object({ topicId: z.uuid(), questionId: z.uuid() });
export type StartAllQuestions = z.infer<typeof startAllQuestionsSchema>;
export type SaveProgress = z.infer<typeof saveProgressSchema>;

export interface AllQuestionsTopic {
  id: string;
  name: string;
  questionCount: number;
  /** Permanent number of the last viewed question, null when never opened */
  lastPosition: number | null;
}

/** All Questions (D39): a topic's published questions in number order, the last place is kept. */
@Injectable()
export class AllQuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  /** Topics with at least one published question, in topic order. */
  async topics(userId: string, subjectId: string): Promise<AllQuestionsTopic[]> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const [topics, progress] = await Promise.all([
      this.prisma.topic.findMany({
        where: { subjectId, questions: { some: { status: 'PUBLISHED' } } },
        orderBy: { position: 'asc' },
        select: { id: true, name: true, _count: { select: { questions: { where: { status: 'PUBLISHED' } } } } },
      }),
      this.prisma.allQuestionsProgress.findMany({ where: { userId, subjectId } }),
    ]);
    const last = new Map(progress.map((p) => [p.topicId, p.lastPosition]));
    return topics.map((t) => ({ id: t.id, name: t.name, questionCount: t._count.questions, lastPosition: last.get(t.id) ?? null }));
  }

  /** Starts the topic's attempt. The screen opens at `startIndex` (the saved place, else the first question). */
  async start(userId: string, subjectId: string, input: StartAllQuestions): Promise<{ id: string }> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const questions = await this.prisma.question.findMany({
      where: { subjectId, topicId: input.topicId, status: 'PUBLISHED' },
      select: { id: true },
      orderBy: { position: 'asc' },
    });
    if (questions.length === 0) throw new BadRequestException('No questions in this topic');
    return this.attempts.start({
      userId,
      subjectId,
      mode: 'ALL_QUESTIONS',
      questionIds: questions.map((q) => q.id),
      config: { totalPoints: Math.round(questions.length * QUESTION_VALUE * 100) / 100, instantFeedback: true, topicId: input.topicId },
    });
  }

  /** Remembers the last viewed question of the topic. */
  async saveProgress(userId: string, subjectId: string, input: SaveProgress): Promise<void> {
    await this.access.forMode(userId, subjectId, 'ALL_QUESTIONS');
    const q = await this.prisma.question.findFirst({
      where: { id: input.questionId, subjectId, topicId: input.topicId, status: { in: ['PUBLISHED', 'ARCHIVED'] } },
      select: { position: true },
    });
    if (!q) throw new NotFoundException('Question is not in this topic');
    await this.prisma.allQuestionsProgress.upsert({
      where: { userId_subjectId_topicId: { userId, subjectId, topicId: input.topicId } },
      create: { userId, subjectId, topicId: input.topicId, lastPosition: q.position },
      update: { lastPosition: q.position },
    });
  }
}
