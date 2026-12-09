import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe, getUniversities } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import OnboardingForm from './onboarding-form';
import styles from './onboarding.module.css';

export const metadata: Metadata = { title: 'Profil · Asosan' };

export default function OnboardingPage({ searchParams }: PageProps<'/onboarding'>) {
  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <span className={styles.wordmark}>
          Asosan<span className={styles.dot}>.</span>
        </span>
      </header>
      <Suspense fallback={null}>
        <Onboarding searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Onboarding({ searchParams }: { searchParams: PageProps<'/onboarding'>['searchParams'] }) {
  const [me, { edit }] = await Promise.all([getMe(), searchParams]);
  if (!me) return redirectToLogin();
  // "Tahrirlash" on the profile page reopens this form (D89)
  const editing = edit === '1' && me.profileCompleted;
  if (me.profileCompleted && !editing) redirect('/');
  const universities = await getUniversities();
  return (
    <OnboardingForm
      displayName={me.displayName}
      universities={universities}
      redirectTo={editing ? '/profil' : '/'}
      requireTerms={!editing}
      teacher={me.role === 'TEACHER'}
    />
  );
}
