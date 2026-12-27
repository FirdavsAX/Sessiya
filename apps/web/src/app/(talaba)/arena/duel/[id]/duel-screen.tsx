'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { io, type Socket } from 'socket.io-client';
import { CANCEL_LABEL, OUTCOME_LABEL, type DuelView } from '@/lib/duel';
import { filledCount, isPlacement, placementHint } from '@/lib/placement';
import { inTelegram, shareInTelegram, useRunningTest } from '@/lib/telegram';
import { QuestionPicture } from '../../../../question-picture';
import { QuestionText } from '../../../../question-text';
import { questionLine } from '@/lib/question-text';
import { PlacementAnswer } from '../../../../placement-answer';
import { Check, Close, Radio } from '../../../../attempts/[id]/icons';
import q from '../../../../attempts/[id]/question-screen.module.css';
import s from '../../../../student.module.css';
import styles from './duel.module.css';

const LETTERS = 'ABCDEFGHIJ';
/** The server's reveal stage (API `REVEAL_MS`): a question's result is shown this long. */
const REVEAL_SECONDS = 5;
const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

type StateEvent = { changes: string[]; state: DuelView };
type Ack = { state: DuelView } | { error: string };

/**
 * One Duel, every stage (#63, docs/10). The server decides everything: this
 * screen renders the latest state it got (REST response or `duel:state` push)
 * and counts down to the server's deadline, corrected by the server clock.
 */
export default function DuelScreen({ initial, socketOrigin }: { initial: DuelView; socketOrigin: string }) {
  const [duel, setDuel] = useState(initial);
  // Server clock minus browser clock, from the latest state.
  const [offset, setOffset] = useState(() => Date.parse(initial.serverTime) - Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(true);

  const accept = useCallback((next: DuelView) => {
    setOffset(Date.parse(next.serverTime) - Date.now());
    setDuel(next);
  }, []);

  // Live updates. Each (re)connect asks for a fresh one-time ticket (D52) and re-syncs.
  const open = duel.status !== 'COMPLETED' && duel.status !== 'CANCELLED';
  useRunningTest(open);
  // The last question leaves a phone scrolled down, past the result
  useEffect(() => {
    if (!open) window.scrollTo(0, 0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const socket: Socket = io(`${socketOrigin}/duel`, {
      transports: ['websocket'],
      auth: (cb) => {
        fetch('/api/auth/ws-ticket', { method: 'POST' })
          .then((r) => (r.ok ? (r.json() as Promise<{ ticket: string }>) : Promise.reject(new Error(String(r.status)))))
          .then(({ ticket }) => cb({ ticket }))
          .catch(() => cb({}));
      },
    });
    socket.on('connect', () => {
      setOnline(true);
      void (socket.emitWithAck('duel:join-room', { duelId: initial.id }) as Promise<Ack>).then((ack) => {
        if ('state' in ack) accept(ack.state);
      });
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('duel:state', (e: StateEvent) => accept(e.state));
    return () => {
      socket.disconnect();
    };
  }, [accept, initial.id, open, socketOrigin]);

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [open]);

  const serverNow = now + offset;
  // In the reveal stage the server starts the next question at `revealing.nextAt`.
  const deadline =
    duel.status === 'IN_PROGRESS' && duel.current
      ? Date.parse(duel.current.deadlineAt)
      : duel.status === 'IN_PROGRESS' && duel.revealing
        ? Date.parse(duel.revealing.nextAt)
        : duel.status === 'READY' && duel.readyDeadlineAt
        ? Date.parse(duel.readyDeadlineAt)
        : duel.status === 'WAITING_FOR_OPPONENT'
          ? Date.parse(duel.inviteExpiresAt)
          : null;
  // Clock correction can be off by a few ms: never show more than the stage allows.
  const cap = duel.status !== 'IN_PROGRESS' ? Number.POSITIVE_INFINITY : duel.current ? 30 : REVEAL_SECONDS;
  const remaining = deadline !== null ? Math.min(cap, Math.max(0, Math.ceil((deadline - serverNow) / 1000))) : null;

  // The server's timer pushes the next state at the deadline. If the push is
  // missed (socket down), ask once a little later; the read applies the deadline.
  const stage = `${duel.status}:${duel.current?.position ?? ''}:${duel.revealing?.position ?? ''}`;
  useEffect(() => {
    if (deadline === null) return;
    const wait = Math.max(0, deadline - (Date.now() + offset)) + 1500;
    const t = setTimeout(() => {
      void fetch(`/api/duels/${duel.id}`)
        .then((r) => (r.ok ? (r.json() as Promise<DuelView>) : null))
        .then((v) => v && accept(v))
        // Offline: the socket brings the state when it reconnects
        .catch(() => {});
    }, wait);
    return () => clearTimeout(t);
  }, [accept, deadline, duel.id, offset, stage]);

  const act = useCallback(
    async (path: string, body?: unknown): Promise<string | null> => {
      const res = await fetch(`/api/duels/${duel.id}/${path}`, {
        method: 'POST',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      }).catch(() => null);
      if (!res) return "Internetni tekshirib, qayta urining.";
      if (res.ok) {
        accept((await res.json()) as DuelView);
        return null;
      }
      // The state moved on (deadline, opponent): take the current one.
      const fresh = await fetch(`/api/duels/${duel.id}`).catch(() => null);
      if (fresh?.ok) accept((await fresh.json()) as DuelView);
      return res.status === 409 ? 'Vaqt tugadi yoki javob allaqachon qabul qilingan.' : "Bo'lmadi. Qayta urinib ko'ring.";
    },
    [accept, duel.id],
  );

  const me = duel.players.find((p) => p.role === duel.you)!;
  const rival = duel.players.find((p) => p.role !== duel.you) ?? null;

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <div className={s.titleBlock}>
          <h1 className={s.pageTitle}>Duel arena</h1>
          {duel.status === 'IN_PROGRESS' && (
            <p className={s.subtitle}>Ikkalangizga bir xil savol. Raqib javobi ikkalangiz tasdiqlagungcha yashirin.</p>
          )}
        </div>
      </div>
      {!online && open && <p className={s.note}>Aloqa uzildi. Qayta ulanmoqda… Vaqt davom etadi.</p>}

      {duel.status === 'WAITING_FOR_OPPONENT' && <Waiting duel={duel} remaining={remaining ?? 0} />}
      {duel.status === 'READY' && <Ready duel={duel} remaining={remaining ?? 0} onReady={() => act('ready')} />}
      {(duel.status === 'WAITING_FOR_OPPONENT' || duel.status === 'READY') && duel.you === 'PLAYER_ONE' && (
        <CancelDuel onCancel={() => act('cancel')} />
      )}
      {duel.status === 'IN_PROGRESS' && duel.current && (
        <Playing
          key={duel.current.position}
          duel={duel}
          me={me}
          rival={rival}
          remaining={remaining ?? 0}
          onAnswer={(optionIds) => act('answer', { position: duel.current!.position, optionIds })}
          onExit={() => act('exit', { confirm: true })}
        />
      )}
      {duel.status === 'IN_PROGRESS' && !duel.current && duel.revealing && (
        <Revealing duel={duel} me={me} rival={rival} remaining={remaining ?? 0} onExit={() => act('exit', { confirm: true })} />
      )}
      {duel.status === 'COMPLETED' && <Result duel={duel} rival={rival} />}
      {duel.status === 'CANCELLED' && (
        <section className={`${s.card} ${s.accessCard}`}>
          <p className={s.cardText}>Duel bekor qilindi. {duel.cancelReason ? CANCEL_LABEL[duel.cancelReason] : ''}</p>
          <Link href="/arena" className={s.secondaryButton}>
            Arenaga qaytish
          </Link>
        </section>
      )}
    </div>
  );
}

/** Creator only, before the start (D94): no result. */
function CancelDuel({ onCancel }: { onCancel: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <p className={s.error}>{error}</p>}
      <button
        type="button"
        className={s.secondaryButton}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(await onCancel());
          setBusy(false);
        }}
      >
        Duelni bekor qilish
      </button>
    </>
  );
}

function Waiting({ duel, remaining }: { duel: DuelView; remaining: number }) {
  const [copied, setCopied] = useState(false);
  // The site's own address is known only in the browser.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  );
  const telegram = useSyncExternalStore(
    () => () => {},
    inTelegram,
    () => false,
  );
  const link = duel.inviteCode ? `${origin}/arena/taklif/${duel.inviteCode}` : null;
  return (
    <section className={`${s.card} ${s.accessCard}`}>
      <p className={s.cardText}>
        <b>{duel.subject.name}</b>. Havolani raqibingizga yuboring. U qo&apos;shilishi bilan duel boshlanadi.
      </p>
      {link ? (
        <div className={styles.invite}>
          <input className={s.input} readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Taklif havolasi" />
          <button
            type="button"
            className={s.primaryButton}
            onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
          >
            {copied ? 'Nusxalandi' : 'Nusxalash'}
          </button>
        </div>
      ) : (
        <p className={s.note}>Raqib qo&apos;shilishi kutilmoqda.</p>
      )}
      {link && telegram && (
        <button
          type="button"
          className={s.secondaryButton}
          onClick={() => void shareInTelegram(link, `Asosan'da duelga chaqiraman: ${duel.subject.name}`)}
        >
          Telegram&apos;da yuborish
        </button>
      )}
      <p className={s.note}>Taklif {mmss(remaining)} dan keyin tugaydi.</p>
    </section>
  );
}

function Ready({ duel, remaining, onReady }: { duel: DuelView; remaining: number; onReady: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = duel.players.find((p) => p.role === duel.you)!;
  return (
    <section className={`${s.card} ${s.accessCard}`}>
      <p className={s.cardText}>
        <b>{duel.subject.name}</b> · 25 savol, har biriga 30 soniya. Ikkalangiz tayyor bo&apos;lganda birinchi savol chiqadi.
      </p>
      <ul className={s.list}>
        {duel.players.map((p) => (
          <li key={p.role} className={s.row}>
            <span className={s.rowText}>
              <span className={s.rowTitle}>
                {p.displayName}
                {p.role === duel.you ? ' (siz)' : ''}
              </span>
            </span>
            <span className={`${s.badge} ${p.ready ? s.badge_success : s.badge_muted}`}>{p.ready ? 'Tayyor' : 'Kutilmoqda'}</span>
          </li>
        ))}
      </ul>
      {error && <p className={s.error}>{error}</p>}
      <button
        type="button"
        className={s.primaryButton}
        disabled={busy || mine.ready}
        onClick={async () => {
          setBusy(true);
          setError(await onReady());
          setBusy(false);
        }}
      >
        {mine.ready ? 'Raqib kutilmoqda' : 'Tayyorman'}
      </button>
      <p className={s.note}>Tayyorlik uchun {mmss(remaining)} qoldi, aks holda duel bekor qilinadi.</p>
    </section>
  );
}

type Player = DuelView['players'][number];

function Playing({
  duel,
  me,
  rival,
  remaining,
  onAnswer,
  onExit,
}: {
  duel: DuelView;
  me: Player;
  rival: Player | null;
  remaining: number;
  onAnswer: (optionIds: string[]) => Promise<string | null>;
  onExit: () => Promise<string | null>;
}) {
  const cur = duel.current!;
  const submitted = cur.yourAnswer;
  const [picked, setPicked] = useState<string[]>(submitted ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const multi = cur.type === 'MULTIPLE_CHOICE';
  // The server takes only exactly this many options (the question's correct count).
  const placement = isPlacement(cur.type);
  const need = multi || placement ? cur.correctCount : 1;
  const count = placement ? filledCount(picked) : picked.length;
  const locked = !!submitted || remaining === 0;

  function toggle(id: string) {
    if (locked) return;
    setPicked((p) => {
      if (!multi) return [id];
      if (p.includes(id)) return p.filter((x) => x !== id);
      return p.length >= need ? p : [...p, id];
    });
  }

  async function confirm() {
    setBusy(true);
    setError(await onAnswer(picked));
    setBusy(false);
  }

  return (
    <>
      <Scoreboard duel={duel} me={me} rival={rival} position={cur.position} label="Qolgan vaqt" remaining={remaining} />

      <section className={styles.question}>
        <QuestionText text={cur.text} as="h2" className={styles.text} />
        {cur.image && <QuestionPicture image={cur.image} />}
        {multi ? (
          <p className={s.note}>
            Ko&apos;p javobli: <b>{need} ta</b> javobni tanlang · {picked.length} / {need}
          </p>
        ) : (
          <p className={s.note}>{placement ? placementHint(cur.type, picked, need) : 'Bitta javobni tanlang.'}</p>
        )}
        {placement && <PlacementAnswer key={cur.position} prompts={cur.prompts} options={cur.options} value={picked} onChange={locked ? undefined : setPicked} />}
        {!placement && <div className={`${q.options} ${styles.optionsGrid}`} role={multi ? 'group' : 'radiogroup'}>
          {cur.options.map((o, i) => {
            const on = picked.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={multi ? 'checkbox' : 'radio'}
                aria-checked={on}
                disabled={locked || (multi && !on && picked.length >= need)}
                className={`${q.option} ${on ? q.optionOn : ''}`}
                onClick={() => toggle(o.id)}
              >
                <span className={q.key}>{LETTERS[i]}</span>
                <span className={q.optionText}>{o.text}</span>
                {on ? <Check color="#97480c" size={16} /> : <Radio checked={false} />}
              </button>
            );
          })}
        </div>}
        <div className={styles.foot}>
          {cur.opponentAnswered ? <span className={styles.pill}>{rival?.displayName ?? 'Raqib'} javob tanladi</span> : <span />}
          <button type="button" className={`${s.primaryButton} ${styles.confirm}`} disabled={busy || locked || count !== need} onClick={confirm}>
            {submitted
              ? 'Javob yuborildi · raqib kutilmoqda'
              : remaining === 0
                ? 'Vaqt tugadi'
                : count > 0 && count < need
                  ? placement
                    ? `Yana ${need - count} ta o'rin bo'sh`
                    : `Yana ${need - count} ta javob tanlang`
                  : 'Javobni tasdiqlash'}
          </button>
        </div>
        {error && <p className={s.error}>{error}</p>}
      </section>

      <ExitDuel onExit={onExit} />
    </>
  );
}

/** The score row and the round clock, shared by the question and the reveal stage (Figma "03 · Duel Arena"). */
function Scoreboard({
  duel,
  me,
  rival,
  position,
  label,
  remaining,
}: {
  duel: DuelView;
  me: Player;
  rival: Player | null;
  position: number;
  label: string;
  remaining: number;
}) {
  // While a release goes out the older API may still answer: it sends every revealed question instead
  const { answered, you: myCorrect, opponent: rivalCorrect } = duel.tally ?? {
    answered: duel.revealed.length,
    you: duel.revealed.filter((r) => r.you?.isCorrect).length,
    opponent: duel.revealed.filter((r) => r.opponent?.isCorrect).length,
  };
  return (
    <section className={styles.score}>
      <div className={styles.player}>
        <p className={styles.name}>{me.displayName}</p>
        <p className={styles.small}>Siz</p>
        <p className={styles.tally}>
          {myCorrect} ta to&apos;g&apos;ri<span>{answered} tadan</span>
        </p>
      </div>
      <div className={`${styles.player} ${styles.playerRight}`}>
        <p className={styles.name}>{rival?.displayName ?? 'Raqib'}</p>
        <p className={styles.small}>Raqib</p>
        <p className={styles.tally}>
          {rivalCorrect} ta to&apos;g&apos;ri<span>{answered} tadan</span>
        </p>
      </div>
      <div className={styles.center}>
        <div>
          <p className={styles.round}>
            Savol {position} / {duel.questionCount}
          </p>
          <p className={styles.small}>{duel.subject.name}</p>
        </div>
        <div className={`${styles.clock} ${remaining <= 5 ? styles.clockLow : ''}`}>
          {label} <b>{mmss(remaining)}</b>
        </div>
      </div>
    </section>
  );
}

/**
 * Reveal stage: the result of the question just closed, the same for both
 * players, until the server starts the next question (or shows the result).
 */
function Revealing({
  duel,
  me,
  rival,
  remaining,
  onExit,
}: {
  duel: DuelView;
  me: Player;
  rival: Player | null;
  remaining: number;
  onExit: () => Promise<string | null>;
}) {
  const r = duel.revealed.find((x) => x.position === duel.revealing!.position) ?? duel.revealed.at(-1)!;
  const multi = r.type === 'MULTIPLE_CHOICE';
  const last = r.position >= duel.questionCount;
  const verdict = (a: DuelView['revealed'][number]['you']) => (a ? (a.isCorrect ? "to'g'ri" : "noto'g'ri") : 'javobsiz');
  return (
    <>
      <Scoreboard duel={duel} me={me} rival={rival} position={r.position} label={last ? 'Natija' : 'Keyingi savol'} remaining={remaining} />

      <section className={styles.question}>
        <QuestionText text={r.text} as="h2" className={styles.text} />
        {r.image && <QuestionPicture image={r.image} />}
        <div className={styles.reveal} aria-live="polite">
          <p>
            <b>{r.position}-savol natijasi:</b> siz <span className={r.you?.isCorrect ? styles.ok : styles.bad}>{verdict(r.you)}</span>, {rival?.displayName ?? 'raqib'}{' '}
            <span className={r.opponent?.isCorrect ? styles.ok : styles.bad}>{verdict(r.opponent)}</span>
          </p>
        </div>
        {isPlacement(r.type) && (
          <PlacementAnswer prompts={r.prompts} options={r.options} value={r.you?.optionIds ?? []} correctIds={r.correctOptionIds} />
        )}
        {!isPlacement(r.type) && <div className={`${q.options} ${styles.optionsGrid}`} role={multi ? 'group' : 'radiogroup'}>
          {r.options.map((o, i) => {
            const right = r.correctOptionIds.includes(o.id);
            const mine = !!r.you?.optionIds.includes(o.id);
            const theirs = !!r.opponent?.optionIds.includes(o.id);
            const tone = right ? q.optionRight : mine ? q.optionWrong : '';
            const who = [mine && 'siz', theirs && (rival?.displayName ?? 'raqib')].filter(Boolean).join(', ');
            return (
              <div key={o.id} role={multi ? 'checkbox' : 'radio'} aria-checked={mine} aria-disabled className={`${q.option} ${tone}`}>
                <span className={q.key}>{LETTERS[i]}</span>
                <span className={q.optionText}>
                  {o.text}
                  {who && <span className={styles.small}> · {who}</span>}
                </span>
                {right ? <Check color="#2f7d4f" size={16} /> : mine ? <Close color="#b3261e" size={16} /> : null}
              </div>
            );
          })}
        </div>}
        {r.explanation && <p className={s.note}>{r.explanation}</p>}
        <p className={s.note}>{last ? 'Natija' : `${r.position + 1}-savol`} {remaining} soniyadan keyin.</p>
      </section>

      <ExitDuel onExit={onExit} />
    </>
  );
}

/** "Chiqish" with its confirmation (technical defeat, D92). */
function ExitDuel({ onExit }: { onExit: () => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <p className={s.error}>{error}</p>}
      <button type="button" className={s.secondaryButton} onClick={() => setOpen(true)}>
        Dueldan chiqish
      </button>

      {open && (
        <div className={q.scrim} onClick={() => !busy && setOpen(false)}>
          <div className={q.sheet} role="dialog" aria-label="Dueldan chiqish" onClick={(e) => e.stopPropagation()}>
            <span className={q.grabber} />
            <h2 className={q.exitTitle}>Dueldan chiqasizmi?</h2>
            <p className={q.exitText}>Chiqsangiz texnik mag&apos;lubiyat hisoblanadi va raqibingiz g&apos;olib bo&apos;ladi. Buni qaytarib bo&apos;lmaydi.</p>
            <div className={q.nav}>
              <button type="button" className={q.secondary} disabled={busy} onClick={() => setOpen(false)}>
                Davom etish
              </button>
              <button
                type="button"
                className={q.primary}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(await onExit());
                  setBusy(false);
                  setOpen(false);
                }}
              >
                Chiqish
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Result({ duel, rival }: { duel: DuelView; rival: Player | null }) {
  const sc = duel.score;
  const title = duel.outcome ? OUTCOME_LABEL[duel.outcome] : 'Duel yakunlandi';
  const technical = duel.result === 'TECHNICAL_DEFEAT';
  return (
    <>
      <section className={`${s.card} ${s.accessCard}`}>
        <h2 className={s.pageTitle}>{title}</h2>
        {technical && (
          <p className={s.cardText}>{duel.exitedBy === duel.you ? 'Siz dueldan chiqdingiz: texnik mag‘lubiyat.' : 'Raqib dueldan chiqdi: texnik g‘alaba.'}</p>
        )}
        {sc && (
          <p className={s.cardText}>
            Siz: {sc.you.correct} ta to&apos;g&apos;ri · {rival?.displayName ?? 'Raqib'}: {sc.opponent.correct} ta to&apos;g&apos;ri
            {sc.you.correct === sc.opponent.correct && !technical &&
              ` · to'g'ri javoblar vaqti ${(sc.you.correctMs / 1000).toFixed(1)} s va ${(sc.opponent.correctMs / 1000).toFixed(1)} s`}
          </p>
        )}
        <Link href="/arena" className={s.secondaryButton}>
          Arenaga qaytish
        </Link>
      </section>
      {duel.revealed.length > 0 && (
        <ul className={styles.results}>
          {duel.revealed.map((r) => (
            <li key={r.position}>
              <span className={s.note}>{r.position}</span>
              <span>{questionLine(r.text)}</span>
              <span className={r.you?.isCorrect ? styles.ok : styles.bad}>Siz {r.you?.isCorrect ? '✓' : '✗'}</span>
              <span className={r.opponent?.isCorrect ? styles.ok : styles.bad}>Raqib {r.opponent?.isCorrect ? '✓' : '✗'}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
