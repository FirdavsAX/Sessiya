import { Suspense } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import styles from '../login/login.module.css';
import TelegramEntry from './telegram-entry';

export const metadata: Metadata = { title: 'Asosan', robots: { index: false } };

/** Where the bot opens the site inside Telegram (D137). Looks like the login page, but signs in by itself. */
export default function TelegramPage() {
  return (
    <main className={styles.page}>
      <div className={styles.brand}>
        <Image src="/brand/sessiya-emblema.svg" alt="" width={88} height={88} loading="eager" unoptimized />
        <h1 className={styles.wordmark}>
          Asosan<span className={styles.dot}>.</span>
        </h1>
        <p className={styles.tagline}>Imtihonlarga tayyorlan, natijangni kuzat</p>
      </div>
      <Suspense fallback={null}>
        <TelegramEntry />
      </Suspense>
    </main>
  );
}
