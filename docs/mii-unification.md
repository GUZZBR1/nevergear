# Mii unification design

> **Status: proposal, awaiting owner approval. No editor or model has been changed.**
> Written against `main` @ `55e2cad`.

The repo carries **two independent Mii systems** that do not interoperate:

| | `src/mii/` (arena) | `src/miis/` (site) |
|---|---|---|
| Model | `MiiFaceSpec` — **numeric palette indices** + continuous geometry (eye gap, nose y, mouth width…) | `MiiProfile` — **enum styles** (`'oval'`, `'spiky'`…) + free-form hex colors + shirt color |
| Storage key | `nevergear-mii-face-v1` (`miiSpec.ts:74`) | `nevergear-player-mii-v1` (`miiCatalog.ts:15`) |
| Editor | `src/ui/MiiCreator.tsx` — in-arena | `src/components/MiiCreator.tsx` — home page, with photo-suggest (`face.worker.ts` → `photoToMii.ts`) |
| Consumers | games: miiRunner, AthleticsGame, miiBoxer, BoxingGame, TrackGame | site home/stage, CPU opponent catalog (`CPU_MIIS`) |
| Extra subsystem | — | `miiStore` caches `current` **and does not observe writes from the arena editor** — editing in the arena leaves the site copy stale |

A player who builds a face on the home page and then edits it in the arena ends with two divergent avatars — the bug this design eliminates.

## 1. Canonical model — recommendation

**Adopt `MiiFaceSpec` (arena, numeric) as the canonical runtime model**, extended with the two things it lacks: a stable string `id`/`name`/`isCpu` envelope (from `MiiProfile`) and a `shirtColor`. Rationale:

- The arena model is the one every *game* consumes; the site model is consumed only by site pages and CPU metadata.
- Numeric indices + continuous geometry are a strict superset of expressive power: any enum style can map onto one index, but continuous geometry cannot map onto enums.
- The photo-suggest pipeline already produces continuous RGB measurements that get *snapped* to hex palettes (`nearestPaletteColor`) — snapping to the canonical numeric palettes is the same operation with a different table.

The enum layer does not disappear: it survives as **named presets** over the numeric space (what the editor UI offers as clickable style buttons), exactly as the arena editor already treats its style indices.

## 2. Canonical palette — measured loss

Both systems carry 6 skin tones (similar but not identical hexes) and 8 hair colors, but they are **different colors**. Measured with real RGB nearest-neighbour (the same math as `nearestPaletteColor`):

- The 8 site hair hexes map onto only **6 distinct arena hair indices** — `#9CA3AF` and `#F3F4F6` both collapse to index 5, `#B97A3C` and `#E6C25A` both to index 4, and blonde `#E6C25A` lands distance 75 away (becomes light brown in-game).
- Site eyebrow enums `classic`/`flat` (2 of 5) have no distinct arena counterpart — both render as the same default brow in-game (the arena has 8 brow shapes but none correspond to the site distinction).
- Skin tones are close (6↔6, distances small) but not exact — a migration snaps them with visible-but-minor shift.

**Recommendation: one canonical palette = union, not intersection.** Extend the arena palettes to 10 hair colors (adding silver `#9CA3AF`-true and blonde `#E6C25A`-true entries), keeping existing indices stable so saved v1 data is unaffected (indices only ever gain entries, never change meaning). Skin stays at 6 with the site hexes adopted as the canonical values (they are the more saturated, better-tested set — verify visually). This makes migration **lossless for colors**; the only remaining loss is eyebrow `classic`/`flat`, collapsed knowingly.

## 3. Migration plan

One storage key survives: **`nevergear-player-mii-v2`** (bump the version in the key itself; do not try to version inside the old payloads).

1. **Read path (one-time, in the new canonical `miiStore`):** read `nevergear-player-mii-v2`; if absent, read *both* legacy keys. If both exist, the arena key wins for the face (it is the more recently edited surface — verify with owners; alternatively prefer whichever was written last, but neither format carries a timestamp — see open question).
2. **Convert:** enum styles → numeric indices via a frozen mapping table; hex colors → nearest canonical palette index; site-only fields (`shirtColor`) pass through; arena-only continuous geometry passes through with defaults filled for site-origin profiles.
3. **Write-through:** every write goes to v2 only; the two v1 keys are left in place for one release (rollback safety) and then removed.
4. **Kill the cache bug as part of the migration:** `miiStore` re-reads storage when the arena editor signals a write (storage event or explicit invalidation) — the unified store has exactly one writer path, so the invalidation becomes structural rather than patched.
5. **CPU catalog:** `CPU_MIIS` entries convert once at build time to canonical literals — no runtime conversion for CPU opponents.

### Open questions for the owner

1. When both legacy keys exist, which wins? (No timestamps in either format — any tiebreak is a heuristic.)
2. Keep the photo-suggest worker (`face.worker.ts`) as the entry point on the home editor? (Recommended yes — it is the site editor's unique value.)
3. Eyebrow `classic`/`flat` collapse is lossy by design — acceptable, or should the canonical model grow one brow shape?

## 4. What does NOT happen yet

Neither editor is deleted or rewritten in this slice. Execution order after approval: (1) canonical model + migration with tests, (2) arena editor speaks canonical, (3) site editor speaks canonical, (4) one editor shell survives, (5) legacy keys removed.

## Evidence inventory

- Storage keys: `src/mii/miiSpec.ts:74`, `src/miis/miiCatalog.ts:15`.
- Palette sizes measured in source: arena `SKIN/HAIR/EYE/LIP/GLASSES` = 6/8/6/6/6 numeric entries (`miiSpec.ts:1-5`); site `SKIN_TONES/HAIR_COLORS/EYE_COLORS` = 6/8/5 hex entries + 10 `SHIRT_COLORS` (`miiTypes.ts:47-70`).
- Style counts: arena head 8 / hair 12 / eyes 12 / brows 8 / nose 8 / mouth 12 / glasses 6 / beard 6; site enums hair 12 / brows 5 / eyes 6 / nose 4 / mouth 6 / facial-hair 5 / glasses 5 / head-shapes 4 (`miiTypes.ts:72-91`).
- Color-collapse measurement: RGB nearest-neighbour of the 8 site hair hexes against the 8-entry arena palette, run in node — 6 distinct target indices, worst distance 81.
- Cache staleness: `miiStore` memoizes `current`; arena editor writes go through a different module and key.
