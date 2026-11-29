import type { Hand, PoseSnapshot } from '@nevergear/spatial-core';
import { landmarkConfidence } from './math';

export interface TossHandSample {
  readonly heightSw: number;
  readonly confidence01: number;
}

export interface TossPoseFrame {
  readonly timestampMs: number;
  readonly hands: Readonly<Record<Hand, TossHandSample | undefined>>;
}

export interface TossApex {
  readonly hand: Hand;
  readonly apexAtMs: number;
  readonly liftDurationMs: number;
}

interface TimedTossSample extends TossHandSample {
  readonly timestampMs: number;
}

interface ActiveToss {
  hand: Hand;
  startedAtMs: number;
  samples: TimedTossSample[];
  completed: boolean;
}

const MIN_SAMPLE_CONFIDENCE = 0.55;
const MAX_SAMPLE_GAP_MS = 150;
const HISTORY_MS = 1000;
/** The rise before the apex and the fall after it must each show within this long. */
const APEX_WINDOW_MS = 500;
const MIN_LIFT_SW = 0.08;
const MIN_APEX_HEIGHT_SW = 0.2;
const MIN_LIFT_DURATION_MS = 150;
const MAX_LIFT_DURATION_MS = 1600;
export const SERVE_CONTACT_AFTER_TOSS_APEX_MS = 120;

/** Converts wrist pose into an up-positive, shoulder-width scale independent of webcam framing. */
export function serveTossPose(snapshot: PoseSnapshot): TossPoseFrame {
  const leftShoulder = snapshot.worldLandmarks[11];
  const rightShoulder = snapshot.worldLandmarks[12];
  const leftWrist = snapshot.worldLandmarks[15];
  const rightWrist = snapshot.worldLandmarks[16];
  const width =
    leftShoulder && rightShoulder
      ? Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y, leftShoulder.z - rightShoulder.z)
      : 0;
  if (!leftShoulder || !rightShoulder || width <= 1e-6) {
    return { timestampMs: snapshot.timestampMs, hands: { left: undefined, right: undefined } };
  }
  const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
  const sample = (wrist: typeof leftWrist): TossHandSample | undefined => {
    if (!wrist) return undefined;
    return {
      heightSw: (shoulderY - wrist.y) / width,
      confidence01: landmarkConfidence(leftShoulder, rightShoulder, wrist),
    };
  };
  return {
    timestampMs: snapshot.timestampMs,
    hands: { left: sample(leftWrist), right: sample(rightWrist) },
  };
}

/**
 * Measures the serving hand's visible lift-and-fall arc. The pose tracker sees the hand rather
 * than the tossed ball, so this is a player-specific timing cue with a fixed post-apex contact
 * offset, not a claim to measure ball release or ball-flight physics.
 */
export class ServeTossTracker {
  private readonly history: Record<Hand, TimedTossSample[]> = { left: [], right: [] };
  private readonly liftDurationsMs: number[] = [];
  private active?: ActiveToss;

  begin(hand: Hand, startedAtMs: number): void {
    this.active = {
      hand,
      startedAtMs,
      samples: contiguousTail(this.history[hand].filter((sample) => sample.timestampMs >= startedAtMs - HISTORY_MS)),
      completed: false,
    };
  }

  /** Suggested ideal time when this toss's pose arc is not measurable. */
  fallbackIdealHitMs(startedAtMs: number, defaultDelayMs: number): number {
    const learnedDelay = median(this.liftDurationsMs);
    return (
      startedAtMs + (learnedDelay === undefined ? defaultDelayMs : learnedDelay + SERVE_CONTACT_AFTER_TOSS_APEX_MS)
    );
  }

  observe(frame: TossPoseFrame): TossApex | undefined {
    for (const hand of ['left', 'right'] as const) {
      const sample = frame.hands[hand];
      if (sample && Number.isFinite(sample.heightSw) && sample.confidence01 >= MIN_SAMPLE_CONFIDENCE) {
        const timed = { ...sample, timestampMs: frame.timestampMs };
        const history = this.history[hand];
        history.push(timed);
        while (history.length && frame.timestampMs - history[0]!.timestampMs > HISTORY_MS) history.shift();
      }
    }

    const active = this.active;
    if (!active || active.completed) return undefined;
    const sample = frame.hands[active.hand];
    const previous = active.samples.at(-1);
    if (!sample || sample.confidence01 < MIN_SAMPLE_CONFIDENCE || !Number.isFinite(sample.heightSw)) {
      if (previous && frame.timestampMs - previous.timestampMs > MAX_SAMPLE_GAP_MS) active.samples.length = 0;
      return undefined;
    }
    const timed = { ...sample, timestampMs: frame.timestampMs };
    if (previous && timed.timestampMs - previous.timestampMs > MAX_SAMPLE_GAP_MS) active.samples.length = 0;
    active.samples.push(timed);
    while (timed.timestampMs - active.samples[0]!.timestampMs > HISTORY_MS) active.samples.shift();

    const apex = findConfirmedApex(active);
    if (!apex) return undefined;
    active.completed = true;
    if (apex.liftDurationMs >= MIN_LIFT_DURATION_MS && apex.liftDurationMs <= MAX_LIFT_DURATION_MS) {
      this.liftDurationsMs.push(apex.liftDurationMs);
      if (this.liftDurationsMs.length > 7) this.liftDurationsMs.shift();
    }
    return { hand: active.hand, ...apex };
  }

  reset(): void {
    this.history.left.length = 0;
    this.history.right.length = 0;
    this.liftDurationsMs.length = 0;
    this.active = undefined;
  }
}

/** Samples after the last tracking hole: nothing before one says how the hand got here. */
function contiguousTail(samples: TimedTossSample[]): TimedTossSample[] {
  let start = samples.length - 1;
  while (start > 0 && samples[start]!.timestampMs - samples[start - 1]!.timestampMs <= MAX_SAMPLE_GAP_MS) start -= 1;
  return samples.slice(Math.max(0, start));
}

/**
 * The highest point of the toss, once the newest sample has dropped clearly below it. Rise and fall
 * are measured over a time window, not between neighbouring frames, so the pose rate does not decide
 * whether a smooth crest counts.
 */
function findConfirmedApex(active: ActiveToss): Omit<TossApex, 'hand'> | undefined {
  const samples = active.samples;
  let index = -1;
  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i]!.timestampMs < active.startedAtMs) continue;
    if (index < 0 || samples[i]!.heightSw > samples[index]!.heightSw) index = i;
  }
  const peak = samples[index];
  const before = samples[index - 1];
  const after = samples[index + 1];
  const latest = samples.at(-1);
  if (!peak || !before || !after || !latest) return undefined;
  const liftDurationMs = peak.timestampMs - active.startedAtMs;
  if (
    liftDurationMs < MIN_LIFT_DURATION_MS ||
    liftDurationMs > MAX_LIFT_DURATION_MS ||
    peak.heightSw < MIN_APEX_HEIGHT_SW ||
    peak.heightSw - latest.heightSw < MIN_LIFT_SW / 2 ||
    latest.timestampMs - peak.timestampMs > APEX_WINDOW_MS
  )
    return undefined;
  const rose = samples.some(
    (sample) =>
      sample.timestampMs < peak.timestampMs &&
      peak.timestampMs - sample.timestampMs <= APEX_WINDOW_MS &&
      peak.heightSw - sample.heightSw >= MIN_LIFT_SW * 0.95,
  );
  if (!rose) return undefined;

  // The vertex of the parabola through the peak and its neighbours gives a sub-frame apex.
  const leadMs = peak.timestampMs - before.timestampMs;
  const lagMs = after.timestampMs - peak.timestampMs;
  const up = peak.heightSw - before.heightSw;
  const down = peak.heightSw - after.heightSw;
  const weight = up * lagMs + down * leadMs;
  const offsetMs = weight > 1e-9 ? (up * lagMs * lagMs - down * leadMs * leadMs) / (2 * weight) : 0;
  const apexAtMs = peak.timestampMs + offsetMs;
  return { apexAtMs, liftDurationMs: Math.max(0, apexAtMs - active.startedAtMs) };
}

function median(values: readonly number[]): number | undefined {
  if (values.length < 2) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
