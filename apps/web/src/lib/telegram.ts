// The site opened inside Telegram as a Mini App (D137). Browser only.

import { useEffect } from 'react';

/** The parts of Telegram.WebApp the site uses (https://core.telegram.org/bots/webapps). */
export type TelegramWebApp = {
  initData: string;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor(color: string): void;
  disableVerticalSwipes(): void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  openTelegramLink(url: string): void;
  BackButton: { show(): void; hide(): void; onClick(fn: () => void): void; offClick(fn: () => void): void };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const SCRIPT = 'https://telegram.org/js/telegram-web-app.js';
/** Set by /tg after sign-in; lives as long as this web view, so ordinary browsers never load the script. */
const FLAG = 'asosan:telegram';

export function markTelegram(): void {
  try {
    sessionStorage.setItem(FLAG, '1');
  } catch {
    // no storage: the site works, only Telegram's own buttons are missing after a reload
  }
}

/** True inside the Mini App. */
export function inTelegram(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

/** Opens Telegram's own "send to…" list with a link; the user picks the chat and sends it. */
export async function shareInTelegram(url: string, text: string): Promise<void> {
  const params = new URLSearchParams({ url, text });
  (await loadTelegram())?.openTelegramLink(`https://t.me/share/url?${params}`);
}

let running = false;
const watchers = new Set<() => void>();

function setRunning(on: boolean): void {
  running = on;
  watchers.forEach((w) => w());
}

/** Whether a test is on screen; for `useSyncExternalStore`. */
export const runningTest = {
  subscribe: (watcher: () => void) => {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  get: () => running,
};

/**
 * Called by the screens where leaving by accident costs time (an attempt, an
 * Assessment test, a Duel), with false once it is over: until then Telegram
 * hides its back button and asks before closing.
 */
export function useRunningTest(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    setRunning(true);
    return () => setRunning(false);
  }, [active]);
}

let loading: Promise<TelegramWebApp | null> | null = null;

/** Loads Telegram's script once and prepares the window; null when it cannot be loaded. */
export function loadTelegram(): Promise<TelegramWebApp | null> {
  loading ??= new Promise<TelegramWebApp | null>((resolve) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve(window.Telegram?.WebApp ?? null);
    script.onerror = () => {
      script.remove();
      loading = null;
      resolve(null);
    };
    document.head.append(script);
  }).then((app) => {
    if (app) prepare(app);
    return app;
  });
  return loading;
}

function prepare(app: TelegramWebApp): void {
  app.ready();
  app.expand();
  // The design has only a light theme: Telegram's own bars follow the page, not the user's theme.
  if (app.isVersionAtLeast('6.9')) {
    app.setHeaderColor('#ffffff');
    app.setBackgroundColor('#ffffff');
  }
  if (app.isVersionAtLeast('7.10')) app.setBottomBarColor('#ffffff');
  // Scrolling a long question down must not minimise the app.
  if (app.isVersionAtLeast('7.7')) app.disableVerticalSwipes();
}
