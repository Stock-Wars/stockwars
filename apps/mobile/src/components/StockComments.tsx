import {
  ApiError,
  type CommentDTO,
  type CommentDeletedEvent,
  type CommentNewEvent,
  type ReactionChangedEvent,
  type ReactionCounts,
  type ReactionType,
} from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { CornerDownRight, MessageCircleReply, Plus, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { useStockComments } from '../lib/socket';
import { colors, radius, spacing } from '../lib/theme';
import { REACTION_ICON, REACTION_LABEL, REACTION_ORDER } from './ReactionIcons';
import { StockWarsDots } from './StockWarsDots';
import { StyledUsername } from './StyledUsername';

type Props = {
  stockId: string;
};

type ReplyMap = Record<string, CommentDTO[]>;
type LoadingMap = Record<string, boolean>;
type ExpandedMap = Record<string, boolean>;

/**
 * Comments thread. Top-level comments stream in via the per-stock
 * socket room (`comment:new` / `comment:deleted` / `reaction:changed`),
 * and each comment supports:
 *
 *   - Six emoji reactions (SEND / REKT / HOLD / PUMP / DUMP / BAG)
 *     wired to api.setReaction. Tapping a reaction you've already
 *     picked clears it (the server treats null as "remove").
 *   - One-level replies. Tap "Reply" on a comment → the composer
 *     at the top swaps into reply mode with the parent quoted
 *     above the input. Replies post via api.postComment with
 *     `parentId`. The parent's reply thread expands on demand
 *     ("View N replies") to keep dense pages scannable.
 */
export function StockComments({ stockId }: Props) {
  const api = useApi();
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reply state: when replyingTo is non-null, the composer is
  // anchored to that comment. The replies map caches loaded reply
  // threads; expanded tracks which threads are currently visible.
  const [replyingTo, setReplyingTo] = useState<CommentDTO | null>(null);
  const [replies, setReplies] = useState<ReplyMap>({});
  const [repliesLoading, setRepliesLoading] = useState<LoadingMap>({});
  const [expanded, setExpanded] = useState<ExpandedMap>({});

  const load = useCallback(async () => {
    try {
      const res = await api.listComments(stockId, { limit: 50 });
      setComments(res.comments);
    } catch (err) {
      console.warn('[stockwars] listComments failed', err);
    } finally {
      setLoading(false);
    }
  }, [api, stockId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // Live socket: append new top-level comments, slide new replies
  // into their parent thread, patch reaction counts, drop deleted
  // comments + cascade-removed children. All same-process so the
  // chart doesn't re-render unnecessarily.
  useStockComments(stockId, (event) => {
    if (isCommentNew(event)) {
      const c = event.comment;
      if (c.parentId) {
        // New reply to an existing parent — push into the reply
        // bucket (creating it if it doesn't exist yet) and bump
        // the parent's replyCount so the "View N replies" cap
        // stays accurate. Skip if this client posted the reply
        // (we already prepended optimistically).
        setReplies((prev) => {
          const bucket = prev[c.parentId ?? ''] ?? [];
          if (bucket.some((r) => r.id === c.id)) return prev;
          return { ...prev, [c.parentId as string]: [...bucket, c] };
        });
        setComments((prev) =>
          prev.map((p) => (p.id === c.parentId ? { ...p, replyCount: p.replyCount + 1 } : p)),
        );
        return;
      }
      setComments((prev) => {
        if (prev.some((p) => p.id === c.id)) return prev;
        return [c, ...prev];
      });
    } else if (isCommentDeleted(event)) {
      setComments((prev) =>
        prev.filter((c) => c.id !== event.id && !event.cascadeIds.includes(c.id)),
      );
      setReplies((prev) => {
        const next: ReplyMap = {};
        for (const [parentId, bucket] of Object.entries(prev)) {
          if (event.id === parentId) continue; // parent deleted, whole bucket gone
          next[parentId] = bucket.filter(
            (r) => r.id !== event.id && !event.cascadeIds.includes(r.id),
          );
        }
        return next;
      });
    } else if (isReactionChanged(event)) {
      // Patch the matching comment's reaction counts in place.
      // The event doesn't carry per-viewer state — only the totals
      // — so we leave viewerReaction alone and let the next mount
      // re-read it from /api/stocks/:id/comments.
      const apply = (c: CommentDTO): CommentDTO =>
        c.id === event.commentId ? { ...c, reactions: event.counts } : c;
      setComments((prev) => prev.map(apply));
      setReplies((prev) => {
        const next: ReplyMap = {};
        for (const [k, v] of Object.entries(prev)) next[k] = v.map(apply);
        return next;
      });
    }
  });

  async function handlePost() {
    if (!body.trim() || posting) return;
    setPosting(true);
    setError(null);
    try {
      const parentId = replyingTo?.id ?? null;
      const res = await api.postComment(stockId, body.trim(), { parentId });
      if (parentId) {
        setReplies((prev) => {
          const bucket = prev[parentId] ?? [];
          if (bucket.some((r) => r.id === res.comment.id)) return prev;
          return { ...prev, [parentId]: [...bucket, res.comment] };
        });
        setExpanded((prev) => ({ ...prev, [parentId]: true }));
        setComments((prev) =>
          prev.map((p) => (p.id === parentId ? { ...p, replyCount: p.replyCount + 1 } : p)),
        );
      } else {
        setComments((prev) => {
          if (prev.some((p) => p.id === res.comment.id)) return prev;
          return [res.comment, ...prev];
        });
      }
      setBody('');
      setReplyingTo(null);
    } catch (err) {
      if (err instanceof ApiError) {
        const errBody = err.body as { message?: string; error?: string } | null;
        setError(errBody?.message ?? 'Could not post comment.');
      } else {
        setError('Could not post comment.');
      }
    } finally {
      setPosting(false);
    }
  }

  async function loadReplies(parentId: string) {
    if (replies[parentId]) {
      setExpanded((prev) => ({ ...prev, [parentId]: !prev[parentId] }));
      return;
    }
    setRepliesLoading((prev) => ({ ...prev, [parentId]: true }));
    try {
      const res = await api.listComments(stockId, { parentId, limit: 50 });
      setReplies((prev) => ({ ...prev, [parentId]: res.comments }));
      setExpanded((prev) => ({ ...prev, [parentId]: true }));
    } catch (err) {
      console.warn('[stockwars] listComments(replies) failed', err);
    } finally {
      setRepliesLoading((prev) => ({ ...prev, [parentId]: false }));
    }
  }

  async function setReaction(commentId: string, type: ReactionType) {
    // Optimistic: flip the count for the tapped reaction. The
    // server's response replaces the optimistic state when it
    // lands. Rolls back on failure.
    let prevState: CommentDTO | null = null;
    const apply = (c: CommentDTO): CommentDTO => {
      if (c.id !== commentId) return c;
      prevState = c;
      const isCurrent = c.viewerReaction === type;
      const nextViewer = isCurrent ? null : type;
      const counts: ReactionCounts = { ...c.reactions };
      if (c.viewerReaction) counts[c.viewerReaction] = Math.max(0, counts[c.viewerReaction] - 1);
      if (nextViewer) counts[nextViewer] = counts[nextViewer] + 1;
      return { ...c, viewerReaction: nextViewer, reactions: counts };
    };
    setComments((cs) => cs.map(apply));
    setReplies((prev) => {
      const next: ReplyMap = {};
      for (const [k, v] of Object.entries(prev)) next[k] = v.map(apply);
      return next;
    });
    try {
      const next = prevState && (prevState as CommentDTO).viewerReaction === type ? null : type;
      const res = await api.setReaction(commentId, next);
      // Patch with the canonical counts from the server. Viewer
      // state stays as the optimistic `next` we sent.
      const patch = (c: CommentDTO): CommentDTO =>
        c.id === commentId
          ? { ...c, reactions: res.counts, viewerReaction: res.viewerReaction }
          : c;
      setComments((cs) => cs.map(patch));
      setReplies((prev) => {
        const out: ReplyMap = {};
        for (const [k, v] of Object.entries(prev)) out[k] = v.map(patch);
        return out;
      });
    } catch (err) {
      console.warn('[stockwars] setReaction failed', err);
      // Roll back to the captured prevState.
      if (prevState) {
        const captured = prevState as CommentDTO;
        const rollback = (c: CommentDTO): CommentDTO => (c.id === commentId ? captured : c);
        setComments((cs) => cs.map(rollback));
        setReplies((prev) => {
          const out: ReplyMap = {};
          for (const [k, v] of Object.entries(prev)) out[k] = v.map(rollback);
          return out;
        });
      }
    }
  }

  const composerPlaceholder = replyingTo
    ? `Reply to @${replyingTo.user.username}…`
    : 'Drop a take…';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Comments</Text>
        <Text style={styles.count}>{comments.length}</Text>
      </View>

      {/* Top composer — only when NOT replying. When the user taps
          Reply on a specific comment, the input swings underneath
          that comment instead so the destination is unambiguous. */}
      {!replyingTo ? (
        <View style={styles.composer}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={composerPlaceholder}
            placeholderTextColor={colors.textSecondary}
            style={styles.composerInput}
            multiline
            maxLength={500}
          />
          <Pressable
            onPress={handlePost}
            disabled={!body.trim() || posting}
            style={({ pressed }) => [
              styles.postBtn,
              !body.trim() || posting ? styles.postBtnDisabled : null,
              pressed ? styles.postBtnPressed : null,
            ]}
          >
            {posting ? (
              <StockWarsDots size="md" tone="onLime" />
            ) : (
              <Text style={styles.postBtnText}>Post</Text>
            )}
          </Pressable>
        </View>
      ) : null}
      {error && !replyingTo ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <View style={{ marginTop: spacing.lg, alignItems: 'center' }}>
          <StockWarsDots size="md" />
        </View>
      ) : comments.length === 0 ? (
        <Text style={styles.empty}>Be the first to comment.</Text>
      ) : (
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator
        >
          {comments.map((c) => (
            <CommentRow
              key={c.id}
              comment={c}
              replies={replies[c.id]}
              repliesLoading={Boolean(repliesLoading[c.id])}
              expanded={Boolean(expanded[c.id])}
              isReplyTarget={replyingTo?.id === c.id}
              replyBody={body}
              onChangeReplyBody={setBody}
              replyPosting={posting}
              replyError={replyingTo?.id === c.id ? error : null}
              onReply={() => setReplyingTo(c)}
              onCancelReply={() => {
                setReplyingTo(null);
                setBody('');
                setError(null);
              }}
              onSubmitReply={() => void handlePost()}
              onToggleReplies={() => void loadReplies(c.id)}
              onReact={(type) => void setReaction(c.id, type)}
              onReactNested={(replyId, type) => void setReaction(replyId, type)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function CommentRow({
  comment,
  replies,
  repliesLoading,
  expanded,
  isReplyTarget,
  replyBody,
  replyPosting,
  replyError,
  onChangeReplyBody,
  onReply,
  onCancelReply,
  onSubmitReply,
  onToggleReplies,
  onReact,
  onReactNested,
}: {
  comment: CommentDTO;
  replies?: CommentDTO[];
  repliesLoading: boolean;
  expanded: boolean;
  isReplyTarget: boolean;
  replyBody: string;
  replyPosting: boolean;
  replyError: string | null;
  onChangeReplyBody: (next: string) => void;
  onReply: () => void;
  onCancelReply: () => void;
  onSubmitReply: () => void;
  onToggleReplies: () => void;
  onReact: (type: ReactionType) => void;
  onReactNested: (replyId: string, type: ReactionType) => void;
}) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <Pressable
          onPress={() => router.push(`/u/${encodeURIComponent(comment.user.username)}`)}
          hitSlop={6}
        >
          <StyledUsername
            username={comment.user.username}
            cosmetics={comment.user}
            style={styles.rowUser}
          />
        </Pressable>
        <Text style={styles.rowTime}>{relativeTime(comment.createdAt)}</Text>
      </View>
      <Text style={styles.rowBody}>{comment.body}</Text>
      <ReactionBar
        counts={comment.reactions}
        viewerReaction={comment.viewerReaction}
        onReact={onReact}
      />
      <View style={styles.rowActions}>
        <Pressable
          onPress={isReplyTarget ? onCancelReply : onReply}
          hitSlop={6}
          style={styles.actionBtn}
        >
          <MessageCircleReply
            color={isReplyTarget ? colors.primary : colors.textSecondary}
            size={14}
            strokeWidth={2.25}
          />
          <Text style={[styles.actionBtnText, isReplyTarget ? styles.actionBtnTextActive : null]}>
            {isReplyTarget ? 'Cancel' : 'Reply'}
          </Text>
        </Pressable>
        {comment.replyCount > 0 ? (
          <Pressable onPress={onToggleReplies} hitSlop={6} style={styles.actionBtn}>
            {repliesLoading ? (
              <StockWarsDots size="md" />
            ) : (
              <Text style={styles.actionBtnLink}>
                {expanded ? 'Hide' : `View ${comment.replyCount}`} repl
                {comment.replyCount === 1 ? 'y' : 'ies'}
              </Text>
            )}
          </Pressable>
        ) : null}
      </View>
      {isReplyTarget ? (
        <View style={styles.inlineReplyBox}>
          <View style={styles.inlineReplyHeader}>
            <CornerDownRight color={colors.primary} size={12} strokeWidth={2.25} />
            <Text style={styles.inlineReplyHeaderText} numberOfLines={1}>
              Reply to{' '}
              <StyledUsername
                username={comment.user.username}
                cosmetics={comment.user}
                style={styles.inlineReplyHeaderText}
              />
            </Text>
          </View>
          <View style={styles.composer}>
            <TextInput
              value={replyBody}
              onChangeText={onChangeReplyBody}
              placeholder="Type your reply…"
              placeholderTextColor={colors.textSecondary}
              style={styles.composerInput}
              multiline
              maxLength={500}
              autoFocus
            />
            <Pressable
              onPress={onSubmitReply}
              disabled={!replyBody.trim() || replyPosting}
              style={({ pressed }) => [
                styles.postBtn,
                !replyBody.trim() || replyPosting ? styles.postBtnDisabled : null,
                pressed ? styles.postBtnPressed : null,
              ]}
            >
              {replyPosting ? (
                <StockWarsDots size="md" tone="onLime" />
              ) : (
                <Text style={styles.postBtnText}>Send</Text>
              )}
            </Pressable>
          </View>
          {replyError ? <Text style={styles.error}>{replyError}</Text> : null}
        </View>
      ) : null}
      {expanded && replies && replies.length > 0 ? (
        <View style={styles.replyThread}>
          {replies.map((r) => (
            <View key={r.id} style={styles.reply}>
              <View style={styles.rowHeader}>
                <Pressable
                  onPress={() => router.push(`/u/${encodeURIComponent(r.user.username)}`)}
                  hitSlop={6}
                >
                  <StyledUsername
                    username={r.user.username}
                    cosmetics={r.user}
                    style={styles.rowUser}
                  />
                </Pressable>
                <Text style={styles.rowTime}>{relativeTime(r.createdAt)}</Text>
              </View>
              <Text style={styles.rowBody}>{r.body}</Text>
              <ReactionBar
                counts={r.reactions}
                viewerReaction={r.viewerReaction}
                onReact={(type) => onReactNested(r.id, type)}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ReactionBar({
  counts,
  viewerReaction,
  onReact,
}: {
  counts: ReactionCounts;
  viewerReaction: ReactionType | null;
  onReact: (type: ReactionType) => void;
}) {
  // Collapsed by default: show only reaction tiles that have
  // count > 0 (so a thread reads "this got REKT'd 4 times" at a
  // glance) plus a single `+` trigger. Tapping `+` swaps to the
  // full 6-reaction picker; picking one auto-collapses again so
  // the row stays compact.
  const active = useMemo(() => REACTION_ORDER.filter((t) => counts[t] > 0), [counts]);
  const [picking, setPicking] = useState(false);
  const visible = picking ? REACTION_ORDER : active;

  function handlePick(t: ReactionType) {
    onReact(t);
    setPicking(false);
  }

  return (
    <View style={styles.reactionRow}>
      {visible.map((t) => {
        const isPicked = viewerReaction === t;
        const count = counts[t];
        const Icon = REACTION_ICON[t];
        return (
          <Pressable
            key={t}
            onPress={() => handlePick(t)}
            hitSlop={4}
            style={({ pressed }) => [
              styles.reactionChip,
              isPicked ? styles.reactionChipActive : null,
              pressed ? styles.reactionChipPressed : null,
            ]}
            accessibilityLabel={`${REACTION_LABEL[t]} ${count}`}
            accessibilityState={{ selected: isPicked }}
          >
            <Icon size={18} />
            {count > 0 ? (
              <Text style={[styles.reactionCount, isPicked ? styles.reactionCountActive : null]}>
                {count}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
      {picking ? (
        <Pressable
          onPress={() => setPicking(false)}
          hitSlop={4}
          style={styles.reactionMore}
          accessibilityLabel="Close reactions"
        >
          <X color={colors.textSecondary} size={14} strokeWidth={2.25} />
        </Pressable>
      ) : (
        <Pressable
          onPress={() => setPicking(true)}
          hitSlop={4}
          style={styles.reactionMore}
          accessibilityLabel="Add a reaction"
        >
          <Plus color={colors.textSecondary} size={14} strokeWidth={2.25} />
        </Pressable>
      )}
    </View>
  );
}

function isCommentNew(
  e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent,
): e is CommentNewEvent {
  return 'comment' in e;
}
function isCommentDeleted(
  e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent,
): e is CommentDeletedEvent {
  return 'cascadeIds' in e;
}
function isReactionChanged(
  e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent,
): e is ReactionChangedEvent {
  return 'counts' in e && 'commentId' in e;
}

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86_400)}d`;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  count: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary },

  replyPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: withAlpha(colors.primary, 0.08),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.3),
  },
  replyPromptText: {
    flex: 1,
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 12,
    fontWeight: '700',
  },
  replyPromptClose: { padding: 2 },

  composer: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.textPrimary,
    fontSize: 14,
  },
  postBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 60,
  },
  postBtnDisabled: { opacity: 0.4 },
  postBtnPressed: { opacity: 0.85 },
  postBtnText: { color: colors.background, fontWeight: '700' },

  error: { color: colors.danger, fontSize: 13 },
  empty: { color: colors.textSecondary, fontSize: 14, marginTop: spacing.sm },

  list: { maxHeight: 420, marginTop: spacing.xs },
  listContent: { gap: spacing.md, paddingBottom: spacing.sm },
  row: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 6,
    borderLeftWidth: 2,
    borderLeftColor: withAlpha(colors.primary, 0.5),
  },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowUser: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  rowTime: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11 },
  rowBody: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },

  reactionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: 32,
    minWidth: 32,
  },
  reactionChipActive: {
    borderColor: withAlpha(colors.primary, 0.6),
    backgroundColor: withAlpha(colors.primary, 0.12),
  },
  reactionChipPressed: { transform: [{ scale: 0.94 }] },
  reactionCount: {
    fontFamily: 'Menlo',
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  reactionCountActive: { color: colors.primary },
  reactionMore: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  rowActions: { flexDirection: 'row', gap: spacing.lg, alignItems: 'center', marginTop: 6 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionBtnText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  actionBtnTextActive: { color: colors.primary },

  inlineReplyBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.xs,
  },
  inlineReplyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  inlineReplyHeaderText: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 11,
    fontWeight: '700',
  },
  actionBtnLink: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.primary,
    fontWeight: '700',
  },

  replyThread: {
    marginTop: spacing.sm,
    marginLeft: spacing.md,
    paddingLeft: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: withAlpha(colors.border, 0.8),
    gap: spacing.sm,
  },
  reply: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 4,
  },
});
