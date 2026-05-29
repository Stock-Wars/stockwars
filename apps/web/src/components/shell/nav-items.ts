/**
 * Shared nav definition + active-route matching for Sidebar (desktop)
 * and BottomTabs (mobile). Keeping the list in one file means the
 * two surfaces never drift in their idea of which page is active.
 */

export type NavId =
  | 'markets'
  | 'portfolio'
  | 'create'
  | 'leaderboards'
  | 'clans'
  | 'refer'
  | 'shop'
  | 'notifications';

export type NavItem = {
  id: NavId;
  label: string;
  href: string;
  /**
   * Pathnames whose pages should highlight this nav item. Each entry
   * is a prefix; trailing-slash and exact matches both count. The
   * leftmost match wins so `/markets` doesn't accidentally light up
   * for `/markets-foo`.
   */
  activePrefixes: string[];
};

export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  {
    id: 'markets',
    label: 'Markets',
    href: '/markets',
    activePrefixes: ['/markets', '/s/'],
  },
  {
    id: 'portfolio',
    label: 'Portfolio',
    href: '/portfolio',
    activePrefixes: ['/portfolio'],
  },
  {
    id: 'create',
    label: 'Create',
    href: '/create',
    activePrefixes: ['/create'],
  },
  {
    id: 'leaderboards',
    label: 'Leaderboards',
    href: '/leaderboards',
    activePrefixes: ['/leaderboards'],
  },
  {
    id: 'clans',
    label: 'Clans',
    href: '/clans',
    activePrefixes: ['/clans'],
  },
  {
    id: 'refer',
    label: 'Refer',
    href: '/refer',
    activePrefixes: ['/refer'],
  },
  {
    id: 'shop',
    label: 'Shop',
    href: '/settings/billing',
    // Highlight on the billing page itself. /settings (the index) keeps
    // its own context — we deliberately don't claim every /settings/*
    // route here so the user has a clear sense of where Shop lives.
    activePrefixes: ['/settings/billing'],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    href: '/notifications',
    activePrefixes: ['/notifications'],
  },
];

function pathMatches(pathname: string, prefix: string): boolean {
  if (pathname === prefix) return true;
  // Trailing slash: `/markets` should match `/markets/`. Sub-route:
  // `/markets/foo` should match `/markets`. But `/marketsX` must not.
  if (prefix.endsWith('/')) return pathname.startsWith(prefix);
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function activeNavId(pathname: string | null): NavId | null {
  if (!pathname) return null;
  for (const item of NAV_ITEMS) {
    if (item.activePrefixes.some((p) => pathMatches(pathname, p))) {
      return item.id;
    }
  }
  return null;
}
