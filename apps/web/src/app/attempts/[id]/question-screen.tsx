'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { MODE_LABEL, mmss, type Answers, type AttemptView, type OriginalAnswer } from '@/lib/attempts';
import { Check, Clock, Close, Grid, Radio, Up, Warn } from './icons';
import styles from './question-screen.module.css';

const LETTERS = 'ABCDEFGHIJ';
const storageKey = (id: string) => `sessiya:attempt:${id}`;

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

function Screen({ attempt, original }: Props) {
  const router = useRouter();
  const { questions } = attempt;
  const [answers, setAnswers] = useState<Answers>(() => restore({ attempt, original }));
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const started = useMemo(() => new Date(attempt.startedAt).getTime(), [attempt.startedAt]);
  const deadline = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(attempt.id), JSON.stringify(answers));
    } catch {}
  }, [answers, attempt.id]);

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
      if (!res.ok) throw new Error(String(res.status));
      try {
        localStorage.removeItem(storageKey(attempt.id));
      } catch {}
      // Result screens arrive with M8/M9; until then back to the subject.
      router.replace(`/fanlar/${attempt.subjectId}`);
    } catch {
      setError("Yuborib bo'lmadi. Internetni tekshirib, qayta urining.");
      setBusy(false);
    }
  }, [answers, attempt.id, attempt.subjectId, busy, router]);

  // Time is up: send what we have once.
  const autoSent = useRef(false);
  const remaining = deadline !== null ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  useEffect(() => {
    if (remaining === 0 && !autoSent.current) {
      autoSent.current = true;
      void finish();
    }
  }, [remaining, finish]);

  const q = questions[index]!;
  const picked = answers[q.questionId]?.selected ?? [];
  const multi = q.type === 'MULTIPLE_CHOICE';
  const answered = questions.filter((x) => (answers[x.questionId]?.selected.length ?? 0) > 0).length;
  const unanswered = questions.length - answered;
  const origin = original?.[q.questionId];
  const elapsed = (now - started) / 1000;

  function toggle(optionId: string, clickedAt: number) {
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
  }

  const timer =
    remaining !== null
      ? { label: 'Qolgan vaqt', value: mmss(remaining) }
      : attempt.mode === 'SHADOW'
        ? { label: "O'tgan vaqt", value: mmss(elapsed) }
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
        <button type="button" className={styles.secondary} onClick={() => setSheet(true)}>
          Yakunlash
        </button>
      </header>

      <main className={styles.content}>
        <section className={styles.progress}>
          <div className={styles.progressTop}>
            <div>
              <p className={styles.counter}>
                Savol {index + 1} / {questions.length}
              </p>
              <p className={styles.sub}>
                {attempt.mode === 'SHADOW' ? 'Asl urinish' : [modeLabel, q.topic].filter(Boolean).join(' · ')}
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
            return (
              <button
                key={o.id}
                type="button"
                role={multi ? 'checkbox' : 'radio'}
                aria-checked={on}
                className={`${styles.option} ${on ? styles.optionOn : ''}`}
                onClick={() => toggle(o.id, Date.now())}
              >
                <span className={styles.key}>{LETTERS[i]}</span>
                <span className={styles.optionText}>{o.text}</span>
                {multi ? (
                  <span className={`${styles.box} ${on ? styles.boxOn : ''}`}>{on && <Check />}</span>
                ) : (
                  <Radio checked={on} />
                )}
              </button>
            );
          })}
        </div>

        {multi && picked.length > 0 && picked.length < q.correctCount && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>
              Yana {q.correctCount - picked.length} ta javob tanlang. Kam tanlasangiz ham davom etasiz, ball
              qisman bo&apos;ladi.
            </p>
          </div>
        )}

        {attempt.mode === 'PRACTICE' && (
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
          <button
            type="button"
            className={styles.primary}
            disabled={index === questions.length - 1}
            onClick={() => setIndex(index + 1)}
          >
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
