'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { MODE_LABEL, answerBody, answersKey, isAnswered, isRight, mmss, needsCheck, practiceKey, type Answers, type AttemptView, type Checked, type OriginalAnswer } from '@/lib/attempts';
import type { Point } from '@/lib/hotspot';
import { filledCount, isPlacement, placementHint } from '@/lib/placement';
import { useRunningTest } from '@/lib/telegram';
import { HotspotPicture, QuestionPicture, usePreload } from '../../question-picture';
import { QuestionText } from '../../question-text';
import { PlacementAnswer } from '../../placement-answer';
import { Check, Clock, Close, Grid, Radio, Up, Warn } from './icons';
import styles from './question-screen.module.css';

const LETTERS = 'ABCDEFGHIJ';
const storageKey = answersKey;

type Props = {
  attempt: AttemptView;
  /** Shadow only: the answers of the attempt it repeats, by question id (D100) */
  original?: Record<string, OriginalAnswer>;
};

/**
 * The one question screen for every mode (Figma S·05–S·07, S·13). Modes differ
 * only through the attempt: a deadline gives the countdown, `original` gives the
 * Shadow reminder of the last answer (D100), Practice and Shadow show the
 * "answers may be lost" notice (D77).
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

/** This attempt's answers saved in this browser. A Shadow starts empty too: the last answers are only a reminder (D100). */
function restore(attempt: AttemptView): Answers {
  try {
    return JSON.parse(localStorage.getItem(storageKey(attempt.id)) ?? '{}') as Answers;
  } catch {
    return {};
  }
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
  useRunningTest(true);
  const { questions } = attempt;
  const [answers, setAnswers] = useState<Answers>(() => restore(attempt));
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [exit, setExit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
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
            .filter(([, a]) => isAnswered(a))
            .map(([questionId, a]) => answerBody(questionId, a)),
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
      // Practice, Shadow and Exam have their result screens (Endless has its own screen)
      router.replace(`/attempts/${attempt.id}/natija`);
    } catch {
      setError("Yuborib bo'lmadi. Internetni tekshirib, qayta urining.");
      setBusy(false);
    }
  }, [answers, attempt.id, attempt.subjectId, busy, router]);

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
  // Hotspot, matching and ordering are checked when the student says so (D141, D142).
  const checks = useMemo(() => {
    const out: Record<string, Checked> = {};
    for (const x of questions) {
      const a = answers[x.questionId];
      if (!x.correctOptionIds || !a || !(needsCheck(x.type) ? a.checked && isAnswered(a) : a.selected.length === x.correctCount)) continue;
      out[x.questionId] = {
        correctOptionIds: x.correctOptionIds,
        isFullyCorrect: isRight(x, a),
        explanation: x.explanation ?? null,
      };
    }
    return out;
  }, [answers, questions]);

  const q = questions[index]!;
  const checked = checks[q.questionId];
  const picked = answers[q.questionId]?.selected ?? [];
  const multi = q.type === 'MULTIPLE_CHOICE';
  const answered = questions.filter((x) => isAnswered(answers[x.questionId])).length;
  const unanswered = questions.length - answered;
  const hotspot = q.type === 'HOTSPOT';
  const placement = isPlacement(q.type);
  const filled = placement ? filledCount(picked) : 0;
  const point = answers[q.questionId]?.point ?? null;
  const before = original?.[q.questionId]?.selectedOptionIds ?? [];
  const pointBefore = original?.[q.questionId]?.selectedPoint ?? null;
  // Practice and Shadow: the question's number, the exit sheet and the notice (D100: Shadow works like Practice)
  const learning = attempt.mode === 'PRACTICE' || attempt.mode === 'SHADOW';
  const last = index === questions.length - 1;
  usePreload(questions.slice(index + 1, index + 3).map((x) => x.image));

  const putPoint = (next: Point | null) => setAnswers((prev) => ({ ...prev, [q.questionId]: { selected: [], point: next } }));
  const putPlaces = (selected: string[]) => setAnswers((prev) => ({ ...prev, [q.questionId]: { selected } }));
  const check = () => setAnswers((prev) => ({ ...prev, [q.questionId]: { ...prev[q.questionId]!, checked: true } }));

  function toggle(optionId: string) {
    if (checked) return;
    setAnswers((prev) => {
      const cur = prev[q.questionId]?.selected ?? [];
      let next: string[];
      if (!multi) next = [optionId];
      else if (cur.includes(optionId)) next = cur.filter((id) => id !== optionId);
      else if (cur.length >= q.correctCount) return prev; // never more than the correct count (D27)
      else next = [...cur, optionId];
      return { ...prev, [q.questionId]: { selected: next } };
    });
  }

  // Only an exam counts down; a Shadow shows no time of its own or of the attempt it repeats (D100)
  const timer = remaining !== null ? { label: 'Qolgan vaqt', value: mmss(remaining) } : null;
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
        <button type="button" className={styles.secondary} onClick={() => (learning ? setExit(true) : setSheet(true))}>
          Yakunlash
        </button>
      </header>

      <main className={styles.content}>
        <section className={styles.progress}>
          <div className={styles.progressTop}>
            <div>
              <p className={styles.counter}>
                {learning ? `Savol № ${q.number} · ${index + 1} / ${questions.length}` : `Savol ${index + 1} / ${questions.length}`}
              </p>
              <p className={styles.sub}>{modeLabel}</p>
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
              point={point}
              onChange={checked ? undefined : putPoint}
              areas={checked ? q.correctAreas : null}
              correct={checked?.isFullyCorrect}
              before={pointBefore}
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
            onChange={checked ? undefined : putPlaces}
            correctIds={checked?.correctOptionIds}
            before={before}
          />
        )}

        {needsCheck(q.type) && q.correctOptionIds && !checked && (
          <div className={styles.nav}>
            <button type="button" className={styles.primary} disabled={hotspot ? !point : filled < q.correctCount} onClick={check}>
              Tekshirish
            </button>
          </div>
        )}

        {pointBefore && <p className={styles.original}>Oldingi urinishdagi joyingiz rasmda uzuq chiziqli doira bilan ko&apos;rsatilgan.</p>}

        {!placement && before.length > 0 && (
          <p className={styles.original}>
            Oldingi urinishda siz {before.map(letterOf).join(', ')} {before.length > 1 ? 'variantlarini' : 'variantini'} tanlagansiz.
          </p>
        )}

        {!hotspot && !placement && <div className={`${styles.options} ${multi ? styles.optionsMulti : ''}`} role={multi ? 'group' : 'radiogroup'}>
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
                onClick={() => toggle(o.id)}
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
        </div>}

        {checked && (
          <div className={`${styles.feedback} ${checked.isFullyCorrect ? styles.feedbackOk : styles.feedbackBad}`}>
            <b>{checked.isFullyCorrect ? "To'g'ri!" : "Noto'g'ri."}</b>
            {checked.explanation && <p>{checked.explanation}</p>}
          </div>
        )}

        {!checked && !q.correctOptionIds && placement && filled > 0 && filled < q.correctCount && (
          <div className={`${styles.notice} ${styles.noticeAccent}`}>
            <Warn />
            <p>Yana {q.correctCount - filled} ta o&apos;rin bo&apos;sh. Shunday qoldirsangiz, ball qisman bo&apos;ladi.</p>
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

        {learning && (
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

      {exit && (
        <div className={styles.scrim} onClick={() => !busy && setExit(false)}>
          <div className={styles.sheet} role="dialog" aria-label="Mashqdan chiqish" onClick={(e) => e.stopPropagation()}>
            <span className={styles.grabber} />
            <h2 className={styles.exitTitle}>Mashqdan chiqasizmi?</h2>
            <p className={styles.exitText}>
              Chiqsangiz mashq yakunlangan hisoblanadi. Javob berilmagan savollar 0 ball, natija oxirgi natija sifatida saqlanadi.
            </p>
            {error && <p className={styles.error}>{error}</p>}
            <div className={styles.nav}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => setExit(false)}>
                Davom etish
              </button>
              <button type="button" className={styles.primary} disabled={busy} onClick={() => void finish()}>
                Chiqish va yakunlash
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
                const done = isAnswered(answers[x.questionId]);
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
