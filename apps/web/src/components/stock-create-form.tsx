'use client';

import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { useOnboarding } from '@/components/onboarding/OnboardingProvider';
import { MonthlyStockUsageBar } from '@/components/profile/MonthlyStockUsageBar';
import { StockImage, stockNameColor } from '@/components/stocks/StockImage';
import { stockNameFontClass } from '@/components/stocks/stock-name-font';
import { Button } from '@/components/ui/button';
import { ImageUploadField } from '@/components/uploads/ImageUploadField';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import { useAuth } from '@clerk/nextjs';
import {
  ApiError,
  type ClanDTO,
  type ClanRole,
  type MeResponse,
  type MonthlyStockUsage,
  formatDollars,
} from '@stockwars/api-client';
import { VIP_STOCK_FONTS, VIP_STOCK_PALETTES } from '@stockwars/config';
import { Globe2, Lock, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

const TICKER_REGEX = /^[A-Z0-9]{3,10}$/;
const TOTAL_COST_CENTS = 150_000n; // $1,500

/**
 * Phase 7 / May 2026 hardening: the launch-a-stock form now hosts
 * the same VIP customization controls that live on the post-create
 * `/edit` page. Setting an image, color palette, and display-name
 * font at create time is the natural UX — users were creating stocks
 * then realizing they had to navigate away to brand them.
 *
 * Image upload uses the pending-blob route since the stockId doesn't
 * exist yet at upload time. The returned URL is threaded into
 * `createStock` as `customImageUrl`. Non-VIP creators see the entire
 * Customize section with the controls disabled.
 */
export function StockCreateForm() {
  const vipPrompt = useVipPrompt();
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const searchParams = useSearchParams();
  // When the user finishes the create form mid-tutorial, clear the
  // tour state and let the colocated `WelcomeStockModal` on the
  // stock detail page take over (confetti + share). `complete()`
  // is a no-op when the tour isn't active, so users outside the
  // onboarding path see no behavior change.
  const onboarding = useOnboarding();
  // The tour ends the moment the user lands on /create with the
  // final step active — the spec says "say 'you can now create your
  // own stock' and the tutorial ends". We complete on mount so the
  // tooltip + spotlight clear immediately; the user is free to fill
  // out the form (or bounce) without the chrome lingering.
  useEffect(() => {
    if (onboarding.step === 'create') onboarding.complete();
  }, [onboarding.step, onboarding.complete]);
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [monthlyStocks, setMonthlyStocks] = useState<MonthlyStockUsage | null>(null);

  // Read tutorial prefill from the URL. The onboarding flow drops the
  // user on `/create?ticker=PIZZA&name=Pizza+Friday&...&welcome=1`
  // after step 4; the values seed the form (still fully editable —
  // we don't auto-submit). `welcome=1` flips on the
  // first-stock-created confetti modal once submit succeeds.
  const prefill = useMemo(
    () => ({
      ticker:
        searchParams
          ?.get('ticker')
          ?.toUpperCase()
          .replace(/[^A-Z0-9]/g, '') ?? '',
      name: searchParams?.get('name') ?? '',
      description: searchParams?.get('description') ?? '',
      welcome: searchParams?.get('welcome') === '1',
    }),
    [searchParams],
  );

  const [ticker, setTicker] = useState(() => prefill.ticker);
  const [displayName, setDisplayName] = useState(() => prefill.name);
  const [description, setDescription] = useState(() => prefill.description);

  // VIP customization state — all optional; null means "use default."
  const [paletteIdx, setPaletteIdx] = useState<number | null>(null);
  const [glyph, setGlyph] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  // Verified checkmark — VIPs default to ON. Toggling here flips the
  // tick at launch so a VIP can opt for a subtler card without having
  // to immediately re-edit on the branding page.
  const [isVerified, setIsVerified] = useState<boolean>(true);

  // VIP Clans: when the creator is in a clan, offer to scope the new
  // stock to that clan. Default off — global is the more common case.
  const [myClan, setMyClan] = useState<{ clan: ClanDTO; role: ClanRole } | null>(null);
  const [scopeToClan, setScopeToClan] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Poll /api/me once on mount so we can render the VIP gate
  // accurately. The form still works for non-VIP — they just see the
  // customization section disabled.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    void (async () => {
      try {
        const [meRes, clanRes] = await Promise.all([api.me(), api.myClan()]);
        if (cancelled) return;
        setMe(meRes.user);
        setMonthlyStocks(meRes.monthlyStocks);
        if (clanRes.clan && clanRes.role) {
          setMyClan({ clan: clanRes.clan, role: clanRes.role });
        }
      } catch {
        if (!cancelled) setMe(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn]);

  const isVip = me?.isVip ?? false;
  const tickerNormalized = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tickerOk = TICKER_REGEX.test(tickerNormalized);
  const nameOk = displayName.trim().length > 0 && displayName.length <= 50;
  const descOk = description.length <= 280;
  const ready = isLoaded && isSignedIn && tickerOk && nameOk && descOk && !busy;

  async function uploadPending(dataUrl: string): Promise<string> {
    const { url } = await api.uploadPendingStockImage(dataUrl);
    setImageUrl(url);
    return url;
  }
  async function clearPending(): Promise<void> {
    // No DELETE endpoint for orphaned pending uploads — the URL just
    // stops being referenced. Vercel Blob orphan cleanup is admin work.
    setImageUrl(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const palette = paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx] ?? null) : null;
      const res = await api.createStock({
        ticker: tickerNormalized,
        displayName: displayName.trim(),
        description: description.trim() || undefined,
        // Only ship branding fields when the user is VIP — saves the
        // server a 403 round-trip for accidental non-VIP submits.
        ...(isVip
          ? {
              customColorPrimary: palette ? palette[0] : undefined,
              customColorAccent: palette ? palette[1] : undefined,
              customGlyphId: glyph ?? undefined,
              customImageUrl: imageUrl ?? undefined,
              isVerified,
            }
          : {}),
        ...(scopeToClan && myClan ? { clanId: myClan.clan.id } : {}),
      });
      // Pass the `?welcome=1` flag through to the stock detail page
      // either when the submit came out of the prefill flow OR when
      // the user finished the in-app guided tour (`onboarding.step`
      // === 'create'). The stock page reads it to fire the
      // confetti + share modal exactly once. Mark the tour done so
      // a refresh doesn't re-banner the user.
      const fromTour = onboarding.step === 'create';
      const welcomeSuffix = prefill.welcome || fromTour ? '?welcome=1' : '';
      if (fromTour) onboarding.complete();
      router.push(`/s/${res.stock.ticker}${welcomeSuffix}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.body as { error?: string; message?: string } | null;
        setError(body?.message ?? `Could not create stock (${err.status}).`);
      } else {
        setError('Could not create stock.');
      }
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 md:grid-cols-[2fr_1fr]">
      <div className="space-y-4">
        <Field label="Stock name" hint="The meme. 1–50 chars.">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={50}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 text-lg text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. Trucker Diet"
            // biome-ignore lint/a11y/noAutofocus: dedicated /create page; first-field focus is the explicit Phase 2.6 Fix 8 spec.
            autoFocus
          />
          <div className="mt-1 text-right font-mono text-xs text-brand-textSecondary">
            {displayName.length}/50
          </div>
        </Field>

        <Field label="Ticker" hint="2–10 uppercase letters or numbers.">
          <input
            type="text"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            maxLength={10}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-base uppercase text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. TRDI"
            autoComplete="off"
            spellCheck={false}
          />
          {ticker && !tickerOk ? (
            <p className="mt-1 text-xs text-brand-down">Use 3–10 letters/numbers only.</p>
          ) : null}
        </Field>

        <Field label="Description" hint="Optional. The pitch in one line.">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={280}
            rows={3}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
            placeholder="e.g. Gummy bearrrrrrs, kitty kitty, no rolla dogs?"
          />
          <div className="mt-1 text-right font-mono text-xs text-brand-textSecondary">
            {description.length}/280
          </div>
        </Field>

        {/* VIP customization — image, color palette, display-name
            font. The whole panel is gated to active VIPs: non-VIPs
            see a single compact upgrade prompt instead of the
            preview-only knobs (which were a tease and the user
            asked us to drop). Existing customization stays on the
            stock if VIP later lapses; the edit page enforces the
            same gate when re-opening. */}
        {!isVip ? (
          <button
            type="button"
            onClick={() => vipPrompt.show({ reason: 'stock_create_customize' })}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-brand-gold/30 bg-brand-gold/5 p-4 text-left transition-colors hover:border-brand-gold/60 hover:bg-brand-gold/10"
          >
            <div className="flex items-start gap-3">
              <Lock size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-brand-gold" />
              <div>
                <div className="font-display text-sm text-brand-textPrimary">
                  Customize the tile
                </div>
                <p className="font-body text-xs text-brand-textSecondary">
                  Pick a color, font, and custom image with VIP. Free tiles render from your ticker.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-md border border-brand-lime/40 bg-brand-lime/10 px-3 py-1.5 font-display text-xs text-brand-lime">
              Upgrade to VIP
            </span>
          </button>
        ) : null}
        <div
          className={cn(
            'space-y-4 rounded-2xl border border-border bg-brand-surface p-5',
            !isVip && 'hidden',
          )}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg text-brand-textPrimary">Customize the tile</h2>
            <span className="rounded-full border border-brand-lime/40 bg-brand-lime/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
              VIP
            </span>
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm text-brand-textPrimary">Custom image</h3>
            <p className="text-xs text-brand-textSecondary">
              Replaces the auto-generated tile. Skipping uses a default tile derived from your
              ticker.
            </p>
            <ImageUploadField
              currentUrl={imageUrl}
              onUpload={uploadPending}
              onClear={clearPending}
              shape="square"
              size={88}
              emptyLabel="Upload tile"
            />
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm text-brand-textPrimary">Color palette</h3>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
              <button
                type="button"
                aria-label="Default tile (no palette)"
                aria-pressed={paletteIdx === null}
                onClick={() => setPaletteIdx(null)}
                className={cn(
                  'flex h-10 w-10 items-center justify-center rounded-lg border text-xs font-medium',
                  paletteIdx === null
                    ? 'border-brand-lime bg-brand-surfaceElev text-brand-lime'
                    : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
                )}
              >
                —
              </button>
              {VIP_STOCK_PALETTES.map(([primary, accent], idx) => {
                const selected = paletteIdx === idx;
                return (
                  <button
                    type="button"
                    key={`${primary}-${accent}`}
                    aria-label={`Palette ${primary}`}
                    aria-pressed={selected}
                    onClick={() => setPaletteIdx(idx)}
                    className={cn(
                      'h-10 w-10 overflow-hidden rounded-lg border-2 transition',
                      selected
                        ? 'border-brand-textPrimary'
                        : 'border-transparent hover:border-border',
                    )}
                    style={{
                      background: `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm text-brand-textPrimary">Display name font</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                aria-label="Default font"
                aria-pressed={glyph === null}
                onClick={() => setGlyph(null)}
                className={cn(
                  'flex h-10 items-center justify-center rounded-lg border px-2 font-display text-sm',
                  glyph === null
                    ? 'border-brand-lime bg-brand-surfaceElev text-brand-lime'
                    : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
                )}
              >
                Default
              </button>
              {VIP_STOCK_FONTS.map((id) => {
                const selected = glyph === id;
                return (
                  <button
                    type="button"
                    key={id}
                    aria-label={`${id} font`}
                    aria-pressed={selected}
                    onClick={() => setGlyph(id)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-lg border px-2 text-sm capitalize',
                      stockNameFontClass(id),
                      selected
                        ? 'border-brand-textPrimary bg-brand-surfaceElev text-brand-textPrimary'
                        : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
                    )}
                  >
                    {id}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <h3 className="font-display text-sm text-brand-textPrimary">Verified checkmark</h3>
            <p className="text-xs text-brand-textSecondary">
              The lime checkmark next to your ticker. Off if you want a subtler look — flip it back
              from the stock's edit page any time.
            </p>
            <label className="inline-flex items-center gap-3 text-sm text-brand-textPrimary">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-lime"
                checked={isVerified}
                onChange={(e) => setIsVerified(e.target.checked)}
              />
              {isVerified ? 'Show the checkmark' : 'Hide the checkmark'}
            </label>
          </div>
        </div>

        {myClan && isVip && (
          <div className="space-y-2">
            <h3 className="font-display text-sm text-brand-textPrimary">Audience</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <ScopeOption
                icon={<Globe2 size={18} />}
                label="Post to public"
                description="Visible to everyone on Stock Wars."
                selected={!scopeToClan}
                onSelect={() => setScopeToClan(false)}
              />
              <ScopeOption
                icon={<ShieldCheck size={18} />}
                label={`Post to ${myClan.clan.name}`}
                description={`Only members of @${myClan.clan.slug} will see + trade it.`}
                selected={scopeToClan}
                onSelect={() => setScopeToClan(true)}
              />
            </div>
          </div>
        )}

        <Button type="submit" size="lg" disabled={!ready} className="font-display">
          {busy ? 'Launching…' : `Launch for ${formatDollars(TOTAL_COST_CENTS)}`}
        </Button>
        {error ? <p className="text-sm text-brand-down">{error}</p> : null}
      </div>

      <aside className="space-y-4">
        {/* Live preview — mirrors what the stock card will look like
            on every discovery surface once launched. Reuses the
            <StockImage /> component so render priority matches the
            real card exactly: image → palette → default. The font
            cosmetic styles the display name, not the tile. */}
        <div className="rounded-2xl border border-border bg-brand-surface p-5">
          <div className="mb-3 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Live preview
          </div>
          <div className="flex items-start gap-3">
            <StockImage
              ticker={tickerNormalized || 'TICKR'}
              customImageUrl={imageUrl}
              customColorPrimary={
                paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx]?.[0] ?? null) : null
              }
              customColorAccent={
                paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx]?.[1] ?? null) : null
              }
              size={64}
            />
            <div className="min-w-0 flex-1">
              <div
                className={cn(
                  'break-words text-lg font-bold text-brand-textPrimary',
                  stockNameFontClass(glyph),
                )}
                style={{
                  color:
                    stockNameColor({
                      customImageUrl: imageUrl,
                      customColorPrimary:
                        paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx]?.[0] ?? null) : null,
                      customColorAccent:
                        paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx]?.[1] ?? null) : null,
                    }) ?? undefined,
                }}
              >
                {displayName.trim() || 'Stock name'}
              </div>
              <div className="flex flex-wrap items-center gap-1 break-words font-mono text-xs text-brand-textSecondary">
                <span>${tickerNormalized || 'TICKR'}</span>
                {isVip && isVerified ? (
                  <span
                    className="ml-1 inline-block h-2 w-2 rounded-full bg-brand-lime"
                    aria-hidden
                  />
                ) : null}
                <span>·</span>
                <span>@{me?.username ?? 'you'}</span>
              </div>
              {description ? (
                <p className="mt-2 line-clamp-3 text-xs text-brand-textPrimary">{description}</p>
              ) : null}
            </div>
          </div>
          <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Updates as you type
          </p>
        </div>

        {monthlyStocks ? (
          <div className="rounded-2xl border border-border bg-brand-surface p-5">
            <MonthlyStockUsageBar usage={monthlyStocks} />
            <p className="mt-3 font-mono text-[11px] text-brand-textSecondary">
              {monthlyStocks.used >= monthlyStocks.limit
                ? "You've hit the cap for this month. Resets at the start of next month."
                : `${monthlyStocks.limit - monthlyStocks.used} left this month. ${isVip ? '30/month VIP cap.' : '10/month on free — upgrade for 30.'}`}
            </p>
          </div>
        ) : null}

        <div className="rounded-2xl border border-border bg-brand-surface p-5">
          <div className="mb-3 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Cost summary
          </div>
          <CostRow label="Creation fee" cents="100000" />
          <CostRow label="Initial buy-in" cents="50000" />
          <div className="my-3 border-t border-border" />
          <CostRow label="Total" cents="150000" emphasis />
          <p className="mt-4 font-mono text-xs text-brand-textSecondary">
            The fee is burned. The buy-in becomes your first position — you can sell it back any
            time, minus 3% trading fee. 10/month free, 30/month VIP.
          </p>
          {isVip ? (
            <p className="mt-3 font-mono text-xs text-brand-lime">
              VIP: stock launches with the lime checkmark. Toggle it off later from the stock's edit
              page.
            </p>
          ) : null}
        </div>
      </aside>
    </form>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the form input is passed in as children — Biome can't see through props.
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
          {label}
        </span>
        {hint ? <span className="text-xs text-brand-textSecondary">{hint}</span> : null}
      </div>
      {children}
    </label>
  );
}

function ScopeOption({
  icon,
  label,
  description,
  selected,
  onSelect,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors',
        selected
          ? 'border-brand-lime bg-brand-lime/5'
          : 'border-border bg-brand-surface hover:border-brand-lime/40',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
          selected
            ? 'bg-brand-lime/20 text-brand-lime'
            : 'bg-brand-surfaceElev text-brand-textSecondary',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-display text-sm font-semibold text-brand-textPrimary">
          {label}
        </span>
        <span className="block text-xs text-brand-textSecondary">{description}</span>
      </span>
    </button>
  );
}

function CostRow({
  label,
  cents,
  emphasis,
}: {
  label: string;
  cents: string;
  emphasis?: boolean;
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <span
        className={emphasis ? 'font-display text-brand-textPrimary' : 'text-brand-textSecondary'}
      >
        {label}
      </span>
      <span
        className={
          emphasis
            ? 'font-mono text-lg text-brand-lime'
            : 'font-mono text-sm text-brand-textPrimary'
        }
      >
        {formatDollars(cents)}
      </span>
    </div>
  );
}
