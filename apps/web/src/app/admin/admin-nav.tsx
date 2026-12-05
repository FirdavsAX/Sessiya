'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { initials } from './ui';
import styles from './admin.module.css';

const MENU = [
  { href: '/admin/universities', label: 'Universitetlar', hint: "Yo'nalishlar, kurs va semestrlar" },
  { href: '/admin/subjects', label: 'Fanlar', hint: 'Sozlamalar, mavzular va savollar' },
  { href: '/admin/users', label: 'Foydalanuvchilar', hint: 'Kirish, bloklash va rollar' },
  { href: '/admin/codes', label: 'Faollashtirish kodlari', hint: 'Fan uchun bir martalik kodlar', soon: true },
];

/**
 * Figma A·00: on a phone a top bar with ☰ opens the menu over the page; on a
 * wide screen the same menu stays on the left.
 */
export default function AdminNav({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  return (
    <aside className={styles.sidebar} data-open={open || undefined}>
      <div className={styles.topBar}>
        <button
          type="button"
          className={styles.burger}
          aria-label={open ? 'Menyuni yopish' : 'Menyu'}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? '×' : '☰'}
        </button>
        <Link href="/admin" className={styles.wordmark} onClick={() => setOpen(false)}>
          Sessiya<span className={styles.dot}>.</span>
        </Link>
        <span className={styles.adminBadge}>Admin</span>
        <span className={styles.avatar} title={name}>
          {initials(name)}
        </span>
      </div>
      <nav className={styles.menu}>
        {MENU.map((item) =>
          'soon' in item ? (
            <span key={item.href} className={styles.menuItem} aria-disabled="true">
              <span>
                <span className={styles.menuLabel}>{item.label}</span>
                <span className={styles.menuHint}>Tez kunda</span>
              </span>
            </span>
          ) : (
          <Link
            key={item.href}
            href={item.href}
            className={styles.menuItem}
            aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
            onClick={() => setOpen(false)}
          >
            <span>
              <span className={styles.menuLabel}>{item.label}</span>
              <span className={styles.menuHint}>{item.hint}</span>
            </span>
            <span className={styles.chevron} aria-hidden>
              ›
            </span>
          </Link>
          ),
        )}
      </nav>
      <div className={styles.menuFooter}>
        <Link href="/" className={styles.ghostLink}>
          Talaba ko&apos;rinishiga o&apos;tish
        </Link>
        <button type="button" className={styles.logout} onClick={logout}>
          Chiqish
        </button>
      </div>
    </aside>
  );
}
