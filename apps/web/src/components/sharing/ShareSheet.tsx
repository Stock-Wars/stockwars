'use client';

import type { ShareTarget } from '@stockwars/api-client';
import {
  Check,
  Link2,
  MessageCircle,
  MessageCircleMore,
  MessageSquare,
  Send,
  Twitter,
} from 'lucide-react';
import { useEffect, useRef } from 'react';

/**
 * Desktop share popover. Pure chooser — clicking an item fires
 * `onSelect(target)` and closes; the parent `<ShareButton />`
 * decides what to do per target (open a deep link, copy to
 * clipboard, fall back to navigator.share, etc). The previous
 * version had separate "Copy for Discord" / "Copy for TikTok"
 * entries that all just dumped to the clipboard — now there's
 * exactly ONE generic Copy link, and the per-platform entries
 * actually open the respective app.
 *
 * Mobile users skip this component entirely and get
 * `navigator.share` via the bare button.
 */
export type ShareSheetItem = {
  target: ShareTarget;
  label: string;
  icon: React.ReactNode;
};

export function ShareSheet({
  items,
  open,
  onClose,
  onSelect,
  anchor,
  copiedTarget,
}: {
  items: ShareSheetItem[];
  open: boolean;
  onClose: () => void;
  onSelect: (target: ShareTarget) => void;
  anchor: 'left' | 'right';
  /** When set, the matching row renders a "Copied" affordance — the
   *  parent owns the timer so the toast stays in sync with the
   *  actual clipboard write. */
  copiedTarget: ShareTarget | null;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!ref.current) return;
      if (e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    // Bind next tick so the click that opened us doesn't immediately
    // register as an outside-click and flap the popover shut.
    const id = window.setTimeout(() => {
      document.addEventListener('mousedown', onDocClick);
      document.addEventListener('keydown', onEsc);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      ref={ref}
      className={`absolute top-full z-50 mt-2 w-60 rounded-xl border border-border bg-brand-surfaceElev p-1 shadow-xl ${
        anchor === 'right' ? 'right-0' : 'left-0'
      }`}
      role="menu"
    >
      <ul className="flex flex-col">
        {items.map((item) => {
          const justCopied = copiedTarget === item.target;
          return (
            <li key={item.target}>
              <button
                type="button"
                role="menuitem"
                onClick={() => onSelect(item.target)}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-brand-textPrimary hover:bg-brand-surface"
              >
                <span className="flex h-5 w-5 items-center justify-center text-brand-textSecondary">
                  {justCopied ? <Check className="h-4 w-4 text-brand-up" /> : item.icon}
                </span>
                <span className="flex-1">{justCopied ? 'Copied' : item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Default item set used by every share surface. One generic Copy
 * link at the top, then platforms in popularity order. We only
 * surface targets that actually compose a share — the previously-
 * shipped "Open TikTok" / "Open Discord" entries were really just
 * "open the app to a blank surface and hope you remember to paste
 * the clipboard," which felt like dead UI. If the user wants to
 * post to one of those, Copy link is the honest path.
 *
 * Order is intentional:
 *   1. Copy link — most-clicked everywhere
 *   2. iMessage — top of the funnel for teen sharing on iOS
 *   3. X — public-square share
 *   4. WhatsApp / Telegram / Reddit — open share-intent URLs
 */
export function defaultShareItems(): ShareSheetItem[] {
  return [
    { target: 'copy', label: 'Copy link', icon: <Link2 className="h-4 w-4" /> },
    { target: 'imessage', label: 'iMessage', icon: <MessageSquare className="h-4 w-4" /> },
    { target: 'twitter', label: 'Post to X', icon: <Twitter className="h-4 w-4" /> },
    { target: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle className="h-4 w-4" /> },
    { target: 'telegram', label: 'Telegram', icon: <Send className="h-4 w-4" /> },
    { target: 'reddit', label: 'Reddit', icon: <MessageCircleMore className="h-4 w-4" /> },
  ];
}
