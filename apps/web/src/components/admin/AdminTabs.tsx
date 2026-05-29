'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/reports', label: 'Reports' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/stocks', label: 'Stocks' },
  { href: '/admin/economy', label: 'Economy' },
  { href: '/admin/promotion', label: 'Promotion' },
  { href: '/admin/modlog', label: 'Mod log' },
  { href: '/admin/comments', label: 'Comments' },
] as const;

/**
 * Header strip for every admin page: a "Back to app" jump on the left
 * + tab pills for the admin sections. Wraps on narrow viewports
 * (phone + tablet) and scrolls horizontally as a fallback if the row
 * still overflows. The active pill is highlighted by pathname prefix.
 */
export function AdminTabs(): JSX.Element {
  const pathname = usePathname() ?? '';
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <Link
        href="/markets"
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-brand-surface px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime"
      >
        <ArrowLeft size={12} strokeWidth={2.25} />
        Back to app
      </Link>
      <nav
        aria-label="Admin sections"
        className="-mx-1 flex flex-1 flex-wrap items-center gap-1 overflow-x-auto px-1 stockwars-scroll"
      >
        {TABS.map((t) => {
          const active = t.href === '/admin' ? pathname === '/admin' : pathname.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                active
                  ? 'bg-brand-lime text-brand-midnight'
                  : 'border border-border text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
