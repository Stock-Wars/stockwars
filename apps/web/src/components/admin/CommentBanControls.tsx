'use client';

import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useState } from 'react';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_WEEK_MS = 7 * ONE_DAY_MS;
// "Forever" pins the comment ban 100 years out — finite so the
// existing `commentBannedUntil > now` check is a single codepath
// (no null-as-infinite branch needed).
const FOREVER_MS = 100 * 365 * ONE_DAY_MS;

/**
 * Phase 6 follow-up: comment-ban management. Lives on the user's
 * admin detail page now (was inline on every comment in the
 * /admin/comments feed). Three ban durations + an unban button —
 * matches the pre-existing semantics, just relocated for less noise.
 *
 * Distinct from the strike system: a comment ban only blocks
 * comments/replies/reactions; strikes are the global write-ban
 * (blocks trades + comments + everything else). Use a comment ban
 * for low-grade noise (spam, off-topic) and a strike for serious
 * violations.
 */
export function CommentBanControls({
  userId,
  username,
  commentBannedUntil,
  onChange,
}: {
  userId: string;
  username: string;
  commentBannedUntil: string | null;
  onChange: (next: string | null) => void;
}): JSX.Element {
  const api = useAuthedApi();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async (durationMs: number | null) => {
    setPending(true);
    setError(null);
    try {
      const until = durationMs === null ? null : new Date(Date.now() + durationMs).toISOString();
      const res = await api.adminBanUserCommenting(userId, { until: until ?? null });
      onChange(res.commentBannedUntil);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update comment ban.');
    } finally {
      setPending(false);
    }
  };

  const isBanned =
    commentBannedUntil !== null && new Date(commentBannedUntil).getTime() > Date.now();

  return (
    <div className="rounded-md border border-border bg-brand-surface p-3">
      <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Comment ban — @{username}
      </div>
      {isBanned && commentBannedUntil ? (
        <p className="mb-3 font-body text-sm text-brand-down">
          Currently banned until {new Date(commentBannedUntil).toLocaleString()}.
        </p>
      ) : (
        <p className="mb-3 font-body text-sm text-brand-textSecondary">
          Not currently comment-banned. (Comment bans only block chat — use a strike for trades/
          everything.)
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => apply(ONE_DAY_MS)}
          disabled={pending}
        >
          Ban 24h
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => apply(ONE_WEEK_MS)}
          disabled={pending}
        >
          Ban 7d
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => apply(FOREVER_MS)}
          disabled={pending}
        >
          Ban forever
        </Button>
        {isBanned ? (
          <Button type="button" size="sm" onClick={() => apply(null)} disabled={pending}>
            Unban
          </Button>
        ) : null}
      </div>
      {error ? <p className="mt-2 font-mono text-xs text-brand-down">{error}</p> : null}
    </div>
  );
}
