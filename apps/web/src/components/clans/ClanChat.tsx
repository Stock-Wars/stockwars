'use client';

import { OrbitLoaderMini } from '@/components/orbit-loader';
import { useClanChatLive } from '@/hooks/use-clan-chat-live';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, type ClanMessageDTO } from '@stockwars/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Per-clan chat. Renders newest-at-the-bottom (UX-standard chat
 * orientation) by reversing the API's newest-first response in
 * memory. Live updates flow in via /clan-chat socket events;
 * pagination loads older messages above. System rows (join / leave
 * / kick / disband) render as muted center-aligned lines so they
 * read as ambient activity rather than another member's message.
 */

const PAGE_SIZE = 50;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; messages: ClanMessageDTO[]; nextCursor: string | null; loadingMore: boolean }
  | { kind: 'error'; message: string };

export function ClanChat({ clanId }: { clanId: string }) {
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

  const reload = useCallback(async () => {
    try {
      const res = await api.listClanMessages(clanId, { limit: PAGE_SIZE });
      // API returns newest-first; reverse for natural chat orientation.
      setState({
        kind: 'ready',
        messages: [...res.messages].reverse(),
        nextCursor: res.nextCursor,
        loadingMore: false,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 403
          ? 'Members only.'
          : err instanceof ApiError
            ? `Could not load messages (HTTP ${err.status})`
            : 'Could not load messages.';
      setState({ kind: 'error', message: msg });
    }
  }, [api, clanId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Stick to the bottom on new messages unless the user has
  // scrolled up to read older lines. Deps deliberately scope to
  // message-count + state-kind because we don't want a re-render on
  // every field change (e.g. typing in the composer).
  const messageCount = state.kind === 'ready' ? state.messages.length : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: see note above
  useEffect(() => {
    if (state.kind !== 'ready') return;
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messageCount]);

  useClanChatLive(clanId, (message) => {
    setState((cur) => {
      if (cur.kind !== 'ready') return cur;
      if (cur.messages.some((m) => m.id === message.id)) return cur;
      return { ...cur, messages: [...cur.messages, message] };
    });
  });

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - (el.scrollTop + el.clientHeight);
    stickToBottomRef.current = distFromBottom < 40;
  };

  const loadOlder = async () => {
    if (state.kind !== 'ready' || !state.nextCursor) return;
    setState((cur) => (cur.kind === 'ready' ? { ...cur, loadingMore: true } : cur));
    try {
      const res = await api.listClanMessages(clanId, {
        limit: PAGE_SIZE,
        before: state.nextCursor,
      });
      setState((cur) => {
        if (cur.kind !== 'ready') return cur;
        return {
          ...cur,
          messages: [...[...res.messages].reverse(), ...cur.messages],
          nextCursor: res.nextCursor,
          loadingMore: false,
        };
      });
    } catch {
      setState((cur) => (cur.kind === 'ready' ? { ...cur, loadingMore: false } : cur));
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.kind !== 'ready') return;
    const trimmed = body.trim();
    if (!trimmed || posting) return;
    setPostError(null);
    setPosting(true);
    try {
      // Stay optimistic via the socket broadcast — the post handler
      // emits to the clan room, so by the time this resolves the
      // useClanChatLive listener has already appended the row. We
      // STILL append here defensively in case the socket is down;
      // duplicate-id check in the live handler keeps the list clean.
      const res = await api.postClanMessage(clanId, trimmed);
      setBody('');
      stickToBottomRef.current = true;
      setState((cur) => {
        if (cur.kind !== 'ready') return cur;
        if (cur.messages.some((m) => m.id === res.message.id)) return cur;
        return { ...cur, messages: [...cur.messages, res.message] };
      });
    } catch (err) {
      if (err instanceof ApiError) {
        const errBody = err.body as { error?: string; reason?: string } | null;
        if (errBody?.error === 'clan_message_rejected') {
          if (errBody.reason === 'profanity') setPostError('Message rejected by content filter.');
          else if (errBody.reason === 'too_long') setPostError('Message too long.');
          else setPostError('Message rejected.');
        } else {
          setPostError(`Could not send (HTTP ${err.status})`);
        }
      } else {
        setPostError('Could not send.');
      }
    } finally {
      setPosting(false);
    }
  };

  if (state.kind === 'loading') {
    return <p className="text-sm text-brand-textSecondary">Loading chat…</p>;
  }
  if (state.kind === 'error') {
    return <p className="text-sm text-brand-danger">{state.message}</p>;
  }

  return (
    <section className="flex flex-col rounded-xl border border-border bg-brand-surface">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex max-h-[60vh] min-h-[24rem] flex-col gap-2 overflow-y-auto p-4"
      >
        {state.nextCursor ? (
          <button
            type="button"
            onClick={loadOlder}
            disabled={state.loadingMore}
            className="self-center rounded-md px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary hover:bg-brand-surfaceElev"
          >
            {state.loadingMore ? <OrbitLoaderMini /> : 'Load older'}
          </button>
        ) : null}
        {state.messages.length === 0 ? (
          <p className="self-center py-8 text-sm text-brand-textSecondary">
            No messages yet. Say hi.
          </p>
        ) : (
          state.messages.map((m) => <MessageRow key={m.id} message={m} />)
        )}
      </div>
      <form
        onSubmit={onSubmit}
        className="flex flex-wrap items-center gap-2 border-t border-border p-3"
      >
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={500}
          placeholder="Message your clan"
          className="flex-1 rounded-lg border border-border bg-brand-surfaceElev px-3 py-2 text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
        />
        <button
          type="submit"
          disabled={posting || body.trim().length === 0}
          className="rounded-lg bg-brand-lime px-4 py-2 font-display text-sm font-semibold text-brand-midnight disabled:opacity-50"
        >
          {posting ? 'Sending…' : 'Send'}
        </button>
        {postError ? <p className="w-full text-xs text-brand-danger">{postError}</p> : null}
      </form>
    </section>
  );
}

function MessageRow({ message }: { message: ClanMessageDTO }) {
  if (message.kind !== 'USER') {
    return <SystemRow message={message} />;
  }
  const author = message.author;
  const initial = (author?.username ?? '?').charAt(0).toUpperCase();
  return (
    <div className="flex items-start gap-3">
      {author?.profileImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={author.profileImageUrl}
          alt=""
          className="h-8 w-8 shrink-0 rounded-full object-cover"
        />
      ) : (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-surfaceElev font-display text-xs text-brand-lime">
          {initial}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-display text-sm text-brand-textPrimary">
            @{author?.username ?? 'deleted'}
          </span>
          {message.authorClanJoinedAt ? (
            <span className="rounded-full bg-brand-surfaceElev px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-textSecondary">
              {formatClanTenure(message.authorClanJoinedAt)}
            </span>
          ) : null}
          <span className="font-mono text-[10px] text-brand-textSecondary">
            {formatTime(message.createdAt)}
          </span>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm text-brand-textPrimary">
          {message.body}
        </p>
      </div>
    </div>
  );
}

/**
 * Compact tenure chip for inline chat. Same buckets as the
 * members-list helper but capped at single-digit precision so the
 * pill stays narrow next to the author name.
 */
function formatClanTenure(joinedAtIso: string): string {
  const joined = new Date(joinedAtIso);
  const ms = Math.max(0, Date.now() - joined.getTime());
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return 'New';
  if (days < 30) return `${days}d in`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo in`;
  const years = Math.floor(days / 365);
  return `${years}y in`;
}

function SystemRow({ message }: { message: ClanMessageDTO }) {
  const subject = message.subject?.username ?? message.actor?.username ?? '';
  const actor = message.actor?.username ?? '';
  let text = '';
  switch (message.kind) {
    case 'SYSTEM_JOIN':
      text = `@${subject} joined the clan`;
      break;
    case 'SYSTEM_LEAVE':
      text = `@${subject} left the clan`;
      break;
    case 'SYSTEM_KICK':
      text = `@${subject} was removed by @${actor}`;
      break;
    case 'SYSTEM_DISBAND':
      text = `Clan disbanded by @${actor}`;
      break;
    default:
      text = '';
  }
  return (
    <div className="my-1 flex items-center justify-center gap-2 font-mono text-[11px] text-brand-textSecondary">
      <span>{text}</span>
      <span>·</span>
      <span>{formatTime(message.createdAt)}</span>
    </div>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - d.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
