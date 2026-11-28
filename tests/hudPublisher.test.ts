import { describe, expect, it, vi } from 'vitest';
import { createHudPublisher, createThrottledHudPublisher, hudStatesEqual } from '../src/games/core/hud';

describe('HUD state equality', () => {
  it('compares nested records and arrays by value', () => {
    const previous = {
      score: 42,
      runners: [
        { name: 'Você', progress01: 0.42 },
        { name: 'Rival', progress01: 0.3 },
      ],
      banner: { title: 'Continue', detail: 'Keep moving' },
    };
    const equivalent = {
      score: 42,
      runners: [
        { name: 'Você', progress01: 0.42 },
        { name: 'Rival', progress01: 0.3 },
      ],
      banner: { title: 'Continue', detail: 'Keep moving' },
    };

    expect(hudStatesEqual(previous, equivalent)).toBe(true);
    expect(hudStatesEqual(previous, { ...equivalent, runners: [...equivalent.runners].reverse() })).toBe(false);
    expect(hudStatesEqual(previous, { ...equivalent, banner: { ...equivalent.banner, detail: undefined } })).toBe(
      false,
    );
  });

  it('keeps an immutable comparison snapshot when callers reuse and mutate a state object', () => {
    const onHud = vi.fn();
    const publisher = createHudPublisher(onHud);
    const state = { score: 0, detail: { hits: 1 } };

    publisher.publish(state);
    state.detail.hits = 2;
    publisher.publish(state);

    expect(onHud).toHaveBeenCalledTimes(2);
    expect(onHud).toHaveBeenLastCalledWith({ score: 0, detail: { hits: 2 } });
  });

  it('publishes the initial state and then only value changes', () => {
    const onHud = vi.fn();
    const publisher = createHudPublisher(onHud);

    publisher.publish({ score: 0, status: 'Ready', feedback: { id: 1, text: 'Go', kind: 'good' } });
    publisher.publish({ score: 0, status: 'Ready', feedback: { id: 1, text: 'Go', kind: 'good' } });
    expect(onHud).toHaveBeenCalledTimes(1);

    publisher.publish({ score: 1, status: 'Running', feedback: { id: 1, text: 'Go', kind: 'good' } });
    expect(onHud).toHaveBeenCalledTimes(2);
    expect(onHud).toHaveBeenLastCalledWith({
      score: 1,
      status: 'Running',
      feedback: { id: 1, text: 'Go', kind: 'good' },
    });
  });

  it('bounds the publish rate while staying silent about unchanged values', () => {
    const onHud = vi.fn();
    const publisher = createThrottledHudPublisher<{ score: number }>(onHud, 80);

    publisher.publish({ score: 0 }, 1000);
    expect(onHud).toHaveBeenCalledTimes(1);

    // Unchanged value, long after the window: still nothing to say.
    publisher.publish({ score: 0 }, 2000);
    expect(onHud).toHaveBeenCalledTimes(1);

    // A change inside the window is held back, then delivered once the window opens.
    publisher.publish({ score: 1 }, 2050);
    expect(onHud).toHaveBeenCalledTimes(1);
    publisher.publish({ score: 1 }, 2081);
    expect(onHud).toHaveBeenCalledTimes(2);
    expect(onHud).toHaveBeenLastCalledWith({ score: 1 });
  });
});
