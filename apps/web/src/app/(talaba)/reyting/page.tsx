import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getProfile, getRanking, type RankingRow } from '@/lib/api';
import styles from '../../student.module.css';
import { Loading } from '../../spinner';

export const metadata: Metadata = { title: 'Reyting · Sessiya' };

const LIMIT = 50;

// Figma M·04 (D47, D91): own university only, by competitive points, no Telegram username.
export default function RankingPage({ searchParams }: PageProps<'/reyting'>) {
  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>Universitet reytingi</h1>
        <p className={styles.subtitle}>O&apos;tgan imtihonlar va yutilgan duellardan olingan ball bo&apos;yicha.</p>
      </div>
      <Suspense fallback={<Loading />}>
        <Ranking searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const fmt = (n: number) => String(Math.round(n * 100) / 100).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

function Line({ row, mine }: { row: RankingRow; mine?: boolean }) {
  return (
    <li className={`${styles.rankRow} ${mine ? styles.rankMine : ''}`}>
      <span className={styles.rankPos}>#{row.position}</span>
      <span className={styles.rankName}>
        {row.name}
        {mine && <span className={styles.rankYou}> (siz)</span>}
      </span>
      <span className={styles.rankPoints}>{fmt(row.points)}</span>
    </li>
  );
}

async function Ranking({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { page: raw } = await searchParams;
  const page = Math.max(1, Number.parseInt(typeof raw === 'string' ? raw : '1', 10) || 1);
  const [view, profile] = await Promise.all([getRanking(page, LIMIT), getProfile()]);
  const pages = Math.max(1, Math.ceil(view.total / LIMIT));
  const meOnPage = view.me != null && view.items.some((r) => r.position === view.me!.position);

  return (
    <>
      {profile && (
        <p className={styles.rowMeta}>
          {profile.university.kind === 'SCHOOL' ? 'Maktab' : 'Universitet'}: <strong>{profile.university.name}</strong>
        </p>
      )}
      {view.items.length === 0 ? (
        <p className={styles.empty}>Hali reytingda hech kim yo&apos;q. O&apos;tgan imtihon ball beradi.</p>
      ) : (
        <ol className={styles.rankList}>
          <li className={`${styles.rankRow} ${styles.rankHead}`}>
            <span className={styles.rankPos}>O&apos;rin</span>
            <span className={styles.rankName}>{profile?.university.kind === 'SCHOOL' ? "O'quvchi" : 'Talaba'}</span>
            <span className={styles.rankPoints}>Ball</span>
          </li>
          {view.items.map((r) => (
            <Line key={r.position} row={r} mine={r.position === view.me?.position} />
          ))}
          {view.me && !meOnPage && (
            <>
              <li className={styles.rankGap}>…</li>
              <Line row={view.me} mine />
            </>
          )}
        </ol>
      )}
      {!view.me && <p className={styles.empty}>Siz hali reytingda emassiz: o&apos;tgan imtihon ball beradi.</p>}
      {pages > 1 && (
        <nav className={styles.rankPager}>
          {page > 1 ? <Link href={`/reyting?page=${page - 1}`} className={styles.textLink}>← Oldingi</Link> : <span />}
          <span className={styles.rowMeta}>{page} / {pages}</span>
          {page < pages ? <Link href={`/reyting?page=${page + 1}`} className={styles.textLink}>Keyingi →</Link> : <span />}
        </nav>
      )}
    </>
  );
}
