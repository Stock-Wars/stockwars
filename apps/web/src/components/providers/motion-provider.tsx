'use client';

import { MotionConfig } from 'framer-motion';
import type { ReactNode } from 'react';

/**
 * Wraps the tree with Framer Motion's reduced-motion-aware context.
 *
 * `reducedMotion="user"` — if the user's OS / browser preference is
 * "reduce motion," every transition collapses to instant. Critical
 * for vestibular accessibility; non-negotiable per the polish spec.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
