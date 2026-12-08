'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useStart } from '@/lib/use-start';
import type { PracticeSummary, ShadowOverview } from '@/lib/attempts';
import type { SubjectView } from '@/lib/subjects';
import ShadowButton from './shadow-button';
import styles from './practice.module.css';

const COUNTS = [10, 20, 30] as const;
/** Most questions in one Practice (D98) */
const MAX = 200;

const num = (n: number) => String(Math.round(n * 100) / 100);

export const dateLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'bugun';
  return d.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'short' });
};

/**
 * Figma S·10, with D98: a number range (optional) and a question count (optional)
 * work together, at most 200 questions; the order is by number unless shuffled.
 * The only element added to the design is the optional count field. Below it the
 * Practice summary (D100): attempts, total score and the latest result.
 */
export default function PracticeSetup({ subject, summary, shadow }: { subject: SubjectView; summary: PracticeSummary; shadow: ShadowOverview }) {
  const router = useRouter();
  const sample = !subject.hasAccess; // without access only the free samples are used (D37)
  const [count, setCount] = useState('20');
  const [pick, setPick] = useState<'all' | 'range'>('all');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('25');
  const [shuffled, setShuffled] = useState(false);
  const [instant, setInstant] = useState(true);
  const { busy, begin, fail } = useStart();
  const [error, setError] = useState<string | null>(null);

  const f = Number(from);
  const t = Number(to);
  const rangeOk = pick === 'all' || (Number.isInteger(f) && Number.isInteger(t) && f >= 1 && f <= t);
  const n = count === '' ? null : Number(count);
  const countOk = n === null || (Number.isInteger(n) && n >= 1 && n <= MAX);
  // Questions the range can hold (numbers may have gaps; the server counts exactly)
  const available = pick === 'range' ? Math.max(0, Math.min(t, subject.questionCount) - f + 1) : subject.questionCount;
  const tooMany = n === null && available > MAX;
  const ready = rangeOk && countOk && !tooMany;
  async function start() {
    const signal = begin();
    if (!signal) return;
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${subject.id}/practice`, {
        signal,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(sample
            ? {}
            : {
                ...(pick === 'range' ? { range: { from: f, to: t } } : {}),
                ...(n !== null ? { count: n } : {}),
                random: shuffled,
              }),
          instantFeedback: instant,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      if (signal.aborted) return;
      router.push(`/attempts/${id}`);
    } catch (e) {
      if (signal.aborted) return;
      setError(e instanceof Error && e.message === '400' ? "Savollar topilmadi yoki 200 tadan ko'p." : "Boshlab bo'lmadi. Qayta urinib ko'ring.");
      fail();
    }
  }

  return (
    <>
      <main className={styles.content}>
        {!sample && (
          <>
            <div className={styles.head}>
              <h2>Savollar</h2>
            </div>
            <div className={styles.segmented} role="radiogroup" aria-label="Savollarni tanlash">
              <button type="button" role="radio" aria-checked={pick === 'all'} className={styles.segment} onClick={() => setPick('all')}>
                Butun fan
              </button>
              <button type="button" role="radio" aria-checked={pick === 'range'} className={styles.segment} onClick={() => setPick('range')}>
                Raqam oralig&apos;i
              </button>
            </div>
            {pick === 'range' && (
              <div className={styles.rangeRow}>
                <label>
                  <span>Dan</span>
                  <input className={styles.rangeInput} inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} aria-invalid={!rangeOk} />
                </label>
                <label>
                  <span>Gacha</span>
                  <input className={styles.rangeInput} inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} aria-invalid={!rangeOk} />
                </label>
              </div>
            )}
            <div className={styles.segmented} role="radiogroup" aria-label="Savollar soni">
              {COUNTS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={count === String(c)} className={styles.segment} onClick={() => setCount(String(c))}>
                  {c}
                </button>
              ))}
            </div>
            <div className={styles.rangeRow}>
              <label>
                <span>Soni (ixtiyoriy)</span>
                <input className={styles.rangeInput} inputMode="numeric" value={count} placeholder="Hammasi" onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} aria-invalid={!countOk || tooMany} />
              </label>
            </div>
            <p className={ready ? styles.rangeHint : styles.error}>
              {!rangeOk
                ? "Oraliq 1 dan boshlanadi, «Dan» «Gacha» dan katta bo'lmaydi."
                : !countOk
                  ? `Soni 1 dan ${MAX} gacha bo'ladi.`
                  : tooMany
                    ? `Bu yerda ${MAX} tadan ko'p savol bor: ${MAX} yoki undan kam son kiriting.`
                    : n === null
                      ? `Barcha ${available} ta savol. Fanda jami ${subject.questionCount} ta.`
                      : `${n} ta savol tasodifiy tanlanadi${pick === 'range' ? ` (${f}–${t} oralig'idan)` : ''}. Fanda jami ${subject.questionCount} ta.`}
            </p>
            <div className={styles.switchRow}>
              <span>
                <b>Aralashtirish</b>
                <small>{shuffled ? 'Savollar tasodifiy tartibda' : "Savollar raqam tartibida, asl raqami bilan"}</small>
              </span>
              <button type="button" role="switch" aria-checked={shuffled} aria-label="Aralashtirish" className={`${styles.switch} ${shuffled ? styles.switchOn : ''}`} onClick={() => setShuffled(!shuffled)} />
            </div>
          </>
        )}
        {sample && <p className={styles.sampleNote}>Bepul namuna: {subject.sampleCount} ta savol.</p>}

        <div className={styles.switchRow}>
          <span>
            <b>To&apos;g&apos;ri javobni darhol ko&apos;rsatish</b>
            <small>Har javobdan keyin</small>
          </span>
          <button type="button" role="switch" aria-checked={instant} aria-label="Darhol ko'rsatish" className={`${styles.switch} ${instant ? styles.switchOn : ''}`} onClick={() => setInstant(!instant)} />
        </div>

        <div className={styles.notice}>Practice reyting balli bermaydi. Oxirgi natija saqlanadi va keyin uni qayta ishlash mumkin.</div>
        {error && <p className={styles.error}>{error}</p>}

        {summary.last && (
          <>
            <div className={styles.head}>
              <h2>Natijalar</h2>
              <span>{summary.attempts} ta urinish</span>
            </div>
            <ul className={styles.history}>
              <li>
                <div className={styles.historyRow}>
                  <span>
                    <b>Umumiy ball: {num(summary.totalScore)}</b>
                    <small>Barcha urinishlar, qayta ishlash bilan</small>
                  </span>
                </div>
              </li>
              <li>
                <Link href={`/attempts/${summary.last.id}/natija`} className={styles.historyRow}>
                  <span>
                    <b>
                      Oxirgi urinish: {num(summary.last.score)} / {num(summary.last.maxScore)} · {Math.round(summary.last.scorePercent)}%
                    </b>
                    <small>
                      {summary.last.mode === 'SHADOW' ? 'Qayta ishlash' : 'Practice'} · {summary.last.totalQuestions} savol
                      {summary.last.finishedAt ? ` · ${dateLabel(summary.last.finishedAt)}` : ''}
                      {summary.last.isSample ? ' · namuna' : ''}
                    </small>
                    <small>
                      {summary.last.fullyCorrect} to&apos;g&apos;ri · {summary.last.partial} qisman · {summary.last.wrong} noto&apos;g&apos;ri
                    </small>
                  </span>
                </Link>
              </li>
            </ul>
          </>
        )}
      </main>
      <footer className={styles.bottom}>
        {shadow.source && <ShadowButton subjectId={subject.id} />}
        <button type="button" className={styles.primary} disabled={busy || (!sample && !ready)} onClick={() => void start()}>
          Mashqni boshlash
        </button>
      </footer>
    </>
  );
}
