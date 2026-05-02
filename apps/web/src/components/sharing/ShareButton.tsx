'use client';

import {
  type ShareMessageInput,
  getShareContextId,
  getShareMessage,
  getShareUrl,
} from '@/lib/share-messages';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { ShareTarget } from '@stockwars/api-client';
import { Share2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShareSheet, defaultShareItems } from './ShareSheet';

/**
 * Phase 5: one share button used everywhere. Behavior depends on
 * device:
 *
 *   - Touch device with `navigator.share` → single button opens the
 *     native iOS/Android share sheet (the path that converts best on
 *     phones — that's where 90% of teen sharing happens).
 *   - Desktop → button opens the `<ShareSheet />` popover with
 *     explicit per-target choices.
 *
 * Every fired share also logs a `share_event` to the API
 * (`/api/shares/log`) and to PostHog (when wired) so we can track
 * which contexts actually drive shares.
 *
 * Pre-formatted message text comes from `share-messages.ts`. Don't
 * fork copy here — tune it in that one file.
 */
export type ShareButtonProps = {
  message: ShareMessageInput;
  size?: 'sm' | 'md' | 'lg';
  /** Visual variant. `icon` is for tight surfaces (leaderboard rows,
   *  discovery cards), `chip` is the default (matches the action
   *  pills in the stock detail header). */
  variant?: 'icon' | 'chip';
  /** Right-aligns the popover when the trigger is near the right
   *  edge of its container. Defaults to right. */
  anchor?: 'left' | 'right';
  className?: string;
};

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

function hasNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function ShareButton({
  message,
  size = 'md',
  variant = 'chip',
  anchor = 'right',
  className,
}: ShareButtonProps) {
  const api = useAuthedApi();
  const [open, setOpen] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<ShareTarget | null>(null);
  const [useNative, setUseNative] = useState<boolean>(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  // Detect on mount — `isTouchDevice()` reads from window, so it
  // can only run client-side and we want the first paint to match
  // SSR (always render the popover-style button initially, then
  // upgrade to native if available).
  useEffect(() => {
    setUseNative(hasNativeShare() && isTouchDevice());
  }, []);

  const items = useMemo(() => defaultShareItems(), []);

  const logShare = useCallback(
    (target: ShareTarget) => {
      const contextId = getShareContextId(message);
      // Fire-and-forget — the share itself already happened from
      // the user's perspective, no need to block on the audit log.
      // Errors are swallowed because they're irrelevant to UX.
      api.logShare({ context: message.context, contextId, target }).catch(() => undefined);
    },
    [api, message],
  );

  const handleNative = useCallback(async () => {
    if (!hasNativeShare()) return;
    const text = getShareMessage(message, 'native');
    const url = getShareUrl(message);
    try {
      await navigator.share({ title: 'Stock Wars', text, url });
      logShare('native');
    } catch (_err) {
      // User cancelled — a cancelled share throws AbortError, which
      // is expected. Don't log anything.
    }
  }, [logShare, message]);

  const handleSelect = useCallback(
    async (target: ShareTarget) => {
      const text = getShareMessage(message, target);
      const url = getShareUrl(message);
      logShare(target);

      // Deep links / share intents for platforms that publish one.
      // Each opens a new tab so the user doesn't lose their Stock
      // Wars context. Mobile browsers honor the custom-scheme URL
      // and switch to the native app; desktop falls back to the
      // platform's web share endpoint.
      if (target === 'twitter') {
        window.open(
          `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
          '_blank',
          'noopener,noreferrer',
        );
        setOpen(false);
        return;
      }
      if (target === 'imessage') {
        // sms: scheme works on iOS Safari + Android. Desktop falls
        // through silently (no Messages app to open).
        window.location.href = `sms:&body=${encodeURIComponent(text)}`;
        setOpen(false);
        return;
      }
      if (target === 'whatsapp') {
        // wa.me redirects into the native app on mobile; on desktop
        // it opens WhatsApp Web with the message pre-filled.
        window.open(
          `https://wa.me/?text=${encodeURIComponent(text)}`,
          '_blank',
          'noopener,noreferrer',
        );
        setOpen(false);
        return;
      }
      if (target === 'telegram') {
        window.open(
          `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
          '_blank',
          'noopener,noreferrer',
        );
        setOpen(false);
        return;
      }
      if (target === 'reddit') {
        window.open(
          `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(text)}`,
          '_blank',
          'noopener,noreferrer',
        );
        setOpen(false);
        return;
      }
      if (target === 'snapchat') {
        window.open(
          `https://www.snapchat.com/share?url=${encodeURIComponent(url)}`,
          '_blank',
          'noopener,noreferrer',
        );
        setOpen(false);
        return;
      }

      // Discord + TikTok: no public share intent and the
      // app-deep-link variants we shipped earlier didn't actually
      // compose anything — they just opened the app to a blank
      // surface. Removed from the menu; if these targets reach
      // here (e.g. via a stale navigator.share fallback) we
      // gracefully degrade to a clipboard copy.
      if (target === 'discord' || target === 'tiktok') {
        try {
          await navigator.clipboard.writeText(text);
          setCopiedTarget(target);
          window.setTimeout(() => setCopiedTarget(null), 1400);
        } catch {
          // ignore — clipboard denied; user can use copy-link
        }
        return;
      }
      if (target === 'copy') {
        try {
          await navigator.clipboard.writeText(url);
          setCopiedTarget('copy');
          window.setTimeout(() => setCopiedTarget(null), 1400);
        } catch {
          // Clipboard denied (rare on https; common on http://localhost
          // in some browsers). The popover stays open so the user
          // can long-press the URL bar instead.
        }
        return;
      }
    },
    [logShare, message],
  );

  const sizeClasses =
    size === 'sm' ? 'h-8 px-3 text-xs' : size === 'lg' ? 'h-11 px-5 text-base' : 'h-9 px-4 text-sm';
  const baseClasses =
    variant === 'icon'
      ? 'inline-flex items-center justify-center rounded-md border border-border bg-brand-surface text-brand-textSecondary hover:text-brand-lime hover:border-brand-lime/40'
      : `inline-flex items-center gap-2 rounded-md border border-border bg-brand-surface text-brand-textPrimary hover:border-brand-lime/40 ${sizeClasses}`;
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <div ref={wrapperRef} className={`relative ${className ?? ''}`}>
      <button
        type="button"
        onClick={() => {
          if (useNative) {
            void handleNative();
            return;
          }
          setOpen((prev) => !prev);
        }}
        aria-haspopup={useNative ? undefined : 'menu'}
        aria-expanded={useNative ? undefined : open}
        className={variant === 'icon' ? `${baseClasses} h-8 w-8` : `${baseClasses}`}
      >
        <Share2 className={iconSize} />
        {variant === 'chip' ? <span>Share</span> : null}
      </button>
      {!useNative ? (
        <ShareSheet
          open={open}
          items={items}
          onSelect={handleSelect}
          onClose={() => setOpen(false)}
          anchor={anchor}
          copiedTarget={copiedTarget}
        />
      ) : null}
    </div>
  );
}
