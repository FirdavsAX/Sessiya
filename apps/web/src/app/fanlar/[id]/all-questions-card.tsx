'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import styles from '../../student.module.css';

/** "Barcha savollar" (D39, D90): the whole subject in number order; the screen opens at the saved place. */
export default function AllQuestionsCard({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${subjectId}/all-questions`, { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      router.push(`/attempts/${id}`);
    } catch (e) {
      setError(e instanceof Error && e.message === '400' ? "Savollar hozircha yo'q" : "Boshlab bo'lmadi. Qayta urinib ko'ring.");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={styles.mode} onClick={start} disabled={busy} style={{ width: '100%', font: 'inherit', textAlign: 'left' }}>
        <span className={styles.modeText}>
          <span className={styles.modeTitle}>Barcha savollar</span>
          <span className={styles.rowMeta}>Raqam tartibida, to&apos;xtagan joydan</span>
        </span>
        <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
      </button>
      {error && <p className={styles.rowMeta} role="alert">{error}</p>}
    </>
  );
}
