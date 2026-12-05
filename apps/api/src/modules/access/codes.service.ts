import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { openAccess } from './access-admin.service.js';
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
export const listCodesSchema = z.object({ status: z.enum(['all', 'unused', 'used']).default('all') });
export const redeemSchema = z.object({ code: z.string().trim().min(1).max(40) });

export type CreateCodes = z.infer<typeof createCodesSchema>;
export type ListCodes = z.infer<typeof listCodesSchema>;
export type Redeem = z.infer<typeof redeemSchema>;

const codeSelect = {
  id: true,
  code: true,
  createdAt: true,
  expiresAt: true,
  redeemedAt: true,
  redeemedBy: { select: { id: true, displayName: true, telegramUsername: true } },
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

  /** Makes `count` new codes for the subject; one journal row for the batch. */
  create(adminId: string, subjectId: string, { count, expiresAt }: CreateCodes): Promise<AdminCode[]> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.subject.count({ where: { id: subjectId } }))) throw new NotFoundException();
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
        data: list.map((code) => ({ subjectId, code, createdById: adminId, expiresAt: expiresAt ?? null })),
      });
      await logAdminAction(tx, {
        adminId,
        action: 'CREATE_CODES',
        targetType: 'subjects',
        targetId: subjectId,
        details: { count: list.length, expiresAt: expiresAt?.toISOString() ?? null },
      });
      return tx.activationCode.findMany({ where: { code: { in: list } }, select: codeSelect, orderBy: { code: 'asc' } });
    });
  }

  /** Newest first: whether each code was used, by whom and when. */
  async list(subjectId: string, { status }: ListCodes): Promise<AdminCode[]> {
    if (!(await this.prisma.subject.count({ where: { id: subjectId } }))) throw new NotFoundException();
    return this.prisma.activationCode.findMany({
      where: {
        subjectId,
        ...(status === 'unused' && { redeemedAt: null }),
        ...(status === 'used' && { redeemedAt: { not: null } }),
      },
      select: codeSelect,
      orderBy: [{ createdAt: 'desc' }, { code: 'asc' }],
      take: LIST_LIMIT,
    });
  }

  /**
   * A student enters a code: the code is used up, an ACTIVATION_CODE purchase
   * is written and access opens, all in one transaction. The `redeemed_at IS
   * NULL` guard makes a code work once even under parallel requests.
   */
  async redeem(userId: string, { code: input }: Redeem): Promise<Redeemed> {
    const wait = this.failed.waitMs(userId);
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
          include: { subject: { select: { name: true, priceAmount: true } } },
        })
      : null;
    if (!row) {
      this.failed.fail(userId);
      throw new NotFoundException('Code not found');
    }
    if (row.redeemedAt) {
      this.failed.fail(userId);
      throw new ConflictException('Code already used');
    }
    if (row.expiresAt && row.expiresAt <= new Date()) {
      this.failed.fail(userId);
      throw new HttpException('Code expired', HttpStatus.GONE);
    }

    await this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: { userId, subjectId: row.subjectId, amount: row.subject.priceAmount, source: 'ACTIVATION_CODE' },
      });
      const { count } = await tx.activationCode.updateMany({
        where: { id: row.id, redeemedAt: null },
        data: { redeemedAt: purchase.paidAt, redeemedById: userId, purchaseId: purchase.id },
      });
      if (!count) throw new ConflictException('Code already used');
      // 409 here (subject already open) rolls back, so the code stays unused.
      await openAccess(tx, userId, row.subjectId, purchase.id, 'ACTIVATION_CODE');
    });
    return { subjectId: row.subjectId, subjectName: row.subject.name };
  }
}
