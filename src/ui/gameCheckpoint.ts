/**
 * What changed between two HUD publishes, as far as a recorded segment cares.
 *
 * The auto-upgrade recorder (`docs/auto-upgrade.md`) cuts a segment whenever this key changes, so
 * the key must move exactly when a unit of play ended: a tennis point, a boxing round, a finished
 * race or match, and a finished training drill. It stays '' while nothing that ends has happened,
 * which is what keeps the first scoreboard publish from sending an empty segment.
 *
 * Pure and HUD-shaped on purpose: the same rule is unit-tested here and applied in `GameCanvas`.
 */
import type { GameHudState, TennisHudState } from '../games/core/hud';

/**
 * The slice of `GameCanvas`'s union this rule reads. `tennis` comes from the typed tennis payload;
 * the rest is composed by the UI exactly as the game unions declare it.
 */
interface CheckpointHud extends GameHudState {
  tennis?: TennisHudState['tennis'];
  athletics?: {
    /** Athletics result, present once the race is over. */
    finished?: unknown;
  };
  boxing?: {
    segmentRound: number;
    winner?: 'player' | 'opponent' | 'draw';
    /** Before the first bell and after any terminal result; a running training drill keeps it false. */
    selectionOpen?: boolean;
    training?: { kind: 'bag' | 'dodge'; score: number };
  };
}

export function checkpointKey(hud: CheckpointHud): string {
  if (hud.boxing?.training) {
    // Training has no rounds: its end is the only thing that can end a segment. The score rides
    // along so a repeated run with a different score is still a new checkpoint.
    const { kind, score } = hud.boxing.training;
    return hud.boxing.selectionOpen ? `training ${kind} ${score}` : '';
  }
  if (hud.tennis) return JSON.stringify([hud.tennis.points, hud.tennis.games, hud.tennis.winner]);
  // `trimEnd` keeps a round without a result byte-identical to the old key: this is a cache key,
  // and changing it for no reason would send one extra segment at the first publish.
  if (hud.boxing) return `${hud.boxing.segmentRound} ${hud.boxing.winner ?? ''}`.trimEnd();
  if (hud.athletics?.finished) return 'finished';
  return '';
}
