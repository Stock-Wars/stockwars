'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { BalanceAdjustModal } from '@/components/admin/BalanceAdjustModal';
import { BalanceSparkline } from '@/components/admin/BalanceSparkline';
import { CommentBanControls } from '@/components/admin/CommentBanControls';
import { StrikeIssueModal } from '@/components/admin/StrikeIssueModal';
import { WriteOnly } from '@/components/admin/admin-role-context';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import {
  type AdminUserDetailResponse,
  type AdminUserStrikesResponse,
  formatDollars,
} from '@stockwars/api-client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

export default function AdminUserPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const params = useParams<{ userId: string }>();
  const userId = params?.userId ?? '';
  const api = useAuthedApi();
  const [strikesData, setStrikesData] = useState<AdminUserStrikesResponse | null>(null);
  const [detailData, setDetailData] = useState<AdminUserDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [strikeModalOpen, setStrikeModalOpen] = useState(false);
  const [balanceModalOpen, setBalanceModalOpen] = useState(false);
  // Track the in-flight unban so the button can disable itself
  // mid-click. Pre-confirmed via window.confirm so no modal needed.
  const [unbanning, setUnbanning] = useState(false);

  // Two endpoints because the strikes-only one already exists from
  // chunk 2 (and other admin surfaces may be reading it). The detail
  // endpoint adds the heavier joined payload (balance history, trades,
  // comments, likes, reports-against) — the page rolls them together.
  const fetchAll = useCallback(async () => {
    if (!userId) return;
    try {
      const [strikes, detail] = await Promise.all([
        api.adminGetUserStrikes(userId),
        api.adminGetUserDetail(userId),
      ]);
      setStrikesData(strikes);
      setDetailData(detail);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user.');
    }
  }, [api, userId]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  if (error) {
    return (
      <main className="container py-8">
        <AdminTabs />
        <p className="text-brand-down">{error}</p>
      </main>
    );
  }

  if (!strikesData || !detailData) {
    return (
      <main className="container py-8">
        <AdminTabs />
        <p className="text-brand-textSecondary">Loading user…</p>
      </main>
    );
  }

  const { user, strikes } = strikesData;
  const detail = detailData;

  const banLabel = (() => {
    if (user.isBanned) return 'Permanent ban (Strike 3)';
    if (user.activeBanUntil && new Date(user.activeBanUntil).getTime() > Date.now())
      return `Banned until ${new Date(user.activeBanUntil).toLocaleString()}`;
    if (user.commentBannedUntil && new Date(user.commentBannedUntil).getTime() > Date.now())
      return `Comment-banned until ${new Date(user.commentBannedUntil).toLocaleString()}`;
    return 'Active';
  })();
  const banTone = user.isBanned ? 'danger' : user.activeBanUntil ? 'attention' : 'neutral';

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">@{user.username}</h1>
      <p className="mb-6 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        id {user.id} · {detail.user.email ?? 'no email'} · joined{' '}
        {new Date(detail.user.createdAt).toLocaleDateString()}
      </p>
      <AdminTabs />

      {/* Top stat grid. Strikes are merged into a single tile: the
          headline is the active count (the number that gates writes),
          with the lifetime count tucked into the subtitle when it
          differs. Referrals took the slot the redundant
          "Strikes (lifetime)" tile used to own — that surface read as
          double-counting; referral count is genuinely new context. */}
      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Balance" value={formatDollars(detail.user.cashBalanceCents)} />
        <Card
          label="Strikes"
          value={user.strikes}
          tone={user.strikes > 0 ? 'attention' : 'neutral'}
          subtitle={strikes.length > user.strikes ? `${strikes.length} lifetime` : undefined}
        />
        <Card label="State" value={banLabel} tone={banTone} />
        <Card label="Referrals" value={detail.user.referralCount} />
      </section>

      <section className="mb-6 flex flex-wrap gap-2">
        <WriteOnly>
          <Button type="button" onClick={() => setStrikeModalOpen(true)}>
            Issue strike
          </Button>
          <Button type="button" variant="outline" onClick={() => setBalanceModalOpen(true)}>
            Adjust balance
          </Button>
          {/* Unban appears only while the user has an active ban
              (permanent OR a not-yet-expired timed ban). Clicking
              fires the symmetric POST /unban endpoint which flips
              isBanned off + clears activeBanUntil. Strike history
              stays intact — admins can still see what got them
              banned in the first place. */}
          {user.isBanned ||
          (user.activeBanUntil && new Date(user.activeBanUntil).getTime() > Date.now()) ? (
            <Button
              type="button"
              variant="outline"
              disabled={unbanning}
              onClick={async () => {
                if (!window.confirm(`Lift the ban on @${user.username}?`)) return;
                setUnbanning(true);
                try {
                  await api.adminUnbanUser(user.id);
                  await fetchAll();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to lift ban.');
                } finally {
                  setUnbanning(false);
                }
              }}
            >
              {unbanning ? 'Unbanning…' : 'Unban'}
            </Button>
          ) : null}
        </WriteOnly>
        <Link
          href={`/u/${encodeURIComponent(user.username)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md border border-border bg-brand-surface px-4 py-2 font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime"
        >
          Public profile ↗
        </Link>
      </section>

      <WriteOnly>
        <section className="mb-8">
          <CommentBanControls
            userId={user.id}
            username={user.username}
            commentBannedUntil={user.commentBannedUntil}
            onChange={() => {
              void fetchAll();
            }}
          />
        </section>
      </WriteOnly>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Balance history
          <span className="ml-2 text-brand-textSecondary/60">
            ({detail.balanceHistory.length} of last 200 transactions)
          </span>
        </h2>
        {detail.balanceHistory.length === 0 ? (
          <p className="text-brand-textSecondary">No transactions yet.</p>
        ) : (
          <BalanceSparkline points={detail.balanceHistory} />
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Strike history
        </h2>
        {strikes.length === 0 ? (
          <p className="text-brand-textSecondary">No strikes yet.</p>
        ) : (
          // Capped at max-h so a noisy strike history stays scoped to
          // its own card — admins can scroll inside without the page
          // turning into a vertical novel.
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {strikes.map((s) => (
              <li
                key={s.id}
                className="rounded-md border border-border bg-brand-surface p-3 font-body text-sm"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      s.level === 1
                        ? 'bg-brand-gold/20 text-brand-gold'
                        : 'bg-brand-down/20 text-brand-down'
                    }`}
                  >
                    Level {s.level}
                  </span>
                  <span>{new Date(s.createdAt).toLocaleString()}</span>
                  {s.expiresAt ? (
                    <span>expires {new Date(s.expiresAt).toLocaleString()}</span>
                  ) : (
                    <span>permanent</span>
                  )}
                </div>
                <p className="mt-1 text-brand-textPrimary">{s.reason}</p>
                {s.evidence ? (
                  <p className="mt-1 font-mono text-xs text-brand-textSecondary">{s.evidence}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Reports filed against this user ({detail.reportsAgainst.length})
        </h2>
        {detail.reportsAgainst.length === 0 ? (
          <p className="text-brand-textSecondary">None.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {detail.reportsAgainst.map((r) => (
              <li
                key={r.id}
                className="rounded-md border border-border bg-brand-surface p-3 font-body text-sm"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      r.status === 'PENDING'
                        ? 'bg-brand-gold/20 text-brand-gold'
                        : r.status === 'APPROVED'
                          ? 'bg-brand-down/20 text-brand-down'
                          : 'bg-brand-surfaceElev text-brand-textSecondary'
                    }`}
                  >
                    {r.status}
                  </span>
                  <span>{r.reason}</span>
                  <span>{new Date(r.createdAt).toLocaleString()}</span>
                  <span>by @{r.reporter?.username ?? 'system'}</span>
                </div>
                {r.detail ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-brand-textPrimary">
                    {r.detail}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Recent trades ({detail.trades.length})
        </h2>
        {detail.trades.length === 0 ? (
          <p className="text-brand-textSecondary">No trades yet.</p>
        ) : (
          // Trades list scrolls vertically inside its bordered card so
          // a heavy trader doesn't push every other section off the
          // page. Horizontal scroll preserved for narrow viewports.
          <div className="max-h-96 overflow-auto rounded-md border border-border">
            <table className="w-full text-left">
              <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Stock</th>
                  <th className="px-3 py-2">Shares</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Fee</th>
                </tr>
              </thead>
              <tbody>
                {detail.trades.map((t) => {
                  // Force-deleted stocks have their live `ticker`
                  // rewritten to a sentinel; prefer `originalTicker`
                  // for the human-readable display. The link still
                  // points at the live ticker so the URL resolves
                  // cleanly to whatever lookup path exists.
                  const isRemoved = t.stock.forceDeletedAt !== null;
                  const displayTicker = isRemoved
                    ? (t.stock.originalTicker ?? t.stock.ticker)
                    : t.stock.ticker;
                  return (
                    <tr key={t.id} className="border-t border-border bg-brand-surface/40">
                      <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
                        {new Date(t.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        <span className={t.type === 'BUY' ? 'text-brand-up' : 'text-brand-down'}>
                          {t.type}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {isRemoved ? (
                          <span
                            className="font-mono text-xs text-brand-textSecondary line-through"
                            title="This stock was removed by a moderator"
                          >
                            ${displayTicker}
                          </span>
                        ) : (
                          <Link
                            href={`/s/${encodeURIComponent(t.stock.ticker)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-xs text-brand-lime hover:underline"
                          >
                            ${displayTicker}
                          </Link>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-brand-textPrimary">
                        {Number(t.shares).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-brand-textPrimary">
                        {formatDollars(t.totalCents)}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
                        {formatDollars(t.feeCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Comments ({detail.comments.length})
        </h2>
        {detail.comments.length === 0 ? (
          <p className="text-brand-textSecondary">No comments yet.</p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {detail.comments.map((c) => (
              <li
                key={c.id}
                className={`rounded-md border border-border bg-brand-surface p-3 font-body text-sm ${
                  c.deletedAt ? 'opacity-50' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  <Link
                    href={`/s/${encodeURIComponent(c.stock.ticker)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-lime hover:underline"
                  >
                    ${c.stock.ticker}
                  </Link>
                  <span>{new Date(c.createdAt).toLocaleString()}</span>
                  {c.parentId ? <span>(reply)</span> : null}
                  {c.deletedAt ? <span>(deleted)</span> : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-brand-textPrimary">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Likes ({detail.likes.length})
        </h2>
        {detail.likes.length === 0 ? (
          <p className="text-brand-textSecondary">No likes yet.</p>
        ) : (
          <ul className="flex max-h-48 flex-wrap gap-2 overflow-y-auto pr-1">
            {detail.likes.map((l) => (
              <li key={l.id}>
                <Link
                  href={`/s/${encodeURIComponent(l.stock.ticker)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-brand-surface px-3 py-1 font-mono text-xs text-brand-textPrimary hover:border-brand-lime/40"
                  title={`${l.stock.displayName} · ${new Date(l.createdAt).toLocaleString()}`}
                >
                  ${l.stock.ticker}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <StrikeIssueModal
        userId={user.id}
        username={user.username}
        currentActiveStrikes={user.strikes}
        open={strikeModalOpen}
        onClose={() => setStrikeModalOpen(false)}
        onIssued={() => {
          void fetchAll();
        }}
      />
      <BalanceAdjustModal
        userId={user.id}
        username={user.username}
        open={balanceModalOpen}
        onClose={() => setBalanceModalOpen(false)}
        onAdjusted={() => {
          void fetchAll();
        }}
      />
    </main>
  );
}

function Card({
  label,
  value,
  tone = 'neutral',
  subtitle,
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'attention' | 'danger';
  /** Optional small line under the headline value — used by the
   *  Strikes tile to disclose lifetime count without crowding the
   *  primary metric. */
  subtitle?: string;
}): JSX.Element {
  const toneClass =
    tone === 'attention'
      ? 'text-brand-gold'
      : tone === 'danger'
        ? 'text-brand-down'
        : 'text-brand-textPrimary';
  return (
    <div className="rounded-xl border border-border bg-brand-surface p-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className={`mt-1 font-display text-lg ${toneClass}`}>{value}</div>
      {subtitle ? (
        <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          {subtitle}
        </div>
      ) : null}
    </div>
  );
}
