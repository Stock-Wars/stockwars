import { OrbitLoaderFullScreen } from '@/components/orbit-loader';

/**
 * Global route-segment loader. Next.js renders this from a React
 * Suspense boundary while a route is loading, then swaps it for the
 * real page once the segment is ready. The orbit-3D animation stands
 * alone on a brand-midnight surface — intentionally nothing else so
 * the loader reads as the brand splash, not a state of an app shell.
 *
 * Pure CSS, no JS work, no extra fetches. Load times are unchanged.
 */
export default function RootLoading() {
  return <OrbitLoaderFullScreen />;
}
