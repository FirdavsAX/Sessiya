'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useStart } from '@/lib/use-start';
import styles from '../../student.module.css';

/** Endless (D41, D59): the whole subject in random order, no time limit; continues the unfinished run. 5 new runs a day (D116). */
export default function EndlessCard({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const { busy, begin, fail } = useStart();
  const [error, setError] = useState<string | null>(null);

  async function start() {
    const signal = begin();
    if (!signal) return;
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${subjectId}/endless`, { signal, method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      if (signal.aborted) return;
      router.push(`/attempts/${id}`);
    } catch (e) {
      if (signal.aborted) return;
      const status = e instanceof Error ? e.message : '';
      setError(
        status === '400'
          ? "Savollar hozircha yo'q"
          : status === '429'
            ? "Bugun bu fandan uzluksiz mashqni 5 marta boshladingiz. Ertaga yana boshlashingiz mumkin."
            : "Boshlab bo'lmadi. Qayta urinib ko'ring.",
      );
      fail();
    }
  }

  return (
    <>
      <button type="button" className={styles.mode} onClick={start} disabled={busy} style={{ width: '100%', font: 'inherit', textAlign: 'left' }}>
        <span className={styles.modeText}>
          <span className={styles.modeTitle}>Uzluksiz mashq</span>
          <span className={styles.rowMeta}>Vaqt chegarasisiz, to&apos;xtagan joydan davom ettirish</span>
        </span>
        <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
      </button>
      {error && <p className={styles.rowMeta} role="alert">{error}</p>}
    </>
  );
}
