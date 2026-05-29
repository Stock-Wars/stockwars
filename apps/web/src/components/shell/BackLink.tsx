import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

/**
 * Subtle pill-shaped back-nav link used on detail / edit pages.
 * Single source of truth so the chrome stays consistent — every
 * page that needs a back arrow renders this component instead of
 * its own ad-hoc text link.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-brand-surface px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:border-brand-lime/40 hover:bg-brand-surfaceElev hover:text-brand-textPrimary"
    >
      <ArrowLeft size={14} strokeWidth={2.25} />
      {label}
    </Link>
  );
}
