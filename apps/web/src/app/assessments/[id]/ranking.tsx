'use client';

import { useEffect, useState } from 'react';
import { formatDate } from '@/lib/admin';
import { call, participantError, type MyResult, type RankingRow, type RankingView } from '@/lib/assessment';
import { percent, score } from '@/lib/organizer';
import { Loading } from '../../spinner';
import styles from '../../student.module.css';

/** The places of this assessment's participants, once it is over (D139). Rows as in Figma M·04. */
export function AssessmentRanking({ id, ranking }: { id: string; ranking: NonNullable<MyResult['ranking']> }) {
  const [page, setPage] = useState(1);
  const [view, setView] = useState<RankingView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ranking.open) return;
    let active = true;
    void call<RankingView>(`/assessment-results/${id}/ranking?page=${page}`).then((r) => {
      if (!active) return;
      if (r.ok) {
        setView(r.data);
        setError(null);
      } else setError(participantError(r));
    });
    return () => {
      active = false;
    };
  }, [id, page, ranking.open]);

  const pages = view ? Math.max(1, Math.ceil(view.total / view.limit)) : 1;
  const me = view?.me ?? null;
  const meOnPage = me !== null && view!.items.some((r) => r.position === me.position);

  return (
    <section className={styles.titleBlock} style={{ gap: 14 }}>
      <div className={styles.sectionHead}>
        <h2>Reyting</h2>
        {view && <span className={styles.rowMeta}>{view.total} qatnashchi</span>}
      </div>
      {!ranking.open && (
        <p className={styles.note}>
          Reyting nazorat tugagach ochiladi{ranking.availableAt && `: ${formatDate(ranking.availableAt, true)}`}. Unda ismingiz va
          balingizni shu nazorat qatnashchilari ko&apos;radi.
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {ranking.open && !view && !error && <Loading />}
      {view && view.items.length === 0 && <p className={styles.note}>Hech kim nazoratni ishlamadi.</p>}
      {view && view.items.length > 0 && (
        <ol className={styles.rankList}>
          <li className={`${styles.rankRow} ${styles.rankHead}`}>
            <span className={styles.rankPos}>O&apos;rin</span>
            <span className={styles.rankName}>Qatnashchi</span>
            <span className={styles.rankPoints}>Ball</span>
          </li>
          {view.items.map((r) => (
            <Line key={r.position} row={r} mine={r.position === me?.position} />
          ))}
          {me && !meOnPage && (
            <>
              <li className={styles.rankGap}>…</li>
              <Line row={me} mine />
            </>
          )}
        </ol>
      )}
      {pages > 1 && (
        <nav className={styles.rankPager}>
          <button type="button" className={styles.textLink} disabled={page === 1} onClick={() => setPage(page - 1)}>
            ← Oldingi
          </button>
          <span className={styles.rowMeta}>
            {page} / {pages}
          </span>
          <button type="button" className={styles.textLink} disabled={page === pages} onClick={() => setPage(page + 1)}>
            Keyingi →
          </button>
        </nav>
      )}
    </section>
  );
}

function Line({ row, mine }: { row: RankingRow; mine?: boolean }) {
  return (
    <li className={`${styles.rankRow} ${mine ? styles.rankMine : ''}`}>
      <span className={styles.rankPos}>#{row.position}</span>
      <span className={styles.rankName}>
        {row.name}
        {mine && <span className={styles.rankYou}> (siz)</span>}
      </span>
      <span className={styles.rankPoints}>
        {score(row.score)} · {percent(row.scorePercent)}
      </span>
    </li>
  );
}
