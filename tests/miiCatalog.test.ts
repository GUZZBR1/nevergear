import { describe, expect, it } from 'vitest';
import { CPU_MIIS, DEFAULT_PLAYER_MII, sanitizeMiiProfile } from '../src/miis/miiCatalog';
import {
  EYE_STYLES,
  EYEBROW_STYLES,
  FACIAL_HAIR_STYLES,
  GLASSES_STYLES,
  HAIR_STYLES,
  HEAD_SHAPES,
  MII_NAME_MAX_LENGTH,
  MOUTH_STYLES,
  NOSE_STYLES,
} from '../src/miis/miiTypes';

describe('miiCatalog', () => {
  it('provides at least 24 valid CPU Miis with case-insensitive unique names', () => {
    expect(CPU_MIIS.length).toBeGreaterThanOrEqual(24);
    expect(CPU_MIIS.length).toBe(30);

    const lowerNames = new Set(CPU_MIIS.map((mii) => mii.name.trim().toLowerCase()));
    expect(lowerNames.size).toBe(CPU_MIIS.length);

    for (const mii of CPU_MIIS) {
      // Enum fields are already constrained by the MiiProfile union types; what types cannot
      // enforce are the hex colours, the name length, and the unit-range body measurements.
      expect(mii.name.trim().length).toBeGreaterThan(0);
      expect(mii.name.length).toBeLessThanOrEqual(MII_NAME_MAX_LENGTH);
      for (const color of [mii.skinTone, mii.hairColor, mii.eyeColor, mii.shirtColor]) {
        expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
      expect(mii.height).toBeGreaterThanOrEqual(0);
      expect(mii.height).toBeLessThanOrEqual(1);
      expect(mii.build).toBeGreaterThanOrEqual(0);
      expect(mii.build).toBeLessThanOrEqual(1);
    }
  });

  it('exercises all Mii Channel trait enums across the CPU roster', () => {
    const checkCoverage = (expected: readonly string[], getter: (m: (typeof CPU_MIIS)[number]) => string) => {
      const seen = new Set(CPU_MIIS.map(getter));
      for (const value of expected) {
        expect(seen.has(value)).toBe(true);
      }
    };

    checkCoverage(HEAD_SHAPES, (m) => m.headShape);
    checkCoverage(HAIR_STYLES, (m) => m.hairStyle);
    checkCoverage(EYEBROW_STYLES, (m) => m.eyebrowStyle);
    checkCoverage(EYE_STYLES, (m) => m.eyeStyle);
    checkCoverage(NOSE_STYLES, (m) => m.noseStyle);
    checkCoverage(MOUTH_STYLES, (m) => m.mouthStyle);
    checkCoverage(FACIAL_HAIR_STYLES, (m) => m.facialHair);
    checkCoverage(GLASSES_STYLES, (m) => m.glasses);
  });

  it('sanitizeMiiProfile clamps numeric bounds, upgrades legacy V1 profiles, and does not mutate input', () => {
    const legacyInput = {
      name: '  Ana Clara Silva Extra  ',
      skinTone: '#E0A370',
      hairStyle: 'bob',
      hairColor: '#A83226',
      eyeStyle: 'wink',
      eyeColor: '#2563EB',
      mouthStyle: 'grin',
      glasses: 'round',
      shirtColor: '#7C3AED',
      height: Number.NaN,
      build: -5,
    };
    const snapshot = structuredClone(legacyInput);
    const sanitized = sanitizeMiiProfile(legacyInput, DEFAULT_PLAYER_MII);

    expect(legacyInput).toEqual(snapshot);
    expect(sanitized.name).toBe('Ana Clara Silv');
    expect(sanitized.height).toBe(DEFAULT_PLAYER_MII.height);
    expect(sanitized.build).toBe(0);
    expect(sanitized.headShape).toBe(DEFAULT_PLAYER_MII.headShape);
    expect(sanitized.eyebrowStyle).toBe(DEFAULT_PLAYER_MII.eyebrowStyle);
    expect(sanitized.noseStyle).toBe(DEFAULT_PLAYER_MII.noseStyle);
    expect(sanitized.facialHair).toBe(DEFAULT_PLAYER_MII.facialHair);
    expect(sanitized.hairStyle).toBe('bob');
    expect(sanitized.height).toBeGreaterThanOrEqual(0);
    expect(sanitized.build).toBeLessThanOrEqual(1);

    expect(sanitizeMiiProfile(null, DEFAULT_PLAYER_MII)).toEqual(DEFAULT_PLAYER_MII);
    expect(sanitizeMiiProfile([1, 2, 3], DEFAULT_PLAYER_MII)).toEqual(DEFAULT_PLAYER_MII);
  });
});
