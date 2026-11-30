import { describe, expect, it } from 'vitest';
import { drawMouth } from '../src/mii/faceRenderer';
import { DEFAULT_MII_FACE_SPEC, LIP_PALETTE, type MiiFaceSpec } from '../src/mii/miiSpec';

interface RecordedCall {
  readonly method: string;
  readonly args: readonly unknown[];
}

/**
 * Records every context method call and property assignment. Only the small surface the mouth
 * drawing uses is real; anything else would fail loudly as a non-function, which is what we want.
 */
function recordingContext() {
  const calls: RecordedCall[] = [];
  const props = new Map<string, unknown>();
  const context = new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property === 'string' && props.has(property)) return props.get(property);
        return (...args: unknown[]) => {
          calls.push({ method: String(property), args });
        };
      },
      set(_target, property, value) {
        props.set(String(property), value);
        // Style differences are part of the drawing: a thin dark line is not the same strokes.
        calls.push({ method: `set ${String(property)}`, args: [value] });
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { context, calls, props };
}

function mouthCalls(mouth: number, patch: Partial<MiiFaceSpec> = {}) {
  const harness = recordingContext();
  drawMouth(harness.context, { ...DEFAULT_MII_FACE_SPEC, mouth, ...patch });
  return harness;
}

const key = (call: RecordedCall) => `${call.method}(${call.args.map((arg) => String(arg)).join(',')})`;

describe('drawMouth style selection', () => {
  it('renders the open styles 2 and 8 differently — Big is no longer a copy of Open', () => {
    const open = mouthCalls(2).calls.map(key);
    const big = mouthCalls(8).calls.map(key);
    expect(big).not.toEqual(open);
  });

  it('renders the flat styles 1 and 11 differently — Line is no longer a copy of Neutral', () => {
    const neutral = mouthCalls(1).calls.map(key);
    const line = mouthCalls(11).calls.map(key);
    expect(line).not.toEqual(neutral);
  });

  it('opens style 8 wider and deeper than style 2, keeping the teeth and the tongue', () => {
    const open = mouthCalls(2).calls;
    const big = mouthCalls(8).calls;

    const teethOf = (calls: RecordedCall[]) => calls.filter((call) => call.method === 'fillRect');
    expect(teethOf(open)).toHaveLength(1);
    expect(teethOf(big)).toHaveLength(1);
    // The teeth band spans most of the interior, so its width tracks the mouth corners.
    expect(teethOf(big)[0]!.args[2] as number).toBeGreaterThan(teethOf(open)[0]!.args[2] as number);

    const deepestControlY = (calls: RecordedCall[]) =>
      Math.max(
        ...calls
          .filter((call) => call.method === 'quadraticCurveTo')
          .flatMap((call) => [call.args[1] as number, call.args[3] as number]),
      );
    expect(deepestControlY(big)).toBeGreaterThan(deepestControlY(open));

    // Both stay open mouths: a dark interior, a teeth band and a tongue ellipse.
    for (const calls of [open, big]) {
      expect(calls.some((call) => call.method === 'ellipse')).toBe(true);
      expect(calls.some((call) => call.method === 'clip')).toBe(true);
    }
  });

  it('draws style 11 as one thin straight horizontal line, darker than lip color', () => {
    const { calls, props } = mouthCalls(11);
    const segments = calls.filter((call) => call.method === 'moveTo' || call.method === 'lineTo');
    expect(segments).toHaveLength(2);
    const [, start] = segments[0]!.args as [number, number];
    const [, end] = segments[1]!.args as [number, number];
    expect(start).toBe(end);

    expect(props.get('lineWidth')).toBe(1.1);
    expect(String(props.get('strokeStyle'))).not.toBe(`#${LIP_PALETTE[0].toString(16).padStart(6, '0')}`);
    // The lip color still tints the line, only darkened: the same channels, scaled down.
    expect(String(props.get('strokeStyle'))).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  });

  it('keeps style 1 a lip-colored horizontal line, thicker than the Line mouth', () => {
    const { calls, props } = mouthCalls(1);
    const segments = calls.filter((call) => call.method === 'moveTo' || call.method === 'lineTo');
    expect(segments).toHaveLength(2);
    expect(props.get('lineWidth')).toBe(1.9);
    expect(String(props.get('strokeStyle'))).toBe(`#${LIP_PALETTE[0].toString(16).padStart(6, '0')}`);
  });
});
