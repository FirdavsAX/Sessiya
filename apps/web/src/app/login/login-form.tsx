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

/** True when this browser already has a confirmed login: the check sets the session cookie. */
async function finishConfirmedLogin(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/telegram/check', { method: 'POST' });
    return res.status === 204;
  } catch {
    return false;
  }
}

/** On load: finish a confirmed login ('signed-in'), or start a new one (its link, or null on failure). */
async function prepare(): Promise<'signed-in' | string | null> {
  return (await finishConfirmedLogin()) ? 'signed-in' : requestLink();
}

/** True when the browser is signed in (another tab may have finished the login). */
async function isSignedIn(): Promise<boolean> {
  try {
    return (await fetch('/api/me')).ok;
  } catch {
    return false;
  }
}

// One request at a time: every start replaces the browser's login cookie, so
// two overlapping starts (React runs effects twice in development) would
// leave the page with a link that does not match the cookie.
let inflight: Promise<'signed-in' | string | null> | null = null;
function once<T extends 'signed-in' | string | null>(run: () => Promise<T>): Promise<T> {
  inflight ??= run().finally(() => setTimeout(() => (inflight = null)));
  return inflight as Promise<T>;
}
const fetchLink = () => once(requestLink);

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

  function signedIn() {
    stopPolling();
    router.replace('/');
    router.refresh();
  }

  // The bot's "Saytga qaytish" button opens this page, maybe in a new tab:
  // first finish a login confirmed in Telegram, otherwise prepare a link up
  // front so the button is a plain link and no popup blocker gets in the way.
  useEffect(() => {
    let active = true;
    void once(prepare).then((result) => {
      if (!active) return;
      if (result === 'signed-in') return signedIn();
      setLink(result);
      if (!result) setState('error');
    });
    return () => {
      active = false;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, []);

  async function poll() {
    try {
      const res = await fetch('/api/auth/telegram/check', { method: 'POST' });
      if (res.status === 204) return signedIn();
      if (res.status !== 202) {
        // Used by another tab (the bot's button) or expired.
        stopPolling();
        if (await isSignedIn()) return signedIn();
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
