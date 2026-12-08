import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import Image from 'next/image';
import { getMe } from '@/lib/api';
import { safeReturnPath } from '@/lib/return-path';
import LoginForm from './login-form';
import styles from './login.module.css';

export const metadata: Metadata = { title: 'Kirish · Sessiya' };

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <main className={styles.page}>
      <Suspense fallback={null}>
        <RedirectIfSignedIn searchParams={searchParams} />
      </Suspense>

      <div className={styles.brand}>
        <Image src="/brand/sessiya-emblema.svg" alt="" width={88} height={88} loading="eager" unoptimized />
        <h1 className={styles.wordmark}>
          Sessiya<span className={styles.dot}>.</span>
        </h1>
        <p className={styles.tagline}>Imtihonlarga tayyorlan, natijangni kuzat</p>
      </div>

      {/* Reads ?next= and #h= (D102, D117). */}
      <Suspense fallback={null}>
        <LoginForm devLogin={process.env.NODE_ENV === 'development'} />
      </Suspense>
    </main>
  );
}

/** A signed-in visitor goes straight to the page they wanted (D102). */
async function RedirectIfSignedIn({ searchParams }: Pick<PageProps<'/login'>, 'searchParams'>) {
  const { next } = await searchParams;
  if (await getMe()) redirect(safeReturnPath(next) ?? '/');
  return null;
}
