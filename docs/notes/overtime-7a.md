# Overtime — Stage 7A: Tank Drop by Parachute

Implements the parachute-delivered Main Battle Tank mini-boss (`docs/proposals/endless-humans-overtime.md` §§2.7, 5; contracts in `src/enemies/outpost/overtime/plan.ts`).

## Files

- `src/enemies/outpost/overtime/tankDrop.ts` — `TankDropSystem`, unarmed 4-turboprop `CARGO_AIRFRAME` (AC-130 silhouette without guns, stores, or sensor turrets + open rear cargo ramp and `ac130_prop_loop`), procedural `4.2 × 8.8 m` heavy airdrop pallet, three `9.0 m` ribbed cargo canopies on `12.0 m` suspension lines, true-footprint ground landing mark + `7.0 m` blast ring, draped cut-away canopy cloth rig, independent shootable canopy `ExtraTarget` hitboxes, landing blast, radio/feed emitters, and Stage 7N co-op snapshot stream (`overtime:tankDrop` / `NetPallet`).
- `src/enemies/outpost/overtime/loop.ts` — owns and ticks `TankDropSystem` (`onRoundStart`, `update`, `holdsClear` in `clear`, `reset`). Strictly gated to Overtime rounds with `miniBoss.kind === 'tank' | 'combined'` (`round >= 20`, 2 tanks from round 38+; never rounds 1–10 or boss rounds).
- `src/enemies/vehicles/ground.ts` — adds stationary/dropped tank posture to `GroundOrder` (`stationary`, `dormantFor`, `gunMin`, `silentSpawn`) plus `igniteEngine()`, `loseTrack('left' | 'right')`, `wreckOnImpact()`, and read-only turret/muzzle/status accessors (`dormantLeft`, `isEngineOnFire`, `tracksBroken`, `getGunPitch()`, `getTurretYaw()`, `getMuzzle()`).
- `src/world/map/office/plan.ts` & `src/world/map/office/outside.ts` — shifts `PARK.ramp2` 3 m north (`z0: -13, z1: 13`), relocates the SW roof lamp post `[44, 16]` -> `[41.2, 12]`, and places `OFFICE_MARKS.pads[0]` (`park-roof`) at `(45.8, LV.roof, 16.7)` facing west (`yaw = Math.PI / 2`) so the dropped tank on Level 2 has verified Rapier LOS to every upstairs east Open Office window bay and every plaza point `>= 14 m` from the car park.
- `src/enemies/outpost/overtime/tankDrop.test.ts` — unit, gameplay, and real-Rapier Office LOS tests.
- `src/lab/` (`spawn.ts`, `panel.ts`, `index.ts`) — adds the **TANK DROP** trigger button in the Dev Lab vehicle row (`LabSpawner.tankDrop(padIndex?)`) and `window.__tankDrop` helper for visual review and Test Range testing.
- `tools/voice/ot-7a-tank-drop-lines.json` — dialogue staging sheet for Whitcombe, Tank Commander, and Council (leaves `src/enemies/outpost/chatter/lines.json` untouched).

## Sequence & Numbers

All timing, geometry, and outcome numbers are read directly from `TANK_DROP` and `DROP_OUTCOMES` in `src/enemies/outpost/overtime/plan.ts`:

1. **Cargo plane flyover (`planeHeardBefore: 4.0 s`):** Unarmed 4-turboprop transport crosses high along one of the map's `ApproachMark` lanes (`marks.ts`, never hard-coded). At `t = 4.0 s` the rear cargo ramp drops the pallet.
2. **Ground mark:** The moment the pallet exits the plane, a true-footprint `4.2 × 8.8 m` amber-red corner-bracketed landing mark plus `7.0 m` blast ring appears on the target `TankPad`.
3. **Parachute descent (`fallSeconds: 9.0 s`):** The tank descends on its `4.2 × 8.8 m` heavy pallet (`DROP_ALTITUDE_ABOVE_PAD = 30 m`) beneath **three `9.0 m` diameter ribbed canopies on `12.0 m` suspension lines**, arranged in a non-overlapping equilateral triad (`CANOPY_RING_R = 5.4 m`, `CANOPY_RING_Y = sqrt(12^2 - 5.4^2)`).
4. **Shootable canopies (`CANOPY_HEALTH = 80` each via `VehicleSystem` `ExtraTarget`):**
   - **1 canopy destroyed (`engineFire`):** Tank lands hard with its engine burning (smoke/flame particles + hull DoT).
   - **2 canopies destroyed (`trackOff`):** One track comes off (visible damaged track mesh) and the tank loses **30 %** of its health (`hpLoss: 0.30`) on impact.
   - **All 3 canopies destroyed (`wreck`):** Pallet plummets straight down (`FREEFALL_G = 18 m/s²`), arrives immediately as a burning wreck, posts `DELIVERY REFUSED`, and awards the full tank kill + `MINI_BOSS_CLEAR_BONUS` score.
5. **Landing blast (`landingDamage: 220`, `landingRadius: 7.0 m`):** Touchdown detonates a heavy shockwave dealing `220` damage inside `7.0 m` to everything — player, destructible props, and enemy soldiers underneath alike.
6. **Cut-away & stationary posture (`fightsAfter: 2.5 s`):** Surviving canopies collapse and drape over the hull; `2.5 s` after landing the crew cuts them loose and the tank begins firing from where it landed (`stationary: true`, never drives around, `DROPPED_TANK_GUN_MIN = -0.65` rad depression). No HUD boss bar and no slow motion on death.
7. **Map pads & weak point:**
   - **Kill House:** Lands on the yard pads from `KILLHOUSE_MARKS.pads` (`yard-n` / `yard-s`).
   - **The Office:** First tank lands on `park-roof` (`MAIN BATTLE TANK DELIVERED · CAR PARK, LEVEL 2`); second tank on round 38+ lands on `plaza-fountain`. Rockets through the top roof hatch still hit the tank's `hatch` weak point (`3.0x` multiplier -> one-shot kill on a full-health tank).

## Events & Stage 7N Co-op Contract

- Emits `overtime:tankDrop` (`TankDropEvent`) on every phase transition, canopy hit/destruction, landing, cut-away, and throttled descent ticks (`0.12 s`). Each payload carries `id`, `pad`, `label`, `seed`, `phase`, `at`, `altitude`, `canopies`, `canopiesShot`, `outcome`, `groundMarkVisible`, `planeActive`, `path`, and a compact `net: NetPallet` (`id`, `pad`, `phase`, `altitude`, `canopies`, `seed`) so co-op clients can reproduce canopy sway and altitude within `1 m`.
- Radio hooks emit `comms:line` for Theatre Command (approach), Tank Commander (`"Command, we are on a roof."`) → Whitcombe (`"You are where I put you. You have the first floor and the plaza."`) on the Office car park roof, and Council (`"A vehicle has been left on Level 2 without a ticket. The contractor is authorised to remove it."` on Office; `"Deliveries are asked to use the gate."` on Kill House).

## Visual Proof & Verification

Captured against Vite on port `5319` (`tools/out/review/ot-7a/`, zero console errors):
- **The Office:** `office-descent-plaza.png`, `office-descent-side.png`, `office-descent-top.png` (non-overlapping 3-canopy triad + ground mark squarely inside Level 2 car park roof), `office-canopy-shot.png` (`CANOPY SHOT (1/3)` tear/tilt + snapped lines), `office-draped-closeup.png` (6 m close-up of draped canopies + feed + Tank Commander radio), `office-window-view.png` (sightline out upstairs east Open Office window straight across to the tank on Level 2 + Whitcombe reply), and `motion-sheet.png` (18-frame contact sheet from cargo plane flyover through pallet release, 9 s descent, touchdown, drape, and cut-away).
- **Kill House:** `killhouse-descent.png` (unarmed 4-turboprop cargo plane banking away + 3-canopy descent into yard) and `killhouse-landed.png` (landed tank under draped canopies in the north yard lane + `MAIN BATTLE TANK DELIVERED · YARD, NORTH`).

### Commands

```bash
npx tsc --noEmit
npx vitest run src/enemies/outpost/overtime/tankDrop.test.ts src/enemies/outpost/overtime/loop.test.ts src/world/map/office/office-marks.test.ts src/world/map/office/office-map.test.ts
```
