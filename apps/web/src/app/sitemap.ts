import type { MetadataRoute } from 'next';

// Pre-launch sitemap: only the public landing page is indexable.
// Every other top-level route is auth-gated (the (app) group) or
// an internal redirect (/r, /w, /api), so they're explicitly
// excluded from search and disallowed in robots.ts. As markets
// open up to anonymous browsing, expand this to include
// `/markets`, public `/s/[ticker]` pages, and `/leaderboards`.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: 'https://stockwars.app',
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1.0,
    },
  ];
}
