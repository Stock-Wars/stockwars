'use client';

import { ClanChat } from '@/components/clans/ClanChat';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { ShareButton } from '@/components/sharing/ShareButton';
import { BackLink } from '@/components/shell/BackLink';
import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { StockCard } from '@/components/stocks/StockCard';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import {
  ApiError,
  type ClanDTO,
  type ClanMemberDTO,
  type ClanRole,
  type DiscoveryItem,
  formatDollars,
} from '@stockwars/api-client';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

type Tab = 'chat' | 'stocks' | 'members' | 'about';

type LoadState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      clan: ClanDTO;
      viewer: { isMember: boolean; role: ClanRole | null; hasPendingInvite: boolean };
    }
  | { kind: 'error'; message: string };

export function ClanDetailShell({ slug }: { slug: string }) {
  usePageTitle('Clan');
  const router = useRouter();
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [tab, setTab] = useState<Tab>('stocks');
  const [actionPending, setActionPending] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await api.getClan(slug);
      setState({ kind: 'ready', clan: res.clan, viewer: res.viewer });
    } catch (err) {
      const msg = err instanceof ApiError ? errMessage(err) : 'Could not load clan.';
      setState({ kind: 'error', message: msg });
    }
  }, [api, slug]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onJoin = async () => {
    if (state.kind !== 'ready') return;
    setActionPending(true);
    try {
      await api.joinClan(state.clan.id);
      await reload();
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not join.');
    } finally {
      setActionPending(false);
    }
  };

  const onLeave = async () => {
    if (state.kind !== 'ready') return;
    if (
      !confirm(
        'Leave this clan? Your clan-stock holdings will be auto-sold and refunded to your main balance.',
      )
    )
      return;
    setActionPending(true);
    try {
      const res = await api.leaveClan();
      alert(`Left clan. Holdings settled: ${formatDollars(BigInt(res.liquidatedCents))}`);
      router.push('/clans');
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not leave.');
      setActionPending(false);
    }
  };

  if (state.kind === 'loading') {
    return (
      <main className="container py-8">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (state.kind === 'error') {
    return (
      <main className="container py-8">
        <p className="text-brand-danger">{state.message}</p>
        <div className="mt-4">
          <BackLink href="/clans" label="Back to clans" />
        </div>
      </main>
    );
  }

  const { clan, viewer } = state;
  const canManage = viewer.role === 'OWNER' || viewer.role === 'ADMIN';

  return (
    <main className="container py-8 space-y-6">
      <BackLink href="/clans" label="Back to clans" />
      <header className="flex flex-wrap items-center gap-4">
        {clan.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={clan.imageUrl} alt="" className="h-20 w-20 rounded-xl object-cover" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-brand-surface text-3xl text-brand-lime">
            <ShieldCheck size={36} />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-3xl font-bold text-brand-textPrimary truncate">
            {clan.name}
          </h1>
          <p className="text-sm text-brand-textSecondary">
            @{clan.slug} · {clan.memberCount} members ·{' '}
            <span className="uppercase tracking-wide">
              {clan.visibility === 'PUBLIC' ? 'Public' : 'Invite only'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {viewer.isMember ? (
            <>
              {canManage && (
                <Button variant="ghost" onClick={() => router.push(`/clans/${clan.slug}/settings`)}>
                  Settings
                </Button>
              )}
              {viewer.role !== 'OWNER' && (
                <Button variant="ghost" onClick={onLeave} disabled={actionPending}>
                  Leave
                </Button>
              )}
            </>
          ) : viewer.hasPendingInvite ? (
            <Link href="/clans" className="text-sm text-brand-lime underline">
              See your invites
            </Link>
          ) : clan.visibility === 'PUBLIC' ? (
            <Button onClick={onJoin} disabled={actionPending}>
              Join
            </Button>
          ) : (
            <Button variant="ghost" disabled>
              Invite only
            </Button>
          )}
          <ShareButton
            size="sm"
            anchor="right"
            message={{
              context: 'clan',
              data: {
                slug: clan.slug,
                name: clan.name,
                memberCount: clan.memberCount,
                url: `${siteOrigin()}/clans/${clan.slug}`,
              },
            }}
          />
        </div>
      </header>

      <nav className="flex gap-1 border-b border-border">
        {(['chat', 'stocks', 'members', 'about'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize transition-colors ${
              tab === t
                ? 'border-b-2 border-brand-lime text-brand-textPrimary'
                : 'text-brand-textSecondary hover:text-brand-textPrimary'
            }`}
          >
            {t}
          </button>
        ))}
      </nav>

      {tab === 'chat' &&
        (viewer.isMember ? (
          <ClanChat clanId={clan.id} />
        ) : (
          <p className="text-sm text-brand-textSecondary">
            Join this clan to see and post in chat.
          </p>
        ))}

      {tab === 'stocks' &&
        (viewer.isMember ? (
          <ClanStocksTab clanId={clan.id} clanSlug={clan.slug} />
        ) : (
          <p className="text-sm text-brand-textSecondary">
            Join this clan to see and trade its stocks.
          </p>
        ))}

      {tab === 'members' &&
        (viewer.isMember ? (
          <ClanMembersTab clanId={clan.id} viewerRole={viewer.role} onChange={reload} />
        ) : (
          <p className="text-sm text-brand-textSecondary">
            Members are visible to clan members only.
          </p>
        ))}

      {tab === 'about' && (
        <section className="rounded-xl border border-border bg-brand-surface p-5">
          <h2 className="mb-2 font-display text-lg text-brand-textPrimary">About</h2>
          <p className="whitespace-pre-wrap text-sm text-brand-textSecondary">
            {clan.description || 'No description yet.'}
          </p>
        </section>
      )}
    </main>
  );
}

function ClanStocksTab({ clanId, clanSlug: _ }: { clanId: string; clanSlug: string }) {
  const api = useAuthedApi();
  const [items, setItems] = useState<DiscoveryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getClanStocks(clanId);
        if (cancelled) return;
        setItems(res.items);
      } catch (err) {
        setError(err instanceof ApiError ? errMessage(err) : 'Could not load stocks.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, clanId]);

  const patchItem = (stockId: string, patch: Partial<DiscoveryItem>) => {
    setItems((cur) =>
      cur ? cur.map((it) => (it.stockId === stockId ? { ...it, ...patch } : it)) : cur,
    );
  };

  if (error) return <p className="text-sm text-brand-danger">{error}</p>;
  if (items === null) return <OrbitLoaderInline />;
  if (items.length === 0)
    return (
      <div className="rounded-xl border border-dashed border-border bg-brand-surface p-6 text-center">
        <p className="text-sm text-brand-textSecondary">
          No clan stocks yet. Members can{' '}
          <Link href="/create" className="text-brand-lime underline">
            create one
          </Link>{' '}
          and pick this clan as the scope.
        </p>
      </div>
    );

  return (
    <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <StockCard
          key={item.stockId}
          item={item}
          onLikeChange={({ liked, count }) =>
            patchItem(item.stockId, { viewerLiked: liked, likeCount: count })
          }
        />
      ))}
    </div>
  );
}

function ClanMembersTab({
  clanId,
  viewerRole,
  onChange,
}: {
  clanId: string;
  viewerRole: ClanRole | null;
  onChange: () => void;
}) {
  const api = useAuthedApi();
  const [members, setMembers] = useState<ClanMemberDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getClanMembers(clanId);
        if (cancelled) return;
        setMembers(res.members);
      } catch (err) {
        setError(err instanceof ApiError ? errMessage(err) : 'Could not load members.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, clanId]);

  if (error) return <p className="text-sm text-brand-danger">{error}</p>;
  if (members === null) return <OrbitLoaderInline />;

  const onSetRole = async (userId: string, role: 'ADMIN' | 'MEMBER') => {
    setPending(userId);
    try {
      await api.setClanMemberRole(clanId, { targetUserId: userId, role });
      onChange();
      const res = await api.getClanMembers(clanId);
      setMembers(res.members);
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not change role.');
    } finally {
      setPending(null);
    }
  };

  const onKick = async (userId: string, username: string) => {
    if (!confirm(`Kick @${username}? Their clan-stock holdings will be auto-settled.`)) return;
    setPending(userId);
    try {
      await api.kickClanMember(clanId, userId);
      const res = await api.getClanMembers(clanId);
      setMembers(res.members);
      onChange();
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not kick.');
    } finally {
      setPending(null);
    }
  };

  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-brand-surface">
      {members.map((m) => (
        <li key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
          {m.profileImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.profileImageUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-surfaceElevated text-sm text-brand-lime">
              {m.username.charAt(0).toUpperCase()}
            </div>
          )}
          <Link
            href={`/u/${encodeURIComponent(m.username)}`}
            className="flex min-w-0 flex-1 flex-col text-sm text-brand-textPrimary hover:text-brand-lime"
          >
            <span className="truncate">@{m.username}</span>
            <span className="font-mono text-[10px] text-brand-textSecondary">
              {formatMembershipDuration(m.joinedAt)}
            </span>
          </Link>
          <span className="text-xs uppercase tracking-wide text-brand-textSecondary">{m.role}</span>
          {viewerRole === 'OWNER' && m.role !== 'OWNER' && (
            <div className="flex gap-2">
              {m.role === 'MEMBER' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending === m.userId}
                  onClick={() => void onSetRole(m.userId, 'ADMIN')}
                >
                  Promote
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending === m.userId}
                  onClick={() => void onSetRole(m.userId, 'MEMBER')}
                >
                  Demote
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={pending === m.userId}
                onClick={() => void onKick(m.userId, m.username)}
              >
                Kick
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Format a "Member since X" / "Y days in clan" string. Bucketed
 * coarsely so a member who joined an hour ago doesn't see a
 * constantly-updating "5 minutes" string — the goal is the loyalty
 * vibe, not a stopwatch.
 */
export function formatMembershipDuration(joinedAtIso: string): string {
  const joined = new Date(joinedAtIso);
  const ms = Math.max(0, Date.now() - joined.getTime());
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return 'Joined today';
  if (days < 30) return `Member ${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Member ${months}mo`;
  const years = Math.floor(days / 365);
  return `Member ${years}y`;
}

function errMessage(err: ApiError): string {
  const body = err.body as Record<string, unknown> | null;
  if (body && 'error' in body) {
    const code = String(body.error ?? '');
    if (code === 'clan_not_found') return 'Clan not found.';
    if (code === 'clan_disbanded') return 'This clan has been disbanded.';
    if (code === 'not_clan_member') return 'You are not a member of this clan.';
    if (code === 'vip_required') return 'VIP required for clans.';
    if (code === 'owner_cannot_leave')
      return 'Transfer ownership or disband the clan before leaving.';
    if (code === 'already_in_clan') return "You're already in another clan.";
    return code.replace(/_/g, ' ');
  }
  return `HTTP ${err.status}`;
}
