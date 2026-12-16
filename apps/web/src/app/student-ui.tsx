import Image from 'next/image';
import Link from 'next/link';
import type { Me } from '@/lib/api';
import LogoutButton from './logout-button';
import styles from './student.module.css';

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

/** Wordmark, optional middle part (tabs on a wide screen) and the monogram menu. */
export function TopBar({ me, children }: { me: Me; children?: React.ReactNode }) {
  return (
    <header className={styles.topBar}>
      <Link href="/" className={styles.wordmark}>
        <Image src="/brand/sessiya-emblema.svg" alt="" width={30} height={30} loading="eager" unoptimized />
        Asosan<span>.</span>
      </Link>
      {children}
      <details className={styles.menu}>
        <summary className={styles.monogram} aria-label="Menyu">
          {initials(me.displayName)}
        </summary>
        <div className={styles.menuPanel}>
          <p className={styles.menuName}>{me.displayName}</p>
          <Link href="/profil" className={styles.menuItem}>
            Profil
          </Link>
          {(me.role === 'ADMIN' || me.role === 'SUPER_ADMIN') && (
            <Link href="/admin" className={styles.menuItem}>
              Admin panel
            </Link>
          )}
          {me.role === 'AGENT' && (
            <Link href="/agent" className={styles.menuItem}>
              Agent paneli
            </Link>
          )}
          {me.role === 'TEACHER' && (
            <Link href="/oqituvchi" className={styles.menuItem}>
              O&apos;qituvchi paneli
            </Link>
          )}
          <Link href="/assessments" className={styles.menuItem}>
            Nazoratlar
          </Link>
          {me.role === 'TEACHER' && (
            // D126: a teacher writes questions in the desktop app; the site stays the student view.
            <p className={styles.menuNote}>
              Siz o&apos;qituvchisiz. Savollarni Asosan Savolchi ilovasida yozing va tekshiruvga yuboring.
            </p>
          )}
          <LogoutButton className={`${styles.menuItem} ${styles.menuDanger}`} />
        </div>
      </details>
    </header>
  );
}

/** Small coloured label (Figma Badge: accent or success). */
export function Badge({ tone = 'accent', children }: { tone?: 'accent' | 'success' | 'muted'; children: React.ReactNode }) {
  return <span className={`${styles.badge} ${styles[`badge_${tone}`]}`}>{children}</span>;
}

/** "BIO-101 · 642 savol · 8 mavzu" — parts that are empty are left out. */
export function meta(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' · ');
}
