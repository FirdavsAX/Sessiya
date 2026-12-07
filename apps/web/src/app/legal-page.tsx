import Link from 'next/link';
import styles from './legal.module.css';

/** The edition shown on /shartlar and /qoidalar; the API's TERMS_VERSION records which one was accepted (D111). */
export const TERMS_UPDATED = '2026-yil 7-dekabr';

export type LegalSection = { title: string; items: React.ReactNode[] };

/** A plain public text page: terms of use, platform rules (D111). No login needed. */
export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <Link href="/" className={styles.wordmark}>
          Sessiya<span className={styles.dot}>.</span>
        </Link>
      </header>
      <article className={styles.content}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.updated}>Oxirgi yangilanish: {TERMS_UPDATED}</p>
        <p className={styles.intro}>{intro}</p>
        {sections.map((section, i) => (
          <section key={section.title} className={styles.section}>
            <h2 className={styles.heading}>
              {i + 1}. {section.title}
            </h2>
            <ul className={styles.list}>
              {section.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
        <nav className={styles.links}>
          <Link href="/shartlar">Foydalanish shartlari</Link>
          <Link href="/qoidalar">Platforma qoidalari</Link>
        </nav>
      </article>
    </main>
  );
}
