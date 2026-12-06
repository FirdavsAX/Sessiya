import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import AdminNav, { type NavItem } from '../admin/admin-nav';
import styles from '../admin/admin.module.css';

export const metadata: Metadata = { title: 'Agent · Sessiya' };

/** The agent panel menu; its pages come with the codes, sales and questions steps (D104). */
const AGENT_MENU: NavItem[] = [
  { href: '/agent', label: 'Kodlarim', hint: 'Sotish va sotuvlar' },
  { href: '/agent/hisobot', label: 'Hisobot', hint: 'Sotuv, topshirilgan pul va qoldiq' },
  { href: '/agent/mijozlar', label: 'Mijozlarim', hint: 'Kodni ishlatgan talabalar' },
  { href: '/agent/savollar', label: 'Savollar', hint: 'Sizga berilgan fanlar savollari' },
];

// No separate Figma screens: the agent panel uses the admin panel's shell and components.
export default function AgentLayout({ children }: LayoutProps<'/agent'>) {
  return (
    <Suspense fallback={null}>
      <AgentGate>{children}</AgentGate>
    </Suspense>
  );
}

/** Only an AGENT sees this panel; admins go to theirs. The API checks the role again on every call. */
async function AgentGate({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) return redirectToLogin();
  if (me.role === 'ADMIN' || me.role === 'SUPER_ADMIN') redirect('/admin');
  if (me.role !== 'AGENT') redirect('/');
  return (
    <div className={styles.shell}>
      <AdminNav name={me.displayName} menu={AGENT_MENU} home="/agent" badge="Agent" />
      <main className={styles.content}>{children}</main>
    </div>
  );
}
