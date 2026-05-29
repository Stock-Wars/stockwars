'use client';

import { useAppSession } from '@/components/shell/AppSessionProvider';
import { usePageHeader } from '@/components/shell/PageHeaderContext';
import { UserMenu } from '@/components/shell/UserMenu';
import { useBackNavigation } from '@/hooks/use-back-navigation';
import { DURATIONS, EASES } from '@/lib/motion';
import { formatDollars } from '@stockwars/api-client';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/**
 * Universal top bar — shown on every (app) page on both desktop and
 * mobile. Carries:
 *
 *   - Contextual back arrow on child screens (markets/* doesn't get
 *     one; /s/[ticker], /admin/users/[id] do).
 *   - Active page title (declared by the page via usePageTitle).
 *   - Page-specific action(s) (declared via usePageActions).
 *   - Cash balance pill (lime, mono, prominent — the persistent
 *     reminder of how much $ the user has to play with).
 *   - Avatar that opens the user menu (View profile, Settings, Admin
 *     for admins, Sign out).
 *
 * Sticky to the top of its container so it stays put while content
 * scrolls. Layout responds to viewport: taller on mobile (room for
 * status-bar inset), thinner on desktop.
 */
export function UniversalTopBar() {
  const { showBackButton, onBack } = useBackNavigation();
  const { title, actions } = usePageHeader();
  const { state } = useAppSession();

  // Compact above $10K so a long cash balance doesn't push the
  // avatar off-screen on narrow viewports. Below $10K the full
  // form ($5,000.00) renders, so small balances stay precise.
  const balance =
    state.kind === 'ready'
      ? formatDollars(state.portfolio.cashBalanceCents, { compact: true })
      : null;
  const netWorth =
    state.kind === 'ready' ? formatDollars(state.portfolio.netWorthCents, { compact: true }) : null;
  const netWorthCentsKey = state.kind === 'ready' ? state.portfolio.netWorthCents : null;
  // Re-mount the net-worth value on every change so the lime tick
  // animation runs — same trick as the stock detail price flash, just
  // tied to portfolio updates instead of live socket ticks. Only
  // fires after the first render (no flash on initial mount).
  const [netWorthTickKey, setNetWorthTickKey] = useState(0);
  const previousNetWorthRef = useRef<string | null>(null);
  useEffect(() => {
    if (netWorthCentsKey === null) return;
    if (previousNetWorthRef.current !== null && previousNetWorthRef.current !== netWorthCentsKey) {
      setNetWorthTickKey((k) => k + 1);
    }
    previousNetWorthRef.current = netWorthCentsKey;
  }, [netWorthCentsKey]);

  return (
    <header
      // h-16 (64px) matches the sidebar header cell's height so the
      // bottom borders line up across the two columns. Same value
      // on both viewports — the top bar isn't taller on mobile.
      className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-brand-midnight/95 px-3 backdrop-blur md:gap-3 md:px-6"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      {showBackButton ? (
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
        >
          <ArrowLeft size={18} />
        </button>
      ) : null}

      <h1 className="min-w-0 flex-1 truncate font-display text-base text-brand-textPrimary md:text-lg">
        {title}
      </h1>

      {actions ? <div className="hidden items-center gap-2 md:flex">{actions}</div> : null}

      {balance ? (
        <div className="flex items-center gap-2">
          {/* Net worth pill — cash + holdings combined. Hidden on
              the smallest viewports so the cash pill stays prominent;
              shows from sm: up. Animated lime flash whenever the
              value changes (e.g. after a trade or a live price tick
              moves a holding's market value). */}
          {netWorth ? (
            <div className="hidden items-center gap-2 rounded-full border border-border bg-brand-surface px-3 py-1.5 sm:flex">
              <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                Net worth
              </span>
              <motion.span
                key={netWorthTickKey}
                initial={netWorthTickKey === 0 ? false : { color: '#FFFFFF' }}
                animate={{ color: '#F2F4FF' }}
                transition={{ duration: DURATIONS.slow, ease: EASES.standard }}
                className="font-mono text-sm font-bold"
              >
                {netWorth}
              </motion.span>
            </div>
          ) : null}
          <div className="flex items-center gap-2 rounded-full border border-brand-lime/30 bg-brand-surface px-3 py-1.5">
            <span className="hidden font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary sm:inline">
              Cash
            </span>
            <span className="font-mono text-sm font-bold text-brand-lime">{balance}</span>
          </div>
        </div>
      ) : (
        <div className="h-8" aria-hidden />
      )}

      <UserMenu variant="avatar-only" align="right" position="down" />
    </header>
  );
}
