import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getAttempt, getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import EndlessScreen from './endless-screen';
import Gone from './gone';
import QuestionScreen from './question-screen';

export const metadata: Metadata = { title: 'Test · Asosan' };

// Figma S·05–S·07 (exam), S·13 (Shadow). One screen for every mode.
export default function AttemptPage({ params }: PageProps<'/attempts/[id]'>) {
  return (
    <Suspense fallback={null}>
      <Attempt params={params} />
    </Suspense>
  );
}

async function Attempt({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) return redirectToLogin();
  const attempt = await getAttempt(id);
  if (!attempt) notFound();
  // A finished attempt has no questions to answer; its result screen comes with M8/M9.
  if (attempt.status !== 'IN_PROGRESS') return <Gone id={attempt.id} subjectId={attempt.subjectId} />;
  if (attempt.mode === 'ENDLESS') return <EndlessScreen attempt={attempt} />;
  // Shadow: what was answered last time, a reminder; nothing is preselected (D100)
  const original =
    attempt.mode === 'SHADOW' ? Object.fromEntries(attempt.questions.map((q) => [q.questionId, q.original ?? { selectedOptionIds: [], selectedPoint: null }])) : undefined;
  return <QuestionScreen attempt={attempt} original={original} />;
}
