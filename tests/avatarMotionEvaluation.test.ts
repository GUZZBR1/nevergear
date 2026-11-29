import { describe, expect, it } from 'vitest';
import {
  arrivalTiming,
  poseAt,
  receivedAt,
  type MotionEvaluationSample,
} from '../src/kinematics/avatarMotionEvaluation';

const samples: MotionEvaluationSample[] = [
  { captureAtMs: 1000, receivedAtMs: null, avatarPose: { lean: 0, drop01: 0 } },
  { captureAtMs: 1100, receivedAtMs: 1170, avatarPose: { lean: 1, drop01: 0.5 } },
];

describe('avatar motion recording evaluation', () => {
  it('leaves callback timing unknown unless a delay or arrival was measured', () => {
    expect(receivedAt(1000, null, undefined)).toBeNull();
    expect(receivedAt(1000, undefined, 70)).toBe(1070);
    expect(receivedAt(1000, 1080, 70)).toBe(1080);
    expect(arrivalTiming(samples)).toEqual({
      status: 'partial',
      timedSamples: 1,
      untimedSamples: 1,
      delaysMs: [70],
    });
  });

  it('keeps untimed poses as interpolation history without using them as arrival samples', () => {
    expect(poseAt(samples, 1050)).toEqual({ lean: 0.5, drop01: 0.25 });
    expect(arrivalTiming(samples.map((sample) => ({ ...sample, receivedAtMs: null }))).status).toBe('unavailable');
  });

  it('does not reuse the last pose as a target after the recording ends', () => {
    expect(poseAt(samples, 1101)).toBeUndefined();
  });
});
