import type { PoseSnapshot } from '@nevergear/spatial-core';
import { CadenceTracker, speedFromCadence, type CadenceResult } from './cadenceTracker';
import type { TorsoVerticalSample } from './torsoVertical';

export type LocomotionGait = 'still' | 'walk' | 'run';

export interface RunnerForm {
  verticalBounce01: number;
  lateralSway01: number;
  armSwing01: number;
  kneeLift01: number;
  elbowBend01: number;
  torsoTwist: number;
}

export interface LocomotionReading {
  measuredAtMs: number;
  gait: LocomotionGait;
  cadenceSpm: number;
  cadenceConfidence01: number;
  stepPhaseRad: number;
  step?: 'left' | 'right';
  intensity01: number;
  form: RunnerForm;
  visibility: { torso01: number; arms01: number; legs01: number };
  coasting: boolean;
}

const WALK_MIN_SPM = 40;
const RUN_ENTER_SPM = 138;
const RUN_EXIT_SPM = 128;
const RUN_EXIT_HOLD_MS = 400;
const STILL_HOLD_MS = 500;
const PHASE_DECAY_HALF_LIFE_MS = 250;
const STEP_CORRECTION = 0.35;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** A short circular correction toward the nearest footstep boundary, never a snap across the cycle. */
function correctedTowardStepBoundary(phase: number): number {
  const boundary = Math.round(phase / Math.PI) * Math.PI;
  return phase + (boundary - phase) * STEP_CORRECTION;
}

/**
 * Turns the torso cadence evidence into the game-facing locomotion state: gait, cadence confidence,
 * continuous stride phase, and cadence-led intensity. The analyzer owns no camera or rendering state;
 * every input is the current pose frame plus the shared torso sample.
 */
export class LocomotionAnalyzer {
  private readonly cadenceTracker = new CadenceTracker();
  private gait: LocomotionGait = 'still';
  private gaitSince = Number.NEGATIVE_INFINITY;
  private belowRunSince?: number;
  private stillSince?: number;
  private phase = 0;
  private phaseAtMs?: number;
  private phaseRateSpm = 0;

  update(
    sample: TorsoVerticalSample | undefined,
    _snapshot: PoseSnapshot,
    nowMs: number,
    suspend = false,
  ): { cadence: CadenceResult; reading: LocomotionReading } {
    const cadence = this.cadenceTracker.update(sample, nowMs, suspend);
    this.updateGait(cadence, nowMs);
    this.updatePhase(cadence, nowMs);

    const form: RunnerForm = {
      verticalBounce01: 0,
      lateralSway01: 0,
      armSwing01: 0,
      kneeLift01: 0,
      elbowBend01: 0,
      torsoTwist: 0,
    };
    const cadence01 = speedFromCadence(cadence.cadenceSpm);
    const formPower01 = 0.45 * form.verticalBounce01 + 0.35 * form.armSwing01 + 0.2 * form.kneeLift01;
    const intensity01 = this.gait === 'still' ? 0 : clamp01(cadence01 * (0.85 + 0.3 * formPower01));
    const recentStep = Number.isFinite(cadence.evidence.lastStepAtMs) && nowMs - cadence.evidence.lastStepAtMs <= 600;
    const cadenceConfidence01 = cadence.cadenceSpm <= 0 ? 0 : clamp01(
      0.3
      + (cadence.running || cadence.evidence.walking ? 0.25 : 0)
      + (cadence.evidence.periodic ? 0.2 : 0)
      + (cadence.evidence.knee ? 0.15 : 0)
      + (recentStep ? 0.1 : 0),
    );

    return {
      cadence,
      reading: {
        measuredAtMs: sample?.timestampMs ?? nowMs,
        gait: this.gait,
        cadenceSpm: cadence.cadenceSpm,
        cadenceConfidence01,
        stepPhaseRad: this.phase,
        step: cadence.step,
        intensity01,
        form,
        visibility: { torso01: sample ? 1 : 0, arms01: 0, legs01: 0 },
        coasting: !sample && cadence.cadenceSpm > 0,
      },
    };
  }

  private updateGait(cadence: CadenceResult, nowMs: number): void {
    const spm = cadence.cadenceSpm;
    const runEvidence = cadence.running || (spm >= RUN_ENTER_SPM && (cadence.evidence.periodic || cadence.evidence.knee));
    const walkEvidence = cadence.evidence.walking || (spm >= WALK_MIN_SPM && spm < RUN_ENTER_SPM);
    const movingEvidence = runEvidence || walkEvidence || spm > 0;

    if (runEvidence) {
      this.setGait('run', nowMs);
      this.belowRunSince = this.stillSince = undefined;
      return;
    }
    if (this.gait === 'run') {
      if (!movingEvidence || spm <= 0) {
        this.stillSince ??= nowMs;
        if (nowMs - this.stillSince >= STILL_HOLD_MS) this.setGait('still', nowMs);
        return;
      }
      this.stillSince = undefined;
      if (spm < RUN_EXIT_SPM) {
        this.belowRunSince ??= nowMs;
        if (nowMs - this.belowRunSince >= RUN_EXIT_HOLD_MS) this.setGait('walk', nowMs);
      } else {
        this.belowRunSince = undefined;
      }
      return;
    }
    this.belowRunSince = undefined;
    if (walkEvidence) {
      this.setGait('walk', nowMs);
      this.stillSince = undefined;
      return;
    }
    this.stillSince ??= nowMs;
    if (nowMs - this.stillSince >= STILL_HOLD_MS) this.setGait('still', nowMs);
  }

  private setGait(gait: LocomotionGait, nowMs: number): void {
    if (this.gait === gait) return;
    this.gait = gait;
    this.gaitSince = nowMs;
  }

  private updatePhase(cadence: CadenceResult, nowMs: number): void {
    const previousAt = this.phaseAtMs;
    const dtMs = previousAt === undefined ? 0 : Math.max(0, nowMs - previousAt);
    this.phaseAtMs = nowMs;
    if (dtMs > 0) {
      if (cadence.cadenceSpm > 0) {
        const alpha = 1 - Math.exp(-dtMs / 180);
        this.phaseRateSpm += (cadence.cadenceSpm - this.phaseRateSpm) * alpha;
      } else {
        this.phaseRateSpm *= 0.5 ** (dtMs / PHASE_DECAY_HALF_LIFE_MS);
      }
      if (this.phaseRateSpm > 1) this.phase += Math.PI * (this.phaseRateSpm / 60) * (dtMs / 1000);
    }
    if (cadence.step) this.phase = correctedTowardStepBoundary(this.phase);
  }

  reset(): void {
    this.cadenceTracker.reset();
    this.gait = 'still';
    this.gaitSince = Number.NEGATIVE_INFINITY;
    this.belowRunSince = this.stillSince = this.phaseAtMs = undefined;
    this.phase = 0;
    this.phaseRateSpm = 0;
  }
}
