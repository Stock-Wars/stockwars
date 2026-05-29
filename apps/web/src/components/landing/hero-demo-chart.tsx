'use client';

import {
  candlePriceScaleOptions,
  candlestickSeriesOptions,
  chartLayoutOptions,
  lineSeriesOptions,
  resolveMonoFontFamily,
} from '@/lib/chart-theme';
import {
  CandlestickSeries,
  type IChartApi,
  type ISeriesApi,
  LineSeries,
  type UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import { useEffect, useRef } from 'react';

/**
 * Landing-page demo chart. Renders the SAME `lightweight-charts`
 * surface that real stock pages use, seeded with a deterministic
 * walk that ends on a green tick. Doesn't fetch anything, doesn't
 * subscribe to a socket, doesn't depend on auth — it's a pure visual
 * so the marketing page can show "this is what trading looks like."
 *
 * Kept as a separate component (not the production `<StockChart />`)
 * because the real chart depends on `useAuthedApi` + `useStockLive`
 * which require a Clerk session. Sharing chart-theme constants keeps
 * the visual identical.
 */

export type HeroChartMode = 'candles' | 'line';

// Fewer, fatter candles read better at marketing scale than a dense
// cluster of thin ones. fitContent() below stretches whatever count
// is here across the chart width, so dropping from 36 → 22 roughly
// doubles each candle's pixel width on desktop.
const NUM_CANDLES = 22;
const BUCKET_SECONDS = 5 * 60;

/**
 * Deterministic seeded walk so SSR and hydration paint the same
 * candles. The shape ramps upward overall (conversion-friendly) with
 * realistic intra-bucket volatility. End anchored on a green close so
 * the latest candle reads "up" against the right-axis label.
 */
function buildDemoCandles(): Array<{
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}> {
  const candles: Array<{
    time: UTCTimestamp;
    open: number;
    high: number;
    low: number;
    close: number;
  }> = [];
  // Anchor on a fixed wall-clock so the demo is stable across renders.
  // The actual timestamp doesn't matter — only relative spacing does.
  const lastTime = Math.floor(Date.UTC(2026, 0, 1, 18, 0, 0) / 1000);
  let price = 0.022;
  let seed = 0x5eed51;
  // xorshift32 for cheap deterministic noise. Replaces Math.random()
  // so SSR and client paint identical candle shapes.
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 10_000) / 10_000;
  };
  for (let i = 0; i < NUM_CANDLES; i++) {
    const time = (lastTime - (NUM_CANDLES - 1 - i) * BUCKET_SECONDS) as UTCTimestamp;
    const open = price;
    // Drift up over time so the chart ends materially higher than it
    // started — same conversion shape as the prior SVG version.
    const drift = 0.0009 + rand() * 0.0008;
    const volatility = 0.0014 + rand() * 0.0014;
    const direction = rand() < 0.62 ? 1 : -1;
    const close = Math.max(0.001, open + direction * volatility + drift);
    const high = Math.max(open, close) + rand() * 0.0008;
    const low = Math.max(0.0005, Math.min(open, close) - rand() * 0.0008);
    candles.push({ time, open, high, low, close });
    price = close;
  }
  // Force the final candle green so the hero ends on an up-tick.
  const last = candles[candles.length - 1];
  if (last && last.close <= last.open) {
    last.close = last.open + 0.0012;
    last.high = Math.max(last.high, last.close + 0.0004);
  }
  return candles;
}

export function HeroDemoChart({ mode }: { mode: HeroChartMode }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const candlesRef = useRef<ReturnType<typeof buildDemoCandles>>([]);

  // 1. Build the chart once. Locked to its container size with a
  //    ResizeObserver — same pattern as production stock-chart.tsx.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      ...chartLayoutOptions,
      layout: {
        ...chartLayoutOptions.layout,
        fontFamily: resolveMonoFontFamily(),
      },
      width: container.clientWidth,
      height: container.clientHeight,
      autoSize: false,
      timeScale: {
        ...chartLayoutOptions.timeScale,
        // Marketing chart uses fitContent() instead of the production
        // locked-spacing model, so unlock the floor — otherwise the
        // 8px minBarSpacing from chart-theme keeps candles narrow on
        // wide hero containers.
        minBarSpacing: 0.5,
        rightOffset: 4,
        // No need for the production tick formatter on a marketing
        // surface — the time labels stay generic.
      },
      // No interaction on the marketing chart — it's a visual, not a
      // tool. Disabling these stops the cursor from feeling broken
      // when nothing useful happens on click/scroll.
      handleScroll: false,
      handleScale: false,
    });
    chartRef.current = chart;
    candlesRef.current = buildDemoCandles();

    let rafId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        chart.applyOptions({ width, height });
      });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // 2. (Re)create the series on mode toggle. Removing + adding is the
  //    canonical pattern for switching series type in lightweight-charts.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (seriesRef.current) {
      chart.removeSeries(seriesRef.current);
      seriesRef.current = null;
    }
    const candles = candlesRef.current;
    if (mode === 'candles') {
      const s = chart.addSeries(CandlestickSeries, candlestickSeriesOptions);
      s.setData(candles);
      s.priceScale().applyOptions(candlePriceScaleOptions);
      seriesRef.current = s;
    } else {
      const s = chart.addSeries(LineSeries, lineSeriesOptions);
      s.setData(candles.map((c) => ({ time: c.time, value: c.close })));
      s.priceScale().applyOptions(candlePriceScaleOptions);
      seriesRef.current = s;
    }
    chart.timeScale().fitContent();
  }, [mode]);

  return <div ref={containerRef} className="absolute inset-0" />;
}
