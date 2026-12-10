import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { User } from '../../generated/prisma/client.js';
import { deviceLabel } from './device-label.js';
import { LAST_USED_UPDATE_MS, MAX_ACTIVE_SESSIONS, hashSessionToken, newSessionToken, sessionTtlMs } from './session-token.js';

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
  /**
   * The Telegram login request this session comes from. Sessions of one
   * login (the polling page and the bot's button, D102) share one of the
   * 3 device slots and are closed together (D35).
   */
  loginId?: string;
}

export interface AuthContext {
  sessionId: string;
  user: User;
}

/** One row of the student's "Qurilmalarim" list (docs/04 §2). */
export interface DeviceView {
  id: string;
  /** "Chrome · Windows", from the stored User-Agent. */
  device: string;
  createdAt: string;
  lastUsedAt: string;
  /** The session making this request. */
  current: boolean;
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  /** Devices whose sessions this login closed because of the 3-device limit (D35). */
  evicted: string[];
}

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Opens a session. The user row is locked so that parallel logins of the
   * same user are serialised and never leave more than 3 active devices;
   * the least recently used ones are revoked (D9, D35). A device is one
   * login: sessions with the same `loginId` count once, by their latest use,
   * and a session joining a login already counted takes no new slot. An admin's session
   * lives a day, everyone else's 30 days (D113).
   */
  async create(userId: string, meta: SessionMeta, now = new Date()): Promise<CreatedSession> {
    const token = newSessionToken();

    const { expiresAt, evicted } = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ role: string }[]>`SELECT role::text AS role FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const expiresAt = new Date(now.getTime() + sessionTtlMs(locked?.role ?? 'STUDENT'));

      const active = await tx.session.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true, userAgent: true, lastUsedAt: true, loginId: true },
      });
      const closed = sessionsOverLimit(active, meta.loginId);
      if (closed.length > 0) {
        await tx.session.updateMany({
          where: { id: { in: closed.map((s) => s.id) } },
          data: { revokedAt: now, revokeReason: 'SESSION_LIMIT' },
        });
      }

      await tx.session.create({
        data: {
          userId,
          tokenHash: hashSessionToken(token),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          loginId: meta.loginId,
          createdAt: now,
          lastUsedAt: now,
          expiresAt,
        },
      });
      return { expiresAt, evicted: [...new Set(closed.map((s) => deviceLabel(s.userAgent ?? undefined)))] };
    });

    return { token, expiresAt, evicted };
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

  /**
   * The user's live sessions, most recently used first, for "Qurilmalarim".
   * Only the device label is shown: the IP address and full User-Agent stay
   * on the server.
   */
  async list(auth: AuthContext, now = new Date()): Promise<DeviceView[]> {
    const rows = await this.prisma.session.findMany({
      where: { userId: auth.user.id, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: 'desc' },
      include: { user: { select: { status: true, role: true } } },
    });
    return rows
      .filter((s) => isLive(s, now))
      .map((s) => ({
        id: s.id,
        device: deviceLabel(s.userAgent ?? undefined),
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        current: s.id === auth.sessionId,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  /**
   * Signs one of the user's other devices out. Someone else's session, an
   * unknown id or one already closed is "not found", so ids cannot be probed.
   * The current device signs out with logout instead.
   */
  async revokeOwn(auth: AuthContext, sessionId: string, now = new Date()): Promise<void> {
    if (sessionId === auth.sessionId) throw new NotFoundException('Use logout for this device');
    const { count } = await this.prisma.session.updateMany({
      where: { id: sessionId, userId: auth.user.id, revokedAt: null },
      data: { revokedAt: now, revokeReason: 'REVOKED_BY_USER' },
    });
    if (count === 0) throw new NotFoundException('Session not found');
  }

  /** "Boshqa qurilmalardan chiqish": closes every session but this one. */
  async revokeOthers(auth: AuthContext, now = new Date()): Promise<number> {
    const { count } = await this.prisma.session.updateMany({
      where: { userId: auth.user.id, revokedAt: null, expiresAt: { gt: now }, id: { not: auth.sessionId } },
      data: { revokedAt: now, revokeReason: 'REVOKED_BY_USER' },
    });
    return count;
  }

  async revoke(sessionId: string, now = new Date()): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revokeReason: 'LOGOUT' },
    });
  }
}

type ActiveSession = { id: string; userAgent: string | null; lastUsedAt: Date; loginId: string | null };

/**
 * The sessions to close before opening one more from login `loginId` (D35):
 * sessions are grouped by login (a session without one is its own device),
 * the new session's own login needs no new slot, and the least recently used
 * devices go until MAX_ACTIVE_SESSIONS - 1 others are left.
 */
export function sessionsOverLimit(active: ActiveSession[], loginId?: string): ActiveSession[] {
  const devices = new Map<string, ActiveSession[]>();
  for (const s of active) {
    const key = s.loginId ?? `session:${s.id}`;
    if (key === loginId) continue;
    devices.set(key, [...(devices.get(key) ?? []), s]);
  }
  const lastUsed = (group: ActiveSession[]) => Math.max(...group.map((s) => s.lastUsedAt.getTime()));
  const byAge = [...devices.values()].sort((a, b) => lastUsed(a) - lastUsed(b));
  return byAge.slice(0, Math.max(0, byAge.length - (MAX_ACTIVE_SESSIONS - 1))).flat();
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
