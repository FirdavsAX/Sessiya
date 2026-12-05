import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WS_TICKET_TTL_MS, hashSessionToken, newSessionToken } from './session-token.js';
import { SessionsService, type AuthContext } from './sessions.service.js';

/**
 * Short-lived, one-time tickets for the Duel Socket.IO connection (D52).
 * The socket goes straight to the API, not through the /api rewrite, so it
 * has no session cookie: the page asks for a ticket over the rewrite and
 * hands it over in the socket handshake.
 */
@Injectable()
export class WsTicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  async issue(sessionId: string, now = new Date()): Promise<{ ticket: string; expiresAt: Date }> {
    const ticket = newSessionToken();
    const expiresAt = new Date(now.getTime() + WS_TICKET_TTL_MS);
    await this.prisma.$transaction([
      // Keep the table small: a session's used or expired tickets are no longer needed.
      this.prisma.wsTicket.deleteMany({ where: { sessionId, OR: [{ usedAt: { not: null } }, { expiresAt: { lte: now } }] } }),
      this.prisma.wsTicket.create({ data: { sessionId, ticketHash: hashSessionToken(ticket), createdAt: now, expiresAt } }),
    ]);
    return { ticket, expiresAt };
  }

  /**
   * Spends a ticket and returns its session's user, or null when the ticket is
   * unknown, used, expired, or its session is no longer valid (logout, limit,
   * blocked user). The conditional update lets only one of two parallel
   * handshakes with the same ticket through.
   */
  async consume(ticket: string, now = new Date()): Promise<AuthContext | null> {
    const ticketHash = hashSessionToken(ticket);
    const spent = await this.prisma.wsTicket.updateMany({
      where: { ticketHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (spent.count !== 1) return null;
    const row = await this.prisma.wsTicket.findUniqueOrThrow({ where: { ticketHash }, select: { sessionId: true } });
    return this.sessions.validateById(row.sessionId, now);
  }
}
