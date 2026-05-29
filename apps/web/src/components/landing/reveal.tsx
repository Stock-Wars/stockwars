'use client';

import { DURATIONS, EASES } from '@/lib/motion';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

/**
 * Tiny wrapper that fires a fade-up the first time the element
 * scrolls into view. Used everywhere on the landing page so each
 * section feels deliberate as the user scrolls — without paying
 * the "this animates every time you scroll past it" tax.
 *
 * `delay` lets a sibling stagger relative to the section header
 * (e.g. cards that follow a section title). Default is zero so
 * the element animates the moment it crosses the viewport.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  id,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  id?: string;
}) {
  return (
    <motion.div
      id={id}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: DURATIONS.slow, ease: EASES.bouncy, delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
