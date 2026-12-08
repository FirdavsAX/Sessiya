import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getDuelHistory, getMySubjects } from '@/lib/api';
import { OUTCOME_LABEL, formatPoints } from '@/lib/duel';
import { Badge, meta } from '../../student-ui';
import CreateDuel from './create-duel';
import styles from '../../student.module.css';
import { Loading } from '../../spinner';

export const metadata: Metadata = { title: 'Arena · Sessiya' };

// Arena (#63, docs/10). Figma has only the Duel question screen; this page uses
// the existing cards and lists (decision 2026-12-05) until its design exists.
export default function ArenaPage() {
  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>Duel arena</h1>
        <p className={styles.subtitle}>Do&apos;stingizni taklif qiling: ikkalangizga bir xil 25 savol, har biriga 30 soniya.</p>
      </div>
      <Suspense fallback={<Loading />}>
        <Arena />
      </Suspense>
    </>
  );
}

async function Arena() {
  const [subjects, history] = await Promise.all([getMySubjects(), getDuelHistory()]);
  // D125: Duels only in opened subjects of the student's own university or school
  const owned = subjects.filter((s) => s.hasAccess && s.isOwn).map((s) => ({ id: s.id, name: s.name }));
  return (
    <>
      <CreateDuel subjects={owned} />
      <section className={styles.titleBlock}>
        <div className={styles.sectionHead}>
          <h2>Duellar tarixi</h2>
        </div>
        {history.length === 0 ? (
          <p className={styles.empty}>Hali duel o&apos;ynamagansiz.</p>
        ) : (
          <ul className={styles.list}>
            {history.map((d) => (
              <li key={d.id}>
                <Link href={`/arena/duel/${d.id}`} className={styles.row}>
                  <span className={styles.rowText}>
                    <span className={styles.rowTitle}>{d.opponent ? `${d.opponent.displayName} bilan` : 'Raqibsiz'}</span>
                    <span className={styles.rowMeta}>
                      {meta(
                        d.subject.name,
                        d.yourCorrect !== null && `${d.yourCorrect} : ${d.opponentCorrect ?? 0}`,
                        d.pointsAwarded > 0 && `+${formatPoints(d.pointsAwarded)} ball`,
                        d.technicalDefeat && 'texnik',
                      )}
                    </span>
                  </span>
                  {d.status === 'CANCELLED' ? (
                    <Badge tone="muted">Bekor qilingan</Badge>
                  ) : (
                    <Badge tone={d.outcome === 'WON' ? 'success' : d.outcome === 'DRAW' ? 'accent' : 'muted'}>{OUTCOME_LABEL[d.outcome!]}</Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
