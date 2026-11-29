import { describe, expect, it } from 'vitest';
import { quantizedSwingPower, serveFlightSeconds, swingPowerBand } from '../src/games/tennis/swingPower';

describe('swing power bands', () => {
  it('uses three stable intensity bands and clamps invalid peaks safely', () => {
    expect([0.1, 0.5, 0.9].map(swingPowerBand)).toEqual(['light', 'medium', 'strong']);
    expect(swingPowerBand(Number.NaN)).toBe('light');
    expect(quantizedSwingPower(0.5).value01).toBe(0.6);
  });

  it('makes serve pace respond to effort, with timing quality as a separate trim', () => {
    const light = serveFlightSeconds('light', 1);
    const medium = serveFlightSeconds('medium', 1);
    const strong = serveFlightSeconds('strong', 1);
    expect(strong).toBeLessThan(medium);
    expect(medium).toBeLessThan(light);
    expect(serveFlightSeconds('strong', 0)).toBeGreaterThan(strong);
  });
});
