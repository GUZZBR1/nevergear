# Track removal plan

> **Status: proposal, awaiting owner approval. No code has been removed.**
> Written against `main` @ `55e2cad` (2025-11). Line numbers drift; re-verify before executing.

The legacy obstacle-course game in `src/games/track/` predates the three-sport arena. It is not in the arena menu (`NevergearMenu.tsx` lists only challenge/athletics/boxing/tennis), and AGENTS.md already describes it as "the legacy `track/` obstacle course ... outside the menu". It remains reachable through `GameLobby` and the `Sport` type. This document is the removal plan requested in the cleanup plan, with the evidence corrected against the current code.

## 1. What would be removed

### Game code — `src/games/track/` (12 files, 1,034 lines)

`TrackGame.ts`, `biomes.ts`, `feedback.ts`, `gait.ts`, `hurdleFlow.ts`, `itemAssets.ts`, `jump.ts`, `ranking.ts`, `scenery.ts`, `scroll.ts`, `spawn.ts`, `trackScore.ts` — the entire directory. Nothing outside `games/track/` imports these modules except the wiring below.

### Wiring

| Site | Current state | Removal |
|---|---|---|
| `src/ui/GameCanvas.tsx:54` | `type Sport = 'track' \| 'athletics' \| 'tennis' \| 'boxing'` | drop `'track'` |
| `src/ui/GameCanvas.tsx:316-317` | lazy `import('../games/track/TrackGame')` branch | drop branch (ternary chain collapses) |
| `src/ui/GameCanvas.tsx:18-25` | `GameHudState = Omit<TrackHudState, 'feedback' \| 'banner'> & {...}` — the arena HUD type is *derived from the track HUD shape* | re-derive from `CoreHudState` (`games/core/`) or inline the feedback/banner shape; **this is the least mechanical part of the removal** — every sport's HUD type currently depends on the track type |
| `src/ui/GameLobby.tsx:9` | `track: { name: 'Corrida/Track', ... }` entry | drop entry |
| `src/App.tsx:159-161` | `sportRef.current === 'track'` guards, incl. the only consumer of `jump`-event audio | drop guards; the jump-audio line dies with them |

### Tests (13 files import `games/track` directly)

`biomes`, `feedback`, `hurdleFlow`, `itemAssets`, `pace`, `poseTrackingOrder`, `ranking`, `scroll`, `spawn`, `trackBlackout`, `trackLaneZone`, `trackScore`, `walk` (+ `recordedTrack.test.ts` which skips without recordings). ~1,500+ lines. Note `walk.test.ts`/`cadenceTrust.test.ts` partially cover *shared* kinematics detectors — see §3 before deleting them wholesale.

### Diagnostics

`src/cv/diagnostics/recordingScript.ts:12` — `track` segment script entry; the recording scripts for `run`/`jump` segments exist largely for track replay tests. Decide whether athletics replay coverage still needs them.

## 2. What becomes dead together — corrected against the plan

The cleanup plan claimed `step`/`sprint`/`jump` events in `actionPipeline.ts` and the `RunGate` become dead. **Verified corrections:**

- **`RunGate` does NOT die.** It lives in `src/games/core/runGate.ts` and `BoxingGame.ts:352` instantiates it (`BoxingGame.ts:15` import). Untouched by this removal.
- **`sprint`/`step` events stay alive.** `actionPipeline.ts:248` emits them on the torso channel and **athletics is powered by the same locomotion cadence** — `sprintSpeed01`/`cadenceSpm` are the continuous control signals for Athletics, and `App.tsx:162` consumes `step` events for audio *without any sport guard*. Nothing here is track-exclusive.
- **`jump` events partially die.** Emitted in the same pipeline path, but the only gameplay consumer is the track game + the track-guarded audio in `App.tsx:161`. After removal, `JumpDetector` output has no consumer — candidate for follow-up cleanup inside `actionPipeline` (with its own verification, since detector tests cover it).
- **Track-only kinematics**: bounce/walk/lane-posture detectors (`bounceDetector`, `walkDetector`, `lanePosition` signals in `postureSignals.ts`) exist for the obstacle course. They are wired inside `ActionPipeline` itself, so they do not disappear automatically — they become dead weight in a shared, hot, performance-critical module. Removing them is a **second, separate PR** with per-detector `rg -w` verification, because some (cadence/lane) feed the shared `locomotion` reading used by athletics.

## 3. What must be verified before deleting anything

1. `rg -w` every public export of `games/track/*` across `src/ tests/ scripts/ packages/ index.html vite.config.ts` — including string/`lazy`/worker references.
2. Re-derive `GameHudState` first and confirm all three remaining sports' HUDs render unchanged fields (the `feedback`/`banner` union shape is the migration risk).
3. Confirm no recording-replay tooling (`scripts/pose-replay*`, `recordingScript`) hard-requires the track segment list.
4. Confirm nothing in `src/data/` or the site links to a track route/screenshot (the home page `gameplay/` videos are athletics/tennis/boxing — verify).

## 4. Suggested execution order (each its own PR)

1. Rebase HUD typing off `TrackHudState` (behaviour-preserving type surgery).
2. Remove the `Sport` literal, `GameLobby` entry, `GameCanvas` branch, `App.tsx` guards — the game becomes unreachable.
3. Delete `src/games/track/` + the 13 direct test files (minus shared-detector coverage, which moves or stays with the detectors).
4. Separately: prune newly dead kinematics (jump/bounce/walk/lane pipeline branches) with measurement of the per-frame cost saved in `ActionPipeline.update`.
5. Update AGENTS.md/docs that mention the legacy course.

## 5. Rollback checklist

- All removal PRs are pure deletions/reverts — rollback is `git revert` of each PR in reverse order; no data or storage keys are involved (track keeps no `localStorage` state — verify with `rg nevergear- src/games/track` before deleting).
- `tests/recordings/` personal recordings are not in git; deleting track does not delete anyone's local recordings, but the replay tests that used them will be gone — note this in the removal PR for owners of those files.

## Evidence inventory

- Track unreachable from menu: `NevergearMenu.tsx:9-14` (only challenge/athletics/boxing/tennis channels).
- Reachable today via: `GameLobby.tsx:9` sport entry → `GameCanvas` `Sport` union.
- File/line counts measured with `wc -l` on `main` @ `55e2cad`; test-file import list via `grep -l "games/track" tests/`.
