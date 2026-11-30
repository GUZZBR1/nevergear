import { mkdir, mkdtemp, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertCoreDistFresh, registerCoreDistFreshnessRerun } from '../scripts/check-core-dist-freshness';

async function writeTimed(path: string, text: string, mtimeMs: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  const at = new Date(mtimeMs);
  await utimes(path, at, at);
}

async function setDirectoryTimes(directory: string, mtimeMs: number): Promise<void> {
  const at = new Date(mtimeMs);
  await utimes(directory, at, at);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) await setDirectoryTimes(join(directory, entry.name), mtimeMs);
  }
}

async function setSourceDirectoryTimes(root: string, mtimeMs: number): Promise<void> {
  await setDirectoryTimes(join(root, 'packages/core/src'), mtimeMs);
}

describe('spatial-core dist freshness gate', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'core-freshness-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('fails before tests when the package dist is missing', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);

    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when any core source is newer than the oldest dist output', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/src/providers/poseClient.ts'), 'export {}', 4_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 3_000);
    await setSourceDirectoryTimes(root, 500);

    await expect(assertCoreDistFresh(root)).rejects.toThrow(
      join('packages', 'core', 'src', 'providers', 'poseClient.ts'),
    );
    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when a core build input is newer than the dist output', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/vite.config.ts'), 'export {}', 4_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 3_000);
    await setSourceDirectoryTimes(root, 500);

    await expect(assertCoreDistFresh(root)).rejects.toThrow(join('packages', 'core', 'vite.config.ts'));
    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when a core source is renamed while preserving the file mtime', async () => {
    await writeTimed(join(root, 'packages/core/src/old-name.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 3_000);
    await setSourceDirectoryTimes(root, 1_500);

    await rename(join(root, 'packages/core/src/old-name.ts'), join(root, 'packages/core/src/new-name.ts'));

    await expect(assertCoreDistFresh(root)).rejects.toThrow('dist is stale');
  });

  it('fails when a core source is deleted without leaving a newer file behind', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/src/deleted.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 3_000);
    await setSourceDirectoryTimes(root, 1_500);

    await rm(join(root, 'packages/core/src/deleted.ts'));

    await expect(assertCoreDistFresh(root)).rejects.toThrow('dist is stale');
  });

  it('rechecks freshness each time Vitest reruns tests in watch mode', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 3_000);
    await setSourceDirectoryTimes(root, 500);
    const rerunCallbacks: Array<(testFiles: unknown[]) => Promise<void> | void> = [];

    registerCoreDistFreshnessRerun(
      {
        onTestsRerun(callback) {
          rerunCallbacks.push(callback);
        },
      },
      root,
    );
    expect(rerunCallbacks).toHaveLength(1);

    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export { /* edited */ }', 4_000);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const staleRun = [{ moduleId: 'stale-run' }];
    await expect(rerunCallbacks[0]!(staleRun)).resolves.toBeUndefined();
    expect(staleRun).toHaveLength(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('dist is stale'));
    error.mockRestore();

    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 5_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 6_000);
    const freshRun = [{ moduleId: 'fresh-run' }];
    await expect(rerunCallbacks[0]!(freshRun)).resolves.toBeUndefined();
    expect(freshRun).toHaveLength(1);
  });

  it('passes when every dist output is newer than every core source', async () => {
    await writeTimed(join(root, 'packages/core/src/index.ts'), 'export {}', 1_000);
    await writeTimed(join(root, 'packages/core/src/providers/poseClient.ts'), 'export {}', 2_000);
    await writeTimed(join(root, 'packages/core/dist/index.js'), 'export {}', 3_000);
    await writeTimed(join(root, 'packages/core/dist/index.d.ts'), 'export {}', 4_000);
    await setSourceDirectoryTimes(root, 500);

    await expect(assertCoreDistFresh(root)).resolves.toBeUndefined();
  });
});
