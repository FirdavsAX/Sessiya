// Server-side calls to the API. Used only from Server Components.
import { cookies } from 'next/headers';

const SESSION_COOKIE = '__Host-sid';
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

export type Me = {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  avatarUrl: string | null;
  role: 'STUDENT' | 'ADMIN' | 'SUPER_ADMIN';
  profileCompleted: boolean;
};

/** The signed-in user, or null when there is no valid session. */
export async function getMe(): Promise<Me | null> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) return null;

  const res = await fetch(`${API_ORIGIN}/api/me`, {
    headers: { cookie: `${SESSION_COOKIE}=${sid}` },
    cache: 'no-store',
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api/me failed: ${res.status}`);
  return (await res.json()) as Me;
}
