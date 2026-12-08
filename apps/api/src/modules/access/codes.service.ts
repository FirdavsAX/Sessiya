import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { openAccess } from './access-admin.service.js';
import { assertSellable, OPEN_SUBJECT } from './access.service.js';
import { FailedAttempts, newCode, normalizeCode } from './activation-code.js';
import { logAdminAction } from './admin-journal.js';

export const createCodesSchema = z.object({
  count: z.int().min(1).max(200),
  /** Optional last moment the codes work; empty = no end */
  expiresAt: z.coerce
    .date()
    .refine((d) => d > new Date(), 'Must be in the future')
    .optional(),
});
export const listCodesSchema = z.object({ status: z.enum(['all', 'unused', 'used', 'revoked']).default('all') });
export const redeemSchema = z.object({
  code: z.string().trim().min(1).max(40),
  /** The subject the student is unlocking; a code of another subject is refused (D103). */
  subjectId: z.uuid(),
});
export const revokeCodesSchema = z.object({
  codeIds: z.array(z.uuid()).min(1).max(200),
  reason: z.string().trim().min(1).max(500),
});
export const codeExpirySchema = z.object({
  /** New last moment the code works; null = no end */
  expiresAt: z.coerce
    .date()
    .refine((d) => d > new Date(), 'Must be in the future')
    .nullable(),
});

export type CreateCodes = z.infer<typeof createCodesSchema>;
export type ListCodes = z.infer<typeof listCodesSchema>;
export type Redeem = z.infer<typeof redeemSchema>;
export type RevokeCodes = z.infer<typeof revokeCodesSchema>;
export type CodeExpiry = z.infer<typeof codeExpirySchema>;

const codeSelect = {
  id: true,
  code: true,
  createdAt: true,
  expiresAt: true,
  priceAmount: true,
  redeemedAt: true,
  redeemedBy: { select: { id: true, displayName: true, telegramUsername: true } },
  revokedAt: true,
  revokeReason: true,
  agent: { select: { id: true, displayName: true } },
  sales: {
    where: { cancelledAt: null },
    select: { id: true, source: true, soldAt: true, note: true, cashConfirmedAt: true },
    take: 1,
  },
} satisfies Prisma.ActivationCodeSelect;
export type AdminCode = Prisma.ActivationCodeGetPayload<{ select: typeof codeSelect }>;

export interface Redeemed {
  subjectId: string;
  subjectName: string;
}

const LIST_LIMIT = 1000;

/** One-time activation codes (docs/06, P8). */
@Injectable()
export class CodesService {
  private readonly failed = new FailedAttempts();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Makes `count` new codes for the subject; one journal row for the batch.
   * Each code keeps the subject's price of this moment (D103).
   */
  create(adminId: string, subjectId: string, { count, expiresAt }: CreateCodes): Promise<AdminCode[]> {
    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject.findUnique({
        where: { id: subjectId },
        select: { priceAmount: true, archivedAt: true, deletedAt: true },
      });
      if (!subject || subject.deletedAt) throw new NotFoundException();
      if (subject.archivedAt) throw new ConflictException('The subject is archived');
      await assertSellable(tx, subjectId); // D120
      const codes = new Set<string>();
      // A clash with an existing code is very unlikely; skip it and draw again.
      for (let round = 0; codes.size < count && round < 5; round++) {
        const batch = Array.from({ length: count - codes.size }, newCode).filter((c) => !codes.has(c));
        const taken = await tx.activationCode.findMany({ where: { code: { in: batch } }, select: { code: true } });
        const takenSet = new Set(taken.map((t) => t.code));
        for (const c of batch) if (!takenSet.has(c)) codes.add(c);
      }
      const list = [...codes].slice(0, count);
      await tx.activationCode.createMany({
        data: list.map((code) => ({
          subjectId,
          code,
          createdById: adminId,
          expiresAt: expiresAt ?? null,
          priceAmount: subject.priceAmount,
        })),
      });
      await logAdminAction(tx, {
        adminId,
        action: 'CREATE_CODES',
        targetType: 'subjects',
        targetId: subjectId,
        details: { count: list.length, expiresAt: expiresAt?.toISOString() ?? null, priceAmount: subject.priceAmount },
      });
      return tx.activationCode.findMany({ where: { code: { in: list } }, select: codeSelect, orderBy: { code: 'asc' } });
    });
  }

  /** Newest first: whether each code was used (by whom, when) or revoked. */
  async list(subjectId: string, { status }: ListCodes): Promise<AdminCode[]> {
    if (!(await this.prisma.subject.count({ where: { id: subjectId } }))) throw new NotFoundException();
    return this.prisma.activationCode.findMany({
      where: {
        subjectId,
        ...(status === 'unused' && { redeemedAt: null, revokedAt: null }),
        ...(status === 'used' && { redeemedAt: { not: null } }),
        ...(status === 'revoked' && { revokedAt: { not: null } }),
      },
      select: codeSelect,
      orderBy: [{ createdAt: 'desc' }, { code: 'asc' }],
      take: LIST_LIMIT,
    });
  }

  /**
   * Makes unused codes unusable, all or none (409 when any of them is used,
   * already revoked or missing). One journal row per subject; the codes
   * themselves are not written to the journal.
   */
  revoke(adminId: string, { codeIds, reason }: RevokeCodes): Promise<{ revoked: number }> {
    const ids = [...new Set(codeIds)];
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM activation_codes WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      const now = new Date();
      const { count } = await tx.activationCode.updateMany({
        where: { id: { in: ids }, redeemedAt: null, revokedAt: null, sales: { none: { cancelledAt: null } } },
        data: { revokedAt: now, revokedById: adminId, revokeReason: reason },
      });
      // A sold code is not revoked: cancel the sale first, so the money is decided on purpose (D104).
      if (count !== ids.length) throw new ConflictException('Some codes are used, sold, revoked or missing');
      const rows = await tx.activationCode.findMany({ where: { id: { in: ids } }, select: { id: true, subjectId: true } });
      const bySubject = new Map<string, typeof rows>();
      for (const r of rows) bySubject.set(r.subjectId, [...(bySubject.get(r.subjectId) ?? []), r]);
      for (const [subjectId, list] of bySubject) {
        await logAdminAction(tx, {
          adminId,
          action: 'REVOKE_CODES',
          targetType: 'subjects',
          targetId: subjectId,
          note: reason,
          details: { count: list.length, codeIds: list.map((r) => r.id) },
        });
      }
      return { revoked: count };
    });
  }

  /** Moves or removes the end date of an unused, not revoked code. */
  setExpiry(adminId: string, id: string, { expiresAt }: CodeExpiry): Promise<AdminCode> {
    return this.prisma.$transaction(async (tx) => {
      const code = await tx.activationCode.findUnique({ where: { id }, select: { expiresAt: true } });
      if (!code) throw new NotFoundException();
      const { count } = await tx.activationCode.updateMany({
        where: { id, redeemedAt: null, revokedAt: null },
        data: { expiresAt },
      });
      if (!count) throw new ConflictException('The code is used or revoked');
      await logAdminAction(tx, {
        adminId,
        action: 'EXTEND_CODE',
        targetType: 'activation_codes',
        targetId: id,
        details: { from: code.expiresAt?.toISOString() ?? null, to: expiresAt?.toISOString() ?? null },
      });
      return tx.activationCode.findUniqueOrThrow({ where: { id }, select: codeSelect });
    });
  }

  /**
   * A student enters a code on a subject's page. The code opens only its own
   * subject: a code of another subject is refused (422) and nothing changes.
   * The code is used up, an ACTIVATION_CODE purchase at the code's price is
   * written and access opens, all in one transaction. The conditional update
   * (not redeemed, not revoked, not expired) makes a code work once even under
   * parallel requests, and never after it expired or was revoked.
   */
  async redeem(userId: string, { code: input, subjectId }: Redeem): Promise<Redeemed> {
    const triedAt = Date.now();
    const wait = this.failed.take(userId, triedAt);
    if (wait) {
      throw new HttpException(
        { message: 'Too many wrong codes, try again later', retryAfterSeconds: Math.ceil(wait / 1000) },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const code = normalizeCode(input);
    const row = code
      ? await this.prisma.activationCode.findUnique({
          where: { code },
          include: { subject: { select: { name: true, archivedAt: true, deletedAt: true } } },
        })
      : null;
    if (!row) {
      throw new NotFoundException('Code not found');
    }
    if (row.subjectId !== subjectId) {
      throw new UnprocessableEntityException('This code is for another subject');
    }
    if (row.redeemedAt) {
      throw new ConflictException('Code already used');
    }
    if (row.revokedAt) {
      throw new HttpException('Code revoked', HttpStatus.GONE);
    }
    if (row.expiresAt && row.expiresAt <= new Date()) {
      throw new HttpException('Code expired', HttpStatus.GONE);
    }
    // Not a wrong guess: the code is right but its subject was archived or deleted
    if (row.subject.archivedAt || row.subject.deletedAt) {
      this.failed.forgive(userId, triedAt);
      throw new HttpException('This subject is no longer available', HttpStatus.GONE);
    }

    // A right code is not a wrong guess, whether or not the transaction succeeds.
    this.failed.forgive(userId, triedAt);
    await this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: { userId, subjectId: row.subjectId, amount: row.priceAmount, source: 'ACTIVATION_CODE' },
      });
      const { count } = await tx.activationCode.updateMany({
        where: {
          id: row.id,
          redeemedAt: null,
          revokedAt: null,
          subject: OPEN_SUBJECT,
          OR: [{ expiresAt: null }, { expiresAt: { gt: purchase.paidAt } }],
        },
        data: { redeemedAt: purchase.paidAt, redeemedById: userId, purchaseId: purchase.id },
      });
      if (!count) throw new ConflictException('Code already used, revoked or expired');
      await this.saleOnRedeem(tx, row.id, userId, purchase.paidAt);
      // 409 here (subject already open) rolls back, so the code stays unused.
      await openAccess(tx, userId, row.subjectId, purchase.id, 'ACTIVATION_CODE');
    });
    return { subjectId: row.subjectId, subjectName: row.subject.name };
  }

  /**
   * An agent's code is always a sale (D104): the live sale gets the customer,
   * or, when the agent never recorded one, a REDEMPTION sale is written for
   * the agent. That sale does not say the cash was received. Runs after the
   * conditional update, which holds the code's row lock, so the agent and the
   * agent's recorded sale are read as committed.
   */
  private async saleOnRedeem(tx: Prisma.TransactionClient, codeId: string, userId: string, at: Date) {
    const code = await tx.activationCode.findUniqueOrThrow({
      where: { id: codeId },
      select: { agentId: true, subjectId: true, priceAmount: true },
    });
    if (!code.agentId) return; // handed out by an admin: no agent, no sale
    const { count } = await tx.agentSale.updateMany({
      where: { codeId, cancelledAt: null, customerId: null },
      data: { customerId: userId, redeemedAt: at },
    });
    if (count) return;
    await tx.agentSale.create({
      data: {
        codeId,
        agentId: code.agentId,
        subjectId: code.subjectId,
        amount: code.priceAmount,
        source: 'REDEMPTION',
        soldAt: at,
        customerId: userId,
        redeemedAt: at,
      },
    });
  }
}
