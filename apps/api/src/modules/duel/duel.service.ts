import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { DuelCancelReason, DuelResult, DuelStatus, Prisma, QuestionType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService, OPEN_SUBJECT } from '../access/access.service.js';
import { shuffle } from '../attempts/attempts.service.js';
import {
  DUEL_QUESTION_COUNT,
  INVITE_TTL_MS,
  QUESTION_TIME_MS,
  READY_TTL_MS,
  REVEAL_MS,
  decideDuel,
  isExactlyCorrect,
  selectionError,
  tally,
  winnerPoints,
} from './duel-rules.js';
import { DUEL_POINTS_PER_PAIR_PER_DAY, tashkentDayStart } from '../profile/points-limits.js';

type Tx = Prisma.TransactionClient;

export const createDuelSchema = z.object({ subjectId: z.uuid() });
export type CreateDuel = z.infer<typeof createDuelSchema>;
export const answerSchema = z.object({
  position: z.int().min(1).max(DUEL_QUESTION_COUNT),
  optionIds: z.array(z.uuid()).min(1).max(20),
});
export type DuelAnswerInput = z.infer<typeof answerSchema>;
/** The exit is final only with an explicit confirmation from the dialog. */
export const exitSchema = z.object({ confirm: z.literal(true) });
export type DuelExit = z.infer<typeof exitSchema>;

export type PlayerRole = 'PLAYER_ONE' | 'PLAYER_TWO';

/** Why a state was sent; the state itself is always complete, so a repeated event is harmless. */
export type DuelChange =
  | 'created'
  | 'opponent-joined'
  | 'ready-updated'
  | 'started'
  | 'answer-accepted'
  | 'revealed'
  | 'next-question'
  | 'completed'
  | 'cancelled';

export interface DuelInvitation {
  duelId: string;
  subject: { id: string; name: string };
  creator: { displayName: string; avatarUrl: string | null };
  inviteExpiresAt: Date;
  /** false when expired, taken or no longer waiting */
  open: boolean;
}

export interface DuelPlayerView {
  role: PlayerRole;
  displayName: string;
  avatarUrl: string | null;
  ready: boolean;
  /** Competitive points (passed exams + Duels won), as in the ranking. */
  points: number;
}

export interface DuelAnswerView {
  optionIds: string[];
  isCorrect: boolean;
  responseMs: number;
}

export interface DuelQuestionView {
  position: number;
  type: QuestionType;
  text: string;
  /** In the Duel's fixed order, the same for both players. */
  options: { id: string; text: string }[];
  /**
   * How many options the answer must have: the number of correct options (1
   * for a single-choice question). The same for both players; never which ones.
   */
  correctCount: number;
}

export interface DuelRevealView extends DuelQuestionView {
  correctOptionIds: string[];
  explanation: string | null;
  /** null: no answer before the deadline (counts as incorrect) */
  you: DuelAnswerView | null;
  opponent: DuelAnswerView | null;
}

export interface DuelView {
  id: string;
  status: DuelStatus;
  subject: { id: string; name: string };
  you: PlayerRole;
  players: DuelPlayerView[];
  questionCount: number;
  /** Only for the creator while the invitation is open. */
  inviteCode: string | null;
  inviteExpiresAt: Date;
  readyDeadlineAt: Date | null;
  /** The question being played, with the server deadline; never its correct options. */
  current:
    | (DuelQuestionView & {
        startedAt: Date;
        deadlineAt: Date;
        yourAnswer: string[] | null;
        /** Only that the opponent has answered; never what, or whether it is correct. */
        opponentAnswered: boolean;
      })
    | null;
  /** Finished questions, in order: both answers and the correct options. */
  revealed: DuelRevealView[];
  /**
   * The reveal stage: the current question's result (the last item of
   * `revealed`) is shown to both players until `nextAt`, when the server starts
   * the next question (or finishes the Duel after the last one).
   */
  revealing: { position: number; nextAt: Date } | null;
  result: DuelResult | null;
  /** From the viewer's side, once COMPLETED. */
  outcome: 'WON' | 'LOST' | 'DRAW' | null;
  /** The player who left with a confirmed exit. */
  exitedBy: PlayerRole | null;
  cancelReason: DuelCancelReason | null;
  score: { you: { correct: number; correctMs: number }; opponent: { correct: number; correctMs: number } } | null;
  /** Competitive points the viewer got from this Duel (winner only), once COMPLETED. */
  pointsAwarded: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Lets the client correct its clock before counting down to `deadlineAt`. */
  serverTime: Date;
}

export interface DuelHistoryItem {
  id: string;
  subject: { id: string; name: string };
  status: 'COMPLETED' | 'CANCELLED';
  outcome: 'WON' | 'LOST' | 'DRAW' | null;
  technicalDefeat: boolean;
  opponent: { displayName: string; avatarUrl: string | null } | null;
  yourCorrect: number | null;
  opponentCorrect: number | null;
  pointsAwarded: number;
  finishedAt: Date | null;
}

/** Called once per committed transaction with everything that changed in it. */
type ChangeListener = (duelId: string, changes: DuelChange[]) => void;

const OPEN_STATUSES: DuelStatus[] = ['WAITING_FOR_OPPONENT', 'READY', 'IN_PROGRESS'];

const viewInclude = {
  subject: { select: { id: true, name: true } },
  creator: { select: { displayName: true, avatarUrl: true } },
  opponent: { select: { displayName: true, avatarUrl: true } },
  questions: {
    orderBy: { position: 'asc' },
    include: { question: { select: { type: true, text: true, explanation: true, options: { select: { id: true, text: true, isCorrect: true } } } } },
  },
  answers: true,
} satisfies Prisma.DuelInclude;

type LoadedDuel = Prisma.DuelGetPayload<{ include: typeof viewInclude }>;

/**
 * Duel: invitation, readiness, a fixed sequence of 25 questions with a 30-second
 * server deadline each, answers, reveal and result (#63, docs/10).
 *
 * Every state change runs in a transaction that first locks the Duel row, so
 * parallel joins, answers, timers and exits are applied one after another and
 * each transition happens once. Deadlines are stored as absolute times; the
 * timer (DuelTimers) only calls `tick`, and every read and action ticks too,
 * so a lost in-memory timer can delay a transition but never lose it.
 */
@Injectable()
export class DuelService {
  private readonly listeners: ChangeListener[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** The gateway and the timers subscribe; called after the transaction commits. */
  onChange(listener: ChangeListener): void {
    this.listeners.push(listener);
  }

  private emit(duelId: string, changes: DuelChange[]): void {
    if (!changes.length) return;
    for (const l of this.listeners) l(duelId, changes);
  }

  // ───────────────────────────── Invitation ─────────────────────────────

  /**
   * Subjects the student may open a Duel on (the arena's list): opened for them,
   * listed, and of their own university. Public subjects can join `duelSubjectWhere` later.
   */
  async subjects(userId: string): Promise<{ id: string; name: string }[]> {
    const where = await this.duelSubjectWhere(userId);
    if (!where) return [];
    return this.prisma.subject.findMany({ where, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async create(userId: string, subjectId: string, now = new Date()): Promise<{ id: string; inviteCode: string; inviteExpiresAt: Date }> {
    await this.assertCanPlay(userId, subjectId);
    const where = await this.duelSubjectWhere(userId);
    if (!where || !(await this.prisma.subject.count({ where: { AND: [where, { id: subjectId }] } }))) {
      throw new ForbiddenException('Duel faqat o‘z universitetingiz yoki maktabingizdagi olingan fandan ochiladi');
    }
    const published = await this.prisma.question.count({ where: { subjectId, status: 'PUBLISHED' } });
    if (published < DUEL_QUESTION_COUNT) throw new BadRequestException('Duel uchun fanda kamida 25 ta savol kerak');
    const duel = await this.prisma.duel.create({
      data: {
        subjectId,
        creatorId: userId,
        inviteCode: randomBytes(16).toString('base64url'),
        inviteExpiresAt: new Date(now.getTime() + INVITE_TTL_MS),
        createdAt: now,
      },
      select: { id: true, inviteCode: true, inviteExpiresAt: true },
    });
    this.emit(duel.id, ['created']);
    return duel;
  }

  /** What the invitation link shows before joining. */
  async invitation(code: string, now = new Date()): Promise<DuelInvitation> {
    const duel = await this.prisma.duel.findUnique({
      where: { inviteCode: code },
      include: { subject: { select: { id: true, name: true } }, creator: { select: { displayName: true, avatarUrl: true } } },
    });
    if (!duel) throw new NotFoundException('Taklif topilmadi');
    return {
      duelId: duel.id,
      subject: duel.subject,
      creator: duel.creator,
      inviteExpiresAt: duel.inviteExpiresAt,
      open: duel.status === 'WAITING_FOR_OPPONENT' && !duel.opponentId && duel.inviteExpiresAt > now,
    };
  }

  /**
   * Claims the invitation for the second player. The row lock makes the claim
   * atomic: of two parallel joins exactly one wins. Any university may join.
   */
  async join(userId: string, code: string, now = new Date()): Promise<DuelView> {
    const found = await this.prisma.duel.findUnique({ where: { inviteCode: code }, select: { id: true } });
    if (!found) throw new NotFoundException('Taklif topilmadi');
    const duelId = found.id;

    const outcome = await this.prisma.$transaction(async (tx) => {
      const duel = await this.lock(tx, duelId);
      const changes = await this.advanceOverdue(tx, duel, now);
      if (changes.length) {
        const expired = duel.status === 'WAITING_FOR_OPPONENT';
        return { changes, error: expired ? new GoneException('Taklif muddati tugagan') : new ConflictException('Bu taklifdan allaqachon foydalanilgan') };
      }
      if (duel.creatorId === userId) return { changes, error: new BadRequestException('O‘z taklifingizga qo‘shila olmaysiz') };
      if (duel.opponentId === userId) return { changes, error: new ConflictException('Siz bu duelga allaqachon qo‘shilgansiz') };
      if (duel.status !== 'WAITING_FOR_OPPONENT' || duel.opponentId) {
        return { changes, error: new ConflictException('Bu taklifdan allaqachon foydalanilgan') };
      }
      await this.assertCanPlay(userId, duel.subjectId, tx);
      if (!(await this.access.hasAccess(duel.creatorId, duel.subjectId, tx))) {
        return { changes, error: new ConflictException('Duel yaratgan talabada bu fan endi ochiq emas') };
      }
      await tx.duel.update({
        where: { id: duelId },
        data: { opponentId: userId, status: 'READY', joinedAt: now, readyDeadlineAt: new Date(now.getTime() + READY_TTL_MS) },
      });
      return { changes: ['opponent-joined' as DuelChange], error: null };
    });
    this.emit(duelId, outcome.changes);
    if (outcome.error) throw outcome.error;
    return this.view(userId, duelId, now);
  }

  // ───────────────────────────── Match ─────────────────────────────

  /** The player is ready; when both are, the questions are fixed and question 1 starts. */
  async ready(userId: string, duelId: string, now = new Date()): Promise<DuelView> {
    await this.act(duelId, now, async (tx, duel) => {
      const role = this.roleOf(duel, userId);
      if (duel.status !== 'READY') throw new ConflictException('Duel tayyorlik bosqichida emas');
      const field = role === 'PLAYER_ONE' ? 'creatorReadyAt' : 'opponentReadyAt';
      if (duel[field]) return [];
      await tx.duel.update({ where: { id: duelId }, data: { [field]: now } });
      const other = role === 'PLAYER_ONE' ? duel.opponentReadyAt : duel.creatorReadyAt;
      if (!other) return ['ready-updated'];
      return ['ready-updated', ...(await this.start(tx, duel.id, duel.subjectId, now))];
    });
    return this.view(userId, duelId, now);
  }

  /**
   * A final answer to the current question. Hidden from the opponent until
   * both have answered or the deadline passes; then the question is revealed
   * to both for REVEAL_MS, and only after that does the next one start.
   */
  async answer(userId: string, duelId: string, input: DuelAnswerInput, now = new Date()): Promise<DuelView> {
    await this.act(duelId, now, async (tx, duel) => {
      this.roleOf(duel, userId);
      if (duel.status !== 'IN_PROGRESS') throw new ConflictException('Duel davom etmayapti');
      if (input.position !== duel.currentPosition) throw new ConflictException('Bu savolning vaqti tugagan');
      const dq = await tx.duelQuestion.findUniqueOrThrow({
        where: { duelId_position: { duelId, position: input.position } },
        include: { question: { select: { type: true, options: { select: { id: true, isCorrect: true } } } } },
      });
      if (!dq.startedAt || !dq.deadlineAt || dq.revealedAt || now >= dq.deadlineAt) throw new ConflictException('Bu savolning vaqti tugagan');
      const correct = dq.question.options.filter((o) => o.isCorrect).map((o) => o.id);
      const invalid = selectionError(input.optionIds, dq.optionOrder, dq.question.type, correct.length);
      if (invalid) throw new BadRequestException(invalid);
      const existing = await tx.duelAnswer.findUnique({
        where: { duelId_position_userId: { duelId, position: input.position, userId } },
        select: { userId: true },
      });
      if (existing) throw new ConflictException('Javob allaqachon yuborilgan');
      await tx.duelAnswer.create({
        data: {
          duelId,
          position: input.position,
          userId,
          selectedOptionIds: input.optionIds,
          isCorrect: isExactlyCorrect(input.optionIds, correct),
          responseMs: now.getTime() - dq.startedAt.getTime(),
          submittedAt: now,
        },
      });
      const answered = await tx.duelAnswer.count({ where: { duelId, position: input.position } });
      if (answered < 2) return ['answer-accepted'];
      return ['answer-accepted', ...(await this.reveal(tx, duel.id, input.position, now))];
    });
    return this.view(userId, duelId, now);
  }

  /** Confirmed exit during the match: technical defeat, the opponent wins. */
  async exit(userId: string, duelId: string, now = new Date()): Promise<DuelView> {
    await this.act(duelId, now, async (tx, duel) => {
      const role = this.roleOf(duel, userId);
      if (duel.status !== 'IN_PROGRESS') throw new ConflictException('Duel davom etmayapti');
      if (duel.currentPosition) {
        await tx.duelQuestion.updateMany({ where: { duelId, position: duel.currentPosition, revealedAt: null }, data: { revealedAt: now } });
      }
      await this.finalize(tx, duel, now, role === 'PLAYER_ONE' ? 'PLAYER_TWO' : 'PLAYER_ONE', userId);
      return ['completed'];
    });
    return this.view(userId, duelId, now);
  }

  /** The creator calls the Duel off before it starts (D94): no result, no points. */
  async cancelByCreator(userId: string, duelId: string, now = new Date()): Promise<DuelView> {
    await this.act(duelId, now, async (tx, duel) => {
      const role = this.roleOf(duel, userId);
      if (role !== 'PLAYER_ONE') throw new ForbiddenException('Faqat duelni yaratgan talaba bekor qila oladi');
      if (duel.status !== 'WAITING_FOR_OPPONENT' && duel.status !== 'READY') throw new ConflictException('Boshlangan duelni bekor qilib bo‘lmaydi');
      await this.cancel(tx, duelId, 'CREATOR_CANCELLED', now);
      return ['cancelled'];
    });
    return this.view(userId, duelId, now);
  }

  /** Applies whatever deadline has passed: invitation, readiness or question. Called by the timer. */
  async tick(duelId: string, now = new Date()): Promise<void> {
    const changes = await this.prisma.$transaction(async (tx) => {
      const duel = await tx.duel.findUnique({ where: { id: duelId }, select: { status: true } });
      if (!duel || !OPEN_STATUSES.includes(duel.status)) return [];
      return this.advanceOverdue(tx, await this.lock(tx, duelId), now);
    });
    this.emit(duelId, changes);
  }

  /** When the next deadline of an open Duel falls, for the timer. */
  async nextDeadline(duelId: string): Promise<Date | null> {
    const duel = await this.prisma.duel.findUnique({
      where: { id: duelId },
      select: { status: true, inviteExpiresAt: true, readyDeadlineAt: true, currentPosition: true },
    });
    if (!duel) return null;
    if (duel.status === 'WAITING_FOR_OPPONENT') return duel.inviteExpiresAt;
    if (duel.status === 'READY') return duel.readyDeadlineAt;
    if (duel.status === 'IN_PROGRESS' && duel.currentPosition) {
      const dq = await this.prisma.duelQuestion.findUnique({
        where: { duelId_position: { duelId, position: duel.currentPosition } },
        select: { deadlineAt: true, revealedAt: true },
      });
      if (dq?.revealedAt) return new Date(dq.revealedAt.getTime() + REVEAL_MS);
      return dq?.deadlineAt ?? null;
    }
    return null;
  }

  /** Open Duels, to schedule their timers again after a restart. */
  async openDuelIds(): Promise<string[]> {
    const rows = await this.prisma.duel.findMany({ where: { status: { in: OPEN_STATUSES } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  // ───────────────────────────── Reads ─────────────────────────────

  /** The viewer's state (also the reconnect state). Applies an overdue deadline first. */
  async view(userId: string, duelId: string, now = new Date()): Promise<DuelView> {
    const head = await this.prisma.duel.findUnique({ where: { id: duelId }, select: { creatorId: true, opponentId: true, status: true } });
    if (!head || (head.creatorId !== userId && head.opponentId !== userId)) throw new NotFoundException('Duel topilmadi');
    if (OPEN_STATUSES.includes(head.status)) await this.tick(duelId, now);
    const duel = await this.load(duelId);
    return this.render(duel, userId, now, await this.pointsOf(this.playerIds(duel)));
  }

  /** Is the user one of the two players? For socket room membership. */
  async isPlayer(userId: string, duelId: string): Promise<boolean> {
    const duel = await this.prisma.duel.findUnique({ where: { id: duelId }, select: { creatorId: true, opponentId: true } });
    return !!duel && (duel.creatorId === userId || duel.opponentId === userId);
  }

  /** Loads once and renders for each player, for broadcasting. */
  async viewsForPlayers(duelId: string, now = new Date()): Promise<Map<string, DuelView>> {
    const duel = await this.load(duelId);
    const ids = this.playerIds(duel);
    const points = await this.pointsOf(ids);
    return new Map(ids.map((id) => [id, this.render(duel, id, now, points)]));
  }

  /** Finished and cancelled Duels of the user, newest first. */
  async history(userId: string): Promise<DuelHistoryItem[]> {
    const rows = await this.prisma.duel.findMany({
      where: { OR: [{ creatorId: userId }, { opponentId: userId }], status: { in: ['COMPLETED', 'CANCELLED'] } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        subject: { select: { id: true, name: true } },
        creator: { select: { displayName: true, avatarUrl: true } },
        opponent: { select: { displayName: true, avatarUrl: true } },
      },
    });
    return rows.map((d) => {
      const one = d.creatorId === userId;
      return {
        id: d.id,
        subject: d.subject,
        status: d.status as 'COMPLETED' | 'CANCELLED',
        outcome: this.outcomeFor(d, userId),
        technicalDefeat: d.result === 'TECHNICAL_DEFEAT',
        opponent: one ? d.opponent : d.creator,
        yourCorrect: one ? d.creatorCorrect : d.opponentCorrect,
        opponentCorrect: one ? d.opponentCorrect : d.creatorCorrect,
        pointsAwarded: d.winnerId === userId ? Number(d.winnerPoints) : 0,
        finishedAt: d.finishedAt,
      };
    });
  }

  // ───────────────────────────── Internals ─────────────────────────────

  /** Subject listed in the catalog and opened for the user (purchase, code or admin; never samples only). */
  private async assertCanPlay(userId: string, subjectId: string, db: Tx = this.prisma): Promise<void> {
    if (!(await this.access.isListed(subjectId, db))) throw new NotFoundException('Fan topilmadi');
    if (!(await this.access.hasAccess(userId, subjectId, db))) throw new ForbiddenException('Duel uchun fan ochilgan bo‘lishi kerak');
  }

  /**
   * Where a new Duel may be opened: a listed subject the user has access to, of the
   * user's university. Null without a student profile. Extend the OR (public subjects)
   * here, and both the arena's list and `create` follow.
   */
  private async duelSubjectWhere(userId: string): Promise<Prisma.SubjectWhereInput | null> {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId }, select: { universityId: true } });
    if (!profile) return null;
    const ids = await this.access.subjectIds(userId);
    return {
      id: { in: ids },
      isPublished: true,
      ...OPEN_SUBJECT,
      programTerm: { isActive: true, program: { isActive: true } },
      OR: [{ programTerm: { program: { universityId: profile.universityId } } }],
    };
  }

  private async lock(tx: Tx, duelId: string) {
    await tx.$queryRaw`SELECT id FROM duels WHERE id = ${duelId}::uuid FOR UPDATE`;
    return tx.duel.findUniqueOrThrow({ where: { id: duelId } });
  }

  /** Locks the Duel, applies overdue deadlines, then runs the action; emits after commit. */
  private async act(
    duelId: string,
    now: Date,
    action: (tx: Tx, duel: Awaited<ReturnType<DuelService['lock']>>) => Promise<DuelChange[]>,
  ): Promise<void> {
    const { changes, error } = await this.prisma.$transaction(async (tx) => {
      const exists = await tx.duel.findUnique({ where: { id: duelId }, select: { id: true } });
      if (!exists) throw new NotFoundException('Duel topilmadi');
      let duel = await this.lock(tx, duelId);
      const overdue = await this.advanceOverdue(tx, duel, now);
      if (overdue.length) duel = await tx.duel.findUniqueOrThrow({ where: { id: duelId } });
      try {
        return { changes: [...overdue, ...(await action(tx, duel))], error: null };
      } catch (e) {
        // Keep the overdue transition, which is valid on its own, and report the error.
        if (overdue.length) return { changes: overdue, error: e };
        throw e;
      }
    });
    this.emit(duelId, changes);
    if (error) throw error;
  }

  private roleOf(duel: { creatorId: string; opponentId: string | null }, userId: string): PlayerRole {
    if (duel.creatorId === userId) return 'PLAYER_ONE';
    if (duel.opponentId === userId) return 'PLAYER_TWO';
    throw new NotFoundException('Duel topilmadi');
  }

  /**
   * Invitation expiry, readiness timeout, the current question's deadline
   * (reveal), or the end of its reveal stage (next question or the result).
   */
  private async advanceOverdue(tx: Tx, duel: Awaited<ReturnType<DuelService['lock']>>, now: Date): Promise<DuelChange[]> {
    if (duel.status === 'WAITING_FOR_OPPONENT' && duel.inviteExpiresAt <= now) {
      await this.cancel(tx, duel.id, 'INVITE_EXPIRED', now);
      return ['cancelled'];
    }
    if (duel.status === 'READY' && duel.readyDeadlineAt && duel.readyDeadlineAt <= now) {
      await this.cancel(tx, duel.id, 'READY_TIMEOUT', now);
      return ['cancelled'];
    }
    if (duel.status === 'IN_PROGRESS' && duel.currentPosition) {
      const dq = await tx.duelQuestion.findUnique({
        where: { duelId_position: { duelId: duel.id, position: duel.currentPosition } },
        select: { deadlineAt: true, revealedAt: true },
      });
      if (!dq) return [];
      // The reveal stage always lasts REVEAL_MS from the moment it began, so a
      // question revealed just now is never skipped, even after a long outage.
      if (!dq.revealedAt) return dq.deadlineAt && dq.deadlineAt <= now ? this.reveal(tx, duel.id, duel.currentPosition, now) : [];
      if (dq.revealedAt.getTime() + REVEAL_MS <= now.getTime()) return this.advance(tx, duel, duel.currentPosition, now);
    }
    return [];
  }

  private async cancel(tx: Tx, duelId: string, reason: DuelCancelReason, now: Date): Promise<void> {
    await tx.duel.update({ where: { id: duelId }, data: { status: 'CANCELLED', cancelReason: reason, finishedAt: now } });
  }

  /** Fixes 25 random published questions with one option order for both players and starts question 1. */
  private async start(tx: Tx, duelId: string, subjectId: string, now: Date): Promise<DuelChange[]> {
    const picked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM questions WHERE subject_id = ${subjectId}::uuid AND status = 'PUBLISHED'
      ORDER BY random() LIMIT ${DUEL_QUESTION_COUNT}`;
    if (picked.length < DUEL_QUESTION_COUNT) {
      await this.cancel(tx, duelId, 'NOT_ENOUGH_QUESTIONS', now);
      return ['cancelled'];
    }
    const options = await tx.questionOption.findMany({
      where: { questionId: { in: picked.map((q) => q.id) } },
      select: { id: true, questionId: true },
    });
    const byQuestion = new Map<string, string[]>();
    for (const o of options) byQuestion.set(o.questionId, [...(byQuestion.get(o.questionId) ?? []), o.id]);
    const deadlineAt = new Date(now.getTime() + QUESTION_TIME_MS);
    await tx.duelQuestion.createMany({
      data: picked.map((q, i) => ({
        duelId,
        position: i + 1,
        questionId: q.id,
        optionOrder: shuffle(byQuestion.get(q.id) ?? []),
        ...(i === 0 ? { startedAt: now, deadlineAt } : {}),
      })),
    });
    await tx.duel.update({ where: { id: duelId }, data: { status: 'IN_PROGRESS', startedAt: now, currentPosition: 1 } });
    return ['started'];
  }

  /**
   * Reveals the current question to both players: from now until REVEAL_MS
   * later the Duel is in its reveal stage, takes no answers and shows this
   * question's result. Only `advance` (from the timer or any later read or
   * action) moves on. Marks the row once: `revealedAt` is set only while null.
   */
  private async reveal(tx: Tx, duelId: string, position: number, now: Date): Promise<DuelChange[]> {
    const done = await tx.duelQuestion.updateMany({ where: { duelId, position, revealedAt: null }, data: { revealedAt: now } });
    return done.count ? ['revealed'] : [];
  }

  /** After the reveal stage: starts the next question with a fresh 30 seconds, or finishes after the last. */
  private async advance(
    tx: Tx,
    duel: Awaited<ReturnType<DuelService['lock']>>,
    position: number,
    now: Date,
  ): Promise<DuelChange[]> {
    if (position >= DUEL_QUESTION_COUNT) {
      await this.finalize(tx, duel, now, null, null);
      return ['completed'];
    }
    const next = position + 1;
    await tx.duelQuestion.update({
      where: { duelId_position: { duelId: duel.id, position: next } },
      data: { startedAt: now, deadlineAt: new Date(now.getTime() + QUESTION_TIME_MS) },
    });
    await tx.duel.update({ where: { id: duel.id }, data: { currentPosition: next } });
    return ['next-question'];
  }

  /**
   * Writes the final result once: the caller holds the row lock and the Duel
   * is IN_PROGRESS, and COMPLETED is never left. `winner` is set only for a
   * technical defeat; otherwise the result comes from the answers.
   */
  private async finalize(
    tx: Tx,
    duel: { id: string; creatorId: string; opponentId: string | null },
    now: Date,
    technicalWinner: PlayerRole | null,
    exitedById: string | null,
  ): Promise<void> {
    const answers = await tx.duelAnswer.findMany({ where: { duelId: duel.id }, select: { userId: true, isCorrect: true, responseMs: true } });
    const one = tally(answers.filter((a) => a.userId === duel.creatorId));
    const two = tally(answers.filter((a) => a.userId === duel.opponentId));
    const result: DuelResult = technicalWinner ? 'TECHNICAL_DEFEAT' : decideDuel(one, two);
    const winnerRole =
      technicalWinner ?? (result === 'PLAYER_ONE_WON' ? 'PLAYER_ONE' : result === 'PLAYER_TWO_WON' ? 'PLAYER_TWO' : null);
    const winnerId = winnerRole === 'PLAYER_ONE' ? duel.creatorId : winnerRole === 'PLAYER_TWO' ? duel.opponentId : null;
    // docs/08, D93: only the winner gets points, 2.4 per own correct answer
    // (also after a technical defeat); a draw gives none.
    // D114: the same two players get points from at most 10 Duels a Tashkent day
    const earned = winnerRole ? winnerPoints(winnerRole === 'PLAYER_ONE' ? one.correct : two.correct) : 0;
    const points = earned > 0 && duel.opponentId && (await this.pairAtDailyLimit(tx, duel.creatorId, duel.opponentId, now)) ? 0 : earned;
    const done = await tx.duel.updateMany({
      where: { id: duel.id, status: 'IN_PROGRESS' },
      data: {
        status: 'COMPLETED',
        result,
        winnerId,
        exitedById,
        creatorCorrect: one.correct,
        opponentCorrect: two.correct,
        creatorCorrectMs: one.correctMs,
        opponentCorrectMs: two.correctMs,
        // Written once here and never changed; the ranking and the profile sum it
        // with exam points. A cancelled Duel never gets here.
        winnerPoints: points,
        finishedAt: now,
      },
    });
    if (done.count !== 1) throw new ConflictException('Duel allaqachon yakunlangan');
  }

  /**
   * True when Duels between these two players (either side) already gave
   * points DUEL_POINTS_PER_PAIR_PER_DAY times today. The pair lock makes two
   * Duels of the same pair that finish together count one after the other.
   */
  private async pairAtDailyLimit(tx: Tx, a: string, b: string, now: Date): Promise<boolean> {
    const [x, y] = [a, b].sort();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`duel-points:${x}:${y}`}, 0))`;
    const today = await tx.duel.count({
      where: {
        status: 'COMPLETED',
        winnerPoints: { gt: 0 },
        finishedAt: { gte: tashkentDayStart(now) },
        OR: [
          { creatorId: x, opponentId: y },
          { creatorId: y, opponentId: x },
        ],
      },
    });
    return today >= DUEL_POINTS_PER_PAIR_PER_DAY;
  }

  private playerIds(d: { creatorId: string; opponentId: string | null }): string[] {
    return d.opponentId ? [d.creatorId, d.opponentId] : [d.creatorId];
  }

  private load(duelId: string): Promise<LoadedDuel> {
    return this.prisma.duel.findUniqueOrThrow({ where: { id: duelId }, include: viewInclude });
  }

  private outcomeFor(d: { status: DuelStatus; result: DuelResult | null; winnerId: string | null }, userId: string): 'WON' | 'LOST' | 'DRAW' | null {
    if (d.status !== 'COMPLETED') return null;
    if (d.result === 'DRAW') return 'DRAW';
    return d.winnerId === userId ? 'WON' : 'LOST';
  }

  /** Total competitive points per user: passed exams plus Duels won (same sum as the ranking, D91, D93). */
  private async pointsOf(userIds: string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<{ user_id: string; points: string }[]>`
      SELECT user_id, SUM(points)::text AS points FROM (
        SELECT user_id, points_awarded AS points FROM test_attempts
        WHERE user_id = ANY(${userIds}::uuid[]) AND mode = 'EXAM_SIMULATION' AND status = 'COMPLETED' AND points_awarded > 0
        UNION ALL
        SELECT winner_id, winner_points FROM duels
        WHERE winner_id = ANY(${userIds}::uuid[]) AND status = 'COMPLETED' AND winner_points > 0
      ) e GROUP BY user_id`;
    return new Map(rows.map((r) => [r.user_id, Number(r.points)]));
  }

  private render(d: LoadedDuel, userId: string, now: Date, points: Map<string, number>): DuelView {
    const you: PlayerRole = d.creatorId === userId ? 'PLAYER_ONE' : 'PLAYER_TWO';
    const opponentId = you === 'PLAYER_ONE' ? d.opponentId : d.creatorId;
    const answerOf = (position: number, uid: string | null): DuelAnswerView | null => {
      const a = uid ? d.answers.find((x) => x.position === position && x.userId === uid) : undefined;
      return a ? { optionIds: a.selectedOptionIds, isCorrect: a.isCorrect, responseMs: a.responseMs } : null;
    };
    const questionView = (q: LoadedDuel['questions'][number]): DuelQuestionView => {
      const text = new Map(q.question.options.map((o) => [o.id, o.text]));
      return {
        position: q.position,
        type: q.question.type,
        text: q.question.text,
        options: q.optionOrder.map((id) => ({ id, text: text.get(id) ?? '' })),
        correctCount: q.question.options.filter((o) => o.isCorrect).length,
      };
    };

    const playingRow = d.status === 'IN_PROGRESS' ? d.questions.find((q) => q.position === d.currentPosition) : undefined;
    const currentRow = playingRow && !playingRow.revealedAt ? playingRow : undefined;
    const revealing =
      playingRow?.revealedAt ? { position: playingRow.position, nextAt: new Date(playingRow.revealedAt.getTime() + REVEAL_MS) } : null;
    const current =
      currentRow?.startedAt && currentRow.deadlineAt
        ? {
            ...questionView(currentRow),
            startedAt: currentRow.startedAt,
            deadlineAt: currentRow.deadlineAt,
            yourAnswer: answerOf(currentRow.position, userId)?.optionIds ?? null,
            opponentAnswered: !!answerOf(currentRow.position, opponentId),
          }
        : null;

    const revealed = d.questions
      .filter((q) => q.revealedAt)
      .map((q) => ({
        ...questionView(q),
        correctOptionIds: q.optionOrder.filter((id) => q.question.options.find((o) => o.id === id)?.isCorrect),
        explanation: q.question.explanation,
        you: answerOf(q.position, userId),
        opponent: answerOf(q.position, opponentId),
      }));

    const players: DuelPlayerView[] = [{ role: 'PLAYER_ONE', ...d.creator, ready: !!d.creatorReadyAt, points: points.get(d.creatorId) ?? 0 }];
    if (d.opponent && d.opponentId) {
      players.push({ role: 'PLAYER_TWO', ...d.opponent, ready: !!d.opponentReadyAt, points: points.get(d.opponentId) ?? 0 });
    }

    const mine = you === 'PLAYER_ONE';
    const score =
      d.status === 'COMPLETED'
        ? {
            you: { correct: (mine ? d.creatorCorrect : d.opponentCorrect) ?? 0, correctMs: (mine ? d.creatorCorrectMs : d.opponentCorrectMs) ?? 0 },
            opponent: { correct: (mine ? d.opponentCorrect : d.creatorCorrect) ?? 0, correctMs: (mine ? d.opponentCorrectMs : d.creatorCorrectMs) ?? 0 },
          }
        : null;

    return {
      id: d.id,
      status: d.status,
      subject: d.subject,
      you,
      players,
      questionCount: DUEL_QUESTION_COUNT,
      inviteCode: mine && d.status === 'WAITING_FOR_OPPONENT' ? d.inviteCode : null,
      inviteExpiresAt: d.inviteExpiresAt,
      readyDeadlineAt: d.readyDeadlineAt,
      current,
      revealed,
      revealing,
      result: d.result,
      outcome: this.outcomeFor(d, userId),
      exitedBy: d.exitedById ? (d.exitedById === d.creatorId ? 'PLAYER_ONE' : 'PLAYER_TWO') : null,
      cancelReason: d.cancelReason,
      score,
      pointsAwarded: d.status === 'COMPLETED' ? (d.winnerId === userId ? Number(d.winnerPoints) : 0) : null,
      startedAt: d.startedAt,
      finishedAt: d.finishedAt,
      serverTime: now,
    };
  }
}
