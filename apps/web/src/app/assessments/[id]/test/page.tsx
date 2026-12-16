import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import AttemptScreen from './attempt-screen';

export const metadata: Metadata = { title: 'Nazorat · Test · Asosan' };

/**
 * The attempt (D134), full screen like the exam. The browser asks the API to
 * start the attempt, which returns the existing one when there is one: that is
 * how an interrupted attempt is resumed, from any device.
 */
export default function AttemptPage({ params }: PageProps<'/assessments/[id]/test'>) {
  return (
    <Suspense fallback={null}>
      <Attempt params={params} />
    </Suspense>
  );
}

async function Attempt({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) return redirectToLogin();
  return <AttemptScreen key={id} assessmentId={id} />;
}
