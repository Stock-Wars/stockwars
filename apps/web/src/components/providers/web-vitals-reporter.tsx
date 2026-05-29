'use client';

import { useReportWebVitals } from 'next/web-vitals';

/**
 * Phase 1 perf investigation: log every Web Vitals + Next.js custom metric to
 * the browser console with a `[nav-perf]` tag. The metrics we care about for
 * page-transition latency are Next.js's custom ones — `Next.js-hydration` and
 * `Next.js-route-change-to-render` in particular — but we forward CWVs (LCP,
 * CLS, INP, FCP, TTFB) too so the operator can see if a slow render shows up
 * as paint or interactivity regressions.
 *
 * Pure instrumentation: no behavior, no side effects, no network calls.
 * Mounted from the root layout so it captures every route change.
 */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    // JSON-stringified so console-text copy/paste keeps the values
    // (a bare object renders as "Object" when copied).
    // eslint-disable-next-line no-console
    console.log(
      '[nav-perf]',
      JSON.stringify({
        name: metric.name,
        value: Math.round(metric.value * 100) / 100,
        id: metric.id,
        // `label` distinguishes Web Vitals (`web-vital`) from Next.js custom
        // entries (`custom`) — the route-change metric arrives as the latter.
        label: metric.label,
        navigationType: metric.navigationType,
      }),
    );
  });
  return null;
}
