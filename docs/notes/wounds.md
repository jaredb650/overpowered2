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

### Body shots at normal speed

On full-detail characters (LOD 0), bullets and pellets leave a small puncture on impact. The rim stretches,
opens and settles in about 59 ms. The exit starts about 21 ms after impact and settles by 90 ms.
The bullet camera and normal play share `ImpactReveal`, which changes only the texture uploaded for that frame.
Damage, collision and saved wounds use the final shape immediately. Normal-speed headshots keep their own `HeadTear` timing.

To inspect one frame at a time, open `/?sandbox=gore&scenario=cavity&arch=contractor&hold=1`, run
`__gore.step(16)`, then `__gore.shoot('harrow')` or `__gore.blast('shotgun', 6)`. Call `__gore.step(1)`
for each subsequent frame at 60 FPS.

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

## The katana's stab slot and blade gash (2026-12-06)

Two wound-list shapes for the katana (detail and numbers in `docs/notes/gore.md`, "Katana cuts"):

- **Stab slot** (`WoundPlanner.stabSlot`): a puncture and an exit drawn long along the blade's edge, 6 by 3 cm in and
  6.8 by 3.6 cm out, ragged 0.08 and 0.15; `cut` now takes a length for a hole and an exit as well as a gash. Two wounds a
  stab, two bores between them. `?stabhole=0` puts back the plain cut.
- **Blade gash** (`WoundPlanner.katanaGash`): one gash on the chord where the swing's plane meets the skin facing the blade,
  7 to 45 cm, 2.2 to 2.5 cm open, 4.5 to 7 cm deep, ragged 0.12; the old fixed 8.5 to 20 cm cut stays for every other blade
  and where no line is found. Its lips are pale and raised (`material.ts`: the rim of any gash). `?bladegash=0` puts it back.
- A gash never merges (as before); the long hole and exit can, like any hole.

## Temporary cavitation

A fast rifle round swells the body round its path for a moment, as the temporary cavity does in ballistic gel, then lets
it fall back with a small wobble. The owner tunes it with the Cavitation slider (1x to 10x): **1x small but seen in slow
motion, 5x the outline plainly widening round the hit, 10x a yoga ball for the Awl** (owner, 2026-12-02). Branch
`cavitation`. **10x is the default** (owner's playtest of the live build, 2026-12-03: "anything below 10x is not
noticeable ... 10x cavitation is our default").

- **Owner's direction (2026-12-03).** Loved: the swell makes bodies read as skin and meat, not a texture peeled off a
  skeleton, and rifle hits now feel like bullets landing where they should (the long-barrel Gimlet most of all). **Top
  priority for every swell, body and head: the sideways growth of the outline must be seen from the front, the shooter's
  own view.** Helmets need no swelling work: a head-bursting shot destroys the helmet on the hit frame (`throwHelmet`), so
  the bare head swells.
- **What moves.** Two parts, both in bind space (they follow the body as it moves and work on a ragdoll):
  - **The balloon** (the part you see): everything round the round's path is pushed straight away from the path, so the
    part struck widens and its outline grows on both sides, seen from the shooter's own eye along the path too. It is one
    smooth field in space, `off * k * exp(-r^2 / girth^2)` (`off` the vertex's offset from the path), not along the
    normals, so skin, baked cloth and baked plate move as one sheet and nothing tears or spikes. It pushes most at
    girth / sqrt(2) from the path, by `balloon` x the swell's height, and fades out by two girths.
  - **The bump**: the skin round the entry stands out along its normal (toward the shooter), half the height, at most
    0.6 of its width so it never makes a spike; its slope tilts the normal (at most about 30 degrees) so the light shows it.
  - **Girth**: 2.2 x the radius of the struck bone's hit capsule (`cavityGirth`, `capRadius` in `gore/wounds.ts`), or the
    bump's width if wider: about 31 to 35 cm on a trunk, 11 cm on an arm. **Fold cap**: the balloon's push is held under
    0.75 girth, past which the skin would fold over itself where the push falls off (a test walks it out to the cut).
  - **The head keeps still on a body shot**: the swell fades out over 12 cm round the base of the neck (bind space, a
    fade in space; third texel's y and z). A helmet is a rigid prop the skin would push through; held instead by the head
    and neck bones' skin weights, the tops of the shoulders stood up in two thin fins beside the neck at 10x. A head or
    neck shot balloons the head.
  - Along the path: full at the entry, half at 0.3 m in (the far side), nothing past the reach (0.3 m on a 1.85 m body).
  - Separate kit (helmets, guns, armour plates fitted as their own meshes on the Brute and the Juggernaut) stays rigid; a
    hit on a fitted plate or helmet makes no swell at all (`bullet()` returns before it). Clothes, vests and webbing are
    baked into the skin mesh and swell with it.
- **Size.** Height `0.022 * k^1.5 * strength^0.82` on a 1.85 m body (the slider on a gentle curve, so 1x is seen and
  10x is extreme without 5x already being most of it): a plain rifle round (`CAVITY` 1, the Harrow) 2.2 cm at 1x, 8 cm at
  5x, 15 cm at 10x; the Awl (1.6) 4.5 cm, 17 cm, 30 cm. The edge of a trunk hit square on moves out on each side by about
  0.8 of the height (the fold cap holds it near 22 cm): the Awl 3.7 cm at 1x, 14 cm at 5x, 22 cm at 10x; the Harrow 1.8,
  7 and 12 cm (`cavitation.test.ts`, "the outline"). Width (the bump's 1/e radius) `0.05 * k^1.5`, at least 1.5 cm.
  History: 2.5 mm, then 1 cm along the normal only (the owner saw nothing in play even at 10x, then "quite subtle" on a
  husk from one angle), then this (2026-12-02).
- **Time** (world clock, so slow motion stretches it): up to the peak in 40 ms, then a damped spring let go at rest
  from full stretch (time constant 120 ms, period 420 ms): flat at the peak, over half height for about 100 ms (six frames
  at 60 fps), a dip of about a sixth below rest at 250 ms, a rebound of 1 to 2 %, gone by 500 ms. `cavityEnvelope(t)`.
- **Which rounds.** The rule (owner, 2026-12-03): **anything that pierces skin at supersonic or near-supersonic speed**.
  Two tables in `src/gore/cavitation.ts`, by weapon id (`DamageInfo.source`); anything not listed has none.
  - `CAVITY`, one round (`type: 'bullet'`), 1 a plain rifle round: Harrow 1, Shear 0.85, Flail 0.9, Gimlet 0.8, Bodkin
    0.35; Awl 1.6, Sabot 1.3; Piledriver 1.8, Iron Storm 0.6; Ultramag 0.4, Judge 0.35, SMG and Rivet 0.2, Autoraffica
    0.15; **shotgun slugs** Mattock 1.5, Billhook 1.2 (before the shotguns' boost, below); the Trommel's 7.62 mm (`buzzsaw`) 1.3. Allies: rifle 1, carbine 0.8,
    MG 1.1, sniper 1.4, pistol 0.3, a recruit 0.8. Mounted and called-in plain rounds: door gun 1.8, emplacement HMG 1.3,
    Jackal HMG 1.3, Jackal turret 1, FOB defence 1, sentry 0.8, Deadeye 1.6; a scrambled man's pistol 0.4 and rifle 0.8.
    The Distraint Frame: rotary 1, shoulder gatling AP 1.2, point defence 1.3, Vulcan 30 mm AP 2, rail 2.
  - `PELLET_CAVITY`, one pellet (`type: 'pellet'`, or an ally's shotgun whose pellets come one round each) at point
    blank, merged a blast at a time (below): pump 0.2 (x6), Thresher 0.26 (x4), Deuce 0.15 (x8 a barrel), Billhook 0.19
    (x6), Mattock 0.13 (x13), an ally's shotgun 0.15 (x8), the Frame's 0.25 (before the boost). Fragments and darts, small: the Raufoss's 0.08,
    autocannon flak 0.06, a rocket's airburst 0.06, the Quiver's flechettes 0.08, the Vulcan's flak 0.06.
  - Loads (`LOAD_CAVITY`): hollow point x1.2, +P x1.1, AP x0.9, API x0.95, shotgun flechettes x0.3 (3.5 darts a pellet),
    dragon's breath x0.5, rubber and flash nothing (they make no wound at all).
  - None: melee and kicks, blasts and the direct hit of a shell that bursts (autocannon, rockets, MGL, howitzer, satchel,
    the Warthog's and choppers' cannons, the Vulcan's HE, TIAMAT's 30 mm), fire (the Kiln), the Lance's beam, slow
    projectiles (the stake gun, the Gaff's harpoon), the Bellows.
- **Shotguns' boost** (owner, 2026-12-03: shotguns gib more often than they swell, so a swell they do make must be seen).
  Every shotgun's swell, pellets and slugs (`SHOTGUNS`: pump, Thresher, Deuce, Billhook, Mattock, an ally's, the Frame's),
  is **1.5x as high and as wide** (`shotgunBoost` 1.5): `cavityOf` multiplies their weight by 1.5^(2/3) = 1.31, since size
  goes as weight^1.5. So the Mattock's slug is 1.97 (now over the Awl), the Billhook's 1.57; a point-blank pump blast's
  weight 1.2 → 1.57, its swell at 10x 19 → 29 cm high and 6.6 → 9.9 cm wide. `PELLET_MAX` goes up with it, 2 → 2.62
  (41 → 62 cm at 10x). The fold cap still holds the push: on a trunk hit square on (girth about 33 cm) the balloon's edge
  stops at 0.75 girth, about 25 cm, so a point-blank blast on a chest moves out about 1.3x as far as before (19 → 25 cm),
  and a blast that was under the cap (range, fewer pellets, a limb) gets the whole 1.5x. Spread is untouched.
  Rifles, pistols and fragments are as they were.
- **Shotguns: a blast at a time.** Every pellet that pierces a body is kept, in its bone's own frame
  (`WoundPlanner.pelletCavity`), weighted by range (`pelletWeight`: full at point blank, a quarter at the far end of the
  pellet rules, 10 m, **falling evenly in between**: 81 % a quarter of the way out, 63 % halfway, 44 % three quarters.
  It fell as the square root until 2026-12-03, 63 %, 47 % and 35 %: the owner asked for a gentler, roughly linear drop).
  With the boost, a pump blast halfway out swells about 2.3x as high as before (6 → 14 cm at 10x). Once a frame gore turns each body's pellets into **at most two swells** (`mergePellets`): heaviest
  first, a pellet joins a swell whose middle is within 30 cm, or starts one; past two, and any second swell under a quarter
  of the first, the weight goes to the nearer heavy one without moving it. Each swell is as heavy as its pellets summed
  (at most `PELLET_MAX`, 2.62, over the Awl: a point-blank Mattock or a Deuce's two barrels), at their weighted middle,
  along their mean line, at least 1.2x as wide as they spread. A point-blank pump blast is half again a rifle round's
  swell, the Mattock's a heavy one; a couple of stray pellets at range a small swell. A pulse slot is reused by the weakest swell now, not the
  oldest (a swell still rising counts at its peak), so a stray pellet never pushes out the big swell before it.
- **When.** A round or pellet on skin (not a fitted plate or helmet), not on machines, not on the Gore setting that leaves bodies
  whole, only on a near body (not at `FAR_LOD`, 60 m and over; the far program never runs it). Every contract and every
  enemy with a flesh body: soldiers and husks alike, spawned by a wave or by the lab's spawn panel (`gore.wound` runs for
  every hit in `enemies/damage.ts`; the `wounds: 'anatomy'` rule is the separate hit-zone system and does not gate it).
- **The Cavitation slider is hidden and the strength locked at 10x** (owner, 2026-12-03; `CAVITATION_LOCKED` in `src/ui/settings.ts`, a saved value of any number is ignored; flip it to false and re-add the row in `settingsScreen.ts` to bring it back; `?cavitation=<n>` still overrides). What follows is the slider as built. Settings, Gore tab, under Mess: 1.0x to 10.0x in 0.1 steps, saved with the other settings
  (`cavitation`, default **10**, and `DevFlags.cavitation` 10 with no `?cavitation=`; a fresh profile, or a saved one
  without the key, gets 10; a value saved by an older build, 1 included, is kept as it is), applied live to `CavitationTuning.strength` by `applySettings` (`src/ui/settings.ts`), no
  reload. A `?cavitation=<n>` in the address wins for that session (`DevFlags.cavitationInUrl`); `?cavitation=0` turns it
  off and builds the skin without the shader code.
- **Co-op.** Nothing new on the wire: it starts in `WoundPlanner.bullet`, which every screen runs for every hit from the hit
  event (type, weapon and skin spot are already sent, `net/world/hitWire.ts`). Not proven in a co-op browser run.

**How.** A body keeps 3 pulses (the oldest is recycled) in 9 spare texels after the bone matrices (`EXTRA_CAV`, past
`EXTRA_TEXELS` on purpose, so a severed limb's copy or a corpse snapshot never carries one frozen), three each: bind point
and the height now; path (as long as its reach) and width; girth and where the head's fade sits. `Character.cavitate` fills
a slot and puts a body with no wound yet on the wounded program while the pulse lives (`marked` counts a live pulse;
before, a pulse on an unwounded body drew nothing). `stepCavity`, run from the skeleton's once-a-frame `update` while a
pulse lives, writes each height from the envelope and marks the bones dirty: one upload a frame. `op2Cavity`
(`CAVITY_VERTEX` in `characters/anatomy/glsl.ts`) runs in the wounded program's vertex stage (skin and backing) and is
mirrored by `cavityPush` in `gore/cavitation.ts`, which the tests run; keep the two the same.

**Why it was not seen in play** (found 2026-12-02 with `tools/scripts/cavitation-live.mjs` in Badlands and Endless Humans,
enemies from the lab's spawn panel, slider at 10x). The pulse was reaching the skin every time (strength 10, 20 cm for the
Awl, the wounded program on, the right texels). What hid it: (1) it pushed only along the skin's normal, which round the
entry points at the shooter, so from first person the outline did not move, only the shading; (2) the impact blood burst
covers the chest for the swell's whole life at the default blood puff size, and on a kill the burst covers the whole body;
(3) a soldier holds his rifle across his chest, so a chest shot often lands on his forearm, where only the arm swells.
(1) is fixed (the balloon). (2) and (3) are as the game is: the swell reads best with the blood puff sliders down, in slow
motion, or on a limb or a side-on body. Also: the shadow pass draws bodies without any vertex push (`MoonShadows`, one
override material), so a big swell can catch the old body's shadow on itself for its half second.

**Head bursts** (2026-12-03, owner: "that would be insane"). A cavitating round that bursts a head (`headOutcome`
'burst', `GoreSystem.headshot` → `burstHead` in `gore/index.ts`) first balloons the whole head and neck, then bursts it
into the usual pieces, blood and stump at the swell's peak.

- **The beat.** `CavitationTuning.headBeat` = **50 ms** of world time (slow motion stretches it). It was 40 ms; the owner
  (2026-12-03) found the head swell "still not noticeable, it happens too fast, maybe slow it down like 25%", so a head
  swelling to burst runs `headSlow` = 1.25 times slower than a body swell: its pulse's whole envelope is stretched
  (`Character.cavitate`'s `slow`: peak at 50 ms, life 625 ms) and it bursts at that peak. A body swell keeps 40 and 500 ms.
  The 40 ms beat measured 51 ms of world time to the burst at 60 fps and about 75 to 80 ms of real time with the
  headshot's 25 ms hit-stop; each is now about 10 ms longer (not re-measured at full speed).
- **What waits and what does not.** The kill, score, hit marker, kill event, helmet thrown off (`throwHelmet`), the body
  going limp and the burst's sounds (`head_burst`, `skull_fragments`) are all on the hit frame. Only what is seen waits:
  `burstHeadNow` (pieces, mist, fan, splatter, the neck stump, its spurt, and the head cut from the ragdoll), run from
  `update` when the beat is over (`headsGoing`, at most 16 at once; past that a head bursts at once).
- **How big.** One more pulse on the head (`headBurstSwell`): the balloon (as a body swell's, away from the round's path,
  which goes in through the near side of the skull), with its girth 2 head hit radii, so the skull swells nearly evenly,
  and a reach of 2.5 radii, through the whole head. Its push is 1.1x the round's swell height, held by the fold cap
  (0.75 girth). The body below the neck keeps still: the swell fades in over 8 cm round the base of the neck. A head about
  20 cm wide grows to about: the Awl 1.4x at 1x, 2.4x at 5x and 10x (held by the fold cap); the Harrow 1.2x, 1.8x, 2.4x.
  A swell pushing under 1 cm is not worth the wait: that head bursts at once (pistols and SMGs at a low slider; at the locked 10x every round clears it).
- **The torn ring** (owner, 2026-12-03: "a bloodied variant with a see-through hole facing the direction of the incoming
  bullet ... like a ring of torn skin expanding really fast"). On the hit frame the head's skin tears open where the round
  went in, on the shooter's side (`Character.tearHead`, from `swellHead`), and the hole's ragged, blood-soaked rim races
  out as the head swells: radius `headRingRadius(t)`, 0.25 head hit radii at once, easing out (half its growth in the
  first 30 % of the beat) to 0.75 head radii at the burst, then the head bursts into its pieces as before. It is a skin
  opening (`OpenBook` patch, anatomy/open.ts, depth `ringDepth` 1, right through) grown in place each frame from
  `stepCavity`, so it draws with the openings' own torn edge (tongues, strands, the blood soak round it) and no new shader
  code: a body with no head burst pays nothing new. Through it shows meat: the inner head (muscle in strands over the
  skull, which does not swell, so it sits small inside the ballooned skin) and the far wall; where the Awl's own bore
  (open wounds, already there) comes out of the back of the head, the balloon stretches it wide and there is daylight
  through, so it really is see-through there. The ring's opening stays on the head, which is hidden at the burst. Flesh
  humanoids only (an opening needs an inner body: husks, soldiers), not machines, not at `FAR_LOD`, not with
  `?underskin=0`. Co-op: guests run `swellHead` from the kill, so they tear their own ring; nothing on the wire.
  **Seeing it**: at the default blood puff size the headshot's puff sits over the face for most of the swell and hides
  much of the ring; with the puff sliders down (or in slow motion) it reads plainly. `src/sandbox/gore.ts` scenario
  `cavity` has `__gore.headshot(weapon)` (a head-bursting round from the camera's eye) and `__gore.blast(weapon, n)` (one
  shotgun blast into the chest). Tests: `cavitation.test.ts` ("the owner's 2026-12-03 playtest"), `characters/cavitate.test.ts`.
- **No double burst, nothing reads the head as gone too soon.** `headGoing(char)` is true for the beat. Meanwhile a second
  `headshot` does nothing, `sever(char, 'head')` returns nothing, a corpse round into the head is let be (as a partial
  head mounted that frame), and gibbing, vaporizing or giving the body back drops the burst. The kill event's
  `severedCount` counts a head going (`enemies/damage.ts`, `net/world/hits.ts`), so the dismember style still scores.
  The body's ragdoll is asked for the headless twitch by name. A body whose head is already off when the beat ends, or
  whose instance went to someone else, does not burst.
- **Every head burst swells** (owner, 2026-12-03: "set the headshot cavitation to happen on every bursting headshot").
  Whatever bursts the head (any gun, slow ones too such as the stake gun and the Gaff, a shotgun's pellet volley, a stomp,
  a blast's 'head' outcome, call-ins, allies, the Frame, fire, a corpse's head worn through), it goes through gore's
  `headshot` → `burstHead` → `swellHead`, so it balloons with the torn ring first. Its size: the round's own cavity
  (`CAVITY` with its load) if it has one, else `CavitationTuning.headBurstK` (1.6, the Awl's), from `headBurstCavity`.
  Bodies keep the old rule: only fast rounds that pierce skin swell a body (`cavityOf` unchanged). The ring faces the
  hit's own direction (a blast's runs from its centre to the body); a hit with none uses where it came from (`from`),
  else the view's forward (`headBurstDir`). Co-op guests get it from the same `headshot` call on the host's kill.
  A body sliced mid-swell bursts its head first (`burstHeadEarly`), once. Tests: `src/gore/headBurstSwell.test.ts`
  ("every head burst swells"): stake, Gaff, pellet volley, machete, kick, frag, airstrike, stomp, fire, a corpse volley,
  the ring's direction for a blast and with no direction, slicing and giving the body back mid-swell. Sheets:
  `tools/scripts/cavitation-headburst.mjs` with `HEAD_GUN=stakegun`, `HEAD_HOW=stomp` or `HEAD_HOW=blast`.
- **When not.** At once, as before: the slider off (`?cavitation=0`), a round stopped by a fitted plate on the head (the
  Brute's; it stays on and rigid), a machine, a far body (the pulse is not placed at `FAR_LOD`), a body without
  `cavitate`, and past 16 heads swelling at once. A club's blunt kill and a katana's cut never burst a head (the club
  leaves it on, the blade takes it off whole), so they do not swell it. A head shot that does not burst it ('hole', or the
  'partial' head an Awl gives half the time on a husk or trooper) gets the ordinary swell.
- **Helmets.** Thrown off on the hit frame, before the beat, as before: the head swells bare and never through one. The
  owner confirmed this is the wanted behaviour (2026-12-03): no helmet swelling.
- **Co-op.** Nothing new on the wire. A guest plays the death from the host's kill (`killShown` → the same `headshot` with
  the host's outcome) and runs the same beat on its own clock. A snapshot that says the head is off before the guest's beat
  ends asks `sever`, which waits (`headGoing`); the head is off when the burst comes. Reasoned from the code, not run in a
  co-op browser proof.
- **Seeing it (rounds).** At full speed the muzzle flash, the "+175 HEADSHOT" text and the blood puff sit over the head for most
  of the beat: the swollen head shows for a frame or two and it reads as one hit. In slow motion it is plain.
  `tools/scripts/cavitation-headburst.mjs` (a `tools/sheet.mjs` trigger on the frozen clock: `HEAD_ENEMY`, `HEAD_SLOW`,
  `HEAD_STRENGTH`, `HEAD_PUFF`, `HEAD_HITTEXT=2` for no hit text). Tests: `src/gore/headBurstSwell.test.ts`.

**Probe.** `node tools/shot.mjs --port <yours> --url "/?contract=badlands&autostart=1" --script
tools/scripts/cavitation-live.mjs --dpr 2 --w 1440 --h 900 --wait 500 --timeout 360 --out <dir>/x.png` with
`CAV_MODE=sheet` (frames from the player's camera at set world times after the hit, and the peak with the swell taken
away), `CAV_STRENGTH` (the slider, saved before load), `CAV_ENEMY`, `CAV_GUN`, `CAV_PUFF` (every blood puff slider),
`CAV_PLACE=stay`, `CAV_DIST`, `CAV_TURN`, `CAV_AIM`, `CAV_KILL=1`; `CAV_MODE=cost` times a crowd. The header lists them.

**Cost** (`CAV_MODE=cost`: Badlands, 30 husks in view, all wounded, 2880x1800, RTX 4090, the scene drawn straight with
the GPU waited on after each frame, 900 to 1200 frames a side in alternating rounds, three runs, 2026-12-03). Every body
with all three pulses live at once (90 swelling, far beyond a real fight): median 1.2 to 1.3 ms a frame, against 1.1 to
1.2 ms with none (the clock's step is 0.1 ms). A body with no live pulse pays one texel read per slot per vertex, on the
wounded program only, as before. The CPU side is unchanged (one slot write a hit, three height writes a frame a body).

**Files.** `src/gore/cavitation.ts` (tuning, table, envelope, `cavityGirth`, `cavityPush`; test `cavitation.test.ts`),
`src/gore/wounds.ts` (`bullet`, `capRadius`), `src/characters/Character.ts` (`cavitate`, `stepCavity`, `marked`; test
`cavitate.test.ts`), `src/characters/anatomy/glsl.ts` (`EXTRA_CAV`, `CAV_TEXELS`, `CAVITY_VERTEX`),
`src/characters/material.ts` and `anatomy/backing.ts` (the push), `src/core/devflags.ts` (`cavitation`),
`src/ui/settings.ts` (the slider), `src/sandbox/gore.ts` (`scenario=cavity`, `slow=<x>`, `__gore.shoot(weapon, bone)`,
`__gore.headshot(weapon)`, `__gore.blast(weapon, pellets)`), `Character.tearHead` and `headRingRadius` (the torn ring),
`tools/scripts/cavitation-live.mjs` (real play), `tools/scripts/cavitation-headburst.mjs` (a head bursting),
`src/gore/index.ts` (`burstHead`, `swellHead`, `burstHeadNow`, `headGoing`; test `headBurstSwell.test.ts`), the pellet
merge (`mergePellets`, `WoundPlanner.pelletCavity` and `flushPellets`; test `src/gore/pelletSwell.test.ts`).

**Not done.** Severed limbs do not swell (they have no `cavitate`). The shadow pass does not swell. Not seen in co-op.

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
| Downed | `floors` zones, a destroyed or severed leg, a blast that takes all his health, bleeding out | `maim.legs` is 0; posture `downed` while gore has him, then `floorCrawl...`, `floorFire` or `floorDying`. 10 to 20 s clock, 60% of that if he was mortal first, capped by the wound (`gone`). Crawls to cover or an ally |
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
| Lung | 2% | 0.6 | 2.2 | LUNG SHOT. Mortal at once. Coughs blood, no sprint, no voice (no speech or shout; pain grunts still sound: audio.md, "Soldier pain grunts") |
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
| Self-aid | `selfAid` in `behaviours.ts` | Done. 2.6 to 4.2 s on one knee with the gun put down (posture `tend`), stops the worst wound. A hit interrupts it |
| Buddy aid | `assignAid`, `aid`, `revive` | Done. Existing rescue. The clock stops under hands. A man who cannot stand gets 12 s more and stays down |
| Last stand | `rollLastStand` | Done. 45% of mortal or downed men with a pistol and a hand for it: the sidearm from the floor. The grenade with the pin out that rolled free when he died (8%, 35 s apart) was taken out on 2026-12-04 (owner: no warning, felt random and overstimulating, in missions too); `WoundSystem.onDeath`, `lastGrenade` and `lastGrenadeCooldown` went with it. The fake surrender, the Commander's dead-man switch and his feigned surrender keep their grenades (`Outpost.dropLiveGrenade`, `weapons.ts dropGrenade`) |
| Screams | `voice` | Done. Frighten anyone within 13 m |
| Bait | `assignAid`, `sendEscort` | Done. A man who called in the last 7 s is heard at 42 m, and up to two more go with the rescuer |
| Blood trails | `trail.ts` | Done. Drops, pools, and a continuous drag behind a crawler |

## Decisions worth knowing

- **A downed man is `maim.legs === 0`.** Everything that reads `legs` already knows what that means: no fall, no get-up, low centre. `updateMaim` keeps it true.
- **Gore stays the only thing that puts a body on the floor.** A wound sets `floored`, and `DamageModel.drop` or `mustFall` starts a real fall. `gore.knockdown` can refuse past its budget, and then the posture alone takes him down.
- **`Reflex.pickGetUp` asks `anim.prone`.** That is how a man lands and stays down whichever way up. The posture has to be set before gore starts, which is `stayDown`. Get this wrong and he jerks up to his knees as gore hands him back.
- **Crawling drives the body, not a behaviour,** so a body with its AI off crawls like one in a fight. `downed` in `behaviours.ts` only keeps other behaviours out.
- **`pose()` in `soldier.ts` is the one way to set a posture.** It lets a wound overrule whatever a behaviour asks for (`worn`; which wound looks like what is in `outpost.md`, "Posture").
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

## What a medic undoes (2026-12-27)

`WoundSystem.mend` is the Combat Medic's finished work and `tieOff` a stump's (`outpost/medic.ts`, `docs/notes/troop-variants.md`). A wound he
has seen to is `treated`: it bleeds nothing and costs nothing. An arm or a hand still on the man answers again (`Injuries.goneArmL` and the like
are the ones that are not), a splint takes the limp out of a broken arm (`Character.mendFracture`), and a leg shot out from under him
is a leg again that limps for good (`limpKept`) if it was worn past 0.42. A new hit in the same place starts a new wound. While hands are on
a man (`inHands`) no clock of his runs and he does not bleed. What he wears afterwards is `Enemy.bandages`, `soaks` and `patches`
(`characters/bandages.ts`), and a man's own tourniquet or a squadmate's work shows the same dressings.
