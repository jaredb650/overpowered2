# Generic head and neck stumps

`src/gore/stumps/`. Six gore models that fit any humanoid of flesh: five **partial decapitations** (what is left on the
neck when part of the head is gone) and one **neck hole** (a whole decapitation, seen from above). Built in code, once,
at load; no baked assets, no textures.

**They are not wired into the game.** Nothing in `src/gore/index.ts`, `rag.ts`, the character library or the enemies
uses them yet. This note is for whoever wires them up: the API, the space they are modelled in, how they are fitted to a
body, what each should replace, and what was learned about seating them.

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
| `STUMP_FITS`, `fitFor(archetype, scale?)` | Fits for the 18 humanoids of flesh (the Civilian and the Press among them, whose archetypes were not yet committed when this was written). An archetype with no entry gets the Trooper's proportions at `scale` |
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

## Wiring them in

Nothing below is done. File and function names are as of this commit.

### The five partial stumps: replace the baked partial heads

Today: `Gore.partialHead` (`src/gore/index.ts`) clones a baked prop from `PARTIAL_HEADS` (four archetypes, two props
each, `tools/bake/parts/headWreck.ts`), loaded into `Gore.standIns` at `init`, and mounts it with
`Character.standIn(headBone, mesh)`. Every other archetype's head bursts instead (`headshot`, where `partial` is
worked out).

To use these instead:

1. In `partialHead`, build the mesh with `buildStump(kind, fitFor(char.archetype), ctx.render.materials.patch)` in
   place of `this.standIns.get(...).clone()`. `buildStump` already scales by the body's scale: drop the
   `mesh.scale.setScalar(...)` that follows, or the stump is scaled twice.
2. `char.standIn(headBone, mesh)` as now. It folds the head's skin away, hides the helmet, and takes the stand-in off
   at reset (`attachProp(..., untilReset)`); the ragdoll welds it (`rag.lockStandIn`, `STAND_IN_SEAT_*` in `rag.ts`).
   None of that needs to change: a stump is a plain mesh on the head bone like the baked prop was.
   **Fold the neck's skin away as well.** A stump brings its own neck, and `jaw`, `shell` and `spike` are cut lower than
   the head joint: on a body whose neck is skinned to the neck bone (the Husk) the real neck otherwise stands up through
   the wound (seen: a grey ribbed patch in the floor of the jaw's mouth). The sandbox does it with
   `c.standIn(B.neck, new THREE.Group())` before the head's, which works and is undone at reset, but it registers an
   empty prop on the neck and makes `hasStandIn(neck)` true, which `rag.ts` reads when it shapes and welds a stand-in.
   A `Character.fold(bone)` that only collapses the bone's bind inverse would be cleaner. `?foldneck=0` in the sandbox
   shows a body without it.
3. `PARTIAL_HEADS` then no longer gates which archetypes get a partial wound: any archetype with a fit can (`rig ===
   'humanoid' && stumps === 'flesh'`). The two places that test `PARTIAL_HEADS[char.archetype]?.every(...)` are in
   `headshot` and in the corpse path near `canPartial`.
4. Choosing the kind from the hit, a suggestion (the shot's direction in the head bone's frame is already worked out in
   `partialHead` as `along`):
   - from the side (`Math.abs(along.x) >= PARTIAL_SIDE`): `shear`. It is modelled with **his left** gone, so a round
     travelling toward +X takes his right: `mesh.scale.x = -mesh.scale.x`, as the baked side prop does now. A negative
     scale is fine: three flips the winding.
   - from behind (`along.z > 0.5`): `shell`
   - from the front or above: `brainpan`
   - low (the hit point under the head's middle) or a heavy round: `jaw`
   - a second partial hit on a head already stood in for, or a blast: `spike`
5. A severed head takes a clone of the stand-in with it (`SeveredPart.pose`). A cloned mesh shares geometry and
   material, so that keeps working.

Seating, what the body leaves: on the hooded soldiers (Trooper, Gunner, Rocketeer, Riot and others) the whole hood,
**neck included**, is weighted to the head bone, so `standIn` folds the neck away too and leaves a funnel of collar
shards closing on the head joint. That is why every partial stump carries its own neck column down to -0.115 m: it
stands in for the neck and its foot is hidden inside the collar. On the Husk the real neck stays unless it is folded
too (step 2 above); the column covers its sides, not its top. The shards of collar that fold toward the joint come out through the column's side as torn cloth; the baked partial
heads have the same.

### The neck hole: replace the neck's baked stump cap

Today: `Character.hideLimb(neckBone)` scales the neck and head away and calls `showCap(cap.parentCap, parent)`, which
shows the baked cap (`tools/bake/caps.ts`, a red disc with a lump of bone) on the chest bone. `Gore.startStump` then
runs the blood.

To use the neck hole instead:

1. After `hideLimb(neck)`, the cap must not show. There is no switch for that yet. Smallest change: an option on
   `hideLimb` (or a `Character.hideCap(bone)`) that skips `showCap` for that bone; the cap bone is
   `this.allBones[this.a.model.capByBone.get(bone).parentCap]`. The sandbox does it from outside by scaling that bone
   to `COLLAPSED` again, which is a hack.
2. Mount the stump on the **chest** bone (the neck's parent), at the neck bone's rest offset and rotation:
   `mesh.position.copy(neckBone.position); mesh.quaternion.copy(neckBone.quaternion); chest.add(mesh)`. Not on the
   neck bone itself: that bone is scaled to nothing. `char.attachProp(chestBone, mesh, true)` does the adding and takes
   it off at reset.
3. `startStump`'s blood needs no change: its `offset` is the same joint, and the jet comes up out of the windpipe side
   of the cut.
4. The same after a partial stump's head is shot off the corpse (`sever(char, 'head')` on a body with a stand-in): the
   stand-in goes with the head and the neck hole takes the neck.
5. `rise`: the stump's foot is 0.05 m under the joint. On bodies whose collar stands higher than that over the joint the
   stub is raised (`fit.rise`); if a new archetype buries it, raise that number.

### Corpses far away

`Character.bakeFar` writes a corpse and what hangs on it into the far batch through `bakeProp`, which takes a mesh's
`aColor` (sRGB bytes) if it has one, else its `color` (linear) times the material's colour. A stump's `color` has its
skin white (the body's colour is a uniform) and no blood stains (the shader draws them), so baked as it is it would be
a pale stump. `stumpSeenColors(kind, fit)` returns the colours with both painted in: set it as `aColor` on a clone of
the geometry when the stand-in is made, or teach `bakeProp` to ask for it. Not done.

### Not handled, for the wirer to decide

- **Burnt and frozen bodies.** The stump's material does not know `setBurn` or `setFrost`. Gore's loose pieces use
  `cookable` (`src/gore/cooked.ts`) for this; the stump material would take a uniform the same way.
- **The body's own blood and wounds** (`setBloodiness`, the wound book) do not reach the stump.
- **Hit flash** does not reach it either (the baked partial heads use the character material, which has it).
- **Co-op:** a partial wound is the host's decision; guests need the kind and the mirror flag in the head event.
- **Helmets and gear on the head** are hidden by `standIn` as now. The Husk's hoses and jaw cage are skinned to his
  body and stay, hanging where the head was.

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
