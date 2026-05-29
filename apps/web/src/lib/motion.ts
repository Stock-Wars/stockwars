/**
 * Motion design tokens. Pull durations + eases from here so the whole
 * app speaks one motion language — never inline a `duration: 0.27`
 * because someone eyeballed it. Pick the closest standard.
 *
 * Reduced-motion respect is centralized at <MotionConfig> in
 * `motion-provider.tsx` (`reducedMotion="user"`), so individual
 * components don't need to branch on the user's preference.
 */

export const DURATIONS = {
  instant: 0.1, // micro-interactions (button press)
  fast: 0.15, // most UI transitions
  base: 0.2, // modals, dropdowns
  slow: 0.4, // page-level, celebration tail-off
  glacial: 0.8, // counter animations, big reveals
} as const;

export const EASES = {
  standard: [0.4, 0.0, 0.2, 1] as const,
  bouncy: [0.16, 1, 0.3, 1] as const,
  sharp: [0.4, 0.0, 1, 1] as const,
} as const;

export const TRANSITIONS = {
  modal: { duration: DURATIONS.base, ease: EASES.bouncy },
  dropdown: { duration: DURATIONS.fast, ease: EASES.standard },
  tap: { duration: DURATIONS.instant, ease: EASES.standard },
  pageTransition: { duration: DURATIONS.fast, ease: EASES.standard },
} as const;
