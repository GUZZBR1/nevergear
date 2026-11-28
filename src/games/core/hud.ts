/**
 * One short message over the field. Every game numbers its own messages, so the UI can re-key the
 * element and restart the animation; the tone is either a judgement or what the message rewards.
 */
export interface HudFeedback {
  id: number;
  text: string;
  kind: 'hit' | 'clear' | 'coin' | 'good' | 'bad' | 'neutral';
}

export interface GameHudState {
  score: number;
  label: string;
  speed01: number;
  status: string;
  feedback?: HudFeedback;
  /** Large instruction over the court. */
  banner?: { title: string; detail?: string };
  tennis?: {
    points: Readonly<Record<"player" | "opponent", string>>;
    games: Readonly<Record<"player" | "opponent", number>>;
    server: "player" | "opponent";
    winner: "player" | "opponent" | null;
    secondServe: boolean;
    /** The raise-both-hands gesture after the match, 0–1. */
    restart01: number;
  };
}

/**
 * Value equality for plain HUD data: primitives, arrays and nested plain objects.
 * HUD states are small acyclic trees rebuilt on every publish tick, so a direct
 * field-by-field comparison is cheaper than serializing the state to a string
 * just to decide whether anything changed — and it cannot miss a field the way
 * a hand-maintained key string can.
 */
export function hudStatesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!hudStatesEqual(a[i], b[i])) return false;
    return true;
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!Object.hasOwn(b, key) || !hudStatesEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Publishes HUD states only when their value changes, so an idle tick never
 * re-renders React. Each game owns one publisher for its own HUD type.
 */
export interface HudPublisher<T> {
  publish(state: T): void;
}

function snapshotHudValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(snapshotHudValue) as T;
  if (value !== null && typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) copy[key] = snapshotHudValue((value as Record<string, unknown>)[key]);
    return copy as T;
  }
  return value;
}

export function createHudPublisher<T>(onHud: (state: T) => void): HudPublisher<T> {
  let last: T | undefined;
  let hasLast = false;
  return {
    publish(state: T): void {
      if (hasLast && hudStatesEqual(last, state)) return;
      // Keep a value snapshot: neither a consumer nor a caller can mutate the comparison baseline.
      last = snapshotHudValue(state);
      hasLast = true;
      onHud(state);
    },
  };
}
