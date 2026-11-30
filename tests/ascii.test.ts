import { describe, expect, it } from 'vitest';
import {
  cellNoise,
  chooseGlyph,
  interpolateInto,
  luminance,
  parseRgb,
  portraitColor,
  smoothstep,
} from '../src/lib/ascii';

describe('ascii helpers', () => {
  it('produces deterministic cell noise inside the unit interval', () => {
    const value = cellNoise(7, 11);
    expect(value).toBe(cellNoise(7, 11));
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
    expect(cellNoise(8, 11)).not.toBe(value);
  });

  it('parses hex and rgb colors with a fallback for malformed input', () => {
    expect(parseRgb('#3366cc')).toEqual([51, 102, 204]);
    expect(parseRgb('rgb(10, 20, 30)')).toEqual([10, 20, 30]);
    expect(parseRgb('not a color')).toEqual([34, 35, 31]);
  });

  it('measures relative luminance and smoothstep interpolation', () => {
    expect(luminance([0, 0, 0])).toBe(0);
    expect(luminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(luminance([255, 0, 0])).toBeCloseTo(0.2126, 4);
    expect(smoothstep(10, 20, 5)).toBe(0);
    expect(smoothstep(10, 20, 15)).toBe(0.5);
    expect(smoothstep(10, 20, 25)).toBe(1);
  });

  it('chooses the glyph whose darkness is nearest the target', () => {
    const glyphs = [
      { character: '#', darkness: 0.9 },
      { character: '+', darkness: 0.6 },
      { character: '.', darkness: 0.1 },
    ];
    expect(chooseGlyph(glyphs, 0.95)?.character).toBe('#');
    expect(chooseGlyph(glyphs, 0.7)?.character).toBe('+');
    expect(chooseGlyph(glyphs, 0.2)?.character).toBe('.');
  });

  it('interpolates bilinearly between neighboring pixels', () => {
    const pixels = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 255, 255, 255, 255]);
    const output = interpolateInto([], pixels, 2, 2, 0.5, 0.5);
    expect(output[0]).toBeCloseTo(138.75, 5);
    expect(output[3]).toBe(255);
  });
});

describe('portraitColor', () => {
  const paper = [255, 255, 255];
  const darkPaper = [0, 0, 0];

  it('uses ink for dark pixels and muted ink for nearly white pixels on light paper', () => {
    expect(portraitColor(0, 0, 0, 'ink', 'muted', paper, false)).toBe('ink');
    expect(portraitColor(250, 250, 250, 'ink', 'muted', paper, false)).toBe('muted');
  });

  it('preserves high-detail blue eyes on light and dark paper', () => {
    expect(portraitColor(50, 80, 120, 'ink', 'muted', paper, true)).toBe('rgb(42, 83, 142)');
    expect(portraitColor(50, 80, 120, 'ink', 'muted', darkPaper, true)).toBe('rgb(136, 181, 241)');
  });

  it('deepens gold and skin tones instead of washing them out on light paper', () => {
    const gold = portraitColor(200, 150, 80, 'ink', 'muted', paper, false);
    const skin = portraitColor(170, 160, 140, 'ink', 'muted', paper, false);
    expect(gold).toMatch(/^rgb\(/);
    expect(skin).toMatch(/^rgb\(/);
    expect(gold).not.toBe('muted');
    expect(skin).not.toBe('muted');
  });

  it('keeps ordinary colors unchanged on dark paper', () => {
    expect(portraitColor(200, 180, 160, 'ink', 'muted', darkPaper, false)).toBe('rgb(200, 180, 160)');
  });
});
