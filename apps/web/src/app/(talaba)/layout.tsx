import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import { TopBar } from '../student-ui';
import TabNav from '../tab-nav';
import styles from '../student.module.css';

// Student shell (Figma S·01, S·02): top bar, page, bottom tab bar. On a wide
// screen the tabs move into the top bar and the page stays centred.
export default function StudentLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={null}>
      <StudentGate>{children}</StudentGate>
    </Suspense>
  );
}

async function StudentGate({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) return redirectToLogin();
  if (!me.profileCompleted) redirect('/onboarding');
  return (
    <div className={styles.shell}>
      <TopBar me={me}>
        <TabNav variant="top" />
      </TopBar>
      <main className={styles.content}>{children}</main>
      <TabNav variant="bottom" />
    </div>
  );
}
