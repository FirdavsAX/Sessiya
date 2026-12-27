'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { safeReturnPath } from '@/lib/return-path';
import { inTelegram } from '@/lib/telegram';
import { Spinner } from '../spinner';
import styles from './login.module.css';

const POLL_MS = 2000;

type State = 'idle' | 'waiting' | 'error' | 'expired';

/** The bot link: `app` (t.me) needs the Telegram app, `web` opens Telegram Web (D110; absent from an older API). */
type Links = { app: string; web?: string };

/** What the page does after loading: go to a page (signed in), or show the login links (null on failure). */
type Prepared = { signedIn: string } | { link: Links | null; expired?: boolean };

/** Starts a login request for `next`; resolves to the bot links, or null on failure. */
async function requestLink(next: string): Promise<Links | null> {
  try {
    const res = await fetch('/api/auth/telegram/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ next }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { url: string; webUrl?: string };
    return { app: body.url, web: body.webUrl };
  } catch {
    return null;
  }
}

/** The check signs this browser in once its login is confirmed: 200 (or 204 from an older API). */
const isConfirmed = (status: number) => status === 200 || status === 204;

/**
 * When this browser already has a confirmed login, the check sets the session
 * cookie; resolves to the page the login started from, or null.
 */
async function finishConfirmedLogin(): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/telegram/check', { method: 'POST' });
    if (!isConfirmed(res.status)) return null;
    const body = res.status === 200 ? ((await res.json()) as { next?: string }) : {};
    return safeReturnPath(body.next) ?? '/';
  } catch {
    return null;
  }
}

/**
 * The bot's "Saytga qaytish" button (D102): Telegram may open it in another
 * browser, so the link carries a one-time token that signs this browser in.
 * Resolves to the page to open, 'gone' when used or expired, or null on failure.
 */
async function redeemHandoff(token: string): Promise<string | 'gone' | null> {
  try {
    const res = await fetch('/api/auth/telegram/handoff', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    if (res.status === 410) return 'gone';
    if (!res.ok) return null;
    return safeReturnPath(((await res.json()) as { next?: string }).next) ?? '/';
  } catch {
    return null;
  }
}

/**
 * On load: finish a login confirmed for this browser's cookie (no second
 * session when the button opened the same browser), then the button's token,
 * otherwise start a new login.
 */
async function prepare(next: string, handoff: string | null): Promise<Prepared> {
  const confirmed = await finishConfirmedLogin();
  if (confirmed) return { signedIn: confirmed };
  if (handoff) {
    const result = await redeemHandoff(handoff);
    if (result && result !== 'gone') return { signedIn: result };
    if (await isSignedIn()) return { signedIn: next };
    return { link: await requestLink(next), expired: result === 'gone' };
  }
  return { link: await requestLink(next) };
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
// leave the page with a link that does not match the cookie; the handoff
// token also works only once.
let inflight: Promise<unknown> | null = null;
function once<T>(run: () => Promise<T>): Promise<T> {
  inflight ??= run().finally(() => setTimeout(() => (inflight = null)));
  return inflight as Promise<T>;
}

/**
 * Telegram bot login (D62): the API gives a t.me link (and the same in
 * Telegram Web, D110) and keeps a secret in
 * an HttpOnly cookie; after the student confirms in the bot, polling
 * /api/auth/telegram/check sets the session cookie. `?next=` is the page to
 * open afterwards, `#h=` the bot button's one-time token (D102; `?h=` from
 * links sent before the token moved to the fragment, security audit L9).
 */
export default function LoginForm({ devLogin }: { devLogin: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeReturnPath(params.get('next')) ?? '/';
  const queryHandoff = params.get('h');
  const [state, setState] = useState<State>('idle');
  const [link, setLink] = useState<Links | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const loadLink = () =>
    once(() => requestLink(next)).then((url) => {
      setLink(url);
      if (!url) setState('error');
    });

  function signedIn(to = next) {
    stopPolling();
    router.replace(to);
    router.refresh();
  }

  // The bot's "Saytga qaytish" button opens this page, often in another
  // browser: finish a login confirmed in Telegram, otherwise prepare a link
  // up front so the button is a plain link and no popup blocker gets in the way.
  useEffect(() => {
    // A session that ended inside the Mini App is renewed by Telegram itself, without the bot (D137).
    if (inTelegram()) return router.replace(next === '/' ? '/tg' : `/tg?next=${encodeURIComponent(next)}`);
    let active = true;
    const handoff = new URLSearchParams(window.location.hash.slice(1)).get('h') ?? queryHandoff;
    // The token is single-use: keep it out of history and later reloads.
    if (handoff) window.history.replaceState(null, '', next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`);
    void once(() => prepare(next, handoff)).then((result) => {
      if (!active) return;
      if ('signedIn' in result) return signedIn(result.signedIn);
      setLink(result.link);
      if (!result.link) setState('error');
      else if (result.expired) setState('expired');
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
      if (!timer.current) return; // The page was left meanwhile
      if (isConfirmed(res.status)) return signedIn();
      // 202: not confirmed yet; 429: too many checks from this address, try again later (D112)
      if (res.status !== 202 && res.status !== 429) {
        // Used by another tab (the bot's button) or expired.
        stopPolling();
        if (await isSignedIn()) return signedIn();
        setState('error');
        setLink(null);
        return void loadLink();
      }
    } catch {
      // Network hiccup: keep waiting.
      if (!timer.current) return;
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
      {(state === 'error' || state === 'expired') && (
        <div className={styles.error} role="alert">
          <Image src="/icons/alert.svg" alt="" width={16} height={16} unoptimized />
          <span>
            {state === 'expired'
              ? 'Kirish havolasi eskirgan yoki ishlatilgan. Qaytadan kiring'
              : "Kirishda xatolik. Qayta urinib ko'ring"}
          </span>
        </div>
      )}

      <a
        href={link?.app}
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
            <Spinner size={20} light />
            Kirilmoqda…
          </>
        ) : (
          <>
            <Image src="/icons/telegram.svg" alt="" width={20} height={20} unoptimized />
            Telegram orqali kirish
          </>
        )}
      </a>

      {link?.web && !waiting && (
        // Secondary option under the main button (D110): the same login opened in Telegram Web.
        <p className={styles.alt}>
          Telegram ilovasi yo&apos;qmi?{' '}
          <a href={link.web} target="_blank" rel="noopener noreferrer" className={styles.web} onClick={startWaiting}>
            Telegram Web orqali kirish
          </a>
        </p>
      )}

      {devLogin && (
        <button type="button" className={styles.dev} onClick={loginAsDev} disabled={waiting}>
          Dev login (faqat lokal)
        </button>
      )}

      <p className={styles.note}>
        Kirish orqali{' '}
        <Link href="/shartlar" target="_blank" className={styles.noteLink}>
          foydalanish shartlari
        </Link>
        ga rozilik bildirasiz
      </p>
    </div>
  );
}
