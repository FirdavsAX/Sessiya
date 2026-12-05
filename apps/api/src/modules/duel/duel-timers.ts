import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DuelService } from './duel.service.js';

/** A little after the deadline, so the tick never runs a hair too early. */
const SLACK_MS = 50;

/**
 * One in-memory timeout per open Duel, set to its next deadline (invitation,
 * readiness or the current question). Nothing is written while waiting; the
 * timeout only calls `DuelService.tick`. After a restart every open Duel is
 * scheduled again from the deadlines stored in the database, and every read or
 * action also applies an overdue deadline, so a lost timeout cannot leave a
 * Duel stuck. Running two API instances is safe too: ticks lock the Duel row.
 */
@Injectable()
export class DuelTimers implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DuelTimers.name);
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly duels: DuelService) {
    duels.onChange((duelId) => void this.schedule(duelId));
  }

  async onApplicationBootstrap(): Promise<void> {
    for (const id of await this.duels.openDuelIds()) await this.schedule(id);
  }

  onModuleDestroy(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  async schedule(duelId: string): Promise<void> {
    try {
      const at = await this.duels.nextDeadline(duelId);
      clearTimeout(this.timers.get(duelId));
      this.timers.delete(duelId);
      if (!at) return;
      const timer = setTimeout(() => void this.fire(duelId), Math.max(0, at.getTime() - Date.now()) + SLACK_MS);
      timer.unref();
      this.timers.set(duelId, timer);
    } catch (e) {
      this.logger.error(`Could not schedule duel ${duelId}`, e as Error);
    }
  }

  private async fire(duelId: string): Promise<void> {
    this.timers.delete(duelId);
    try {
      // A change re-schedules through onChange; schedule anyway in case nothing was due yet.
      await this.duels.tick(duelId);
      if (!this.timers.has(duelId)) await this.schedule(duelId);
    } catch (e) {
      this.logger.error(`Duel ${duelId} tick failed`, e as Error);
    }
  }
}
