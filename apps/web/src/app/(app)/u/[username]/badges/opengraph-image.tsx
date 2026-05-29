import { OG_HEIGHT, OG_WIDTH, apiBaseUrl, og, ogFonts, ogLogoHorizontal } from '@/lib/og-utils';
import type { PrestigeTier, PublicProfile } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';

// Per-profile verifications OG. Renders the user's earned tiers in
// full color and the rest greyed out — same logical layout as the
// in-app `<ProfileBadgeGallery />` so the share preview reads as a
// screenshot of the focused page it links to. Zero-badges renders a
// "no verifications yet" tease variant instead of a broken-looking
// row of empty tiles.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Verifications on Stock Wars';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

const ALL_TIERS: PrestigeTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC'];

// Tier-specific accent + display label. Mirrors
// `apps/web/src/components/badges/icons/index.ts` — duplicated here
// because that file pulls in lucide-react icons that satori doesn't
// need (and importing them would balloon the OG bundle).
const TIER_ACCENT: Record<PrestigeTier, string> = {
  BRONZE: '#CD7F32',
  SILVER: '#C8CCD8',
  GOLD: og.gold,
  PLATINUM: '#E5E4E2',
  MYTHIC: '#FF4D8D',
};
const TIER_LABEL: Record<PrestigeTier, string> = {
  BRONZE: 'Bronze',
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
  MYTHIC: 'Mythic',
};

export default async function Image({ params }: { params: { username: string } }) {
  const username = params.username;
  if (!/^[A-Za-z0-9_]{1,32}$/.test(username)) {
    return new Response('invalid username', { status: 400 });
  }

  // Graceful degradation: on any fetch failure render a branded "no
  // verifications yet" card so the share doesn't drop to a favicon.
  // Same defensive pattern as the other data-driven OG routes.
  let profile: PublicProfile | null = null;
  try {
    const res = await fetch(`${apiBaseUrl()}/api/public/users/${encodeURIComponent(username)}`, {
      cache: 'no-store',
    }).catch(() => null);
    if (res?.ok) profile = (await res.json()) as PublicProfile;
  } catch {
    // Fall through to the empty-state card below.
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
  const owned = new Set(profile?.prestigeBadges ?? []);
  const ownedCount = owned.size;
  const initial = username.charAt(0).toUpperCase();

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
        backgroundImage: `linear-gradient(135deg, ${og.lime}10 0%, transparent 50%, transparent 100%)`,
      }}
    >
      {/* Header row — wordmark left, owner pill right */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={210} height={63} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '6px 16px 6px 6px',
            borderRadius: 999,
            border: `1px solid ${og.border}`,
            backgroundColor: og.surface,
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 999,
              backgroundColor: og.lime,
              color: og.midnight,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'display',
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            {initial}
          </div>
          <span
            style={{
              fontFamily: 'mono',
              fontSize: 18,
              color: og.textPrimary,
              display: 'flex',
            }}
          >
            @{username}
          </span>
        </div>
      </div>

      {/* Title block */}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 24, gap: 6 }}>
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 16,
            color: og.gold,
            letterSpacing: 6,
            textTransform: 'uppercase',
            display: 'flex',
          }}
        >
          Verifications
        </span>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 64,
            fontWeight: 700,
            color: og.textPrimary,
            lineHeight: 1,
            display: 'flex',
          }}
        >
          {ownedCount === 0
            ? 'No verifications yet.'
            : ownedCount === ALL_TIERS.length
              ? 'All five earned.'
              : `${ownedCount} of ${ALL_TIERS.length} earned.`}
        </span>
      </div>

      {/* Tier grid — owned in color, locked greyed. Diamond
          medallions instead of full lucide icons so satori doesn't
          need to render the gradient SVG nodes (which crashed the
          route on first attempt). */}
      <div
        style={{
          display: 'flex',
          flex: 1,
          marginTop: 32,
          gap: 14,
          alignItems: 'center',
        }}
      >
        {ALL_TIERS.map((tier) => {
          const isOwned = owned.has(tier);
          const accent = TIER_ACCENT[tier];
          return (
            <div
              key={tier}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                flex: 1,
                gap: 12,
                padding: '24px 16px',
                borderRadius: 18,
                border: `1px solid ${isOwned ? `${accent}66` : og.border}`,
                backgroundColor: isOwned ? og.surface : `${og.surface}80`,
                boxShadow: isOwned ? `0 0 0 1px ${accent}33, 0 12px 32px ${og.midnight}88` : 'none',
                opacity: isOwned ? 1 : 0.45,
              }}
            >
              <TierMedal accent={accent} owned={isOwned} label={TIER_LABEL[tier]} />
              <span
                style={{
                  fontFamily: 'display',
                  fontSize: 22,
                  fontWeight: 700,
                  color: isOwned ? accent : og.textSecondary,
                  display: 'flex',
                }}
              >
                {TIER_LABEL[tier]}
              </span>
              <span
                style={{
                  fontFamily: 'mono',
                  fontSize: 12,
                  color: og.textSecondary,
                  letterSpacing: 2,
                  textTransform: 'uppercase',
                  display: 'flex',
                }}
              >
                {isOwned ? 'Earned' : 'Locked'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 24,
          fontFamily: 'mono',
          fontSize: 20,
          color: og.lime,
        }}
      >
        <span>stockwars.app/u/{username}/badges</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      ...size,
      fonts,
    },
  );
}

/**
 * Stylized diamond medallion stand-in for the real per-tier badge
 * icon. satori can't render the lucide SVG icons cleanly inside an
 * ImageResponse pane (the gradient defs get dropped), so we draw a
 * solid-color diamond face with a soft ring + initial letter to
 * stamp the tier visually. Reads as a badge at thumbnail size.
 */
function TierMedal({
  accent,
  owned,
  label,
}: {
  accent: string;
  owned: boolean;
  label: string;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 88,
        height: 88,
        position: 'relative',
      }}
    >
      <div
        style={{
          width: 76,
          height: 76,
          backgroundColor: owned ? accent : og.surfaceElev,
          borderRadius: 12,
          transform: 'rotate(45deg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: owned ? `0 0 0 4px ${accent}33` : 'none',
        }}
      >
        <span
          style={{
            transform: 'rotate(-45deg)',
            fontFamily: 'display',
            fontSize: 30,
            fontWeight: 700,
            color: owned ? og.midnight : og.textSecondary,
            display: 'flex',
          }}
        >
          {label.charAt(0)}
        </span>
      </div>
    </div>
  );
}
