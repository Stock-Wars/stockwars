'use client';

import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { StyledUsername } from '@/components/cosmetics/StyledUsername';
import { ReactionBar } from '@/components/reactions/ReactionBar';
import { ReportButton } from '@/components/reports/ReportButton';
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
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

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
  // Admin flag — gates the moderation controls on each comment row.
  // Watchers (read-only admins) DO NOT see the Delete / Punishment
  // affordances because they can't fire the underlying mutations.
  const [isAdmin, setIsAdmin] = useState(false);

  // /api/me — needed for own-comment delete gate AND to seed the
  // optimistic comment's user.id correctly. Also surfaces the admin
  // bit so per-row moderation controls render only for real admins.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        setCurrentUserId(res.user.id);
        setIsAdmin(res.user.isAdmin);
      } catch {
        if (!cancelled) {
          setCurrentUserId(null);
          setIsAdmin(false);
        }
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
      // Optimistic comment — cosmetics fall back to defaults; the
      // real comment from the server carries the full bundle and
      // replaces this row on resolve.
      user: {
        id: currentUserId,
        username: 'you',
        vipUsernameColor: null,
        vipUsernameGlow: false,
        vipBadgeIds: [],
        profileImageUrl: null,
        prestigeBadges: [],
        equippedBadge: null,
        effectiveBadge: null,
      },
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
  // Admin-initiated delete uses the same endpoint — the API already
  // allows admins to delete anyone's comment — but keeps its own
  // handler so the per-row UI can split "you can delete your own"
  // from "moderation delete" with separate confirmation copy.
  const handleAdminDelete = handleDelete;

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

  // Phase 6 follow-up: in-thread search. Filters the loaded comments
  // (top-level only — replies are searched within the thread expansion
  // separately) by body or @username. Cheap client-side filter; no
  // server roundtrip because the chat is already paged in.
  const [search, setSearch] = useState('');
  const visibleComments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q === '') return comments;
    return comments.filter(
      (c) => c.body.toLowerCase().includes(q) || c.user.username.toLowerCase().includes(q),
    );
  }, [comments, search]);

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

      {comments.length > 0 ? (
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search chat…"
          className="mb-3 w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-body text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
        />
      ) : null}

      <div className="max-h-[800px] overflow-y-auto pr-2 stockwars-scroll">
        {initialLoading ? (
          <CommentSkeletonRows />
        ) : comments.length === 0 ? (
          <p className="py-8 text-center text-sm text-brand-textSecondary">
            No chat yet. Be the first.
          </p>
        ) : visibleComments.length === 0 ? (
          <p className="py-8 text-center text-sm text-brand-textSecondary">
            No comments matching &ldquo;{search}&rdquo;.
          </p>
        ) : (
          // Roomier vertical rhythm so the reaction bar + popover have
          // breathing space between rows.
          <ul className="space-y-5">
            {visibleComments.map((c) => (
              <CommentRow
                key={c.id}
                comment={c}
                stockId={stockId}
                isOwn={c.user.id === currentUserId}
                currentUserId={currentUserId}
                viewerIsAdmin={isAdmin}
                onDelete={handleDelete}
                onAdminDelete={handleAdminDelete}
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
  viewerIsAdmin,
  onDelete,
  onAdminDelete,
  onReactionUpdated,
  onReplyAdded,
}: {
  comment: CommentDTO;
  stockId: string;
  isOwn: boolean;
  currentUserId: string | null;
  viewerIsAdmin: boolean;
  onDelete: (id: string) => void;
  onAdminDelete: (id: string) => void;
  onReactionUpdated: (next: {
    counts: ReactionCounts;
    viewerReaction: ReactionType | null;
  }) => void;
  onReplyAdded: () => void;
}) {
  const isTemp = comment.id.startsWith('temp_');
  const [showReplies, setShowReplies] = useState(false);
  const [showReplyInput, setShowReplyInput] = useState(false);
  const [punishMenuOpen, setPunishMenuOpen] = useState(false);
  const [punishKind, setPunishKind] = useState<'strike' | 'ban' | null>(null);

  return (
    <li
      className={`rounded-md border border-border bg-brand-surfaceElev p-3 ${
        isTemp ? 'opacity-60' : ''
      }`}
    >
      <div className="mb-1 flex items-center gap-2 font-mono text-xs">
        {/* Optimistic comment renders username "you" with no real id —
            don't link until the server response arrives. */}
        {isTemp ? (
          <span className="inline-flex items-center gap-1 text-brand-textPrimary">
            <StyledUsername
              username={comment.user.username}
              color={comment.user.vipUsernameColor}
              profileImageUrl={comment.user.profileImageUrl}
              glow={comment.user.vipUsernameGlow}
              mono
              className="text-brand-textPrimary"
            />
            <EquippedBadge tier={comment.user.effectiveBadge} size="small" />
          </span>
        ) : (
          <Link
            href={`/u/${encodeURIComponent(comment.user.username)}`}
            className="inline-flex items-center gap-1 text-brand-textPrimary hover:text-brand-lime"
          >
            <StyledUsername
              username={comment.user.username}
              color={comment.user.vipUsernameColor}
              profileImageUrl={comment.user.profileImageUrl}
              glow={comment.user.vipUsernameGlow}
              mono
              className="text-brand-textPrimary"
            />
            <EquippedBadge tier={comment.user.effectiveBadge} size="small" />
          </Link>
        )}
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
        {/* Phase 6: anyone signed in (and not the comment owner) can
            report. The button mounts only when there's a viewer id —
            anonymous browsers see neither. */}
        {!isOwn && !isTemp && currentUserId ? (
          <ReportButton
            variant="inline"
            targetType="COMMENT"
            targetId={comment.id}
            targetLabel={`comment by @${comment.user.username}`}
          />
        ) : null}

        {/* Admin moderation row. Two affordances:
              - Delete: same endpoint the owner uses, but distinct
                button so the admin path doesn't reuse the "delete
                your own" label. Doesn't appear on own comments
                because the own-comment delete above already covers
                that case.
              - Punish: opens a tiny menu with Issue strike + Issue
                ban. Both fire the same modals the user-detail page
                uses, prefilled with this comment's author. */}
        {viewerIsAdmin && !isTemp && !isOwn ? (
          <>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete @${comment.user.username}'s comment?`)) {
                  onAdminDelete(comment.id);
                }
              }}
              className="font-mono text-[10px] uppercase tracking-wider text-brand-down hover:text-brand-textPrimary"
            >
              delete
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setPunishMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={punishMenuOpen}
                className="font-mono text-[10px] uppercase tracking-wider text-brand-down hover:text-brand-textPrimary"
              >
                punish ▾
              </button>
              {punishMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-md border border-border bg-brand-surfaceElev shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPunishMenuOpen(false);
                      setPunishKind('strike');
                    }}
                    className="block w-full px-3 py-2 text-left font-mono text-[11px] uppercase tracking-wider text-brand-textPrimary hover:bg-brand-surface"
                  >
                    Issue strike
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPunishMenuOpen(false);
                      setPunishKind('ban');
                    }}
                    className="block w-full px-3 py-2 text-left font-mono text-[11px] uppercase tracking-wider text-brand-down hover:bg-brand-surface"
                  >
                    Issue ban
                  </button>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
      {punishKind ? (
        <CommentPunishModal
          kind={punishKind}
          comment={comment}
          onClose={() => setPunishKind(null)}
        />
      ) : null}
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
                <Link
                  href={`/u/${encodeURIComponent(r.user.username)}`}
                  className="inline-flex items-center gap-1 text-brand-textPrimary hover:text-brand-lime"
                >
                  <StyledUsername
                    username={r.user.username}
                    color={r.user.vipUsernameColor}
                    glow={r.user.vipUsernameGlow}
                    profileImageUrl={r.user.profileImageUrl}
                    mono
                    className="text-brand-textPrimary"
                  />
                  <EquippedBadge tier={r.user.effectiveBadge} size="small" />
                </Link>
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
                {/* Phase 6: report on a reply mirrors the parent comment
                    case — visible to non-owners with a viewer id. */}
                {!isOwn && currentUserId ? (
                  <ReportButton
                    variant="inline"
                    targetType="COMMENT"
                    targetId={r.id}
                    targetLabel={`reply by @${r.user.username}`}
                  />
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

/**
 * In-comment-thread punishment modal. Reused for both strike + ban
 * actions — same form shape (reason + optional metadata). Avoids
 * pulling in the existing StrikeIssueModal because that one needs
 * the user-detail page's context (current active strike count
 * stamp) while this surface fires on a raw comment row.
 */
function CommentPunishModal({
  kind,
  comment,
  onClose,
}: {
  kind: 'strike' | 'ban';
  comment: CommentDTO;
  onClose: () => void;
}) {
  const api = useAuthedApi();
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setError('Reason required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (kind === 'strike') {
        await api.adminIssueStrike(comment.user.id, { reason: trimmed });
      } else {
        const n = Number(days.trim());
        const dayCount = Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : null;
        await api.adminBanUser(comment.user.id, { reason: trimmed, days: dayCount });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply punishment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 14, 26, 0.7)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      role="presentation"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-brand-surfaceElev p-5 shadow-xl">
        <h3 className="font-display text-base font-bold text-brand-textPrimary">
          {kind === 'strike' ? 'Issue strike' : 'Issue ban'} ·{' '}
          <span className="text-brand-textSecondary">@{comment.user.username}</span>
        </h3>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          Re: comment on this stock
        </p>
        <p className="mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-brand-surface p-2 font-body text-xs text-brand-textPrimary">
          {comment.body}
        </p>

        <label className="mt-4 block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Reason (≤ 500, required)
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
          />
        </label>

        {kind === 'ban' ? (
          <label className="mt-3 block">
            <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Ban duration (days, blank = permanent)
            </span>
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              placeholder="permanent"
              className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
            />
          </label>
        ) : null}

        {error ? <p className="mt-3 font-mono text-xs text-brand-down">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={busy}>
            {busy ? 'Applying…' : kind === 'strike' ? 'Issue strike' : 'Issue ban'}
          </Button>
        </div>
      </div>
    </div>
  );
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
