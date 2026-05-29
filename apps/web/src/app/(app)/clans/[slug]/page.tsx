import { api } from '@/lib/api';
import { siteOriginServer } from '@/lib/site-origin';
import { ApiError, type PublicClan } from '@stockwars/api-client';
import type { Metadata } from 'next';
import { ClanDetailShell } from './clan-detail-shell';

export const dynamic = 'force-dynamic';

async function loadClan(slug: string): Promise<PublicClan | null> {
  try {
    return await api.publicClan(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const clan = await loadClan(params.slug);
  if (!clan) return { title: 'Clan not found — Stock Wars' };
  const canonical = `${siteOriginServer()}/clans/${encodeURIComponent(clan.slug)}`;
  const description =
    clan.description ??
    `${clan.memberCount} member${clan.memberCount === 1 ? '' : 's'} · ${clan.stocksCount} stock${clan.stocksCount === 1 ? '' : 's'}`;
  // og:image is auto-injected by Next from the colocated
  // `opengraph-image.tsx`. See s/[ticker]/page.tsx for the
  // postmortem on why manual overrides 404'd link previewers.
  return {
    title: `${clan.name} — Stock Wars`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${clan.name} on Stock Wars`,
      description,
      url: canonical,
      siteName: 'Stock Wars',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${clan.name} on Stock Wars`,
      description,
    },
  };
}

export default function ClanDetailPage({ params }: { params: { slug: string } }) {
  return <ClanDetailShell slug={params.slug} />;
}
