'use client';

import { TRANSITIONS } from '@/lib/motion';
import { AnimatePresence, motion } from 'framer-motion';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Soft fade + 4px y-shift between (app) routes. `mode="wait"` keeps
 * the previous page mounted until its exit completes, so two pages
 * never blur over each other. Marketing pages live outside this
 * group and stay on the browser default.
 */
export function PageTransitionShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={TRANSITIONS.pageTransition}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
