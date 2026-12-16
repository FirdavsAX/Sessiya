'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import { call, participantError, type LookupResult, type Participation } from '@/lib/assessment';
import { Loading } from '../spinner';
import styles from '../student.module.css';

/** Exactly one: the link's token or the typed access code. */
type Access = { accessToken: string; accessCode?: undefined } | { accessCode: string; accessToken?: undefined };

/**
 * Joining an assessment (D133): the link's token or the typed access code
 * names it, the Telegram session names the user, and the identity code from
 * the organiser proves they are meant to take it. Someone who already joined
 * goes straight to the assessment.
 */
export default function JoinFlow({ access, onBack }: { access: Access; onBack?: () => void }) {
  const router = useRouter();
  const { accessToken, accessCode } = access;
  const [found, setFound] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const body = accessToken !== undefined ? { accessToken } : { accessCode };
    void call<LookupResult>('/participations/lookup', 'POST', body).then((r) => {
      if (!active) return;
      if (!r.ok) return setError(participantError(r));
      if (r.data.participation) return router.replace(`/assessments/${r.data.assessment.id}`);
      setFound(r.data);
    });
    return () => {
      active = false;
    };
  }, [accessToken, accessCode, attempt, router]);

  async function join(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setJoinError(null);
    const r = await call<Participation>('/participations', 'POST', {
      ...(accessToken !== undefined ? { accessToken } : { accessCode }),
      identityCode: code.trim(),
    });
    if (!r.ok) {
      setBusy(false);
      return setJoinError(participantError(r));
    }
    router.replace(`/assessments/${r.data.assessment.id}`);
  }

  if (error) {
    return (
      <>
        <p className={styles.error} role="alert">
          {error}
        </p>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => {
            setError(null);
            if (onBack) onBack();
            else setAttempt((n) => n + 1);
          }}
        >
          {onBack ? 'Orqaga' : 'Qayta urinish'}
        </button>
      </>
    );
  }
  if (!found) return <Loading size={40} />;

  const a = found.assessment;
  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>{a.title}</h1>
        <p className={styles.subtitle}>{a.subject.name}</p>
      </div>
      {a.description && <p className={styles.note}>{a.description}</p>}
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
            <span className={styles.rowTitle}>Test</span>
            <span className={styles.rowMeta}>
              {a.questionCount} savol · {a.durationMinutes} daqiqa
            </span>
          </span>
        </li>
      </ul>
      <form onSubmit={join} className={`${styles.accessCard} ${styles.codeForm}`}>
        <label htmlFor="identity-code" className={styles.label}>
          Identity code
        </label>
        <div className={styles.codeRow}>
          <input
            id="identity-code"
            className={styles.input}
            placeholder="XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={joinError ? true : undefined}
          />
          <button type="submit" className={styles.primaryButton} disabled={busy || !code.trim()}>
            {busy ? 'Tekshirilmoqda…' : "Qo'shilish"}
          </button>
        </div>
        {joinError && (
          <p className={styles.error} role="alert">
            {joinError}
          </p>
        )}
        <p className={styles.hint}>Kodni o&apos;qituvchi beradi. U siz shu nazoratda qatnashishingizni tasdiqlaydi.</p>
      </form>
    </>
  );
}
