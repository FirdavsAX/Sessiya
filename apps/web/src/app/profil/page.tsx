import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getDevices, getMe, getPoints, getProfile, getRanking } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import LogoutButton from '../logout-button';
import Devices from './devices';
import { meta } from '../student-ui';
import styles from '../student.module.css';

export const metadata: Metadata = { title: 'Profil · Asosan' };

const num = (n: number) => String(Math.round(n * 100) / 100);

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

// Figma S·15. The rank line comes from the university ranking (D89, D91).
// "Qurilmalarim" is not in Figma yet: it reuses the page's list rows (docs/04 §2, #64).
export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const me = await getMe();
  if (!me) return redirectToLogin();
  if (!me.profileCompleted) redirect('/onboarding');
  const [profile, points, ranking, devices] = await Promise.all([getProfile(), getPoints(), getRanking(1, 1), getDevices()]);

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <Link href="/" className={styles.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={styles.backTitle}>Profil</span>
        </Link>
      </header>
      <main className={`${styles.content} ${styles.contentTight}`}>
        <section className={styles.identity}>
          <span className={styles.bigMonogram}>{initials(me.displayName)}</span>
          <div className={styles.rowText}>
            <h1 className={styles.pageTitle}>{me.displayName}</h1>
            {profile && (
              <p className={styles.rowMeta}>
                {!profile.program || !profile.term
                  ? meta(profile.university.name, "O'qituvchi")
                  : profile.university.kind === 'SCHOOL'
                    ? meta(profile.university.name, profile.program.name)
                    : meta(profile.university.name, profile.program.name, `${profile.term.course}-kurs`)}
              </p>
            )}
            <Link href="/onboarding?edit=1" className={styles.textLink}>
              Tahrirlash
            </Link>
          </div>
        </section>

        <section className={styles.pointsBlock}>
          <p className={styles.pointsValue}>
            {num(points.total)} <span>ball</span>
          </p>
          <p className={styles.rowMeta}>O&apos;tgan imtihonlar va yutilgan duellardan</p>
          {ranking.me && (
            <p className={styles.rowMeta}>
              {profile?.university.kind === 'SCHOOL' ? 'Maktab' : 'Universitet'} reytingida <Link href="/reyting" className={styles.textLink}>{ranking.me.position}-o&apos;rin</Link>
            </p>
          )}
        </section>

        <div className={styles.sectionHead}>
          <h2>Fanlar bo&apos;yicha</h2>
        </div>
        {points.subjects.length === 0 ? (
          <p className={styles.rowMeta}>Hali o&apos;tgan imtihon yo&apos;q.</p>
        ) : (
          <ul className={styles.list}>
            {points.subjects.map((s) => (
              <li key={s.subjectId} className={styles.row}>
                <div className={styles.rowText}>
                  <span className={styles.rowTitle}>{s.name}</span>
                  <span className={styles.rowMeta}>{s.passedExams} ta o&apos;tgan imtihon</span>
                </div>
                <span className={styles.rowTitle}>{num(s.points)} ball</span>
              </li>
            ))}
          </ul>
        )}

        <Devices devices={devices} />

        <div className={styles.profileFoot}>
          <LogoutButton className={styles.logoutLink} />
          <p className={styles.rowMeta}>Akkauntni o&apos;chirish uchun admin bilan bog&apos;laning.</p>
        </div>
      </main>
    </div>
  );
}
