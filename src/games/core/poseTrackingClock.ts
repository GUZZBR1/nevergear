/**
 * Ordering guard for pose labels that arrive from two clocks.
 *
 * The perception pipeline pushes `setPoseTracking(label, captureTimeMs)` on every frame, while a
 * plain label reaches the engine from React props or keyboard shims. A retried callback or a React
 * re-render can deliver an older label after a newer one, so the stamped path only accepts a
 * capture time strictly after the last one applied — the same rule the boxing game relies on.
 */
export class PoseTrackingClock {
  private lastAtMs = Number.NEGATIVE_INFINITY;

  /** True when `atMs` is a usable, newer stamp; also records it as applied. */
  accept(atMs: number): boolean {
    if (!Number.isFinite(atMs) || atMs <= this.lastAtMs) return false;
    this.lastAtMs = atMs;
    return true;
  }

  get appliedAtMs(): number {
    return this.lastAtMs;
  }
}
