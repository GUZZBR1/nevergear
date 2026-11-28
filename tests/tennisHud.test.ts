// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameHudState } from '../src/games/core/hud';

type UpdateFn = (dt: number, simulationTimeMs: number, wallTimeMs: number) => void;
const loopState = vi.hoisted(() => ({
  update: undefined as UpdateFn | undefined,
  /** The fake loop's own fixed-step clock, advanced exactly as the real one advances it. */
  clockMs: 0,
}));

vi.mock('../src/games/core/GameLoop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/games/core/GameLoop')>();
  return {
    ...actual,
    GameLoop: class {
      /** Mirrors the real loop's fixed-step clock for HUD rate limiting. */
      get simulationClockMs(): number {
        return loopState.clockMs;
      }
      constructor(...args: unknown[]) {
        const update = args[3] as UpdateFn;
        loopState.update = (dt, simulationTimeMs, wallTimeMs) => {
          loopState.clockMs = simulationTimeMs;
          update(dt, simulationTimeMs, wallTimeMs);
        };
      }
      dispose(): void {}
    },
  };
});

const { TennisGame } = await import('../src/games/tennis/TennisGame');

describe('TennisGame HUD publishing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('publishes once at construction, then only when a value changes', () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const states: GameHudState[] = [];
    const game = new TennisGame(canvas, (state) => {
      states.push(state);
    });

    // The HUD is now computed by the fixed step rather than by a 200 ms timer: an unchanged
    // state is dropped by the publisher, so an idle court never re-renders React.
    for (let frame = 0; frame < 60; frame += 1) loopState.update!(1 / 60, 1000 + frame * (1000 / 60), 1000);
    expect(states).toHaveLength(1);

    // A visible change republishes exactly once, then silence resumes.
    (game as unknown as { status: string }).status = 'Novo status';
    for (let frame = 0; frame < 30; frame += 1) loopState.update!(1 / 60, 2000 + frame * (1000 / 60), 2000);
    expect(states).toHaveLength(2);
    expect(states[1]!.status).toBe('Novo status');
    for (let frame = 0; frame < 60; frame += 1) loopState.update!(1 / 60, 3000 + frame * (1000 / 60), 3000);
    expect(states).toHaveLength(2);

    game.dispose();
    canvas.remove();
  });
});
