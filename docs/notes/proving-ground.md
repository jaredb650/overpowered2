# The Sandbox (`proving_ground`)

**Map id / Contract id:** `proving_ground` (player-facing name: **"The Sandbox"**)
**Atmosphere:** Night Galactic Council proving ground (`PROVING_ATMOSPHERE = 'night'`, `PROVING_FOG_DENSITY = 0.0019`)
**Mode:** Open, unranked survival contract, on its own map only (`OWN_MAP_ONLY` in `contracts/select.ts`: `?contract=proving_ground&map=<other>` ignores the map, so the free shop, terminals and teleports never reach another map) (`SURVIVAL_MAPS`, solo-only for now, `SHOP_ANYTIME` and `SHOP_FREE`, enemy cap `72`, enemy vehicles on, waves idle until driven by Wave Control). Every control is on in-world terminals (phase 2, below); the cheat panel stays a developer tool.

---

## Coordinate Frame & Bounds

The approved layout drawing uses north-west ground origin `(0, 0)` with `+x` east (`0..1100 m`) and `+y` south (`0..1180 m`). World space centres the ground at drawing `(550, 590) → world (0, 0)`:

- `wx(dx) = dx - 550` (`x ∈ [-550, +550]`)
- `wz(dy) = dy - 590` (`z ∈ [-590, +590]`)
- **Playable airspace (`PROVING_BOUNDS`):** `[-800, -16, -840]` to `[+800, 320, +840]` (+250 m past the ground on every side, visual horizon skirt extending to ±960 m with outer mountain silhouettes).
- **NavGraph bounds (`PROVING_NAV_BOUNDS`):** `[-550, -14, -590]` to `[+550, 60, +590]` at **`PROVING_NAV_CELL = 2` m**.
- **LightVolume (`PROVING_LIGHT_BOUNDS`, `PROVING_LIGHT_CELL = 5.9`):** `1100 × 72 × 1180 m` → `187 × 13 × 200` cells (within `MAX_DIMS [200, 48, 200]`).
- **Ground cutouts (`PROVING_GROUND_HOLES`):** Exact base-ground cutouts for the Driving Course recessed ditch (`x 124..192, y 810..854`) and 42 m radial bowl (`centre (270, 842), R = 42`), filled seamlessly by matched visual + Rapier trimesh heightfields (`heightfield()`).

---

## File Map

| File | Responsibility |
| --- | --- |
| `src/world/map/proving/plan.ts` | Single source of truth for all coordinates, bounds, 8 zones, 10 terminals, 7 teleport pads, 8 survival gates, 8 driving enemy-vehicle spawns, 6 roads, 8 neon area signs, and per-area specs. |
| `src/world/map/proving/parts.ts` | Reusable proving-ground primitives: `heightfield`, `curvedVehicleRamp`, `earthBerm`, `terminalKiosk`, `teleportPad`, `survivalGate`, `floodlightMast`, `carHulk`, `slalomCone`, `hexGunPad`, `concretePad`, `curvedRoad`, `groundRing`, `perimeterFenceRun`. |
| `src/world/map/proving/north.ts` | Builders for **Bombing Range**, **Airfield**, **Helipad**, and **Observation Bunker**. |
| `src/world/map/proving/south.ts` | Builders for **Hub Plaza**, **Driving Course**, **Parkour**, **Mid Berm**, and **Shooting Range**. |
| `src/world/map/proving/index.ts` | Top-level stage list (`PROVING_STAGES`), `authorProvingGround()`, ground/horizon/roads/perimeter/signs placement, and `MapSpec` finalization (zones, spawns, gates, named views). |
| `src/world/kit/neonSign.ts` | Reusable map-agnostic neon sign & kiosk-plate helper packed into one shared `'neon'` canvas atlas draw call per map (`resetNeonAtlas`, `placeNeonSign`, `placeKioskPlate`, `buildNeonMaterial`). |
| `src/enemies/provingWaves.ts` | `ProvingGroundWaves` subclass of `Waves`: stays idle on `start()`, exposes `startWaves(rules)`, `stopWaves(clearAlive)`, `setRules(rules)`, and listens to `'proving:waves_control'`. |
| `src/world/map/proving.test.ts` | Automated map, contract, wave-hook, LightVolume, solid-ground raycast, runway clearance, backstop, heightfield, and 64/64 gate→area NavGraph connectivity test suite. |

---

## Eight Disjoint Areas

| Zone id | Drawing Rect `(x0..x1, y0..y1)` | Key Features & Exports |
| --- | --- | --- |
| `bombing_range` | `40..1060, 40..400` | Two target rings `(240,230)` & `(860,230)` radii `20/48/78 m`; flat empty `BOMBING_RANGE_SPEC.mockTownLot` (`414..696, 136..312`); curved convoy road `(50,380)→(550,350)→(1050,380)`; 4 empty air-defence pads (`SAM`, `FLAK`, `MORTAR`, `RADAR`); low earth blast berm along `y 404..416`. |
| `airfield` | `72..588, 434..608` | `500 × 44 m` E–W runway (`x 80..580, y 470..514`) with threshold bars & edge lights; taxiway (`140..156, 514..530`); apron (`90..342, 528..586`); open-north hangar (`98..196, 534..580`); 3 jet spots `(232,557)`, `(272,557)`, `(312,557)`; `AIRFIELD_SPEC.runway.takeoffSpawn` / `takeoffYaw`. |
| `helipad` | `622..820, 434..592` | 4 radius-22 m pads painted with `helipadMarks()` at `(668,496)`, `(774,496)`, `(668,560)`, `(774,560)` (`HELIPAD_SPEC.pads`). |
| `observation_bunker` | `852..1060, 434..522` | Walkable reinforced concrete bunker (`868..996, 446..480`) with wide north viewing slit overlooking the Bombing Range and south entry doors. |
| `hub` | `430..710, 615..810` | Central Galactic Council plaza; player spawn `(520,708)` facing north (`PROVING_PLAYER_SPAWN`); parked Nomad Quad bay `(544,708)` (`PROVING_QUAD_SPAWN`); 4-kiosk cantilevered canopy along `y = 750`. |
| `driving_course` | `30..400, 615..1167` | Rounded-rectangle oval (`52..332, 696..1152`, `R = 96 m`, `w = 18 m`); S/M/L north-facing curved launch ramps; eastbound gap jump + recessed smooth-exit ditch (`-3.8 m`); 42 m smooth radial bowl (`-7.5 m`); 5 bevelled car hulks; 3-row rolling hills; skidpad lot `(200,1046)`; 12-pair slalom cones; 5-bay open-west Motor Pool garage (`345..393, 630..724`); 8 exported `PROVING_ENEMY_VEHICLE_SPAWNS`. |
| `parkour` | `740..1075, 615..810` | Sized from `src/player/tuning.ts` (`MOVE`): Start gate `(778,714)`, 4-barrier Vault line `(838,714)`, 3-gate Slide tunnel `(898,714)`, Wall-Run gaps `(958,714)`, Climb tower `(1036,738)`, Bunny-Hop strip `(958,778)`, no-climb Jump-Jet tower `(898,778)`, Finish gate `(838,778)`. |
| `shooting_range` | `430..1075, 840..1170` | Mid Berm (`430..1075, 818..830`, road gap `x 470..500`); Range House (`440..496, 900..1152`) with exported `44 × 6.4 m` blank readout screen (`SHOOTING_RANGE_SPEC.screen`); 6 lanes (`y 900..1150`) with booths on 1/3/5 and raised hex gun pads on 2/4/6; `10..400 m` distance lines & boards; 75 m & 250 m target rails; 2 emplacement pads (`150 m` & `300 m`); 18 m solid backstop berm (`x 990..1065`). |

---

## Exported Hooks for Later Phases

All symbols re-exported from `src/world/map/proving/index.ts`:

- **10 Terminal Kiosks (wired in phase 2, see Terminals):** `PROVING_TERMINALS` / `PROVING_TERMINAL_LIST` (`gear_frame`, `air_support`, `wave_control`, `settings`, `range`, `motor_pool`, `hangar`, `helipad`, `bombing_range`, `parkour`) — each `{ id, index, title, area, color, at, yaw }`.
- **7 Teleport Pads (wired in phase 2):** `PROVING_TELEPORT_PADS` / `PROVING_TELEPORT_PAD_LIST` (`hub`, `shooting_range`, `motor_pool`, `airfield`, `helipad`, `observation_bunker`, `parkour`).
- **8 Survival Gates (Wave Spawns):** `PROVING_SURVIVAL_GATES` — exported as `spec.spawns` (`kind: 'ground'`) and `spec.gates` at N`(300,0)/(800,0)`, W`(0,250)/(0,900)`, E`(1100,250)/(1100,1000)`, S`(220,1180)/(760,1180)` (inset 6 m inside ground perimeter for nav safety).
- **Wave Control Runtime Hook:** `ProvingGroundWaves` (`src/enemies/provingWaves.ts`) — `ctx.waves` on `proving_ground` exposes `startWaves(rules?)`, `stopWaves(clearAlive?)`, `setRules(rules)`, and listens to `ctx.events.emit('proving:waves_control', ...)`.
- **8 Driving Course Enemy-Vehicle Spawns:** `PROVING_ENEMY_VEHICLE_SPAWNS`.
- **Range Readout Screen & Rails / Pads:** `SHOOTING_RANGE_SPEC.screen`, `.lanes`, `.distances`, `.targetRails`, `.emplacementPads`.
- **Bombing Range Lots & Defence Pads:** `BOMBING_RANGE_SPEC.mockTownLot`, `.convoyCurve`, `.airDefensePads`.
- **Aircraft Spots:** `AIRFIELD_SPEC.jetSpots`, `AIRFIELD_SPEC.runway.takeoffSpawn`, `HELIPAD_SPEC.pads`.

---

## Terminals (phase 2)

All in `src/proving/` (not `src/sandbox/`, which holds the `?sandbox=` test pages). Progression loads it with a dynamic import on
`proving_ground` only (`progression/index.ts`) and calls `update()` last in its frame, so no other mode carries or runs any of it.
Solo only. Nothing needs `?dev=1` or the cheat password.

| File | What |
| --- | --- |
| `registry.ts` | The page registry: `registerTerminalPage`, `pagesFor`, `hasOwnPages`, `PENDING_LINE` |
| `controller.ts` | `ProvingTerminals`: prompts, E, pads, the teleport fade, the switches held each frame; `window.__proving` |
| `menu.ts` | `TerminalMenu`, the DOM panel (`ui/css/terminal.css`), and `button` / `row` helpers for pages |
| `pages.ts` | The phase 2 pages (importing it registers them) |
| `sandbox.ts` | `SandboxActions`: everything the pages do, through the game's own paths |
| `teleport.ts` | `teleportTarget`, `padAt`, `PAD_RADIUS` 1.5 m, `ARRIVAL_OFFSET` 1.0 m, fade 0.12 s out + 0.15 s in |
| `spots.ts` | Vehicle spawn spots per bay, `pickSpot`, `TERMINAL_VEHICLE_CAP` 12 |

**Using one.** Within 2.6 m of a kiosk's centre (`KIOSK_REACH`) and looking at it (cosine 0.35, `KIOSK_FACING`) the prompt
`[E] Use terminal · <TITLE>` hangs over it in the kiosk's colour (`hud.follow`, as the supply pod's). E opens the menu. **The run does not
pause**: the menu emits `proving:modal`, the HUD lets the mouse go without pausing (`Hud.setTerminalModal`) and takes it back on close as
Resume does; while it is open a window capture listener keeps every key from the game's input and the full-screen panel swallows every
click and wheel turn. Esc or E closes it. It also closes on death, on any change of game state and on a new run.

**Nothing goes off when it opens.** Taking the keys reads as every button let go, so first (`ProvingTerminals.takeControls`): a call-in
being aimed or a seat key being held is cancelled with the call-in still held (`progression.cancelPendingCallIn`, callins/manager.ts
`cancelPending`); the gun stands down (`Weapons.standDown`): a cooked grenade gets its pin back and returns to the belt, a charge or a
Lance shot is dropped, and whatever else the game stops on death and pause stops (a reload in progress starts over). A call already
made (a jammed uplink's wait, a strike in flight) goes on. With cheats on, closing the lab panel (F1) while a terminal or a teleport is
up leaves the mouse with the terminal (`lab/index.ts`).

**Adding a page** (a later job):

```ts
import { registerTerminalPage } from '../proving/registry';   // or from '../proving'
import { button, row } from '../proving/menu';
registerTerminalPage<SandboxActions>({
  terminal: 'range',          // a ProvingTerminalId, or '*' for every kiosk
  id: 'targets',              // unique on that kiosk; registering the same id again replaces it
  title: 'Targets',           // the tab
  order: 0,                   // tabs low to high (Teleport is 100), then registration order
  render(host, api) {         // fills the emptied body; called on every tab change and api.refresh()
    host.append(row('Dummy at 100 m', 'Stands still', [button('Place', () => { /* ... */ api.note('Placed.', 'ok'); })]));
  },
});
```

`api`: `sandbox` (the `SandboxActions`), `terminal` (the kiosk id, null for a pad's list), `close(relock = true)`, `refresh()`,
`note(text, 'ok' | 'warn')`. Import the new file from `pages.ts` (or `controller.ts`) so it registers. All ten kiosks have their own pages.

**Pages built.**

- **Teleport** (every kiosk, last tab): the 7 pads by label, the kiosk's own area pad marked "You are here". Stepping onto a pad (within
  1.5 m of its centre, 1.6 m in height) opens the same list; it opens on the step onto the pad, not while standing on it. A teleport fades
  to black on `realDt` (0.27 s in all), puts the player 1.0 m off the target pad's centre toward its nearest kiosk, facing that way (away
  from the pad), velocity zeroed, feet on the deck by a ray. **The controls stay with the teleport until it is over:** the menu closes
  without handing the mouse back, every key and click is kept from the game through the fade (so nothing can be boarded on the way), and
  the mouse goes back only after the move. A pause at black lands the player at once and takes the black away (never over the pause
  screen); a quit, a run's end or a death drops the teleport and the black. The fade writes its opacity only when its step (1/50)
  changes, from strings made once; kiosk prompt anchors and texts and each pad's arrival are made once too. **In a seat (a vehicle, the Frame, a gun) it is refused** with
  `Transit refused: dismount first.`; nothing is dismounted.
- **#1 Shop:** "Open Procurement" closes the terminal and opens Procurement (`shop:open`) over the paused run, every row released
  (`SHOP_ANYTIME`) and free (`SHOP_FREE`, `docs/notes/contracts.md`). No supply pod drops in The Sandbox.
- **#2 Air Support:** every call-in in `CALLIN_ORDER` (airstrike, Warthog, door gunner, AA sentry, attack chopper, orbital lance, AC-130,
  Distraint Frame, Black Sun, nuke), one Grant each and Grant all, through `progression.grantCallIn`. Held ones show "Held".
- **#4 Settings:** invulnerability (turned off, it gives the flag back to Berserk or Second Heart if either holds it,
  `PerkRunner.grantsInvulnerability`) and infinite ammunition (bottomless magazines, grenades kept at 3 or more), held every frame after
  progression writes the modifiers, as the cheat panel's are; refill (health, armour to 200, reserves, grenades); clear all enemies
  (`killAll('lab')` twice, so a vehicle's crew that bails out goes too); clear vehicles and wrecks (every empty player vehicle,
  `VehicleSystem.reset()` for enemy vehicles and wrecks); clear bodies (the lab's `clearBodies`). The switches last for the page.
- **#6 Motor Pool, #7 Hangar, #8 Helipad:** every `DRIVE_VEHICLES` entry of the kiosk's kind (ground, hover and bikes; jets; rotorcraft),
  "Spawn and board" and "Spawn". Ground vehicles go to the garage's 5 bays (facing out west), then 3 spots on the oval's east straight;
  jets to the runway takeoff spot (`AIRFIELD_SPEC.runway.takeoffSpawn`, facing east), then 60 m and 120 m further along the runway, then
  the 3 apron spots; helicopters to the 4 pads. A spot with a vehicle within 7 / 20 / 13 m is skipped; with all taken, the first is stepped
  sideways. At most 12 terminal vehicles stand (`DriveableManager.spawnCapped`): the 13th removes the oldest one nobody is in.
- **#6 Motor Pool, Opposition:** an enemy technical, troop truck or tank at a random free `PROVING_ENEMY_VEHICLE_SPAWNS` spot (no
  vehicle, wreck or player vehicle within 10 m, `pickFreeSpot`), AI off (parked, empty) or on (crewed, drives to another spot); refused at
  the enemy director's limit of 8 live enemy vehicles (`MAX_LIVE`, `OPPOSITION_VEHICLE_CAP`) or with every spot taken; troopers, gunners, rocketeers or brutes, 4 at a time within 11 m of random spots, AI off /
  walking / on (the lab's `LabSpawner`, `groundAt` and `place`, loaded on first use); "Clear opposition".

**HUD.** The wave box (and its countdown) is hidden while `ProvingGroundWaves.active` is false (`Tally.showWaves`).

**Tests:** `src/proving/registry.test.ts`, `teleport.test.ts` (all 7 targets within 1.5 m, on the pad, facing off it), `spots.test.ts`
(bays, takeoff spot, spot picking, the cap of 12, free Opposition spots), `controller.test.ts` (opening settles the hands before the
keys go; a teleport keeps the keys until the move, clears on pause and quit, never moves a seated player; fade writes), `sandbox.test.ts`
(god mode keeps Berserk, the Opposition cap and spots, a cooked grenade put back), `contracts/shop/shop.test.ts` ("the free shop"),
`contracts/contracts.test.ts` (The Sandbox plays on its own map only).

### Shooting Range terminal (kiosk #5)

- **Readout.** The Range House wall and the monitors in booths 1, 3 and 5 show the last hit's damage, hit zone, armour result,
  weapon and distance from the player's eye to the impact point. They also show 1 s and 5 s DPS and the last kill's time from
  first hit and shots to kill. Sources without a shot count show hits to kill. Reset the readout on its own tab.
- **Targets.** Place unarmoured, armoured or heavy dummies in any of the six lanes at the marked 10–400 m distances, up to 24
  at once. Moving targets ride carriages on the 75 m and 250 m rails at 2.5 or 6 m/s and reverse inside the selected lane.
  Each rail holds up to three carriages.
- **Squads.** Place four to eight troopers, gunners, rocketeers or brutes at a marked distance in line, wedge or column.
  They can stand still, pace across the lane or fight. The range holds up to 16 squad soldiers.
- **Emplacements.** Mount a machine gun, mortar, AA gun or grenade launcher on the hex pads in lanes 2, 4 and 6. Press E to man
  or leave a gun. The red pads at 150 m and 300 m each take a mortar pit or flak tower with a Live / Holding fire switch.
  The mortar reaches the booths from either pad. The flak tower engages airborne targets.
- **Clear range.** Withdraws the terminal's targets, including living targets knocked off their carriages, plus squads, carriages,
  guns, forts and fortification rounds in flight. It also sweeps bodies, limbs, blood and debris across the site. The range clears
  its placed enemies without scoring kills.

The 22 tests in `src/proving/range/` cover lane and pad positions, formations, rail motion, placement caps, hit labels, rolling DPS,
time and shots to kill, and cleanup of living targets knocked off a carriage.

In Proof A, the SMG's first hit on a 100 m dummy dealt 7.5 limb damage. The readout showed 101.2 m for a measured 101.208 m
eye-to-impact distance. The kill took 7 shots and 1.92 s from the first hit. The booth monitor and wall were checked from lanes 1
and 3. The run logged zero browser errors.

Before the Wave Control integration, Proof C measured 239 frames each from booth 3 at 1440×900 and DPR 2, with the same view
before and after placing 24 dummies, 6 rail targets, an 8-man squad at 300 m, 3 guns and 2 forts. Mean frame time stayed at
16.67 ms, P95 went from 16.7 to 16.8 ms, and mean CPU time went from 4.06 to 5.22 ms. Draw calls went from 128 to 221 and
triangles from 105,009 to 273,933.
All six sleds matched their 2.5 or 6 m/s setting, and all riders stayed aligned over 658 samples per sled. The squad with AI off
stayed in formation for 32.9 s. The lane 2 gun registered hits on the readout. The mortar pit and flak tower fired twice each
while live and zero times while holding fire. Clear range removed all 36 surviving targets and soldiers, including the rider
knocked off its sled, and left zero sleds, guns or forts. The run logged zero browser errors.

---

## Wave Control (#3, phase 3)

Kiosk `wave_control` at the hub. Waves never start on their own on The Sandbox: this terminal starts, shapes and stops them.

| File | What |
| --- | --- |
| `src/proving/waves/rules.ts` | The rules (`WaveControlRules`): preset, start wave, cap, families, break, gates; each preset's wave lists; `gateChoices`. No three.js |
| `src/proving/waves/page.ts` | The two pages (Waves, Custom), registered from `pages.ts`; `waves.css` |
| `src/enemies/provingWaves.ts` | `ProvingGroundWaves`: plays the rules through the base `Waves` loop; `ProvingGroundWaves.current` for the page |
| `src/enemies/waves.ts` | Five protected hooks with the old behaviour as default: `composeFor`, `bossesOn`, `spawnSquad`, `holdsClear`, `announcesDebuts` |

**Presets** (one Start button each, from the page's start wave):

- **Crucible rules:** the Crucible's own list (`enemies/rules.ts` `ROSTER`, the 7 Tallow zombies included), Juggernauts and Titans on
  the standard cadence. Same squads as the Crucible on the same random numbers.
- **Endless Humans:** `composeOutpostWave` (contract `outpost`'s squads), waves 1 to 10; it stops after wave 10 (`HUMANS_LAST_WAVE`),
  as the contract does. Cap 20, break 10 s. **The Sandbox runs the swarm AI** (`ai: 'swarm'`, no `Outpost`), so these soldiers fight
  as the Crucible's troopers do, not with Endless Humans' squad, cover and Commander AI.
- **Vehicle Assault:** per wave, technicals (`1 + floor(w/2)`), troop trucks (`1 + floor((w-1)/3)`, at most 3) and from wave 3 tanks
  (`1 + floor((w-3)/3)`, at most 3), 8 at most (`MAX_LIVE`); one leaves a gate every 3.5 s for a point 35 m short of where the player
  stood. A technical carries trooper, gunner, trooper; a truck six. Soldiers on foot behind them: half Endless Humans' strength for
  the wave. The wave clears only when every one of its vehicles is gone.
- **Boss Rush:** only the Crucible's bosses (`CRUCIBLE_BOSSES`): odd waves bring Juggernauts (`1 + floor((w-1)/4)`, at most 4), even
  waves the Titan, alone. **Never the Sump's** (`BROKEN_BOSSES`: damaged_titan, misprint, remainder); no family holds them, and
  `rules.test.ts` checks every preset over 60 waves.

**Custom** (page 2): wave list, start wave (1 to 50; Endless Humans 1 to 10), enemy cap (8 to 72, step 4; the map's hard cap is 72),
break (0 to 60 s, after boss waves too), gates (all 8, or the 4 farthest from the player in a straight line), and five families on
or off: zombies, soldiers, drones, Tallow zombies, bosses (bosses only on the Crucible list; at least one other family stays on). While
waves run, the cap, break, families and gates change the waves in play (`setRules`); the list and the start wave wait for Start.

**Status and buttons:** wave, enemies alive (on foot plus the waves' vehicles), still to come, next wave in; kept current by a
`requestAnimationFrame` loop that writes only on change and ends when the page is redrawn or closed. Start, Stop (enemies stay),
Clear & stop (`killAll('lab')`, again if a crew bailed out).

**Gates:** the map lists each of the 8 survival gates twice (a `ground` spawn and a `gate`); Wave Control keeps one per place, the
`gate` (walk-out entrance). A squad picks a random allowed gate not used in the last 4 s; drones use the air spawns. From the hub the
gates are 520 to 750 m away: a husk pack took **about 156 s** to come within 35 m of the player (measured, wave 1).

**The break:** Procurement stretches every break to 25 s (`SUPPLY_BREAK`); on The Sandbox Wave Control's own break wins (clamped
each frame of a break after the first wave).

**Tallow models:** `EnemyManager.init` starts `preloadTallow()` in the background at run start on `proving_ground` (boot does not
wait); the Wave Control pages and every Start ask again (the character library loads each model once). Measured: all loaded when the
run is playing; worst frame within 1 s of the first Tallow spawn 16.8 ms.

**Tests:** `src/proving/waves/rules.test.ts` (presets map to the right lists, cap, families, break, gates, no Sump boss),
`src/proving/waves/provingWaves.test.ts` (start, stop, clear & stop, next wave after the break, cap at 72, far gates, Endless Humans
ends at 10, vehicles hold the clear, Boss Rush, live rule changes, the shop's stretch, doubled gates).

---

## Bombing Range terminal (kiosk #9)

Mounted at the Observation Bunker (`bombing_range`). Imported from `src/proving/pages.ts`; the runtime (`BombingRange`, exposed on
`window.__bombing` for proofs) is created lazily on first draw and chained onto `sandbox.hold()` so nothing allocates or ticks until the
player uses the terminal.

| File | Responsibility |
| --- | --- |
| `src/proving/bombing/town.ts` | Deterministic Mock Town plan (`planTown`, `TOWN_SEED = 7`), building specs (`clusterFor`) with cold night render/timber tints, garrison perches (`GARRISON_CAP = 32`), and bullseye/street target vehicle spots (`ringVehicles`). |
| `src/proving/bombing/convoy.ts` | Arc-length parameterized quadratic Bezier road (`Road`) for `BOMBING_RANGE_SPEC.convoyCurve` and column planner (`planConvoy`, `CONVOY_MIN = 3`, `CONVOY_MAX = 8`, `CONVOY_SPACING = 18 m`, `CONVOY_SPEED = 7 m/s`). |
| `src/proving/bombing/tally.ts` | Damage assessment counters (`Tally`: buildings, soldiers, vehicles, defences) and status-bar summary. |
| `src/proving/bombing/range.ts` | `BombingRange` runtime: build/rebuild/remove Mock Town, garrison placement & floor-loss drop, parked target vehicles & convoy, `BaseDefenseSystem` pads, per-frame update and full reset on `run:start`. |
| `src/proving/bombing/page.ts` | Registers four tabs on kiosk #9: **Mock Town**, **Targets**, **Air Defence**, and **Tally**. |
| `src/world/destruction.ts` | Additive `DestructionManager.removeCluster(cluster)`: frees one cluster's meshes, colliders, tagged geometries, and rubble mounds at runtime without affecting any other map. |

- **Mock Town:** **96 destructible buildings** arranged across 3 east–west streets and 4 north–south cross streets inside
  `BOMBING_RANGE_SPEC.mockTownLot` (`282 × 176 m`, 4 m margin, 2 m min gap; west shanty, central town, east industrial; cold slate/timber
  house tints matching the blue night palette). Added via `DestructionManager.addCluster` and torn down cleanly via `removeCluster` under
  the existing destruction budgets (`MAX_DYNAMIC_BODIES = 96`, `MAX_RUBBLE_MOUNDS = 24`). Supports Build, Rebuild (restores intact town,
  sweeps bodies/debris, re-posts active garrison), and Remove.
- **Garrison:** Up to **32 soldiers** (`GARRISON_CAP = 32`, within the map's 72-enemy cap) placed on roofs, watchtower decks, upper
  floors, doorways and streets in **AI off** (standing) or **AI on** (fighting) mode. Every 0.1 s `lookAtTown()` checks each soldier's
  supporting structural node; if it breaks, the soldier is released to fall.
- **Parked Targets & Convoy:** **11 parked target vehicles** (3 on each bullseye ring, 5 on Mock Town streets; empty `humvee`, `truck`,
  `tank`) plus a **3–8 vehicle convoy** (capped together at `BOMBING_VEHICLE_CAP = 20`) on `BOMBING_RANGE_SPEC.convoyCurve` (`1,001 m`).
  A parked convoy stands nose-to-tail mid-road; a moving convoy rolls west-to-east end-to-end at `7 m/s` (tank pace so the column holds
  formation) and stops in column at the east end. All vehicles carry `bombing:<n>` tags so live units and wrecks clear independently.
- **Air Defence:** Four corner pads (`sam` SAM battery 650 m, `flak` Flak tower 620 m, `mortar` Mortar pit 240 m, `radar` Radar dome
  1,000 m) managed by a dedicated `BaseDefenseSystem` instance. **All live** engages player aircraft (and the mortar shells nearby ground
  targets); **Hold fire** keeps `fireCooldown >= 1`, zeroes `lockProgress`, and updates with `HOLD` (`playerAirborne: false`, empty ground
  targets) so sites stand as inert targets. Supports per-pad Rebuild, Full reset (all 4 up, holding fire), and Remove all.
- **Damage Tally:** Counts collapsed town buildings, killed garrison soldiers, destroyed range vehicles (`health <= 0`), and downed air
  defences since the last reset. Rebuilding, removing, or clearing via Settings (`source === 'lab'`) is never counted.
- **Unit tests (30 new):** `src/proving/bombing/town.test.ts` (8), `convoy.test.ts` (7), `tally.test.ts` (2), `range.test.ts` (10, real
  Rapier physics), and `src/world/destructionRemove.test.ts` (3).

### Bombing Range Measured Numbers

- **Frame perf** (150 m aerial over Mock Town, 5 s average): empty lot **16.67 ms** avg (`4.08 ms` CPU, `75` draw calls, `46,067` tris);
  Mock Town (96 buildings + 32 garrison) **16.67 ms** avg (`5.33 ms` CPU, `134` draw calls, `266,301` tris); triple airstrike impact
  **17.01 ms** avg (`50.0 ms` max, `7.78 ms` CPU, `339` draw calls, `488,724` tris).
- **Airstrike & stability:** Triple airstrike tallied **11 buildings** and **5 soldiers** on pass 1 (**22 buildings / 11 soldiers**
  cumulative after rebuild + pass 2). Self-collapse soak: **0** collapsed buildings across town-only, with-targets, and with-garrison.
- **Rebuild ×2 & remove leak check:** Exact return on `colliders` (`2,391 → 2,391 → 2,391`; empty `276 → 276`), `bodies` (`1 → 1 → 1`),
  `clusters` (`96 → 96`; `0` removed), `dynamic` (`0`), `rubble` (`0`), and `meshes` (`932 → 941 → 944`; empty `804 → 814`, within 2%).
- **Moving convoy:** 6-vehicle convoy drove the full `1,001 m` curve from `s = 20..110 m` to `s = 890..980 m` (~130 s), tracking within
  `≤ 0.2 m` lateral offset and halting cleanly in column.
- **Air defences vs player Kestrel helicopter (`y = 88 m`):** Hold fire (12 s) → **0** shots, **0** SAMs, **0** RWR, **0** hits; Live
  (20 s) → SAM **3** missiles, Flak **7** bursts, **672** RWR frames, **3** hits (**285** damage); returned to Hold fire (12 s) → **0**
  additional shots, lock reset to `0`, **0** additional hits.

---

## Parkour timer (kiosk #10)

Open the **Timer** tab at the Parkour kiosk to see the current status, last completed run, personal best, run count and all seven
section times. **Teleport to Start Gate** lands 6 m west of the arch facing east. **Backspace** takes the same route when on foot in
the Parkour area or during a run with the mouse locked. Binding Backspace to another action gives that action the key. The kiosk's
**Restart at Start Gate** and **Abort Run** actions are available during an attempt.

Crossing the start arch starts or restarts the timer at `00:00.000`. It uses the player clock and checks the path of the feet between
frames. Complete Vault, Slide, Wall-Run, Climb Tower, Bunny-Hop, Jump-Jet and Finish in order. A missed checkpoint requires a return
to that checkpoint. The tower splits are at the **14 m** crown and the **24 m** Jump-Jet deck. Fit the Jump Jet implant in Procurement.
Boarding a vehicle, teleporting or dying cancels an active run.

The HUD shows the next section and the last cleared section's delta against its previous best. A finish freezes the clock and shows
the result. `op2.proving.parkour.v1` saves the fastest run, each fastest section and completed run count. **Reset Personal Best** clears
those records and keeps the last run visible for the current session.

The browser proof at 1440 × 900, DPR 2, recorded all seven sections in **14.999 s** of player time. In course order, the splits were
**2.133, 1.467, 2.316, 2.100, 3.283, 2.034 and 1.666 s**. It verified the saved record, the HUD disappearing at the hub and Quad boarding
canceling a second attempt. The proof used normal movement through the start arch and scripted waypoint movement through the sections.

---

## Polish & Scenario Presets (phase 4)

| File | Responsibility |
| --- | --- |
| `src/proving/scenarios.ts` | Registers the **Scenarios** tab on Hub kiosk #4 (`settings`, order `1`): `runCasStrikeDrill`, `runArmorBrawl`, `runCrucibleStressTest`, `runRangeQualification`, `runFullSandboxReset`. |
| `src/proving/padVfx.ts` | `TeleportPadVfx`: 2 shared `InstancedMesh` layers (hover ring + additive energy curtain, 2 draw calls total across all 7 pads) pulsing at `0.8 Hz` and brightening smoothly within `8 m`. |
| `src/audio/synth/recipes/rewards.ts` | Four 100% procedural Sandbox cues (`proving_teleport`, `proving_terminal_open`, `proving_range_clear`, `proving_air_raid`) registered in `src/audio/catalog.ts` (`RENDER_TIERS[0]`). |
| `src/world/objects.ts` | Explosive-barrel vehicle ramming (`tryVehicleRam` at speed `>= 4.5 m/s`) and `resetProps()` (restores Driving Course barrels, barricades, and shack without disturbing runtime `DestructionManager` clusters such as Mock Town). |
| `src/weapons/viewmodels/offhand.ts` | `Offhand.cancelGrenade()` called via `Rig.cancelGrenade()` from `Weapons.standDown()` so opening a terminal while cooking a grenade puts it back cleanly without playing a phantom throw animation. |

- **Hub Scenario Presets (`settings` → `Scenarios`, order `1`):** Each preset initializes its remote range cleanly without requiring prior visits to kiosks #3, #5, or #9, and clears prior hostiles silently via `SandboxActions.withdrawEnemies()` so resetting never awards phantom combos, Blood Thirst, killstreaks, or radio chatter:
  - **CAS Strike Drill:** Builds Mock Town + fighting garrison (`94` buildings, `32` soldiers), arms all 4 Bombing Range air-defence pads **Live / Weapons Free** (playing `proving_air_raid`), spawns a 6-vehicle parked convoy on the bombing road, and stages a **Warthog** (`warthog`) on the runway (`Launch & fly` or `Launch`, refusing boarding if already seated).
  - **Armor Brawl:** Silently withdraws prior opposition, spawns 6 hostile battle tanks (`tank`, AI on) across `PROVING_ENEMY_VEHICLE_SPAWNS`, and stages an **Aegis** (`aegis`) tank at the Motor Pool (`Launch & drive` or `Launch`).
  - **Crucible Stress Test:** Starts `ProvingGroundWaves` on **Crucible rules** from **Wave 10** across **all 8 gates** (Crucible bosses only — never Sump bosses).
  - **Range Qualification:** Clears prior Shooting Range targets, zeroes the readout, and places 4 tiered dummies (25 m & 50 m unarmoured, 100 m armoured, 200 m heavy) plus a 75 m moving rail target (`2.5 m/s`) in lane 5 (`Stage & transit` or `Stage course`).
  - **Full Sandbox Reset:** Stops waves (`clearAlive: false`), resets Bombing Range and Shooting Range if initialized (without initializing untouched ones), cancels active Parkour attempts while preserving PB, silently withdraws all living enemies/vehicles, clears wrecks & bodies, and restores Driving Course props.
- **Destructible Driving Course Props (`src/world/map/proving/south.ts`):** 16 destructible objects (10 explosive fuel barrels, 5 wooden barricades/stalls, 1 timber test shack) along Crush Row east flank and Skidpad north rim — ram-able, shootable, and restorable via **Settings → Reset driving props** or **Full Sandbox Reset**.
- **Aerial Night Readability Polish:** Static merged `Kit` emissive zone corner L-brackets on all 8 `PROVING_ZONES`, runway threshold/centerline/approach bars, helipad rings & H bars, bombing bullseye rings & Mock Town corner brackets, driving bowl/skidpad/oval/ramp-lip markers, hub spawn ring, and shooting range distance ticks (`+998` triangles, `+0` colliders, `+0` lights, `0` extra static meshes; `132,278` total triangles).
- **Settings Teardown Hygiene:** `SandboxActions.dispose()` clears `god` (respecting `progression.effectInvulnerable`) and `infiniteAmmo` (`bottomlessMag`) on `ProvingTerminals.dispose()` and `Progression.dispose()`; `SandboxActions.hold()` guards on `world.def.id === 'proving_ground'`.
- **Phase 4 Measured Browser Proof (`1440×900`, `dpr 2`):**
  - Aerial 210 m vantage (`/?sandbox=map&map=proving_ground`): `186` draw calls, `142,471` tris, `16.7 ms` median frame time (`0` errors).
  - Hub teleport pad proximity (`< 8 m`): `134` draw calls, `139,829` tris, `16.8 ms` median frame time.
  - CAS Strike Drill active (94 buildings, 32 garrison, 6 parked convoy, 4 live AD pads, Warthog): `221` draw calls, `318,403` tris, `16.5 ms` median frame time.
  - Driving Course destructible props (Skidpad north rim): `199` draw calls, `185,330` tris, `16.6 ms` median frame time (`4.2 ms` CPU).
  - All 5 scenarios + `Launch & fly` boarding + `Full Sandbox Reset` (`0` residual vehicles, `0` phantom call-ins) + `motor_pool` teleport transit verified live; audio `running clock 1.00 under 0% | thinned 0 refused 0`.

---

## Measured Performance & Memory

### Frame Cost & GPU Budget (`1440×900`, `dpr 2`, 60 frames at spawn)

| Metric | `proving_ground` ("The Sandbox") | `endless_war` (baseline) | Delta |
| --- | ---: | ---: | ---: |
| Avg frame time | **16.59 ms** | 16.65 ms | −0.06 ms |
| Median / P95 frame time | **16.6 / 19.9 ms** | 16.6 / 22.1 ms | −2.2 ms P95 |
| Draw calls | **139** | 586 | **4.2× fewer** |
| Triangles | **146,699** | 552,430 | **3.8× fewer** |
| Active geometries / textures | **250 / 86** | 475 / 222 | −47% / −61% |
| Geometry GPU memory | **45.16 MB** | 47.35 MB | −2.19 MB |
| Texture GPU memory | **26.12 MB** | 21.80 MB | +4.32 MB |
| **Total GPU memory** | **71.28 MB** | **69.15 MB** | **+2.13 MB** |

*(Halving the neon atlas cell resolution from `1024×320` to `512×160` cut texture VRAM by 44.9 MB — from 71.01 MB down to 26.12 MB — with signs remaining crisp from 165–172 m at night.)*

### NavGraph 1 m vs 2 m Benchmark (`1100 × 1180 m` = 1.3M m²)

Measured directly with `NavGraph.memoryBytes()` in `src/world/nav.ts`:

| Cell Size | Nodes | Heap Memory | Build Time | Gate→Area Connectivity |
| --- | ---: | ---: | ---: | --- |
| `cell = 1` m | 1,279,996 | **293.41 MB** | 4,313 ms | — |
| `cell = 2` m *(shipped)* | **321,584** | **73.54 MB** | **1,208–1,382 ms** | **64 / 64 (100%)** |
| **Savings** | **4.0× fewer** | **−219.9 MB (4.0× less)** | **3.1× faster** | No regression |

`NavGraph` was also switched from per-node JS link arrays (`Link[]`) to flat `Int32Array` + `Uint8Array` + `Float32Array` edge buffers so large-map nav graphs stay compact and GC-friendly.
