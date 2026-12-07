'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useStart } from '@/lib/use-start';
import styles from './practice.module.css';

/** Starts (or continues) the subject's Shadow of its latest Practice (D84). */
export default function ShadowButton({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const { busy, begin, fail } = useStart();
  const [error, setError] = useState(false);

  async function start() {
    const signal = begin();
    if (!signal) return;
    setError(false);
    try {
      const res = await fetch(`/api/subjects/${subjectId}/shadow`, { signal, method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      if (signal.aborted) return;
      router.push(`/attempts/${id}`);
    } catch {
      if (signal.aborted) return;
      setError(true);
      fail();
    }
  }

  return (
    <>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => void start()}>
        {error ? "Boshlab bo'lmadi, qayta urinib ko'ring" : 'Qayta ishlash'}
      </button>
    </>
  );
}
