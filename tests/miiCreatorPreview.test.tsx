// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { createMiiStage } from '../src/miis/miiStage';
import { FACE_SLIDERS } from '../src/miis/faceLabels';
import { MiiCreator } from '../src/ui/MiiCreator';
import { LangProvider } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../src/miis/miiStage', () => ({ createMiiStage: vi.fn(() => undefined) }));

function renderEditor() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() => root.render(createElement(LangProvider, null, createElement(MiiCreator, { onClose: () => undefined }))));
  return { host, root };
}

function openTab(host: HTMLElement, index: number) {
  const tabs = host.querySelectorAll('[role="tab"]');
  act(() => (tabs[index] as HTMLButtonElement).click());
}

it('frames the editor head from its face side, not with the full-body camera', () => {
  const { root } = renderEditor();
  const { camera } = vi.mocked(createMiiStage).mock.calls[0]![1]!;
  // The head sits at the origin and faces -Z: the camera must be close, level and on that side.
  expect(camera!.position[2]).toBeLessThan(0);
  expect(camera!.lookAt).toEqual([0, 0, 0]);
  act(() => root.unmount());
});

it('drives every slider range from the shared FACE_SLIDERS data', () => {
  const { host, root } = renderEditor();
  const expected = new Map(FACE_SLIDERS.map(([key, , min, max]) => [key, [min, max]]));
  const seen = new Set<string>();
  // Tabs in TABS order: face, hair, eyes, brows, nose, mouth, glasses — sliders live on 2..5.
  for (const tabIndex of [2, 3, 4, 5]) {
    openTab(host, tabIndex);
    for (const input of host.querySelectorAll<HTMLInputElement>('.mii-options input[type="range"]')) {
      const min = Number(input.min);
      const max = Number(input.max);
      const match = [...expected].find(([key, range]) => !seen.has(key) && range[0] === min && range[1] === max);
      expect(match, `no FACE_SLIDERS entry with range ${min}..${max}`).toBeDefined();
      seen.add(match![0]);
    }
  }
  expect(seen.size).toBe(FACE_SLIDERS.length);
  act(() => root.unmount());
});
