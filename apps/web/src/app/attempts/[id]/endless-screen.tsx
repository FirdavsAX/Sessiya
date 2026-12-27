'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { MODE_LABEL, answerBody, isRight, needsCheck, type AttemptQuestion, type AttemptView } from '@/lib/attempts';
import type { Point } from '@/lib/hotspot';
import { filledCount, isPlacement, placementHint } from '@/lib/placement';
import { useRunningTest } from '@/lib/telegram';
import { HotspotPicture, QuestionPicture, usePreload } from '../../question-picture';
import { QuestionText } from '../../question-text';
import { PlacementAnswer } from '../../placement-answer';
import { Check, Clock, Close, Radio } from './icons';
import styles from './question-screen.module.css';

const LETTERS = 'ABCDEFGHIJ';
const storageKey = (id: string) => `sessiya:endless:${id}`;

/** One answer, in the order given; repeats of wrong questions included (D99). */
type Event = { q: string; sel: string[]; point?: Point | null; ok: boolean };
/** The browser state of a run: the questions still to answer, every answer, and the one on screen. */
type Run = { queue: string[]; events: Event[]; shown: string | null };

const shuffle = <T,>(items: T[]): T[] => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/** Ask for the next batch when fewer new questions than this wait in the queue (D116). */
const PREFETCH_BELOW = 5;

function restore(attempt: AttemptView): Run {
  const ids = new Set(attempt.questions.map((q) => q.questionId));
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(attempt.id)) ?? 'null') as Run | null;
    if (saved?.queue) {
      // Only questions served to this run count; a served one the saved queue missed goes to its end
      const queue = saved.queue.filter((id) => ids.has(id));
      const solved = new Set(saved.events.filter((e) => e.ok).map((e) => e.q));
      const missing = [...ids].filter((id) => !queue.includes(id) && !solved.has(id));
      return { ...saved, queue: [...queue, ...shuffle(missing)], shown: saved.shown && ids.has(saved.shown) ? saved.shown : null };
    }
  } catch {}
  return { queue: shuffle([...ids]), events: [], shown: null };
}

/**
 * Endless (D99), the same look as the question screen. The queue is kept in
 * this browser: a wrong answer goes back to the end of the queue, a correct one
 * is done for this run. Questions come in batches of 30 (D116): the next batch
 * is asked for while a few new ones are still waiting, and the server may say
 * to wait a little. Checking uses the key that came with the questions; the
 * answers go to the server once, when the student stops or every question of
 * the subject is solved.
 */
export default function EndlessScreen({ attempt }: { attempt: AttemptView }) {
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return hydrated ? <EndlessRun attempt={attempt} /> : null;
}

function EndlessRun({ attempt }: { attempt: AttemptView }) {
  const router = useRouter();
  useRunningTest(true);
  const [byId, setById] = useState(() => new Map(attempt.questions.map((q) => [q.questionId, q])));
  const [run, setRun] = useState<Run>(() => restore(attempt));
  /** All questions of the subject were served (an empty batch came back) */
  const [exhausted, setExhausted] = useState(attempt.totalQuestions > 0 && byId.size >= attempt.totalQuestions);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const loading = useRef(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [point, setPoint] = useState<Point | null>(null);
  const [exit, setExit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(attempt.id), JSON.stringify(run));
    } catch {}
  }, [run, attempt.id]);

  const finish = useCallback(
    async (events: Event[]) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/attempts/${attempt.id}/finish`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ answers: events.map((e) => answerBody(e.q, { selected: e.sel, point: e.point })) }),
        });
        if (!res.ok) throw new Error(String(res.status));
        try {
          localStorage.removeItem(storageKey(attempt.id));
        } catch {}
        router.replace(`/attempts/${attempt.id}/natija`);
      } catch {
        setError("Yuborib bo'lmadi. Internetni tekshirib, qayta urining.");
        setBusy(false);
      }
    },
    [attempt.id, router],
  );

  // The question on screen: the checked one until "Keyingi", else the head of the queue
  const currentId = run.shown ?? run.queue[0] ?? null;
  const q = currentId ? byId.get(currentId) : undefined;
  const last = run.events.at(-1);
  const checked = run.shown && last?.q === run.shown ? last : null;
  const selected = checked ? checked.sel : picked;
  usePreload(run.queue.slice(0, 3).map((id) => byId.get(id)?.image));

  // New questions still waiting in the queue: the next batch is asked for below PREFETCH_BELOW (D116)
  const answered = useMemo(() => new Set(run.events.map((e) => e.q)), [run.events]);
  const fresh = run.queue.filter((id) => !answered.has(id)).length;
  const wantMore = !exhausted && fresh < PREFETCH_BELOW;

  useEffect(() => {
    if (!wantMore || loading.current) return;
    const wait = waitUntil ? waitUntil - Date.now() : 0;
    const timer = setTimeout(async () => {
      loading.current = true;
      try {
        const res = await fetch(`/api/attempts/${attempt.id}/endless/next`, { method: 'POST' });
        if (res.status === 429) {
          const body = (await res.json().catch(() => ({}))) as { retryAfterSeconds?: number };
          setWaitUntil(Date.now() + Math.max(1, body.retryAfterSeconds ?? 5) * 1000);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const { questions } = (await res.json()) as { questions: AttemptQuestion[] };
        setWaitUntil(null);
        if (questions.length === 0) return setExhausted(true);
        setById((m) => new Map([...m, ...questions.map((q) => [q.questionId, q] as const)]));
        setRun((r) => ({ ...r, queue: [...r.queue, ...shuffle(questions.map((q) => q.questionId).filter((id) => !r.queue.includes(id)))] }));
      } catch {
        // Network trouble: try again in a few seconds
        setWaitUntil(Date.now() + 5_000);
      } finally {
        loading.current = false;
      }
    }, Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [wantMore, waitUntil, attempt.id, run.queue.length]);

  // Every question of the subject answered correctly: the last "Keyingi" ends the run by itself (D99)
  const done = run.queue.length === 0 && exhausted;
  // The queue ran dry before the next batch came
  const waiting = run.queue.length === 0 && !exhausted;

  const stats = useMemo(() => {
    let current = 0;
    let best = 0;
    for (const e of run.events) {
      current = e.ok ? current + 1 : 0;
      best = Math.max(best, current);
    }
    return { current, best, correct: run.events.filter((e) => e.ok).length };
  }, [run.events]);

  function toggle(optionId: string) {
    if (!q || checked) return;
    const multi = q.type === 'MULTIPLE_CHOICE';
    let next: string[];
    if (!multi) next = [optionId];
    else if (picked.includes(optionId)) next = picked.filter((id) => id !== optionId);
    else if (picked.length >= q.correctCount) return;
    else next = [...picked, optionId];
    if (next.length < q.correctCount) return setPicked(next);
    // All options chosen: that is the answer
    answer(q, next, null);
  }

  /** Checks an answer against the key and moves the queue at once. */
  function answer(x: AttemptQuestion, sel: string[], at: Point | null) {
    const ok = isRight(x, { selected: sel, point: at });
    setPicked([]);
    setPoint(null);
    setRun((r) => {
      const rest = r.queue.filter((id) => id !== x.questionId);
      return {
        queue: ok ? rest : [...rest, x.questionId],
        events: [...r.events, { q: x.questionId, sel, ...(at && { point: at }), ok }],
        shown: x.questionId,
      };
    });
  }

  const solved = new Set(run.events.filter((e) => e.ok).map((e) => e.q)).size;
  const total = attempt.totalQuestions;

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <p className={styles.crumbs}>
          <strong>{attempt.subjectName}</strong>
          <span>/</span>
          <span>{MODE_LABEL.ENDLESS}</span>
        </p>
        <button type="button" className={styles.secondary} onClick={() => setExit(true)}>
          To&apos;xtatish
        </button>
      </header>

      <main className={styles.content}>
        <section className={styles.progress}>
          <div className={styles.progressTop}>
            <div>
              <p className={styles.counter}>{q ? `Savol № ${q.number}` : waiting ? 'Savollar yuklanmoqda' : 'Yakunlanmoqda'}</p>
              <p className={styles.sub}>
                {solved} / {total} to&apos;g&apos;ri yechildi
              </p>
            </div>
            <div className={styles.timer}>
              <span>Ketma-ket · rekord {stats.best}</span>
              <b>{stats.current}</b>
            </div>
          </div>
          <div className={styles.track}>
            <div className={styles.fill} style={{ width: `${total ? (solved / total) * 100 : 0}%` }} />
          </div>
        </section>

        {q && (
          <>
            <section className={styles.prompt}>
              <QuestionText text={q.text} as="h1" className={styles.question} />
              {q.type === 'MULTIPLE_CHOICE' ? (
                <div className={styles.multiHint}>
                  <span className={styles.badge}>Ko&apos;p javobli</span>
                  <p>
                    {q.correctCount} ta javobni tanlang · {selected.length} / {q.correctCount}
                  </p>
                </div>
              ) : isPlacement(q.type) ? (
                <p className={styles.hint}>
                  {placementHint(q.type)} · {filledCount(selected)}&nbsp;/&nbsp;{q.correctCount}
                </p>
              ) : q.type === 'HOTSPOT' ? null : (
                <p className={styles.hint}>Bitta javobni tanlang.</p>
              )}
            </section>

            {q.image &&
              (q.type === 'HOTSPOT' ? (
                <HotspotPicture
                  key={q.questionId}
                  image={q.image}
                  point={checked ? (checked.point ?? null) : point}
                  onChange={checked ? undefined : setPoint}
                  areas={checked ? q.correctAreas : null}
                  correct={checked?.ok}
                />
              ) : (
                <QuestionPicture key={q.questionId} image={q.image} />
              ))}
            {isPlacement(q.type) && (
              <PlacementAnswer
                key={`${q.questionId}:${run.events.length - (checked ? 1 : 0)}`}
                prompts={q.prompts}
                options={q.options}
                value={selected}
                onChange={checked ? undefined : setPicked}
                correctIds={checked ? q.correctOptionIds : null}
              />
            )}
            {needsCheck(q.type) && !checked && (
              <div className={styles.nav}>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={q.type === 'HOTSPOT' ? !point : filledCount(picked) < q.correctCount}
                  onClick={() => answer(q, picked, point)}
                >
                  Tekshirish
                </button>
              </div>
            )}

            {!needsCheck(q.type) && <div className={`${styles.options} ${q.type === 'MULTIPLE_CHOICE' ? styles.optionsMulti : ''}`} role={q.type === 'MULTIPLE_CHOICE' ? 'group' : 'radiogroup'}>
              {q.options.map((o, i) => {
                const on = selected.includes(o.id);
                const right = !!checked && (q.correctOptionIds ?? []).includes(o.id);
                const wrong = !!checked && on && !right;
                const tone = right ? styles.optionRight : wrong ? styles.optionWrong : on ? styles.optionOn : '';
                return (
                  <button
                    key={o.id}
                    type="button"
                    role={q.type === 'MULTIPLE_CHOICE' ? 'checkbox' : 'radio'}
                    aria-checked={on}
                    disabled={!!checked}
                    className={`${styles.option} ${tone}`}
                    onClick={() => toggle(o.id)}
                  >
                    <span className={styles.key}>{LETTERS[i]}</span>
                    <span className={styles.optionText}>{o.text}</span>
                    {right ? (
                      <Check color="#2f7d4f" size={16} />
                    ) : wrong ? (
                      <Close color="#b3261e" size={16} />
                    ) : checked ? null : q.type === 'MULTIPLE_CHOICE' ? (
                      <span className={`${styles.box} ${on ? styles.boxOn : ''}`}>{on && <Check />}</span>
                    ) : (
                      <Radio checked={on} />
                    )}
                  </button>
                );
              })}
            </div>}

            {checked && (
              <div className={`${styles.feedback} ${checked.ok ? styles.feedbackOk : styles.feedbackBad}`}>
                <b>{checked.ok ? "To'g'ri!" : "Noto'g'ri. Bu savol keyinroq yana beriladi."}</b>
                {q.explanation && <p>{q.explanation}</p>}
              </div>
            )}
          </>
        )}

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.notice}>
          <Clock />
          <p>
            Javoblar shu brauzerda saqlanadi. Brauzerni yopsangiz yoki ma&apos;lumotlarni tozalasangiz, yuborilmagan
            javoblar yo&apos;qolishi mumkin. Tugatish uchun &quot;To&apos;xtatish&quot; tugmasini bosing.
          </p>
        </div>
      </main>

      <footer className={styles.bottom}>
        <div className={styles.nav}>
          <button
            type="button"
            className={styles.primary}
            disabled={!checked || busy || (waiting && !done)}
            onClick={() => (done ? void finish(run.events) : setRun((r) => ({ ...r, shown: null })))}
          >
            {done ? 'Yakunlash' : 'Keyingi →'}
          </button>
        </div>
      </footer>

      {exit && (
        <div className={styles.scrim} onClick={() => !busy && setExit(false)}>
          <div className={styles.sheet} role="dialog" aria-label="To'xtatish" onClick={(e) => e.stopPropagation()}>
            <span className={styles.grabber} />
            <h2 className={styles.exitTitle}>Uzluksiz mashqni to&apos;xtatasizmi?</h2>
            <p className={styles.exitText}>
              To&apos;xtatsangiz urinish yakunlanadi va statistika ko&apos;rsatiladi: javoblar soni, to&apos;g&apos;rilari va eng
              yaxshi streak. Keyin xohlagan payt yangisini boshlaysiz.
            </p>
            {error && <p className={styles.error}>{error}</p>}
            <div className={styles.nav}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => setExit(false)}>
                Davom etish
              </button>
              <button type="button" className={styles.primary} disabled={busy} onClick={() => void finish(run.events)}>
                To&apos;xtatish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
