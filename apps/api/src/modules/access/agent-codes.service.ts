import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { codeState, maskCode, type CodeState } from './activation-code.js';
import { logAdminAction } from './admin-journal.js';

const codeIds = z.array(z.uuid()).min(1).max(200);

export const assignCodesSchema = z.union([
  /** These codes, e.g. to move unsold codes from one agent to another */
  z.object({ agentId: z.uuid(), codeIds }),
  /** The oldest N free (unassigned, usable) codes of a subject */
  z.object({ agentId: z.uuid(), subjectId: z.uuid(), count: z.int().min(1).max(200) }),
]);
export const unassignCodesSchema = z.object({ codeIds });
export const cancelSaleSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export const recordSaleSchema = z.object({ note: z.string().trim().max(500).optional() });
export const agentCodesSchema = z.object({
  state: z.enum(['all', 'ASSIGNED', 'SOLD', 'REDEEMED', 'EXPIRED', 'REVOKED']).default('all'),
});

export type AssignCodes = z.infer<typeof assignCodesSchema>;
export type UnassignCodes = z.infer<typeof unassignCodesSchema>;
export type CancelSale = z.infer<typeof cancelSaleSchema>;
export type RecordSale = z.infer<typeof recordSaleSchema>;
export type AgentCodesQuery = z.infer<typeof agentCodesSchema>;

const saleSelect = {
  id: true,
  agentId: true,
  source: true,
  amount: true,
  soldAt: true,
  note: true,
  cashConfirmedAt: true,
  redeemedAt: true,
} satisfies Prisma.AgentSaleSelect;

export interface AgentCode {
  id: string;
  /** Masked once nobody needs to type it (redeemed, revoked, expired or taken back) */
  code: string;
  state: CodeState;
  subject: { id: string; name: string };
  priceAmount: number;
  expiresAt: Date | null;
  assignedAt: Date | null;
  redeemedAt: Date | null;
  sale: Prisma.AgentSaleGetPayload<{ select: typeof saleSelect }> | null;
  customer: { displayName: string; telegramUsername: string | null } | null;
}

export interface AgentOption {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  /** Assigned codes not sold, redeemed, revoked or expired yet */
  unsold: number;
}

const LIST_LIMIT = 1000;

/**
 * Lock the code rows for the rest of the transaction, in id order (no
 * deadlocks). Every change of a code's agent, sale or redemption takes these
 * locks first, so the checks that follow see the latest committed state.
 */
async function lockCodes(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM activation_codes WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
}

/** Codes that are still usable and have no live sale: they can change hands. */
const unsoldUsable = (now: Date): Prisma.ActivationCodeWhereInput => ({
  redeemedAt: null,
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  sales: { none: { cancelledAt: null } },
});

/**
 * Agents and their activation codes (D104): an admin assigns codes and takes
 * unsold ones back, an agent records a sale and confirms the cash. The redeem
 * side (automatic sale) lives in CodesService.redeem, in its transaction.
 */
@Injectable()
export class AgentCodesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Active agents for the admin's "assign" list, with their unsold codes. */
  async agents(): Promise<AgentOption[]> {
    const now = new Date();
    const rows = await this.prisma.user.findMany({
      where: { role: 'AGENT', status: 'ACTIVE' },
      select: {
        id: true,
        displayName: true,
        telegramUsername: true,
        _count: { select: { codesAssigned: { where: unsoldUsable(now) } } },
      },
      orderBy: { displayName: 'asc' },
    });
    return rows.map(({ _count, ...u }) => ({ ...u, unsold: _count.codesAssigned }));
  }

  /** All or none: every code must be free to change hands (409 otherwise). */
  assign(adminId: string, input: AssignCodes): Promise<{ assigned: number }> {
    return this.prisma.$transaction(async (tx) => {
      const agent = await tx.user.findUnique({ where: { id: input.agentId }, select: { role: true, status: true } });
      if (!agent) throw new NotFoundException('Agent not found');
      if (agent.role !== 'AGENT' || agent.status !== 'ACTIVE') throw new ConflictException('The user is not an active agent');
      const now = new Date();

      let ids: string[];
      if ('codeIds' in input) {
        ids = [...new Set(input.codeIds)];
      } else {
        const free = await tx.activationCode.findMany({
          where: { subjectId: input.subjectId, agentId: null, ...unsoldUsable(now) },
          select: { id: true },
          orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
          take: input.count,
        });
        if (free.length < input.count) throw new ConflictException(`Only ${free.length} free codes left`);
        ids = free.map((c) => c.id);
      }
      await lockCodes(tx, ids);
      const { count } = await tx.activationCode.updateMany({
        where: { id: { in: ids }, ...unsoldUsable(now) },
        data: { agentId: input.agentId, assignedAt: now },
      });
      if (count !== ids.length) throw new ConflictException('Some codes are sold, used, revoked, expired or missing');
      await this.journal(tx, adminId, 'ASSIGN_CODES', ids, input.agentId);
      return { assigned: count };
    });
  }

  /** Takes unsold codes back from their agent, all or none. */
  unassign(adminId: string, { codeIds: list }: UnassignCodes): Promise<{ unassigned: number }> {
    const ids = [...new Set(list)];
    return this.prisma.$transaction(async (tx) => {
      await lockCodes(tx, ids);
      const holders = await tx.activationCode.findMany({ where: { id: { in: ids } }, select: { agentId: true } });
      const { count } = await tx.activationCode.updateMany({
        where: { id: { in: ids }, agentId: { not: null }, redeemedAt: null, sales: { none: { cancelledAt: null } } },
        data: { agentId: null, assignedAt: null },
      });
      if (count !== ids.length) throw new ConflictException('Some codes are not assigned, or are sold or used');
      const agents = [...new Set(holders.map((h) => h.agentId))];
      await this.journal(tx, adminId, 'UNASSIGN_CODES', ids, agents.length === 1 ? agents[0] : null);
      return { unassigned: count };
    });
  }

  /** An admin cancels a sale recorded by mistake; only before the code is redeemed. */
  cancelSale(adminId: string, saleId: string, { reason }: CancelSale) {
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.agentSale.findUnique({ where: { id: saleId }, select: { codeId: true, agentId: true } });
      if (!sale) throw new NotFoundException();
      await lockCodes(tx, [sale.codeId]);
      const { count } = await tx.agentSale.updateMany({
        where: { id: saleId, cancelledAt: null, customerId: null },
        data: { cancelledAt: new Date(), cancelledById: adminId, cancelReason: reason },
      });
      if (!count) throw new ConflictException('The sale is already cancelled or the code was redeemed');
      await logAdminAction(tx, {
        adminId,
        action: 'CANCEL_SALE',
        targetType: 'agent_sales',
        targetId: saleId,
        targetUserId: sale.agentId,
        note: reason,
      });
      return tx.agentSale.findUniqueOrThrow({ where: { id: saleId } });
    });
  }

  /** The agent's own codes: assigned to them now, or sold by them. */
  async list(agentId: string, { state }: AgentCodesQuery): Promise<AgentCode[]> {
    const rows = await this.prisma.activationCode.findMany({
      where: { OR: [{ agentId }, { sales: { some: { agentId, cancelledAt: null } } }] },
      select: {
        id: true,
        code: true,
        agentId: true,
        priceAmount: true,
        expiresAt: true,
        assignedAt: true,
        redeemedAt: true,
        revokedAt: true,
        subject: { select: { id: true, name: true } },
        redeemedBy: { select: { displayName: true, telegramUsername: true } },
        sales: { where: { cancelledAt: null }, select: saleSelect, take: 1 },
      },
      orderBy: [{ assignedAt: 'desc' }, { code: 'asc' }],
      take: LIST_LIMIT,
    });
    const now = new Date();
    const list = rows.map(({ sales, redeemedBy, revokedAt, agentId: holder, code, ...c }) => {
      const sale = sales[0] ?? null;
      const st = codeState({ ...c, revokedAt, agentId: holder }, !!sale, now);
      const sellable = holder === agentId && (st === 'ASSIGNED' || st === 'SOLD');
      return {
        ...c,
        code: sellable ? code : maskCode(code),
        state: st,
        sale: sale && sale.agentId === agentId ? sale : null,
        // The customer is shown only on the agent's own sale.
        customer: sale && sale.agentId === agentId ? redeemedBy : null,
      };
    });
    return state === 'all' ? list : list.filter((c) => c.state === state);
  }

  /** The agent took the money: one sale per code, at the code's price. */
  recordSale(agentId: string, codeId: string, { note }: RecordSale) {
    return this.prisma.$transaction(async (tx) => {
      await lockCodes(tx, [codeId]);
      const code = await tx.activationCode.findFirst({
        where: { id: codeId, agentId },
        select: {
          subjectId: true,
          priceAmount: true,
          redeemedAt: true,
          revokedAt: true,
          expiresAt: true,
          sales: { where: { cancelledAt: null }, select: { id: true } },
        },
      });
      // Not theirs: 404, so an agent learns nothing about other agents' codes.
      if (!code) throw new NotFoundException();
      if (code.sales.length) throw new ConflictException('The code is already sold');
      if (code.redeemedAt) throw new ConflictException('The code is already used');
      if (code.revokedAt) throw new ConflictException('The code is revoked');
      if (code.expiresAt && code.expiresAt <= new Date()) throw new ConflictException('The code has expired');
      const now = new Date();
      return tx.agentSale.create({
        data: {
          codeId,
          agentId,
          subjectId: code.subjectId,
          amount: code.priceAmount,
          source: 'AGENT',
          soldAt: now,
          cashConfirmedAt: now,
          note: note || null,
        },
        select: saleSelect,
      });
    });
  }

  /** For a sale written at redemption: the agent says they have the money. Once. */
  async confirmCash(agentId: string, saleId: string) {
    const sale = await this.prisma.agentSale.findUnique({ where: { id: saleId }, select: { agentId: true } });
    if (!sale || sale.agentId !== agentId) throw new NotFoundException();
    const { count } = await this.prisma.agentSale.updateMany({
      where: { id: saleId, agentId, cancelledAt: null, cashConfirmedAt: null },
      data: { cashConfirmedAt: new Date() },
    });
    if (!count) throw new ConflictException('Already confirmed or cancelled');
    return this.prisma.agentSale.findUniqueOrThrow({ where: { id: saleId }, select: saleSelect });
  }

  /** One journal row for the batch; no raw codes in the journal. */
  private journal(
    tx: Prisma.TransactionClient,
    adminId: string,
    action: 'ASSIGN_CODES' | 'UNASSIGN_CODES',
    ids: string[],
    agentId: string | null,
  ) {
    return logAdminAction(tx, {
      adminId,
      action,
      targetType: agentId ? 'users' : 'activation_codes',
      targetId: agentId ?? ids[0],
      targetUserId: agentId ?? undefined,
      details: { count: ids.length, codeIds: ids },
    });
  }
}

