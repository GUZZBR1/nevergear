# Athletics Next Level — locomotion intensity and avatar mirroring research

Date: November 28, 2026 · Branch: `feat/athletics-next-level` based on `8987a45`.

Question: how can Athletics measure the player's real locomotion — standing, walking, running, and how hard they are running — accurately enough that the energy bar and the Mii's visible gait mirror the player's body rather than merely following a generic speed value?

This note combines the existing repository research with newly checked primary sources. It is not an implementation plan.

## 1. What the current build actually measures

The current chain is:

```text
PoseSnapshot
  → TorsoVerticalChannel
  → CadenceTracker (cadence, step events, running gate)
  → IntensityMeter (movement speed, gated by cadence.running)
  → Race.setEffort(raw scalar)
  → race speed + Mii animation
```

Important consequences:

- `Race` consumes only `rawEffort`; the measured `cadenceSpm` and `sprintSpeed01` already produced by `ActionPipeline` are not used by Athletics.
- `IntensityMeter` is a movement-speed meter: vertical wrist/head speed, torso bounce, lateral sway, elbows, and knees. It intentionally grows with both rate and movement size, but it does not know whether the player is walking or running.
- The Mii's stride phase is advanced from game speed (`strideStep(dt, shown)`), not from measured player cadence. Its knees, arms, bounce, and torso lean are therefore consequences of the game's physics, not measurements of the player's form.
- Warm-up calibration sets a personal scale for the raw camera reading. That helps camera/framing differences, but it cannot distinguish a low-amplitude fast run from a high-amplitude slow walk because both can produce similar movement speed.

Relevant files: `src/kinematics/intensity.ts`, `src/kinematics/cadenceTracker.ts`, `src/kinematics/actionPipeline.ts`, `src/games/athletics/race.ts`, `src/games/athletics/AthleticsGame.ts`, and `src/games/athletics/miiRunner.ts`.

## 2. Primary-source anchors for walking/running intensity

1. **Cadence is a defensible intensity ruler for walking.** The CADENCE-Adults studies link heuristic cadences of 100, 110, 120, and 130 steps/min to approximately 3, 4, 5, and 6 METs in treadmill walking. Sources: [21–40 year olds, PMC6337834](https://pmc.ncbi.nlm.nih.gov/articles/PMC6337834/), [41–60 year olds, PMC7654058](https://pmc.ncbi.nlm.nih.gov/articles/PMC7654058/), [61–85 year olds, PMC8461976](https://pmc.ncbi.nlm.nih.gov/articles/PMC8461976/).
2. **Cadence is also the best simple walk/run boundary.** In Chase et al. 2023, cadence values of 134, 139, and 141 steps/min were equally accurate; the paper supports a practical **135–140 steps/min** walk-to-run transition range, with 92.9% classification accuracy in the dataset. Source: [Cadence as an Indicator of the Walk-to-Run Transition, PMC10526715](https://pmc.ncbi.nlm.nih.gov/articles/PMC10526715/).
3. **Running in place is naturally fast.** A 2026 in-place-running study measured self-selected in-place running at **172.35 steps/min** and 180-bpm ultra-slow jogging at **178.44 steps/min** in 25 middle-aged adults. Source: [Hsieh, Liang & Chen 2026](https://link.springer.com/article/10.1186/s13102-026-02126-5). Recreational translational running is typically 150–170 steps/min, with elites often above 180. Source: [2025 cadence systematic review, PMC12440572](https://pmc.ncbi.nlm.nih.gov/articles/PMC12440572/).
4. **Implication:** cadence should be the spine of the intensity estimate. Movement amplitude should modulate it, not replace it. A player stepping at 100 spm should read as walking even if they swing their arms hard; a player at 170 spm should read as running even if their upper body is economical and smooth.

## 3. The torso is the right primary sensor — with known caveats

1. Running and walking are symmetric gaits: the center of mass oscillates vertically twice per stride, i.e. **once per step**. The vertical torso/hip channel is therefore at step frequency. Sources already collected in `docs/pesquisa-deteccao-pelo-torso.md`: [gait dynamics review](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2018.00111/full), [sacrum as CoM proxy, PubMed 19356933](https://pubmed.ncbi.nlm.nih.gov/19356933/), [torso-mounted accelerometer validation, PubMed 26695636](https://pubmed.ncbi.nlm.nih.gov/26695636/).
2. Typical treadmill running vertical oscillation is centimeters, around 6.5–13.1 cm peak-to-peak in the values already surveyed. The torso oscillates as much as or slightly more than the center of mass. This is large enough to measure with pose if the torso is visible.
3. Wearable literature validates cadence from a single torso sensor at roughly ±0.5–1.5 steps/min with multi-second windows. The game does not need laboratory accuracy; even ±5–10 steps/min is enough to separate walking, jogging, and sprinting if the estimate is stable.
4. At 30 fps and 150–190 spm there are roughly 9.5–12 samples per step cycle. At 15 fps there are still about 5–6. This is enough for sub-frame interpolated crossings plus short-window autocorrelation. FFT alone is too coarse on short windows; time-domain periods should remain primary, with periodicity as confidence/corroboration.
5. **Do not make arm swing or lateral sway the primary cadence channel.** Arm swing is mechanically coupled to locomotion but often locks to stride frequency rather than step frequency, especially in walking. Sources: [Wagenaar & van Emmerik, PubMed 10831760](https://pubmed.ncbi.nlm.nih.gov/10831760/), [Donker et al., PubMed 11303522](https://pubmed.ncbi.nlm.nih.gov/11303522/), [Pontzer et al., PubMed 19181900](https://pubmed.ncbi.nlm.nih.gov/19181900/). These channels are still valuable for avatar style and effort corroboration.

## 4. What vision evidence does — and does not — transfer

1. A smartphone BlazePose running-gait study reported good to excellent agreement with Vicon for contact time, swing time, step time, knee flexion, and foot-strike location, with temporal errors around 0.01–0.014 s for left-foot outcomes. However, it used controlled treadmill running and camera placement suited to gait analysis, and right-foot occlusion still caused discrepancies. Source: [Young et al. 2023, PMC9866353](https://pmc.ncbi.nlm.nih.gov/articles/PMC9866353/).
2. That evidence **does not directly validate** this game's frontal laptop-webcam, often hip- or waist-cropped setup. It does support using visible knees/legs as a high-trust channel when present — not depending on them.
3. MediaPipe's own documentation exposes normalized image landmarks and world landmarks with visibility/presence. Its VIDEO mode is synchronous and ordered; the recommended web livestream pattern keeps only the latest frame. Source: [Pose Landmarker guide](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker).
4. Upper-body-only use is supported by the full-body model, but invisible lower-body landmarks are estimates/hallucinations. The team's historical explanation is in [MediaPipe issue #1995](https://github.com/google/mediapipe/issues/1995). Therefore leg channels need strict presence/visibility/in-frame checks.
5. Fast movement remains a known failure mode: [issue #6239](https://github.com/google-ai-edge/mediapipe/issues/6239) reports temporal decoupling/lag during explosive movement, especially at low FPS. This argues for confidence-weighted fusion and damped coasting, not a brittle one-channel detector.

## 5. Production tracking behavior worth preserving

The repository already implements part of the production pattern from `docs/pesquisa-tracking-robusto.md`: continuous sprint input coasts with damping through short blackouts instead of dropping in a step. That behavior should extend to the richer locomotion reading:

- A short blur should not erase cadence phase or slam the avatar into idle.
- The measured phase/state should decay smoothly for a few hundred milliseconds.
- A sustained loss or a genuinely still body must still go to zero; coasting is not a license to invent running.

## 6. Animation research: phase is the right mirror variable

Real-time character-control literature repeatedly uses a cyclic locomotion phase as the latent variable that drives pose generation. The canonical example is [Phase-Functioned Neural Networks for Character Control](https://www.pure.ed.ac.uk/ws/files/35467734/phasefunction.pdf): phase makes walking/running a cycle rather than a timestamp. Procedural gait systems similarly blend example gait cycles across speed while preserving timing and contacts.

The Mii does not need a neural network. The transferable idea is simpler:

```text
measured cadence + step events → continuous player stride phase
measured gait/style amplitudes → procedural Mii pose envelopes
```

This is a fundamental change from the current model, where the Mii's phase is derived from game speed. The physics speed can still have momentum, but the visible limbs should follow the player's body. Otherwise the game can never satisfy “the little character acts the way I act.”

## 7. Measurement architecture implied by the evidence

The evidence points to a first-class locomotion measurement, not another scalar jammed into `IntensityMeter`:

```ts
interface LocomotionReading {
  measuredAtMs: number;
  trackingQuality01: number;
  gait: 'still' | 'walk' | 'run';
  cadenceSpm: number;
  cadenceConfidence01: number;
  stepPhase01: number;      // continuous phase in the current step cycle
  step?: 'left' | 'right';
  verticalBounce01: number;
  lateralSway01: number;
  armSwing01: number;
  kneeLift01: number;       // high trust only when legs are truly visible
  intensity01: number;      // cadence-led, amplitude-modulated, personally calibrated
}
```

Recommended evidence hierarchy:

1. **Vertical torso period** (shoulder midpoint, hips when available) — primary cadence and phase, because it oscillates once per step and survives cropped knees.
2. **Alternating knees** — high-trust phase, step side, knee-lift amplitude when visibility/presence/in-frame checks pass; otherwise absent, never hallucinated.
3. **Lateral weight transfer** — corroborates locomotion and helps reject arm waving, but does not drive cadence because it tends toward stride frequency.
4. **Arm swing** — measures style and effort; corroborates intensity but must not prove running alone.
5. **Vertical bounce amplitude** — modulates intensity and avatar bounce, personally normalized by warm-up.

## 8. Intensity scale implied by the evidence

A good scale separates gait classification from intensity inside that gait:

- **Still:** no trusted periodic locomotion; intensity decays to zero.
- **Walk:** roughly 70–134 spm. 100 spm is moderate walking; 130 spm is vigorous walking / near transition.
- **Run:** roughly 135+ spm, with hysteresis so 134–140 does not flap. In-place running commonly clusters around 170–180 spm; 200+ is very fast feet.
- Cadence supplies the base intensity. Bounce, knees, and arm movement adjust it modestly (for example ±15–25%) after warm-up normalization. This preserves the gameplay truth that a compact efficient run still counts as running, while making “harder form” visible.

The exact constants must be tuned through deterministic synthetic fixtures and real recordings. They should not be copied blindly from treadmill speed because running in place lacks horizontal propulsion.

## 9. Avatar mirroring implied by the evidence

The Mii should receive two separate channels:

1. **Race physics speed** — how fast it travels along the track, still governed by race rules and momentum.
2. **Body form state** — how it moves its limbs: measured gait, cadence/phase, arm swing, knee lift, torso bounce, and lean.

Minimum useful mirroring:

- walking uses a longer-contact, lower-bounce gait envelope;
- running uses higher knee lift, stronger arm counter-swing, forward lean, and more bounce;
- stride phase advances at measured cadence, with step events correcting phase;
- if knees are visible, measured knee lift scales the Mii's knees directly;
- if knees are cropped, torso bounce and cadence estimate the envelope, with lower confidence;
- arm amplitude follows measured wrist/elbow oscillation rather than game speed;
- loss of input damps form to idle rather than snapping.

## 10. Validation posture

Deterministic tests can cover the core before any real-camera tuning:

- exact synthetic cadences at 90/120/160/190 spm, including 30/15/10 fps sampling;
- walk/run classification hysteresis around 135–140 spm;
- walking with big arm swings must not become running;
- smooth running with little head bounce must still become running;
- running in place at 172–180 spm must not saturate too early;
- dropout coasting must preserve phase briefly but not invent motion;
- avatar phase must be continuous when cadence changes;
- hidden knees must remove knee-derived style without removing torso cadence;
- visible knees must increase confidence and change the Mii's knee amplitude.

Real recordings remain necessary. No local `tests/recordings/` directory exists in this worktree, so claims about real-camera accuracy cannot be made yet.

## 11. Bottom line

The next-level jump is not “make `IntensityMeter` more complicated.” It is to promote locomotion to a measurable state: gait, cadence, phase, confidence, and form amplitudes. Then use that state twice:

1. as the physiological input to race effort and the energy bar;
2. as the visual input to a procedural Mii that mirrors how the player is actually moving.

That is the smallest architecture that is both scientifically grounded and faithful to the requested feel.
