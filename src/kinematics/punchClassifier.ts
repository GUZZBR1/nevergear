import type { PunchKind, PunchMeasurement, PunchTargetZone, PunchTrajectorySample } from '@nevergear/spatial-core';
import { clamp } from './math';
import { PUNCH_THRESHOLDS } from './punchDetector';

interface PunchClassification {
  readonly punchKind: PunchKind;
  readonly targetZone: PunchTargetZone;
  /** Distance to the nearest decision boundary mapped to 0..1; intentionally conservative. */
  readonly confidence01: number;
}

interface ShapeFeatures {
  forwardTravel: number;
  verticalRise: number;
  lateralExcursion: number;
  pathLength: number;
  maxElbowCosine: number;
}

function distance3(
  a: { lateral: number; vertical: number; forward: number },
  b: { lateral: number; vertical: number; forward: number },
): number {
  return Math.hypot(b.lateral - a.lateral, b.vertical - a.vertical, b.forward - a.forward);
}

/** Shape over the outward course in the player's body-relative frame, using the furthest point on any axis. */
function shapeFeatures(measurement: PunchMeasurement): ShapeFeatures {
  const samples = measurement.samples;
  if (samples.length < 2) {
    return {
      forwardTravel: measurement.forwardTravel,
      verticalRise: measurement.verticalRise,
      lateralExcursion: measurement.lateralExcursion,
      pathLength: measurement.pathLength,
      maxElbowCosine: measurement.maxElbowCosine,
    };
  }
  const point = (sample: PunchTrajectorySample) => sample;
  const firstPoint = point(samples[0]!);
  const storedPeakIndex = measurement.motionPeak ? samples.indexOf(measurement.motionPeak) : -1;
  let peakIndex = storedPeakIndex;
  if (peakIndex < 0) {
    let furthestDistance = 0;
    peakIndex = 0;
    for (const [index, sample] of samples.entries()) {
      const current = point(sample);
      const distance = Math.hypot(
        current.lateral - firstPoint.lateral,
        current.vertical - firstPoint.vertical,
        current.forward - firstPoint.forward,
      );
      if (distance > furthestDistance) {
        furthestDistance = distance;
        peakIndex = index;
      }
    }
  }

  let startIndex = peakIndex;
  for (let index = peakIndex - 1; index >= 0; index -= 1) {
    const sample = samples[index]!;
    const next = samples[index + 1]!;
    const samplePoint = point(sample);
    const nextPoint = point(next);
    const sampleRadius = Math.hypot(
      samplePoint.lateral - firstPoint.lateral,
      samplePoint.vertical - firstPoint.vertical,
      samplePoint.forward - firstPoint.forward,
    );
    const nextRadius = Math.hypot(
      nextPoint.lateral - firstPoint.lateral,
      nextPoint.vertical - firstPoint.vertical,
      nextPoint.forward - firstPoint.forward,
    );
    const stillMovingOut = sampleRadius <= nextRadius + 0.05;
    const unExtending =
      (sample.rawElbowCosine ?? sample.elbowCosine) <= (next.rawElbowCosine ?? next.elbowCosine) + 0.1;
    if (!stillMovingOut || !unExtending) break;
    startIndex = index;
  }
  const course = samples.slice(startIndex, peakIndex + 1);
  const first = point(course[0]!);
  let pathLength = 0;
  for (let index = 1; index < course.length; index += 1)
    pathLength += distance3(point(course[index - 1]!), point(course[index]!));
  const lateralValues = course.map((sample) => point(sample).lateral);
  const verticalValues = course.map((sample) => point(sample).vertical);
  // At camera frame rates a noisy radial peak can land on the final retracting sample. The
  // backward bracket then contains one point, which has no shape at all. In that case retain
  // the detector's full-window measurements instead of turning a confirmed direct into zeros.
  if (course.length < 2 || pathLength < 0.02) {
    return {
      forwardTravel: measurement.forwardTravel,
      verticalRise: measurement.verticalRise,
      lateralExcursion: measurement.lateralExcursion,
      pathLength: measurement.pathLength,
      maxElbowCosine: measurement.maxElbowCosine,
    };
  }
  return {
    forwardTravel: Math.max(...course.map((sample) => point(sample).forward)) - first.forward,
    verticalRise: Math.max(...verticalValues) - first.vertical,
    lateralExcursion: Math.max(...lateralValues) - Math.min(...lateralValues),
    pathLength,
    maxElbowCosine: Math.max(...course.map((sample) => sample.rawElbowCosine ?? sample.elbowCosine)),
  };
}

/**
 * Geometry-only first pass. `straight` is deliberately not named jab or cross here: that
 * distinction belongs to the player's stance, learned by the boxing tutorial.
 */
export function classifyPunch(measurement: PunchMeasurement): PunchClassification {
  const shape = shapeFeatures(measurement);
  const path = Math.max(shape.pathLength, 1e-6);
  const forwardShare = shape.forwardTravel / path;
  const verticalShare = shape.verticalRise / path;
  const lateralShare = shape.lateralExcursion / path;

  const uppercutScore = Math.min(shape.verticalRise / 0.18, verticalShare / 0.28);
  const hookBendScore = clamp((0.9 - shape.maxElbowCosine) / 0.35, 0, 1.5);
  const hookScore = Math.min(
    shape.lateralExcursion / 0.2,
    lateralShare / 0.28,
    (1 - forwardShare) / 0.35,
    hookBendScore,
  );
  // The 3D elbow angle is noisy when the fist travels toward a single camera. The detector
  // admits measured extension at 0.2; requiring 0.62 elbow cosine and 0.55 forward share here
  // silently turns those same confirmed jabs into `unknown`. Keep a margin above the detector
  // floor, then require forward travel to dominate lateral and vertical travel so a hook or
  // uppercut does not become a straight just because the elbow estimate is noisy.
  // The same forward floor the detector confirms with, so a confirmed short straight keeps its name.
  const floor = PUNCH_THRESHOLDS.confirmForwardTravel;
  const straightScore = Math.min(shape.forwardTravel / floor, forwardShare / 0.35, shape.maxElbowCosine / 0.3);
  const straightDominates =
    shape.forwardTravel >= Math.max(floor, shape.lateralExcursion * 0.95, shape.verticalRise * 0.95);
  const straight = straightScore >= 1 && straightDominates;

  let punchKind: PunchKind = 'unknown';
  let score = 0;
  if (straight) {
    punchKind = 'straight';
    score = straightScore;
  } else if (uppercutScore >= 1 && uppercutScore >= hookScore) {
    punchKind = 'uppercut';
    score = uppercutScore;
  } else if (hookScore >= 1 && hookScore >= straightScore * 0.8) {
    punchKind = 'hook';
    score = hookScore;
  }

  const height = measurement.contact.vertical;
  let targetZone: PunchTargetZone = 'unknown';
  let targetMargin = 0;
  if (height >= -0.051) {
    targetZone = 'head';
    targetMargin = height + 0.05;
  } else if (height <= -0.3) {
    targetZone = 'body';
    targetMargin = -0.3 - height;
  }

  const confidence01 = clamp(Math.min(score / 1.8, 0.35 + targetMargin * 2, 1));
  return { punchKind, targetZone, confidence01 };
}
