# Generic head and neck stumps

`src/gore/stumps/`. The torn limb stumps are in "Limb stumps" below. First, six gore models that fit any humanoid of flesh: five **partial decapitations** (what is left on the
neck when part of the head is gone) and one **neck hole** (a whole decapitation, seen from above). Built in code, once,
at load; no baked assets, no textures.

**Wired into the game** (`src/gore/index.ts`, `src/characters/Character.ts`, `src/characters/material.ts`,
`src/enemies/damage.ts`, `src/gore/stumps/far.ts`). The five partial stumps replace the baked `PARTIAL_HEADS` across
all flesh humanoid archetypes, and `neckhole` replaces the baked neck cap on full decapitations and head bursts.
This note documents the API, modelling space, fitting, and how they are wired in.

Look at them: `/?sandbox=stumps&kind=brainpan&arch=trooper&view=three` (`src/sandbox/stumps.ts`; the header lists the
parameters). Photograph them: `tools/scripts/stumps-shots.mjs` (`STUMPS_MODE=all` writes the whole set).

## The six

| Kind | Seat | Triangles | What it is |
|---|---|---|---|
| `brainpan` | head bone | 4,270 | The top of the skull gone on a slope from the back of the crown to the bridge of the nose, and a bite out of the right temple. The brain bared and folded, torn open in a hollow with blood lying in it; the skull's broken rim; the scalp torn back from it; an eye out on the cheek |
| `jaw` | head bone | 4,283 | Everything above the lower jaw gone. The teeth (two knocked out, two broken), the tongue, the throat open behind it, the top of the spine with the cord, the muscles of the nape, the two broken uprights of the jawbone, the cheeks a low torn wall of skin |
| `shear` | head bone | 5,179 | His left side sliced off on one diagonal, from the right of the crown through the left of the mouth to the jawline. One flat cut face: scalp, skull, the brain in section, the hollows of the nose and mouth with teeth in them. Mirror it for the other side |
| `shell` | head bone | 5,505 | The face blown out from behind. The back of the skull left as a shell open to the front, its edge burst outward; what is left of the brain against the back of it; the head in section under it; the throat torn open with the windpipe standing in it |
| `spike` | head bone | 5,765 | Almost nothing left. The neck torn off low and ragged, four bare vertebrae standing out of it with the cord hanging from the top one, and one long shard of the back of the skull behind them |
| `neckhole` | neck joint | 3,877 | The cut neck from above: a torn collar of skin with its line of fat, the neck's muscles as separate bundles in pooled blood, a vertebra with the cord in its canal, the windpipe and the gullet, the carotids and jugulars, blood run down the outside |

Each is one mesh, one material, one draw call (plus the shadow pass).

## API (`src/gore/stumps/index.ts`)

```ts
import { buildStump, fitFor, stumpGeometry, STUMP_KINDS, stumpSeat } from '../gore/stumps';

const fit = fitFor(char.archetype);                                     // StumpFit, from STUMP_FITS
const mesh = buildStump('brainpan', fit, ctx.render.materials.patch);   // a new THREE.Mesh; geometry and material shared
```

| | |
|---|---|
| `STUMP_KINDS` | The six kinds |
| `stumpSeat(kind)` | `'head'` or `'neck'`: the bone whose joint is the stump's origin |
| `buildStump(kind, fit, patch?)` | A mesh, scaled by `fit.scale`, shadows on. The only thing made per call |
| `stumpGeometry(kind, fit)` | The fitted geometry, cached by kind and the fit's sizes. **Call it at load** for every kind and archetype in the level: the first build of a kind takes a few milliseconds |
| `stumpMaterial({ neck, head, look }, patch?)` | The material, cached by colours. `patch` is `ctx.render.materials.patch`, which gives it the game's light; without it the stump is lit by three's own lights only |
| `STUMP_FITS`, `fitFor(archetype, scale?)` | Fits for the 25 humanoids of flesh (the Civilian and the Press among them, and the Bile Spitter, Hook Butcher, Vat Bloater, Haywire Clone, Static Howler, Pipe Lurker and Turned Bailiff, measured later and held inside the test's range; the Bloater has no neck of its own to read, so it has the Brute's, and its colours and the Lurker's want a look). An archetype with no entry gets the Trooper's proportions at `scale` |
| `stumpSeenColors(kind, fit)` | The colours as they are seen, for the far batch (see "Corpses far away") |
| `stumpTriangles(kind)` | Its triangle count |

## Space

Metres on a body of scale 1. **+Y up the neck, +Z the way he faces, +X his left.**

- The five partial stumps: origin at the **head joint** (the `head` bone, `HumanoidBone.head`). They reach from 0.115 m
  under it (their own neck column, hidden inside the collar) up to the crown at most.
- The neck hole: origin at the **neck joint** (the `neck` bone). It reaches from 0.05 m under it to about 0.06 m over.

The unit body is a round neck of radius 0.07 (`UNIT_NECK`) whose axis is 0.015 m behind the head joint, and a head
0.092 wide (half), 0.208 tall over the joint, 0.108 deep (half) (`UNIT_HEAD`): an egg with a chin, which is what a
hooded or masked head is.

## Fit

```ts
interface StumpFit {
  scale: number;                      // ArchetypeDef.proportions.scale: the mesh is scaled by it
  neck: [halfWidth, halfDepth];       // the neck at scale 1
  head: [halfWidth, crown, halfDepth];// the head at scale 1, crown = height over the head joint
  neckColor, headColor;               // what covers the neck and the head: skin, or the hood over it. sRGB
  look?: 'fresh' | 'dead';            // 'dead' = the Husk's dried dark flesh
  rise?: number;                      // neck hole only: metres at scale 1 it stands higher, for a body that buries it
}
```

The geometry is warped to the neck and head sizes (the neck's below the head joint, the head's above, blended over the
first 5 cm), so the bone rim, skin thickness and teeth all scale with it. Colours and `look` are the material's.

`STUMP_FITS` was made by measuring every archetype's mesh in the sandbox (`__stumps.measure(id)`: the neck's width just
under the head joint, the head's width at the brow, its height, and the colour baked on the neck's and head's vertices,
lifted by 1.45 as the character shader lifts it). **Seen and checked by eye on the Husk, the Trooper and the
Juggernaut**; the neck hole on all 18 (`rise` set where a collar buried it: Gunner, Brute, Burner, Warden, Juggernaut,
both Bailiffs). The other colours are what was measured and may want a nudge: a column of the wrong tone shows most on
the Gunner, Stalker, Contractor and Burner. The machines have no fit: their stumps spark.

Sizes in the cast, for scale: body scale 0.96 (Leaper) to 1.72 (Juggernaut); neck half-width 0.062 to 0.088.

## Wiring (implemented)

- **Partial stumps (`src/gore/index.ts`, `src/enemies/damage.ts`):** `Gore.partialHead` builds the stump via
  `buildStump(kind, fit, patch)`, folds the neck via `Character.fold(neck)` (without setting `hasStandIn(neck)`), and
  mounts it on the head bone via `Character.standIn(head, mesh, replace)`. `choosePartialStump` picks deterministically
  from hit direction, height, damage/force, and whether the head is already partial (`spike` on blasts / ultra-heavy /
  follow-up tear-downs, `shear` + optional X mirror from the side, `shell` from behind, `jaw` low/heavy face, `brainpan`
  default), so co-op host and guests select the same stump without changing the network event schema. `headOutcome()` in
  `src/enemies/damage.ts` gates `'partial'` on `Object.hasOwn(STUMP_FITS, enemy)` (all 25 flesh humanoids).
- **Neck hole (`src/gore/index.ts`, `src/characters/Character.ts`):** `Gore.sever(..., 'head')` and `Gore.burstHead`
  hide the neck via `Character.hideLimb(neck, false)` (skipping the baked cap, preserved across `snapshot`/`restore`)
  and mount `neckhole` on `chest` at the neck's bind offset with `Character.attachProp(chest, mesh, true)`.
- **Far batch (`src/gore/stumps/far.ts`, `src/characters/Character.ts`):** Compact 60–150 triangle proxies registered
  via `registerFarPropGeometry` stay inside `FarTuning` / `FarTuning.limb` slot budgets, carry pre-baked sRGB `aColor`
  and `aMat` (skin/hood colour, `dead` look, blood, and `charred`), and `bakeProp` flips triangle winding on mirrored
  (`shear`) meshes.
- **Fire / char (`src/gore/stumps/material.ts`, `src/characters/material.ts`):** `registerCharredResolver` lazily swaps
  stump materials to matte dark charcoal-brown twins (`uStumpChar = 1`) when `charKit` chars a corpse or when a stump
  is attached to an already-charred body.
- **Warm-up (`Gore.warm`):** Prebuilds all 6 stump geometries, far proxies, and materials for loaded flesh humanoids
  and compiles the stump WebGL shader once offscreen.

### Remaining notes

- **Frost / wound book:** `setFrost`, `setBloodiness`, and the wound book do not currently reach stump materials.
- **Helmets and gear on the head** are hidden by `standIn` as before. The Husk's hoses and jaw cage are skinned to his
  body and stay, hanging where the head was.

## Limb stumps (gore overhaul 2, stage 2c, 2026-12-02)

`limb.ts` (the models), `limbs.ts` (which one a hit gives, the fits, where one is put). A limb shot off is torn off: the
body keeps a torn stump at the joint and the limb that left carries the matching torn end. **Switch: `?tornstumps=0`**
(`DevFlags.tornStumps`) puts back the baked cap, one smooth lump a joint.

Look at them: `/?sandbox=limbstumps&arch=trooper&cut=foreArmL&tear=snap` (`src/sandbox/limbstumps.ts`; the header lists
the parameters: `old=1` for the baked cap, `view=limb` for the loose limb's end, `clay=1` for the model alone, `burn=0.9`,
`lod=1|2`). Photograph them in the game: `tools/scripts/gore2c-proof.mjs` (Test Range; every joint on a Trooper and a
Husk, a far shot, and `SHEET=1` for `tools/sheet.mjs`).

### What one is

One builder (`buildLimbSoup(spec)`) makes them all, from the head stumps' kit:

- **A torn collar of skin** with thickness and its line of fat (in runs, not a ring), cut along an edge that is uneven by
  centimetres: tongues that peel outward and thin, bites, notched sides. Blood soaked back from the edge in streaks. Its
  foot is drawn in under the body's own skin, so it comes out of that skin as it folds away and is never a cuff round it.
- **Muscle in sheets**: muscle lies in sheaths round the bone and tears as sheets, so it is two or three rings of thick
  sheet inside one another, each off-centre and lopsided, split into bellies by deep slits, every belly torn off at its own
  height with a toothed edge, a few narrow tongues drawn out long. Shreds (flat ragged ribbons) and strings stand off the
  tops. Dark meat lies under it all.
- **Thin bone** with the end the tear gave it: a hollow shaft broken into spikes with red spongy bone in the break and
  the marrow dark in it (`splinter`), the ball of an upper arm or a thigh (`ball`), the cup it came out of (`socket`), the
  two knuckles of an elbow or a knee (`condyles`), a blunt end with its cartilage (`stub`), a cluster of small bones
  (`nubs`). A forearm and a shin have two. Shreds of meat cling to it.
- **Pale tendons** off the bone end and **strips of skin** left hanging from the edge.

Four tears, each on both sides of the cut at each of six joints (shoulder, elbow, wrist, hip, knee, ankle): 48 models.

| Tear | What it is | Which hits |
|---|---|---|
| `pull` | Out of its joint: the bone end bare and whole, muscle and tendon drawn out long | Light rounds, some blades |
| `snap` | The bone broke: a long splinter with its marrow showing, one long tongue of skin | Heavy rounds (150 damage or force 100 and up) |
| `shred` | Chewed short and ragged all round, the bone shattered, many hanging strips | Shotguns and blasts |
| `flap` | Torn across on a slant: low on one side, a long flap on the other, the bone bare a long way | Blades and clubs, some of every gun |

**The pick is the hit's** (`chooseLimbTear`): its type, and a hash of the gun and of the point in millimetres
(`seedOf`, as a broken trunk's pieces are seeded), with the amount and force read in tenths. All of that crosses the
co-op wire with the cut, so every screen mounts the same stump and nothing new is sent. A limb that only dropped on a
guest because its `sever` event never came (`replicas.ts`) picks its own.

### Space, fit, mounting

A model is built on a round limb of radius `LIMB_R` (0.07, the neck's), **+Y out of what is left** (on the body, down
the limb that has gone; on the loose limb, back toward the body), the joint at the origin, reaching 0.1 back under the
skin. The tear lies 26 mm past the joint (`LIFT`): the body's own skin does not end at a joint, what was weighted to the
limb folds into a blunt cone that reaches a centimetre or two past it, and the meat has to lie over that.

```ts
const joint = limbJointOf(bone)!;                         // 'elbow' for a forearm bone
const tear = chooseLimbTear(damage);
const fit = limbFitFor(char.archetype, char.rig, bone);   // { r: [half width, half depth], body, limb } in metres, sRGB
const mesh = buildLimbStump(joint, tear, 'body', fit, { patch, look, charred, mirror: limbIsRight(bone) });
placeLimbStump(mesh, char.rig, bone, 'body');             // position and turn in the frame of the bone it hangs on
char.hideLimb(bone, false);                               // no baked cap
char.attachProp(char.rig.bones[bone].parent, mesh, true); // follows the ragdoll, goes at reset, baked with the corpse
```

`Gore.sever` does this (`tearLimb`), and hangs the `'limb'` side on the loose limb with `SeveredPart.mountEnd(bone,
mesh, tuck)`, which hides the limb's baked cap and folds the body's skin on the limb to a point *inside* it (a limb's
width down from the cut) instead of out of the cut, where at a shoulder it stood out as spikes.

- **Fit.** The mesh is scaled, not rebuilt: x and z by the limb's half width and half depth over `LIMB_R` (never more
  than a fifth apart), y by their mean, x negative for his right. `LIMB_FITS` has a row for each of the 25 humanoids of
  flesh, read off their meshes (`__limbstumps.measureAll()` in the sandbox): the 85th percentile of the limb's skin just
  past the joint (on the bone above at a wrist or ankle), capped at 1.5 capsules, and the colours baked on the vertices
  each side of the cut (lifted 1.45, drawn at 0.82). An archetype with no row is fitted from the capsule its limb is hit
  by. Checked by eye on the Trooper and the Husk only; the Husk's colours are set by hand.
- **Frame** (`limbFrame`): on the body the stump carries on the way the bone above runs; at a hip the way the thigh
  hung; at a shoulder between the way the arm hung and straight out from the trunk. The limb's end faces the other way,
  and an upper arm's stands half a limb's width out, clear of the ball of shoulder it carries.
- **A limb put back** (`Character.restoreLimb`, Misprint's winch) takes its stump off (`userData.limbStumpOf`).
- **Machines, the waist, and rigs that are not a man's** keep their baked caps.

### Levels of detail and cost

| Level | Triangles | Drawn |
|---|---|---|
| 0 | 3,250 to 5,400 | Up close: a body within 26 m, a settled corpse within 4 to 7 m |
| 1 | 1,290 to 2,150 | The same outline and bones in fewer triangles: past that |
| 2 | 50 to 80 | A collar with its torn outline, a red cap, a pale stick: a body past 60 m |

`propLodsMap` carries the three for `Character.setLod`. A loose limb has no level of its own, so its end picks one by
its distance from the camera each time it is drawn (`limbStumpAutoLod`: 6 m, 24 m). The far batch gets level 2 with its
colours painted in (`limbStumpFarGeometry`, through `registerFarPropGeometry`); it is under 100 vertices, so a limb's
slot still holds the limb. One mesh, one material (the stumps' own, with `limb: true`: muscle drawn as fibres standing
apart with dark between them and threads of sinew), one draw. All 144 geometries are built at load (`warmLimbStumps`,
from `Gore.warm`): about 0.3 s.

Measured (`tools/scripts/gore2c-bench.mjs`, 12 Troopers at 3 to 8 m each with an arm off at the elbow and a leg at the
knee, their loose limbs beside them, 46 stumps on screen, dpr 2, RTX 4090): 76 draws against 28 with the baked caps
(one a stump), 620,000 triangles against 532,000 up close, 244,000 against 268,000 at the next level; the frame time
difference is inside the noise on this GPU (under 0.5 ms either way). Not measured on the owner's M1: about 50 more draws
and 90,000 more triangles in that worst case.

### Charred bodies (for stage 3)

- A stump mounted on a body **already burnt** is built charred: `buildLimbStump(..., { charred: true })`. `Gore.tearLimb`
  passes `fire.sooted(char)`.
- A stump on a body **that chars later** is switched by `charKit`, as every prop is: the stump material registers its
  charred twin (`registerCharredResolver`), so `Character.setBurn` past `KIT_CHARS_AT` and `SeveredPart.setBurn` do it.
  `charredVariant(mesh.material)` is the same switch by hand.
- The far-batch copy is painted charred from the material (`limbStumpFarGeometry(..., charred)`).
- The look is the head stumps': matt charcoal-brown, bone a hair paler, no blood, no shine (`uStumpChar`).

### Tests

`limbs.test.ts`: every joint, tear and side builds at three levels inside its triangle limits with every attribute in
range; the skin edge is uneven by more than 22 mm and bone stands out past the tear; the same spec gives the same model;
the tear is read from the hit (shotguns shred, heavy rounds snap, blades never shred) and is the same after the hit has
crossed the wire in millimetres and tenths; a fit for every humanoid of flesh near its capsule's size, and a fallback from
the rig; scale, mirror, levels of detail, the charred look, the far copy; frames and placement.
`limbWiring.test.ts`: through `Gore.sever` on test bodies: the stump the hit picks on the bone above, fitted, no baked cap,
the matching end on the loose limb, his right mirrored, every joint, the same on a second screen, bone thrown with it,
the switches, machines and the waist left alone.

## How it is built

| File | |
|---|---|
| `kit.ts` | The triangle soup (`Soup`), what a vertex is made of (`Paint`, `tissue.*`), noise, and the forms: `loft`, `fan`, `tube`, `ball`/`blob`, `disc`, `thickShell`, `bring` |
| `neck.ts` | The neck in section: `neckSkin` (torn collar with fat), `bloodFloor`, `neckMuscles` (eight bundles a side, placed as an anatomy plate has them), `vertebra`, `windpipe`, `vessels`, `pipe`, `drip`, `neckDrips` |
| `head.ts` | The head: `headGrid`, `scalp`, `skull`, `brain`, `hindbrain`, `headFill`, `neckColumn`, `eyeball`, `headDrip`, `scrap` |
| `models.ts` | The six, put together from those |
| `material.ts` | The one material |
| `index.ts` | API, fits, the fit warp, caches |

Three ideas carry it:

- **Skin and bone are shells with thickness, cut along a ragged surface** (`thickShell`). The cut triangles are split
  where a `keep` value crosses zero, and the edge between the outside and inside faces is drawn as its own strips, so a
  broken skull shows its two hard tables with red spongy bone between them and the scalp shows skin over red. The
  scalp's cut is the bone's moved back a few millimetres, which leaves a band of bare bloody bone.
- **Soft tissue is a closed lump pressed flat where it was cut** (`blob` with a function that moves each point). No
  hole to close, and the points that were cut away become the detail of the cut face.
- **Detail is drawn per pixel from two attributes** (`material.ts`). `aTis` says how much of the muscle's grain, the
  brain's folds, the bone's pitting and the brain's cut section a vertex takes; `aCoat` how wet it is, how much of the
  body's neck and head colour it is multiplied by, and how much blood lies over it. Blood over skin, bone and teeth is
  thresholded against a streaked noise, so a stain has a ragged edge that does not follow the triangles. The material
  is a `MeshPhysicalMaterial` like gore's loose pieces (`ChunkField.ensure`), patched for the light volume.

A level surface of blood is given half the wetness of the rest (`tissue.pool`): under the game's light a flat mirror
facing up turns into a pale sheet.

## Budget and a lower level of detail

3,900 to 5,800 triangles each, 16-bit indices, five attributes. Geometry is built once per kind and warped once per
distinct neck and head size; a material per distinct pair of colours. The pixel shader is heavier than the character's
(about a dozen noise lookups a pixel), which is fine at the size a stump is on screen.

There is no second level of detail. Ways to one, cheapest first:

- Beyond about 15 m swap to the body's far bake, which already drops props to vertex colour (`stumpSeenColors`).
- `meshoptimizer` is already a dependency: simplify each `Soup` to a third at load. Split vertices at the edges of
  shells would need welding first, or the rim strips open up.
- The counts are in a few numbers: `headGrid(nu, nv)` (30 x 18), `neckSkin`'s `nu` (36) and `step`, the brain's
  `nu`/`nv`, 14 teeth at about 50 each, four vertebrae at about 300 each in `spike`. Halving the grids halves the model.

## Tests

`src/gore/stumps/stumps.test.ts`: every kind builds, inside 6,000 triangles, with every attribute the material reads
and nothing not a number or outside 0..1; unit normals; inside the envelope of the neck and head it was fitted to and
reaching down into the body; a bigger fit gives a bigger stump and the foot scales by the neck alone; the same fit gives
the same geometry; `rise` lifts the neck hole and leaves its foot; a fit for every humanoid of flesh at its own scale
and none for a machine.

## Known weaknesses

- The game's baked partial heads (Trooper, Gunner, Husk, Brute) are grungier up close: they are 3D-sculpted from the
  archetype's own head with a baked texture. These are cleaner and more drawn, and their strength is that there are
  five different ones on every body.
- The head under the wound is a plain egg: no face. On a hooded soldier that is what is there; on a bare head (Husk,
  Civilian, Press) what is left of the face is blank skin, mostly under blood.
- `shear`'s cut face below the brain (nose, mouth) is the roughest part of the set.
- A long thin strip rising from the Trooper's back shows in the sandbox pictures. It is the body's, and is there
  without a stump (`/?sandbox=models&archetype=trooper&cut=head`).
