'use client';

import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { BackLink } from '@/components/shell/BackLink';
import { StockImage } from '@/components/stocks/StockImage';
import { stockNameFontClass } from '@/components/stocks/stock-name-font';
import { Button } from '@/components/ui/button';
import { ImageUploadField } from '@/components/uploads/ImageUploadField';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import { useUser } from '@clerk/nextjs';
import type { MeResponse, StockDTO } from '@stockwars/api-client';
import {
  VIP_STOCK_DESCRIPTION_MAX_LENGTH,
  VIP_STOCK_FONTS,
  VIP_STOCK_PALETTES,
} from '@stockwars/config';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FC, useEffect, useState } from 'react';

/**
 * Phase 7: VIP-only branding editor for an existing stock. Gates on:
 *  - viewer is signed in (Clerk)
 *  - viewer is the stock's creator
 *  - viewer is currently VIP (server-side enforced; client-side gate
 *    is just to keep the form quiet for non-VIP visitors)
 *
 * Mirrors the customization-shell pattern: load via api, draft state
 * in useState, sticky save bar, success/error feedback. Description
 * caps at 200 chars (matches the server-side validator).
 */
export function StockBrandingShell({ ticker }: { ticker: string }) {
  const api = useAuthedApi();
  const router = useRouter();
  const vipPrompt = useVipPrompt();
  const { user: clerkUser, isLoaded } = useUser();
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [stock, setStock] = useState<StockDTO | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [paletteIdx, setPaletteIdx] = useState<number | null>(null);
  const [glyph, setGlyph] = useState<string | null>(null);
  const [description, setDescription] = useState<string>('');
  // Toggleable lime-checkmark per stock. Default behavior at creation
  // time is "on for VIPs"; this lets the creator turn it off (subtler
  // look) or back on later.
  const [isVerified, setIsVerified] = useState<boolean>(true);

  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.me(), api.getStockByTicker(ticker)])
      .then(([meRes, stockRes]) => {
        if (cancelled) return;
        setMe(meRes.user);
        setStock(stockRes.stock);
        const idx = VIP_STOCK_PALETTES.findIndex(
          ([primary, accent]) =>
            primary === stockRes.stock.customColorPrimary &&
            accent === stockRes.stock.customColorAccent,
        );
        setPaletteIdx(idx >= 0 ? idx : null);
        setGlyph(stockRes.stock.customGlyphId);
        setDescription(stockRes.stock.customDescription ?? '');
        setIsVerified(stockRes.stock.isVerified);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadErr("Couldn't load this stock. Try refreshing.");
      });
    return () => {
      cancelled = true;
    };
  }, [api, ticker]);

  const onSave = async () => {
    if (!stock || !me?.isVip) return;
    setPending(true);
    setSaveErr(null);
    setSaved(false);
    try {
      const palette = paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx] ?? null) : null;
      const result = await api.patchStockBranding(stock.id, {
        customColorPrimary: palette ? palette[0] : null,
        customColorAccent: palette ? palette[1] : null,
        customGlyphId: glyph,
        customDescription: description.trim() ? description.trim() : null,
        isVerified,
      });
      setStock(result.stock);
      setSaved(true);
      // "Save and close" — after a successful save, drop the editor
      // and land back on the stock's detail page so the user sees
      // the persisted branding without an extra click.
      router.push(`/s/${result.stock.ticker}`);
    } catch {
      setSaveErr("Couldn't save. Try again in a sec.");
    } finally {
      setPending(false);
    }
  };

  if (!isLoaded) {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (!clerkUser) {
    return (
      <main className="container max-w-lg py-12">
        <Link href="/log-in" className="text-brand-lime hover:underline">
          Sign in to edit your stock.
        </Link>
      </main>
    );
  }
  if (loadErr) return <main className="container py-12 text-brand-down">{loadErr}</main>;
  if (!me || !stock) {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }

  const isCreator = stock.creatorId === me.id;
  if (!isCreator) {
    return (
      <main className="container max-w-lg space-y-4 py-12">
        <BackLink href={`/s/${ticker}`} label={`Back to $${ticker}`} />
        <h1 className="font-display text-2xl text-brand-textPrimary">Not your stock</h1>
        <p className="font-body text-sm text-brand-textSecondary">
          Only the creator can edit branding.
        </p>
      </main>
    );
  }

  const palette = paletteIdx !== null ? (VIP_STOCK_PALETTES[paletteIdx] ?? null) : null;

  async function uploadCustomImage(dataUrl: string): Promise<string> {
    if (!stock) throw new Error('stock not loaded');
    const { url } = await api.uploadStockImage(stock.id, dataUrl);
    setStock((prev) => (prev ? { ...prev, customImageUrl: url } : prev));
    return url;
  }
  async function clearCustomImage(): Promise<void> {
    if (!stock) return;
    await api.clearStockImage(stock.id);
    setStock((prev) => (prev ? { ...prev, customImageUrl: null } : prev));
  }

  return (
    <main className="container max-w-2xl space-y-8 py-12">
      <div>
        <h1 className="font-display text-3xl text-brand-textPrimary">Edit ${stock.ticker}</h1>
        <p className="mt-2 font-body text-sm text-brand-textSecondary">
          {me.isVip
            ? 'Pick a color, display-name font, and 200-char description. Saves immediately to all surfaces showing this stock.'
            : 'VIP unlocks the custom color, display-name font, and description for stocks you create.'}
        </p>
      </div>

      {!me.isVip ? (
        <button
          type="button"
          onClick={() => vipPrompt.show({ reason: 'stock_branding_edit' })}
          className="block w-full rounded-2xl border border-brand-lime/30 bg-brand-lime/5 p-5 text-left transition-colors hover:border-brand-lime hover:bg-brand-lime/10"
        >
          <div className="font-display text-lg text-brand-lime">Upgrade to VIP</div>
          <p className="mt-1 font-body text-sm text-brand-textSecondary">
            Custom branding is a VIP perk. Existing custom branding stays on your stocks if your VIP
            later lapses — but you can't edit it without an active VIP. Tap to see what's included.
          </p>
        </button>
      ) : null}

      {/* Live preview */}
      <section className="rounded-2xl border border-border bg-brand-surface p-5">
        <div className="text-xs uppercase tracking-wide text-brand-textSecondary">Preview</div>
        <div className="mt-3 flex items-center gap-4">
          <PreviewTile
            ticker={stock.ticker}
            palette={palette}
            imageUrl={stock.customImageUrl}
            size={72}
          />
          <div>
            <div className="font-mono text-lg text-brand-textPrimary">${stock.ticker}</div>
            <div
              className={cn('text-2xl font-bold', stockNameFontClass(glyph))}
              style={{
                color: stock.customImageUrl ? (palette?.[0] ?? undefined) : undefined,
              }}
            >
              {stock.displayName}
            </div>
            {description ? (
              <p className="mt-2 max-w-md text-sm text-brand-textPrimary">{description}</p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg text-brand-textPrimary">Custom image</h2>
        <p className="text-xs text-brand-textSecondary">
          Replaces the auto-generated stock tile everywhere. Removing it falls back to the two-tone
          color tile below.
        </p>
        <ImageUploadField
          currentUrl={stock.customImageUrl}
          onUpload={uploadCustomImage}
          onClear={clearCustomImage}
          disabled={!me.isVip}
          shape="square"
          size={88}
          emptyLabel="Upload tile"
        />
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg text-brand-textPrimary">Color palette</h2>
        <div className="grid grid-cols-5 gap-3 sm:grid-cols-10">
          <button
            type="button"
            aria-label="Default tile (no palette)"
            aria-pressed={paletteIdx === null}
            onClick={() => setPaletteIdx(null)}
            disabled={!me.isVip}
            className={cn(
              'flex h-12 w-12 items-center justify-center rounded-xl border text-xs font-medium',
              paletteIdx === null
                ? 'border-brand-lime bg-brand-surfaceElev text-brand-lime'
                : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
              !me.isVip && 'pointer-events-none opacity-50',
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
                disabled={!me.isVip}
                className={cn(
                  'h-12 w-12 overflow-hidden rounded-xl border-2 transition',
                  selected ? 'border-brand-textPrimary' : 'border-transparent hover:border-border',
                  !me.isVip && 'pointer-events-none opacity-50',
                )}
                style={{
                  background: `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`,
                }}
              />
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg text-brand-textPrimary">Display name font</h2>
        <p className="text-xs text-brand-textSecondary">
          Pick the typography for your stock's display name. The rest of the UI keeps its standard
          font.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            aria-label="Default font"
            aria-pressed={glyph === null}
            onClick={() => setGlyph(null)}
            disabled={!me.isVip}
            className={cn(
              'flex h-12 items-center justify-center rounded-lg border px-3 font-display text-base',
              glyph === null
                ? 'border-brand-lime bg-brand-surfaceElev text-brand-lime'
                : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
              !me.isVip && 'pointer-events-none opacity-50',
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
                disabled={!me.isVip}
                className={cn(
                  'flex h-12 items-center justify-center rounded-lg border px-3 text-base capitalize',
                  stockNameFontClass(id),
                  selected
                    ? 'border-brand-textPrimary bg-brand-surfaceElev text-brand-textPrimary'
                    : 'border-border bg-brand-surface text-brand-textSecondary hover:border-brand-textSecondary',
                  !me.isVip && 'pointer-events-none opacity-50',
                )}
              >
                {id}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg text-brand-textPrimary">Verified checkmark</h2>
        <p className="text-xs text-brand-textSecondary">
          The lime checkmark next to your ticker. Off if you want a subtler look.
        </p>
        <label className="inline-flex items-center gap-3 text-sm text-brand-textPrimary">
          <input
            type="checkbox"
            className="h-4 w-4 accent-brand-lime"
            checked={isVerified}
            onChange={(e) => setIsVerified(e.target.checked)}
            disabled={!me.isVip}
          />
          {isVerified ? 'Show the checkmark' : 'Hide the checkmark'}
        </label>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg text-brand-textPrimary">Description</h2>
        <textarea
          value={description}
          onChange={(e) =>
            setDescription(e.target.value.slice(0, VIP_STOCK_DESCRIPTION_MAX_LENGTH))
          }
          disabled={!me.isVip}
          maxLength={VIP_STOCK_DESCRIPTION_MAX_LENGTH}
          rows={3}
          placeholder="A short blurb about this stock — shown on the detail page."
          className={cn(
            'w-full resize-none rounded-xl border border-border bg-brand-surface p-3 font-body text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none',
            !me.isVip && 'pointer-events-none opacity-50',
          )}
        />
        <div className="flex justify-end text-xs text-brand-textSecondary">
          {description.length}/{VIP_STOCK_DESCRIPTION_MAX_LENGTH}
        </div>
      </section>

      {/* Inline action row at the bottom of the form. No longer a
          full-width sticky bar — the page already has the universal
          top-bar back arrow + the customization sections flow
          naturally to this footer. */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-6">
        {saveErr ? <span className="mr-auto text-xs text-brand-down">{saveErr}</span> : null}
        {saved && !saveErr ? (
          <span className="mr-auto text-xs text-brand-textSecondary">Saved.</span>
        ) : null}
        <Button onClick={onSave} disabled={!me.isVip || pending} className="font-display">
          {pending ? 'Saving…' : 'Save and close'}
        </Button>
      </div>
    </main>
  );
}

const PreviewTile: FC<{
  ticker: string;
  palette: readonly [string, string] | null;
  imageUrl: string | null;
  size: number;
}> = ({ ticker, palette, imageUrl, size }) => {
  // Image upload always wins — matches StockImage's render priority.
  // The font cosmetic doesn't affect this tile (it styles the display
  // name elsewhere), so the preview just shows the image or the
  // two-shade color tile.
  if (imageUrl) {
    return <StockImage ticker={ticker} customImageUrl={imageUrl} size={size} />;
  }
  if (!palette) {
    return <StockImage ticker={ticker} size={size} />;
  }
  return (
    <span
      role="img"
      aria-label={`${ticker} preview`}
      className="flex shrink-0 items-center justify-center rounded-xl"
      style={{ width: size, height: size, backgroundColor: palette[0] }}
    >
      <span
        className="font-mono font-semibold"
        style={{ fontSize: Math.round(size * 0.36), color: palette[1] }}
      >
        {ticker.slice(0, 2)}
      </span>
    </span>
  );
};
