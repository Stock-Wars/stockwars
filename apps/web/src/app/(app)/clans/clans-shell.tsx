'use client';

import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { ShareButton } from '@/components/sharing/ShareButton';
import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import {
  ApiError,
  type ClanDTO,
  type ClanInviteDTO,
  type ClanListEntry,
  type ClanRole,
} from '@stockwars/api-client';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      clans: ClanListEntry[];
      myClan: { clan: ClanDTO; role: ClanRole } | null;
      invites: ClanInviteDTO[];
      isVip: boolean;
    }
  | { kind: 'error'; message: string };

// Delay before the VIP prompt auto-pops for a non-VIP browsing
// /clans. Long enough to read the page header / discover tiles,
// short enough that the user is still curious. One-shot per
// mount so navigating away and back doesn't re-fire on every
// pathname change.
const VIP_AUTO_PROMPT_MS = 3000;

export function ClansShell() {
  usePageTitle('Clans');
  const router = useRouter();
  const api = useAuthedApi();
  const vipPrompt = useVipPrompt();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [search, setSearch] = useState('');
  const [actionPending, setActionPending] = useState<string | null>(null);
  const autoPromptFired = useRef(false);

  const reload = useCallback(async () => {
    try {
      const [{ clans }, my, invites, vip] = await Promise.all([
        api.listClans({ search: search.trim() || undefined, limit: 50 }),
        api.myClan(),
        api.myClanInvites(),
        api.clansEligibility(),
      ]);
      setState({
        kind: 'ready',
        clans,
        myClan: my.clan && my.role ? { clan: my.clan, role: my.role } : null,
        invites: invites.invites,
        isVip: vip.isVip,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? `Could not load clans (HTTP ${err.status})`
          : 'Could not load clans.';
      setState({ kind: 'error', message: msg });
    }
  }, [api, search]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Auto-pop the VIP prompt for free users browsing the clans page.
  // Fires once per mount, after the data lands so the prompt sits on
  // top of the actual clan list (the value pitch is more concrete
  // when there are already-populated clan tiles behind it). Cleanup
  // clears the timer if the user navigates away early.
  useEffect(() => {
    if (state.kind !== 'ready') return;
    if (state.isVip) return;
    if (state.myClan) return;
    if (autoPromptFired.current) return;
    const handle = window.setTimeout(() => {
      autoPromptFired.current = true;
      vipPrompt.show({ reason: 'clans_auto_prompt' });
    }, VIP_AUTO_PROMPT_MS);
    return () => window.clearTimeout(handle);
  }, [state, vipPrompt]);

  const onJoin = async (clanId: string) => {
    setActionPending(clanId);
    try {
      await api.joinClan(clanId);
      await reload();
    } catch (err) {
      const msg = err instanceof ApiError ? errMessage(err) : 'Could not join.';
      alert(msg);
    } finally {
      setActionPending(null);
    }
  };

  const onLeaveCurrent = async () => {
    if (
      !confirm(
        'Leave this clan? Your clan-stock holdings will be auto-sold and refunded to your main balance.',
      )
    )
      return;
    setActionPending('leave');
    try {
      await api.leaveClan();
      await reload();
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not leave.');
    } finally {
      setActionPending(null);
    }
  };

  const onRespondInvite = async (inviteId: string, accept: boolean) => {
    setActionPending(inviteId);
    try {
      const res = await api.respondToClanInvite(inviteId, accept);
      if (res.joined) {
        await reload();
      } else {
        await reload();
      }
    } catch (err) {
      alert(err instanceof ApiError ? errMessage(err) : 'Could not respond.');
    } finally {
      setActionPending(null);
    }
  };

  if (state.kind === 'loading') {
    return <main className="container py-8 text-brand-textSecondary">Loading clans…</main>;
  }
  if (state.kind === 'error') {
    return (
      <main className="container py-8">
        <p className="text-brand-danger">{state.message}</p>
        <Button className="mt-4" onClick={() => void reload()}>
          Retry
        </Button>
      </main>
    );
  }

  return (
    <main className="container py-8 space-y-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <ShieldCheck className="text-brand-lime" size={32} />
          <div>
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Clans</h1>
            <p className="text-sm text-brand-textSecondary">
              Private VIP groups with their own stocks. Pick one — you can only be in one at a time.
            </p>
          </div>
        </div>
        {!state.myClan && (
          <Button
            onClick={() => {
              if (state.isVip) router.push('/clans/new');
              else vipPrompt.show({ reason: 'clan_create_cta' });
            }}
          >
            Create a clan
          </Button>
        )}
      </header>

      {state.myClan &&
        (() => {
          const myClan = state.myClan;
          return (
            <section className="rounded-xl border border-brand-lime/30 bg-brand-surface p-5">
              <h2 className="mb-3 font-display text-xl font-semibold text-brand-textPrimary">
                Your clan
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/clans/${myClan.clan.slug}`}
                  className="flex flex-1 items-center gap-3 rounded-lg p-2 hover:bg-brand-surfaceElevated"
                >
                  <ClanAvatar clan={myClan.clan} />
                  <div className="flex-1">
                    <div className="font-display text-lg text-brand-textPrimary">
                      {myClan.clan.name}
                    </div>
                    <div className="text-xs text-brand-textSecondary">
                      @{myClan.clan.slug} · {myClan.clan.memberCount} members ·{' '}
                      <span className="uppercase tracking-wide">{myClan.role}</span>
                    </div>
                  </div>
                </Link>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => router.push(`/clans/${myClan.clan.slug}`)}>
                    View
                  </Button>
                  {(myClan.role === 'OWNER' || myClan.role === 'ADMIN') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => router.push(`/clans/${myClan.clan.slug}/settings`)}
                    >
                      Settings
                    </Button>
                  )}
                  {myClan.role !== 'OWNER' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={onLeaveCurrent}
                      disabled={actionPending === 'leave'}
                    >
                      Leave
                    </Button>
                  )}
                  <ShareButton
                    size="sm"
                    anchor="right"
                    message={{
                      context: 'clan',
                      data: {
                        slug: myClan.clan.slug,
                        name: myClan.clan.name,
                        memberCount: myClan.clan.memberCount,
                        url: `${siteOrigin()}/clans/${myClan.clan.slug}`,
                      },
                    }}
                  />
                </div>
              </div>
            </section>
          );
        })()}

      {state.invites.length > 0 && (
        <section className="rounded-xl border border-border bg-brand-surface p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-brand-textPrimary">
            Pending invites
          </h2>
          <ul className="flex flex-col gap-3">
            {state.invites.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"
              >
                <ClanAvatar clan={invite.clan} />
                <div className="flex-1">
                  <div className="font-display text-base text-brand-textPrimary">
                    {invite.clan.name}
                  </div>
                  <div className="text-xs text-brand-textSecondary">
                    Invited by @{invite.inviter.username} · {invite.clan.memberCount} members
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void onRespondInvite(invite.id, true)}
                    disabled={actionPending === invite.id || !!state.myClan}
                  >
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void onRespondInvite(invite.id, false)}
                    disabled={actionPending === invite.id}
                  >
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-brand-textPrimary">Discover</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clans"
            className="w-56 rounded-lg border border-border bg-brand-surfaceElevated px-3 py-1.5 text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
          />
        </div>
        {state.clans.length === 0 ? (
          <p className="text-sm text-brand-textSecondary">No clans found.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {state.clans.map((clan) => {
              const inMyClan = state.myClan?.clan.id === clan.id;
              return (
                <li
                  key={clan.id}
                  className="relative rounded-xl border border-border bg-brand-surface p-4 transition-colors hover:border-brand-lime/40"
                >
                  {/* Full-tile click target. Inner interactive controls
                      (Join, Share) sit above this with `relative z-10`
                      so their clicks don't bubble through to the link. */}
                  <Link
                    href={`/clans/${clan.slug}`}
                    aria-label={`Open ${clan.name}`}
                    className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-lime"
                  />
                  <div className="pointer-events-none relative flex items-center gap-3">
                    <ClanAvatar clan={clan} />
                    <div className="flex-1 min-w-0">
                      <div className="font-display text-base text-brand-textPrimary truncate">
                        {clan.name}
                      </div>
                      <div className="text-xs text-brand-textSecondary truncate">@{clan.slug}</div>
                    </div>
                  </div>
                  {clan.description && (
                    <p className="pointer-events-none relative mt-3 text-sm text-brand-textSecondary line-clamp-3">
                      {clan.description}
                    </p>
                  )}
                  <div className="pointer-events-none relative mt-3 flex items-center justify-between text-xs text-brand-textSecondary">
                    <span>
                      {clan.memberCount} members · {clan.stocksCount} stocks
                    </span>
                    <span className="uppercase tracking-wide">
                      {clan.visibility === 'PUBLIC' ? 'Public' : 'Invite only'}
                    </span>
                  </div>
                  <div className="relative z-10 mt-3 flex items-center justify-between gap-2">
                    {inMyClan ? (
                      <Button size="sm" variant="ghost" disabled>
                        Joined
                      </Button>
                    ) : state.myClan ? (
                      <Button size="sm" variant="ghost" disabled>
                        Already in a clan
                      </Button>
                    ) : !state.isVip ? (
                      <Button size="sm" onClick={() => vipPrompt.show({ reason: 'clan_join_cta' })}>
                        Join (VIP)
                      </Button>
                    ) : clan.visibility === 'PUBLIC' ? (
                      <Button
                        size="sm"
                        onClick={() => void onJoin(clan.id)}
                        disabled={actionPending === clan.id}
                      >
                        Join
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" disabled>
                        Invite only
                      </Button>
                    )}
                    <ShareButton
                      variant="icon"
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
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

function ClanAvatar({
  clan,
}: {
  clan: { name: string; imageUrl: string | null };
}) {
  if (clan.imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img src={clan.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
    );
  }
  const initial = clan.name.trim().charAt(0).toUpperCase() || '?';
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-surfaceElevated font-display text-xl text-brand-lime">
      {initial}
    </div>
  );
}

function errMessage(err: ApiError): string {
  const body = err.body as Record<string, unknown> | null;
  if (body && typeof body === 'object' && 'error' in body) {
    const code = String(body.error ?? '');
    if (code === 'vip_required') return 'VIP required to use clans.';
    if (code === 'already_in_clan') return "You're already in a clan. Leave it first.";
    if (code === 'clan_invite_only') return 'This clan is invite-only.';
    if (code === 'clan_slug_taken') return 'That slug is taken.';
    if (code === 'clan_invalid' && typeof body.message === 'string') return String(body.message);
    return code.replace(/_/g, ' ');
  }
  return `HTTP ${err.status}`;
}
