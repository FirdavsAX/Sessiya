'use client';

import { useRouter } from 'next/navigation';
import { inTelegram, loadTelegram } from '@/lib/telegram';

export default function LogoutButton({ className }: { className?: string }) {
  const router = useRouter();

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    // In the Mini App the login page would sign the same person straight back in (D137).
    if (inTelegram()) (await loadTelegram())?.close();
    router.replace('/login');
    router.refresh();
  }

  return (
    <button type="button" className={className} onClick={logout}>
      Chiqish
    </button>
  );
}
