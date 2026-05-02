'use client';

import { ReactionBar } from '@/components/reactions/ReactionBar';
import { Button } from '@/components/ui/button';
import { useStockComments, useStockLive } from '@/hooks/use-stock-live';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import {
  ApiError,
  type CommentDTO,
  type CommentDeletedEvent,
  type CommentNewEvent,
  type ReactionChangedEvent,
  type ReactionCounts,
  type ReactionType,
  formatPctOfSupply,
} from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';

const PAGE_SIZE = 50;
const COUNTER_VISIBLE_AT = 200;
const MAX_BODY_LENGTH = 240;

function emptyReactions(): ReactionCounts {
  return { SEND: 0, REKT: 0, HOLD: 0, PUMP: 0, DUMP: 0, BAG: 0 };
}

export function StockComments({ stockId }: { stockId: string }) {
  const api = useAuthedApi();
  const { isLoaded, isSignedIn } = useAuth();

  // Top-level comments only. Each row carries replyCount + viewerReaction
  // + reaction counts so we can show the bar without an extra fetch.
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // /api/me — needed for own-comment delete gate AND to seed the
  // optimistic comment's user.id correctly.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.me();
        if (!cancelled) setCurrentUserId(res.user.id);
      } catch {
        if (!cancelled) setCurrentUserId(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn]);

  // Initial fetch (top-level only).
  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      setInitialLoading(false);
      return;
    }
    let cancelled = false;
    setInitialLoading(true);
    (async () => {
      try {
        const res = await api.listComments(stockId, { limit: PAGE_SIZE });
        if (cancelled) return;
        setComments(res.comments);
        setNextCursor(res.nextCursor);
      } catch {
        if (!cancelled) setComments([]);
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, stockId, isLoaded, isSignedIn]);

  // Live socket events: new comments (only top-level go in this list),
  // deletes (drop self + cascade ids), reaction changes (patch counts).
  const onLiveEvent = useCallback(
    (event: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent) => {
      // Reaction event: patch the matching comment's counts in place.
      if ('counts' in event) {
        setComments((prev) =>
          prev.map((c) => (c.id === event.commentId ? { ...c, reactions: event.counts } : c)),
        );
        return;
      }
      // Delete event: filter out the deleted id + any cascade-deleted
      // replies. Replies live in the per-row ReplyThread component, so
      // we let that component drop them via its own subscription too.
      if ('id' in event && 'cascadeIds' in event) {
        const dead = new Set([event.id, ...event.cascadeIds]);
        setComments((prev) => prev.filter((c) => !dead.has(c.id)));
        return;
      }
      // New comment / reply. Only TOP-LEVEL comments belong in this
      // list; replies are handled by ReplyThread.
      if ('comment' in event) {
        const incoming = event.comment;
        if (incoming.parentId !== null) return;
        setComments((prev) => {
          if (prev.some((c) => c.id === incoming.id)) return prev;
          const filtered = prev.filter(
            (c) => !(c.id.startsWith('temp_') && c.user.id === incoming.user.id),
          );
          return [incoming, ...filtered];
        });
      }
    },
    [],
  );
  useStockComments(stockId, onLiveEvent);

  /**
   * Live holder-info refresh. When ANY user trades this stock,
   * their holding changed — and any of their existing comments
   * still show stale `HolderInfo` (NON-HOLDER vs HOLDER · X%).
   * Refetch the comments list when the trader has at least one
   * comment in the current page so the badge updates without a
   * page reload. Skipped when the trader has no comment here so
   * we don't refetch on every drive-by trade.
   */
  const onTradeForHolderRefresh = useCallback(
    (payload: { latestTrade: { userId: string } }) => {
      const traderId = payload.latestTrade.userId;
      // Snapshot the current comments to decide whether a refetch
      // is even worth doing — saves a fetch per drive-by trade.
      let needsRefresh = false;
      setComments((prev) => {
        if (prev.some((c) => c.user.id === traderId)) needsRefresh = true;
        return prev;
      });
      if (!needsRefresh) return;
      void (async () => {
        try {
          const res = await api.listComments(stockId, { limit: PAGE_SIZE });
          // Preserve any optimistic temp_* rows the user just posted —
          // the refetch can race ahead of the POST response.
          setComments((prev) => {
            const tempRows = prev.filter((c) => c.id.startsWith('temp_'));
            const fetchedIds = new Set(res.comments.map((c) => c.id));
            const tempsToKeep = tempRows.filter((t) => !fetchedIds.has(t.id));
            return [...tempsToKeep, ...res.comments];
          });
        } catch {
          // Silent — next refetch / poll will retry.
        }
      })();
    },
    [api, stockId],
  );
  useStockLive(stockId, onTradeForHolderRefresh);

  const trimmed = body.trim();
  const charCount = body.length;
  const counterVisible = charCount >= COUNTER_VISIBLE_AT;
  const submitDisabled =
    posting || trimmed.length === 0 || trimmed.length > MAX_BODY_LENGTH || !isSignedIn;

  const handlePost = useCallback(async () => {
    if (submitDisabled || !currentUserId) return;
    setPosting(true);
    setPostError(null);
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const optimistic: CommentDTO = {
      id: tempId,
      body: trimmed,
      createdAt: new Date().toISOString(),
      parentId: null,
      user: { id: currentUserId, username: 'you' },
      holderInfo: { isHolder: false, ownershipPercent: null },
      replyCount: 0,
      reactions: emptyReactions(),
      viewerReaction: null,
    };
    setComments((prev) => [optimistic, ...prev]);
    setBody('');
    try {
      const res = await api.postComment(stockId, trimmed);
      setComments((prev) => {
        const withoutTemp = prev.filter((c) => c.id !== tempId);
        if (withoutTemp.some((c) => c.id === res.comment.id)) return withoutTemp;
        return [res.comment, ...withoutTemp];
      });
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setPostError(friendlyCommentError(err));
    } finally {
      setPosting(false);
    }
  }, [api, currentUserId, stockId, submitDisabled, trimmed]);

  const handleDelete = useCallback(
    async (commentId: string) => {
      const snapshot = comments;
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      try {
        await api.deleteComment(stockId, commentId);
      } catch {
        setComments(snapshot);
      }
    },
    [api, comments, stockId],
  );

  const handleReactionUpdated = useCallback(
    (commentId: string, next: { counts: ReactionCounts; viewerReaction: ReactionType | null }) => {
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? { ...c, reactions: next.counts, viewerReaction: next.viewerReaction }
            : c,
        ),
      );
    },
    [],
  );

  const handleReplyCountIncrement = useCallback((commentId: string) => {
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, replyCount: c.replyCount + 1 } : c)),
    );
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.listComments(stockId, { cursor: nextCursor, limit: PAGE_SIZE });
      setComments((prev) => [...prev, ...res.comments]);
      setNextCursor(res.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  }, [api, stockId, nextCursor, loadingMore]);

  const composePlaceholder = isSignedIn ? 'Say something' : 'Sign in to chat';

  return (
    <section className="rounded-2xl border border-border bg-brand-surface p-5">
      <h2 className="mb-3 font-display text-lg text-brand-textPrimary">Chat</h2>

      <div className="mb-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-stretch">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={composePlaceholder}
            maxLength={MAX_BODY_LENGTH}
            rows={2}
            disabled={!isSignedIn || posting}
            className="flex-1 resize-none rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-body text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none disabled:opacity-60"
          />
          <Button
            type="button"
            disabled={submitDisabled}
            onClick={handlePost}
            className="w-full font-display md:h-auto md:w-24 md:self-stretch"
          >
            {posting ? 'Posting…' : 'Post'}
          </Button>
        </div>
        <div className="mt-2 flex justify-end">
          <span
            className={`font-mono text-[10px] uppercase tracking-wider ${
              counterVisible ? 'text-brand-textSecondary' : 'invisible'
            }`}
          >
            {charCount}/{MAX_BODY_LENGTH}
          </span>
        </div>
        {postError ? <p className="mt-2 text-sm text-brand-down">{postError}</p> : null}
      </div>

      <div className="max-h-[800px] overflow-y-auto pr-2 stockwars-scroll">
        {initialLoading ? (
          <CommentSkeletonRows />
        ) : comments.length === 0 ? (
          <p className="py-8 text-center text-sm text-brand-textSecondary">
            No chat yet. Be the first.
          </p>
        ) : (
          // Roomier vertical rhythm so the reaction bar + popover have
          // breathing space between rows.
          <ul className="space-y-5">
            {comments.map((c) => (
              <CommentRow
                key={c.id}
                comment={c}
                stockId={stockId}
                isOwn={c.user.id === currentUserId}
                currentUserId={currentUserId}
                onDelete={handleDelete}
                onReactionUpdated={(next) => handleReactionUpdated(c.id, next)}
                onReplyAdded={() => handleReplyCountIncrement(c.id)}
              />
            ))}
          </ul>
        )}
        {nextCursor ? (
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary disabled:opacity-50"
            >
              {loadingMore ? 'Loading more…' : 'Load more'}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function CommentRow({
  comment,
  stockId,
  isOwn,
  currentUserId,
  onDelete,
  onReactionUpdated,
  onReplyAdded,
}: {
  comment: CommentDTO;
  stockId: string;
  isOwn: boolean;
  currentUserId: string | null;
  onDelete: (id: string) => void;
  onReactionUpdated: (next: {
    counts: ReactionCounts;
    viewerReaction: ReactionType | null;
  }) => void;
  onReplyAdded: () => void;
}) {
  const isTemp = comment.id.startsWith('temp_');
  const [showReplies, setShowReplies] = useState(false);
  const [showReplyInput, setShowReplyInput] = useState(false);

  return (
    <li
      className={`rounded-md border border-border bg-brand-surfaceElev p-3 ${
        isTemp ? 'opacity-60' : ''
      }`}
    >
      <div className="mb-1 flex items-center gap-2 font-mono text-xs">
        <span className="text-brand-textPrimary">@{comment.user.username}</span>
        <HolderBadge holderInfo={comment.holderInfo} />
      </div>
      <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-body text-sm text-brand-textPrimary">
        {comment.body}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        <span>{isTemp ? 'sending…' : formatRelativeTime(comment.createdAt)}</span>
        {!isTemp ? (
          <button
            type="button"
            onClick={() => setShowReplyInput((v) => !v)}
            className="text-brand-textSecondary hover:text-brand-lime"
          >
            reply
          </button>
        ) : null}
        {comment.replyCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowReplies((v) => !v)}
            className="text-brand-textSecondary hover:text-brand-textPrimary"
          >
            {showReplies ? 'hide' : 'show'} {comment.replyCount}{' '}
            {comment.replyCount === 1 ? 'reply' : 'replies'}
          </button>
        ) : null}
        {isOwn && !isTemp ? (
          <button
            type="button"
            onClick={() => onDelete(comment.id)}
            className="text-brand-textSecondary hover:text-brand-down"
          >
            delete
          </button>
        ) : null}
      </div>
      {!isTemp ? (
        <ReactionBar
          commentId={comment.id}
          counts={comment.reactions}
          viewerReaction={comment.viewerReaction}
          onUpdated={onReactionUpdated}
        />
      ) : null}
      {showReplyInput ? (
        <ReplyComposer
          stockId={stockId}
          parentId={comment.id}
          onCancel={() => setShowReplyInput(false)}
          onPosted={() => {
            setShowReplyInput(false);
            setShowReplies(true);
            onReplyAdded();
          }}
        />
      ) : null}
      {showReplies ? (
        <ReplyThread
          stockId={stockId}
          parentId={comment.id}
          currentUserId={currentUserId}
          onDelete={onDelete}
        />
      ) : null}
    </li>
  );
}

function ReplyComposer({
  stockId,
  parentId,
  onCancel,
  onPosted,
}: {
  stockId: string;
  parentId: string;
  onCancel: () => void;
  onPosted: () => void;
}) {
  const api = useAuthedApi();
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = body.trim();
  const disabled = posting || trimmed.length === 0 || trimmed.length > MAX_BODY_LENGTH;

  const submit = async () => {
    if (disabled) return;
    setPosting(true);
    setError(null);
    try {
      await api.postComment(stockId, trimmed, { parentId });
      onPosted();
    } catch (err) {
      setError(friendlyCommentError(err));
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="mt-3 border-l-2 border-brand-lime pl-3">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write a reply"
        maxLength={MAX_BODY_LENGTH}
        rows={2}
        disabled={posting}
        className="w-full resize-none rounded-md border border-border bg-brand-surface px-3 py-2 font-body text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
        >
          cancel
        </button>
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          onClick={submit}
          className="font-display"
        >
          {posting ? 'Posting…' : 'Reply'}
        </Button>
      </div>
      {error ? <p className="mt-1 text-xs text-brand-down">{error}</p> : null}
    </div>
  );
}

const REPLIES_DEFAULT_VISIBLE = 3;

function ReplyThread({
  stockId,
  parentId,
  currentUserId,
  onDelete,
}: {
  stockId: string;
  parentId: string;
  currentUserId: string | null;
  onDelete: (id: string) => void;
}) {
  const api = useAuthedApi();
  const [replies, setReplies] = useState<CommentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.listComments(stockId, { parentId, limit: 100 });
        if (!cancelled) setReplies(res.comments.slice().reverse()); // oldest-first reads more naturally for replies
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, stockId, parentId]);

  // Live: prepend new replies under this parent, drop deleted ones,
  // patch reaction counts.
  useStockComments(stockId, (event) => {
    if ('counts' in event) {
      setReplies((prev) =>
        prev.map((r) => (r.id === event.commentId ? { ...r, reactions: event.counts } : r)),
      );
      return;
    }
    if ('cascadeIds' in event) {
      const dead = new Set([event.id, ...event.cascadeIds]);
      setReplies((prev) => prev.filter((r) => !dead.has(r.id)));
      return;
    }
    if ('comment' in event) {
      const incoming = event.comment;
      if (incoming.parentId !== parentId) return;
      setReplies((prev) => (prev.some((r) => r.id === incoming.id) ? prev : [...prev, incoming]));
    }
  });

  // Live holder-info refresh (same pattern as the parent
  // StockComments). When a trade lands for someone with a reply
  // here, refetch this thread so the HOLDER badge updates.
  useStockLive(stockId, (payload: { latestTrade: { userId: string } }) => {
    const traderId = payload.latestTrade.userId;
    let needsRefresh = false;
    setReplies((prev) => {
      if (prev.some((r) => r.user.id === traderId)) needsRefresh = true;
      return prev;
    });
    if (!needsRefresh) return;
    void (async () => {
      try {
        const res = await api.listComments(stockId, { parentId, limit: 100 });
        setReplies(res.comments.slice().reverse());
      } catch {
        // Silent — next trade or page nav will retry.
      }
    })();
  });

  if (loading) {
    // Indented + smaller skeleton matches the reply visual.
    return (
      <div className="mt-3 ml-6 border-l-2 border-border pl-3">
        <div className="h-10 animate-pulse rounded bg-brand-surface" />
      </div>
    );
  }

  if (replies.length === 0) return null;

  // Show only the most recent N by default. The rest expands inline
  // via "Show more". `showAll` flips on click and stays open until the
  // thread is collapsed by the parent.
  const visible = showAll ? replies : replies.slice(-REPLIES_DEFAULT_VISIBLE);
  const hiddenCount = replies.length - visible.length;

  return (
    <div className="mt-3 ml-6 border-l-2 border-border pl-3">
      {hiddenCount > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
        >
          Show {hiddenCount} more {hiddenCount === 1 ? 'reply' : 'replies'}
        </button>
      ) : null}
      <ul className="space-y-2">
        {visible.map((r) => {
          const isOwn = r.user.id === currentUserId;
          return (
            // Replies are visually subordinate: tighter padding, smaller
            // body text (text-xs), more muted background. The parent
            // already provides the left rail + indent.
            <li
              key={r.id}
              className="rounded-md border border-border/60 bg-brand-surface px-2.5 py-2"
            >
              <div className="mb-0.5 flex items-center gap-1.5 font-mono text-[11px]">
                <span className="text-brand-textPrimary">@{r.user.username}</span>
                <HolderBadge holderInfo={r.holderInfo} />
              </div>
              <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words font-body text-xs text-brand-textPrimary">
                {r.body}
              </p>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-[9px] uppercase tracking-wider text-brand-textSecondary">
                <span>{formatRelativeTime(r.createdAt)}</span>
                {isOwn ? (
                  <button
                    type="button"
                    onClick={() => onDelete(r.id)}
                    className="text-brand-textSecondary hover:text-brand-down"
                  >
                    delete
                  </button>
                ) : null}
              </div>
              <ReactionBar
                commentId={r.id}
                counts={r.reactions}
                viewerReaction={r.viewerReaction}
                onUpdated={(next) =>
                  setReplies((prev) =>
                    prev.map((x) =>
                      x.id === r.id
                        ? { ...x, reactions: next.counts, viewerReaction: next.viewerReaction }
                        : x,
                    ),
                  )
                }
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function HolderBadge({ holderInfo }: { holderInfo: CommentDTO['holderInfo'] }) {
  const isHolder = holderInfo.isHolder && (holderInfo.ownershipPercent ?? 0) > 0;
  if (!isHolder) {
    return (
      <span className="rounded-full bg-brand-surface px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        non-holder
      </span>
    );
  }
  const label = `holder · ${formatPctOfSupply(holderInfo.ownershipPercent ?? 0)}`;
  return (
    <span className="rounded-full bg-brand-up/20 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-up">
      {label}
    </span>
  );
}

function CommentSkeletonRows() {
  return (
    <ul className="space-y-3">
      {[0, 1, 2].map((i) => (
        <li
          key={i}
          className="h-16 animate-pulse rounded-md border border-border bg-brand-surfaceElev"
        />
      ))}
    </ul>
  );
}

function formatRelativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86_400) return `${Math.floor(diffSec / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

function friendlyCommentError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Try again.';
  const body = err.body as { error?: string; message?: string } | null;
  switch (body?.error) {
    case 'rate_limited':
      return body.message ?? 'Slow down — one comment every 5 seconds.';
    case 'profanity_rejected':
      return body.message ?? 'Try keeping it clean.';
    case 'comment_banned':
      return body.message ?? 'You are temporarily banned from posting.';
    case 'REPLY_TO_REPLY':
      return body.message ?? 'You can only reply to a top-level comment.';
    case 'PARENT_NOT_FOUND':
      return body.message ?? 'The comment you replied to no longer exists.';
    case 'PARENT_WRONG_STOCK':
      return body.message ?? 'Reply must be on the same stock as its parent.';
    case 'invalid_body':
      return 'Comment must be 1-240 characters.';
    default:
      if (err.status >= 500) return 'Something went wrong. Try again.';
      return body?.message ?? 'Could not post comment.';
  }
}
