import { Suspense } from 'react';
import type { Metadata } from 'next';
import ParticipantResultView from '../../../../../_organizer/participant-result';

export const metadata: Metadata = { title: "Qatnashchi natijasi · O'qituvchi · Asosan" };

export default function ParticipantResultPage({ params }: PageProps<'/oqituvchi/assessments/[id]/results/[userId]'>) {
  return (
    <Suspense fallback={null}>
      <Result params={params} />
    </Suspense>
  );
}

async function Result({ params }: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId } = await params;
  return <ParticipantResultView key={`${id}/${userId}`} base="/oqituvchi" id={id} userId={userId} />;
}
