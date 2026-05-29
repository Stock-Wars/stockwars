import { ProfileBadgeGallery } from '@/components/badges/ProfileBadgeGallery';
import { api } from '@/lib/api';
import { siteOriginServer } from '@/lib/site-origin';
import { ApiError, type PublicProfile } from '@stockwars/api-client';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

/**
 * Focused "verifications" view for a single trader. Links from the
 * gallery's Share button — the deep target the badge OG card sends
 * people to. The route exists so the OG has a stable canonical URL
 * to point at; the page itself is just a slimmed-down landing for
 * the gallery component the profile page already renders. The OG
 * image (`opengraph-image.tsx`) is what makes the share land.
 *
 * og:image is auto-injected by Next from the colocated
 * opengraph-image file — same pattern as /s/[ticker] / /u/[username]
 * after the metadata-id hash bug postmortem.
 */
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
  const canonical = `${siteOriginServer()}/u/${encodeURIComponent(profile.username)}/badges`;
  const owned = profile.prestigeBadges.length;
  const description =
    owned === 0
      ? `@${profile.username} has not earned any Stock Wars verifications yet.`
      : `@${profile.username} has earned ${owned} of 5 Stock Wars verifications.`;
  return {
    title: `@${profile.username}'s verifications — Stock Wars`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `@${profile.username}'s verifications`,
      description,
      url: canonical,
      siteName: 'Stock Wars',
      type: 'profile',
    },
    twitter: {
      card: 'summary_large_image',
      title: `@${profile.username}'s verifications`,
      description,
    },
  };
}

export default async function ProfileBadgesPage({
  params,
}: {
  params: { username: string };
}) {
  const profile = await loadProfile(params.username);
  if (!profile) notFound();

  return (
    <main className="container max-w-3xl py-10">
      <ProfileBadgeGallery
        username={profile.username}
        ownedTiers={profile.prestigeBadges}
        initialEffective={profile.effectiveBadge}
      />
    </main>
  );
}
