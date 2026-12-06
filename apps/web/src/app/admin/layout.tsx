import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import AdminNav from './admin-nav';
import styles from './admin.module.css';

export const metadata: Metadata = { title: 'Admin · Sessiya' };

// Admin screens follow Figma (A·00–A·15, phone width); on a wide screen the menu stays on the left.
export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <Suspense fallback={null}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

/**
 * Only ADMIN and SUPER_ADMIN see the panel; an agent goes to their own panel
 * (D104). The API checks the role again on every call.
 */
async function AdminGate({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) return redirectToLogin();
  if (me.role === 'AGENT') redirect('/agent');
  if (me.role !== 'ADMIN' && me.role !== 'SUPER_ADMIN') redirect('/');
  return (
    <div className={styles.shell}>
      <AdminNav name={me.displayName} />
      <main className={styles.content}>{children}</main>
    </div>
  );
}
