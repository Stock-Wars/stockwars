import {
  ApiError,
  type CommentDTO,
  type CommentDeletedEvent,
  type CommentNewEvent,
  type ReactionChangedEvent,
} from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { useStockComments } from '../lib/socket';
import { colors, radius, spacing } from '../lib/theme';
import { OrbitLoaderMini } from './OrbitLoader';

type Props = {
  stockId: string;
};

/**
 * Comments thread under the stock detail screen. Reads top-level
 * comments (one-level threading rule on server). Posts a new comment
 * via /comments POST. Listens to comment:new / comment:deleted on
 * the per-stock room so other people's comments stream in live.
 *
 * Reactions and reply threading are skipped this phase — UI just
 * renders a comment list + post box. Polish for later.
 */
export function StockComments({ stockId }: Props) {
  const api = useApi();
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  useStockComments(stockId, (event) => {
    if (isCommentNew(event)) {
      // Skip replies — UI is top-level only this phase.
      if (event.comment.parentId) return;
      setComments((prev) => {
        if (prev.some((c) => c.id === event.comment.id)) return prev;
        return [event.comment, ...prev];
      });
    } else if (isCommentDeleted(event)) {
      setComments((prev) =>
        prev.filter((c) => c.id !== event.id && !event.cascadeIds.includes(c.id)),
      );
    }
  });

  async function handlePost() {
    if (!body.trim() || posting) return;
    setPosting(true);
    setError(null);
    try {
      const res = await api.postComment(stockId, body.trim());
      setComments((prev) => {
        if (prev.some((c) => c.id === res.comment.id)) return prev;
        return [res.comment, ...prev];
      });
      setBody('');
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

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Comments</Text>
        <Text style={styles.count}>{comments.length}</Text>
      </View>

      <View style={styles.composer}>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder="Drop a take…"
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
          {posting ? <OrbitLoaderMini /> : <Text style={styles.postBtnText}>Post</Text>}
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <View style={{ marginTop: spacing.lg, alignItems: 'center' }}>
          <OrbitLoaderMini />
        </View>
      ) : comments.length === 0 ? (
        <Text style={styles.empty}>Be the first to comment.</Text>
      ) : (
        // Bounded scroll container. A viral stock can collect dozens
        // of comments and we don't want them to bleed past the
        // bottom of the stock detail page — the comments section
        // would shove holders / recent trades out of reach. ~360px
        // ≈ 5 comments visible, the rest scrolls inside this card.
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator
        >
          {comments.map((c) => (
            <CommentRow key={c.id} comment={c} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function CommentRow({ comment }: { comment: CommentDTO }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <Text style={styles.rowUser}>@{comment.user.username}</Text>
        <Text style={styles.rowTime}>{relativeTime(comment.createdAt)}</Text>
      </View>
      <Text style={styles.rowBody}>{comment.body}</Text>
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

  list: { maxHeight: 360, marginTop: spacing.xs },
  listContent: { gap: spacing.md, paddingBottom: spacing.sm },
  row: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
    borderLeftWidth: 2,
    borderLeftColor: withAlpha(colors.primary, 0.5),
  },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowUser: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  rowTime: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11 },
  rowBody: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
});
