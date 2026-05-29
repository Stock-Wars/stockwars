'use client';

import {
  InstagramIcon,
  MailIcon,
  MessagesIcon,
  RedditIcon,
  SnapchatIcon,
  TelegramIcon,
  TikTokIcon,
  WhatsAppIcon,
  XIcon,
} from '@/components/sharing/BrandIcons';
import type { ShareTarget } from '@stockwars/api-client';
import { Check, Link2 } from 'lucide-react';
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
  items: ShareSheetItemMeta[];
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
                <span
                  className="flex h-5 w-5 items-center justify-center"
                  // Brand tint when the item provides one — gives IG / Snap /
                  // TikTok / X / etc. their recognizable color in the
                  // dropdown. Lucide icons (Copy link) inherit the neutral
                  // text color when no tint is set.
                  style={item.tint ? { color: item.tint } : { color: 'currentColor' }}
                >
                  {justCopied ? (
                    <Check className="h-4 w-4 text-brand-up" />
                  ) : (
                    <span className={item.tint ? '' : 'text-brand-textSecondary'}>{item.icon}</span>
                  )}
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
 * Default item set used by every share surface. Order is the social
 * attack surface first (where teen sharing actually happens) then
 * the text-first channels, with Copy link pinned at the top.
 *
 * For Instagram / Snapchat / TikTok we don't have a public web share
 * intent the way X / WhatsApp / Reddit do — the handlers fall back
 * to clipboard + open-the-app, matching the mobile app's pattern.
 *
 * The `mobileOnly` flag hides items that only make sense from a
 * phone (`sms:` scheme, `mailto:` is fine on desktop, native share
 * sheet is mobile-only). Desktop callers filter the list before
 * rendering.
 */
export type ShareSheetItemMeta = ShareSheetItem & {
  /** Hide on desktop browsers (no SMS app to hand off to, etc.). */
  mobileOnly?: boolean;
  /** Brand color used to tint the glyph. */
  tint?: string;
};

export function defaultShareItems(): ShareSheetItemMeta[] {
  const ICON = 'h-4 w-4';
  return [
    { target: 'copy', label: 'Copy link', icon: <Link2 className={ICON} /> },
    {
      target: 'imessage',
      label: 'iMessage',
      icon: <MessagesIcon size={16} />,
      tint: '#1FAD52',
      mobileOnly: true,
    },
    { target: 'instagram', label: 'Instagram', icon: <InstagramIcon size={16} />, tint: '#E1306C' },
    { target: 'snapchat', label: 'Snapchat', icon: <SnapchatIcon size={16} />, tint: '#F2B91A' },
    { target: 'tiktok', label: 'TikTok', icon: <TikTokIcon size={16} />, tint: '#000000' },
    { target: 'twitter', label: 'X', icon: <XIcon size={16} />, tint: '#000000' },
    { target: 'whatsapp', label: 'WhatsApp', icon: <WhatsAppIcon size={16} />, tint: '#25D366' },
    { target: 'telegram', label: 'Telegram', icon: <TelegramIcon size={16} />, tint: '#229ED9' },
    { target: 'reddit', label: 'Reddit', icon: <RedditIcon size={16} />, tint: '#FF4500' },
    { target: 'mail', label: 'Mail', icon: <MailIcon size={16} />, tint: '#1A8CFF' },
  ];
}
