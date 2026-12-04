# The Sandbox (`proving_ground`)

**Map id / Contract id:** `proving_ground` (player-facing name: **"The Sandbox"**)
**Atmosphere:** Night Galactic Council proving ground (`PROVING_ATMOSPHERE = 'night'`, `PROVING_FOG_DENSITY = 0.0019`)
**Mode:** Open, unranked survival contract (`SURVIVAL_MAPS`, solo-only for now, `SHOP_ANYTIME`, enemy cap `72`, enemy vehicles on, waves idle until driven by Wave Control).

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

- **10 Unwired Terminal Kiosks:** `PROVING_TERMINALS` / `PROVING_TERMINAL_LIST` (`gear_frame`, `air_support`, `wave_control`, `settings`, `range`, `motor_pool`, `hangar`, `helipad`, `bombing_range`, `parkour`) — each `{ id, index, title, area, color, at, yaw }`.
- **7 Unwired Teleport Pads:** `PROVING_TELEPORT_PADS` / `PROVING_TELEPORT_PAD_LIST` (`hub`, `shooting_range`, `motor_pool`, `airfield`, `helipad`, `observation_bunker`, `parkour`).
- **8 Survival Gates (Wave Spawns):** `PROVING_SURVIVAL_GATES` — exported as `spec.spawns` (`kind: 'ground'`) and `spec.gates` at N`(300,0)/(800,0)`, W`(0,250)/(0,900)`, E`(1100,250)/(1100,1000)`, S`(220,1180)/(760,1180)` (inset 6 m inside ground perimeter for nav safety).
- **Wave Control Runtime Hook:** `ProvingGroundWaves` (`src/enemies/provingWaves.ts`) — `ctx.waves` on `proving_ground` exposes `startWaves(rules?)`, `stopWaves(clearAlive?)`, `setRules(rules)`, and listens to `ctx.events.emit('proving:waves_control', ...)`.
- **8 Driving Course Enemy-Vehicle Spawns:** `PROVING_ENEMY_VEHICLE_SPAWNS`.
- **Range Readout Screen & Rails / Pads:** `SHOOTING_RANGE_SPEC.screen`, `.lanes`, `.distances`, `.targetRails`, `.emplacementPads`.
- **Bombing Range Lots & Defence Pads:** `BOMBING_RANGE_SPEC.mockTownLot`, `.convoyCurve`, `.airDefensePads`.
- **Aircraft Spots:** `AIRFIELD_SPEC.jetSpots`, `AIRFIELD_SPEC.runway.takeoffSpawn`, `HELIPAD_SPEC.pads`.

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
