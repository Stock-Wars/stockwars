import { useWindowDimensions } from 'react-native';

/**
 * Layout breakpoint helper.
 *
 *   - `phone`   < 600 px wide  → single-column, full-bleed.
 *   - `tablet`  ≥ 600 px wide  → multi-column / centered content.
 *   - `desktop` ≥ 1024 px wide → reserved for the future web tab.
 *
 * Driven by `useWindowDimensions` (not `Dimensions.get`) so the hook
 * re-fires on iPad split-view / Stage Manager / rotation. Most
 * surfaces just want the boolean `isTablet`; the granular returns
 * are there for the few that care (e.g. a settings page that goes
 * to a sidebar layout at 1024 px).
 *
 * Threshold choice: 600 px is the smallest iPad mini in 1/3 split.
 * iPhone 14 Pro Max (430 pt) lands well below. Means a phone in
 * landscape (≈ 932 pt on Pro Max) DOES become tablet — that's
 * intentional, the user has the real estate for a wider layout.
 */
export type Breakpoint = 'phone' | 'tablet' | 'desktop';

export function useBreakpoint(): {
  width: number;
  height: number;
  bp: Breakpoint;
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  /** Max content width to lock the body to on tablet+. Phones use
   *  full width so this returns `null` there — let callers spread
   *  it as a style only when it's set. */
  contentMaxWidth: number | null;
  /** Suggested column count for any grid surface. Markets, holders,
   *  trade feeds — they all want 1 on phone, 2 on tablet,
   *  3 on desktop. */
  gridColumns: 1 | 2 | 3;
} {
  const { width, height } = useWindowDimensions();
  const bp: Breakpoint = width >= 1024 ? 'desktop' : width >= 600 ? 'tablet' : 'phone';
  const isPhone = bp === 'phone';
  const isTablet = bp === 'tablet';
  const isDesktop = bp === 'desktop';
  const contentMaxWidth = isDesktop ? 960 : isTablet ? 720 : null;
  const gridColumns: 1 | 2 | 3 = isDesktop ? 3 : isTablet ? 2 : 1;
  return {
    width,
    height,
    bp,
    isPhone,
    isTablet,
    isDesktop,
    contentMaxWidth,
    gridColumns,
  };
}
