import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/api';
import LogoutButton from './logout-button';

// Placeholder home until the Home screen task. It only proves the session works.
export default function HomePage() {
  return (
    <main style={{ padding: 24 }}>
      <Suspense fallback={null}>
        <Greeting />
      </Suspense>
    </main>
  );
}

async function Greeting() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profileCompleted) redirect('/onboarding');
  return (
    <>
      <p>Salom, {me.displayName}!</p>
      {me.role !== 'STUDENT' && (
        <p>
          <Link href="/admin">Admin panel</Link>
        </p>
      )}
      <LogoutButton />
    </>
  );
}
