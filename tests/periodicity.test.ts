import { describe, expect, it } from 'vitest';
import { analyzePeriodicity, type TimedValue } from '../src/kinematics/periodicity';

function collect(gen: (t: number) => number, steps: readonly number[], untilMs = 5000): TimedValue[] {
  const out: TimedValue[] = [];
  let t = 0;
  let i = 0;
  while (t <= untilMs) {
    out.push({ t, value: gen(t) });
    t += steps[i % steps.length]!;
    i += 1;
  }
  return out;
}

describe('unbiased normalized autocorrelation periodicity', () => {
  it.each([
    ['480 ms jog at 20 fps', 480, [50]],
    ['470 ms jog at 30 fps', 470, [33]],
    ['350 ms run at 10 fps CPU rate', 350, [100]],
    ['240 ms fast jog on uneven ~18 fps frames', 240, [36, 54, 48, 74, 62]],
    ['200 ms fast-feet sprint (300 spm)', 200, [33]],
  ] as const)('accurately detects %s', (_label, periodMs, steps) => {
    const samples = collect((t) => Math.sin((2 * Math.PI * t) / periodMs), steps, 3000);
    const result = analyzePeriodicity(samples, 185, 495);
    expect(result.periodic).toBe(true);
    expect(Math.abs(result.periodMs - periodMs)).toBeLessThan(8);
    expect(result.regularity).toBeGreaterThan(0.8);
  });

  it('survives a shallow/missed peak every third stride', () => {
    const periodMs = 350;
    const samples = collect(
      (t) => (Math.floor(t / periodMs) % 3 === 2 ? 0.35 : 1) * Math.sin((2 * Math.PI * t) / periodMs),
      [33],
      3500,
    );
    const result = analyzePeriodicity(samples, 185, 495);
    expect(result.periodic).toBe(true);
    expect(Math.abs(result.periodMs - periodMs)).toBeLessThan(10);
  });

  it.each([
    ['511 ms slow bob on uneven frames', 511, [36, 54, 48, 74, 62]],
    ['524 ms slow bob at 20 fps', 524, [50]],
    ['800 ms slow bob at 30 fps', 800, [33]],
  ] as const)('rejects %s without flank leakage into the running band', (_label, periodMs, steps) => {
    const samples = collect((t) => Math.sin((2 * Math.PI * t) / periodMs), steps, 5000);
    for (let end = 16; end <= samples.length; end += 1) {
      expect(analyzePeriodicity(samples.slice(0, end), 185, 495).periodic).toBe(false);
    }
  });

  it('rejects arrhythmic flickers, single pulses, and flat signals', () => {
    const flicker = collect((t) => (t % 1900 < 500 ? Math.sin((2 * Math.PI * 2.5 * t) / 1000) : 0), [33], 6000);
    for (let end = 16; end <= flicker.length; end += 1) {
      expect(analyzePeriodicity(flicker.slice(0, end), 185, 495).periodic).toBe(false);
    }
    const pulse = collect((t) => (t > 1200 && t < 1600 ? Math.sin((Math.PI * (t - 1200)) / 400) : 0), [33], 3000);
    expect(analyzePeriodicity(pulse, 185, 495).periodic).toBe(false);
    const flat = collect(() => 0.42, [33], 3000);
    expect(analyzePeriodicity(flat, 185, 495).periodic).toBe(false);
  });

  it('breaks across tracking gaps larger than maxGapMs instead of interpolating across dead air', () => {
    const before = collect((t) => Math.sin((2 * Math.PI * t) / 350), [33], 2000);
    const after = collect((t) => Math.sin((2 * Math.PI * t) / 350), [33], 800).map((s) => ({
      t: s.t + 2600,
      value: s.value,
    }));
    // After the 600 ms gap only 800 ms of contiguous signal remains (< 1400 ms minSpanMs).
    expect(analyzePeriodicity([...before, ...after], 185, 495).periodic).toBe(false);
  });
});
