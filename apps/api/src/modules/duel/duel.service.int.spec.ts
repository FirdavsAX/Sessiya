// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadRequestException, ConflictException, ForbiddenException, GoneException, NotFoundException } from '@nestjs/common';
import { DbFixture } from '../../test/db-fixtures.js';
import { AccessService } from '../access/access.service.js';
import { INVITE_TTL_MS, QUESTION_TIME_MS, READY_TTL_MS } from './duel-rules.js';
import { DuelService, type DuelView } from './duel.service.js';

const url = process.env.TEST_DATABASE_URL;
/** A full 25-question match is ~100 queries; CI's database is slower than a laptop's. */
const PLAY_TIMEOUT = 30_000;

describe.skipIf(!url)('DuelService (database)', () => {
  let db: DbFixture;
  let other: DbFixture;
  let svc: DuelService;

  beforeAll(() => {
    db = new DbFixture(url!);
    other = new DbFixture(url!);
    svc = new DuelService(db.prisma, new AccessService(db.prisma));
  });
  afterAll(async () => {
    // The other university's students hold access to this fixture's subjects: remove them first.
    await other.cleanup();
    await db.cleanup();
  });

  const at = (base: Date, ms: number) => new Date(base.getTime() + ms);

  /** A listed subject with `count` published questions (every 5th multiple-choice). */
  async function subjectWith(count = 25) {
    const subject = await db.subject('Duel', 50_000, true);
    for (let i = 1; i <= count; i++) {
      await db.question(subject.id, i, i % 5 === 0 ? [true, true, false, false] : [true, false, false, false]);
    }
    return subject;
  }

  /** Creator from this fixture's university, opponent from another university; both own the subject. */
  async function players(subjectId: string) {
    const [a, b] = await Promise.all([db.user('STUDENT', 'A'), other.user('STUDENT', 'B')]);
    await Promise.all([db.profile(a.id), other.profile(b.id), db.grant(a.id, subjectId), db.grant(b.id, subjectId)]);
    return { a, b };
  }

  async function readyMatch(count = 25) {
    const subject = await subjectWith(count);
    const { a, b } = await players(subject.id);
    const t0 = new Date();
    const created = await svc.create(a.id, subject.id, t0);
    await svc.join(b.id, created.inviteCode, at(t0, 1000));
    return { subject, a, b, t0, duelId: created.id, code: created.inviteCode };
  }

  async function startedMatch() {
    const m = await readyMatch();
    const start = at(m.t0, 2000);
    await svc.ready(m.a.id, m.duelId, start);
    const view = await svc.ready(m.b.id, m.duelId, start);
    return { ...m, start, view };
  }

  /** Correct option ids of the current question, read from the database (the view never has them). */
  async function correctOf(view: DuelView): Promise<string[]> {
    const ids = view.current!.options.map((o) => o.id);
    const rows = await db.prisma.questionOption.findMany({ where: { id: { in: ids }, isCorrect: true }, select: { id: true } });
    return rows.map((r) => r.id);
  }
  const wrongOf = async (view: DuelView) => {
    const correct = new Set(await correctOf(view));
    return [view.current!.options.find((o) => !correct.has(o.id))!.id];
  };

  // ─────────────────────────── Invitation ───────────────────────────

  describe('invitation', () => {
    it('creates a 10-minute invitation with an unguessable code', async () => {
      const subject = await subjectWith();
      const { a } = await players(subject.id);
      const now = new Date();
      const d = await svc.create(a.id, subject.id, now);
      expect(d.inviteCode).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(d.inviteExpiresAt.getTime() - now.getTime()).toBe(INVITE_TTL_MS);
      const view = await svc.view(a.id, d.id, now);
      expect(view.status).toBe('WAITING_FOR_OPPONENT');
      expect(view.inviteCode).toBe(d.inviteCode);
      expect((await svc.invitation(d.inviteCode, now)).open).toBe(true);
    });

    it('needs subject access (samples are not enough) and 25 published questions', async () => {
      const subject = await subjectWith();
      const outsider = await db.user();
      await expect(svc.create(outsider.id, subject.id)).rejects.toBeInstanceOf(ForbiddenException);

      const small = await subjectWith(24);
      const { a } = await players(small.id);
      await expect(svc.create(a.id, small.id)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets one student from another university join; the Duel becomes READY with a 2-minute deadline', async () => {
      const { a, b, t0, duelId } = await readyMatch();
      const pa = await db.prisma.studentProfile.findUniqueOrThrow({ where: { userId: a.id } });
      const pb = await db.prisma.studentProfile.findUniqueOrThrow({ where: { userId: b.id } });
      expect(pa.universityId).not.toBe(pb.universityId);
      const view = await svc.view(b.id, duelId, at(t0, 1000));
      expect(view.status).toBe('READY');
      expect(view.you).toBe('PLAYER_TWO');
      expect(view.inviteCode).toBeNull();
      expect(view.readyDeadlineAt!.getTime() - at(t0, 1000).getTime()).toBe(READY_TTL_MS);
    });

    it('rejects a second opponent, a repeated join, the creator and an outsider', async () => {
      const { subject, a, b, code, t0 } = await readyMatch();
      const third = await db.user();
      await db.grant(third.id, subject.id);
      await expect(svc.join(third.id, code, at(t0, 2000))).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.join(b.id, code, at(t0, 2000))).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.join(a.id, code, at(t0, 2000))).rejects.toBeInstanceOf(BadRequestException);
      await expect(svc.view(third.id, (await svc.invitation(code)).duelId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a joiner without the subject', async () => {
      const subject = await subjectWith();
      const { a } = await players(subject.id);
      const d = await svc.create(a.id, subject.id);
      const noAccess = await db.user();
      await expect(svc.join(noAccess.id, d.inviteCode)).rejects.toBeInstanceOf(ForbiddenException);
      expect((await svc.view(a.id, d.id)).status).toBe('WAITING_FOR_OPPONENT');
    });

    it('cancels an expired invitation, which cannot be claimed', async () => {
      const subject = await subjectWith();
      const { a, b } = await players(subject.id);
      const t0 = new Date();
      const d = await svc.create(a.id, subject.id, t0);
      await expect(svc.join(b.id, d.inviteCode, at(t0, INVITE_TTL_MS))).rejects.toBeInstanceOf(GoneException);
      const view = await svc.view(a.id, d.id, at(t0, INVITE_TTL_MS));
      expect(view).toMatchObject({ status: 'CANCELLED', cancelReason: 'INVITE_EXPIRED', result: null });
    });

    it('lets exactly one of two parallel joins claim the invitation', async () => {
      const subject = await subjectWith();
      const { a, b } = await players(subject.id);
      const c = await db.user();
      await db.grant(c.id, subject.id);
      const d = await svc.create(a.id, subject.id);
      const results = await Promise.allSettled([svc.join(b.id, d.inviteCode), svc.join(c.id, d.inviteCode)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const row = await db.prisma.duel.findUniqueOrThrow({ where: { id: d.id } });
      expect([b.id, c.id]).toContain(row.opponentId);
    });
  });

  // ─────────────────────────── Readiness ───────────────────────────

  describe('readiness', () => {
    it('starts only when both are ready', async () => {
      const { a, b, duelId, t0 } = await readyMatch();
      const one = await svc.ready(a.id, duelId, at(t0, 2000));
      expect(one.status).toBe('READY');
      expect(one.current).toBeNull();
      expect(await db.prisma.duelQuestion.count({ where: { duelId } })).toBe(0);
      const both = await svc.ready(b.id, duelId, at(t0, 3000));
      expect(both.status).toBe('IN_PROGRESS');
      expect(both.current!.position).toBe(1);
      expect(both.current!.deadlineAt.getTime() - at(t0, 3000).getTime()).toBe(QUESTION_TIME_MS);
    });

    it('cancels after 2 minutes when a player is not ready; a cancelled Duel cannot start', async () => {
      const { a, b, duelId, t0 } = await readyMatch();
      await svc.ready(a.id, duelId, at(t0, 2000));
      const late = at(t0, 1000 + READY_TTL_MS);
      await svc.tick(duelId, late);
      const view = await svc.view(a.id, duelId, late);
      expect(view).toMatchObject({ status: 'CANCELLED', cancelReason: 'READY_TIMEOUT', result: null, outcome: null });
      await expect(svc.ready(b.id, duelId, late)).rejects.toBeInstanceOf(ConflictException);
    });

    it('the creator can call it off before the start; the opponent cannot; a started Duel cannot be called off', async () => {
      const subject = await subjectWith();
      const { a, b } = await players(subject.id);
      const waiting = await svc.create(a.id, subject.id);
      expect(await svc.cancelByCreator(a.id, waiting.id)).toMatchObject({ status: 'CANCELLED', cancelReason: 'CREATOR_CANCELLED', result: null });
      await expect(svc.join(b.id, waiting.inviteCode)).rejects.toBeInstanceOf(ConflictException);

      const m = await readyMatch();
      await expect(svc.cancelByCreator(m.b.id, m.duelId, at(m.t0, 2000))).rejects.toBeInstanceOf(ForbiddenException);
      expect(await svc.cancelByCreator(m.a.id, m.duelId, at(m.t0, 2000))).toMatchObject({ status: 'CANCELLED', pointsAwarded: null });

      const g = await startedMatch();
      await expect(svc.cancelByCreator(g.a.id, g.duelId, g.start)).rejects.toBeInstanceOf(ConflictException);
    });

    it('cancels at start when the subject no longer has 25 published questions', async () => {
      const { subject, a, b, duelId, t0 } = await readyMatch();
      const q = await db.prisma.question.findFirstOrThrow({ where: { subjectId: subject.id } });
      await db.prisma.question.update({ where: { id: q.id }, data: { status: 'ARCHIVED' } });
      await svc.ready(a.id, duelId, at(t0, 2000));
      const view = await svc.ready(b.id, duelId, at(t0, 2000));
      expect(view).toMatchObject({ status: 'CANCELLED', cancelReason: 'NOT_ENOUGH_QUESTIONS' });
    });
  });

  // ─────────────────────────── Questions ───────────────────────────

  describe('questions', () => {
    it('fixes 25 distinct questions with the same order and option order for both players', async () => {
      const { a, b, duelId, start } = await startedMatch();
      const rows = await db.prisma.duelQuestion.findMany({ where: { duelId }, orderBy: { position: 'asc' } });
      expect(rows).toHaveLength(25);
      expect(new Set(rows.map((r) => r.questionId)).size).toBe(25);
      const va = await svc.view(a.id, duelId, start);
      const vb = await svc.view(b.id, duelId, start);
      expect(va.current).toEqual(vb.current);
      expect(JSON.stringify(va)).not.toContain('isCorrect');
      expect(va.current).not.toHaveProperty('correctOptionIds');
    });
  });

  // ─────────────────────────── Answers ───────────────────────────

  describe('answers', () => {
    it('accepts one final answer, hides it from the opponent, and rejects changes', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      const correct = await correctOf(view);
      const mine = await svc.answer(a.id, duelId, { position: 1, optionIds: correct }, at(start, 4000));
      expect(mine.current!.position).toBe(1);
      expect(mine.current!.yourAnswer).toEqual(correct);
      expect(mine.revealed).toHaveLength(0);
      expect(mine.current!.opponentAnswered).toBe(false);

      const theirs = await svc.view(b.id, duelId, at(start, 4000));
      expect(theirs.current!.yourAnswer).toBeNull();
      // Only the fact that A answered, as the design's "javob tanladi".
      expect(theirs.current!.opponentAnswered).toBe(true);
      expect(theirs.revealed).toHaveLength(0);
      expect(JSON.stringify(theirs)).not.toContain('correctOptionIds');
      expect(JSON.stringify(theirs)).not.toContain('responseMs');

      await expect(svc.answer(a.id, duelId, { position: 1, optionIds: correct }, at(start, 5000))).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.answer(a.id, duelId, { position: 1, optionIds: await wrongOf(view) }, at(start, 5000))).rejects.toBeInstanceOf(ConflictException);
      expect(await db.prisma.duelAnswer.count({ where: { duelId, userId: a.id } })).toBe(1);
    });

    it('rejects a late answer, a foreign option, another question and a non-player', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      const outsider = await db.user();
      const foreign = (await db.prisma.questionOption.findFirstOrThrow({ where: { id: { notIn: view.current!.options.map((o) => o.id) } } })).id;
      await expect(svc.answer(a.id, duelId, { position: 1, optionIds: [foreign] }, at(start, 1000))).rejects.toBeInstanceOf(BadRequestException);
      await expect(svc.answer(a.id, duelId, { position: 2, optionIds: await correctOf(view) }, at(start, 1000))).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.answer(outsider.id, duelId, { position: 1, optionIds: await correctOf(view) }, at(start, 1000))).rejects.toBeInstanceOf(NotFoundException);
      // At the deadline the answer is late; the same call closes the question.
      await expect(svc.answer(b.id, duelId, { position: 1, optionIds: await correctOf(view) }, at(start, QUESTION_TIME_MS))).rejects.toBeInstanceOf(ConflictException);
      const after = await svc.view(b.id, duelId, at(start, QUESTION_TIME_MS));
      expect(after.current!.position).toBe(2);
      expect(after.revealed[0]).toMatchObject({ you: null, opponent: null });
    });

    it('reveals at once when both answered and starts the next question with a fresh 30 seconds', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      const correct = await correctOf(view);
      const wrong = await wrongOf(view);
      await svc.answer(a.id, duelId, { position: 1, optionIds: correct }, at(start, 3000));
      const t = at(start, 7000);
      const res = await svc.answer(b.id, duelId, { position: 1, optionIds: wrong }, t);
      expect(res.current!.position).toBe(2);
      expect(res.current!.startedAt).toEqual(t);
      expect(res.current!.deadlineAt.getTime() - t.getTime()).toBe(QUESTION_TIME_MS);
      expect(res.revealed[0]).toMatchObject({
        position: 1,
        correctOptionIds: expect.arrayContaining(correct),
        you: { optionIds: wrong, isCorrect: false, responseMs: 7000 },
        opponent: { optionIds: correct, isCorrect: true, responseMs: 3000 },
      });
    });

    it('at the deadline an unanswered player counts as incorrect; both unanswered too', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      await svc.answer(a.id, duelId, { position: 1, optionIds: await correctOf(view) }, at(start, 3000));
      const d1 = at(start, QUESTION_TIME_MS);
      await svc.tick(duelId, d1);
      const v = await svc.view(b.id, duelId, d1);
      expect(v.revealed[0]).toMatchObject({ you: null, opponent: { isCorrect: true } });
      expect(v.current!.position).toBe(2);

      const d2 = at(d1, QUESTION_TIME_MS);
      await svc.tick(duelId, d2);
      const w = await svc.view(a.id, duelId, d2);
      expect(w.revealed[1]).toMatchObject({ you: null, opponent: null });
      expect(w.revealed[1]!.correctOptionIds.length).toBeGreaterThan(0);
      expect(w.current!.position).toBe(3);
    });

    it('a duplicate submission race stores one answer; both players at once advance exactly once', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      const correct = await correctOf(view);
      const t = at(start, 2000);
      const dup = await Promise.allSettled([
        svc.answer(a.id, duelId, { position: 1, optionIds: correct }, t),
        svc.answer(a.id, duelId, { position: 1, optionIds: correct }, t),
      ]);
      expect(dup.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

      const v2 = await svc.answer(b.id, duelId, { position: 1, optionIds: correct }, t);
      const c2 = await correctOf(v2);
      await Promise.all([
        svc.answer(a.id, duelId, { position: 2, optionIds: c2 }, at(t, 1000)),
        svc.answer(b.id, duelId, { position: 2, optionIds: c2 }, at(t, 1000)),
        svc.tick(duelId, at(t, 1000)),
      ]);
      const row = await db.prisma.duel.findUniqueOrThrow({ where: { id: duelId } });
      expect(row.currentPosition).toBe(3);
      expect(await db.prisma.duelAnswer.count({ where: { duelId } })).toBe(4);
    });
  });

  // ─────────────────────────── Reconnect ───────────────────────────

  describe('reconnect', () => {
    it('the timer runs on while away; the state comes back with the own answer and no hidden answer', async () => {
      const { a, b, duelId, start, view } = await startedMatch();
      const correct = await correctOf(view);
      await svc.answer(b.id, duelId, { position: 1, optionIds: correct }, at(start, 1000));
      // A is away; nothing happens until the deadline, then the Duel moves on without A.
      const back = await svc.view(a.id, duelId, at(start, QUESTION_TIME_MS + 5000));
      expect(back.status).toBe('IN_PROGRESS');
      expect(back.current!.position).toBe(2);
      expect(back.revealed[0]).toMatchObject({ you: null, opponent: { isCorrect: true } });

      // B answers question 2 and drops; B's answer stays, A cannot see it.
      const t = at(start, QUESTION_TIME_MS + 6000);
      const c2 = await correctOf(back);
      await svc.answer(b.id, duelId, { position: 2, optionIds: c2 }, t);
      const seenByA = await svc.view(a.id, duelId, t);
      expect(seenByA.current!.yourAnswer).toBeNull();
      expect(seenByA.revealed).toHaveLength(1);
      const bBack = await svc.view(b.id, duelId, at(t, 2000));
      expect(bBack.current).toMatchObject({ position: 2, yourAnswer: c2 });
      expect(bBack.current!.deadlineAt).toEqual(seenByA.current!.deadlineAt);
    });
  });

  // ─────────────────────────── Result ───────────────────────────

  /** Plays all 25: `plan(position)` says whether A and B answer correctly and after how many ms. */
  async function play(m: Awaited<ReturnType<typeof startedMatch>>, plan: (p: number) => { a: [boolean, number] | null; b: [boolean, number] | null }) {
    let view = m.view;
    let t = m.start;
    for (let p = 1; p <= 25; p++) {
      expect(view.current!.position).toBe(p);
      const qStart = view.current!.startedAt;
      const right = await correctOf(view);
      const wrong = await wrongOf(view);
      const step = plan(p);
      const moves = (
        [
          [m.a.id, step.a],
          [m.b.id, step.b],
        ] as const
      )
        .filter(([, s]) => s)
        .sort((x, y) => x[1]![1] - y[1]![1]);
      for (const [uid, s] of moves) {
        t = at(qStart, s![1]);
        view = await svc.answer(uid, m.duelId, { position: p, optionIds: s![0] ? right : wrong }, t);
      }
      if (moves.length < 2) {
        t = at(qStart, QUESTION_TIME_MS);
        await svc.tick(m.duelId, t);
      }
      view = await svc.view(m.a.id, m.duelId, t);
      if (p < 25) expect(view.status).toBe('IN_PROGRESS');
    }
    return { view, t };
  }

  describe('result', () => {
    it('more correct answers wins, only after all 25 questions', async () => {
      const m = await startedMatch();
      // A: 17 correct, B: 14 correct.
      const { view } = await play(m, (p) => ({ a: [p <= 17, 5000], b: [p <= 14, 1000] }));
      expect(view).toMatchObject({ status: 'COMPLETED', result: 'PLAYER_ONE_WON', outcome: 'WON' });
      expect(view.score).toEqual({ you: { correct: 17, correctMs: 17 * 5000 }, opponent: { correct: 14, correctMs: 14 * 1000 } });
      // Only the winner gets points: 2.4 per own correct answer (D93).
      expect(view.pointsAwarded).toBe(40.8);
      expect((await svc.view(m.b.id, m.duelId)).pointsAwarded).toBe(0);
      expect(view.players.map((p) => [p.role, p.points])).toEqual([['PLAYER_ONE', 40.8], ['PLAYER_TWO', 0]]);
      expect(view.revealed).toHaveLength(25);
      expect(view.current).toBeNull();
      expect((await svc.view(m.b.id, m.duelId)).outcome).toBe('LOST');
    }, PLAY_TIMEOUT);

    it('equal counts: lower correct-answer time wins', async () => {
      const m = await startedMatch();
      const r = await play(m, (p) => ({ a: [p <= 15, 7200], b: [p <= 15, 8400] }));
      expect(r.view).toMatchObject({ result: 'PLAYER_ONE_WON', score: { you: { correct: 15, correctMs: 108_000 }, opponent: { correct: 15, correctMs: 126_000 } } });
    }, PLAY_TIMEOUT);

    it('equal counts and equal time: a draw', async () => {
      const n = await startedMatch();
      // Unanswered questions add no time; wrong answers add none either.
      const d = await play(n, (p) => (p <= 10 ? { a: [true, 3000], b: [true, 3000] } : p % 2 ? { a: [false, 100], b: null } : { a: null, b: null }));
      expect(d.view).toMatchObject({ result: 'DRAW', outcome: 'DRAW', pointsAwarded: 0, score: { you: { correct: 10, correctMs: 30_000 } } });
      expect((await svc.history(n.b.id))[0]).toMatchObject({ id: n.duelId, outcome: 'DRAW', yourCorrect: 10, opponentCorrect: 10 });
    }, PLAY_TIMEOUT);

    it('the result is written once and the finished Duel takes no answers', async () => {
      const m = await startedMatch();
      const { view, t } = await play(m, () => ({ a: [true, 1000], b: [false, 2000] }));
      const before = await db.prisma.duel.findUniqueOrThrow({ where: { id: m.duelId } });
      await svc.tick(m.duelId, at(t, 60_000));
      await expect(svc.answer(m.a.id, m.duelId, { position: 25, optionIds: [view.revealed[24]!.options[0]!.id] }, at(t, 1))).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.exit(m.b.id, m.duelId, at(t, 1))).rejects.toBeInstanceOf(ConflictException);
      const after = await db.prisma.duel.findUniqueOrThrow({ where: { id: m.duelId } });
      expect(after).toEqual(before);
    }, PLAY_TIMEOUT);

    it('a confirmed exit is a technical defeat; the opponent wins', async () => {
      const m = await startedMatch();
      await svc.answer(m.a.id, m.duelId, { position: 1, optionIds: await correctOf(m.view) }, at(m.start, 1000));
      const res = await svc.exit(m.a.id, m.duelId, at(m.start, 2000));
      expect(res).toMatchObject({ status: 'COMPLETED', result: 'TECHNICAL_DEFEAT', outcome: 'LOST', exitedBy: 'PLAYER_ONE' });
      expect(res.revealed).toHaveLength(1);
      const b = await svc.view(m.b.id, m.duelId);
      // B answered nothing correctly, so the win gives 0 points (2.4 per own correct answer).
      expect(b).toMatchObject({ outcome: 'WON', exitedBy: 'PLAYER_ONE', pointsAwarded: 0 });
      expect(res.pointsAwarded).toBe(0);
      expect((await svc.history(m.b.id))[0]).toMatchObject({ outcome: 'WON', technicalDefeat: true });
    });

    it('a technical win gives points for the winner’s own correct answers', async () => {
      const m = await startedMatch();
      const c1 = await correctOf(m.view);
      await svc.answer(m.a.id, m.duelId, { position: 1, optionIds: c1 }, at(m.start, 1000));
      const v2 = await svc.answer(m.b.id, m.duelId, { position: 1, optionIds: c1 }, at(m.start, 2000));
      await svc.answer(m.b.id, m.duelId, { position: 2, optionIds: await correctOf(v2) }, at(m.start, 3000));
      await svc.exit(m.a.id, m.duelId, at(m.start, 4000));
      expect(await svc.view(m.b.id, m.duelId)).toMatchObject({ outcome: 'WON', pointsAwarded: 4.8 });
      expect((await svc.history(m.b.id))[0]).toMatchObject({ pointsAwarded: 4.8 });
    });

    it('exit is only possible during the match', async () => {
      const { a, duelId, t0 } = await readyMatch();
      await expect(svc.exit(a.id, duelId, at(t0, 2000))).rejects.toBeInstanceOf(ConflictException);
    });

    it('keeps the question snapshot unchanged through the match', async () => {
      const m = await startedMatch();
      const before = await db.prisma.duelQuestion.findMany({ where: { duelId: m.duelId }, orderBy: { position: 'asc' }, select: { questionId: true, optionOrder: true } });
      await play(m, () => ({ a: [true, 1000], b: null }));
      const after = await db.prisma.duelQuestion.findMany({ where: { duelId: m.duelId }, orderBy: { position: 'asc' }, select: { questionId: true, optionOrder: true } });
      expect(after).toEqual(before);
    }, PLAY_TIMEOUT);
  });
});
