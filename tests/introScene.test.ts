// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createIntroScene } from '../src/lib/introScene';

function makeMockGl(options: { failShaderOnCall?: number; linkOk?: boolean } = {}) {
  let shaderCalls = 0;
  let programId = 1;
  const createdPrograms: number[] = [];
  const deletedPrograms: number[] = [];

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    LINK_STATUS: 0x8b82,
    RENDERER: 0x1f01,
    createProgram: vi.fn(() => {
      const p = { id: programId++ };
      createdPrograms.push(p.id);
      return p;
    }),
    deleteProgram: vi.fn((p: { id: number } | null) => {
      if (p) deletedPrograms.push(p.id);
    }),
    createShader: vi.fn(() => {
      shaderCalls += 1;
      if (options.failShaderOnCall && shaderCalls === options.failShaderOnCall) return null;
      return {};
    }),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    attachShader: vi.fn(),
    deleteShader: vi.fn(),
    bindAttribLocation: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => options.linkOk ?? true),
    getProgramInfoLog: vi.fn(() => 'mock link error'),
    getUniformLocation: vi.fn(() => null),
    getExtension: vi.fn(() => null),
    getParameter: vi.fn(() => 'Mock GL'),
  };

  return { gl, createdPrograms, deletedPrograms };
}

describe('createIntroScene WebGL program cleanup', () => {
  it('deletes the WebGLProgram if shader creation returns null on the second shader', () => {
    // Program 1 = dust (shaders 1, 2); Program 2 = film (shaders 3, 4 -> fail on #4).
    const { gl, createdPrograms, deletedPrograms } = makeMockGl({ failShaderOnCall: 4 });
    const canvas = { getContext: vi.fn(() => gl) } as unknown as HTMLCanvasElement;

    const scene = createIntroScene(canvas, []);
    expect(scene).toBeNull();
    expect(deletedPrograms.sort()).toEqual(createdPrograms.sort());
  });

  it('deletes the WebGLProgram when linking fails', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { gl, createdPrograms, deletedPrograms } = makeMockGl({ linkOk: false });
    const canvas = { getContext: vi.fn(() => gl) } as unknown as HTMLCanvasElement;

    const scene = createIntroScene(canvas, []);
    expect(scene).toBeNull();
    expect(deletedPrograms.sort()).toEqual(createdPrograms.sort());
  });
});
