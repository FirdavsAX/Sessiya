'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { initials } from './ui';
import styles from './admin.module.css';

export type NavItem = { href: string; label: string; hint: string };

const ADMIN_MENU: NavItem[] = [
  { href: '/admin/universities', label: 'Universitetlar va maktablar', hint: "Yo'nalishlar, sinflar, kurs va semestrlar" },
  { href: '/admin/subjects', label: 'Fanlar', hint: 'Sozlamalar va savollar' },
  { href: '/admin/users', label: 'Foydalanuvchilar', hint: 'Test ishlash huquqi, bloklash va rollar' },
  { href: '/admin/codes', label: 'Faollashtirish kodlari', hint: 'Fan uchun bir martalik kodlar' },
  { href: '/admin/agents', label: 'Agentlar', hint: 'Kodlar, sotuvlar va pul' },
  { href: '/admin/savolchi', label: 'Savolchi', hint: "O'qituvchilar, savol fanlari va o'rnatish kodlari" },
  { href: '/admin/submissions', label: 'Tekshiruv navbati', hint: "O'qituvchilar yuborgan savollar" },
  { href: '/admin/collections', label: "To'plamlar", hint: 'Savollardan tayyorgarlik va nazorat guruhlari' },
  { href: '/admin/assessments', label: 'Nazoratlar', hint: 'Havola, kodlar, qatnashchilar va natijalar' },
];

/**
 * Figma A·00: on a phone a top bar with ☰ opens the menu over the page; on a
 * wide screen the same menu stays on the left.
 */
export default function AdminNav({
  name,
  menu = ADMIN_MENU,
  home = '/admin',
  badge = 'Admin',
}: {
  name: string;
  menu?: NavItem[];
  home?: string;
  badge?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  // The phone menu closes on every page change, the browser's Back included.
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
  }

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
        <Link href={home} className={styles.wordmark} onClick={() => setOpen(false)}>
          <Image src="/brand/sessiya-emblema.svg" alt="" width={28} height={28} loading="eager" unoptimized />
          Asosan<span className={styles.dot}>.</span>
        </Link>
        <span className={styles.adminBadge}>{badge}</span>
        <span className={styles.avatar} title={name}>
          {initials(name)}
        </span>
      </div>
      <nav className={styles.menu}>
        {menu.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={styles.menuItem}
            aria-current={pathname === item.href || (item.href !== home && pathname.startsWith(`${item.href}/`)) ? 'page' : undefined}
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
        ))}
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
