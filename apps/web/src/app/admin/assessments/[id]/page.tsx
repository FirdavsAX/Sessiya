import { Suspense } from 'react';
import type { Metadata } from 'next';
import AssessmentDetail from '../../../_organizer/assessment-detail';

export const metadata: Metadata = { title: 'Nazorat · Admin · Asosan' };

export default function AssessmentPage({ params }: PageProps<'/admin/assessments/[id]'>) {
  return (
    <Suspense fallback={null}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssessmentDetail key={id} base="/admin" id={id} />;
}
