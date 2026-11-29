/**
 * Whether poses are arriving too slowly to read punches. Replays of real sessions lose most
 * punches near 5 per second, so the game sheds scenery and says so well before that. Pure.
 */
/** Smoothed pose interval that counts as slow (under about 8 per second), and as recovered. */
const SLOW_INTERVAL_MS = 125;
const RECOVERED_INTERVAL_MS = 90;
/** How long the rate must stay slow: a hiccup or the first frames say nothing. */
const SLOW_FOR_MS = 3000;
/** A longer hole is a blackout, not the camera's rate. */
const BLACKOUT_MS = 1000;

export class CameraRate {
  private lastAtMs?: number;
  private intervalMs = RECOVERED_INTERVAL_MS;
  private slowForMs = 0;
  slow = false;

  /** Feed the capture time of every pose. */
  sample(atMs: number): void {
    const interval = this.lastAtMs === undefined ? 0 : atMs - this.lastAtMs;
    this.lastAtMs = atMs;
    if (!(interval > 0) || interval > BLACKOUT_MS) return;
    this.intervalMs += (interval - this.intervalMs) * 0.1;
    if (this.intervalMs < RECOVERED_INTERVAL_MS) this.slow = false;
    this.slowForMs = this.intervalMs > SLOW_INTERVAL_MS ? this.slowForMs + interval : 0;
    if (this.slowForMs >= SLOW_FOR_MS) this.slow = true;
  }
}
