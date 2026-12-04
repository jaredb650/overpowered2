# Overtime Stage 4B — Boss 2: The Provost Marshal (`BOSSES.provost`)

Stage 4B implements **The Provost Marshal**, the Titan-tier human boss for Endless Humans: Overtime (rounds `24, 36, 48…`, strictly never rounds 1–10 or machine rounds). He is not a giant, mech, or heavy-armour juggernaut: he is a `1.95 m` military police commander in a long grey trench/greatcoat who turns the player's own prisoner-capture system (cuffs, break-free hold, snatch drone hook & lift) back on the player.

## Files
- `src/enemies/outpost/overtime/bosses/provostMarshal.ts` — full boss controller (`ProvostMarshalManager`), pure deterministic state machine & fairness arbiter (`ProvostBrain`), hero 3D procedural visual kit (`dressProvostChar`, `setProvostCoatOff`, `setProvostLauncherBroken`, `setProvostCrackle`, `measureProvostGeometry`), MP shield detail kit (`dressMpDetailChar`), real run-record English number speech (`numberToWords`, `buildChargeSheetLine`), wall-safe snatch camera clamping (`clampSnatchPositionClearOfWalls`, `findSafeSnatchDropSpot`), Stage 2C door-holding hook (`detailDoors()`, `setDoorCoordinator()`), and `window.__otProvost` dev handle.
- `src/enemies/outpost/overtime/bosses/provostMarshal.test.ts` — 19 Vitest tests proving round gating & ordinal scaling, 3 named segments & 4% hit cap & 2 s stagger, HUD 3-segment boss bar, all 4 original moves + `SENTENCE` line swing + breakable launcher arm, 100/100 2-melee cuff breaks, 0 violations of `takeGap = 3.0 s` across a 10-minute run, all 4 finish-line bot benchmarks, real run-record speech & Stage 4W dialogue bank, 1.95 m hero geometry & pool-safe `releaseHook`, and `< 2 ms/frame` hot-loop performance.
- `src/enemies/outpost/overtime/loop.ts` — registers `ProvostMarshalManager` hooks and resets cleanly between runs.
- `src/ui/hud/boss.ts`, `src/ui/css/hud.css`, `src/core/gameplay.ts`, `src/enemies/Enemy.ts` — adds optional `bossSegments?: readonly BossSegmentState[]` support so the HUD boss bar renders three named segments (`CAUTION`, `ARREST`, `SENTENCE`) with broken/active states while leaving single-bar bosses unchanged.
- `src/weapons/Weapons.ts`, `src/weapons/dropped.ts` — adds `Weapons.confiscateHeld()` (drops ONLY the currently held firearm, never holstered weapons, working even when holding 1 gun by switching to melee) and `DroppedGuns.confiscateHeld(dir, dist)` (throws held gun 6–10 m away short of walls with immediate walk-over reclaim).
- `src/enemies/outpost/airlift.ts` — exports `DRONE` airframe spec so the Provost's snatch drones reuse the Bureau's existing snatch drone body.
- `src/lab/spawn.ts`, `src/lab/panel.ts`, `src/lab/index.ts` — adds the Test Range **Provost Marshal** spawn button and updates active lab boss/detail ticks in `Lab.frame`.
- `tools/voice/ot-4b-provost-lines.json` — 38-row Stage 4W dialogue bank covering charge-sheet real-record templates, exact Whitcombe handover & replacement lines, `"That is evidence."`, segment calls, 2 cut-off death lines, 10 MP detail/squad reactions, and 4 exchanges with General Whitcombe and the platoon leader. `chatter/lines.json` is intentionally untouched.

## Mechanics & Finish-Line Numbers (`BOSSES.provost`)
- **Schedule & Escalation:** Rounds `24, 36, 48…` (`bossAt(r).kind === 'provost'`). Arrives on foot through a gate with `6` MP shield troopers (`+2` men and `+1` ARREST snatch drone per later ordinal).
- **Health & Segments:** `3 × 2,000 HP = 6,000 HP` total (`CAUTION` -> `ARREST` -> `SENTENCE`), capped at `<= 4%` (`240 HP`) per hit (including instakill `bossHit` = 900 -> clamped to 240). Each segment break triggers a `2.0 s` stagger.
- **Moves (every tell `>= 0.5 s`):**
  1. **Baton:** Crackles white (`0.5 s` tell) -> 3 swings in `1.4 s` (`18, 18, 30` dmg; reach `2.6 m`; 3rd swing cuffs). In `SENTENCE`, swung two-handed (`40` dmg each; full 3-hit combo strips `100` armour).
  2. **Cuff Shot:** Raises forearm launcher + click + locked non-tracking white sightline (`0.6 s` tell, `30 m` range). Hit locks player dash (`2.0 s`) and reels Provost at `16 m/s`; miss forces a `2.5 s` re-spool opening.
  3. **Confiscation:** Points baton (`"That is evidence."`, `0.5 s` tell) -> within `3.0 m`, knocks ONLY the currently held weapon `6–10 m` away for walk-over pickup; never touches holstered weapons.
  4. **The Snatch:** Cuffed `1.5 s` without breaking free -> snatch drone lifts player `25 m` above the map (with raycast wall-clearance clamping so the camera is NEVER inside a wall) and drops them at a marked safe spot `>= 15 m` away (`50` dmg, **non-lethal**: clamped `>= 1 HP`). **Two melee presses break the cuffs 100/100 times**; in co-op, shooting the line or drone frees the player.
- **Segment Progression:**
  - `CAUTION`: Baton, cuff shot, confiscation; MP detail holds exits of the player's room (exposed via `detailDoors()` / `setDoorCoordinator()` for Stage 2C).
  - `ARREST`: Launches `2` (+1/ordinal) Bureau snatch drones making hook passes every `9.0 s` each along a `1.2 s` telegraphed line; each dies to `60` damage.
  - `SENTENCE`: Greatcoat comes off (exposing dark MP duty tunic & white Sam Browne belt); faster (`6.0 m/s`), two-handed baton (`40` dmg, `100` armour strip on full combo), uses tether line to swing up to catwalks/roofs (`0.55 s` tell), and the left forearm launcher becomes shootable/breakable (`360 HP`), permanently disabling cuff shots and line swing.
- **Fairness, Scoring & Co-op Slow-Motion:** Centralized fairness gate (`takeGap = 3.0 s`) verified with `0` violations across a 10-minute simulated fight. Pays `5,000` score on kill. Solo death pushes normal `bossDeath` slow-mo; co-op routes exclusively through `Clock` and the team slow-motion notice path.

## Originality Check vs. Juggernaut, Titan, and TIAMAT

| Axis | Juggernaut | Titan | TIAMAT | **The Provost Marshal (4B)** |
|---|---|---|---|---|
| **Body & Scale** | Giant in heavy plate armour | `7 m` giant humanoid | Giant ogre-machine ally | **`1.95 m` human MP commander** in a long grey trench/greatcoat, white MP helmet + clear visor (no mech/juggernaut plate) |
| **Moveset** | Bull charge, ground slam, pummel, shoulder rockets | Stomp, arm sweep, missile barrage, chest beam, ground pound | Heavy cannon, palm blast, car/man throws, energy shield, rage | **Shock-baton 3-swing combo**, **non-tracking forearm cuff shot + 16 m/s reel**, **held-gun confiscation (`"That is evidence."`)**, **Bureau snatch drone hook & 25 m aerial lift**, **`SENTENCE` tether line swing to catwalks/roofs** |
| **Phases** | Breakable heavy armour plates | Severable limbs | Rage state | **The three steps of an arrest** (`CAUTION` -> `ARREST` -> `SENTENCE`), shedding his greatcoat and exposing a breakable left forearm launcher in `SENTENCE` |
| **What a hit costs** | Health | Health | (Friendly ally) | **Dash lock**, **held weapon on the ground**, **ground control / aerial displacement**, **armour strip** — turning the player's own prisoner-capture system back on them |

## Verification Summary
- **Typecheck:** `npx tsc --noEmit` — 0 errors.
- **Tests:** `npx vitest run src/enemies/outpost/overtime/ src/weapons/dropped.test.ts` — 13/13 files, 183/183 tests passing (19 new Stage 4B tests covering all finish-line invariants, 100/100 cuff breaks, 0 violations in 10-minute fairness run, side-step >= 8/10, non-dodging death < 60 s, R24 kit 120–240 s, starter-gun win, and < 2 ms/frame).
- **Visual proof:** Captured at DPR 2 (`1280×720`) on port `5321` via `tools/shot.mjs` with zero console errors in `tools/out/review/ot-4b/` (`01-front.png` through `11-killhouse-25m.png` plus labeled `contact-sheet.png`): verified Lab **Provost Marshal** spawn button end-to-end, 3-segment HUD boss bar (`CAUTION` / `ARREST` / `SENTENCE`), `1.95 m` human greatcoat + white MP helmet/clear visor + electric shock-baton + forearm line-launcher silhouette beside a plain trooper, 6 upright MP shield detail troopers, `ARREST` quad-rotor snatch drones + hook pass telegraph + locked cuff sightline, `SENTENCE` coat-off tunic/Sam Browne belt + broken left launcher remnant, and real Kill House lighting readability at `9 m` and `25 m`. Vite on `5321` stopped cleanly afterwards.
