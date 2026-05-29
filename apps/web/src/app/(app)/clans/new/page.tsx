import type { Metadata } from 'next';
import { ClanCreateShell } from './clan-create-shell';

export const metadata: Metadata = {
  title: 'Create a clan — Stock Wars',
};

export default function NewClanPage() {
  return <ClanCreateShell />;
}
