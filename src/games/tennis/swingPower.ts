/** Coarse control bands keep one-frame wrist-speed peaks from becoming false precision. */
export type SwingPowerBand = 'light' | 'medium' | 'strong';

const MEDIUM_POWER_AT = 1 / 3;
const STRONG_POWER_AT = 2 / 3;

export function swingPowerBand(power01: number): SwingPowerBand {
  const power = Number.isFinite(power01) ? Math.max(0, Math.min(1, power01)) : 0;
  if (power < MEDIUM_POWER_AT) return 'light';
  if (power < STRONG_POWER_AT) return 'medium';
  return 'strong';
}

/** Representative values used by game physics after classification. */
export function swingPowerForBand(band: SwingPowerBand): number {
  switch (band) {
    case 'light':
      return 0.2;
    case 'medium':
      return 0.6;
    case 'strong':
      return 1;
  }
}

export function quantizedSwingPower(power01: number): { band: SwingPowerBand; value01: number } {
  const band = swingPowerBand(power01);
  return { band, value01: swingPowerForBand(band) };
}

/** Serve pace uses stable effort bands, then timing quality trims that pace continuously. */
export function serveFlightSeconds(band: SwingPowerBand, quality01: number): number {
  const baseFlightSeconds = band === 'strong' ? 0.64 : band === 'medium' ? 0.8 : 0.96;
  const quality = Number.isFinite(quality01) ? Math.max(0, Math.min(1, quality01)) : 0;
  return baseFlightSeconds * (1 + 0.2 * (1 - quality));
}
