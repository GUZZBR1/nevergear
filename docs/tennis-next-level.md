# Tennis: the next level of motion capture and adjudication

Date: 28 November 2026\
Audited base: `8987a459b66d790867d18bd0ba46da59e2aa4ee8` (`origin/main`)\
Worktree: branch `feat/tennis-next-level`

Reproducibility note: this clone has neither the Git object `6a50cdd` nor a local `tennis-swing-intensity` branch. The 50/50 blend was rebuilt from the user's description; the original prototype could not be compared or cherry-picked.

## Design decision

The next step should turn body pose into **trustworthy action measurements**, without pretending a 30 fps webcam is laboratory motion capture. Contact and timing stay in charge of fine direction. The gesture's trajectory adds a direction bias; its intensity also drives the serve; the wrist's vertical path can drive arcade spin physics. All of these must lose weight when pose or sampling is poor.

The game can feel far more responsive without claiming to measure real racket speed, exact anatomical rotation or spin in rpm. The target is a consistent reading for game control, calibrated per person and explainable within a session.

## Audit of base `8987a45`

| Area | State confirmed in code | Consequence |
|---|---|---|
| Rally power | `SwingDetector` turns the largest sideways-and-up wrist speed, normalised by shoulder width, into `power01` over the 4–22 sw/s range. The adjudicator uses it to choose outgoing speed. | A good relative intensity signal; an undersampled, filtered peak is not a physical measurement. |
| Serve power | `TennisGame.applyPlayerOutcome` replaces the adjudicated trajectory on a serve. Speed switched on a hit within `FAST_SERVE_MS` (±130 ms); `power01` did not choose it. | The serve discarded the main intensity signal already available. |
| Direction | `contactAdjudicator` turns timing error into `aimX`; it receives no swing trajectory vector. | Timing remains the reliable control and can take a small gesture correction. |
| Spin | The adjudicator turned `verticalSpeed` into `outcome.spin`; `TennisGame` used it for the `TOPSPIN`/`SLICE` label. `BallState` and the physics step carried no spin. | Text feedback only, with no effect on flight or bounce. |
| Serve and toss | The free-hand gesture arms a virtual toss; the ideal target came from `TOSS_VY` and `SERVE_IDEAL_MS`. The arm's trajectory did not personalise the window. | An observed toss can be a reference point, but the wrist is not the real ball after release. |
| Per-stroke measures | The event carried power, height, vertical speed, travel and timestamps, but no full trajectory measure and no reason why a candidate was discarded. | No per-session evidence for tuning thresholds and arbitration. |

Main files read: [`SwingDetector`](../src/kinematics/swingDetector.ts), [`contactAdjudicator`](../src/games/tennis/contactAdjudicator.ts), [`TennisGame`](../src/games/tennis/TennisGame.ts) and [`ballistics`](../src/games/tennis/ballistics.ts).

## What the evidence supports

| Finding | Evidence and confidence | Limit of interpretation |
|---|---|---|
| The toss takes part in the timing and spatial organisation of the serve. | **High for the biomechanics; medium for our mechanic.** In ten high-level players, changing toss-arm adduction time altered ball height and position, serve duration, trajectory and accuracy; racket speed did not change significantly. Marker capture at 250 Hz. [Newton et al., 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12294548/) | Our game sees no physical ball. It sees the hand and must treat its motion as an approximate gestural anchor, not a reconstruction of the ball's path. |
| Direction leaves marks on trunk and shoulder as well as the wrist. | **Medium.** An elite forehand study found different shoulder rotation for cross-court versus inside-out at points of backswing and contact. Upper arm and forearm extension contributed most to racket speed; hand and wrist contributed less. [Pedro et al., 2022](https://www.mdpi.com/1424-8220/22/3/1283) | 72 strokes by elite players with inertial sensors; this does not show that a front-facing webcam identifies intended direction in anyone. It supports body context as a bias, not as sole judge. |
| Monocular pose can preserve temporal order despite position error. | **Medium-high for the class of system, low for MediaPipe in this app.** A 2026 validation of another monocular tennis system, nine players, reported mean 3D position error of 69.5–88.3 mm but good temporal agreement in joint trajectories. Occlusion and depth ambiguity raised errors in fast phases. [Zhao et al., 2026](https://www.mdpi.com/1424-8220/26/5/1411) | A different model and protocol. It does not validate Nevergear's coordinates, filter or thresholds. The useful consequence is to prefer relative, temporal events over claims of absolute anatomy. |
| Pose-based direction can fail on a new player. | **Medium, preliminary.** A 2026 preprint trained on 1,281 sequences from eight players reported 61.9% for direction on a random split; on an unseen player, direction prediction fell to the majority class. [Wang et al., preprint 2026](https://arxiv.org/abs/2606.15992) | Small sample, not peer reviewed. A random split can share style and person between train and test, so the aggregate does not show generalisation. |
| Low sampling rate limits speed peaks. | **High as a measurement limit, medium on the size of the bias in this detector.** At 30 fps there is a frame every 33.3 ms; a finite difference measures mean displacement and cannot recover a peak between frames. A downsampling study of landing forces found different minimum rates per variable (180 Hz to estimate 90% of peak force in running). [Cazzola et al., 2022](https://pubmed.ncbi.nlm.nih.gov/35288314/) | The study is about ground reaction force, not wrist speed. The `power01` error has to be measured on our own data; 180 Hz must not be imported as a requirement. |
| Spin needs physical state and rotation sense, not just a label. | **High for the mechanism; low for inferring real spin from a webcam.** Models with drag, Magnus force and angular impulse at the bounce reproduce the curves and rebounds of spinning balls. [Mencke et al., 2020](https://doi.org/10.1119/10.0001659) | Pose sees neither racket nor face orientation at impact. The signal is a proxy from vertical wrist motion, not calibrated to rpm or real coefficients. |

**Note on the 43.9% figure supplied in the request:** searching by value and description did not find the exact reference for the 2026 three-class study. The number is treated as user-supplied and not independently verified. The preprint above also argues for caution on direction, but it is not the same result.

## Proposed architecture

### 1. One `SwingMeasurement` per confirmed gesture

Produce the measure in the kinematics pipeline, next to the detector, from the `PoseSnapshot`s already received. Nothing shows a need to change the worker, camera protocol or pose model in this phase.

Useful fields:

- hand, side, and onset, peak and confirmation timestamps;
- sideways and vertical travel in the trunk frame, plus duration and real sample spacing;
- intensity in a per-person band, keeping the continuous value for diagnostics only;
- shoulders-to-hips orientation at onset and peak, as direction context;
- confidence and temporal coverage of the landmarks used;
- estimate quality, including long gaps, occlusion and speeds derived from few frames.

Compute it in the body frame and keep it as an immutable snapshot of the stroke, so later adjudication does not depend on landmarks from another instant. Do not turn monocular values into absolute metric coordinates.

### 2. Adjudication split by skill

- **Contact:** still decided by `peakTimestampMs` and the existing rewind.
- **Power:** keep intensity in bands (light/medium/strong) and require pace to be monotonic across them, in rallies and serves; timing and player movement still bound risk and quality.
- **Direction:** start from the 50/50 blend of timing and gesture. Low confidence takes the gesture weight to zero. Timing still decides when the signals disagree or pose is weak.
- **Spin:** map the vertical brush to a few signed levels carried in ball state. The signal supports arcade topspin/backspin at most; pose does not identify racket face orientation well enough for sidespin.
- **Serve:** same swing measure with its own profile: power bands set pace, timing against the toss modulates quality and risk. A "hard serve" should not depend only on a binary ±130 ms window.

### 3. The observed toss as a personal clock

Use the free hand to segment `preparation → lift → apparent apex → swing`, keeping height relative to the shoulder and duration. Learn a simple per-player baseline from the first valid tries and adapt the hit window to that rhythm. The hand gives the clock and the toss posture; it is not followed after release as if it were the ball.

Eligibility must use the free hand, landmark confidence and temporal order. If the hand leaves the frame or there is a gap, the window falls back to the wide arcade behaviour; the player must not lose a point to low pose confidence.

### 4. Arcade spin physics that is real in the game

Add signed spin to `BallState`. Topspin should dip the flight and quicken and lower the bounce; backspin should float more and slow the ball at the bounce. Start without complex drag: it is enough for player agency and stays deterministic. The spin range is a game parameter, not an estimate in rpm.

## Implementation in this worktree

- `SwingDetector` attaches to the confirmed stroke the body-frame travel from window start to peak, confidence, sample count and duration. `SportActionEvent` carries it to the adjudicator without changing the worker protocol.
- Direction blends timing and gesture, each weighing 50% at full confidence. When they oppose, the gesture weight fades to zero by half of the timing aim span, so timing can still reach the line within the playable contact window. A missing or weak gesture keeps the timing-only path. Synthetic cases cover forehand, backhand and mirrored hands; the feel still needs playtesting.
- Rally and serve pace use three intensity bands. Timing still sets fine direction, quality and the hard-serve visual. The net solver takes the shortest legal flight, so a harder lob never leaves slower than a softer one.
- `BallState` carries signed spin, changing vertical acceleration, forward speed and bounce height. Landing and bounce-time estimates use the same gravity as the integrator.
- The serve window uses the observed apex of the free wrist, measured over a time window so that it does not depend on the pose rate, and learns the median lift for the session's fallback. The proxy watches the hand, not the released ball; insufficient tracking keeps the fallback.
- The virtual toss follows the same path on the player's clock, topping out 120 ms before the ideal hit. It cannot rewind: a hand that peaks late in a first toss, after the ball has already topped out, is not matched until the rhythm is learned.
- `ActionPipeline.swingDiagnostics` and `Perception.swingDiagnostics` count confirmations, events sent to the game, refractory and arbitration suppressions, tracking losses and aborted windows (including swings dropped across a sample gap). `TennisGame` correlates pose events by `eventId` with contact, whiff or the reason the event was ignored; arm-motion assists have separate contact, whiff and ignored totals, while tutorial actions have their own count. Compare pipeline deliveries with pose events received plus tutorial swings; the diagnostics keep the two sources separate, and contact rates include pose events only. Serve records show the actual target coordinates instead of the rally aim. The optional `?swingDebug=1` screen shows both sides and exports counters, outcomes and up to the last 100 records as JSON. Each match, rematches included, starts a new session. No video or raw landmarks are included.

The playtest still has to confirm the feel and sign of gesture direction and the toss timing.

## Next validation

1. **Gesture direction:** test the sign in play with controlled timing: same window, cross-court and inside-out forehand sweeps. Fall back to pure timing when confidence or coverage is insufficient. This remains the largest risk of an inverted feel.
2. **Serve power:** hold timing and vary intensity; confirm pace rises in band order and bad timing still lowers quality.
3. **Spin:** compare flight and bounce of the two opposite signs at the same point and pace, confirming they are distinct and readable.
4. **Individual toss:** compare slow, fast, high and low tosses within one session; weak tracking must keep the fallback without causing a fault.
5. **Detector recall:** swings that never reach confirmation still have no individual record. Compare the motions the player says they attempted with confirmed candidates to locate whether loss comes from coverage, travel threshold or time window.

To validate on a real camera, open the game with `?swingDebug=1`, choose tennis, turn on the camera and download the report from the lower-left panel. The `eventId`s link the detector's decision to the game outcome. `directionConfidence` is a score derived from MediaPipe landmark `visibility` and `presence`; it is not a calibrated probability of a correct direction nor an estimate of physical error. Pose Landmarker outputs are defined in the [official MediaPipe documentation](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?hl=en).

### Minimum experiment per step

Reuse pose recordings and add short live sessions, sending no video to a server. Keep the questions separate so capture failures are not confused with game rules:

| Question | Comparison | Metric |
|---|---|---|
| Does the gesture change direction as intended? | Pure timing vs. timing + gesture, with a predefined target and equivalent timing. | Balanced confusion matrix; change in hits against 33.3% chance; wrong-override rate. |
| Is intensity stable enough for agency? | Repeat light, medium and strong gestures; capture at the highest stable rate and compare with versions reduced to 30/15 fps. Compare with 60 fps only if the camera really captures it; do not interpolate frames. | Band ordering, within-person repeatability, peak/latency and missed strokes by confidence range. |
| Does the serve read real gesture power? | Hold timing against the toss and vary only intensity. | Serve pace, in-ball rate, monotonicity across bands and perceived feedback. |
| Is spin visible and playable? | Same point and pace with brush-up and brush-down. | Apex difference, position/height after bounce, rallies and player preference. |
| Does the individual toss improve the window? | Fixed vs. personalised window with tosses of different rhythms. | Contact error against the estimated apex, accepted/rejected swings and undue faults. |
| Where does the adjudicator lose gestures? | All candidates vs. events the game consumed. | Swing recall, false positives and discarded candidates by reason. |

Recordings and splits must be per session and per person. In a first test, gesture pairs with equivalent timing assess individual feel; claims of recognition that generalises need players and sessions unseen during tuning. Set success limits before reading results. Do not use only global accuracy with unbalanced classes.

## Limits of the claims

- `power01` is a relative control input. It is not mechanical power, racket speed or impact force.
- A monocular pose model's output is not a calibrated 3D reconstruction. Prefer temporal relations between landmarks and confidence over reading absolute depth.
- The wrist vector can suggest direction, but timing must stay dominant when they disagree or the signal is weak.
- Without seeing the racket, the game does not observe face angle, contact point or full ball rotation. Spin physics is an arcade interpretation tuned by feel.
- Laboratory capture references (120–250 Hz, multiple cameras) support biomechanical phenomena; they are neither FPS targets for the browser nor a guarantee of validity for this detector.

## Primary sources consulted

1. Newton, O. et al. (2025). “The Hidden Link in the Kinematic Chain: The Influence of the Tossing arm on Head and Serve Kinematics in Tennis.” *European Journal of Sport Science*. [Full text / PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12294548/). DOI: 10.1002/ejsc.70022.
2. Pedro, B. et al. (2022). “Evaluation of Upper Limb Joint Contribution to Racket Head Speed in Elite Tennis Players Using IMU Sensors: Comparison between the Cross-Court and Inside-Out Attacking Forehand Drive.” *Sensors*, 22(3), 1283. [Full text](https://www.mdpi.com/1424-8220/22/3/1283). DOI: 10.3390/s22031283.
3. Zhao, Y. et al. (2026). “Validation of the Transformer-Based Monocular System (Capture4D): A Real-Time Kinematic Analysis in Coaching/Teaching Tennis.” *Sensors*, 26(5), 1411. [Full text](https://www.mdpi.com/1424-8220/26/5/1411). DOI: 10.3390/s26051411.
4. Wang, G. et al. (2026). “Multi-Task Tennis Stroke Biomechanics Analysis Using MediaPipe Pose.” [Preprint arXiv:2606.15992](https://arxiv.org/abs/2606.15992).
5. Cazzola, D. et al. (2022). “The impact of sampling frequency on ground reaction force variables.” *Journal of Biomechanics*. [PubMed](https://pubmed.ncbi.nlm.nih.gov/35288314/).
6. Mencke, J. E. et al. (2020). “Flight and bounce of spinning sports balls.” *American Journal of Physics*, 88(11), 934–947. [DOI](https://doi.org/10.1119/10.0001659).
7. Wang, G. et al. (2026). “Monocular 3D Tennis Serve Analysis and Rule-Based Feedback: System Design and Quasi-Experimental Validation.” *Applied Sciences*, 16(13), 6485. [Full text](https://www.mdpi.com/2076-3417/16/13/6485). Used here only for its stated limits on monocular MediaPipe; the study does not validate algorithmic accuracy against reference capture.
8. Google AI Edge. “Pose Landmarker.” [Official documentation](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?hl=en). Defines `visibility` and `presence` as landmark outputs in `[0, 1]`; neither is a calibrated probability that a gesture inference is correct.
