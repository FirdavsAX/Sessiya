import type { NextConfig } from 'next';

// The browser only talks to this origin; /api/* is proxied to the NestJS API
// (Render). Keeping one origin makes the session cookie first-party
// and removes the need for CORS.
const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

// Security headers on every response (security audit, 2026-12-07). The CSP
// only forbids framing, plugins, <base> and foreign form targets; it does
// not restrict scripts, so nothing on the page breaks.
const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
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
