import { Suspense } from 'react';
import type { Metadata } from 'next';
import AssessmentShell from '../../shell';
import JoinFlow from '../../join-flow';

export const metadata: Metadata = { title: "Nazoratga qo'shilish · Asosan" };

/**
 * The shared link (D132: WEB_URL/assessments/join/<token>). Signed out: the
 * shell sends the visitor through the Telegram login and back here.
 */
export default function JoinPage({ params }: PageProps<'/assessments/join/[token]'>) {
  return (
    <Suspense fallback={null}>
      <Join params={params} />
    </Suspense>
  );
}

async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AssessmentShell back={{ href: '/assessments', title: "Nazoratga qo'shilish" }}>
      <JoinFlow key={token} access={{ accessToken: token }} />
    </AssessmentShell>
  );
}
