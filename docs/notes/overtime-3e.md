# Overtime Stage 3E — Weapons Team

Spec: `docs/proposals/endless-humans-overtime.md` (§3A #3, §5), contract sheet `TROOPS.weaponsTeam` in `src/enemies/outpost/overtime/plan.ts`.

## Files

- `src/enemies/outpost/overtime/troops/weaponsTeam.ts` — Troop registration (`registerTroop({ id: 'weaponsTeam', ways: ['gate', 'rope'], enlist })`), procedural visual kits (`buildWeaponsTeamVisuals`, `dressWeaponsTeamMember`), pure physics-backed lane selection (`measureLaneLength`, `isDeploymentSpotClear`, `selectDeploymentSpot`), and `WeaponsTeamSystem` (2-man pairing, `4.0 s` vulnerable setup timer with unpacking ground prop, max 3 guns on map eviction, loader promotion on gunner loss, intact player-usable gun on crew wipe, `gunUp` & `playerHasGun` Overtime facts, banter + `comms:cut`).
- `src/vehicles/emplacement.ts` — Added optional `pitchMax?: number` on `EmplacementSpec` (used in `seatPlan`, `man`, and `steer`) for elevated anti-air aim, `Emplacement.dispose()` for clean scene/collider cleanup, and `Emplacements.remove(e)` for enforcing the map gun cap.
- `src/enemies/vehicles/data.ts` — Added `emplacement: 0.048, ally_emplacement: 0.048` to `SKIN_BULLETS` so steady fire from a Mount I heavy gun severs an attack helicopter's `200 HP` tail section in `7.50 s` (inside `[6, 10] s`) without damaging tank or helicopter main armor.
- `src/enemies/outpost/index.ts` — Instantiates `WeaponsTeamSystem`, ticks it per frame, forwards `onDetach` and `onHit` (for `comms:cut`), and clears it on reset.
- `src/lab/panel.ts`, `src/lab/index.ts`, `src/lab/spawn.ts`, `src/lab/tips.ts` — Adds the **Weapons Team** spawn button and tooltip to the Test Range / Dev Lab panel (`spawner.weaponsTeam`).
- `src/enemies/outpost/overtime/troops/weaponsTeam.test.ts` — Unit & behavior tests (9 tests covering setup timing & interruption, `>= 25 m` lane selection on both Kill House and Office, max 3 guns cap, loader promotion + player `E` takeover + `gunUp`/`playerHasGun` facts, real Rapier front shield blocking vs flank vulnerability, 6–10 s chopper tail DPS, rounds 1–10 untouched & pool reuse, and staged dialogue JSON validation).
- `tools/voice/ot-3e-weapons-team-lines.json` — Stage 3W Net Writer staging file (39 lines across all 3 layers; `chatter/lines.json` left untouched).

## Mechanics (`TROOPS.weaponsTeam`)

- **Seating & arrival:** Registered under `id: 'weaponsTeam'` with `ways: ['gate', 'rope']` (never parachutes). Overtime's troop ledger (`troops.ts`) seats Weapons Teams from round 15+ (never rounds 1–10), 2 men per unit, 1 team/gun per round.
- **Lane selection (`laneMin: 25`):** `selectDeploymentSpot` evaluates map geometry via live `CG.WORLD` physics raycasts to pick a solid floor spot with at least `25 m` unobstructed downrange lane, full rear/lateral/headroom clearance for tripod + gunner `standAt`, and spacing (`>= 4.5 m`) from existing emplaced guns. Verified against both real Kill House and real Office maps.
- **Vulnerable setup (`setupSeconds: 4`):** Both crew members march together at carried-load pace (`0.72×`), drop an unpacking tripod & open `.50` crate prop on arrival, and must hold unbroken for `4.0 s`. If either crewman is killed, flees, surrenders, or is displaced before `4.0 s`, setup aborts cleanly without placing a gun.
- **Map cap (`gunsOnMap: 3`):** At most 3 intact Weapons Team guns may exist on the map simultaneously. When a 4th team finishes setup, the oldest unmanned gun is disposed via `emplacements.remove(...)`; if all 3 are actively manned, the 4th deployment is deferred/capped cleanly.
- **Crew rules, shield, & player takeover:** Deployed guns reuse `src/vehicles/emplacement.ts` with its physical front ballistic shield (blocking frontal torso fire while leaving sides and rear flankable). If the Gunner dies, the Loader promotes onto the gun; when both crew members die or break, the gun remains intact so the player can man it with `E`.
- **Anti-helicopter DPS (`tailOffMin: 6`, `tailOffMax: 10`):** With `pitchMax: 0.95 rad` and `SKIN_BULLETS.emplacement = 0.048`, continuous fire from the player-manned Mount I gun (`12.5 rps × 44.4 dmg × 0.048 ≈ 26.67 DPS` vs `200 HP` tail, zero overheat within 10 s) severs the attack helicopter's tail in **`7.50 s`**.
- **Facts:** Sets `gunUp` while an enemy-manned Weapons Team gun is active, and `playerHasGun` while the player mans a captured Weapons Team gun (clearing `gunUp` when no enemy gun remains manned).

## Visual Kit

- **Gunner:** Carries a ~`1.72 m` heavy `.50` barrel, perforated cooling jacket, conical flash hider, boxed steel receiver with brass feed tray, and twin rear spade grips horizontally across padded khaki shoulder yokes, paired with a cross-chest brass `.50` bandolier, olive crew helmet band, and heavy steel ear-defenders.
- **Loader / Assistant:** Carries a `1.16 m` folded M3 steel tripod towering ~`0.48 m` above his shoulders (with cast pintle cradle head and splayed feet), the folded olive ballistic shield plate strapped flat to his back frame, and dual bulky olive `.50` steel ammo crates hanging cleanly from his hands by their top carrying handles beside his thighs.
- **Deployed state:** Carried props hide upon deployment while persistent harness, yoke pad, brass spare belt, and ear-defender helmet band remain visible as the crew mans the real `Emplacement` tripod gun behind its front ballistic shield.

## Dialogue Staging (`tools/voice/ot-3e-weapons-team-lines.json`)

39 lines ready for Stage 3W Net Writer merge (all `<= 110` chars, matching `tools/voice/overtime-rows.json` schema):
- **16 crew banter lines** (old-married-couple setup/levelling/deployed exchanges: `"Left leg. Your other left."`, `"It was level when I put it down."`, etc.).
- **10 squad lines about them** (`"Gun's up! Stay out of its lane!"`, `"He's got our gun. Why has he got our gun?"`, etc.).
- **10 exchange lines** (5 multi-turn exchanges with General Whitcombe and the platoon leader).
- **3 cut-off lines** (`comms:cut` mid-line interruptions when shot during setup or firing).

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx vitest run src/enemies/outpost/overtime/ src/vehicles/emplacement.test.ts src/enemies/vehicles/vehicles.test.ts src/lab/` — 14/14 test files, 174/174 tests passed (including `weaponsTeam.test.ts` 9/9).
- Visual contact sheet captured on port `5315` in `tools/out/review/ot-3e/` (untracked) and inspected: Test Range turnaround (front, 3/4, side, back), dpr 2 close-ups of Gunner & Loader gear, side-by-side scale beside plain trooper, deployed tripod gun with crew behind front shield, and Kill House 9 m & 25 m open-sky corridor shots (0 console errors).
