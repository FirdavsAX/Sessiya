import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DuelService } from './duel.service.js';

/** A little after the deadline, so the tick never runs a hair too early. */
const SLACK_MS = 50;
/** After a failed tick (the database was away) the timer tries again this much later. */
const RETRY_MS = 5_000;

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
  /** Set at shutdown: a schedule still waiting for the database sets no new timer. */
  private stopped = false;

  constructor(private readonly duels: DuelService) {
    duels.onChange((duelId, changes) => {
      // These two move no deadline
      if (this.timers.has(duelId) && changes.every((c) => c === 'answer-accepted' || c === 'ready-updated')) return;
      void this.schedule(duelId);
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    await Promise.all((await this.duels.openDuelIds()).map((id) => this.schedule(id)));
  }

  onModuleDestroy(): void {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  async schedule(duelId: string): Promise<void> {
    try {
      const at = await this.duels.nextDeadline(duelId);
      if (at) this.set(duelId, Math.max(0, at.getTime() - Date.now()) + SLACK_MS);
      else this.clear(duelId);
    } catch (e) {
      this.logger.error(`Could not schedule duel ${duelId}`, e as Error);
      if (!this.timers.has(duelId)) this.set(duelId, RETRY_MS);
    }
  }

  private clear(duelId: string): void {
    clearTimeout(this.timers.get(duelId));
    this.timers.delete(duelId);
  }

  private set(duelId: string, delayMs: number): void {
    this.clear(duelId);
    if (this.stopped) return;
    const timer = setTimeout(() => void this.fire(duelId), delayMs);
    timer.unref();
    this.timers.set(duelId, timer);
  }

  private async fire(duelId: string): Promise<void> {
    this.timers.delete(duelId);
    try {
      // A change re-schedules through onChange; without one, nothing was due yet.
      if (!(await this.duels.tick(duelId))) await this.schedule(duelId);
    } catch (e) {
      this.logger.error(`Duel ${duelId} tick failed`, e as Error);
      this.set(duelId, RETRY_MS);
    }
  }
}
