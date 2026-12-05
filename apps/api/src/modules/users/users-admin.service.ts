import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma, User, UserRole } from '../../generated/prisma/client.js';
import { notFound } from '../../prisma/prisma-errors.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { logAdminAction } from '../access/admin-journal.js';

export const listUsersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['STUDENT', 'ADMIN', 'SUPER_ADMIN']).optional(),
});
export const setRoleSchema = z.object({ role: z.enum(['STUDENT', 'ADMIN']) });

export type ListUsers = z.infer<typeof listUsersSchema>;
export type SetRole = z.infer<typeof setRoleSchema>;

const userSelect = {
  id: true,
  displayName: true,
  telegramUsername: true,
  role: true,
  createdAt: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;
export type AdminUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

const LIMIT = 50;

/**
 * Who can change roles (D67): any admin makes a student an admin; only the
 * SUPER_ADMIN takes admin away. Nobody changes a SUPER_ADMIN or their own role.
 * The role is read on every request, so a change works at once.
 */
@Injectable()
export class UsersAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** Up to 50 users, admins first, matching the name or Telegram username. */
  list({ q, role }: ListUsers): Promise<AdminUser[]> {
    const where: Prisma.UserWhereInput = {
      ...(role && { role }),
      ...(q && {
        OR: [
          { displayName: { contains: q, mode: 'insensitive' } },
          { telegramUsername: { contains: q.replace(/^@/, ''), mode: 'insensitive' } },
        ],
      }),
    };
    return this.prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: [{ role: 'desc' }, { createdAt: 'desc' }],
      take: LIMIT,
    });
  }

  async setRole(actor: Pick<User, 'id' | 'role'>, id: string, { role }: SetRole): Promise<AdminUser> {
    if (actor.id === id) throw new BadRequestException('You cannot change your own role');
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true } }).catch(notFound);
    if (target.role === 'SUPER_ADMIN') throw new ForbiddenException('The super admin role cannot be changed here');
    if (target.role === role) return this.prisma.user.findUniqueOrThrow({ where: { id }, select: userSelect });
    if (role === 'STUDENT' && !isSuperAdmin(actor.role)) {
      throw new ForbiddenException('Only the super admin can remove an admin');
    }
    return this.prisma.$transaction(async (tx) => {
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
}

const isSuperAdmin = (role: UserRole) => role === 'SUPER_ADMIN';
