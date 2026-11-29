// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AthleticsHudState } from '../src/games/athletics/AthleticsGame';
import { GameCanvas } from '../src/ui/GameCanvas';
import { LangProvider } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const game = vi.hoisted(() => ({ updateHud: undefined as ((state: AthleticsHudState) => void) | undefined, mounts: 0, skips: 0 }));

beforeEach(() => {
  localStorage.setItem('nevergear-lang', 'pt');
  game.mounts = game.skips = 0;
});

vi.mock('../src/games/athletics/AthleticsGame', () => ({
  AthleticsGame: class {
    constructor(_canvas: HTMLCanvasElement, updateHud: (state: AthleticsHudState) => void) { game.updateHud = updateHud; game.mounts += 1; }
    skipTutorial(): void { game.skips += 1; }
    dispose(): void {}
  },
}));

const base: AthleticsHudState = { score: 0, label: '0:00.0', speed01: 0, status: '' };

async function mounted(run: (container: HTMLElement, publish: (hud: AthleticsHudState) => Promise<void>, onExit: ReturnType<typeof vi.fn>) => Promise<void>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onExit = vi.fn();
  try {
    await act(async () => { root.render(<LangProvider><GameCanvas sport="athletics" onEngine={() => {}} tracking="TRACKING" onExit={onExit} /></LangProvider>); });
    await run(container, async (hud) => { await act(async () => { game.updateHud!(hud); }); }, onExit);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
  }
}

const button = (container: HTMLElement, text: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === text);

it('offers clickable restart and menu buttons when the race is over', async () => {
  await mounted(async (container, publish, onExit) => {
    await publish({ ...base, finished: { title: 'VOCÊ VENCEU!', detail: '0:14.0', standings: [], standingsFinal: true, restart01: 0 } });
    await act(async () => { button(container, 'Voltar ao menu')!.click(); });
    expect(onExit).toHaveBeenCalledOnce();
    await act(async () => { button(container, 'Correr de novo')!.click(); });
    expect(game.mounts).toBe(2);
  });
});

it('shows the skip pill only for a skippable warm-up, and the button skips it', async () => {
  await mounted(async (container, publish) => {
    await publish({ ...base, learn: { progress01: 0.4, step: 1, steps: 1 } });
    expect(button(container, 'Pular tutorial')).toBeUndefined();
    await publish({ ...base, banner: { title: 'PROVA!', cue: 'proof', tone: 'timing' }, learn: { progress01: 0, step: 6, steps: 6, skip01: 0.5, timing01: 1 } });
    expect(container.querySelector<HTMLElement>('.approach-ring')!.style.transform).toBe('scale(1)');
    expect(container.querySelector('.tutorial-cue.proof')).not.toBeNull();
    await act(async () => { button(container, 'Pular tutorial')!.click(); });
    expect(game.skips).toBe(1);
  });
});
