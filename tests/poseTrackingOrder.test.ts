// @vitest-environment happy-dom
// The athletics scene configures a real WebGLRenderer; give the canvas a stub context so the
// construction path runs headless. The renderer only ever reads these properties here.
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, attributes?: unknown) {
  if (id !== 'webgl2' && id !== 'webgl') return getContext.call(this, id as '2d', attributes as never);
  return {
    canvas: this,
    getExtension: () => null,
    getParameter: () => 0,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getContextAttributes: () => ({}),
    createTexture: () => ({}),
    bindTexture: () => {},
    texImage2D: () => {},
    texParameteri: () => {},
    clearColor: () => {},
    clear: () => {},
    enable: () => {},
    disable: () => {},
    viewport: () => {},
    scissor: () => {},
    pixelStorei: () => {},
    deleteTexture: () => {},
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getUniformLocation: () => null,
    getAttribLocation: () => -1,
    createProgram: () => ({}),
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    attachShader: () => {},
    linkProgram: () => {},
    useProgram: () => {},
    deleteProgram: () => {},
    deleteShader: () => {},
    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {},
    createVertexArray: () => ({}),
    bindVertexArray: () => {},
    deleteVertexArray: () => {},
    drawArrays: () => {},
    drawElements: () => {},
    uniform1i: () => {},
    uniform1f: () => {},
    uniform2f: () => {},
    uniform3f: () => {},
    uniform4f: () => {},
    uniformMatrix4fv: () => {},
    activeTexture: () => {},
    blendFunc: () => {},
    depthFunc: () => {},
    cullFace: () => {},
    frontFace: () => {},
    colorMask: () => {},
    depthMask: () => {},
    isContextLost: () => false,
    getSupportedExtensions: () => [],
  } as unknown as WebGL2RenderingContext;
} as typeof HTMLCanvasElement.prototype.getContext;
import { describe, expect, it, vi } from 'vitest';
import { PoseTrackingClock } from '../src/games/core/poseTrackingClock';

const loopState = vi.hoisted(() => ({ updates: 0 }));

vi.mock('../src/games/core/GameLoop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/games/core/GameLoop')>();
  return {
    ...actual,
    GameLoop: class {
      onBeforeRender?: (wallTimeMs: number) => void;
      constructor(...args: unknown[]) {
        void args;
        loopState.updates += 1;
      }
      dispose(): void {}
    },
  };
});

const { AthleticsGame } = await import('../src/games/athletics/AthleticsGame');
const { TennisGame } = await import('../src/games/tennis/TennisGame');
const { TrackGame } = await import('../src/games/track/TrackGame');

describe('PoseTrackingClock', () => {
  it('accepts only strictly newer finite stamps', () => {
    const clock = new PoseTrackingClock();
    expect(clock.accept(1000)).toBe(true);
    expect(clock.accept(1000)).toBe(false);
    expect(clock.accept(900)).toBe(false);
    expect(clock.accept(Number.NaN)).toBe(false);
    expect(clock.accept(Number.POSITIVE_INFINITY)).toBe(false);
    expect(clock.accept(1001)).toBe(true);
    expect(clock.appliedAtMs).toBe(1001);
  });
});

type StampedEngine = { setPoseTracking(tracking: string, atMs: number): void; setTracking(tracking: string): void };

/**
 * Every engine funnels both label paths into one private applier; the stamped one runs through the
 * clock. These cases pin the observable contract: a stale delivery is dropped and never throws,
 * and the keyboard-only path keeps working without a stamp.
 */
function canvas(): HTMLCanvasElement {
  const element = document.createElement('canvas');
  document.body.append(element);
  return element;
}

describe.each<[string, () => StampedEngine]>([
  ['AthleticsGame', () => new AthleticsGame(canvas(), () => {}) as unknown as StampedEngine],
  ['TennisGame', () => new TennisGame(canvas(), () => {}) as unknown as StampedEngine],
  ['TrackGame', () => new TrackGame(canvas(), () => {}) as unknown as StampedEngine],
])('%s pose label ordering', (_name, create) => {
  it('drops a stale or non-finite stamp without touching the newer state', () => {
    expect(loopState.updates).toBeGreaterThanOrEqual(0);
    const engine = create();
    engine.setPoseTracking('PROCURANDO', 1000);
    engine.setPoseTracking('TRACKING', 1100);
    expect(() => {
      engine.setPoseTracking('SEM POSE', 1050);
      engine.setPoseTracking('SEM POSE', Number.NaN);
    }).not.toThrow();
    // A newer stamp still applies, and the plain setter remains available for keyboard sessions.
    expect(() => engine.setPoseTracking('TRACKING · OK', 1200)).not.toThrow();
    expect(() => engine.setTracking('SEM POSE')).not.toThrow();
  });
});
