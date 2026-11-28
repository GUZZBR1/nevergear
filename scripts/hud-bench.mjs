// HUD hot-path benchmark. Compares the previous publisher (deep value snapshot + two Object.keys
// arrays on every publish) with the current one (copy every SNAPSHOT_EVERY publishes, one key pass
// for equality). Both consume the same generated HUD states, so the numbers isolate the change.
//
//   node scripts/hud-bench.mjs [iterations]
//
// Reported: best-of-5 wall time and publishes delivered, plus a median-of-5 per-publish cost.
// Run on the same machine before/after a change; the repo's rule is to benchmark perf claims.

const SNAPSHOT_EVERY = 64;
const ITERATIONS = Number(process.argv[2] ?? 200_000);

function snapshot(value) {
  if (Array.isArray(value)) return value.map(snapshot);
  if (value !== null && typeof value === 'object') {
    const copy = {};
    for (const key of Object.keys(value)) copy[key] = snapshot(value[key]);
    return copy;
  }
  return value;
}

function equalOld(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!equalOld(a[i], b[i])) return false;
    return true;
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) if (!Object.hasOwn(b, key) || !equalOld(a[key], b[key])) return false;
    return true;
  }
  return false;
}

function equalNew(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!equalNew(a[i], b[i])) return false;
    return true;
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    let keys = 0;
    for (const key in a) {
      if (!Object.hasOwn(a, key)) continue;
      keys += 1;
      if (!Object.hasOwn(b, key) || !equalNew(a[key], b[key])) return false;
    }
    return keys === Object.keys(b).length;
  }
  return false;
}

// A representative athletics HUD: scoreboard, status, feedback, banner, energy and three runners.
function stateAt(i) {
  return {
    score: Math.floor(i / 7),
    label: String(i % 1000).padStart(5, '0'),
    speed01: Math.round(((i % 100) / 100) * 100) / 100,
    status: 'Corra no lugar, mexendo os braços',
    feedback: { id: i, kind: 'clear', text: `${i} m` },
    banner: { title: 'CORRA', detail: 'mantenha o ritmo' },
    energy: { value01: 0.8, label: 'SUA ENERGIA', coaching: 'Ritmo bom' },
    runners: [
      { name: 'Você', progress01: 0.4, you: true },
      { name: 'Rival', progress01: 0.38, you: false },
      { name: 'Rival 2', progress01: 0.3, you: false },
    ],
    finished: undefined,
  };
}

function run(equal, snapshotEvery) {
  let last;
  let hasLast = false;
  let delivered = 0;
  const started = process.hrtime.bigint();
  for (let i = 0; i < ITERATIONS; i += 1) {
    const state = stateAt(i);
    if (hasLast && equal(last, state)) continue;
    delivered += 1;
    last = snapshotEvery && delivered % snapshotEvery === 0 ? snapshot(state) : state;
    hasLast = true;
  }
  const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
  return { elapsed, delivered };
}

function bench(name, factory) {
  const runs = [];
  for (let round = 0; round < 5; round += 1) runs.push(factory());
  runs.sort((a, b) => a.elapsed - b.elapsed);
  const best = runs[0];
  const median = runs[Math.floor(runs.length / 2)];
  console.log(
    `${name.padEnd(6)} best ${best.elapsed.toFixed(1)} ms · median ${median.elapsed.toFixed(1)} ms · ` +
      `${((median.elapsed * 1e6) / ITERATIONS).toFixed(0)} ns/publish · ${best.delivered} delivered`,
  );
  return median.elapsed;
}

console.log(`HUD publisher benchmark · ${ITERATIONS} input states · node ${process.version}`);
const before = bench('before', () => run(equalOld, 1));
const after = bench('after', () => run(equalNew, SNAPSHOT_EVERY));
console.log(`speedup: ${(before / after).toFixed(2)}× on the compare+publish path`);
