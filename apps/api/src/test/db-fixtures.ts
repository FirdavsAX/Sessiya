// Helpers for database tests (*.int.spec.ts). Not part of the build.
import { randomInt } from 'node:crypto';
import type { InstitutionKind, UserRole } from '../generated/prisma/client.js';
import { loadEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

let seq = 0;

/** A positive id below 2^53 that parallel test workers do not repeat in practice. */
const randomTelegramId = (): bigint => BigInt(randomInt(1, 2 ** 48 - 1)) * 32n + BigInt(seq++ % 32);

/**
 * Creates its own university, subjects and users under a unique tag, and
 * removes everything it made (with purchases, access, codes and journal rows).
 */
export class DbFixture {
  readonly prisma: PrismaService;
  readonly tag = `t${Date.now()}${seq++}r${randomInt(2 ** 40).toString(36)}`;
  private universityId?: string;
  private readonly userIds: string[] = [];

  /** `kind` SCHOOL makes the fixture's institution a school (D119). */
  constructor(url: string, private readonly kind: InstitutionKind = 'UNIVERSITY') {
    this.prisma = new PrismaService(loadEnv({ NODE_ENV: 'test', DATABASE_URL: url }));
  }

  private termPromise?: Promise<string>;

  private term(): Promise<string> {
    this.termPromise ??= (async () => {
      this.universityId = (
        await this.prisma.university.create({ data: { slug: this.tag, name: this.tag, city: 'Termiz', kind: this.kind } })
      ).id;
      const program = await this.prisma.program.create({ data: { universityId: this.universityId, name: 'P' } });
      return (await this.prisma.programTerm.create({ data: { programId: program.id, course: 1, semester: 1 } })).id;
    })();
    return this.termPromise;
  }

  /** The fixture's university (or school) id. */
  async institution(): Promise<string> {
    await this.term();
    return this.universityId!;
  }

  /** A subject; hidden from the catalog unless `isPublished`. */
  async subject(name = 'Anatomiya', priceAmount = 50_000, isPublished = false) {
    const programTermId = await this.term();
    return this.prisma.subject.create({ data: { programTermId, name: `${name} ${seq++}`, priceAmount, isPublished } });
  }

  /** Opens the subject to the user, as an admin grant would. */
  grant(userId: string, subjectId: string) {
    return this.prisma.subjectAccess.create({ data: { userId, subjectId, source: 'ADMIN_GRANT' } });
  }

  /** A student profile at the fixture's university and term. */
  async profile(userId: string) {
    const programTermId = await this.term();
    return this.prisma.studentProfile.create({ data: { userId, universityId: this.universityId!, programTermId } });
  }

  /** A published question; `correct` marks which of the options are right. */
  async question(subjectId: string, position: number, correct: boolean[], explanation: string | null = null, extra: { isSample?: boolean; topicId?: string; replacesId?: string } = {}) {
    return this.prisma.question.create({
      data: {
        subjectId,
        position,
        type: correct.filter(Boolean).length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
        status: 'PUBLISHED',
        text: `Q${position} ${this.tag}`,
        explanation,
        ...extra,
        contentHash: `${this.tag}-${position}`,
        options: { create: correct.map((isCorrect, i) => ({ position: i + 1, text: `O${i + 1}`, isCorrect })) },
      },
      include: { options: { orderBy: { position: 'asc' } } },
    });
  }

  /** A finished Duel row with the given result, as DuelService writes it (no questions). */
  duelResult(subjectId: string, creatorId: string, opponentId: string, winnerId: string | null, winnerPoints: number, finishedAt = new Date(), status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED') {
    return this.prisma.duel.create({
      data: {
        subjectId, creatorId, opponentId, status, winnerId, winnerPoints, finishedAt,
        result: status === 'COMPLETED' ? (winnerId === null ? 'DRAW' : winnerId === creatorId ? 'PLAYER_ONE_WON' : 'PLAYER_TWO_WON') : null,
        inviteCode: `${this.tag}-${seq++}`,
        inviteExpiresAt: finishedAt,
      },
    });
  }

  async user(role: UserRole = 'STUDENT', name = 'Ali') {
    const u = await this.prisma.user.create({
      data: {
        // Random, not time-based: test files run in parallel workers, each with
        // its own `seq`, and a clock-based id collided now and then.
        telegramId: randomTelegramId(),
        role,
        displayName: `${this.tag} ${name}`,
        telegramUsername: `${this.tag}_${name.toLowerCase()}`,
      },
    });
    this.userIds.push(u.id);
    return u;
  }

  async cleanup() {
    const p = this.prisma;
    const users = { in: this.userIds };
    await p.duel.deleteMany({ where: { OR: [{ creatorId: users }, { opponentId: users }] } });
    await p.practiceSummary.deleteMany({ where: { userId: users } });
    await p.testAttempt.deleteMany({ where: { userId: users } });
    await p.adminAction.deleteMany({ where: { OR: [{ adminId: users }, { targetUserId: users }] } });
    await p.subjectAccess.deleteMany({ where: { userId: users } });
    const codes = { OR: [{ createdById: users }, { redeemedById: users }, { agentId: users }] };
    await p.agentSubject.deleteMany({ where: { OR: [{ agentId: users }, { assignedById: users }] } });
    await p.desktopActivation.deleteMany({ where: { OR: [{ userId: users }, { revokedById: users }, { code: { createdById: users } }] } });
    await p.desktopSetupCode.deleteMany({ where: { OR: [{ userId: users }, { createdById: users }, { revokedById: users }] } });
    await p.desktopAuthEvent.deleteMany({ where: { userId: users } });
    await p.questionSubmission.deleteMany({ where: { OR: [{ teacherId: users }, { reviewedById: users }] } });
    await p.teacherSubject.deleteMany({ where: { OR: [{ teacherId: users }, { assignedById: users }] } });
    await p.assessmentGrant.deleteMany({ where: { OR: [{ teacherId: users }, { assignedById: users }] } });
    // Test-only cleanup: question rows of fixture subjects go later, with their subject.
    await p.question.updateMany({ where: { createdById: users }, data: { createdById: null } });
    await p.agentHandover.deleteMany({ where: { agentId: users, reversesId: { not: null } } });
    await p.agentHandover.deleteMany({ where: { OR: [{ agentId: users }, { receivedById: users }] } });
    await p.agentSale.deleteMany({ where: { OR: [{ agentId: users }, { customerId: users }, { code: codes }] } });
    await p.activationCode.deleteMany({ where: codes });
    await p.purchase.deleteMany({ where: { userId: users } });
    await p.session.deleteMany({ where: { userId: users } });
    // Assessment history, children first (foreign keys restrict)
    const ownAssessments = {
      OR: [
        { userId: users },
        { assessment: { createdById: users } },
        ...(this.universityId ? [{ assessment: { subject: { programTerm: { program: { universityId: this.universityId } } } } }] : []),
      ],
    };
    await p.assessmentResultQuestion.deleteMany({ where: { result: ownAssessments } });
    await p.assessmentResult.deleteMany({ where: ownAssessments });
    await p.assessmentAttemptQuestion.deleteMany({ where: { attempt: ownAssessments } });
    await p.assessmentAttempt.deleteMany({ where: ownAssessments });
    await p.assessmentParticipant.deleteMany({ where: ownAssessments });
    await p.assessment.deleteMany({
      where: {
        OR: [
          { createdById: users },
          { collection: { createdById: users } },
          ...(this.universityId ? [{ subject: { programTerm: { program: { universityId: this.universityId } } } }] : []),
        ],
      },
    });
    await p.collection.deleteMany({
      where: {
        OR: [
          { createdById: users },
          { questions: { some: { addedById: users } } },
          ...(this.universityId ? [{ subject: { programTerm: { program: { universityId: this.universityId } } } }] : []),
        ],
      },
    });
    await p.user.deleteMany({ where: { id: users } });
    if (this.universityId) {
      const universityId = this.universityId;
      const subject = { subject: { programTerm: { program: { universityId } } } };
      await p.questionOption.deleteMany({ where: { question: subject } });
      await p.question.updateMany({ where: { ...subject, replacesId: { not: null } }, data: { replacesId: null } });
      await p.question.deleteMany({ where: subject });
      await p.topic.deleteMany({ where: subject });
      await p.subject.deleteMany({ where: { programTerm: { program: { universityId } } } });
      await p.programTerm.deleteMany({ where: { program: { universityId } } });
      await p.program.deleteMany({ where: { universityId } });
      await p.university.delete({ where: { id: universityId } });
    }
    await p.$disconnect();
  }
}
