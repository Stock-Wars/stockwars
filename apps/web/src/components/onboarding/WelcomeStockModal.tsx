'use client';

import { useAppPromo } from '@/components/app-promo/AppPromoProvider';
import { ShareButton } from '@/components/sharing/ShareButton';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import type { StockDetailResponse } from '@stockwars/api-client';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * One-shot confetti + share modal that fires the first time the user
 * lands on `/s/<ticker>` straight out of the onboarding tutorial
 * (signalled by `?welcome=1` on the URL). After the user closes it
 * or fires a share, we strip the query param so a refresh or a
 * shared link doesn't re-trigger.
 *
 * Confetti is hand-rolled with framer-motion — zero new dependencies.
 * 30 lime / gold / pink particles fall + drift on mount; the modal
 * stays up until dismissed.
 */
const CONFETTI_COLORS = ['#C4FF00', '#FBBF24', '#34D399', '#FF4D8D', '#60A5FA'] as const;
const CONFETTI_COUNT = 36;

type Particle = {
  id: number;
  left: number;
  delay: number;
  duration: number;
  drift: number;
  color: string;
  size: number;
  rotate: number;
};

function makeParticles(seed: number): Particle[] {
  // Deterministic pseudo-random off a seed so SSR + first-client-render
  // match. The seed is the stockId hash, so two users opening the same
  // share URL get the same particle pattern (still random per stock).
  let state = seed >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
  return Array.from({ length: CONFETTI_COUNT }, (_, i) => ({
    id: i,
    left: rand() * 100,
    delay: rand() * 0.5,
    duration: 1.4 + rand() * 1.4,
    drift: (rand() - 0.5) * 220,
    color: CONFETTI_COLORS[Math.floor(rand() * CONFETTI_COLORS.length)] ?? CONFETTI_COLORS[0],
    size: 6 + Math.floor(rand() * 8),
    rotate: rand() * 720 - 360,
  }));
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export function WelcomeStockModal({ detail }: { detail: StockDetailResponse }) {
  const [open, setOpen] = useState(true);
  const appPromo = useAppPromo();
  const particles = useMemo(() => makeParticles(hashString(detail.stock.id)), [detail.stock.id]);

  // Once the celebration card closes, chain the "get the app" pitch.
  // Stacking them simultaneously would bury the celebration; back-
  // to-back keeps the energy and asks for the install at the
  // highest-pride moment in the funnel. Provider gates re-fires.
  const close = useCallback(() => {
    setOpen(false);
    appPromo.triggerModal('first_stock');
  }, [appPromo]);

  // Strip the `?welcome` query param once the modal is open so a
  // back/forward navigation or a refresh doesn't re-open the modal.
  // history.replaceState avoids triggering Next router events that
  // would refetch the page.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('welcome')) {
      url.searchParams.delete('welcome');
      window.history.replaceState(null, '', url.toString());
    }
  }, []);

  const stockUrl = `${siteOrigin()}/s/${encodeURIComponent(detail.stock.ticker)}`;

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="welcome-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          style={{ backgroundColor: 'rgba(10, 14, 26, 0.7)' }}
          aria-label="First stock created"
        >
          {/* Confetti layer — pointer-events-none so clicks fall
              through to the modal underneath. */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {particles.map((p) => (
              <motion.span
                key={p.id}
                initial={{ y: -40, x: 0, opacity: 0, rotate: 0 }}
                animate={{
                  y: '100vh',
                  x: p.drift,
                  opacity: [0, 1, 1, 0],
                  rotate: p.rotate,
                }}
                transition={{
                  duration: p.duration,
                  delay: p.delay,
                  ease: 'easeIn',
                }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: `${p.left}%`,
                  width: p.size,
                  height: p.size,
                  borderRadius: 2,
                  backgroundColor: p.color,
                  boxShadow: `0 0 8px ${p.color}66`,
                }}
              />
            ))}
          </div>

          {/* Modal card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative z-10 w-full max-w-md rounded-2xl border border-brand-lime/40 bg-brand-surfaceElev p-6 shadow-2xl md:p-8"
            style={{ boxShadow: '0 0 0 2px rgba(196, 255, 0, 0.18), 0 24px 64px rgba(0,0,0,0.6)' }}
          >
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-brand-lime" />
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-brand-lime">
                First stock created
              </span>
            </div>

            <h2 className="mt-3 font-display text-3xl font-bold leading-tight text-brand-textPrimary">
              <span className="text-brand-lime">${detail.stock.ticker}</span> is live.
            </h2>
            <p className="mt-3 font-body text-sm text-brand-textSecondary">
              Your stock is up and tradable. The more friends you bring in, the more action it gets
              — share it now so the line starts moving.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <ShareButton
                size="lg"
                anchor="left"
                message={{
                  context: 'stock',
                  data: {
                    ticker: detail.stock.ticker,
                    change24hBps: null,
                    url: stockUrl,
                  },
                }}
              />
              <Button variant="outline" size="lg" onClick={close}>
                Take a look around
              </Button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
