import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { User } from '../../generated/prisma/client.js';
import { LAST_USED_UPDATE_MS, MAX_ACTIVE_SESSIONS, hashSessionToken, newSessionToken, sessionTtlMs } from './session-token.js';

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthContext {
  sessionId: string;
  user: User;
}

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Opens a session. The user row is locked so that parallel logins of the
   * same user are serialised and never leave more than 3 active sessions;
   * the least recently used ones are revoked (D9, D35). An admin's session
   * lives a day, everyone else's 30 days (D113).
   */
  async create(userId: string, meta: SessionMeta, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
    const token = newSessionToken();

    const expiresAt = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ role: string }[]>`SELECT role::text AS role FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const expiresAt = new Date(now.getTime() + sessionTtlMs(locked?.role ?? 'STUDENT'));

      const active = await tx.session.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { lastUsedAt: 'asc' },
        select: { id: true },
      });
      const excess = active.length - (MAX_ACTIVE_SESSIONS - 1);
      if (excess > 0) {
        await tx.session.updateMany({
          where: { id: { in: active.slice(0, excess).map((s) => s.id) } },
          data: { revokedAt: now, revokeReason: 'SESSION_LIMIT' },
        });
      }

      await tx.session.create({
        data: {
          userId,
          tokenHash: hashSessionToken(token),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          createdAt: now,
          lastUsedAt: now,
          expiresAt,
        },
      });
      return expiresAt;
    });

    return { token, expiresAt };
  }

  /**
   * Returns the session's user, or null if the token is unknown, revoked,
   * expired or the user is blocked. A session made before its user became an
   * admin ends a day after its creation, like an admin's own (D113).
   */
  async validate(token: string, now = new Date()): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: true },
    });
    if (!session || !isLive(session, now)) return null;

    if (now.getTime() - session.lastUsedAt.getTime() >= LAST_USED_UPDATE_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: now } });
    }
    return { sessionId: session.id, user: session.user };
  }

  /** Like validate(), for a session already known by id (Duel ws-ticket, D52). */
  async validateById(sessionId: string, now = new Date()): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { user: true } });
    if (!session || !isLive(session, now)) return null;
    return { sessionId: session.id, user: session.user };
  }

  async revoke(sessionId: string, now = new Date()): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revokeReason: 'LOGOUT' },
    });
  }
}

/** Not revoked, not expired (by its date or its user's role), and the user is active. */
function isLive(
  session: { revokedAt: Date | null; expiresAt: Date; createdAt: Date; user: Pick<User, 'status' | 'role'> },
  now: Date,
): boolean {
  if (session.revokedAt || session.user.status !== 'ACTIVE') return false;
  const end = Math.min(session.expiresAt.getTime(), session.createdAt.getTime() + sessionTtlMs(session.user.role));
  return end > now.getTime();
}
