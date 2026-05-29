'use client';

import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { PrestigeShowcase } from '@/components/badges/PrestigeShowcase';
import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { SignOutWithOverlay } from '@/components/sign-out-with-overlay';
import { Button } from '@/components/ui/button';
import {
  ACCEPTED_IMAGE_MIME,
  MAX_RAW_FILE_BYTES,
  resizeFileToDataUrl,
} from '@/components/uploads/resize';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import { readableTextColor } from '@/lib/utils';
import { ApiError, type MeResponse, formatDollars } from '@stockwars/api-client';
import { Copy, ExternalLink, Loader2, Pencil, Settings as SettingsIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

export function ProfileShell() {
  const api = useAuthedApi();
  const vipPrompt = useVipPrompt();
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Inline avatar upload — clicking the circle opens a file picker.
  // Goes straight to the server (with the same dev-mode data-URL
  // fallback the storage helper does) so users don't have to navigate
  // away from /profile.
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarPending, setAvatarPending] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  async function handleAvatarFile(file: File) {
    setAvatarError(null);
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setAvatarError('Use a PNG, JPG, or WebP.');
      return;
    }
    if (file.size > MAX_RAW_FILE_BYTES) {
      setAvatarError('That file is over 12 MB — pick something smaller.');
      return;
    }
    setAvatarPending(true);
    try {
      const dataUrl = await resizeFileToDataUrl(file);
      if (!dataUrl) {
        setAvatarError("That image couldn't be decoded.");
        return;
      }
      const { url } = await api.uploadProfileImage(dataUrl);
      setMe((prev) => (prev ? { ...prev, profileImageUrl: url } : prev));
    } catch (err) {
      setAvatarError(humanUploadError(err));
    } finally {
      setAvatarPending(false);
    }
  }

  /**
   * Parse the actual error body so messages reflect what went wrong.
   * The thrown ApiError just carries `API <status>` in its message —
   * the useful detail is in `err.body.error` / `err.body.message`.
   */
  function humanUploadError(err: unknown): string {
    if (err instanceof ApiError) {
      const body = (err.body ?? null) as {
        error?: string;
        message?: string;
        reason?: string;
      } | null;
      if (err.status === 400 && body?.error === 'image_invalid') {
        return `Image rejected: ${body.reason ?? 'invalid'}.`;
      }
      if (err.status === 401) return 'Sign in to upload a picture.';
      if (err.status === 403 && body?.error === 'vip_required') {
        return 'Profile picture upload is a VIP perk. Open billing to subscribe.';
      }
      return body?.message ?? `Upload failed (${err.status}).`;
    }
    if (err && typeof err === 'object' && 'message' in err) {
      return String((err as { message: unknown }).message);
    }
    return 'Upload failed. Try again.';
  }

  useEffect(() => {
    api
      .me()
      .then((res) => setMe(res.user))
      .catch((err) => {
        const message =
          err instanceof ApiError && err.status === 401
            ? 'Sign in to see your profile.'
            : 'Could not load your profile.';
        setError(message);
        console.error(err);
      });
  }, [api]);

  if (error) return <p className="container py-12 text-brand-down">{error}</p>;
  if (!me)
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );

  // Build from runtime origin so dev links resolve to localhost:3000
  // and prod links to https://stockwars.app — same code, no env check.
  const referralUrl = `${siteOrigin()}/r/${me.referralCode}`;

  async function copyReferral() {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error(err);
    }
  }

  return (
    <main className="container py-12">
      <div className="mb-8 flex flex-wrap items-center gap-5">
        {/* Avatar — clickable for everyone. VIPs open the file
            picker directly; free users hit the VIP upgrade prompt.
            Both see the same lime pencil overlay so the feature is
            visible at a glance regardless of subscription state —
            the gate fires on use, not on visibility. */}
        <button
          type="button"
          onClick={() => {
            if (!me.isVip) {
              vipPrompt.show({ reason: 'profile_pic_upload' });
              return;
            }
            avatarInputRef.current?.click();
          }}
          disabled={avatarPending}
          className="group relative inline-flex disabled:cursor-default"
          aria-label={me.isVip ? 'Upload profile picture' : 'Profile picture upload — VIP perk'}
        >
          <div
            className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full font-display text-3xl font-bold transition-transform group-enabled:group-hover:scale-105"
            style={{
              backgroundColor: me.vipUsernameColor ?? '#C4FF00',
              color: readableTextColor(me.vipUsernameColor ?? '#C4FF00'),
            }}
            aria-hidden="true"
          >
            {me.profileImageUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={me.profileImageUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              me.username.charAt(0).toUpperCase()
            )}
          </div>
          <span className="absolute -bottom-1 -right-1 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-brand-midnight bg-brand-lime text-brand-midnight transition-transform group-hover:scale-110">
            {avatarPending ? (
              <Loader2 size={12} strokeWidth={2.5} className="animate-spin" />
            ) : (
              <Pencil size={12} strokeWidth={2.5} />
            )}
          </span>
        </button>
        <input
          ref={avatarInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_MIME}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleAvatarFile(file);
            e.target.value = '';
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
              {me.username}
            </h1>
            <EquippedBadge tier={me.effectiveBadge} size="huge" />
          </div>
          <p className="font-mono text-xs text-brand-textSecondary">
            Joined {new Date(me.createdAt).toDateString()}
          </p>
          <button
            type="button"
            onClick={() => {
              if (!me.isVip) {
                vipPrompt.show({ reason: 'profile_pic_upload' });
                return;
              }
              avatarInputRef.current?.click();
            }}
            disabled={avatarPending}
            className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider text-brand-lime hover:underline disabled:opacity-50"
          >
            <Pencil size={11} strokeWidth={2.25} />
            {me.profileImageUrl ? 'Change profile picture' : 'Upload profile picture'}
          </button>
          {avatarError ? (
            <p className="mt-1 font-mono text-[11px] text-brand-down">{avatarError}</p>
          ) : null}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Balance
          </div>
          <div className="mb-4 font-mono text-4xl font-bold text-brand-lime">
            {formatDollars(me.cashBalance)}
          </div>
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Streak
          </div>
          <div className="font-display text-2xl text-brand-textPrimary">Day {me.streakDays}</div>
        </div>
        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Your referral link
          </div>
          <div className="mb-4 break-all rounded-xl border border-border bg-brand-surfaceElev p-3 font-mono text-xs text-brand-textPrimary">
            {referralUrl}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={copyReferral} variant="outline" size="sm">
              <Copy className="mr-1 h-3.5 w-3.5" />
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Link
              href={`/u/${me.username}`}
              className="inline-flex items-center gap-1 font-mono text-xs text-brand-textSecondary hover:text-brand-textPrimary"
            >
              <ExternalLink className="h-3 w-3" />
              View public profile
            </Link>
          </div>
          <div className="mt-4 flex items-center justify-between font-mono text-xs text-brand-textSecondary">
            <span>{me.referralCount} referrals</span>
            <Link href="/refer" className="hover:text-brand-lime">
              Manage referrals →
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-8">
        <PrestigeShowcase />
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link href="/settings">
          <Button variant="outline">
            <SettingsIcon className="mr-1 h-4 w-4" />
            Settings
          </Button>
        </Link>
        <SignOutWithOverlay>
          <Button variant="ghost" className="text-brand-textSecondary">
            Sign out
          </Button>
        </SignOutWithOverlay>
      </div>
    </main>
  );
}
