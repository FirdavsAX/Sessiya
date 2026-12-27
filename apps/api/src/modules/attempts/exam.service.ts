import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, QuestionType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { shuffle } from './answer-check.js';
import { AttemptsService, GRACE_SECONDS } from './attempts.service.js';

export interface ExamHistoryItem {
  id: string;
  startedAt: Date;
  status: 'COMPLETED' | 'EXPIRED';
  /** null when the time ran out and the student never came back (D80) */
  score: number | null;
  maxScore: number;
  scorePercent: number | null;
  passed: boolean | null;
}

export interface ExamOverview {
  /** The unfinished exam to continue, if any (D86) */
  active: { id: string; deadlineAt: Date } | null;
  /** Rules of the next exam; all values come from the backend */
  settings: { questionCount: number; timeLimitMinutes: number; totalPoints: number; passPercent: number; passScore: number };
  history: ExamHistoryItem[];
}

/** Picks `count` questions with at most `maxMultiple` multiple-choice ones, or null if the pool cannot fill it. */
export function pickExamQuestions<T extends { type: QuestionType }>(pool: T[], count: number, maxMultiple: number): T[] | null {
  const picked: T[] = [];
  let multiple = 0;
  for (const q of shuffle(pool)) {
    if (picked.length === count) break;
    if (q.type === 'MULTIPLE_CHOICE') {
      if (multiple >= maxMultiple) continue;
      multiple++;
    }
    picked.push(q);
  }
  return picked.length === count ? shuffle(picked) : null;
}

/** Exam Simulation (docs/05 §4, D21, D26, D80, D85). Scores come from AttemptsService.finish. */
@Injectable()
export class ExamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly attempts: AttemptsService,
  ) {}

  /** Continues the unfinished exam, or starts a new one only when none is open (D86). */
  async start(userId: string, subjectId: string): Promise<{ id: string }> {
    await this.access.forMode(userId, subjectId, 'EXAM_SIMULATION');
    return this.attempts.startOnce(
      { userId, subjectId, mode: 'EXAM_SIMULATION' },
      (tx) => this.findOpen(userId, subjectId, tx),
      async (tx) => {
        const subject = await tx.subject.findUnique({
          where: { id: subjectId },
          select: { examQuestionCount: true, examTimeLimitMinutes: true, examTotalPoints: true, examPassPercent: true, examMaxMultipleChoice: true },
        });
        if (!subject) throw new NotFoundException('Subject not found');
        const pool = await tx.question.findMany({
          where: { subjectId, status: 'PUBLISHED' },
          select: { id: true, type: true },
        });
        const maxMultiple = Math.min(subject.examMaxMultipleChoice, Math.floor(subject.examQuestionCount / 2));
        const picked = pickExamQuestions(pool, subject.examQuestionCount, maxMultiple);
        if (!picked) throw new BadRequestException('Imtihon hozircha mavjud emas');
        return {
          userId,
          subjectId,
          mode: 'EXAM_SIMULATION',
          questionIds: picked.map((q) => q.id),
          config: {
            totalPoints: Number(subject.examTotalPoints),
            passPercent: subject.examPassPercent,
            timeLimitMinutes: subject.examTimeLimitMinutes,
          },
        };
      },
    );
  }

  /** Active exam, next exam's rules and finished exams, newest first. */
  async overview(userId: string, subjectId: string): Promise<ExamOverview> {
    await this.access.forMode(userId, subjectId, 'EXAM_SIMULATION');
    const subject = await this.prisma.subject.findUnique({
      where: { id: subjectId },
      select: { examQuestionCount: true, examTimeLimitMinutes: true, examTotalPoints: true, examPassPercent: true },
    });
    if (!subject) throw new NotFoundException('Subject not found');
    const open = await this.findOpen(userId, subjectId);
    const rows = await this.prisma.testAttempt.findMany({
      where: { userId, subjectId, mode: 'EXAM_SIMULATION', status: { in: ['COMPLETED', 'EXPIRED'] } },
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
    const total = Number(subject.examTotalPoints);
    return {
      active: open?.deadlineAt ? { id: open.id, deadlineAt: open.deadlineAt } : null,
      settings: {
        questionCount: subject.examQuestionCount,
        timeLimitMinutes: subject.examTimeLimitMinutes,
        totalPoints: total,
        passPercent: subject.examPassPercent,
        passScore: Math.round(total * subject.examPassPercent) / 100,
      },
      history: rows.map((r) => ({
        id: r.id,
        startedAt: r.startedAt,
        status: r.status as 'COMPLETED' | 'EXPIRED',
        score: r.score === null ? null : Number(r.score),
        maxScore: Number(r.maxScore),
        scorePercent: r.scorePercent === null ? null : Number(r.scorePercent),
        passed: r.passed,
      })),
    };
  }

  /**
   * The student's unfinished exam. One whose time ran out (plus grace) while the
   * student was away is closed as EXPIRED, with no score (D80), and is not open.
   */
  private async findOpen(
    userId: string,
    subjectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ id: string; deadlineAt: Date | null } | null> {
    const open = await db.testAttempt.findFirst({
      where: { userId, subjectId, mode: 'EXAM_SIMULATION', status: 'IN_PROGRESS' },
      orderBy: { startedAt: 'desc' },
      select: { id: true, deadlineAt: true },
    });
    if (!open) return null;
    if (open.deadlineAt && Date.now() > open.deadlineAt.getTime() + GRACE_SECONDS * 1000) {
      await db.testAttempt.updateMany({
        where: { id: open.id, status: 'IN_PROGRESS' },
        data: { status: 'EXPIRED', finishedAt: new Date() },
      });
      return this.findOpen(userId, subjectId, db);
    }
    return open;
  }
}
