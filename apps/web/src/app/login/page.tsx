import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getMe } from '@/lib/api';
import LoginForm from './login-form';
import styles from './login.module.css';

export const metadata: Metadata = { title: 'Kirish · Sessiya' };

export default function LoginPage() {
  return (
    <main className={styles.page}>
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>

      <div className={styles.brand}>
        <h1 className={styles.wordmark}>
          Sessiya<span className={styles.dot}>.</span>
        </h1>
        <p className={styles.tagline}>Imtihonlarga tayyorlan, natijangni kuzat</p>
      </div>

      <LoginForm
        botId={process.env.NEXT_PUBLIC_TELEGRAM_BOT_ID}
        devLogin={process.env.NODE_ENV === 'development'}
      />
    </main>
  );
}

async function RedirectIfSignedIn() {
  if (await getMe()) redirect('/');
  return null;
}
