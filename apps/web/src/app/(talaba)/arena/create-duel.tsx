'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../../student.module.css';

/** Pick an owned subject and create the Duel; the invitation link is on the Duel page. */
export default function CreateDuel({ subjects }: { subjects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (subjects.length === 0) {
    return (
      <section className={`${styles.card} ${styles.accessCard}`}>
        <p className={styles.cardText}>Duel uchun fan ochilgan bo&apos;lishi kerak. Avval fanni faollashtiring.</p>
        <Link href="/?tab=katalog" className={styles.secondaryButton}>
          Fanlar katalogi
        </Link>
      </section>
    );
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/duels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subjectId }),
      });
      if (res.status === 400) throw new Error("Bu fanda duel uchun kamida 25 ta savol bo'lishi kerak.");
      if (!res.ok) throw new Error("Duel yaratib bo'lmadi. Qayta urinib ko'ring.");
      const { id } = (await res.json()) as { id: string };
      router.push(`/arena/duel/${id}`);
    } catch (e) {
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
