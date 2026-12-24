'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { loginHref, safeReturnPath } from '@/lib/return-path';
import { loadTelegram, markTelegram } from '@/lib/telegram';
import { Spinner } from '../spinner';
import styles from '../login/login.module.css';

type Outcome = 'ok' | 'browser' | 'framed' | 'expired' | 'blocked' | 'error';

const MESSAGES = {
  expired: "Kirish muddati o'tgan. Ilovani yopib, botdan qaytadan oching",
  blocked: 'Hisobingiz bloklangan',
  error: "Kirishda xatolik. Qayta urinib ko'ring",
};

async function signIn(): Promise<Outcome> {
  const app = await loadTelegram();
  if (!app) return 'error';
  if (!app.initData) return 'browser';
  // Telegram Web shows Mini Apps in a frame, where the session cookie
  // (SameSite=Lax) does not work: the site opens in its own tab instead.
  if (window.self !== window.top) return 'framed';
  try {
    const res = await fetch('/api/auth/telegram/miniapp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initData: app.initData }),
    });
    if (res.status === 401) return 'expired';
    if (res.status === 403) return 'blocked';
    // A web view that refuses cookies would go round between here and /login.
    if (!res.ok || !(await fetch('/api/me')).ok) return 'error';
    markTelegram();
    return 'ok';
  } catch {
    return 'error';
  }
}

// One sign-in at a time: React runs effects twice in development.
let inflight: Promise<Outcome> | null = null;
const signInOnce = () => (inflight ??= signIn().finally(() => (inflight = null)));

/** Signs in with what Telegram says about the user, then opens `?next=` or the home page. */
export default function TelegramEntry() {
  const router = useRouter();
  const wanted = safeReturnPath(useSearchParams().get('next'));
  const next = wanted && !/^\/tg([/?]|$)/.test(wanted) ? wanted : '/';
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let active = true;
    void signInOnce().then((result) => {
      if (!active) return;
      if (result === 'ok') {
        router.replace(next);
        router.refresh();
      } else if (result === 'browser') router.replace(loginHref(next));
      else setOutcome(result);
    });
    return () => {
      active = false;
    };
  }, [attempt, next, router]);

  if (outcome === 'framed') {
    return (
      <div className={styles.actions}>
        <a href={loginHref(next)} target="_blank" rel="noopener noreferrer" className={styles.telegram}>
          Saytda ochish
        </a>
        <p className={styles.note}>Telegram Web&apos;da Asosan alohida oynada ochiladi</p>
      </div>
    );
  }

  if (outcome === 'expired' || outcome === 'blocked' || outcome === 'error') {
    return (
      <div className={styles.actions}>
        <div className={styles.error} role="alert">
          <Image src="/icons/alert.svg" alt="" width={16} height={16} unoptimized />
          <span>{MESSAGES[outcome]}</span>
        </div>
        {outcome === 'error' && (
          <button
            type="button"
            className={styles.telegram}
            onClick={() => {
              setOutcome(null);
              setAttempt((n) => n + 1);
            }}
          >
            Qayta urinish
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={styles.actions}>
      <div className={styles.telegram} data-busy="true" role="status">
        <Spinner size={20} light />
        Kirilmoqda…
      </div>
    </div>
  );
}
