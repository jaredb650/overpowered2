# The Sandbox (`proving_ground`) — Multi-Phase Plan

**Status:** Phases 1–4 complete (world, navigation, signs, all 10 terminals, Wave Control, Shooting Range, Bombing Range, Parkour, Hub Scenario Presets, teleport pad VFX, procedural audio cues, destructible Driving Course props, aerial night readability, and Phase 2 bugfixes/hygiene). Co-op remains deferred.

## Vision

**The Sandbox** (internal id `proving_ground`, player-facing title `"The Sandbox"`) is an open, unranked 1100 × 1180 m Galactic Council proving ground designed for testing every weapon, implant, Distraint Frame loadout, ground vehicle, rotorcraft, fixed-wing jet, air-support call-in, parkour mechanic, and Crucible wave composition in one continuous night-lit facility.

- **Open & unranked:** Available to every player on the main menu Survival list (`SURVIVAL_MAPS`) with no cheat password. High scores and progression unlocks are suppressed (`src/progression/score.ts`).
- **No auto-starting waves:** Runs start quiet so players can test freely until they opt into waves via the Hub Wave Control terminal.
- **Single source of truth for layout coordinates:** Every terminal kiosk, teleport pad, survival gate, vehicle spawn, air-defence pad, jet spot, helipad, Mock Town lot, and shooting-range lane/screen is exported from [`src/world/map/proving/plan.ts`](../../src/world/map/proving/plan.ts).

---

## Phase 1 — World & Core Wiring *(Complete)*

Delivered on branch `sandbox-map`:

1. **Map & Architecture (`src/world/map/proving/`):**
   - 1100 × 1180 m playable ground (`x ∈ [-550, +550]`, `z ∈ [-590, +590]`) + 250 m airspace skirt on every side (`PROVING_BOUNDS`) with distant horizon mountain silhouettes.
   - 8 strictly disjoint zones (`PROVING_ZONES`): **Bombing Range**, **Airfield**, **Helipad**, **Observation Bunker**, **Hub**, **Driving Course**, **Parkour**, and **Shooting Range**, linked by 6 paved roads (`PROVING_ROADS`) and ringed by a perimeter security fence with 8 open survival gates (`PROVING_SURVIVAL_GATES`).
   - Recessed smooth-exit ditch and 42 m radial driving bowl cut cleanly from the base ground (`PROVING_GROUND_HOLES`) and filled with matched visual + Rapier trimesh heightfields (`heightfield()`).
   - Curved S/M/L launch ramps, gap jump ramps, 5 bevelled car hulks, 3-row rolling hills, skidpad, slalom cones, and 5-bay Motor Pool Garage.
   - Parkour course sized directly from `src/player/tuning.ts` (`MOVE` vault, slide, wall-run, mantle, bunny-hop, and no-climb Jump-Jet tower).
   - Shooting Range house with exported blank wall readout screen (`SHOOTING_RANGE_SPEC.screen`), 6 lanes (booths on 1/3/5, raised hex gun pads on 2/4/6), 10–400 m distance lines & boards, 75 m / 250 m target rails, 2 emplacement pads, and an 18 m solid backstop berm.
   - 10 unwired bevelled terminal kiosks (`PROVING_TERMINALS`) with lit neon plates and 7 unwired octagonal teleport pads (`PROVING_TELEPORT_PADS`).
2. **Reusable Neon Sign Helper (`src/world/kit/neonSign.ts`):**
   - Dynamic canvas-atlas neon sign system supporting arbitrary headlines, optional small-print taglines, any area colour, and gantry/pylon/wall mounts — batched into a single `'neon'` draw call per map and readable at ≥150 m at night.
3. **Large-Map Navigation (`src/world/nav.ts`):**
   - Configurable `cell` size (`PROVING_NAV_CELL = 2`) and compact typed-array link buffers cut proving-ground nav memory by **4.0×** (from 293 MB at 1 m to 73.5 MB at 2 m) and build time by **3.1×**, keeping 64/64 survival-gate → area routes connected.
4. **Gameplay Hooks:**
   - Contract `proving_ground` registered in `src/contracts/data.ts`, listed in `SURVIVAL_MAPS`, gated off in `src/ui/screens/coop.ts` (disabled with `"Solo only for now"`).
   - `SHOP_ANYTIME` enabled; enemy cap set to `72` (`EnemyManager.ts`); enemy vehicle system enabled (`src/enemies/vehicles/index.ts`).
   - Idle wave controller (`src/enemies/provingWaves.ts`, `ProvingGroundWaves`) holds wave spawning until Phase 3 calls `startWaves(rules)` / `stopWaves()` / `setRules(rules)` or emits `'proving:waves_control'`.
   - Parked Nomad Quad (`quad`) spawns beside the Hub player spawn every run start (`src/vehicles/drive/manager.ts`).

---

## Phase 2 — Interactive Terminal Framework, Teleports & Hub Controls

Goal: bring the physical kiosks and teleport pads placed in Phase 1 to life with a shared interaction framework and core Hub controls.

1. **Shared Terminal Interaction & UI Shell (`src/sandbox/terminals/` or `src/world/proving/terminals/`):**
   - Proximity ray/radius check against `PROVING_TERMINAL_LIST` showing the standard `[E] USE <TITLE>` prompt.
   - Modal controller patterned after `BadlandsTerminalController` (`src/enemies/badlands/terminalUi.ts`): releases pointer lock, pauses solo simulation cleanly (`proving:modal`), closes on `Esc` / button, and restores lock.
2. **Teleport Network (7 Pads — `PROVING_TELEPORT_PAD_LIST`):**
   - Standing on or interacting (`E`) with any of the 7 pads (`hub`, `shooting_range`, `motor_pool`, `airfield`, `helipad`, `observation_bunker`, `parkour`) opens a compact quick-travel destination selector and teleports the player (and optionally their active ground vehicle when parked on pad) to the chosen pad's `at` position.
   - Add subtle idle pad pulse/hover VFX and audio cue on transit.
3. **Hub Kiosk #1 — `GEAR & FRAME` (`PROVING_TERMINALS.gear_frame`):**
   - Opens free sandbox procurement / loadout switching: unlock every weapon, attachment, ammo type, and implant at 0 credits while on `proving_ground` (extending `SHOP_ANYTIME` with a free-sandbox price override), instant health/ammo/grenade refill, and direct access to the 3D Distraint Frame customization studio + instant Frame deploy beside the Hub plaza.
4. **Hub Kiosk #2 — `AIR SUPPORT` (`PROVING_TERMINALS.air_support`):**
   - Grant/refill call-in charges on demand (Airstrike, Orbital Strike, Gunship, Sentry, Frame Drop), cooldown toggle (normal vs zero cooldown), and TIAMAT autonomous ally deploy/dismiss (reusing the `badlands:spawn_tiamat` / `badlands:dismiss_tiamat` pattern).
5. **Hub Kiosk #4 — `SETTINGS` (`PROVING_TERMINALS.settings`):**
   - Player invulnerability (god mode), infinite ammo / no-reload toggle, time-scale slider (0.25×–2.0×), enemy AI pause/aggro toggle, floating damage readout toggle, atmosphere/fog presets (night / dusk / clear day), and "Clear all entities / decals / unoccupied vehicles" cleanup button.

---

## Phase 3 — Area Terminals, Live Targets, Mock Town, Air Defences & Wave Control

Goal: wire each specialized testing area into a rich, repeatable sandbox station.

1. **Hub Kiosk #3 — `WAVE CONTROL` (`PROVING_TERMINALS.wave_control`):**
   - Drives `ProvingGroundWaves` (`src/enemies/provingWaves.ts`) directly via `startWaves(rules)`, `stopWaves()`, `setRules(rules)`, or `'proving:waves_control'`.
   - Presets for Crucible rules, Endless Humans, Vehicle Assault, Boss Rush, or custom wave number / enemy cap (up to 72) / enemy type filters / inter-wave break timer, spawning from the 8 exported `PROVING_SURVIVAL_GATES`.
   - Live status panel showing active wave, remaining enemies, and one-click "Clear & Stop Waves".
2. **Shooting Range Kiosk #5 — `RANGE` (`PROVING_TERMINALS.range`):**
   - **Hit-Readout Wall Screen (`SHOOTING_RANGE_SPEC.screen`):** Bind a live `CanvasTexture` onto the 44 × 6.4 m range house east wall showing last hit damage, DPS (1 s / 5 s rolling), distance, hit zone (head / torso / armor), armor penetration, and TTK.
   - **Static & Moving Targets:** Spawn armoured / unarmoured / boss dummies at any of the 8 marked distances (`10..400 m` in `SHOOTING_RANGE_SPEC.distances`) and motorized lateral sled targets running along the 75 m and 250 m steel rails (`SHOOTING_RANGE_SPEC.targetRails`).
   - **Hex Gun Pads (Lanes 2, 4, 6 — `SHOOTING_RANGE_SPEC.lanes`):** Mount player-operable heavy emplacements/turrets on demand on the three raised hexagonal concrete pads.
   - **Range Emplacements (`SHOOTING_RANGE_SPEC.emplacementPads`):** Spawn live or passive enemy turrets/fortifications at 150 m and 300 m.
3. **Motor Pool (#6), Hangar (#7) & Helipad (#8) Terminals:**
   - Reuse and parameterize `BadlandsTerminalUi` (`src/enemies/badlands/terminalUi.ts`) into three focused area consoles:
     - **Motor Pool (`PROVING_TERMINALS.motor_pool`):** Ground & armor player vehicles (`aegis`, `bastion`, `jackal`, `viper`, `quad`, `moto`) staged in front of the 5-bay garage, plus an **Enemy Vehicles** tab that spawns hostile ground armor/technicals at the 8 exported `PROVING_ENEMY_VEHICLE_SPAWNS` (passive target or live combat AI).
     - **Hangar (`PROVING_TERMINALS.hangar`):** Fixed-wing jets (`harrier`, `warthog`, `hornet`, `raptor`, `lancer`) staged on the 3 exported `AIRFIELD_SPEC.jetSpots` or immediately boarded on `AIRFIELD_SPEC.runway.takeoffSpawn`, plus optional enemy air-combat targets over the outer airspace.
     - **Helipad (`PROVING_TERMINALS.helipad`):** Rotorcraft (`kestrel`, `valkyrie`) staged across the 4 exported `HELIPAD_SPEC.pads` or immediately boarded.
4. **Bombing Range Kiosk #9 — `BOMBING RANGE` (`PROVING_TERMINALS.bombing_range` at Observation Bunker):**
   - **Destructible Mock Town (`BOMBING_RANGE_SPEC.mockTownLot`, `282 × 176 m`):** Procedural shanty & industrial village assembled from the game's full catalogue of destructible walls, roofs, watchtowers, fuel tanks, vehicles, and props — with instant **Rebuild Town**, **Garrison Soldiers** (populate roofs/streets with enemy infantry), and **Damage / Survival Tally**.
   - **Convoy Spawner (`BOMBING_RANGE_SPEC.convoyCurve`):** Spawns either a parked target column or a moving armored convoy following the curved Bezier road `(50, 380) → (550, 350) → (1050, 380)`.
   - **Air-Defence Battery (`BOMBING_RANGE_SPEC.airDefensePads`):** Port `BaseDefenseSystem` (`src/campaign/crossfire/baseDefense.ts`) directly onto the 4 reinforced pads:
     - `SAM` `(104, 104)` → `'sam_battery'` (420 HP, 580 m homing SAMs with RWR lock warning)
     - `FLAK` `(996, 104)` → `'flak_tower'` (700 HP, 480 m twin AA airbursts)
     - `MORTAR` `(104, 336)` → `'mortar_pit'` (300 HP, 240 m arcing shells)
     - `RADAR` `(996, 336)` → `'radar_dome'` (550 HP, +35% fire-rate & lock-speed buff to SAMs within 450 m)
     - Expose toggles for **All Active**, **Weapons Hold (Targets Only)**, per-pad respawn, and **Full Reset**.
5. **Parkour Kiosk #10 — `PARKOUR` (`PROVING_TERMINALS.parkour`):**
   - Trigger volumes at `PARKOUR_SPEC.startGate` and `PARKOUR_SPEC.finishGate` with a live millisecond run timer, section splits (Vault → Slide → Wall-Run → Climb Tower → Bunny-Hop → Jump-Jet → Finish), session best record, and one-key restart to Start Gate.

---

## Phase 4 — Polish & Scenario Presets *(Complete)*

Delivered on branch `sandbox-polish`:

- **Hub Scenario Presets (`Scenarios` tab on Hub kiosk #4 `settings`, order `1`; `src/proving/scenarios.ts`):**
  - **CAS Strike Drill:** Builds Mock Town + fighting garrison, arms all 4 Bombing Range air-defence pads **Live / Weapons Free** (playing the air-raid warning cue), spawns a 6-vehicle parked convoy on the bombing road, and stages a **Warthog** (`warthog`) on the runway (`Launch & fly` or `Launch`, cleanly refusing boarding if already seated).
  - **Armor Brawl:** Silently clears prior opposition, spawns 6 hostile battle tanks (`tank`, AI live) across `PROVING_ENEMY_VEHICLE_SPAWNS` on the Driving Course, and stages an **Aegis** (`aegis`) tank at the Motor Pool (`Launch & drive` or `Launch`).
  - **Crucible Stress Test:** Starts Wave Control on Crucible rules at Wave 10 across all 8 survival gates (Crucible bosses only — no Sump bosses).
  - **Range Qualification:** Clears prior Shooting Range targets, zeroes the hit readout, and stages a 4-tier dummy spread (25 m & 50 m unarmoured, 100 m armoured, 200 m heavy) plus a 75 m moving rail target (2.5 m/s) (`Stage & transit` or `Stage course`).
  - **Full Sandbox Reset:** Stops waves, resets Bombing Range & Shooting Range (without initializing untouched ones), cancels active Parkour runs while preserving PB, silently withdraws all living hostiles/vehicles (no phantom combos or killstreak chatter), clears wrecks & bodies, and restores destructible driving props.
- **Teleport Pad VFX (`src/proving/padVfx.ts`) & Procedural Audio Cues (`src/audio/synth/recipes/rewards.ts`):**
  - Two shared `InstancedMesh` layers (2 draw calls total across all 7 pads) pulsing smoothly at 0.8 Hz and brightening within 8 m.
  - Four 100% procedural synth cues (`proving_teleport`, `proving_terminal_open`, `proving_range_clear`, `proving_air_raid`).
- **Destructible Driving Course Props (`src/world/map/proving/south.ts`, `src/world/objects.ts`):**
  - 16 destructible props (10 explosive fuel barrels, 5 wooden barricades/stalls, 1 test shack) along Crush Row east flank and Skidpad north rim — ram-able by vehicles, shootable, and restorable via **Settings → Reset driving props** or **Full Sandbox Reset** without disturbing Mock Town.
- **Aerial Night Readability Polish:** Static merged `Kit` emissive zone corner L-brackets, runway threshold/centerline/approach bars, helipad rings & H bars, bombing bullseye rings & Mock Town brackets, driving bowl/oval/ramp lip lights, hub spawn ring, and shooting range distance ticks (+998 tris, +0 colliders, +0 lights, 0 extra static meshes).
- **Phase 2 Bugfixes & Settings Hygiene:** `Weapons.standDown()` cancels cooked grenade viewmodel cleanly (`Offhand.cancelGrenade()` — no phantom throw animation); `SandboxActions.dispose()` / `ProvingTerminals.dispose()` / `Progression` map-leave guard prevent `invulnerable` (respecting `effectInvulnerable`) or `bottomlessMag` from leaking outside `proving_ground`.

---

## Co-op Support *(Deferred)*

Currently locked out in `src/ui/screens/coop.ts` (disabled button with `"Solo only for now"`). Enabling co-op on `proving_ground` is intentionally deferred until Phases 2–3 settle because:

1. Terminal modals cannot pause the shared world in co-op (must keep live simulation while a player uses a kiosk, as Badlands co-op does).
2. Host-authoritative replication is needed for on-demand Mock Town rebuilds, `BaseDefenseSystem` air-defence pads, moving Shooting Range rail targets, live hit-readout wall telemetry, and runtime `ProvingGroundWaves` rule changes.
3. Once those messages live in `src/net/world/`, lifting the `SOLO_ONLY` check in `coop.ts` unlocks full multi-player sandbox sessions (e.g. pilot flying CAS over Bombing Range while a friend spots from the Observation Bunker or runs the Driving Course).
