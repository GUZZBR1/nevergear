# Athletics Next Level — approved-candidate design

Date: November 28, 2026 · Status: approved by user on November 28, 2026 · Research basis: `docs/athletics-next-level-research.md`.

## Goal

Athletics should measure locomotion, not generic motion:

- standing, walking, and running are distinct states;
- cadence and locomotion amplitude determine the effort bar and race speed;
- the player's Mii visibly moves with the player's cadence and form rather than playing a speed-driven generic run cycle.

This design intentionally does **not** replace the pose model, worker, camera pipeline, or race structure. The next-level jump is measurement architecture and avatar control.

## Non-goals

- No skeletal puppeteering of hallucinated legs. Cropped or low-confidence legs are absent data.
- No worker protocol or MediaPipe model change in this branch.
- No attempt to infer exact footstrike, contact time, or clinical gait metrics from a frontal laptop webcam.
- No neural animation model. The Mii remains procedural, but its phase and amplitudes become body-measured.

## Architecture

### 1. A pure locomotion reading

Add a pure detector module in `src/kinematics/`, owned by `ActionPipeline`, that turns each valid torso/pose frame into a first-class reading:

```ts
type LocomotionGait = 'still' | 'walk' | 'run';

interface LocomotionReading {
  measuredAtMs: number;
  gait: LocomotionGait;
  cadenceSpm: number;
  cadenceConfidence01: number;
  /** Continuous measured stride phase in radians; step events correct it without snapping. */
  stepPhaseRad: number;
  step?: 'left' | 'right';
  /** Cadence-led race input, 0–1 before the race's warm-up scaling. */
  intensity01: number;
  form: {
    verticalBounce01: number;
    lateralSway01: number;
    armSwing01: number;
    kneeLift01: number;
    elbowBend01: number;
    /** Signed torso twist, normalized to roughly -1..1; positive/negative mirror the shoulder line. */
    torsoTwist: number;
  };
  visibility: {
    torso01: number;
    arms01: number;
    legs01: number;
  };
  /** True while a short blackout is coasting from the last trusted measurement. */
  coasting: boolean;
}
```

The exact field set may shrink during implementation, but the conceptual contract does not: gait, cadence, phase, confidence, intensity, and form amplitudes are separate measurements.

### 2. Build on the existing cadence evidence instead of replacing it

`CadenceTracker` already contains the hard-won torso logic: rise timing, walking weight transfer, lateral corroboration, periodicity, confidence-gated knee alternation, fast-feet support, dropout behavior, and jump suppression. The new module extends/surfaces that evidence rather than starting over.

Expected internal changes:

- expose whether the current evidence is walking or running instead of forcing consumers to infer it from `speed01`;
- expose evidence quality/recency needed for confidence and phase correction;
- keep the existing `speed01`/`sprint` behavior for the legacy obstacle course unless a test proves a change is safe.

### 3. Gait classification uses cadence with hysteresis

Scientific anchors:

- walking intensity: roughly 100–130 spm;
- walk-to-run transition: roughly 135–140 spm;
- in-place running: often 170–180 spm.

The detector uses hysteresis rather than a brittle threshold:

- walk→run near the high 130s only after sustained trusted evidence;
- run→walk lower down, so 134–140 spm does not flap;
- no periodic locomotion evidence means still after the normal short hold/coast;
- arm waving alone never opens the running state.

Exact timing constants are implementation details tuned by deterministic tests, not gameplay copy.

### 4. Cadence leads intensity; amplitude modulates it

The race input changes meaning:

- cadence supplies the base intensity through the existing research-anchored cadence-to-speed curve;
- vertical bounce, arm swing, and trusted knee lift adjust it by a bounded amount;
- amplitude is a correction, not the classifier — a compact efficient run still reads as running, and big arm waves during walking do not become sprinting.

The existing warm-up flow remains, but it now calibrates a cadence-led input rather than raw movement speed. The player-facing flow and bilingual copy do not need to change in the first implementation.

### 5. A continuous measured phase oscillator

The runner's visible stride phase becomes a body measurement:

- cadence advances a continuous phase oscillator;
- step events correct the oscillator toward the nearest footstep boundary with damping, never a snap;
- brief blackouts coast the phase forward with decaying cadence;
- sustained loss or a genuinely still player damps the avatar back to idle rather than freezing mid-stride;
- when no trustworthy locomotion measurement exists, Athletics falls back to the old speed-driven phase as a safety behavior.

This is the key separation: track translation speed can keep momentum while limb timing follows the player.

### 6. Confidence-aware form amplitudes

The form mirror is hybrid procedural animation driven by measurements:

- **vertical bounce** scales the Mii's body bob;
- **arm swing** scales counter-swing amplitude;
- **elbow bend** changes how bent the arms are when confidently measured;
- **knee lift** scales knee/hip amplitude only when hips and knees are truly visible and confident;
- **lateral sway** scales side-to-side weight transfer;
- **shoulder twist** rotates the torso when depth evidence is trustworthy.

Every amplitude is smoothed separately and decays toward the speed-derived default when its evidence disappears. Occluded joints are never interpolated toward fake measurements.

### 7. Mii animation API stays backward-compatible

`MiiRunner.animate` keeps its current arguments and gains an optional measured form object. Legacy track and rivals can continue using speed-derived form. Athletics passes measured form only for the player:

```ts
animate(stridePhase, speed01, lean, celebration01?, measuredForm?);
```

Inside the runner, measured form modulates the existing procedural gait envelopes. Walking uses lower bounce/knee lift and longer contact-looking motion; running uses stronger knee lift, counter-rotation, forward lean, and arm pump. This is not direct joint retargeting, but it is direct body-driven animation.

### 8. Game plumbing

No worker or pose protocol change is needed.

- `ActionPipeline.update` returns the locomotion reading alongside the existing controls/events/raw effort.
- `Perception` passes it to engines through a new optional `setLocomotion(reading)` handle.
- `AthleticsGame` stores the newest reading by capture timestamp and forwards the race-relevant intensity to `Race`.
- `Race` keeps its warm-up/reference/momentum logic, with tests pinning the new meaning of effort.
- Legacy games ignore the optional setter.

State ownership stays simple: `ActionPipeline` owns detector state; `AthleticsGame` owns the latest immutable reading; `Race` owns race physics. Frames are still processed in order on the main thread. There are no transferred buffers or worker lifecycle changes.

## Test-first acceptance coverage

New deterministic tests must fail before implementation:

1. Walking at about 100–120 spm classifies as walk and produces lower intensity than running at 170–180 spm.
2. Fast walking near the transition does not flap between walk/run; hysteresis holds state.
3. A compact smooth run at running cadence still counts as running even with little head bounce.
4. Walking with exaggerated arm swinging does not become running.
5. In-place cadences around 172–180 spm do not saturate too early and produce run-state output.
6. The measured phase advances at measured cadence and corrects smoothly on step events.
7. A short blackout coasts cadence/phase; sustained stillness or tracking loss damps to idle.
8. Hidden/cropped legs remove knee-derived style but do not remove torso cadence.
9. Visible alternating knees increase confidence and scale the Mii's knee amplitude.
10. Arm amplitude and elbow bend measurably change the player's Mii while rivals remain speed-driven.
11. Race speed/energy now follows the locomotion reading rather than generic movement alone.
12. Existing athletics, cadence, dropout, walk, race, and legacy-track tests remain green.

## Verification

Final gate:

```bash
npm test
npm run lint
npm run build
```

Because this branch changes main-thread kinematics and animation but not inference, no pose-model performance claim is needed. If profiling shows the new per-frame analysis is material, measure it with the existing benchmark practice before optimizing.

## Deliberate tradeoff

The Mii will not literally copy every joint angle. That is intentional: frontal webcam pose is too unstable for direct skeletal puppeteering, especially when knees are cropped. The design mirrors the parts that are both visible and meaningful — rhythm, gait, bounce, arm pump, knee lift, sway, twist, and elbow shape — while procedural animation fills the gaps. That is the credible route to “the little guy moves like I move” without making the avatar jitter with every pose hallucination.
