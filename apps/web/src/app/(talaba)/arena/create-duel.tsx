'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../../student.module.css';

/**
 * Pick an owned subject and create the Duel; the invitation link is on the Duel page.
 *
 * Next.js keeps this page mounted but hidden after navigating away
 * (cacheComponents, React Activity), so its state survives: without a reset the
 * button came back as "Yaratilmoqda…" after the Duel page and "back". Hiding
 * the page resets the button and drops a request still in flight, so a late
 * answer never navigates the student away from where they went.
 */
export default function CreateDuel({ subjects }: { subjects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
      setBusy(false);
    },
    [],
  );

  if (subjects.length === 0) {
    return (
      <section className={`${styles.card} ${styles.accessCard}`}>
        <p className={styles.cardText}>Duel faqat o&apos;z universitetingiz yoki maktabingizdagi olingan fanlardan ochiladi. Avval fanni oling.</p>
        <Link href="/?tab=katalog" className={styles.secondaryButton}>
          Fanlar katalogi
        </Link>
      </section>
    );
  }

  async function create() {
    if (pending.current) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/duels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subjectId }),
        signal: ctrl.signal,
      });
      if (res.status === 403) throw new Error("Duel faqat o'z universitetingiz yoki maktabingizdagi olingan fandan ochiladi.");
      if (res.status === 400) throw new Error("Bu fanda duel uchun kamida 25 ta savol bo'lishi kerak.");
      if (!res.ok) throw new Error("Duel yaratib bo'lmadi. Qayta urinib ko'ring.");
      const { id } = (await res.json()) as { id: string };
      if (ctrl.signal.aborted) return;
      router.push(`/arena/duel/${id}`);
      // The button stays busy until the page is hidden by the navigation (see above).
    } catch (e) {
      if (ctrl.signal.aborted) return;
      pending.current = null;
      setError(e instanceof Error ? e.message : "Duel yaratib bo'lmadi.");
      setBusy(false);
    }
  }

  return (
    <section className={`${styles.card} ${styles.accessCard}`}>
      <label className={styles.label} htmlFor="duel-subject">
        Fan
      </label>
      <select id="duel-subject" className={styles.input} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={busy}>
        {subjects.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <p className={styles.note}>Taklif havolasi 10 daqiqa amal qiladi. Raqibda ham shu fan ochiq bo&apos;lishi kerak.</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button type="button" className={styles.primaryButton} onClick={create} disabled={busy || !subjectId}>
        {busy ? 'Yaratilmoqda…' : 'Duel yaratish'}
      </button>
    </section>
  );
}
