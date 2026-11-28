import { describe, expect, it } from 'vitest';
import { createMiiRunner } from '../src/games/athletics/miiRunner';
import { disposeObjectTree } from '../src/games/core/GameLoop';

function rotations(runner: ReturnType<typeof createMiiRunner>): number[] {
  const values: number[] = [];
  runner.root.traverse((part) => values.push(part.rotation.x, part.rotation.y, part.rotation.z));
  return values;
}

describe('athletics runner animation', () => {
  it('gives rivals different strides and blends into a finish pose', () => {
    const short = createMiiRunner(0xff0000, undefined, { accent: 0x0000ff, shoes: 0xffffff, stride: 0.9 });
    const long = createMiiRunner(0xff0000, undefined, { accent: 0x0000ff, shoes: 0xffffff, stride: 1.15 });
    short.animate(1, 0.8, 0);
    long.animate(1, 0.8, 0);
    expect(rotations(short)).not.toEqual(rotations(long));
    const running = rotations(short);
    short.animate(1, 0.8, 0, 1);
    expect(rotations(short)).not.toEqual(running);
    expect(rotations(short).every(Number.isFinite)).toBe(true);
    disposeObjectTree(short.root);
    disposeObjectTree(long.root);
  });
});
