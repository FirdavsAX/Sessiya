import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import styles from './admin.module.css';

export const metadata: Metadata = { title: 'Admin · Sessiya' };

// Admin screens are not in Figma yet (#4): plain tables and forms in the app's tokens (#14).
const MENU = [
  { href: '/admin/universities', label: 'Universitetlar' },
  { href: '/admin/subjects', label: 'Fanlar' },
  { label: 'Savollar' },
  { href: '/admin/users', label: 'Foydalanuvchilar' },
  { label: 'Kodlar' },
];

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <Suspense fallback={null}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

/** Only ADMIN and SUPER_ADMIN see the panel; the API checks the role again on every call. */
async function AdminGate({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.role === 'STUDENT') redirect('/');
  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href="/" className={styles.wordmark}>
          Sessiya<span className={styles.dot}>.</span>
        </Link>
        <nav className={styles.menu}>
          {MENU.map((item) =>
            item.href ? (
              <Link key={item.label} href={item.href} className={styles.menuItem}>
                {item.label}
              </Link>
            ) : (
              <span key={item.label} className={styles.menuItem} aria-disabled="true">
                {item.label}
                <span className={styles.soon}>Tez kunda</span>
              </span>
            ),
          )}
        </nav>
        <p className={styles.who}>{me.displayName}</p>
      </aside>
      <main className={styles.content}>{children}</main>
    </div>
  );
}
