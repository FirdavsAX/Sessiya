'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import styles from '../../student.module.css';

const ERRORS: Record<number, string> = {
  404: "Kod topilmadi. Tekshirib, qayta kiriting.",
  409: 'Bu kod allaqachon ishlatilgan.',
  410: "Kod bekor qilingan yoki muddati tugagan.",
  422: 'Bu kod boshqa fan uchun.',
};

/**
 * Activation code entry (Figma S·03). The code must belong to this subject:
 * the API refuses a code of another subject (D103).
 */
export default function CodeForm({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/me/activation-codes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), subjectId }),
      });
      if (res.ok) {
        const { subjectId } = (await res.json()) as { subjectId: string };
        setCode('');
        router.push(`/fanlar/${subjectId}`);
        router.refresh();
        return;
      }
      if (res.status === 429) {
        const body = (await res.json().catch(() => ({}))) as { retryAfterSeconds?: number };
        const minutes = Math.max(1, Math.ceil((body.retryAfterSeconds ?? 60) / 60));
        setError(`Juda ko'p xato urinish. ${minutes} daqiqadan keyin qayta urinib ko'ring.`);
      } else {
        setError(ERRORS[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring.");
      }
    } catch {
      setError("Internet aloqasini tekshirib, qayta urinib ko'ring.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.codeForm}>
      <label htmlFor="activation-code" className={styles.label}>
        Faollashtirish kodi
      </label>
      <div className={styles.codeRow}>
        <input
          id="activation-code"
          className={styles.input}
          placeholder="SES-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby="activation-hint"
        />
        <button type="submit" className={styles.primaryButton} disabled={busy || !code.trim()}>
          {busy ? 'Tekshirilmoqda…' : 'Faollashtirish'}
        </button>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <p id="activation-hint" className={styles.hint}>
        Kodni to&apos;lovdan keyin admin yoki agent beradi. Kod faqat shu fanni ochadi va bir marta ishlatiladi.
      </p>
    </form>
  );
}
