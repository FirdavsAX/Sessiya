import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Prisma, type Purchase } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { assertSellable } from './access.service.js';
import { logAdminAction } from './admin-journal.js';

const note = z.string().trim().max(500).optional();

export const grantSchema = z.object({
  subjectId: z.uuid(),
  /** Whole so'm; the subject's price when left out, 0 = given free */
  amount: z.int().min(0).max(100_000_000).optional(),
  note,
});
export const revokeSchema = z.object({ note });
export const refundSchema = z.object({ reason: z.string().trim().min(1).max(500) });

export type Grant = z.infer<typeof grantSchema>;
export type Revoke = z.infer<typeof revokeSchema>;
export type Refund = z.infer<typeof refundSchema>;

/**
 * Admin opens, closes and refunds subjects by hand (docs/06). Each change and
 * its journal row are one transaction.
 */
@Injectable()
export class AccessAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** MANUAL purchase + open access. 409 when the user can already use the subject. */
  grant(adminId: string, userId: string, { subjectId, amount, note }: Grant): Promise<Purchase> {
    return this.prisma.$transaction(async (tx) => {
      const [user, subject] = await Promise.all([
        tx.user.findUnique({ where: { id: userId }, select: { status: true } }),
        tx.subject.findUnique({ where: { id: subjectId }, select: { priceAmount: true, archivedAt: true, deletedAt: true } }),
      ]);
      if (!user || !subject || subject.deletedAt) throw new NotFoundException();
      if (subject.archivedAt) throw new ConflictException('The subject is archived');
      await assertSellable(tx, subjectId); // D112
      if (user.status === 'DELETED') throw new ConflictException('The account is deleted');

      const purchase = await tx.purchase.create({
        data: {
          userId,
          subjectId,
          amount: amount ?? subject.priceAmount,
          source: 'MANUAL',
          createdById: adminId,
          note: note || null,
        },
      });
      const access = await openAccess(tx, userId, subjectId, purchase.id);
      await logAdminAction(tx, {
        adminId,
        action: 'GRANT_ACCESS',
        targetType: 'purchases',
        targetId: purchase.id,
        targetUserId: userId,
        note,
        details: { subjectId, amount: purchase.amount, accessId: access.id },
      });
      return purchase;
    });
  }

  /** Closes access without a refund; the purchase stays PAID. 404 when nothing is open. */
  revoke(adminId: string, userId: string, subjectId: string, { note }: Revoke): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.subjectAccess.findUnique({ where: { userId_subjectId: { userId, subjectId } } });
      const { count } = row
        ? await tx.subjectAccess.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() } })
        : { count: 0 };
      if (!row || !count) throw new NotFoundException('The user has no open access to this subject');
      await logAdminAction(tx, {
        adminId,
        action: 'REVOKE_ACCESS',
        targetType: 'subject_access',
        targetId: row.id,
        targetUserId: userId,
        note,
        details: { subjectId },
      });
    });
  }

  /**
   * Whole refund on the purchase row (D38); closes the access it opened in the
   * same transaction. 409 when it was already refunded.
   */
  refund(adminId: string, purchaseId: string, { reason }: Refund): Promise<Purchase> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.purchase.updateMany({
        where: { id: purchaseId, status: 'PAID' },
        data: { status: 'REFUNDED', refundedAt: now, refundedById: adminId, refundReason: reason },
      });
      if (!count) {
        const exists = await tx.purchase.count({ where: { id: purchaseId } });
        throw exists ? new ConflictException('The purchase is already refunded') : new NotFoundException();
      }
      await tx.subjectAccess.updateMany({ where: { purchaseId, revokedAt: null }, data: { revokedAt: now } });
      const purchase = await tx.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
      await logAdminAction(tx, {
        adminId,
        action: 'REFUND',
        targetType: 'purchases',
        targetId: purchaseId,
        targetUserId: purchase.userId,
        note: reason,
        details: { subjectId: purchase.subjectId, amount: purchase.amount },
      });
      return purchase;
    });
  }
}

/**
 * Opens the one access row of this user and subject (D16): reopens a closed
 * row or creates it. 409 when it is already open. Shared with activation codes.
 */
export async function openAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  subjectId: string,
  purchaseId: string,
  source: 'ADMIN_GRANT' | 'ACTIVATION_CODE' = 'ADMIN_GRANT',
) {
  const now = new Date();
  const data = { source, purchaseId, grantedAt: now, revokedAt: null, expiresAt: null };
  const closed = { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] };
  const { count } = await tx.subjectAccess.updateMany({ where: { userId, subjectId, ...closed }, data });
  if (count) return tx.subjectAccess.findUniqueOrThrow({ where: { userId_subjectId: { userId, subjectId } } });
  try {
    return await tx.subjectAccess.create({ data: { userId, subjectId, ...data } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictException('The user already has this subject');
    }
    throw err;
  }
}
