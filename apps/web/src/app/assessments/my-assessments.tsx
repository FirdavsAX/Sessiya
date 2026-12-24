'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatDate } from '@/lib/admin';
import { call, participantError, type MyResult } from '@/lib/assessment';
import { percent, verdict } from '@/lib/organizer';
import { Badge, meta } from '../student-ui';
import { Loading } from '../spinner';
import JoinFlow from './join-flow';
import styles from '../student.module.css';

/** Where an assessment stands for this participant, in one short label. */
export function stateLabel(r: MyResult): { text: string; tone: 'accent' | 'success' | 'muted' } {
  const s = r.assessment.status;
  if (s === 'CANCELLED') return { text: 'Bekor qilingan', tone: 'muted' };
  if (r.attempt?.status === 'IN_PROGRESS') return { text: 'Davom etmoqda', tone: 'accent' };
  // Green only for a result that is not a fail; without a pass mark there is none (D138)
  if (r.result) return { text: percent(r.result.scorePercent), tone: r.result.passed === false ? 'muted' : 'success' };
  if (r.attempt) return { text: 'Topshirilgan', tone: 'muted' };
  if (s === 'COMPLETED') return { text: 'Qatnashmagan', tone: 'muted' };
  if (s === 'PUBLISHED') return { text: 'Kutilmoqda', tone: 'muted' };
  return { text: 'Ochiq', tone: 'accent' };
}

/**
 * Join with an access code, and the assessments joined so far with their
 * state and result (GET /api/assessment-results, D135).
 */
export default function MyAssessments() {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState<string | null>(null);
  const [list, setList] = useState<MyResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void call<MyResult[]>('/assessment-results').then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(participantError(r));
    });
    return () => {
      active = false;
    };
  }, []);

  if (joining) return <JoinFlow access={{ accessCode: joining }} onBack={() => setJoining(null)} />;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.trim()) setJoining(code.trim());
  }

  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>Nazoratlar</h1>
        <p className={styles.subtitle}>O&apos;qituvchi o&apos;tkazadigan nazorat va imtihonlar.</p>
      </div>

      <form onSubmit={submit} className={`${styles.accessCard} ${styles.codeForm}`}>
        <label htmlFor="access-code" className={styles.label}>
          Kirish kodi
        </label>
        <div className={styles.codeRow}>
          <input
            id="access-code"
            className={styles.input}
            placeholder="XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" className={styles.primaryButton} disabled={!code.trim()}>
            Davom etish
          </button>
        </div>
        <p className={styles.hint}>Kodni yoki havolani o&apos;qituvchi beradi. Keyin identity code so&apos;raladi.</p>
      </form>

      <section>
        <div className={styles.sectionHead}>
          <h2>Mening nazoratlarim</h2>
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {!list && !error && <Loading size={32} />}
        {list && list.length === 0 && <p className={styles.empty}>Hali nazoratga qo&apos;shilmagansiz.</p>}
        {list && list.length > 0 && (
          <ul className={styles.list}>
            {list.map((r) => {
              const label = stateLabel(r);
              return (
                <li key={r.assessment.id}>
                  <Link href={`/assessments/${r.assessment.id}`} className={styles.row}>
                    <span className={styles.rowText}>
                      <span className={styles.rowTitle}>{r.assessment.title}</span>
                      <span className={styles.rowMeta}>
                        {meta(r.assessment.subject.name, formatDate(r.assessment.startsAt, true), r.result && verdict(r.result))}
                      </span>
                    </span>
                    <Badge tone={label.tone}>{label.text}</Badge>
                    <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
