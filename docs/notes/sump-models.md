# The Sump: model sheet

Handshake file #3 for Campaign Mission 8, The Sump (`Form 7743-R`). Fable lanes write it, Neon lanes read it.
The other two handshake files are the name sheet `src/campaign/sump/ids.ts` and each map's `plan.ts`.

**Status: Stage 0 paper (lane F0b), waiting for the owner's OK on the silhouettes.** Nothing here is built yet. Every
number is the target the model will be built to; when a model lands, its lane replaces the target with what was measured.

Who does what (from `docs/proposals/sump-attack-plan.md`):

- **Fable** builds every model and rig here, and animates the two bosses (the Misprint, the Remainder) and their set pieces.
- **Neon** animates the seven regular enemies on Fable's rigs, and writes all behaviour, damage rules, sounds and effects.
- Ids are never typed by hand: enemy ids come from `SUMP_NEW_ENEMIES`, `SUMP_NEW_BOSSES` and `SUMP_VARIANTS`, weakspot keys
  from `SUMP_WEAKSPOTS`, winch kinds from `MISPRINT_WINCHES`, all in `src/campaign/sump/ids.ts`.

Two line-up pictures were drawn to scale for the sign-off (`silhouettes.png`, `bosses_scale.png`, lane folder
`sump-f0b` under the git-ignored `tools/out/`). They are not kept in the repo; this file is the record.

## 1. Rules every model follows

### Space and rig

These are the game's own rules (`src/characters/rig.ts`); nothing in The Sump changes them.

- Metres. Y is up. A character faces **+Z**. Its left side is **+X**.
- Every bone's bind rotation is identity: a bone's rest transform is a pure move from its parent. An animation is one
  quaternion per bone, in character axes.
- Bind pose is an A-pose, arms about 20 degrees off the body.
- `root` is an Object3D the character owns. Bone 0 sits under it. The root's origin is on the floor under the hips.
- Models are sculpted at human size and scaled at export by `proportions.scale` (`src/characters/archetypes.ts`).
  **Scale 1 is a 1.85 m human.** Head top = `1.85 x scale`.

The humanoid rig has 17 bones, always in this order (`HumanoidBone`):

`hips 0, spine 1, chest 2, neck 3, head 4, upperArmL 5, foreArmL 6, handL 7, upperArmR 8, foreArmR 9, handR 10,
thighL 11, shinL 12, footL 13, thighR 14, shinR 15, footR 16`

Damage regions are the game's eleven (`GoreRegion`): `head, chest, abdomen, armL, forearmL, armR, forearmR, legL, shinL,
legR, shinR`. Every new body maps its parts onto these, so wounds, limb pools, severing and ragdolls need no new words.

On a humanoid the joints that can be cut are: `spine` (in half), `neck` (head off), both `upperArm`, both `foreArm`, both
`thigh`, both `shin`. A model's own row says where that differs.

### Sizes to compare against

| Body | Scale, bulk, reach | Head top |
|---|---|---|
| Player (Contractor) | 1, 1.04, 1 | 1.85 m rig, 1.8 m in the line-up, eye 1.62 m |
| Husk | 1, 0.88, 1.12 | 1.85 m |
| Bailiff | 1.04, 0.92, 1.02 | 1.92 m |
| Juggernaut | 1.72, 1.62, 1.14 | 3.18 m rig, about 3.1 m as it stands |
| TIAMAT | 1.94, 1.9, 1.12 | 3.5 m, stacks to 3.74 m, 2.4 m across the pauldrons |
| Titan | 3.8, 1.4, 1.18 | 7.03 m, tallest smokestack 7.98 m |

### Weakspots: how one is declared

A weakspot is three things, and each model row gives all three:

1. **A key** from `SUMP_WEAKSPOTS`. Never a new string.
2. **A named socket** in the baked model's `sockets` table (bone, position, the existing `Socket` type), with a **radius**
   from this sheet. That is where the glow, the burst effect and an exact sphere test go.
3. **A shortcut in the game's existing terms**: which `GoreRegion`s count and from which side, the way `TankSpec`
   (`regions`, `rearOnly` in `src/enemies/data.ts`) already works for the Bomber. Neon may use the shortcut, the sphere, or both.

Look rule for the whole mission: **the weakspot is the warmest, brightest thing on the body** (amber to orange), so the
player learns "shoot the hot thing" once. Eyes and goggles are red and tell you who it is; they are not weakspots.

### Colour

From `docs/DESIGN.md` section 3. The world is cold blue-grey, luminance 0.02 to 0.35. Blood is saturated red, never
brown. Warm colour is kept for what matters to the player: here, weakspots.

| Use | Colour | Where |
|---|---|---|
| Vat flesh | `#8f9a96` pale grey-green skin over `#7a1420` raw muscle | every Tallow body |
| Tallow | `#d9cf9e` waxy cream, rough 0.35 | drips, growths, scab plates |
| Works steel | `#2a2f36` dark, `#59636e` worn edge | cleaver, hook, horn, braces, hoppers |
| Works rubber | `#15181c` | aprons, waders, hoses |
| Blood | `#c8101e` to `#ff1a2a`, emissive 0 | open bodies |
| Weakspot glow | `#ffad2a` amber (each row gives its own shade) | thin inset lines or a lit volume |
| Bureau red | `#ff2a22` | the clones' goggles, the Bailiff stripe; nothing else |
| Seraphim gold | `#ffe6a0` | Lurker filaments, the Remainder's core, the portrait |

Glow follows the model quality bar in `CLAUDE.md`: thin inset lines, or light seen through skin. No glowing slabs.

### Budgets

| Kind | Triangles (LOD 0) | Texture |
|---|---|---|
| Regular humanoid | 12,000 to 16,000 (the game's cast is 12k to 14k) | one 1024 atlas pair (albedo + normal), as now |
| Graft-Hound | 10,000 | one 1024 pair |
| The Misprint | 26,000 | one 2048 pair |
| A winch | 2,500 each | none: vertex colour, `ModelBuilder` |
| The Remainder, all parts | 150,000 on screen at most | about 40 MB in all (section 5) |

LOD 1 and LOD 2 come from the bake as now (about 42% and 14%). Stump caps add about 3,000 triangles only once a limb is off.

### Small changes the engine needs (Fable lanes make them; listed so nobody is surprised)

| Change | File | Why |
|---|---|---|
| `houndRig(id)` and a `HoundBone` map; `ArchetypeDef.rig` gains `'hound'` | `src/characters/rig.ts`, `archetypes.ts` | four legs |
| `HumanoidProportions` gains optional `torso`, `neck` (length multipliers) and `girth` (trunk hit radius multiplier), all default 1 | `src/characters/rig.ts` | the Lurker's long trunk and neck, the Bloater's barrel |
| `misprintRig(id)`: the 17 humanoid bones, then 5 more | `src/characters/rig.ts` | the second head and arm |
| `ArchetypeDef.atlas?` (texture size, default 1024) | `archetypes.ts`, `tools/bake/bake.ts` | the Misprint at 2048 |
| `Character.restoreLimb(bone)` | `src/characters/Character.ts` | the REPAIR winch regrows limbs |

Defaults leave every existing body exactly as it is. The animator for the hound (`HoundAnimator`, on the pattern of
`SkitterAnimator.ts`) is Neon's, lane N5b.

### Stand-in bodies for Stage 1

Until the real model lands, Neon spawns the body in the middle column with the proportions on the right, so hit zones,
reach and height already match.

| Id | Stand-in archetype | Proportions to force |
|---|---|---|
| `spitter` | `bomber` (its back tank stands in for the sac) | 0.98, 1.12, 1.06 |
| `hound` | `leaper`, held on all fours | capsule 1.9 m long, 0.5 m wide, 0.95 m tall |
| `butcher` | `brute` | 1.19, 1.5, 1.1 |
| `bloater` | `brute` | 1.05, 1.5, 0.9, trunk radius x2.3 |
| `clone_haywire` | `contractor` | 1, 1.04, 1 |
| `howler` | `husk` | 1.05, 0.74, 1.12 |
| `lurker` | `leaper` | 1.15, 0.66, 1.6 |
| `turned_bailiff` | `bailiff` | as baked |
| `damaged_titan` | `titan` with `hideLimb(HumanoidBone.foreArmR)` | as baked |
| `misprint` | `brute` | 1.3, 1.35, 1.2 |
| `remainder` | a grey cylinder: 11 m across to 4.5 m high, 7 m across to 25 m | - |

## 2. At a glance

| Id | Name | Height | Footprint (wide x deep), AI radius | Triangles | Texture | Rig | Weakspot key |
|---|---|---|---|---|---|---|---|
| `spitter` | Bile Spitter | 1.65 m hunched (rig 1.81 m) | 0.75 x 1.0 m, 0.5 m | 13,000 | 1024 | humanoid 0.98, 1.12, 1.06 | `sac` |
| `hound` | Graft-Hound | 0.95 m at the hump, 0.85 m shoulder | 0.5 x 1.9 m, 0.6 m | 10,000 | 1024 | `hound`, 21 bones | none (head) |
| `butcher` | Hook Butcher | 2.20 m | 1.15 x 0.8 m body, 1.9 m with cleaver and hook, 0.8 m | 16,000 | 1024 | humanoid 1.19, 1.5, 1.1 | `cleaverArm` |
| `bloater` | Vat Bloater | 1.95 m | 1.45 x 1.3 m barrel, 1.85 m across the arms, 0.85 m | 15,000 + 4 cysts of 700 | 1024 + 256 per cyst | humanoid 1.05, 1.5, 0.9, girth 2.3 | `cysts` |
| `clone_haywire` | Haywire Clone | 1.85 m | 0.6 x 0.4 m, 0.45 m | 14,000 | 1024 | humanoid 1, 1.04, 1 (the player's) | none (head) |
| `howler` | Static Howler | 1.94 m | 0.75 x 0.5 m with ribs, 0.45 m | 13,000 | 1024 | humanoid 1.05, 0.74, 1.12 | `speaker` |
| `lurker` | Pipe Lurker | 2.3 m if it stood; hangs 1.0 m below its perch | 2.0 x 0.6 m hanging, 0.5 m | 12,000 | 1024 | humanoid 1.15, 0.66, 1.6, torso 1.15, neck 1.8 | none (head) |
| `turned_bailiff` | Turned Bailiff | 1.92 m | 0.6 x 0.4 m, 0.45 m | 13,000 | 1024 | `bailiff` rig, unchanged | none |
| `damaged_titan` | Damaged Titan | 7.03 m, stacks to 7.98 m | 4.6 x 2.4 m, 2.4 m | 30,000 (no new bake) | as Titan | `titan` rig, unchanged | none new |
| `misprint` | Batch 7712-Ø, The Misprint | 2.40 m | 1.5 x 0.9 m, 2.0 m with the echo arm, 0.9 m | 26,000 | 2048 | `misprint`, 22 bones | `shutter` (on the winches) |
| winch x3 | `feed`, `repair`, `tether` | carriage 1.4 m tall, rail at 8.4 m | 2.6 x 1.6 m | 2,500 each | none | 4 moving parts | `shutter` |
| `remainder` | The Remainder | 25 m | base 11 m across, 16.6 m across the hoppers; arms sweep the floor to 15 m from the axis | 150,000 in all | about 40 MB | static column, 3 intake rigs, 2 rope-arm rigs of 13 bones | `maw`, `armSegment`, `core` |
| Bore Lid + 2 brakes | set piece | Lid 18 m across, 1.1 m thick | brake housing 2.7 x 2.2 x 2.0 m | 6,000 + 3,000 each | none | 2 leaves, 2 calipers | `brake` |

Bind-pose joint heights for the humanoids, in metres above the floor (x is the distance either side of the centre line):

| Id | Head top | Head | Neck | Chest | Hips | Shoulder x, y | Elbow x, y | Wrist x, y | Hip x, y | Knee y | Ankle y |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `spitter` | 1.81 | 1.59 | 1.50 | 1.23 | 0.95 | 0.22, 1.46 | 0.32, 1.16 | 0.41, 0.90 | 0.11, 0.90 | 0.47 | 0.06 |
| `butcher` | 2.20 | 1.93 | 1.82 | 1.49 | 1.15 | 0.36, 1.77 | 0.49, 1.40 | 0.59, 1.07 | 0.18, 1.09 | 0.57 | 0.07 |
| `bloater` | 1.94 | 1.70 | 1.61 | 1.31 | 1.02 | 0.32, 1.56 | 0.41, 1.29 | 0.49, 1.06 | 0.16, 0.97 | 0.50 | 0.06 |
| `clone_haywire` | 1.85 | 1.62 | 1.53 | 1.25 | 0.97 | 0.21, 1.49 | 0.31, 1.21 | 0.39, 0.96 | 0.10, 0.92 | 0.48 | 0.06 |
| `howler` | 1.94 | 1.70 | 1.61 | 1.31 | 1.02 | 0.16, 1.56 | 0.27, 1.23 | 0.37, 0.94 | 0.08, 0.97 | 0.50 | 0.06 |
| `lurker` | 2.31 | 2.04 | 1.86 | 1.49 | 1.12 | 0.15, 1.80 | 0.34, 1.28 | 0.48, 0.82 | 0.08, 1.06 | 0.55 | 0.07 |
| `turned_bailiff` | 1.92 | 1.68 | 1.59 | 1.30 | 1.01 | 0.19, 1.54 | 0.30, 1.25 | 0.38, 0.98 | 0.10, 0.96 | 0.50 | 0.06 |
| `misprint` | 2.41 | 2.11 | 1.99 | 1.62 | 1.26 | 0.35, 1.93 | 0.51, 1.49 | 0.63, 1.10 | 0.18, 1.20 | 0.62 | 0.08 |
| `damaged_titan` | 7.03 | 6.16 | 5.81 | 4.75 | 3.69 | 1.06, 5.64 | 1.51, 4.39 | 1.87, 3.27 | 0.53, 3.50 | 1.82 | 0.23 |

## 3. The seven new enemies

Each has: the look, the numbers, what can be hit and cut, where things attach, and the **animation contract**: what the
rig allows and which named moves Neon builds. Humanoids move through `HumanoidAnimator` as the cast does: one row in
`STYLES` (`src/characters/animation/styles.ts`), the existing `AnimAction` layers where they fit, and new named moves
where they do not. New move names are written in the `AnimAction` style (`camelCase`). Times are starting points for
Neon to tune; the model is built so the poses named here do not clip.

### 3.1 `spitter` — Bile Spitter

A vat-worker bent double under what has grown out of its back. Rubber apron and waders, a split respirator hood, a belly
swollen with tallow. Three sacs stand up the spine, the biggest between the shoulder blades and **higher than the head**,
so it shows from the front as well as from behind. A fourth sac hangs under the jaw: the glob comes from there.

| | |
|---|---|
| Size | rig 0.98, 1.12, 1.06 (1.81 m upright). It never stands upright: 1.65 m to the top of the big sac, head top 1.36 m |
| Footprint | 0.75 m wide, 1.0 m deep (it leans a long way forward). AI radius 0.5 m |
| Budget | 13,000 triangles, 1024 atlas. `weight` 0.35, stance `unarmed`, flesh stumps |
| Hit zones | the 17 humanoid capsules. `chest` capsule grows to radius 0.24 m at the back to cover the big sac |
| Cut | all the usual humanoid joints |
| Weakspot `sac` | socket `sac` on `chest` at (0, 0.28, -0.20), radius 0.22 m. Shortcut: region `chest`, from behind or above (`rearOnly` true, plus any hit landing above the shoulder line). Two smaller sockets `sacMid` (`spine`, radius 0.15) and `sacLow` (`hips`, radius 0.10) burst with it and are not weakspots themselves |
| Other sockets | `jawSac` on `head` (0, -0.10, 0.09): where the glob leaves and where the windup glow sits. `handL`, `handR`, `back`, `head` as standard |
| Palette | vat flesh, black rubber apron and waders, steel apron buckles. Sacs: `#ffc21e` at the core fading to `#8ed62c` at the rim, lit from inside, veins dark. Identity accent `#c4e02a` |
| Damage looks | `sac` burst: the three dorsal sacs are replaced by a torn crater (baked under them) and the glow goes out. The jaw sac stays |

Animation contract (Neon):

- `STYLES`: hunch 0.75, gazeLift 1.0, crouch 0.84, stance 1.15, armsOut 0.15, cadence 0.85, bounce 0.7, twitch 0.1.
- The head, neck and chest must keep the big sac clear: neck pitch back is limited to 0.5 rad so the skull never enters it.
- `spitLob` (1.3 s): 0 to 0.7 s the chest rears back 0.35 rad, the jaw sac swells (model blend `jawSwell` 0..1) and the
  dorsal sacs pulse brighter (`sacGlow`); mark `release` at 0.7 s, the chest snaps forward 0.5 rad and the head throws;
  0.7 to 1.3 s recover. Glob leaves from `jawSac`.
- `sacBurst` (0.6 s): the weakspot's death. Arches backward, arms thrown wide, falls forward. Replaces `deathStumble`.
- `perchIdle`: a loop for parapets and the Drop Shaft ledges (`drop_spitter_perch_1..3`): squatting, hands on the edge.
- Existing actions: `stagger`, `attackMelee` (a weak shove if cornered), `deathStumble`.

### 3.2 `hound` — Graft-Hound

A chimera-lab reject sewn from two animals that did not match. The front half is too big: a barrel chest, a hump of
grafted shoulder, and forelimbs that walk on their knuckles. The back half is lean and dog-jointed. A steel brace is
bolted along the spine across the join. The left flank is open to the ribs. The skull is long and carried low, the jaw
hangs, and both eyes burn crimson. A docked tail trails a feed hose.

| | |
|---|---|
| Size | 0.95 m at the hump, 0.85 m at the shoulder, head carried at 0.55 m. 1.9 m nose to rump, 0.5 m wide |
| Footprint | AI radius 0.6 m. It fits under a 1.1 m gap |
| Budget | 10,000 triangles, 1024 atlas. `weight` 0.15, flesh stumps |
| Rig | new `houndRig`, 21 bones, below |
| Hit zones | one capsule per bone, below. Regions reuse the humanoid words: forelimbs are arms, hind limbs are legs |
| Cut | `spine` (in half at the graft seam), `neck`, both `upper*` and `lower*` forelimb joints, both `thigh*` and `shin*` |
| Weakspot | none in `SUMP_WEAKSPOTS`. The head is its soft part (region `head`, no helmet) |
| Sockets | `bite` on `jaw` (0, -0.02, 0.20); `eyeL`, `eyeR` on `head` (+-0.05, 0.03, 0.16); `brace` on `chest` (0, 0.26, 0) |
| Palette | vat flesh in two shades that do not match across the seam (front `#8f9a96`, back `#a39a8c`), heavy black stitches, steel brace and bolts, ribs `#e8e2d0` in saturated red. Eyes `#ff2434`, lit. Identity accent `#ff2434` |

`houndRig`, faces +Z, positions are bind positions in metres:

| # | Bone | Parent | Bind position (x, y, z) | Region | Hit capsule (to, radius) | Joint |
|---|---|---|---|---|---|---|
| 0 | `pelvis` | root | 0, 0.64, -0.52 | abdomen | to +0.30 z, 0.16 | - |
| 1 | `spine` | 0 | 0, 0.64, -0.18 | abdomen | to +0.30 z, 0.18 | cut here; rides on `pelvis` |
| 2 | `chest` | 1 | 0, 0.66, 0.16 | chest | to +0.30 z, 0.27 | ball, cone 0.5, role spine |
| 3 | `neck` | 2 | 0, 0.72, 0.54 | head | to (0, -0.10, 0.26), 0.11 | cut here; rides on `chest` |
| 4 | `head` | 3 | 0, 0.60, 0.82 | head | (0, 0, 0.02) to (0, -0.05, 0.24), 0.11 | ball, cone 0.9, role head |
| 5 | `jaw` | 4 | 0, 0.53, 0.86 | head | to (0, -0.03, 0.20), 0.04 | hinge on X, 0 to 0.9 |
| 6 / 9 | `upperFL` / `upperFR` | 2 | +-0.17, 0.64, 0.30 | armL / armR | to (0.01, -0.30, -0.02), 0.085 | ball, cone 1.3, role leg; cut here |
| 7 / 10 | `lowerFL` / `lowerFR` | 6 / 9 | +-0.18, 0.34, 0.28 | forearmL / forearmR | to (0, -0.27, 0.08), 0.065 | hinge on X, 0 to 2.2; cut here |
| 8 / 11 | `pawFL` / `pawFR` | 7 / 10 | +-0.18, 0.07, 0.36 | forearmL / forearmR | to (0, -0.03, 0.10), 0.055 | rides on the lower limb |
| 12 / 16 | `thighBL` / `thighBR` | 0 | +-0.13, 0.62, -0.56 | legL / legR | to (0, -0.26, 0.14), 0.09 | ball, cone 1.2, role leg; cut here |
| 13 / 17 | `shinBL` / `shinBR` | 12 / 16 | +-0.13, 0.36, -0.42 | shinL / shinR | to (0, -0.16, -0.24), 0.055 | hinge on X, -2.2 to 0; cut here |
| 14 / 18 | `hockBL` / `hockBR` | 13 / 17 | +-0.13, 0.20, -0.66 | shinL / shinR | to (0, -0.17, 0.09), 0.04 | hinge on X, 0 to 1.8 |
| 15 / 19 | `pawBL` / `pawBR` | 14 / 18 | +-0.13, 0.03, -0.57 | shinL / shinR | none | rides on the hock |
| 20 | `tail` | 0 | 0, 0.72, -0.66 | abdomen | to (0, 0.04, -0.14), 0.05 | rides on `pelvis` |

Ragdoll bodies: `pelvis`, `chest`, `head`, the four upper and four lower limb bones (11 bodies). Everything else rides.
`RigDef.height` 0.95.

Animation contract (Neon, new `HoundAnimator`):

- Gaits by speed: `walk` (one foot at a time, under 2 m/s), `lope` (2 to 6 m/s), `gallop` (above 6 m/s, spine flexes: `spine`
  and `chest` pitch +-0.3 rad against each other, both hind paws land together). Feet are planted from root motion,
  as the humanoids' are.
- The forelimbs are built as arms: the elbow (`lowerF*`) bends **backward** (toward -Z), the knuckles bear weight.
  The hind limb has three joints: stifle forward, hock back. Do not straighten the hock past its hinge: it reads as a human leg.
- `lungeLow` (0.9 s): crouch 0.25 s (chest drops 0.2 m), mark `launch`, a flat 4 to 6 m leap with the forelimbs
  reaching and the jaw open 0.8 rad, mark `bite` on landing.
- `vaultCover`: the same leap shaped over a 1.1 m obstacle: forelimbs touch the top, hind limbs tuck.
- `biteHold` (loop): jaw locked, head shaking +-0.4 rad yaw at 5 Hz, hind limbs braced backward.
- `flinchSkid`: a hit at speed drops the chest and the forelimbs skid.
- `howlIdle`: head thrown back, jaw open; for pack barks.
- Deaths: `deathTumble` (at speed: forelimbs fold, it goes over its own head) and `deathDrop` (standing: hind limbs go first).
- With one forelimb gone it carries the chest low and runs three-legged; with both gone it pushes itself along on its chest with the hind limbs.

### 3.3 `butcher` — Hook Butcher

The biggest thing on the rendering floor before the Juggernauts. A bull-necked brute in a floor-length rubber apron, its
head set low between its shoulders behind a riveted steel muzzle plate. **Its right forearm is a cleaver**: the blade
starts at the elbow, 0.85 m long and 0.36 m deep, joined to the arm by a steel collar that glows where the graft runs
hot. A chain is wound round the left forearm and ends in a meat-hook on a slack loop.

| | |
|---|---|
| Size | rig 1.19, 1.5, 1.1: 2.20 m. Shoulders 1.15 m across; 1.9 m across the cleaver and the hook |
| Footprint | AI radius 0.8 m, contact radius 0.6 m |
| Budget | 16,000 triangles, 1024 atlas. `weight` 0.75 (footsteps shake the camera), stance `heavy`, flesh stumps |
| Hit zones | the 17 humanoid capsules. The cleaver is one more capsule on `foreArmR`, elbow to blade tip, radius 0.12 m: rounds that hit the flat of the blade spark and do no damage (Neon's rule); the collar is the way in |
| Cut | all the usual joints **except** `foreArmL`: the chain is wound there and the hook must keep its anchor. `foreArmR` is the weakspot's cut |
| Weakspot `cleaverArm` | socket `cleaverArm` on `foreArmR` at the elbow (0, -0.04, 0), radius 0.14 m. Shortcut: region `forearmR`. When its pool empties the joint is cut at the elbow and **the whole blade comes off as the severed limb** (it is baked on `foreArmR` and `handR`). The heavy cleave then does half damage |
| Other sockets | `hookGrip` on `handL` (the hook rests here); `chainAnchor` on `foreArmL` (0, -0.12, 0): the chain's fixed end; `bladeTip` on `handR` (0, -0.62, 0) for the swing trail |
| Props | `butcherHook` (700 triangles, 256 atlas), a baked prop on `hookGrip`. In flight it leaves the hand; the chain between `chainAnchor` and the hook is drawn at run time by Neon (an effect, up to 9 m) |
| Palette | vat flesh, black rubber apron with a grey wear line at the knees, dark works steel for blade, muzzle, collar and hook, a worn bright edge on the blade. Collar glow `#ff7a1a` as three thin rings. Identity accent `#ff7a1a` |
| Damage looks | cleaver off: stump cap at the right elbow, collar torn open. Apron takes wound paint like skin |

Animation contract (Neon):

- `STYLES`: hunch 0.3, crouch 0.92, stance 1.35, armsOut 0.6, cadence 0.85, bounce 1.15, armLift 0.1.
- **The right forearm and hand are one rigid blade.** Never bend `handR`, never twist `foreArmR` about its length: the
  blade edge faces down and forward in bind (edge toward +Z). Swings come from the shoulder and the trunk.
- Carried low, the blade tip is 0.6 m off the floor. A swing below hip height needs the trunk to lean or it cuts the floor.
- `cleaveOverhead` (1.5 s): windup to 0.8 s (blade above the head, trunk leaning back 0.3 rad), mark `hit` at 1.0 s,
  the blade buries in the floor until 1.5 s (a window to shoot the collar).
- `cleaveSweep` (1.2 s): a flat right-to-left sweep at chest height, mark `hit` at 0.7 s.
- `hookWindup` (0.9 s): the left arm circles the hook twice overhead: the tell. Mark `throw` at 0.9 s.
- `hookThrow` (0.35 s) then `hookHaul` (loop): left arm straight out, then hand-over-hand backward steps while the chain is taut.
- `hookMiss` (0.8 s): the chain is dragged back along the floor.
- `armLost` (1.1 s): staggers, stares at the stump, roars. After it, `cleaveSweep` becomes a left-arm chain lash (`chainLash`).
- Existing actions: `roar`, `stagger`, `deathStumble`.

### 3.4 `bloater` — Vat Bloater

A body the vat kept feeding. The trunk is a barrel 1.45 m across with a small head sunk into the top, short thick legs,
and arms pushed out sideways by the bulk. The skin is stretched thin and veined. **Four brood cysts** bulge from the
front and sides, each a translucent amber dome with a live Skitter folded inside: you can see its legs move and its red
eye. Smaller cysts break the outline all round.

| | |
|---|---|
| Size | rig 1.05, 1.5, 0.9, `girth` 2.3: 1.95 m. Barrel 1.45 m wide, 1.3 m deep; 1.85 m across the arms |
| Footprint | AI radius 0.85 m, contact radius 0.7 m. `mass` near 1: it blocks a corridor |
| Budget | 15,000 triangles and a 1024 atlas for the body; each brood cyst is a prop of 700 triangles with a 256 atlas |
| Hit zones | the 17 humanoid capsules, with `hips`, `spine` and `chest` at radius 0.52, 0.62 and 0.50 m (that is `girth`) so the whole barrel takes hits |
| Cut | `neck`, both `upperArm`, both `foreArm`, both `shin`. **Not** `spine` and not the thighs: it does not come apart at the middle, it pops |
| Weakspot `cysts` | four sockets, each with a removable prop `bloaterCyst`: `cyst1` on `chest` (-0.30, -0.10, 0.42), `cyst2` on `spine` (0.33, 0.05, 0.50), `cyst3` on `hips` (-0.10, 0.02, 0.52), `cyst4` on `hips` (0.40, -0.12, 0.40); radius 0.20, 0.20, 0.17, 0.13 m. Shortcut: regions `chest` and `abdomen` from any side. This is the hazard, not a reward: a kill through these regions pops the cysts and each socket is where one Skitter is born. A clean head kill, fire or heavy gibbing does not |
| Other sockets | `mist` on `spine` (0, 0.1, 0): centre of the toxic cloud. Standard hand, back and head sockets |
| Palette | vat flesh stretched pale (`#a8b0aa`), blue-grey veins, stretch marks in raw red. Cyst membrane `#ffb84a` at 60% opacity over a lit core `#fff0c4`; the Skitter inside is a dark shape with one `#ff2030` eye. Identity accent `#ffb84a` |
| Damage looks | three cyst states, swapped per socket: `whole`; `popped` (prop removed, a wet crater baked under it shows, a Skitter leaves); `cooked` (fire or a clean kill: the membrane goes opaque grey-black and sags, nothing leaves). Body: the usual wounds; at half health the belly skin splits along baked seams (blend `split` 0..1) |

Animation contract (Neon):

- `STYLES`: hunch 0.12, crouch 0.95, stance 1.7, armsOut 0.9, cadence 0.6, bounce 1.5, twitch 0.25, armLift 0.25.
- The arms cannot cross the body: shoulder reach inward stops at 0.3 rad or the hands sink into the barrel. The thighs
  swing outward round the belly (a waddle), never straight forward.
- Each cyst prop has its own small motion: `cystTwitch(i, amount)` on the model shakes the Skitter inside. Run it harder as the Bloater gets close.
- `bellySlam` (1.4 s): rears back 0.25 rad to 0.7 s, mark `hit` at 0.9 s as it falls forward on its front, 0.5 s to push up.
- `popWindup` (0.5 s): when a pop is certain (dead through the torso), it clutches the belly and swells (blend `swell` 0..1); mark `pop`.
- `deathClean` (1.2 s): the head kill. Drops to its knees and settles forward; cysts go `cooked`.
- Existing actions: `stagger` (it barely moves: scale the action to 0.4), `roar`.

### 3.5 `clone_haywire` — Haywire Clone

You, printed badly and thrown away. It is the Contractor's body and kit exactly (`contractor` builder: slim carrier,
helmet, the same build), then ruined: vat-stained, the carrier hanging open, the left pauldron gone, raw print-muscle
showing on the left arm and neck, three **print sprues** still standing on the spine, torn straps hanging from the belt,
and the batch stencil `7712-` with a different number on each one. Its head lolls to one side.
**The goggles are the player's twin crimson lenses, lit, the brightest thing on it**; the left lens flickers.

| | |
|---|---|
| Size | rig 1, 1.04, 1: 1.85 m, the player's own proportions. It must not be made bigger or more monstrous: the horror is that it is you |
| Footprint | AI radius 0.45 m |
| Budget | 14,000 triangles, 1024 atlas. `weight` 0.2. Flesh stumps |
| Hit zones | the 17 humanoid capsules, unchanged |
| Cut | all the usual joints |
| Weakspot | none in `SUMP_WEAKSPOTS`. Head as usual |
| Sockets | standard `handR`, `handL`, `back`, `hip`, `head`; `goggles` on `head` (0, 0.075, 0.10) for the lens flare and the flicker; `sprue1..3` on `chest`/`spine` (cosmetic sparks) |
| Props, two kits | **burst**: `smg` on `handR` (existing prop, dressed broken), stance `rifle`. **lunge**: new prop `rebar` on `handL` (1.25 m of bent bar, 300 triangles, vertex colour), stance `unarmed` |
| Batch number | the stencil's last three digits are a per-instance value (0 to 999) drawn from a baked digit strip, so no two in a room match. The Vat Gallery's hanging clones (lane F9) are this model at LOD 1 in a fixed pose on a hook through `back` |
| Palette | the Contractor's own: sleeve `#141518`, carrier polymer `#4a4e55`, carbon `#26282c`; over it tallow drips `#d9cf9e`, vat stain as a dark tide line at the chest, raw muscle on the left arm. Goggles `#ff2a22`, the game's Bureau red. Identity accent `#ff2a22` |

Animation contract (Neon):

- `STYLES`: hunch 0.2, crouch 0.9, stance 0.85, armsOut 0.25, cadence 1.35, bounce 1.3, twitch 0.6. The head carries a
  constant 0.3 rad roll to its right, added after the gaze.
- Movement should be the player's moves done wrong: `twitchSprint` is a run that drops frames (hold a pose for 2 frames
  every 0.4 s), with one shoulder leading.
- `glitchFreeze` (0.3 to 0.6 s): everything stops mid-stride, the head snaps upright, then it goes on. Use it when it first sees the player.
- `burstFire` (burst kit, 0.8 s): the gun arm fires from the hip, off line, recoil walking the muzzle up; mark `shot` x3.
- `rebarLunge` (lunge kit, 1.0 s): arm drawn back to 0.4 s, mark `hit` at 0.6 s, overbalances forward.
- `slideWrong` (0.9 s): a copy of the player's slide that ends face down. Optional, for the Vat Breach floor.
- `dormantStand` (loop): for the Throat: upright, arms slack, head down, goggles dim (`gogglesLevel` 0.2). `wake` (0.4 s) brings it out.
- Existing actions: `shoot`, `attackMelee`, `stagger`, `deathStumble`.

### 3.6 `howler` — Static Howler

A starved body whose chest has been levered open: five ribs a side stand **outward** like the bars of an opened cage, and
the chest between them is raw. Where the jaw was, a cracked Bureau PA horn is bolted through the cheeks: a flared
rectangular bell 0.49 m wide, wider than the skull, with a cable running down into the chest. The eye sockets stare over
its rim. Long thin arms, long fingers.

| | |
|---|---|
| Size | rig 1.05, 0.74, 1.12: 1.94 m. 0.75 m across the ribs |
| Footprint | AI radius 0.45 m |
| Budget | 13,000 triangles, 1024 atlas. `weight` 0.1. Flesh stumps |
| Hit zones | the 17 humanoid capsules. The `head` capsule grows to radius 0.20 m to cover the horn |
| Cut | all the usual joints. The ribs are rigid on `chest` and do not come off alone |
| Weakspot `speaker` | socket `speaker` on `head` at (0, -0.02, 0.16), radius 0.20 m. Shortcut: region `head`, from any side. Emptying the head pool **bursts the horn**: that ends the shriek and its buff |
| Other sockets | `shriek` on `head` (0, -0.02, 0.34): the mouth of the bell, where the wave starts; standard hands, back, head |
| Palette | vat flesh thin and grey over blue shadow, ribs `#e8e2d0`, open chest saturated red. Horn in Bureau grey paint `#4a4e55` chipped to steel, a faded stencil band, a crack across the bell. Weakspot glow: the driver coil deep in the throat, `#ffb040`, dim at rest and bright when it shrieks. Identity accent `#cfeaff` (pale static arcs across the horn's rim when it is charging) |
| Damage looks | `speaker` burst: the bell is torn into three petals, the coil dark, sparks; the head under it is gone with it (it uses the head stump) |

Animation contract (Neon):

- `STYLES`: hunch 0.4, gazeLift 1.0, crouch 0.92, stance 0.9, armsOut 0.45, cadence 0.95, bounce 0.9, twitch 0.35.
- The horn is rigid on `head`. The neck may pitch back 0.8 rad (the shriek pose) and forward only 0.2 rad, or the bell
  sinks into the open chest. The ribs are rigid on `chest`: the upper arms must stay 0.25 rad off the body or they pass through them.
- `shriekWindup` (1.1 s): the tell. Feet plant wide, arms spread and shake, the chest heaves three times, the coil
  brightens (`coilLevel` 0 to 1), static arcs gather on the rim.
- `shriek` (loop, up to 2.5 s): head thrown back 0.7 rad, the bell shuddering at 14 Hz, ribs flexing outward (blend
  `ribFlare` 0..1); mark `wave` at the start and every 0.5 s.
- `shriekCut` (0.5 s): interrupted by a stagger: the head snaps down, a hand goes to the horn.
- `silenced` (0.9 s): the horn bursts and it lives on a moment: hands to the wreck of its face, then `deathStumble`.
- Existing actions: `attackMelee` (a clawing swipe), `stagger`, `deathStumble`.

### 3.7 `lurker` — Pipe Lurker

Long, pale and nearly hairless, built to hang. The trunk and neck are stretched, the arms reach past the knees, fingers
and toes are long enough to close round a pipe. It clings with its belly to the ceiling, so **its back faces the floor**:
that is where the one strange thing about it shows. Fine **golden-white filaments** run under the skin along the spine,
from the pelvis to the skull, with short branches at each vertebra, pulsing slowly. Nothing else in the works has them.

| | |
|---|---|
| Size | rig 1.15, 0.66, 1.6, `torso` 1.15, `neck` 1.8: 2.31 m if it stood, arm span 2.6 m. Hanging it is 2.0 m long and reaches 1.0 m below its perch, head lowest |
| Footprint | AI radius 0.5 m on the floor. On a perch it needs a 2.2 x 0.8 m clear patch of ceiling and 1.2 m of air below |
| Budget | 12,000 triangles, 1024 atlas. `weight` 0.03. Flesh stumps |
| Hit zones | the 17 humanoid capsules at radius x0.8 (it is thin) |
| Cut | all the usual joints. Cutting a gripping limb while it hangs makes it swing; two gone and it falls (Neon's rule) |
| Weakspot | none in `SUMP_WEAKSPOTS`. Head as usual. The filaments are **not** a weakspot: they are a story clue |
| Sockets | `gripL`, `gripR` on the hands and `toeL`, `toeR` on the feet: the four points pinned to a perch; `tendril` on `head` (0, -0.03, 0.12): where the snare leaves; `filament0..5` down the spine for the pulse |
| Palette | skin `#c9cdc6`, paler than every other Tallow body, almost no blood on it; dark at the fingertips. Filaments `#ffe6a0`, emissive but thin (1 to 2 texels) and low: strength 0.35 at rest, 1 for a moment when it strikes, and they **stay lit for 3 s after it dies**. Identity accent `#ffe6a0` |
| Damage looks | usual wounds. Opened along the back, the filaments show as bright threads in the wound |

Animation contract (Neon):

- `STYLES` (floor): hunch 0.7, gazeLift 1.0, crouch 0.6, stance 1.3, armsOut 0.5, cadence 1.1, bounce 0.5, twitch 0.05.
  On the floor it goes on all fours, hands leading; it stands only to strike.
- Hanging poses pin the four grip sockets to the perch and let the trunk sag between them: the pelvis and chest hang
  0.45 m below the perch, elbows and knees lower still (0.7 m). **The neck bends backward** up to 1.4 rad so the face
  looks at the floor.
- `clingIdle` (loop): slow breathing, the head tracks the player without the body moving.
- `clingCrawl` (loop): hand over hand, opposite hand and foot together, 1.5 m/s along a perch line. If the nav cannot
  do ceilings, it only uses the fixed perches `lurker_perch_1..4` and never crawls.
- `dropSilent` (0.8 s): feet let go first, it swings on its hands, lets go, lands in a crouch behind its target with no
  roar. Marks `release`, `land`.
- `snareSpit` (1.0 s, hanging): the head rears back to 0.5 s, mark `spit` at 0.6 s from `tendril`.
- `strike` (0.7 s, floor): rises to full height and rakes down with both hands; mark `hit` at 0.4 s.
- `reclimb` (1.4 s): jumps to a perch within 3.2 m and pulls up.
- `deathFall` (hanging): one hand holds for 0.5 s, then it drops as a ragdoll.

## 4. Two variants on bodies the game already has

### 4.1 `turned_bailiff` — Turned Bailiff

A man of the 14th Recoveries the works got to. Same rig as `bailiff` (1.04, 0.92, 1.02, 1.92 m), so every Bailiff
animation and prop fits. It is a new bake of the same builder (`tools/bake/archetypes/bailiffs.ts`) with these edits:

- the visor split across, one half missing, the face behind it pale;
- **tallow growth** climbing the left side of the neck and shoulder (cream lumps and a drip down the carrier);
- the Bureau stripe on the chest dull and dark (`#8a1d24`, emissive 0: a living Bailiff's is lit);
- the shoulder beacon still on, cold white `#e2f5ff`, flickering: the same lamp the player watched fall in the Drop Shaft;
- one shoulder dropped, the right arm hanging.

| | |
|---|---|
| Budget | 13,000 triangles, 1024 atlas. Loaded on request, like `bailiff` |
| Hit zones, cut | as `bailiff` |
| Weakspot | none |
| Sockets | standard; `beacon` on `chest` (0.19, 0.22, 0.03) |
| Kit | its rifle, fitted with `library.arm` as allies are, but carried by the sling in the left hand, muzzle dragging |
| Animation (Neon) | `STYLES`: hunch 0.45, crouch 0.9, cadence 0.8, twitch 0.3. `dormantStand` and `wake` as the Haywire Clone's, for the Throat. It still raises the rifle and fires badly (`shoot`), then clubs with it (`attackHeavy`) |

Friendly-fire note for Neon: allies read red over a body as hostile. A Turned Bailiff must take the hostile crosshair, not the green one.

### 4.2 `damaged_titan` — Damaged Titan

The existing `titan` (3.8, 1.4, 1.18: 7.03 m to the crown, 7.98 m to the tallest smokestack), at 60% health, **with its
right arm, the cannon arm, gone at the elbow**. No new bake.

- Spawn `titan`, then `hideLimb(HumanoidBone.foreArmR)`: the cut is at the elbow, so it keeps its right pauldron and
  upper arm and the outline stays a Titan's. The machine stump cap sparks (`stumps: 'machine'`). The left arm's forge hammer is untouched.
- Dress at spawn: `setBurn(0.35)` on the right side, about ten paint wounds, three hanging cable props on the stump
  (`titanStumpCables`, 400 triangles, lane F9), and one `titanHoistShackle` (600 triangles) on the `back` socket:
  the ring the rendering hook holds it by at `press_titan_hook` before it is dropped.
- With no cannon, its beam is the only ranged attack left (Neon's rule). The reactor in the chest and the eye bar keep
  their furnace orange (`#ff5a1e`); it is the Press Hall's only bright light.
- New moves it needs (Neon, on `HumanoidAnimator`): `hangLimp` (loop, held by the shackle 18 m up, legs and hammer
  swinging), `dropLand` (1.6 s: falls, lands on both feet and the hammer, mark `impact`), `stumpSwing` (it tries to
  aim the missing cannon, looks at the stump, then switches to the hammer: once, as a tell that the arm is gone).

## 5. The two new bosses

Fable builds these models **and animates them**. Neon's boss logic never poses a bone: it calls a named move and
reads back how long it lasts and when its marks fall. Each boss gets one file of shared timings, on the pattern of
`TIMING` in `src/allies/tiamat/anim.ts`, so a hit lands on the frame the picture shows it.

| Boss | Fable's files | Neon's file | Timings |
|---|---|---|---|
| The Misprint | `src/enemies/misprint/model.ts`, `anim.ts`, `winch.ts` | `src/enemies/misprint/controller.ts` | `MISPRINT_TIMING` in `anim.ts` |
| The Remainder | `src/enemies/remainder/model.ts`, `anim.ts`, `lid.ts` | `src/enemies/remainder/controller.ts` | `REMAINDER_TIMING` in `anim.ts` |

The call is the same for both: `anim.play(move, opts?)` returns the duration in seconds; `anim.onMark(fn)` reports each
mark by name as it passes; `anim.is(move)` says what is playing. Boss move names are `snake_case`, like TIAMAT's.

### 5.1 `misprint` — Batch 7712-Ø, "The Misprint"

A print-run of the Contractor that never came apart. The main body is a heavy, wrong-sized copy of you, 2.40 m tall.
Fused to its left shoulder, **out of register up and to the side like a badly printed page**, is the start of a second
copy: a second head, a second shoulder and one stunted arm. A stapled seam runs from the left shoulder to the right hip
where the two prints overlap, and it bleeds. The right arm is too long and its fist drags by the knee. The main head
wears the goggles **shattered**: one lens lit crimson, the other a broken socket. The echo head has one dim lens.
The stencil on the chest reads `7712-Ø`.

It does not stand by itself. Three lines come down from three winches on the crane rail and go into its back.

| | |
|---|---|
| Size | rig 1.3, 1.35, 1.2: 2.40 m. Shoulders 1.5 m across; 2.0 m across the echo arm |
| Footprint | AI radius 0.9 m, contact radius 0.7 m |
| Budget | 26,000 triangles, one 2048 atlas pair. `weight` 0.8. Flesh stumps |
| Rig | `misprintRig`: bones 0 to 16 are the humanoid's, so `HumanoidAnimator` walks it. Then, offsets in metres at final size: 17 `echoNeck` (parent `chest`, at 0.26, 0.39, -0.03 from it), 18 `echoHead` (parent 17, 0.03, 0.10, 0.01), 19 `echoUpperArm` (parent `chest`, 0.40, 0.43, -0.04), 20 `echoForeArm` (parent 19, 0.26, 0.13, 0), 21 `echoHand` (parent 20, 0.16, -0.26, 0.03). 22 bones |
| Hit zones | the 17 humanoid capsules, plus `echoHead` (region `head`, radius 0.12 m), `echoUpperArm` (region `armL`, 0.07 m) and `echoForeArm` (region `forearmL`, 0.055 m) |
| Cut | both `upperArm`, both `foreArm`, both `shin`, and `echoUpperArm`. Not `spine`, `neck` or the thighs while a winch lives: the REPAIR winch regrows what is cut (`restoreLimb`). Once all three winches are down, everything can be cut |
| Weakspot | **none on the body.** Its three weakspots are the winch shutters (`shutter`), below |
| Sockets | `cableFeed` on `neck` (0, 0.03, -0.09); `cableRepair` on `spine` (0, 0.10, -0.17); `cableTether` on `chest` (0, 0.26, -0.22): a steel harness ring between the shoulder blades; `goggles` on `head` (0, 0.10, 0.13); `echoEye` on `echoHead`; standard `handL`, `handR`; `echoHand` |
| Palette | the Contractor's kit, torn and outgrown: sleeve `#141518`, split carrier `#4a4e55`; vat flesh and raw print-muscle between; the seam in black staples over saturated red. Goggles `#ff2a22`: the lit lens is the brightest point on it. Identity accent `#ff2a22` |
| Damage looks | four steps by health, painted and baked: 100% whole; 75% the seam opens to the ribs; 50% the carrier falls away, the echo arm hangs; 25% the echo head lolls, the lit lens flickers. A regrown limb comes back paler and wet for 10 s |

**The three winches** (`MISPRINT_WINCHES`: `feed`, `repair`, `tether`; anchors `winch_feed`, `winch_repair`, `winch_tether`):

| | |
|---|---|
| Size | carriage 2.6 m long, 1.6 m wide, 1.4 m tall, riding under the crane rail on four wheels. Rail underside at 8.4 m in a 10 m hall, so the carriage hangs from 7.0 to 8.4 m |
| Budget | 2,500 triangles each, no texture (`ModelBuilder`, vertex colour). Bevelled plate, chamfered corners, a stencilled name on both long sides |
| Parts that move | the carriage along the rail; the drum inside; the roll shutter; a warning lamp |
| Weakspot `shutter` | a roll shutter 1.5 m wide and 0.75 m tall on the carriage's floor-facing front. Shut, it is plain armour and rounds spark off it. Open, it shows the drum, lit amber (`#ffad2a`) through the slats: that is the 700-health target. Hit sphere radius 0.6 m at the shutter's centre |
| States | `shut`, `open`, `destroyed` (shutter blown out, drum seized and smoking, the carriage sags on one wheel, its line falls) |
| Tell them apart | by the line and by the stencil. **FEED**: a fat ribbed hose that swallows in bulges, a ring of clone hooks under the carriage. **REPAIR**: a bundle of thin white filaments and two jointed needle arms. **TETHER**: one steel cable and a heavy hook block |
| Lines | each line is drawn by `winch.ts` from the carriage to its socket on the boss, with slack. Feed hose 0.17 m thick, repair filaments 2 cm each, tether cable 6 cm |

Winch moves (Fable): `winch_track` (follows the boss along the rail), `winch_shutter_open` (0.6 s), `winch_shutter_close`
(0.6 s), `winch_reel_in`, `winch_pay_out`, `winch_strain` (the drum labours, lamp flashing), `winch_destroyed` (1.2 s,
mark `line_falls`).

**Misprint moves (Fable builds every one; Neon calls them by name):**

| Move | Length | Marks | What it shows |
|---|---|---|---|
| `hang_idle` | loop | - | slung under the rail, toes dragging, the echo arm picking at the seam |
| `drop_in` | 3.0 s | `feet_down` 2.2 | the intro: lowered out of the dark on all three lines, head hanging, then it looks up and the one lens lights |
| `walk`, `run_lope` | loop | footsteps | `HumanoidAnimator` locomotion under the boss's own upper-body layer: lopsided, the long arm swinging, lines trailing |
| `fist_drag_swing` | 1.3 s | `hit` 0.7 | the long right arm comes round low in a full swing |
| `overhead_double` | 1.6 s | `hit` 0.9, `hit2` 1.15 | both main arms down together, then the echo arm a moment late |
| `echo_grab` | 1.0 s | `grab` 0.5 | the stunted arm snatches at close range and holds |
| `throw_held` | 0.9 s | `release` 0.4 | throws what `echo_grab` caught |
| `goggle_flare` | 0.8 s | `flash` 0.5 | the tell before a rush: head forward, the lit lens blazes |
| `feed_call` | 2.0 s | `drop` 1.2 | arms raised to the FEED winch; the hose swallows three times; clones fall |
| `repair_stitch` | 2.4 s | `healed` 2.0 | kneels; the needle arms come down the filaments and sew the seam shut |
| `regrow_arm_l`, `regrow_arm_r`, `regrow_leg_l`, `regrow_leg_r`, `regrow_echo` | 1.4 s | `whole` 1.2 | the stump swells and the limb pushes out, pale and wet |
| `sling_windup` | 0.9 s | `taut` 0.9 | the tether goes tight, it is lifted onto its toes, arms back |
| `sling_fly` | loop | - | swung down a conveyor lane, legs trailing |
| `sling_land` | 0.8 s | `impact` 0.15 | lands on both fists, skids |
| `stagger_heavy` | 1.1 s | - | a hard stagger: it swings on its lines instead of falling |
| `collapse` | 1.5 s | `down` 1.0 | health step reached: it goes slack and hangs by the lines, knuckles on the floor. The nearest shutter opens now |
| `haul_up` | 1.8 s | `up` 1.5 | the winches reel it back onto its feet; the shutter closes |
| `winch_cut_feed` | 1.4 s | - | the hose rips out of the neck, spraying; it claws at the hole |
| `winch_cut_repair` | 1.4 s | - | the filaments whip free; the seam tears open again |
| `winch_cut_tether` | 1.6 s | `falls` 0.5 | it drops, lands badly, and from now walks unslung: lower, wider |
| `unslung_idle`, `unslung_walk` | loop | footsteps | after the tether is cut: knuckle-walking, the echo arm reaching |
| `death_unregister` | 3.2 s | `split` 1.8, `still` 3.0 | the death, with all lines gone: the seam gives and the two prints come apart; the echo slides off the shoulder; the main body kneels and the last lens goes out |

### 5.2 `remainder` — The Remainder

Not a creature that walked in: **the old render column of the Kettle, buried in everything it was fed.** Under the mass
is plain works steel, a digester tower 25 m tall with ring flanges, a ladder, a collector crown and a flue. Over it, fused
bodies climb in drapes, with arms and legs standing out of the outline all the way up. It does not move from
`remainder_column`. It is 25 m of a 30 m cavern.

The parts, bottom to top:

| Part | Where | Size | What it is |
|---|---|---|---|
| Skirt | 0 to 4.6 m | 11 m across at the floor, tapering to 7.2 m | steel skirt under the thickest mass |
| **3 Intakes** | on the skirt, 120 degrees apart, facing `intake_1`, `intake_2`, `intake_3` | each a hopper 4.6 m wide and 4.3 m tall whose lip stands 8.3 m from the axis; mouth 3.6 m wide, 3.3 m tall | the column's old feed hoppers. The grinder rollers inside have become jaws: two steel drums with teeth, wrapped in tissue |
| Scab plates | on the skirt and lower shaft, up to 9 m | 12 plates, each about 2.4 x 1.8 m | tallow armour it grows while it is fed |
| Shaft | 4.6 to 16 m | 7 m across, flanges at 4.6, 8.4, 12.2 and 16 m | steel, half hidden. Two old crane davits at 14 m, on opposite sides |
| **2 Corpse-Rope Arms** | rooted on the davits at 14 m, 3.4 m from the axis | **18 m long**, 12 segments of 1.5 m, 1.4 m thick at the root and 0.72 m at the tip | the crane's hoist cables, wound with the dead. A steel knot shows between segments. Each ends in the crane's clamshell grab, 1.8 m across |
| Collector crown | 16 to 23 m | flares to 9 m across at 18.5 to 20.6 m | flaps of mass folded over it until phase 3 |
| **Core** | centre of the crown, 19.4 m | a pressure vessel 2.9 m across in a caged sight-glass 4 m across | the one warm light in the room |
| Flue | 23 to 25 m | 3 m across | ragged top, reaching for the Bore |

Reach, for the map and the camera: an arm rooted 14 m up and 18 m long touches the floor out to **14.7 m from the axis**
and sweeps at knee height to about 15 m. The Kettle is 36 m in radius, so the outer 21 m is out of its reach. An arm
pointed straight up reaches 32 m: that is how one braces the Lid (this sheet takes the Lid's underside as **30 m** above the
floor; the Kettle map plan fixes the real number, and the arm length follows it, not the other way round).

| | |
|---|---|
| Budget | 150,000 triangles on screen at most: column in 5 stacked sections of 14,000; 3 intakes of 8,000; 2 arms of 16,000 (12 segments of 1,200 and a grab of 1,600); core 4,000; 12 plates of 600; damage pieces swap in, they do not add |
| Texture | about 40 MB in all. The column carries vertex colour and one tiling 512 biomass detail texture (no unique atlas: it is too big for one). One 1024 atlas pair is shared by the three intakes (one mesh, three instances), one 1024 pair by all arm segments (three segment shapes), one 512 pair for the core |
| Build | the column sections are static meshes with static colliders. Bake offline through `tools/bake` as props at 5 cm voxels, or build with `ModelBuilder`: lane F11 chooses after the Stage 1 greybox test; the budget holds either way |
| Intake rig | per intake, 5 bones: `hopper` (fixed), `lipUpper`, `lipLower` (the gape), `drumUpper`, `drumLower` (they turn) |
| Arm rig | `ropeArmRig`, 13 bones: `seg00` to `seg11` in a chain, each 1.5 m along +Z from its parent, ball joints with a 0.6 rad cone, then `grab` with two jaw hinges. Authored along +Z from the root socket `armRootL` or `armRootR` on the column. The arm follows a curve of four control points; a move is a track of those points |
| Hit zones | not `GoreRegion`s: the boss has its own named zones. `maw` x3: a sphere of radius 1.6 m in each mouth. `plate`: each scab plate, a box. `armSegment` x24: one capsule per segment, radius 0.70 m at the root down to 0.36 m at the tip. `core`: a sphere of radius 1.45 m at (0, 19.4, 0). `body`: all the rest, which only bleeds |
| Weakspot `maw` | socket `maw1..3` on each intake's `hopper`, 1.9 m up, 7.6 m from the axis. Open to damage only while that intake gapes (its `intake_gape` to `intake_swallow`). Lit amber from inside the throat (`#ffad2a`) while open, dark while shut |
| Weakspot `armSegment` | every one of the 12 segments of each arm, sockets `armL_00..11`, `armR_00..11`. Damage pools per arm; the arm is cut **at the segment that took the most**. The exposed steel knot at each segment's root glints so the player reads where one bundle ends |
| Weakspot `core` | socket `core` on the column. Caged and hidden under the crown flaps until phase 3. Colour `#ffe6a0` to white: **the Seraphim's gold**, the same as the Lurker's filaments, and the only large gold light in the mission before the reveal |
| Other sockets | `armRootL`, `armRootR`; `grabL`, `grabR` (what a grab holds); `plate_0..11`; `flue` (top, for the Bore airstrike's hit); `voice` at 12 m on the side facing the entry (where its speech seems to come from) |
| Palette | steel `#2a2f36` and `#59636e`; mass in vat flesh, tallow cream and raw red, darkest at the floor and palest at the crown; scab plates `#cfd4c2`, hard and matt; limbs standing out of the surface are whole and readable (an arm, a boot, a Bureau sleeve, a Holdfast coat: the two kinds of inventory the Notice names) |

**Damage states the model can show** (Neon sets them; Fable builds each look):

| State | Values | What shows |
|---|---|---|
| `plates` | 0 to 12 | how many scab plates stand. They grow in from the skirt upward as it is fed |
| each intake | `shut`, `gaping`, `chewing`, `choked`, `broken` | `choked`: fed an intact Bomber tank, the throat bulges for 2 s and the hopper's side blows out. `broken`: lips torn back, drums jammed, throat dark, bleeding down the skirt |
| each arm | `folded`, `whole`, `cut_n` (n = 1 to 11), `dead` | `cut_n`: a stump of n segments that still swings; the tail falls as a physics chain (at most 12 bodies an arm) and settles into a heap of the dead after 6 s |
| crown | `closed`, `open` | `open`: the flaps peel back off the core |
| core | `caged`, `cracked_1`, `cracked_2`, `burst` | one step per Bore airstrike, or by damage |
| phase | `receiving`, `arrears`, `open_lid`, `dead` | sets the idle, the breathing rate and how much of the steel shows through |
| `dead` | - | the mass sloughs off; **the steel column stays standing**, dark, as the set for `seraphim_hack` |

**Remainder moves (Fable builds every one; Neon calls them by name):**

| Move | Length | Marks | What it shows |
|---|---|---|---|
| `idle_breathe` | loop | - | the whole mass rises and falls 0.15 m; limbs in it stir. Rate set by phase |
| `wake` | 4.0 s | `first_gape` 3.0 | the intro: what looked like a wall of the dead breathes in, and the first intake opens |
| `intake_gape` (1 to 3) | 1.0 s | `open` 0.8 | lips fold back, the drums start to turn, the throat lights |
| `intake_draw` (1 to 3) | loop | - | holding open; nearby dead slide toward it |
| `intake_swallow` (1 to 3) | 1.2 s | `eaten` 0.5, `shut` 1.2 | the drums bite a body through; a bulge travels up the skirt |
| `intake_choke` (1 to 3) | 2.6 s | `blow` 2.0 | a Bomber tank goes in; the bulge stops, swells, bursts out of the side |
| `intake_break` (1 to 3) | 1.5 s | `broken` 1.0 | the lips tear back and hang |
| `plate_grow` (index) | 1.2 s | `set` 1.0 | tallow wells up and hardens into a plate |
| `plate_shed` (index) | 0.6 s | - | a plate cracks off and falls |
| `roar_chorus` | 2.5 s | - | for its lines: every mouth in the mass opens a little, out of time |
| `arm_emerge` (L or R) | 3.0 s | `free` 2.4 | phase 2: a davit swings out, the drape tears, and 18 m of rope uncoils |
| `arm_idle` (L or R) | loop | - | the arm hangs in an S and sways, the grab opening and closing |
| `arm_sweep_low` (L or R) | 2.4 s | `sweep_start` 1.0, `sweep_end` 1.9 | laid on the floor and dragged through a 120 degree arc: jump it, or be behind cover |
| `arm_slam` (L or R, target) | 2.0 s | `impact` 1.3 | raised full height, brought down along a line; the last three segments stay down 0.7 s |
| `arm_rake` (L or R) | 1.8 s | `hit` 0.9 | the grab drags along the Terrace Ring wall to scrape a climber off |
| `arm_grab_corpse` (L or R) | 1.6 s | `grab` 1.0 | picks up a body from the floor |
| `arm_feed` (L or R, intake) | 1.4 s | `drop` 0.9 | carries it to an intake and drops it in (only while intakes live) |
| `arm_fling` (L or R, target) | 1.2 s | `release` 0.6 | throws what it holds |
| `arm_flinch` (L or R, segment) | 0.5 s | - | the rope kinks at the segment that was hit |
| `arm_sever` (L or R, segment) | 1.2 s | `cut` 0.2 | the tail drops; the stump thrashes |
| `arm_die` (L or R) | 2.5 s | `slack` 1.5 | the stump goes limp against the shaft |
| `arm_brace_lid` (L or R) | 3.0 s | `braced` 2.5 | phase 3: the last arm goes straight up and sets its grab against the Lid |
| `arm_brace_hold` (L or R) | loop | - | shaking with the load; segments bulge in turn |
| `core_expose` | 2.5 s | `open` 2.0 | the crown flaps peel back; gold light falls down the shaft |
| `core_flinch` | 0.4 s | - | a hit on the core: the whole column jolts |
| `airstrike_hit` (1 to 3) | 2.0 s | `impact` 0.2 | a strike down the open Bore: the crown is driven down, the core cracks one step |
| `lid_lost` | 2.2 s | `falls` 0.6 | the Lid opens under the bracing arm; the arm drops and moonlight comes in |
| `death_slough` | 6.0 s | `core_dark` 1.5, `still` 5.5 | the core goes out; the mass lets go from the top down in three sheets; every limb in it goes slack at once. The steel is left standing |

**The Bore Lid and its two brakes** (`bore_lid`, `lid_brake_1`, `lid_brake_2`; lane F13 builds the pieces, the moves are listed here because the Remainder fight drives them):

| | |
|---|---|
| Lid | two half-round steel leaves, 18 m across together, 1.1 m thick, ribbed underneath, hung in the Kettle's roof under the 55 m Bore. 6,000 triangles |
| Brake housing | a caliper box 2.7 m long, 2.2 m wide, 2.0 m tall on the Terrace Ring beside each leaf's hinge, clamping a brake disc 2 m across. 3,000 triangles each |
| Weakspot `brake` | the caliper's pad window, 1.1 x 0.6 m, glowing amber-orange (`#ff8a1a`) with the heat of holding the Lid shut. Hit sphere radius 0.7 m. The rest of the housing is armour |
| Moves | `lid_closed`, `lid_shudder` (each strain from the arm), `brake_strain` (the window brightens), `brake_destroyed` (1.0 s: the pads burst out, the disc spins free), `lid_half` (one brake gone: that leaf drops a third), `lid_open` (4.0 s, mark `open` 3.2: both leaves swing down and back) |

## 6. 2D art (lane F12)

Both are drawn in code, like every portrait in `src/ui/commander/portrait.ts`. No image files, no third-party art.

### 6.1 The Seraphim's portrait — speaker `angel`

What the player sees in the comms box when ORION-0 says what it has become.

- **Canvas:** the portrait's own 96 x 96, redrawn at its 9 frames a second, centred on (48, 48). One new method beside `orion()`.
- **Six wings**, gold at the root shading to white at the tips, drawn as fans of seven long feathers with a shorter
  white row over them. Upper pair rising at 67 and 113 degrees and nearly meeting above; middle pair spread level at 10
  and 170; lower pair sweeping down at -62 and -118. Feather length 30 to 36 px, so every tip stays inside the frame.
- **Three nested rings** inside the wings, on a dark disc of radius 22: a full circle of radius 19, an ellipse 16 x 13
  tilted 24 degrees, an ellipse 13 x 9 tilted -28. Gold, 1.2 px, with a paler hairline. **Each ring is studded with
  eyes** (12, 9 and 7): almond whites with a dark pupil that all look at the viewer.
- **ORION-0 is still in there.** At the very centre are ORION's own three thin circles in the same 16 : 28 : 39
  proportion (here 2.3, 4.1 and 5.7 px), its three aperture arcs of 1.15 radians on the middle one, and its iris: the
  exact figure from `orion()`, in gold instead of cyan. A player who looks will know the shape.
- **Motion:** the outer ring turns one way at 0.12 rad a frame, the second the other way at 0.18, the third at 0.3;
  the eyes ride round with them and blink out of step (one eye shut every third frame). The aperture arcs turn at ORION's 0.18.
  The wings breathe: feather spread opens 6% and closes over 18 frames. **Talking:** the iris pulses with the voice as
  ORION's does, the pale hairlines on the rings brighten, and the upper wings lift 4 degrees on each syllable. There is no mouth.
- **The unfold** (played once, at `sump.seraphimShiftVoice`, 2 s = 18 frames): it starts as the `orion` portrait in its
  own cyan. Frames 0 to 5 the cyan warms to gold. Frames 4 to 10 the rings tilt out of flat and the eyes open along
  them one by one. Frames 8 to 18 the six wings unfold from behind the disc, lower pair first.
- **Tones:** `smug` is the picture above. `irritated`: the eyes all turn to one side. `rattled`: two wings fold across
  the disc. `cracked`: for a moment the gold drops back to ORION's meltdown crimson (`#ff385c`), then recovers: it is the
  only hint in the picture that this thing is not safe.
- **Palette:** background `#0a0806` with a warm glow behind the disc; wing gold `#ffc646` to white `#fffcf0`; ring gold
  `#ffcf5a`, hairline `#fff3c8`; eye white `#fffaf0`, pupil `#1a1206`; ghost circles `#8a6a24`. No Bureau grey and no red
  in the resting picture.
- The same figure, large, is what the visor shows at `hologram_ring` during the hijack; lane N8 scales it.

### 6.2 The 48 cities of Brine

The picture the Seraphim throws on the Kettle's wall: every red dot is another copy of the player.

- **Two sizes from one drawing routine:** a wall band and a visor inset. The wall of a 72 m room is 226 m round, so the
  band is 8 : 1: a 4096 x 512 canvas texture laid on the wall from 4 m to 26 m. The visor inset is 512 x 256.
- **The map:** Brine flattened to a band, drawn only in thin gold-white lines (`#ffe6a0`): coastlines made in code from
  seeded noise (a salt-sea world, more water than land), a faint grid every 15 degrees, no fill. This is the Seraphim's
  hand: the same gold as the portrait.
- **48 city marks**, placed by a fixed seed so every run matches, most on coasts. Each has a short Bureau stencil
  label. Names come from the script (lane N1); until then `BRN-01` to `BRN-48`. Tallow is marked with a ring and
  `TALLOW · BASIN 4`, where the player is standing.
- **The dots:** `#ff2a22`, the exact red of the goggles. From far away a city is one dot. On the visor inset, and on
  the wall near the player, each dot is drawn as **two small lenses side by side**: the goggles.
- **The sequence** (about 12 s, driven by `sump.seraphimShow48Cities`):
  1. the gold map alone, 2 s;
  2. Tallow's dot lights first, then the rest one at a time, nearest first, slow at the start and fast at the end, over
     6 s; each lights with its batch stencil (`7712-001` ...) which fades after 1 s;
  3. a counter in the corner runs to `48 / 48`;
  4. all 48 pulse together, once a second, for as long as the line lasts.
- **Rules:** nothing on it is Bureau grey. Red is only the dots. No real-world map, coast or city name.

Map loading cards for the four parts are also lane F12's; they are specified with the map plans, not here.

## 7. Open points

For the owner:

1. **The silhouettes themselves:** are the seven, the Misprint and the Remainder each instantly their own shape?
2. **The Misprint as a double print** (a second head and arm out of register) is this sheet's reading of "grotesque
   stitched reject print-run". Say if it should be one body only.
3. **The Remainder as a buried machine**, with hopper mouths instead of an animal's, and a gold core. The gold is a
   quiet clue to the Seraphim before the reveal; say if that is too early.
4. **The Howler's horn is its head**, so "pop the loudspeaker" and "headshot" are one thing.
5. **The Spitter's accent** (green-amber) sits close to the Husk's lime. The sacs and the hunch tell them apart; say if the colour should move further toward amber.

For the Neon lead:

1. The five engine changes in section 1 need a yes before lanes F6 to F11 start.
2. `Character.restoreLimb` does not exist yet; the REPAIR winch depends on it.
3. The Lid's height (30 m here) and the winch rail's (8.4 m here) are this sheet's working numbers until the map plans
   (`sump_kettle`, `sump_works`) set them. The Remainder's arm length and the winch lines follow the plans.
4. The Remainder's zones are not `GoreRegion`s: its damage goes through the boss's own controller, as ORION-0's does, not through limb pools.
5. Co-op is out of this build; nothing here adds a `REMOTE_FX` row yet.
