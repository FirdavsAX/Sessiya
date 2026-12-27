import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { SessionsService } from '../auth/sessions.service.js';
import { WsTicketsService } from '../auth/ws-tickets.service.js';
import { DuelService, type DuelChange, type DuelView } from './duel.service.js';

const roomSchema = z.object({ duelId: z.uuid() });

/** Server → client: `duel:state` with the receiver's own state. */
export interface DuelStateEvent {
  changes: DuelChange[];
  state: DuelView;
}

/** Ack of `duel:join-room` / `duel:sync`. */
export type DuelRoomAck = { state: DuelView } | { error: string };

const room = (duelId: string) => `duel:${duelId}`;

/**
 * Real-time side of the Duel (#63, docs/10). The browser connects straight to
 * the API, not through the /api rewrite, so it authenticates with a one-time
 * ws-ticket (D52) in `auth.ticket`; on every reconnect the client asks for a
 * new ticket. A socket joins only rooms of Duels its user plays.
 *
 * Client → server: `duel:join-room` and `duel:sync` ({ duelId }), answered by
 * ack with the full state. Actions (ready, answer, exit) are REST calls, so
 * they have one path, the session cookie and the usual validation.
 * Server → client: `duel:state` after each committed change. The state is
 * rendered for each receiver, so a hidden answer never leaves the server, and
 * it is complete, so a repeated or missed event needs no special handling.
 */
@WebSocketGateway({ namespace: '/duel' })
export class DuelGateway implements OnGatewayInit {
  private readonly logger = new Logger(DuelGateway.name);
  /** Changes not sent yet, by Duel; an entry exists while its broadcast runs. */
  private readonly unsent = new Map<string, DuelChange[]>();
  @WebSocketServer() private server!: Namespace;

  constructor(
    private readonly tickets: WsTicketsService,
    private readonly sessions: SessionsService,
    private readonly duels: DuelService,
  ) {
    duels.onChange((duelId, changes) => void this.broadcast(duelId, changes));
  }

  afterInit(server: Namespace): void {
    server.use((socket, next) => {
      const ticket: unknown = socket.handshake.auth?.ticket;
      if (typeof ticket !== 'string' || ticket.length > 100) return next(new Error('Unauthorized'));
      this.tickets.consume(ticket).then(
        (auth) => {
          if (!auth) return next(new Error('Unauthorized'));
          socket.data.userId = auth.user.id;
          socket.data.sessionId = auth.sessionId;
          next();
        },
        () => next(new Error('Unauthorized')),
      );
    });
  }

  @SubscribeMessage('duel:join-room')
  joinRoom(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<DuelRoomAck> {
    return this.enter(socket, body);
  }

  /** Same as join-room: used after a reconnect to get the current state. */
  @SubscribeMessage('duel:sync')
  sync(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<DuelRoomAck> {
    return this.enter(socket, body);
  }

  private async enter(socket: Socket, body: unknown): Promise<DuelRoomAck> {
    const parsed = roomSchema.safeParse(body);
    if (!parsed.success) return { error: 'Invalid duelId' };
    const userId = socket.data.userId as string;
    if (!(await this.stillSignedIn(socket))) return { error: 'Unauthorized' };
    try {
      // view() throws "not found" for anyone who is not a player of this Duel.
      const state = await this.duels.view(userId, parsed.data.duelId);
      await socket.join(room(parsed.data.duelId));
      return { state };
    } catch {
      return { error: 'Duel topilmadi' };
    }
  }

  /**
   * The ticket is checked once, at the handshake. After a logout, a block or
   * the session limit the socket gets nothing more and is closed (D115).
   */
  private async stillSignedIn(socket: { data: Record<string, unknown>; disconnect: (close?: boolean) => unknown }): Promise<boolean> {
    const auth = await this.sessions.validateById(socket.data.sessionId as string);
    if (auth && auth.user.id === socket.data.userId) return true;
    socket.disconnect(true);
    return false;
  }

  /**
   * One broadcast at a time per Duel, so states leave in the order they were
   * read. Changes that come meanwhile go out together with the next state.
   */
  private async broadcast(duelId: string, changes: DuelChange[]): Promise<void> {
    if (changes.every((c) => c === 'created')) return;
    const running = this.unsent.get(duelId);
    if (running) {
      running.push(...changes);
      return;
    }
    const queue = [...changes];
    this.unsent.set(duelId, queue);
    try {
      while (queue.length) await this.send(duelId, queue.splice(0));
    } finally {
      this.unsent.delete(duelId);
    }
  }

  private async send(duelId: string, changes: DuelChange[]): Promise<void> {
    // An accepted answer reaches the opponent only as `current.opponentAnswered`
    // in their own state, never the answer itself.
    try {
      const sockets = await this.server.in(room(duelId)).fetchSockets();
      if (!sockets.length) return;
      const [views, signedIn] = await Promise.all([
        this.duels.viewsForPlayers(duelId),
        Promise.all(sockets.map((s) => this.stillSignedIn(s))),
      ]);
      sockets.forEach((s, i) => {
        const state = views.get(s.data.userId as string);
        if (state && signedIn[i]) s.emit('duel:state', { changes, state } satisfies DuelStateEvent);
      });
    } catch (e) {
      this.logger.error(`Broadcast for duel ${duelId} failed`, e as Error);
    }
  }
}
