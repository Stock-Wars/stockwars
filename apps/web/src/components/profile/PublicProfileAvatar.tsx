'use client';

import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import {
  ACCEPTED_IMAGE_MIME,
  MAX_RAW_FILE_BYTES,
  resizeFileToDataUrl,
} from '@/components/uploads/resize';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, type MeResponse } from '@stockwars/api-client';
import { Loader2, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Props = {
  /** Username of the profile being viewed (from the route param). */
  username: string;
  /** Initial avatar URL — server-rendered, may be replaced after upload. */
  initialImageUrl: string | null;
  /** Background hex for the fallback initial-letter circle. */
  bgColor: string;
  /** Foreground hex for the initial letter (contrast pair of bgColor). */
  fgColor: string;
  /** First letter of the username, rendered when no image is set. */
  initial: string;
};

/**
 * Avatar circle for the public profile page. When the signed-in viewer
 * IS the user being displayed AND they're VIP, the circle becomes a
 * file-picker trigger (lime pencil overlay); otherwise it renders the
 * exact same static image the server emitted. Lives on /u/[username]
 * so users can manage their pfp directly from their public profile
 * without bouncing through /settings.
 */
export function PublicProfileAvatar({
  username,
  initialImageUrl,
  bgColor,
  fgColor,
  initial,
}: Props) {
  const api = useAuthedApi();
  const vipPrompt = useVipPrompt();
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(initialImageUrl);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (!cancelled) setMe(res.user);
      })
      // Anonymous viewers (signed out) just hit a 401; the avatar stays
      // static, no error needed.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api]);

  const isOwner = me?.username === username;
  // Owners always see the pencil affordance, regardless of VIP
  // state — the gate fires on USE, not on visibility. Non-VIP
  // owners get the upgrade prompt; VIPs get the file picker.
  const isVipOwner = isOwner && me?.isVip === true;

  async function handleFile(file: File) {
    setError(null);
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setError('Use a PNG, JPG, or WebP.');
      return;
    }
    if (file.size > MAX_RAW_FILE_BYTES) {
      setError('That file is over 12 MB — pick something smaller.');
      return;
    }
    setPending(true);
    try {
      const dataUrl = await resizeFileToDataUrl(file);
      if (!dataUrl) {
        setError("That image couldn't be decoded.");
        return;
      }
      const { url } = await api.uploadProfileImage(dataUrl);
      setImageUrl(url);
    } catch (err) {
      setError(humanError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => {
          if (!isOwner) return;
          if (!isVipOwner) {
            vipPrompt.show({ reason: 'profile_pic_upload_public' });
            return;
          }
          inputRef.current?.click();
        }}
        disabled={!isOwner || pending}
        className="group relative inline-flex disabled:cursor-default"
        aria-label={isOwner ? 'Upload profile picture' : `Avatar for @${username}`}
      >
        <div
          className="flex h-24 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-full font-display text-5xl font-bold transition-transform group-enabled:group-hover:scale-105"
          style={{ backgroundColor: bgColor, color: fgColor }}
          aria-hidden="true"
        >
          {imageUrl ? (
            <img src={imageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            initial
          )}
        </div>
        {isOwner ? (
          <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-brand-midnight bg-brand-lime text-brand-midnight transition-transform group-hover:scale-110">
            {pending ? (
              <Loader2 size={14} strokeWidth={2.5} className="animate-spin" />
            ) : (
              <Pencil size={14} strokeWidth={2.5} />
            )}
          </span>
        ) : null}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_IMAGE_MIME}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />
      {error ? <p className="font-mono text-[11px] text-brand-down">{error}</p> : null}
    </div>
  );
}

function humanError(err: unknown): string {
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
      return 'Profile picture upload is a VIP perk.';
    }
    return body?.message ?? `Upload failed (${err.status}).`;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'Upload failed. Try again.';
}
