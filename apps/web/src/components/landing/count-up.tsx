'use client';

import { DURATIONS, EASES } from '@/lib/motion';
import { animate, useInView, useMotionValue, useTransform } from 'framer-motion';
import { motion } from 'framer-motion';
import { useEffect, useRef } from 'react';

/**
 * Counts from 0 → `to` once the element scrolls into view. Optional
 * `prefix` / `suffix` for currency / unit framing. Uses the shared
 * motion tokens so durations / eases match the rest of the app.
 *
 * `format` controls how the running value renders. Defaults to
 * `Math.round` so each tick is a whole number — counting up to a
 * stat like "12,847" should never show a 12,846.42-flicker frame.
 */
export function CountUp({
  to,
  prefix = '',
  suffix = '',
  format = (n: number) => Math.round(n).toLocaleString(),
  className,
  durationSeconds = DURATIONS.glacial,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  format?: (n: number) => string;
  className?: string;
  durationSeconds?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const value = useMotionValue(0);
  const display = useTransform(value, (v) => `${prefix}${format(v)}${suffix}`);

  useEffect(() => {
    if (!inView) return;
    const controls = animate(value, to, {
      duration: durationSeconds,
      ease: EASES.standard,
    });
    return () => controls.stop();
  }, [inView, to, durationSeconds, value]);

  return (
    <motion.span ref={ref} className={className}>
      {display}
    </motion.span>
  );
}
