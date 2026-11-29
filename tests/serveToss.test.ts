import { describe, expect, it } from 'vitest';
import { pose } from './fixtures/syntheticPose';
import { serveTossPose, ServeTossTracker } from '../src/kinematics/serveToss';

function frame(timestampMs: number, heightSw?: number) {
  const snapshot = pose(timestampMs);
  if (heightSw === undefined) {
    const worldLandmarks = [...snapshot.worldLandmarks];
    worldLandmarks[15] = { ...worldLandmarks[15]!, visibility: 0, presence: 0 };
    return serveTossPose({ ...snapshot, worldLandmarks });
  }
  const worldLandmarks = [...snapshot.worldLandmarks];
  worldLandmarks[15] = { ...worldLandmarks[15]!, y: -0.4 - heightSw * 0.4 };
  return serveTossPose({ ...snapshot, worldLandmarks });
}

function toss(tracker: ServeTossTracker, startMs: number, peakFrame: number) {
  tracker.begin('left', startMs);
  const heights = [0.25, 0.38, 0.56, 0.76, 0.84, 0.76, 0.62];
  let apex: ReturnType<ServeTossTracker['observe']>;
  for (let index = 0; index < heights.length; index += 1) {
    const timestamp = startMs + index * peakFrame;
    apex = tracker.observe(frame(timestamp, heights[index]));
    if (apex) return apex;
  }
  return undefined;
}

describe('serve toss trajectory', () => {
  it('normalizes the hand height by the observed shoulder width', () => {
    expect(frame(100, 1).hands.left?.heightSw).toBeCloseTo(1, 5);
  });

  it('finds the hand apex between pose frames and learns a per-session fallback', () => {
    const tracker = new ServeTossTracker();
    expect(toss(tracker, 1000, 40)).toMatchObject({ hand: 'left' });
    const beforeLearning = tracker.fallbackIdealHitMs(5000, 773);
    expect(beforeLearning).toBe(5773);

    const second = toss(tracker, 3000, 40);
    expect(second).toBeDefined();
    expect(second!.apexAtMs).toBeGreaterThan(3000);
    expect(second!.apexAtMs).toBeLessThan(3000 + 5 * 40);
    expect(second!.liftDurationMs).toBeGreaterThan(150);
    expect(tracker.fallbackIdealHitMs(5000, 773)).not.toBe(beforeLearning);
  });

  it('does not infer an apex across a tracking gap', () => {
    const tracker = new ServeTossTracker();
    tracker.begin('left', 1000);
    tracker.observe(frame(1000, 0.3));
    tracker.observe(frame(1040, 0.5));
    tracker.observe(frame(1080));
    expect(tracker.observe(frame(1240, 0.3))).toBeUndefined();
  });
});
