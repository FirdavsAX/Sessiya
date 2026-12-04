import { Suspense } from 'react';
import type { Metadata } from 'next';
import ProgramsAdmin from './programs-admin';

export const metadata: Metadata = { title: "Yo'nalishlar · Admin · Sessiya" };

export default function UniversityPage({ params }: PageProps<'/admin/universities/[id]'>) {
  return (
    <Suspense fallback={null}>
      <ProgramsAdmin params={params} />
    </Suspense>
  );
}
