import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { loginHref, PATH_HEADER } from './return-path';

/** Sends a signed-out visitor to /login, remembering the page they opened (D102). */
export async function redirectToLogin(): Promise<never> {
  redirect(loginHref((await headers()).get(PATH_HEADER)));
}
