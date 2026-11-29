import { describe, expect, it } from 'vitest';
import type { AvatarPose } from '../src/cv/protocol';
import { AvatarPoseMotion } from '../src/kinematics/avatarPoseMotion';

function pose(patch: Partial<AvatarPose> = {}): AvatarPose {
  return {
    lean: 0,
    drop01: 0,
    left: { raise: 0, side: 0, extend01: 0 },
    right: { raise: 0, side: 0, extend01: 0 },
    ...patch,
  };
}

describe('AvatarPoseMotion', () => {
  it('predicts body and wrist position while holding elbow fold between camera poses', () => {
    const motion = new AvatarPoseMotion();
    motion.update(pose(), 0);
    motion.update(
      pose({
        lean: 0.5,
        drop01: 0.5,
        left: { raise: 0.5, side: 0.5, extend01: 0.5 },
      }),
      100,
    );

    const predicted = motion.sample(200)!;
    expect(predicted.lean).toBeCloseTo(0.73, 2);
    expect(predicted.drop01).toBeCloseTo(0.73, 2);
    expect(predicted.left?.raise).toBeCloseTo(0.73, 2);
    expect(predicted.left?.side).toBeCloseTo(0.73, 2);
    expect(predicted.left?.extend01).toBe(0.5);
    expect(predicted.right).toEqual({ raise: 0, side: 0, extend01: 0 });
  });

  it('caps lead, channel speed and output ranges', () => {
    const motion = new AvatarPoseMotion();
    motion.update(pose(), 0);
    motion.update(pose({ lean: 0.1, left: { raise: 1.2, side: 0.9, extend01: 1 } }), 100);

    const predicted = motion.sample(10_000)!;
    expect(predicted.lean).toBeCloseTo(0.155, 3);
    expect(predicted.left?.raise).toBe(1.2);
    expect(predicted.left?.side).toBeCloseTo(1.34, 2);
    expect(predicted.left?.extend01).toBe(1);
  });

  it('suppresses only the first prediction after a channel reverses', () => {
    const motion = new AvatarPoseMotion();
    motion.update(pose(), 0);
    motion.update(pose({ lean: 0.5 }), 100);
    motion.update(pose({ lean: 0.4 }), 200);
    expect(motion.sample(300)?.lean).toBe(0.4);

    motion.update(pose({ lean: 0.3 }), 300);
    expect(motion.sample(400)?.lean).toBeLessThan(0.3);
  });

  it('scales arm extrapolation by the weakest pose confidence', () => {
    const motion = new AvatarPoseMotion();
    motion.update(pose({ left: { raise: 0, side: 0, extend01: 0, confidence01: 0.2 } }), 0);
    motion.update(pose({ left: { raise: 0, side: 0.5, extend01: 0, confidence01: 0.2 } }), 100);
    expect(motion.sample(200)?.left?.side).toBeCloseTo(0.546, 2);
    expect(motion.sample(200)?.left?.confidence01).toBe(0.2);
  });

  it.each([20, 221])('holds across an unusable %i ms sample interval', (intervalMs) => {
    const motion = new AvatarPoseMotion();
    motion.update(pose(), 0);
    motion.update(pose({ lean: 0.5, left: { raise: 0, side: 0.5, extend01: 0 } }), intervalMs);
    expect(motion.sample(intervalMs + 150)).toMatchObject({ lean: 0.5, left: { side: 0.5 } });
  });

  it('copies and clamps incoming controls without changing their owner', () => {
    const motion = new AvatarPoseMotion();
    const input = pose({ lean: 5, drop01: -2, left: { raise: 4, side: -3, extend01: 2, confidence01: 2 } });
    motion.update(input, 100);
    input.left!.raise = -99;
    input.lean = -99;
    expect(motion.sample(100)).toMatchObject({
      lean: 1,
      drop01: 0,
      left: { raise: 1.2, side: -1, extend01: 1, confidence01: 1 },
    });
  });

  it('clears history on absence, reset, malformed body and out-of-order samples', () => {
    const motion = new AvatarPoseMotion();
    motion.update(pose({ lean: 0.25 }), 100);
    expect(motion.update(pose({ lean: 0.9 }), 99)).toBe(false);
    expect(motion.sample(100)).toMatchObject({ lean: 0.25 });
    expect(motion.update(undefined, 110)).toBe(true);
    expect(motion.sample(120)).toBeUndefined();

    motion.update(pose(), 130);
    motion.update(pose({ lean: Number.NaN }), 140);
    expect(motion.sample(140)).toBeUndefined();
    motion.reset();
    expect(motion.update(pose(), 50)).toBe(true);
  });
});
