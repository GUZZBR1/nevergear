import { describe, expect, it, vi } from 'vitest';
import { buildCore, workspaceBuildLaunch } from '../scripts/build-core';

describe('buildCore input stability', () => {
  it('does not publish a manifest when an input changes during the workspace build', async () => {
    let input = 'before';
    const writeManifest = vi.fn(async () => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const code = await buildCore('/repo', {
      snapshotInputs: async () => ({ input: { sha256: input, mtimeMs: 0 } }),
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
      snapshotInputs: async () => ({ input: { sha256: 'same', mtimeMs: 0 } }),
      runBuild: async () => 0,
      writeManifest,
    });

    expect(code).toBe(0);
    expect(writeManifest).toHaveBeenCalledTimes(1);
  });

  it('does not publish a manifest when a reverted input edit changes its timestamp during the build', async () => {
    let input = { sha256: 'same-content', mtimeMs: 1 };
    const writeManifest = vi.fn(async () => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const code = await buildCore('/repo', {
      snapshotInputs: async () => ({ input }),
      runBuild: async () => {
        input = { sha256: 'same-content', mtimeMs: 2 };
        return 0;
      },
      writeManifest,
    });

    expect(code).toBe(1);
    expect(writeManifest).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('inputs changed during the build'));
    error.mockRestore();
  });

  it('does not fingerprint or publish again when the workspace build fails', async () => {
    const writeManifest = vi.fn(async () => {});
    const snapshotInputs = vi.fn(async () => ({ input: { sha256: 'same', mtimeMs: 0 } }));

    const code = await buildCore('/repo', {
      snapshotInputs,
      runBuild: async () => 2,
      writeManifest,
    });

    expect(code).toBe(2);
    expect(snapshotInputs).toHaveBeenCalledTimes(1);
    expect(writeManifest).not.toHaveBeenCalled();
  });
});

describe('workspaceBuildLaunch', () => {
  it('launches npm through cmd.exe without a shell wrapper on Windows', () => {
    const launch = workspaceBuildLaunch('/repo', 'win32');

    expect(launch.command).toBe('cmd.exe');
    expect(launch.args).toEqual(['/d', '/s', '/c', 'npm.cmd run build:inner --workspace @nevergear/spatial-core']);
    expect(launch.options.shell).toBe(false);
  });

  it('launches npm directly on POSIX platforms', () => {
    const launch = workspaceBuildLaunch('/repo', 'linux');

    expect(launch.command).toBe('npm');
    expect(launch.options.shell).toBe(false);
  });
});
