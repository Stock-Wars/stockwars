'use client';

import { ShareButton, type ShareButtonProps } from '@/components/sharing/ShareButton';
import { useUser } from '@clerk/nextjs';

/**
 * Thin client wrapper around `ShareButton` that decides the
 * first-person / third-person framing for the `profile` share
 * context. The public profile page is a server component, so it
 * can't itself know whether the current viewer is the profile
 * owner — that check lives on the client via Clerk's `useUser`.
 *
 * Encapsulating it here keeps every profile share call site from
 * having to drop into a client boundary just to compute `isSelf`.
 */
export type ProfileShareButtonProps = {
  /** Username of the profile being viewed. */
  username: string;
  /** Signed cents — only consumed by the first-person template. */
  netWorthCents: bigint;
  /** Canonical /u/<username> URL. */
  url: string;
} & Pick<ShareButtonProps, 'size' | 'variant' | 'anchor' | 'className'>;

export function ProfileShareButton({
  username,
  netWorthCents,
  url,
  ...rest
}: ProfileShareButtonProps) {
  const { user } = useUser();
  const isSelf = user?.username === username;
  return (
    <ShareButton
      {...rest}
      message={{
        context: 'profile',
        data: { username, netWorthCents, url, isSelf },
      }}
    />
  );
}
