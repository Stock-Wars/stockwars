'use client';

import { X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';

/**
 * Slim sticky banner pinned to the top of the viewport on mobile
 * browsers. Hidden via `md:hidden` on tablet/desktop because that's
 * where the value lives — a phone user one tap from the App Store
 * is the bullseye.
 *
 * Sits inside `<body>` BEFORE `{children}` so it pushes page chrome
 * down naturally (no z-stack collisions with sticky headers below).
 * Dismissal is owned by the provider so it persists across routes.
 */
export function AppPromoTopBanner({
  storeUrl,
  onDismiss,
  forceVisible = false,
}: {
  storeUrl: string;
  onDismiss: () => void;
  /** Bypass the mobile-only CSS gate (used by the `?promo=1` preview). */
  forceVisible?: boolean;
}) {
  const posthog = usePostHog();
  return (
    <div
      className={`sticky top-0 z-40 flex w-full items-center gap-2 bg-brand-lime px-3 py-2 text-brand-midnight shadow-sm ${
        forceVisible ? '' : 'md:hidden'
      }`}
    >
      <a
        href={storeUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => posthog?.capture('app_promo_clicked', { surface: 'top_banner' })}
        className="flex flex-1 items-center gap-2 text-sm font-medium"
      >
        {/* Emoji rendered via aria-hidden so SR users get the cleaner
            label text without "speaker phone" being read aloud. */}
        <span aria-hidden="true" className="text-base leading-none">
          📲
        </span>
        <span className="font-display font-semibold">Get the app</span>
        <span className="ml-auto font-mono text-xs uppercase tracking-wide underline-offset-2 hover:underline">
          Download
        </span>
      </a>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss app download banner"
        className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-brand-midnight/70 hover:bg-brand-midnight/10 hover:text-brand-midnight"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
