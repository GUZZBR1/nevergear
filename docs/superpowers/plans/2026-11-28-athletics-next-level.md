# Athletics Next Level Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Athletics measure standing/walking/running, cadence-led intensity, and body-driven runner form, then use that measurement for both race effort and the player's Mii.

**Architecture:** Add a pure locomotion analyzer in `src/kinematics/` that builds on the existing torso cadence evidence, exposes gait/cadence/phase/confidence/intensity/form as one immutable reading, passes it through `Perception` to Athletics, and uses it to drive race effort plus optional measured-form modulation in `MiiRunner`. No worker, camera, or pose-model changes.

**Tech Stack:** TypeScript strict, Vitest, React/Three.js, existing `TorsoVerticalChannel`, `CadenceTracker`, `ActionPipeline`, `Race`, and `MiiRunner`.

**Spec:** `docs/athletics-next-level-design.md`; research basis `docs/athletics-next-level-research.md`.

## Global Constraints

- Developer-facing docs/comments in English; player-facing text remains bilingual through existing localization helpers.
- Detectors in `src/kinematics/` stay pure: no DOM or Three.js imports.
- No worker protocol or MediaPipe model changes.
- Occluded/low-confidence legs are absent data, never inferred measurements.
- Existing legacy-track sprint behavior must remain green unless a regression test intentionally pins a safer behavior.
- Final verification: `npm test`, `npm run lint`, `npm run build`.
- Commit after every completed task; one logical change per commit.

## Review Focus

- Low or uneven frame rates (10–15 fps): gait and phase must remain stable without inventing steps.
- Cropped knees/wrists: missing limbs must reduce only their own confidence/amplitudes, not torso cadence.
- Big arm movement while walking or standing: must not classify as running.
- Smooth economical running: must still classify as running when cadence evidence is real.
- Blackouts/blur bursts: may coast briefly, but must damp rather than freeze the Mii mid-stride or run forever.

---

### Task 1: Surface cadence evidence without changing legacy speed behavior

**Files:**
- Modify: `src/kinematics/cadenceTracker.ts`
- Test: `tests/locomotionEvidence.test.ts`
- Existing regression tests: `tests/cadenceTrust.test.ts`, `tests/pace.test.ts`, `tests/walk.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CadenceEvidence {
    walking: boolean;
    periodic: boolean;
    knee: boolean;
    lateral: boolean;
    lastStepAtMs: number;
    lastStrideAtMs: number;
  }

  export interface CadenceResult {
    cadenceSpm: number;
    speed01: number;
    step?: 'left' | 'right';
    running: boolean;
    evidence: CadenceEvidence;
  }
  ```

- [ ] **Step 1: Write failing tests**

In `tests/locomotionEvidence.test.ts`, use `cadenceHarness()` and `poseWithHipBounce()` to assert:

- a 100–120 spm lateral/vertical walking fixture eventually returns `evidence.walking === true` and `running === false`;
- a 170 spm bouncing fixture eventually returns `running === true` and `evidence.periodic === true`;
- the full-body alternating-knee fixture from `tests/athleticsTrackingRobustness.test.ts` returns `evidence.knee === true`;
- every result includes finite `lastStepAtMs`/`lastStrideAtMs` sentinel semantics (`-Infinity` before evidence, finite after evidence).

- [ ] **Step 2: Run the new test and verify it fails**

Run: `npx vitest run tests/locomotionEvidence.test.ts`
Expected: compile failure because `CadenceResult.evidence` does not exist.

- [ ] **Step 3: Implement additive evidence in `CadenceTracker`**

Add `CadenceEvidence` and populate it at the three existing return points in `src/kinematics/cadenceTracker.ts`. Do not change cadence values, `speed01`, trust gates, or event timing in this task.

- [ ] **Step 4: Run focused regression tests**

Run: `npx vitest run tests/locomotionEvidence.test.ts tests/cadenceTrust.test.ts tests/pace.test.ts tests/walk.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/kinematics/cadenceTracker.ts tests/locomotionEvidence.test.ts
git commit -m "Surface cadence evidence for locomotion analysis"
```

---

### Task 2: Add the pure locomotion analyzer for gait, cadence confidence, phase, and intensity

**Files:**
- Create: `src/kinematics/locomotion.ts`
- Test: `tests/locomotion.test.ts`

**Interfaces:**
- Consumes: `CadenceResult`/`CadenceEvidence` from Task 1; `TorsoVerticalSample` from `src/kinematics/torsoVertical.ts`; `speedFromCadence`.
- Produces:
  ```ts
  export type LocomotionGait = 'still' | 'walk' | 'run';

  export interface RunnerForm {
    verticalBounce01: number;
    lateralSway01: number;
    armSwing01: number;
    kneeLift01: number;
    elbowBend01: number;
    torsoTwist: number;
  }

  export interface LocomotionReading {
    measuredAtMs: number;
    gait: LocomotionGait;
    cadenceSpm: number;
    cadenceConfidence01: number;
    stepPhaseRad: number;
    step?: 'left' | 'right';
    intensity01: number;
    form: RunnerForm;
    visibility: { torso01: number; arms01: number; legs01: number };
    coasting: boolean;
  }

  export class LocomotionAnalyzer {
    update(
      sample: TorsoVerticalSample | undefined,
      snapshot: PoseSnapshot,
      nowMs: number,
      suspend?: boolean,
    ): { cadence: CadenceResult; reading: LocomotionReading };
    reset(): void;
  }
  ```

- [ ] **Step 1: Write failing gait/intensity tests**

In `tests/locomotion.test.ts`, build a small harness that pairs `TorsoVerticalChannel` with `LocomotionAnalyzer` and feeds synthetic poses at 33 ms intervals:

- 110 spm walking settles to `gait === 'walk'`, `cadenceSpm` within roughly ±15 spm, and lower `intensity01` than a 175 spm run;
- 175 spm running settles to `gait === 'run'` and `intensity01 > 0.55`;
- a still sequence settles to `gait === 'still'` and `intensity01 === 0`;
- arm-vertical oscillation without lateral/vertical locomotion evidence never becomes `run`.

- [ ] **Step 2: Write failing phase/hysteresis tests**

Add tests asserting:

- phase advances by close to `π * cadenceSpm / 60` radians per second once cadence is locked;
- step events correct phase toward a multiple of `π` without a discontinuity larger than `π/2` in one frame;
- crossing upward through the high-130s enters `run`, then a small dip into the low-130s does not immediately flap back to `walk`;
- after a sustained stop the phase coasts/damps rather than freezing instantly.

- [ ] **Step 3: Run tests and verify they fail**

Run: `npx vitest run tests/locomotion.test.ts`
Expected: compile failure because `src/kinematics/locomotion.ts` does not exist.

- [ ] **Step 4: Implement `LocomotionAnalyzer`**

Own one `CadenceTracker` internally. Implement:

- gait state machine with hysteresis around the 135–140 spm transition;
- confidence from cadence evidence kind/recency and tracking continuity, clamped 0–1;
- monotonic phase oscillator advanced by measured cadence and damped-corrected by step events;
- intensity formula: cadence base from `speedFromCadence(cadenceSpm)`, bounded form modulation of about ±15% (`0.85–1.15×`), clamped 0–1;
- neutral form values for this task (real form arrives in Task 3) so intensity remains predominantly cadence-led;
- reset semantics matching the underlying tracker.

Keep constants named and local; do not tune gameplay constants yet.

- [ ] **Step 5: Run tests and verify they pass**

Run: `npx vitest run tests/locomotion.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/kinematics/locomotion.ts tests/locomotion.test.ts
git commit -m "Add locomotion gait phase and intensity analyzer"
```

---

### Task 3: Measure confidence-aware form amplitudes

**Files:**
- Modify: `src/kinematics/locomotion.ts`
- Test: `tests/locomotionForm.test.ts`
- Fixture if needed: `tests/fixtures/syntheticPose.ts`

**Interfaces:**
- Consumes: `LocomotionAnalyzer.update(...)` from Task 2.
- Produces: populated `RunnerForm` and `visibility` fields with the exact names from Task 2.

- [ ] **Step 1: Write failing form tests**

Test deterministic synthetic sequences:

- bouncing torso produces higher `verticalBounce01` than a still torso;
- alternating wrists produce higher `armSwing01` than still arms;
- visible alternating knees produce nonzero `kneeLift01` and `visibility.legs01 > 0`;
- hiding knees or marking them low-confidence makes `kneeLift01` decay to 0 and `visibility.legs01` become 0 without changing torso cadence;
- bent elbows produce higher `elbowBend01` than straight elbows when shoulder/elbow/wrist world landmarks are confident;
- depth-separated shoulders produce signed nonzero `torsoTwist`;
- all values are finite and inside their documented ranges (`torsoTwist` approximately -1..1, the rest 0..1).

- [ ] **Step 2: Run tests and verify they fail**

Run: `npx vitest run tests/locomotionForm.test.ts`
Expected: failures because form fields remain neutral.

- [ ] **Step 3: Implement rolling form measurement in `LocomotionAnalyzer`**

Use only confidence/in-frame checked observations:

- torso vertical/lateral amplitudes from `TorsoVerticalSample` normalized by shoulder width over about 1–1.5 s;
- arm swing from wrist/elbow vertical positions relative to shoulders, with weight given to anti-phase oscillation;
- knee lift from finite `kneeDelta` plus hip/knee visibility; absent when legs fail checks;
- elbow bend from world shoulder/elbow/wrist joint cosines;
- torso twist from depth-separated world shoulders normalized by shoulder width;
- per-channel smoothing and decay toward zero when evidence disappears.

No interpolation toward low-confidence or hallucinated joints.

- [ ] **Step 4: Run tests and verify they pass**

Run: `npx vitest run tests/locomotionForm.test.ts tests/locomotion.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/kinematics/locomotion.ts tests/locomotionForm.test.ts tests/fixtures/syntheticPose.ts
git commit -m "Measure locomotion form amplitudes"
```

---

### Task 4: Pass locomotion readings through the action pipeline and perception boundary

**Files:**
- Modify: `src/kinematics/actionPipeline.ts`
- Modify: `src/perception.ts`
- Modify: `src/ui/GameCanvas.tsx`
- Test: `tests/locomotionPipeline.test.ts`, `tests/perception.test.ts`

**Interfaces:**
- Consumes: `LocomotionAnalyzer` and `LocomotionReading` from Tasks 2–3.
- Produces:
  - `ActionPipeline.update(...)` return gains `locomotion: LocomotionReading`;
  - `GameEngineHandle` gains `setLocomotion?(reading: LocomotionReading): void`;
  - `Perception` calls `engine?.setLocomotion?.(result.locomotion)` once per pose frame.

- [ ] **Step 1: Write failing pipeline tests**

In `tests/locomotionPipeline.test.ts`:

- a valid torso frame returns a `locomotion` reading with the same timestamp as the snapshot;
- sprint events and `controls.cadenceSpm` remain consistent with `locomotion.cadenceSpm`;
- during a brief torso blackout the reading is marked `coasting` or decays cleanly rather than disappearing;
- reset returns the analyzer to neutral/still state.

In `tests/perception.test.ts`, add/extend a test double engine proving `setLocomotion` receives the reading once per processed frame.

- [ ] **Step 2: Run tests and verify they fail**

Run: `npx vitest run tests/locomotionPipeline.test.ts tests/perception.test.ts`
Expected: compile failure because `locomotion`/`setLocomotion` do not exist.

- [ ] **Step 3: Replace the pipeline's direct cadence owner with `LocomotionAnalyzer`**

In `ActionPipeline`:

- replace the direct `CadenceTracker` field with `LocomotionAnalyzer`;
- call `update(sample, snapshot, timestampMs, jump.suppressesCadence)`;
- keep emitting the same sprint/step events from the returned `cadence` so legacy behavior does not regress;
- return `locomotion` in the update result;
- coast using the analyzer/reading state without inventing motion after the existing coast timeout;
- reset the analyzer in `resetDetectors()`.

Add the optional setter to `GameEngineHandle` and the forwarding call in `Perception`.

- [ ] **Step 4: Run focused and legacy regression tests**

Run: `npx vitest run tests/locomotionPipeline.test.ts tests/perception.test.ts tests/kinematics.test.ts tests/torsoActionPipeline.test.ts tests/athleticsTrackingRobustness.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/kinematics/actionPipeline.ts src/perception.ts src/ui/GameCanvas.tsx tests/locomotionPipeline.test.ts tests/perception.test.ts
git commit -m "Pass locomotion readings to game engines"
```

---

### Task 5: Let the Mii render measured form without breaking legacy callers

**Files:**
- Modify: `src/games/athletics/miiRunner.ts`
- Test: `tests/athleticsRunner.test.ts`, `tests/miiRunnerForm.test.ts`

**Interfaces:**
- Consumes: `RunnerForm` from Task 2.
- Produces:
  ```ts
  animate(
    stridePhase: number,
    speed01: number,
    lean: number,
    celebration01?: number,
    measuredForm?: RunnerForm,
  ): void;
  ```

- [ ] **Step 1: Write failing animation tests**

In `tests/miiRunnerForm.test.ts`, inspect rotations/positions through `root.traverse` or targeted joint references:

- a high `armSwing01` form changes shoulder rotations relative to the same phase/speed with no form;
- high `kneeLift01` increases knee/hip amplitude relative to low `kneeLift01`;
- high `verticalBounce01` increases body vertical bob amplitude;
- signed `torsoTwist` changes body yaw in the matching direction;
- `elbowBend01` changes elbow rotation;
- calling `animate` without `measuredForm` exactly preserves the legacy speed-only behavior already tested in `tests/athleticsRunner.test.ts`.

- [ ] **Step 2: Run tests and verify they fail**

Run: `npx vitest run tests/miiRunnerForm.test.ts`
Expected: failures because the optional parameter is ignored/absent.

- [ ] **Step 3: Implement measured-form modulation**

Extend `MiiRunner.animate` backward-compatibly. Blend measured form over the existing procedural envelopes rather than replacing them:

- knee/hip amplitude scales with `kneeLift01` when present;
- shoulder counter-swing scales with `armSwing01`;
- elbow flexion scales with `elbowBend01`;
- body bob scales with `verticalBounce01`;
- lateral body shift/roll scales with `lateralSway01`;
- torso yaw uses signed `torsoTwist`;
- missing form channels fall back to speed-derived defaults.

Keep all outputs finite and celebration blending unchanged.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/miiRunnerForm.test.ts tests/athleticsRunner.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/games/athletics/miiRunner.ts tests/miiRunnerForm.test.ts tests/athleticsRunner.test.ts
git commit -m "Let athletics runner render measured form"
```

---

### Task 6: Drive Athletics race effort and player animation from locomotion

**Files:**
- Modify: `src/games/athletics/AthleticsGame.ts`
- Modify if needed: `src/games/athletics/race.ts`
- Test: `tests/athleticsLocomotion.test.ts`, `tests/race.test.ts`

**Interfaces:**
- Consumes: `setLocomotion(reading)` from Task 4; measured-form-capable `MiiRunner.animate` from Task 5.
- Produces: Athletics stores the latest reading and uses it for race effort, player phase, and player form. Rivals remain speed-driven.

- [ ] **Step 1: Write failing Athletics integration tests**

In `tests/athleticsLocomotion.test.ts`, instantiate the game with the established renderer-less testing pattern if one exists, or test extracted pure helpers if the game cannot be constructed in node:

- `setLocomotion` with high-intensity running causes `race.effort01`/speed behavior equivalent to calling `setEffort(reading.intensity01, reading.measuredAtMs)`;
- player stride phase follows `reading.stepPhaseRad` rather than the old speed-derived phase while the reading is trustworthy;
- fallback to speed-derived phase occurs when no current reading exists;
- player `mii.animate` receives measured form while rivals do not (test through an extracted helper or a spyable wrapper; do not expose mutable internals just for the test);
- warm-up still uses the same reading so the player sees the Mii mirror them before the race starts.

- [ ] **Step 2: Run tests and verify they fail**

Run: `npx vitest run tests/athleticsLocomotion.test.ts`
Expected: compile/runtime failure because `setLocomotion` does not exist on `AthleticsGame`.

- [ ] **Step 3: Implement Athletics integration**

In `AthleticsGame`:

- add `setLocomotion(reading: LocomotionReading): void` ordered by capture timestamp;
- forward `race.setEffort(reading.intensity01, reading.measuredAtMs)`;
- store the latest reading and use its phase/form for the player while fresh/coasting;
- preserve the existing `setEffort` path as a fallback for tests/manual callers without a locomotion reading;
- keep race translation speed/momentum unchanged;
- pass measured form only for the player, not rivals.

Refactor only the smallest seam needed for deterministic testing.

- [ ] **Step 4: Run focused and race regression tests**

Run: `npx vitest run tests/athleticsLocomotion.test.ts tests/race.test.ts tests/athleticsRace.test.ts tests/gameCanvasAthletics.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/games/athletics/AthleticsGame.ts src/games/athletics/race.ts tests/athleticsLocomotion.test.ts tests/race.test.ts
git commit -m "Drive athletics from measured locomotion"
```

---

### Task 7: Tune the bar against real locomotion expectations and finish validation

**Files:**
- Modify only if tests expose tuning needs: `src/kinematics/locomotion.ts`, `src/games/athletics/race.ts`
- Test: `tests/athleticsLocomotionScale.test.ts`, plus full suite

**Interfaces:**
- Consumes: all previous interfaces; no new public API.

- [ ] **Step 1: Write failing scale tests**

Create scenarios through the pipeline/game seam:

- 100 spm walking reads clearly below 170–180 spm running on `energy01` and race target speed;
- 130 spm fast walking remains below the run-state cadence band;
- 172–180 spm in-place running reaches high but not prematurely saturated intensity;
- a compact run at the same cadence as a high-amplitude run differs by only the bounded modulation, not by a walk/run classification flip;
- big arms while standing remain near zero locomotion intensity.

- [ ] **Step 2: Run tests and verify current behavior**

Run: `npx vitest run tests/athleticsLocomotionScale.test.ts`
Expected: at least one failure before tuning; if all pass, document that in the commit rather than inventing tuning.

- [ ] **Step 3: Tune only pinned constants**

Adjust gait hysteresis timing, form normalization, or the bounded modulation weights until the scenarios pass. Do not alter the scientific cadence anchors: 100/130 walking and 135–140 transition.

- [ ] **Step 4: Run the full quality gate**

Run:
```bash
npm test
npm run lint
npm run build
```
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/kinematics/locomotion.ts src/games/athletics/race.ts tests/athleticsLocomotionScale.test.ts docs/athletics-next-level-research.md docs/athletics-next-level-design.md docs/superpowers/plans/2026-11-28-athletics-next-level.md
git commit -m "Tune athletics locomotion intensity scale"
```

---

## Self-review notes

- Spec coverage: every major design section maps to Tasks 1–7; worker/model non-goals are preserved by having no worker tasks.
- Type consistency: `LocomotionReading`, `RunnerForm`, and `LocomotionAnalyzer.update` are defined once in Task 2 and consumed unchanged later.
- Review focus inputs are covered by Tasks 2, 3, 4, and 7 tests.
- No subagent-specific handoff is required; tasks are sequential because later tasks consume earlier interfaces.
