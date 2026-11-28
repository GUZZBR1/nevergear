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
