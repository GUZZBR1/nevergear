import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertCoreDistFresh,
  registerCoreDistFreshnessRerun,
  writeCoreDistManifest,
} from '../scripts/check-core-dist-freshness';

async function writeInput(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

async function writeFixture(root: string): Promise<void> {
  await writeInput(join(root, 'packages/core/src/index.ts'), 'export {}');
  await writeInput(join(root, 'packages/core/dist/index.js'), 'export {}');
  await writeInput(join(root, 'packages/core/dist/index.d.ts'), 'export {}');
  await writeCoreDistManifest(root);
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
    await writeInput(join(root, 'packages/core/src/index.ts'), 'export {}');

    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when the build input manifest is missing', async () => {
    await writeInput(join(root, 'packages/core/src/index.ts'), 'export {}');
    await writeInput(join(root, 'packages/core/dist/index.js'), 'export {}');

    await expect(assertCoreDistFresh(root)).rejects.toThrow('input manifest is missing');
    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when core source content changes after the build', async () => {
    await writeInput(join(root, 'packages/core/src/providers/poseClient.ts'), 'export {}');
    await writeFixture(root);

    await writeInput(join(root, 'packages/core/src/providers/poseClient.ts'), 'export { /* edited */ }');

    await expect(assertCoreDistFresh(root)).rejects.toThrow('changed input packages/core/src/providers/poseClient.ts');
    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when a core build input changes after the build', async () => {
    await writeInput(join(root, 'packages/core/vite.config.ts'), 'export {}');
    await writeFixture(root);

    await writeInput(join(root, 'packages/core/vite.config.ts'), 'export { /* edited */ }');

    await expect(assertCoreDistFresh(root)).rejects.toThrow('changed input packages/core/vite.config.ts');
    await expect(assertCoreDistFresh(root)).rejects.toThrow('npm run build:core');
  });

  it('fails when a core source is renamed while preserving the file mtime', async () => {
    await writeInput(join(root, 'packages/core/src/old-name.ts'), 'export {}');
    await writeFixture(root);

    await rename(join(root, 'packages/core/src/old-name.ts'), join(root, 'packages/core/src/new-name.ts'));

    await expect(assertCoreDistFresh(root)).rejects.toThrow('dist is stale');
  });

  it('fails when a core source is deleted without leaving a newer file behind', async () => {
    await writeInput(join(root, 'packages/core/src/deleted.ts'), 'export {}');
    await writeFixture(root);

    await rm(join(root, 'packages/core/src/deleted.ts'));

    await expect(assertCoreDistFresh(root)).rejects.toThrow('dist is stale');
  });

  it('fails when a dist output changes after the build', async () => {
    await writeFixture(root);

    await writeInput(join(root, 'packages/core/dist/index.js'), 'export { /* overwritten */ }');

    await expect(assertCoreDistFresh(root)).rejects.toThrow('changed output packages/core/dist/index.js');
  });

  it('stays fresh when an editor swap file is created and removed without a source edit', async () => {
    await writeFixture(root);
    const swap = join(root, 'packages/core/src/.index.ts.swp');

    await writeInput(swap, 'temporary editor state');
    await rm(swap);

    await expect(assertCoreDistFresh(root)).resolves.toBeUndefined();
  });

  it('rechecks freshness each time Vitest reruns tests in watch mode', async () => {
    await writeFixture(root);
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

    await writeInput(join(root, 'packages/core/src/index.ts'), 'export { /* edited */ }');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const staleRun = [{ moduleId: 'stale-run' }];
    await expect(rerunCallbacks[0]!(staleRun)).resolves.toBeUndefined();
    expect(staleRun).toHaveLength(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('dist is stale'));
    error.mockRestore();

    await writeCoreDistManifest(root);
    const freshRun = [{ moduleId: 'fresh-run' }];
    await expect(rerunCallbacks[0]!(freshRun)).resolves.toBeUndefined();
    expect(freshRun).toHaveLength(1);
  });

  it('passes when the current inputs and outputs match the build manifest', async () => {
    await writeFixture(root);

    await expect(assertCoreDistFresh(root)).resolves.toBeUndefined();
  });
});
