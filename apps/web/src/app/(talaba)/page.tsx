import { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getCatalog, getMySubjects, getProfile } from '@/lib/api';
import { meta } from '../student-ui';
import CatalogList from './catalog-list';
import styles from '../student.module.css';
import { Loading } from '../spinner';

export const metadata: Metadata = { title: 'Fanlar · Asosan' };

// Until the home dashboard exists, "Bosh sahifa" is the Fanlar page (Figma S·01, S·02).
export default function SubjectsPage({ searchParams }: PageProps<'/'>) {
  return (
    <>
      <h1 className={styles.pageTitle}>Fanlar</h1>
      <Suspense fallback={<Loading />}>
        <Subjects searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Subjects({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ tab }, profile] = await Promise.all([searchParams, getProfile()]);
  // School pupil (D121): every subject is free, so one list instead of "Mening fanlarim / Katalog"
  if (profile?.university.kind === 'SCHOOL' && profile.program) return <SchoolSubjects school={profile.university.name} grade={profile.program.name} />;
  // Fetch only what the tab needs; with no tab, "my subjects" decides the start tab.
  const mine = tab === 'katalog' ? [] : await getMySubjects();
  // A student without subjects starts on the catalog.
  const catalog = tab === 'katalog' || (tab !== 'mening' && mine.length === 0);

  return (
    <>
      <nav className={styles.segmented}>
        <Link href="/?tab=mening" prefetch className={styles.segment} aria-current={!catalog ? 'page' : undefined}>
          Mening fanlarim
        </Link>
        <Link href="/?tab=katalog" prefetch className={styles.segment} aria-current={catalog ? 'page' : undefined}>
          Katalog
        </Link>
      </nav>
      <Suspense fallback={<Loading />}>
        {catalog ? <Catalog /> : <MySubjects subjects={mine} />}
      </Suspense>
    </>
  );
}

async function Catalog() {
  const subjects = await getCatalog();
  return (
    <>
      <CatalogList subjects={subjects} />
      <p className={styles.note}>Har fan alohida sotiladi. Kirish muddatsiz.</p>
    </>
  );
}

async function SchoolSubjects({ school, grade }: { school: string; grade: string }) {
  const subjects = await getCatalog();
  return (
    <>
      <p className={styles.subtitle}>{meta(school, grade)}</p>
      <CatalogList subjects={subjects} myGrade={grade} />
      <p className={styles.note}>Bepul fanlar darhol ochiq. Pullik fan faollashtirish kodi bilan ochiladi.</p>
    </>
  );
}

function MySubjects({ subjects }: { subjects: Awaited<ReturnType<typeof getMySubjects>> }) {
  return (
    <>
      {subjects.length === 0 ? (
        <p className={styles.empty}>Sizda hali fan yo&apos;q.</p>
      ) : (
        <ul className={styles.list}>
          {subjects.map((s) => (
            <li key={s.id}>
              <Link href={`/fanlar/${s.id}`} className={styles.row}>
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>{s.name}</span>
                  <span className={styles.rowMeta}>{meta(s.code, `${s.questionCount} savol`)}</span>
                </span>
                <span className={styles.openButton}>Ochish →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.note}>Yangi fan katalogdan olinadi: faollashtirish kodi bilan yoki admin orqali.</p>
    </>
  );
}
