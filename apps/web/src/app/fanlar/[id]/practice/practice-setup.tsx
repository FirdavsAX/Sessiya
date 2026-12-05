'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PracticeHistoryItem } from '@/lib/attempts';
import type { SubjectView } from '@/lib/subjects';
import { Check } from '../../../attempts/[id]/icons';
import styles from './practice.module.css';

const COUNTS = [10, 20, 30] as const;

export const dateLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'bugun';
  return d.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'short' });
};

/** Figma S·10: topics, question count and the "show the right answer at once" switch (D70, D79). */
export default function PracticeSetup({ subject, history }: { subject: SubjectView; history: PracticeHistoryItem[] }) {
  const router = useRouter();
  const sample = !subject.hasAccess; // without access only the free samples are used (D37)
  const [topics, setTopics] = useState<Set<string>>(() => new Set(subject.topics.map((t) => t.id)));
  const [count, setCount] = useState<(typeof COUNTS)[number]>(20);
  const [pick, setPick] = useState<'random' | 'range'>('random');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('25');
  const [shuffled, setShuffled] = useState(false);
  const [instant, setInstant] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const f = Number(from);
  const t = Number(to);
  const rangeOk = Number.isInteger(f) && Number.isInteger(t) && f >= 1 && f <= t && t - f < 100;
  const all = topics.size === subject.topics.length;
  const toggle = (id: string) =>
    setTopics((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${subject.id}/practice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(sample
            ? {}
            : {
                ...(pick === 'range' ? { range: { from: f, to: t }, random: shuffled } : { count }),
                ...(all ? {} : { topicIds: [...topics] }),
              }),
          instantFeedback: instant,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      router.push(`/attempts/${id}`);
    } catch (e) {
      setError(e instanceof Error && e.message === '400' ? "Tanlangan mavzularda savol topilmadi." : "Boshlab bo'lmadi. Qayta urinib ko'ring.");
      setBusy(false);
    }
  }

  return (
    <>
      <main className={styles.content}>
        {!sample && (
          <>
            <div className={styles.head}>
              <h2>Mavzular</h2>
              <span>{all ? 'Hammasi' : `${topics.size} ta tanlandi`}</span>
            </div>
            <ul className={styles.topics}>
              {subject.topics.map((t) => {
                const on = topics.has(t.id);
                return (
                  <li key={t.id}>
                    <button type="button" role="checkbox" aria-checked={on} className={styles.topic} onClick={() => toggle(t.id)}>
                      <span className={`${styles.box} ${on ? styles.boxOn : ''}`}>{on && <Check size={12} />}</span>
                      {t.name}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className={styles.head}>
              <h2>Savollar</h2>
            </div>
            <div className={styles.segmented} role="radiogroup" aria-label="Savollarni tanlash">
              <button type="button" role="radio" aria-checked={pick === 'random'} className={styles.segment} onClick={() => setPick('random')}>
                Tasodifiy
              </button>
              <button type="button" role="radio" aria-checked={pick === 'range'} className={styles.segment} onClick={() => setPick('range')}>
                Raqam oralig&apos;i
              </button>
            </div>
            {pick === 'random' ? (
              <div className={styles.segmented} role="radiogroup" aria-label="Savollar soni">
                {COUNTS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={count === c} className={styles.segment} onClick={() => setCount(c)}>
                    {c}
                  </button>
                ))}
              </div>
            ) : (
              <>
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
                <p className={rangeOk ? styles.rangeHint : styles.error}>
                  {rangeOk ? `${t - f + 1} ta savol, raqam tartibida. Fanda jami ${subject.questionCount} ta.` : "Oraliq 1 dan boshlanib, ko'pi bilan 100 ta savol bo'lishi kerak."}
                </p>
                <div className={styles.switchRow}>
                  <span>
                    <b>Aralashtirish</b>
                    <small>Oraliqdagi savollar tasodifiy tartibda</small>
                  </span>
                  <button type="button" role="switch" aria-checked={shuffled} aria-label="Aralashtirish" className={`${styles.switch} ${shuffled ? styles.switchOn : ''}`} onClick={() => setShuffled(!shuffled)} />
                </div>
              </>
            )}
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

        <div className={styles.notice}>Practice ball bermaydi. Natija tarixda saqlanadi va keyin qayta ishlash mumkin.</div>
        {error && <p className={styles.error}>{error}</p>}

        {history.length > 0 && (
          <>
            <div className={styles.head}>
              <h2>Oldingi urinishlar</h2>
              <span>{history.length} ta</span>
            </div>
            <ul className={styles.history}>
              {history.map((h) => (
                <li key={h.id}>
                  <Link href={`/attempts/${h.id}/natija`} className={styles.historyRow}>
                    <span>
                      <b>
                        {h.score} / {h.maxScore} · {Math.round(h.scorePercent)}%
                      </b>
                      <small>
                        {h.totalQuestions} savol · {dateLabel(h.startedAt)}
                        {h.isSample ? ' · namuna' : ''}
                      </small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <footer className={styles.bottom}>
        <button type="button" className={styles.primary} disabled={busy || (!sample && (topics.size === 0 || (pick === 'range' && !rangeOk)))} onClick={() => void start()}>
          Mashqni boshlash
        </button>
      </footer>
    </>
  );
}
