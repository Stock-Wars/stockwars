import type { Metadata } from 'next';
import { ClanSettingsShell } from './clan-settings-shell';

export const metadata: Metadata = {
  title: 'Clan settings — Stock Wars',
};

export default function ClanSettingsPage({ params }: { params: { slug: string } }) {
  return <ClanSettingsShell slug={params.slug} />;
}
