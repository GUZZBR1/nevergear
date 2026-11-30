import { spawn, type SpawnOptions } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { snapshotCoreInputs, writeCoreDistManifest } from './check-core-dist-freshness.ts';

type InputSnapshots = Awaited<ReturnType<typeof snapshotCoreInputs>>;

interface BuildCoreOptions {
  snapshotInputs?: () => Promise<InputSnapshots>;
  runBuild?: () => Promise<number>;
  writeManifest?: () => Promise<void>;
}

function sameFingerprints(left: InputSnapshots, right: InputSnapshots): boolean {
  const leftPaths = Object.keys(left);
  const rightPaths = Object.keys(right);
  return (
    leftPaths.length === rightPaths.length && leftPaths.every((path) => isDeepStrictEqual(left[path], right[path]))
  );
}

interface WorkspaceBuildLaunch {
  command: string;
  args: string[];
  options: SpawnOptions;
}

export function workspaceBuildLaunch(root: string, platform: NodeJS.Platform = process.platform): WorkspaceBuildLaunch {
  const windows = platform === 'win32';
  return {
    command: windows ? 'cmd.exe' : 'npm',
    args: windows
      ? ['/d', '/s', '/c', 'npm.cmd run build:inner --workspace @nevergear/spatial-core']
      : ['run', 'build:inner', '--workspace', '@nevergear/spatial-core'],
    options: { cwd: root, stdio: 'inherit', shell: false },
  };
}

function runWorkspaceBuild(root: string): Promise<number> {
  const launch = workspaceBuildLaunch(root);
  return new Promise((resolveExit, reject) => {
    const child = spawn(launch.command, launch.args, launch.options);
    child.on('error', reject);
    child.on('close', (code) => resolveExit(code ?? 1));
  });
}

/**
 * Build core and certify the result only when the input snapshot is stable across the whole build.
 * The workspace package exposes the same entrypoint so direct workspace builds get the same guarantee.
 */
export async function buildCore(root: string, options: BuildCoreOptions = {}): Promise<number> {
  const snapshotInputs = options.snapshotInputs ?? (() => snapshotCoreInputs(root));
  const runBuild = options.runBuild ?? (() => runWorkspaceBuild(root));
  const before = await snapshotInputs();
  const buildCode = await runBuild();
  if (buildCode !== 0) return buildCode;

  const after = await snapshotInputs();
  if (!sameFingerprints(before, after)) {
    console.error('@nevergear/spatial-core inputs changed during the build; rerun `npm run build:core`.');
    return 1;
  }
  const writeManifest =
    options.writeManifest ??
    (() =>
      writeCoreDistManifest(
        root,
        Object.fromEntries(Object.entries(after).map(([path, snapshot]) => [path, snapshot.sha256])),
      ));
  await writeManifest();
  return 0;
}

const entrypoint = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : undefined;
if (import.meta.url === entrypoint) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  process.exitCode = await buildCore(root);
}
