// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Hand } from '../src/cv/protocol';
import type { GameHudState } from '../src/games/core/hud';
import { GameCanvas } from '../src/ui/GameCanvas';
import { LangProvider } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const games = vi.hoisted(() => [] as {
  onLeadHand?: (hand: Hand) => void;
  updateHud?: (state: GameHudState) => void;
  disposed: boolean;
}[]);
const released = vi.hoisted(() => [] as string[]);

vi.mock('../src/games/boxing/BoxingGame', () => ({
  BoxingGame: class {
    private readonly record: (typeof games)[number];
    constructor(_canvas: unknown, updateHud: (state: GameHudState) => void, _audio: unknown, _rng: unknown, options: { onLeadHand?: (hand: Hand) => void }) {
      this.record = { onLeadHand: options.onLeadHand, updateHud, disposed: false };
      games.push(this.record);
    }
    dispose(): void { this.record.disposed = true; }
    onKey(): void {}
    onKeyUp(key: string): void { released.push(key); }
  },
}));

it('keeps the same boxing game running when the lead hand is learned', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const onEngine = () => {};
  const render = (tracking: string) => root.render(<LangProvider><GameCanvas sport="boxing" onEngine={onEngine} tracking={tracking} /></LangProvider>);
  await act(async () => { render('TRACKING'); });
  await vi.waitFor(() => expect(games).toHaveLength(1));
  await act(async () => {
    games[0]!.onLeadHand!('left');
    render('TRACKING · LUTA');
  });
  expect(games).toHaveLength(1);
  expect(games[0]!.disposed).toBe(false);
  await act(async () => { root.unmount(); });
});

it('mounts the slow-camera live region in the document before its warning arrives', async () => {
  games.length = 0;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<LangProvider><GameCanvas sport="boxing" onEngine={() => {}} tracking="TRACKING" /></LangProvider>);
    });
    await vi.waitFor(() => expect(games).toHaveLength(1));

    const notice = container.querySelector('.game-notice[role="status"]');
    expect(notice).not.toBeNull();
    expect(notice?.isConnected).toBe(true);
    expect(notice?.textContent).toBe('');
    expect(notice?.getAttribute('aria-live')).toBe('polite');
    expect(notice?.getAttribute('aria-atomic')).toBe('true');

    await act(async () => {
      games[0]!.updateHud!({ score: 0, label: '', speed01: 0, status: '', notice: 'Slow camera: close other programs' });
    });

    expect(container.querySelector('.game-notice[role="status"]')).toBe(notice);
    expect(notice?.textContent).toBe('Slow camera: close other programs');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('releases the held duck key when the window loses focus', async () => {
  games.length = 0;
  const root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<LangProvider><GameCanvas sport="boxing" onEngine={() => {}} tracking="TRACKING" /></LangProvider>); });
  await vi.waitFor(() => expect(games).toHaveLength(1));
  released.length = 0;
  window.dispatchEvent(new Event('blur'));
  expect(released).toContain('c');
  await act(async () => { root.unmount(); });
});
