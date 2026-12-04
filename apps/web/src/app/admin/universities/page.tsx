import type { Metadata } from 'next';
import UniversitiesAdmin from './universities-admin';

export const metadata: Metadata = { title: 'Universitetlar · Admin · Sessiya' };

export default function UniversitiesPage() {
  return <UniversitiesAdmin />;
}
