# Mii unification: canonical model and shared mechanisms

Two Mii editors exist and both stay: the **site editor** (`src/components/MiiCreator.tsx`, home page,
full body with name/shirt/height/build plus a photo-suggestion flow) and the **arena editor**
(`src/ui/MiiCreator.tsx`, face-only, reachable from the game menu). They are distinct user experiences
on purpose. This document records the canonical storage/model design they share and what this PR
unified underneath them.

## Canonical model: one face, two storage keys, intentional layering

`MiiFaceSpec` (`src/mii/miiSpec.ts`) is the single face model. Everything that renders a face — games,
both editors, the plaza, the footer — reads the same compact integer tuple, persisted under
`nevergear-mii-face-v1` by `savePlayerMii`/`loadPlayerMii`. The tuple schema is storage-critical:
saved faces carry style **indices**, so styles are never reindexed or removed, only added.

The player-profile key `nevergear-player-mii-v1` is an **intentional layer, not drift**: it holds only
what the face model does not know — `name`, `shirtColor`, `height`, `build` — written by
`saveSiteMii` (`src/miis/siteMii.ts`). Games never read it; the arena editor never writes it. The face
key is the only overlap, and it is shared by design: editing the face in either editor writes the same
key, so the Mii is the same person everywhere.

A third representation, `MiiProfile` (`src/miis/miiTypes.ts`), is **not player state at all**: it is the
named-style catalog format used by the CPU roster (`CPU_MIIS`) and by photo suggestions
(`mapFaceToMii`). `faceFromProfile` maps it onto the face model one way; nothing maps back.

## How the site re-reads the face after the arena editor

`src/miis/miiStore.ts` caches the site Mii behind `useSyncExternalStore`. While the player is in the
arena every site subscriber is unmounted, so the cache is dropped (`listeners.size === 0` resets
`current` to `null`); the arena editor can then save a new face through `savePlayerMii`. When the
player navigates back, the next `getPlayerMii()` re-reads both keys from storage — verified in code:
the invalidation happens in the unsubscribe cleanup, and `loadSiteMii` always reads the face through
`loadFace()`. The name/shirt/height/build layer is untouched by the arena, so nothing the arena does
can lose it.

## Catalog → face mapping

`faceFromProfile` (`src/miis/siteMii.ts`) maps named catalog styles onto face indices, and hex colors
onto the nearest game palette entry (squared RGB distance). Style mapping:

| Catalog | Face indices |
| --- | --- |
| headShape | oval 1, round 0, square 2, tapered 5 |
| hairStyle | short 1, spiky 3, bob 4, long 9, bald 0, ponytail 5, curly 7, parted 2, mohawk 6, buns 11, sideSweep 10, buzz 8 |
| eyebrowStyle | classic 1, arched 3, thick 4, flat 7, raised 2 |
| eyeStyle | classic 0, wide 8, relaxed 4, wink 3, sharp 6, sparkle 7 |
| noseStyle | button 1, straight 4, wide 3, pointed 2 |
| mouthStyle | smile 0, grin 5, neutral 1, open 2, smirk 9, cat 6 |
| facialHair | none 0, stubble 1, mustache 3, goatee 2, beard 4 |
| glasses | none 0, round 1, square 2, halfRim 4, sunglasses 3 |

Palette mapping (nearest of the game palettes in `miiSpec.ts`):

| Catalog color | Face palette index |
| --- | --- |
| hair `#1E1B18` `#5B3A29` `#B97A3C` `#E6C25A` `#A83226` `#9CA3AF` `#F3F4F6` `#0F766E` | 0, 2, 4, 8, 6, 9, 5, 7 |
| eyes `#1F2937` `#2563EB` `#15803D` `#78350F` `#6B21A8` | 0, 2, 3, 1, 4 |
| skin `#FDE2C8`…`#54301A` | 0–5 in order |

## Audit loss claims, verified in code

| Claim | Verdict | Evidence |
| --- | --- | --- |
| (a) 8 catalog hair colors collapse to 6 in-game | **True** (mapping-level, since fixed) | `nearest()` mapped both `#B97A3C` and `#E6C25A` to sandy index 4, and both `#9CA3AF` and `#F3F4F6` to light-gray index 5: 8 colors, 6 distinct results. The game palette simply had no blonde yellow and no medium gray. |
| (b) eyebrow classic/flat collapse to 1 | **True** (since fixed) | `BROWS` in `siteMii.ts` mapped both `classic` and `flat` to index 1. |
| (c) mouth 2 = 8 and 1 = 11 render pixel-identically | **True** (since fixed) | `faceRenderer.ts` shared one branch for `mouth === 2 \|\| mouth === 8` and one for `mouth === 1 \|\| mouth === 11`, so 'Grande'/'Big' and 'Linha'/'Line' were exact copies of 'Open' and 'Neutral'. |

Note the editors themselves never collapse anything: both edit the face indices and the game palettes
directly. The losses only affected the catalog/photo layer and the renderer's duplicate styles.

## What this PR unified or fixed

- **Distinct mouth styles 8 and 11.** Style 8 ('Grande'/'Big') now renders a larger open mouth than
  style 2, and style 11 ('Linha'/'Line') a thin dark flat line instead of a copy of neutral. Indices
  were not reindexed — saved faces keep their meaning.
- **Hair palette completed.** `HAIR_PALETTE` gained blonde (`0xe6c25a`) and gray (`0x9ca3af`) as
  appended indices 8 and 9 — appended, so saved indices are untouched — and every catalog hair color
  now maps to a distinct in-game color.
- **Eyebrow `flat` remapped** to index 7, a shorter horizontal brow: the closest distinct flat look
  among the existing renderer styles (2/3/6 are slanted/arched/worried, 4/5 differ only in thickness).
- **One head assembly.** `src/mii/miiHeadModel.ts` builds the canonical head (skin, hair, nose, face
  patch) for both editors, with the game's material choice: single-sided `MeshStandardMaterial`,
  roughness 0.7 — the games vertex-color their merged bodies with exactly that material. The drift
  (Lambert + DoubleSide on the site, Standard in the arena) is gone.
- **Arena sliders are data-driven** from `FACE_SLIDERS` (`src/miis/faceLabels.ts`), the same source
  the site editor uses, and `FACE_SLIDERS` in turn derives its ranges from the exported
  `MII_FACE_LIMITS` in `miiSpec.ts` — one source for the ranges normalization clamps to, so no
  slider can offer a value normalization would quietly clamp back. The three previously hardcoded
  copies were verified identical before wiring, so no UX-visible range changed.
- **Honest save status on the site.** Persistence failure propagates from `saveSiteMii` through
  `setPlayerMii`, and the site editor now shows the arena editor's session-only message instead of
  claiming "Kwi saved in this browser" unconditionally.
- **Write-only catalog fields removed.** `MiiProfile.id`/`isCpu`/`skill` (and their echoes on
  `SiteMii`) were written by the catalog and suggestion flow but read by nothing — games run their own
  opponent systems.
- **Small dead code removed**: `MiiStage.yaw()`, the unused `handPinch`/`handPoint`/`handSide`/
  `handTilt` poses, and `validateMiiProfile`. The validator was test-only: production sanitizes
  stored profiles instead of validating them, and the catalog literals are constrained by the
  `MiiProfile` union types at compile time, so the roster test now asserts directly what types cannot
  enforce (hex colors, name length, unit-range measurements).
- **The default name is no longer Portuguese for everyone.** The player Mii now starts unnamed
  (empty string) and the UI renders a localized 'Você'/'You' placeholder at the boundary; a saved
  name is data and is shown as-is.
