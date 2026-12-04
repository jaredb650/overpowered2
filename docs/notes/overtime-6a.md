# Overtime — Stage 6A: Machine Rounds (Attack Helicopter & Strike Jets)

Implements Overtime machine rounds and airborne support (`docs/proposals/endless-humans-overtime.md` §§2.6, 5; contracts in `src/enemies/outpost/overtime/plan.ts`).

## Files

- `src/enemies/outpost/overtime/machines.ts` — `OvertimeMachines` (`OvertimeHooks` controller), `OvertimeStrikeJet` (`ExtraTarget` & `MissileTarget` small-map strike jet using existing `buildVehicleModel('warthog' | 'harrier')`), `TankMachineHandler` plug-in hook for Stage 7A (round 20 & combined-arms round 29+), small-map pass planner (`buildJetPassPlan`, `measurePassVisibility`), and safe-wreck steering & placement (`pickSafeWreckSpot`, `preservesWalkingRoutes`, `steerCrashAwayFromPlayers`).
- `src/enemies/outpost/overtime/loop.ts` — registers `OvertimeMachines` on `OvertimeLoop` (`readonly machines`), resets it on run reset, and adds `clearScore` (withholding `MINI_BOSS_CLEAR_BONUS` when every scheduled aircraft departed on fuel without being shot down).
- `src/enemies/outpost/waves.ts` — routes `checkClear()` Overtime bonus through `ot.clearScore`.
- `src/enemies/vehicles/chopper.ts` — opt-in Overtime fuel egress (`departing`, `departed`, `orderDepart(exit)`, `flyDepart(dt)`), `isStricken` / `hasTail` getters, and optional `crashSteer` / `crashResolver` hooks (all default off/null; Rooftop, Badlands, Dogfight, and Foreclosure untouched).
- `src/enemies/vehicles/data.ts` & `src/enemies/vehicles/armour.ts` — adds `SENTRY_ON_AIR = 0.5` so player AA Sentry 20 mm rounds damage attack helicopters (`def.kind === 'chopper'`) while ground tanks remain immune.
- `src/progression/callins/sentry.ts` — extends `Sentry` targeting to airborne enemy vehicles (`t.airborne === true` from `vehicles.listTargets()`, covering both `EnemyChopper` and `OvertimeStrikeJet`) within `AIR_RANGE = 130 m` using a `CG.World | CG.Air` LOS check (`AIR_LOS_MARGIN = 9 m`) while continuing to ignore ground infantry and ground vehicles.
- `src/weapons/Combat.ts`, `src/weapons/Weapons.ts`, `src/weapons/Projectiles.ts` — includes `CG.Air` alongside `CG.World` for `sentry` rays, Quiver lock-on `consider()` rays, and homing/Quiver/jet-rocket projectiles so airborne targets inside the Outpost air-containment layer are hit and painted cleanly.
- `src/enemies/outpost/overtime/machines.test.ts` — 14 unit and real-Rapier behavior tests covering Kill House and Office.
- `tools/voice/ot-6a-machines-lines.json` — Stage 3W Net Writer staging sheet (14 helicopter callouts, 14 strike-jet callouts, 6 combined-arms lines, 5 Whitcombe / platoon-leader exchanges; `chatter/lines.json` untouched).

## Mechanics & Numbers

- **Strict gating:** Only runs on Overtime rounds `round >= 14` with `boss === null` (machine rounds 14, 17, 23, 26, 29, ... plus `sky.supportHelicopter` on ordinary rounds 22, 25, 28, ...). Never runs on rounds 1–10 or boss rounds.
- **Attack Helicopter (`helicopter` / `combined` / `supportHelicopter`):** Reuses `EnemyChopper` (chin gun, rocket salvos, weak tail rotor / cockpit) anchored on map marks from `marks.ts` (`overwatch` / `approaches`). Arrives within `10 s` (`HELI_SPAWN_DELAY = 3 s`), departs cleanly on fuel at `150 s` (`HELI_FUEL_SECONDS = 150`), has no HUD boss bar, and triggers no death slow motion.
- **Strike Jets (`jets` / `combined`):** Spawns `miniBoss.jets` (`2` at R17, `3` at R26) using `warthog` / `harrier` rigs on small-map flight plans derived from `marks.ts`. Up to `6` passes per jet spaced `12–18 s` apart (alternating turns on the player), staying in view `>= 2.5 s` per pass at `>= 10°` above the horizon from open map center on both Kill House and Office, then departing on fuel.
- **Combined Arms (`combined`, R29+):** Staggers machine groups `20 s` apart (`COMBINED_STAGGER = 20 s`), invoking `TankMachineHandler` when Stage 7A registers one.
- **Fuel departure & scoring:** Rounds still clear once ground escorts are dead and every aircraft has either been downed or departed on fuel. Shooting an aircraft down awards its kill score and keeps `MINI_BOSS_CLEAR_BONUS` (`5000`); waiting out all aircraft pays neither kill score nor `MINI_BOSS_CLEAR_BONUS`. Starter-gun-only bots therefore clear rounds 14 and 17 cleanly.
- **Quiver & AA Sentry:** Standard `TUNING.quiver` locks onto `>= 9/10` jet passes (10/10 verified on both Kill House and Office). Player AA Sentry acquires, tracks, fires 20 mm rounds on, and damages both Overtime helicopters and strike jets while ignoring ground men.
- **Safe Wrecks:** Crash steering and crash resolution guarantee downed aircraft wrecks never land within `8 m` (`MIN_WRECK_PLAYER_DIST = 8`) of any player and preserve a valid `RouteFinder` walking path from every reachable spawn gate to map center even after 14 cumulative wrecks on both Kill House and Office.

## Verification & Visual Proof

- **Typecheck:** `npx tsc --noEmit` — 0 errors.
- **Tests:** `src/enemies/outpost/overtime/machines.test.ts` (14/14 passing against real Rapier `buildMarkWorld('killhouse')` and `buildMarkWorld('office')` worlds, real `VehicleSystem`, `EnemyChopper`, `OvertimeStrikeJet`, `Painter`, `Sentry`, `Combat`, and `RouteFinder`), plus full regression pass across `src/enemies/outpost/overtime/`, `src/enemies/vehicles/`, `src/progression/callins/`, `src/enemies/dogfight/`, `src/enemies/rooftop/`, `src/enemies/badlands/`, `src/enemies/outpost/`, and `src/weapons/`.
- **Visual proof (`tools/out/review/ot-6a/`, captured on port `5318` at 60 FPS with 0 console/page errors and inspected via `view_file`):**
  - `r14-heli-killhouse-far.png` — Round 14 Attack Helicopter above Kill House court (`33.7 m`, `56.3°` elevation, arrived in `2.4 s`, `ATTACK HELICOPTER INBOUND`, no HUD boss bar).
  - `r14-heli-killhouse-close.png` — `17.4 m` close-up of the live Attack Helicopter showing chin gun, twin rocket pods, spinning main rotor, and tail boom against the night sky.
  - `r14-heli-spindown.png` & `r14-wreck-shootdown.png` — Shoot-down fireball and burning helicopter wreck settled cleanly in the Kill House yard (`30 m` clear of the player at impact, `+3,000 ATTACK HELICOPTER`, `ATTACK HELICOPTER DESTROYED`).
  - `r17-kh-jet-killhouse-eye.png` — Round 17 Warthog strike jet passing overhead from Kill House court eye (`54.3 m`, `29.1°` elevation).
  - `r17-office-jet-office-eye.png` — Round 17 Warthog strike jet clearing the Office roofline from the front plaza eye (`55.2 m`, `30.9°` elevation).
