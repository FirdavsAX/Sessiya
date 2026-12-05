'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from './practice.module.css';

/** Starts (or continues) the subject's Shadow of its latest Practice (D84). */
export default function ShadowButton({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function start() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/subjects/${subjectId}/shadow`, { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      router.push(`/attempts/${id}`);
    } catch {
      setError(true);
      setBusy(false);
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
