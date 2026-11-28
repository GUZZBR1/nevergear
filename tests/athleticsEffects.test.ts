import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RaceEffects } from '../src/games/athletics/raceEffects';
import { disposeObjectTree } from '../src/games/core/GameLoop';

const runner = (phase: number, speed = 5) => ({ x: 4, z: 8, phase, speed });
function visible(effects: RaceEffects): number {
  const positions = effects.points.geometry.getAttribute('position');
  let count = 0;
  for (let i = 0; i < positions.count; i += 1) if (positions.getY(i) > -999) count += 1;
  return count;
}

describe('athletics effects', () => {
  it('emits bounded footfalls only during a race and fades them out', () => {
    const scene = new THREE.Scene();
    const effects = new RaceEffects(scene);
    effects.update(1 / 60, false, [runner(0)], false);
    effects.update(1 / 60, false, [runner(Math.PI)], false);
    expect(visible(effects)).toBe(0);
    effects.update(1 / 60, true, [runner(Math.PI * 2)], false);
    expect(visible(effects)).toBe(2);
    effects.update(1, true, [runner(Math.PI * 2)], false);
    expect(visible(effects)).toBe(0);
    disposeObjectTree(scene);
  });

  it('celebrates the finish once and reduces rival footfalls at low quality', () => {
    const scene = new THREE.Scene();
    const effects = new RaceEffects(scene);
    effects.setQuality(2);
    effects.update(1 / 60, true, [runner(0), runner(0)], false);
    effects.update(1 / 60, true, [runner(Math.PI), runner(Math.PI)], true);
    expect(visible(effects)).toBe(18);
    effects.update(1 / 60, false, [runner(Math.PI), runner(Math.PI)], true);
    expect(visible(effects)).toBe(18);
    effects.update(2, false, [runner(Math.PI), runner(Math.PI)], true);
    expect(visible(effects)).toBe(0);
    disposeObjectTree(scene);
  });
});
