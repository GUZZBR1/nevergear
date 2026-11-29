import { describe, expect, it } from 'vitest';
import { CameraRate } from '../src/games/boxing/cameraRate';

function feed(rate: CameraRate, from: number, intervalMs: number, forMs: number): number {
  let at = from;
  while (at < from + forMs) {
    at += intervalMs;
    rate.sample(at);
  }
  return at;
}

describe('CameraRate', () => {
  it('calls a sustained slow camera slow, and takes it back once it recovers', () => {
    const rate = new CameraRate();
    let at = feed(rate, 0, 180, 1500);
    expect(rate.slow).toBe(false);
    at = feed(rate, at, 180, 6000);
    expect(rate.slow).toBe(true);
    feed(rate, at, 40, 3000);
    expect(rate.slow).toBe(false);
  });

  it('ignores a normal camera and a blackout', () => {
    const rate = new CameraRate();
    const at = feed(rate, 0, 90, 8000);
    rate.sample(at + 5000);
    expect(rate.slow).toBe(false);
  });
});
