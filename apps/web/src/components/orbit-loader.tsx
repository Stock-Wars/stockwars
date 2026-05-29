import styles from './orbit-loader.module.css';

/**
 * Stock Wars orbit loader. Two staggered rings of candles (lime +
 * pink) circling a 3D-perspective orbit. Pure CSS — no JS bundle hit
 * — and self-contained via a CSS module so the class names can't
 * collide with anything else on the page.
 *
 * Direct port of stockwars_loading_orbit_3d_v4.html. Used in four
 * places:
 *  - the route-segment `loading.tsx` (full page)
 *  - the global `<LoadingOverlay />` for in-flight async actions
 *    (Stripe checkout redirects, sign-out, etc.)
 *  - inline `Loading…` fallbacks across page shells (Inline variant)
 *  - small button / badge in-flight indicators (Mini variant)
 *
 * `scale` shrinks the entire orbit uniformly without retuning the
 * 58px radius / 22x66px candle math — the keyframes stay locked,
 * we just scale the wrapper. 1 = natural 180px ring, 0.18 ≈ 32px.
 */
export function OrbitLoader({ scale = 1 }: { scale?: number } = {}) {
  const wrapperStyle =
    scale === 1
      ? undefined
      : {
          // Scale the orbit and collapse the box it occupies so it
          // fits inline (a button, a chip, a list row) without
          // reserving a 180×180 footprint.
          transform: `scale(${scale})`,
          transformOrigin: 'center',
          width: 180 * scale,
          height: 180 * scale,
        };
  return (
    <div className={styles.swl} style={wrapperStyle} aria-hidden>
      <div className={styles.swlOrbit}>
        <Candle tone="g" trail="t4" />
        <Candle tone="g" trail="t3" />
        <Candle tone="g" trail="t2" />
        <Candle tone="g" trail="t1" />
        <Candle tone="g" trail="m" />
        <Candle tone="p" trail="t4" />
        <Candle tone="p" trail="t3" />
        <Candle tone="p" trail="t2" />
        <Candle tone="p" trail="t1" />
        <Candle tone="p" trail="m" />
      </div>
    </div>
  );
}

function Candle({ tone, trail }: { tone: 'g' | 'p'; trail: 'm' | 't1' | 't2' | 't3' | 't4' }) {
  return (
    <div className={`${styles.swlC} ${styles[tone]} ${styles[trail]}`}>
      <div className={styles.wt} />
      <div className={styles.body} />
      <div className={styles.wb} />
    </div>
  );
}

/**
 * Full-screen variant used by `loading.tsx` route segments and by the
 * global loading overlay. Just the orbit, centered on a brand-
 * midnight surface — no text, no chrome.
 */
export function OrbitLoaderFullScreen() {
  return (
    <output
      aria-label="Loading"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-brand-midnight"
    >
      <OrbitLoader />
    </output>
  );
}

/**
 * Inline fallback for sub-page Suspense / loading states. Smaller
 * footprint than the full-screen variant — useful inside section
 * shells where the surrounding chrome should stay visible.
 */
export function OrbitLoaderInline({ className }: { className?: string }) {
  return (
    <output
      aria-label="Loading"
      aria-live="polite"
      className={`flex items-center justify-center py-12 ${className ?? ''}`}
    >
      <OrbitLoader />
    </output>
  );
}

/**
 * Button-scale loader. ~32px diameter — meant to replace "Loading…"
 * text inside pagination "Load more" buttons and similar small
 * action surfaces. Inherits its alignment from the button's flex
 * layout so it slots in where the text was.
 */
export function OrbitLoaderMini({ className }: { className?: string } = {}) {
  return (
    <span
      role="img"
      aria-label="Loading"
      className={`inline-flex items-center justify-center ${className ?? ''}`}
    >
      <OrbitLoader scale={0.18} />
    </span>
  );
}
