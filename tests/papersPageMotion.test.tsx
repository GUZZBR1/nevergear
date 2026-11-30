// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LangProvider } from '../src/i18n';
import { paperLines } from '../src/data/papers';
import PapersPage from '../src/pages/PapersPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type MotionListener = (event: { matches: boolean }) => void;

/** Controllable matchMedia: the reduced-motion query starts false and can be toggled mid-session. */
function mockMatchMedia() {
  let reduced = false;
  const reducedListeners = new Set<MotionListener>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return query.includes('prefers-reduced-motion') && reduced;
      },
      media: query,
      addEventListener: (_type: string, listener: MotionListener) => {
        if (query.includes('prefers-reduced-motion')) reducedListeners.add(listener);
      },
      removeEventListener: (_type: string, listener: MotionListener) => {
        reducedListeners.delete(listener);
      },
    })),
  );
  return {
    setReduced(value: boolean) {
      reduced = value;
      for (const listener of [...reducedListeners]) listener({ matches: value });
    },
  };
}

/** Manual animation frames: one fire() runs every callback currently registered. */
function mockRaf() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    callbacks.delete(id);
  });
  let now = 0;
  return {
    step(frames: number) {
      for (let i = 0; i < frames; i++) {
        now += 50;
        const pending = [...callbacks.values()];
        callbacks.clear();
        for (const callback of pending) callback(now);
      }
    },
  };
}

async function renderPage() {
  localStorage.setItem('nevergear-lang', 'pt');
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <LangProvider>
          <PapersPage />
        </LangProvider>
      </MemoryRouter>,
    ),
  );
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

afterEach(() => {
  localStorage.removeItem('nevergear-lang');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PapersPage follows the live reduced-motion preference', () => {
  it('freezes and resumes the orbit as the preference changes mid-session', async () => {
    const motion = mockMatchMedia();
    const raf = mockRaf();
    const { container, unmount } = await renderPage();
    try {
      const transforms = () =>
        Array.from(container.querySelectorAll<HTMLElement>('.papers-orbit-item'))
          .map((el) => el.style.transform)
          .join('|');

      const initial = transforms();
      raf.step(40);
      const moving = transforms();
      expect(moving).not.toBe(initial);

      act(() => motion.setReduced(true));
      raf.step(40);
      const frozen = transforms();
      raf.step(40);
      expect(transforms()).toBe(frozen);

      act(() => motion.setReduced(false));
      raf.step(40);
      expect(transforms()).not.toBe(frozen);
    } finally {
      await unmount();
    }
  });

  it('stops and resumes cycling the paper lines as the preference changes', async () => {
    const motion = mockMatchMedia();
    vi.useFakeTimers();
    const { container, unmount } = await renderPage();
    try {
      const line = () => container.querySelector('.papers-line')?.textContent;
      expect(line()).toBe(paperLines[0]!.pt);

      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(line()).toBe(paperLines[1]!.pt);

      act(() => motion.setReduced(true));
      await act(async () => {
        vi.advanceTimersByTime(15000);
      });
      expect(line()).toBe(paperLines[1]!.pt);

      act(() => motion.setReduced(false));
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(line()).toBe(paperLines[2]!.pt);
    } finally {
      await unmount();
    }
  });
});
