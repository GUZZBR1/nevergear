import type { CalibrationProfile, Point3, PoseSnapshot } from '@nevergear/spatial-core';
import { EXIT_LANE_SW } from './postureSignals';
import { clamp, distance3, isFinitePoint, landmarkConfidence, median, midpoint } from './math';

const UPPER_CORE = [11, 12] as const;
const MIN_CONFIDENCE = 0.55;
const CORE_WINDOW_MS = 8000;
const MIN_PUBLISH_SPAN_MS = 700;
const MIN_CORE_SAMPLES = 10;
const MAX_CORE_OBSERVATION_GAP_MS = 200;
const MIN_CORE_COVERED_MS = 500;
const CORE_COVERAGE_RATIO = 0.65;
const UPDATE_INTERVAL_MS = 250;
/** Sustained starvation of near-center evidence before the player is treated as relocated, not leaning. */
const CENTER_RELOCATION_MS = 30000;
/** Below this much weighted posture evidence the neutral estimate does not publish — control input is not posture. */
const MIN_CENTER_EVIDENCE = 2;
/** Center-x mode bins in normalized image units — smaller than shoulder-jitter so noise clouds cluster. */
const CENTER_BIN = 0.005;
const CENTER_CLUSTER_RADIUS = 0.01;
const SCALE_ALPHA = 0.02;
const POSE_ALPHA = 0.015;
const CHANGE_POINT_POSE_ALPHA = 0.06;
const CHANGE_POINT_SCALE_ALPHA = 0.08;
const CHANGE_POINT_EVIDENCE_MS = 10000;

interface CoreObservation {
  timestampMs: number;
  confidence: number;
  shoulderWidth: number;
  /** Shoulder-center x in normalized image coordinates — the lateral-control neutral evidence. */
  shoulderCenterX: number;
  /** Image-space shoulder width of the same frame; normalizes center deviations scale-free. */
  imageShoulderWidth: number;
  /**
   * The lateral-control zone when this frame was captured. Admission is a property of the moment the
   * evidence was produced — never of the present — or returning to center would retroactively
   * admit every held-lane sample still inside the rolling window and the mode would chase it.
   */
  lateralZone: -1 | 0 | 1;
}

interface CoreFrameValidity {
  timestampMs: number;
  valid: boolean;
}

function blend(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function confident(point: Point3 | undefined): point is Point3 {
  return isFinitePoint(point) && landmarkConfidence(point) >= MIN_CONFIDENCE;
}

/** Histogram mode followed by a local median; better than a mean when gameplay alternates postures. */
function scalarMode(
  samples: readonly { value: number; confidence: number }[],
  binWidth: number,
  clusterRadius: number,
): { value: number; strength01: number; dispersion: number } | undefined {
  if (!samples.length) return undefined;
  const bins = new Map<number, number>();
  const totalWeight = samples.reduce((sum, sample) => sum + sample.confidence, 0);
  for (const sample of samples) {
    const bin = Math.round(sample.value / binWidth);
    bins.set(bin, (bins.get(bin) ?? 0) + sample.confidence);
  }
  const [bestBin] = [...bins.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const center = bestBin * binWidth;
  // Zero-confidence samples are gated-out control input, not posture: they must not pull the
  // median even when they fall inside the winning bin's image-space cluster.
  const cluster = samples.filter((sample) => sample.confidence > 0 && Math.abs(sample.value - center) <= clusterRadius);
  const value = median(cluster.map((sample) => sample.value));
  const clusterWeight = cluster.reduce((sum, sample) => sum + sample.confidence, 0);
  return {
    value,
    strength01: totalWeight > 0 ? clamp(clusterWeight / totalWeight) : 0,
    dispersion: median(cluster.map((sample) => Math.abs(sample.value - value))),
  };
}

function coveredDurationMs(samples: readonly CoreFrameValidity[], startMs: number, endMs: number): number {
  let covered = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1]!;
    const current = samples[index]!;
    const weight = (previous.valid ? 0.5 : 0) + (current.valid ? 0.5 : 0);
    if (weight === 0) continue;
    const gap = current.timestampMs - previous.timestampMs;
    if (gap <= 0 || gap > MAX_CORE_OBSERVATION_GAP_MS) continue;
    covered += (Math.min(endMs, current.timestampMs) - Math.max(startMs, previous.timestampMs)) * weight;
  }
  return Math.max(0, covered);
}

/** Keep rolling evidence in place: pruning runs on every pose frame, not only on publication. */
function pruneRecent<T extends { timestampMs: number }>(samples: T[], now: number, windowMs: number): void {
  let retained = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]!;
    if (now - sample.timestampMs <= windowMs) {
      if (retained !== index) samples[retained] = sample;
      retained += 1;
    }
  }
  samples.length = retained;
}

/**
 * Implicit, online calibration. Instead of asking for a calibration pose, the estimator treats
 * gameplay itself as a stream of noisy evidence: constant quantities (shoulder width) use robust
 * rolling medians and neutral posture uses temporal consensus/mode estimation. Published
 * references move slowly, so detection uses a stable scale while the model keeps improving
 * invisibly in the background.
 */
export class AdaptiveCalibrator {
  private coreObservations: CoreObservation[] = [];
  private coreFrameValidity: CoreFrameValidity[] = [];
  private published?: CalibrationProfile;
  private lastPublishAt = Number.NEGATIVE_INFINITY;
  private scaleDisagreementSince?: number;
  private poseDisagreementSince?: number;
  private centerStarvedSince?: number;
  private lateralZone: -1 | 0 | 1 = 0;
  private centerBandSw = EXIT_LANE_SW;

  /**
   * Consumes one frame. `lateralZone` is the active lateral-control state machine's zone: it is
   * the only reliable discriminator between stance and control input inside the hysteresis band —
   * while the zone is center, no lateral control is held, so a band displacement must be stance.
   * `centerBandSw` is that machine's return-to-center displacement: boxing's dodge is far tighter.
   */
  update(snapshot: PoseSnapshot, lateralZone: -1 | 0 | 1, centerBandSw = EXIT_LANE_SW): CalibrationProfile | undefined {
    this.centerBandSw = centerBandSw;
    const now = snapshot.timestampMs;
    this.lateralZone = lateralZone;
    const core = this.extractCore(snapshot);
    this.coreFrameValidity.push({ timestampMs: now, valid: core !== undefined });
    if (core) this.coreObservations.push(core);
    this.prune(now);

    if (!this.hasEnoughCore()) return this.published;
    if (now - this.lastPublishAt < UPDATE_INTERVAL_MS) return this.published;

    const estimate = this.estimate(now);
    if (!estimate) return this.published;
    this.published = this.published ? this.blendProfile(this.published, estimate, now) : estimate;
    this.lastPublishAt = now;
    return this.published;
  }

  private extractCore(snapshot: PoseSnapshot): CoreObservation | undefined {
    const image = snapshot.landmarks;
    const world = snapshot.worldLandmarks;
    const imageShoulders = UPPER_CORE.map((index) => image[index]);
    const worldShoulders = UPPER_CORE.map((index) => world[index]);
    if (!imageShoulders.every(confident) || !worldShoulders.every(confident)) return undefined;

    const leftShoulder = image[11]!;
    const rightShoulder = image[12]!;
    const leftHip = image[23];
    const rightHip = image[24];
    const worldLeftShoulder = world[11]!;
    const worldRightShoulder = world[12]!;
    const worldLeftHip = world[23];
    const worldRightHip = world[24];
    const aspect = snapshot.frameHeight / snapshot.frameWidth;
    const imageShoulderWidth = Math.hypot(
      leftShoulder.x - rightShoulder.x,
      (leftShoulder.y - rightShoulder.y) * aspect,
    );
    const shoulderWidth = distance3(worldLeftShoulder, worldRightShoulder);
    if (imageShoulderWidth < 0.03 || shoulderWidth < 0.03) return undefined;
    if (confident(leftHip) && confident(rightHip)) {
      const shoulderCenter = midpoint(leftShoulder, rightShoulder);
      const hipCenter = midpoint(leftHip, rightHip);
      if (Math.abs(hipCenter.y - shoulderCenter.y) < 0.03) return undefined;
    }

    const corePoints: Point3[] = [worldLeftShoulder, worldRightShoulder, leftShoulder, rightShoulder];
    if (confident(worldLeftHip) && confident(worldRightHip) && confident(leftHip) && confident(rightHip)) {
      corePoints.push(worldLeftHip, worldRightHip, leftHip, rightHip);
    }

    return {
      timestampMs: snapshot.timestampMs,
      confidence: landmarkConfidence(...corePoints),
      shoulderWidth,
      shoulderCenterX: (leftShoulder.x + rightShoulder.x) / 2,
      imageShoulderWidth,
      lateralZone: this.lateralZone,
    };
  }

  private prune(now: number): void {
    pruneRecent(this.coreObservations, now, CORE_WINDOW_MS);
    pruneRecent(this.coreFrameValidity, now, CORE_WINDOW_MS);
  }

  private coreCoverage(): { spanMs: number; coveredMs: number; ratio: number } {
    const first = this.coreObservations[0]?.timestampMs ?? 0;
    const last = this.coreObservations.at(-1)?.timestampMs ?? 0;
    const spanMs = Math.max(0, last - first);
    const coveredMs = coveredDurationMs(this.coreFrameValidity, first, last);
    return { spanMs, coveredMs, ratio: spanMs > 0 ? coveredMs / spanMs : 0 };
  }

  private hasEnoughCore(): boolean {
    if (this.coreObservations.length < MIN_CORE_SAMPLES) return false;
    const coverage = this.coreCoverage();
    return (
      coverage.spanMs >= MIN_PUBLISH_SPAN_MS &&
      coverage.coveredMs >= MIN_CORE_COVERED_MS &&
      coverage.ratio >= CORE_COVERAGE_RATIO
    );
  }

  private estimate(now: number): CalibrationProfile | undefined {
    const shoulderWidth = median(this.coreObservations.map((sample) => sample.shoulderWidth));
    if (!Number.isFinite(shoulderWidth) || shoulderWidth <= 0) return undefined;

    const priorCenterX = this.published?.image.shoulderCenterX0;
    // Neutral evidence is posture, never control input: inside an active side lane everything
    // is control and contributes nothing — otherwise a long hold would recentre the reference
    // and the return to center would read as the opposite lane.
    const deviations = this.coreObservations.map((sample) => ({
      sample,
      deviationSw:
        priorCenterX === undefined ? 0 : Math.abs(sample.shoulderCenterX - priorCenterX) / sample.imageShoulderWidth,
    }));
    // The lateral-control zone is the discriminator the bare distance cannot be: inside the hysteresis
    // band (between EXIT and ENTER) a displacement is control input when a lateral control is active,
    // but it is the player's stance when the zone is center — no control was ever entered to hold.
    // Zone-center evidence is therefore admitted at any deviation: transitory dodge frames leak
    // in, but they are brief and symmetric while stance is sustained, and the mode is consensus.
    const isPosture = (deviationSw: number, lateralZone: number) =>
      deviationSw < this.centerBandSw || lateralZone === 0;
    const admitted = deviations.filter(({ sample, deviationSw }) => isPosture(deviationSw, sample.lateralZone)).length;
    // Escape hatch: if almost nothing counts as neutral evidence for a long stretch, the player
    // is not holding a lane — nobody holds one for half a minute — they physically moved, and
    // the gate reference is what is wrong. Admission reopens and the change-point blend hurries.
    const admissionRatio = deviations.length > 0 ? admitted / deviations.length : 1;
    if (priorCenterX === undefined || admissionRatio >= 0.1) this.centerStarvedSince = undefined;
    else this.centerStarvedSince ??= now;
    const relocating = this.centerStarvedSince !== undefined && now - this.centerStarvedSince >= CENTER_RELOCATION_MS;
    const centerSamples = deviations.map(({ sample, deviationSw }) => ({
      value: sample.shoulderCenterX,
      confidence: sample.confidence * (relocating || isPosture(deviationSw, sample.lateralZone) ? 1 : 0),
    }));
    // No posture evidence means no center estimate: with every near-center sample gated out,
    // a zero-weight mode would still report the held lane position as neutral and the blend
    // would chase it. Only the center freezes — scale has its own evidence and keeps publishing.
    // The neutral readiness freezes with the center it describes.
    const centerEvidence = centerSamples.reduce((sum, sample) => sum + sample.confidence, 0);
    const freezeCenter = centerEvidence < MIN_CENTER_EVIDENCE;
    if (freezeCenter && !this.published) return undefined;
    const neutralMode = freezeCenter ? undefined : scalarMode(centerSamples, CENTER_BIN, CENTER_CLUSTER_RADIUS);
    if (!freezeCenter && !neutralMode) return undefined;
    const shoulderCenterX0 = freezeCenter ? this.published!.image.shoulderCenterX0 : neutralMode!.value;

    const coverage = this.coreCoverage();
    const widthMad = median(this.coreObservations.map((sample) => Math.abs(sample.shoulderWidth - shoulderWidth)));
    const scaleDispersion01 = clamp(1 - widthMad / (shoulderWidth * 0.12));
    const localDispersion01 = neutralMode ? clamp(1 - neutralMode.dispersion / 0.02) : 0;
    const freshNeutral01 = neutralMode
      ? clamp(coverage.coveredMs / 2500) *
        clamp(coverage.ratio / CORE_COVERAGE_RATIO) *
        (0.15 + 0.7 * neutralMode.strength01 + 0.15 * localDispersion01)
      : (this.published?.readiness?.neutral01 ?? 0);
    const readiness = {
      scale01:
        clamp(coverage.spanMs / MIN_PUBLISH_SPAN_MS) * clamp(coverage.ratio / CORE_COVERAGE_RATIO) * scaleDispersion01,
      neutral01: freshNeutral01,
    };
    return {
      version: 3,
      completedAtMs: now,
      world: { shoulderWidth },
      image: {
        shoulderCenterX0,
        shoulderWidth0: median(this.coreObservations.map((sample) => sample.imageShoulderWidth)),
      },
      quality: {
        validFrameRatio: clamp(coverage.ratio),
        medianConfidence: median(this.coreObservations.map((sample) => sample.confidence)),
      },
      readiness,
    };
  }

  private blendProfile(current: CalibrationProfile, target: CalibrationProfile, now: number): CalibrationProfile {
    const scaleDelta = Math.abs(target.world.shoulderWidth - current.world.shoulderWidth) / current.world.shoulderWidth;
    const centerDelta = Math.abs(target.image.shoulderCenterX0 - current.image.shoulderCenterX0);
    if (scaleDelta > 0.15) this.scaleDisagreementSince ??= now;
    else this.scaleDisagreementSince = undefined;
    if (centerDelta > 0.015) this.poseDisagreementSince ??= now;
    else this.poseDisagreementSince = undefined;
    const scaleSustained =
      this.scaleDisagreementSince !== undefined && now - this.scaleDisagreementSince >= CHANGE_POINT_EVIDENCE_MS;
    const poseSustained =
      this.poseDisagreementSince !== undefined && now - this.poseDisagreementSince >= CHANGE_POINT_EVIDENCE_MS;
    const scaleAlpha = scaleSustained ? CHANGE_POINT_SCALE_ALPHA : SCALE_ALPHA;
    const poseAlpha = poseSustained ? CHANGE_POINT_POSE_ALPHA : POSE_ALPHA;
    const shoulderWidth = blend(current.world.shoulderWidth, target.world.shoulderWidth, scaleAlpha);
    const shoulderCenterX0 = blend(current.image.shoulderCenterX0, target.image.shoulderCenterX0, poseAlpha);

    return {
      version: 3,
      completedAtMs: now,
      world: { shoulderWidth },
      // The depth reference does not follow the player: see CalibrationProfile.
      image: { shoulderCenterX0, shoulderWidth0: current.image.shoulderWidth0 ?? target.image.shoulderWidth0 },
      quality: target.quality,
      readiness: target.readiness,
    };
  }

  reset(): void {
    this.coreObservations = [];
    this.coreFrameValidity = [];
    this.published = undefined;
    this.lastPublishAt = Number.NEGATIVE_INFINITY;
    this.scaleDisagreementSince = undefined;
    this.poseDisagreementSince = undefined;
    this.centerStarvedSince = undefined;
  }
}
