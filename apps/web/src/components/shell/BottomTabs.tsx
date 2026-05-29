'use client';

import { useNotifications } from '@/components/notifications/NotificationsProvider';
import { useAppSession } from '@/components/shell/AppSessionProvider';
import { activeNavId } from '@/components/shell/nav-items';
import { SignOutWithOverlay } from '@/components/sign-out-with-overlay';
import { DURATIONS, EASES } from '@/lib/motion';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Gift,
  LineChart,
  LogOut,
  MoreHorizontal,
  Plus,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Trophy,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';

const ACTIVE_INDICATOR_ID = 'bottom-tab-active-indicator';

function Tab({
  href,
  icon,
  label,
  isActive,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  isActive: boolean;
}) {
  const tone = isActive
    ? 'text-brand-lime'
    : 'text-brand-textSecondary hover:text-brand-textPrimary';
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={isActive ? 'page' : undefined}
      className={`relative flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 ${tone}`}
    >
      <span className="flex h-6 w-6 items-center justify-center">{icon}</span>
      <span className="font-mono text-[10px] uppercase tracking-wider">{label}</span>
      {isActive ? (
        <motion.span
          aria-hidden
          layoutId={ACTIVE_INDICATOR_ID}
          transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
          className="absolute bottom-0.5 h-0.5 w-8 rounded-full bg-brand-lime"
        />
      ) : null}
    </Link>
  );
}

/**
 * Mobile bottom tab bar — five slots, balanced around the center "+":
 *   Markets · Portfolio · (+) · Alerts · More
 *
 * Profile + balance live in the universal top bar instead. The
 * center "+" button navigates to /create as a full page. The
 * trailing "More" overflow opens a sheet with the secondary
 * destinations (Boards/Leaderboards, Clans, Refer, Shop, Profile,
 * Settings, Log out) so mobile users can reach every page the
 * desktop sidebar exposes.
 *
 * Visible only on `<md`; CSS-toggled so SSR + hydration agree.
 */
export function BottomTabs() {
  const pathname = usePathname();
  const active = activeNavId(pathname);

  return (
    <nav
      aria-label="Mobile primary navigation"
      className="fixed bottom-0 left-0 right-0 z-30 flex items-stretch border-t border-border bg-brand-surface/95 backdrop-blur md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <Tab
        href="/markets"
        icon={<LineChart size={22} />}
        label="Markets"
        isActive={active === 'markets'}
      />
      <Tab
        href="/portfolio"
        icon={<Wallet size={22} />}
        label="Portfolio"
        isActive={active === 'portfolio'}
      />
      <div className="flex w-[80px] items-center justify-center" data-tour="create">
        <Link
          href="/create"
          aria-label="Create stock"
          className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand-lime text-brand-midnight shadow-lg ring-4 ring-brand-midnight"
        >
          <Plus size={26} strokeWidth={2.5} />
        </Link>
      </div>
      <BellTab isActive={active === 'notifications'} />
      <MoreTab active={active} pathname={pathname} />
    </nav>
  );
}

function BellTab({ isActive }: { isActive: boolean }) {
  const { unreadCount } = useNotifications();
  const tone = isActive
    ? 'text-brand-lime'
    : 'text-brand-textSecondary hover:text-brand-textPrimary';
  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount);
  return (
    <Link
      href="/notifications"
      aria-label="Notifications"
      aria-current={isActive ? 'page' : undefined}
      className={`relative flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 ${tone}`}
    >
      <span className="relative flex h-6 w-6 items-center justify-center">
        <Bell size={22} />
        {unreadCount > 0 ? (
          <span className="absolute -top-1 -right-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-lime px-1 font-mono text-[9px] font-bold text-brand-midnight">
            {badgeText}
          </span>
        ) : null}
      </span>
      <span className="font-mono text-[10px] uppercase tracking-wider">Alerts</span>
      {isActive ? (
        <motion.span
          aria-hidden
          layoutId={ACTIVE_INDICATOR_ID}
          transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
          className="absolute bottom-0.5 h-0.5 w-8 rounded-full bg-brand-lime"
        />
      ) : null}
    </Link>
  );
}

/**
 * Pathnames that should keep the "More" tab visually active. These
 * are the destinations that live inside the overflow sheet rather
 * than in their own dedicated tab.
 */
const MORE_ACTIVE_IDS = new Set(['leaderboards', 'clans', 'refer', 'shop']);

function MoreTab({
  active,
  pathname,
}: {
  active: ReturnType<typeof activeNavId>;
  pathname: string | null;
}) {
  const [open, setOpen] = useState(false);
  const { state } = useAppSession();
  const username = state.kind === 'ready' ? state.user.username : null;
  const isAdmin = state.kind === 'ready' && (state.user.isAdmin || state.user.isWatcher === true);

  const isProfilePath = pathname?.startsWith('/u/') === true;
  const isSettingsPath =
    pathname?.startsWith('/settings') === true && pathname !== '/settings/billing';
  const isAdminPath = pathname?.startsWith('/admin') === true;
  const isMoreActive =
    (active !== null && MORE_ACTIVE_IDS.has(active)) ||
    isProfilePath ||
    isSettingsPath ||
    isAdminPath;

  // Close the sheet whenever the route changes — tapping a link
  // inside should feel like the sheet is dismissing into the
  // navigation, not lingering on top of the new page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger, not consumed inside the effect
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const tone = isMoreActive
    ? 'text-brand-lime'
    : 'text-brand-textSecondary hover:text-brand-textPrimary';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`relative flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 ${tone}`}
      >
        <span className="flex h-6 w-6 items-center justify-center">
          <MoreHorizontal size={22} />
        </span>
        <span className="font-mono text-[9px] uppercase tracking-wider">More</span>
        {isMoreActive ? (
          <motion.span
            aria-hidden
            layoutId={ACTIVE_INDICATOR_ID}
            transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
            className="absolute bottom-0.5 h-0.5 w-8 rounded-full bg-brand-lime"
          />
        ) : null}
      </button>

      <AnimatePresence>
        {open ? (
          <>
            <motion.button
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
              className="fixed inset-0 z-40 bg-brand-midnight/70 backdrop-blur-sm md:hidden"
            />
            <motion.div
              role="menu"
              aria-label="More navigation"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: DURATIONS.base, ease: EASES.standard }}
              // Drag-to-dismiss: users can flick the sheet down or pull
              // it past ~80px to close. `dragConstraints` of 0 keeps the
              // upward edge pinned so it can't be dragged into negative
              // space, while elasticity on the downward side gives the
              // gesture a natural rubber-band feel.
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 80 || info.velocity.y > 500) {
                  setOpen(false);
                }
              }}
              className="fixed bottom-0 left-0 right-0 z-50 touch-pan-y rounded-t-2xl border-t border-border bg-brand-surfaceElev p-2 shadow-2xl md:hidden"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 80px)' }}
            >
              {/* Header row: drag handle (tap to close, drag to dismiss)
                  plus an explicit X close button on the right so the
                  affordance is obvious for users who don't try the
                  gesture. */}
              <div className="relative mb-1 flex items-center justify-center pt-1">
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                  className="-mx-4 flex w-24 items-center justify-center py-2"
                >
                  <span aria-hidden className="h-1 w-10 rounded-full bg-border" />
                </button>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                  className="absolute right-1 top-0 inline-flex h-9 w-9 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
                >
                  <X size={18} />
                </button>
              </div>
              <MoreItem
                href="/leaderboards"
                icon={<Trophy size={18} />}
                label="Leaderboards"
                isActive={active === 'leaderboards'}
              />
              <MoreItem
                href="/clans"
                icon={<ShieldCheck size={18} />}
                label="Clans"
                isActive={active === 'clans'}
              />
              <MoreItem
                href="/refer"
                icon={<Gift size={18} />}
                label="Refer"
                isActive={active === 'refer'}
              />
              <MoreItem
                href="/settings/billing"
                icon={<ShoppingBag size={18} />}
                label="Shop"
                isActive={active === 'shop'}
              />
              <div className="my-1 h-px bg-border" />
              {username ? (
                <MoreItem
                  href={`/u/${username}`}
                  icon={<UserIcon size={18} />}
                  label="Profile"
                  isActive={isProfilePath}
                />
              ) : null}
              <MoreItem
                href="/settings"
                icon={<SettingsIcon size={18} />}
                label="Settings"
                isActive={isSettingsPath}
              />
              {isAdmin ? (
                <MoreItem
                  href="/admin"
                  icon={<Shield size={18} />}
                  label="Admin"
                  isActive={isAdminPath}
                />
              ) : null}
              <div className="my-1 h-px bg-border" />
              <SignOutWithOverlay>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 rounded-md px-3 py-3 text-left font-body text-sm text-brand-down hover:bg-brand-down/10"
                >
                  <LogOut size={18} />
                  <span>Log out</span>
                </button>
              </SignOutWithOverlay>
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function MoreItem({
  href,
  icon,
  label,
  isActive,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  isActive: boolean;
}) {
  const tone = isActive
    ? 'bg-brand-surface text-brand-lime'
    : 'text-brand-textPrimary hover:bg-brand-surface';
  return (
    <Link
      href={href}
      aria-current={isActive ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-md px-3 py-3 font-body text-sm ${tone}`}
    >
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center ${
          isActive ? 'text-brand-lime' : 'text-brand-textSecondary'
        }`}
      >
        {icon}
      </span>
      <span className="truncate">{label}</span>
    </Link>
  );
}
