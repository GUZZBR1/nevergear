import { createHash } from 'node:crypto';
import { access, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';

const BUILD_INSTRUCTION = 'Run `npm run build:core` before invoking Vitest directly; `npm test` already does this.';
const MANIFEST_FILE = 'input-manifest.json';
const BUILD_INPUT_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'packages/core/package.json',
  'packages/core/vite.config.ts',
  'packages/core/tsconfig.types.json',
] as const;

interface InputSnapshot {
  sha256: string;
  mtimeMs: number;
}

type InputSnapshots = Record<string, InputSnapshot>;
type InputFingerprints = Record<string, string>;
type OutputFingerprints = Record<string, string>;

interface CoreDistManifest {
  version: 1;
  inputs: InputFingerprints;
  outputs: OutputFingerprints;
}

interface TestsRerunRegistrar {
  onTestsRerun(callback: (testFiles: unknown[]) => Promise<void> | void): void;
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function normalizedRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

async function hashContents(contents: Buffer): Promise<string> {
  return createHash('sha256').update(contents).digest('hex');
}

async function fingerprint<T>(
  root: string,
  paths: readonly string[],
  fingerprintFile: (path: string) => Promise<T>,
): Promise<Record<string, T>> {
  const entries = await Promise.all(
    paths.map(async (path) => [normalizedRelative(root, path), await fingerprintFile(path)] as const),
  );
  entries.sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(entries);
}

async function hashFile(path: string): Promise<string> {
  return hashContents(await readFile(path));
}

async function inputSnapshot(path: string): Promise<InputSnapshot> {
  const contents = await readFile(path);
  const metadata = await stat(path);
  return { sha256: await hashContents(contents), mtimeMs: metadata.mtimeMs };
}

async function inputFiles(root: string): Promise<string[]> {
  const sourceDirectory = join(root, 'packages/core/src');
  const inputs = (await listFiles(sourceDirectory)).filter((path) => path.endsWith('.ts'));
  for (const input of BUILD_INPUT_FILES) {
    const path = join(root, input);
    if (await pathExists(path)) inputs.push(path);
  }
  return inputs;
}

async function outputFiles(root: string): Promise<string[]> {
  const distDirectory = join(root, 'packages/core/dist');
  return (await listFiles(distDirectory)).filter(
    (path) => normalizedRelative(root, path) !== `packages/core/dist/${MANIFEST_FILE}`,
  );
}

export async function fingerprintCoreInputs(root: string): Promise<InputFingerprints> {
  return fingerprint(root, await inputFiles(root), hashFile);
}

/** Snapshot inputs with timestamps so builds can notice an edit even when its content is later reverted. */
export async function snapshotCoreInputs(root: string): Promise<InputSnapshots> {
  return fingerprint(root, await inputFiles(root), inputSnapshot);
}

async function fingerprintOutputs(root: string): Promise<OutputFingerprints> {
  return fingerprint(root, await outputFiles(root), hashFile);
}

function manifestPath(root: string): string {
  return join(root, 'packages/core/dist', MANIFEST_FILE);
}

/** Record the exact core inputs and built outputs produced by `npm run build:core`. */
export async function writeCoreDistManifest(root: string, inputs?: InputFingerprints): Promise<void> {
  const manifest: CoreDistManifest = {
    version: 1,
    inputs: inputs ?? (await fingerprintCoreInputs(root)),
    outputs: await fingerprintOutputs(root),
  };
  await writeFile(manifestPath(root), `${JSON.stringify(manifest, null, 2)}\n`);
}

function firstDifference(
  kind: 'input' | 'output',
  expected: Record<string, string>,
  actual: Record<string, string>,
): string | undefined {
  for (const [path, hash] of Object.entries(expected)) {
    if (!(path in actual)) return `missing ${kind} ${path}`;
    if (actual[path] !== hash) return `changed ${kind} ${path}`;
  }
  for (const path of Object.keys(actual)) {
    if (!(path in expected)) return `unexpected ${kind} ${path}`;
  }
  return undefined;
}

/**
 * Tests consume the built workspace package on purpose: they validate the same public artifact the
 * app would consume without the development source alias. That only works when the artifact matches
 * the exact inputs and outputs recorded by the last successful root `build:core`.
 */
export async function assertCoreDistFresh(root: string): Promise<void> {
  const distDirectory = join(root, 'packages/core/dist');
  let builtFiles: string[];
  try {
    builtFiles = await listFiles(distDirectory);
  } catch {
    throw new Error(`@nevergear/spatial-core dist is missing. ${BUILD_INSTRUCTION}`);
  }
  if (!builtFiles.length) throw new Error(`@nevergear/spatial-core dist is empty. ${BUILD_INSTRUCTION}`);

  let manifest: CoreDistManifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath(root), 'utf8')) as CoreDistManifest;
  } catch {
    throw new Error(`@nevergear/spatial-core input manifest is missing or unreadable. ${BUILD_INSTRUCTION}`);
  }

  const [inputs, outputs] = await Promise.all([fingerprintCoreInputs(root), fingerprintOutputs(root)]);
  const difference =
    firstDifference('input', manifest.inputs, inputs) ?? firstDifference('output', manifest.outputs, outputs);
  if (!difference) return;
  throw new Error(`@nevergear/spatial-core dist is stale: ${difference}. ${BUILD_INSTRUCTION}`);
}

/** Register a watch-mode rerun check without rerunning it in every test worker. */
export function registerCoreDistFreshnessRerun(project: TestsRerunRegistrar, root: string): void {
  project.onTestsRerun(async (testFiles) => {
    try {
      await assertCoreDistFresh(root);
    } catch (error) {
      // Vitest has no veto result for this hook and rethrowing escapes as an unhandled rejection
      // that ends the watch session. Blocking the specifications keeps that one rerun alive.
      testFiles.length = 0;
      console.error(error instanceof Error ? error.message : String(error));
    }
  });
}

/** Vitest global setup: check startup once, then every watch-mode rerun before workers start. */
export default async function checkCoreDistFreshness(project: TestProject): Promise<void> {
  const root = fileURLToPath(new URL('../', import.meta.url));
  await assertCoreDistFresh(root);
  registerCoreDistFreshnessRerun(project, root);
}
