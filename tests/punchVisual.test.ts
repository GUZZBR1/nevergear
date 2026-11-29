import { describe, expect, it } from 'vitest';
import { PUNCH_ANIM_S, PUNCH_HOLD_MAX_S, PUNCH_OUT_S, PunchVisual } from '../src/games/boxing/punchVisual';

const STEP_S = 1 / 60;
function run(visual: PunchVisual, seconds: number): number {
  let misses = 0;
  for (let i = 0; i < Math.round(seconds / STEP_S); i += 1) if (visual.advance(STEP_S)) misses += 1;
  return misses;
}

describe('PunchVisual', () => {
  it('holds an unconfirmed glove extended, then returns it as a single miss', () => {
    const visual = new PunchVisual();
    visual.throw('left', true);
    expect(run(visual, 0.3)).toBe(0);
    expect(visual.age('left')).toBeCloseTo(PUNCH_OUT_S);
    expect(visual.active).toBe('left');
    expect(run(visual, PUNCH_HOLD_MAX_S + PUNCH_ANIM_S)).toBe(1);
    expect(visual.active).toBeUndefined();
  });

  it('lands on the extended glove and then retracts without a miss', () => {
    const visual = new PunchVisual();
    visual.throw('right', true);
    run(visual, 0.3);
    expect(visual.land('right')).toBe(false);
    expect(visual.age('right')).toBeCloseTo(PUNCH_OUT_S);
    expect(run(visual, 1)).toBe(0);
    expect(visual.active).toBeUndefined();
  });

  it('throws again for a verdict that arrives after the glove is back', () => {
    const visual = new PunchVisual();
    expect(visual.land('left')).toBe(true);
    expect(visual.age('left')).toBe(0);
  });

  it('keeps both gloves while a fast one-two awaits its confirmations', () => {
    const visual = new PunchVisual();
    visual.throw('left', true);
    run(visual, 0.1);
    visual.throw('right', true);
    expect(visual.held('left')).toBe(true);
    expect(visual.held('right')).toBe(true);
    expect(run(visual, 1)).toBe(2);
  });

  it('shows the hand that landed over a later unconfirmed one', () => {
    const visual = new PunchVisual();
    visual.throw('left', true);
    run(visual, 0.22);
    visual.throw('right', true);
    visual.land('left');
    expect(visual.active).toBe('left');
  });

  it('does not stretch what an observer counts as punching', () => {
    const visual = new PunchVisual();
    visual.throw('left', true);
    run(visual, PUNCH_ANIM_S + STEP_S);
    expect(visual.punching).toBe(false);
    expect(visual.held('left')).toBe(true);
  });
});

describe('PunchVisual rejection', () => {
  it('releases a waiting glove at once, and says whether one was waiting', () => {
    const visual = new PunchVisual();
    visual.throw('left', true);
    run(visual, 0.2);
    expect(visual.miss('left')).toBe(true);
    expect(visual.miss('left')).toBe(false);
    expect(run(visual, PUNCH_ANIM_S)).toBe(0);
    expect(visual.active).toBeUndefined();
  });
});
