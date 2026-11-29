// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { LangProvider } from '../src/i18n';
import type { SwingDiagnostics } from '../src/kinematics/actionPipeline';
import { SwingDebugOverlay } from '../src/ui/SwingDebugOverlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const adjudications = { received: 0, contacts: 0, whiffs: 0, ignored: 0, tutorials: 0, recent: [] };

const diagnostics: SwingDiagnostics = {
  confirmed: 2, emitted: 2, suppressedByRefractory: 0, suppressedByArbitration: 0,
  droppedByTrackingLoss: 0, droppedByCalibration: 0, pendingAbortedByTrackingLoss: 0, pendingAbortedByCalibration: 0,
  recent: (['left', 'right'] as const).map((hand, id) => ({
    id, hand, side: 'forehand', peakTimestampMs: 0, power01: 0.5, disposition: 'emitted',
    measurement: { direction: { x: 0, y: 0, z: 0 }, directionConfidence: 1, sampleCount: 3, durationMs: 90 },
  })),
};

it.each([['pt', 'mão esquerda', 'mão direita'], ['en', 'left hand', 'right hand']] as const)('names the hands in %s', async (lang, left, right) => {
  localStorage.setItem('nevergear-lang', lang);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<LangProvider><SwingDebugOverlay active={false} readDiagnostics={() => diagnostics} readAdjudications={() => adjudications} /></LangProvider>));
  expect(container.textContent).toContain(left);
  expect(container.textContent).toContain(right);
  await act(async () => root.unmount());
});
