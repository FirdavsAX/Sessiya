import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import AdminNav, { type NavItem } from '../admin/admin-nav';
import styles from '../admin/admin.module.css';

export const metadata: Metadata = { title: "O'qituvchi · Asosan" };

const TEACHER_MENU: NavItem[] = [
  { href: '/oqituvchi/collections', label: "To'plamlar", hint: 'Savollardan tayyorgarlik va nazorat guruhlari' },
  { href: '/oqituvchi/assessments', label: 'Nazoratlar', hint: 'Havola, kodlar, qatnashchilar va natijalar' },
];

// The teacher's website panel for Collections and Assessments (D130–D135), in the
// admin panel's shell; questions are still written in Savolchi (D126).
export default function TeacherLayout({ children }: LayoutProps<'/oqituvchi'>) {
  return (
    <Suspense fallback={null}>
      <TeacherGate>{children}</TeacherGate>
    </Suspense>
  );
}

/** Only a TEACHER sees this panel; admins use the same screens in theirs. The API checks every call again. */
async function TeacherGate({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) return redirectToLogin();
  if (me.role === 'ADMIN' || me.role === 'SUPER_ADMIN') redirect('/admin/collections');
  if (me.role !== 'TEACHER') redirect('/');
  return (
    <div className={styles.shell}>
      <AdminNav name={me.displayName} menu={TEACHER_MENU} home="/oqituvchi" badge="O'qituvchi" />
      <main className={styles.content}>{children}</main>
    </div>
  );
}
