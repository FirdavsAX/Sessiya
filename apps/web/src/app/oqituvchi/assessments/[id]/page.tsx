import { Suspense } from 'react';
import type { Metadata } from 'next';
import AssessmentDetail from '../../../_organizer/assessment-detail';

export const metadata: Metadata = { title: "Nazorat · O'qituvchi · Asosan" };

export default function AssessmentPage({ params }: PageProps<'/oqituvchi/assessments/[id]'>) {
  return (
    <Suspense fallback={null}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssessmentDetail key={id} base="/oqituvchi" id={id} />;
}
