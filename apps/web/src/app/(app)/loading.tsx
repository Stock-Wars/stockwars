import { OrbitLoaderInline } from '@/components/orbit-loader';

/**
 * Phase 5a route-segment loader for the (app) group. Renders INSIDE
 * the AppShell (sidebar + universal top bar + bottom tabs stay put)
 * so navigation between in-app routes doesn't blank the chrome the
 * way the root-level `/app/loading.tsx` does. Only the page content
 * area swaps to this skeleton until the new route segment is ready.
 *
 * Pure CSS + a single SVG/animation. No JS, no fetches.
 */
export default function AppGroupLoading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <OrbitLoaderInline />
    </div>
  );
}
