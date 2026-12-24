import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma, User, UserRole } from '../../generated/prisma/client.js';
import { notFound } from '../../prisma/prisma-errors.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { logAdminAction } from '../access/admin-journal.js';
import { revokeDesktopAccess } from '../desktop/desktop-access.service.js';

export const listUsersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['STUDENT', 'AGENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN']).optional(),
  status: z.enum(['ACTIVE', 'BLOCKED', 'DELETED']).optional(),
});
export const setRoleSchema = z.object({ role: z.enum(['STUDENT', 'AGENT', 'TEACHER', 'ADMIN']) });
export const blockSchema = z.object({ note: z.string().trim().max(500).optional() });

export type ListUsers = z.infer<typeof listUsersSchema>;
export type SetRole = z.infer<typeof setRoleSchema>;
export type Block = z.infer<typeof blockSchema>;

const userSelect = {
  id: true,
  displayName: true,
  telegramUsername: true,
  role: true,
  status: true,
  createdAt: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;
export type AdminUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

/**
 * List rows also show the university and how many subjects are open (Figma A·11).
 * An archived or deleted subject is not counted: the student cannot use it.
 */
const listSelect = {
  ...userSelect,
  profile: { select: { university: { select: { name: true } } } },
  _count: { select: { subjectAccess: { where: { revokedAt: null, subject: { archivedAt: null, deletedAt: null } } } } },
} satisfies Prisma.UserSelect;
export type AdminUserRow = Prisma.UserGetPayload<{ select: typeof listSelect }>;

const person = { select: { id: true, displayName: true } } as const;
/** The card marks a subject that was archived or deleted after it was opened. */
const subjectName = { select: { id: true, name: true, archivedAt: true, deletedAt: true } } as const;

/** Everything the admin user card shows (#35). */
const cardSelect = {
  ...userSelect,
  telegramId: true,
  avatarUrl: true,
  profile: {
    select: {
      university: { select: { id: true, name: true, kind: true } },
      programTerm: { select: { course: true, semester: true, program: { select: { id: true, name: true } } } },
    },
  },
  purchases: {
    select: {
      id: true,
      subject: subjectName,
      amount: true,
      source: true,
      status: true,
      paidAt: true,
      note: true,
      createdBy: person,
      refundedAt: true,
      refundReason: true,
      refundedBy: person,
    },
    orderBy: { paidAt: 'desc' },
  },
  subjectAccess: {
    select: { id: true, subject: subjectName, source: true, purchaseId: true, grantedAt: true, expiresAt: true, revokedAt: true },
    orderBy: { grantedAt: 'desc' },
  },
  actionsAbout: {
    select: { id: true, action: true, admin: person, note: true, details: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  },
} satisfies Prisma.UserSelect;
type CardRow = Prisma.UserGetPayload<{ select: typeof cardSelect }>;
/** BigInt does not go into JSON, so the Telegram id is sent as text. */
export type UserCard = Omit<CardRow, 'telegramId' | 'actionsAbout'> & {
  telegramId: string | null;
  journal: CardRow['actionsAbout'];
};

const LIMIT = 50;

/**
 * Who can change roles (D67, D104): any admin makes a student or an agent an
 * admin, and a student an agent or an agent a student again; only the
 * SUPER_ADMIN takes admin away. Nobody changes a SUPER_ADMIN or their own role.
 * The role is read on every request, so a change works at once.
 */
@Injectable()
export class UsersAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** Up to 50 users, admins first, matching the name, Telegram username or Telegram id. */
  list({ q, role, status }: ListUsers): Promise<AdminUserRow[]> {
    const where: Prisma.UserWhereInput = {
      ...(role === 'ADMIN' ? { role: { in: ['ADMIN', 'SUPER_ADMIN'] } } : role && { role }),
      status: status ?? { not: 'DELETED' },
      ...(q && {
        OR: [
          { displayName: { contains: q, mode: 'insensitive' } },
          { telegramUsername: { contains: q.replace(/^@/, ''), mode: 'insensitive' } },
          ...(/^\d{1,19}$/.test(q) ? [{ telegramId: BigInt(q) }] : []),
        ],
      }),
    };
    return this.prisma.user.findMany({
      where,
      select: listSelect,
      orderBy: [{ role: 'desc' }, { createdAt: 'desc' }],
      take: LIMIT,
    });
  }

  async setRole(actor: Pick<User, 'id' | 'role'>, id: string, { role }: SetRole): Promise<AdminUser> {
    if (actor.id === id) throw new BadRequestException('You cannot change your own role');
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true } }).catch(notFound);
    if (target.role === 'SUPER_ADMIN') throw new ForbiddenException('The super admin role cannot be changed here');
    if (target.role === role) return this.prisma.user.findUniqueOrThrow({ where: { id }, select: userSelect });
    // Taking admin away, to any role, stays with the super admin (D67).
    if (target.role === 'ADMIN' && !isSuperAdmin(actor.role)) {
      throw new ForbiddenException('Only the super admin can remove an admin');
    }
    return this.prisma.$transaction(async (tx) => {
      // An agent keeps no codes when the role goes: unsold ones are taken back first (D104).
      if (target.role === 'AGENT') {
        const held = await tx.activationCode.count({
          where: { agentId: id, redeemedAt: null, revokedAt: null, sales: { none: { cancelledAt: null } } },
        });
        if (held) throw new ConflictException(`The agent still holds ${held} unsold codes; take them back first`);
        // Question rights go with the role; a new agent role starts with none (D108).
        await tx.agentSubject.deleteMany({ where: { agentId: id } });
      }
      // A teacher's subjects go with the role, and pending submissions are withdrawn (D126).
      if (target.role === 'TEACHER') {
        const rows = await tx.teacherSubject.findMany({ where: { teacherId: id }, select: { subjectId: true } });
        await tx.teacherSubject.deleteMany({ where: { teacherId: id } });
        for (const { subjectId } of rows) {
          await logAdminAction(tx, {
            adminId: actor.id,
            action: 'UNASSIGN_TEACHER_SUBJECT',
            targetType: 'users',
            targetId: id,
            targetUserId: id,
            details: { subjectId, reason: 'role' },
          });
        }
        // Assessment grants go with the role too (D131)
        const grants = await tx.assessmentGrant.findMany({ where: { teacherId: id }, select: { subjectId: true } });
        await tx.assessmentGrant.deleteMany({ where: { teacherId: id } });
        for (const { subjectId } of grants) {
          await logAdminAction(tx, {
            adminId: actor.id,
            action: 'UNASSIGN_ASSESSMENT_SUBJECT',
            targetType: 'users',
            targetId: id,
            targetUserId: id,
            details: { subjectId, reason: 'role' },
          });
        }
        await tx.questionSubmission.updateMany({
          where: { teacherId: id, status: 'PENDING' },
          data: { status: 'WITHDRAWN', withdrawnAt: new Date() },
        });
        // A teacher's profile has no programme or term (D128): the next role registers it again.
        await tx.studentProfile.deleteMany({ where: { userId: id, programTermId: null } });
      }
      // A student or agent keeps no Savolchi code or activated PC (D127, D128).
      if (role === 'STUDENT' || role === 'AGENT') await revokeDesktopAccess(tx, id, actor.id);
      const user = await tx.user.update({ where: { id }, data: { role }, select: userSelect });
      await logAdminAction(tx, {
        adminId: actor.id,
        action: 'CHANGE_ROLE',
        targetType: 'users',
        targetId: id,
        targetUserId: id,
        details: { from: target.role, to: role },
      });
      return user;
    });
  }

  async card(id: string): Promise<UserCard> {
    const { telegramId, actionsAbout, ...rest } = await this.prisma.user
      .findUniqueOrThrow({ where: { id }, select: cardSelect })
      .catch(notFound);
    return { ...rest, telegramId: telegramId?.toString() ?? null, journal: actionsAbout };
  }

  /**
   * Blocks the user and closes all their sessions with USER_BLOCKED in one
   * transaction. Same limits as roles (D67): nobody blocks themselves or the
   * super admin, and only the super admin blocks an admin.
   */
  /**
   * Deletes an account by anonymising it (D36): name, username, photo and
   * Telegram id are cleared and sessions closed. Purchases, access and attempts
   * stay for reports; an assessment's ranking leaves DELETED users out. The same Telegram can
   * sign up again as a new user.
   */
  async remove(actor: Pick<User, 'id' | 'role'>, id: string, { note }: Block): Promise<AdminUser> {
    await this.guard(actor, id);
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const user = await tx.user.update({
        where: { id },
        data: { status: 'DELETED', displayName: DELETED_NAME, telegramUsername: null, avatarUrl: null, telegramId: null },
        select: userSelect,
      });
      await revokeDesktopAccess(tx, id, actor.id, now);
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'USER_DELETED' },
      });
      await tx.telegramLoginRequest.deleteMany({ where: { userId: id } });
      await logAdminAction(tx, { adminId: actor.id, action: 'DELETE_USER', targetType: 'users', targetId: id, targetUserId: id, note });
      return user;
    });
  }

  async block(actor: Pick<User, 'id' | 'role'>, id: string, { note }: Block): Promise<AdminUser> {
    const target = await this.guard(actor, id);
    if (target.status === 'BLOCKED') throw new ConflictException('The user is already blocked');
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const user = await tx.user.update({ where: { id }, data: { status: 'BLOCKED' }, select: userSelect });
      await revokeDesktopAccess(tx, id, actor.id, now);
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'USER_BLOCKED' },
      });
      await logAdminAction(tx, { adminId: actor.id, action: 'BLOCK_USER', targetType: 'users', targetId: id, targetUserId: id, note });
      return user;
    });
  }

  async unblock(actor: Pick<User, 'id' | 'role'>, id: string, { note }: Block): Promise<AdminUser> {
    const target = await this.guard(actor, id);
    if (target.status !== 'BLOCKED') throw new ConflictException('The user is not blocked');
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id }, data: { status: 'ACTIVE' }, select: userSelect });
      await logAdminAction(tx, { adminId: actor.id, action: 'UNBLOCK_USER', targetType: 'users', targetId: id, targetUserId: id, note });
      return user;
    });
  }

  private async guard(actor: Pick<User, 'id' | 'role'>, id: string) {
    if (actor.id === id) throw new BadRequestException('You cannot do this to yourself');
    const target = await this.prisma.user
      .findUniqueOrThrow({ where: { id }, select: { role: true, status: true } })
      .catch(notFound);
    if (target.role === 'SUPER_ADMIN') throw new ForbiddenException('The super admin cannot be changed here');
    if (target.status === 'DELETED') throw new ConflictException('The account is deleted');
    if (target.role === 'ADMIN' && !isSuperAdmin(actor.role)) {
      throw new ForbiddenException('Only the super admin can do this to an admin');
    }
    return target;
  }
}

export const DELETED_NAME = "O'chirilgan foydalanuvchi";

const isSuperAdmin = (role: UserRole) => role === 'SUPER_ADMIN';
