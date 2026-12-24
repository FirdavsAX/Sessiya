import type { NextConfig } from 'next';

// The browser only talks to this origin; /api/* is proxied to the NestJS API
// (Render). Keeping one origin makes the session cookie first-party
// and removes the need for CORS.
const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

// Security headers on every response (security audit, 2026-12-07). The CSP
// only forbids framing, plugins, <base> and foreign form targets; it does
// not restrict scripts, so nothing on the page breaks.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const csp = (frameAncestors: string) => ({
  key: 'Content-Security-Policy',
  value: `frame-ancestors ${frameAncestors}; base-uri 'self'; object-src 'none'; form-action 'self'`,
});

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/((?!tg$).*)', headers: [csp("'none'"), { key: 'X-Frame-Options', value: 'DENY' }] },
      // Telegram Web shows the Mini App's entry page in a frame (D137). Signed-out,
      // it only links to the site; every other page still refuses framing.
      { source: '/tg', headers: [csp('https://web.telegram.org')] },
    ];
  },
  partialPrefetching: true,
  // The admin and teacher panels open on their first section.
  async redirects() {
    return [
      { source: '/admin', destination: '/admin/universities', permanent: false },
      { source: '/oqituvchi', destination: '/oqituvchi/collections', permanent: false },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
