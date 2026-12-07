import { NextResponse, type NextRequest } from 'next/server';
import { PATH_HEADER } from './lib/return-path';

/**
 * Passes the requested path to Server Components, so a page that needs a
 * login can send the visitor to /login?next=<this page> (D102). Sets the
 * header itself: a value sent by the browser is always replaced.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.searchParams.delete('_rsc');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(PATH_HEADER, url.pathname + url.search);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  // Pages only: not the API rewrite, Next's own files or public assets.
  matcher: ['/((?!api/|_next/|icons/|brand/|icon\\.svg|apple-icon\\.png|favicon\\.ico).*)'],
};
