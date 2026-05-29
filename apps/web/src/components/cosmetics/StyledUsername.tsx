import { cn, readableTextColor } from '@/lib/utils';
import type { FC } from 'react';

/**
 * Canonical username renderer. Always emits the `@` prefix unless
 * `noPrefix` is set, with an optional avatar circle on the leading
 * edge.
 *
 * VIP cosmetics — May 2026: the color + glow render path is live
 * again on web to match the mobile experience. When `color` is set
 * the @handle paints in that hue; when `glow` is true a soft halo
 * (text-shadow at ~50% color alpha) sits behind the text so it
 * lifts off darker surfaces. Both are no-ops for non-VIP users
 * (color is null, glow is false), which keeps the default render
 * neutral.
 *
 * Avatar: every cross-user surface renders a small avatar bubble
 * before the @handle. When `profileImageUrl` is set, that image
 * fills the circle; otherwise the user's chosen username color
 * tints a fallback initial. Callers that genuinely cannot supply
 * avatar fields pass `noAvatar` to opt out.
 *
 * The post-name slot is owned by the prestige badge system. Callers
 * pair `<StyledUsername />` with `<EquippedBadge />` directly; this
 * component stays a thin formatter so it can't accidentally double-
 * render badges.
 */

export type StyledUsernameProps = {
  username: string;
  /** VIP-picked text color. When set, the @handle paints in this hue;
   *  also drives the avatar circle background when `profileImageUrl`
   *  is null. */
  color?: string | null;
  /** VIP toggle: soft halo around the @handle (text-shadow). Reads
   *  best against darker surfaces. */
  glow?: boolean;
  /** VIP-uploaded avatar URL. Overrides the color-tinted initial when set. */
  profileImageUrl?: string | null;
  /** Add monospace token (matches existing tickers + numerics). */
  mono?: boolean;
  /** Drop the `@` prefix when caller renders their own (e.g. inline list
   *  layouts that already lead with `@`). */
  noPrefix?: boolean;
  /** Skip the leading avatar circle. Only set this for surfaces where
   *  rendering an avatar would crowd the layout — the default is to
   *  always show the avatar, which is the whole point. */
  noAvatar?: boolean;
  /** Avatar size in pixels. Default 24 — comfortably visible inline
   *  next to the @handle. Bump to 32+ for hero contexts. */
  avatarSize?: number;
  className?: string;
};

export const StyledUsername: FC<StyledUsernameProps> = ({
  username,
  color,
  glow,
  profileImageUrl,
  mono,
  noPrefix,
  noAvatar,
  avatarSize = 24,
  className,
}) => {
  const text = noPrefix ? username : `@${username}`;
  const initial = username.charAt(0).toUpperCase() || '?';
  const bg = color ?? '#C4FF00';
  const fg = readableTextColor(bg);
  // VIP color tints the @handle directly. Glow is a soft text-shadow
  // at the same hue. The shadow alpha is hardcoded (~55) so the halo
  // stays subtle on bright surfaces — punching it harder reads as a
  // gaming overlay rather than a verified cosmetic.
  const handleStyle: React.CSSProperties | undefined =
    color || glow
      ? {
          ...(color ? { color } : null),
          ...(glow && color
            ? { textShadow: `0 0 8px ${color}66, 0 0 14px ${color}33` }
            : glow
              ? { textShadow: '0 0 8px rgba(196,255,0,0.4), 0 0 14px rgba(196,255,0,0.2)' }
              : null),
        }
      : undefined;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 align-middle',
        mono && 'font-mono',
        className,
      )}
    >
      {!noAvatar ? (
        <span
          className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-bold leading-none"
          style={{
            width: avatarSize,
            height: avatarSize,
            backgroundColor: profileImageUrl ? 'transparent' : bg,
            color: fg,
            fontSize: Math.max(8, Math.round(avatarSize * 0.55)),
          }}
          aria-hidden="true"
        >
          {profileImageUrl ? (
            <img src={profileImageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            initial
          )}
        </span>
      ) : null}
      <span style={handleStyle}>{text}</span>
    </span>
  );
};
