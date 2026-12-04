import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe, getUniversities } from '@/lib/api';
import OnboardingForm from './onboarding-form';
import styles from './onboarding.module.css';

export const metadata: Metadata = { title: 'Profil · Sessiya' };

export default function OnboardingPage() {
  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <span className={styles.wordmark}>
          Sessiya<span className={styles.dot}>.</span>
        </span>
      </header>
      <Suspense fallback={null}>
        <Onboarding />
      </Suspense>
    </main>
  );
}

async function Onboarding() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.profileCompleted) redirect('/');
  const universities = await getUniversities();
  return <OnboardingForm displayName={me.displayName} universities={universities} />;
}
