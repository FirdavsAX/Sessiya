'use client';

import { useState } from 'react';
import Image from 'next/image';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import styles from './login.module.css';

type TelegramUser = Record<string, string | number>;

declare global {
  interface Window {
    Telegram?: {
      Login: {
        auth(
          options: { bot_id: string; request_access?: 'write' },
          callback: (user: TelegramUser | false) => void,
        ): void;
      };
    };
  }
}

type Props = { botId?: string; devLogin: boolean };

export default function LoginForm({ botId, devLogin }: Props) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');

  async function finish(res: Response) {
    if (res.ok) {
      router.replace('/');
      router.refresh();
    } else {
      setState('error');
    }
  }

  function loginWithTelegram() {
    if (!botId || !window.Telegram) {
      setState('error');
      return;
    }
    setState('busy');
    window.Telegram.Login.auth({ bot_id: botId, request_access: 'write' }, async (user) => {
      if (!user) {
        setState('idle'); // the user closed the Telegram window
        return;
      }
      try {
        await finish(
          await fetch('/api/auth/telegram', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(user),
          }),
        );
      } catch {
        setState('error');
      }
    });
  }

  async function loginAsDev() {
    setState('busy');
    try {
      await finish(
        await fetch('/api/auth/dev', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        }),
      );
    } catch {
      setState('error');
    }
  }

  const busy = state === 'busy';

  return (
    <div className={styles.actions}>
      <Script src="https://telegram.org/js/telegram-widget.js?22" />

      {state === 'error' && (
        <div className={styles.error} role="alert">
          <Image src="/icons/alert.svg" alt="" width={16} height={16} unoptimized />
          <span>Kirishda xatolik. Qayta urinib ko&apos;ring</span>
        </div>
      )}

      <button
        type="button"
        className={styles.telegram}
        onClick={loginWithTelegram}
        disabled={busy}
        aria-busy={busy}
      >
        {busy ? (
          <>
            <Image
              src="/icons/spinner.svg"
              alt=""
              width={16}
              height={16}
              className={styles.spinner}
              unoptimized
            />
            Kirilmoqda…
          </>
        ) : (
          <>
            <Image src="/icons/telegram.svg" alt="" width={20} height={20} unoptimized />
            Telegram orqali kirish
          </>
        )}
      </button>

      {devLogin && (
        <button type="button" className={styles.dev} onClick={loginAsDev} disabled={busy}>
          Dev login (faqat lokal)
        </button>
      )}

      <p className={styles.note}>Kirish orqali foydalanish shartlariga rozilik bildirasiz</p>
    </div>
  );
}
