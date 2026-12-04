import type { NextConfig } from 'next';

// The browser only talks to this origin; /api/* is proxied to the NestJS API
// (Render). Keeping one origin makes the session cookie first-party
// and removes the need for CORS.
const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The admin panel opens on its first section.
  async redirects() {
    return [{ source: '/admin', destination: '/admin/universities', permanent: false }];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
