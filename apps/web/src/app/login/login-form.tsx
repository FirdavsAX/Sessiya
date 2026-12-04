'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import styles from './login.module.css';

const POLL_MS = 2000;

type State = 'idle' | 'waiting' | 'error';

/** Starts a login request; resolves to the t.me link, or null on failure. */
async function requestLink(): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/telegram/start', { method: 'POST' });
    return res.ok ? ((await res.json()) as { url: string }).url : null;
  } catch {
    return null;
  }
}

// One request at a time: every start replaces the browser's login cookie, so
// two overlapping starts (React runs effects twice in development) would
// leave the page with a link that does not match the cookie.
let inflight: Promise<string | null> | null = null;
function fetchLink(): Promise<string | null> {
  inflight ??= requestLink().finally(() => setTimeout(() => (inflight = null)));
  return inflight;
}

/**
 * Telegram bot login (D62): the API gives a t.me link and keeps a secret in
 * an HttpOnly cookie; after the student confirms in the bot, polling
 * /api/auth/telegram/check sets the session cookie.
 */
export default function LoginForm({ devLogin }: { devLogin: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<State>('idle');
  const [link, setLink] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const loadLink = () =>
    fetchLink().then((url) => {
      setLink(url);
      if (!url) setState('error');
    });

  // A link is prepared up front so the button is a plain link: Telegram
  // then opens without a popup blocker getting in the way.
  useEffect(() => {
    let active = true;
    void fetchLink().then((url) => {
      if (!active) return;
      setLink(url);
      if (!url) setState('error');
    });
    return () => {
      active = false;
      stopPolling();
    };
  }, []);

  function signedIn() {
    stopPolling();
    router.replace('/');
    router.refresh();
  }

  async function poll() {
    try {
      const res = await fetch('/api/auth/telegram/check', { method: 'POST' });
      if (res.status === 204) return signedIn();
      if (res.status !== 202) {
        // Expired or already used: offer a fresh link.
        stopPolling();
        setState('error');
        setLink(null);
        return void loadLink();
      }
    } catch {
      // Network hiccup: keep waiting.
    }
    timer.current = setTimeout(poll, POLL_MS);
  }

  function startWaiting() {
    setState('waiting');
    if (!timer.current) timer.current = setTimeout(poll, POLL_MS);
  }

  async function loginAsDev() {
    setState('waiting');
    try {
      const res = await fetch('/api/auth/dev', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      if (res.ok) signedIn();
      else setState('error');
    } catch {
      setState('error');
    }
  }

  const waiting = state === 'waiting';

  return (
    <div className={styles.actions}>
      {state === 'error' && (
        <div className={styles.error} role="alert">
          <Image src="/icons/alert.svg" alt="" width={16} height={16} unoptimized />
          <span>Kirishda xatolik. Qayta urinib ko&apos;ring</span>
        </div>
      )}

      <a
        href={link ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        className={styles.telegram}
        data-busy={waiting || !link}
        aria-disabled={!link}
        onClick={(e) => {
          if (!link) e.preventDefault();
          else startWaiting();
        }}
      >
        {waiting ? (
          <>
            <Image src="/icons/spinner.svg" alt="" width={16} height={16} className={styles.spinner} unoptimized />
            Kirilmoqda…
          </>
        ) : (
          <>
            <Image src="/icons/telegram.svg" alt="" width={20} height={20} unoptimized />
            Telegram orqali kirish
          </>
        )}
      </a>

      {devLogin && (
        <button type="button" className={styles.dev} onClick={loginAsDev} disabled={waiting}>
          Dev login (faqat lokal)
        </button>
      )}

      <p className={styles.note}>Kirish orqali foydalanish shartlariga rozilik bildirasiz</p>
    </div>
  );
}
