'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { MODE_LABEL, answersKey, mmss, practiceKey, type Answers, type AttemptView, type Checked, type OriginalAnswer } from '@/lib/attempts';
import { Check, Clock, Close, Grid, Radio, Up, Warn } from './icons';
import styles from './question-screen.module.css';

const LETTERS = 'ABCDEFGHIJ';
const storageKey = answersKey;

type Props = {
  attempt: AttemptView;
  /** Shadow only: answers of the original attempt, by question id */
  original?: Record<string, OriginalAnswer>;
};

/**
 * The one question screen for every mode (Figma S·05–S·07, S·13). Modes differ
 * only through the attempt: a deadline gives the countdown, `original` gives the
 * Shadow banner, Practice shows the "answers may be lost" notice (D77).
 * Answers stay in React state and the browser; they are sent once at the end (D76).
 */
export default function QuestionScreen(props: Props) {
  // The browser copy of the answers is read once on the client, so render nothing on the server.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return hydrated ? <Screen {...props} /> : null;
}

function restore({ attempt, original }: Props): Answers {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(attempt.id)) ?? '{}') as Answers;
    if (Object.keys(saved).length > 0) return saved;
  } catch {}
  return Object.fromEntries(Object.entries(original ?? {}).map(([q, a]) => [q, { selected: a.selected, at: a.at }]));
}

/** Removes this attempt's answers and, for Practice, the subject's "continue" pointer from the browser. */
export function forget(attempt: Pick<AttemptView, 'id' | 'subjectId'>) {
  try {
    localStorage.removeItem(storageKey(attempt.id));
    if (localStorage.getItem(practiceKey(attempt.subjectId)) === attempt.id) localStorage.removeItem(practiceKey(attempt.subjectId));
  } catch {}
}

function Screen({ attempt, original }: Props) {
  const router = useRouter();
  const { questions } = attempt;
  const [answers, setAnswers] = useState<Answers>(() => restore({ attempt, original }));
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [exit, setExit] = useState(false);
  const [remoteChecks, setChecks] = useState<Record<string, Checked>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const started = useMemo(() => new Date(attempt.startedAt).getTime(), [attempt.startedAt]);
  const deadline = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;
  // How far the browser clock is behind the server. Only a slow clock is corrected:
  // it would send the answers after the deadline and the grace (D80). A fast clock
  // or a stale page only ends the countdown early, as before.
  const [behind] = useState(() => Math.max(0, Date.parse(attempt.serverTime) - Date.now()));

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(attempt.id), JSON.stringify(answers));
    } catch {}
  }, [answers, attempt.id]);

  // The subject page offers to continue this Practice in this browser (D98)
  useEffect(() => {
    if (attempt.mode !== 'PRACTICE') return;
    try {
      localStorage.setItem(practiceKey(attempt.subjectId), attempt.id);
    } catch {}
  }, [attempt.id, attempt.mode, attempt.subjectId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const finish = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/attempts/${attempt.id}/finish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          answers: Object.entries(answers)
            .filter(([, a]) => a.selected.length > 0)
            .map(([questionId, a]) => ({ questionId, selectedOptionIds: a.selected, answeredAtSeconds: a.at })),
        }),
      });
      // 409: a newer Practice replaced this one (ABANDONED, D98); its answers are not counted
      if (res.status === 409) {
        forget({ id: attempt.id, subjectId: attempt.subjectId });
        setError("Bu mashq yopilgan: shu fanda yangi mashq boshlangan. Javoblar hisobga olinmadi.");
        setBusy(false);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      forget({ id: attempt.id, subjectId: attempt.subjectId });
      // Practice, Exam and Endless have their result screens; Shadow goes back to the subject.
      const withResult = attempt.mode === 'PRACTICE' || attempt.mode === 'EXAM_SIMULATION' || attempt.mode === 'ENDLESS';
      router.replace(withResult ? `/attempts/${attempt.id}/natija` : `/fanlar/${attempt.subjectId}`);
    } catch {
      setError("Yuborib bo'lmadi. Internetni tekshirib, qayta urining.");
      setBusy(false);
    }
  }, [answers, attempt.id, attempt.mode, attempt.subjectId, busy, router]);

  // Time is up: send what we have once.
  const autoSent = useRef(false);
  const remaining = deadline !== null ? Math.max(0, Math.ceil((deadline - now - behind) / 1000)) : null;
  useEffect(() => {
    if (remaining === 0 && !autoSent.current) {
      autoSent.current = true;
      void finish();
    }
  }, [remaining, finish]);

  // Practice feedback (D78, D79, D98): once a question has all its answers it is checked against the
  // key that came with the questions (D96), in the browser, and locked. Nothing is sent.
  const checks = useMemo(() => {
    const out: Record<string, Checked> = { ...remoteChecks };
    for (const x of questions) {
      const sel = answers[x.questionId]?.selected ?? [];
      if (!x.correctOptionIds || sel.length !== x.correctCount) continue;
      const right = new Set(x.correctOptionIds);
      out[x.questionId] = {
        correctOptionIds: x.correctOptionIds,
        isFullyCorrect: sel.every((id) => right.has(id)),
        explanation: x.explanation ?? null,
      };
    }
    return out;
  }, [answers, questions, remoteChecks]);
  // Endless still asks the server, once per question (until it gets its own queue).
  const asked = useRef(new Set<string>());
  const ask = useCallback(
    async (questionId: string, selectedOptionIds: string[]): Promise<Checked | null> => {
      if (asked.current.has(questionId)) return null;
      asked.current.add(questionId);
      try {
        const res = await fetch(`/api/attempts/${attempt.id}/check`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ questionId, selectedOptionIds }),
        });
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as Checked;
      } catch {
        asked.current.delete(questionId);
        return null;
      }
    },
    [attempt.id],
  );
  const check = useCallback(
    (questionId: string, selectedOptionIds: string[]) =>
      void ask(questionId, selectedOptionIds).then((c) => c && setChecks((prev) => ({ ...prev, [questionId]: c }))),
    [ask],
  );
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !attempt.instantFeedback) return;
    restored.current = true;
    for (const x of questions) {
      if (x.correctOptionIds) continue;
      const sel = answers[x.questionId]?.selected ?? [];
      if (sel.length === x.correctCount) check(x.questionId, sel);
    }
  }, [answers, attempt.instantFeedback, check, questions]);

  const q = questions[index]!;
  const checked = checks[q.questionId];
  const picked = answers[q.questionId]?.selected ?? [];
  const multi = q.type === 'MULTIPLE_CHOICE';
  const answered = questions.filter((x) => (answers[x.questionId]?.selected.length ?? 0) > 0).length;
  const unanswered = questions.length - answered;
  const origin = original?.[q.questionId];
  const elapsed = (now - started) / 1000;
  const endless = attempt.mode === 'ENDLESS';
  const last = index === questions.length - 1;
  // Endless streak (D41): runs of fully correct answers in the order shown; a wrong or skipped one breaks it.
  const streak = useMemo(() => {
    let run = 0;
    let best = 0;
    let current = 0;
    for (const x of questions) {
      const c = checks[x.questionId];
      if (!c) {
        if ((answers[x.questionId]?.selected.length ?? 0) === 0) break; // not reached yet
        continue; // answered, waiting for the check
      }
      run = c.isFullyCorrect ? run + 1 : 0;
      best = Math.max(best, run);
      current = run;
    }
    return { current, best };
  }, [answers, checks, questions]);

  function toggle(optionId: string, clickedAt: number) {
    if (checked) return;
    const at = Math.max(0, Math.floor((clickedAt - started) / 1000));
    setAnswers((prev) => {
      const cur = prev[q.questionId]?.selected ?? [];
      let next: string[];
      if (!multi) next = [optionId];
      else if (cur.includes(optionId)) next = cur.filter((id) => id !== optionId);
      else if (cur.length >= q.correctCount) return prev; // never more than the correct count (D27)
      else next = [...cur, optionId];
      return { ...prev, [q.questionId]: { selected: next, at } };
    });
    if (attempt.instantFeedback) {
      const cur = picked;
      const next = !multi ? [optionId] : cur.includes(optionId) ? cur.filter((id) => id !== optionId) : [...cur, optionId];
      if (next.length === q.correctCount && !q.correctOptionIds) check(q.questionId, next);
    }
  }

  const timer =
    remaining !== null
      ? { label: 'Qolgan vaqt', value: mmss(remaining) }
      : attempt.mode === 'SHADOW'
        ? { label: "O'tgan vaqt", value: mmss(elapsed) }
        : endless
          ? { label: `Streak · eng yaxshi ${streak.best}`, value: String(streak.current) }
          : null;
  const modeLabel = MODE_LABEL[attempt.mode];
  const letterOf = (id: string) => LETTERS[q.options.findIndex((o) => o.id === id)] ?? '?';

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <p className={styles.crumbs}>
          <strong>{attempt.subjectName}</strong>
          <span>/</span>
          <span>{modeLabel}</span>
        </p>
        <button type="button" className={styles.secondary} onClick={() => (attempt.mode === 'PRACTICE' || endless ? setExit(true) : setSheet(true))}>
          {endless ? "To'xtatish" : 'Yakunlash'}
        </button>
      </header>

      <main className={styles.content}>
        <section className={styles.progress}>
          <div className={styles.progressTop}>
            <div>
              <p className={styles.counter}>
                {attempt.mode === 'PRACTICE' ? `Savol № ${q.number} · ${index + 1} / ${questions.length}` : `Savol ${index + 1} / ${questions.length}`}
              </p>
              <p className={styles.sub}>
                {attempt.mode === 'SHADOW' ? 'Asl urinish' : modeLabel}
              </p>
            </div>
            {timer && (
              <div className={styles.timer}>
                <span>{timer.label}</span>
                <b>{timer.value}</b>
              </div>
            )}
          </div>
          <div className={styles.track}>
            <div className={styles.fill} style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
          </div>
        </section>

        <section className={styles.prompt}>
          <h1 className={styles.question}>{q.text}</h1>
          {multi ? (
            <div className={styles.multiHint}>
              <span className={styles.badge}>Ko&apos;p javobli</span>
              <p>
                {q.correctCount} ta javobni tanlang · {picked.length} / {q.correctCount}
              </p>
            </div>
          ) : (
            <p className={styles.hint}>Bitta javobni tanlang.</p>
          )}
        </section>

        {origin && (
          <div className={styles.original}>
            <Clock color="#97480c" size={14} />
            <span>
              {origin.selected.length > 0
                ? `Asl javobingiz ${origin.selected.map(letterOf).join(', ')} · ${Math.floor(origin.at / 60)}:${String(origin.at % 60).padStart(2, '0')} da tanlangan`
                : 'Asl urinishda javob berilmagan'}
            </span>
          </div>
        )}

        <div className={`${styles.options} ${multi ? styles.optionsMulti : ''}`} role={multi ? 'group' : 'radiogroup'}>
          {q.options.map((o, i) => {
            const on = picked.includes(o.id);
            const right = checked?.correctOptionIds.includes(o.id) ?? false;
            const wrong = !!checked && on && !right;
            const tone = right ? styles.optionRight : wrong ? styles.optionWrong : on && !checked ? styles.optionOn : '';
            return (
              <button
                key={o.id}
                type="button"
                role={multi ? 'checkbox' : 'radio'}
                aria-checked={on}
                disabled={!!checked}
                className={`${styles.option} ${tone}`}
                onClick={() => toggle(o.id, Date.now())}
              >
                <span className={styles.key}>{LETTERS[i]}</span>
                <span className={styles.optionText}>{o.text}</span>
                {right ? (
                  <Check color="#2f7d4f" size={16} />
                ) : wrong ? (
                  <Close color="#b3261e" size={16} />
                ) : checked ? null : multi ? (
                  <span className={`${styles.box} ${on ? styles.boxOn : ''}`}>{on && <Check />}</span>
                ) : (
                  <Radio checked={on} />
                )}
              </button>
            );
          })}
        </div>

        {checked && (
          <div className={`${styles.feedback} ${checked.isFullyCorrect ? styles.feedbackOk : styles.feedbackBad}`}>
            <b>{checked.isFullyCorrect ? "To'g'ri!" : "Noto'g'ri."}</b>
            {checked.explanation && <p>{checked.explanation}</p>}
          </div>
        )}

        {!checked && multi && picked.length > 0 && picked.length < q.correctCount && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>
              Yana {q.correctCount - picked.length} ta javob tanlang. Kam tanlasangiz ham davom etasiz, ball
              qisman bo&apos;ladi.
            </p>
          </div>
        )}

        {(attempt.mode === 'PRACTICE' || endless) && (
          <div className={styles.notice}>
            <Clock />
            <p>
              Javoblar shu brauzerda saqlanadi. Brauzerni yopsangiz yoki ma&apos;lumotlarni tozalasangiz, yuborilmagan
              javoblar yo&apos;qolishi mumkin. Tugatish uchun &quot;Yakunlash&quot; tugmasini bosing.
            </p>
          </div>
        )}
      </main>

      <footer className={styles.bottom}>
        <button type="button" className={styles.navigator} onClick={() => setSheet(true)}>
          <Grid />
          <span>
            {attempt.mode === 'SHADOW'
              ? 'Asl javobni qoldiring yoki boshqasini tanlang'
              : `${answered} / ${questions.length} javob berildi`}
          </span>
          <Up />
        </button>
        <div className={styles.nav}>
          <button type="button" className={styles.secondary} disabled={index === 0} onClick={() => setIndex(index - 1)}>
            ← Oldingi
          </button>
          {endless && last ? (
            // Endless ends when the questions run out (D41)
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void finish()}>
              Yakunlash
            </button>
          ) : (
            <button type="button" className={styles.primary} disabled={last} onClick={() => setIndex(index + 1)}>
              Keyingi →
            </button>
          )}
        </div>
      </footer>

      {exit && (
        <div className={styles.scrim} onClick={() => !busy && setExit(false)}>
          <div className={styles.sheet} role="dialog" aria-label={endless ? "To'xtatish" : 'Mashqdan chiqish'} onClick={(e) => e.stopPropagation()}>
            <span className={styles.grabber} />
            <h2 className={styles.exitTitle}>{endless ? "Endless'ni to'xtatasizmi?" : 'Mashqdan chiqasizmi?'}</h2>
            <p className={styles.exitText}>
              {endless
                ? "To'xtatsangiz urinish yakunlanadi va statistika ko'rsatiladi: javoblar soni, to'g'rilari va eng yaxshi streak. Keyin xohlagan payt yangisini boshlaysiz."
                : 'Chiqsangiz mashq yakunlangan hisoblanadi. Javob berilmagan savollar 0 ball, natija tarixda saqlanadi.'}
            </p>
            {error && <p className={styles.error}>{error}</p>}
            <div className={styles.nav}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => setExit(false)}>
                Davom etish
              </button>
              <button type="button" className={styles.primary} disabled={busy} onClick={() => void finish()}>
                {endless ? "To'xtatish" : 'Chiqish va yakunlash'}
              </button>
            </div>
          </div>
        </div>
      )}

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
              <span><i className={styles.dotDone} />Javob berilgan</span>
              <span><i className={styles.dotNow} />Joriy</span>
              <span><i className={styles.dotTodo} />Javobsiz</span>
            </div>
            <div className={styles.grid}>
              {questions.map((x, i) => {
                const done = (answers[x.questionId]?.selected.length ?? 0) > 0;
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
            {error && <p className={styles.error}>{error}</p>}
            <div className={styles.nav}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => setSheet(false)}>
                Davom etish
              </button>
              <button type="button" className={styles.primary} disabled={busy} onClick={() => void finish()}>
                {attempt.mode === 'EXAM_SIMULATION' ? 'Imtihonni yakunlash' : 'Yakunlash'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
