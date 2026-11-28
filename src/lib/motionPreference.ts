import { useEffect, useState } from 'react';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Safe off-device (tests, replays): without `matchMedia` the page is not animating because of a preference. */
export function prefersReducedMotion(): boolean {
  if (typeof globalThis.matchMedia !== 'function') return false;
  return globalThis.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Calls `listener` whenever the player changes the OS-level motion preference. Returns the
 * unsubscribe function. The value is read live at the callback, so a handler only needs to re-read
 * the preference when it fires — there is no second source of truth to keep in sync.
 */
export function onReducedMotionChange(listener: (reduced: boolean) => void): () => void {
  if (typeof globalThis.matchMedia !== 'function') return () => {};
  const query = globalThis.matchMedia(REDUCED_MOTION_QUERY);
  // Older Safari only exposes the deprecated listener list.
  if (typeof query.addEventListener === 'function') {
    const handle = (event: MediaQueryListEvent) => listener(event.matches);
    query.addEventListener('change', handle);
    return () => query.removeEventListener('change', handle);
  }
  const handle = (event: MediaQueryListEvent) => listener(event.matches);
  query.addListener(handle);
  return () => query.removeListener(handle);
}

/** React binding for menus and static UI; the games get the value through `GameEngineHandle`. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => onReducedMotionChange(setReduced), []);
  return reduced;
}
