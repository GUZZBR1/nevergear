import type { ContinuousControls } from '@nevergear/spatial-core';

type AvatarPose = NonNullable<ContinuousControls['avatar']>;

export interface MotionEvaluationSample {
  captureAtMs: number;
  receivedAtMs: number | null;
  avatarPose: AvatarPose | null;
}

export type ArrivalTimingStatus = 'available' | 'partial' | 'unavailable';

/** Uses measured arrival time first, then a measured delay, and preserves unknown timing as null. */
export function receivedAt(
  captureAtMs: number,
  recordedReceivedAtMs: number | null | undefined,
  delayMs: unknown,
): number | null {
  if (typeof recordedReceivedAtMs === 'number' && Number.isFinite(recordedReceivedAtMs)) return recordedReceivedAtMs;
  return typeof delayMs === 'number' && Number.isFinite(delayMs) ? captureAtMs + delayMs : null;
}

/** Missing callback times stay missing; capture time is not a substitute arrival measurement. */
export function arrivalTiming(samples: readonly MotionEvaluationSample[]): {
  status: ArrivalTimingStatus;
  timedSamples: number;
  untimedSamples: number;
  delaysMs: number[];
} {
  const delaysMs = samples.flatMap(({ captureAtMs, receivedAtMs }) =>
    receivedAtMs === null || !Number.isFinite(receivedAtMs) ? [] : [receivedAtMs - captureAtMs],
  );
  const untimedSamples = samples.length - delaysMs.length;
  return {
    status: delaysMs.length === 0 ? 'unavailable' : untimedSamples === 0 ? 'available' : 'partial',
    timedSamples: delaysMs.length,
    untimedSamples,
    delaysMs,
  };
}

/** Interpolates only between recorded poses; a callback after the clip has no measured target. */
export function poseAt(samples: readonly MotionEvaluationSample[], atMs: number): AvatarPose | undefined {
  const afterIndex = samples.findIndex(({ captureAtMs }) => captureAtMs >= atMs);
  if (afterIndex < 0) return undefined;
  const after = samples[afterIndex]!;
  if (after.captureAtMs === atMs) return after.avatarPose ?? undefined;
  if (afterIndex === 0) return undefined;

  const before = samples[afterIndex - 1]!;
  if (!before.avatarPose || !after.avatarPose) return undefined;
  const spanMs = after.captureAtMs - before.captureAtMs;
  if (spanMs <= 0 || spanMs > 220) return undefined;
  const ratio = (atMs - before.captureAtMs) / spanMs;
  const pose: AvatarPose = {
    lean: lerp(before.avatarPose.lean, after.avatarPose.lean, ratio),
    drop01: lerp(before.avatarPose.drop01, after.avatarPose.drop01, ratio),
  };
  for (const hand of ['left', 'right'] as const) {
    const beforeArm = before.avatarPose[hand];
    const afterArm = after.avatarPose[hand];
    if (!beforeArm || !afterArm) continue;
    pose[hand] = {
      raise: lerp(beforeArm.raise, afterArm.raise, ratio),
      side: lerp(beforeArm.side, afterArm.side, ratio),
      extend01: lerp(beforeArm.extend01, afterArm.extend01, ratio),
      ...(beforeArm.confidence01 === undefined || afterArm.confidence01 === undefined
        ? {}
        : { confidence01: lerp(beforeArm.confidence01, afterArm.confidence01, ratio) }),
    };
  }
  return pose;
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}
