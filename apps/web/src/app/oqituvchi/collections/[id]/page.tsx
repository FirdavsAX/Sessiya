import { Suspense } from 'react';
import type { Metadata } from 'next';
import CollectionEditor from '../../../_organizer/collection-editor';

export const metadata: Metadata = { title: "To'plam · O'qituvchi · Asosan" };

export default function CollectionPage({ params }: PageProps<'/oqituvchi/collections/[id]'>) {
  return (
    <Suspense fallback={null}>
      <Editor params={params} />
    </Suspense>
  );
}

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CollectionEditor key={id} base="/oqituvchi" id={id} />;
}
