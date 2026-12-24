'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './student.module.css';

const TABS = [
  { href: '/', label: 'Bosh sahifa' },
  { href: '/assessments', label: 'Nazorat' },
  { href: '/arena', label: 'Arena' },
] as const;

/** Bottom tab bar on a phone; the same tabs sit in the top bar on a wide screen. */
export default function TabNav({ variant }: { variant: 'top' | 'bottom' }) {
  const path = usePathname();
  return (
    <nav className={variant === 'top' ? styles.topTabs : styles.bottomTabs} aria-label="Asosiy menyu">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={styles.tab}
          aria-current={path === t.href || (t.href !== '/' && path.startsWith(`${t.href}/`)) ? 'page' : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
