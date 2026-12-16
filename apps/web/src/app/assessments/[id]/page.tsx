import { Suspense } from 'react';
import type { Metadata } from 'next';
import AssessmentShell from '../shell';
import ParticipationView from './participation-view';

export const metadata: Metadata = { title: 'Nazorat · Asosan' };

/** One assessment the student joined: waiting, start or continue, and the result (D133–D135). */
export default function AssessmentPage({ params }: PageProps<'/assessments/[id]'>) {
  return (
    <Suspense fallback={null}>
      <View params={params} />
    </Suspense>
  );
}

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <AssessmentShell back={{ href: '/assessments', title: 'Nazoratlar' }}>
      <ParticipationView key={id} id={id} />
    </AssessmentShell>
  );
}
