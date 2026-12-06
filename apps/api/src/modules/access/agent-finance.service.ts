import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { maskCode } from './activation-code.js';
import { logAdminAction } from './admin-journal.js';

/** Days are Tashkent days (UTC+5, no daylight saving). */
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const day = z.iso.date();
export const periodSchema = z.object({
  from: day.optional(),
  to: day.optional(),
});
export const agentSalesSchema = periodSchema.extend({
  source: z.enum(['AGENT', 'REDEMPTION']).optional(),
  /** Only live sales whose cash the agent has not confirmed */
  unconfirmed: z.stringbool().optional(),
});
export const handoverSchema = z.object({
  amount: z.int().min(1).max(1_000_000_000),
  receivedAt: z.iso.datetime({ offset: true }).optional(),
  note: z.string().trim().max(500).optional(),
});
export const reverseHandoverSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export type Period = z.infer<typeof periodSchema>;
export type AgentSalesQuery = z.infer<typeof agentSalesSchema>;
export type HandoverInput = z.infer<typeof handoverSchema>;
export type ReverseHandover = z.infer<typeof reverseHandoverSchema>;

/** Money of one agent (D107). Live sales only; cancelled ones count nowhere. */
export interface AgentTotals {
  /** What the agent owes for: every live sale, recorded by them or at redemption */
  soldAmount: number;
  soldCount: number;
  manualCount: number;
  autoCount: number;
  /** Sales whose cash the agent has not confirmed (written at redemption) */
  unconfirmedAmount: number;
  unconfirmedCount: number;
  redeemedCount: number;
  handedOver: number;
}

export interface AgentSummary extends AgentTotals {
  /** Sold minus handed over, all time, whatever the period */
  balance: number;
  /** Codes the agent holds that can still be sold */
  unsold: number;
  /** Codes the agent holds, unsold, whose time ran out */
  expiredUnsold: number;
  bySubject: {
    subject: { id: string; name: string };
    count: number;
    amount: number;
  }[];
  byDay: { day: string; count: number; amount: number }[];
}

export interface AgentRow extends AgentTotals {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  /** An AGENT now and not blocked: can get codes */
  active: boolean;
  balance: number;
  unsold: number;
}

const EMPTY: AgentTotals = {
  soldAmount: 0,
  soldCount: 0,
  manualCount: 0,
  autoCount: 0,
  unconfirmedAmount: 0,
  unconfirmedCount: 0,
  redeemedCount: 0,
  handedOver: 0,
};

const LIST_LIMIT = 500;

/** "2026-12-01".."2026-12-31" → [start of the first Tashkent day, start of the day after the last). */
function range({ from, to }: Period): { gte?: Date; lt?: Date } {
  return {
    ...(from && {
      gte: new Date(Date.parse(`${from}T00:00:00Z`) - TZ_OFFSET_MS),
    }),
    ...(to && {
      lt: new Date(Date.parse(`${to}T00:00:00Z`) - TZ_OFFSET_MS + DAY_MS),
    }),
  };
}

const tashkentDay = (d: Date) => new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);

const saleSelect = {
  id: true,
  amount: true,
  source: true,
  soldAt: true,
  note: true,
  cashConfirmedAt: true,
  redeemedAt: true,
  cancelledAt: true,
  cancelReason: true,
  code: { select: { id: true, code: true } },
  subject: { select: { id: true, name: true } },
  customer: { select: { displayName: true, telegramUsername: true } },
} satisfies Prisma.AgentSaleSelect;

const handoverSelect = {
  id: true,
  amount: true,
  receivedAt: true,
  note: true,
  reversesId: true,
  receivedBy: { select: { id: true, displayName: true } },
  reversedBy: { select: { id: true } },
} satisfies Prisma.AgentHandoverSelect;

/**
 * Agent money (D107): sales owed, cash confirmed, cash handed over to an
 * admin and the balance. Nothing is stored as a total: every figure is summed
 * from agent_sales and agent_handovers when asked.
 */
@Injectable()
export class AgentFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  /** Agents now, and former agents who still have sales on record. */
  async agents(): Promise<AgentRow[]> {
    const now = new Date();
    const users = await this.prisma.user.findMany({
      where: { OR: [{ role: 'AGENT' }, { agentSales: { some: {} } }] },
      select: {
        id: true,
        displayName: true,
        telegramUsername: true,
        role: true,
        status: true,
        _count: {
          select: {
            codesAssigned: {
              where: {
                redeemedAt: null,
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                sales: { none: { cancelledAt: null } },
              },
            },
          },
        },
      },
      orderBy: { displayName: 'asc' },
    });
    const totals = await this.totals(
      users.map((u) => u.id),
      {},
    );
    return users.map(({ _count, role, status, ...u }) => {
      const t = totals.get(u.id) ?? EMPTY;
      return {
        ...u,
        ...t,
        active: role === 'AGENT' && status === 'ACTIVE',
        balance: t.soldAmount - t.handedOver,
        unsold: _count.codesAssigned,
      };
    });
  }

  /** One agent, for the admin: who they are and their summary. */
  async agent(agentId: string, period: Period) {
    const agent = await this.prisma.user.findUnique({
      where: { id: agentId },
      select: {
        id: true,
        displayName: true,
        telegramUsername: true,
        role: true,
        status: true,
      },
    });
    if (!agent) throw new NotFoundException();
    return { agent, summary: await this.summary(agentId, period) };
  }

  async summary(agentId: string, period: Period): Promise<AgentSummary> {
    const now = new Date();
    const [rows, totalsInPeriod, allTime, held] = await Promise.all([
      this.prisma.agentSale.findMany({
        where: { agentId, cancelledAt: null, soldAt: range(period) },
        select: {
          amount: true,
          soldAt: true,
          subject: { select: { id: true, name: true } },
        },
      }),
      this.totals([agentId], period),
      this.totals([agentId], {}),
      this.prisma.activationCode.findMany({
        where: {
          agentId,
          redeemedAt: null,
          revokedAt: null,
          sales: { none: { cancelledAt: null } },
        },
        select: { expiresAt: true },
      }),
    ]);
    const subjects = new Map<string, AgentSummary['bySubject'][number]>();
    const days = new Map<string, AgentSummary['byDay'][number]>();
    for (const r of rows) {
      const s = subjects.get(r.subject.id) ?? {
        subject: r.subject,
        count: 0,
        amount: 0,
      };
      s.count += 1;
      s.amount += r.amount;
      subjects.set(r.subject.id, s);
      const key = tashkentDay(r.soldAt);
      const d = days.get(key) ?? { day: key, count: 0, amount: 0 };
      d.count += 1;
      d.amount += r.amount;
      days.set(key, d);
    }
    const all = allTime.get(agentId) ?? EMPTY;
    const expiredUnsold = held.filter((c) => c.expiresAt && c.expiresAt <= now).length;
    return {
      ...(totalsInPeriod.get(agentId) ?? EMPTY),
      balance: all.soldAmount - all.handedOver,
      unsold: held.length - expiredUnsold,
      expiredUnsold,
      bySubject: [...subjects.values()].sort((a, b) => b.amount - a.amount),
      byDay: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
    };
  }

  /** Sales of one agent, newest first; cancelled ones too, marked. Codes are masked. */
  async sales(agentId: string, { source, unconfirmed, ...period }: AgentSalesQuery) {
    const rows = await this.prisma.agentSale.findMany({
      where: {
        agentId,
        soldAt: range(period),
        ...(source && { source }),
        ...(unconfirmed && { cashConfirmedAt: null, cancelledAt: null }),
      },
      select: saleSelect,
      orderBy: { soldAt: 'desc' },
      take: LIST_LIMIT,
    });
    return rows.map(({ code, ...s }) => ({
      ...s,
      code: { id: code.id, code: maskCode(code.code) },
    }));
  }

  /** Students who redeemed the agent's codes. */
  async customers(agentId: string) {
    const rows = await this.prisma.agentSale.findMany({
      where: { agentId, cancelledAt: null, customerId: { not: null } },
      select: {
        id: true,
        redeemedAt: true,
        source: true,
        subject: { select: { id: true, name: true } },
        customer: {
          select: {
            id: true,
            displayName: true,
            telegramUsername: true,
            profile: { select: { university: { select: { name: true } } } },
          },
        },
      },
      orderBy: { redeemedAt: 'desc' },
      take: LIST_LIMIT,
    });
    return rows.map(({ customer, ...r }) => ({
      ...r,
      customer: customer && {
        id: customer.id,
        displayName: customer.displayName,
        telegramUsername: customer.telegramUsername,
        university: customer.profile?.university.name ?? null,
      },
    }));
  }

  handovers(agentId: string) {
    return this.prisma.agentHandover.findMany({
      where: { agentId },
      select: handoverSelect,
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
      take: LIST_LIMIT,
    });
  }

  /** An admin received cash from the agent. Never more than the agent owes. */
  recordHandover(adminId: string, agentId: string, { amount, receivedAt, note }: HandoverInput) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockAgent(tx, agentId);
      const at = receivedAt ? new Date(receivedAt) : new Date();
      if (at.getTime() > Date.now() + 60_000) throw new ConflictException('The handover time is in the future');
      const balance = await this.balance(tx, agentId);
      if (amount > balance) throw new ConflictException(`The agent owes ${balance}`);
      const row = await tx.agentHandover.create({
        data: {
          agentId,
          amount,
          receivedById: adminId,
          receivedAt: at,
          note: note || null,
        },
        select: handoverSelect,
      });
      await logAdminAction(tx, {
        adminId,
        action: 'RECORD_HANDOVER',
        targetType: 'agent_handovers',
        targetId: row.id,
        targetUserId: agentId,
        note: note || null,
        details: { amount },
      });
      return row;
    });
  }

  /** Undo a handover recorded by mistake: a reversing row, once per handover. */
  reverseHandover(adminId: string, handoverId: string, { reason }: ReverseHandover) {
    return this.prisma.$transaction(async (tx) => {
      const original = await tx.agentHandover.findUnique({
        where: { id: handoverId },
        select: { agentId: true, amount: true, reversesId: true },
      });
      if (!original) throw new NotFoundException();
      await this.lockAgent(tx, original.agentId);
      if (original.reversesId) throw new ConflictException('A reversal cannot be reversed');
      if (
        await tx.agentHandover.findUnique({
          where: { reversesId: handoverId },
          select: { id: true },
        })
      ) {
        throw new ConflictException('The handover is already reversed');
      }
      const row = await tx.agentHandover.create({
        data: {
          agentId: original.agentId,
          amount: -original.amount,
          receivedById: adminId,
          note: reason,
          reversesId: handoverId,
        },
        select: handoverSelect,
      });
      await logAdminAction(tx, {
        adminId,
        action: 'REVERSE_HANDOVER',
        targetType: 'agent_handovers',
        targetId: handoverId,
        targetUserId: original.agentId,
        note: reason,
        details: { amount: original.amount, reversalId: row.id },
      });
      return row;
    });
  }

  /**
   * Handovers of one agent wait for each other, so two admins cannot both
   * take the same balance. A sale needs no such lock: it only adds to it.
   */
  private async lockAgent(tx: Prisma.TransactionClient, agentId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${agentId}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Agent not found');
    const sales = await tx.agentSale.count({ where: { agentId } });
    if (!sales) throw new ConflictException('The user has no sales');
  }

  private async balance(tx: Prisma.TransactionClient, agentId: string): Promise<number> {
    const [sold, handed] = await Promise.all([
      tx.agentSale.aggregate({
        where: { agentId, cancelledAt: null },
        _sum: { amount: true },
      }),
      tx.agentHandover.aggregate({
        where: { agentId },
        _sum: { amount: true },
      }),
    ]);
    return (sold._sum.amount ?? 0) - (handed._sum.amount ?? 0);
  }

  /** Totals per agent, a few grouped queries for any number of agents. */
  private async totals(agentIds: string[], period: Period): Promise<Map<string, AgentTotals>> {
    const live = {
      agentId: { in: agentIds },
      cancelledAt: null,
      soldAt: range(period),
    };
    const [bySource, unconfirmed, redeemed, handed] = await Promise.all([
      this.prisma.agentSale.groupBy({
        by: ['agentId', 'source'],
        where: live,
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.agentSale.groupBy({
        by: ['agentId'],
        where: { ...live, cashConfirmedAt: null },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.agentSale.groupBy({
        by: ['agentId'],
        where: { ...live, customerId: { not: null } },
        _count: true,
      }),
      this.prisma.agentHandover.groupBy({
        by: ['agentId'],
        where: { agentId: { in: agentIds }, receivedAt: range(period) },
        _sum: { amount: true },
      }),
    ]);
    const out = new Map<string, AgentTotals>();
    const get = (id: string) => {
      let t = out.get(id);
      if (!t) out.set(id, (t = { ...EMPTY }));
      return t;
    };
    for (const g of bySource) {
      const t = get(g.agentId);
      t.soldAmount += g._sum.amount ?? 0;
      t.soldCount += g._count;
      if (g.source === 'AGENT') t.manualCount += g._count;
      else t.autoCount += g._count;
    }
    for (const g of unconfirmed) {
      const t = get(g.agentId);
      t.unconfirmedAmount = g._sum.amount ?? 0;
      t.unconfirmedCount = g._count;
    }
    for (const g of redeemed) get(g.agentId).redeemedCount = g._count;
    for (const g of handed) get(g.agentId).handedOver = g._sum.amount ?? 0;
    return out;
  }
}
