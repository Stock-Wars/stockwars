'use client';

import { useAppSession } from '@/components/shell/AppSessionProvider';
import { SignOutWithOverlay } from '@/components/sign-out-with-overlay';
import { useUser } from '@clerk/nextjs';
import { LogOut, Settings as SettingsIcon, Shield, User as UserIcon, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export type UserMenuProps = {
  /**
   * How the trigger button renders. `inline-pill` is the desktop
   * sidebar's bottom anchor: avatar + username chip. `avatar-only`
   * is the mobile top-bar variant: just a circular avatar tap target.
   */
  variant: 'inline-pill' | 'avatar-only';
  /**
   * When true, the variant collapses to icon-only (used by the
   * collapsed desktop sidebar).
   */
  compact?: boolean;
  /**
   * Where the dropdown should anchor. Defaults to right-aligned for
   * mobile-top-bar use and bottom-anchored for sidebar use.
   */
  align?: 'right' | 'left';
  /**
   * Whether the dropdown opens upward (sidebar) or downward (top bar).
   */
  position?: 'up' | 'down';
};

function initialsFor(name: string | null | undefined): string {
  if (!name) return '?';
  const trimmed = name.trim();
  if (trimmed.length === 0) return '?';
  return trimmed.charAt(0).toUpperCase();
}

function MenuItem({
  href,
  icon,
  label,
  onClick,
  danger,
}: {
  href?: string;
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  danger?: boolean;
}) {
  const className = `flex w-full items-center gap-2 rounded-md px-3 py-2 text-left font-body text-sm ${
    danger
      ? 'text-brand-down hover:bg-brand-down/10'
      : 'text-brand-textPrimary hover:bg-brand-surface'
  }`;
  if (href) {
    return (
      <Link href={href} className={className} onClick={onClick}>
        <span className="text-brand-textSecondary">{icon}</span>
        <span>{label}</span>
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      <span className={danger ? 'text-brand-down' : 'text-brand-textSecondary'}>{icon}</span>
      <span>{label}</span>
    </button>
  );
}

/**
 * Avatar + dropdown menu shared by the desktop sidebar bottom anchor
 * and the mobile top-bar profile button. Dropdown items are stable
 * across viewports; only the trigger styling differs.
 */
export function UserMenu({
  variant,
  compact = false,
  align = 'right',
  position = 'down',
}: UserMenuProps) {
  const { state } = useAppSession();
  const { user: clerkUser } = useUser();

  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapperRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const username = state.kind === 'ready' ? state.user.username : null;
  const profileImageUrl = state.kind === 'ready' ? state.user.profileImageUrl : null;
  const isAdmin = state.kind === 'ready' && (state.user.isAdmin || state.user.isWatcher === true);
  const initials = initialsFor(username ?? clerkUser?.username ?? null);

  // Show the VIP-uploaded avatar when present; otherwise render a brand-
  // themed initial badge. We never fall through to Clerk's default
  // gradient avatar — its purple-on-white clashes with the lime/midnight
  // palette.
  const avatar = profileImageUrl ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={profileImageUrl}
      alt=""
      className="h-9 w-9 rounded-full border border-brand-lime/40 object-cover"
    />
  ) : (
    <span className="flex h-9 w-9 items-center justify-center rounded-full border border-brand-lime/40 bg-brand-surfaceElev font-display text-sm font-bold text-brand-lime">
      {initials}
    </span>
  );

  const trigger =
    variant === 'inline-pill' ? (
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open user menu"
        className={`group flex w-full items-center rounded-md px-2 py-2 text-left transition-colors hover:bg-brand-surface ${
          compact ? 'justify-center' : 'gap-3'
        }`}
      >
        {avatar}
        {!compact ? (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-body text-sm text-brand-textPrimary">
              {username ?? '…'}
            </span>
          </span>
        ) : null}
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open user menu"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-brand-surfaceElev"
      >
        {avatar}
      </button>
    );

  const dropdownPositionClass = (() => {
    const horizontal = align === 'right' ? 'right-0' : 'left-0';
    const vertical = position === 'up' ? 'bottom-full mb-2' : 'top-full mt-2';
    return `${horizontal} ${vertical}`;
  })();

  return (
    <div ref={wrapperRef} className="relative">
      {trigger}
      {open ? (
        <div
          role="menu"
          className={`absolute z-50 w-56 rounded-lg border border-border bg-brand-surfaceElev p-1 shadow-xl ${dropdownPositionClass}`}
        >
          {username ? (
            <MenuItem
              href={`/u/${username}`}
              icon={<UserIcon size={16} />}
              label="View profile"
              onClick={() => setOpen(false)}
            />
          ) : null}
          <MenuItem
            href="/settings"
            icon={<SettingsIcon size={16} />}
            label="Settings"
            onClick={() => setOpen(false)}
          />
          {isAdmin ? (
            <MenuItem
              href="/admin"
              icon={<Shield size={16} />}
              label="Admin"
              onClick={() => setOpen(false)}
            />
          ) : null}
          <div className="my-1 h-px bg-border" />
          <MenuItem
            href="/switch-account"
            icon={<UserPlus size={16} />}
            label="Switch account"
            onClick={() => setOpen(false)}
          />
          <div className="my-1 h-px bg-border" />
          <SignOutWithOverlay>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left font-body text-sm text-brand-down hover:bg-brand-down/10"
            >
              <LogOut size={16} />
              <span>Log out</span>
            </button>
          </SignOutWithOverlay>
        </div>
      ) : null}
    </div>
  );
}
