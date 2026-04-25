import { api } from '@/lib/api';
import { ApiError, type PublicProfile } from '@stockwars/api-client';
import { CheckCircle2 } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

async function loadProfile(username: string): Promise<PublicProfile | null> {
  try {
    return await api.publicProfile(username);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function generateMetadata({
  params,
}: {
  params: { username: string };
}): Promise<Metadata> {
  const profile = await loadProfile(params.username);
  if (!profile) return { title: 'Trader not found — Stock Wars' };
  return {
    title: `${profile.username}'s Stock Wars Profile`,
    description: `Trader on Stock Wars — joined ${new Date(profile.joinedAt).toDateString()}`,
  };
}

export default async function PublicProfilePage({
  params,
}: {
  params: { username: string };
}) {
  const profile = await loadProfile(params.username);
  if (!profile) notFound();

  return (
    <main className="container py-12">
      <div className="max-w-xl rounded-2xl border border-border bg-brand-surface p-8">
        <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
          Trader
        </div>
        <div className="mb-2 flex items-center gap-2">
          <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
            {profile.username}
          </h1>
          {profile.claimed ? (
            <span
              title="Verified — has email on file"
              className="inline-flex items-center gap-1 rounded-full bg-brand-lime/10 px-2 py-0.5 font-mono text-xs text-brand-lime"
            >
              <CheckCircle2 className="h-3 w-3" />
              verified
            </span>
          ) : null}
        </div>
        <p className="mb-6 font-mono text-xs text-brand-textSecondary">
          Joined {new Date(profile.joinedAt).toDateString()}
        </p>
        <div className="grid grid-cols-2 gap-4">
          <Stat label="Stocks created" value={profile.stats.stocksCreated} />
          <Stat label="Trades made" value={profile.stats.tradesMade} />
        </div>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-brand-surfaceElev p-4">
      <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className="font-display text-2xl font-bold text-brand-textPrimary">{value}</div>
    </div>
  );
}
