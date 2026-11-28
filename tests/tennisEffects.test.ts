// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createTennisEffects } from '../src/games/tennis/effects';

const at = { x: 0, y: 1, z: 7 };

describe('createTennisEffects', () => {
  it('holds the picture and punches the view in only on a heavy contact', () => {
    const effects = createTennisEffects(new THREE.Scene(), false);
    const camera = new THREE.PerspectiveCamera();
    effects.impact(at, 0.8);
    expect(effects.hitstopS).toBe(0);
    expect(effects.zoomDeg).toBe(0);

    effects.impact(at, 0.9);
    expect(effects.hitstopS).toBeCloseTo(0.045, 5);
    expect(effects.zoomDeg).toBeCloseTo(2.2, 5);
    effects.step(0.09, undefined, camera);
    expect(effects.hitstopS).toBe(0);
    expect(effects.zoomDeg).toBeCloseTo(1.1, 5);
    effects.step(0.1, undefined, camera);
    expect(effects.zoomDeg).toBe(0);
  });

  it('leaves the view still with reduced motion', () => {
    const effects = createTennisEffects(new THREE.Scene(), true);
    const camera = new THREE.PerspectiveCamera();
    effects.impact(at, 1);
    expect(effects.zoomDeg).toBe(0);
    effects.step(1 / 60, undefined, camera);
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
  });
});
