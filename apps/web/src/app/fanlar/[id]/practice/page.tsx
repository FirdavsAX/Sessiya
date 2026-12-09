import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe, getPracticeSummary, getShadowOverview, getSubject } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import PracticeSetup from './practice-setup';
import styles from '../../../student.module.css';

export const metadata: Metadata = { title: 'Mashq qilish · Asosan' };

// Figma S·10. Below the setup the Practice summary: attempts, total score and the latest result (D100); "Qayta ishlash" repeats that result.
export default function PracticePage({ params }: PageProps<'/fanlar/[id]/practice'>) {
  return (
    <Suspense fallback={null}>
      <Practice params={params} />
    </Suspense>
  );
}

async function Practice({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) return redirectToLogin();
  if (!me.profileCompleted) redirect('/onboarding');
  const [subject, summary, shadow] = await Promise.all([getSubject(id), getPracticeSummary(id), getShadowOverview(id)]);
  if (!subject) notFound();
  if (!subject.hasAccess && subject.sampleCount === 0) redirect(`/fanlar/${id}`);

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <Link href={`/fanlar/${id}`} className={styles.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={styles.backText}>
            <span className={styles.backTitle}>Mashq qilish</span>
            <span className={styles.backCode}>{subject.name}</span>
          </span>
        </Link>
      </header>
      <PracticeSetup subject={subject} summary={summary} shadow={shadow} />
    </div>
  );
}
