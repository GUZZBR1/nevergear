import { describe, expect, it } from 'vitest';
import { edgeLane, poke, type Stroller, stepStroller, TRICK_SECONDS } from '../src/components/footerStroll';

describe('footer stroller', () => {
  const lane = [10, 500] as const;
  const fresh = (): Stroller => ({ x: 499, direction: 1, trickFor: TRICK_SECONDS, trick: 'spin', cooldown: 0 });

  it('stays in its lane and turns around', () => {
    const s = fresh();
    stepStroller(s, 1, lane, 1000);
    expect(s).toMatchObject({ x: 500, direction: -1 });
  });

  it('stops to greet a near pointer, then walks on without greeting again at once', () => {
    const s = { ...fresh(), x: 100 };
    stepStroller(s, 0.1, lane, 20);
    expect(s.trickFor).toBe(0);
    for (let i = 0; i < 20; i++) stepStroller(s, 0.1, lane, 20);
    expect(s.trickFor).toBeGreaterThanOrEqual(TRICK_SECONDS);
    expect(s.x).toBeGreaterThan(100);
  });

  it('plays a different trick on each click', () => {
    const s = fresh();
    const played = [0, 1, 2].map(() => {
      poke(s);
      return s.trick;
    });
    expect(played).toEqual(['wave', 'jump', 'spin']);
  });
});

describe('edgeLane', () => {
  it('keeps every walker near its own edge, without overlap', () => {
    const [outer, right, inner] = [0, 1, 2].map((index) => edgeLane(index, 1200, 2));
    expect(outer[1]).toBeLessThan(inner[0]);
    expect(inner[1]).toBeLessThan(240);
    expect(right[0]).toBeGreaterThan(960);
    expect(right[1]).toBeLessThan(1200);
  });

  it('stays out of the middle of a narrow screen', () => {
    expect(edgeLane(0, 360, 1)[1]).toBeLessThan(90);
    expect(edgeLane(1, 360, 1)[0]).toBeGreaterThan(270);
  });
});
