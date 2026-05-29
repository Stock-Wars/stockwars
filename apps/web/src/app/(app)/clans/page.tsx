import type { Metadata } from 'next';
import { ClansShell } from './clans-shell';

export const metadata: Metadata = {
  title: 'Clans — Stock Wars',
  description: 'VIP-only clans with their own stocks and leaderboards.',
};

export default function ClansPage() {
  return <ClansShell />;
}
