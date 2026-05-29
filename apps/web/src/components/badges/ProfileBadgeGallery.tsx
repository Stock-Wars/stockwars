'use client';

import { ShareButton } from '@/components/sharing/ShareButton';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import { useUser } from '@clerk/nextjs';
import type { PrestigeTier } from '@stockwars/api-client';
import { useRouter } from 'next/navigation';
import { type FC, useState } from 'react';
import { PrestigeBadge } from './PrestigeBadge';
import { TierRequirementsModal } from './TierRequirementsModal';
import { TIER_ACCENTS, TIER_LABELS } from './icons';
import { staticTierProgress } from './tier-requirements-static';

const TIER_RANK: Record<PrestigeTier, number> = {
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
  PLATINUM: 4,
  MYTHIC: 5,
};

/**
 * Highest tier the user currently holds, as the display-label string
 * the badge share template wants. `null` when nothing's owned, which
 * the template flips to the "no badges yet" variant.
 */
function highestTierLabel(
  owned: PrestigeTier[],
): 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Mythic' | null {
  const first = owned[0];
  if (!first) return null;
  const top = owned.reduce((best, t) => (TIER_RANK[t] > TIER_RANK[best] ? t : best), first);
  return TIER_LABELS[top] as 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Mythic';
}

/**
 * Public-facing prestige showcase that lives on /u/[username]. Shows
 * ALL five tiers — owned in full color, locked in greyscale. Each
 * card has a "Requirements" button that opens a popup explaining
 * exactly what it takes to earn the tier.
 *
 * Visitor mode: read-only grid + Requirements popup.
 * Owner mode: every owned tier becomes a tap-to-equip button (with
 *   the Requirements button still present as a recap surface). The
 *   owner's deeper personal-progress view lives on /profile via
 *   <PrestigeShowcase />, which queries `getMyBadgeProgress` for
 *   real "met" indicators per supplemental path.
 */

const ALL_TIERS: PrestigeTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC'];

export type ProfileBadgeGalleryProps = {
  /** The slug from the URL — used to detect owner mode. */
  username: string;
  /** Tiers the profile user actively holds (Mythic only when revokedAt
   *  is null — the API filters this for us). */
  ownedTiers: PrestigeTier[];
  /** Server-derived effective badge (equipped if owned, else highest
   *  live tier). Used as the initial "Equipped" indicator. */
  initialEffective: PrestigeTier | null;
  className?: string;
};

export const ProfileBadgeGallery: FC<ProfileBadgeGalleryProps> = ({
  username,
  ownedTiers,
  initialEffective,
  className,
}) => {
  const { user } = useUser();
  const router = useRouter();
  const api = useAuthedApi();
  const isOwner = !!user?.username && user.username === username;
  const [equipped, setEquipped] = useState<PrestigeTier | null>(initialEffective);
  const [error, setError] = useState<string | null>(null);
  const [reqOpenTier, setReqOpenTier] = useState<PrestigeTier | null>(null);

  const owned = new Set(ownedTiers);
  const earnedCount = ownedTiers.length;

  async function handleEquip(tier: PrestigeTier | null) {
    if (!isOwner) return;
    const prev = equipped;
    setEquipped(tier);
    setError(null);
    try {
      await api.setEquippedBadge(tier);
      router.refresh();
    } catch {
      setEquipped(prev);
      setError("Couldn't update equipped badge.");
    }
  }

  return (
    <>
      <section className={cn('rounded-2xl border border-border bg-brand-surface p-6', className)}>
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-lg text-brand-textPrimary">Verifications</h2>
            <p className="mt-1 text-xs text-brand-textSecondary">
              {isOwner
                ? 'Tap one to display it next to your username everywhere. Tap "Requirements" for the spec.'
                : `${earnedCount} of ${ALL_TIERS.length} earned`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Single Share button for the whole verification set —
                replaces the per-tier buttons that used to live inside
                each tile. Deep-links to /u/<user>/badges, which has
                its own opengraph-image rendering the whole collection
                (or a "no badges yet" variant when nothing's owned).
                Always rendered, even with zero owned tiers — sharing
                "I haven't earned any yet" doubles as a recruit-the-
                competition message. */}
            <ShareButton
              size="sm"
              variant="chip"
              anchor="right"
              message={{
                context: 'badge',
                data: {
                  username,
                  isSelf: isOwner,
                  ownedCount: earnedCount,
                  // The highest tier the user has earned (or null) —
                  // surfaces as the headline in the share copy so
                  // "i just hit Platinum" reads correctly even when
                  // the user also holds the lower tiers underneath.
                  highestTier: highestTierLabel(ownedTiers),
                  url: `${siteOrigin()}/u/${encodeURIComponent(username)}/badges`,
                },
              }}
            />
            {isOwner && equipped ? (
              <button
                type="button"
                onClick={() => handleEquip(null)}
                className="rounded-full border border-border bg-brand-midnight px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
              >
                Unequip
              </button>
            ) : null}
          </div>
        </div>
        {error ? <p className="mt-2 text-xs text-brand-down">{error}</p> : null}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {ALL_TIERS.map((tier) => {
            const isOwned = owned.has(tier);
            const isEquipped = isOwned && equipped === tier;
            const accent = TIER_ACCENTS[tier];
            const label = TIER_LABELS[tier];
            const equipInteractive = isOwner && isOwned;

            return (
              <div
                key={tier}
                className={cn(
                  'flex h-full flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors',
                  isOwned
                    ? 'border-border bg-brand-midnight'
                    : 'border-border/60 bg-brand-midnight/40',
                  isEquipped && 'border-brand-lime',
                )}
                style={isEquipped ? { boxShadow: `0 0 0 1px ${accent}40` } : undefined}
              >
                <span className={cn('inline-flex', !isOwned && 'opacity-30 grayscale')}>
                  <PrestigeBadge tier={tier} size="large" />
                </span>
                <div
                  className="font-display text-xs"
                  style={{ color: isOwned ? accent : undefined }}
                >
                  {label}
                </div>
                <div className="font-mono text-[9px] uppercase tracking-wider text-brand-textSecondary">
                  {isOwned ? (isEquipped ? 'Equipped' : 'Earned') : 'Locked'}
                </div>
                <div className="mt-auto flex w-full flex-col gap-1.5 pt-2">
                  {equipInteractive && !isEquipped ? (
                    <button
                      type="button"
                      onClick={() => handleEquip(tier)}
                      className="w-full rounded-full border border-border px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-brand-textPrimary hover:border-brand-lime hover:text-brand-lime"
                      aria-label={`Equip ${label}`}
                    >
                      Equip
                    </button>
                  ) : null}
                  {equipInteractive && isEquipped ? (
                    <button
                      type="button"
                      onClick={() => handleEquip(null)}
                      className="w-full rounded-full border border-brand-lime/50 px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-brand-lime hover:border-brand-lime"
                      aria-label={`Unequip ${label}`}
                    >
                      Unequip
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setReqOpenTier(tier)}
                    className="w-full rounded-full border border-border px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-brand-textSecondary hover:border-brand-lime hover:text-brand-lime"
                  >
                    Requirements
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <TierRequirementsModal
        open={reqOpenTier !== null}
        tierProgress={reqOpenTier ? staticTierProgress(reqOpenTier, owned.has(reqOpenTier)) : null}
        onClose={() => setReqOpenTier(null)}
      />
    </>
  );
};
