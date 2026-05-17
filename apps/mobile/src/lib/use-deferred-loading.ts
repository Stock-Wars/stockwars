import { useEffect, useState } from 'react';

/**
 * Suppress the loading spinner if the load finishes faster than the
 * eye can register the flash. Returns `true` only after `loading` has
 * been `true` continuously for `delayMs` (default 200ms).
 *
 * Why 200ms: that's the Jakob Nielsen "feels instant" threshold —
 * anything shorter and a brief render of the orbit reads as a glitch
 * rather than progress. Anything longer and a 250ms cache hit would
 * silently look frozen before any feedback shows.
 *
 * Resets immediately when `loading` flips back to `false`, so the
 * spinner doesn't linger after data lands inside the delay window.
 */
export function useDeferredLoading(loading: boolean, delayMs = 200): boolean {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!loading) {
      setShow(false);
      return;
    }
    const handle = setTimeout(() => setShow(true), delayMs);
    return () => clearTimeout(handle);
  }, [loading, delayMs]);

  return show;
}
