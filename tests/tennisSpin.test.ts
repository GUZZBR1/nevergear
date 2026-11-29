import { describe, expect, it } from 'vitest';
import { advanceBall, createBall, solveOutgoing } from '../src/games/tennis/ballistics';

describe('tennis spin physics', () => {
  it('keeps flat-ball motion identical and makes topspin dip more than slice', () => {
    const position = { x: 0, y: 1, z: 2 };
    const velocity = { x: 0, y: 2, z: -12 };
    const legacy = advanceBall(createBall(position, velocity, 'player'), 0.3);
    const flat = advanceBall(createBall(position, velocity, 'player', 0), 0.3);
    const top = advanceBall(createBall(position, velocity, 'player', 1), 0.3);
    const slice = advanceBall(createBall(position, velocity, 'player', -1), 0.3);

    expect(flat).toEqual(legacy);
    expect(top.position.y).toBeLessThan(flat.position.y);
    expect(slice.position.y).toBeGreaterThan(flat.position.y);
  });

  it('changes both forward speed and rebound height at the bounce', () => {
    const initial = { x: 0, y: 0.1, z: 1 };
    const velocity = { x: 0, y: -1, z: -10 };
    const top = advanceBall(createBall(initial, velocity, 'player', 1), 0.15);
    const slice = advanceBall(createBall(initial, velocity, 'player', -1), 0.15);

    expect(top.bounces).toBe(1);
    expect(slice.bounces).toBe(1);
    expect(top.velocity.z).toBeLessThan(slice.velocity.z);
    expect(top.velocity.y).toBeLessThan(slice.velocity.y);
    expect(top.spin01).toBeGreaterThan(0);
    expect(top.spin01).toBeLessThan(1);
  });

  it('solves a spin-adjusted flight to the target landing time', () => {
    const from = { x: 0, y: 1.1, z: 7.2 };
    const target = { x: -1, z: -8 };
    const duration = 0.9;
    const velocity = solveOutgoing(from, target, duration, undefined, 1);
    const landed = advanceBall(createBall(from, velocity, 'player', 1), duration);

    expect(landed.position.x).toBeCloseTo(target.x, 8);
    expect(landed.position.z).toBeCloseTo(target.z, 8);
    expect(landed.position.y).toBeCloseTo(0, 8);
  });
});
