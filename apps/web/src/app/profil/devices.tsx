'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DeviceView } from '@/lib/api';
import { Badge } from '../student-ui';
import styles from '../student.module.css';

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** "8-dekabr, 21:49": a time in Tashkent (UTC+5, no DST), where the students are. */
function when(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 5 * 60 * 60 * 1000);
  const hh = String(t.getUTCHours()).padStart(2, '0');
  const mm = String(t.getUTCMinutes()).padStart(2, '0');
  return `${t.getUTCDate()}-${MONTHS[t.getUTCMonth()]}, ${hh}:${mm}`;
}

/**
 * "Qurilmalarim" (docs/04 §2, #64): the account's signed-in devices, at most
 * 3 (D9). The student signs out any other device, or all of them at once.
 */
export default function Devices({ devices }: { devices: DeviceView[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const others = devices.filter((d) => !d.current);

  async function signOut(key: string, path: string, method: 'DELETE' | 'POST') {
    setBusy(key);
    setError(false);
    const res = await fetch(path, { method }).catch(() => null);
    // 404: already signed out (elsewhere or by the device limit); the list refreshes either way.
    if (!res || (!res.ok && res.status !== 404)) setError(true);
    setBusy(null);
    router.refresh();
  }

  return (
    <>
      <div className={styles.sectionHead}>
        <h2>Qurilmalarim</h2>
        <span>{devices.length} / 3</span>
      </div>
      <ul className={styles.list}>
        {devices.map((d) => (
          <li key={d.id} className={styles.row}>
            <div className={styles.rowText}>
              <span className={styles.rowTitle}>{d.device}</span>
              <span className={styles.rowMeta}>
                {d.current ? `Kirilgan: ${when(d.createdAt)}` : `Oxirgi faollik: ${when(d.lastUsedAt)}`}
              </span>
            </div>
            {d.current ? (
              <Badge tone="success">Shu qurilma</Badge>
            ) : (
              <button
                type="button"
                className={styles.deviceAction}
                disabled={busy !== null}
                onClick={() => signOut(d.id, `/api/me/sessions/${d.id}`, 'DELETE')}
              >
                {busy === d.id ? 'Chiqarilmoqda…' : 'Chiqarish'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {others.length > 1 && (
        <button
          type="button"
          className={styles.deviceAction}
          disabled={busy !== null}
          onClick={() => signOut('all', '/api/me/sessions/revoke-others', 'POST')}
        >
          {busy === 'all' ? 'Chiqarilmoqda…' : 'Boshqa barcha qurilmalardan chiqish'}
        </button>
      )}
      {error && <p className={styles.rowMeta}>Chiqarib bo&apos;lmadi. Qaytadan urinib ko&apos;ring.</p>}
      <p className={styles.rowMeta}>
        Bir vaqtda ko&apos;pi bilan 3 ta qurilmada kirish mumkin. 4-qurilmadan kirilsa, eng uzoq ishlatilmagan qurilma
        chiqariladi va bu haqda Telegram bot xabar beradi. Notanish qurilmani ko&apos;rsangiz, uni chiqaring.
      </p>
    </>
  );
}
