'use client';

import { useNotifications } from '@/components/notifications/NotificationsProvider';
import { activeNavId } from '@/components/shell/nav-items';
import { Wordmark } from '@/components/wordmark';
import { DURATIONS, EASES } from '@/lib/motion';
import { motion } from 'framer-motion';
import {
  Bell,
  Gift,
  LineChart,
  PlusCircle,
  ShieldCheck,
  ShoppingBag,
  Trophy,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const SIDEBAR_ACTIVE_ACCENT_ID = 'sidebar-active-accent';

/**
 * Header height shared by the sidebar header cell and the universal
 * top bar so the bottom borders line up across the two columns.
 * Tailwind's `h-16` is 64px — enough to contain the 36px brand mark
 * with breathing room.
 */
const HEADER_HEIGHT_CLASS = 'h-16';

function NavRow({
  href,
  icon,
  label,
  isActive,
  accent,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  isActive: boolean;
  accent?: boolean;
}) {
  const baseColor = isActive
    ? 'text-brand-lime'
    : accent
      ? 'text-brand-lime/80 hover:text-brand-lime'
      : 'text-brand-textSecondary hover:text-brand-textPrimary';
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={isActive ? 'page' : undefined}
      className={`relative flex h-10 items-center gap-3 rounded-md px-3 font-body text-sm transition-colors ${baseColor} ${
        isActive ? 'bg-brand-surface' : 'hover:bg-brand-surface'
      }`}
    >
      {isActive ? (
        <motion.span
          aria-hidden
          layoutId={SIDEBAR_ACTIVE_ACCENT_ID}
          transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
          // Auto-margin centering instead of `top-1/2 -translate-y-1/2`:
          // framer-motion's layoutId animation drives `transform` itself,
          // and a CSS `translate-y` on the same element fights it — the
          // accent ended up rendering near the top of the sidebar instead
          // of next to the active row. `inset-y-0 my-auto` centers via
          // margin auto, leaves transform free for framer.
          className="absolute left-0 inset-y-0 my-auto h-6 w-1 rounded-r-full bg-brand-lime"
        />
      ) : null}
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">{icon}</span>
      <span className="truncate">{label}</span>
    </Link>
  );
}

function NotificationsRow({ isActive }: { isActive: boolean }) {
  // Now a regular NavRow link to /notifications — the previous
  // popover variant was replaced with a real page so the experience
  // matches the rest of the navigation surface. We only override the
  // icon here so the unread badge can render on top of the bell.
  const { unreadCount } = useNotifications();
  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount);
  return (
    <NavRow
      href="/notifications"
      icon={
        <span className="relative inline-flex items-center justify-center">
          <Bell size={18} />
          {unreadCount > 0 ? (
            <span className="absolute -top-1.5 -right-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-lime px-1 font-mono text-[9px] font-bold text-brand-midnight">
              {badgeText}
            </span>
          ) : null}
        </span>
      }
      label="Notifications"
      isActive={isActive}
    />
  );
}

/**
 * Persistent left sidebar (desktop only). Width is fixed at `w-48`
 * — wide enough to fit the icon + text labels for every primary
 * destination. The Create button is pinned to the BOTTOM of the
 * icon stack via a flex-grow spacer, separating "browse" actions
 * (Markets, Portfolio, Leaderboards, Refer, Notifications) from
 * the "create" action.
 *
 * The header cell uses `HEADER_HEIGHT_CLASS` so its bottom border
 * lines up with the universal top bar's bottom border.
 */
export function Sidebar() {
  const pathname = usePathname();
  const active = activeNavId(pathname);

  return (
    <aside
      aria-label="Primary navigation"
      className="sticky top-0 z-40 hidden h-screen w-48 shrink-0 flex-col border-r border-border bg-brand-midnight md:flex"
    >
      <div
        className={`flex ${HEADER_HEIGHT_CLASS} items-center justify-center border-b border-border`}
      >
        <Link href="/markets" aria-label="Stock Wars home" className="inline-flex items-center">
          <Wordmark variant="mark" height={36} />
        </Link>
      </div>

      <nav className="flex flex-col gap-1 px-2 pt-2">
        <NavRow
          href="/markets"
          icon={<LineChart size={18} />}
          label="Markets"
          isActive={active === 'markets'}
        />
        <NavRow
          href="/portfolio"
          icon={<Wallet size={18} />}
          label="Portfolio"
          isActive={active === 'portfolio'}
        />
        <NavRow
          href="/leaderboards"
          icon={<Trophy size={18} />}
          label="Leaderboards"
          isActive={active === 'leaderboards'}
        />
        <NavRow
          href="/clans"
          icon={<ShieldCheck size={18} />}
          label="Clans"
          isActive={active === 'clans'}
        />
        <NavRow
          href="/refer"
          icon={<Gift size={18} />}
          label="Refer"
          isActive={active === 'refer'}
        />
        <NavRow
          href="/settings/billing"
          icon={<ShoppingBag size={18} />}
          label="Shop"
          isActive={active === 'shop'}
        />
        <NotificationsRow isActive={active === 'notifications'} />
      </nav>

      <div className="flex-1" />

      <nav className="flex flex-col gap-1 px-2 pb-3">
        {/* `data-tour="create"` sits on the inner wrapper, NOT the
            <nav> with `pb-3`. Putting it on the padded parent made
            the spotlight rect's bottom edge land right at the
            viewport's bottom, and the spotlight's 8 px padding
            pushed the lime ring off-screen. Wrapping the row in a
            zero-padding div keeps the highlight comfortably inside
            the sidebar's bottom inset. */}
        <div data-tour="create">
          <NavRow
            href="/create"
            icon={<PlusCircle size={18} />}
            label="Create"
            isActive={active === 'create'}
            accent
          />
        </div>
      </nav>
    </aside>
  );
}

export { HEADER_HEIGHT_CLASS };
