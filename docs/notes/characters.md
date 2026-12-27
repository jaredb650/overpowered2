# Characters

Baked models, skinned instances and procedural animation. Everything is generated from code: `tools/bake/` turns
signed-distance edit lists into binary meshes and texture atlases, `src/characters/` plays them.

The production build checks model sizes against the manifest and verifies each referenced atlas beside its model.
`tools/build/assets.ts` adds a hash per model and texture to the built manifest, including the `militia/` variants.
The browser requests the manifest by build ID and each file by content hash. Development and older manifests
without hashes use the build ID for every request.

## Using it

```ts
await ctx.characters.load();                  // all archetypes, or load(['husk', 'trooper'])
const c = ctx.characters.spawn('trooper');    // pooled, already carrying its baked props
scene.add(c.root);
c.root.position.copy(p); c.root.rotation.y = yaw;

c.anim.setLocomotion(input);                  // every frame
c.anim.update(dt, lod);                       // lod 0 full rate, 1 half, 2+ quarter
c.setLod(lod);                                // geometry and material, 0..3

c.anim.play('attackMelee');                   // returns duration in seconds
c.anim.flinch(bone, worldDir, 0.5);           // additive, stacks
c.anim.stumble?.(worldDir, 0.7, bone);        // balance gone: quick steps, arms out, a shot leg buckles
c.anim.holdWound?.(bone, worldPoint, 1.2);    // a hand goes to it, and the body bends if it is low
c.anim.guard?.(0.6);                          // hands up to the face
c.anim.daze?.(1.5);                           // swaying, a hand to the head
c.wound({ kind, bone, point, dir, radius, depth, ragged });  // cuts the body itself. See Wounds below
c.addWound(bone, worldPoint, 0.04);           // paint only: blood and bruising
c.fracture(bone, 'hyper');                    // snaps the joint at the top of this bone. 'limp' for a shoulder or hip
c.setBloodiness(0.4); c.hitFlash(1);
c.setBurn(0.7); c.setFrost(1);
c.setEmber(1);                                // how hot its char still is: the glow in its cracks. c.burn reads the char back

const part = c.spawnSevered(bone);            // call before or after hideLimb, either works
c.hideLimb(bone);
const geo = c.bakePose();                     // world-space copy for slicing, caller owns it
c.release();
```

The animator measures velocity from `root.position`, so feet stay planted however the AI moves the root. `speed` and
`moveX/Z` from `setLocomotion` are only used when `anim.treadmill` is true. Set `grounded: false` for the airborne pose.

### Additions to the contract

| Member | Purpose |
|---|---|
| `Character.setBurn(0..1)`, `setFrost(0..1)` | Char with crawling embers, ice. `burn` reads the char back. Past 0.55 the kit it carries is burnt too |
| `Character.setEmber(0..1)`, `SeveredLimb.setBurn/setEmber/burn` | How hot the char is: 1 alight, 0 cold. Gore's fire keeps it (`docs/notes/gore.md`, "Fire on bodies"). A limb leaves with its body's skin and burns on |
| `Character.setLod(level)` | Picks LOD geometry and the far material |
| `Character.muzzle` | Object3D on the weapon's muzzle, or null. More exact than hand position plus an offset |
| `Character.props` | `{ bone, object }` for everything attached, including baked backpacks and tanks |
| `Character.isHidden(bone)` | True once a bone has been cut away |
| `anim.onFootstep(x, y, z, strength)` | Each plant. Heavy archetypes (`weight >= 0.7`) default to camera trauma and dust |
| `anim.groundAt` | Foot height sampler, wired to `world.nav.groundHeight` |
| `anim.treadmill` | Previews: drive feet from input speed instead of root motion |
| `library.prop(id)` | A loose baked prop: `smg`, `shotgun`, `fuelTank`... For dropped weapons |
| `library.sockets(id)` | Named mount points of a model |
| `Character.wound(hit)`, `SeveredLimb.wound(hit)` | Damages the body. Most callers want `ctx.gore.wound`, which picks the wounds for a hit |
| `Character.fracture(bone, style, skew?)`, `isFractured(bone)` | Broken limbs. See Wounds below |
| `Character.skinMaterial` | What a world-space copy of the body is drawn with. `bakePose` output cannot use the wounded program |
| `Character.stress` | Per bone, hits that broke nothing yet. Gore reads and writes it |
| `anim.setPosture(name)`, `anim.disarm()` | Soldier postures from `animation/postures.ts`: fighting, afraid, giving up, hurt ("Fighting, wounded, afraid" below). `disarm` empties the hands until the pool resets the body |
| `library.plainMaterial(id)` | The archetype's skin without the engine's light volume and shadows, for a scene the world renderer does not light. Made on request, freed by `unload` |
| `library.unload(id)` | Frees an archetype: geometry, atlases, materials, pooled instances. Refuses, and returns false, while any body or limb is out |
| `library.arm(char, kit, stance)` | Fits baked props to one body as if its archetype carried them (grip, shield, muzzle) and sets the stance (`anim.setStance`). Replaces what the last `arm` fitted. For one body worn with different kit, the Bailiffs. Load the props first with `prop(id)` |

### The contractor: the player's own body

`contractor` is the player, seen from outside for the first time, for the main menu's background (`docs/notes/ui.md`). Builder in
`tools/bake/archetypes/contractor.ts`. It follows the first-person kit so the two agree, and since 2026-11-14 wears the Bureau's black,
grey and red (`docs/proposals/mission-2-plan.md`, section 4): a near-black combat sleeve with a red stripe down the left arm, grey plates,
armoured bracers with the wrist computer on the left (lit red and dim, so it never reads as the cigar beside it), leather gloves, a slim
plate carrier with a rubber half mask hung on its right shoulder strap. On the head, `helmetAndVisor`: a high-cut grey shell with a red
stripe over the crown, a red status light on a left rail box and a chin strap, and a smoked visor hinged at the temples, down over the eyes and the bridge of the
nose. It stops above the upper lip, so the jaw, the stubble and the mouth stay free for the cigar. Under it is the bake's `humanHead` with
a squarer jaw, a lip line and an earpiece. The visor is 14 mm thick: thinner, and the bake's 5 mm voxels break it into holes.
The left glove holds the cigar between the index and middle fingers, with the other fingers loosely curled. The right hand stays open.
Accent `#ff2a22`, the Bureau's red (the HUD keeps its orange). A `mouth` socket on the head is where the menu's cigar sits.

It is marked `onRequest`, so `load()` with no list and `archetypes()` (which read `CAST`) leave it out: no run pays for it, and nothing
spawns it as an enemy. Load it by name. `ARCHETYPES` still lists it, so the baker, `archetypeById` and `/?sandbox=models&archetype=contractor`
see it. 13.8k triangles, 764 KB plus two atlases of 0.5 and 0.9 MB. It has a `STYLES` row but has never been walked by the animator.
The first-person arms match (`weapons/viewmodels`): `F.fabric` is near-black `#17181b` (the legs share it), the bracer's dorsal plate has a
`F.bureauRed` stripe down its outer edge, and the wrist readout is red, amber below 30% health.

### The Bailiffs: the player's allies

`bailiff` and `bailiffHeavy` (`tools/bake/archetypes/bailiffs.ts`) are the Bureau's men, worn by every ally (`docs/notes/allies.md`), so
our side never shares a body with theirs. Matte black suit, charcoal armour cut close, grey webbing straps, belt and pouches, a cloth hood
over a smooth glossy black helmet whose front is one faceplate with a single red slit, and a red stripe down the left sleeve. The heavy is
the same in plate: cuirass, pauldrons (the left one striped), thigh and shin plates, a gorget. Red is small and lit, never a coat, because
red over a body is the crosshair's word for hostile. Accent `#ff2a22`. `bailiff` h(1.04, 0.92, 1.02), 13k triangles, 2.0 MB with atlases;
`bailiffHeavy` h(1.08, 1.2, 1.02), 13.9k triangles, 2.2 MB. `STYLES` rows: a little lighter on the feet, and the heavy wider.

- **Nothing is baked in their hands.** `library.arm` fits the gun per ally type at spawn (`ALLY_TYPES[type].wears`), with the stance to go
  with it: an SMG, a shotgun, a sniper rifle, a launcher on the shoulder, a pistol, the minigun or a shield and pistol on the heavy.
- **`onRequest`.** No run loads them; `AllySystem.preload` does, on pages with allies.
- **The helmet is part of the body,** so it never comes off. **No partial heads:** a severe head wound bursts them (gore's `PARTIAL_HEADS`
  is keyed by archetype and does not list them). Two baked stand-ins would be 2.9 MB more per body for something allies rarely show.
- `soldiers.ts`'s `harness` shards at their neck (thin straps on a hood), so they take the contractor's capsule straps instead.
- The identification sheet: `tools/scripts/bureau-sheet.mjs` (a Bailiff and a heavy either side of each human enemy type at 10, 25 and
  50 m through the game's lens, and 25 m in grey).

### The Elite Troops

Eleven cybernetic bodies for Overtime (`elite_trooper` ... `elite_advisor`, all `onRequest`), with their own builders,
helmets, weapons, plates and carry poses: `docs/notes/elite-looks.md`.

### The militia: the human enemies

In Foreclosure the seven human types are Holdfast's ragtag militia (`docs/proposals/mission-2-plan.md`, section 4). The shapes are as they were; only the paint changed. Four materials in `parts/materials.ts`:
`dyed` (cloth bleached toward chalk in blotches by the salt), `patched` (dyed cloth with squares of other cloth sewn on, a dark stitch
round each), `woven` (a checked wrap with a thread through it, worn where the rubber hood was) and `scrapPaint` (hand-painted plate,
chipped, faded and rusting through, its rust brown). **No red on them**: red is the Bureau's and the crosshair's.

| Type | Accent | Paint |
|---|---|---|
| Trooper | Turquoise `#22d6c4` (was cyan) | Turquoise plate, a yellow band round the helmet, patched sand fatigues, a cream and turquoise check wrap, olive radio |
| Gunner | Amber `#ffb020` | Amber-yellow bucket helm (a teal stripe down it), collar and pauldrons; a patched ochre duster over slate blue; green shells |
| Brute | Hot magenta `#ff2ab4` (was red) | Magenta cuirass and pauldrons, a yellow gorget, green, yellow and bare lames, patched denim, a green drum pack; the iron mask stays dark |
| Rocketeer | Mint `#10ffb0` | Green plate and helmet, patched olive overalls, an orange check headscarf; a canvas pack with three olive launcher rounds strapped in it (`tools/bake/parts/ordnance.ts`) |
| Sniper | Violet `#9a5cff` (was red-pink) | Sand suit, ghillie rags in six colours, a violet check hood |
| Riot | Blue `#2a6cff` | Cobalt plate with a yellow chevron, a yellow stripe over the helmet, patched sand under it, and `militiaShield`: the riot shield painted cobalt with a yellow band. `riotShield` stays dark for the Bailiffs |
| Warden | Cream `#ffe9a0` | A shield technician since 2026-12-27: pale grey plate, a generator and two hexagonal emitters on his back, a four-lens optic, a field projector (`variants.ts` `fieldWarden`, `wardProjector`). Foreclosure's militia keeps the priest: teal robe, cream vestment, plum mitre |

- **The guns are shared** with the Bailiffs, so they keep their paint. Their lit marks moved off red with the types: the minigun's drum
  is the Brute's magenta and the sniper rifle's lens the Sniper's violet, which the Bailiff heavy and sniper now carry too.
- **The partial heads and helmets are baked from the same builders,** so they were re-baked with the bodies and match them: the
  Trooper's and Gunner's wraps show in the torn hood, the Brute's yellow gorget at his neck. The Husk's are untouched.
- **Size.** A bright paint is a bigger atlas: the same noise is more bits on a light colour. `dyed` and `scrapPaint` keep their noise to
  low octaves and small amplitude, and rust changes colour and roughness but not metalness (a noisy alpha channel), which brought the
  heaviest bodies back under 2.5 MB: Riot 2.47, Brute 2.46, Gunner 2.45, Trooper 2.45, Rocketeer 2.36, Sniper 2.35, Warden 2.22 MB,
  each `.bin` plus its two atlases. Partial heads 1.6 to 1.9 MB each, helmets 0.25 to 0.43 MB.
- **The sheet** (`tools/scripts/bureau-sheet.mjs`): at 25 m every type is lighter than the Bailiffs (mean value of the chest, Bailiff
  about 40, heavy 34): Trooper 86, Gunner 80, Brute 63, Rocketeer 84, Sniper 80, Riot 84, Warden 103, and every one is coloured where the
  Bailiffs are black.

#### Foreclosure only

Everywhere else (the Outpost, Outpost Defense, Endless Humans, the Test Range) the human types wear their original paint, the bake from
before the militia. The militia's bakes sit beside them in `public/assets/characters/militia/` under the same names (`trooper.bin`,
`gunnerHelmet.a.png`, `bruteHeadPartialTop.n.png`, the minigun and sniper rifle, `militiaShield`), outside `manifest.json`.
`CharacterLibrary.ts` (`MILITIA`) loads a listed model from that folder when the page's contract (`ACTIVE`, fixed for the page) is
`foreclosure`, and swaps the Riot's `riotShield` for `militiaShield`; on any other page the folder is never fetched. The Bailiffs carry
the militia's minigun and sniper rifle in Foreclosure, the originals elsewhere, and always the dark `riotShield`.

`tools/bake` still builds the militia, and writes under the plain name: after a re-bake of one of these, move its three files into
`militia/` and `git checkout` the originals and `manifest.json`. The originals' builders are in `c4f0586^`.

`SeveredLimb` follows the gore dummy's contract: `root` sits at identity in the scene, `bones[bone]` holds the world
pose. Everything outside the chain is parented to that bone at near-zero scale, so skin blended into the parent closes
over the child cap. Props on the chain are cloned onto the limb, because a limb can outlive the instance that shed it.

### Reactions

`stumble` only poses. The root is the caller's: move it and the feet follow, at twice the cadence for that speed, with the body leaning ahead of them. From a stand the foot that has to catch goes at once. Walking, the gait is left alone, because jumping its phase jumps every limb on it.

`holdWound` is the wound hold section 14.6 asks for. Pass a long `seconds` and refresh it. It picks the free hand: never the arm that was hit, and the left if there is a gun.

None of these exist on skitters and drones, which is how gore and the enemies know not to ask.

### Arm clearance and kneeling

For a two-handed carry, `HumanoidAnimator` brings the support shoulder forward and keeps the eyes and prop on aim.
Both gait and `MovePlayer` use `SupportGrip` in `ik.ts`. It accounts for the distance from wrist to palm and lets the
support hand slide along the prop when the nominal contact is beyond a comfortable reach. The arm bones keep their lengths.

The rig has no collarbones. During a two-handed carry, the upper arm pivots shift forward and outward from their bind
positions according to shoulder width. The shift eases out as the character releases the carry. Keyed moves blend back
to the authored shoulder positions so that planted hands stay put. For both Brutes, `gait.test.ts` checks the arm radii
against vertices on the baked chest plate as the character turns and runs.

`clearTorso` steers free reaches around a rounded chest scaled to the shoulders and guides the elbow forward when the
hand crosses the body. Scripted posture targets, planted palms and intentional wound contact take priority. The chest
approximation does not include individual armour plates or pouches.

For a standard kneel, the thigh length and resting hip height set the drop. As the shin folds, the heel lifts around
the toe. Scripted scenes retain their own drop and foot positions. `gait.test.ts` checks elbow clearance and palm contact
against baked sockets during movement, and checks knee height on several builds.

### Fighting, wounded, afraid (2026-12-26)

The rule the owner set for human soldiers: from 20 m each man reads as fighting, wounded but still fighting, or afraid, and never as a
mix. A man in a fear posture never fires; a man who fires is in a fighting one. The rows are in `postures.ts`, and the look is made by
the one animator. Which row a man is in is chosen in `docs/notes/outpost.md`, "Posture".

- **How he carries the gun is the animator's, not a row's.** `LocomotionInput.aiming` says whether he has it on someone. Left out (zombies,
  civilians, bosses, other players), a body moves exactly as it did before this. Given, he is an armed soldier (`stepCarriage`, `Carry`):
  aiming, the butt sits in the shoulder pocket, his cheek is on the stock and the support hand is under it; not aiming, the muzzle hangs
  and his eyes stay up; running ahead over 3.7 m/s, it is slung across the chest, muzzle low and to his left. It comes up at 15/s, which
  is inside the shortest windup (0.26 s), and goes down at 7/s. `WeaponGrip.stock`, `reach` and `prop` come from the mesh's own bounds.
- **Combat glide** (`glideW`): knees bent, hips 3% of his height lower, a quarter of the bounce, a fifth of the trunk's swing, and quicker,
  shorter steps, more so sideways and going back. Feet stay planted in the world as before.
- **Fighting rows:** `ready` (feet apart and staggered), `guard` (the same, muzzle down, nobody to aim at), `kneelFire`, `cover` (sat on the rear
  heel, gun in close; a barrel longer than half a metre is held flatter, so it does not show over the wall), `peek`, `leanLeft`,
  `leanRight`, and `blindLeft`, `blindRight`, `blindOver`: panic, but firing, the gun out at arm's length and his face turned away.
- **Fear rows** (`FEAR_POSTURES`): `flee` (arms anywhere, uneven stride, looks back, a stumble every 4 s or so), `fleeDuck` (bent double, hands on the
  helmet), `breather` (hands on knees, looking back), and three ways to cower: `cower` (a ball on his knees), `cowerPlead` (one knee, a palm
  out, face away), `cowerHuddle` (squatting, arms over his head). Going from any other row into one of these he starts back first
  (`Postures.recoil`, a third of a second).
- **Nor is a man holding a fighting pose** (`stepLife`, for any armed soldier who is not afraid or in a scripted scene). On his own clock his
  weight goes from foot to foot, he sinks and rises on his knees, sets one foot again every few seconds, breathes, looks round, and the gun
  wanders and follows his eyes. Over 13 s his head travels 15 to 20 cm (1 before). His trunk's weight is a soft spring (`lag`) that trails
  his feet when he starts, stops, kneels or rises, and takes part of every hit. His own shot (`shotKick`) goes through shoulder, trunk, hips
  and head: the chest goes 4 to 5 cm (0.1 before), the hand on the gun 12 to 14.
- **A hit knocks the aimed gun off its line** (`Carry.jolt`; `mountGun` adds what the hit did to the hands). A hand to the leg brings the gun
  down off the shoulder too, unless he is firing. A gun laid on the floor keeps its place in the world (`layGun`); gore calls `settleGun`
  after it has written a physical body's bones, or the gun would swing with the hand.
- **A wounded soldier on the floor** (`floorFire`, `floorCrawl...`, `floorDying`) is not on a physical body, so the animation shows the hit: a struck leg
  kicks its foot 30 to 50 cm (`hitLeg`, `HitShape.floorLeg`), the back jerks 1.8 times as far as a standing man's (`floorTrunk`), and a belly hit
  doubles him up. Face down only the shin moves: a thigh drawn up from there goes into the floor. `downed` (zombies too) is as it was.
- **None of them is a still picture** (`stepDread`), and none of them shivers: `cower`, `cowerPlead` and `floorDying` had the shake of `quake` and
  `tremble` and read as a seizure (owner, 2026-12-26). Fear is slow: heavy uneven breaths of two to three seconds, and nothing repeats faster
  than about once a second but a flinch (`gait.test.ts`). `cowerPlead` pushes you off twice with the open hand, draws it in, sneaks a look and turns away
  again every 5 s, and bends lower and shuffles back 9 cm from a shot or from you inside 8 m (`Attention.near`); `cowerHuddle`, which the owner
  likes as it is, rocks, sobs in the shoulders, gasps, and grabs his helmet again after every bang; `floorDying` draws a knee slowly up and lets it
  go, and a hand slides off the wound to the floor and gropes back. It reads `palm`, `helmL/R` and `curl`, on a clock
  and a pace of his own (`gait.test.ts` holds that two men never match). A finisher's scene fades it out.
- **The panicked run** (`panicRun`, `panicRunLeft/Right`): a man whose nerve is gone, running with his gun. Bent low with his head in, the gun forgotten
  at the end of a slack right arm (`dangle`: muzzle to the floor, never through it, never on anyone), the left hand on his helmet but for
  the looks back, on `flee`'s uneven stride. Hurt (`...Left/Right`), that hand goes to the wound and the bad leg limps.
- **`lay`: a cowering man's gun is on the floor beside him.** The prop still hangs from his hand bone and is moved from there, so nothing
  about ownership changes. Once down it stays where it is (`settleGun`) while he is shot, falls, lies and gets up. `regrip` puts it back
  in his hand at once when he is disarmed, on reset, and when gore takes the body before the gun has reached the floor.
- **A push does not stand a low man up.** A soldier whose posture lets his hips down by more than `LOW` (kneeling, squatting, cowering) and
  who is not walking anywhere himself stays down when a hit moves him: he slides and sets his feet again. The walk reads how far his root
  really moved, so a chest hit used to look like the start of a walk, and nobody walks on his knees.
- **Wounded rows** are fighting (or fleeing, or lying) with one thing plainly wrong. Each is one row, so it crosses to co-op guests as any
  posture does. Six numbers of a row make them (`PostureShape`):
  - `limp` (-1..1, + is his left leg; `limpLeft`, `limpRight`, `fleeHurtLeft/Right`): the gait's clock runs 65% faster while the bad leg carries
    him and 26% slower over the good one, so he is off it at once and swings it long; that foot clears the floor by 40% of the usual; his
    hips dip 7% of his height onto it and his trunk goes over with them. Standing, his weight is on the good leg and the other foot is out ahead on its
    toe. Planted feet still do not slide (`gait.test.ts`).
  - `swap` kneels him on the left knee (`limpKneelLeft`; `limpKneelRight` is on the right), so he always goes down on the bad one.
  - `low` holds a raised gun against the ribs, not in the shoulder (`hunched`, the gut: folded 40 degrees with his head up at you; `lung`: heaving).
  - `twist` turns the trunk side on under a head and gun that are not (`armLeft`, the pistol at the end of the good arm and the bad one held in or
    hanging; `armRight`, the same with the pistol in the left hand). `pistol` is as it was, for the scripted people who use it.
  - `woozy` (`dazed`): sways, head down and shaken every 2.3 s, a hand going up to it and back, the muzzle wandering, less while he aims.
  - `prop`, `curl`: on the floor (`FLOOR_POSTURES`). `floorFire` is up on the left elbow with the pistol out ahead, one knee drawn up;
    `floorCrawlLeft/Right` hauls himself in pulls, the dead leg trailing flat and the good one shoving; `floorDying` is on his side, curled round it.
  - `tend` is a man seeing to himself: one knee, gun on the floor, head down at his own hands. No hands in the air, so not a prisoner.
- **How bad it is shows** too: a fighting or floored soldier stoops by the health he has lost, from 70% down (`setHurt` in `EnemyManager.animate`, at
  most 38% of `HurtShape`). Elites and bosses do not.
- **Nothing goes into the floor:** sat back on his heels (`sit`), the hips go back as far as they go down (`shift`), or the knees end up under it
  (`gait.test.ts` holds this for four bodies).
- **Going down is the fall's job, not the pose's.** A floored man keeps his standing posture while his fall is still coming (`worn`, `e.fallIn`), so
  the ragdoll takes him from his feet. Where gore has no room for one he goes down from the pose he is in over 0.6 s (`POSE_MATCH_FALL`). Handed
  back lying, he rolls to his crawl along the floor, each arm and leg kept out of it by itself (`limbsAboveFloor`), and hauls himself round in the
  pulls he crawls in (against his own pace: on one arm or none he still comes round), at 1.2 rad/s (no health) to 2.2 (full) at the height of one: 1.3 s (full health) to 2.2 (a quarter) to bring a pistol to bear on a player straight
  behind him. One floor posture eases into another slowly too (`FLOOR_EASE`), so a man giving up his crawl sinks over a second.
- **Look at them** at `/?sandbox=soldiers&who=trooper&shot=advance&view=side,front` (`src/sandbox/soldiers.ts` lists the shots), with
  `tools/sheet.mjs` for motion, or all of them standing with `tools/scripts/outpost-poses.mjs`.

### On hands and knees: the `braced` posture (2026-12-06)

`postures.ts` has a `braced` row and four numbers any scripted shape (`Postures.script`, an execution's victim keys) can
carry. All are 0 in every other row, so nothing else changed.

- `fours` (0..1): down on his hands and knees. The animator (`HumanoidAnimator.plant`) puts each wrist on the floor under
  its shoulder (0.008 body heights wide, 0.022 forward), a palm's thickness up (`PALM_DROP` 0.015), turns the hand palm
  down and flat, fingers forward and 0.22 rad in (`palmDown`, from the hand bone's own rest frame), elbows back. The hand
  is pinned the moment `fours` reaches 0.97 (`floorOn`) and holds still while the trunk moves over it; it steps again only
  if the shoulder goes 0.07 body heights from over it, or `fours` falls under 0.5. The floor comes from `groundAt` (a
  step under the hand counts; anything 0.35 m off is ignored). On all fours the pelvis tips 0.92 rad forward with the
  back, and the neck stops lifting the eyes: it carries on from the back, laid level with the floor (`neckLevel`, read off
  the chest's own up: Euler angles flip as the chest passes level), and the head hangs from it by `head`.
- Every body fits itself: the back bends until the shoulders sit 0.95 of an arm's length from the pinned palms (elbows
  about 20 to 50 degrees), and the hips settle until the knees are 0.024 body heights over the floor (`fourFit`,
  `fourSink`, slow integrators fitted only once the hands have landed). One posture serves a Trooper, a Warden and a
  long-armed Stalker.
- `breath` (1: out of breath; more is panic): the back and shoulders heave 2.1 times a second (`heave`: bend and hips).
- `quake` (1: a hard shiver of fear): the shake in the trunk itself, hips, back, shoulders and head, on two beating rates
  (`shiver`). A planted hand does not shake (`tremble` leaves it): its arm shakes over it.
- `turn`: radians the head is turned to his left.
- `ax`, `ay`, `az` (2026-12-07): asymmetric hand offsets (arm lengths, chest axes) added on top of `x, y, z` for the right hand and subtracted from the left (`+ax` further out on right / further in on left; `+ay` higher on right / lower on left; `+az` further forward on right / further back on left). Zero in every built-in row, so existing postures are unchanged; used by `faceDent` for the fencing response and uneven ragdoll hand-off.
- `anim.fours` and `anim.plantAt(side, out)` (the pinned palm, world) are public: executions measure `handsPlanted` with them.
- `braced.test.ts` holds it on seven bodies: palms within 0.02 cm of the floor, sliding under 0.1 cm, shoulders within
  12 cm of over the palms, elbows 20 to 56 degrees, back 78 to 87 degrees from upright, neck level within 0.1 degree,
  knees 3.5 to 4.7 cm over the floor, the chest heaving 2 to 3 cm, and no trunk bone still for more than 0.07 s.

### Getting up

`getUp.ts` is two clips, keys on a 1.85 m body: hips, spine, ankles, wrists. IK does the rest, so one clip fits every humanoid and a missing limb just is not solved. Lead side is mirrored at random.

- Face down: the head lies toward +Z. Press up, hands and knees, lead foot through, stand. Face up: the feet lie toward +Z. Sit up, hand behind, rock forward over the feet, stand. So the yaw comes from how the body lies, and nothing turns on the way up.
- `getUp(kind, seconds, hurt, startU)` takes over from whatever is on the bones and blends out of it over 0.42 s. The last 16% fades into ordinary standing, which has been posed underneath all along. A body with no legs has no clip: it blends 0.7 s into its crawl. With `startU` (0..1) the clip starts that far in and plays the rest over `seconds`, blending in over 0.25 s: gore's struggle has already pushed the body up on straight arms (0.24, before the knees come under) or sat it up (0.3).
- `poseGetUpStart(kind, hips)` writes the first frame onto the bones for gore to read joint targets from, and `poseGetUpAt(kind, u, hips, flip)` any frame; the clip that follows keeps that `flip`, its lead side, which is otherwise mirrored at random.
- `keepAboveFloor` lifts the hips if a blend or an odd body shape would put a low joint through the floor. It is there because a blend knows nothing about the floor, and the keys were made on a Trooper.
- A gun hand hugs the weapon in and the other arm does the pushing.

## Rendering

- One `MeshStandardMaterial` per model plus a far variant. All instances share it. Four programs cover the whole cast.
- Per-instance state rides in spare texels at the end of the instance's bone texture: 32 wounds, blood, burn,
  frost, flash, fire. No per-object uniforms and no extra draw state. The texture is 16 x 16 for every rig, which spares each
  fetch an integer divide. 37 bones take 148 texels; after them come `EXTRA_PARAMS` (blood, flash, burn, frost), `EXTRA_INFO`
  (wound count, seed, fractures, most worn region), two `EXTRA_FIRE` texels, 32 wounds of 3 and three wear texels: 251 of
  256 (`EXTRA_*` in `anatomy/glsl.ts`). **Five are free.** (Out of date: the texture has been 32 x 32 since the blood map
  went in, and the openings of "The layer under the skin" take 37 more texels after it; about 680 are free on a
  humanoid.) A new block goes at the end, before `EXTRA_TEXELS`, which must
  count it so a severed limb takes it along (`copySurfaceTo`). The second fire texel's spare channels are spent too: `z`
  holds which organs have been thrown out of the body, a bit each (`takeOrgan`; what is under the skin leaves those
  out), and `w` how dry its blood is (`setDry`).
- Object-space normal atlas, rotated by the skin matrix in the vertex shader. No tangents, no tangent seams.
- Atlas A is sRGB albedo with metalness (alpha below 0.5) or emissive (above) packed in alpha. Atlas B is normal plus
  roughness.
- LOD 0 and 1 use the atlas. LOD 1 respects UV seams, so it only drops to about 40%. LOD 2 is simplified on the welded
  mesh to about 14% and paints from vertex colour with no micro detail.
- Stump caps are extra indices appended to a second geometry per LOD. A healthy body never draws them.
- Cap bones are outside the scene graph until shown, so they cost nothing on a healthy body.
- Hit flash fades in `mesh.onBeforeRender` from `ctx.time.elapsed`, so a corpse nobody updates still fades.
- Authored albedo goes through a lift curve in the shader, and `uFill` adds a floor under the baked light, because true
  albedo left gear pure black in the map's shadows. Both are readability choices, not physics.

## Wounds

`src/characters/anatomy/`. What is left on a body short of losing a limb. What a hit leaves is decided in `gore/wounds.ts`: see `docs/notes/gore.md`.

| File | Job |
|---|---|
| `wounds.ts` | `WoundBook`: the list on one body, in the bone texture. Merging. Pure data, tested in Node |
| `glsl.ts` | The maths the skin, the inside and the backing share |
| `build.ts` | `buildInterior`: what is under the skin, fitted to the baked mesh at load, at two levels of detail; `measureBody` |
| `interior.ts` | Its material: the raw look and the charred look |
| `backing.ts` | The inside of the skin: the far wall of the body, and an opened body's shadow |
| `open.ts` | `OpenBook`: where a body's skin is open (strips, bores, patches, and fire's number). Pure data, tested in Node |
| `legacy/` | The inner body and its material as they were before 2 Dec 2026, for `?underskin=0`. Not maintained |
| `fracture.ts` | `FracturePose`: broken joints on a body still being animated |

**A wound is a slot, not a sphere.** Hit capsules only roughly follow the skin. A small sphere at the hit point cuts nothing when the skin lies under it. A slot along the shot's own line is right sideways by construction, and its depth is forgiving, so nothing on the CPU has to find the skin. A gash is the same slot with length. It measures square to its axis, so it follows a curved body when its two ends are a chord across it. Kinds are in `WoundKind`: hole, exit, crater, gash, burn, graze, dent.

**Draws.**

| Body | Skin | Extra |
|---|---|---|
| Healthy | `a.material`. No wound code at all | None |
| Paint only (burn, graze, dent) | `a.woundMaterial` | None |
| Opened, LOD 0 (under 26 m) | `a.woundDiscardMaterial`, no longer casts | Interior and backing, one draw each. Backing also replaces the skin in the shadow pass |
| Opened, LOD 1 (26 to 60 m) | The same | The same two draws, with the interior's lighter level (`interiorFar`). Before 2 Dec 2026, and with `?underskin=0`: backing only |
| LOD 2 and past | `a.farMaterial`: no wounds drawn; openings are painted, and a stripped band is drawn in to the bone | None |

"Opened" is a wound that cut (`book.open > 0`) or skin that is open (`opens.any`: see "The layer under the skin").

Corpses keep their LOD up to date through `Gore.updateBodyLod`, one body a frame, because nothing else sets it after death.

**Under the skin**, deepest last: inner body (trunk lofted through the skin's own cross-sections, a shaped sleeve of muscle round each limb segment, a mass at each joint, a thin layer over the skull), rib cage, spine, pelvis, skull with jaw and teeth, long bones, the bones of the hands and feet, lungs, heart, liver, stomach, bowel, eyes. Rebuilt on 2 Dec 2026 (gore overhaul 2, stage 1: next section); about 28,000 triangles per archetype at the nearest level and 11,000 at the next, shared (it was 9,500 at one level). Each layer is removed in the middle of a wound by how deep it went, so a bullet shows flesh, a cannon shows ribs and lungs, and only a crater 7.5 cm deep breaks bone.

### The layer under the skin (gore overhaul 2, stage 1, 2026-12-02)

One layer for everything that takes skin off a body and shows what is under it, built once so that bullets (stage 2b) and
fire (stage 3a) only drive it. Stage 1 changed no weapon and no fire behaviour; stage 2b's strips, bores and worsening
chest call it from hits (`docs/notes/gore.md`, "Strips, bores and a chest that gets worse").
What did change in play: the inner body seen through today's wounds is the new one, it is drawn at the next level of
detail too, the far wall of an opened body is dark red and not flat black, and a wound in a burnt body shows charred
flesh and not raw. **Switch: `?underskin=0`** (`DevFlags.underSkin`, read once at load) gives the old inner body, the old
far wall, and makes the four calls below do nothing.

**One value, two drivers.** "The skin is open here" is one number a point, 0 to 1 (`OPEN_COMMON` in `anatomy/glsl.ts`),
read the same way by the skin (`material.ts`, `OPEN_DRIVER`), by the inner body (`interior.ts`) and by the far wall
(`backing.ts`), so the three agree about what has gone. Under `OpenDepth.skin` (0.3) the skin is still there, and is painted
by the one skin-gone path (`SKIN_GONE`): bruised, then raw, with the fat under the skin as a pale line at the very edge.
Past 0.3 the skin's pixel is thrown away and the inner body shows; past `OpenDepth.muscle` (0.6) the muscle has gone too;
past `OpenDepth.bone` (0.9) everything, and the far wall is cut, so there is daylight. An opening ramps from its edge in to
its own depth over a few centimetres, so a deep one is a funnel. Every edge is ragged by the direction from the opening's
own line, never by a noise read at the pixel: skin, flesh and far wall are at different places and must still agree.

- **Bullets' driver: openings** (`anatomy/open.ts`, `OpenBook`). Up to 12 a body, three texels each after one head texel,
  in a new block at the end of the bone texture (`EXTRA_OPEN`, 37 texels; `EXTRA_TEXELS` counts it, so it goes with a
  severed limb, a baked body's snapshot and a reset). Three shapes: a **band** right round a limb between two flat ends (a
  strip), a **bore** along a shot's line (a little wider where it comes out), a **patch** (a bite out of the body at a
  point on the skin, its line running in towards the bone). Bands that touch on one limb become one; a patch opened again
  from inside itself grows; a thirteenth opening replaces the smallest.
- **Fire's driver: one number** in the head texel (`setBurnOpen`, 0 to 1). It opens the skin in holes that spread from
  where the fire caught (`setBurnOrigin`; with none, everywhere at once): `open = (f x 1.5 - distance share x 0.5 - patches
  x 0.55) x 1.6`, with `patches` a noise by place alone (`op2Patches`). At 0.3 there are holes where it caught; at 0.5 the
  skin has mostly gone there and is holed at the far end of the body; at 1 all of it has gone. Plate (metal) does not burn
  open: it stays, sooted. What is left of the skin round the holes is drawn in 1.4 cm so it lies on the body under it.

**The API** (`Character`; a loose limb, `SeveredPart`, has the first three too). World points, as `wound` takes them.

| Call | What it does |
|---|---|
| `stripLimb(bone, worldPoint, half, depth = OpenDepth.toBone, char = 0)` | A band round the limb segment `bone` (upper arm, forearm, thigh or shin), centred as near the point as the segment allows (never within a tenth of its length of a joint) and `half` metres either side. On any other bone it is a patch of that size |
| `boreThrough(bone, worldPoint, worldDir, radius, char = 0, depth = OpenDepth.through, ragged = 0.6)` | A tunnel along the round's direction, from 14 cm outside the point (stage 2b; it was 6: gear baked into the skin, a Trooper's pack, stands proud of the hit capsule) right through. `depth` over 1 (to 2) makes its wall steeper, so it is open nearly to its edge; `ragged` 0 a clean edge to 1 torn (2026-12-05, for a scripted tunnel through a head: `docs/notes/gore.md`, "Breaks dealt by hand") |
| `openPatch(bone, worldPoint, radius, depth = OpenDepth.toMuscle, char = 0)` | A bite at a point on the skin. Call it again from inside to widen or deepen it |
| `setBurnOpen(0..1)`, `burnOpen` | Fire's driver, above |
| `setBurnOrigin(bone, worldPoint)` | Where the fire caught; called again (stage 3a), another place it eats in from: up to `BURN_PLAIN` (3) more, 28 cm apart, each opening on its own clock from when it caught (`burnPoints` counts them) |
| `setBurnSpeck(slot, bone, local, radius)` | A white phosphorus speck's hole (stage 3a; slots 0 to 2): `local` in the bone's own space, as `gore/phosphorus.ts` keeps a speck; open to the bone (0.86) out to `radius`, ragged; 0 takes it away |
| `fireOpenOver(bone, up)` | Fire's burn-open at a point over a joint, without the noise and as the skull face would have it (the CPU twin is `fireOpenAt` in `anatomy/glsl.ts`) |
| `headgearOn(out)`, `meltHeadgear(0..1)`, `shedHeadgear(out)` | The props worn on the head; the prop going soft (sinks, tips forward, squashes, charred) while gore melts a pooled copy of its shape on it (`gore/headgearMelt.ts`; the LOD swap leaves a melting shape alone); sloughed off: hidden on its bone for gore to drop a charred copy. Reset shows it again with its own shape and place. The face is the skull for three in four (`burntFaceFor`) |
| `openings` | How many openings the body carries |

**The cap (stage 2b, `insideCap.ts`).** Every body with an inner body registers once (`insideBodies`); each frame gore
ranks the ones that want the full inner body by distance and lets only the nearest `?insides=<n>` (6) have it
(`rankInsides`, `Character.wantsFullInside`, `allowFullInside`); the rest draw `interiorFar`.

`OpenDepth`: `toMuscle` 0.5 (skin gone, muscle shown), `toBone` 0.78 (muscle gone, bones, ribs and organs shown),
`through` 1. `char` 0 is raw, 1 charred. All return false, and do nothing, on a machine, on anything that is not a flesh
humanoid, and with `?underskin=0`. Openings never heal.

**How stage 2b calls it.** Where 2a's rule says "strip": `char.stripLimb(hit.bone, hit.point, 0.06 to 0.1)` on the host's
word (it is the host that decides strip or cut; the point is in the hit already, so the strip itself needs nothing on the
wire). A second strip on the same segment joins the first. For a bore: `char.boreThrough(hit.bone, hit.point, hit.dir,
radius)` with the radius by gun (about 0.04 for the Sabot and the Lance, 0.03 Hyper and Ultra Mag, 0.015 AP); on a plated
body only on the host's word. A strip on a body that is already burnt: pass `char = 1` (or the body's `burn`): the band
then keeps charred flesh on the bone. A loose limb takes its openings with it (`copySurfaceTo`).

**Nuclear flash.** `Character.setBlastSide` stores the horizontal wind in the spare `EXTRA_BURN.zw` components
in bind space. The surface shader and both versions of `fireOpenAt` limit the burn to the side facing the light,
so the division turns with the ragdoll and survives a cut. Ordinary fire leaves this direction at zero.
Nuke bands A and B use the original skin and interior geometry with a detached palette and their own material in
`gore/nukeSurface.ts`. A shared pair of shoulder and pelvic girdles scales to the humanoid rig before skinning.
The flash switches directly between glowing flesh and char. Torn muscle has dark fibres, wet highlights and a thin
ember edge. C uses the ordinary skin and interior on physics, with extra strips of exposed bone and seared muscle
only where the stored blast direction is present. The normal fire cling threshold and the Lance's blue vapor shader
are unchanged.

**Stage 3a (done 2026-12-02; `docs/notes/gore.md`, "Burnt away").** `gore/burnBody.ts` drives `setBurnOpen` (alive to
0.4, a corpse to 0.55 to 0.94), new burn points, the speck holes and the headgear; `EnemyManager.burnLook` sets the face.
**Burn points** are a block after the openings (`EXTRA_BURN`: a head texel, x the slots in use and y the widest speck's
hole, then 6 texels, a bind-space point and in w `1 + start` for a plain point or `2 + radius` for a speck), read by
`op2FireOpen` and its CPU twin `fireOpenAt` (the baked far body and the headgear use it). **Plate** still never burns open,
but above the neck of a skull-faced body (`op2FirePlate`: a Trooper's goggles and respirator are metal in his skin) it
burns away with the face. The plan as it stood before 3a was built: beside the `setBurn` and `setBurnThrough` it already
drives (`gore/fire.ts`), once the char is whole: `skin.setBurnOpen(k)` rising with the burning, to about 0.5 for a body burnt out ("partly gone") and up to 0.9 for
one burnt right through. `setBurnThrough` still shrinks the skin and paints it where it has not opened; its painted bone
slivers should be turned down as `setBurnOpen` rises, since real bone now shows (`SKIN_GONE`, `sChar > 0.5`). White
phosphorus (3c): one `openPatch(bone, point, radius, OpenDepth.toBone, 1)` a speck, called again with a larger radius as
it eats in. **Burnt faces** (two, the owner keeps both; see "The shredded look" below): when the body catches fire call
`char.setBurntFace(burntFaceFor(enemy.uid))` (`burntFaceFor` in `anatomy/open.ts`), take the helmet, goggles and
respirator off as the fire reaches the head, and the face shows through `setBurnOpen` with nothing more.

**The inner body** (`anatomy/build.ts`, fitted to each archetype by measuring its own skin: `measureBody` for limb
thickness, the head's box for the skull, the hand's and the boot's for theirs).

| Part | What it is now |
|---|---|
| Limb bones | Skinny, as thick as the old inner body's (the owner's choice, 2 Dec 2026): at the middle of the shaft the humerus is 0.22 of the arm's flesh radius, the forearm pair 0.14 each, the femur 0.2, the shin bone 0.24 with its sharp front edge, the thin one behind it 0.1 (`r` in `longBone` is these over 0.86, the shaft's waist). On the Husk that is a humerus 20 mm across, femur 31 mm, shin bone 20 mm (stage 1 first drew them 28, 36 and 33 mm). Knobbed, flared ends that round off, scaled with the shaft; a knee cap the same |
| Muscle | A sleeve a segment with its own form (biceps and triceps, a forearm that narrows to a flat wrist, quads, a calf that is all at the back and ends in a tendon), rings every 2 cm; fibres run along the limb (`aFibre`), pale tendon at the ends |
| Skull | One sculpted surface: brain case, brow, two sockets sunk 3.6 cm and dark inside, the nose's opening, cheek bones and the hollows under them, upper jaw. A separate lower jaw (body, chin, a blade up to each ear), 14 teeth a row, eyes, and 5.5 mm of flesh over all but the eyes, the nose and the teeth. All on the head bone, so `standIn` and `fold` (the partial heads of `src/gore/stumps/`) take it away with the head's skin |
| Hands, feet | Wrist bones, four palm bones, three joints a finger and a thumb, clawed; heel, arch, five long bones and toes. One pose for every body (the rig has no finger bones) |
| Trunk | As before (ribs, spine, pelvis, organs; rib radius 7.5 mm and collar bone 9 mm, as the old inner body had them), the breast bone a flat blade |

Every vertex also carries where it goes when its flesh is drawn in to the bone (`aIn`) and how thin the flesh is there
(`aFibre.z`). The first is the taper at the end of a stripped band and the shrink of charred muscle; the second is where
fire bares bone first.

**The two looks** (`anatomy/interior.ts`).

- **Raw:** wet red muscle with fibres, pale tendon at its ends, a thin line of fat where the skin stops, pale bone with
  blood on it. At the ends of a band the skin is drawn in to the flesh (so it lies on the meat and does not stand off it
  like a sleeve), the flesh fills the torn mouth and comes down to the bone in a taper, with strands hanging on past it.
  In the open it is lit a second time by the brightness of the light on it (the skin's own rule for bared flesh), not by
  a fixed amount, so a stripped limb does not glow in a dark corner.
- **Charred** (an opening's own `char`, fire's opening, or char on the skin round any wound): a matt brown-black crust,
  lumpy and split, drawn in about a fifth of the way to the bone; bone a sooty grey-brown; teeth still pale; eyes and
  organs shrivelled black. **Never a clean skeleton**: charred flesh comes off the bone in fist-sized lumps, only where
  it is skin over bone (shins, forearms, hands, the face, the ribs), never more than 0.55 of the lumps there
  (`OP2_CLING_MOST`), and the flesh round each gap sinks to the bone so what is left is lumps on bone, not a shell with
  holes. A thigh, a belly and the joints lose nothing. The splits glow by the body's ember (`setEmber`), as the crust's
  do. It gives back no more light than 0.03 (flesh), 0.1 (bone), 0.2 (teeth) however hard it is lit (`COAL`), the skin's
  rule for char: at 0.045 a weapon light turned a burnt body orange.

**Faults of the old layer, and what was done.** (Stage 1's own list; the owner then asked for the old ragged edges and
flaps back: "The shredded look" below.) Near-black facets on the far wall: a stripped limb's far wall is cut with
its near one, and what is left of the far wall is shaded dark red by how it faces. Skin edges that followed the 3 to 5 cm
triangles, and loose flaps: they came from a deep crater sinking the skin's own vertices; an opening moves no skin but at
a band's ends, and its edge is worked out at the pixel. Bones too thin: above. Not drawn past the nearest level: above.
Also fixed on the way, in `material.ts`, with the switch: the rim light is taken off the surface as built on char, where
it used to draw a pale blue line along every split of a burnt body's crust.

**Far off.** At the next level (26 to 60 m) openings are cut and the lighter inner body is drawn. Past that (and on a
baked far corpse, `bakeSkin`) an opening is painted on the skin, muscle then bone, charred if it is, and a stripped
band's skin is drawn in to 0.42 of the limb's thickness, so a stripped calf is thin at any distance.

**Cost.** `tools/scripts/underskin-bench.mjs`: 10 Troopers at 3 to 8 m, Test Range, dpr 2 at 1440 x 900, RTX 4090,
frozen frames timed round-robin with a GPU sync at each end, best of 10 rounds of 6, against the same frame with the
bodies hidden.

| 10 bodies | Frame time | Draws | Triangles (with shadow passes) |
|---|---|---|---|
| Whole | +0.21 ms | 24 | 359,000 |
| Each with a stripped calf, a stripped bicep, an opened chest and a bored thigh | +0.33 ms (median +0.25) | 44 (2 more a body) | 770,000 (41,000 more a body) |
| The same at the next level of detail | +0.19 ms | 44 | 304,000 |
| The same at the far level (paint) | +0.12 ms | 24 | 66,000 |
| Burnt and burnt open as well (0.6) | +0.23 ms | 44 | 770,000 |

So on the dev PC an opened body costs about 0.01 ms, which is inside the noise of the runs. **For the owner's M1 laptop
this is an estimate, not a measurement:** the old inner body cost about 0.19 ms an opened body there (the 20-body table
under "Measured", taken on the Mac); by triangles a stripped or burnt-open body up close should cost about 0.35 ms, so 10
of them about 3.5 ms, and more if they fill the screen. Two things keep that down: a body with nothing but bullet holes
draws the lighter inner body at any distance (`insideGeometry` in `Character.ts`: 11,000 triangles, near the old 9,500;
through a 2 cm hole they cannot be told apart), and past 26 m every body does. If burnt bodies pile up on the Mac, stage
3a should give the full inner body to the nearest four to six and the lighter one to the rest; it is one line there.

**Co-op.** Nothing new crosses the wire for this layer: openings and `setBurnOpen` are each screen's own drawing, as wounds
are. What 2a's rules decide (strip or cut) is theirs to send.

**Tests and pictures.** `anatomy/open.test.ts` (13, with the burnt faces). `tools/scripts/underskin-proof.mjs` writes every case straight on to
a body on the Test Range (`CASES=`, `TAG=`; add `&underskin=0` to the URL for the same cases the old way, `&light=1` for
the weapon light): a stripped calf and bicep, an opened chest, a bored thigh, the charred calf, the burnt Trooper, the
face (muscle, skull, burnt), a hand, a foot, and the far levels.

**Not done, and known weak spots.** (Bullets open bodies since 2b, fire since 3a.) The inner body casts no
shadow of its own: a stripped limb's shadow has a gap where the skin was. Muscle is a shell: through a wide patch on the
trunk the space between the muscle and the ribs is empty, and the cut edge of a sleeve has no thickness. Skin has no
thickness either: where fire leaves pieces of gear that stood proud of the body (a pouch, a glove's cuff), they can
still read as loose shards. A Trooper's helmet, goggles and respirator are a prop on the head, so his burnt face shows
only when 3a takes the helmet off. Hands are one clawed pose and do not match a hand closed on a gun.

**What has to stay true.**

- **Everything inside is cut away except under a wound.** It does not fit the skin exactly and does not have to, but take that test out and it pokes through everywhere.
- **The far wall is not a shrunk copy of the skin.** Pulling a surface in along its normals turns thin gear inside out, and it comes through the far side as black spikes. Backing is the skin's own geometry, back faces only. It also has to be the same LOD as the skin: the lower LODs stick out past it at silhouettes.
- **Do not make the skin double-sided.** It is what the backing replaced: a third more shading for a whole body, 1.1 ms over 20. `discard` alone measured 0.3 ms.
- **The skin's own program cannot draw into the moon's map.** It samples that map, and WebGL drops the draw as a feedback loop. Hence `backing.ts`, with `material.allowOverride = false`, which three's scene override respects. `isOrthographic` tells the two passes apart, because the moon is the only orthographic camera a body sees.
- **`aEdge` is why holes appear on flat plates.** Whether a wound is near is worked out per vertex and interpolated, and on a plate all three corners of a triangle can be far from a hole in its middle. Each vertex adds the longest edge touching it to its reach, which is enough to never miss one. Before it, stains stopped in straight lines along triangles.
- **Reach comes first.** The first texel of a wound holds its centre and how far any trace of it reaches, so almost every pixel and vertex skips a wound on one fetch.
- **The skin's slot depth does not follow the wound's depth.** It only says where the skin can be. Tied to depth, a 12 cm exit reached through to the front of the chest.
- **The wall of a small hole is drawn on the skin.** Flesh lies centimetres behind gear, and through a 2 cm hole most angles see past it to the dark. The last of the skin inside the tear is shaded as meat falling away, and only the middle is discarded.
- **Channel g of the detail texture is cloth weave.** Used on anything else it looks like a bandage.

**Merging.** A new wound that overlaps one already there grows it, by area, up to a limit for that bone, and digs it deeper. A hole that reaches 3 cm becomes a crater. So sustained fire takes a chunk out with no special case. With all 32 slots in use the faintest paint goes first, then the two closest wounds merge. A new wound always lands. The two sides of a limb lie close in bind space, so wounds facing opposite ways do not merge.

**Regions.** In the A-pose an arm lies inside a chest wound's slot. Each wound carries which parts it may touch, as bits, and each vertex belongs to one part by its heaviest bone. Near a shoulder or hip a wound takes in both.

**Wet bodies run.** A wound's stain reaches further below it than above (`op2Run`), and with bloodiness further still: three times as far at 1
(`op2RunWet`, used by the skin and by the vertex test of which wounds are near), broken into rivulets by a stripe of the detail noise that
hangs down the bind pose. A man shot again and again (gore's `BloodField.onHit` raises bloodiness with each round) streams blood down
from every hole. `tools/scripts/gore-b-wet.mjs` shows the same holes at 0, 0.35, 0.7 and 1.

**Wear you can see** (`anatomy/wear.ts`, the gore update's step W1, 2026-11-19). A limb shows how near it is to coming off:
its skin is torn through to red muscle as its health pool is spent, bone shows near the end, and the last of the pool takes
the skin all the way round the joint it comes off at. **Only what is seen**: nothing reads it back, and the pools, the
severing and what a maimed enemy does are untouched (`src/enemies/wear.test.ts` runs the same rounds with it on and off).

- **Data.** `Character.setWear(region, spent, kind)`, `addWear(region, share, kind, most)` and `wearOf(region)`. One float a
  region (the 11 `GoreRegion`s, `WEAR_REGIONS`) in three texels after the wounds (`EXTRA_WEAR`): the amount under 1, and in
  the twos what did most of the damage (`WearKind`: `tear` rounds and blows, `cut` a blade, `strip` a blast, `burn` fire,
  which draws nothing here: the char is fire's). `EXTRA_INFO.w` holds the most worn region, so a whole body skips all of it
  on one fetch. Wear never heals. It goes with a severed limb (`copySurfaceTo`) and is cleared when a body is reused. Only a
  humanoid with flesh under its skin wears: a machine's `setWear` does nothing.
- **Who writes it.** The damage model (`enemies/damage.ts`): `spendPool` calls `showWear` with `1 - left / whole`, so a limb
  or a head is drawn exactly as spent as its pool; one hit moves it by at most `WearTuning.step` (0.5), so a limb one blow
  takes off whole does not arrive flayed. The trunk has no pool: a hit on the chest or abdomen adds `trunk` (0.55) of the
  share of health it took, a blast 0.6 of that to both, to `trunkMost` (0.7). A co-op guest's copy is worn from its own count
  of the limb pools (which it already keeps, scaled to the host's health), and its head from a count kept on the skin alone,
  because the head's pool is the host's to spend. Nothing is sent.
- **In the shader** (`material.ts`). `WEAR_VERTEX` gives each vertex `vWear`: the most worn region with a real hold on it
  (so the wear reaches a little across a joint), how near it is to the joint that region hangs by times how nearly spent it
  is, and the shares a blade and a blast did. `WEAR_DRIVER` turns that into how far through the skin a pixel is, by a
  threshold walking through noise: ragged patches for rounds, long slanting cuts for a blade, sheets with a scorched look
  for a blast. About the share of the skin that is torn is the share of the pool that is spent.
- **Skin gone: the one path** (`SKIN_GONE`, shared with fire). Whatever takes skin off a body without cutting a hole in it
  sets two numbers and the same code draws it: `sThrough` (under 0 whole; from 0 a raw edge with a bruise outside it; 0.12
  to 0.24 down to muscle, fibres along the body, fat near the edge; from 0.5 bone, as long slivers with blood on them) and
  `sChar` (0 raw and wet, 1 burnt black). It is painted on the skin and sunk by the bump, so it costs no draw, works at
  every level of detail and on a severed limb, and reads from across a room (bare flesh takes the warm light from the eye
  that the inside of a wound takes: `sBare`). **For fire's burn-through:** compute your depth from the burn and its origin
  and write `sThrough = max(sThrough, yours); sChar = ...` beside the wear driver; do not add a second look. Far off
  (`OP2_FAR`) there is no noise, and the vertex's wear is the depth: a worn limb is a red limb at 60 m.
- **What it is not.** The skin is not removed: there is no hole to see into, and the modelled interior is not shown (that
  stays for wounds). A worn limb is as thick as a whole one. Corpses keep the wear they died with but a corpse's own limb
  health (`GoreTuning.corpseLimbHealth`) does not add to it. Titans and other machines do not wear.
- **Not the katana** (owner, 2026-12-06): `wearScaleOf` is 0 for every katana move, so its hits wear nothing; the blade's
  `cut` look (long slanting tears) hid its carved gashes. Other blades still wear. `docs/notes/gore.md`, "No coat of blood
  from the katana".
- **Switch:** `?wear=0`, or the lab's "Wear on limbs" row (`DevFlags.wear`): nothing is told to the skin.
- **Cost.** No extra draw and no new program. 20 Troopers at 5 to 13 m, dpr 2, a GPU sync a frame, best of 8 rounds of 30
  (`tools/scripts/wear-cost.mjs`): 1.33 to 1.46 ms with one graze each and no wear, 1.27 to 1.35 ms with every region worn to
  0.8, three runs: no cost that can be measured on the RTX 4090.
- **Looking at it.** `tools/scripts/wear-gallery.mjs` (any types, regions, kinds and levels at 3, 10 and 20 m on a frozen
  clock) and `tools/scripts/wear-live.mjs` (the game's own damage: an arm round by round until it comes off, a blade, the
  chest, one blow). Tests: `anatomy/wear.test.ts`, `enemies/wear.test.ts`.

### The shredded look (2026-12-02, after the owner's review of stage 1)

The owner kept stage 1's skinny charred body but wanted the old wounds' gore back: stage 1's strips, chest and thigh
were too clean (a neat oval window with white rod ribs, a thin red line at a strip's ends). This pass puts the old
shredded look on top of the new inner body, in the shaders only; the API, the thin bones, the skull, hands, feet, the
far levels and `?underskin=0` are as they were. Charred openings and fire's opening are not shredded: fire seals what
it burns, and the burnt body is the owner's target as it is.

- **Torn outline** (`anatomy/glsl.ts`, `op2Tear`, `op2Tooth`, `op2Round`). Every round's opening is torn by the angle
  round its own line: tongues of skin, flaps and thin strands, each tooth its own length (a hash of which tooth it is),
  on a jagged line. A band's skin reaches up to about 2.5 cm in over its ends in tongues (`ragged` 0.85) and its muscle
  about 4 cm in strands of its own; a patch's or bore's tongues reach about 0.3 of its radius in (0.42 for muscle). Still
  a function of the opening's line, so skin, flesh and far wall agree.
- **Flaps** (`op2SkinPinch`). At a band's ends what is left inside the edge curls in on to the meat (to 0.9 of the
  flesh radius), is pulled out over the gap 1.4 cm and hangs 1.4 cm. Round a patch or a bore the skin falls away into it
  as the old crater sank it: up to the smaller of 0.55 of its radius and 3.5 cm, starting 4 cm outside the edge, along
  the patch's line (a bore: along the shot at the way in, 0.35 of that outwards where it came out), and tongues hang
  1.2 cm. Plate moves a third as much; nothing far off. The far wall moves the same way (same function).
- **Torn rim and blood on the skin** (`material.ts`, `OPEN_DRIVER` and `SHRED`). The last 1.8 to 4.5 cm of skin before a
  torn edge (by noise) is torn meat (`sShred`): strands hanging down the body, wet and catching the light along each one,
  dark red gaps between, sunk by the bump. Round it the skin and clothes are soaked with blood out to 7 to 11.5 cm, and
  in runs to 10 cm below. `op2Opens` now gives in `z` the nearest torn edge of any opening (not the side limit of a band,
  which is not torn), so these reach past the opening's own rim.
- **Torn muscle** (`interior.ts`, `op2Shreds`). Where muscle comes down from the skin's edge to the bone it is broken
  into strands (up to about a quarter gaps, by `op2Shreds`: long strips by the way the fibres run, round the body on the
  trunk). Past that raw muscle no longer all goes: shreds of it cling to the bone (threshold 0.5 near the edge to 0.58 in
  the middle of the opening), drawn in on to the bone. Under a patch torn to the bone the flesh is drawn down on to it
  (on the chest, on to the ribs), in a funnel from the edge, about half of it in lumps that lie across the ribs: the
  wet meat between and over them. Torn muscle is stringy: pale wet strands and dark between, wetter in the open than
  stage 1 had it.
- **Bone** within 3 to 9 cm of a torn edge is coated: more blood film, and threads of dark red meat stuck to it.
- **Burnt faces** (`anatomy/open.ts`, `BurntFace`, `burntFaceFor`; `Character.setBurntFace`, `burntFace`). `skull`
  (stage 1's: the face burns open on to the charred skull, teeth bared) or `mask` (the old one: fire does not open the
  skin above the neck, so the balaclava or mask stays on the skull, melted and charred by the burn-through paint, bone
  only in slivers). Kept in the opening head texel (z the face, w the neck's bind height, kept through a clear; a clear
  goes back to the skull). `op2FireOpen` reads it, so the skin, the inner body, the far wall, the far level and the
  baked far body (`bakeSkin`) agree. `burntFaceFor(uid)` is a hash of the enemy's id, about half and half, so every
  co-op screen picks the same face and nothing is sent. Stage 3a calls it when a man first catches fire (`EnemyManager.burnLook`) and takes his helmet off as it melts.

Pictures (old | stage 1 | this pass, dpr 2 at 1440 x 900, frozen): `tools/scripts/underskin-proof.mjs` with the new cases
`face-burnt-skull` and `face-burnt-mask`. Cost (`underskin-bench.mjs`, 10 Troopers each with a stripped calf and bicep,
an opened chest and a bored thigh, RTX 4090, the machine busy with other jobs): +0.15 and +0.17 ms over the bodies
hidden in two runs, against +0.18 and +0.30 ms for stage 1 on the same runs: no cost that can be told from the noise.
The extra work is a few texture reads a pixel, only on pixels near an opening.

**Weak spots.** The strands are paint and per-pixel cut-outs, not geometry: from the side a strand of muscle is a cut
shell. The tongues follow the skin's 3 to 5 cm triangles where they bend, so a flap is faceted (as the old ones were).
The chest still shows dark gaps where neither shreds nor an organ lie behind the ribs (the inside of the body wall).

### Burnt skin

`material.ts`, `BURN_SURFACE`: one block of shader used by the body (per instance, from its texels) and by the kit it carries.
`burn` 0..1 walks a threshold through the body's noise; `behind` is how long ago the fire's edge passed a pixel. Ahead of the
edge the skin scalds red; at the edge a thin ember line; behind it burnt brown, then black with flecks of pale ash, split by
`op2Crack`. Plate does not split: it is sooted black and keeps some shine. The splits are raw red while the fire is on the
body and dark and dry once it is cold; they glow by `heat` (`setEmber`, the first value of the second fire texel), and as heat
falls fewer of them glow, patch by patch, with a warm band either side (`op2CrackWide`). At the far level of detail there are
no splits, only a faint flat glow. Past 1 the same number is still the Lance's vaporize.

**Where it caught, and burning through (F2).** `setBurnOrigin(bone, worldPoint)` stores a point of the bind pose in the
first fire texel (the first one given is kept). With one, the burn's threshold is mostly the distance from it
(`n * 0.42 + distance / 1.9 m * 0.72`), so the char walks out across the body from where the flame touched, with a ragged
glowing edge, and is whole by a burn of about 0.75; without one (a blast's burn, lava) it comes up everywhere at once as
before. `setBurnThrough(0..1)` (the second fire texel's `y`) is fire's driver of the one skin-gone path (`FIRE_DRIVER`,
beside `WEAR_DRIVER`, drawn by `SKIN_GONE`): `sThrough = (eaten x 0.8 - distance share x 0.4 - patches) x 1.3`, so burnt
right through, 0.8 of the skin has gone where the fire caught and 0.4 at the far end of the body, the middle of a bared
patch down to bone while its edge is raw; `sChar` 0.95, so what it bares is cooked dark and not wet red, and the bone is
sooty. Plate does not burn through (`sPlate`). While the flames are on it the bared fibres and the edge glow a little
(`FIRE_GLOW`); a smouldering body's bared flesh is dark. A body with any burn-through draws with the wounded program
(`marked`), as a worn one does; it costs no extra draw and works at every level of detail and on a severed limb. Who
drives it: `docs/notes/gore.md`, "Fire on bodies".

**Under a hard light, and in the dark (the fit pass).** Three rules at the end of the lighting (`FRAG_AO`), each from a
night check in The Crucible (`docs/notes/gore.md`, "One look"): a burnt pixel (`sCoal`: char, soot, and what a fire
has bared and cooked) gives back no more light than `sMost` however hard it is lit (`COAL`: 0.035 char, 0.08 cooked
meat, 0.3 bone), so a burnt body is black under the weapon light and not tan; bared raw flesh (`sBare`) is lit a second
time by the brightness of the light on it (`BARE`: 0.8 of it, at most 0.55) and not by a fixed amount, so a torn limb
does not glow in a dark corner; and blood and bared flesh dry (`sDry`, the second fire texel's `w`,
`Character.setDry`): darker, browner (x 0.58, 0.44, 0.44) and dull (roughness 0.2 to 0.62).

**The kit burns with the body.** A helmet, a rifle or a pack is a mesh of its own and never read the body's burn: a burnt man
used to wear a clean white helmet. `charredVariant(material)` makes a burnt twin of any character material the first time one
is needed (the same program with `OP2_CHARRED`: burn 1, cold), and `setBurn` past 0.55 swaps every prop still on its bone to
its twin; `reset` swaps them back. A prop that has already left its bone stays as it was. Which material is whose twin is
kept by the materials themselves (`unburntVariant` is the way back), and nothing is written on the mesh: the first build
kept the unburnt material in the mesh's `userData`, which three's `clone()` puts through JSON, so a copy of burnt kit (a
baked body's, a severed limb's) carried a plain object where a material should be and the frame could not be drawn.
`charKit` is exported for `kit.test.ts`, which clones burnt kit the plain way and unburns the copy.

**A rigid piece of a burnt body.** A slab, a part of a limb, a piece of a burst trunk and a blade's half are unskinned
meshes with no texels. They are drawn as instances, and the unskinned material reads the piece's char back out of its
instance colour (`burnTint` in `gore/fire.ts`: `burn = (1 - red) / 0.94`) and runs `BURN_SURFACE` on it, cold. No new
program: it is the instanced variant the slabs already compiled at load.

**Baked.** `bakeFar` paints into a baked body's vertices what this shader's far level draws from texels: blood and
wounds as before, char by the burn and where it caught (`smooth(-0.1, 0.08, burn x 1.45 - 0.2 - n)` with the far
level's flat noise), and skin gone by wear and by fire (`sThrough` as `WEAR_DRIVER` and `FIRE_DRIVER` have it under
`OP2_FAR`, then raw, deep, bone, or cooked: the `FAR_COOKED` bytes in `Character.ts` are `SKIN_GONE` at `sChar` 0.95
worked back through the albedo lift, to be kept in step with it).

**Fractures.** `fracture(bone, 'hyper')` bends a hinge past straight, the wrong way: `bone` is the forearm for an elbow, the shin for a knee. `'limp'` kills a ball joint, with the hinge below it hanging slack. A verlet point on the end of the limb swings by its own weight from wherever the joint is carried, after the animator has run, by wrapping `anim.update`, so it holds through every animator. In a ragdoll the joint opens instead: `Rag.breakJoint`, and `JointMuscle.broken` takes the muscles off it. Bone ends are parts of the interior that stay collapsed to a point until the bit for their joint is set.

Warm-up: `CharacterLibraryImpl.warmWounds` draws one wounded body out of sight on the first frame, so the first hit of a game compiles nothing. Measured: program count 95 before and after the first wound, and that frame's `render()` took 2.2 ms. Since 2026-11-19 two more bodies of the same archetype stand beside it for that frame, one unhurt and one at the far level of detail: their materials are other programs (the plain and the far material, and the shadow pass's), which used to link as the first wave walked in. Measured with `tools/scripts/solo-perf.mjs` (`PERF_FLOW=menu`, a run started from the splash as a player starts one): programs linked in the first 25 s of play 4 to 5 before (3 of them at the first enemy) and 2 after (none of them a body's); programs at the start of play 119 before, 122 after. On the RTX 4090 the link showed as one 50 ms frame in one run of four before and in none of three after; a slower card pays more for a link.

## Measured

| Item | Number |
|---|---|
| Humanoid triangles | 12k to 14k, Juggernaut 22k, Titan 30k. Caps add 3k, only once a limb is off |
| LOD 1 / LOD 2 | About 42% and 14% of LOD 0 |
| Animation, 48 characters all at LOD 0 | 0.75 ms on a loaded M1, against a 2 ms budget, before LOD savings |
| 48 characters in the sandbox | 214 draw calls and 1.05M triangles including shadow passes |
| Disk | 37 MB for 16 characters and 17 props, about 2.2 MB per character |
| Atlas density | 2.1 to 2.8 mm per texel at 1024 |
| Foot slide | Under 2 cm at 2 to 11 m/s and at 30 to 144 Hz, asserted in `animation/gait.test.ts` |

Cost of 20 troopers at 5 to 13 m, all at LOD 0, over the same frame with them hidden. `tools/scripts/wound-bench.mjs`, Test Range, `--dpr 2 --w 1440 --h 900`, frozen frames timed round-robin with a GPU sync at each end, best of 8 rounds. The empty frame is 6.5 ms. It was 7.9 ms for the old build, on a busier machine and before the render agent's latest work, so compare the differences and not the totals.

| 20 bodies, each with | Old build | Now |
|---|---|---|
| Nothing | +2.4 ms | +2.25 ms |
| 8 wounds of paint | +3.0 ms | +3.4 ms |
| 16 wounds of paint | +3.2 ms | +3.4 ms |
| 16 paint, 8 real holes | Not possible | +5.5 ms |
| The same, chest and belly open | Not possible | +6.05 ms |

Every body opened at once at close range is the worst case, about 0.19 ms per opened body. 1.13M triangles against 0.69M, and 172 draws against 132.

Wounds are in the middle of `render()` with the rest of the frame, so these are whole-frame figures. Timer queries read nothing useful here: see `docs/notes/render.md`.

## Baking

```
npx tsx tools/bake/bake.ts                 everything, about 20 minutes on a busy machine
npx tsx tools/bake/bake.ts husk trooper    named models
npx tsx tools/bake/bake.ts husk --draft    coarse voxels and a 512 atlas, about 15 s
npx tsx tools/bake/bake.ts --list
```

Pipeline: edit list, surface nets on a sparse octree, meshopt to budget, skin weights, stump caps, chart unwrap,
per-texel projection back onto the distance field. Output is `public/assets/characters/<id>.bin`, `<id>.a.png`,
`<id>.n.png`, plus `manifest.json`.

A model is an ordered list of `add`, `cut` and `paint` edits. Order matters: a cut only affects what came before it.
Edits marked `detail` are skipped by the polygonizer and only reach the texture, so rivets, grooves and stitches cost
no triangles. `m.snapshot()` freezes the body so far as a shape; `conform`, `padOn`, `plate`, `suit` and `groove` use
it to make equipment fit the body beneath.

Adding an archetype: an entry in `src/characters/archetypes.ts`, a builder in `tools/bake/archetypes/`, a line in
`STYLES` for how it moves. Props go in `tools/bake/props.ts`, authored with the grip at the origin and the barrel along
+Z.

Helmets are props, so they can come off. The Trooper, Gunner, Rocketeer and Riot bake with a bare hooded head, and their
helmets (`trooperHelmet`, `gunnerHelmet`, `rocketeerHelmet`, `riotHelmet`) are built by the same code in `archetypes/soldiers.ts`
where they sat on the head, then moved by `wornOnHead` in `props.ts` so the head bone is the origin. They mount on the `head`
socket (in `standardSockets`: the head bone's own origin). What goes with the helmet: the Trooper's crest fin and antenna, the
Rocketeer's monocle, the Riot's dome visor, the Gunner's whole bucket. The Trooper's goggle slit and mouthpiece and the
Rocketeer's respirator stay on the face. In The Crucible a helmet is only worn; where a soldier wears the `HELMET` plate it is
that plate's mesh (`docs/notes/enemies.md`, `armor.ts`). A prop that has left its bone (a helmet shot off) is not hidden with a
burst head and is not cloned onto a severed one.

## Tuning

| Where | Knob |
|---|---|
| `animation/styles.ts` | Per-archetype hunch, crouch, cadence, stance width, arm spread, bounce, twitch |
| `archetypes.ts` | Scale, bulk, reach, accent colour, triangle budget, `weight` (0 nimble, 1 ground-shaking), stance |
| `HumanoidAnimator.ts` | `LAND_LEAD`, stance fraction, `DURATION` per action, key curves in `poseBody` and `actionHand` |
| `material.ts` | `uRim` readability rim, `uEmissive` accent strength, burn and wound shader |
| `bake.ts` `Quality` | Voxel size, atlas size, triangle scale |
| `skin.ts` `BLEND` | Joint blend width per bone |

## Checks

```
WG_SCENES=bullets,shotgun WG_TYPE=trooper node tools/shot.mjs --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 500 --timeout 150 \
  --quiet --script tools/scripts/wound-gallery.mjs --out tools/out/wounds.png
node tools/shot.mjs --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 500 --timeout 170 --quiet --script tools/scripts/wound-bench.mjs --out tools/out/wb.png
```

Gallery scenes: `warm bullets shotgun blast belly cannon sword burn scorch fracture limb corpse`, and on request `healthy types machines live shadow under`. `live` fires real weapons with real keys. `under` hides the skin to show what a wound reaches. `shadow` writes two pictures that differ by a hole's light on the floor.

## Sandbox

`/?sandbox=models` is the line-up. Add `&archetype=<id>&view=front|three|side|back|close|face|feet`,
`&anim=idle|run|<AnimAction>&speed=<m/s>`, `&cut=armL,legR,head&bake=1`, `&blood=`, `&burn=`, `&frost=`, `&wounds=1`,
or `&bench=48` for a crowd. `window.__m` gives frame-stepped control.

`tools/bake/capture.mjs` drives contact-sheet captures through `tools/shot.mjs`, with `CAPTURE`, `VIEWS`, `GAIT`,
`ACTIONS` and `MAIM` in the environment. `tools/bake/sheet.mjs` tiles the results into one image.

## Known limitations

- No finger, jaw or twist bones. Hands are baked into a pose per archetype, and a large forearm twist candy-wraps at
  the wrist.
- Long cloth (gunner's coat, warden's robe, ghillie strips) is skinned to the hips or chest, not simulated. Strides
  push through the panels at high speed.
- The Juggernaut and the Titan share the pauldron and cuirass kit and look more related than the brief wants.
- Atlas chart seams can show a one-texel smear on bright emissive edges.
- `bakePose` only outputs LOD 0, and normal-map rotation there is per vertex, so a cut piece's detail shading is a
  close approximation at joints.
- The animator does not avoid obstacles or other bodies. Arms clip through props in extreme aim angles past about
  70 degrees of yaw.
- **A sliced half loses its wounds.** `bakePose` is world space and has no bones, so it draws with the plain skin. Slicing a damaged body gives clean halves.
- **Wounds are at most a slot deep.** There is no real volume: from the side, the far wall of a hole in a thin limb is a dark surface rather than a tunnel. An opening (`boreThrough`, "The layer under the skin") is a real hole; since stage 2b piercing rounds make one.
- **Bone breaks at a joint.** There are no bones in the middle of a limb, so a forearm snaps at the elbow. A shaft through the side of the arm is a spike, not a bend.
- **Broken legs still walk.** `maim.legs` drops to 1, which stops jumps and dodges, but the animator's gait comes from the severed set. A body with a snapped knee walks on with the shin swinging free, and there is no hop.
- **A gun stays in a broken hand.** The prop follows the hand down. The AI stops using it.
- **Armour plates are separate meshes.** Wounds go on the skin under them, and a plate that is still on hides what is there.
- `grounded` in `LocomotionInput` is read as "feet on the ground". Its comment in `contracts.ts` talks about crawling,
  which actually happens by itself from the severed set.
