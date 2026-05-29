'use client';

import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { StyledUsername } from '@/components/cosmetics/StyledUsername';
import { VerifiedCheckmark } from '@/components/cosmetics/VerifiedCheckmark';
import { ReportButton } from '@/components/reports/ReportButton';
import { ShareButton } from '@/components/sharing/ShareButton';
import { StockImage, stockNameColor } from '@/components/stocks/StockImage';
import { LikeButton } from '@/components/stocks/like-button';
import { stockNameFontClass } from '@/components/stocks/stock-name-font';
import { siteOrigin } from '@/lib/site-origin';
import { cn } from '@/lib/utils';
import { type DiscoveryItem, formatDollars, formatPrice } from '@stockwars/api-client';
import { Eye, Flame } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

/**
 * Reusable discovery-shape stock card. Same visual + interaction
 * model the markets grid uses — extracted so any surface that ranks
 * stocks (clan stock list, future portfolio rail) renders identically
 * without re-implementing the price / change / cosmetics math.
 *
 * The parent owns optimistic state. When the like toggle settles, we
 * fire `onLikeChange` so the parent can patch its local list and the
 * card re-renders with the new count + viewerLiked. If the parent
 * doesn't care, omit the callback and the heart still works (the
 * server is the source of truth) — only the local optimistic refresh
 * is missed.
 *
 * `onClick` lets analytics callers fire a `stock_card_clicked` (or
 * equivalent) event without owning the navigation. The card always
 * navigates to `/s/{ticker}`.
 */
export type StockCardProps = {
  item: DiscoveryItem;
  onLikeChange?: (update: { liked: boolean; count: number }) => void;
  onClick?: () => void;
};

export function StockCard({ item, onLikeChange, onClick }: StockCardProps) {
  const router = useRouter();
  return (
    <div className="relative h-full">
      <Link href={`/s/${item.ticker}`} className="block h-full" onClick={onClick}>
        <div className="flex h-full min-h-[18rem] flex-col rounded-2xl border border-border bg-brand-surface p-5 transition-colors hover:border-brand-lime/50">
          <div className="flex items-start gap-3 pr-20">
            <StockImage
              ticker={item.ticker}
              customImageUrl={item.customImageUrl}
              customColorPrimary={item.customColorPrimary}
              customColorAccent={item.customColorAccent}
              size={56}
            />
            <div className="min-w-0 flex-1">
              <div
                className={cn(
                  'line-clamp-2 break-words text-2xl font-bold leading-tight',
                  stockNameFontClass(item.customGlyphId),
                )}
                style={{
                  color:
                    stockNameColor({
                      customImageUrl: item.customImageUrl,
                      customColorPrimary: item.customColorPrimary,
                      customColorAccent: item.customColorAccent,
                    }) ?? undefined,
                }}
              >
                {item.displayName}
              </div>
              <div className="mt-1 flex h-7 min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap font-mono text-xs text-brand-textSecondary">
                <span className="shrink-0">${item.ticker}</span>
                {item.isVerified ? <VerifiedCheckmark size={18} /> : null}
                <span className="shrink-0">·</span>
                {/* biome-ignore lint/a11y/useSemanticElements: parent is already <a>, can't nest interactive elements */}
                <span
                  role="link"
                  tabIndex={0}
                  aria-label={`View @${item.creatorUsername}'s profile`}
                  className="inline-flex min-w-0 cursor-pointer items-center gap-1 truncate rounded-sm hover:text-brand-lime focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-lime"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                    }
                  }}
                >
                  <StyledUsername
                    username={item.creatorUsername}
                    color={item.creatorVipUsernameColor}
                    glow={item.creatorVipUsernameGlow}
                    profileImageUrl={item.creatorProfileImageUrl}
                    mono
                  />
                  <EquippedBadge tier={item.creatorEffectiveBadge} size="small" />
                </span>
                {item.isTrending || item.listedAt ? (
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                    {item.isTrending ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-brand-lime/30 bg-brand-lime/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
                        <Flame size={9} strokeWidth={2.25} />
                        Trending
                      </span>
                    ) : null}
                    {item.listedAt ? (
                      <span className="inline-flex items-center rounded-full bg-brand-gold/20 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-gold">
                        Listed
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="mt-5 mb-3 flex items-end justify-between">
            <div>
              <div className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
                Price
              </div>
              <div className="font-mono text-xl text-brand-lime">
                {formatPrice(item.currentPriceCentiCents)}
              </div>
            </div>
            <ChangeBadge bps={item.change24hBps} />
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="font-mono uppercase tracking-wider text-brand-textSecondary">
                24h volume
              </div>
              <div className="font-mono text-brand-textPrimary">
                {formatDollars(item.volume24hCents, { compact: true })}
              </div>
            </div>
            <div>
              <div className="font-mono uppercase tracking-wider text-brand-textSecondary">
                Holders
              </div>
              <div className="font-mono text-brand-textPrimary">{item.holders}</div>
            </div>
          </div>
          <div className="mt-auto flex items-center justify-between border-t border-border/40 pt-3">
            <LikeButton
              stockId={item.stockId}
              liked={item.viewerLiked}
              count={item.likeCount}
              onUpdated={onLikeChange ?? (() => {})}
            />
            <div className="inline-flex items-center gap-1 font-mono text-[11px] text-brand-textSecondary">
              <Eye size={12} strokeWidth={2.25} />
              {item.viewerCount}
            </div>
          </div>
        </div>
      </Link>
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
        <ShareButton
          variant="icon"
          size="sm"
          anchor="right"
          message={{
            context: 'stock',
            data: {
              ticker: item.ticker,
              name: item.displayName,
              change24hBps: item.change24hBps,
              url: `${siteOrigin()}/s/${encodeURIComponent(item.ticker)}`,
            },
          }}
        />
        <ReportButton
          variant="icon"
          size="sm"
          targetType="STOCK"
          targetId={item.stockId}
          targetLabel={`$${item.ticker} — ${item.displayName}`}
        />
      </div>
    </div>
  );
}

function ChangeBadge({ bps }: { bps: number }) {
  if (bps === 0) {
    return (
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        no 24h move yet
      </div>
    );
  }
  const positive = bps > 0;
  const pct = Math.abs(bps) / 100;
  return (
    <div
      className={cn(
        'font-mono text-sm font-semibold',
        positive ? 'text-brand-up' : 'text-brand-down',
      )}
    >
      {positive ? '+' : '−'}
      {pct.toFixed(2)}%
    </div>
  );
}
