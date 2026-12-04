# Overtime Stage 3C — Optic

Spec: `docs/proposals/endless-humans-overtime.md` (§3C #19, §5), contract sheet `TROOPS.optic` in `src/enemies/outpost/overtime/plan.ts`.

## Files

- `src/enemies/outpost/overtime/troops/optic.ts` — Troop registration (`registerTroop({ id: 'optic', enlist })`), procedural visual kit (`buildOpticVisuals`, `dressOptic`, `syncOpticGlow`, `updateOpticGlows`), 1-wall & smoke vision (`canOpticSee`), player state observer & live radio commentary (`observePlayer`, `formatOpticCommentary`), and `OpticSystem` (shared-fix cadence, kill/capture restore, `eyeUp` fact).
- `src/enemies/outpost/index.ts` — Instantiates `OpticSystem`, ticks it per frame, notifies it on detach/kill, and clears on reset.
- `src/enemies/EnemyManager.ts` — Drives `updateOpticGlows(this.ctx)` per frame and `clearStandaloneOptics()` on clear so standalone Optics (Test Range / Lab) also render and distance-cull their 40 m through-wall eye glow.
- `src/lab/panel.ts`, `src/lab/index.ts`, `src/lab/spawn.ts`, `src/lab/tips.ts` — Adds the **Optic** spawn button to the Test Range / Dev Lab panel (`spawner.optic`).
- `src/enemies/outpost/overtime/troops/optic.test.ts` — Unit & behavior tests (9 tests, including 27 live-commentary scenarios at 100% factual accuracy).
- `tools/voice/ot-3c-optic-lines.json` — Stage 3W Net Writer staging file (60 lines across all 3 layers; `chatter/lines.json` left untouched).

## Mechanics (`TROOPS.optic`)

- **Seating & cap:** Registered under `id: 'optic'`; Overtime's troop ledger (`troops.ts`) seats Optic from round 12+ (never rounds 1–10), elite class, cap 1 alive.
- **1-wall & smoke sight:** `canOpticSee` ignores smoke volumes and steps through at most one solid wall (`wallsSeen: 1`, thickness <= 2.0 m) using `physics.raycast` on `CG.WORLD`. Two distinct walls or an oversized slab still block him.
- **Shared fix:** While Optic lives and holds sight, `OpticSystem` refreshes `outpost.intel.report(...)` and adopts the fix onto active squads every `0.25 s` with bounded XZ sensor drift (`<= 0.65 m`), keeping shared-fix age strictly `<= 1 s` (`fixAge: 1`) and position error `<= 2 m` (`fixError: 2`) without modifying `squad.ts`, `planner.ts`, or `cover.ts`.
- **Kill / capture restore:** When Optic dies, is captured, or detaches, `OpticSystem` clears `eyeUp`, immediately disables his eye glow and pack LEDs, and stops forced fix updates so existing Outpost sighting expiry restores normal behavior within `1 s` (`restoreWithin: 1`). If killed or struck within `2.8 s` of broadcasting, emits `comms:cut` on his speaker.
- **Live radio commentary:** `observePlayer` reads the player's current map zone/room (`world.zones`), held weapon (`WeaponId`), crouch/cover/reload/carrying state, and whether the player is aiming directly at Optic. `formatOpticCommentary` produces factual short radio calls (`"He's in Records."`, `"He's got the shotgun."`, `"He's looking at me. He's aiming at m—"`) emitted on the radio channel.

## Visual Kit & Through-Wall Eye Glow

- **Silhouette:** Strips the baked trooper helmet (`shedHeadgear`) and head armor plate, replacing them with a sculpted half-shaved head (shaved bare scalp + bolted steel cranial strap on the right side, dark cropped hair dome on the left), a jar-lid sized optical lens (`~11.2 cm` diameter) in a machined steel bezel ring with clamping bolts and side focus dial over the right eye, an armored telemetry cable sweeping behind the right ear down into a ruggedized steel battery/telemetry pack with cooling fins, twin cells, harness straps, status LED bar, and shoulder-clearing stub aerial.
- **Through-wall white eye glow (`eyeShowsTo: 40`):** Unlit white core + additive radial halo sprite with `depthTest: false`, `depthWrite: false`, `toneMapped: false`, `fog: false` (same technique as the call-in jammer's through-wall glow). Scales smoothly from a crisp pinpoint up close (preserving steel bezel detail) to a clearly readable white dot through solid walls out to `40 m`, snapping off beyond `40 m` or immediately upon death.

## Dialogue Staging (`tools/voice/ot-3c-optic-lines.json`)

60 lines ready for Stage 3W Net Writer merge (all `<= 110` chars, matching `tools/voice/overtime-rows.json` schema):
- **38 live commentary lines** (room/zone calls, weapon calls, posture/action calls, and 3 cut-off aiming-at-me calls).
- **12 squad lines about Optic** (`"Ask the eye."`, `"The eye says left."`, `"The eye's gone quiet."`, etc.).
- **10 exchange lines** (5 two-turn exchanges with General Whitcombe and the platoon leader).

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx vitest run src/enemies/outpost/overtime/ src/lab/` — 11/11 test files, 130/130 tests passed (including `optic.test.ts` 9/9 and `loop.test.ts` 27/27).
- Visual contact sheet captured on port `5313` in `tools/out/review/ot-3c/` (untracked) and inspected: dpr 2 close-ups (3/4 + front), studio turnaround (front, 3/4 left, 3/4 right, side, back, 3/4 above), side-by-side scale with plain trooper, 9 m through-wall white eye glow proof, and Kill House yard at 9 m and 25 m (0 console errors).
