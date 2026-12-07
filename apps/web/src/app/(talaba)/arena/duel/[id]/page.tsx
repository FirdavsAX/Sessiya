import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { duelSocketOrigin, getDuel, getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import DuelScreen from './duel-screen';
import { Loading } from '../../../../spinner';

export const metadata: Metadata = { title: 'Duel · Sessiya' };

// Figma "03 · Duel Arena" (question screen). Waiting, readiness and result use
// the existing cards until their design exists (decision 2026-12-05).
export default function DuelPage({ params }: PageProps<'/arena/duel/[id]'>) {
  return (
    <Suspense fallback={<Loading />}>
      <Duel params={params} />
    </Suspense>
  );
}

async function Duel({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) return redirectToLogin();
  const duel = await getDuel(id);
  if (!duel) notFound();
  return <DuelScreen initial={duel} socketOrigin={duelSocketOrigin()} />;
}
