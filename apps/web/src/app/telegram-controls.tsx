'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { inTelegram, loadTelegram, runningTest } from '@/lib/telegram';

/**
 * Telegram's own controls inside the Mini App (D137): its back button on every
 * page but the home and onboarding pages, and a question before closing during a test, where
 * the back button is hidden. Does nothing in an ordinary browser.
 */
export default function TelegramControls() {
  const pathname = usePathname();
  const router = useRouter();
  const testing = useSyncExternalStore(runningTest.subscribe, runningTest.get, () => false);

  useEffect(() => {
    if (pathname === '/tg' || !inTelegram()) return;
    let active = true;
    let cleanup = () => {};
    void loadTelegram().then((app) => {
      if (!active || !app?.isVersionAtLeast('6.2')) return;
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
  }, [pathname, router, testing]);

  return null;
}
