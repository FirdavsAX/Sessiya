'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { inTelegram, loadTelegram } from '@/lib/telegram';

/** Screens where leaving by accident costs time: an attempt, an Assessment test, a Duel. */
const TEST_SCREEN = /^\/(attempts\/[^/]+|assessments\/[^/]+\/test|arena\/duel\/[^/]+)$/;

/**
 * Telegram's own controls inside the Mini App (D137): its back button on every
 * page but the home and onboarding pages, and a question before closing during a test, where
 * the back button is hidden. Does nothing in an ordinary browser.
 */
export default function TelegramControls() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (pathname === '/tg' || !inTelegram()) return;
    let active = true;
    let cleanup = () => {};
    void loadTelegram().then((app) => {
      if (!active || !app?.isVersionAtLeast('6.2')) return;
      const testing = TEST_SCREEN.test(pathname);
      if (testing) app.enableClosingConfirmation();
      else app.disableClosingConfirmation();
      if (testing || pathname === '/' || pathname === '/onboarding') return app.BackButton.hide();
      const back = () => (window.history.length > 1 ? router.back() : router.replace('/'));
      app.BackButton.onClick(back);
      app.BackButton.show();
      cleanup = () => app.BackButton.offClick(back);
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [pathname, router]);

  return null;
}
