'use client';

import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { StyledUsername } from '@/components/cosmetics/StyledUsername';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { ImageUploadField } from '@/components/uploads/ImageUploadField';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import type { MeResponse, PublicUserStocksResponse } from '@stockwars/api-client';
import { VIP_USERNAME_COLORS } from '@stockwars/config';
import { Check, CheckCircle2, ImagePlus, Lock, Pencil } from 'lucide-react';
import Link from 'next/link';
import { type FC, useEffect, useState } from 'react';

/**
 * Inline VIP customization hub on /settings. The pre-existing
 * "Open customization" tile required two navigations (settings →
 * customization) before users could find the upload UI; the user
 * couldn't tell what was VIP-gated from a glance, and stock branding
 * lived behind another two clicks (find stock → /edit).
 *
 * This component consolidates everything one click can reach:
 *   - VIP status pill (active / inactive). The pill ALSO surfaces the
 *     dev-only "grant VIP" hint when in localhost — so a user testing
 *     can see at a glance why upload is disabled.
 *   - Inline profile picture upload (no nav needed).
 *   - Your stocks list with per-stock "Edit" links straight to the
 *     branding page.
 *
 * Lives in the cosmetics dir because it's a customization affordance,
 * not a settings primitive. Settings page imports it and renders it
 * inside a settings-card.
 */

export const VipCustomizationHub: FC = () => {
  const api = useAuthedApi();
  const vipPrompt = useVipPrompt();
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [stocks, setStocks] = useState<PublicUserStocksResponse['stocks'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const meRes = await api.me();
        if (cancelled) return;
        setMe(meRes.user);
        // Pull the user's created stocks so we can render direct
        // Edit links. Failure is non-fatal — the upload UI still
        // works without the stock list.
        try {
          const stocksRes = await api.publicUserStocks(meRes.user.username);
          if (!cancelled) setStocks(stocksRes.stocks);
        } catch {
          if (!cancelled) setStocks([]);
        }
      } catch {
        if (!cancelled) setError("Couldn't load your VIP customization state.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function uploadPfp(dataUrl: string): Promise<string> {
    const { url } = await api.uploadProfileImage(dataUrl);
    setMe((prev) => (prev ? { ...prev, profileImageUrl: url } : prev));
    return url;
  }
  async function clearPfp(): Promise<void> {
    await api.clearProfileImage();
    setMe((prev) => (prev ? { ...prev, profileImageUrl: null } : prev));
  }

  // Username color mutation. Optimistically updates the local `me`
  // so the preview tile + the rest of the app re-render in lockstep
  // without waiting for the API round-trip; errors revert. (The
  // companion `vipUsernameGlow` field still exists in the DTO but is
  // no longer customizable — the glow toggle was retired from the
  // settings UI for being too visually noisy; the API field stays
  // wired so existing rendered values keep working.)
  async function patchColor(nextColor: string | null) {
    if (!me) return;
    const previous = me.vipUsernameColor;
    setMe({ ...me, vipUsernameColor: nextColor });
    try {
      await api.patchMyCosmetics({ vipUsernameColor: nextColor });
    } catch {
      setMe((prev) => (prev ? { ...prev, vipUsernameColor: previous } : prev));
    }
  }

  if (error) {
    return (
      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">VIP customization</h2>
        <p className="text-sm text-brand-down">{error}</p>
      </section>
    );
  }
  if (!me) {
    return (
      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">VIP customization</h2>
        <OrbitLoaderInline />
      </section>
    );
  }

  const isVip = me.isVip;
  const triggerPrompt = () => vipPrompt.show({ reason: 'settings_vip_customization' });

  return (
    <section className="mb-8 space-y-5 rounded-2xl border border-border bg-brand-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg text-brand-textPrimary">VIP customization</h2>
        {isVip ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-brand-up/40 bg-brand-up/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-up">
            <CheckCircle2 size={11} strokeWidth={2.5} />
            VIP active
          </span>
        ) : (
          <button
            type="button"
            onClick={triggerPrompt}
            className="inline-flex items-center gap-1 rounded-full border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-gold transition-colors hover:bg-brand-gold/15"
          >
            <Lock size={11} strokeWidth={2.5} />
            VIP only · unlock
          </button>
        )}
      </div>

      {/* Username color picker. Preview tile renders the live @handle
          so the user can scrub through colors and see the result
          instantly. Non-VIPs see the same UI but every swatch fires
          the upgrade prompt — same gating pattern as the profile
          picture tile below. */}
      <UsernameCustomization
        me={me}
        isVip={isVip}
        onColorChange={patchColor}
        onRequestUpgrade={triggerPrompt}
      />

      {/* Profile picture upload — same controls for everyone. VIPs
          get the real ImageUploadField (drag-drop, resize, server
          upload); non-VIPs get a visually-matched mock tile whose
          single click action fires the VIP prompt. Same layout,
          same affordances — the gate fires on use. */}
      <div className="space-y-2">
        <h3 className="font-display text-sm text-brand-textPrimary">Profile picture</h3>
        <p className="text-xs text-brand-textSecondary">
          Upload a square image. Shows in your avatar circle everywhere your handle appears.
        </p>
        {isVip ? (
          <ImageUploadField
            currentUrl={me.profileImageUrl}
            onUpload={uploadPfp}
            onClear={clearPfp}
            shape="circle"
            size={96}
            emptyLabel="Upload picture"
          />
        ) : (
          <ProfilePictureLockedTile
            currentUrl={me.profileImageUrl}
            onRequestUpgrade={triggerPrompt}
          />
        )}
      </div>

      {/* Your stocks — direct Edit links. VIPs jump straight to the
          /edit page; non-VIPs see the same Edit chip but it fires
          the prompt so they can see the perk exists. */}
      <div className="space-y-2">
        <h3 className="font-display text-sm text-brand-textPrimary">Your stocks</h3>
        <p className="text-xs text-brand-textSecondary">
          Click Edit on any stock to upload a custom tile, pick a color palette + display-name font,
          or toggle the verified checkmark.
        </p>
        {stocks === null ? (
          <OrbitLoaderInline />
        ) : stocks.length === 0 ? (
          <p className="rounded-xl border border-border bg-brand-midnight/40 px-3 py-2 text-xs text-brand-textSecondary">
            You haven't created any stocks yet.{' '}
            <Link href="/create" className="text-brand-lime hover:underline">
              Create one
            </Link>{' '}
            and the Edit link will show up here.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {stocks.map((s) => (
              <li
                key={s.ticker}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-brand-midnight/40 px-3 py-2"
              >
                <Link
                  href={`/s/${encodeURIComponent(s.ticker)}`}
                  className="min-w-0 flex-1 truncate font-mono text-sm text-brand-textPrimary hover:text-brand-lime"
                >
                  ${s.ticker} <span className="text-brand-textSecondary">— {s.displayName}</span>
                </Link>
                {isVip ? (
                  <Link
                    href={`/s/${encodeURIComponent(s.ticker)}/edit`}
                    className={cn(
                      'inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-brand-lime/40 bg-brand-lime/10 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-lime transition-colors hover:bg-brand-lime/20',
                    )}
                    aria-label={`Edit ${s.ticker}`}
                  >
                    <Pencil size={10} strokeWidth={2.5} />
                    Edit
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={triggerPrompt}
                    className="inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-brand-lime/40 bg-brand-lime/10 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-lime transition-colors hover:bg-brand-lime/20"
                    aria-label={`Edit ${s.ticker} — VIP perk`}
                  >
                    <Pencil size={10} strokeWidth={2.5} />
                    Edit
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

/**
 * Visual-only counterpart to ImageUploadField for non-VIPs. Renders
 * the same tile + Upload button shapes so the locked state isn't a
 * different layout — clicking any part of it fires the upgrade
 * prompt instead of opening a file picker.
 */
const ProfilePictureLockedTile: FC<{
  currentUrl: string | null;
  onRequestUpgrade: () => void;
}> = ({ currentUrl, onRequestUpgrade }) => {
  return (
    <div className="flex items-start gap-4">
      <button
        type="button"
        onClick={onRequestUpgrade}
        aria-label="Profile picture upload — VIP perk"
        className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-border bg-brand-midnight transition-colors hover:border-brand-lime/60"
      >
        {currentUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={currentUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImagePlus size={28} className="text-brand-textSecondary" />
        )}
      </button>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={onRequestUpgrade}
            variant="outline"
            className="font-display"
          >
            {currentUrl ? 'Replace' : 'Upload picture'}
          </Button>
        </div>
        <p className="text-xs text-brand-textSecondary">
          Drop a file on the tile, click it, or use the button. PNG / JPG / WebP, auto-cropped to a
          512×512 square.
        </p>
      </div>
    </div>
  );
};

/**
 * Username color picker. Large preview tile on top with the live
 * @handle, "DEFAULT" + the 20 curated `VIP_USERNAME_COLORS` swatches
 * below. VIP gating is per-swatch: each click either persists the
 * change (VIPs) or fires the upgrade prompt (non-VIPs). The
 * companion `vipUsernameGlow` field has been retired from the UI —
 * the toggle read as gimmicky and the halo competed with avatars
 * everywhere it appeared.
 */
const UsernameCustomization: FC<{
  me: MeResponse['user'];
  isVip: boolean;
  onColorChange: (next: string | null) => void;
  onRequestUpgrade: () => void;
}> = ({ me, isVip, onColorChange, onRequestUpgrade }) => {
  const activeColor = me.vipUsernameColor;

  const handleColor = (next: string | null) => {
    if (!isVip) {
      onRequestUpgrade();
      return;
    }
    onColorChange(next);
  };

  const previewHint = activeColor
    ? 'This is how your handle renders everywhere — comments, leaderboards, profile.'
    : 'Pick a color to tint your @handle across the app.';

  return (
    <div className="space-y-3 rounded-xl border border-border bg-brand-midnight/40 p-4">
      <h3 className="font-display text-sm text-brand-textPrimary">Username color</h3>

      {/* Live preview. The @handle paints in whatever color is picked
          (or the brand default when none is set). */}
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-brand-midnight px-4 py-6">
        <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-brand-textSecondary">
          Live preview
        </span>
        <div className="relative flex h-14 items-center justify-center px-4">
          <span className="relative font-display text-2xl font-bold">
            <StyledUsername username={me.username} color={activeColor} glow={false} noAvatar />
          </span>
        </div>
        <p className="max-w-sm text-center font-body text-xs text-brand-textSecondary">
          {previewHint}
        </p>
      </div>

      {/* Username color picker. DEFAULT + 20 swatches. Swatches
          render at touch-friendly sizes (40 px) so the same UI
          works on a phone-sized viewport. Active state gets a
          double-ring + check icon so it reads from across the
          screen. */}
      <div className="space-y-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brand-textSecondary">
          Username color
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleColor(null)}
            aria-label="Default color"
            aria-pressed={activeColor === null}
            className={cn(
              'inline-flex h-10 items-center justify-center rounded-full border px-4 font-mono text-[10px] uppercase tracking-wider transition-colors',
              activeColor === null
                ? 'border-brand-lime text-brand-lime'
                : 'border-border text-brand-textSecondary hover:border-brand-textPrimary hover:text-brand-textPrimary',
            )}
          >
            Default
          </button>
          {VIP_USERNAME_COLORS.map((hex) => {
            const active = activeColor === hex;
            return (
              <button
                key={hex}
                type="button"
                onClick={() => handleColor(hex)}
                aria-label={`Username color ${hex}`}
                aria-pressed={active}
                className={cn(
                  'relative inline-flex h-10 w-10 items-center justify-center rounded-full transition-transform',
                  'hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-lime focus-visible:ring-offset-2 focus-visible:ring-offset-brand-midnight',
                )}
                style={{
                  backgroundColor: hex,
                  boxShadow: active ? `0 0 0 2px #0A0E1A, 0 0 0 4px ${hex}` : undefined,
                }}
              >
                {active ? (
                  <Check
                    size={16}
                    strokeWidth={3}
                    className="text-brand-midnight drop-shadow-[0_1px_0_rgba(255,255,255,0.6)]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {!isVip ? (
        <p className="text-xs text-brand-textSecondary">
          <button
            type="button"
            onClick={onRequestUpgrade}
            className="text-brand-lime underline-offset-2 hover:underline"
          >
            Unlock VIP
          </button>{' '}
          to pick a color. Preview above always reflects what you'll get.
        </p>
      ) : null}
    </div>
  );
};
