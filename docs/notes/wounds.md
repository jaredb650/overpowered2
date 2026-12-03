# Wounds: what a hit does to a person

`src/enemies/wounds/`. Sections 14.1 and 14.6, for the human faction. It runs when `ACTIVE.def.wounds === 'anatomy'` and the body is a soldier, so
`?contract=outpost` or `?map=killhouse`. A husk spawned on the Outpost is still a husk, and on the swarm's contract none of this exists.

`/?map=range` alone resolves to the swarm's contract. **Use `/?map=range&contract=outpost`** to shoot a man on the Test Range.

## Precise bullet hits

**`?preciseHits=0`** restores capsule hits, region-based plate coverage and the old marks. The default uses the triangles of
the displayed skin and fitted armour for bullet and pellet rays. A hole keeps the point on its triangle in the model's rest
pose, so a bent arm or a turning torso keeps the hole where it was hit. The same point is sent to the host and to observers.
Damage, plate wear, deaths and limb loss still go by the host. A plate or helmet gets the existing metal decal attached to the
piece and the impact flash at contact. A plate only soaks the shot if its mesh was struck.

A fresh hole keeps its own centre. At 32 marks, the smallest old paint or hole makes room, favouring an older one when sizes
tie. The far skinned body draws the same wound marks as paint. A body already packed into the distant corpse batch comes back
out when shot. Particle and audio budgets are independent of writing the mark.

On the Test Range, 1,096 scripted combat rays per build at 3 and 52 m, across Trooper, Husk, a plated Trooper and Brute.
The shots included standing, walking, staggering and ragdoll poses, and 72 successive shots on one Husk. The probe compares
the contact on the drawn mesh with the centre of the wound on that mesh or the recorded metal mark, before the body moves.

| Result | Old | Precise |
|---|---:|---:|
| Missed marks | 596 (54.4%) | 0 |
| Marks over 2 cm away | 152 | 0 |
| Median / worst distance among marks | 0.41 / 65.48 cm | both under 1 mm |

Of the 596 missing centres, 472 used the far material, 50 wound slots did not project onto skin, and 74 landed under visible
kit. Old merges moved 38 marks over 2 cm, and 29 of the old armour flashes were over 2 cm from the visible contact.
The new run placed 990 skin marks and 106 metal decals. The guest's Gimlet shot marked the vest on the firing frame.
The host wrote the same entry point within a millimetre in the two-player proof.

On the co-op wire the spot struck is five numbers (`packSurface`, `src/net/world/hitWire.ts`): the bind-space point in
millimetres, the normal folded to one number (as fine as the old 127ths), and the part and region bits as one. A hit sent to a
watching guest leaves its world point out when the round struck skin: the guest puts it on its own copy from the skin spot
(`skinImpactWorld`), and gore's seeds for such a hit come from the skin spot (`seedOf`). See `docs/notes/coop.md`, "The events".

**Final check (2026-12-02).** Burnt bodies: 256 shots into corpses burnt open to 0.94 by napalm (Trooper, Husk, plated
Trooper, Brute, 3 and 52 m, four guns) all marked, all within a millimetre, as the 256 into plain corpses. One in about 500
probe shots (a pellet at a corpse's head at 52 m) is sometimes 14 to 18 cm off, on the old skin code too; not chased.
**Sliced halves** (the sword's) are still hit as their loose box (`SliceField.raycast`): of 528 rays at halves, 184 stop in
empty air inside the box (a puff in the air, the round stopped) and the rest land a median 18 cm from the half's real
surface (worst 3 m, a box in front of another half). Halves never carry marks. An exact test costs about 0.2 ms a ray a half
here (10,000 triangles, no acceleration), so it wants a grid or BVH per half; left as it is.

### What the skin ray costs

The skin ray (`raySkin`, `src/gore/surface.ts`) finds the exact posed triangle a round strikes. Testing every triangle of
every body near a pellet cost 45 ms a shotgun blast into a crowd; `d38155ad` culled by bone (10.5 ms). The performance pass
(gore overhaul 2) makes it cheap without giving up any exactness:

- **Per geometry, at load** (`prepareSkinRay`, called by `CharacterLibrary` for every level of detail with and without
  stump caps): the triangles sorted under the bone that leads them, then split in halves until a cluster holds 24 or fewer.
  Each cluster keeps its rest box and the most each other bone weighs on it; each bone keeps the rest box of every vertex it
  weighs on. 186 geometries of 31 bodies took about 0.6 s here in all, about 20 ms a body kind.
- **Per pose, only when a ray comes near** (`PosedVertices`, one per mesh and geometry, so a body changing level of detail
  keeps its own): the whole body's box (each bone's rest box carried by that bone), then, if the ray goes through it, every
  cluster's box where the pose puts it. A cluster's box is its rest box carried by its leading bone, grown on each axis by
  the most the other bones can pull a blended vertex from there (weight times the difference of the two bones' transforms over
  the box) and by the weights' byte rounding. That is a true bound for any pose, including a limb collapsed by a cut, a fold
  and a ragdoll bent double, so nothing is guessed and no body falls back to the full test.
- **Per ray:** the body's box, then the bones' boxes (each the box round its clusters'), then the clusters it passes, nearest
  first, stopping once one starts past the nearest hit. Only those clusters' vertices are skinned (from the pose's bone
  matrices, the raw attribute arrays, as three does it), each once a pose, shared by every pellet and round that frame.
- `EnemyManager.raycast` with precise hits tests the living nearest along the ray first and stops at the first whose reach
  starts past the nearest hit so far: a pellet into a crowd tests the man it strikes, not everyone behind him.

`SkinRayTuning.cull = false` is the full test and `fastSkin = false` skins as three does, for checks. The result is the same
triangle and point as the full test: 9,000 rays at walking, staggering, dead, burnt and cut bodies of six kinds found the
same point every time (0 mismatches, 0 mm), and 600 rays into a crowd of 20 picked the same man at the same point as
testing every body. The placement probe (1,280 shots at 3 and 52 m on walking, staggering, dead, burnt and cut Troopers,
Husks, plated Troopers and Brutes) marked every hit, worst 0.0003 cm off the visible impact, as before. Co-op is unchanged:
the guest sends the same rest-pose point, and the host's ray finds the same triangle it did.

Cost on the dev PC: the real trigger pull (`Weapons.shootGun`, every pellet through `Combat.fireRay`, wounds, blood and
marks) timed on the CPU with 20 bodies walking and 4 corpses at their feet on the Test Range, 118 pulls a build and setting,
the builds taken in turn on a machine shared with a co-op suite:

| Over `?preciseHits=0`, median / 95th percentile | Before `d38155ad` | `d38155ad` | Now |
|---|---:|---:|---:|
| Shotgun blast (6 pellets) | +43.2 / +85.1 ms | +8.8 / +17.3 ms | +0.7 / +1.7 ms |
| Gimlet round | +19.1 / +36.4 ms | +2.4 / +5.7 ms | +0.3 / +0.9 ms |
| SMG round | +21.4 / +36.9 ms | +1.9 / +4.5 ms | +0.2 / +0.6 ms |

With `?preciseHits=0` a blast costs 1.7 ms median here. Not measured on the M1 (about twice these on its CPU).

### Armour hit marks

**`?armourMarks=0`** restores the one pale metal mark for every round (and the raw rim round holes in baked kit). The default
gives a plate or helmet a mark by the round that struck it, at the precise contact, never blood. `armourMarkOf`
(`src/gore/surface.ts`) picks it; the pictures are five cells of the decal sheet from `CELL.armour` (38 to 42,
`armourMark` in `src/render/materials/decalAtlas.glsl.ts`):

| Round | Mark | Decal across |
|---|---|---|
| Rifle rounds (Gimlet, Harrow, Flail, Bodkin; anything 31 to 99 damage) | A dent with a raised lip, bare scratched steel in it, the paint chipped off round it to the dark primer, pale scuffs thrown out | 7 to 10 cm, by damage |
| Armour-piercing load | The same dent punched through, steel petals torn up round the hole | 7 cm |
| Ultra Mag, Judge, Sabot, Awl, Stakegun, Gaff, Piledriver, Lance, or 100 damage and up | A deep crater with a rolled lip, kinked hairline cracks out of it, paint lifted along them | 10.5 cm; Hyper Mag 14, Sabot and Lance 15 |
| SMG, Rivet, Autoraffica, Metalstorm, or 30 damage and less | A grey splash of flattened lead over a shallow dent, flecks thrown past | 7 to 7.5 cm |
| Shotgun pellets | The same lead splash, small | 4.5 cm |
| A blast's splinters (`explosive`) | Soot and blistered paint with bright splinter pocks | 16 cm |

The mark fills about half its decal. Every mark is lit from above in its own colour (`armourLight`): a mark a few cm across is
only a few texels of baked normal, and the drawn light is what makes a dent read as a dent. Decals lay it upright for that.

The marks live in their own ring of the decal buffer, `armour` (640 slots, `src/render/Decals.ts`, `addArmourMark`), so wall
holes never wipe them. Each is held in its piece's own space and placed again each frame the piece moves: it stays on through
ragdolls, flies with a plate knocked off whole, hides with a hidden piece (and in the far corpse batch) and is cleared when
the pooled piece goes to another body (`clearDecalAnchor`). A piece keeps 12 (`ARMOUR_MARKS_PIECE`) and a body 32 over all
its pieces (`ARMOUR_MARKS_BODY`, as many as its skin keeps wounds); the oldest gives way. A piece standing still costs one
compare of its matrix. Sparks and the armour sound on the hit are as before. Co-op: every screen picks the mark from the hit it
already has (source, type, damage, load, and force for the Hyper Mag), so nothing new goes on the wire.

Baked kit on the skin (a Trooper's vest panels, a Brute's suit) is not a separate piece: a round through it is a wound like any
other, but the character shader (`OP2_KIT_HOLES` in `src/characters/material.ts`) draws its rim as kit, by the vertex's
detail kind. Painted plate (the "metal" kind) is punched: a broken lip of bare steel in torn petals, paint chipped round it.
Cloth (the "weave" kind) tears: frayed threads over the cut, a grey ring where the round wiped through. Blood soaks kit 45%
less widely than skin round a hole. The blood that runs down a vest (`bloodSurface`) is not changed.

Measured on the Test Range (`tools/scripts/armour-marks-bench.mjs`): 20 plated Troopers idling (every piece moving every
frame), 480 marks: the decal pass under 0.1 ms a frame (90th percentile 0.1 ms), game CPU a frame 4.1 to 4.9 ms with or
without (run-to-run noise). Pictures: `tools/scripts/armour-marks.mjs` (cases `trooper-plate`, `trooper-helmet`,
`brute-plate`, `trooper-ap`, `trooper-vest`; `?armourMarks=0` names them `old`).

## Temporary cavitation

A fast rifle round swells the skin round where it went in for a moment, as the temporary cavity does in ballistic gel, then
lets it fall back with a small wobble. **Kept subtle on purpose** (owner, 2026-12-02): a swell seen up close or
in slow motion, never a balloon. First tuned at 2.5 mm; the owner asked for 4x on 2026-12-02 and then a much wider, real-sized cavity. Prototype, branch `cavitation`.

- **What moves.** The skin is pushed out along its own normal in a bell round the round's path (bind space, so it follows
  the body as it moves and works on a ragdoll): full at the entry, half as much on the far side where the round comes out,
  nothing past 0.3 m along the path. Plate in the skin (metal, `aMat.g` over 0.5) does not swell. The swell's slope is
  added to the wound tilt, so the light shows it. The backing (the far wall inside a hole) swells with the skin, so the
  hole's rim does not lift off it.
- **Size.** Height 1 cm for a plain rifle round (`CAVITY` 1), 2 cm for the Awl (1.6): `0.01 * k^1.5`. Width (the bell's 1/e
  radius) `0.05 * k^1.5`, at least 1.5 cm: 5 cm for a rifle (visible swell about 12 cm across, a grapefruit), 10 cm for the
  Awl (25 to 30 cm across, a watermelon), 1.5 cm for SMGs and pistols. Owner's reasoning (2026-12-02): real rifle temporary
  cavities are grapefruit to watermelon sized. On a limb or the neck the whole limb balloons for a moment, wanted. All on a
  1.85 m body, scaled by its size. History: first 2.5 mm by 3 cm, then 4x height, then this width.
- **Reach.** The path is 0.3 m long and the shader cuts the bell at 3 radii, so even the Awl's swell sits inside it. Swelling is
  along each vertex's own normal, so the far side of a thin part moves outward, away from the near side, never through it.
- **Time** (world clock, so slow motion stretches it): up to the peak in 40 ms, then a damped spring let go at rest
  from full stretch (time constant 120 ms, period 420 ms): flat at the peak, over half height for about 100 ms (six frames
  at 60 fps, 65 ms of it after the muzzle flash), a dip of about a sixth below rest at 250 ms, a rebound of 1 to 2 %, gone
  by 500 ms. `cavityEnvelope(t)`. Slower than a real cavity on purpose: tuned first at 25 ms up, 30 ms to fall and gone by
  200 ms, it was over half height only from 7 to 36 ms after the hit (under two frames), under the muzzle flash, the hit
  marker and the blood burst, and the owner saw nothing in play even at `?cavitation=5` (2026-12-02).
- **Which rounds** (`CAVITY` in `src/gore/cavitation.ts`, one table): Harrow 1, Shear 0.9, Flail 0.85, Gimlet 0.8, Bodkin
  0.35; Awl 1.6, Sabot 1.3; Piledriver 1.3, Iron Storm 0.6; Ultramag 0.4, Judge 0.35, SMG and Rivet 0.2, Autoraffica 0.15.
  Anything else none: shotgun pellets, melee, blasts, fire, stakes, cannon shells, the Lance. Only `type: 'bullet'`.
- **When.** Only a bullet on skin (not a fitted plate or helmet: `bullet()` returns before it), not on machines, not on the
  Gore setting that leaves bodies whole, only on a near body (not at `FAR_LOD`, and the far program never runs it).
- **The one number.** `CavitationTuning.strength` multiplies every swell's height (1 as tuned). `?cavitation=0` turns it
  off (and builds the skin without the shader code); `?cavitation=2` doubles it, up to 10, to judge the look.
- **The Cavitation slider (temporary).** Settings, Gore tab, under Mess: "Cavitation", 1.0× to 10.0× in 0.1 steps, saved
  with the other settings (`cavitation`, default 1), applied live to `CavitationTuning.strength` by `applySettings`
  (`src/ui/settings.ts`), no reload. A `?cavitation=<n>` in the address wins for that session (`DevFlags.cavitationInUrl`),
  so `?cavitation=0` still turns it off. It exists only so the owner can find the right default by playing; once chosen the
  default is locked in `CavitationTuning` and the slider may be removed (2026-12-02).
- **Co-op.** Nothing new on the wire: it starts in `WoundPlanner.bullet`, which every screen runs for every hit from the hit
  event (type, weapon and skin spot are already sent, `net/world/hitWire.ts`). Not proven in a co-op browser run.

**How.** A body keeps 3 pulses (the oldest is recycled) in 6 spare texels after the bone matrices (`EXTRA_CAV`, past
`EXTRA_TEXELS` on purpose, so a severed limb's copy or a corpse snapshot never carries one frozen): bind point and the
height now, path (as long as its reach) and width. `Character.cavitate` fills a slot; `stepCavity`, run from the
skeleton's once-a-frame `update` (three calls it before any pass draws) while a pulse lives, writes each height from the
envelope and marks the bones dirty, so the texels go up with this frame's bones: one upload a frame, as before, and no
longer a frame late (it ran from `onBeforeRender`, after that frame's upload, so every frame showed the height of the one
before). `op2Cavity` (`CAVITY_VERTEX` in `characters/anatomy/glsl.ts`) runs in the wounded program's vertex stage only
(`#ifdef OP2_WOUNDS`), skin and backing: a bullet always wounds first, so a real hit always has it, but a pulse put on an
unwounded body by hand (a probe) draws nothing.

**Seeing it** (checked 2026-12-02). The push works as built: a pulse held at 10 cm moves the chest's outline by several
cm side-on, at 30 cm it balloons the trunk. In play it is hard to see because of where it is, not because it is missing:
it rises right under the crosshair, the hit marker and the blood burst, and a head-on shot pushes the skin towards the eye,
so only the shading moves, not the outline. It reads best side-on or three-quarter, on a limb, or in slow motion. Probes:
`__gore.shoot(weapon, bone)` in `?sandbox=gore&scenario=cavity&slow=0.25`; in the Test Range a held clock after a shot.

**Cost** (gore sandbox, 30 wounded bodies in view, RTX 4090, frame time with the GPU synced): idle 7.4 to 7.9 ms with
or without it; every body re-shot every 8 frames (all pulses live, far beyond a real fight) 7.5 to 7.9 ms on, 7.6 off: no
measurable difference. Again after the timing change (all 30 swelling, 400 frames, two runs, the step timed alone):
1.00 to 1.02 ms on, 0.98 ms off. A body with no pulse pays three texel reads a vertex, on the wounded program only.

**Files.** `src/gore/cavitation.ts` (tuning, table, envelope; test `cavitation.test.ts`), `src/gore/wounds.ts` (`bullet`),
`src/characters/Character.ts` (`cavitate`, `stepCavity`), `src/characters/anatomy/glsl.ts` (`EXTRA_CAV`, `CAVITY_VERTEX`),
`src/characters/material.ts` and `anatomy/backing.ts` (the push), `src/core/devflags.ts` (`cavitation`),
`src/sandbox/gore.ts` (`scenario=cavity`, `slow=<x>`, `__gore.shoot(weapon, bone)`).

**Not done.** Severed limbs do not swell (they have no `cavitate`). No lab slider (the URL number does it).

## Public API

```ts
const wounds = ctx.enemies.outpost?.wounds;   // null off the contract
wounds.bodyOf(enemy);                         // Injuries, or null for a body with no anatomy
const s = ctx.enemies.outpost.soldierOf(enemy);
s.injuries.condition;                         // 'healthy' | 'wounded' | 'mortal' | 'downed'
s.weapon;                                     // 'primary' | 'sidearm' | 'none'
```

| Event | When |
|---|---|
| `enemy:wounded` | A hit found a named part, once per man per zone. Carries `zone`, `label`, `bonus`, `damage` |
| `enemy:condition` | He moved between conditions. Death is `enemy:killed` |
| `comms:line` | New kinds: `hit dying beg scream rescue lastStand`. A man with a lung or throat wound says nothing |

**Wound points are banked** by `progression/index.ts`, which listens to `enemy:wounded`. Strike and call-in hits pay nothing.

## How it fits together

| File | Job |
|---|---|
| `rules.ts` | The table: `ZONES`, `WoundTuning`, `CHARACTER` (weapon character), `bursts`. No game state |
| `zones.ts` | A hit's bone, entry point and direction, in bone space, to a zone |
| `injuries.ts` | One man's wounds and clocks as plain numbers. Lives on `Soldier.injuries` |
| `index.ts` | `WoundSystem`: `take` answers each hit, `update` runs everything on his own time |
| `crawl.ts`, `trail.ts`, `sidearm.ts`, `armour.ts` | Dragging himself away, blood on the floor, the pistol, the plates |

`FACTIONS` in `src/contracts/data.ts` is what can break a body, per faction. `DamageModel.rules(e)` picks the row per body.

The order of a hit is in `damage.ts`. `read` finds the zone before the plates, `priced` corrects what the region table charged, and `take` runs where the old code
said `if (health <= 0) die`. It returns true for dead. Otherwise he lives, however bad it is. Then limb pools, then `react`, where `mustFall` overrules the reaction if the wound
put him down. The swarm never reaches `take`, because `bodyOf` is null.

**A man on his knees.** `kneeling(e)` is true for a surrendered man nobody is holding. The damage model then skips his plates and `priced` multiplies the hit by `WoundTuning.kneeling`, and a fatal hit on a surrendered man is death with no clock, crawl or last stand. What survives it is in `docs/notes/outpost.md`.

## Conditions

| Condition | How he gets there | What happens |
|---|---|---|
| Wounded | Any hit over `graze` (9% of health) | Limps, clutches, bleeds. `e.bleed` is the sum of his wounds, and `e.speedMul` carries the slowest |
| Mortal | Health gone from a hit, or a lung | 3.2 to 5.8 s on his feet. `aimNow` climbs to 5x, stumbles get closer together, speed falls by nearly half. Then 40% dies through `gore.collapse`, 60% goes down |
| Downed | `floors` zones, a destroyed or severed leg, a blast that takes all his health, bleeding out | `maim.legs` is 0, posture `downed`. 10 to 20 s clock, 60% of that if he was mortal first, capped by the wound (`gone`). Crawls to cover or an ally |
| Dead | The rules below, or a clock | On the floor a clock ends in a ragdoll. On his feet, a collapse. Twitch 1 for sudden deaths, 0.45 for slow |

**Instant death:** a direct head hit, heart, decapitation (head pool gone), a trunk hit of 1.6x his health or more, mortal or downed hits arriving faster than they fade (`piledOn`: three SMG rounds at wave 1), a killing sword cut, any killing hit on a man already on the floor. Limb hits are never instant: a Judge round in the thigh leaves a man crawling.

## Zones

Position alone cannot find a heart from behind, so `zones.ts` tests the round's path. Heart is a sphere in the chest bone, spine and femoral artery are tubes along a bone.

| Zone | Bleed /s | Speed | Aim | What it does |
|---|---|---|---|---|
| Thigh, knee, shin | 0.4% | 0.62 | 1.25 | KNEECAPPED. Limp. `legGives` of wear destroys the leg: three SMG rounds, or one heavy |
| Inner thigh | 14% | 0.5 | 1.5 | FEMORAL. Hand on it, jets, down in about 8.7 s |
| Hand | 0.3% | 1 | 1.3 | DISARMED. Gun drops. Half go after it, half draw |
| Arm, shoulder | 0.6%, 1% | 0.95, 0.9 | 1.7 | ARM SHOT. `fracture(.., 'limp')`, so it really hangs |
| Lung | 2% | 0.6 | 2.2 | LUNG SHOT. Mortal at once. Coughs blood, no sprint, no voice |
| Heart | | | | HEART SHOT. Dead |
| Gut | 1.2% | 0.42 | 2.4 | GUT SHOT. Posture `hunched`, screams every 4 s |
| Carotid | 30% | | | CAROTID. Down at once, jets, no voice, gone in 3 s |
| Spine | 1.2% | | | SPINED. From behind only. Legs fail, arms only, never stands |
| Pelvis | 2% | | | PELVIS. Legs fail, drags, never stands |
| Head | | | | Dead. A glancing hit (the outer fifth) is RINGING: 2.4 s stunned, no orders. A shotgun or a heavy round he lives through knocks him down, helmet or not |

Wounds stack: `Injuries.add` deepens a wound in the same place and adds a new one anywhere else. Speed takes the worst, aim multiplies, bleed sums.

## Section 14.6's rules

| Rule | Where | State |
|---|---|---|
| Wound hold | `holdWorst`, `anim.holdWound` | Done. Pressure takes 40% off, aim worse by 1.3. It also runs while crawling. No free hand, no hold |
| Weapon character | `CHARACTER`, `HEAVY_ROUND` | Done for bleed and limb wear. Fire cauterises. Cannons burst a man, which is `bursts` |
| Armour | `armour.ts`, `onPlate` | Done. Front plate and helmet, real meshes: the helmet plate is the helmet he wears (`HELMET.worn`), so shooting it off bares his hooded head. Stops small arms outright with a blunt stagger, hangs off below 55% (the helmet tips forward over his eyes), comes off. Nothing on the back |
| Blast concussion | `concuss` | Done. Dazed 3 to 6 s, deaf, aim 3.5x, takes no orders. A plate does not stop it |
| Fire | `panic`, `rollAt` | Partly. Runs in circles, and after 1.5 to 3 s throws himself down, which puts it out. He writhes. There is no real roll |
| Self-aid | `selfAid` in `behaviours.ts` | Done. 2.6 to 4.2 s kneeling, stops the worst wound. A hit interrupts it |
| Buddy aid | `assignAid`, `aid`, `revive` | Done. Existing rescue. The clock stops under hands. A man who cannot stand gets 12 s more and stays down |
| Last stand | `rollLastStand`, `dropGrenade` | Done. 45% of mortal or downed men. Sidearm from the floor, or a grenade that rolls free when he dies |
| Screams | `voice` | Done. Frighten anyone within 13 m |
| Bait | `assignAid`, `sendEscort` | Done. A man who called in the last 7 s is heard at 42 m, and up to two more go with the rescuer |
| Blood trails | `trail.ts` | Done. Drops, pools, and a continuous drag behind a crawler |

## Decisions worth knowing

- **A downed man is `maim.legs === 0`.** Everything that reads `legs` already knows what that means: no fall, no get-up, low centre. `updateMaim` keeps it true.
- **Gore stays the only thing that puts a body on the floor.** A wound sets `floored`, and `DamageModel.drop` or `mustFall` starts a real fall. `gore.knockdown` can refuse past its budget, and then the posture alone takes him down.
- **`Reflex.pickGetUp` asks `anim.prone`.** That is how a man lands and stays down whichever way up. The posture has to be set before gore starts, which is `stayDown`. Get this wrong and he jerks up to his knees as gore hands him back.
- **Crawling drives the body, not a behaviour,** so a body with its AI off crawls like one in a fight. `downed` in `behaviours.ts` only keeps other behaviours out.
- **`pose()` in `soldier.ts` is the one way to set a posture.** It lets a wound overrule whatever a behaviour asks for.
- **A blast's ring goes before `take`.** `rollBlast` settles what comes off his health, so `takeArea` only sees what is left, and a ring that spared him stays spared. A plate is taken off first, then the roll, so a plated man in the middle ring ends up nearly dead instead of dead: over 54 bodies, 17 died, 37 were left on 35% of their health or less, and none were healthier.
- **Plates are real, and the front only.** Round to the back and there is nothing there. That is what makes flanking and spine shots worth it.
- **The rifle drops when he goes down.** Nobody crawls with one. If he is stood back up he goes for it, or draws, or runs.
- **Humans keep their heads to light rounds.** `gore.headshot` pops a head off under 40 damage, which on every SMG headshot was exactly "like clay". They get a ragdoll with twitch instead.
- **Decals must sit on the floor.** They test against the depth buffer with a 3 cm tolerance. Lifted 2 cm, most of a trail did not draw.

## Outside `src/enemies/wounds`

Needed for the crawl, and all additive. `HumanoidAnimator.ts`: `prone` forces the crawl plan, `clutch` split out of `protect` so a hand holds a wound while crawling, `rearm`. `postures.ts`: `hunched`, `pistol`, `leftOnly`. `getUp.ts`: optional `prone`. `gore/reflex.ts`: one condition. `EnemyManager.ts`: `model` and `fitPlates` no longer private. `Enemy.ts`, `movement.ts`: `footbound`. `tools/scripts/outpost-sim.ts`: real waves, and a `wounds` scenario.

**Since the gore update (2026-11-19), three things about a hurt limb are written elsewhere and agree with this note's
rules, which did not change:** how a limb looks as its pool is spent (torn skin from the first hit, muscle, then bone:
`docs/notes/characters.md`, "Wear you can see"); the limp, which now starts with that look and no longer waits for 45%
(`docs/notes/enemies.md`, "The limp goes with the look"); and how blood and bared flesh dry on the living's kit, the
dead and the floor together (`docs/notes/gore.md`, "One look"). What a round does to a limb (the wear it takes, when it
gives, the conditions in the table above) is as it was.

**Since gore overhaul 2, stage 1 (2026-12-02), what is under a man's skin is a layer of its own**
(`docs/notes/characters.md`, "The layer under the skin"): a rebuilt inner body (bones that read, shaped muscle, a skull
with jaw and teeth, hands, feet) in a raw and a charred look, and four calls that open the skin on to it
(`Character.stripLimb`, `boreThrough`, `openPatch`, `setBurnOpen`). Nothing in this note's rules calls them and nothing
here changed: a zone, a condition and a limb's wear are as they were. `?underskin=0` gives the old inner body.

**Stage 2b (2026-12-02)** drives them from hits, on top of everything here (`docs/notes/gore.md`, "Strips, bores and a
chest that gets worse"; `src/gore/openings.ts`): a mid-limb strip takes a band off to the bone, a piercing round (Sabot,
Lance rail, Ultra Mag and its Hyper Mag barrel, AP ammo) bores a hole you can see through, and a blown-open chest gets
worse with each heavy hit into it until a cavity goes clean through. A man's zones, conditions and health are not
touched by any of it: it is what is seen. `?openwounds=0` turns it off.

## Tuning

| Where | What |
|---|---|
| `rules.ts` `ZONES` | Label, bonus, bleed, speed, aim, and the flags per zone |
| `rules.ts` `WoundTuning` | Every clock, chance and threshold above |
| `rules.ts` `CHARACTER` | Weapon character |
| `contracts/data.ts` `FACTIONS` | `blastLimb`, `limbWear` |
| `enemies/blast.ts` | What a blast does to any body, by ring. See `docs/notes/enemies.md` |
| `armour.ts` | Who wears what, plate strength, `CRACKED` |
| `crawl.ts` | `CRAWL_SPEED`, reach, `RESCUER_CLOSE` |
| `doctrine.ts` `ROLES` | `twoHanded`, `sidearm` |

## Testing

```
nice -n 19 npx vitest run src/enemies
nice -n 19 npx tsx tools/scripts/outpost-sim.ts wounds 110 3     # one zone at a time on a live squad, log in tools/out/outpost-wounds.json
WOUND=carotid,gut WOUND_ZOOM=1.4 node tools/shot.mjs --url "/?map=range&contract=outpost" --script tools/scripts/wounds-seq.mjs --dpr 2 --w 1440 --h 900 --wait 500 --timeout 170 --out tools/out/wounds.png
node tools/shot.mjs --url "/?map=killhouse&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/wounds-live.mjs --out tools/out/wounds-live.png --wait 500 --timeout 165
node tools/shot.mjs --url "/?autostart=1" --script tools/scripts/wounds-swarm.mjs --wait 500 --timeout 90 --out tools/out/wounds-swarm.png
```

`wounds-seq` fires real rays at real capsules, on world frames, and writes `tools/out/wound-<case>.png`. Cases: `thigh thigh3 femoral hand arm shoulder botharms lung heart gut gutwalk carotid spine pelvis head glance blast rocket concuss burst plate fire collapse revive scramble crawl`. `WOUND_AI=on` spawns with the brain running, which `scramble` needs. Arms get in the way of the chest from the front, as they do in a real fight, so some cases shoot from behind.

## Measured

**Real AI, Kill House, 1440x900 at 2x**, bot putting one SMG round at a time into what it could see, 100 s of one wave: 0 console errors, frames median 16.7 ms and p95 16.8 ms, 147 to 189 draw calls, 4 to 8 ms CPU. 8 men wounded, 3 mortal, 6 downed, 6 dead, 3 broken. An earlier 80 s run cleared the wave with no help, which is the gap a downed man used to hold open.

**Frame sequences read one by one:** thigh, femoral, hand, arm, lung, heart, gut, carotid, spine, pelvis, head, glance, blast, concussion, burst, plate, fire, collapse, revive, scramble, crawl. Femoral went down at 8.7 s, carotid dead at 3.0 s, lung walked on for 4.3 s, then crawled.

**Swarm**, `/?autostart=1`: `outpost` null, `Waves` class, wave 1 of 24, a shot leg bleeds nothing, a thigh pool goes in the same three hits and bleeds 1.1 from the stump, a rocket gibs, no wound events.

## Known limitations

- **Nobody has played this.** Everything above is bots and stills, and nobody has listened to it. Whether it feels like hurting people needs the owner.
- **The score is not paid.** See Public API.
- **No drag has been looked at frame by frame.** A rescuer dragged a man in two live runs, by the numbers, and revive was read on the Test Range, where there is no cover to drag him to.
- **Bait has not been measured as a lure.** The rescue lines fire and the code path ran. Nobody has counted men drawn out of cover by one screaming man.
- **Burn panic is written but not seen.** On the range with AI off he stands and burns, and I have no sequence with the brain on.
- **A man on fire rolls only where a fall would be seen** (within 20 m, in view, at full detail). Further off the fall's timer drops him and he lies still. Since euphoria plan stage 8 what the wounds leave each limb reaches gore (`Injuries.strength`, `gore.md` Wounds set strength): a paralysed man's legs lie dead, no longer stirring.
- **A prone man firing a sidearm** uses the crawl's arm pose: the pistol is at the end of a hand on the floor. It fires true to the numbers and looks wrong.
- **Chest plates are `plateGeometry` slabs** in the suit's colours; the helmet is the baked helmet prop. I judged them only at the range the sheets show.
- **`stragglers.ts` marks prisoners too.** The reveal now works, but with three or more prisoners the markers can all go to them and miss the last hostile.
- **Some downed men barely crawl**, because a hidden cover spot is often within a metre. In one run two moved under half a metre.
- **Wave pacing has not been retuned.** Plates and mortal time make men last longer, and nobody has compared that to section 14.2.
