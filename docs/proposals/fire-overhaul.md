# Systemic Fire Overhaul — Far Cry–Style Propagation & Structural Combustion Proposal

A future-facing architecture and gameplay proposal to replace OVERPOWERED 2's isolated, static napalm patches with a **unified, wind-driven fire propagation and structural combustion engine** — making fire feel genuinely **devastating** to enemy squads, wooden shantytowns, watchtowers, and fuel compounds while keeping **zero player self-hazard**.

---

## 1. Core Experience & Design Pillars

1. **Devastating, Not Annoying (Zero Player Self-Hazard):**
   - Player-started fire, spreading wildfires, burning timber structures, collapsing flaming planks, and wind-borne embers **never damage, slow, flinch, or blind the player**. You can walk straight through your own burning shantytown to finish off panicking survivors with a shotgun or blade.
   - Enemy-owned flame attacks (e.g., Enemy Burners via `Flames.lickPlayer`) continue to hurt the player normally.
   - Against **enemies, wooden structures, cover, and explosives**, however, fire is catastrophic: it spreads across compounds, flushes garrisons out of cover, turns shacks into death traps, cooks off barrels, and collapses watchtowers in showers of burning timber.
2. **Real Spatial Propagation (Far Cry 2/3 Feel):**
   - Fire is no longer a fixed circle that sits still for 7 seconds and vanishes. It **preheats, catches, races downwind, climbs uphill and up walls, jumps short gaps via floating embers, leaves blackened ash firebreaks behind it**, and dies naturally once local fuel is consumed.
3. **Wooden Structures Truly Burn & Collapse:**
   - Every `timber` and `drywall` node in `DestructionManager` and every wooden `shack` / `stall` in `Structures` can catch fire, progressively **char black with glowing orange ember seams**, spread flames upward through its real structural `adjacency` graph, lose load-bearing strength, **groan and sag**, and collapse via the existing 4-pass Red Faction structural integrity solver — scattering **flaming physics debris** that ignites whatever it lands on.
4. **One Unified Fire Ecosystem:**
   - Every incendiary source in the game — the Kiln napalm hose, Frame Flamer, BLU-27 napalm bombs, Lancer fuel dump-burn, Dragon's Breath & API rounds, burning vehicle wrecks, exploding barrels/gaslines, and panicking burning enemies — feeds the **same world fire simulation**.
5. **Strict 60 FPS & Co-op Budgets:**
   - Fixed caps on active fire cells, burning structural nodes, clustered dynamic lights, and GPU particle emissions — following the proven patterns already used in `src/gore/fire.ts`, `src/world/debris.ts`, and `src/render/BloodMap.ts`.

---

## 2. Baseline Audit — How Fire Currently Works

| Layer | Current Implementation | Strengths to Preserve | Key Gaps |
|---|---|---|---|
| **Streams & Patches** | `src/weapons/Flames.ts` (`Flames`, `Patch`), `src/weapons/Combat.ts` (`napalmBurst`), `src/frame/arms/flamer.ts` (`FlamerArmGun`) | Great liquid napalm hose ribbon (`fx.hose`), co-op friend streams, zero player self-damage. | World fire is just a pool of 64 static `Patch` discs (`life: 7 s`, `maxRadius: 1.5 m`). Patches never spread, never inspect surface materials, never burn structures, and never heat barrels. |
| **Body Fire & Gore** | `src/gore/fire.ts` (`FireField`), `src/enemies/EnemyManager.ts` (`updateBurn`), `src/enemies/damage.ts` (`burnsOn`) | Outstanding body fire: per-capsule flames, skin charring, burn-through, corpse curling, 30 s ember smoulder, panic (`fearsFire`), man-to-man burn spread, tight light/lick budgets. | Burning enemies only ignite other enemies; they don't ignite floors, dry scrub, or wooden shacks they run into. |
| **Destruction & Wood** | `src/world/destructionMaterials.ts`, `src/world/destruction.ts`, `src/world/structuralSolver.ts`, `src/world/structures.ts` | `MATERIAL_DAMAGE_MATRIX` already grants `fire` multipliers on `timber` (`0.9`), `drywall` (`0.7`), `glass` (`1.0`). `StructuralCluster` already has an `adjacency` graph, 4-pass load solver, hinged sagging, and `Debris` physics. | `Flames.move` only deals tiny instant hit damage on glob impact. Wood never ignites, never burns over time, never chars, never propagates fire along beams/walls, and patches resting against a shack deal 0 damage. |
| **Props & Explosives** | `src/world/objects.ts`, `src/world/breakables.ts` | Chain-detonating barrels/tanks, `gasline`, `generator`, plus `extinguisher` and `cooler` props already exist. | Fire doesn't cook off explosives over time; extinguishers/coolers don't put out fires; barrel blasts don't leave spreading fuel fires. |
| **FX & Decals** | `src/fx/recipes/fire.ts`, `src/fx/recipes/napalm.ts`, `src/render/BloodMap.ts`, `src/render/materials/worldSurface.ts` | GPU smoke/fire particle ring (`SmokeMode.Fire / Lit / Glow`), heat shimmer, dynamic light flashes, procedural puddles (`OP_WET`), persistent floor-tile baker (`BloodMap`). | Scorch decals recycle out of a finite ring; no persistent ash/char map; no clustered fire lighting; no spatial crackle/roar firefront audio bed. |

---

## 3. System Architecture Overview

```text
  IGNITION & FUEL SOURCES
  ┌──────────────────────────────────────────────────────────────────────┐
  │ Kiln Napalm Hose │ Frame Flamer │ Napalm Bombs │ Dragon's Breath/API │
  │ Barrel / Gasline Blasts │ Vehicle Wrecks │ Burning Panicking Enemies │
  └───────────────────────────────┬──────────────────────────────────────┘
                                  │  addHeat() / spillFuel() / spawnEmber()
                                  v
  ┌──────────────────────────────────────────────────────────────────────┐
  │               WORLD FIRE SIMULATION (src/world/fire.ts)              │
  │                                                                      │
  │  • Sparse 3D-Bucketed Active Fire Cells (1.4 m XZ × 0.6 m Y, cap 220)│
  │  • Fuel & Surface Classifier (accelerant, scrub, timber, drywall)    │
  │  • Wind Vector + Gust Field + Uphill/Vertical Climb Bias             │
  │  • 5 Hz Fixed-Step Heat Transfer, Spread, Ember Jumps & Decay        │
  │  • Counter-Actions: extinguishRadius() / blastDisrupt()              │
  └───────┬────────────────┬─────────────────┬────────────────┬──────────┘
          │                │                 │                │
          v                v                 v                v
  ┌──────────────┐ ┌───────────────┐ ┌───────────────┐ ┌──────────────────┐
  │  STRUCTURES  │ │   HAZARDS &   │ │    ENEMIES    │ │   FX, SHADERS,   │
  │              │ │     PROPS     │ │   & AI NAV    │ │  SCORCH & AUDIO  │
  │• Destruction │ │• Barrels/Tanks│ │• Intense Burn │ │• Active-Front FX │
  │  Cluster     │ │  Cook-Off     │ │  & Flashover  │ │• Clustered Lights│
  │  Adjacency   │ │  Hiss -> Boom │ │• Living Torch │ │• Wood Char +     │
  │  Fire Climb  │ │• Gaslines &   │ │  Re-Ignition  │ │  Ember Shader    │
  │• Load-Cap    │ │  Generators   │ │• Soft Nav     │ │• Persistent      │
  │  Collapse    │ │• Extinguisher │ │  Avoidance    │ │  ScorchMap Tiles │
  │• Shack/Stall │ │  & Cooler     │ │• Smoke Vision │ │• Layered Crackle │
  │  Burn + Fall │ │  Dousing      │ │  Penalty      │ │  & Roar Audio    │
  │• Flaming     │ └───────────────┘ └───────────────┘ └──────────────────┘
  │  Debris      │
  └──────────────┘
```

---

## 4. Pillar 1: Unified Spatial Fire Simulation (`src/world/fire.ts`)

### 4.1 Sparse 3D-Bucketed Fire Cells
Maps in OVERPOWERED 2 have multi-level geometry (catwalks, rooftops, multi-story barracks, bridges, shanty roofs), so a flat 2D heightmap is not enough. Instead, `FireSim` maintains a **sparse active map** of pooled `FireCell` structs keyed by quantized 3D coordinates:

- **Cell footprint:** `CELL_XZ = 1.4 m`, vertical level bucket `CELL_Y = 0.6 m`.
- **Hard cap:** `MAX_CELLS = 220` live cells + `MAX_ASH = 512` burnt-out coordinates (stored in a lightweight ring hash set so fire cannot endlessly re-burn the exact same barren patch).
- **Eviction rule:** When full, new ignitions replace the coldest `embers` cell farthest from the camera (never dropping a `roaring` frontier cell right in front of the player).

```ts
export type FirePhase = 'preheating' | 'igniting' | 'roaring' | 'embers' | 'ash';
export type FuelKind = 'none' | 'scrub' | 'drywall' | 'timber' | 'accelerant';

export interface FireCell {
  live: boolean;
  key: number;              // packed (ix, iy, iz) hash key
  ix: number;
  iy: number;
  iz: number;
  position: THREE.Vector3;  // exact surface point from raycast / NavGraph
  normal: THREE.Vector3;    // surface normal (floor, ramp, wall, roof)
  phase: FirePhase;
  fuelKind: FuelKind;
  heat: number;             // 0..1 thermal energy (ignites at >= 0.45, roars at >= 0.75)
  fuel: number;             // remaining solid surface fuel (seconds of roaring burn)
  accelerant: number;       // liquid napalm / spilled fuel (burns even on concrete/steel!)
  wetness: number;          // 0..1 from puddles or extinguisher foam (raises ignition threshold)
  age: number;
  source: string;           // attribution ('kiln', 'frame_flamer', 'warthog_napalm', etc.)
  cosmetic: boolean;        // co-op guest visual mirror flag
  scorched: boolean;        // whether ground soot/ash decal/tile has been stamped
}
```

### 4.2 Cell Lifecycle & Material Fuel Table
Each cell transitions cleanly through five readable stages:

1. **`preheating`** (`heat` `0.15 → 0.45`): Thin pale smoke wisps curl off the surface; no flames yet. Warns players & enemies where the fire is creeping next.
2. **`igniting`** (`heat` `0.45 → 0.75`): Low licking flames catch and grow rapidly (`0.5–1.2 s`).
3. **`roaring`** (`heat` `0.75 → 1.0`): Peak intensity — tall bright flames, flying embers, dynamic light contribution, intense heat radiation to neighbors, rapid enemy & structural damage.
4. **`embers`** (`fuel <= 0` and `accelerant <= 0`, lasts `5–9 s`): Flames collapse into a low glowing orange coal bed with heavy rising black/grey smoke. Still slowly cooks enemies who linger, no longer spreads outward.
5. **`ash`**: Cell recycles out of the active pool and registers in the burnt-out hash set for `90 s` (acting as a real **burnt firebreak** unless freshly doused in liquid napalm).

| Surface / Material | `FuelKind` | Ignition Threshold | Base Solid Fuel (`s`) | Spread Rate Mult | Peak Flame Height | Notes |
|---|---|---|---|---|---|---|
| Concrete / Steel / Masonry | `none` | ∞ (solid) / `0.25` (accelerant) | `0` | `0.0` (solid) / `0.85` (napalm splash) | `1.2 m` (napalm) | Never self-propagates beyond spilled napalm/fuel. |
| Dirt / Scrub / Dry Ground / Cloth | `scrub` | `0.42` | `6–9 s` | `1.35×` | `1.1–1.8 m` | Fast-racing wildfire front across badlands, shanty lanes, and dry yards. |
| Drywall / Market Stall / Office Divider | `drywall` | `0.48` | `9–13 s` | `1.15×` | `1.6–2.4 m` | Ignites quickly indoors and climbs cubicle rows / market awnings. |
| Timber / Plywood / Crates / Pallets | `timber` | `0.60` | `16–26 s` | `1.0×` (huge heat output!) | `2.2–3.6 m` | Harder to ignite, then turns into a towering furnace that radiates massive heat. |
| Liquid Napalm / Spilled Barrel Fuel | `accelerant` | `0.20` | `8–14 s` (liquid) | `1.4×` along spill | `1.8–2.8 m` | Overrides wetness/puddles and jump-starts `timber` past its `0.60` ignition threshold fast. |

### 4.3 Heat Transfer, Wind, Slope & Floating Embers (5 Hz Tick)
Every `0.2 s` (`SIM_DT = 0.2`), each `roaring` (or strong `igniting`) cell radiates heat into its 8 horizontal neighbors (`±1` cell in XZ) and up/down adjacent elevation steps:

$$\Delta H_{\text{neighbor}} = R_{\text{base}} \cdot I_{\text{cell}} \cdot W(\hat{d}, \vec{w}) \cdot S(\Delta y) \cdot (1 - 0.75 \cdot \text{wetness}) \cdot \Delta t$$

- **Wind Alignment $W(\hat{d}, \vec{w})$:**
  - Each map defines a subtle ambient wind vector `windDir` + speed `windSpeed` (`0.0–1.0`) modulated by slow Perlin/sine gusts (`gust(t)`).
  - Downwind (`dot > 0`): up to **`2.2×`** heat transfer rate — fire visibly leans and charges with the wind.
  - Crosswind (`dot ≈ 0`): `1.0×`.
  - Upwind (`dot < 0`): `0.35×` — fire creeps back slowly against the wind.
- **Slope & Elevation Bias $S(\Delta y)$:**
  - Climbing uphill or onto an elevated deck/ledge (`Δy > 0.15 m`): up to **`1.8×`** heat transfer.
  - Creeping downhill (`Δy < -0.15 m`): `0.65×`.
- **Wall/Surface Continuity Check:**
  - When a candidate neighbor cell doesn't exist yet, `FireSim` checks `NavGraph.groundHeight` (or a single short vertical raycast capped to 8 raycasts per 5 Hz tick) to snap to the true floor/ramp/roof surface, rejecting across solid concrete/masonry walls (a quick horizontal line-of-sight ray check ensures fire doesn't teleport through brick walls — it must crawl through doorways, windows, or blown breaches!).
- **Wind-Borne Floating Embers (Spot Fires):**
  - Roaring `timber` and `accelerant` cells have a small per-tick chance (scaled by `windSpeed`) to launch a **live glowing ember** (`3–8 m` downwind, arc trajectory via existing `fx.embers` / streak visual).
  - When the ember lands on a flammable surface (`scrub`, `timber`, `drywall`) or wooden roof, it injects `heat += 0.38` — letting a raging shanty fire organically jump across a narrow alley or road and ignite the opposite row of stalls!

### 4.4 Map Wind & Flammability Profiles
Optional fields on `MapSpec` (`src/world/map/spec.ts`) with sensible defaults:

| Map Archetype | Wind Speed | Dryness / Ground Fuel | Gameplay Signature |
|---|---|---|---|
| **Holdfast** (Coastal Shantytown & Market) | `0.65` (sea breeze inland) | High in Outer Shanties & Market lanes (`scrub` + dense `timber` shacks/stalls); `none` on stone Quay | Lighting one south-edge shanty turns the entire windward shanty block into a roaring firestorm that marches toward Market Square. |
| **Badlands / Desert** | `0.75` (hot gusty wind) | Dry scrub/brush (`scrub`) around compounds + wooden watchtowers & fuel depots | Classic Far Cry wildfire fronts racing across dry gullies toward enemy outposts and ammo dumps. |
| **Endless War** | `0.45` (overcast storm gusts) | Damp mud (`wetness: 0.45`) with dry trench duckboards (`timber`) and vehicle fuel spills | Mud acts as a natural firebreak while napalm bombs and burning wrecks turn wood-lined trenches into infernos. |
| **Office / Bank / Killhouse** | `0.05` (indoor drafts) | Carpets/dividers/plywood (`drywall` / `timber`) | Fire crawls down cubicle corridors, climbs plywood killhouse walls, and triggers dramatic sprinkler/extinguisher counterplay. |
| **Rooftop / Foundry / Crucible** | `0.55` / `0.2` | Concrete/steel (`none`) + fuel barrels/crates/scaffolding | Napalm creates tactical area-denial walls and cooks off rooftop fuel tanks without burning bare concrete. |

### 4.5 Unified Ingestion API
`Flames.ts`, `Combat.napalmBurst`, `FlamerArmGun`, `Projectiles.ts`, `EnemyManager.ts`, and `Objects.ts` all feed one clean interface on `ctx.world.objects.fire` (or `ctx.fire`):

```ts
export interface WorldFireSystem {
  /** Inject radiant/direct thermal energy at a world point (flames, burning enemies, explosions). */
  addHeat(point: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number, source: string, cosmetic?: boolean): void;
  /** Coat surfaces in liquid accelerant (Kiln napalm globs, BLU-27 bombs, Frame Flamer, ruptured barrels). */
  spillFuel(point: THREE.Vector3, normal: THREE.Vector3, radius: number, fuelSeconds: number, source: string, cosmetic?: boolean): void;
  /** Douse fire cells and cool burning structures (extinguishers, water coolers, foam). */
  extinguishRadius(center: THREE.Vector3, radius: number, strength?: number): void;
  /** Concussive blast shockwave: snuffs weak/dying flames inside core, throws sparks/embers at rim. */
  blastDisrupt(center: THREE.Vector3, radius: number, intensity: number): void;
  /** Fast spatial query for AI steering, smoke occlusion, and audio bed intensity. */
  heatAt(point: THREE.Vector3, radius?: number): number;
}
```

> **Integration with `Flames.ts`:** `Flames` keeps its awesome projectile physics (`pool`, `globs`, `friends`, `hose` ribbon rendering, and `lickEnemies` / `lickPlayer`), but replaces its internal 64-slot `patches` array by forwarding `feed(...)` directly into `FireSim.spillFuel(...)`!

---

## 5. Pillar 2: Devastating Wooden Structure Combustion & Collapse

This is the centerpiece that elevates fire beyond Far Cry by marrying it to OVERPOWERED 2's physics-driven destruction engine.

### 5.1 Burning `StructuralCluster` Nodes (`src/world/destruction.ts` + `structuralSolver.ts`)
Only `timber` and `drywall` nodes (plus any node tagged `flammable: true`) can ignite. Each flammable `StructuralNode` gets a tiny embedded burn struct (zero per-frame heap allocations):

```ts
export interface NodeBurnState {
  heat: number;         // 0..1 (ignites at 0.55 for timber, 0.40 for drywall)
  burning: boolean;
  smouldering: boolean;
  char: number;         // 0..1 progressive blackening & structural weakening
  fuel: number;         // seconds of burn remaining
  source: string;
  groanTimer: number;   // paces wood_crunch / structural creak audio
}
```

**How a wooden watchtower or shanty burns from start to collapse:**

1. **Ignition from Ground or Direct Hit:**
   - When a Kiln stream, napalm bomb, or creeping ground `FireCell` heats a point within `1.6 m` of a `timber`/`drywall` node, `DestructionManager.addThermalHeat(point, radius, heat, source)` raises that node's `burn.heat`.
   - If the node has `lazyFracture: true` (e.g., a large plywood wall panel), fire reaching `ignition` triggers `subdivideNodeAroundImpact` right around the burning edge — so fire **eats jagged burning holes** out of a large wall instead of toggling the whole slab at once!
2. **Graph-Based Fire Climb (`cluster.adjacency`):**
   - Every `0.2 s` sim tick, each burning node transfers heat to every intact flammable neighbor in `cluster.adjacency.get(node.id)`:
     - **Upward neighbor (`neighbor.basePos.y > node.basePos.y + 0.35`):** **`2.4×`** heat transfer (flames race up corner stilts and wall studs straight into floor decks and roof trusses!).
     - **Lateral neighbor (`|Δy| <= 0.35`):** `1.1×` heat transfer (weighted by map wind vector).
     - **Downward neighbor:** `0.45×` heat transfer (plus occasional dripping burning embers onto lower floors).
   - Burning nodes also radiate heat back into `FireSim` floor cells underneath them, starting floor fires inside the building.
3. **Load-Bearing Weakening → Real Buckling & Collapse:**
   - Each tick while `burning`:
     - `burn.char = clamp(burn.char + dt * charRate)` (timber reaches full char over ~10–14 s).
     - `node.hp -= burnDps * dt` (devastating enough that a fully engulfed watchtower stilt fails in ~5–8 s, drywall partitions in ~3–5 s).
     - **Solver integration (`structuralSolver.ts`):** Pass effective load capacity as:
       $$\text{effectiveLoadCapacity} = \text{node.loadCapacity} \cdot (1 - 0.65 \cdot \text{burn.char})$$
       Even *before* a stilt hits `0 HP`, charred stilts carrying a heavy roof deck trip **Pass 4 (Vertical Load Overload Cascade)** and **Pass 2 (Support-Polygon Tipping)** — triggering real hinged sagging (`state = 'tilting'`), loud wood groans (`wood_crunch`), and a dramatic tipping collapse!
4. **Flaming Falling Chunks:**
   - When a burning `StructuralNode` detaches into a dynamic Rapier body (`state = 'falling'`), it **stays alight for `3–6 s`** — emitting flame trails and sparks while tumbling, igniting any enemy it crushes/brushes, and calling `FireSim.addHeat(..., 0.75)` wherever it impacts the ground or hits a neighboring structure!

### 5.2 Burning Staged Shacks & Market Stalls (`src/world/structures.ts`)
Many maps (especially Holdfast's Outer Shanties & Market Square) place dozens of wooden `shack` (`look: 'planks'`) and `stall` pieces via `Structures`:

- **Flammable Eligibility:** `kind === 'stall'` (drywall/timber canopy) and `kind === 'shack'` when `look === 'planks'` (`sheet` metal shacks resist ignition unless napalm burns inside their wooden framing, burning at `0.4×` rate).
- **Burning Stage (Before Breach):**
  - Each `Piece` gains `heat`, `burning`, `char`, `burnSource`.
  - Once ignited, flames lick off the eaves, doorway, and roof corners; thick black smoke billows upward; wood crackles and groans; and the shack radiates heat (`3.5 m` radius) to **ignite neighboring shacks and stalls across narrow shanty lanes**!
  - HP drains steadily (`~16–22 DPS` on shacks → collapses in `5–7 s`; `~14 DPS` on stalls → collapses in `2.5–3.5 s`).
- **Fiery Collapse (`scatter`):**
  - When fire finishes a shack/stall, instead of exploding outward like a rocket hit, it **collapses inward/downward with a dramatic puff of sparks & embers**, spawning charred, **flaming `Debris` boards** (`burnLeft: 4–7 s`) and seeding a glowing `embers` floor bed where the shack stood.
  - Emits the same `world:liquidated` credit event (`TIMBER SHACK — $45,000`) so burning down an enemy shanty compound feels financially and tactically rewarding!

### 5.3 Flaming Physics Debris (`src/world/debris.ts`)
Add two lightweight floats to `Debris.Piece`: `burnLeft` and `char`:
- When thrown with `burning = true`, its instance color starts charred (`burnTint`-style dark charcoal) and it emits trailing `flameLick` / `embers` while moving (capped to the nearest 16 burning debris pieces).
- On its first ground/wall collision (or when settling), a burning piece calls `FireSim.addHeat(p, UP, 1.4, 0.55, source)` — so a watchtower collapsing across a street literally throws fire onto the next block!

### 5.4 Wood Charring & Glowing Ember-Crack Visuals
Reuse the exact visual language that already makes `gore/fire.ts` and `worldSurface.ts` look so good:
- **Vertex-color charring (zero extra draw calls):** `StructuralNode` already caches `restColors: Uint8Array`! As `burn.char` rises from `0 → 1`, darken vertex colors nonlinearly (`lerp(rest, charcoal, char^0.7)`), weighted hotter near the local ignition point so charring visually creeps along planks rather than popping uniformly.
- **Plywood / Timber Ember Shader Hook (`src/world/kit/stencil.ts` + `worldSurface.ts`):**
  - Add an optional `OP_BURN` emissive fragment snippet (modeled directly on the `LAVA` crack ramp in `worldSurface.ts:147-157`) driven by a per-mesh or vertex-alpha `ember` factor: where `char > 0.35`, high-frequency wood-grain noise illuminates pulsing **deep red → bright orange glowing coal veins** along charred edges and plank seams, slowly cooling to black charcoal after the flames die out.

---

## 6. Pillar 3: Devastating Enemy Effects & Emergent Sandbox Interactions

### 6.1 Devastating Enemy Combat Feel
- **Escalating Thermal Lethality:**
  - Standing inside a `roaring` cell refreshes `e.burning` AND deals direct radiant thermal damage (`~18–26 DPS` scaled by cell intensity) on top of the burn DoT — enemies caught in the heart of a napalm carpet or burning shack melt fast and dramatically.
- **Structure Flashover (Anti-Camper / Anti-Garrison Mechanic):**
  - Enemies inside the bounding box of a burning `shack` or engulfed `StructuralCluster` receive **2× heat buildup + smoke suppression** (spoiling their aim via existing `SPOIL` in `src/enemies/reactions.ts`).
  - Smart soldiers immediately break cover and sprint out of burning buildings screaming — right into your crosshairs!
- **Living Torches (Mobile Fire Spread):**
  - In `EnemyManager.updateBurn`, every `0.5 s` a burning enemy (`e.burning > 0`) calls `FireSim.addHeat(e.position, UP, 1.1, 0.28, 'burn_spread')`.
  - A panicking soldier sprinting out of a burning stall through dry scrub or into a neighboring wooden shack can **accidentally ignite the next building**!
- **Tactical AI Fire Awareness (`NavGraph` + Steering):**
  - Active `roaring` cells stamp a lightweight ref-counted `hazard` penalty array (`Uint8Array`) parallel to `NavGraph.blocked` (not a hard wall, just a high pathing cost like `+18` per node).
  - Soldiers who `fearsFire(e)` automatically flank around walls of fire, shout existing panic/napalm chatter lines (`ch.garrison.ordnance.napalm.*`), and refuse to crouch behind burning wooden cover.
  - Mindless / fireproof enemies ignore the cost and march straight through the inferno as terrifying flaming silhouettes.

### 6.2 Chain Reactions & Counter-Interactions
1. **Explosive Cook-Offs (`Objects` + `Breakables`):**
   - Barrels, fuel tanks, `gasline`, and `generator` gain a `heat` timer (`0 → 1`) when adjacent to roaring fire cells or burning timber.
   - At `heat >= 0.4`: they emit a **pressurized venting hiss** + directional flame jet (`1.5–2.5 s` dramatic telegraph!).
   - At `heat >= 1.0`: they detonate via existing `detonate()` / `boom` AND call `FireSim.spillFuel(...)` in a `3–6 m` splatter ring — creating true Far Cry chain reactions where one Molotov/Kiln burst rolls fire across a yard, cooks off a barrel cluster, and blows open a whole shanty row.
2. **Fire Extinguishers & Water Coolers (`Breakables`):**
   - Shooting an `extinguisher` or `cooler` (`src/world/breakables.ts:77-84`) triggers `FireSim.extinguishRadius(pos, 5.5, 1.0)`:
     - Instantly snuffs all fire cells inside the radius, drops `heat = 0` on nearby burning walls/shacks, leaves a brief `wetness = 1.0` firebreak for `12 s`, and bursts a dense white CO₂/steam cloud!
3. **Concussive Blast Disruption:**
   - HE explosions (`grenade`, `rocket`, `tank_cannon`, `howitzer`, `satchel`) call `FireSim.blastDisrupt(center, radius, intensity)`:
     - Snuffs weak/dying `igniting`/`embers` flames inside the inner overpressure wave while tossing live glowing embers onto the outer rim (creating an awesome shockwave-through-flames look).
4. **Puddles as Natural Firebreaks:**
   - Extract a tiny deterministic CPU helper mirroring `OP_WET`'s puddle noise threshold in `src/render/materials/worldSurface.ts:107-120` (for wet/rain maps): standing puddles initialize `cell.wetness = 0.85`, stopping dry-ground fires cleanly at puddle edges while allowing floating liquid napalm (`accelerant`) to burn right across them.

---

## 7. Pillar 4: Visuals, Persistent Scorching & Spatial Audio

### 7.1 Active-Front Particle Rendering (Looks Better + Saves Budget)
Instead of spawning identical fire blobs on every cell, FX emission is strictly driven by phase and camera distance:

- **`preheating`:** Occasional rising pale smoke wisps (`smokeWisp`) — signals incoming spread cleanly.
- **`igniting` / `roaring` (the glowing front):** Dense multi-layered `SmokeMode.Fire` tongues biased along the wind vector + rising `embers` / `fireSpit` sparks + additive `SmokeMode.Glow` ground halo + `heatShimmer` on the nearest 4 fire clusters.
- **`embers` (the trailing interior):** No tall flames; low pulsing red-orange surface glow + tall curling columns of oily black/grey smoke (`SmokeMode.Lit`) that billow into the sky so you can see a burning district from 200 m away.
- **Global FX Budget:** Shares the exact same throttling math as `FireField` (`src/gore/fire.ts:682-710`) — hard cap of `~360` world-fire flame particles/second globally, smoothly thinned when dozens of cells roar simultaneously.

### 7.2 Clustered Dynamic Lights
Spawning one point light per fire cell would crush the renderer. Every `0.15 s`, `FireSim` runs a cheap greedy spatial merge (`radius = 6 m`) over roaring cells within `45 m` of the camera, emitting at most **`4` flickering warm-orange `render.lights.flash` lights** whose intensity and radius scale with cluster burning mass (`sqrt(cellCount)`). A single burning shanty lights up the whole alley; a burning block casts rolling orange bounce light across surrounding concrete walls.

### 7.3 Persistent `ScorchMap` (Phase 4)
Modeled directly on `src/render/BloodMap.ts`:
- A 16-tile `2048 × 2048` single-channel (or RG: `R = soot/char`, `G = ash roughness`) floor-tile atlas covering `~65 m × 65 m` of floor levels.
- When a fire cell transitions to `embers`/`ash`, it bakes its irregular charred footprint permanently into the floor tile — so burnt-out streets and flattened shantytowns stay blackened for the entire mission without exhausting the normal decal ring!

### 7.4 Layered Spatial Fire Audio
Extend `src/audio/catalog.ts` and `src/audio/synth/recipes/world.ts` with 4 distinct layers:
1. **Firefront Roar Loop (1–2 spatial loops):** Positioned at the centroid of the nearest roaring cluster; volume and low-pass cutoff scale smoothly with local burning cell count (`0 → 12+ cells`).
2. **Timber Crackle Pops:** Periodic short high-frequency crackle/pop one-shots localized onto burning wooden structures & debris.
3. **Structural Timber Groan:** Reuses `wood_crunch` pitched down (`0.72–0.88`) as burning stilts cross `50%` and `25%` load capacity, telegraphing imminent collapse.
4. **Cook-Off Hiss:** Pressurized steam/flame hiss loop on heated barrels & gaslines `1.5–2.5 s` before detonation.

---

## 8. Performance Budgets & Co-op Architecture

### 8.1 Hard Performance Caps
| Resource | Cap | Tick Rate | Notes |
|---|---|---|---|
| Active `FireCell`s | `220` | `5 Hz` sim / `60 Hz` FX | Pooled structs; zero per-tick allocations. |
| Raycasts for new cell surface snaps | `8 / tick` (`40/s`) | `5 Hz` | Queue overflow defers to next `0.2 s` tick; uses `NavGraph.groundHeight` fast-path first. |
| Burning `StructuralNode`s + `Structures` | `48` simultaneous | `5 Hz` | Oldest smouldering nodes cool out first. |
| Burning `Debris` pieces with active flame trails | `16` nearest | `60 Hz` | All charred planks still render dark charcoal. |
| Clustered dynamic fire lights | `4` | `~7 Hz` | Matches `FireField`'s `lights: 3` budget discipline. |
| World-fire particle budget | `360 / s` | `60 Hz` | Distance-ranked (full rate `< 22 m`, `0.45×` `22–60 m`, smoke-only `> 60 m`). |
| Target CPU overhead | `< 0.4 ms / frame` | Steady 60 FPS | Even during a full Holdfast shantytown firestorm or BLU-27 napalm carpet. |

### 8.2 Co-op Authority (`src/net/world/`)
Follows the exact host-authoritative contract of `net/world/fort.ts` and `net/world/props.ts`:
- **Host:** Runs the authoritative `FireSim` tick, structural burning/weakening, barrel cook-offs, and enemy thermal damage.
- **Wire Protocol (compact delta stream at `5 Hz`, max ~24 cell updates/packet):**
  - Sends quantized `(ix, iy, iz, phase, fuelKind)` cell transitions and `(clusterId/pieceId, charByte, burningFlag)` structural burn states.
  - Zero particle, light, or ember traffic on the wire — every client runs its own local visual FX, charring, lights, and audio from the synced state.
- **Guest:** Runs local immediate cosmetic prediction (`cosmetic = true`) on its own Kiln stream/napalm splashes (matching existing `Flames.friendGlob` behavior) and reconciles cleanly with host state updates.

---

## 9. Phased Implementation Roadmap & File Map

### Phase 1 — Core `FireSim` & Spreading Surface Fire
- **Add:** `src/world/fire.ts` (`FireSim`, cell pool, fuel table, wind/slope heat transfer, ember jumps, ash firebreaks, clustered lights, active-front FX emission), `src/world/fire.test.ts`.
- **Modify:**
  - `src/world/objects.ts` — own `fire: FireSim`, step in `update(dt)`, clear on `reset()`.
  - `src/weapons/Flames.ts` — route `feed(...)` into `FireSim.spillFuel(...)` (retiring static non-spreading `patches`).
  - `src/weapons/Combat.ts` — route `napalmBurst(...)` and incendiary blasts into `FireSim.spillFuel` / `addHeat` and HE explosions into `blastDisrupt`.
  - `src/frame/arms/flamer.ts` — feed `FireSim.spillFuel` along `STREAM` and `addHeat` along `WIDE`.
  - `src/world/map/spec.ts` — optional `wind: { dir, speed, dryness }` map metadata.
- **Acceptance criteria:** Shooting Kiln napalm onto dry ground spreads downwind in a visible active flame front, jumps small gaps via embers, leaves blackened ash behind, and never hurts the player.

### Phase 2 — Burning Wooden Structures & Flaming Collapses
- **Modify:**
  - `src/world/destruction.ts` — add `NodeBurnState` to `timber`/`drywall` nodes, `addThermalHeat()`, `adjacency` upward fire propagation, vertex-color charring, flaming falling chunks, and lazy-fracture burn-through.
  - `src/world/structuralSolver.ts` — factor `burn.char` into effective `loadCapacity` so burning stilts trigger Pass 4 buckling and Pass 2 tipping collapses.
  - `src/world/structures.ts` — add burning state, neighbor-to-neighbor shanty spread, creaking/burning collapse into charred planks for wooden `shack` & `stall` pieces.
  - `src/world/debris.ts` — add `burnLeft` / `char` to `Piece` so collapsing wooden boards fly burning and ignite landing surfaces.
  - `src/world/kit/stencil.ts` — add glowing ember-crack shader hook on charred `plywood`/timber surfaces.
- **Acceptance criteria:** Lighting the base of a wooden watchtower or Holdfast shanty causes fire to visibly climb the stilts/walls, char the wood with glowing orange seams, groan, sag, collapse structurally, and scatter flaming planks that ignite adjacent stalls.

### Phase 3 — Emergent Sandbox, AI & Audio Juice
- **Modify:**
  - `src/world/objects.ts` & `src/world/breakables.ts` — thermal cook-off hiss + fuel-splatter detonation on barrels/tanks/gaslines/generators; `extinguisher` & `cooler` calls to `FireSim.extinguishRadius`.
  - `src/enemies/EnemyManager.ts` & `src/world/nav.ts` — flashover damage inside burning structures, burning enemies igniting ground/wood as living torches, soft `NavGraph` fire-avoidance cost for `fearsFire` soldiers.
  - `src/audio/catalog.ts` & `src/audio/synth/recipes/world.ts` — roaring firefront loop, timber crackle pops, barrel cook-off hiss.
  - `src/render/materials/worldSurface.ts` — expose CPU puddle wetness query for wet firebreaks.
- **Acceptance criteria:** Fire creeping into a barrel cluster hisses and cooks off in a rolling chain; shooting an office extinguisher visibly snuffs a burning corridor; garrison soldiers flush out of burning shacks and flank around flame walls.

### Phase 4 — Persistent `ScorchMap` & Co-op Sync
- **Add:** `src/render/ScorchMap.ts` (cloned/shared architecture from `src/render/BloodMap.ts`), `src/net/world/fire.ts` (host→guest compact delta sync).
- **Modify:** `src/render/Decals.ts`, `src/net/world/router.ts`, `src/net/world/snapshot.ts`.
- **Acceptance criteria:** Burnt-out shantytowns remain permanently blackened across long sessions with zero decal-pool pop-out; co-op guests see identical spreading fire fronts and synchronized burning collapses.

---

## 10. Verification & Test Plan

- **Deterministic Simulation Tests (`src/world/fire.test.ts`):**
  - Wind bias: fire spreads measurably farther downwind than upwind over 10 s.
  - Slope bias: fire climbs ramps/ledges faster than it descends.
  - Firebreaks: concrete without accelerant never spreads; burnt-out `ash` cells resist re-ignition; `extinguishRadius` zeros heat and creates a temporary wet barrier.
  - Player immunity: `FireSim` never invokes `player.takeDamage` under any fire phase, flashover, or flaming debris impact.
  - Budget cap: spawning 500 simultaneous ignitions cleanly caps at `MAX_CELLS` with zero unbounded growth.
- **Structural Combustion Tests (`src/world/destruction.test.ts` & `src/world/structures.test.ts`):**
  - Igniting a single base stilt of a timber watchtower propagates heat upward via `cluster.adjacency`, weakens `loadCapacity`, and triggers a full tipping collapse without external ballistic hits.
  - Burning a wooden `shack` drains HP, breaches into charred flaming `Debris`, and ignites an adjacent `stall` within radiant reach.
- **Audit / Performance Check:**
  - Verify frame sim time stays under `0.4 ms` and total active dynamic lights / particle rates never exceed hard caps during a full BLU-27 napalm carpet drop on Holdfast.
