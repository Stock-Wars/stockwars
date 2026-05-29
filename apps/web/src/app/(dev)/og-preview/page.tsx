/**
 * Dev-only debug page that grids every OG image in the app on one
 * screen so you can confirm visually that the renders are not "just
 * a favicon" — iMessage's localhost fallback hides the real card
 * because Apple's link-preview server can't reach localhost. Open
 * this page in any browser tab to see exactly what link previewers
 * will fetch in production.
 *
 * Gated behind `NODE_ENV !== 'production'` so this can never ship
 * to real users. The (dev) route group already lives outside the
 * authed (app) shell, but the env check is belt-and-suspenders.
 */
import { notFound } from 'next/navigation';

const SAMPLE_STOCKS = ['CASOA', 'BTT', 'MIKEIP', 'DWNZ', 'SWC'];
const SAMPLE_USERS = ['jackstein'];

export default function OgPreviewPage({
  searchParams,
}: {
  searchParams?: { tickers?: string; users?: string; clans?: string };
}) {
  if (process.env.NODE_ENV === 'production') notFound();

  // Allow query-string overrides so you can preview the OG for a
  // freshly-created stock without redeploying — `?tickers=FOO,BAR`.
  const tickers = (searchParams?.tickers?.split(',').filter(Boolean) ?? SAMPLE_STOCKS).slice(0, 12);
  const users = (searchParams?.users?.split(',').filter(Boolean) ?? SAMPLE_USERS).slice(0, 12);
  const clans = (searchParams?.clans?.split(',').filter(Boolean) ?? []).slice(0, 12);

  // Cache-buster so a hot reload of the OG generator code isn't
  // hidden behind the browser's image cache.
  const v = Date.now();

  const cards: Array<{ title: string; src: string }> = [
    { title: 'Root', src: `/opengraph-image?v=${v}` },
    { title: 'Leaderboards', src: `/leaderboards/opengraph-image?v=${v}` },
    ...tickers.map((t) => ({ title: `$${t}`, src: `/s/${t}/opengraph-image?v=${v}` })),
    ...users.map((u) => ({ title: `@${u}`, src: `/u/${u}/opengraph-image?v=${v}` })),
    ...clans.map((c) => ({ title: `/c/${c}`, src: `/clans/${c}/opengraph-image?v=${v}` })),
  ];

  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#0A0E1A',
        color: '#F2F4FF',
        padding: 32,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <h1
        style={{
          fontSize: 28,
          fontWeight: 700,
          marginBottom: 8,
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        OG image preview
      </h1>
      <p style={{ fontSize: 14, color: '#8B92B0', marginBottom: 24, maxWidth: 720 }}>
        Each tile below is the actual <code>opengraph-image</code> route that link previewers
        (iMessage, Discord, X, Slack) fetch when someone shares the page. localhost shares in
        iMessage show a favicon fallback because Apple can't reach your laptop — but the images
        themselves render here. Use <code>?tickers=FOO,BAR&amp;users=alice&amp;clans=memers</code>{' '}
        to preview specific targets.
      </p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(480px, 1fr))',
          gap: 24,
        }}
      >
        {cards.map((c) => (
          <a
            key={`${c.title}-${c.src}`}
            href={c.src}
            target="_blank"
            rel="noreferrer"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              textDecoration: 'none',
              color: 'inherit',
            }}
          >
            <span style={{ fontSize: 13, color: '#8B92B0', fontFamily: 'ui-monospace, monospace' }}>
              {c.title}
            </span>
            {/* Raw <img> on purpose — Next's Image optimizer would
                cache-bust the wrong way and rewrite the URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={c.src}
              alt={c.title}
              style={{
                width: '100%',
                aspectRatio: '1200 / 630',
                borderRadius: 12,
                border: '1px solid #252B42',
                backgroundColor: '#131829',
                display: 'block',
              }}
            />
          </a>
        ))}
      </div>
    </main>
  );
}
