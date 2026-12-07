'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from '../../../../student.module.css';

const ERRORS: Record<number, string> = {
  400: "O'z taklifingizga qo'shila olmaysiz.",
  403: "Duel uchun bu fan sizda olingan bo'lishi kerak.",
  409: 'Bu taklifdan allaqachon foydalanilgan.',
  410: 'Taklif muddati tugagan.',
};

export default function JoinDuel({ code, duelId }: { code: string; duelId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/duels/invite/${encodeURIComponent(code)}/join`, { method: 'POST' }).catch(() => null);
    if (res?.ok) {
      router.push(`/arena/duel/${duelId}`);
      return;
    }
    setError((res && ERRORS[res.status]) ?? "Qo'shilib bo'lmadi. Qayta urinib ko'ring.");
    setBusy(false);
  }

  return (
    <>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button type="button" className={styles.primaryButton} onClick={join} disabled={busy}>
        {busy ? "Qo'shilmoqda…" : "Duelga qo'shilish"}
      </button>
    </>
  );
}
