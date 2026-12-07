# Overtime — Stage 3F: Item 9, the Cyborg

Implements `TROOPS.item9` (`docs/proposals/endless-humans-overtime.md` §§3C #25, 5; contracts in `src/enemies/outpost/overtime/plan.ts`).

## Files

- `src/enemies/outpost/overtime/troops/item9.ts` — `Item9System`, procedural custom cyborg chassis (`buildItem9Body`, `syncItem9Visuals`), 5-part damage/shield/sight/crawl state machine, `Item9Talk` wiring, `registerTroop({ id: 'item9', enlist() {}, arrive(at, way) { ... } })`, and deterministic cadence & Round-15 combat balance simulators (`simulateItem9Cadence`, `simulateItem9Fight`).
- `src/enemies/outpost/overtime/troops/item9.test.ts` — unit, integration, cadence, combat balance, visual readout, and Stage 3W line-sheet validation tests.
- `src/enemies/EnemyManager.ts` — owns and ticks `Item9System` (`update(dt)`, `reset()`, `setActiveItem9System`).
- `src/enemies/outpost/overtime/loop.ts` — side-effect import of `./troops/item9` so Overtime's `item9Roll` spawns Item 9 on ordinary waves from round 15+ (never machine/boss rounds, never rounds 1–10, never two alive).
- `src/characters/Character.ts` — restores `this.mesh.visible = true` and `this.root.scale.set(1, 1, 1)` in `reset()` so pooled bodies never leak Item 9's hidden mesh or tall narrow scale.
- `src/lab/` (`spawn.ts`, `panel.ts`, `index.ts`, `tips.ts`) — adds the **Item 9** Test Range spawn button (`window.__lab.item9()`).
- `tools/voice/ot-3f-item9-lines.json` — Stage 3W Net Writer staging sheet (12 squad lines about him, 5 Whitcombe / platoon-leader exchanges, 4 cut-off lines). `src/enemies/outpost/chatter/lines.json` is untouched.

## Mechanics & Numbers

All thresholds are read directly from `TROOPS.item9` (`plan.ts`):

- **Spawn cadence (`ITEM9_FROM = 15`, `ITEM9_CHANCE = 0.30`, `ITEM9_PITY = 0.10`, `ITEM9_CHANCE_MAX = 0.60`):** Ordinary waves only from round 15+, never on machine or boss rounds, never in rounds 1–10, and capped at 1 alive (`ration.alive[0].n = 1`). Over 200 simulated runs of rounds 15–30 (`simulateItem9Cadence`), he averages **3 to 4 appearances** with zero pre-round-15, machine/boss, or duplicate spawns.
- **Relentless loose-slot behavior:** Spawns on `'husk'` with a custom `EnemyDef` (`machine: true`, `mindless: true`, `isBoss: false`) so `Outpost` never enlists him into squad plans, morale, pinning, fear, or surrender/capture (`capture.allowed: false`), while `outpost.hostile` still counts him toward wave clear. Never repairs himself. No HUD health bar and **no slow motion on death** (`slowMoOnDeath: false`).
- **Five independent parts (`TROOPS.item9.numbers.parts`):**
  1. **`leftArm` (`180 HP`):** Proactively intercepts incoming frontal rockets/grenades/shells and blocks frontal explosive damage with a frontal **pulse shield for `1.5 s`** (`shieldSeconds: 1.5`), followed by **`4.0 s` recharge** (`shieldRecharge: 4`). Destroyed → shield drops permanently and explosives reach him.
  2. **`rightArm` (`180 HP`):** Built-in arm cannon firing **3-round bursts** (`burst: 3`) after a visible charge-coil telegraph. Destroyed → cannon lost; closes in for melee strikes with what remains.
  3. **`legs` (`220 HP`):** Performs a **`12 m` leap** (`leap: 12`) to close distance. Destroyed → cannot leap (`e.maim.legs = 0`); drags himself across the floor while still shooting if `rightArm` works.
  4. **`head` (`150 HP`):** Optical sensor that tracks the player through **`1` wall** (`wallsSeen: 1`). Destroyed → loses sight completely, hunts by sound only (`weapon:fired`, `player:landed`, `player:slam`, `hearNoise`), and can be led/decoyed by noise.
  5. **`core` (`250 HP`, back-mounted):** Armoured steel shutters absorb **0 damage** (verified across 100 hits) while all 4 limbs remain intact. Once **`1` limb** (`coreOpensAfter: 1`) is destroyed, the back shutters hinge open, exposing the reactor cylinder; destroying `core` kills Item 9 (destroying all 4 limbs also kills him).
- **Voice & events:** Instantiates and ticks Stage 1D's `Item9Talk`, emitting `overtime:troop` (`arrived` / `dead`), `overtime:limb` (`working` → `damaged` → `destroyed`), and `overtime:fact` (`item9Out`), and cutting his speech (`talk.cut`) on heavy hits.
- **Combat balance (`simulateItem9Fight`):** A headless bot with a Round-15 kit shooting a limb → open core kills Item 9 in **12–30 s** (`killMin: 12`, `killMax: 30`), while a bot shooting only his armoured chest/core without breaking a limb fails to kill him in **60 s** (`chestOnlySurvives: 60`, 0 damage dealt).

## Visual Silhouette & Proof

- **Custom cyborg body (`buildItem9Body`):** Replaces the baked character mesh (`char.mesh.visible = false`) with a taller, narrower skeletal/industrial build (`scale = [0.86, 1.15, 0.88]`, ~2.12 m tall) mounted onto all 17 humanoid bones (`untilReset = true`):
  - Bare brushed steel limbs, exposed spine pistons, and black/copper cable bundles with riveted steel brow/cranium dome.
  - One human left eye and a weathered human lower jaw peering out beneath the heavy riveted steel brow opposite the right-side optical sensor lens.
  - Bolted chest & shoulder stencil plates (`SURPLUS UNIT / PAYROLL`, `09`, `ITEM-9`) and his old blue payroll office lanyard + ID badge hanging in a V from his neck collar.
  - **Body-as-HUD readout:** Each of the 5 parts carries glowing indicator strips that read **white** when working (`> 50%` HP), **flickering amber/white** when damaged (`≤ 50%` HP), and **dark + sparking** when destroyed (`0` HP), paired with back core armour shutters that hinge wide open once any limb is destroyed.
- **Contact sheet (`tools/out/review/ot-3f/contact-sheet.png`):** Inspected 13 shots (front, 3/4 left, side, back with closed core shutters, 3/4 above, 2x DPR head/chest & face close-ups, side-by-side scale comparison beside a plain Trooper, active left-arm pulse shield, damaged/destroyed limb readout with open back core shutters, and Kill House outer yard at 9 m and 24.5 m). Zero browser errors and zero unknown-sound warnings.
