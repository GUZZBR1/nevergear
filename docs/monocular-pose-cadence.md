# Monocular webcam pose landmarks for running cadence, intensity, and phase

Date: November 29, 2026 · Branch: `feat/athletics-next-level` at `8bf8172` · Scope: MediaPipe BlazePose coordinate semantics, `worldLandmarks.z` reliability, temporal filtering in `VIDEO` mode, occlusion/cropping, and algorithms for cadence/phase estimation from irregular pose frames. This is a research note, not an implementation plan.

Method: MediaPipe claims were checked against the official Pose Landmarker guide, the BlazePose papers, the BlazePose GHUM model card, and the exact `google-ai-edge/mediapipe` `v1.2.3` sources that correspond to the pinned `@mediapipe/tasks-vision` runtime. Signal-processing and gait claims cite the originating papers or validation studies where possible. Repository claims cite local files and lines. The recording analysis in Section 7 is a local measurement on `tests/recordings/erro-CPU-1795816707547.json`; that file is gitignored personal data and is not a portable artifact.

Evidence labels used throughout:

- **[Measured]** direct statement in a primary source, source-code behavior, or a numerical measurement made for this note.
- **[Inference]** a conclusion that follows from those facts but is not itself directly measured or stated by the source.
- **[Uncertainty]** a point the available evidence does not decide; it needs a controlled measurement.

---

## 1. Executive summary

1. **`worldLandmarks.z` is useful as a relative temporal signal, not as certified metric depth.** [Measured] BlazePose world coordinates are metric-scale, hip-centered, camera-frame 3D predictions learned from GHUM fits, but monocular depth is fundamentally ambiguous, the model card puts “applications requiring metric accurate depth” out of scope, and the public model-card accuracy metric evaluates only 2D screen coordinates. [Inference] A depth difference such as left-elbow z minus right-elbow z can still carry excellent cadence information because the game needs oscillation frequency and phase, not absolute distance to the camera. Sources: [BlazePose GHUM Holistic](https://arxiv.org/abs/2206.11678), [BlazePose GHUM model card](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf), [MediaPipe `Landmark` types](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/components/containers/landmark.d.ts#L17-L67).
2. **The recording finding is real as a signal-quality observation.** [Measured] In `erro-CPU-1795816707547.json`, the elbow world-depth difference `worldLandmarks[13].z - worldLandmarks[14].z` has a dominant 2.27 Hz oscillation, while the knees are effectively invisible and the shoulder vertical midpoint has no comparably strong cadence peak. After 1.2–4 Hz band-passing, the two elbow z signals correlate at **−0.78**, so they are genuinely anti-phase for much of the clip. [Uncertainty] There is no independent step-count ground truth in the pose-only recording, so this validates the presence of a clean periodic signal, not its exact step-event phase.
3. **The frequency conversion has a factor-of-two trap.** [Measured] Human arm swing is contralateral: the right arm swings forward with the left leg and vice versa. [Inference] Because the same arm returns to the same forward extreme only after both contralateral and ipsilateral steps have occurred, one full left-right arm-difference cycle is a stride cycle, i.e. two steps. Therefore, if the arm-difference autocorrelation period is `T` ms, cadence is `120000 / T` steps/min, not `60000 / T`. This is the same conversion already used for alternating knees in [`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L324-L340). Sources: [Pontzer et al. 2009](https://journals.biologists.com/jeb/article/212/4/523/18953/Control-and-function-of-arm-swing-in-human-walking), [vertical gait-frequency definitions](https://doi.org/10.1242/jeb.127142).
4. **`VIDEO` mode already has temporal memory and internal smoothing.** [Measured] With one pose and stream mode enabled, MediaPipe applies a 1-Euro filter to normalized landmarks (`min_cutoff=0.05`, `beta=80`) and world landmarks (`min_cutoff=0.1`, `beta=40`), plus a low-pass filter with `alpha=0.1` to visibility; `presence` is copied but is not smoothed by that visibility calculator. Sources: [pose landmarker graph](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker_graph.cc#L315-L327), [detector graph smoothing](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L770-L818), [visibility smoothing calculator](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/visibility_smoothing_calculator.cc#L109-L117).
5. **The app receives irregularly spaced pose frames even though MediaPipe `VIDEO` itself does not drop frames.** [Measured] The official web livestream pattern is `VIDEO` plus latest-frame processing; this repo implements one inference in flight in [`poseClient.ts`](../packages/core/src/providers/poseClient.ts#L181-L209) and [`videoFramePump.ts`](../packages/core/src/providers/videoFramePump.ts#L44-L79). Frames that arrive while inference is busy never enter MediaPipe. In the recording, pose intervals have median 50 ms but a 33–150 ms range. [Inference] Cadence algorithms must use timestamps and must tolerate missing samples; assuming a fixed 30/60 fps grid would be incorrect.
6. **Best-fit architecture:** keep torso vertical motion as the step-frequency biomechanical primary, keep knees as a high-trust channel only when truly visible, and add elbow depth anti-phase as a high-value stride-frequency channel for cropped running — but never let arm anti-phase alone prove locomotion. This hierarchy is an **[inference]** from the biomechanics, the occlusion semantics, the recording, and the existing negative-control regression in [`recordedLocomotion.test.ts`](../tests/recordedLocomotion.test.ts#L59-L65).

---

## 2. The repository's current measurement boundary

### 2.1 What enters the kinematics layer

[Measured] `packages/core/src/providers/pose.worker.ts` creates one `PoseLandmarker` with `runningMode: 'VIDEO'`, `numPoses: 1`, no segmentation masks, `minPoseDetectionConfidence: 0.5`, and `minPosePresenceConfidence`/`minTrackingConfidence: 0.38` ([lines 36-44](../packages/core/src/providers/pose.worker.ts#L36-L44)). The GPU path uses the full model and the CPU path uses the lite model via `cpuModelUrl` ([`src/cv/mediapipeAssets.ts`](../src/cv/mediapipeAssets.ts#L21-L25)). The worker returns one array of normalized `landmarks` and one array of `worldLandmarks`, preserving `x,y,z,visibility,presence` ([`pose.worker.ts`](../packages/core/src/providers/pose.worker.ts#L48-L50) and [lines 134-140](../packages/core/src/providers/pose.worker.ts#L134-L140)).

[Measured] `PoseSnapshot` is only data: timestamp, normalized landmarks, world landmarks, frame size, tracking state, and body confidence. It carries no separate depth uncertainty or per-channel noise covariance ([`packages/core/src/types.ts`](../packages/core/src/types.ts#L5-L27)).

### 2.2 Why frames are irregular

[Measured] The official guide distinguishes `VIDEO` — synchronous, ordered, no internal drops, monotonic timestamps — from the web livestream pattern, where application code processes only the latest camera frame and skips intermediate frames when busy ([Pose Landmarker guide](https://developers.google.com/mediapipe/solutions/vision/pose_landmarker)). This repo follows the livestream pattern: `VideoFramePump` reschedules every video frame but refuses to start processing while another frame is in flight ([`videoFramePump.ts`](../packages/core/src/providers/videoFramePump.ts#L44-L79)); `PoseClient` serializes bitmap creation, transfer, inference, and reply ([`poseClient.ts`](../packages/core/src/providers/poseClient.ts#L181-L209)). Timestamps are made strictly increasing with `Math.max(now, lastTimestamp + 0.01)` ([`videoFramePump.ts`](../packages/core/src/providers/videoFramePump.ts#L68-L79)), matching MediaPipe's monotonic-stream requirement ([MediaPipe synchronization](https://developers.google.com/edge/mediapipe/framework/framework_concepts/synchronization)).

[Inference] The cadence problem is therefore **not** “fixed-rate samples with occasional Gaussian noise.” It is asynchronous event-driven measurement: variable sampling intervals, occasional gaps, temporal filtering inside the upstream model, and confidence that changes over time.

### 2.3 What the running pipeline uses now

[Measured] `TorsoVerticalChannel` requires only shoulders for the core sample; hips, knees, elbows, and wrists are optional `NaN` channels when not confidently visible ([`torsoVertical.ts`](../src/kinematics/torsoVertical.ts#L47-L117)). At commit `8bf8172`, `CadenceTracker` combined torso-rise intervals, lateral weight transfer, vertical autocorrelation, walking structure, and alternating knees, but no elbow-depth cadence channel. **Working-tree caveat:** the local tree was actively dirty while this note was written. At the final check it contained an untracked experimental `src/kinematics/armCadence.ts` and uncommitted `LocomotionAnalyzer` fusion of `ArmCadenceTracker` ([`locomotion.ts`](../src/kinematics/locomotion.ts#L100-L123) and [lines 158-220](../src/kinematics/locomotion.ts#L158-L220)). Those files are unstable and are not reviewed here; the research conclusions concern the evidence and algorithmic constraints whichever implementation survives. `analyzePeriodicity` resamples irregular samples onto a 25 ms grid, interpolates only short gaps, masks longer hitches, detrends, computes pair-normalized autocorrelation, requires a negative half-cycle trough, finds the first positive local peak, and refines it parabolically ([`periodicity.ts`](../src/kinematics/periodicity.ts#L83-L110) and [lines 121-249](../src/kinematics/periodicity.ts#L121-L249)).

[Measured] The phase exposed to Athletics is a predictor-corrector: `LocomotionAnalyzer` integrates phase at the current cadence rate and nudges it toward the nearest step boundary when a step event occurs ([`locomotion.ts`](../src/kinematics/locomotion.ts#L335-L349)); the game extrapolates it between camera frames ([`AthleticsGame.ts`](../src/games/athletics/AthleticsGame.ts#L70-L74)). [Inference] This is already conceptually close to a simple phase-locked loop, but frequency correction is indirect and event-driven rather than a continuous adaptive-oscillator error signal.

---

## 3. BlazePose coordinate systems: what x/y/z mean

### 3.1 Normalized image landmarks

[Measured] The web API defines normalized landmark `x` and `y` as normalized to `[0,1]` by image width and height. Normalized `z` represents depth, smaller values are closer to the camera, and its magnitude uses roughly the same scale as `x` ([`landmark.d.ts` v1.2.3](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/components/containers/landmark.d.ts#L17-L42)). The model card is more specific: screen z is measured in image-pixel-like units relative to the hip plane, negative between hips and camera, positive behind hips; it is **not metric** and is learned from synthetic GHUM fits rather than direct human depth annotation ([model card, pp. 1-2](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)).

[Measured] In the C++ conversion path, z is divided by input image width and by `normalize_z` (`0.4` for this pose graph), while x and y are divided by width and height respectively ([`tensors_to_landmarks_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/tensor/tensors_to_landmarks_calculator.cc#L184-L200), [`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L95-L99)). The projection calculator then scales z by the width of the region of interest, explicitly “Scale Z coordinate as X” ([`landmark_projection_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/landmark_projection_calculator.cc#L47-L66) and [lines 93-101](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/landmark_projection_calculator.cc#L93-L101)).

[Inference] Normalized z is best read as an image-plane-compatible depth ordering coordinate, not a calibrated distance. It should not be mixed with normalized x/y as if all three axes were equally observed Euclidean dimensions.

### 3.2 World landmarks

[Measured] The web API says world landmark coordinates are in meters and world z is depth, with smaller values closer to the camera ([`landmark.d.ts` v1.2.3](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/components/containers/landmark.d.ts#L44-L67)). The model card says world x/y/z are measured in meters, normalized to the center of the subject's hips, and are produced by fitting the synthetic GHUM body model to 2D keypoint annotations, segmentation, and camera intrinsics ([model card, pp. 1-2](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)). BlazePose GHUM Holistic describes the result as a root-centered 3D **camera** coordinate system with origin at the hips center ([BlazePose GHUM Holistic, pp. 2 and 4](https://arxiv.org/abs/2206.11678)).

[Measured] In the graph, a dedicated world-landmark tensor is decoded separately from the screen landmarks; visibility and presence are copied from the normalized landmarks into the world landmarks; then `WorldLandmarkProjectionCalculator` rotates x/y by the ROI rotation and leaves z unchanged ([`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L448-L478) and [lines 517-523](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L517-L523), [`world_landmark_projection_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/world_landmark_projection_calculator.cc#L41-L64)).

[Inference] For this project's frontal webcam, `worldLandmarks.z` is the only pose channel that directly represents forward/backward arm motion. It is camera-relative depth, not an anatomically sacred “forward” axis, and not a depth-sensor measurement.

---

## 4. How reliable is `worldLandmarks.z`?

### 4.1 Primary-source limits

[Measured] The GHUM paper states that 3D-to-2D fitting can produce multiple realistic 3D poses with the same x/y but different z. The authors reduced depth-ordering errors during fitting from 25% to 3% by adding ordinal depth annotations, which is direct evidence that depth ordering was a material ambiguity in the training-data construction itself ([BlazePose GHUM Holistic, p. 2](https://arxiv.org/abs/2206.11678)).

[Measured] The same paper reports mean 3D error of about 36/39/45 mm for Heavy/Full/Lite on a yoga-domain evaluation, but the evaluation is limited to 17 COCO keypoints, single people 2–4 m from the camera, and does not isolate z error from x/y error ([BlazePose GHUM Holistic, p. 2](https://arxiv.org/abs/2206.11678)). The model card's main PDJ fairness/quality metric explicitly uses only 2D screen coordinates because screen z and world coordinates come from synthetic data ([model card, p. 6](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)). The same card lists “applications requiring metric accurate depth” as out of scope ([model card, p. 3](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)).

[Inference] The strongest defensible claim is narrow: **BlazePose world z is a learned, plausible, metric-scale depth coordinate whose temporal variation can be informative, but whose absolute depth and exact instantaneous value are not guaranteed by the published 2D accuracy metrics.**

[Uncertainty] There is no primary-source evidence evaluated here that quantifies elbow-z error for fast, frontal, hip-cropped, in-place sprinting on a laptop webcam. The 36–45 mm yoga figure must not be transferred numerically to this game's setting.

### 4.2 Why a differential z channel is safer than absolute z

[Measured] Both elbows are expressed in the same hip-centered camera frame, and their visibility/presence fields are copied from the 2D landmarks rather than estimated as independent depth-quality scores ([`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L469-L478)).

[Inference] `z13 - z14` cancels hip-center translation, camera-distance offsets, and any common-mode depth drift. It does **not** cancel correlated GHUM pose-prior errors, shared temporal filtering artifacts, or left/right swapping. Subtracting shoulder depth difference as well — `(z13-z11) - (z14-z12)` — would isolate arm motion relative to the shoulder line more strongly, but would also remove real locomotor torso twist. Whether raw elbow difference or shoulder-relative difference is the better cadence signal is an **[uncertainty]** requiring recording-level comparison, not something the primary sources decide.

### 4.3 Visibility and presence do not certify depth

[Measured] The model card defines **presence** as the probability that a keypoint is located within the frame, and **visibility** as the probability that it is within the frame and not occluded by a larger body part or object ([model card, pp. 2 and 9](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)). The proto says the same distinction more tersely ([`landmark.proto`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/framework/formats/landmark.proto#L25-L43)).

[Measured] The world landmarks reuse visibility/presence copied from the screen landmarks ([source](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L469-L478)). Therefore a high elbow visibility can support “the image evidence for this 2D elbow is probably real,” but it cannot mean “the monocular depth estimate is accurate.” [Inference] These scores should be used as measurement-quality gates or weights, but they are not calibrated covariance estimates and should not be interpreted as independent z error bars.

---

## 5. Occlusion, cropping, and hallucinated lower bodies

[Measured] BlazePose uses a detector-tracker design: a lightweight detector proposes the person, the tracker predicts keypoints, person presence, and the next-frame region of interest, and detection is rerun when the tracker says no person is present ([BlazePose 2020, pp. 1-2](https://arxiv.org/abs/2006.10204)). The training data required either the whole person or confident hips and shoulders, and random-rectangle occlusion augmentation was used specifically so the model would keep predicting invisible points; the paper says this supports upper-body-only and mostly-out-of-scene cases ([BlazePose 2020, pp. 2-3](https://arxiv.org/abs/2006.10204)).

[Measured] The model card nevertheless says hard-to-define hidden points are annotated with a “best guess” and default pose, and missing limbs/prosthetics degrade gracefully by predicting average point location ([model card, p. 4](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)). Its nominal input is a centered full-body crop with a 25% margin, tolerant to about 10% shift/scale error and 8° roll, while head-not-visible and people farther than about 4 m are out of scope ([model card, pp. 3 and 5](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf)).

[Inference] A numeric knee or ankle is not evidence that the knee or ankle was visible. In a cropped webcam frame, lower-body world coordinates may be pose-prior extrapolations that move rhythmically because the upper body moves rhythmically. This is exactly why legs must remain a high-trust channel only when normalized-image visibility, presence, in-frame position, and anatomical consistency all pass — the current `TorsoVerticalChannel` already applies such checks before accepting `kneeDelta` ([`torsoVertical.ts`](../src/kinematics/torsoVertical.ts#L77-L96)).

[Measured distinction] `minPosePresenceConfidence` is easy to misread. In the web task it is assigned to the landmark detector graph's scalar pose-presence threshold ([`pose_landmarker.ts`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/vision/pose_landmarker/pose_landmarker.ts#L214-L223)); the graph computes one scalar “pose present” score and gates the entire tensor set on it ([`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L382-L408)). It is not a per-keypoint observability guarantee.

---

## 6. Temporal filtering and `VIDEO` mode

### 6.1 What MediaPipe does before the app sees the data

[Measured] In v1.2.3, `runningMode !== 'IMAGE'` sets `use_stream_mode` in the web task runner ([`vision_task_runner.ts`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/vision/core/vision_task_runner.ts#L109-L119)). For `numPoses == 1`, the C++ pose graph copies that stream-mode flag into `smooth_landmarks` ([`pose_landmarker_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker_graph.cc#L315-L327)). In stream mode it also uses previous-frame ROIs in the detector/tracker association loop, with `minTrackingConfidence` as the association similarity threshold ([`pose_landmarker_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker_graph.cc#L351-L383)).

[Measured] With smoothing enabled, normalized landmarks receive 1-Euro filtering (`min_cutoff 0.05`, `beta 80`, derivative cutoff 1) and world landmarks receive 1-Euro filtering (`min_cutoff 0.1`, `beta 40`, derivative cutoff 1); visibility receives low-pass alpha 0.1 ([`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc#L787-L818)). The 1-Euro filter is a speed-adaptive low-pass filter: low speed lowers cutoff to suppress jitter, high speed raises cutoff to reduce lag ([Casiez, Roussel & Vogel 2012](https://gery.casiez.net/publications/CHI2012-casiez.pdf)).

[Measured correction to an easy misreading] `VisibilitySmoothingCalculator` copies the landmark and rewrites only `visibility`; it does not rewrite `presence` ([`visibility_smoothing_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/visibility_smoothing_calculator.cc#L109-L117)). Therefore the repo should not assume both scores have the same temporal smoothing.

### 6.2 Irregular sampling interacts with the filter

[Measured] MediaPipe's 1-Euro implementation updates its effective sampling frequency from the actual elapsed timestamp difference, estimates derivative as displacement times that frequency, adapts cutoff, and returns the low-passed value ([`one_euro_filter.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/util/filtering/one_euro_filter.cc#L86-L123)). It warns and returns the input value when timestamps do not increase ([same source](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/util/filtering/one_euro_filter.cc#L86-L95)).

[Inference] This timestamp-aware behavior is preferable to fixed-rate filtering, but it does not recover information lost because the app skipped a camera frame. A long gap can miss the true extremum; the next sample then looks like a larger or smaller displacement depending on where in the oscillation it lands. Cadence detectors should treat filter output as a smoothed measurement of the visible pose, not as a neutral physical truth.

[Measured] Additional `OneEuroFilter`s exist in boxing, posture, calibration, and hand code, but the running cadence path's core shoulder samples are not explicitly filtered by a second 1-Euro stage in `TorsoVerticalChannel` or `analyzePeriodicity` ([`torsoVertical.ts`](../src/kinematics/torsoVertical.ts), [`periodicity.ts`](../src/kinematics/periodicity.ts)). [Inference] For cadence, the dominant upstream smoothing is already MediaPipe's internal filter; adding more low-pass filtering before frequency estimation would trade away precisely the high-speed phase information the game needs.

---

## 7. Local recording evidence: `erro-CPU-1795816707547.json`

### 7.1 Provenance and sampling

[Measured] The recording was captured with `@mediapipe/tasks-vision` 1.2.3, CPU delegate, lite model SHA-256 `59929e1d…`, `runningMode: VIDEO`, Chrome on Windows. It contains 392 frames over 19.991 s; the first valid 33-landmark pose appears after 2.234 s, leaving 346 valid pose frames over 17.757 s. Valid-frame intervals have mean 51.5 ms, median 50 ms, p10/p90 33.3/83.3 ms, min 33.2 ms, max 150 ms. Capture-to-arrival delay metadata has median 53 ms, minimum 35 ms, maximum 123 ms. These are measurements from the recording header and frames, consistent with the schema written by [`poseRecorder.ts`](../src/cv/diagnostics/poseRecorder.ts#L39-L60).

[Inference] This is effectively a ~20 Hz pose stream with non-negligible jitter and holes, not a 30 Hz stream. Any cadence algorithm evaluated only at fixed 30 fps is not representative of this CPU-delegate workload.

### 7.2 Landmark observability in the recording

[Measured] Median visibility/presence over valid frames:

| landmark | visibility median | visibility p10 | presence median | presence p10 |
|---|---:|---:|---:|---:|
| left elbow (13) | 0.950 | 0.851 | 0.927 | 0.526 |
| right elbow (14) | 0.927 | 0.712 | 0.937 | 0.509 |
| left knee (25) | 0.197 | 0.058 | 0.010 | 0.001 |
| right knee (26) | 0.213 | 0.048 | 0.014 | 0.001 |

[Measured] Knee visibility is never ≥0.3 on left knee and reaches that threshold on only ~1% of right-knee frames; ankle visibility never reaches 0.3 in this clip. [Inference] In this recording, knees/ankles are not valid independent cadence sensors even though numeric world coordinates exist for them. This is the occlusion/cropping failure mode predicted by the primary sources in Section 5.

### 7.3 Elbow depth anti-phase

[Measured] Direct Lomb-Scargle analysis of the irregular valid-frame timestamps, after mean removal and standardization, gives these dominant peaks:

| channel | dominant frequency | period | normalized power |
|---|---:|---:|---:|
| elbow world z, left-right difference | 2.27 Hz | 441 ms | 0.211 |
| wrist world z, left-right difference | 2.27 Hz | 441 ms | 0.208 |
| left elbow world z alone | 2.27 Hz | 441 ms | 0.146 |
| right elbow world z alone | 2.27 Hz | 441 ms | 0.081 |
| shoulder image-y midpoint | no strong peak in the 1.2–4 Hz cadence band; maximum there is 0.012 power at 1.26 Hz | — | — |

Method note: Lomb-Scargle is a least-squares/periodogram method designed for unevenly spaced samples; Scargle showed the modified periodogram is exactly equivalent to least-squares sinusoid fitting under uneven sampling ([Lomb 1976](https://doi.org/10.1007/bf00648343), [Scargle 1982](https://doi.org/10.1086/160554)).

[Measured] On a uniformly interpolated 1.2–4 Hz band-passed version of the same signals, elbow z left versus right correlates at **−0.779** over the valid clip. In sliding 4 s windows, the band-passed left/right correlation has median −0.838, and 82% of windows are −0.7 or stronger; windowed dominant frequencies are concentrated around 2.1–2.5 Hz. Under that offline band-passed representation, same-sign extrema intervals have medians of roughly 412–425 ms and alternating opposite extrema have median spacing near 200 ms, consistent with a fairly symmetric oscillation. These extrema statistics are noisier than the spectral estimate because interpolation, filter transients, and dropped frames can create or merge local peaks; they are corroboration, not the primary cadence measurement.

[Inference] The elbow depth difference is the strongest clean periodic locomotion signal in this recording. The large negative correlation after band-passing supports the user's phrase “left-right elbow world.z anti-phase carries cadence.” The raw zero-lag correlation before band-passing is weak (−0.07 to −0.15 depending on detrending), so the anti-phase relationship is frequency-selective, not a trivial instantaneous mirror at every sample.

[Measured] As an implementation probe, the unmodified repository `analyzePeriodicity` was applied cumulatively to this channel with knee-like settings (1.6 s window, 950 ms minimum span, 370–1000 ms accepted period, `minTrough=-0.35`, `minR1=0.55`, no stationarity check). It produced a period candidate at 267 frame positions: 221 candidates (83%) were in the 350–550 ms fundamental band, while 40 (15%) were near the double-period harmonic at 700–1100 ms. Among candidates that passed the periodicity thresholds, 195/222 (88%) were in the fundamental band and 27/222 (12%) were harmonic. [Inference] The channel is compatible with the existing autocorrelation machinery, but harmonic locking is common enough that period validation must compare the fundamental and double period rather than accepting the strongest/first passing autocorrelation peak blindly. This is the same step/stride ambiguity emphasized by van Oeveren et al. ([van Oeveren et al. 2018](https://doi.org/10.1016/j.medengphy.2017.12.007)).

### 7.4 Cadence value and the factor-of-two question

[Measured arithmetic] A 441 ms arm-difference period corresponds to 2.27 arm cycles/s. If that is one stride cycle, the step cadence is `2 × 2.27 × 60 ≈ 272 steps/min`; the shorter 412–425 ms median extrema spacing implies roughly 282–291 steps/min, so the defensible range from these signal features is approximately 270–290 steps/min. If one incorrectly treats the arm-difference period as a step period, the result is only ~136–146 steps/min.

[Measured biomechanics] In walking and running, arms swing out of phase with legs — right arm with left leg and vice versa ([Pontzer et al. 2009](https://journals.biologists.com/jeb/article/212/4/523/18953/Control-and-function-of-arm-swing-in-human-walking)). Vertical center-of-mass/step-frequency literature defines two steps per running stride and uses the vertical center-of-mass cycle as a step-frequency signal ([Cavagna & Legramandi 2015](https://doi.org/10.1242/jeb.127142)). [Inference] Treating one left-right arm oscillation as one stride is therefore the correct default running interpretation; use `cadenceSpm = 120000 / periodMs`, matching the repository's existing knee-difference conversion ([`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L324-L340)). This is a default running model, not a universal invariant for every walking style or deliberately abnormal arm pattern.

[Uncertainty] This clip has no independent footfall count, video review, or contact sensor. Therefore 270–290 spm is the **cadence range implied by the arm-cycle interpretation**, not a validated ground-truth cadence. High speed is plausible for fast-feet running in place — the existing detector explicitly contemplates up to 320 spm ([`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L88-L93)) — but plausibility is not validation.

### 7.5 Negative-control meaning

[Measured] The companion local replay test explicitly requires that the arm-only negative-control recording `erro-CPU-1795803374564.json` must not enter gait `run` or produce locomotion intensity merely because arm anti-phase exists ([`recordedLocomotion.test.ts`](../tests/recordedLocomotion.test.ts#L59-L65)). A quick spectral comparison for this note found that the negative control also has an elbow-z difference oscillation (dominant 2.908 Hz) but lower normalized power (0.055 versus 0.210) and lower elbow visibility (medians 0.66/0.53 versus 0.95/0.93).

[Inference] Spectral strength and confidence help, but they do not make arm motion sufficient evidence of running. The arm-depth channel must be fused with torso, lateral weight transfer, or trusted leg evidence; otherwise a person pumping their arms while standing still can counterfeit the channel.

---

## 8. Cadence and phase algorithms for irregular pose frames

### 8.1 Extrema, crossings, and inter-event intervals

[Measured] Wearable gait algorithms often estimate events from peaks, minima, zero crossings, and autocorrelation peak spacing; one real-time accelerometry paper explicitly derives cadence from the first dominant autocorrelation period, while warning that longer windows improve precision but reduce responsiveness ([Liu et al. 2011](https://www.mdpi.com/1424-8220/11/8/7314)). A running foot-mounted IMU validation found zero-crossing-based gait features worked at 8–12 km/h but deteriorated at higher speeds ([Frontiers running-gait validation](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2022.956889/pdf)).

[Inference] Extrema/crossings are the right low-latency **phase-event** mechanism, but they are fragile as the only frequency estimate in pose data because smoothing can shallow a peak, dropped frames can skip it, and confidence/occlusion can manufacture discontinuities. The repository's median-of-up-to-seven rise intervals and witnessed/unwitnessed interval logic are therefore the right kind of defensive design ([`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L248-L274)).

### 8.2 Autocorrelation

[Measured] Autocorrelation detects repetition without requiring every individual extremum to be found; the first positive peak after the negative half-cycle trough estimates the dominant period, and peak height measures regularity. The adaptive real-time cadence algorithm of van Oeveren et al. validates correlation peaks specifically because conventional correlation methods can alternate between step and stride periodicity and produce false positives/negatives; their validation covers walking, running, sprinting, multiple sensor positions, and real-time feedback ([van Oeveren et al. 2018](https://doi.org/10.1016/j.medengphy.2017.12.007)).

[Measured] The repository implementation is unusually appropriate for irregular CPU-camera output: it does not naïvely assume fixed sampling, masks mid-length holes rather than inventing long interpolated chords, pair-normalizes each lag, checks half-window stationarity, and uses parabolic sub-grid refinement ([`periodicity.ts`](../src/kinematics/periodicity.ts#L83-L110) and [lines 184-249](../src/kinematics/periodicity.ts#L184-L249)).

[Inference] Autocorrelation should remain the near-term frequency/period estimator: it is deterministic, testable, already tuned, and robust to missed extrema. Its cost is latency and windowing: a 1.4–1.8 s span cannot respond instantly to a cadence change. It should therefore correct or cross-check a streaming phase/frequency state, not be the only phase source.

### 8.3 Spectral estimation and Goertzel

[Measured] Lomb-Scargle is appropriate for offline analysis of unevenly sampled pose series because it fits sinusoids at arbitrary frequencies without first enforcing a uniform grid ([Lomb 1976](https://doi.org/10.1007/bf00648343), [Scargle 1982](https://doi.org/10.1086/160554)). The Goertzel algorithm evaluates individual finite trigonometric-series terms efficiently rather than computing a full DFT ([Goertzel 1958](https://doi.org/10.2307/2310304)).

[Inference] A small bank of Goertzel-like resonators is attractive when only 2–4 candidate cadence frequencies matter, but ordinary Goertzel/DFT still assumes a uniform sample sequence; the repo would need resampling or a least-squares/heterodyne variant for irregular timestamps. Spectral methods are better for offline validation, spectral confidence, and harmonic discrimination than as the sole low-latency in-game phase estimator. A short window reacts quickly but cannot separate close frequencies; a long window resolves frequency but lags cadence changes. That tradeoff is intrinsic to windowed frequency estimation, not an implementation defect.

### 8.4 PLLs and adaptive frequency oscillators

[Measured] Righetti, Buchli, and Ijspeert's adaptive frequency oscillator makes frequency a dynamical state and adapts it online to a periodic or pseudo-periodic input without choosing a signal-processing window; after learning, the oscillator can continue oscillating at the learned frequency when input disappears ([Righetti et al. 2006](https://doi.org/10.1016/j.physd.2006.02.009)). A 2023 real-time gait study implemented adaptive-frequency-oscillator gait-phase estimation from a single head-mounted IMU and reported accurate gait-event detection for symmetric walking, with reduced reliability for asymmetric gait ([Tomc & Matjačić 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10305366/)).

[Inference] This is the most conceptually appropriate continuous-phase mechanism for Athletics: the Mii needs phase every render frame, while pose arrives irregularly. An oscillator can integrate between pose frames, adapt frequency continuously, coast briefly through dropouts, and receive phase corrections from extrema/zero crossings. The hazards are equally clear: it can lock onto the wrong harmonic, lock onto arm waving, or keep coasting after the player stops. It therefore needs admission control, amplitude/confidence gating, damping, and independent corroboration — not blind free-running.

[Inference] The current `LocomotionAnalyzer.updatePhase` is already a minimal version of this idea: integrate phase at a measured rate and correct it at step events. What it lacks is a continuous phase-error measurement from periodic channels such as elbow-z anti-phase. That is a design observation, not a claim that a full Hopf oscillator is necessary.

### 8.5 Kalman filtering and information fusion

[Measured] Kalman's original formulation recursively estimates a dynamic system's state and covariance using a state-transition model, applying to stationary and nonstationary statistics ([Kalman 1960](https://doi.org/10.1115/1.3662552)).

[Inference] A cadence fusion state could be `(phase, frequency, amplitude, bias)` with asynchronous measurement updates from torso vertical, knees, and elbow depth. Visibility/presence could inflate measurement noise, and gaps would simply propagate uncertainty rather than fabricate samples. This is scientifically cleaner than hard-switching channels, but only if the noise model is honest. Since visibility/presence are not calibrated depth or timing covariances, their mapping to `R` must be learned from recordings. A full Kalman implementation is therefore a refinement, not a prerequisite; the simpler evidence-gated fusion already present in `CadenceTracker` is easier to test deterministically.

[Inference] Channels should not be treated as statistically independent just because they use different landmarks. They share the same frame timing, ROI tracking, model priors, internal smoothing, and sometimes the same underlying body rotation. Fusion should use a hierarchy — torso/knees can admit locomotion, arm depth can refine frequency/phase when corroborated, arm motion alone cannot admit — rather than naive voting.

---

## 9. Concrete implications for this repository

### 9.1 Channel semantics

[Inference] An arm-depth channel — whether the current experimental working-tree implementation or a successor — should be constructed roughly as:

```text
armDepthDiff = worldLandmarks[13].z - worldLandmarks[14].z
optional torso-relative form =
  (worldLandmarks[13].z - worldLandmarks[11].z)
  - (worldLandmarks[14].z - worldLandmarks[12].z)
```

It should consume world z only when the corresponding normalized-image elbows are in frame and sufficiently confident; the normalized landmarks are the right place for in-frame checks because world coordinates do not encode image bounds. The channel should be absent, not zero, on low-confidence frames. This follows from the coordinate and visibility semantics above and from the repository's existing “optional cue is NaN” design in [`torsoVertical.ts`](../src/kinematics/torsoVertical.ts#L43-L52).

### 9.2 Frequency conversion and phase

[Inference] For autocorrelation of `armDepthDiff`, use the knee-like stride-period conversion:

```text
cadenceSpm = 120000 / armPeriodMs
```

For torso vertical midpoint, keep the step-period conversion:

```text
cadenceSpm = 60000 / verticalPeriodMs
```

The difference is not arbitrary: vertical running bounce is a step-frequency signal, whereas left-right anti-phase arm motion is a stride-frequency signal. Sources: [vertical-frequency definitions](https://doi.org/10.1242/jeb.127142), [arm-leg coupling](https://journals.biologists.com/jeb/article/212/4/523/18953/Control-and-function-of-arm-swing-in-human-walking), existing code split in [`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L282-L295) and [lines 324-340](../src/kinematics/cadenceTracker.ts#L324-L340).

[Uncertainty] The exact phase offset between elbow-depth extrema/zero crossings and foot contact is not established by the sources or by this pose-only recording. Arm reversal is not foot strike. Therefore arm depth can discipline frequency and relative phase, but absolute footstep phase should initially remain anchored to torso rises, knees when truly visible, or a calibrated offset validated against ground truth.

### 9.3 Admission and fusion hierarchy

[Inference] The safest hierarchy for this game is:

1. **Torso vertical motion** — primary step-frequency cadence and phase when the torso gate is tracked, because it is mechanically tied to running and survives cropped legs.
2. **Alternating knees** — highest-trust side/phase evidence only when hips/knees pass strict in-frame and confidence checks; otherwise absent, never inferred from numeric hallucinated coordinates.
3. **Lateral weight transfer** — locomotion corroboration, not a cadence clock.
4. **Elbow/wrist depth anti-phase** — strong stride-frequency cadence evidence in cropped frontal running, especially when shoulder vertical is gaze-stabilized; it may refine frequency and maintain phase, but must not independently admit running.
5. **Arm amplitude/elbow bend/torso twist** — intensity and avatar-form modulation, not proof of gait.

This hierarchy extends the one already proposed in [`athletics-next-level-research.md`](athletics-next-level-research.md) and is consistent with the negative-control test in [`recordedLocomotion.test.ts`](../tests/recordedLocomotion.test.ts#L59-L65).

### 9.4 Intensity

[Measured] In Chase et al.'s treadmill secondary analysis, dataset-optimal cadence cutoffs of 134, 139, and 141 steps/min each reached 92.9% walk/run classification accuracy, supporting a practical 135–140 steps/min heuristic range in young and middle-aged adults ([Chase et al. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10526715/)). The current game maps cadence to speed with anchors at 40/100/137.5/200 spm ([`cadenceTracker.ts`](../src/kinematics/cadenceTracker.ts#L132-L170)) and `LocomotionAnalyzer` already makes intensity cadence-led with form amplitude as a multiplier ([`locomotion.ts`](../src/kinematics/locomotion.ts#L128-L132)).

[Inference] Elbow depth should improve the cadence estimate before it improves the amplitude estimate. Its amplitude in meters is not directly trustworthy enough to become effort by itself, because monocular depth scale is model-inferred and camera/subject dependent. A compact efficient runner with strong periodic cadence should not be penalized merely because depth amplitude is small; amplitude should modulate intensity only after cadence and confidence are established.

### 9.5 Practical algorithm choice

[Inference] The proportionate path for this codebase is:

1. Evaluate arm-depth anti-phase as another irregular `TimedValue` channel with the existing `analyzePeriodicity` implementation before introducing a new frequency estimator blindly; the current uncommitted implementation should be treated as a prototype until these recording and negative-control measurements pass.
2. Use autocorrelation period for stable frequency correction and extrema/zero crossings for low-latency phase correction.
3. Keep the oscillator/phase integrator simple at first: the existing phase integrator plus bounded correction is easier to reason about than a full Hopf bank or EKF.
4. Use negative-control recordings as hard gates: arm-only oscillation must not admit `run`; elbow depth may only sustain/refine a run already corroborated by torso/lateral/knee evidence.
5. Use Lomb-Scargle offline in recording analysis, not necessarily in production, to inspect irregular pose streams without hiding sampling problems behind interpolation.

[Uncertainty] Whether a full adaptive frequency oscillator or Kalman phase/frequency state is worth the added state space is a benchmark question. The primary literature shows the approach is viable for gait phase, but it does not prove it is necessary for this game. Measure phase error, cadence lock time, dropout recovery, and false-positive behavior on recordings before choosing it.

---

## 10. Validation agenda implied by the evidence

[Inference] The minimum convincing validation set is:

- the positive hard-running clip `erro-CPU-1795816707547.json` reproduced at CPU-like irregular rates;
- the arm-only negative control `erro-CPU-1795803374564.json`;
- synthetic 30/20/15/10 fps streams with 33–150 ms jitter and 150–350 ms holes;
- cadences crossing the 135–140 spm walk/run boundary and fast-feet cadences above 240 spm, specifically testing the factor-of-two conversion;
- cropped-knee cases where numeric knee landmarks exist but visibility/presence is low;
- arm pumping while standing still, torso bobbing without stepping, and lateral shuffling;
- dropout tests measuring whether the phase coasts briefly and then decays rather than inventing steps.

[Uncertainty] No pose-only recording can establish absolute foot-contact phase. A future validation capture needs an independent count — manual step count during capture, synchronized audio foot taps, footswitch/pressure data, or reviewed video outside the privacy-preserving pose-only artifact. Without that, claims should remain about periodic cadence signal quality, not exact gait-event timing.

---

## 11. Bottom line

[Measured] BlazePose's world z is a learned monocular depth coordinate in a hip-centered camera frame; it is not validated as metric-accurate depth by the model card, and invisible keypoints are predictions rather than observations. [Measured] In the hard-running recording, elbow world-z anti-phase is much cleaner than the available torso or knee channels and oscillates at about 2.1–2.4 Hz. [Inference] Used as a relative, confidence-gated, stride-frequency channel — and fused rather than trusted alone — it is one of the most promising missing cadence signals for this game's frontal, cropped, CPU-delegate webcam setting. The central implementation hazards are the factor-of-two stride/step conversion, absolute-phase overclaiming, depth overtrust, and arm-only false positives.

---

## Primary sources

- [MediaPipe Pose Landmarker guide](https://developers.google.com/mediapipe/solutions/vision/pose_landmarker) — task outputs, web `IMAGE`/`VIDEO`/livestream patterns.
- [BlazePose GHUM model card](https://developers.google.com/static/ml-kit/images/vision/pose-detection/pose_model_card.pdf) — model inputs/outputs, visibility/presence, world-coordinate provenance, limitations, PDJ evaluation.
- Bazarevsky et al., [BlazePose: On-device Real-time Body Pose tracking](https://arxiv.org/abs/2006.10204) — detector-tracker pipeline, topology, occlusion augmentation, upper-body cropping behavior.
- Grishchenko et al., [BlazePose GHUM Holistic](https://arxiv.org/abs/2206.11678) — GHUM 3D supervision, depth-order ambiguity, camera-centered metric coordinates, model-level 3D evaluation.
- MediaPipe v1.2.3 sources: [`landmark.d.ts`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/components/containers/landmark.d.ts#L17-L67), [`landmark.proto`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/framework/formats/landmark.proto#L25-L43), [`pose_landmarker.ts`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/vision/pose_landmarker/pose_landmarker.ts), [`vision_task_runner.ts`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/web/vision/core/vision_task_runner.ts), [`pose_landmarker_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarker_graph.cc), [`pose_landmarks_detector_graph.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc), [`one_euro_filter.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/util/filtering/one_euro_filter.cc), [`visibility_smoothing_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/visibility_smoothing_calculator.cc), [`landmark_projection_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/landmark_projection_calculator.cc), [`world_landmark_projection_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/util/world_landmark_projection_calculator.cc), [`tensors_to_landmarks_calculator.cc`](https://github.com/google-ai-edge/mediapipe/blob/v1.2.3/mediapipe/calculators/tensor/tensors_to_landmarks_calculator.cc).
- [MediaPipe framework synchronization](https://developers.google.com/edge/mediapipe/framework/framework_concepts/synchronization) and [real-time streams](https://developers.google.com/edge/mediapipe/framework/framework_concepts/realtime_streams).
- Casiez, Roussel & Vogel, [1€ Filter](https://gery.casiez.net/publications/CHI2012-casiez.pdf) / [DOI](https://dl.acm.org/doi/10.1145/2207676.2208639).
- Pontzer et al., [Control and function of arm swing in human walking and running](https://journals.biologists.com/jeb/article/212/4/523/18953/Control-and-function-of-arm-swing-in-human-walking).
- [Running/hopping/trotting step-frequency definitions](https://doi.org/10.1242/jeb.127142); Cavagna et al., [determinants of step frequency](https://doi.org/10.1113/jphysiol.1988.sp017069).
- Chase et al., [Cadence as an Indicator of the Walk-to-Run Transition](https://pmc.ncbi.nlm.nih.gov/articles/PMC10526715/).
- van Oeveren et al., [An adaptive, real-time cadence algorithm for unconstrained sensor placement](https://doi.org/10.1016/j.medengphy.2017.12.007).
- Liu et al., [Real-Time Gait Cycle Parameter Recognition Using a Wearable Accelerometry System](https://www.mdpi.com/1424-8220/11/8/7314); [foot-mounted IMU running-gait validation](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2022.956889/pdf).
- Lomb, [Least-squares frequency analysis of unequally spaced data](https://doi.org/10.1007/bf00648343); Scargle, [Spectral analysis of unevenly spaced data](https://doi.org/10.1086/160554).
- Goertzel, [An Algorithm for the Evaluation of Finite Trigonometric Series](https://doi.org/10.2307/2310304).
- Righetti, Buchli & Ijspeert, [Dynamic Hebbian learning in adaptive frequency oscillators](https://doi.org/10.1016/j.physd.2006.02.009); Tomc & Matjačić, [Real-Time Gait Event Detection with Adaptive Frequency Oscillators](https://pmc.ncbi.nlm.nih.gov/articles/PMC10305366/).
- Kalman, [A New Approach to Linear Filtering and Prediction Problems](https://doi.org/10.1115/1.3662552).
