import type { Metadata } from 'next';
import CollectionsList from '../../_organizer/collections-list';

export const metadata: Metadata = { title: "To'plamlar · O'qituvchi · Asosan" };

export default function CollectionsPage() {
  return <CollectionsList base="/oqituvchi" />;
}
