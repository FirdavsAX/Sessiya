'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { call, clock, participantError, pendingKey, type AssessmentAttempt, type SavedAnswer } from '@/lib/assessment';
import type { Point } from '@/lib/hotspot';
import { filledCount, isPlacement, placementHint } from '@/lib/placement';
import { useRunningTest } from '@/lib/telegram';
import { HotspotPicture, QuestionPicture, usePreload } from '../../../question-picture';
import { QuestionText } from '../../../question-text';
import { PlacementAnswer } from '../../../placement-answer';
import { Check, Clock, Close, Grid, Radio, Up, Warn } from '../../../attempts/[id]/icons';
import { Loading } from '../../../spinner';
import styles from '../../../attempts/[id]/question-screen.module.css';

const LETTERS = 'ABCDEFGHIJ';
/** The API takes answers and the submit this long after the deadline, for the network (D134, as D76). */
const GRACE_MS = 15_000;

/** The answer to one question: options, or the marker's point (HOTSPOT, D141) */
type Answer = { selected: string[]; point: Point | null };
type Pending = Record<string, Answer>;
const given = (a: Answer | undefined): boolean => !!a && (a.selected.length > 0 || !!a.point);

/** The screen's buttons are <button>s; a link that looks like one needs centring and no underline. */
const LINK_BUTTON = { display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' } as const;

function readPending(attemptId: string): Pending {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey(attemptId)) ?? '{}') as Record<string, Answer | string[]>;
    // Before D141 only the option ids were kept
    return Object.fromEntries(Object.entries(saved).map(([id, a]) => [id, Array.isArray(a) ? { selected: a, point: null } : a]));
  } catch {
    return {};
  }
}

function writePending(attemptId: string, pending: Pending) {
  try {
    if (Object.keys(pending).length === 0) localStorage.removeItem(pendingKey(attemptId));
    else localStorage.setItem(pendingKey(attemptId), JSON.stringify(pending));
  } catch {}
}

/**
 * Starts the attempt, or picks up the one the student already has: the API
 * returns the existing attempt (D134), so a closed tab, a reload or another
 * device all resume here with the saved answers and the server's deadline.
 */
export default function AttemptScreen({ assessmentId }: { assessmentId: string }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<AssessmentAttempt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let active = true;
    void call<AssessmentAttempt>('/assessment-attempts', 'POST', { assessmentId }).then((r) => {
      if (!active) return;
      if (!r.ok) return setError(participantError(r));
      if (r.data.status !== 'IN_PROGRESS') return router.replace(`/assessments/${assessmentId}`);
      setAttempt(r.data);
    });
    return () => {
      active = false;
    };
  }, [assessmentId, tries, router]);

  if (error) {
    return (
      <div className={styles.screen}>
        <main className={styles.content}>
          <p className={styles.error} role="alert">
            {error}
          </p>
          <div className={styles.nav}>
            <Link href={`/assessments/${assessmentId}`} className={styles.secondary} style={LINK_BUTTON}>
              Orqaga
            </Link>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                setError(null);
                setTries((n) => n + 1);
              }}
            >
              Qayta urinish
            </button>
          </div>
        </main>
      </div>
    );
  }
  if (!attempt) return <Loading size={48} />;
  return <Screen attempt={attempt} />;
}

/**
 * The assessment question screen, built from the exam screen's parts (Figma
 * S·05–S·07). Unlike the exam, each answer is sent as soon as it is given
 * (D134). An answer the server has not confirmed waits in a queue, also in the
 * browser's storage, and is sent again when the connection returns. Time is
 * the server's: the countdown runs to its deadline, corrected for the browser
 * clock. At zero the queue is flushed and the attempt handed in.
 */
function Screen({ attempt }: { attempt: AssessmentAttempt }) {
  const router = useRouter();
  const { questions } = attempt;
  const id = attempt.id;
  const back = `/assessments/${attempt.assessment.id}`;

  // Server answers, then the ones still waiting in this browser on top
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => {
    const base = Object.fromEntries(questions.map((q) => [q.questionId, { selected: q.selectedOptionIds, point: q.selectedPoint }]));
    return { ...base, ...readPending(id) };
  });
  const pending = useRef<Pending>(readPending(id));
  const [queued, setQueued] = useState(() => Object.keys(readPending(id)).length);
  const [offline, setOffline] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Server clock minus browser clock, refreshed by every saved answer
  const [skew, setSkew] = useState(() => Date.parse(attempt.serverTime) - Date.now());
  const deadline = Date.parse(attempt.deadlineAt);
  const remaining = Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /** The attempt is over (submitted, expired or cancelled): leave for the assessment page. */
  const leave = useCallback(
    (message: string | null) => {
      writePending(id, {});
      pending.current = {};
      if (message) setEnded(message);
      else router.replace(back);
    },
    [back, id, router],
  );

  // Sends the queue one answer at a time; stops on a network error and tries again later.
  const sending = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoff = useRef(2000);
  const flush = useCallback(async (): Promise<boolean> => {
    if (sending.current) return false;
    sending.current = true;
    try {
      for (;;) {
        const entry = Object.entries(pending.current)[0];
        if (!entry) {
          setOffline(false);
          backoff.current = 2000;
          return true;
        }
        const [questionId, answer] = entry;
        const r = await call<SavedAnswer>(`/assessment-attempts/${id}/answers/${questionId}`, 'PUT', {
          selectedOptionIds: answer.selected,
          ...(answer.point && { point: answer.point }),
        });
        if (r.ok) {
          setSkew(Date.parse(r.data.serverTime) - Date.now());
          // Changed again while this was in flight: keep the newer choice queued
          if (pending.current[questionId] === answer) delete pending.current[questionId];
          writePending(id, pending.current);
          setQueued(Object.keys(pending.current).length);
          setSaveError(null);
          continue;
        }
        if (r.status === null || r.status >= 500 || r.status === 429) {
          setOffline(true);
          if (retry.current) clearTimeout(retry.current);
          retry.current = setTimeout(() => void flush(), backoff.current);
          backoff.current = Math.min(backoff.current * 2, 15_000);
          return false;
        }
        if (r.code === 'ATTEMPT_SUBMITTED' || r.code === 'ATTEMPT_EXPIRED' || r.code === 'ASSESSMENT_CANCELLED' || r.status === 410) {
          leave(participantError(r));
          return false;
        }
        // Refused for good (e.g. 400): drop it so the rest can go, and say so
        delete pending.current[questionId];
        writePending(id, pending.current);
        setQueued(Object.keys(pending.current).length);
        setSaveError(`Javob saqlanmadi: ${participantError(r)}`);
      }
    } finally {
      sending.current = false;
    }
  }, [id, leave]);

  // Send what an earlier visit left in the queue, and again whenever the connection returns
  useEffect(() => {
    void flush();
    const online = () => {
      backoff.current = 2000;
      void flush();
    };
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('online', online);
      if (retry.current) clearTimeout(retry.current);
    };
  }, [flush]);

  // Warn before closing the tab while answers are not on the server yet
  useEffect(() => {
    if (queued === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [queued]);

  /** Sends the queue, then hands the attempt in. Late or repeated submits come back as the same result. */
  const submit = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setFinishError(null);
    const saved = await flush();
    if (!saved && Object.keys(pending.current).length > 0) {
      setBusy(false);
      setFinishError("Ba'zi javoblar hali serverga yetmagan. Internet qaytishi bilan ular yuboriladi; keyin qayta yakunlang.");
      return;
    }
    const r = await call(`/assessment-attempts/${id}/submit`, 'POST');
    if (r.ok || r.code === 'ATTEMPT_SUBMITTED' || r.code === 'ATTEMPT_EXPIRED') return leave(null);
    if (r.status === 410 || r.code === 'ASSESSMENT_CANCELLED') return leave(participantError(r));
    setBusy(false);
    setFinishError(
      r.status === null ? "Internet yo'q. Aloqa tiklangach yana bosing: javoblaringiz saqlanib turibdi." : participantError(r),
    );
  }, [busy, flush, id, leave]);

  // Time is up: flush and hand in once; the server closes it as expired if it is past the grace
  const autoSent = useRef(false);
  useEffect(() => {
    if (remaining > 0 || autoSent.current) return;
    autoSent.current = true;
    void submit();
  }, [remaining, submit]);
  // Still not through after the grace (offline): the server has closed the attempt by now
  const pastGrace = remaining === 0 && !busy && deadline + GRACE_MS < now + skew;
  useEffect(() => {
    if (pastGrace) writePending(id, {});
  }, [pastGrace, id]);
  const endedText =
    ended ?? (pastGrace ? "Vaqt tugadi. Server o'zida saqlangan javoblarni hisobga oldi; internet qaytgach natijani ko'ring." : null);
  useRunningTest(endedText === null);
  usePreload(questions.slice(index + 1, index + 3).map((x) => x.image));

  if (endedText) {
    return (
      <div className={styles.screen}>
        <main className={styles.content}>
          <div className={styles.notice}>
            <Clock />
            <p>{endedText}</p>
          </div>
          <div className={styles.nav}>
            <Link href={back} className={styles.primary} style={LINK_BUTTON}>
              Nazorat sahifasiga
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const q = questions[index]!;
  const picked = answers[q.questionId]?.selected ?? [];
  const hotspot = q.type === 'HOTSPOT';
  const placement = isPlacement(q.type);
  const filled = placement ? filledCount(picked) : 0;
  const multi = q.type === 'MULTIPLE_CHOICE';
  const answered = questions.filter((x) => given(answers[x.questionId])).length;
  const unanswered = questions.length - answered;
  const last = index === questions.length - 1;
  const lowTime = remaining <= 60;

  function toggle(optionId: string) {
    if (remaining <= 0 || busy) return;
    const cur = picked;
    let next: string[];
    if (!multi) next = [optionId];
    else if (cur.includes(optionId)) next = cur.filter((x) => x !== optionId);
    else if (cur.length >= q.correctCount)
      return; // never more than the number to pick (D27)
    else next = [...cur, optionId];
    save({ selected: next, point: null });
  }

  /** Keeps the answer and sends it at once (D134). */
  function save(next: Answer) {
    if (remaining <= 0 || busy) return;
    setAnswers((prev) => ({ ...prev, [q.questionId]: next }));
    pending.current = { ...pending.current, [q.questionId]: next };
    writePending(id, pending.current);
    setQueued(Object.keys(pending.current).length);
    if (retry.current) clearTimeout(retry.current);
    void flush();
  }

  const saveText = offline ? `Internet yo'q · ${queued} ta javob navbatda` : queued > 0 ? 'Saqlanmoqda…' : 'Hammasi saqlangan';

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <p className={styles.crumbs}>
          <strong>{attempt.assessment.subjectName}</strong>
          <span>/</span>
          <span>{attempt.assessment.title}</span>
        </p>
        <button type="button" className={styles.secondary} onClick={() => setSheet(true)}>
          Yakunlash
        </button>
      </header>

      <main className={styles.content}>
        <section className={styles.progress}>
          <div className={styles.progressTop}>
            <div>
              <p className={styles.counter}>{`Savol ${index + 1} / ${questions.length}`}</p>
              <p className={styles.sub} role="status" aria-live="polite">
                {saveText}
              </p>
            </div>
            <div className={styles.timer} style={lowTime ? { color: 'var(--color-error-text)' } : undefined}>
              <span>Qolgan vaqt</span>
              <b>{clock(remaining)}</b>
            </div>
          </div>
          <div className={styles.track}>
            <div className={styles.fill} style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
          </div>
        </section>

        {offline && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>Aloqa uzildi. Javoblaringiz shu brauzerda saqlanib turibdi va internet qaytishi bilan yuboriladi. Vaqt to&apos;xtamaydi.</p>
          </div>
        )}
        {saveError && <p className={styles.error}>{saveError}</p>}

        <section className={styles.prompt}>
          <QuestionText text={q.text} as="h1" className={styles.question} />
          {multi ? (
            <div className={styles.multiHint}>
              <span className={styles.badge}>Ko&apos;p javobli</span>
              <p>
                {q.correctCount} ta javobni tanlang · {picked.length} / {q.correctCount}
              </p>
            </div>
          ) : placement ? (
            <p className={styles.hint}>
              {placementHint(q.type)} · {filled}&nbsp;/&nbsp;{q.correctCount}
            </p>
          ) : hotspot ? null : (
            <p className={styles.hint}>Bitta javobni tanlang.</p>
          )}
        </section>

        {q.image &&
          (hotspot ? (
            <HotspotPicture
              key={q.questionId}
              image={q.image}
              point={answers[q.questionId]?.point ?? null}
              onChange={remaining > 0 ? (point) => save({ selected: [], point }) : undefined}
            />
          ) : (
            <QuestionPicture key={q.questionId} image={q.image} />
          ))}

        {placement && (
          <PlacementAnswer
            key={q.questionId}
            prompts={q.prompts}
            options={q.options}
            value={picked}
            onChange={remaining > 0 ? (selected) => save({ selected, point: null }) : undefined}
          />
        )}

        {!hotspot && !placement && <div className={`${styles.options} ${multi ? styles.optionsMulti : ''}`} role={multi ? 'group' : 'radiogroup'}>
          {q.options.map((o, i) => {
            const on = picked.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={multi ? 'checkbox' : 'radio'}
                aria-checked={on}
                disabled={remaining <= 0}
                className={`${styles.option} ${on ? styles.optionOn : ''}`}
                onClick={() => toggle(o.id)}
              >
                <span className={styles.key}>{LETTERS[i]}</span>
                <span className={styles.optionText}>{o.text}</span>
                {multi ? <span className={`${styles.box} ${on ? styles.boxOn : ''}`}>{on && <Check />}</span> : <Radio checked={on} />}
              </button>
            );
          })}
        </div>}

        {placement && filled > 0 && filled < q.correctCount && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>Yana {q.correctCount - filled} ta o&apos;rin bo&apos;sh. Shunday qoldirsangiz, ball qisman bo&apos;ladi.</p>
          </div>
        )}
        {multi && picked.length > 0 && picked.length < q.correctCount && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>Yana {q.correctCount - picked.length} ta javob tanlang. Kam tanlasangiz, ball qisman bo&apos;ladi.</p>
          </div>
        )}
      </main>

      <footer className={styles.bottom}>
        <button type="button" className={styles.navigator} onClick={() => setSheet(true)}>
          <Grid />
          <span>{`${answered} / ${questions.length} javob berildi`}</span>
          <Up />
        </button>
        <div className={styles.nav}>
          <button type="button" className={styles.secondary} disabled={index === 0} onClick={() => setIndex(index - 1)}>
            ← Oldingi
          </button>
          <button type="button" className={styles.primary} disabled={last} onClick={() => setIndex(index + 1)}>
            Keyingi →
          </button>
        </div>
      </footer>

      {sheet && (
        <div className={styles.scrim} onClick={() => !busy && setSheet(false)}>
          <div className={styles.sheet} role="dialog" aria-label="Savollar" onClick={(e) => e.stopPropagation()}>
            <span className={styles.grabber} />
            <div className={styles.sheetTop}>
              <h2>Savollar</h2>
              <button type="button" className={styles.close} aria-label="Yopish" onClick={() => setSheet(false)}>
                <Close />
              </button>
            </div>
            <div className={styles.legend}>
              <span>
                <i className={styles.dotDone} />
                Javob berilgan
              </span>
              <span>
                <i className={styles.dotNow} />
                Joriy
              </span>
              <span>
                <i className={styles.dotTodo} />
                Javobsiz
              </span>
            </div>
            <div className={styles.grid}>
              {questions.map((x, i) => {
                const done = given(answers[x.questionId]);
                return (
                  <button
                    key={x.questionId}
                    type="button"
                    className={`${styles.cell} ${done ? styles.cellDone : ''} ${i === index ? styles.cellNow : ''}`}
                    onClick={() => {
                      setIndex(i);
                      setSheet(false);
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            {unanswered > 0 && (
              <div className={`${styles.notice} ${styles.noticeFlat}`}>
                <Clock />
                <p>{unanswered} ta savol javobsiz. Javobsiz savollar 0 ball oladi.</p>
              </div>
            )}
            {queued > 0 && (
              <div className={`${styles.notice} ${styles.noticeFlat}`}>
                <Warn />
                <p>{queued} ta javob hali serverga yetmagan. Yakunlashda avval ular yuboriladi.</p>
              </div>
            )}
            {finishError && <p className={styles.error}>{finishError}</p>}
            <div className={styles.nav}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => setSheet(false)}>
                Davom etish
              </button>
              <button type="button" className={styles.primary} disabled={busy} onClick={() => void submit()}>
                {busy ? 'Yuborilmoqda…' : 'Topshirish'}
              </button>
            </div>
            <p className={styles.hint}>Topshirgandan keyin javoblarni o&apos;zgartirib bo&apos;lmaydi.</p>
          </div>
        </div>
      )}
    </div>
  );
}
