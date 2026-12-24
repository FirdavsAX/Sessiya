import Image from 'next/image';
import Link from 'next/link';
import { getMe } from '@/lib/api';
import { redirectToLogin } from '@/lib/auth-redirect';
import { TopBar } from '../student-ui';
import TabNav from '../tab-nav';
import styles from '../student.module.css';

/**
 * Student shell of the Assessment screens. The list is a tab of the student
 * site; one assessment has a back link instead, like a subject page. Signing in is through Telegram (D133); a visitor without a
 * session goes to /login and comes back to this page (D102). No onboarding
 * gate: access is decided by the codes, not by the profile. Someone without a
 * profile sees no tabs, since the other two would only send them to onboarding.
 */
export default async function AssessmentShell({
  back,
  children,
}: {
  back?: { href: string; title: string; sub?: string };
  children: React.ReactNode;
}) {
  const me = await getMe();
  if (!me) return redirectToLogin();
  const tabs = !back && me.profileCompleted;
  return (
    <div className={styles.shell}>
      {back ? (
        <header className={styles.topBar}>
          <Link href={back.href} className={styles.back}>
            <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
            <span className={styles.backText}>
              <span className={styles.backTitle}>{back.title}</span>
              {back.sub && <span className={styles.backCode}>{back.sub}</span>}
            </span>
          </Link>
        </header>
      ) : (
        <TopBar me={me}>{tabs && <TabNav variant="top" />}</TopBar>
      )}
      <main className={styles.content}>{children}</main>
      {tabs && <TabNav variant="bottom" />}
    </div>
  );
}
