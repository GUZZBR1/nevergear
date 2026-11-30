import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fingerprintCoreInputs, writeCoreDistManifest } from './check-core-dist-freshness.ts';

type InputFingerprints = Awaited<ReturnType<typeof fingerprintCoreInputs>>;

interface BuildCoreOptions {
  fingerprintInputs?: () => Promise<InputFingerprints>;
  runBuild?: () => Promise<number>;
  writeManifest?: () => Promise<void>;
}

function sameFingerprints(left: InputFingerprints, right: InputFingerprints): boolean {
  const leftPaths = Object.keys(left);
  const rightPaths = Object.keys(right);
  return leftPaths.length === rightPaths.length && leftPaths.every((path) => left[path] === right[path]);
}

function runWorkspaceBuild(root: string): Promise<number> {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return new Promise((resolveExit, reject) => {
    const child = spawn(npm, ['run', 'build:inner', '--workspace', '@nevergear/spatial-core'], {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('close', (code) => resolveExit(code ?? 1));
  });
}

/**
 * Build core and certify the result only when the input snapshot is stable across the whole build.
 * The workspace package exposes the same entrypoint so direct workspace builds get the same guarantee.
 */
export async function buildCore(root: string, options: BuildCoreOptions = {}): Promise<number> {
  const fingerprintInputs = options.fingerprintInputs ?? (() => fingerprintCoreInputs(root));
  const runBuild = options.runBuild ?? (() => runWorkspaceBuild(root));
  const before = await fingerprintInputs();
  const buildCode = await runBuild();
  if (buildCode !== 0) return buildCode;

  const after = await fingerprintInputs();
  if (!sameFingerprints(before, after)) {
    console.error('@nevergear/spatial-core inputs changed during the build; rerun `npm run build:core`.');
    return 1;
  }
  const writeManifest = options.writeManifest ?? (() => writeCoreDistManifest(root, after));
  await writeManifest();
  return 0;
}

const entrypoint = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : undefined;
if (import.meta.url === entrypoint) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  process.exitCode = await buildCore(root);
}
