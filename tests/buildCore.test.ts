import { describe, expect, it, vi } from 'vitest';
import { buildCore } from '../scripts/build-core';

describe('buildCore input stability', () => {
  it('does not publish a manifest when an input changes during the workspace build', async () => {
    let input = 'before';
    const writeManifest = vi.fn(async () => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const code = await buildCore('/repo', {
      fingerprintInputs: async () => ({ input }),
      runBuild: async () => {
        input = 'after';
        return 0;
      },
      writeManifest,
    });

    expect(code).toBe(1);
    expect(writeManifest).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('inputs changed during the build'));
    error.mockRestore();
  });

  it('publishes the manifest when inputs stay stable during the workspace build', async () => {
    const writeManifest = vi.fn(async () => {});

    const code = await buildCore('/repo', {
      fingerprintInputs: async () => ({ input: 'same' }),
      runBuild: async () => 0,
      writeManifest,
    });

    expect(code).toBe(0);
    expect(writeManifest).toHaveBeenCalledTimes(1);
  });

  it('does not fingerprint or publish again when the workspace build fails', async () => {
    const writeManifest = vi.fn(async () => {});
    const fingerprintInputs = vi.fn(async () => ({ input: 'same' }));

    const code = await buildCore('/repo', {
      fingerprintInputs,
      runBuild: async () => 2,
      writeManifest,
    });

    expect(code).toBe(2);
    expect(fingerprintInputs).toHaveBeenCalledTimes(1);
    expect(writeManifest).not.toHaveBeenCalled();
  });
});
