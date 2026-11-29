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

  it('puts the racket on the left arm and the toss on the right for a left-handed serve', () => {
    const athlete = createAthlete(0xffffff, 0);
    athlete.grips.left.add(createRacket(0));
    const racketArm = athlete.grips.left.parent as THREE.Group;
    const tossArm = athlete.grips.right.parent as THREE.Group;

    athlete.animate(0, 0, 1, -1, 0, 'toss', 0, FRAME_S, 0.6, 'left');

    expect(athlete.grips.left.visible).toBe(true);
    expect(athlete.grips.right.visible).toBe(false);
    expect(racketArm.position.x).toBeLessThan(0);
    expect(racketArm.position.y).toBeCloseTo(0.95, 5);
    expect(tossArm.position.x).toBeGreaterThan(0);
    expect(tossArm.position.y).toBeCloseTo(1.45, 5);
  });

  it.each([-1, 1] as const)('readies a left-handed racket on the side of the incoming ball (%i)', (incomingSide) => {
    const athlete = createAthlete(0xffffff, 0);
    const racketArm = athlete.grips.left.parent as THREE.Group;
    for (let frame = 0; frame < 90; frame += 1) {
      athlete.animate(0, 0, 1, 1, incomingSide, undefined, 0, FRAME_S, 0.6, 'left');
    }

    expect(Math.sign(racketArm.position.x)).toBe(incomingSide);
  });
});
