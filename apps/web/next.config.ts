import type { NextConfig } from 'next';

// The browser only talks to this origin; /api/* is proxied to the NestJS API
// (Render). Keeping one origin makes the refresh-token cookie first-party.
const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ['@sessiya/contracts'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
