'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useStart } from '@/lib/use-start';
import { Badge } from '../../student-ui';
import styles from '../../student.module.css';

/** Exam mode card: starts the exam, or continues the unfinished one (D86). Rules come from the backend. */
export default function ExamCard({ subjectId, text, active }: { subjectId: string; text: string; active: boolean }) {
  const router = useRouter();
  const { busy, begin, fail } = useStart();
  const [error, setError] = useState<string | null>(null);

  async function start() {
    const signal = begin();
    if (!signal) return;
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${subjectId}/exam`, { signal, method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      if (signal.aborted) return;
      router.push(`/attempts/${id}`);
    } catch (e) {
      if (signal.aborted) return;
      setError(e instanceof Error && e.message === '400' ? 'Imtihon hozircha mavjud emas' : "Boshlab bo'lmadi. Qayta urinib ko'ring.");
      fail();
    }
  }

  return (
    <>
      <button type="button" className={`${styles.mode} ${styles.modeMain}`} onClick={start} disabled={busy} style={{ width: '100%', font: 'inherit', textAlign: 'left' }}>
        <span className={styles.modeText}>
          <span className={styles.modeTitle}>
            Imtihon simulyatsiyasi
            <Badge>Ball beradi</Badge>
          </span>
          <span className={styles.rowMeta}>{active ? 'Tugallanmagan imtihon bor: davom ettirish' : text}</span>
        </span>
        <Image src="/icons/chev-right-accent.svg" width={16} height={16} alt="" unoptimized />
      </button>
      {error && <p className={styles.rowMeta} role="alert">{error}</p>}
    </>
  );
}
