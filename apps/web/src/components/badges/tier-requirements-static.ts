import type { PrestigeTier, TierProgressResponse } from '@stockwars/api-client';

/**
 * Static mirror of the server's `TIER_REQUIREMENTS` table. Used by
 * the public profile gallery — visitors don't have access to a
 * per-profile-user progress endpoint, so the Requirements popup
 * renders the criteria from this constant with `met` flags derived
 * from the simple owned-vs-locked state.
 *
 * Server is the source of truth (see `apps/api/src/services/badges.ts`).
 * If thresholds change there, change them here too — the failure mode
 * is "popup says outdated copy", not silent drift in awarding logic.
 */

type RequiredCopy = {
  label: string;
  /** Pre-formatted target dollars (matches server's `dollars()` output). */
  target: string;
};

type AnyOfCopy = {
  label: string;
};

type TierStatic = {
  required: RequiredCopy;
  anyOf: AnyOfCopy[];
};

export const TIER_REQUIREMENTS_STATIC: Record<PrestigeTier, TierStatic> = {
  BRONZE: {
    required: { label: '$25,000 net worth', target: '$25,000' },
    anyOf: [{ label: 'Any paid purchase' }, { label: 'Top 25 on the weekly traders board' }],
  },
  SILVER: {
    required: { label: '$100,000 net worth', target: '$100,000' },
    anyOf: [{ label: 'Active VIP subscription' }, { label: 'Got a stock you created listed' }],
  },
  GOLD: {
    required: { label: '$1,000,000 net worth', target: '$1,000,000' },
    anyOf: [{ label: '3 months of VIP' }, { label: 'Top 10 on the weekly traders board' }],
  },
  PLATINUM: {
    required: { label: '$100,000,000 net worth', target: '$100,000,000' },
    anyOf: [
      { label: 'A full year of VIP' },
      { label: 'Whale tier purchase ($50+)' },
      { label: 'Top 3 all-time trader (sticky)' },
    ],
  },
  MYTHIC: {
    required: {
      label: '#1 all-time trader (transfers continuously)',
      target: '',
    },
    anyOf: [],
  },
};

/**
 * Construct a TierProgress-shaped object suitable for the modal,
 * sourced purely from the static table + owned-vs-locked. `current`
 * stays empty (we don't know the visitor's view of the profile
 * owner's net worth); `progress` is 0 for locked / 100 for owned so
 * the bar still renders meaningfully.
 */
export function staticTierProgress(
  tier: PrestigeTier,
  owned: boolean,
): TierProgressResponse['tiers'][number] {
  const spec = TIER_REQUIREMENTS_STATIC[tier];
  return {
    tier,
    owned,
    earnedAt: null,
    earnedVia: null,
    required: {
      label: spec.required.label,
      current: '',
      target: spec.required.target,
      progress: owned ? 100 : 0,
      met: owned,
    },
    anyOf: spec.anyOf.map((cond) => ({ label: cond.label, met: owned })),
  };
}
