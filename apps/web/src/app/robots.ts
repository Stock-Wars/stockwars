import type { MetadataRoute } from 'next';

// Pre-launch crawl policy: crawlers may index `/` (the landing
// page) and nothing else. Every gated top-level route under the
// (app) group is listed below — the route-group folder name does
// not show up in URLs, so each segment is its own disallow entry.
// Auth pages (/log-in, /sign-up) and the referral redirect
// handlers (/r/, /w/) are also excluded since they have no
// indexable content of their own.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/admin',
          '/create',
          '/leaderboards',
          '/markets',
          '/portfolio',
          '/profile',
          '/refer',
          '/s/',
          '/settings',
          '/u/',
          '/log-in',
          '/sign-up',
          '/r/',
          '/w/',
        ],
      },
    ],
    sitemap: 'https://stockwars.app/sitemap.xml',
    host: 'https://stockwars.app',
  };
}
