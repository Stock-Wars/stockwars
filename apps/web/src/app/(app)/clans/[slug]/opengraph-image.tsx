import {
  OG_CACHE_CONTROL,
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import type { PublicClan } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';

// Per-clan OG image. Mirrors the /u/[username] card pattern — same
// dimensions, same font + brand chrome, same fetch-and-degrade-on-
// failure flow. See opengraph-image.tsx on /u for the rationale on
// `revalidate = 0` + try/catch + no `dynamic` flag.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Clan on Stock Wars';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

export default async function Image({ params }: { params: { slug: string } }) {
  const slug = params.slug;
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) {
    return new Response('invalid slug', { status: 400 });
  }

  const base = apiBaseUrl();
  let clan: PublicClan | null = null;
  try {
    const res = await fetch(`${base}/api/public/clans/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      clan = (await res.json()) as PublicClan;
    }
  } catch {
    // Fall through to branded card below.
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);

  if (!clan) {
    return new ImageResponse(<FallbackClanCard slug={slug} logoSrc={logoSrc} />, {
      ...size,
      fonts,
    });
  }

  const visibilityLabel = clan.visibility === 'PUBLIC' ? 'Public' : 'Invite only';

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: 56,
        fontFamily: 'body',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc} alt="Stock Wars" width={147} height={44} style={{ display: 'flex' }} />

      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          gap: 56,
          marginTop: 16,
        }}
      >
        {clan.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={clan.imageUrl}
            alt=""
            width={220}
            height={220}
            style={{ borderRadius: 32, objectFit: 'cover', flexShrink: 0 }}
          />
        ) : (
          <div
            style={{
              width: 220,
              height: 220,
              borderRadius: 32,
              backgroundColor: og.lime,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: og.midnight,
              fontFamily: 'display',
              fontSize: 110,
              flexShrink: 0,
            }}
          >
            {clan.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              fontFamily: 'display',
              fontSize: 64,
              color: og.textPrimary,
              lineHeight: 1,
            }}
          >
            {clan.name}
          </div>
          <div
            style={{
              display: 'flex',
              fontFamily: 'mono',
              fontSize: 22,
              color: og.textSecondary,
            }}
          >
            @{clan.slug}
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <Stat
              label="Members"
              value={clan.memberCount.toLocaleString('en-US')}
              accent={og.lime}
            />
            <Stat
              label="Stocks"
              value={clan.stocksCount.toLocaleString('en-US')}
              accent={og.textPrimary}
            />
            <Stat label="Type" value={visibilityLabel} accent={og.textPrimary} />
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontFamily: 'mono',
          fontSize: 18,
          color: og.textSecondary,
          marginTop: 32,
        }}
      >
        <span>stockwars.app/clans/{clan.slug}</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      ...size,
      fonts,
      headers: { 'Cache-Control': OG_CACHE_CONTROL },
    },
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}): React.ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        backgroundColor: og.surface,
        borderRadius: 16,
        border: `1px solid ${og.border}`,
        padding: 18,
        flex: 1,
      }}
    >
      <span
        style={{
          fontFamily: 'body',
          fontSize: 16,
          color: og.textSecondary,
          textTransform: 'uppercase',
          letterSpacing: 0.6,
        }}
      >
        {label}
      </span>
      <span style={{ fontFamily: 'display', fontSize: 32, color: accent }}>{value}</span>
    </div>
  );
}

/**
 * Branded fallback when the clan fetch fails. Big initial + slug as
 * "/c/slug", "Clan on Stock Wars" subline. Same design family as the
 * live clan card so the share still reads on-brand.
 */
function FallbackClanCard({ slug, logoSrc }: { slug: string; logoSrc: string }): JSX.Element {
  const initial = slug.charAt(0).toUpperCase();
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: 56,
        fontFamily: 'body',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc} alt="Stock Wars" width={210} height={63} style={{ display: 'flex' }} />
      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          gap: 56,
          marginTop: 16,
        }}
      >
        <div
          style={{
            width: 280,
            height: 280,
            borderRadius: 32,
            backgroundColor: og.lime,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: og.midnight,
            fontFamily: 'display',
            fontSize: 140,
            flexShrink: 0,
            fontWeight: 700,
          }}
        >
          {initial}
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            flex: 1,
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontFamily: 'mono',
              fontSize: 22,
              color: og.textSecondary,
              letterSpacing: 4,
              textTransform: 'uppercase',
            }}
          >
            Clan on Stock Wars
          </span>
          <span
            style={{
              fontFamily: 'display',
              fontSize: 84,
              fontWeight: 700,
              color: og.textPrimary,
              lineHeight: 1,
              display: '-webkit-box',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              WebkitLineClamp: 1,
              WebkitBoxOrient: 'vertical' as const,
            }}
          >
            /c/{slug}
          </span>
          <div
            style={{
              display: 'flex',
              marginTop: 8,
              padding: '12px 24px',
              borderRadius: 9999,
              backgroundColor: `${og.lime}22`,
              color: og.lime,
              fontFamily: 'mono',
              fontSize: 22,
              alignSelf: 'flex-start',
            }}
          >
            Join the clan
          </div>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'mono',
          fontSize: 22,
          color: og.lime,
        }}
      >
        <span>stockwars.app</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>
  );
}
