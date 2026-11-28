export interface TimedValue {
  t: number;
  value: number;
}

export interface PeriodicityOptions {
  /** Maximum lookback window analyzed, in ms. */
  windowMs?: number;
  /** Minimum contiguous time span required before reporting periodicity, in ms. */
  minSpanMs?: number;
  /** Maximum allowed gap between consecutive samples before trimming earlier history, in ms. */
  maxGapMs?: number;
  /** Uniform resampling grid step, in ms (40 Hz = 25 ms). */
  stepMs?: number;
  /** Maximum lag searched to find the true first positive local peak, in ms. */
  maxLagMs?: number;
  /** Minimum negative correlation required for the half-period trough. */
  minTrough?: number;
  /** Minimum normalized autocorrelation at the first positive peak R(T). */
  minR1?: number;
  /** Minimum normalized autocorrelation at the two-step harmonic R(2T), when checked. */
  minR2?: number;
  /** Minimum correlation across each half of the window at lag T, when checked. */
  minHalf?: number;
  /** Whether to require second-harmonic and half-window stationarity checks. */
  checkStationarity?: boolean;
}

export interface PeriodicityResult {
  periodic: boolean;
  periodMs: number;
  regularity: number;
}

const DEFAULT_WINDOW_MS = 1800;
const DEFAULT_MIN_SPAN_MS = 1400;
const DEFAULT_MAX_GAP_MS = 250;
const DEFAULT_STEP_MS = 25;
const DEFAULT_MAX_LAG_MS = 750;
const DEFAULT_MIN_TROUGH = -0.25;
const DEFAULT_MIN_R1 = 0.65;
const DEFAULT_MIN_R2 = 0.58;
const DEFAULT_MIN_HALF = 0.55;
const MIN_SAMPLES = 8;
const EMPTY: PeriodicityResult = { periodic: false, periodMs: 0, regularity: 0 };

function normalizedDot(x: Float64Array, k: number, start: number, end: number): number {
  let dot = 0;
  let e1 = 0;
  let e2 = 0;
  for (let i = start; i < end; i += 1) {
    const a = x[i]!;
    const b = x[i + k]!;
    dot += a * b;
    e1 += a * a;
    e2 += b * b;
  }
  if (e1 < 1e-12 || e2 < 1e-12) return 0;
  return dot / Math.sqrt(e1 * e2);
}

/**
 * Unbiased normalized autocorrelation for irregularly timestamped biomechanical signals.
 *
 * Linearly resamples the contiguous recent tail onto a uniform grid so cadence estimation works
 * identically from 10 fps CPU pipelines to 30 fps webcams with uneven frame timing, then locates
 * the first positive local maximum after a clear negative half-cycle trough using 3-point
 * parabolic interpolation. Finding the true local peak (rather than thresholding inside the band)
 * prevents slow bobs just above `maxPeriodMs` from leaking in on their rising flank.
 */
export function analyzePeriodicity(
  samples: readonly TimedValue[],
  minPeriodMs: number,
  maxPeriodMs: number,
  options: PeriodicityOptions = {},
): PeriodicityResult {
  if (samples.length < MIN_SAMPLES) return EMPTY;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const minSpanMs = options.minSpanMs ?? DEFAULT_MIN_SPAN_MS;
  const maxGapMs = options.maxGapMs ?? DEFAULT_MAX_GAP_MS;
  const dt = options.stepMs ?? DEFAULT_STEP_MS;
  const maxLagMs = options.maxLagMs ?? Math.max(DEFAULT_MAX_LAG_MS, maxPeriodMs * 1.4);
  const minTrough = options.minTrough ?? DEFAULT_MIN_TROUGH;
  const minR1 = options.minR1 ?? DEFAULT_MIN_R1;
  const minR2 = options.minR2 ?? DEFAULT_MIN_R2;
  const minHalf = options.minHalf ?? DEFAULT_MIN_HALF;
  const checkStationarity = options.checkStationarity ?? true;

  const endT = samples[samples.length - 1]!.t;
  const startCutoff = endT - windowMs;
  let first = samples.length - 1;
  while (
    first > 0
    && samples[first - 1]!.t >= startCutoff
    && samples[first]!.t - samples[first - 1]!.t <= maxGapMs
  ) {
    first -= 1;
  }

  const count = samples.length - first;
  const span = endT - samples[first]!.t;
  if (count < MIN_SAMPLES || span < minSpanMs) return EMPTY;

  const n = Math.floor(span / dt) + 1;
  const t0 = endT - (n - 1) * dt;
  const x = new Float64Array(n);
  let cursor = first;
  for (let i = 0; i < n; i += 1) {
    const t = t0 + i * dt;
    while (cursor < samples.length - 2 && samples[cursor + 1]!.t < t) cursor += 1;
    const a = samples[cursor]!;
    const b = samples[cursor + 1]!;
    const frac = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    x[i] = a.value + (b.value - a.value) * frac;
  }

  // Linear detrending removes slow leaning or camera drift before computing lag correlation.
  let sumI = 0;
  let sumY = 0;
  let sumII = 0;
  let sumIY = 0;
  for (let i = 0; i < n; i += 1) {
    const y = x[i]!;
    sumI += i;
    sumY += y;
    sumII += i * i;
    sumIY += i * y;
  }
  const denomLine = n * sumII - sumI * sumI;
  const slope = denomLine > 1e-12 ? (n * sumIY - sumI * sumY) / denomLine : 0;
  const intercept = (sumY - slope * sumI) / n;
  let totalEnergy = 0;
  for (let i = 0; i < n; i += 1) {
    const centered = x[i]! - intercept - slope * i;
    x[i] = centered;
    totalEnergy += centered * centered;
  }
  if (totalEnergy < 1e-12) return EMPTY;

  const maxLag = Math.min(Math.floor(n * 0.72), Math.ceil(maxLagMs / dt));
  if (maxLag < 4) return EMPTY;

  const acf = new Float64Array(maxLag + 1);
  acf[0] = 1;
  for (let k = 1; k <= maxLag; k += 1) {
    const m = n - k;
    let dot = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i < m; i += 1) {
      const a = x[i]!;
      const b = x[i + k]!;
      dot += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    // Reject vanishing energy in either half so a transient pulse cannot correlate with flat noise.
    acf[k] = e1 >= 0.1 * totalEnergy && e2 >= 0.1 * totalEnergy ? dot / Math.sqrt(e1 * e2) : 0;
  }

  // Require a genuine negative half-cycle trough before accepting the first positive peak.
  let troughK = -1;
  let troughVal = 0;
  for (let k = 2; k <= maxLag - 1; k += 1) {
    const value = acf[k]!;
    if (value < troughVal) {
      troughVal = value;
      troughK = k;
    }
    if (troughVal <= minTrough && value > troughVal + 0.05) break;
  }
  if (troughK < 0 || troughVal > minTrough) return EMPTY;

  let peakK = -1;
  const candidatePeakFloor = Math.min(0.5, minR1);
  for (let k = troughK + 1; k < maxLag; k += 1) {
    const value = acf[k]!;
    if (value >= candidatePeakFloor && value >= acf[k - 1]! && value >= acf[k + 1]!) {
      peakK = k;
      break;
    }
  }
  if (peakK < 0) return EMPTY;

  // Parabolic sub-sample peak refinement yields ~2 ms resolution on a 25 ms grid.
  const left = acf[peakK - 1]!;
  const center = acf[peakK]!;
  const right = acf[peakK + 1]!;
  const curvature = left - 2 * center + right;
  const offset = curvature < -1e-9
    ? Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / curvature))
    : 0;
  const periodMs = (peakK + offset) * dt;
  const r1 = center;

  if (periodMs < minPeriodMs || periodMs > maxPeriodMs || r1 < minR1) {
    return { periodic: false, periodMs, regularity: r1 };
  }

  if (!checkStationarity) {
    return { periodic: true, periodMs, regularity: r1 };
  }

  const k2 = Math.round(2 * (peakK + offset));
  const r2 = k2 < n - 8 ? normalizedDot(x, k2, 0, n - k2) : r1;
  const overlap = n - peakK;
  const half = Math.floor(overlap / 2);
  const halfReg = half >= 6
    ? Math.min(normalizedDot(x, peakK, 0, half), normalizedDot(x, peakK, half, overlap))
    : r1;
  const regularity = Math.min(r1, r2, halfReg);
  return {
    periodic: r2 >= minR2 && halfReg >= minHalf,
    periodMs,
    regularity,
  };
}
