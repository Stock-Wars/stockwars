'use client';

import { Button } from '@/components/ui/button';
import {
  buildImessageHref,
  buildTwitterIntentUrl,
  buildWaitlistShareMessage,
} from '@/lib/waitlist-share-messages';
import type { WaitlistStatusResponse } from '@stockwars/api-client';
import { Check, Copy, MessageCircle, Send, Share2, Twitter } from 'lucide-react';
import { useState } from 'react';

type Props = {
  result: WaitlistStatusResponse;
};

function track(event: string, props: Record<string, unknown> = {}): void {
  // PostHog isn't fully wired yet (Phase 8). Until it is, we log
  // structured calls so the events are visible in dev and trivial
  // to swap in a real `posthog.capture` later.
  if (typeof window === 'undefined') return;
  console.info('[analytics]', event, props);
}

/**
 * Post-signup card. Replaces the email form with the user's
 * position number, their personal referral link, and share entry
 * points. On refresh, the parent (waitlist-page) re-fetches via
 * /api/waitlist/status and re-mounts this with the updated
 * position so it ticks down as friends join.
 */
export function WaitlistSuccessCard({ result }: Props) {
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(result.referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      track('waitlist_share_clicked', { target: 'copy' });
    } catch {
      // Older Safari / non-secure contexts: fall back to a prompt
      // so the user can hand-copy. Better than the click silently
      // doing nothing.
      window.prompt('Copy your referral link:', result.referralUrl);
    }
  }

  async function nativeShare() {
    const text = buildWaitlistShareMessage('native', result.referralUrl);
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({ url: result.referralUrl, text });
        track('waitlist_share_clicked', { target: 'native' });
        return;
      } catch {
        // User cancelled — no action needed.
        return;
      }
    }
    // Desktop fallback: open Twitter intent. The dedicated
    // platform buttons below are the better path; this catches
    // anyone who hits the generic share button on desktop.
    window.open(buildTwitterIntentUrl(result.referralUrl), '_blank', 'noopener,noreferrer');
    track('waitlist_share_clicked', { target: 'twitter' });
  }

  function shareTwitter() {
    window.open(buildTwitterIntentUrl(result.referralUrl), '_blank', 'noopener,noreferrer');
    track('waitlist_share_clicked', { target: 'twitter' });
  }

  function shareImessage() {
    window.location.href = buildImessageHref(result.referralUrl);
    track('waitlist_share_clicked', { target: 'imessage' });
  }

  async function shareDiscord() {
    // Discord doesn't expose a share intent on web. Best we can
    // do is copy the formatted message and let the user paste.
    const text = buildWaitlistShareMessage('discord', result.referralUrl);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy this and paste into Discord:', text);
    }
    track('waitlist_share_clicked', { target: 'discord' });
  }

  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-6 sm:p-8">
      <p className="font-display text-2xl font-bold text-brand-textPrimary sm:text-3xl">
        You're in.
      </p>
      <p className="mt-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        Position
      </p>
      <p className="mt-1 font-mono text-5xl font-bold leading-none text-brand-lime sm:text-6xl">
        #{result.position.toLocaleString('en-US')}
      </p>
      <p className="mt-3 text-sm text-brand-textSecondary">
        You and {result.totalSignups.toLocaleString('en-US')} others want in.
      </p>

      <div className="mt-6 border-t border-border pt-6">
        <p className="font-display text-base font-bold text-brand-textPrimary">
          Bump up the line — share your link.
        </p>
        <p className="mt-1 text-sm text-brand-textSecondary">
          Each friend who joins moves you up 10 spots.
        </p>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex-1 truncate rounded-md border border-border bg-brand-surfaceElev px-4 py-3 font-mono text-sm text-brand-lime">
            {result.referralUrl}
          </div>
          <div className="flex gap-2">
            <Button
              onClick={copyLink}
              variant="outline"
              size="default"
              aria-label="Copy referral link"
              className="flex-1 sm:flex-initial"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Copy
                </>
              )}
            </Button>
            <Button
              onClick={nativeShare}
              size="default"
              aria-label="Share referral link"
              className="flex-1 sm:flex-initial"
            >
              <Share2 className="h-4 w-4" /> Share
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={shareTwitter}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-brand-surfaceElev px-4 py-2 font-mono text-xs text-brand-textPrimary transition-colors hover:border-brand-lime hover:text-brand-lime"
          >
            <Twitter className="h-3.5 w-3.5" /> Tweet
          </button>
          <button
            type="button"
            onClick={shareImessage}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-brand-surfaceElev px-4 py-2 font-mono text-xs text-brand-textPrimary transition-colors hover:border-brand-lime hover:text-brand-lime"
          >
            <MessageCircle className="h-3.5 w-3.5" /> iMessage
          </button>
          <button
            type="button"
            onClick={shareDiscord}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-brand-surfaceElev px-4 py-2 font-mono text-xs text-brand-textPrimary transition-colors hover:border-brand-lime hover:text-brand-lime"
          >
            <Send className="h-3.5 w-3.5" /> Discord
          </button>
        </div>
      </div>

      <p className="mt-6 font-mono text-xs text-brand-textSecondary">
        You signed up at #{(result.joinPosition + 1).toLocaleString('en-US')}.{' '}
        {result.referralCount.toLocaleString('en-US')}{' '}
        {result.referralCount === 1 ? 'friend has' : 'friends have'} joined through your link so
        far.
      </p>
    </div>
  );
}
