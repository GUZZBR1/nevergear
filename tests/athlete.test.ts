import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createAthlete, createRacket } from '../src/games/tennis/athlete';

const FRAME_S = 1 / 60;

describe('tennis athlete motion', () => {
  it('winds the stride down instead of dropping it in one frame', () => {
    const athlete = createAthlete(0xffffff, 0);
    const leg = athlete.root.children[2]!;
    const stride = Math.PI / 18; // the top of a step
    for (let frame = 0; frame < 60; frame += 1) athlete.animate(stride, 4, 1, 1, 0, undefined, 0, FRAME_S);
    const running = leg.rotation.x;
    expect(running).toBeGreaterThan(0.5);
    athlete.animate(stride, 0, 1, 1, 0, undefined, 0, FRAME_S);
    expect(leg.rotation.x).toBeGreaterThan(running * 0.7);
    for (let frame = 0; frame < 60; frame += 1) athlete.animate(stride, 0, 1, 1, 0, undefined, 0, FRAME_S);
    expect(Math.abs(leg.rotation.x)).toBeLessThan(0.01);
  });

  it('glides the racket back after a stroke instead of snapping', () => {
    const athlete = createAthlete(0xffffff, 0);
    athlete.grip.add(createRacket(0));
    const hand = athlete.grip.parent as THREE.Object3D;
    athlete.animate(0, 0, 0.999, 1, 0, undefined, 0, FRAME_S);
    const followThrough = hand.position.clone();
    athlete.animate(0, 0, 1, 1, 0, undefined, 0, FRAME_S);
    const first = hand.position.distanceTo(followThrough);
    for (let frame = 0; frame < 90; frame += 1) athlete.animate(0, 0, 1, 1, 0, undefined, 0, FRAME_S);
    expect(first).toBeLessThan(hand.position.distanceTo(followThrough) * 0.4);
    expect(hand.position.x).toBeCloseTo(0.46, 2);
  });
});
