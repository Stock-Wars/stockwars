'use client';

import type { DiscoveryFilter } from '@stockwars/api-client';
import {
  Award,
  Crown,
  Flame,
  type LucideIcon,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { usePostHog } from 'posthog-js/react';

/**
 * Discovery filter chips. Lucide icons — kept distinct from the
 * locked Phase 3.3 reaction set so the reaction vocabulary stays
 * unambiguous (reactions are something users TYPE; chips are
 * wayfinding). If a future phase wants to repurpose a reaction
 * icon for nav, push back — the same principle applies.
 *
 * `Listed` replaces the original `friends_trading` chip — an
 * implicit-friends graph was empty for most viewers, while
 * graduated-stocks is a meaningful surface that always has
 * something once a stock crosses the listing threshold.
 */
const CHIPS: Array<{ key: DiscoveryFilter; label: string; icon: LucideIcon }> = [
  { key: 'trending', label: 'Trending', icon: Flame },
  { key: 'top_gainers_24h', label: 'Top gainers', icon: TrendingUp },
  { key: 'top_losers_24h', label: 'Top losers', icon: TrendingDown },
  { key: 'most_expensive', label: 'Priciest', icon: Crown },
  { key: 'newly_listed', label: 'New', icon: Sparkles },
  { key: 'listed', label: 'Listed', icon: Award },
];

export function FilterChips({
  active,
  onChange,
}: {
  active: DiscoveryFilter;
  onChange: (next: DiscoveryFilter) => void;
}) {
  const posthog = usePostHog();
  return (
    <div className="-mx-1 mb-6 flex flex-wrap items-center gap-2 px-1">
      {CHIPS.map((c) => {
        const Icon = c.icon;
        const isActive = active === c.key;
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => {
              if (!isActive) {
                posthog?.capture('discovery_filter_changed', { filter: c.key });
              }
              onChange(c.key);
            }}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 font-mono text-xs uppercase tracking-wider transition-colors ${
              isActive
                ? 'border-brand-lime bg-brand-lime text-brand-midnight'
                : 'border-brand-lime/40 text-brand-textPrimary hover:bg-brand-lime/10'
            }`}
          >
            <Icon size={14} strokeWidth={2.25} />
            {c.label}
          </button>
        );
      })}
    </div>
  );
}
