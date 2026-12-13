import type { NextConfig } from 'next';

const config: NextConfig = {
  output: process.env.NEXT_OUTPUT_STANDALONE ? 'standalone' : undefined,
  distDir: process.env.FIRSTCHARTVIEW_E2E_DIST_DIR ?? '.next',
  poweredByHeader: false,
  devIndicators: false,
  htmlLimitedBots: /.*/,
  serverExternalPackages: ['node:sqlite', 'ccxt'],
  async redirects() {
    // Authentication and PKCE cookies use the configured www origin. Move
    // visitors there before rendering the app or starting an OAuth request.
    return [{
      source: '/:path*',
      has: [{ type: 'host', value: 'firstchartview[.]com' }],
      destination: 'https://www.firstchartview.com/:path*',
      permanent: true,
    }];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
    ] },{source:'/api/:path*',headers:[{key:'X-Robots-Tag',value:'noindex, nofollow'}]}];
  },
};
export default config;
