'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import { call, clock, durationText, participantError, type MyResult, type Participation } from '@/lib/assessment';
import { percent, score, verdict } from '@/lib/organizer';
import { AssessmentRanking } from './ranking';
import { AnswerList } from '../../_organizer/answer-list';
import { Badge } from '../../student-ui';
import { Loading } from '../../spinner';
import styles from '../../student.module.css';

type Loaded = { participation: Participation; result: MyResult; at: number };

/**
 * The student's page of one assessment (D133–D135). Everything comes from the
 * server: whether they wait for the start, may start or continue, and what of
 * the result they may see. The countdowns only count down to the server's
 * times and then ask again.
 */
export default function ParticipationView({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([call<Participation>(`/participations/${id}`), call<MyResult>(`/assessment-results/${id}`)]);
    if (!p.ok) return setError(participantError(p));
    if (!r.ok) return setError(participantError(r));
    setError(null);
    setData({ participation: p.data, result: r.data, at: Date.now() });
  }, [id]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (active) await load();
    })();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [load]);

  // Ask the server again when a countdown it gave reaches zero (start, or the participant's deadline)
  const p = data?.participation;
  const elapsed = data ? Math.floor((now - data.at) / 1000) : 0;
  const waitLeft = p?.state === 'WAITING' ? Math.max(0, Math.ceil((new Date(p.startedAt).getTime() - data!.at) / 1000) - elapsed) : null;
  const timeLeft = p?.state === 'ACTIVE' ? Math.max(0, p.remainingSeconds - elapsed) : null;
  useEffect(() => {
    if (waitLeft === 0 || timeLeft === 0) {
      const t = setTimeout(() => void load(), 1500);
      return () => clearTimeout(t);
    }
  }, [waitLeft, timeLeft, load]);

  // The result, then the ranking, may open later by themselves (after the end): ask again then
  const opensAt = data
    ? ((data.result.disclosure.result ? null : data.result.disclosure.resultAvailableAt) ?? data.result.ranking?.availableAt)
    : null;
  useEffect(() => {
    if (!opensAt) return;
    const wait = new Date(opensAt).getTime() - Date.now() + 2000;
    if (wait > 24 * 3600_000) return;
    const t = setTimeout(() => void load(), Math.max(2000, wait));
    return () => clearTimeout(t);
  }, [opensAt, load]);

  if (error && !data) {
    return (
      <>
        <p className={styles.error} role="alert">
          {error}
        </p>
        <button type="button" className={styles.secondaryButton} onClick={() => void load()}>
          Qayta urinish
        </button>
      </>
    );
  }
  if (!data || !p) return <Loading size={40} />;

  const { result } = data;
  const a = p.assessment;
  const attempt = result.attempt;
  const rule = result.assessment;
  const cancelled = result.assessment.status === 'CANCELLED';
  const finished = attempt && attempt.status !== 'IN_PROGRESS';
  const canWork = !cancelled && p.state === 'ACTIVE' && (!attempt || attempt.status === 'IN_PROGRESS');

  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>{a.title}</h1>
        <p className={styles.subtitle}>{a.subject.name}</p>
      </div>

      <ul className={styles.list}>
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>Vaqt oynasi</span>
            <span className={styles.rowMeta}>
              {formatDate(a.startsAt, true)} – {formatDate(a.endsAt, true)}
            </span>
          </span>
        </li>
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>Sizning vaqtingiz</span>
            <span className={styles.rowMeta}>
              {durationText(p.allottedSeconds)} · {a.questionCount} savol
              {p.allottedSeconds < a.durationMinutes * 60 && ' (tugash vaqtigacha qolgani)'}
            </span>
          </span>
        </li>
        <li className={styles.row}>
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>Baholash</span>
            <span className={styles.rowMeta}>
              {[
                `Jami ${score(rule.totalPoints)} ball`,
                rule.passPoints !== null && `o'tish ${score(rule.passPoints)} ball`,
                ...(rule.gradeScale ?? []).map((l) => `${l.label}: ${l.minPercent}% dan`),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </li>
      </ul>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {cancelled && <p className={styles.note}>Nazorat o&apos;qituvchi tomonidan bekor qilingan.</p>}

      {!cancelled && p.state === 'WAITING' && (
        <div className={styles.accessCard}>
          <div className={styles.accessHead}>
            <h2>Boshlanishiga</h2>
            <span>{clock(waitLeft ?? 0)}</span>
          </div>
          <p className={styles.cardText}>Siz ro&apos;yxatdasiz. Nazorat boshlanganda shu yerda «Boshlash» tugmasi chiqadi.</p>
        </div>
      )}

      {canWork && (
        <div className={styles.accessCard}>
          <div className={styles.accessHead}>
            <h2>{attempt ? 'Test davom etmoqda' : 'Testni boshlash'}</h2>
            <span>{clock(timeLeft ?? 0)}</span>
          </div>
          <p className={styles.cardText}>
            {attempt
              ? "Javoblaringiz saqlangan. Vaqt to'xtamaydi: qolgan vaqt ichida davom eting."
              : "Boshlaganingizdan keyin ham vaqt sizning muddatingiz bo'yicha hisoblanadi. Har bir javob darhol saqlanadi."}
          </p>
          <button type="button" className={styles.primaryButton} onClick={() => router.push(`/assessments/${id}/test`)}>
            {attempt ? 'Davom ettirish' : 'Boshlash'}
          </button>
        </div>
      )}

      {!cancelled && !finished && p.state === 'TIME_UP' && !attempt && <p className={styles.note}>Vaqtingiz tugagan: test boshlanmadi.</p>}

      {(finished || (cancelled && attempt)) && <ResultBlock r={result} />}

      {result.ranking && <AssessmentRanking id={id} ranking={result.ranking} />}
    </>
  );
}

/** The result as far as the organiser's settings allow (D135). */
function ResultBlock({ r }: { r: MyResult }) {
  const { disclosure, result, attempt } = r;
  return (
    <section className={styles.titleBlock} style={{ gap: 14 }}>
      <div className={styles.sectionHead}>
        <h2>Natija</h2>
        {attempt && <Badge tone="muted">{attempt.status === 'EXPIRED' ? 'Vaqt tugagan' : 'Topshirilgan'}</Badge>}
      </div>
      {result ? (
        <div className={styles.card}>
          <strong style={{ fontSize: 22 }}>
            {score(result.score)} / {score(result.maxScore)} ball · {percent(result.scorePercent)}
          </strong>
          {verdict(result) && <strong>{verdict(result)}</strong>}
          <span className={styles.rowMeta}>
            To&apos;g&apos;ri {result.correctCount} · noto&apos;g&apos;ri {result.incorrectCount} · javobsiz {result.unansweredCount}
          </span>
        </div>
      ) : (
        <p className={styles.note}>
          {disclosure.resultAvailableAt
            ? `Natija ${formatDate(disclosure.resultAvailableAt, true)} dan keyin ko'rinadi.`
            : attempt?.status === 'IN_PROGRESS'
              ? ''
              : "Natijani o'qituvchi hozircha ko'rsatmaydi."}
        </p>
      )}
      {result && !disclosure.answers && disclosure.answersAvailableAt && (
        <p className={styles.note}>To&apos;g&apos;ri javoblar {formatDate(disclosure.answersAvailableAt, true)} dan keyin ochiladi.</p>
      )}
      {r.questions && r.questions.length > 0 && <AnswerList questions={r.questions} />}
    </section>
  );
}
