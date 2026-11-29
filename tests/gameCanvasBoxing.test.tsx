// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Hand } from '../src/cv/protocol';
import type { BoxingDiagnosticEvent } from '../src/games/boxing/boxingDiagnostics';
import type { GameHudState } from '../src/games/core/hud';
import { GameCanvas } from '../src/ui/GameCanvas';
import { LangProvider } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const games = vi.hoisted(() => [] as {
  onLeadHand?: (hand: Hand) => void;
  onDiagnosticEvent?: (event: BoxingDiagnosticEvent) => void;
  updateHud?: (state: GameHudState) => void;
  onKey: (key: string) => void;
  disposed: boolean;
}[]);
const released = vi.hoisted(() => [] as string[]);

vi.mock('../src/games/boxing/BoxingGame', () => ({
  BoxingGame: class {
    private readonly record: (typeof games)[number];
    constructor(_canvas: unknown, updateHud: (state: GameHudState) => void, _audio: unknown, _rng: unknown, options: { onLeadHand?: (hand: Hand) => void; onDiagnosticEvent?: (event: BoxingDiagnosticEvent) => void }) {
      this.record = { onLeadHand: options.onLeadHand, onDiagnosticEvent: options.onDiagnosticEvent, updateHud, onKey: vi.fn(), disposed: false };
      games.push(this.record);
    }
    dispose(): void { this.record.disposed = true; }
    onKey(key: string): void { this.record.onKey(key); }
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

it('routes trace events through the current callback without remounting the game', async () => {
  games.length = 0;
  const container = document.createElement('div');
  const root = createRoot(container);
  const first = vi.fn();
  const latest = vi.fn();
  const onEngine = () => {};
  const render = (onBoxingDiagnosticEvent: (event: BoxingDiagnosticEvent) => void, tracking: string) => root.render(
    <LangProvider><GameCanvas sport="boxing" onEngine={onEngine} tracking={tracking} onBoxingDiagnosticEvent={onBoxingDiagnosticEvent} /></LangProvider>,
  );
  const event: BoxingDiagnosticEvent = {
    type: 'ignored', observedAtMs: 10, actionId: 3, hand: 'left', source: 'camera', captureAtMs: 9, reason: 'stale',
  };

  await act(async () => { render(first, 'TRACKING'); });
  await vi.waitFor(() => expect(games).toHaveLength(1));
  await act(async () => { render(latest, 'TRACKING · LUTA'); });

  expect(games).toHaveLength(1);
  games[0]!.onDiagnosticEvent?.(event);
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith(event);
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

it('forwards boxing keys when focus returns to the play surface', async () => {
  games.length = 0;
  const stage = document.createElement('section');
  stage.className = 'stage';
  stage.tabIndex = -1;
  document.body.appendChild(stage);
  const root = createRoot(stage);

  try {
    await act(async () => {
      root.render(<LangProvider><GameCanvas sport="boxing" onEngine={() => {}} tracking="TRACKING" /></LangProvider>);
    });
    await vi.waitFor(() => expect(games).toHaveLength(1));
    stage.focus();
    await act(async () => {
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', bubbles: true }));
    });
    expect(games[0]!.onKey).toHaveBeenCalledWith('E');
  } finally {
    await act(async () => root.unmount());
    stage.remove();
  }
});
