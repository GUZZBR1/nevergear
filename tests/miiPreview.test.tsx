// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import MiiPreview from '../src/components/MiiPreview';
import { LangProvider } from '../src/i18n';
import { DEFAULT_MII_FACE_SPEC } from '../src/mii/miiSpec';
import type { SiteMii } from '../src/miis/siteMii';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../src/miis/miiStage', () => ({ createMiiStage: vi.fn(() => undefined) }));

const unnamed: SiteMii = {
  name: '',
  shirtColor: '#0088cc',
  height: 0.5,
  build: 0.5,
  face: DEFAULT_MII_FACE_SPEC,
};

it('uses the localized placeholder in the preview label when the Mii is unnamed', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(MiiPreview, { mii: unnamed })));
  });
  expect(host.querySelector('.mii-preview')?.getAttribute('aria-label')).toBe('3D preview of Kwi You');
  await act(async () => root.unmount());
  host.remove();
});
