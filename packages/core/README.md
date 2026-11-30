# @nevergear/spatial-core

A headless browser package for MediaPipe Pose and Hand perception, pose replay, hand geometry, input
intents, and typed spatial events. It has no React or Three.js dependency.

## Adoption status

The package has two layers, and being explicit about which one is live matters:

- **Production backbone — adopted by the app:** `PoseClient`, `HandClient`, the pose/hand workers and
  protocols, `OneEuroFilter`, `palmBasis`, `RotationalFlickDetector`, and the pose-recording replay
  helpers. The application instantiates the provider clients directly and owns the video element and
  camera stream.
- **Experimental — adopted by nothing yet:** `SpatialRuntime`, `SpatialInputBus`, `HandIntentEngine`,
  `PinchClutch`, the bimanual controls, and the few-shot gesture classifiers (DTW, prototype,
  recorder). These are tested and pure, but no production consumer exists today; they are kept
  deliberately as the scaffolding for planned gesture-recognition work (see
  `docs/core-test-only-and-articles-decision.md` in the repository). Do not assume the runtime is
  wired into the app when reading the application code.

The host owns the video element and camera stream. Supply versioned WASM and model URLs when creating
a runtime. The runtime owns worker lifetimes and runs one perception provider at a time:

- Pose uses the fixed Pose Landmarker pipeline.
- Hand uses the Hand Landmarker provider and emits normalized hand snapshots.
- SpatialInputBus fans typed pointer, button, axis, and gesture events to subscribers.

## Pose replay

createPoseRecording makes a versioned envelope around pose snapshots. parsePoseRecording validates
recordings before PoseReplayProvider replays them. The replay provider does not access the camera or
MediaPipe; it returns independent snapshots in order so downstream filters and detectors can be
replayed deterministically.

With the root Vite dev server, /scripts/pose-replay.html runs a local video through the real Pose
worker and can download a JSON recording. The video remains in the browser.

## Few-shot gesture tools

PosePrototypeClassifier handles static hand poses. DtwGestureRecognizer recognizes temporal feature
sequences and rejects negatives trained as a null class. GestureRecorder captures bounded numeric
feature samples without camera or UI code. These classifiers run locally and do not transmit examples.

In this repository, the hand model is tracked under public/mediapipe/models/ and checked against
SHA256SUMS before dev or build.
