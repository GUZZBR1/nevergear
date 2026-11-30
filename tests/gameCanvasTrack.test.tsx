// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TrackHudState } from '../src/games/track/TrackGame';
import { GameCanvas } from '../src/ui/GameCanvas';
import { LangProvider } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const track = vi.hoisted(() => ({ updateHud: undefined as ((state: TrackHudState) => void) | undefined }));

beforeEach(() => localStorage.setItem('nevergear-lang', 'pt'));

vi.mock('../src/games/track/TrackGame', () => ({
  TrackGame: class {
    constructor(_canvas: HTMLCanvasElement, updateHud: (state: TrackHudState) => void) {
      track.updateHud = updateHud;
    }
    dispose(): void {}
  },
}));

it('renders legacy track combo and result from the track payload', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <LangProvider>
          <GameCanvas sport="track" onEngine={() => {}} tracking="TRACKING" />
        </LangProvider>,
      );
    });
    await act(async () => {
      track.updateHud!({
        score: 12,
        label: '00012',
        speed01: 0.5,
        status: 'TRACKING',
        track: { combo: 3 },
      });
    });
    expect(container.textContent).toContain('COMBO 3');

    await act(async () => {
      track.updateHud!({
        score: 12,
        label: '00012',
        speed01: 0,
        status: 'TRACKING',
        track: { combo: 0, result: { points: 12, ranking: [20, 12], position: 2 } },
      });
    });
    expect(container.textContent).toContain('Sua melhor marca nesta corrida:');
    expect(container.textContent).toContain('12 pontos');
    expect(container.querySelector('.game-over li.current')?.textContent).toContain('12');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});
