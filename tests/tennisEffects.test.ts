// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createTennisEffects } from '../src/games/tennis/effects';

function trailMeshes(scene: THREE.Scene): THREE.Mesh[] {
  return scene.children.filter(
    (object): object is THREE.Mesh => object instanceof THREE.Mesh && object.geometry.type === 'SphereGeometry',
  );
}

describe('tennis effects quality tiers', () => {
  it('shortens or disables the ball trail at lower render quality and restores it at full quality', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const effects = createTennisEffects(scene);
    const ball = new THREE.Vector3(1, 2, 3);
    const trail = trailMeshes(scene);

    for (let frame = 0; frame < 20; frame += 1) effects.step(1 / 60, ball, camera);
    expect(trail.filter((dot) => dot.visible)).toHaveLength(9);

    effects.setQuality(1);
    effects.step(1 / 60, ball, camera);
    expect(trail.filter((dot) => dot.visible)).toHaveLength(5);

    effects.setQuality(2);
    effects.step(1 / 60, ball, camera);
    expect(trail.filter((dot) => dot.visible)).toHaveLength(0);

    effects.setQuality(0);
    for (let frame = 0; frame < 20; frame += 1) effects.step(1 / 60, ball, camera);
    expect(trail.filter((dot) => dot.visible)).toHaveLength(9);
  });
});

const at = { x: 0, y: 1, z: 7 };

describe('createTennisEffects', () => {
  it('holds the picture and punches the view in only on a heavy contact', () => {
    const effects = createTennisEffects(new THREE.Scene());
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
    const effects = createTennisEffects(new THREE.Scene());
    effects.setReducedMotion(true);
    const camera = new THREE.PerspectiveCamera();
    effects.impact(at, 1);
    expect(effects.zoomDeg).toBe(0);
    effects.step(1 / 60, undefined, camera);
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
  });
});
