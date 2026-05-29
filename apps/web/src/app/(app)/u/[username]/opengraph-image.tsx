import {
  OG_CACHE_CONTROL,
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  formatCents,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import type { PublicProfile } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';

// Per-profile OG image (Next 14 colocated file convention).
//
// `revalidate = 0` opts out of Next's per-route ISR cache so each
// request renders fresh. We do NOT export `dynamic` here — that
// flag is for page/route handlers; on metadata files it's
// undocumented and was silently breaking the build path
// (ERR_EMPTY_RESPONSE on direct visits). The combination of
// `revalidate = 0` + `cache: 'no-store'` on the fetch + the `?v=`
// cache-buster in generateMetadata is what keeps the image fresh.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Trader profile on Stock Wars';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

export default async function Image({ params }: { params: { username: string } }) {
  const username = params.username;
  if (!/^[A-Za-z0-9_]{1,32}$/.test(username)) {
    return new Response('invalid username', { status: 400 });
  }

  // Fetch + parse with try/catch. On failure we render a branded
  // @username card instead of 502'ing so link previewers don't
  // degrade to the favicon. Same pattern as /s/[ticker].
  const base = apiBaseUrl();
  let profile: PublicProfile | null = null;
  try {
    const res = await fetch(`${base}/api/public/users/${encodeURIComponent(username)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      profile = (await res.json()) as PublicProfile;
    }
  } catch {
    // Fall through to branded card below.
  }

  if (!profile) {
    const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
    return new ImageResponse(<FallbackProfileCard username={username} logoSrc={logoSrc} />, {
      ...size,
      fonts,
    });
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
  const weeklyPnl = BigInt(profile.stats.weeklyRealizedPnlCents);
  const weeklyPositive = weeklyPnl >= 0n;
  const weeklyColor = weeklyPositive ? og.up : og.down;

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
      {/* Brand wordmark in the corner — the social-tuned PNG keeps
          the candle mark + wordmark legible at thumbnail size. */}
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
        <div
          style={{
            width: 220,
            height: 220,
            borderRadius: 9999,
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
          {profile.username.slice(0, 1).toUpperCase()}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 16,
              fontFamily: 'display',
              fontSize: 64,
              color: og.textPrimary,
              lineHeight: 1,
            }}
          >
            @{profile.username}
          </div>
          {/* satori (the engine behind ImageResponse) doesn't
              support CSS grid — using `display: grid` here was the
              cause of every "ERR_EMPTY_RESPONSE on /u/[name]/og"
              report. Flex with manual row wrapping renders the
              same 2x2 layout and stays inside satori's supported
              subset. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              <Stat
                label="Net worth"
                value={formatCents(profile.stats.netWorthCents, { compact: true })}
                accent={og.lime}
              />
              <Stat
                label="P&L this week"
                value={`${weeklyPositive ? '+' : ''}${formatCents(weeklyPnl, { compact: true })}`}
                accent={weeklyColor}
              />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <Stat
                label="Stocks created"
                value={profile.stats.stocksCreated.toLocaleString('en-US')}
                accent={og.textPrimary}
              />
              <Stat
                label="Trades made"
                value={profile.stats.tradesMade.toLocaleString('en-US')}
                accent={og.textPrimary}
              />
            </div>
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
        <span>stockwars.app/u/{profile.username}</span>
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
 * Branded fallback when the profile fetch fails. Big lime initial,
 * @username, "Trader on Stock Wars" subline + a clean CTA — same
 * design family as the live profile card.
 */
function FallbackProfileCard({
  username,
  logoSrc,
}: { username: string; logoSrc: string }): JSX.Element {
  const initial = username.charAt(0).toUpperCase();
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
            borderRadius: 9999,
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
            Trader on Stock Wars
          </span>
          <span
            style={{
              fontFamily: 'display',
              fontSize: 96,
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
            @{username}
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
            stockwars.app/u/{username}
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
