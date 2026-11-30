import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPlayerMii, MII_STYLE_COUNT, normalizeMiiFaceSpec, savePlayerMii } from '../src/mii/miiSpec';
import { FACE_SLIDERS, FACE_STYLES } from '../src/miis/faceLabels';
import { CPU_MIIS, DEFAULT_PLAYER_MII } from '../src/miis/miiCatalog';
import { HAIR_COLORS } from '../src/miis/miiTypes';
import { faceFromProfile, loadSiteMii, saveSiteMii, siteMiiFromProfile } from '../src/miis/siteMii';

function stubStorage() {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
}

describe('Mii shared between the site and games', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the face saved by the site is the one loaded by the games, and vice versa', () => {
    stubStorage();
    const mii = { ...siteMiiFromProfile(CPU_MIIS[3]), name: 'Ana' };
    const saved = saveSiteMii(mii);
    expect(saved.persisted).toBe(true);
    expect(loadPlayerMii()).toEqual(mii.face);
    savePlayerMii({ ...mii.face, hair: 11 });
    expect(loadSiteMii()).toMatchObject({ name: 'Ana', shirtColor: mii.shirtColor, face: { hair: 11 } });
  });

  it('reports persisted false when storage throws, while the face still survives in memory', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('denied');
      },
    });
    const saved = saveSiteMii({ ...siteMiiFromProfile(CPU_MIIS[3]), name: 'Ana' });
    expect(saved.persisted).toBe(false);
    expect(loadPlayerMii()).toEqual(saved.mii.face);
  });

  it('converts the entire cast into valid faces', () => {
    for (const profile of CPU_MIIS) {
      const { face } = siteMiiFromProfile(profile);
      expect(normalizeMiiFaceSpec(face)).toEqual(face);
    }
  });

  it('maps every catalog hair color onto a distinct face palette index', () => {
    // Regression: the palette used to lack blonde and gray, collapsing 8 catalog colors onto 6.
    const indices = HAIR_COLORS.map((hairColor) => faceFromProfile({ ...DEFAULT_PLAYER_MII, hairColor }).hairColor);
    expect(new Set(indices).size).toBe(HAIR_COLORS.length);
  });

  it('maps classic and flat eyebrows onto different brow styles', () => {
    // Regression: both used to collapse onto index 1, so the choice changed nothing in-game.
    const classic = faceFromProfile({ ...DEFAULT_PLAYER_MII, eyebrowStyle: 'classic' }).brows;
    const flat = faceFromProfile({ ...DEFAULT_PLAYER_MII, eyebrowStyle: 'flat' }).brows;
    expect(flat).not.toBe(classic);
  });

  it('has a name for every style and uses only existing controls', () => {
    for (const [key, , names] of FACE_STYLES) expect(names).toHaveLength(MII_STYLE_COUNT[key]);
    const face = siteMiiFromProfile(CPU_MIIS[0]).face;
    for (const [key, , min, max] of FACE_SLIDERS) {
      expect(normalizeMiiFaceSpec({ ...face, [key]: min })[key]).toBeGreaterThanOrEqual(min);
      expect(normalizeMiiFaceSpec({ ...face, [key]: max })[key]).toBeLessThanOrEqual(max);
    }
  });
});
