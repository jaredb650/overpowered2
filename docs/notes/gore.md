# Gore and ragdolls

> **2026-12-27: the edges of wounds, muscles under the skin, hanging flaps and the stages of a blown-open chest are Gore 13:
> [gore13/README.md](gore13/README.md).** Where a section below describes the lining of a torn wound, chips of cloth, lifted islands of skin or a
> chest's equal front and back holes, it is what `?gore13=0` still draws.

`src/gore/`, `src/physics/`, sandbox at `/?sandbox=gore&scenario=<name>`.

Scenarios: `ragdoll limbs crawl headshot headpartial explosion slice shootcorpse stairs stress rigs idle`, and the torso
breaks: `crack blowout guts spurt ribcage`. `rigs` works on any rig, including skitter and drone. Add `arch=trooper` for another
archetype, `dummy=1` for the capsule TestDummy, `cam=x,y,z,tx,ty,tz` for the camera. Time is fixed at 1/60, so runs repeat.
`window.__gore` has `hold()`, `step(n)` and `sheet(frames, columns)`, which draws a contact sheet over the page.

Side by side, hard limits on the left and muscles on the right under identical input: `limit` (slow motion, with a plot
of the knee), `zerog`, `fall`, `stairsab`, `blast`, `lineup` (ten each way, hard row at the back). Then `collapse` (dropped,
collapsing, collapsing on the move) and `twitch` (both on muscles, still on the left, twitching on the right).
Add `hold=1` to start paused at frame 0, so a sheet is exact however long the page took to load. `muscles=0` turns the
layer off everywhere, in any scenario and in the game itself. `weight` is four Troopers in profile shot from in front:
dropped, a lethal headshot, an SMG collapse and a Judge round to the chest. `weight=0` puts back the bodies from before the
weight pass, everywhere, the game included: feet on their soles, a collapse holding up a third of its weight, a twitching
headshot, a stumbling body that staggers on from a round in the head, and a death that keeps only its stride. Two fixes
stay on either way: a collapse's stagger and topple come in over 0.2 s, and far bodies are seeded at their true speed.
`raggrav=0.75` (0.5 to 1, left out it is 1) is the tempo dial, everywhere, the game included: bodies fall under that share
of gravity, and what throws them is slowed by its square root so that they land as far. See Forces. `mass=0` puts back hits
from before they knew the mass of what they hit, everywhere, the game included: a round's jolt and a blast's spin as big on a
Juggernaut as on a Trooper, up to 9 m/s from one round on a limb, the bigger living flinch on springs that rang past rest, and
a ragdoll budget that froze the oldest body whatever it was doing. See Taking rounds and The ragdoll budget. `knock` is three
husks knocked over alive at frame 20 and back up: a body check, a head hit that knocks one cold, and a rocket's blast 3 m in
front of one facing the camera. `knock=0` puts back knockdowns from before they could be run over, everywhere, the game
included: running into a body only staggers it, only a shotgun or a heavy round to the head floors it and nothing knocks it
cold, a braced hand holds stiff, the arms carry their own weight in a fall, and a thrown body's hands leave its face after
0.2 s. See Knockdown and getting up. `struggle=0` puts back getting up from before a body fought its way up, everywhere, the
game included: it gathers to the first frame of the clip and the animation does all of it, over the whole rise, and a body on
its way up is put back down only by a head hit, a blast or being run into. `stand=0` puts back falls from before a living body
lost its balance on its muscles, everywhere, the game included: the animation staggers it, then 0.16 to 0.42 s later a
knockdown tips it over with its legs and spine locked. It also puts back staggers from before a body caught its balance on
its muscles (`stand.ts`): every stagger is the animation's, on its springs. `recovery=today|between|old` picks how a body on
its feet gets over a hit (in between by default, today in co-op), see "The in-between"; `old` is `balancer=1`, which puts back the closed-loop balancer
(`balancer.ts`, 22 Nov to 2 Dec 2026), everywhere, the game included: a body staggering or dying on its feet is driven by
formula poses instead of its animation. See "On its feet: the animation under the body again". `physai=0` puts back
"on its muscles means out of the fight" (gore overhaul 2, stage 4a), everywhere, the game included: the AI waits while gore
has a body on its feet, and the body is handed back or falls within 2.5 s. See "Still fighting on its muscles". `alwayson=0`
puts back stage 4a (gore overhaul 2, stage 4b), everywhere, the game included: only a hard stagger puts a body on its muscles,
a round's flinch goes to the animation it follows, and stairs hand a body back to its animation. See "Always on its muscles,
the nearest few".

```
node tools/shot.mjs --url "/?sandbox=gore&scenario=blast&hold=1" --wait 9000 --out tools/out/blast.png \
  --eval "window.__gore.sheet([20,26,35,52,90,180],3)"
```

Tests: `npx vitest run src/gore`, one file at a time on a busy machine. `muscles.test.ts`, `ragdoll.test.ts`, `weight.test.ts`,
`knockdown.test.ts` and `forces.test.ts` drive real Rapier ragdolls headless. `forces.test.ts` reads the weapon tables, so a retune must stay inside its bands. Under
heavy load add `--testTimeout=60000`: the first test to touch WebAssembly can pass 5 s at low priority.

The weight probe measures how bodies fall: `PROBE=<sections> nice npx vitest run tools/scripts/ragweight.test.ts --testTimeout=60000`.
Sections and their switches are in the header of `tools/scripts/ragweight.probe.ts`, and each lands in `tools/out/ragweight/`.
Trust six-heading means, and several rounds of them: the animator starts every body at a random phase.

## How to use it

```ts
const hit = ctx.gore.raycastCharacter(char, origin, dir, maxDist);  // CapsuleHit | null

ctx.gore.wound(char, damage, severity);           // leaves the mark of a hit. Call it for lethal hits too, before the death. True if a limb broke
ctx.gore.sever(char, 'armL', damage, velocity);   // alive or dead. null if already gone or not severable
ctx.gore.ragdoll(char, { impulses, velocity });   // death. Gore owns the instance from here
ctx.gore.collapse(char, { duration, velocity, hit });  // death with time in it. Muscles fade out, then it drops
ctx.gore.knockdown(char, options);                // ragdoll without dying. False if it cannot: stagger it instead
ctx.gore.downed(char);                            // that body, while gore has it. Null once it is yours again
ctx.gore.headshot(char, damage, velocity, outcome); // death. Limp on this frame, at the speed it was going, still once down
ctx.gore.headPellets(char, damage);               // pellets of this frame's blast on that head so far, counting this one
ctx.gore.gib(char, center, force);                // death. Releases the instance
ctx.gore.slice(char, point, normal, damage);      // death. Releases the instance

const corpse = ctx.gore.raycastCorpses(origin, dir, maxDist);       // ragdolls, corpses, limbs, sliced halves
ctx.gore.damageCorpse(corpse, damage);            // wakes it, pushes it, can sever or burst it
ctx.gore.pin(corpse, wallPoint);                  // drags the struck bone to the wall and nails it there
```

Rules for callers:

- **One death path.** Once a character has gone through `ragdoll`, `collapse`, `headshot`, `gib` or `slice`, gore owns it.
  Stop calling `anim.update` and never `release()` it. `gore.owns(char)` tells you. Repeat death calls are absorbed, except
  that `ragdoll` on a body still collapsing makes it drop now.
- **Hits come from rings** (64 capsule, 16 corpse), so a shot loop can keep its best hit while it tests the next enemy. Do
  not hold one past the frame.
- `raycastCharacter` reads `bone.matrixWorld`, so it hits what was last rendered. It skips severed bones.
- `force` is newton-seconds everywhere. 0 takes `DEFAULT_FORCE` in `contracts.ts`, one table for the living and the dead. `gib` launch speed is `force / 30`, clamped to 6-15 m/s. See Forces below.
- `physics.radialImpulse` is enough for blasts on bodies. Gore listens to it, wakes corpses in range and throws them,
  including bodies killed earlier in the same frame, which Rapier's queries cannot see yet. See Known limitations for
  everything else.
- **Waist cut:** `sever(char, 'abdomen', ...)` on a living character returns `result.torso`, a `TorsoHalf`. The instance becomes
  the legs: ragdoll it. The top half drags itself at the player for about 7 s. `setTarget`, `kill`, `position`, `alive`.
- A lethal bullet keeps the head attached (`hole`) below 40 damage unless the hit qualifies as heavy.
  For fitted humanoids the attached / partial / burst percentages are 95 / 4 / 1 for ordinary severe rounds,
  91 / 6 / 3 for heavy rounds, 87 / 8 / 5 for qualifying pellet volleys and 80 / 12 / 8 for bullets
  at 150 damage or above. The host sends the outcome. See `headOutcome` and `src/gore/headTrauma.ts`.
  Trailing pellets count the hits before death and only roll at the volley threshold. Blasts and scripted
  kills keep their own rules.
- Attached heads use the existing wound slots. A cranial flag above the five region bits lets the skin and
  backing deform together and deep exits break the skull. Each through-hit stores its exit-to-entry vector
  in the exit slot's unused gash fields. The surface uses the local normal while the interior tapers along
  that vector in bind space. Short crossings leave smaller openings. Merged craters drop the channel flag.
  A penetrating helmet hit is traced again against skin. A stopped helmet hit leaves the head alone. See `tools/scripts/head-wounds.mjs` for inspection and `head-wounds-live.mjs` for a kill.
  A sufficiently wide crater near the top can also remove an edge without an exit.
  Overlapping small impacts on the upper head combine their areas for this check.
  A volley can remove one such section per frame while still damaging multiple face parts.
- At close range a fresh head puncture opens over 52 ms of world time. Exits, channels and skin patches
  spread over 68 ms. A new skull section breaks down to its fitted surface over 80 ms, with attached
  strips unfolding from the rim over 64 ms. `characters/anatomy/headTear.ts` edits a temporary copy
  for the existing bone texture upload after the pose and cavitation pulses have been written.
  Merged burst rings keep their own clock. Wound merging, loose limbs and saved bodies use the final
  shape from impact, so old damage stays open and restoring a body skips the animation.
- Face contacts can shatter the visor or mask built into the skin. `characters/anatomy/faceGear.ts`
  shares a recessed, unlit surface per model and break state, including distant and restored bodies.
  The two flags live above the organ bits. A lost section also throws off remaining head equipment on death.
  Lit lenses are measured from the model, since their placement can differ from the eye sockets.
  A plate that stops a hit can still lose its glass. The Brute's separate optics and the front panes
  of its helmet sit at the end of the draw range so the damaged instance can shed them together.
- The shared skull has two folded brain hemispheres, a second layer under the crown at full detail and
  separate tags for both eyes, the mandible and its lower teeth. Openings and wide cranial wounds request
  the detailed interior from the existing character budget. Blade cuts keep their own skull lining and
  omit any parts already lost. The temporary skin pulse on fitted heads is limited so it stays near the
  sockets. Scripted bursts still use their own swell.
- `src/gore/facialTrauma.ts` measures both ends of the wound against landmarks in head space. One opening
  can reach either or both sockets. Each eye hangs independently and can come free on a later hit.
  The mouth can open, hinge or detach. The short tongue bends with the head. `dentition.ts` tests the
  path against the same 28 tooth positions used for both detail levels. The centre breaks teeth, the
  edge chips them and the next contact can break a chipped tooth. The loose jaw carries lower tooth
  damage in its instance data. Later blade cuts also omit missing teeth.
- `src/gore/cranial.ts` uses paired contacts to clear tissue around a widening channel. Some crossings
  leave an open centre. Broad crossings near the outline can take out a crown or side section on the
  original head. The profile in `characters/anatomy/cranialProfile.ts` bends from a long split to a
  deeper local crater. Section half length controls the shape and the raggedness field carries the
  orientation. The skin, interior, fragment, lining, flap roots and rim bleeding use that surface.
  The head triangles supply the contour. For the first section in range, the blade slicer works on a
  flattened copy of the skin, then the released piece and its physics hull regain their original curve.
  Subsequent breaks trim existing cut faces and shed tissue without throwing the same hood twice.
  There are three cut slots per head. A repeated crossing can enlarge an existing slot.
- Partial ballistic breaks use an even mix seeded from the weapon and hit point. The original
  variant lifts the crown or shears a side away, leaving rigid plates and fuller exposed folds.
  The newer variant keeps frontal brow and midface breaks centred on the contact. A section half
  length over half the radius selects its enclosed profile. Rifles leave a narrower opening than slugs
  and buckshot. Temple, crown and low jaw hits keep their own paths. The first frontal fragment can
  split again along a tilted seam so the two sides fly apart. A fracture reaching the brow can
  unseat an eye on a surviving socket. An unsupported eye cannot hang from a missing wall.
- Each section can leave up to three pieces on the fitted rim, with four per head plus two separate
  cheek or jaw peels. The broad folds in `src/gore/skullFlap.ts` carry skin on one side, fat and
  vessels on the other. A second joint lets the free end curl behind the moving root. A new hit
  at the attachment or a cut across it hands the deformed piece to the loose-piece simulation.
  `src/gore/crownSpill.ts` seats three loose folds in the first large opening. As the head rolls, gravity
  and acceleration move the folds across the exposed surface. Each one can slip past the measured lip
  or fall straight out when inverted. The chunk pool takes over with the same geometry. The remaining
  bed is part of the cut face. Later hits and changes of detail cannot refill an emptied cavity.
  The visual state lives on the local body and survives a round trip through the far corpse batch.
  Far bodies approximate a missing section by folding the skin onto the cut plane. Up to 16 nearby
  heads within 24 m run the extra geometry, with sleeping strands on settled bodies.
  Their contact constraints approximate the face and floor. The strands do not collide with every prop.
- `src/gore/headBleed.ts` waits for the head outcome before emitting. A large nearby break uses the
  burst's liquid effect, two stains on the fitted rim and a pulse that follows the head. Smaller tears
  scale down to local bleeding. Hits in one frame share the strongest effect. Scripted replacements
  handle their own blood. The swarm's generic entry-stain suppression leaves rim bleeding enabled.
  As the head rolls, the lowest intact edge feeds the existing pour and floor pool budgets. Loose folds
  throw off drops as they leave. A fresh break pulses for 3.7 seconds and drains for up to 12 seconds.
  Reopening a corpse gives a shorter pulse. Restoring a distant body never replays the impact.
- `tools/scripts/face-detail.mjs` inspects six held poses in the range. `CRANIAL=1` selects seven further
  cases, including a moving test card behind the open channel and two successive breaks on one head.
  `MOTION=1` shows cumulative damage, a single combined hit, a controlled roll and a hinge breaking.
  The motion sequence advances the simulation at 60 Hz and plays at half speed in a 30 fps recording.
  `MOVIE=1` records each view at 30 fps. Set `FACE_CASE` to `eye`, `jaw` or `crown`
  with `tools/scripts/head-wounds-live.mjs` for real damage and ragdoll
  playback. Live cases keep the normal outcome roll, so check the script result for a burst or replacement.
  Add `BLEED=1` to follow the fall with a level horizon, log stream counts and record four more seconds
  of runoff. This mode ends a scripted take at the outcome roll. Add `REVERSE=1` for the opposite angle.
- The separate scripted **partial** outcome uses a baked partial head on the archetypes in `PARTIAL_HEADS`
  (`src/gore/index.ts`: the Trooper, Gunner, Husk and Brute); the rest burst, as does one whose heads have not loaded yet, and `?headpartial=0`
  bursts them all. Two props per archetype, baked from his own head (`tools/bake/parts/headWreck.ts`, `partialHead` in
  `props.ts`): `<arch>HeadPartialSide`, his left side sheared off (mirrored for a round from his left), and
  `<arch>HeadPartialTop`, the crown and upper face blown open. Each head's measurements (outer crown and face, skull, the
  Brute's iron mask) and palette (the Husk's dead flesh) are `fitFor` in `headWreck.ts`; the cut planes are shared. A round within `PARTIAL_SIDE` of the head's sideways axis
  takes the side, anything else the top. `partialHead` loads them at `init` through `ctx.characters.prop` and mounts a clone
  with `Character.standIn(headBone, mesh)`: the head bone's bind inverse is collapsed for that body alone, so its skin
  (and the interior's) folds away while the bone stays, still hit, on the ragdoll, and still burst or shot off on the corpse;
  a severed head takes a clone of the stand-in with it (`SeveredPart.pose` shares the body's bind inverses). Reset puts the
  shared inverses back and drops the stand-in (`attachProp(..., untilReset)`). It also hides anything else still on the
  head bone, a helmet no plate threw. It still throws step 1's cranium shells, half a brain and meat, with blood. Sandbox:
  `scenario=headpartial&arch=<trooper|gunner|husk|brute>`, captured by `tools/scripts/headpartial-shots.mjs` (`HP_CHECK=1` also bursts and
  shoots off the heads and checks the reset). The sandbox has no player, so gore puts bodies on the far LOD, which draws no
  wounds: `setLod(0)` them before drawing.
- The burst is a kit of pieces that add up to a head, built in code in `chunks.ts` and scaled to the head's radius (x1.15):
  the cranium in three curved shells (bloodied bone outside, dark red inside), the jaw in two quarter rings, the brain in
  two halves, two eyes. They start where they sit in the head and fly out from its centre together, pushed along the
  shot. A soldier's helmet still on is thrown off first (`DamageModel.throwHelmet`); on a corpse it goes with the head.
- A corpse's head: pellets that bring this frame's blast to four on it, or wear it through, burst it; anything else that
  wears it through (`corpseLimbHealth`) shoots it off whole. A non-lethal head removal is `sever(char, 'head', ...)`.

### Collapse and twitching

`collapse(char, options)` is for anyone dying on their feet: a mortal enemy at the end of its bleed-out (`docs/DESIGN.md`
14.1), or anything shot dead on the swarm's contract. A lethal headshot never uses it. Gore takes ownership at once and runs the animator for you, so call it
at the moment the enemy stops being an enemy, and stop driving it.

| Option | Default | |
|---|---|---|
| `duration` | 1.7 | Seconds from the first weakness to limp, 0.3 to 5. Upper body goes in the first half |
| `velocity` | none | What it was moving at. Its feet stumble on with it |
| `twitch` | 0, or 1 if headless | Twitching once it is down, 0..1 |

- It needs legs on the ground. Airborne, call `ragdoll`: it holds the hips where the animation had them, so it would hang.
- Past `GoreTuning.maxCollapses` (8 since the gore update's R4; 4 before, and with `?carry=0`), on a body with no legs, on a drone, or with `?muscles=0`, it is a plain ragdoll.
- **A kill on a body gore already has on its feet dies on its feet (R4, `?carry=0` or the dev panel's "Hits: dying carries shots").** `collapse` on a living body that is catching its balance or losing it (`downed(char).standing`) used to end the knockdown and drop it where it stood, and `damage.ts` never asked: `diesOnFeet` refused anything `downed`. That was the common case, not a corner: an SMG's second round staggers a Trooper onto its muscles and the third kills it, so of eight Troopers shot dead in a row none died on its feet. Now `Gore.dieStanding` turns the drive it was standing on into a death's (`MuscleState.dieOnFeet`): the same chain, the same joint targets from the same animator, nothing rebuilt. The hold under its hips is never stronger than its balance had left it (`CollapseDrive.cap`), its clock starts half way to where a death's hold begins to go (0.15 of `duration`), and the killing round lands as on any body dying on its feet (a quarter on the bone, the rest into where its feet are heading, a jolt, a hand to the wound). With no room it drops as before. Measured (`carry.test.ts`, a Trooper catching its balance killed 12 frames in, a 1.1 s death): hips on the floor 0.58 s after the kill against 0.23 s dropped; no bone's movement changes by more than 0.036 m in a frame over the hand-over. On the Test Range, eight Troopers killed by three SMG rounds each inside a third of a second (`HIT_VOLLEY=8 tools/scripts/hit-seq.mjs`): 8 on their feet at once against 0, each up 23 to 28 frames after its first round against 17 to 19; physics step median 0.9 ms against 0.7, worst 7.9 against 6.8.
- A blast, a pin or a repeat `ragdoll` makes it give up, four times faster. A hit does by its strength, from no faster for a bullet to the same for a heavy one, and a lost limb about halfway. See Taking rounds below.
- A round in the head, or losing the head, ends it on that frame: `Rag.goLimp`, which calls `MuscleState.giveUp`. The whole round lands on the head, with nothing carried to the feet and no flinch underneath, and it falls under its full weight.
- The spine's muscles hand the trunk's weight down to the hips, and the hold and the legs carry it (`MuscleTuning.trunkCut` 0), so it sinks from its first frame. Arms and head still carry their own weight. The stagger and the topple come in over 0.2 s each, on the collapse's own clock, so a hurried one gets all of both.
- `damage.ts` passes `deathVelocity(e)` here, to `ragdoll` and `headshot`, and to `sever` for the limb: the stride, plus up to 0.6 m/s of reel and knockback (`DEATH_CARRY`), and in the air the stride and how fast it was falling. What the rounds of this frame added does not count, since the body has not stepped with it. A body killed mid-stagger stumbles on the way it was going.
- `hit: { bone, point, dir, force }` is the shot that did it: it lands on the bone, the body staggers on along `dir`, a hand goes to the wound, and a shot leg gives way first. `damage.ts` calls this for bullets of 30 N·s or less, fire, shock and bleeding out, on a body with both legs under it.

`ragdoll` takes four more options. `limp: true` is every muscle gone on this frame, so no tone arrives and nothing eases the fall: a lethal headshot. `twitch` is 0..1, and is 1 by itself on a body with no head, so a
decapitation needs nothing, except on a limp one: a lethal headshot drops like a sack and lies still (`GoreTuning.headshotTwitch`, 0).
`damage.ts` passes 0 for its own headshot deaths as well. `impact: { dir, strength }` throws the limbs: left out, it is worked out from `impulses`, so
existing calls already get it, scaled down for bullets. Pass it for a knockdown with no impulses. `muscles: false` puts one
body on hard limits, for comparison.

**Passive joint resistance.** At full resting tone, a free torso gets three times the spring and damping near joint
limits. Extra damping across each joint rises from zero at 5 rad/s to 80/s at 14 rad/s. This slows a whipping limb
while allowing a slow fold under gravity. The pull toward the resting posture stays gentle.
The extra resistance scales with whole-body speed, from zero at 1 m/s to full at 3 m/s. The incoming speed
counts through contact so the limbs still brake on impact.
Above 4 m/s of whole-body travel, elbows and knees use the rig's hard stops with room for the current pose.
The wider stops return when every part slows to 2 m/s or less, or the extra resistance fades out.
An explicitly limp body, a detached limb, a driven torso or a broken joint skips the extra resistance.

### Knockdown and getting up

`knockdown(char, options)` is a ragdoll that comes back. Gore has the bones until the body has pushed itself part of the way up, or gathered its limbs for the clip, then hands the character back already getting up, with `root` where it will stand. The caller keeps the character and reads `downed(char)` each frame: while it answers, `center` is where the hips are. Any death call ends it, and the body goes on falling from where it was.

| Option | | |
|---|---|---|
| `topple` | m/s on the upper body | Tips it over its feet. Legs and spine lock for 0.42 s, or a standing body folds at the knees and rolls over its own head. Leave it out for a blast, which throws by itself once `Physics.radialImpulse` finds the body, and for a body knocked down on its way up, which drops from the clip's pose |
| `impulses`, `impact`, `velocity` | as `ragdoll` | |
| `lie`, `rise` | seconds | On the floor, and for the clip. A body that fights its way up hands back part way through it, and the clip plays the rest over `rise`: `damage.ts` passes 0.73 of the old rise for a body with all four limbs |
| `hurt` | 0..1 | Below `painFrom` it never clutches a wound and pushes up in half the time, never giving out. Above it the get-up strains and shakes, and a third of the way to 1 and over it can give out (`giveOutChance`) |
| `wound` | `{ bone, point }` | Where a hand goes |
| `knockout` | boolean | Knocked cold by a head hit. The round snaps the head back on its neck from `wound.point` along `impact.dir`, the neck and arms go slack, and it goes over like a sack |
| `stumble` | `{ seconds, budget? }` | Losing its balance, not knocked off its feet. Needs no `topple`. With a `budget` it may catch it. See below |
| `cost` | 0..1 and over | On a further hit to a body catching its balance: the share of its health the hit took, which its budget pays for |
| `strength` | `LimbStrength` | What its wounds leave each limb, 0..1 (stage 8). There at once on the first call, eased in on a further hit. `setStrength(char, s)` changes it while gore has the body |
| `roll` | seconds | On fire: once down it rolls over and back for this long |

A further `knockdown` on a body that is down is a further hit: impulses land, a jolt goes in, the wait to get up lengthens, and a body that had begun to rise goes back to lying. Nothing starts over. Fighting its way up, what hits it adds up and fades at `knockFade` (7/s), and at `struggleKnock` (0.6) it is knocked back down: one SMG round (0.47) only rocks it, a second 0.1 s later, a shell's pellets together or a Judge round put it down.

Who calls it, in `damage.ts`: a fall, a trip, a blast, a head hit it lives through (`reactions.ts`, see `docs/notes/enemies.md` Hit reactions), and the body check, when the player runs into it (`contact.ts`, `DamageModel.bodyCheck`). The body check keeps at most 3.5 m/s of the player's speed in `velocity`, tips the body over along the run at 1.8 to 2.8 m/s and struck at the chest; a slide strikes the thigh, tips the upper body back at 1.2 m/s and throws the limbs back along the slide (`impact` 0.8 the other way), so the legs go on with the player and the body goes over backwards. A body check starts inside the enemy's own update, so `EnemyManager.updateEnemy` stops there when the body has gone down (What has to stay true).

- **Knocked cold.** `knockout` on a pellet or a heavy round to the head. One `jolt` on the head, as first planned, passes most of the round up the chain: the chest whipped back 0.6 to 0.8 rad on the hips in two frames, and the head, lagging it, read as a nod. So the round snaps the neck alone, `MuscleState.whip`, toward `ReflexTuning.koWhip` (24 rad/s) times the body's jolt share: 0.50 to 1.0 rad along the shot within 0.1 s. Then the head has no drive for `koHead` (0.25 s), the arms at most `koArm` (0.1) for `koSeconds` (0.6 s) with no brace and no guard, and legs and spine lock for `koPlank` (0.25 s) where a topple locks them 0.42 s. `damage.ts` makes it lie 1.5 times as long and get up dazed for its whole `daze`.
- **The brace gives.** Falling, the arms reach out and down for the floor at `braceGain` (5) times what holds them up. Once a hand's fingertips are `yieldReach` (0.08 m) off the floor with the chest still coming down, its elbow eases from `braceElbow` (0.3) to `yieldElbow` (1.3) over `yieldSeconds` (0.18 s) and the arm drops to `yieldGain` (2), so it bends and lets the weight through rather than propping the body on a straight arm.
- **Arms have weight in a fall.** `ReflexTuning.fallCarry` (0.5) is the share of a working arm's and head's gravity cut they keep while falling. At 1, as before, a falling arm weighed a quarter of itself.
- **A thrown body guards its face** while its hips are above `landHeight` of standing and it falls slower than `guardFalling` (2 m/s), for at most `guardHold` (0.6 s), then lets go over `guardFade` (0.25 s) to meet the floor. Before, it let go after 0.2 s whatever it was doing.
- **It fights its way up.** Face down or face up with both arms and both legs whole, it pushes itself on its own muscles to `struggleU` of the way through its clip: face down up on straight arms with its legs still out behind, a push-up (0.24, the prone clip's second key; the clip brings the knees under after), sat up face up (0.3). Joints drive to that frame's pose at `struggle` strength (arm 0.9, leg 0.7, spine 0.55, head 0.5), arms and legs at `pushGain` (4) times what holds them up; the legs come with the body, their pose eased from where they lay by how far up it has got. The effort builds over `pushSeconds` (0.7 s, or `pushUnhurt` 0.35 s for a body that feels nothing). Under the hips and between the shoulders the lift carries the rest (`MuscleState.lift`): an explicit vertical impulse each sub-step, never a joint torque, toward where the frame has them, rising with the effort, full `assistBand` (0.06 m) under them and nothing within `assistSlack` (0.03 m), and never more than `assistMax` (0.55) of the body's weight times the effort (all of it from half way) and the weaker of arms and legs as a share of their push. On top of it arms, legs and head carry their own weight by their drive, as on the floor (What has to stay true, a working muscle carries its own weight): at `struggle` strength another 0.36 of the body's weight, so at full effort about 0.9 of it is carried by help that is not the floor, against 0.19 to 0.26 lying. Up is hips and shoulders within `upReach` (0.08 m) of the frame and the chest within `upTilt` (0.5 rad) of its lean for `upHold` (0.15 s); it gathers there `upGather` (0.2 s) and is handed back at that point of the clip, which plays the rest. Not there in `upPatience` (2 s), it gathers for the clip's first frame as before. Short of a limb, or with one broken at the shoulder, elbow, hip or knee, it gathers for the clip as before: on one shin a body face down never got its hips past 0.21 m. Killed on its way up, the lift and the push stop on that frame (`Reflex.die`) and what it held fades over `dieSeconds` as a gather's would, so it drops under its own weight. Thrown by a blast while it pushes, the lift goes on the same sub-step and the legs get back their weight and their gain of 1 (`Reflex.thrown`), which the fall would otherwise leave at the push's.
- **Hurt, it gives out.** An attempt fails with chance `giveOutChance(hurt)`, `giveOut` (0.45) times `hurt - 1/3`: never for a body under a third hurt, a Husk included, 0.26 at 0.9. The owner's question 3; at 0.45 about a quarter to a third of the Troopers knocked down on the range give out at least once (31% of 96, Measured). It gives out `giveAt` (0.7 to 0.9) of the way up, or `giveLate` (0.5 s) after its effort is all there: the arms drop to `slumpArm` (0.15) with the elbows giving and the lift goes over `slumpSeconds` (0.25 s), so it drops under its own weight, lies `retryWait` (0.5 to 1.2 s) and tries again. After `maxTries` (3) attempts one has to succeed, so none gives out more than twice. Knocked back down by a hit, all of that at once.
- **Losing its balance** (`stumble`, `damage.ts` `fallFrom`: a fall, a trip or the wounds' `drop`, at full detail, in view and within 20 m). The body goes onto its muscles on the hit's frame and follows the stagger its animator was just given, on a `CollapseDrive` with `alive` set: the hold under the hips carries the trunk's weight and fades over `standFade.support` (0 to 0.7 of `seconds`), the legs over 0.35 to 1, spine 0.5 to 1, arms and head 0.7 to 1. The Reflex waits. Each frame `MuscleState.readBalance` reads where its weight is heading (the capture point, from the centre of mass and its speed over the drift the legs still carry) against the feet, and it loses its feet past `balanceLost` (1.6 steps of `stepReach` 0.55 m), a chest `tiltLost` (0.8 rad) off the one the stumble asks for, `hipGapLost` (0.3 m) off the animation's hips, under `sunkLost` (0.5) of its standing height, or at `seconds` (the fall's 0.16 to 0.42 s lead plus 0.35). Then the same chain falls under the Reflex (`offFeet`), every target eased from the stumble's over `offBlend` (0.2 s). A death on the way, a blast or a lost limb ends the stumble the same way (`loseFooting`). Past `maxStumbles` (4, inside `maxKnockdowns`) or on fewer than two shins it is refused and the caller uses the timer. `collapsing()` counts only deaths.
- **Catching its balance** (`stumble.budget`, `stand.ts`, `damage.ts` `standFrom`: a stagger of strength 0.35 or more, where a fall would be seen). The same drive with a `Stand` on it, and nothing fades on a clock. The body is held by the hold under the hips and by pins (`MuscleState.pinBody`): each ankle and the middle of the chest are pulled to where the animation has them, at the speed it moves them, so the feet take the animator's catch steps and the trunk stays over them. All of it is as strong as `Stand.support`, which eases at 8/s toward the lesser of its budget and its balance (1 at `balanceFrom` 0.6 steps of capture point error, 0 at `giveUp` 1.6); the hips' height is held in full throughout (`lift`). The budget starts at `standBudget(strength)` (0.9 to 0.55), and a catch step costs `perStep` (0.06), a hit `hitCost` (0.5) times its share of health, and a hit that changes the body's speed by 0.3 to 1.0 m/s that share of what is left, 0 to all of it. Such a hit also unpins hips, chest and feet sideways for `pinRegain` (0.35 s), and every hit leaves arms, spine and head loose in proportion (`startDrive` 0.25 at the hardest, back to `holdDrive` 0.85 over 0.2 s). It lands on the body in full with no lift, and about half its speed goes into the drift, so the feet go after it. It goes over, as above, past `giveUp`, with the line from its hips to its chest `abortTilt` (0.8 rad) off the animation's, its hips `knockOut` (0.3 m) from the animation's, sunk, with under `spent` (0.1) of its hold or more than `maxSteps` (5) catch steps taken, moving when `maxSeconds` (2.5) are up, or with no level ground under where the animation is walking it. At rest (under 0.45 m/s, chest turning under 0.6 rad/s, weight over its feet, hips within 0.1 m) for 0.2 s, at least 0.35 s in, it has caught itself: `handStanding` puts the root where the ghost is, leaves the bones as they are, and the animator blends out of that pose over 0.25 s (`blendFrom`), mid-stride. `handedBack(char)` then says `'stand'`, and the enemy has nothing to get up from. Refused past `maxStanding` (6, inside `maxKnockdowns`, apart from `maxStumbles`), on fewer than two shins, or with the ground under either foot more than 0.15 m off the root's: the animated stagger stands. `downed(char).standing` is true while a body is on its feet on either drive, and its animator is not to be flinched: the root is gore's.
- **Wounds set strength** (stage 8, `LimbStrength { legL, legR, armL, armR, trunk, neck }`, `?strength=0` for comparison). Each joint has a `strength`, 0..1, which multiplies its drive wherever one is written, so its stiffness, the weight it carries and the lift under a body fighting up go with it; a change eases in at `strengthRate` (5/s). `damage.ts` `strengthOf` works it out: in the Crucible from the limb pools, whole until 0.45 of a pool is gone and nothing when all of it is (the weaker of thigh and shin, upper arm and forearm), a broken limb 0.15; in the campaign from the wounds (`Injuries.strength`): a leg `1 - 0.8 × smoothstep(0, 0.75, wear)`, paralysed 0, an arm wound 0.2, a hand wound 0.6, a gut wound the trunk 0.6, ringing or concussed the neck 0.4. It goes with every `knockdown` and `collapse`, and `WoundSystem.syncBody` sends it each frame for a man gore has. What it does: a dying body's weaker leg gives first; catching its balance, the budget is `standBudget × strengthBudget` (half of it rests on the weaker leg, 0.7 of it for a dazed head, 1.3 times it for the undead), the weak knee is held giving in the animation it follows (`buckleLeg`: hips down and rolled toward it, foot planted), and every stagger is turned toward the weak side (a sideways push of 0.8 times what the wounds took off the weaker leg on the unit direction, up to 39°); a get-up gives out `0.4 × (1 - weaker leg)` more often unless it feels nothing; lying, a paralysed leg is driven at nothing and lies dead, a leg or belly wound gets both hands (an arm weaker than `reachFrom` 0.5 hangs, the other hand goes) at `clutchArm` 0.85, the shot leg is drawn up and held still while the other kicks, and a gut wound curls it (`gutCurl` 0.45, knees drawn up, spine at least `gutSpine` 0.3). On fire (`roll`), once down it rolls over and back every `rollEvery` (0.6 s), pushed for `rollPush` (0.3 s) at `rollSpin` (7 rad/s) about its trunk: momentum about the line it lies on, like `tip`, a capped cheat; it does not get up until it is done. Leg drive on a body catching its balance is not scaled: a weak drive did not follow the buckle (the knee bent 0.21 rad more than the right at 0.2 strength, against 0.50 whole).
- **Knocked down on its way up** (`damage.ts`, a rising body felled by a hit to anywhere but the head), it goes over with no `topple`, from the clip's pose under its own weight, at the speed the clip had it moving. A head hit on a rising body goes over as any head hit does: tipped along the round, and knocked cold with legs and spine locked.

- Past `GoreTuning.maxKnockdowns` (12, so that a grenade in a crowd of 12 throws all it leaves alive), on a rig whose animator has no `getUp`, or with muscles off, it returns false. `DamageModel` staggers instead.
- A knockdown is never frozen by the ragdoll budget, never sunk by the corpse budget, and `raycastCorpses` skips it, because it is still an enemy and enemies have their own ray test.
- `gore.clear()` does not release the living. They come back standing where they lay.

`reflex.ts` is what the body does in there, from joint roles, so a missing limb is a limb nobody moves. It writes poses into the muscle layer and touches no rigid body, so it cannot throw anything.

| Phase | Arms | Legs and spine |
|---|---|---|
| Fall | Hands to the face if thrown, until it comes down. Wide and wheeling, then out and down toward the floor as it comes up, five times as strong as they need to hold themselves, and once a hand is down the elbow gives. Slack if knocked cold | Tucked and pedalling. Chin up going forward, tucked going back. Knocked cold, the neck slack |
| Lying | One hand to the wound, the other curls on the belly; both to a leg or belly wound | Knees draw up and stir, slowly; a shot leg drawn up and still, a paralysed one dead, a gut wound curled with both knees up |
| Struggle | The frame it pushes for: hands planted face down, one behind face up, a gun hand hugging the gun. Giving out, they go weak and the elbows give | The same frame, legs eased into it as the body comes up |
| Gather | The frame it is handed back at: where the struggle got it, or the clip's first | The same |

The handover: `Reflex` asks the animator to pose the frame of the clip it will hand back at (`poseGetUpAt`, or `poseGetUpStart` for the first), reads joint targets out of it and where it has the hips and shoulders, puts the bones back, and reaches them physically: by pushing up, or in 0.55 s of gathering for the first frame. Then `handBack` works out yaw from how the body lies (handed back part way up, from the turn that puts that frame's hips where the real ones are, since a body sat up has its chest over its hips), puts the root so that the clip's hips land on the real hips, re-expresses the hips in the new frame, and the animator blends from that pose into the clip, 0.42 s into its first frame or 0.25 s part way. Worst bone speed over the handover is under 0.14 m in a frame in the tests, and usually 0.02 to 0.07.

### Taking rounds

A body that is falling or dying answers every round, and nothing restarts.

- `MuscleState.jolt` is all torque across joints with its reaction on the parent, so it can jerk limbs against each other and cannot move the body as a whole. The struck limb turns away from the shot, joints up the chain follow with 40% kicking back the other way, and two random joints flinch. All one way, a stream of rounds just folds a body in half.
- Sized from each joint's own inertia and a target spin, so it cannot overshoot. Twelve pulses run at once, oldest out.
- A target spin is blind to mass: the same round turned a Juggernaut's long arm as fast as a Trooper's. So a jolt is times
  `min(1.3, (85 / mass) ** MuscleTuning.joltMassExp)` (0.75): 1 for anything man-sized, 0.64 on a Brute (154 kg), 0.30 on a
  Juggernaut (433 kg). `joltOf` in `index.ts` takes the body's mass at every call, and a man's for the animation flinch under
  a collapse, which the animator sizes by build itself (`HumanoidAnimator.flinch`). A round's push on a lying Juggernaut moves
  its hands about a fifth as far as before, a Brute's half, a Trooper's and a Husk's the same. How long a round keeps a
  knocked-down body down (`Reflex.struck`) is not scaled.
- One impulse changes one body's speed by at most `RagTuning.maxImpulseSpeed`, 6 m/s (9 before): a 20 N·s round put 8.7 m/s
  on a 2.3 kg forearm and flipped it. The rest of a hard hit still moves the body through `Rag.shove`.
- On its feet, three quarters of a round goes into `CollapseDrive.drift`, so the feet carry it, and a body under fire is walked back. All of it on the chest bent the body 80 degrees backward over its held hips.
- The animation under a collapse flinches too, and the muscles carry that as well.
- Once it has let go a jolt is 35%, and 15% once tone has gone. At full strength an SMG walked a body 5 m along the floor in 3 s.
- A waist takes `corpseTrunkHealth` (420), not `corpseLimbHealth` (60). An SMG cut every body in two with its third round, because the chest counts toward the waist. It is also why a point blank shotgun's throw went up: see `docs/notes/lab.md`.
- **Since the gore update (2026-11-19) the living flinch is a different shape and size: `docs/notes/enemies.md`, "How a hit
  shows". What follows is the flinch before it, which `?flinch=0` puts back.** The living are the animator's, not gore's: a hit that does not kill flinches it on springs (`HumanoidAnimator.flinch`), at a
  size `damage.ts` works out from the share of health it took, `flinchSize`: 0.2 + 2.2 × share, at most 1.4 (0.35 + 3 × share
  and 1.6 before). The animator already sizes it by build, so mass is not counted twice. The springs under the spine, chest,
  head and pelvis (`FlinchSprings`) are damped to about 0.8 of critical (the head 0.6), against about half before: a round
  lands, leans and comes back without rocking past where it started. An SMG round tips a Trooper's chest 0.16 rad (0.26),
  a Husk's 0.24 (0.32), a Brute's 0.05 (0.08); a Judge round on a Trooper 0.23. The chest's spring also carries an enemy's
  own recoil (`play('shoot')`), which now settles the same way. A drone's and a skitter's flinch keep the old size: their
  animators size nothing by build, and their tilt springs were not retuned, so the smaller one was only a smaller reaction.

### The struck part on physics (not a ragdoll of gore's)

Since the gore update's R3 a living body's struck arm, head or upper body is simulated for 0.3 to 0.8 s after a hit, inside
its animator (`characters/animation/sway.ts`; `docs/notes/enemies.md`, "The struck part goes physical"). It makes no rigid
bodies and is not in any budget here. What gore does about it: `startRag` reads the bones as they stand and their speed
through `measureAnimVelocity`, which steps the animator and so the part, then calls `anim.easeSway(0.2)`; under a
`CollapseDrive` the animator goes on running, so what is left of the swing fades out of the joint targets.

### Adaptive balance and fall reactions (2026-12-19)

The default keeps the animator and the nearby physical bodies. Leave `balancer=1` off to play this version.
For a led humanoid on the host, `Stance` takes the horizontal change in speed from a hit, crowd collision or blast.
The owner adds only the travel its existing push and stagger have yet to supply, before the usual ground and wall checks.
That position becomes the new home for the feet. The body never gets a second impulse from this correction.

After each physics step, `MuscleState.readBalance` measures the capture point, loaded sole and supporting palm.
An injured leg has less capacity when it carries weight. The hips sink and the pose springs yield until support returns.
A standing catch can switch feet before lift, redirect once during the swing, then take a second step once the first foot
has purchase. A moving stagger uses the existing stride planner. The host still owns a guest's position and falls.

A hand covering a wound can temporarily brace a stumble. Friction, contact pressure and arm strength determine how
long the hand holds, whether it slides and whether it can replant along a rail or desk. During a fall, `FallIntent`
predicts chest and head contact up to 375 ms ahead. Each available arm can cover, reach or protect a wound. A real
impulse from the floor or another body makes the elbow yield. The spawn ID seeds response time, skill, sensitivity,
defensive reaction and preferred side once per character, including when a pooled root is reused.

Run the standing diagnostic with `LOG=1 npx vitest run src/gore/alwayson.test.ts -t "adaptive stance" --silent=false`.
It uses a stationary Trooper, a flat floor, a fixed health cost and the normal horizontal shove without a stagger.
The measurements are metres along the shot axis, except for hip dip, which is vertical. The no-shove case isolates
the stance contribution. The cover, crowd and fall tests exercise separate cases.

### On its feet: the animation under the body again (2026-12-02)

A body gore has on its feet (catching its balance, losing it, or dying on its feet) follows its animation again: the
animator plays the stagger or the death stumble against an invisible root, every joint is driven to that pose and the
ankles and chest are pinned to where the animation has them (`MuscleState.sampleCollapse`, `holdHips`, `pinBody`), as from
14 to 19 November. The closed-loop balancer (`balancer.ts`, on by default from 22 November) is kept whole behind
`?balancer=1` (`DevFlags.balancer`). Why, measured (the ragdoll audit, gore overhaul lane C, and lane R's rerun on this
build with the audit's headless probe, 12 Troopers each, four headings):

| | Balancer (`?balancer=1`) | Animation-following (default) |
|---|---|---|
| Hard stagger it may catch, strength 0.4 / 0.6 / 0.85 | caught 12 / 6 / 0 of 12 | 12 / 12 / 12, also with a heavy round's flinch handed over and the round's push |
| Same, with the flinch on the animator first (the 19 Nov order) | | 3 / 3 / 2 of 12 |
| Shot dead on its feet, 1.1 s / 1.7 s death: hips on the floor at frame | 47 to 47 / 66 to 66 (every one the same) | 44 to 57 / 66 to 134 |
| Hips travel before landing | 0.07 / 0.11 m | 0.21 / 0.38 m |
| Fastest the chest turns from the round | 2.3 rad/s | 8.7 / 11.1 rad/s |
| Plain knockdown (topple): chest on the floor | frame 25 / 24 | frame 25 / 24 (unchanged) |

On the Test Range (`tools/scripts/react-seq.mjs`, real Trooper, rendered on the card): the scripted hard chest shot
(`stagger`) takes five catch steps and is handed back standing at frame 94 to 103, 6 of 6 times (balancer: flat on its back
by frame 22); shot along its patrol (`stagwalk`) it reels at over 5 m/s, so it staggers on its animation, drops to a knee and
walks on (balancer: on its face by frame 15); shot dead (`shotdead`, new case) it reels back off the round and folds by frame
51 (balancer: stands upright and sinks).

What changed, besides the default:

- **The flinch snap.** `measureAnimVelocity` reads the animation's speed on the frame gore takes a body. The gore update's
  bigger flinch (19 Nov) was put on the animator on that same frame, before the stagger, so its first step was read as body
  speed: a heavy round's flinch added about 4 m/s to some part of the body at the start and threw most hard staggers off their
  feet. Now `damage.ts` puts the stagger on the animator, gore takes the body in it, and the flinch and the hand to the wound
  (or arms up) go with the knockdown (`KnockdownOptions.react`); gore gives them to the animation the body follows once it has
  it (`CollapseDrive.react`, the root put where the animation stands for the call). The flinch is kicks to springs, so it
  arrives through the joint drives over the next frames and adds nothing to the start speed (`stand.test.ts`, "a hit taken on
  its feet"; `src/enemies/stagger.test.ts` holds the order). Refused by gore, or anywhere it is not taken, the whole reaction
  is the animation's as before (`DamageModel.reactOnAnimation`), the struck part's sway included; on a body gore takes there
  is no sway, the real body is it.
- **At most a rifle round's flinch** goes to a body taken on its feet (`StandTuning.flinchMost`, 1.05, `FLINCH_FLOOR.mid`): a
  heavier round's is in its stagger already, and 1.5 to 1.7 on top of the hardest stagger lost 2 or 3 of 12.
- **No hit-step while reeling** (`HumanoidAnimator.takeHit`): a hard trunk round makes a standing body step back, but a flinch
  that now lands after the stagger was given added that step to its catch steps, a sixth, past `StandTuning.maxSteps`.
- **Out of steps but already over its feet** (`MuscleState`, the catching check): on the range the hardest stagger stood
  balanced for 15 frames, chest still turning with its arms, and went over from a standstill when the animation's settling
  foot came down as a sixth step (2 to 4 runs in 6). Past `maxSteps`, a body that is slow (`stableSpeed`), over its feet
  (`stableBalance`) and where its animation is (`stableGap`) has caught itself; only one still going is `spent`.
- **Speed cap 5 m/s again** for taking a body to catch itself (`STAND_MAX_SPEED`, 11 under the balancer): shot along its walk
  a Trooper reels at 6.5 and on its muscles lost its feet without a step every time.
- **Heavy "felled" hits** go straight to the knockdown again (topple), as before 22 November; the physical stumble first
  is the balancer's (`?balancer=1`), since without it there is no stagger animation for the body to follow.

Cost, in Chrome on the card at 1440x900 dpr 2 (`tools/out/gore2/R/frametime.mjs`, a lane script, not kept): 8 or 16 Troopers
on the Test Range, each given a hard chest shot every 2 s, two runs each on a busy machine (load 9 to 17), so rough. Every
run held 60 frames a second (median 16.7 ms between frames, slowest 5% at most 21 ms). The game's CPU time a frame: 8
Troopers 4.7 to 5.1 ms (balancer 4.3 to 4.9, no hits 2.2 to 5.3); 16 Troopers, about 6 of them on their feet on their
muscles at any moment, 4.3 to 6.2 ms (balancer 7.3 to 8.0, where most of them are lying as ragdolls instead).

Kept from the balancer's time: the round's push on the body as it is taken (`KnockdownOptions.impulses`: 36 of 36 caught with
it), the raised budgets (`GoreTuning.maxStanding` 10 and the rest) and `STUMBLE_RANGE` 35 m. The animation-following body
still refuses uneven ground (`StandTuning.uneven`), where the balancer stepped onto a 0.3 m step; feeding it the balancer's
foot raycasts is the audit's stage 5.

### Still fighting on its muscles (gore overhaul 2, stage 4a, 2026-12-02)

Until now "on its muscles" meant "out of the fight": the AI waited while gore had the body (`EnemyManager.updateEnemy`
returned on `downed`), and a body catching its balance was handed back or fell within 2.5 s. Now a hard stagger where the
player can see it puts the body on its muscles **led**: the enemy goes on thinking, moving, aiming and shooting, and gore's
body follows the animation, which stands where the AI has the enemy. **Switch: `?physai=0`** (`DevFlags.physAi`) is the game
of before. Use the same value on every screen in co-op.

**Who does what.**

- `damage.ts` asks for it: `standFrom` passes `stumble: { seconds, budget, led: true }` (`KnockdownOptions`). When gore
  says the body is led (`DownedBody.led`), the enemy gets `physical = true` and is **not** `downed`: its stagger, its reel,
  its shove and its place stay the AI's, exactly as on a stagger the animation plays.
- `EnemyManager` runs the enemy as any other. `place` does not write the root: it calls `gore.steer(char, position, yaw,
  reeling)`. `animate` still tells the animator how it moves and aims (`setLocomotion`) but does not run it: gore does
  (`MuscleState.sampleCollapse`), against the place it was told. `syncPhysical` reads `DownedBody.strength` into
  `Enemy.bodyStrength` each frame.
- Gore (`CollapseDrive.steer`, `Stand.led`): the ghost root is the AI's place, the drive's drift is how fast that is going
  (eased at 10/s, so a reel that starts in a frame is not read as momentum to catch), and everything else is the
  catching-balance drive above: joint targets from the animator, the hold under the hips, pins on the ankles and chest.

**The strength** is `Stand.support`, 0..1, as before: it eases at 8/s toward the lesser of its budget and its balance. What
is new for a led body: nothing runs on a clock. While the stagger plays (`reeling`, the AI's `stagger > 0`) catch steps cost
0.06 each and nothing comes back, as before. After it, walking costs nothing and the budget comes back at
`StandTuning.regain` (0.6 a second) once `regainAfter` (0.35 s) has gone by with no hit. Its arms, spine and head hang as
slack as it is weak (`ledSlack`: 0.55 of their hold with no strength left).

**The gates** (`mayAim`, `moveShare` in `stand.ts`; `StandTuning.aimFrom`, `moveFrom`, `moveFull`):

| Strength | What the AI may do |
|---|---|
| under 0.5 | No aimed fire: it starts no attack, and one under way (wind-up or burst) stops on that frame |
| 0.5 to 1 | It fires, as wide as it is loose: `Enemy.shaken` is at least `(1 - strength) / 0.5 × 0.8`, so at 0.5 it fires about as wide as on a round just taken, and true again at 1 |
| under 0.3 | It does not move on purpose (the reel and a shove still carry it) |
| 0.3 to 0.6 | It walks at a growing share of its speed; from 0.6 at all of it |

**Who is the truth: the 0.3 m rule.** The AI's place is the truth while the hips are within `StandTuning.knockOut` (0.3 m)
of where the animation has them. Past that the budget drains, at `gapDrain` (3 a second) once they are `gapFull` (0.45 m)
away, and 0.6 m away (`gapLost`) the body is let go at once. When the strength is under `spent` (0.1), or the body has
really lost it (its weight past its feet, leaning 0.8 rad off its animation, its legs gone), it falls where it is, on the
same ragdoll, and from that frame the body is the truth: gore says `led: false`, `syncPhysical` calls `DamageModel.offFeet`
and the enemy is `downed` like any knockdown, placed from the body until it gets up. Nothing is teleported either way: the
animation's root never leaves the AI's place while it is led, and a fallen body is never pulled back.

**Hits on a led body** go through the reaction rule again (`DamageModel.respond`; before, every hit on a body gore had was
`hitWhileDown`):

- A flinch: `hitLed` lands the round on the body, takes the share of health it cost off the budget (`Stand.hit`), and gives
  the flinch and the hand to the wound to the animation the body follows (`CollapseDrive.react`). No struck part on
  springs: the real body is it.
- A further stagger: the AI reels again where it stands (`stagger`, the animator's `stumble` called with the root put where
  the animation stands: `gore.present` / `unpresent`), and a hard one leaves it no more than a fresh body would have
  (`Gore.strikeLed` lowers the budget to `standBudget × strengthBudget`).
- A fall it will not catch: the stand becomes a stumble that can only end on the floor (`MuscleState.failStand`), and the
  enemy is `downed` from that frame.
- Felled or thrown (a heavy hit, a kick, a body check, a head hit that knocks it cold): the same ragdoll falls as a fresh
  knockdown would (`Gore.strikeLed`: a new `Reflex`, the trunk locked and tipped, the limbs thrown, a kick's launch as a
  shove on the whole body). A blast that reaches it throws it, as it does any stumbling body.
- Killed: it dies on its feet from the motion it was in (`dieStanding`), as a body catching its balance did.

**Handed back** when it is calm: strength at 0.97 or over, 0.35 s since the last hit, hips within 0.1 m of the animation's,
the line from hips to chest within 0.2 rad of it and the body moving within 0.6 m/s of it, for 0.2 s. `handStanding` puts
the root at the ghost (the AI's place) and `HumanoidAnimator.resume` takes over: nothing in the animator is reset (it never
stopped), and what the body was off by fades as a critically damped spring let go at the speed it was changing
(0.3 s, `StandTuning.ledBlend`). Blended out of a still pose, as `blendFrom` does, a foot in mid-swing stopped dead: 0.07 to
0.1 m in the frame at 3 m/s. `EnemyManager` adds no stagger: the AI was already acting.

**Given back at once** (`gore.giveBack`, from `syncPhysical`) when the AI does something a body on its muscles cannot
follow: in the air (a leap, a pad), frozen, pinned, arriving, getting up, on fewer than two legs, crawling, or no longer near
and in view (level of detail 2 or more on this screen). And by gore itself onto stairs or a ledge: where the floor under
the animation is more than 0.15 m off the AI's floor a body with half its strength or more is handed back there, and a
weaker one trips, as before. Feet on the real floor are stage 4b's.

**Speed.** A body its AI leads is taken at up to 9 m/s (`STAND_MAX_SPEED_LED`; 5 before, when its animation drifted off at
the reel alone and a Trooper shot along its walk lost its feet without a step).

**Measured** (`src/gore/led.test.ts`, real Rapier and the real animator; `src/enemies/physical.test.ts`, the real manager,
damage model, movement and attacks with gore counted):

| | |
|---|---|
| Held on its muscles for 8 s at 0 / 1.5 / 3 / 4.5 m/s: hips off the animation's at most | 0.03 / 0.05 / 0.07 / 0.09 m, strength never under 0.95, distance covered within 0.04 m |
| Turning a quarter turn a second at 2.5 m/s for 6 s | hips within 0.07 m |
| A hard stagger (strength 0.6) at a 2.5 m/s walk, six headings | caught 6 of 6; least strength 0.48 to 0.54; may aim again 0.8 to 0.95 s after the hit; handed back at 2.0 to 2.4 s |
| The hardest stagger (0.85, reel 3.3 m/s) at 4.5 and 5.5 m/s, six headings each | caught 11 of 12 |
| A light round every 0.5 s for 6 s | on its muscles and on its feet throughout (no clock); handed back 0.5 s after the last |
| An SMG round every 0.1 s (a tenth of its health each) | strength gone and off its feet at 1.05 s, same ragdoll |
| Its AI walks on through a gap the body cannot pass | hips past 0.3 m at frame 32, strength 1.00 falling to 0.82 over 11 frames, let go at 0.62 m; the body lies where it was, not where the AI went |
| Handed back standing / at 1.5 / 3 / 4.5 m/s: most a bone's movement changes on the frame | 0.004 / 0.024 / 0.030 / 0.098 m, against 0.117 / 0.076 / 0.096 m when a foot comes down in its plain walk; root exactly at the AI's place |

On the Test Range (`tools/scripts/led-seq.mjs`, a Trooper strafing at 4.4 m/s and shooting, one hard chest shot, frozen
clock, two runs, one before and one after the branch's newer blood and armour commits): on its muscles for 146 to 152 frames (2.4 to 2.5 s) and never down; reeling for
1 s, moving again at 1.3 s, a new attack at 1.4 to 1.55 s and three rounds fired from 1.9 to 2.3 s while still on its
muscles; hips never more than 0.12 to 0.19 m from the AI's place; least strength 0.35 to 0.39. With `?physai=0` the same shot leaves it rooted for 2.1 s and it fires at 2.3 to 2.5 s. A second
hard shot 0.5 s after the first fells it on the same body (`LED=again`).

**Cost** (`tools/scripts/led-cost.mjs`: Troopers with their AI on, each kept on its muscles and loosened to strength 0.7,
600 frames at 1440x900 dpr 2 on the RTX 4090 machine with other jobs running, load 11 to 22, timers of 0.1 ms: rough).
Median a frame:

| | Physics step | Gore's update | Enemies' update | Net |
|---|---|---|---|---|
| 8 on animation | 0.2 ms | 0.0 | 0.4 | |
| 8 on their muscles (7 at any moment) | 1.0 | 0.5 | 0.1 (the animator now runs in gore) | **+1.0 ms** |
| 16 on animation | 0.1 | 0.0 | 0.6 | |
| 16 on their muscles (14.5) | 1.7 | 0.9 | 0.2 | **+2.1 ms** |
| 8 / 16 on their muscles at Chrome's 2x CPU throttle (about the M1 laptop) | 1.5 / 2.6 | 0.6 / 0.9 | 0.1 / 0.2 | **about +1.5 / +3 ms** |

That is the audit's 0.13 ms a body again. In 4a it is paid only while bodies are loosened (2 to 3 s after a hard hit, at most
`GoreTuning.maxStanding`, 10, at once), not always.

**Co-op.** Nothing new crosses the wire. Every screen has its own body, and a guest's copy follows the guest's own copy of
the animation, which stands where the host's positions put it (`EnemyManager.placeReplica` steers it; `replicas.ts` leaves
a led copy to the normal path). A guest's copy is `told` (`Stand.told`): its strength never goes under 0.4 by itself and it
never loses its footing to its own physics, so only the host's word takes it off its feet: the host's `down` move for a hit
that fells a led body or sends it into a fall (moves.ts now sends it when a body stops being led inside a `knockdown` call,
and a guest's led copy takes it and the host's `stumble`), and for a body that lost its feet by itself the host's `DOWNED`
flag, at which `replicas.ts` calls `gore.dropStanding`. The host no longer flags a led body as down, so a guest no longer
sees a standing enemy lying in the `downed` posture when its own copy caught itself first.
Proofs (`tools/scripts/coop-all.mjs`, loopback, 2 December): the new `led` (`coop-led.mjs`: on its muscles and not downed
on both screens, the copy within 0.6 m of the host's enemy and on its feet throughout, both handed back standing within
0.35 m of each other, a second hard hit that fells the host's takes the copy down and both get up, and a host's body that
loses its feet by itself takes the copy down) 17 of 17 checks; `gore-shots` 267, `gore-limbs` 4, `motion-moves` 19,
`motion-moves/outpost` 3, `fixhits-predict` 11 and `fixhits-pins/prediction-on` 9, all passed. Not run: real WebRTC, a
bad network, four players.

**Hooks for stage 4b** (all exist and are tested):

- Take a body with no hit: `gore.knockdown(char, { velocity, stumble: { seconds: 1, budget: 1, led: true, keep: true }, hurt,
  lie, rise })`, then set `enemy.physical = true` (and `riseSeconds`, `dazeSeconds`, which a later fall reads).
  `keep` stops the calm hand-back; `gore.keepStanding(char, false)` lets it go, `gore.giveBack(char)` hands it back now.
  `tools/scripts/led-cost.mjs` does exactly this.
- The one dial is `Stand.budget` (what hits, wounds, fire and blasts should lower) and `Stand.support` (what the body is
  held at); `DownedBody.strength` and `Enemy.bodyStrength` read it. A resting strength under 1 (dazed, drunk) is a cap on
  `regain` in `Stand.advance`.
- Feet on the real floor: `MuscleState.readPins` is where each ankle's target is read from the animation; a raycast there
  (the balancer's, `balancer.ts`) replaces the `levelUnder` check in `Gore.update` that hands a led body back on stairs.
- Budgets: `GoreTuning.maxStanding` (10) and `maxKnockdowns` (12) cap how many are on their muscles.
- Known for 4b: led bodies collide with each other and with corpses like any ragdoll. Sixteen Troopers crowding one spot on
  their muscles tripped over each other now and then (about 1 of 16 down at any moment in the cost run), which stage 4a
  hardly meets but always-on will.

Sheets: `LED=run|walk|stand|down|again|fire node tools/sheet.mjs --port <yours> --url "/?map=range" --script
tools/scripts/led-seq.mjs --frames 36 --every 96 --cols 6 --dpr 2 --w 1440 --h 900 --crop 560,270,320,340 --out <file>`;
the same script with `LED_TRACE=300` under `tools/shot.mjs` prints the numbers.

### Always on its muscles, the nearest few (gore overhaul 2, stage 4b, 2026-12-02)

The nearest enemies in view within 15 m are always on their physical body, led by their AI exactly as a body on its muscles
after a hard stagger is (stage 4a, above). The animation runs under the body as its target and the body follows it at one
strength, 0 to 1. At full strength it holds its animation closely (since the wobble fix, below: before it, a fresh body
trailed and shook well off it), so a body is taken onto its muscles, and given back, only there, and the change cannot be
seen. Everything further, out of view or past the count is animation as before. **Switch:
`?alwayson=0`** (`DevFlags.alwaysOn`) is stage 4a: only a hard stagger puts a body on its muscles, and stairs hand it back.
Use the same value on every screen in co-op.

**Which bodies** (`src/enemies/alwaysOn.ts`, `AlwaysOn`, run by `EnemyManager.update` before any enemy is run, so the
frame's own update already steers the ones it took):

- Taken: in view, at the nearest level of detail, within `AlwaysOnTuning.range` (15 m). Kept: within `keepRange` (18 m) and
  out of view for no longer than `outOfView` (1 s). The nearest `count` of those, one already kept counted `margin` (1.5 m)
  nearer than it is, so two at about the same distance do not swap (`pickNearest`, pure).
- Never: a boss, a machine, a scripted or carried man, one pinned (on a vehicle, a wall), in the air, frozen, arriving,
  getting up, on fewer than two legs or crawling. Not taken mid-stagger, except a daze after getting up.
- Taken with no hit (`gore.knockdown` with `stumble: { budget: 1, led: true, keep: true }`; `Stand.steady`: nothing
  loosened, nothing reeling, so it is held at full strength from the first frame). A body already on its muscles after a
  hard stagger is simply kept (`keepStanding`). A kept body takes none of gore's stagger places (`maxStanding`,
  `maxKnockdowns`) or its ragdoll budget (`maxRagdolls`): the count is its own.
- Let go when it leaves the few: at strength 0.97 or more it is handed back on that frame (`giveBack`, the 4a hand-back
  that keeps its speed); weaker, it is no longer kept and is handed back once it is calm, as in 4a.
- **The setting:** "Physical bodies" in Settings, Video: Off / 4 / 6 / 8 / 12 / 16, **default 8** (`PHYSICAL_BODY_COUNTS`,
  `Settings.bodies`). If enabled, the automatic step-down cuts it to 0.75 and then 0.5 of that on a machine missing 60
  (`AlwaysOnTuning.ease`, by `GoreLoad.ease`). The cheat panel (Test Range) has a row of the same counts, BODIES section.

**Impact and recovery.** Physics applies the impulse to the visible body. With `StandTuning.animFlinch` at zero,
`CollapseDrive.react` asks the animator for a slower protective stance through `braceImpact`. A struck knee bends,
an abdominal hit folds the torso and a shoulder draws in. The hand reaches for a wound using the contact point in
the visible bone's local coordinates. A follow-up can arrive before the first physics step. The regression tests in
`alwayson.test.ts` advance the animator, the physics preparation step, Rapier and the ragdoll update in game order.

The get-up clip and pose blend advance while the body is offscreen. On return, only visible frames skipped
for distance still count toward recovery. A hit that samples the pose before the next draw sees the same progress.
Another knockdown cancels the old rise timer as soon as physics takes over.

**One dial.** Everything only lowers the strength (`Stand.budget`, which `Stand.support` follows) and time raises it:

| What | What it does to the strength |
|---|---|
| A round | `Stand.hit` charges the health cost once per hit, even if several bones share the impulse. `MuscleState.slacken` lowers the struck joint's drive by 0.35 plus 0.6 per m/s of speed change, capped at 0.8. The parent takes half. Drive returns over 0.45 s. Leg joints stay driven so the feet stay planted. |
| A hard stagger, a fall, a knockdown | As in 4a (`strikeLed`) |
| Wounds | Per limb, as before (`LimbStrength`, `MuscleState.strengthen`; a weak leg buckles in the animation it follows) |
| On fire | Rests at 0.62 (`Stand.rest`, `AlwaysOnTuning.burnRest`) and shakes (`Stand.shake`: a pulse across a random joint of the arms, spine or head 14 times a second at full shake, up to 7 rad/s; torque across a joint, so it cannot push the body over); white phosphorus shakes harder. 0.62 is over the aim and move gates, so a burning man still runs and, if he is not afraid of fire, shoots |
| Dazed (after getting up) | Rests at down to 0.5 at a full daze (`AlwaysOnTuning.dazeRest`, from `HumanoidAnimator.dazed`) |
| A blast's edge | Costs 1.5 of the strength per share of a full throw (`MuscleTuning.blastFull`), unpins it as a 2 m/s hit per share, and pushes it with 0.35 of the throw; only one that leaves nothing takes it off its feet (`Gore.throwFromBlast`, `StandTuning.blastCost`). Before, any blast reaching a body on its muscles threw it |
| Time | Back at 0.6 a second after 0.35 s with no hit, up to its resting strength; over it, it sinks to it at 1.2 a second (`StandTuning.restSink`) |
| Death | Strength to 0: it dies on its feet from the motion it was in, as in 4a |

The separate fake physics of a hit (the struck part on springs, `sway.ts`, and the flinch springs) are no longer given to a
body on its muscles; far and animated bodies keep them. 4a's gates stand (under 0.5 no aimed fire, under 0.3 no moving on
purpose).

**Out of a stagger, nothing but its hips or chest leaving the animation fells it.** A body kept on its muscles and not
staggering is not read for momentum (its weight off its feet is its animation's: a Husk's lunge, a stop at a run, a shove
from the crowd it walks in; the hold and the pins carry it where its owner walks it), its strength is its budget alone (not
the balance it reads), and a low body that is where its animation has it is the animation's crouch, not its legs gone
(`balance.height`, 'sunk'). What fells it is the 0.3 m rule, its chest leaning 0.8 rad off its animation's, or its strength
spent. While a stagger plays it is read exactly as in 4a.

**Feet on the real floor** (`Gore.floorFeet`, `CollapseDrive.floor`, `MuscleState.readPins`). A raycast down through where
the animation had each foot last frame finds the floor under it (a foot that moved under 3 cm keeps what it found), as metres
over the floor its owner walks it on, within ±0.45 m (`StandTuning.floorStep`). The animation's foot target is raised by it:
eased at 14/s while the foot is planted, at once while it is in the air, so it lands on the step. In the air or not is read
on the animation's own height over its floor, so a foot on the step above is not a swinging foot. The range's stairs (a
slope collider) and a 0.2 m step keep it on its muscles; only a drop under its owner's place of more than 0.45 m (a ledge,
not a stair) hands it back (strong) or trips it (weak). With the switch off the old refusal on uneven ground is back.

**A crowd** (`Rag.living`). A body on its feet and led is in collision groups of its own: its legs meet only the world, the
rest of it meets the world, the dead and loose limbs, and no living body meets another. The AI keeps them apart as it always
has, and where they brush they pass, as animated bodies do. Off its feet or dead, it meets everything again on that frame.
Living bodies are out of `CG.Ragdoll` while it lasts, so a query for loose bodies (the physics' blast push) passes them by;
gore throws a body with muscles itself.

**Measured** (`src/gore/alwayson.test.ts`, real Rapier and the real animator; `src/enemies/physical.test.ts`, the picker
through the real manager):

| | |
|---|---|
| Taken with no hit at 0 / 1.5 / 3 / 4.5 m/s: most a bone's movement changes on the frame | 0.004 / 0.070 / 0.042 / 0.138 m, against its own stride's 0.000 / 0.117 / 0.076 / 0.096 m. At a run the foot in the air jumps a little more than its stride does, for one frame (4a's take as it was) |
| Held 4 s, least strength / given back: most a bone's movement changes | 1.00 at every speed (0.97 at 4.5 m/s before the momentum rule) / 0.002 / 0.066 / 0.076 / 0.103 m |
| Resting strength 0.6, then 1 | 0.60 after 1 s; full again 46 frames after it goes back to 1 |
| Shaking at 0.62 for 6 s, walking | the head turns 1.7 times as fast on average (4.38 rad/s against 2.55); on its feet throughout |
| A round in the forearm | its slack 0.45, gone a second later; no flinch given to the animation |
| Walking up a 0.2 m step | on its muscles throughout, strength 1.0; each foot's lowest on the step 0.261 m (flat 0.060): on it, not in it. With `?alwayson=0` the same walk fails |
| Eight walking through each other at 0.3 m, legs crossing, 8 s | 8 of 8 on their feet (with their legs meeting: 4 of 8) |

On the Test Range (`tools/scripts/alwayson-seq.mjs`, frozen clock):

| Scene | |
|---|---|
| `squad`: five Troopers walking at the player, an SMG round into one every 5 frames, 6 s | 0 switches, 0 falls, up to 5 on their bodies, least strength 0.51. With `?alwayson=0`: on their muscles only after a hard stagger (2.4 on average) |
| `stairs`: a Trooper walks up the range's stairs and takes a rifle round half way up | on his body from the foot of the stairs to the top, 0 falls, strength 0.76 at the round and full again; feet on the steps (hips 0.9 m over his owner's floor throughout) |
| `burn`: a Trooper set alight | on his body, resting 0.62, shaking and lurching, until the fire killed him (5 s; with the slow burn of 2026-12-02 he burns about 31.5 s) |
| `crowd`: 16 Husks bunched up rushing the player, 10 s, four seeds | 2 falls in all (each 'hips': the 0.6 m rule), against 10 with their legs meeting and 9 to 16 a run before the momentum and crouch rules |

**Cost** (`tools/scripts/alwayson-cost.mjs`: the mode's own waves plus the mode's own kinds kept at 18 in front of the
player, an SMG round into the nearest every 6 frames, 600 frames a count at 1440x900 dpr 2 on the RTX 4090 machine, load 4
to 8, timers of 0.1 ms: rough; medians a frame of the physics step plus gore's and the enemies' updates):

| | Off | 4 | 8 | 16 |
|---|---|---|---|---|
| Crucible, 42 alive (on their bodies on average: 2.1, 5.1, 9.1, 16.4) | 1.6 ms | 1.5 | 2.2 (+0.6) | 3.0 (+1.4) |
| Endless Humans, 17 alive (most down or out of view: 3.5 to 4 on their bodies whatever the count) | 1.1 to 1.8 | 1.8 | 1.7 | 1.7 |
| Crucible at Chrome's 2x CPU throttle (about the M1 laptop), 42 alive | 2.1 ms | 2.4 (+0.3) | 3.5 (+1.4); the game's CPU 10.5 ms against 9.2 | |

About 0.08 ms a body here and 0.17 at the 2x throttle; the audit's estimate for the M1 is 0.2 to 0.25. **On the M1: 8 bodies
about +1.4 to 2 ms of a frame**, 4 about +0.5 to 1. Not measured on the Mac itself.

**Co-op.** Nothing new crosses the wire. Each screen picks its own nearest few from its own view; a guest's copies are taken
`told`, so they fall on the host's word alone (4a's way). One change outside gore: a guest's copy on its muscles now plays
every move the host sends (a roar, a land, a daze), on the animation its body follows; before, only the host's stumble and
knockdown (`net/world/moves.ts`). `tools/scripts/coop-led.mjs` runs 4a's checks with the count at 0 on both pages, then a
part 4 with 8: a nearby enemy is on its body on both screens with no hit, the guest's copy told, both on their feet.

Sheets (`tools/out/gore2/4b/`, before = `&alwayson=0`): `AO=<scene> node tools/sheet.mjs --port <yours> --url "/?map=range"
--script tools/scripts/alwayson-seq.mjs --dpr 2 --w 1440 --h 900 --frames 30 --every 64 --out <file>` (`AO_SKIP_MS`,
`AO_COUNT`, `AO_LEGS=meet` in the script's header). The numbers: `AO_TRACE=<frames>` with `tools/shot.mjs`.

Known: bodies under constant SMG fire sag at the knees and hold their guns lower, as their strength is low (that is the
dial, but looks heavy at 0.5); "switches" in a Husk crowd are leaps and climbs, given back at full strength. (A running body
taken jumped its swinging foot on the frame: fixed by the wobble fix, below.)

#### Held where the animation is: the wobble fix (2026-12-02)

The owner, on the public build with 4b: every fresh enemy was "wobbly, always flaring, constantly flailing", "super stumbly"
before anyone touched it. Measured (`tools/scripts/wobble-probe.mjs`: each bone of an enemy nobody has hurt against where its
animation has it, every frame, frozen clock), a fresh body at full strength (1.00 the whole time: nothing was lowering the
dial) was well off its animation, and shaking:

- **The joint drive was far weaker than it read.** Each joint's spring is solved against the inertia of the part it turns
  alone, but the limb hanging from that part soaks the push up, so a shoulder pulled with about a fourteenth of its stiffness.
  The 15% of their weight arms still carried at full drive then bent a standing Trooper's rifle arm 20 to 30 degrees off its
  target (his left hand 26 cm off), and the solver fought itself frame to frame: the upper arm chattered at 5 rad/s (15 at the
  95th percentile) against an animation turning it at 1. That is the flailing.
- **Damped toward stillness, not toward the animation's speed.** On a turn the hips trailed up to 42 degrees and the arms,
  driven weakly, were flung out by the trunk turning under them (the "flared arms"), up to 0.85 m at the hand.
- **The take-over jump.** Gore reads how fast a body is moving by stepping its animator 1/90 s ahead and back
  (`measureAnimVelocity`), and the step back did not put the feet's stride back: a foot in mid-swing went on 11 ms, and on the
  next frame its target skipped ahead (0.17 m in a frame at a run), which the body followed.
- Not the cause: the dial (never under 1 on a fresh body), living bodies touching (none in the measured scenes), the feet on
  the real floor (flat ground; stairs below), the 4a led layer itself (it is what steers the body, unchanged).

**What changed** (`src/gore/muscles.ts`, `stand.ts`, `rag.ts`; `src/characters/animation/HumanoidAnimator.ts`). The body is still
always physical: nothing is handed to the animation and taken back. At full strength it is held where the animation has it,
and every loosening lowers that hold smoothly:

- **Every part held in the world** (`MuscleState.holdParts`, each physics sub-step). Each part but the hips (the hold has them)
  is pulled toward where the animation has it in the world, its centre of mass and its turn, at the speed the animation moves
  it, each by its own mass and inertia: a spring at `StandTuning.holdRate` (30 rad/s) damped a little past critical (1.3),
  a pin with no reaction like the hold and the feet. The targets come from one pose (`readAim`, down the chain from the hips,
  a leg's parts on the floor under that foot), so they agree with the joints and the parts stop fighting each other through
  them. What a hit or a blast gives the body is real and comes back over about a tenth of a second: the weight it carries.
- **How firmly, from the strength** (`JointMuscle.firm`, `CollapseDrive.firm`): nothing at `firmFrom` (0.5) of the body's
  strength and of each joint's drive, all of it at full, smoothly between. The joint drive does the rest (`1 - firm` of it),
  and with it the tone and the ligaments; held in full, they are not worked out at all. The whole body's hold falls at most
  at `firmFall` (5 a second: death lets it go over 0.2 s) and rises at `firmRise` (3); one part loosened by a round (its
  slack, the hit's whiplash) lets go at once and comes back at `partRise` (2 a second), so the hit plays out on the real body
  before it is held again. Wounds lower the joints' drive and so the hold; fire and a daze lower the strength. The held parts
  carry none of their weight (the legs carry theirs for their feet's grip, but not a swinging one's).
- **Damped toward the animation's speed**: the hold on the hips and each joint drive aim at how fast the animation turns them
  (`CollapseDrive.hipsW`, `JointMuscle.poseW`), by `StandTuning.follow` (1) of the strength.
- **The feet's pins** firm up to `footRateFirm` (45 rad/s, from `footRate` 30) as the shin is held, and on the frame a body is
  taken each foot is aimed at the speed it already has, not a standing one.
- **The animator's probe** (`update(dt, lod, true)`) now puts back everything it moved: every number, flag and vector on the
  animator and two levels into its records (feet, hands, springs, postures). This also steadies every knockdown and death
  read from a walking body.

`?alwayson=0` still puts back stage 4a; the hold only acts on a body on its feet, led and alive (and eases out after death).
No new switch.

**Measured** (`wobble-probe.mjs`, 900 frames a scene, frozen clock; today = 9cb9f502; centimetres at the 95th percentile):

| Scene (enemies, all fresh) | Hands today → now | Feet today → now | Planted foot sliding, cm/s | Falls |
|---|---|---|---|---|
| `course`: a Trooper, a Husk, a Gunner and a Brute walking, running away (a turn about), running round, strafing, standing | 81 / 53 → 5.1 / 4.3 | 18 / 17 → 7.1 / 7.0 | 39 → 26 | 0 → 0 |
| `fight`: four Troopers and two Gunners, their AI on, fighting the player (cover, strafing, shooting) | 57 / 30 → 2.9 / 2.8 | 14 / 13 → 5.9 / 5.5 | 45 → 29 | 0 → 0 |
| `stairs`: two Troopers up and down the range's stairs, walking and jogging | 67 / 47 → 4.3 / 4.2 | 22 / 22 → 13 / 15 | 102 → 88 | 0 → 0 |
| `stalker`: two Stalkers (11 m/s) and two Riots on the course | 89 / 86 → 9.5 / 8.8 | 20 / 20 → 9.1 / 8.8 | 36 → 21 | 1 → 0 |

The hips are now within 3 cm (6.5 for Stalkers), the head within 2.6 (5.5). A Trooper standing still: hands 0.3 to 0.4 cm off.
**Shake** (the error's frame-to-frame second difference, 95th percentile): hands 0.3 to 0.9 cm, about the animation's own
(0.3 to 1.1); before, 0.6 to 1.6. The feet move as the animation's do (2.6 to 2.9 cm against its 2.2 to 2.4); what is left at
the feet is lag through a fast swing and a planted foot easing the last centimetres onto its mark, not a shake. **The 2 cm
targets are not met for the feet** (5.5 to 15 cm at the 95th percentile) or for the hands at a sprint and on turns (3 to
9.5 cm): that is the follow-through the body is allowed, and it is smooth.

Taken with no hit, the most a bone's movement changes on the frame (`src/gore/alwayson.test.ts`): 0.004 / 0.017 / 0.019 /
0.074 m at 0 / 1.5 / 3 / 4.5 m/s, under its own stride's (0.117 / 0.076 / 0.096 m); before, 0.004 / 0.070 / 0.042 / 0.138.
The test now requires it under 0.9 of the stride at every pace.

**Hits still answer.** The same seeded run with and without the shots (`WOB=hit1`, `WOB_NOHIT=1`): most a bone moved in the
0.7 s after the hit, head / chest / hands, today, now, and with `?alwayson=0` (the animated flinch): a Gimlet round in the
chest 11 / 11 / 38 / 13 cm, 10 / 10 / 59 / 10, 33 / 18 / 56 / 33; in the arm 17 / 15 / 24 / 44, 14 / 15 / 63 / 24, 19 / 10 / 63 /
35; in the leg 50 / 20 / 37 / 48, 42 / 13 / 75 / 41, 35 / 19 / 74 / 36; the edge of a grenade 45 / 12 / 45 / 39, 41 / 13 / 69 / 39,
36 / 7 / 70 / 35. A Trooper shot every 0.4 s until he dies sags, buckles, goes to his knees and over as one body.

**Cost.** Two physics sub-steps a frame, eight parts held each. Node bench (8 bodies on their muscles, real Rapier, 600 frames,
five runs each, alternated): 0.70 to 0.83 ms a frame before, 0.74 to 0.98 now (fastest runs +0.04 ms, middle +0.15). The
Crucible cost run (`alwayson-cost.mjs`) beside other agents' jobs (load 14 to 17: the spread between runs is bigger than the
difference): 8 bodies over Off, median +0.8 ms before and +0.5 now; at Chrome's 2x throttle +2.2 and +2.9. Call it the 4b
figures (+0.6 ms here, +1.4 at 2x throttle) plus up to 0.2 ms here and 0.4 at the throttle, not measured on a quiet machine.

Probe: `WOB=<course|squad|fight|stairs|stalker|hit1|die|still|hits> WOB_TRACE=<frames> node tools/shot.mjs --port <yours>
--url "/?map=range" --wait 0 --script tools/scripts/wobble-probe.mjs --out <file>` (header for the rest). Sheets (git-ignored,
`tools/out/gore2/wobble/`): `WOB=squad`, `hit1`, `die` with `node tools/sheet.mjs ... --script tools/scripts/wobble-probe.mjs`.

#### Ragdolls keep their shape: the hold lets go, and a body meets itself (2026-12-02)

The owner, on the public build in the Badlands with cheat-panel troops and zombies: "the bodies now seemed to have no
collision with themselves so they'd just collapse into an abstract pile"; then, in slow motion, torsos turning down into
their own bodies in staggers and knockdowns as well ("totally ridiculous movement").

**The cause (`79efbb16`, the wobble fix above).** Held on its feet, each joint is `JointMuscle.firm` 1, and
`MuscleState.step` skips a joint held in full: no ligament, no tone, no drive (the hold has it). Only a running drive ever
eased `firm` back down (`sampleStrengths`), and three ways a drive ends never touched it: `fallOver` (knocked off its feet,
a stagger it loses, `endStand`, `loseFooting` when it dies off its feet or with no room left to die standing), `endCollapse`
(`giveUp`: a burst head, `goLimp`) and `stop`. Those bodies kept `firm` 1 on every joint for good: no ligaments, and the
Reflex's own drive scaled to nothing, so a knocked-down man and a headshot corpse were chains of capsules with free joints.
On the Test Range (`tools/scripts/ragpile.mjs`, 8 always-on bodies): every one knocked flat (`EnemyManager.knockdown`) and
every one killed by a headshot lay with 9 or 10 of its 10 joints held and no drive running; of 10 shot in the chest in 0.33
s, the 2 past the 8 that may die standing did. In the Node harness the settled corpse was 5.2 and 6.5 rad past its limits
summed over its joints, a thigh 2.4 to 2.75 rad up through the trunk. `MuscleState.unhold` now sets every `firm` to 0 in
all three: 0 of 10 held, on every path.

**A body meets itself.** Until now it never did: each body had a solver bit its own parts left out (since the first
ragdoll, 2026-11-06), so only the ligaments kept a chest out of the thighs. Every ragdoll part now solves contacts with every
other (`SOLVER_GROUPS`), its own body's included, except:
- across a joint (each joint has its contacts off, as before);
- `Rag.passes`: across two joints (hips and shin: a dead body folding at the knees slumps over its heels, it does not sit
  up on them, which `weight.test.ts` holds) and an arm against the hips, chest or head (a hand goes to a wound, to the face:
  `strength.test.ts`, `knockdown.test.ts`). 13 pairs on a whole Trooper;
- `Rag.ignoreTouching`: two parts already within `RagTuning.selfMargin` (1 cm) of each other when the chain is built, or when
  a living body leaves the living groups (`Rag.living(false)`: on its feet its parts never meet, and the animation may have
  put an arm into the chest), which would be thrown apart on the next step. None on a standing Trooper.
A pair that passes gets an impulse joint that locks no axis (`JointData.generic` with mask 0) with its contacts off: Rapier's
only per-pair switch without a physics hook. What stays: the chest and head against the legs, a leg against the other, an
arm against the legs and the other arm. A living body on its feet on its muscles (4b) still meets nothing living, its own
parts included (`LIVING_UPPER` and `LIVING_LEG` name neither), so a crowd and a held body's own arms do not trip it; off
its feet it is back in the ragdoll groups and meets itself and every other ragdoll.

Measured: a dead chest spun at 20 rad/s with its joint broken (no limit, nothing but contacts can stop it) went 0.04 to
0.16 m into a thigh before, under 0.02 now (`alwayson.test.ts`, "a ragdoll meets itself"). Knocked down alive, that spin
cannot tell before from after (0 to 0.034 m both: its muscles fight it), so the test also checks it is back in the ragdoll
groups. A dead
Trooper rests in 85 to 171 frames, 91 to 178 before. Bodies dropped on each other give 0.05 to 0.065 m for a moment, as
before. Three tests moved with it, each said where it is: the diagonal get-up's fastest frame (0.14 to 0.16 m: the hand lies
beside a leg now, not in it), a strand of gut on a corpse (300 to 450 frames to stop: the body lies a little taller) and
what counts as a lump lying on a heap (over 0.12 to over 0.13 m: a lump on a forearm flat on the floor). Not measured: the
cost of the extra contacts in a big fight in the browser.

Proof (git-ignored, `tools/out/ragpile/`): `before-knockdown.png` / `after-knockdown.png` (four always-on men knocked flat,
48 ms a frame) and `before-death.png` / `after-death.png` (four killed by headshots). Probe: `RP_TRACE=1 RP_HOW=<kill|knock>
RP_REGION=<chest|head> RP_MEN=<n> node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script
tools/scripts/ragpile.mjs --out <file>` (header for the rest; `RP_REAL=1` for a big map on real time).

### The in-between: how a man gets over a hit (`gore/between.ts`, `footwork.ts`, `legs.ts`, `carriage.ts`, `brace.ts`, 2026-12-27)

The owner: hit men "snap back, almost rubber-banding to their original position". Measured, a fresh man's head is back within
6 cm of its animation 0.4 s after a round in the arm. The in-between lets go of the animation at a hit and takes it up again
slowly, for longer the worse shape he is in. **On for everyone playing alone since 2026-12-27, by the owner's order, and off in co-op and PVP** (`DevFlags.shared`, which
`Game` sets every frame: there `between` reads as `today` on every screen). `DevFlags.recovery`, set
by `?recovery=today|between|old` or live by the Test Range panel's "After a hit" row (Bodies & gore, Hit reactions).

- `today`: as before, bit for bit.
- `between`: this section.
- `old`: the November balancer (`balancer.ts`), as before, the same as `?balancer=1`. A click on it hands every held body back
  at once (`AlwaysOn.release`), and it takes a man from his next stagger.

**How loose a body is, 0 to 1** (`Between`, on `Stand.between`, null today). A hit raises it over 0.1 s (`letGo`) and it comes
back along a curve flat at both ends (`Give`), so there is no frame that lets go or snaps back; hit again on the way it goes on
from where it is. The struck part and the one above it have a `Give` of their own, looser and 1.3 times as long. Looseness
does this, in `muscles.ts`:

- The spring of each part to its animation goes from 30 rad/s to 4.2 and its joints' drive to 0.15, and the part carries up to
  45% of its own weight: he sags. Legs loosen 45% of the rest.
- The hold on hips and chest softens from 11 to 4.5 rad/s, sideways and in turning only, so he sways. Never in height.
- The pins on the feet never go under 0.75: he leans over planted feet. A knee gives through the animator's `buckleLeg`.
- He may hang 1.45 times as far off his animation (`roam`) before he has lost his feet; while he steps, only his legs decide that.
- With nobody touching him, a man in bad shape swells and ebbs (`ebb`), about once in 3.3 s: slow, never a shake.

**What his condition does is one function, `temper()`**, from two numbers, `hurt` and `woozy` (`conditionOf`, `enemies/reactions.ts`:
health under 85% down to 30%, blood lost a second, dying on his feet; and `anim.dazed`):

| | Fresh | Badly wounded | Concussed |
|---|---|---|---|
| Seconds to get his posture back (a middling hit) | 1.35 | 2.95 | 2.65 |
| How loose he hangs with nobody touching him | 0 | 0.34 | 0.42 |
| What a hit costs his balance | x0.85 | x1.5 | x1.5 |
| What he has to catch a hard stagger with, and how fast strength returns | x1 | x0.65 | x0.65 |
| How far a knee gives at his loosest | 0.2 | 0.65 | 0.45 |
| Seconds from losing his balance to lifting a foot, and a middling step | 0.05, 0.25 | 0.09, 0.28 | 0.05, 0.27 |
| How far out he can put a foot, m | 0.66 | 0.42 | 0.66 |
| How far off a foot his weight can be and still be pushed back, m | 0.105 | 0.074 | 0.12 |
| What one leg holds, in his own weight | 2.1 | 1.5 | 2.1 |
| How far off the mark a foot lands, m | 0.015 | 0.045 | 0.04 |
| How far he misjudges his own balance, m | 0 | 0.02 | 0.05 |
| Seconds he lies there after his legs let him down | 0.2 | 0.9 | 0.6 |

The times are also each man's own (`balanceTraits(root).latency`), so two men hit together do not get over it in step.
Zombies, bosses and machines feel nothing (`ReactionProfile.pain` 0) and stay as today. What he may do still follows his
strength (`mayAim`, `moveShare`).

**Real steps** (`Footwork`, pure numbers with no physics; `Legs` puts them on the body). A man is a weight on two legs. The weight
tips over the foot that carries it (3.1/s, a grown man under real gravity), the feet push back within the length of a foot, and
past that a foot has to go where the weight will be when it lands. The foot lifts, travels, lands and then does not move: his real
hips correct the sum all the while (a wall at his back, a second round). Nothing counts steps, runs out on a clock or rolls dice.
He goes down when no planted foot reaches him any more (`lost` 'momentum': his hips would have to sink over 0.36 m), or when the
legs that reach cannot hold him ('sunk').

- The legs are the animation's until he is knocked off balance (`FootworkTuning.from`, 0.12 m/s standing, 0.75 on the move), and
  go back to it over 0.3 s when he stands still where his feet belong, or walks on. Everything above the hips stays the loose
  body of part 1, plus a lean the way he falls and his arms out against it (`Legs.fling`; the arm with the gun does less).
- **His place in the game follows his feet**: `movement.ts` asks `gore.stanceTravel` → `Legs.travel` before it moves him, and what a
  wall or another man leaves of that comes back into the sum (`follow`). Orders and the nav go on from wherever he ends up.
- One hit is one push. The round, the stagger it sets off and `e.push` all came to him before; a stagger now adds only what is over
  the round's own, at most 0.3 m/s (`LegsTuning.over`).
- **A bad leg** (`Foot.leg`, its muscle's strength) reaches less, holds less, drags and is stood on for less time; he stands off it.
  A round in a leg takes up to 0.9 of it for 0.9 s, drops him onto it and tips him to that side (`struck`).
- **Concussed** he steps with nobody touching him: his balance is up to 5 cm from where he feels it, and it carries him off
  (`roll`, `drift`: a lurch, a shuffle, a lurch another way). All slow sine waves, never a shake.
- **A man badly hurt searches** for a place for his feet every 0.9 to 2.3 s (`search`) instead of hanging still.
- **Edges:** a floor over 0.85 m down on the nav where he will be in 0.35 s (`edge`, `gore/index.ts`; `sees`) stops him short of it,
  unless a shove sent him over 1.1 m/s (`thrown`) and he still does 1.5 as he gets there: then he goes over. A foot is only put down where there is a floor within a step and no wall before it.
- **Kneeling, squatting, cowering and lying men are left alone** (`anim.low`, `anim.prone`): no steps, nobody is stood up.
- A copy on a co-op guest: nobody asks its legs, so its weight is drawn to the place the host sends (10/s), it steps under that by
  itself, and `lost` is cleared: it falls on the host's word alone.

**Dice that are off while his legs decide** (`legsDecide`, `enemies/reactions.ts`: in between, on his body, not low): the trip, the
reaction's 'fall' (it is a 'stagger'), the wounds' `LIMP_THEN_FALL` and their scripted `stumble()`. A wound that floors a man by its own
rule (a gut shot, both legs) still does, but he falls from his body where he stands. A wounded leg used to take him off his body
for good (`maim.legs` 1, checked in `alwaysOn.fit`, `EnemyManager.syncPhysical` and `damage.seenStanding`), which is why a
leg-shot soldier showed nothing; `onLegs` keeps him on it.

**How he carries himself** (`gore/carriage.ts`, part 2b; written into the pose by `Legs.carry`). His animation bends him over a wound
and used to hold him there: a fresh man shot in the leg stood folded at 60 degrees for as long as he was watched, in today too. In
between he fights it: he looks up, straightens, holds that (1.8 to 3.4 s fresh, 0.8 to 1.6 badly hurt), sags again, his weight
going from one leg to the other. Fresh he takes 85% of the hunch off, badly hurt 60%. Concussed, trunk and head roll about on slow
sines, the head late.

**Arms and gun** (`Legs.fling`). The arm with the gun goes in, elbow by his ribs, and never out straight. The free arm paddles for his
balance; badly hurt it does a third of that. Going over backward he folds at the hips over his feet (`leanBack`). `gunFloor.ts`: after
the ragdoll is drawn, the wrist gives so that no muzzle goes through the floor, standing or lying.

**Drawn boots.** `Legs.draw` re-plants both legs from the hips physics left; the heel comes up past 35 degrees of shin (`ankle`).
A planted boot moves 0 to 6 cm (it was 6 to 23). No two steps of a hurt or concussed man are alike (`Gait.vary`).

**Getting up** (`Reflex.shape`, told by `DamageModel.feelFall` through `gore.feel`; null is today).

- Over a quarter hurt or concussed and on his back, he turns over first: the far arm and knee go across (`turning`). A fresh man sits
  straight up and is on his feet about 2 s after he landed.
- He pushes, and an arm gives: `shapeGiveOut`, 0 fresh, half the time badly hurt, 0.3 concussed, at most twice. No two tries get
  equally far or go equally fast (`shapeGiveAt`, `shapeSlump`).
- Hit while he pushes he goes back down from where he is, but each time it takes 0.9 more to do it (`stubborn`), and 2.5 s after he
  was put down rounds no longer add to his wait (`pinned`): rapid fire must not hold a man down for good.
- On his hands and knees he turns at 0.25 rad/s, faster as he stands (`RISING_TURN`, `movement.ts`): he was spun to face the player.
- Back on his muscles within 4 s of it he starts loose and with a small push, so his balance comes back on steps of his own.

**Measured, steps.** Model, pushed at 0.6, 0.9 and 1.2 m/s from 12 sides: a fresh man stays up 36 of 36, badly wounded 26, concussed 13.
Left alone for 10 s, 26 of 60 concussed men fall by themselves and no fresh one. In the game: at a wall, in a crowd and on stairs none
of 18 fell to a hard hit where in today all did; 0.55 m from an edge 3 of 8 went over (6 in today).

**Measured, fights.** Today against in between, a rifle round in each man every 1.6 s, sums over the four men's 240 s, the mean of
two runs of the table. The same case moves by 20% from run to run, so only large differences mean anything:

| | Shots fired | Falls | Seconds unable to act |
|---|---|---|---|
| Endless Humans soldiers, their own AI and wounds (6 fights each) | 101 → 91 | 14 → 12 | 47 → 49 |
| Range troopers, two fresh, one at 55% health, one at 25% (4 each) | 102 → 97 | 11 → 19 | 27 → 75 |
| All four at 25% health | 100 → 87 | 13 → 16 | 32 → 106 |
| All four concussed throughout | 58 → 48 | 11 → 28 | 168 → 198 |
| Six quick rounds each, every 1.6 s | 14 → 21 | 8 → 16 | 157 → 166 |
| The same at 25% health | 9 → 14 | 7 → 12 | 169 → 166 |

Frame cost of eight bodies in a crowd of 18 under fire: about +0.6 ms (3.1 → 3.7 ms for physics, gore and enemies together, before the
last tuning), most of it because more men are down at once. Runs differ by more than that.

Seen by a second pair of eyes and still open: men keep their gun up at an angle while they lie still; the roll meets little
resistance from the floor; the rifle has little weight as it swings; a fresh man goes from sitting to a squat quickly.

**Walls and cover** (`gore/brace.ts`, part 2c, 2026-12-27; `Legs.steady` feeds it, `Footwork.prop` is what it does to his weight).
Every 0.09 s that his legs are his own it casts eight rays at hip height round him, 0.95 m, and one at the chest to tell a wall from
cover (a top 0.68 to 1.22 m up). Only what is fixed to the world counts.

- **By where it is he takes it on his hand** (ahead, or on his free side), **his shoulder** (the gun's side), **his back** (behind) or
  **with a hand on top** (cover ahead or beside). Without that arm, or with a shield on it, there is no hand.
- **It takes weight.** Within 0.37 m (a hand 0.46) the wall pushes back like a damped spring, a hand up to 7 m/s², a back 28, and past
  a hand that gives, all of him 28. What of his fall is into the wall needs no step, it rubs off speed along it, and it carries up to
  0.4 of his weight. In the model, shoved at 0.8 to 2.4 m/s from four sides, a fresh man stays up 92 times of 96 at a wall and 42
  in the open.
- **Meeting it jars his knees** (`Gait.jar`): nothing much fresh, but a badly hurt man slides down it 4 times in 10.
- His place in the game stops 0.32 m off a wall, so his body does the rest (`press`): hips go on over to 0.17 to 0.25 m and the trunk
  leans on, his feet where they are. On his back he slumps there with his head hanging (`straighten`), he does not arch.
- **His hand stays where he put it**, drawn there after the ragdoll like his boots (`Legs.reachOut`, `bendArm`, `layPalm`), until his arm
  no longer reaches: then it lifts off and takes a new hold (0.2 s).
- **Badly hurt or concussed** (over 0.4 hurt, 0.45 woozy) with a wall within 1.5 m he goes to it by himself at 0.42 m/s, rests on it 3.5
  to 8 s, his head rolling less and his feet not searching, and leaves it for 2.5 to 6 s. A round knocks him off it, an order takes
  him away. On his shoulder the free hand is left to his wound.
- `handSupport.ts` (a hand on a wall ahead for 0.3 s, in a stagger) is today's, and is off while he has legs of his own.
- Costs about 0.1 ms a frame with eight bodies. The fight table did not move by more than it does from run to run.

**Falls** (`gore/falls.ts`, 2026-12-27). Every fall used to be one: knees drawn up, chest down, floor in 0.4 s. In between a man goes over
in one of twelve ways, 1 to 2.4 s long: `spin` (the struck shoulder thrown back, he comes round after it), `reel` (sideways, feet
crossing), `knees`, `sit`, `timber` (backwards in one piece), `leg` (that knee goes, the other leg shoots out), `corkscrew`, `pitch` (hit in
the back), `roll` (on the run, over his shoulder onto his back), `sway` (he stands there first), `fold` (round the belly), `trip`.

- **Which** (`fallOdds`): the part struck, how far across him, the way he is going in his own frame, and his speed. The last four
  falls anybody had count against themselves (`again`), so a squad under the same gun does not go down alike. Seconds, size and
  heading vary by a fifth. Who: the soldiers who feel pain, living or dead, in between only. Not a man thrown by a blast or a kick,
  knocked cold, seizing, or with a leg gone.
- **How loosely**: four or five shapes, interpolated, that his joints are driven to at 0.5 to 0.7 of their strength (`Reflex.poseTumble`),
  a dead man's down to 0.3 of that by the floor. `MuscleState.guideFall` turns the trunk and carries part of him on the way down: up only,
  never over 1.2 of his weight, on everything above the legs alike, soft, and gone over the last quarter. A wall, the floor, another man
  or a round still win. Feet over 0.35 m off the floor and nothing carries him. The fall waits for a trunk that is behind it (`wait`).
- A living man's hands still go for the floor as it comes up, and he gets up as before. A round on the way down hurries him.
- The curl of a resting body (`tone`) is at 0.15 meanwhile: it was what drew every knee up.

**The last seconds** (`gore/throes.ts`, 2026-12-27). A soldier killed by rounds or by bleeding is dead for the game on that frame
(score, wave, AI) and drops his gun; his body goes over as above and then takes its time: `RagdollOptions.dying`, a `Reflex` that never
gets up (`Gore.lastSeconds`).

| | When | Seconds | What |
|---|---|---|---|
| `gut` | belly, pelvis | 5 to 8.5 | Both hands on it, curled on his side, legs pushing in turn, rocking |
| `chest` | lung | 4 to 7 | A hand on it, back arching for each breath, breaths further apart, a heel sliding |
| `neck` | throat | 3 to 4.8 | Hands at the throat, heels scraping, head turning |
| `leg` | thigh | 4.5 to 7.5 | Hands on it, that knee drawn up, the other leg pushing |
| `slump` | three wounds or more, an arm | 2.6 to 4.6 | Small pulls in one arm and leg, the head rolls over |
| `faint` | bled out | 1.8 to 3.4 | A few breaths. 0.55 of the time if he was already on the floor |
| none | heart | 0 | Goes over and is limp |

- Strength is all there for the first third and then runs out. Seven in ten turn over off their face if they have the strength (`throeTurn`). `driveThroes` alone
  sets his strength while he lies: under it a lying man's own (`setStrengths`) kept his arms half braced, which propped him up.
- **Nobody may take him for a man in the fight**: no gun, no crawling, and with chest or head off the floor his arms and trunk lose their
  strength (`flat`), so he never props himself up. Another round jolts him and costs him up to 2.5 s; one in the head ends it.
- The nearest 8 (`most`); a body is simulated for at most 14 s for it, 7 as before otherwise.
- As before: headshots (limp or seizing), spine and shock (seizing), blasts, kicks, blades, fire, rounds over 130 N·s.
- A living man whose wounds are the end of him lies the same way until he crawls or dies (`Reflex.agony`).

Not yet: a true hop on one leg, and the co-op proofs (it is off there). Tests: `gore/between.test.ts`, `footwork.test.ts`,
`carriage.test.ts`, `brace.test.ts`, `gunFloor.test.ts`, `falls.test.ts` (falls and the last seconds).

**Why the old balancer loses hard staggers** (measured for part 2, in node: strength 0.85, reeling at 3.3 m/s, 12 headings three
times over). As it is it catches 14 of 36. Its first step starts at once but comes down about 0.3 m on, some 0.5 m short of the
capture point, and by then his strength is down to 0.4. What then fells him is mostly a rule: a sixth step (`maxSteps`), when he
is over his feet and nearly still (0.3 m/s), or the capture error passing `giveUp`. With both rules off the same legs catch 36 of
36, and 33 of 36 at 4.9 m/s. A longer stride (1.1 m) or a quicker swing (0.15 s) alone did not help.

### Held on a blade (2026-12-05)

A katana stab that kills keeps the body on the blade until the pull-out (`StabHold`, `src/weapons/melee/stabSink.ts`). It uses
`carry` (the Bellows' carry) every frame rather than a stake (`pin`): a stake is a joint to the world, fixed for good and slow
to place (it drags the bone in over up to 0.3 s), while the blade's hold moves with the player's eye, ends on a given frame, and
must throw the body off when it ends; `carry` gives that for one call a frame, wakes a frozen body, keeps it a character
(`holdUntil`), and turns a body dying on its feet limp in the hand. On the swinger's screen it holds the chest; on a
teammate's the part the blade's line meets (`raycastCorpses`). See `docs/notes/weapons.md`, the katana's stab.

### The ragdoll budget

`GoreTuning.maxRagdolls` (14) chains simulate at once; past it the budget freezes one. It used to freeze the oldest plain
ragdoll whatever it was doing, which with every knockdown and collapse running (12 and 4, which it can never freeze) was
whichever body had died that frame: a grenade into a crowd left bodies frozen standing, or in the air.

- It freezes, oldest first, a body at rest: dead, awake again, thrown or shot, or let go by its collapse, at least
  `freezeMinAge` (0.6 s) ago, and slower than `freezeSpeed` (1 m/s, `Rag.speed`, its fastest part). A chain pushed since it
  was last measured counts as moving.
- Then one that has kept a limb moving `overSeconds` (1 s) past that, once the body as a whole is under 1 m/s
  (`Rag.massSpeed`, its centre of mass). By then a grenade's throw has landed; a body still in the air, falling off a ledge
  or sliding is not frozen for it.
- Nothing younger ever freezes here. With nothing fit to freeze, bodies run over the budget, and `update` looks again every
  frame until it is back inside. A burst that kills six with sixteen unfreezable already running holds 22 chains for up to
  1.6 s.
- A throw or a round on a body already simulating starts its time again. Timed from its death alone, a second grenade 0.9 s
  after the first threw a corpse 2 m up and the budget froze it there at 1.6 s, 1.4 to 2.3 m up at 5 to 6 m/s; and a corpse
  under fire froze and woke every 0.6 s, a new blood pool and its chain rebuilt each time, since the frame's `measure` has
  cleared `pushed` by the time `update` looks again.
- The end of a collapse counts as a death: a body that took 1.7 s to die is just starting to fall.
- Those times are the body's own, stretched by the tempo dial's pace.
- A knockdown, a collapse still holding itself up, a staked body and the one just woken for a shot are never frozen here.
- There is no ceiling on how far over it a burst runs, bar `maxCorpses`; see Known limitations for what that costs. Two were
  tried, past 22 chains: freezing what was down on the floor whatever its speed froze bodies at 10 m/s the frame they hit
  the floor, and freezing what was down with only a limb moving cut a grenade into 30 by about a tenth (chain-frames over
  the budget) and froze arms mid-swing.
- `ragdoll.test.ts`, 'a blast at the cap freezes nothing in the air', guards it. The old budget fails it before the grenade,
  freezing the last two collapses the frame each starts (14 chains where 16 should be); a budget that freezes on age alone
  fails it with hips 1.5 m up at 0.6 s, and one that dates a collapse's body from its death fails it the frame the collapse
  ends. 'a body thrown or shot again starts its time over', last in the file, fails with the clock left at death (hips 1.4
  to 2.6 m up) and with a round not restarting it (the shot corpse asleep 12 frames of 90).

## A head that balloons before it bursts (2026-12-03)

A rifle or sniper round that bursts a head (`burstHead`) first swells the whole head for 40 ms of world time, then bursts
it at the swell's peak; everything but the burst itself (kill, score, sounds, helmet) is on the hit frame. While it swells,
`headGoing(char)` is true and nothing bursts or cuts it a second time. Detail, numbers and when it does not happen:
`docs/notes/wounds.md`, "Temporary cavitation", "Head bursts".

## Firearm cuts at joints

`?limbRules=0` restores the old limb pools and cut rules. The default gives each hand and foot its own hit region,
pool and wrist or ankle cut. Every cut leaves a torn stump and throws bone (stage 2c, "Torn limbs and bone out of
them"; with `?tornstumps=0` both sides of a wrist or ankle cut reuse a smaller baked elbow or knee cap). The game keeps
the hands and feet on the same physics bodies until they come off.

A shot works on the pool of the segment it actually hits. When it empties a long-bone pool, the shot cuts at the nearer
joint if it landed within the first or last quarter of the bone. The middle half strips the segment in place: a band of
skin and muscle torn off down to the bone (stage 2b, next section; with `?openwounds=0`, lane 2a's placeholder crater
about 15 cm wide and 6 cm deep). A later hit strong enough to spend a
full pool cuts at the nearer remaining joint. Pellets in the frame that stripped a segment count as the same hit. A shot
on a hand or foot can take that part directly. Corpses use the same placement rule and their existing 60-point threshold.
Blasts keep their ring rolls, blades keep their slices, melee keeps its old limb threshold, and vaporizing kills still
take the whole body.

| Enemy | Upper arm | Forearm | Thigh | Shin | Hand | Foot |
|---|---:|---:|---:|---:|---:|---:|
| Husk, 50 health | 60 | 55 | 64 | 60 | 45 | 45 |
| Trooper, 70 health | 84 | 77 | 89.6 | 84 | 63 | 63 |

Pools scale with enemy health and the enemy's limb multiplier. At full damage a Crucible SMG round spends 25 points on
a Husk. Two rounds can take a hand or foot, and three reach the cut threshold on a long bone. An Ultramag spends 300
and can reach any of those pools with one round. In Endless Humans these spend 17.5 and 210 on a Trooper, four to six
SMG rounds or one Ultramag. The stock shotgun spends about 75 per pellet at full damage, or 225 with the close-range
bonus, before the faction multiplier and any damage falloff.

Audit A's fight bot ran seeds 1–4, two waves per mode and gun, on each build. All 48 fights cleared both waves.
The figures exclude the bot's forced kills (16 before, 9 after). Cut locations are the spots struck. “Other” includes
hits without a recorded bone or position, mostly older corpse cuts. Strips include shots into corpses.

| Mode and gun | Kills | Cuts per kill | Cut hits at joint / mid-bone / hand or foot / other | Strips per kill |
|---|---:|---:|---:|---:|
| Crucible, shotgun | 208 → 208 | 1.08 → 0.67 | 74 / 51 / 25 / 75 → 112 / 0 / 26 / 1 | 0.00 → 0.52 |
| Crucible, SMG | 208 → 208 | 0.36 → 0.02 | 50 / 17 / 7 / 0 → 1 / 0 / 4 / 0 | 0 → 0.005 |
| Crucible, Ultramag | 208 → 208 | 0.37 → 0.30 | 44 / 24 / 3 / 6 → 60 / 0 / 3 / 0 | 0.00 → 0.09 |
| Endless Humans, shotgun | 67 → 71 | 0.78 → 0.48 | 18 / 13 / 5 / 16 → 28 / 0 / 6 / 0 | 0.00 → 0.44 |
| Endless Humans, SMG | 69 → 72 | 0.00 → 0.03 | 0 / 0 / 0 / 0 → 1 / 0 / 0 / 1 | 0.00 → 0.00 |
| Endless Humans, Ultramag | 62 → 64 | 0.65 → 0.50 | 20 / 14 / 2 / 4 → 26 / 0 / 4 / 2 | 0.00 → 0.30 |

`?preciseHits=0` restores the old bullet contacts and mark placement. See `docs/notes/wounds.md`, "Precise bullet hits".

## Strips, bores and a chest that gets worse (gore overhaul 2, stage 2b, 2026-12-02)

`src/gore/openings.ts` (the rules, pure, `openings.test.ts`), driven from `Gore.stripLimb`, `Gore.wound` and the corpse
hit path (`openFromHit`, `tearStrip`, `worsenTrunk` in `gore/index.ts`), on the layer under the skin that stage 1 built
(`docs/notes/characters.md`, "The layer under the skin"). **Switch: `?openwounds=0`** (`DevFlags.openWounds`) puts back
lane 2a's crater for a strip and draws no bores and no worsening. `?insides=<n>` sets the cap below.

**Strips.** Where the limb rule above says "strip", `Character.stripLimb` takes a band right round the segment off to
the bone, centred as near the hit as the segment allows: skin and muscle gone, the thin bones left, shredded ends, the
outline pinched in, charred if the body is burnt (`burnOf`). Its half length goes by the hit's weight (damage plus half
its push, both in the co-op hit): 5 cm either side for the lightest (a shotgun pellet, plus 1.2 cm as a blast strips as
one), up to 9 cm for a weight of 700 (a Hyper Mag round), on a 1.85 m body; the segment caps it at 0.36 of its length.
Four lumps of meat are thrown out of it, with blood (ash on a body burnt through). **Torn wider:** later rounds on a
stripped segment that weigh 45 in one frame (a Gimlet round, an Ultra Mag round, a shotgun blast; never one SMG round)
tear another 0.7 of a strip's half on to the band where they land (bands that touch on one limb are one). A hit that
empties the pool still cuts at the nearer joint (lane 2a).

**Bores** (`boreOf`): a round that goes through bores a tunnel along its line with `Character.boreThrough`, right
through skin, muscle, bone and, on a trunk, organs and spine, so there is daylight. It flares 30% where it comes out
and starts 14 cm outside the hit point (gear baked into the skin stands proud of the hit capsule). Trunk and limbs, never
the head or neck. Radius on a 1.85 m body:

| Round | Radius | Across |
|---|---:|---:|
| Lance rail round (`lance`, not the beam: it vaporizes) | 0.04 | 8 cm |
| Sabot dart (`sabot`) | 0.038 | 7.6 cm |
| Ultra Mag with the Hyper Mag barrel (`ultramag`, force 300 or more: the barrel's 560 against 120, in the hit) | 0.03 | 6 cm |
| Ultra Mag (`ultramag`) | 0.025 | 5 cm |
| Armour-piercing ammo in any other gun (`load: 'ap'`) | 0.017 | 3.4 cm |

A bore is a slot in the body's openings (12; a thirteenth replaces the smallest). Loose limbs are bored too. At 2.4 cm
an AP hole was closed up by the torn skin's tongues (they reach a third of a hole's radius in), so it is 3.4.

**The plate rule.** A co-op guest's own guess of a hit on a man still wearing any plate draws its wound but holds the
bore, the torn-wider strip and the worse chest (`wound`'s `holdOpen`; `HeldOpenings`, a ring of 8, in the struck bone's
frame) until the host's answer: `stop: 'none'` draws it (`Gore.openTold`, from `Hits.ackIn`), a plate's stop never
does, and an answer after 2 s is dropped. The host, single player, and a guest shown the host's word draw at once.

**A chest that gets worse.** A blow-out (`blowOut`) keeps where it went in and came out in the frame of the bone it
opened (`TorsoTrauma.hb`, `hx..ez`). A later frame's rounds landing within 17 cm of either, weighing 70 together
(a shotgun blast, an Ultra Mag round; never an SMG round; the rest of the blast that opened it does not count), is one
step (`addCavityWeight`, `cavityStep`):

| Step | Chest | Belly |
|---|---|---|
| 1 | A 7.5 cm bite to the bone round the hit (`openPatch`); the lung on that side goes | The stomach |
| 2 | The bite to 9.5 cm; the heart and the other lung go | The liver |
| 3 | A 7.5 cm cavity bored straight through along the shot: daylight through him | Both |
| 4 | A second, 9 cm bore beside it; nothing after | |

What goes is thrown out with the organ gibs (a piece 0.55 to 0.8 of the whole organ's size), with meat, a rib piece,
blood, a splash, and at the cavity the torso gib sound; as burnt as the body, ash if it is burnt through. It works on
the living and on corpses. Proof (Test Range, real shotgun blasts): a Husk opened by the first blast, lung, heart, then
the cavity with the range behind showing through it on the fourth (`tools/scripts/gore2b-proof.mjs`).

**Co-op: nothing new on the wire.** The strip is the host's strip event (lane 2a); its size, the bores and the worse
chest come from the hit each screen already gets (type, source, load, amount, force, point, direction), on bodies whose
strip and blow-out the host told. A hit the wire drops as cosmetic leaves that screen one step behind.

**Darker blood round an opening** (the owner found the shredded pass's a little bright): the soak round a round's
opening is drawn from (0.13, 0.005, 0.006) to (0.055, 0.002, 0.003) where it was (0.2, 0.009, 0.01) to (0.09, 0.003,
0.004), and reaches about 1.5 cm further (to 13 cm below it); the torn meat strands at the rim are a third darker
(`material.ts`, `OPEN_DRIVER` and `SHRED`). Not behind a switch.

**Cost cap** (`characters/insideCap.ts`, `rankInsides`, once a frame from `Gore.update`). Of the opened bodies that want
the full inner body (up close, with skin open or a wide crater), only the nearest `DevFlags.insideCap` (6, `?insides=<n>`)
draw it; the rest draw its lighter level, 11,000 triangles to 28,000, as any body from 26 m does. Measured with
`tools/scripts/gore2b-bench.mjs` (stage 1's bench with the ranking run), 12 Troopers opened at 3 to 8 m, dpr 2, RTX 4090:
924,000 triangles uncapped, 821,000 at 6, 718,000 at 0; the frame time difference is within the noise on this GPU (0.2 to
0.6 ms for all 12). On the owner's M1, at stage 1's estimate of about 0.35 ms a full inner body, the cap holds the full
ones to about 2.1 ms however many bodies are open.

## Torn limbs and bone out of them (gore overhaul 2, stage 2c, 2026-12-02)

**Switches: `?tornstumps=0`** (`DevFlags.tornStumps`) puts back the baked cap on a cut limb; **`?boneshards=0`**
(`DevFlags.boneShards`) throws no bone. Both default to the new.

**Torn stumps.** A limb cut by `Gore.sever` leaves a torn stump on the body and a matching torn end on the limb, picked
from the hit: `docs/notes/stumps.md`, "Limb stumps". Wrists and ankles have their own (lane 2a's scaled elbow and knee
caps are gone with the switch on).

**The bone kit** (`bonekit.ts`), a limb's bones in pieces as the skull kit is a head's. Four kinds, each one instanced
draw in `ChunkField`, pooled, inside the cap of 72 moving pieces like every loose piece:

| Kind | What | Slots (half in use at Standard) |
|---|---|---:|
| `boneShaft` | A length of shaft broken at both ends: hollow, spongy in the break, the marrow in it | 48 |
| `boneSliver` | A long splinter off a shaft's wall | 72 |
| `boneKnuckle` | A joint end: two knuckles on a stub of broken shaft | 24 |
| `bonePlate` | A flat shard of shoulder blade or pelvis | 24 |

What throws them (`bonesFor`, seeded from the hit):

| Event | Bone | With it |
|---|---|---|
| A limb cut (`Gore.cutBones`) | 2 or 3: a splinter always; a joint end if it came out of its joint (`pull`, `flap`) or a length of shaft if the bone broke (`snap`, `shred`); a flat shard from a shoulder or hip, else maybe a second splinter | 2 or 3 lumps of meat, 9 flecks, `bone_snap`, and `skull_fragments` for a shotgun, a blast or a round of 150 and up |
| A strip (`tearStrip`) | 1 or 2 splinters (1 for a band torn wider) | 3 or 6 flecks |
| A joint broken in the body (`wound` when it breaks one) | 1 splinter | the `bone_snap` wounds.ts already plays |
| A chest blown open (`blowOut`) | One more rib piece or the breastbone (a chest), a flat shard and 1 or 2 splinters | 8 flecks |
| A loose limb shot apart (`burstLimb`) | A shaft and a splinter where it threw two plain splinters | |

Pieces fly wide of the shot (a cone of 1.15 rad) and up at 2.2 to 5.5 m/s, so some come back toward the shooter. They
are as burnt as the body (`ChunkField.char` is set round every throw; the kit's material is `cookable`), and leave no
strand of blood in the air.

**Flecks** (`fx.boneFlecks`, `fx/recipes/bone.ts`): pale chips 4 to 11 mm across on the chip layer, which fall, bounce
and are gone in 0.9 to 1.7 s; at most 14 a call. A hit knocks 5 out (8 for a weight of 250 and up) when a body's hits in
one frame first weigh 45 together (`hitWeight`, the scale strips use): an Ultra Mag round, a Gimlet round, a shotgun's
blast as one; never one SMG round. Not from a body burnt past the soot line, and not from a hit a plate stopped.

**Co-op: nothing new on the wire.** Which stump is the hit's own (its type, gun, point, amount and force all cross with
the `sever` event). Bone and flecks are each screen's own, from the hits and events it already gets.

## Katana executions: many cuts, a hold, a cut line, a torn belly, a cut throat, the shake (2026-12-05)

Piece E3 of `docs/proposals/katana-executions.md`. `src/gore/katana.ts` (`KatanaGore`, owned by `Gore` as `gore.katana`), the
katana half of `src/gore/sliced.ts`, five new `Gore` methods and `DamageInfo.sliceOpts` (`contracts.ts`). Tests:
`src/gore/katana.test.ts` (rows G1 to G9 of the plan). **Single player only**: nothing here is sent, `sliceOpts` is not on
the wire, and nothing in co-op calls these methods (a co-op guest given a kill with `sliceOpts` would see a plain slice).
No slow motion, hit-stop or time scale anywhere in it. Outside its new methods `Gore` changes in four lines: the `katana`
field and its construction, `katana.update()` after the halves' update, `katana.clear()` in `clear`, and `slice` dropping his
cut lines (`katana.forget`) as he is cut up.

**A plain slice is untouched.** `SliceField.cut` hands a slice to the katana code only when `damage.sliceOpts` is set; with
it left out, the old code runs line for line (the weld table was moved into `weldFor` unchanged, and `spawn` takes an
optional `parting` that defaults to the old constants). With `sliceOpts: {}` the pieces, their speeds and their hold are the
plain slice's, which `katana.test.ts` checks.

**Many planes** (`sliceOpts.more`, up to `KatanaSlice.maxMore` 3 past the kill's own). The kill's plane cuts the baked
body as a plain slice does (bone discs, the plane moved onto the body if it missed); each next plane cuts every piece made so
far, in the piece's own frame (`split`, as `torso.ts` cuts its kit), biggest piece first. Choices:

- A re-cut piece is welded by position (`weldTable` of the piece) before it is cut: without that, the piece's old cut face is
  an island of its own and came off as a loose flat piece, leaving a hole in the skin.
- At most `maxPieces` (10): a re-cut may split a side into 2 islands while there is room for 3 more pieces, 1 when there is
  room for 1, and past that the rest of the pieces are left uncut by that plane.
- A piece under `minAcross` (6 cm, its box's longest side) is not kept: it goes as a spit of blood (sparks with the energy
  blade, embers off a burnt body). Pieces count in the halves cap (`SliceTuning.maxHalves`, `hardCap`) as any halves.
- **A limit of `cut.ts` found here:** a plane that crosses two or more old cut faces of one piece can fail to find its outline
  as a loop at all, and the new face is not closed (on a closed capsule cut by these four planes: one re-cut in ten, a
  0.19 m² hole). `cut.ts` was not changed. A re-cut whose result has no loop (`CutResult.loops` 0) is thrown away and that
  piece stays whole for that plane (`SliceField.refused` counts them; none on the Trooper's four planes). A test of the skin
  being closed (the sum of the triangles' area vectors) is used in `katana.test.ts` on a closed capsule, not in the game: a
  real body's skin is not one closed surface (its gear and pouches), and that test refused every re-cut on a Trooper.
  Where three cut faces meet, the cap's triangles leave a seam of a few square centimetres.

**Prepared ahead** (`Gore.precut(char, planes)`, the kill's plane first). His body is baked at once, from his pose now, with
the bones crossing each plane and every bone's world position; `SliceField.update` then works one plane a frame. The kill's
slice takes the precut if the planes are the same (normals within 2 degrees, `planeCos`; points within 1 cm of each other's
plane, `planeOffset`) and no bone has moved more than `poseSlack` (2 cm); it finishes any plane still left, and only places
the pieces. Otherwise it cuts afresh (`SliceField.lastKatana` says which). Two precuts are kept at most; one nobody slices
goes after 6 s or when his body leaves the scene. **For the scene builders:** a tremble or a step of 2 cm between `precut`
and the kill throws the work away, so `precut` goes after the last move (the plan's thousand cuts calls it at 0.86 s, before
the shudder at 1.08: measure the shudder, or call it again after).

**Spread over frames** (2026-12-06). A precut is never stepped on the frame it is made (that frame has the bake), and a
one-plane cut with his real insides is two steps: his body (`cutMesh`), then his insides baked and cut to match
(`cutInterior`; `CutJob.outer` holds the body's cut between them). So the bake, the body's cut and the insides' land on three
frames; a slice that finishes the job at once runs both steps in the same call, as before. On the RTX 4090 machine (rise and
spin cut, stand, one run each): the precut's own frame 33 ms (its call about 17 ms, of which about 7 ms is the rig's weld
table on the first cut of a rig, kept after), the body's cut 12 to 17 ms, the insides 9 to 15 ms. Tests:
`sliceInsides.test.ts`, "a one-plane precut with his insides is three frames". The scene tests check a precut will be taken
with `executions/precutCheck.ts` (`precutDrift`: how far the man moves from the precut to the kill on the scene's own
posture keys).

After the last plane, a multi-plane precut can prepare the surface meshes over three frames and one seam ribbon
per frame for held cuts. The ribbons stay out of the scene until impact. The cut builds any missing geometry then,
and dropping the job disposes of unused ribbons. Blood layers and emitters start only when the hit lands.

**The hold and the parting** (`sliceOpts.hold`, `part`, `slide`). `hold` is 0.14 s (the plain one) to `holdMax` 0.6. A hold
longer than the plain one is held still: the pieces are kinematic bodies with no gravity and no speed until they let go, then
turn dynamic (`Half.still`; a plain hold keeps its 0.12 of gravity as before). `part` (default 0.55 m/s, across the cut) and
`slide` (default 1.9 m/s, along it, the upper half only) replace the plain slice's constants; the speed is capped at
`maxSpeed` 2.5 m/s. With several planes the pieces let go from the highest down, evenly over `letGo` (0.12 s) after the
hold, each pushed `push` 0.4 to 0.9 m/s straight out from his spine, level (a piece under the trunk is pushed aside, not into
the floor), and nothing else: he comes apart, he does not burst. At the first plane the plain slice's blood; at each next
one a smaller spit (`bloodJet` 0.3 and five drops); sparks for a machine or the energy blade.

**Held as the multi-slash holds** (`sliceOpts.spray`, 2026-12-06, the thousand cuts). A many-plane cut with `spray` is not let
go as above: its pieces become one `HeldSlice`, the katana multi-slash's three beats (below, "Katana multi-slash grace window"),
so an execution gets the same spray and parting a fight gets. `SliceField.holdKatana`: the pieces pinned for `hold`; a seam on
every plane (its line on his skin as he stood, kept by the precut's first step: `CutJob.segments`) and on every line in
`spray.lines`, which are drawn and spray but are not cut (`HeldCutRecord.lineOnly`: no parting along them); the lines spray
one after another `spray.step` s apart (`HeldSlice.sprayStep`, highest first), from `spray.lead` s before the parting,
`katana_slice_spray` once with the first; at the parting the multi-slash's separation (line-only cuts left out), its spills
(planned per plane by the precut, one region once, `CutJob.spills`) and stumps. An execution's held slice is `closed` (no
slash adds a cut or lengthens it), sprays no second pulse as it parts, and gives a spurting stump to its four biggest pieces
only (`HeldSlice.stumps`). No ragdoll handoff: the precut bakes without skinning, so the pieces stay rigid.
**His insides through every plane:** the precut asked with `spray` bakes his insides once (`bakeInteriorPose({ planes })`: a
bone is culled only when every plane would cull it, and a triangle is kept near any plane) and cuts each piece and its insides
together on each next plane (`splitInsides`, as `addSliceCut` does). **Cost** (Node, a trooper, the thousand cuts' four
planes from a finished precut, median of 5): the kill's call 0.8 ms as the old let-go, 2.0 ms held
(`katanaCutsSpray.test.ts`). In the browser (executions sandbox, stand, dpr 2, RTX 4090 machine, 8 runs each, the old cut
made in the same build by taking `spray` off the kill and the precut): `gore.slice` 5.0 ms old, 5.3 ms held (medians of 3);
the whole kill frame about 10 ms old, about 14 ms held (medians, noisy: 9 to 26 ms), the rest being the first draw of the
pieces' insides. The precut's frames in the pause peak at 19 to 33 ms either way. Without `spray` a many-plane cut is as before (no insides, the let-go above).

**The cut line** (`Gore.cutLine`). A katana or claymore scoring pass leaves an 8 mm ribbon along the intersection
of the blade plane with the posed body and the plates it crosses. Each section follows its nearest bone or plate.
The limit is six lines per character and 24 overall. The oldest lines go first.

As each steel cut lands, `SurfaceBloodField.bleedCutLine` starts up to seven fine trickles on visible sections of the line.
They start at different times and follow gravity across the moving surface, leaving the trail in the body's blood map.
The existing three free drips still fall from the lower half. The effect deals no damage and uses no wound slots.
Machines, the energy blade and bodies burnt through stay dry.

The raised chest plate has its own intersections. `GearBlood.cut` places irregularly spaced beads on the outermost
crossings. Each new step follows world down projected onto the plate, so turning the plate bends the trail.
During Thousand Cuts, the first lines have time to run while the later ones are forming. The pieces inherit the stains
and the copied plate keeps its moving trickles until it comes off. The spray and release still follow the scene's cues.

**The torn belly** (`Gore.tearOpen(char, from, to, damage)`). Built as `blowOut` builds its own, on the layer under the
skin: three craters along the line a third of its length apart (`tearPlan`), each of radius 0.15 of the length (3 to 6 cm,
4.5 for 30 cm), 16 cm deep, going in square to the line towards his spine, and a gash down the whole line (radius 0.7 of a
crater's) that joins them into one opening. Why not three overlapping craters: the wound list merges craters closer than 0.92
of their radii and 8 mm (`WoundBook`), which would pull them into one round hole; a third of 30 cm apart at 4.5 cm they stay
three, and the gash (which never merges) bridges the 1 cm between them. The opening runs 0.29 m for a 0.3 m line. Then the
guts hang out of it (`eviscerate`, as an opened belly's), six pieces (five meat, one viscera) thrown along `damage.dir` and out
of the wound at 2.5 to 5 m/s, a fan, a spray and the wall splatter along the blade's way, and the wound soaks and runs down
him (`bleedWound` tier 2). With `DevFlags.torsoRules` it marks his trunk opened, so a later round does not blow it out again.
**It never tears the waist:** it cuts nothing off and calls nothing in the damage model. And the damage model's own waist
tear (`tearsWaist`, `enemies/blast.ts`) is a shotgun's point-blank pellet rule only: `type === 'pellet'` and a force of 100 or
more, so a 15 N·s katana kill in the belly (`slash` or `melee`) is false whatever the roll (`katana.test.ts`). The energy
blade (or a body burnt through): the lips burnt (three burn marks), sparks, embers and a light, no guts, no blood.

**The cut throat** (`Gore.throatSpray(char, dir, { beats, reach, vaporize })`). From the front of his neck (0.35 of the
way from the neck bone to the head, out by the neck's radius): `beats` (3) beats `period` 0.2 s apart, so all three inside
0.6 s, strengths 1, 0.7 and 0.48. Each beat is a wide flat fan of drops (16 at full, ±0.62 rad across, ±0.06 up and down) at
the speed that lands the first beat's furthest drop `reach` (1.2 m) out over the floor under the drops' own gravity
(`launchSpeed`, `BloodTuning.dropletGravity`), each next beat slower by the square root of its strength; five `bloodJet`s
across the fan and a `bloodSpray` draw it. The first beat adds a mist, a sheet on any wall within 2.5 m along it, the drops'
line on the floor out along it (`castOff`), and the arterial rope (`SpurtField.start` on the neck bone, 2.5 s, power 1.25),
which goes on from the ragdoll because it rides the bone. **Hands at his throat:** at each beat, a hand within 14 cm of the
wound (whatever posed it: the scene's `HANDS_THROAT` with `clutchWound`) makes it squeeze out between the fingers: four narrow
jets at ±0.14 and ±0.42 rad in place of the fan, at 0.6 of the strength, and the rope at 0.6 of its power. Measured by the
hands' bones rather than by `clutchWound`, so the order the scene calls them in does not matter and `clutchWound` is not
touched. The wound soaks and runs down his front (`bleedWound` tier 3, without a second rope). `vaporize` (the energy
blade; the plan's contract had no flag for it, so `opts.vaporize` was added): sparks and embers on the same beats, a light
on the first and a burn mark, no blood at all (no smoke: `fx.smoke` at this size drew a grey box round his head). A body burnt through puffs ash.

**The pulse** (`throatSpray(char, dir, { pulse: true })`, 2026-12-06, the katana disarm's man left bleeding out on his knees;
owner: "squirts of blood with the heart rate, not a fan of spray"). No fan, no mist, no wall sheet, no `fx.bloodJet`
streaks. A heartbeat instead (`KatanaGoreTuning.pulse`): beats at `pulseAt(i)` (0, 0.56, 1.18, 1.85 s: `period 0.56`, each
gap `slow` 10 % longer), strengths `1, 0.7, 0.45, 0.28` (`pulseStrength`; 0 past the table). On each beat one squirt (two on
the first `twoJets` 2, the second `0.22 rad` off to alternate sides at `second 0.55` of the drops): a tight stream of drops
along one line (`drops 14` at full, `stray 0.03 rad`, speeds spread 0.55 to 1 of the beat's so they string out along the
arc), the first beat reaching `reach 0.9 m`, along the wound's line turned with his neck bone (he staggers and kneels). The
rope starts on the first beat (`rope 2.4 s`, to about his death; power `1.15`) and each later beat pushes it
(`SpurtField.pulse(id, power)`: its beat starts over at that power, so the ribbon pumps in step with the squirts). The blood
pours down his front (`Gore.pour`): three tier 3 `bleedWound` streams, the throat and two on his chest `apart 0.05 m`
either side and `below 0.07 m` under it (`KatanaGoreTuning.pour`, `soak 0.6`, `soakMost 0.09`: streaks more than a stain),
fed again on each later beat (`KatanaGore.onPulse`) so fresh runs start with each squirt; they run on the vest's front plate
as its blood film. `lastBeat.jets` counts a beat's jets for checks. Test: `katana.test.ts`, "pulse".

**A cauterized cut** (`Gore.sever` with `damage.vaporize`, the energy blade; branch `katana/engine-fix`). Treated as a body
burnt through is: dry, so no arterial rope from the stump (`SpurtField`), no stump spray, no blood trail on the piece, no
guts, an ash puff in place of the blood hit; and sparks (8, 0xffb060) and 3 embers at the stump. The executions core's
`api.sever` sets `vaporize` with the energy blade, so an energy beheading no longer spurts (`cauterize.test.ts`).

**The blood shake** (`Gore.flickLine(from, dir, length, kind)`). A cast-off line (`BloodField.castOff`, its decal `length`
across) on the floor under the middle of the line, which starts under `from` and runs `length` along `dir` made level; six
drops thrown off the point at 2.2 to 4.2 m/s. `scorch`: a strip 1 cm wide and `length` long laid 3 mm over the floor, glowing
at first, cooled by 0.7 s, gone at 2 s (`flick.scorchSeconds`), four sprays of sparks along it; four at most.

**Sounds:** none of these play any. The scene's own cues and E4's ids carry them, so nothing is heard twice.

**Measured** on a Trooper in `/?sandbox=gore&scenario=idle&arch=trooper&hold=1`, dpr 2, the RTX 4090 machine, two runs: four
planes leave 8 pieces, no re-cut refused; the frame the pieces appear on costs 5.8 and 6.0 ms with a precut (all of it placing
and spawning), 15.1 and 17.9 ms cut fresh, against 5.7 and 5.3 ms for a plain one-plane slice. With the energy blade, 0.8 to
1.3 ms. Not measured on the M1.

**Fix round** (a second agent's review of the first commit, five faults, each with its test in `katana.test.ts`, each test
failing on the first commit):

1. **A pooled body inherited the last man's effects.** The pool gives back the same instance with `Character.epoch` counted
   on; a body spawned again before gore's next frame kept his cut line, throat spray, rope and precut. Every line, spray and
   precut now records the body's epoch and goes when it no longer matches (`epochOf` in `sliced.ts`), and
   `Gore.releaseChar` drops them at once (`katana.forget`, `sliced.dropJob`), the rope's spurt stopped with them. A throat
   spray is kept on the list until its rope has run out, so it can be stopped. Dying into a ragdoll keeps them: the rope going
   on from the ragdoll is the plan's (G7).
2. **A many-plane cut's pieces drifted before their release.** Only a hold longer than the plain 0.14 s was kinematic, and
   the pieces' releases are staggered up to 0.12 s past it. Every piece of a many-plane cut is now kinematic until its own
   release (`Parting.pin`), whatever the hold.
3. **A precut was reused after his head turned.** The pose check compared bone origins, which a turn leaves where they are
   (a 45-degree head turn moved his face 11.9 cm). It now compares each bone's whole world matrix at the points its hit
   capsule reaches (both ends, out by its radius each way) and its children's joints (`poseMoved`).
4. **The rising split's slide came out at 0.42 m/s for 0.8.** `spawn` adds 0.4 of `damage.dir`, which on that plane ran
   against the slide. On the katana path that carry is kept only where it lies across both the slide and the parting, so the
   speeds asked for are the speeds along their lines, and it gives way first to the 2.5 m/s ceiling.
5. **The energy blade's pieces went past the hard cap** (44 to 53: the cap leaves burning pieces out). A many-plane cut now
   makes room under `SliceTuning.hardCap` with burning pieces counted, sinking the oldest steady pieces first, and what still
   does not fit goes as a spit of sparks or blood (`makeRoom`). The plain slice's cap is unchanged.

And the two looks: the cut line is now unlit dark red (0.3, 0.008, 0.012), 4 mm off the skin, pulled well forward in depth
(`polygonOffset` -4, -16), and runs on to a little past side on (`facing` -0.25): the lit, wet line broke into dashes on a
vest. The blood shake also lays 14 drops down its line, from under the point to `length` on, 6 to 3.5 cm.

**Still wrong:** the blood shake's line reads about 1.05 m of 1.2 from straight above beside a 1.2 m scorch rule. The 14 drops
are laid (decals 3 to 5 cm, from 0 to 1.2 m) but the decal shader draws such small clean drops too faint to see, and the
cast-off pattern fills about 88% of its decal. Bigger drops, or the cast-off given 1/0.88 of the length, are the next things
to try.

**Pictures:** a sandbox scenario's `__gore.sheet()` waits on `stage.frame`, which only counts up in a scenario with a `frame`
hook: on `idle` it never ends. Take sheets on `scenario=slice` (its own cuts are at x -2.2 to 2.2, frames 20 to 100).

### The banana peel: a cut that stops and folds open (`sliceOpts.hinge`, `reveal`, 2026-12-06)

For the katana execution that ends with one cut from his navel up through his shoulder (branch `katana/peel`). Code:
`src/gore/peel.ts` (pure pieces and the spills), `src/gore/peelBuild.ts` (the cut a stage at a time, the arms' weights and
their per-frame sum), `SliceField.cutPeel` and `hangLimbs` in `sliced.ts`, `Gore.reveal` in `gore/index.ts`.
Tests: `src/gore/peel.test.ts`. **Single player only**, as the rest of the katana slice: nothing is sent, no slow motion.
A slice with neither option is the slice as it was (no new line runs: the spin is only set by a peel, and every katana
test passes unchanged).

**For the scene builders: the options.** On `DamageInfo.sliceOpts` (`contracts.ts`), beside `hold`, `part`, `slide`:

| Option | Fields | What it does |
|---|---|---|
| `hinge` | `true`, or `{ at?: Vector3; angle?: number; spin?: number }` | The cut stops at its low end and he comes apart as **three** pieces: the base (hips and legs) and two tops, held to the base there, that fold out from the cut. `at`: the low end of the cut, a world point (default: his trunk's line at the kill point's height, kept between his spine bone and chest bone, moved onto the plane). `angle`: how far each top may fold out, radians (default 2.0, 0.2 to 2.6). `spin`: each top's outward turn as it lets go, rad/s (default 0.9, 0 to 5; the hinge's motor sets the pace after that). `more` is not used with it. `hold` works as before (the pieces are held still, then let go together). |
| `reveal` | `true` | The cut torn open: the skin's lip along both cut edges turned out 2.2 cm (fading over 6 cm back), his ribs cut through (his real insides; rows of bone discs on a body with none, below), a fountain out of the opened belly, the stomach and liver falling out either side and a lung out of the chest, five lumps of meat along the cut, a loop of gut sagging out of the belly over his thighs (a strand from the top with his head hung to the floor as a pole, and was dropped). Each top bleeds from its cut face as any cut piece does (`stumpSpray`); a spurt rope on a top was tried and whipped round with it as long red bars. Works on a plain katana slice too (without `hinge`: the lowest piece is the "belly"). |

The kill's own point and normal are the cut's plane, as for any slice. For the plane the owner described (navel up and out
through a trapezius), the normal is square to the navel-to-shoulder line and holds his front-to-back line:
`normal = (trap - navel).normalize().cross(forward)`. **Which half keeps what:** a plane from his navel to his *right*
trapezius passes between his neck and his right shoulder, so his head goes with his *left* arm and his right arm with the
other top. For the head and his right arm on one half, end the cut at his *left* trapezius (`trap=L` in the sandbox).

**From a scene:** `KillSpec` (`enemies/outpost/executions/scene.ts`) has `hinge?: true | { at?: VictimPoint; angle?;
spin? }` and `reveal?: boolean`; `kill()` turns `at` into a world point on him and passes both on in `sliceOpts`.
**Prepare it:** `api.precut([killPlane], { hinge, reveal })` (the same `hinge` and `reveal` as the kill, and only the kill's
own plane) after his last move, at least 4 frames before the kill; gore: `precut(char, planes, sliceOpts, vaporize)`.

**Why three pieces.** A plane is endless: one from his navel to his shoulder goes on down through a leg, which splits him
lengthwise to the floor. So a peel is two cuts of his baked body: across his waist through the hinge (square to his trunk:
hips to neck), which takes off the base, then the kill's plane through the rest only. A forearm or hand hanging below the
waist is put back on the top it belongs to, and leg gear stays on the base, by the region of the nearest bone's hit capsule
(`regionNear`, `peelSideOf`); the parts of each are joined into one piece (`mergeSides`). The kill's plane runs on past
him too, so an arm held out in front (a rifle's grip) is cut by it: an arm's pieces go whole with the top that has its
shoulder, so neither top shows a stump at the elbow.

**The hinge.** Each top is held to the base by one Rapier revolute joint, about the line the two planes meet on, at a
point out from the hinge's centre towards that top's side: half way to the top's middle, at least 2 cm, at most 0.9 of his
spine's hit radius. Out from the centre, the inner edges part first and the cut opens like a book. At the outer edge of
the waist (the first try) the top with his head, whose middle is near his spine, had its weight inside its pivot and was
held shut by it until the whole of him went over. **The axis is tilted towards the camera** (`PeelTuning.toward` 0.9: the
turn about his trunk's up that swings each cut face round towards the camera, from the hinge, level; his front with no
camera), so the cut opens towards the player, not edge-on to him: in first person the faces go from side on to a dot of
0.34 and 0.56 with the way to the camera in 0.67 s (test body), then turn away as his legs go over. Limits: 0.12 rad closed past where it was cut to `angle` open. **Rapier does not read limits off a
revolute `JointData`**: they are set on the joint (`setLimits`); outward is positive about the axis used. Each top lets go
turning out at `spin` and moving with that turn about its pivot (so the joint has nothing to correct), the base with 0.3 of
the blade's level direction. **Heavy:** each hinge's velocity motor (`configureMotorVelocity`) holds the fold to `angle`
over `foldSeconds` (1.05), factor `foldStrength` (1000: above about that it holds the pace whatever the piece weighs), so a
top is 90% open 0.84 to 0.91 s after it lets go. Damping the pieces' turn (even 10) changed almost nothing: most of a fold
about an off-centre pivot is the piece falling; the two tops touch the world and loose pieces but not each other (they meet along the cut).

**Loose arms.** Each top's arm hangs on two bodies of its own: an upper arm and a forearm (with the hand), each a capsule
on its bone's hit capsule as he was cut, a ball joint at the shoulder (no limits: an arm can swing through its own top's
trunk) and a revolute elbow within the rig's 0 to 2.4 rad bend from the bend he had, touching the world only, angular
damping 1.2. Held still with the top, let go with it at the speed its turn gives them. The top's mesh is not skinned, so
the arm's vertices are weighed when it is cut (`weighLimb`: surface distance to the upper arm, the forearm and hand, and
his trunk's five capsules, shared softly over 1.5 cm, 3% the least kept; about 500 vertices an arm on the test body) and
placed each frame from the two bodies' poses (`deformLimb`: linear blend, positions, normals and the skin turn
`aSkinQuat`, written in place, no allocation). Not with the energy blade (the pieces burn away in a second) nor on a
machine. The arms go (joints first) when their top is frozen, and the arm stays where it last hung.

**Caps and clean-up.** One hinge a body (a body is sliced once); 4 hinges alive at once (`PeelTuning.maxHinges`), the
oldest letting its pieces go free. The joints leave the world before either piece's body does (`freeze`, which every
removal, sinking, the cap and `clear` go through), so no handle is left dangling; a peel's pieces are frozen together once
all lie calm (or at the 7 s limit). Its guts hang from the pieces and go with them. A prepared peel goes with his body
(given back, burnt away, a 6 s wait, or another cut), as a precut does. The piece cap is the halves' as always.

**The energy blade** (`vaporize`): no blood, no organs, no guts, no loose arms. Sparks along the cut and both ways out of
it, embers, a flash; the tops' burn (`sear`) glows along the kill's diagonal, and they burn away as any energy-cut piece,
the hinge with them. The base burns from a plane 50 m off it (`Parting.seam: false`), so its hidden waist cut shows no
glowing line: only the diagonal glows. A body burnt through: embers only. A machine: sparks, no ribs, no turned lip.

**Cost** (a Trooper, `/?sandbox=gore&scenario=peel&arch=trooper&precut=1`, the RTX 4090 machine, `gore.slice`'s own time).
Cut fresh in the kill's frame: 112, 125 and 146 ms (the bake 20 to 27, the waist 29 to 37, the split 33 to 45, the arms 20
to 22). Prepared with `precut`: 14.1, 14.2 and 15.6 ms on the kill's frame (placing the pieces, their hulls, the joints, the
arm bodies, the spills), against 7.5 to 10.6 ms for a plain one-plane katana slice from its precut in the same runs. The
four stages then land on the four frames from the precut on: 15 to 50 ms each, so the precut is a hitch of its own on
those frames (a plain precut plane is about 4 ms a frame).

**With the real insides** (merge of the katana real-insides slice, branch `katana-exec-insides`, 2026-12-06). A peel now cuts
his posed skeleton and organs (`Character.bakeInteriorPose`, `cutInterior`) as a plain katana slice does, so both cut faces
show real ribs, spine, lungs and bowel instead of flat caps and the `ribCrossings()` discs (those stay only for a body with
no insides: TestDummy, `?sliceinsides=0`). `PeelBuild` (`peelBuild.ts`) has six stages after the bake, one a frame from a
precut: [0] the waist, closed (a plane cannot re-cut an open face, and the tops are cut again); [1] the same waist again with
`CavityOptions`, only its lower side kept: the base's opened belly; [2] his insides baked (on the kill's plane, his arms'
bones left out by skin weight, `withoutBones`: the arms hang loose and bend, and an inside that did not bend would poke
through) and cut at the waist for the base, the rest (whole triangles above the waist) kept for the tops; [3] the kill's
plane through the top with `CavityOptions`; [4] his insides cut on it (world plane, the pieces' world origins), the pieces and
their insides joined (`mergeSides` keeps the lining group, `mergeInteriors` the skull's groups), the lip turned out (outer
shell only); [5] the arms. Without insides (machine, energy blade, TestDummy) [1] and [2] are skipped and [4] runs with [3]:
three frames, as before. **A real body's diagonal never closes one outline** (its gear and shoulder break it into open
chains: the Trooper's gives a dozen; it was so before the merge, and the faces were open holes), so a top with insides is
lined as a cavity anyway (`lineCavity`: the BackSide wet lining over its skin), and the faces read as an opened chest.
**One set of organs:** a revealed kill throws its stomach, liver and one lung (`revealCut`) and plans none of the slice's own
spill (`planSliceSpill`, `Gore.spillSlice` never fire for it); those three are left out of his insides
(`revealedOrgans`). The belly's gut loop stays on the base and is hung coiled (`HangOptions { coiled, payOut: 0.26,
spillDir, spillSpeed: PeelTuning.gutSpill, inwardDir }`), so it unspools out of the opened belly. **No ragdoll fight:** the
tops are spawned with no `ragPrep` and are never scheduled or handed to a `Rag` (`update`), even one given a `ragPrep`.

**The gut tear opens his belly, it does not cut him in two** (the owner, 2026-12-06: "the gut slash is not supposed to cut
him in half ... then his legs just sit there"). Since the peel was built the waist plane cut him through, and the base (hips
and legs) was one rigid block the tops hung on: it stood in its crouch about 2 s after the kill, then tipped over stiff (the
same with `?sliceinsides=0`, so not the insides merge; the merge made it plain by opening the base's waist as a whole
cross-section through his back and spine). Now: the base is baked skinned (`PeelBuild`, `bakePose(false, true)`, the waist
cuts `keepSkinning`, `PeelParts.weights`) and spawned with a `ragPrep`; `PeelTuning.stand` (0.7 s) after he is let go, while
the tops fold open over his standing legs as approved, it is handed to a `Rag` (knees buckle) and he goes down as one body.
The tops' revolute hinges cannot be moved onto a ragdoll body (they assume both bodies as made), so the base's old body stays
as the **hub** (`Half.hub`, `weldHub`): touching nothing, half its weight (`HUB_WEIGHT`; at a thousandth the hinges stretched
40 cm), welded to the ragdoll's pelvis by a fixed joint. The base's unskinned insides ride its hips bone (`hipsInterior`).
`peelCalm` waits for the base's ragdoll, so no top freezes in the air at its fold limit. The base's waist face opens only in
front of his spine (`CavityOptions.closeBehind`, a line `PeelTuning.spineLine` from his bones' line): behind it the plain open
rim's inner outline is filled with meat (`closeBehindLine` in cut.ts), his insides behind the line stop `PeelTuning.spineGap` short of the waist (`withoutBehind`),
and the waist's bone discs are his limbs' only, so nothing shows his spine cut. Tests in `peelInsides.test.ts` ("the gut
tear opens his belly"): no piece but the base reaches his knees, the base is a ragdoll with both hinges on the hub (welded
within 3 cm, hinges within 5 cm through the fall), he and both tops end on the ground, no insides cut behind the line and
meat over his spine's place. Tests: `src/gore/peelInsides.test.ts` (a real husk). Cost (Trooper, sandbox `peel&precut=1`, shared
machine, 4 runs): the kill frame 10.9 to 21.3 ms with insides against 9.0 to 18.5 without; the precut's stages 7 to 26 ms each.

**A katana execution's one-plane cut** (`cutKatana`, `sliceOpts` with `hold`/`part`, the rising split and the spin cut) has his
insides too (`katanaInsides`, `CutJob.insides`): the plane cut with `CavityOptions`, his insides cut on it, the halves lined,
and the slice's spill fired when they part; no rag handoff, so the scene's hold and parting stand as tuned. Revealed: no
spill of its own, as the peel. Several planes (`more`) stay flat. The beheading (`api.sever('head')`) makes no slice.

**Still wrong:** the precut's stages are 15 to 50 ms frames of their own before the kill (the waist and the split are each a
whole cut of a body; they could be split finer, by triangles a frame). A loose arm has no shoulder limits and can swing
through its own trunk. The tops' hulls stay as cut, so a swung arm does not touch the floor with its piece's hull (its own
capsules do). The cut faces turn towards the camera while they open, then away as his legs go over (backwards on the test
body).

**Fix round** (a second agent's review of f416b35f3, five faults, each with its test in `peel.test.ts`, "review fix
round", each failing before):

1. **A precut peel's waist could be the wrong one.** It was taken when the kill's plane and `hinge.at` matched, but a default
   hinge moves with the kill point along the plane: a kill 12 cm along it joined the pieces 11 cm above their waist cut. The
   precut is now taken only when its hinge centre is within 1 cm and its up within 2 degrees of the kill's.
2. **A stage could read a pose he was not baked in.** The stages read his bones (the arm's joints, the bones a plane crosses),
   and the pose was checked only at the kill: a forearm bent while the precut worked, and put back, left the arm's bodies
   bent and the wrist 40 cm off. Each stage now checks his pose against the bake first; moved, the build fails and the kill
   cuts him afresh.
3. **Energy peels went past the hard cap** (45 of 44 with fifteen at once): the cap check after them left burning pieces
   out. A peel now makes room for its three pieces first, burning pieces counted (`roomFor`): the oldest steady pieces
   sink, then the oldest burning ones go at once as ash.
4. **Culled pieces hid the new ones from the reveal.** The pieces were returned as the list from where it stood before the
   cap, which may take older pieces out of it: 27 culled pieces left the next peel handing the reveal one piece of three, and
   no fountain. A peel returns its own three; the many-plane cut returns its pieces as taken before the cap.
5. **A revealed precut had no rib discs** (2,892 cap indices against 6,924 fresh): the ribs were added only to a fresh cut.
   `precut` with `sliceOpts.reveal` now adds them (`CutJob.ribs`), and a kill takes a precut only when both agree.

**Pictures:** `/?sandbox=gore&scenario=peel&arch=trooper&hold=1` cuts one man at frame 20 (`trap=L`, `energy=1`, `hinge=0`,
`reveal=0` change it; `precut=1` prepares it from frame 12 with him held still, and `window.__peelMs` has the kill frame's
time and the stages'); take a sheet with `__gore.sheet([...], 4)`.

## Breaks dealt by hand: a limp arm, a bone end out of an elbow, a tunnel through a head (2026-12-05)

`src/gore/breaks.ts` (`BreakGore`, owned by `Gore` as `gore.breaks`) and `src/gore/limpArm.ts` (`LimpArm`), built for the
bone spear execution (`docs/notes/executions.md`, "The bone spear") as pieces any later scene can call. Tests:
`breaks.test.ts` (11), `limpArm.test.ts` (13). **Single player only**: nothing is sent and nothing in co-op calls them. No
sounds: the scene's cues carry them. In `gore/index.ts` it is six lines: the field and its construction, `breaks.update(dt)`
after the katana's (so after every ragdoll has posed its body), `breaks.forget(char)` in `releaseChar`, `breaks.clear()`.

| Call | What |
|---|---|
| `breaks.arm(char, 'L' \| 'R')` | His arm taken over from the pose it is in: a `LimpArm`, one of four (a fifth taken at once gives the oldest back). The caller poses it each frame (`grip`, `update`) after his animation, and gives it back with `breaks.drop(arm)` |
| `breaks.compound(char, side, dir)` | The elbow broken open: `char.fracture(forearm, 'hyper')` (his ragdoll's elbow then has no limit), a jagged bone end on the forearm bone pointing away from the hand (13 cm at 1.85 m, until the body is reset), the skin torn to the bone round it (`openPatch`, 4.2 cm), a splinter, two lumps, flecks and blood along `dir`. Returns the bone end's length |
| `breaks.tunnel(char, from, dir, radius?, also?)` | A tunnel through his head from a point on his face: `Character.boreThrough` with a clean edge and a steep wall (below). What he wears on his head (`shedHeadgear`, and `also`: plates the caller knows are fitted there) is hidden and a copy of each flies the way the blow went and comes to rest (four at most, gone after 14 s). Skull, brain, flecks, a fan, a sheet behind and a spray out of the far side; a little back out of his face; both ends drip. The head is not burst and not cut off |
| `breaks.thread(char, arm, from, dir, depth, mouth = true)` | His forearm stays in that tunnel: the elbow `depth` in from his face, the wrist out in front, the upper arm drawn to the mouth of the hole (`mouth` false: to the elbow where it is, inside his head. The broken end of an upper arm shows its bone where the skin is torn, and at the mouth that bone stands in front of his face). Kept in his head bone's frame and laid again every frame, alive or as a ragdoll, until his head or that arm comes off or the body is reused |
| `breaks.lay(arm)` | Lays a threaded arm in its hole again now: for a man still posed by his animation, whose head moves after gore's own frame (a scene that holds him up on it calls this as each frame is drawn) |

**The arm** (`LimpArm`): three points, the shoulder (where his body has it that frame), the elbow and the wrist, found each
frame, then the two bones laid along them. `grip(wrist, elbow?, via?)` says what holds it; `breakShaft(jolt?)` and
`breakElbow(hyper, jolt?)` what is broken; `back` which way the point of the elbow faces (the scene turns the arm over with
it); `maxStretch` caps how long a broken upper arm is drawn (1.9 of its length unless a scene sets it lower; `asked` is what
the pose wanted, and past the cap the skin at the elbow takes up the rest); `settle()` leaves a pose of whole lengths in the
bones' own turns for a ragdoll to start from, and `settle(true)` the arm straight down at his side (for one drawn somewhere a
ragdoll's own arm could not start from: through his own head). `damping` and `slackMax` are the arm's own (the tuning's 7 a second and 1.1 when
taken): a scene that wants the break seen turns the first down and the second up, and `jolt(v)` shoves the elbow (a flop).

| Held | Broken | The elbow |
|---|---|---|
| wrist | nothing | worked out from the two lengths, bent toward `pole`; past its reach, straight |
| wrist | the upper arm | a weight on the forearm: gravity 19, damping 7 a second; the upper arm 0.8 to 1.1 of its length when nothing forces it, drawn 0.55 to 1.9 with the wrist held, thinner as it stretches (to 0.74 across) |
| wrist | the elbow too | as above, and at least `hyper` the wrong way: on the side away from `back` |
| nothing | either | elbow and wrist hang from the shoulder and swing, kept out of his trunk (a capsule, 15 cm) |
| wrist and elbow | | exactly on that line (a spear) |
| and `via` | | the upper arm reaches for `via`, and the skin at the elbow stretches between the two (an arm jammed through something narrow) |

A stretch along a bone is not a position, turn and scale, so the upper arm's and the forearm's matrices are written directly
and `matrixAutoUpdate` is off on those two bones while the arm is taken. It is back on at `release()`, which `breaks` calls
when the body's epoch changes or it leaves the scene (checked every frame), from `Gore.releaseChar`, and at `clear`.

**The tunnel and the bore.** A head shot in play still bursts a head, and `boresBone` still keeps a round's bore off the head
and neck: only this scripted call bores one. `boreThrough` took two changes (`characters/Character.ts`, `anatomy/open.ts`,
`anatomy/glsl.ts`), neither of which moves any bore a round makes:

- `ragged` is its last argument (0 clean to 1 torn; a round's 0.6 if left out). The tunnel asks for 0.22.
- A bore's depth may be over 1, to `DEPTH_MOST` 2 (`OpenBook.write`; a patch's and a band's still stop at 1). The shader
  caps what it gives at 1, so a depth over 1 only makes the wall steeper: at 1 a 6.5 cm bore is open right through only in
  its middle 4 cm, at 1.8 nearly to its edge. Measured on a Trooper: the wall behind him shows through a hole in his head.
- Radius 6.5 cm at 1.85 m: 13 cm across in a head 20 cm wide.

**The helmet is a prop** and a bore cuts skin, not props: bored with the helmet on, the face opened red and nothing showed
through. So the tunnel knocks the headgear off first.

**Threaded forearm floor collision (2026-12-06).** `breaks.thread` used to place the forearm strictly in `head.matrixWorld`
local space with no world collision, so a ragdoll ending face-down or on its side drove the hand, forearm, or bone spike
into the floor (up to ~15 cm). `BreakGore` now keeps the threaded forearm and head physically above `CG.World`:

- Attaches a real `CG.Ragdoll -> CG.World` Rapier capsule collider directly onto the ragdoll's `head` body (`syncCollider`,
  detached on `drop`/`forget`/`clear`), spanning from the hand tip (`frontExt`) through the skull to the compound bone-spike
  tip (`backExt`, radius `foreArm` collider radius, `0.02 kg`, friction `0.6`, restitution `0.05`) so the forearm supports
  and deflects the head on floors and walls.
- Enables Rapier CCD (`enableCcd(true)`) on the `head`, `upperArm`, and `foreArm` ragdoll bodies so fast ram velocities
  cannot tunnel through the floor.
- Runs a `CG.World` raycast floor-clearance pass (`clearFloor`, `preserveForeLength`) in `pose()` across wrist, elbow, via,
  hand hit-capsule tip, and bone-spike tip as a belt-and-suspenders guard, sliding along the tunnel line first and lifting
  residual penetration while preserving exact `arm.foreLength`.
- `boneSpear.ts` restores a top-heavy backward fall right after `api.killNow(KILL_SPEC)` (head/chest/spine back with
  backward pitch `angvel`, legs held under him) so standing and kneeling bodies land naturally on their back or side with
  the forearm-through-face legible.
- Tests: `breaks.test.ts` (15, +4 real-ragdoll face-down / back-down / sideways floor-clearance & collider-detachment tests)
  and `boneSpear.test.ts` (23, +2 real-physics standing and kneeling 4 s settling tests verifying every bone, forearm, hand,
  and bone spike stay `>= -1 cm`).

## Katana cuts: the neck, the joints, the stab hole, the gash along the blade (2026-12-06)

Branch `katana-cuts`. Four owner requests. Switches: `?stabhole=0` (`DevFlags.stabHole`) and `?bladegash=0`
(`DevFlags.bladeGash`) put back the stab's and the slash's wounds of before. The routing and the shake have no switch.

**Where a killing cut goes** (`gore/cutRoute.ts`, `routeCut`, pure, `cutRoute.test.ts`; applied in `DamageModel.kill`,
`enemies/damage.ts`, `routeKatana`). A katana kill that carries a slice plane (any `sword*` source, type `slash`, not the
energy blade, not an execution's `sliceOpts`, not a machine or a boss, on the 17-bone humanoid rig) is routed before the slice:

| Rule | Numbers (metres on a 1.85 m body, scaled by height) |
|---|---|
| The plane crosses the line hips, spine, chest, neck, head, top of the head inside the neck band: **the head comes off** (`sever(head)`, `katana_behead`, the head flies whole) and he dies as a body, not as a head shot | from 6 cm under the neck joint to 8 cm over it (`CUT_ROUTE.neckBelow`, `neckAbove`) |
| A beheading takes no shoulder: a level swipe that clips the tops of the shoulders (4.5 cm under the neck joint) is the neck's | |
| The plane crosses a limb within the margin of one of its joints (shoulder, elbow, wrist, hip, knee, ankle; along the bone, from where it crosses): **that limb comes off there** by the normal cut (`DamageModel.sever`: torn stump, blood, `katana_sever`), the joint nearest the body if two are near | 8 cm (`CUT_ROUTE.joint`) |
| Whatever is left for the plane (the trunk under the neck band, the head over it, the collarbone or pelvis away from the joint, a limb crossed far from its joints on a part that stays on) is **today's slice**; a plane that crosses nothing is a slice too | |

So the elbow and the belly in one cut is both: the forearm by the normal cut, then the slice, and the slice never makes a
second forearm (`SliceField.crossings` and the bake already leave out what is off). Measured on the Test Range (real swings,
`KAT=joints`): a gunner's right hand at the wrist with the trunk sliced; a trooper's left forearm and right hand across the
belly with the trunk sliced; both shins at the knees, no slice; a husk's right arm at the shoulder, no slice; a husk's two
forearms at the elbows with the belly sliced. Flat swipes at neck height (`KAT=neck`) behead three troopers in three swings.

**Co-op.** The host routes: its cuts go out as `sever` events ahead of the `kill`, and a kill with nothing left to slice
clears `slicePlaneNormal`, so the kill's wire carries no slice bit. A guest shown the host's kill does not route again
(`KillFacts.guess` is unset there). A guest playing its own sure kill ahead of the host (`foretell`) routes on its own copy
(`cutFor` cuts without telling anyone; the host's later `sever` events find the body gone). Matrix rows `sword-neck`
(level cut through the neck from the shooter's own strike) and `sword-combined` (level at the elbows across the belly): the
same parts off and the trunk sliced on every screen, host and guest firing.

**Armour the cut goes through bursts** (owner, 2026-12-06, branch `katana-armor-break`; `gore/armourCut.ts`, `armourCut`,
pure, `armourCut.test.ts`; applied in `DamageModel.routeKatana` / `cutArmour`, `enemies/damage.ts`). On the same katana kills
as the routing above (the chain, the cleave, the tornado, the flying slash's far hits; the stabs and the flurry carry no plane;
not the energy blade, whose kill is not routed), right after `routeCut` and before any cut is made:

- Each plate still on him (`Enemy.plates`: vest, back plate, belly plate, sleeves, thigh plates, the helmet, his own worn helmet
  prop) is its mesh's geometry box where the mesh sits now. The plane crosses it when the box straddles the plane with 15 % of
  each half-size trimmed off (`ARMOUR_CUT.inset`), so a plane that only grazes the rim leaves it.
- Only what the cut takes counts: when the route slices, every plate the plane crosses; a beheading or a limb taken with no
  slice, only plates on the head or on the limbs that come off. So a neck cut under the helmet leaves it on the head that
  flies (the worn helmet's box starts 1 cm above the top of the neck band, 3.3 cm with the trim), and a level neck swipe that
  clips a shoulder plate leaves the shoulder and its plate.
- Each crossed plate breaks by the plates' own break (`shootOff`: sparks, ring, `armor_plate_off`, `PlateDebris.launch`), always
  shattering into its shards (chance 1) and thrown along the blade's push (`d.dir`) rather than back up a round's line. His
  `armor` drops by what the plate had. Breaking first means a severed head or limb carries no copy of a plate that went
  (`SeveredPart.pose` clones only props still on their bone).
- **The blow meets only a plate its plane touches.** Before this, a katana blow met plates by region like a round
  (`plateFor`): the helmet covers the region `head`, and the neck's bone is in that region, so the neck cut (which `Melee`
  aims 3 cm up the neck, square to the neck-to-head line) wore the helmet and broke it before the kill. That is what the last
  agent saw as katana cuts "knocking the plate off". Now, on the same routed katana hits (killing or not), the plate `plateFor`
  picks is passed over when the cut's plane does not touch its box (`bladeMeets`, no rim trimmed off), so the neck cut goes in
  under the helmet (the worn helmet's box starts 5 cm above that cut: `armourCut.test.ts`). A plate the blow did meet and
  break on the way is spent and is not broken twice.

Measured on the Test Range (`KAT=plates tools/scripts/katana-clip.mjs`, troopers in the rifleman's carrier and helmet, 2.2 m
off): a flat cut through the carrier (cut at 1.27 m) bursts it and leaves the helmet; a flat cut across the belly (1.0 m, under
the carrier's bottom edge at 1.10 m) leaves it on; a flat neck cut beheads him and the head flies with its helmet on (no
plate sound); a flat cut through the helmet (1.66 m) bursts the helmet only; swing 1's steep cut bursts the carrier, and the
helmet too when it lands through the head. One `armor_plate_off` a plate broken.

Co-op: the host decides. `enemy:armourCut` (the mask, bit i for plate i, and each plate's bone) goes out as `plates`, a
`fact`, ahead of the cut's `sever` events and the `kill`; a guest bursts the same plates on its copy
(`DamageModel.armourCutShown`). A guest's copy of an outpost soldier wears only his helmet (`net/world/replicas.ts` fits
`[HELMET]` whatever his kit), so the guest matches by bone (`matchPlates`): the helmet is found, the carrier it does not wear
is skipped. A guest playing its own sure kill ahead of the host bursts its own copy's plates; the host's `plates` then finds
them gone. Matrix row `sword-armor-break`.

**The stab hole** (`gore/stabHole.ts`, `Gore.stabHole`, `WoundPlanner.stabSlot`; `stabHole.test.ts`). A katana thrust
(`sword_stab`, the flurry's `sword_flurry`) that lands on a trunk bone (hips, spine, chest), or since 2026-12-06 an arm or a
leg (`isStabBone`: owner, "Make sure you're poking holes in the forearm. I noticed it was doing slash damage onto the forearms
and not holes"; a stab there had fallen through to the plain slash gash), living or killing:

- On a limb the hole is the limb's size (`stabScale`: its hit radius over 9 cm, at least 0.4 of the trunk's): a Trooper's
  forearm 3.3 by 1.7 cm, his upper arm 4.1 by 2.1. Its far end is where the blade leaves that limb, not the trunk behind it
  (`Gore.limbExit`). It counts toward the same twelve a body. Measured (Test Range, one stab at a standing Trooper's forearm,
  and at his thigh, 1.2 m): 2 openings, 2 wounds (the slot and its exit), no gash, each.

- **Through both (arm into torso, 2026-12-06, branch `katana-flurry-arm`).** When a flurry stab's line (`flD`, from the eye to
  its `trunkAim` spot) crosses an arm (`upperArmL/R`, `foreArmL/R`, skipping severed bones; `stabArmCrossing` in `stabHole.ts`)
  before reaching the torso, the blade goes through both: it bores an arm-sized hole at that crossing along the same line plus
  the torso hole behind it, on living enemies (`Melee.strike`) and held corpses (`Melee.heldStab`). A single stab (`sword_stab`)
  that hits an arm checks the line onward for the torso (`stabTrunkBehind`, within `STAB_THROUGH_REACH` 0.75 m) and bores both
  there too. Both holes bleed normally. Katana thrust `push` follows the blade's own line (`flD` / `forward` / `ray`), so both
  holes share one straight axis.
- The skin and what he wears are opened in a slot along the blade's edge (the world's up, square to the blade): a puncture
  (`WoundKind.hole`) where it went in, 6 cm tall and 3 cm wide (`STAB_HOLE.slot`), and an exit (`WoundKind.exit`) where the
  blade's line leaves his hit capsule, 6.8 by 3.6 cm (`STAB_HOLE.exit`), both drawn long so their sides are straight and their
  ends pointed. Not gashes: a gash keeps the meat under it (it is a cut), which closed both ends of the tunnel.
- Between them two bores side by side (`Character.boreThrough`, a 1.5 cm radius each, 1.5 cm either side of the middle, a
  clean edge `ragged` 0.15 where a round's is 0.6), so from in front along the blade the wall behind him shows through.
- Every stab pokes its own hole (owner, 2026-12-06: "Every stab needs to poke a hole. I noticed only 1 hole spawned"). Only
  one landing within 1.2 cm of a hole already there (the very same slot) opens no new one (`StabBook`, `STAB_HOLE.same`; it
  was 4.5 cm, and two holes a body at most, so a flurry with no push-back, all six stabs on one spot, drew one). A body keeps
  twelve (`STAB_HOLE.perBody`, raised from 8 so a flurry crossing an arm into the torso fits all 12 holes); a 13th closes the
  oldest's two bores (each hole's bores carry its number, `boreThrough`'s `tag`, `OpenBook.removeTag`, `Character.closeOpenings`).
  Each takes two of the body's openings, 32 since then (`MAX_OPENS`, was 24 — leaves 8 openings headroom for other wounds, bone
  texture rows 401/1024; the shaders loop only to a body's own count), and two of its 32 wounds.
- The flurry's six go into six places on his trunk (`FLURRY_SPREAD`): a loose cluster over the lower chest and the belly round
  his chest bone, right and left by turns, at least 7.2 cm apart square to the eye (7.0 cm measured on his body, the spine's
  frame, from 1.2 m), placed on the front of the trunk whatever is in front of it (`Melee.trunkAim`), on the bone at its height,
  with any arm crossing bored along the same line (`stabArmCrossing`). Stabs into the body held on the blade after a kill are
  hits on the dead (`Gore.damageCorpse`, which bores a stab hole too: `stabSink.ts` `stabCorpse`, no push, nothing cut off),
  told to the teammates (`melee:fx` `stab`, with the bone and optional living `uid` on wire `u`) so their copy of the body takes
  the same holes: `stabLivingAt` on a living `uid`, or into the body their hold has on the blade (`StabHold.heldBody`, the last
  it held once the hold lets go), with `stabCorpseAt` searching `ADOPT_DROP` when a secondary stab arrives after a kill and
  before `hold`, and a stab that comes while seeking waiting in `Watcher.stabsWaiting` (capacity 12, raised from 6). Measured on
  the Test Range (Trooper at 1.3 m, arm facing player `yaw = 1.15`, `stabHole` timed): 5 of 6 stabs crossed the right arm,
  making 4 distinct arm holes (2 upper arm, 2 forearm; the 5th re-bled an existing forearm slot within 1.2 cm) and 6 torso holes
  (10 holes, 20 openings). Cost across 11 `stabHole` calls in 0.6 s: 0.2–2.7 ms/hole (median 0.4 ms; 0.3–5.2 ms, median 0.5 ms
  while recording screencast), 0.2–3.1 ms/frame (median 0.7 ms; 0.4–6.1 ms, median 1.1 ms while recording; 0.4–1.3 ms/frame
  after the session's first hole; worst flurry frame dt 28.6 ms non-recording / 47.5 ms while recording, median 16.5 ms). The
  first hole of a session previously cost 4.7–6.3 ms because the soak's ragged-edge table (65,536 texels of noise) was built
  then; it is built in `BloodSurfacePool`'s constructor now.
- Both ends bleed from their lower point (`bleedWound` tier 2, 16 s, the soak 0.4 of a plain wound's so the streaks show more
  than a stain), and on a kill the pull-out (`stabSink.ts` `pullFx`) adds a gush out of the hole and five drops off its lip.
- The stab's own splat is smaller (Melee: `bloodHit` 0.45 at the entry, the spray from 30 cm out along the blade). When the
  ray to the swing's contact misses a narrow waist, the crosshair's own line finds the bone.
- Co-op: the primary hit is drawn from the hit each screen already gets (source, bone, point, line), and any secondary
  through-both hole (arm crossing on a flurry, or torso behind an arm on a single stab) is sent as `melee:fx` `stab` carrying
  the enemy `uid` (`u` on wire). Matrix rows `sword-stab-hole`, `sword-flurry-holes` and `sword-flurry-hold` (host and guest):
  all 14 sword rows × both sides, 368/368 checks passed. The matrix's guests wait for exactly the case's bodies before the
  shooter aims (a man a case left standing could still be on a guest's screen, and was aimed at).

**The gash along the blade** (`gore/bladeGash.ts`, `bladeLine`, `WoundPlanner.katanaGash`, `Gore.gashBleed`;
`bladeGash.test.ts`). A katana edge hit that carries its swing's plane (every slash and combo move but the stabs) leaves one
gash where that plane crosses the skin facing the blade: from the struck point a ray along the blade's view (projected into
the plane) every 1.5 cm each way along the line, stopping where the body ends, where the surface jumps more than 6 cm (an arm
across the chest is its own), past 9 cm deeper than the struck point (the body turned away), on another limb, or at 22.5 cm
(45 cm end to end); at least 7 cm long. One `WoundKind.gash` in the wound list on that chord (the slot follows the curve: it
is measured square to the blade's line), 2.2 to 2.5 cm open in the middle by severity (`GASH.radius`), 4.5 to 7 cm deep,
narrowing to a point at each end; its lips are pale and a little raised (`material.ts`, any gash). It bleeds from its lower
lip, a bleed every 10 cm of it (at most 4), each soaking 0.45 of a plain wound's, the middle one tier 2 on a cut over 25 cm
or of 60 damage and up. A katana gash wets nothing else of the body (`BloodField.onHit`).

**No coat of blood from the katana** (owner, 2026-12-06: after a few swings a living trooper's chest, belly and collar were
one red pattern with white scratchy streaks, and the cuts could not be seen under it). Two things made it, both gone for
every katana move (`isKatanaSource`: `sword`, `sword_stab`, `sword_flurry`, the combos; the energy blade is the same
sources), and nothing else changed for guns, blasts or fire:
- **The wear.** The scratchy pattern was the wear you can see (`docs/notes/characters.md`, "Wear you can see"): a blade's
  `cut` kind, long slanting tears to red muscle with white fibres, on the trunk up to 0.7 of the way through. `wearScaleOf`
  is 0 for the katana now (trunk, limbs and head); other blades (the Shiv) still wear.
- **The soak.** Every bleed a katana hit starts soaks only tightly round itself: `bladeSoak(source)` (`bladeGash.ts`) gives
  the gash's soak share (0.45) and `soakMost` 1.6 cm (`GASH.soakMost`; the stab hole's ends 2 cm, `STAB_HOLE.soakMost`), the
  farthest the soak ever reaches from the bleed (`BleedWoundOptions.soakMost`, `surfaceBlood.ts`). The body having bled a
  lot no longer spreads it (`maxRadius x (1 + 1.6 bled)` is skipped), and it reaches half as far downhill as a plain soak
  near by; the streaks are the rest. That covers the gash's lip bleeds, the stab hole's two ends, a katana hit that found no
  gash, the damage model's heavy bleed at the struck point once a man is under 35% health or already bleeding
  (`damage.ts`, the one that made the coat: tier 2 or 3 at full soak every swing) and an outpost soldier's wound record
  (`enemies/wounds`). A bleed landing on one already there keeps its own share; the limit stays while every wound on it
  asked for one, or the same wound (its zone) bleeds again, as when a soldier goes mortal; a round landing on a katana's
  stain lifts it and soaks as a round's.
- Measured (`tools/scripts/katana-soak.mjs`, the Test Range, a trooper kept alive through the swings, 1.5 m off, frozen
  clock): 4 swings before, wear 0.7 on the chest and a red coat over the left half of it; after, wear 0 and the cuts with
  thin streaks under them. Tests: `surfaceBlood.test.ts` (16 tight wounds cover about a third of what 16 plain ones do, most of it streaks;
  4 cm across from a cut stays clean; a round on it spreads), `enemies/wear.test.ts` (no wear from any katana move; the heavy
  bleed is tight under the katana, full under a shotgun). The energy blade's: the glowing
seam (`KatanaGore.cutLine` with `glow`) along the plane, no blood. Crossing swings make crossing cuts. Co-op: the plane is in
every slash's hit on the wire; matrix row `sword-gash`: one gash on every screen.

**Cost** (Trooper, `/?sandbox=gore`, this machine): a stab 0.6 ms median, 6 ms on a body's first wound (setting up its
blood map, as before: 0.7 and 6.9 ms with `?stabhole=0`); a gash 0.5 ms median, 1.1 ms worst (the old fixed cut 0.1 and 0.4);
a routed kill one pass over 22 points and 4 limbs. Nothing runs per frame; the bleeds are the surface blood's own budget.

**Not built:** the parallax-occlusion decal the brief named as a fallback where the carve cannot give depth. The carve draws
on every body near enough to see a 2 cm cut; the far level of detail (60 m and more) and the far corpse batch draw no wounds
at all, as before. The katana does not strike corpses (it never has), so "hits on corpses" get no gash.

## Co-op: every screen makes its own (2026-11-18)

The host sends its damage decisions. Each screen runs the effects on its own copy of the body
(`docs/notes/coop.md`, "Gore on every screen"). What that asks of gore:

- **`wound`, `headPellets`, `sever`, `knockdown`, the deaths** are called on a guest exactly as on the host, with the host's
  severity. Ragdolls, limbs, gibs, corpses, stains and pools are each machine's own and differ in where they land.
- **`stripLimb`** is drawn on every screen from the host's strip event, including for a killing shot. Further shots
  into a corpse use that screen's body and bone positions. Bores and the worse chest come from the hits themselves
  (stage 2b, above); on a plated body a guest's own guess holds them for the host's word (`openTold`).
- **`DamageInfo.from`:** the shooter's eye when the shooter is not the local player. `gutShot` and the pellet wound's size
  (`WoundField.pellet`) measure range from it; without it they read `ctx.player.eye`, as before.
- **`damage.torso` and `damage.spill`** still carry the host's choice to the other screens (in the hit's `bits`), and `planGib`
  is seeded from the point, which is sent to the millimetre.
- **`rouse(char)`:** a living body on the floor gets up now (its `Reflex.lie` is over). A guest's copy lies for as long as the
  host's does, not by its own clock (`REPLICA_LIE`, 20 s, is only the backstop), and is roused when the host's is up.
- **Budgets** are the local machine's settings only. Nothing here reads whether it hosts.

## Contract additions

Muscles add `collapse`, `knockdown` (whose options carry `knockout`, `strength` and `roll`), `downed`, `handedBack`, `setStrength` and `LimbStrength`, and `impact`, `twitch`, `muscles` and `limp` on `RagdollOptions`, from `muscles.ts` by module augmentation. `getUp.ts` adds the optional reaction members to `CharacterAnimation`, `poseGetUpAt`, `blendFrom`, `buckleLeg` and `getUp`'s `startU` among them. `MuscleState.onLift` is a hook for tests.
The rig gains `JointDef.role`, `BoneDef.relax` and `BoneDef.collider`. `Physics` gains `OWN_BLAST`. `measureAnimVelocity`
calls an animator's optional `catchUp` first, which `HumanoidAnimator` has.

Wounds add `gore.wound`, and `wound`, `fracture`, `isFractured`, `skinMaterial`, `stress` and an optional `setLod` on `CharacterInstance`, `wound` and `isFractured` on `SeveredLimb`, and `WoundHit`. `RagSource` gains an optional `isFractured`, `Rag` gains `breakJoint`, `JointMuscle` gains `broken`.

The rest are additive, in `contracts.ts`. `PhysicsSystem`: `preStep`, `radialListeners`, `raycastInto`, `anchorBody`, `stepMs`.
`GoreSystem`: optional `velocity` on `sever` and `headshot`. `CorpseHit`: `bone`, `region`. `SeverResult`: `torso`, plus the
`TorsoHalf` interface. On the concrete `Gore`: `owns`, `blast`, `stats`, `limbCenter`.

**Held and thrown (2026-12-02, for the Bellows, `src/weapons/bellows.ts`).** Five optional members on `GoreSystem`, and one on
`PhysicsSystem`:

- `carry(target, pull, share, float)`: one frame of carrying a body by one bone. `target` is a corpse hit (a dead body or loose
  limb, by the bone the hit named) or a character gore has (dead, or down and alive: by its chest). `pull` changes that bone's
  velocity, as `tug`'s does; every other part takes `share` of the change, and `float` of gravity is taken off the chain for the
  frame. One bone alone cannot drag a body: set on a 2 kg forearm, a velocity is shared out through the joints by mass and the
  body barely moves; and the chest of a hanging body needs about 55 m/s² of lift to hold the rest up. Wakes a frozen body, keeps
  it a character (`holdUntil`) and out of the ragdoll budget's freeze while it is carried. Null once the body is gone.
- `fling(target, impulse, keep)`: the whole chain put at `impulse / mass` m/s, at most `GoreTuning.flingMax` (30), times
  `Rag.throwScale`. A round's push (`Rag.shove`) tops out at 5 m/s and a blast's at 10: this is a launch. A stumbling body leaves
  its feet, a living one's reflexes are told it is in the air, and the limbs get the kick a blast's throw gives them. The
  landing is read as any other (`Rag.pushed` is only set on the frame of the throw), so the landing sounds fire.
- `punt(origin, dir, range, cosHalf, impulse, near, edge, lift, out?)`: `fling` for every dead body and loose limb in a cone,
  the nearest few baked bodies stood up first, as `blast` does. The living (down or not) are left to the hit that reaches them.
  `out` (kicks-and-parkour plan, K2) receives the whole dead bodies it threw as corpse hits (handle, chest bone), at most 8,
  from its start; entries past the last have `handle` null, and the array is never shrunk, so a caller that keeps one allocates
  nothing once it has grown. A kick hands them to its flight tracker (`weapons/melee/kickFlight.ts`).
- `holdDown(char, on)`: an execution has hold of a body down and alive (outpost/executions). Blasts pass it by, the slide of the whole
  body stops (not the limbs' own movement), and its reflex neither fights up nor gathers until it is let go. Its floor can still go.
- `aloft(char, lie)`: a body down and alive that is held off the floor: its reflex is put back to its fall whenever it thinks it
  has landed, so it does not gather itself to get up in the hand, and `lie` is how long it lies once it does land.
- `centerOf(target, out)`: where a body gore has is.
- `PhysicsSystem.coneImpulse(origin, dir, range, cosHalf, speed)`: the same cone for what gore does not throw (gibs, organs,
  debris, sliced halves): every dynamic body in it that is not marked `OWN_BLAST` leaves at `speed`, less with distance.

`enemies/damage.ts` reads two hits of the Bellows' by source and type (`isPunt`, `isSeize`): `punt` (a man is knocked down and
flung, a kill's corpse is flung, a downed body is flung as it lies, what cannot fall is shoved) and `seize` (a liftable man goes
down limp with `Knock.lie` 30 s, to be carried).

### Bodies a kick throws (kicks-and-parkour plan, K2, 2026-12-05)

`weapons/melee/kickFlight.ts` (`KickFlight`, owned by `Kick`, 8 slots) watches every body a kick threw for 1.6 s: a man it hit
(`watch`) and each dead body its boot punted (`watchCorpse`). Its velocity is the change of `centerOf` a frame, smoothed (0.45
of each frame's into the running value), because physics takes one, two or no sub-steps in a frame and a body flying at 8 m/s
read 13, 6, 6, 12 frame by frame.

- **Bowling:** moving 7 m/s or more, it strikes each living man within 1.15 m (and 1.3 m of its height) once, at most 4 a throw:
  `bodyBowl`, type `crush`, `min(55, 25 + 2 (speed - 7))` damage, force `min(750, 400 + 40 (speed - 7))`.
- **Wall splat:** a ray from last frame's hips along the motion, the step + 0.95 m long, meets a wall (normal y under 0.35) with
  the body going 7 m/s or more into it, within 6 m of flight: once a throw, never for the knees, the sweep or the hop. The plan
  had 0.55 m: a man thrown backward goes head first, and on the range his shoulders met the wall with his hips 0.7 to 0.8 m off
  it, so no Sparta kick ever splatted. A living man takes `wallSplat` (`min(70, 30 + 2.5 (speed - 7))`, force 120, along the
  wall's inward normal) and the damage model holds him (`enemies/wallHold.ts`, on every screen). A dead body is held by the
  tracker on this screen alone, the same way. Shown: `fx.bloodHit` 1.6 and `fx.impact` 1.2 at the wall, a `blood` decal on it,
  `stomp_impact` (pitch 0.8) and `kick_impact`, 0.25 camera trauma falling to nothing at 12 m, the callout `WALL SPLAT`.
- **The hold** (`WallHolds`, `KickFlight.holdDead`): `carry` by the chest, share 0.6, 60 % of gravity off (the plan said all of
  it; then his legs, still turning from the throw, floated over his head and he hung upside down), sprung to 0.22 m off the wall
  at his hips' height + 0.3 (spring 95, damping 11) with the Bellows' lift building against the sag (70 per metre per second,
  -12 to 40). `aloft(char, 1.0)` each frame, `aloft(char, 0.9)` at the end: he slides down and lies. Dead or released, let go.
- `inTheAir(gore, char)` is the one "in the air" test `Kick` and the damage model share: gore has him down, not landed, not on
  his feet, hips 0.35 m or more over standing height (1.0 m over `groundY`).

Measured on the Test Range (`tools/scripts/kick-bodies.mjs`, direct `applyDamage` hits before `Kick` uses the tracker): a
trooper Sparta-kicked from 3.3 m off the east wall took one `wallSplat` of 31.7 (7.7 m/s in), his chest 0.02 to 0.4 m from the
hold point for 1.0 s, then lay at the wall's foot. A side kick into a file of three 4 m behind struck all three (41.5, 39.1, 37.9)
and knocked them down. A dead trooper punted with the plan's numbers (80 N s a m/s, far end 0.7) went 1.96 m for the Sparta and
4.94 m for the side kick; at 100 and 1.0 (asked of the kick's numbers, K1) 5.0 to 5.8 m and 11.6 to 11.8 m.

### Flying kick kills and the wall splat (2026-12-06)

A flying kick's kill tears the body (`weapons/melee/kickGore.ts`; numbers in docs/notes/weapons.md, "Flying kick kills tear
him apart"): reused paths only, `blowOut` (chest punched through along the kick), `headshot(..., 'burst')` on the body just
thrown, `sever` with the throw as its velocity and then `holdPart(limb, null, v)` to set the piece flying with him. Then
`enemies/kickKills.ts` watches the body 1.6 s on every screen for its blood trail (`fx.gibTrail` 0.55 every 0.06 s; at 1.3
every 0.03 s it stacked into a red cloud over a body flying straight away from the eye). On the first wall it meets at 7 m/s
or more into it — and on any lethal `wallSplat` (`enemies/damage.ts` `wallSplatDeath`) — the body **never full-gibs** (no
organ/chunk/giblet burst at any speed). Instead it paints a large speed-scaled blood splatter on the wall (`wallSplatterSize`:
~1.0 m at 10 m/s to ~2.5 m at 40+ m/s via `decals.big` `sheet` + `burst`, `decals.run`, and a short `bloodSpray`/`bloodHit`/
`bloodPuff` rebound off the wall) and deals speed-scaled extra damage to whatever the body still has (`rollSplatGore`, reusing
`gore.headshot(..., 'burst')` and `gore.sever` + `holdPart` with rebound velocity away from the wall): under 12 m/s splatter
only; 12–28 m/s one extra wound (45 % head burst if intact, else 1 remaining limb preferring the wall-side limb); 28+ m/s head
burst if intact plus 1–2 remaining limbs, or 15 % whole-body waist split (`sever(..., 'abdomen', ...)` with `burstHeadEarly`
guard in `gore/index.ts`) instead of limbs. Non-lethal wall splats on live men are unchanged. Co-op: host is authoritative
(lethal `wallSplat` carries the outcome in `kill.kg`; in-flight kick-killed bodies send `ksplat`). Rapier CCD goes on for
every part of a chain thrown at 18 m/s or more (`Rag.sweep`, off under 9 m/s): the flying knee's 60 m/s would otherwise pass a
wall in a step. `fling` takes an optional cap (default `flingMax` 30).

## Torso breaks, organs, guts and spurts

`torso.ts`, `organs.ts`, `rope.ts`, `spurt.ts`. Proposal and audit: `docs/proposals/torso-gore.md`. Sandbox:
`scenario=crack|blowout|guts|spurt|ribcage`.

| Hit or kill | What the trunk does |
|---|---|
| Any gib: a rocket, a grenade, a barrel, a shell, a round that obliterates, a frozen body, a boss's death. Four in five | **Crack**: capped pieces flying out from the trunk, **5 or 6** from a blast of force `TorsoTuning.bigFrom` (60) or more (every rocket and hand grenade; 6 for `sixShare` 0.4 of them, and always over `six` 1500), **3** from a smaller blast or anything that is not one. The whole ribcage (six fragments) bursts from where it sat, 4 organs, 5 slabs (below), 2 or 3 free strands of gut |
| The other fifth of gibs (`waistShare` 0.2) | **Waist tear**: chest and pelvis apart, liver and stomach, 3 slabs, 2 free strands of gut |
| An energetic bullet or pellet hit on the chest or belly, alive or dead | **Blow-out**. The body stays whole. The entry crater opens to the same width and depth as the exit crater. The exit tears and throws meat, two rib fragments and an organ as before. An opened belly can leave gut hanging |
| A head burst, a limb or head cut off, a partial head | **Spurt** from the stump (or the head's wound): a beating jet of blood, the Kiln's hose in blood |
| A shotgun in the belly from 4.5 m, a big round through it, a blast at belly height of 45% of health or more, alive or dead | A **loop of gut** hangs from the wound for as long as the body lasts, dragged behind when he crawls |
| A waist cut (sword, blast outcome `waist`) | A strand from each half; the top half drags its own |
| The Lance | Unchanged: it vaporizes |

Plates still on a body fly off before a gib or a killing blow-out (`DamageModel.platesOff`). Machines still scrap.

`?torsoRules=0` restores the old killing-hit rule, with its gun list, 3 m shotgun limit and smaller entry wound.
The new rule adds the damage and 0.8 times the force that reach the trunk. Pellets hitting together add in full, and
the total from earlier hits halves every 0.26 s. An opening takes 82. Two pump pellets at normal range can reach it.
A strong shot can open in one hit. A Harrow can reach it in two quick hits and an SMG in five at full rate.

Crucible bot fights, four seeds per gun and two waves per seed. Counts include openings before or at death and
openings from the same shot's remaining pellets. Each denominator counts kills by that gun.

| Gun | All kills, old → new | Trunk kills, old → new |
|---|---:|---:|
| Shotgun | 19/193 (10%) → 109/204 (53%) | 19/81 (23%) → 85/116 (73%) |
| Ultramag | 98/208 (47%) → 94/207 (45%) | 98/98 (100%) → 94/94 (100%) |
| Harrow | 0/206 (0%) → 76/207 (37%) | 0/138 (0%) → 75/129 (58%) |
| SMG | 0/207 (0%) → 14/206 (7%) | 0/94 (0%) → 14/83 (17%) |

Within 8 m, shotgun trunk openings rose from 19/37 (51%) to 46/50 (92%).

Endless Humans used two seeds per gun. Some older rows came from the audit's two-wave fights. The new runs used
one wave per seed, so each of these percentages represents only a few bodies.

| Gun | All kills, old → new | Trunk kills, old → new |
|---|---:|---:|
| Shotgun | 2/14 (14%) → 11/16 (69%) | 2/7 (29%) → 7/9 (78%) |
| Ultramag | 20/31 (65%) → 10/13 (77%) | 19/19 (100%) → 9/9 (100%) |
| Harrow | 0/15 (0%) → 9/15 (60%) | 0/13 (0%) → 8/11 (73%) |
| SMG | 0/27 (0%) → 1/14 (7%) | 0/17 (0%) → 1/6 (17%) |

**Since 2026-12-31 a trunk opens by the place, not by the total** (`torsoImpact.ts`; the figures above are the rule before). The owner: "too many torso
explosions", "you never get to see bullet holes dynamically peel away". On the old rule two Harrow rounds or four of a pistol's, anywhere on the trunk, put
one fixed crater over whatever they had done. Now each hit is booked where it landed (9.5 cm a place, 16 for a shell's pellets, six places a body, no
decay) and a place gives way at 240 of damage plus 0.8 of force (a pellet counts one and a half). How far past that it went sizes the opening: 6 to 10 cm, and
ribs and an organ leave him only when most of it has gone. Everything else is the rounds' own holes, which already tear, join and hang.

| Trooper, 30 kills a gun at 5 m (`tools/scripts/gore-audit.mjs`) | Before | Now |
|---|---:|---:|
| Harrow, Gimlet, SPRIG chests blown open | 18, 12, 7 | 0, 0, 0 |
| Shotgun, first pass of the new rule at 5 m | 27 | 6 |
| Shotgun, final rule at 2.5, 4, 6 and 9 m (20 kills each) | not taken | 16, 11, 11, 0 |
| Ultramag (now a fist-sized hole, nothing flies out) | 28 | 27 |

**Skulls break where the round went in** (`ballisticSection`, `cranial.ts`). A break was worked out from the middle of the skull and moved part of the way toward
the hit: 5 to 10 cm off as a rule, up to 12. Its axis now goes through the entry, a closed crater square on and a furrow along the round at a graze.
No bullet or pellet puts on one of the five ready-made stumps any more where the head has a fitted skull (`breakShape`); blasts, blows and heads without one still do.

**The kit.** A trunk is never cut in a fight. `Gore.warm`, called by `Game` after the characters load, borrows one instance
of each flesh humanoid archetype, hides its head and limbs (their caps close the holes), bakes it in bind pose
(`bakePose(true)`), and cuts it with five fixed planes into every way it breaks (`buildKit`: about 6 to 28 ms an archetype,
157 ms for all thirteen at load). The faces are pushed in and out along their planes so they read as torn, with bone discs
for the spine, the ring of ribs and the sternum. A gib places each piece on its chest or hips bone (`placePiece`) and throws
it as a `SliceField` half with a convex hull; the geometry is the kit's and is shared, never disposed. `SliceField.warm`
draws one piece out of sight at load, so its programs compile there.

**The ribcage** (`buildRibcage`) is twelve rib pairs, costal cartilage, the sternum and a spine section in the chest bone's
frame, every rib broken at random near each end, so the six fragments fit back together. Off-white bone, blood in patches
and at the breaks, ribs about 2 cm by 1.2 cm so they read on the floor. Scaled to the body and widened to its chest (up to
1.4 times), they spawn in place and burst; each rests on a box of 0.8 of its own bounds, so it lies on the floor, not in it.

**Loose flesh** (`buildFlesh`) includes soft, torn meat with streaks of fat and sinew, folded sections of
small bowel and bone splinters with red marrow at the break. A broken trunk throws six small pieces of
meat (3 to 10 cm, most near 3), leaving the ribs and organs visible.

**Guts** use 11 Verlet points per strand, drawn together as one tube mesh (`RopeField`). At human scale
the loose guide is 1.15 m long and a two-ended guide is about 63 cm. The rendered tube doubles back across
the guide in overlapping folds. A belly opening pays out over 0.22 s from two seats 11.5 cm apart.
The narrower small bowel continues into a short, pouched colon on the return side. A burst assigns the
colon to one strand. Loose fragments use the same small bowel surface (`bowel.ts`).
A loose strand probes the floor under several points each frame, lies for 30 s and shrinks away.
Before and after solving, a strand bursts at its last good position if any
link exceeds 2.8 times its rest length or the whole strand exceeds 1.55 times its fully extended length.
Invalid coordinates and sudden anchor jumps over 75 cm also break it.

Sleeping strands and snags check their support every half second. If the prop or body underneath goes away,
they fall again. Settled chunks check for support a few at a time each frame. Loose limbs and sliced pieces
that run out of simulation time in midair sink away. Deliberately pinned pieces can stay suspended.

**Spurts** (`SpurtField`) fire globs at 34 a second that fall under gravity, drawn by `fx.bloodHose` (`HoseLayer` with
`BLOOD_HOSE`, 7-float `BLOOD_STRIDE` carrying per-glob pulse `push` while leaving the Kiln's 6-float path untouched). The
blood rope uses a `MaterialLibrary`-patched `MeshStandardMaterial` lit by the real room `LightVolume`, moon shadow, dynamic
lights and fog, so it darkens in tunnels and catches bright arterial scarlet in lit rooms (`uThin` `(0.42, 0.012, 0.012)` on
thin edges/necks/tips, `uCore` `(0.14, 0.003, 0.004)` in thick slug cores, backlit rim translucency, real-light wet specular
highlight, clamped under the bloom knee). Each glob records `push = heartbeat(phase) × power × pressure`, driving
`bloodHoseWidth` so systolic beats swell into fat slugs with thin necks (`>= 1.8x` ratio), tapering to ~40% width over the
first ~3 cm at the wound with semicircular rounded caps at both ends. On each strong beat `fx.bloodJetMist` emits one faint
short mist puff at the wound; at pulse tears, aged tips and underside arc dribble, `fx.bloodJetDrop` (`src/fx/recipes/jetDrops.ts`)
sheds ~8–20 real arterial drops/s per full-pressure jet (hard-capped at `SpurtTuning.maxDropsPerFrame = 8` per frame) that
fly, land and stain. Both raycast hits (`raysPerFrame = 20`) and interpolated floor crossings feed a unified stroke joiner:
consecutive landings within `<= 0.5 m` and `<= 0.2 s` on the same surface merge into one stretched `'arc'`/`'trail'` mark
(`BloodField.bleedStroke`, width from pressure, capped at `<= 15 marks/s`, zero landings dropped unmarked), so a sweeping jet
paints a continuous line back to the body; landings lingering within `<= 15 cm` on a floor for `> 0.4 s` start a growing
`BloodField.pool`, and fresh blood landing in the same `SOAK_CELL` re-wets dried decals older than 15 s.

**On the floor** (playtest, 2026-11-16: "they clip through the floor"). Measured in live Crucible waves at eye height on
concrete, raised metal, stairs and the grate, standing and lying bodies: no piece, strand or trunk piece ever ended under
the physics floor or fell through a concrete one, before or after. What hid them: trunk pieces, organs and ribs thrown at the
full gib launch (to 15 m/s) scattered 8 to 12 m, small and dark on a dark floor; meat and organs went after 14 s; and 7% of the
Crucible's floor is drawn 2 to 30 cm above its collider (rubber mats, steel plates, kerbs: a world issue, not fixed here),
which swallows what lands there. Now: trunk pieces, organs and ribs fly at most `TorsoTuning.pieceSpeed` (7 m/s) and land
near; organs and ribs lie twice the meat's linger; pieces, organs and ribs glow faintly in their own colour; every gore body
has CCD; nothing starts below the floor under the gib (`ChunkField.floor`, the trunk pieces lifted by their lowest corner);
chunks and organs rest on boxes from their own shape; trunk pieces' hulls take each piece's extreme points; halves past the cap
sink only after 8 s in sight (`minShown`, hard cap 44). Strands find the floor under each point in turn and ride a radius
above it, are 4 cm thick, paler, faintly lit and lie 30 s. The jet stains whatever it meets through its unified landing stroke
joiner (20 rays a frame across all spurts plus floor crossings, `<= 15 marks/s` per spurt, lingering floor hits spawning a pool).

**What breaks a trunk (the gore update's G1, 2026-11-19).** The break used to be chosen by force over a line of 420, and a
blast's force on a body is `0.875 x impulse x radius x falloff`: 73 to 84 for a rocket's fireball, 65 to 74 for a grenade's,
46 to 74 for a barrel's. No weapon reached it, so every rocket kill was the waist tear and the crack was never seen. `planGib`
now chooses by what killed him and reads only what crosses the wire with the kill (the point, the source, the type, the force
rounded to a tenth), so every co-op screen makes the same plan. `torso.test.ts` checks every blast in the game from the
weapon tables, and `gibs.test.ts` that a rocket's kill really leaves the pieces.

**How the pieces leave (G2, `GibThrow` in `index.ts`).** The owner's rule: the fireball is not touched, the pieces are thrown
with force out of it, and nothing floats (every piece falls at the world's 19 m/s²). A rocket's fireball is about 3 m wide
and 2.5 m tall for 0.2 s with dark smoke in its place to 0.8 s, and at the old 3 to 7 m/s everything had landed inside it by
0.5 s. Now each piece heads out from the trunk's middle and on with the blast (`along` 0.3 of its heading is the blast's;
turned up to `fan` 1.1 rad either way; the small meat goes all round) and up hard:

| Piece | Out, m/s | Up, m/s | |
|---|---|---|---|
| trunk piece | 2.5 to 5.5 | 7.5 to 10.5 | spin to 10 rad/s |
| waist-tear half | 2.5 to 4 | 5 to 7.5 | a body's worth of weight each |
| limb, head | 2.5 to 6 | 6.5 to 10 | times the tempo dial's `throwScale` |
| ribcage fragment | 2.5 to 6.5 | 6 to 10.5 | |
| organ | 2.5 to 6 | 6.5 to 11 | |
| slab | 2.5 to 7 | 6.5 to 11 | |
| meat, viscera, bone | 1.5 to 8 | 3 to 11 | |
| loose gut | 2.5 to 6 | 6 to 9.5 | |

All times `power`, the square root of the kill's force over 80 kept to 0.85 to 1.35 (a rocket about 1, a boss the most). The
blast's direction is now the killing damage's own (`damage.dir`): `gib`'s `center` is the body's own middle on most calls and
said nothing of it, so before this everything went "up from the middle". Measured on the Test Range, a rocket at a Trooper's
feet: every trunk piece, limb and loose piece still in the air at 0.6 s (two trunk pieces and three limbs at 0.6 s before,
none at 0.8 s), trunk pieces down between 0.9 and 1.2 s, the middle piece 4.5 m from the blast and the furthest 8 m.
`?gibthrow=0` or the dev panel's "Gibs thrown out of the blast" puts the old launch back.

**A burst thrown one way (`gibCone.ts`).** A kill whose `damage.source` appears in `GIB_CONES` (currently `execute_spearHand`) replaces the all-round `GibThrow` launch with a directed cone along the blow's floor heading (`coneThrow`). Each piece blends `cone.along` (0.85) of the blow's direction with `1 - cone.along` straight out from the trunk's middle, fans by at most `cone.fan` (0.42 rad) either way, flies out fast and low (`speed` per `ConeClass`: 6–9 m/s out and 2–4 m/s up for trunk pieces, up to 6–13 m/s out for meat, with `lift` 3 m/s per metre of height above or below the trunk's middle), and spins limbs at `cone.spin` (6–14 rad/s); blood clouds, jets and loose guts follow the same heading lifted by `cone.rise` (0.35). `Gore.gib` records the burst in `coneLog` (`pieces`, `limbs`, `trunk`, `slowest`, `widest`, `flat`) and takes the `source` string that already crosses the co-op wire, while `GibThrow`, `planGib`, `TorsoTuning` and every blast burst remain unchanged.

**The blood a piece trails (`trail.ts`).** A ribbon behind every trunk piece, limb (a gib's and one shot off a living man),
organ and slab while it flies faster than 2.2 m/s in its first 1.3 s: a chain of 7 globs left in its path every 0.05 s that
keep 0.3 of its speed and fall, drawn as one wet rope from the piece back along where it has been by the arterial spurts'
layer (`fx.bloodHose`; `SpurtField` appends the ribbons to its chain, and the layer takes 640 chain points where it took
256). 48 ribbons at once, the oldest given to the next piece. Meat of 5 cm and over and rib fragments leave strands instead
(`fx.gibTrail`, 5 a frame over everything). This, more than the pieces themselves, is what reads from 6 to 15 m: red arcs
out of the fire, each ending in a piece.

**Slabs (`slabs.ts`).** Between the trunk's pieces (2 to 27 litres) and the lumps of meat (a tenth of a litre) nothing was
the size of a forearm. A slab is a patch of the archetype's own skin and suit lifted off its trunk at load (six sites: both
sides of the chest, a shoulder blade, a flank, the belly, the small of the back), 25 to 33 cm long and 15 to 20 wide, the
skin's triangles split twice, cut to a torn, lobed outline, with a smooth lumpy layer of muscle 6 cm thick under it (in
bands, sinew streaks), and a lip where a line of fat shows under the skin. 1 to 3 litres each on a Trooper. One geometry in
two groups (the skin's material, the cut face's), drawn as instances by `ChunkField.register`, `SlabTuning.perShape` (6) of
each shape of each archetype in the world; a mesh is drawn once at load so its programs compile there, then only while one
of its pieces exists. A crack throws 5, a waist tear 3, a gib past the frame's full ones 2. Building them adds 10 to 20 ms
an archetype to the kit at load.

**Torn faces** (the cut face's material, `SliceField.cap`): roughness 0.22, full clearcoat and a breath of their own red
(`emissive 0x2c0406`), so they catch the light and are never black on a dark floor. The sword's cut shares it.

**The first gib.** On the Linux machine the first gib's call is 15 to 25 ms against about 3 for the rest, before and after
this work (first use of the limb pool and the code paths, not a shader). The slab meshes and the blood rope compile at load:
no program is compiled in the frame after the first gib (two were, the slabs' instanced skin and cut face, until
`ChunkField.register` waited for its own materials' draw and not a depth pass's). Probe: `tools/scripts/gib-cost.mjs`.

**The volume audit (the gore update, 2026-11-19).** The owner's rule: "the amount of gibs spawned by a destruction should
more or less match in size the destroyed part". Every way a body or a part of one is destroyed, on a Trooper on the Test
Range, litres removed against litres of pieces thrown (`tools/scripts/gib-seq.mjs` reports them: trunk pieces, slabs,
limb parts and loose pieces by their meshes' volume, whole limbs by their hit capsules, which run about 1.5 times the mesh).
His trunk is 48.5 litres, an arm 8.5 by capsule (5.8 by mesh), a leg 21.4 (14.2), the head and neck 11.3.

| Destruction | Removed | Thrown before | Thrown now | In the air at 0.6 s, before and now |
|---|---|---|---|---|
| Whole body burst: rocket, grenade, barrel, shell, a rocket's direct hit | trunk 48.5, limbs and head 82.6 | trunk 48.5 in 2 pieces, no ribs, 2 organs; **limbs 41 to 71**: a third of the limbs went as the forearm or shin alone and the upper arm or thigh was deleted | trunk 41 to 46 in 3 to 6 pieces, and 9 to 26 more in the ribcage, 4 organs, 5 slabs and meat; **limbs 71.1 every time** (whole, or in two real pieces at the lower joint when the limb budget has room) | 1 trunk piece of 2, 3 limbs of 5, 3 loose of 11; all 5 trunk pieces, 7 limbs of 7, 22 loose of 24 |
| A round that obliterates (the Trommel), a frozen body shattering | the same | the same, limbs 41 to 54 | trunk 46 in 3 pieces, ribs, organs, slabs; limbs 71.1 | as above |
| A body already cut at the waist, burst (the legs) | pelvis 14.7, legs | the legs, and **nothing of the pelvis** but 13 lumps | the kit's pelvis piece, the legs, one belly organ, no ribcage | |
| Head burst | head about 8.5 (its hit sphere) | 3.6: cranium in 3 shells, jaw in 2, brain in 2, 2 eyes, meat. The shells are thin, and together they are the size of the head | unchanged: it already tiles the head it came from | 4 of 12; unchanged |
| Partial head wound | part of the head | a baked partial head stays on the neck; 2 shells, half a brain, meat | unchanged | |
| Head off whole, a limb cut off, a waist cut, a blade's slice | the part | the part itself, real and whole (the slice: 129 litres in, 129 out in 4 halves) | unchanged | |
| A loose arm destroyed outright | 5.8 (mesh) | 5.2 as six lumps of meat and bone: the volume was there, the arm was not | **6.0: the arm in its four pieces** (two of the upper arm, the forearm, the hand with its wrist), cut from his own arm at load, and scraps | |
| A loose leg destroyed outright | 14.2 (mesh) | **4.5**, six lumps | **13.6: two pieces of thigh, the shin, the boot with a shin in it**, and scraps | |
| A top half (the crawler) destroyed | about 45 | **about 5**, six lumps | 31 as the chest's two pieces, and 17 more: ribs, lung and heart, the head's kit, both arms in their pieces; its guts drop free | |
| A shotgun's or a big round's blow-out | a crater in a body that stays | 3.0: meat, 2 rib fragments, an organ | the same pieces, the organ half as big again (4 to 7) | |
| The Lance, the energy blade's halves | everything | nothing, by design: it vaporizes | unchanged | |
| A machine (drone, skitter) | its hull, and its limbs | its limbs, and 12 scraps of 3 to 8 cm: the hull itself was nowhere | **its limbs, its hull in four pieces that fit together** (`buildWreck`, below), and 7 scraps | |

What is seen in the half second after is the launch's work (G2, above): before, most of it was on the floor inside the
fireball by then. The checks are in `gibs.test.ts` (a rocket's kill on real Rapier) and `ragdoll.test.ts` (a gib throws 5
to 7 limbs, never fewer than five). The table's numbers are the Trooper's; every archetype is below.

**The audit, every archetype (the fit pass, 2026-11-19).** One of each on the Test Range with a point of health left and
a rocket at its feet (`GIB=kill tools/scripts/gib-seq.mjs`, `GIB_ID` each in turn; the bosses with `GIB=killboss`, which
watches their own ten-second death). Litres: the kit and what is thrown as trunk pieces by mesh, limbs by their hit
capsules (about 1.5 times their mesh), the rest by mesh.

| Archetype | Trunk kit | Thrown as trunk pieces | Limbs, of the body's | Organs, ribs, slabs, meat | Loose gut |
|---|---|---|---|---|---|
| Husk | 34.0 | 34.2 in 5 | 59.3 of 59.2 | 15.8, 1.4, 7.7, 3.5 | 12.5 |
| Trooper | 41.2 | 43.2 in 5 | 71.1 of 71.1 | 18.5, 1.4, 5.9, 3.4 | 12.5 |
| Gunner | 94.8 | 96.2 in 5 | 100.0 of 100.0 | 13.2, 2.6, 7.4, 3.4 | 9.4 |
| Brute | 194.5 | 194.5 in 6 | 274.4 of 274.4 | 24.2, 7.0, 20.6, 3.9 | 15.2 |
| Stalker | 51.4 | 50.8 in 5 | 65.7 of 65.7 | 17.2, 1.7, 5.5, 4.4 | 9.9 |
| Rocketeer | 52.0 | 53.4 in 5 | 85.9 of 85.9 | 12.9, 2.0, 5.6, 10.2 | 13.3 |
| Sniper | 48.6 | 51.3 in 5 | 75.5 of 75.5 | 15.0, 1.9, **0.6**, 2.5 | 11.1 |
| Riot | 79.4 | 81.6 in 5 | 119.6 of 119.6 | 18.2, 3.6, 6.8, 4.3 | 14.9 |
| Leaper | 23.6 | 24.0 in 5 | 46.9 of 47.0 | 10.0, 1.2, 4.2, 3.2 | 11.1 |
| Bomber | 42.0 | 43.9 in 5 | 64.8 of 64.8 | 14.2, 1.3, 4.5, 3.4 | 11.8 |
| Burner | 74.9 | 78.9 in 5 | 109.6 of 109.6 | 12.7, 3.0, 7.8, 1.2 | 9.4 |
| Warden | 198.8 | 201.8 in 5 | 114.1 of 114.2 | 22.3, 3.6, 6.7, 2.1 | 31.9 |
| Juggernaut (boss) | 720.6 (waist) | 720.6 in 2 | 907.3 of 907.4 | 68.2 together | 42.5 |
| Skitter (machine) | hull 31.3 | 31.3 in 4 (was nothing) | every leg and the head (was 31.9 of 44.4) | 1.1 of scrap | |
| Drone (machine) | hull 48.8 | 48.8 in 4 (was nothing) | 92.7 of 92.8 | 1.0 of scrap | |
| Titan (boss, a machine) | hull 1,225 | 1,225 in 4 (was nothing) | 7,360 of 7,360 | 0.9 of scrap | |

What it found, and what was done:

- **Every flesh archetype adds up**: each trunk leaves as its own kit (the pieces come to the kit's volume, a few
  percent over where their torn faces are pushed out), and every limb leaves. Nothing was wrong there.
- **The machines' hulls were deleted**: fixed, `buildWreck` (above). **A skitter also lost two of its six legs** two
  bursts in three: its middle legs hang on what the humanoid list of limbs calls forearms, which a burst threw only when
  the dice split an "arm" in two. A machine's limbs are now thrown by bone, every one (`gibs.test.ts`).
- **The Sniper's slabs are scraps** (0.05 to 1.0 litre each, where a Trooper's are 0.6 to 2.8): a slab is the biggest
  island of trunk skin under its patch, and the Sniper's trunk is cut into many small islands (pouches, the cloak). Its
  burst still adds up without them (trunk, limbs, 15 litres of organs). Not fixed: it wants a slab that can span islands.
- **The bosses** die by their own sequence and burst at the end of it through the same `gib` (5 s in for the
  Juggernaut, 8 s for the Titan). The Juggernaut adds up as any flesh body does. **The Titan is a machine, and its hull
  was deleted** like the drone's: 1,225 litres of it gone, its six limbs and twelve scraps all that was left of the
  biggest thing in the game. It breaks into its hull's four pieces now.

**A machine's hull (`buildWreck` in `torso.ts`, `Gore.breakHull`).** The skitter and the drone have no trunk kit: no
flesh, no ribs. Their hull is cut at load like any kit, with every limb that leaves on its own folded away: in two
across its longest side and each half again across its next longest, the planes tilted and the breaks jagged, so four
closed pieces that fit together (`gibs.test.ts`: their volume is the hull's within 15%). A burst throws them as trunk
pieces are thrown (`SliceField.throwWreck`: the hull's own skin, a broken face of dark burnt metal and not of meat, a
trail of sparks, nothing pooling under it), and a round into one sparks. They count as trunk pieces in the caps.

**Limb parts (`buildLimb` in `torso.ts`, `Gore.cutLimbs`).** Each flesh humanoid's four limbs are cut at load into four
capped pieces each, as the trunk's kit is: the limb is every triangle of "trunk and this limb" that is not in "trunk alone"
(the armpit's skin joins an arm to the chest, so it cannot be found as an island), closed 6 cm below its joint (10 for a
leg), then cut at the middle of its upper part, just past the elbow or knee, and the middle of its lower part. They are
`ChunkField` kinds like the slabs (`part:<archetype>:<limb>:<n>`, 4 of each in the world), thrown from where each part of
the loose limb lies when it is destroyed (`burstLimb`). **Cost: 270 ms at load for all thirteen archetypes** on the Linux
machine (five bakes and three cuts a limb), on top of the kits' 160 and the slabs' 150 to 250.

**Free guts (`rope.ts`).** The owner: "on obliteration the guts should detach from the body and drape over the environment
or be thrown from explosions". Every burst now throws its strands free (2 or 3 for a crack, 2 for a waist tear; none hangs
off the pelvis's piece any more), at 2.5 to 6 m/s out and 6 to 9.5 up like the rest; guts already hanging out of a man when
he bursts, or out of a top half when it is destroyed, are let go and thrown too (`RopeField.drop(owner, velocity)`), where
they used to go with the body. A thrown strand's lead end leaves faster than its tail (0.55 to 1.45 of the throw along its length), so it strings out in
flight and comes down laid across what is there; as a coil it landed in a heap, and a heap drapes over nothing. A loose
strand **drapes**: each point rides the top of whatever is under it, as before, and
now a point that comes down on something standing `snagStep` (0.3 m) or more over the floor beside it (a ledge, a rail, a
crate, a parapet) is **caught** there, two points a strand at most, and the rest hangs off it; in flight two points a frame
are tested along their own step, so a strand thrown at a wall slaps it, wets it (`bleedAt`) and slides down. **A loose
strand lies on the dead as on anything else** (`DRAPE_ON` in `rope.ts`: its floor rays meet the world and `CG.Ragdoll`,
which is every body at rest by its fixed capsules, and a ragdoll or a trunk piece still moving); a heap 0.3 m or more
over the floor beside it catches a strand as a ledge does. A strand still hanging out of a body finds only the world.
Guts spilling from a living or dying man are unchanged.

**Organs you notice (`OrganTuning` in `chunks.ts`).** Half as big again (lung 15 cm, liver 14, stomach 11.7, heart 9),
brighter and wetter (roughness 0.1, a stronger glow, redder liver and heart). Each is soft: what it loses in speed on
landing goes into a spring (`stiff` 620, `damp` 11: about four beats a second, three or four of them) that squashes it
along the world's up and spreads it, whichever way it lies; at rest it sags a fifth flatter over half a second; it quivers
when a piece lands within 1.3 m; a player who walks into it kicks it along (within 0.5 m, at 0.9 of his speed and a little
aside, once every half second); and one **stepped on** (the feet within 20 cm of it and moving) or **shot** (it is in
`raycastCorpses`, so every gun that can hit a corpse can hit it) **bursts**: a splat on the floor, a puff, four scraps, a
squelch. Bursting is how an organ leaves the world: one whose slot is wanted bursts where it lies too. **The organ a
blow-out throws is gone from the chest it came out of** (`Character.takeOrgan`): the lung on the side the round left by,
the heart, the liver or the stomach. Each has a number in what is under the skin (`Organ` in `anatomy/build.ts`, above
the part in the vertex's code, as a shard has its joint), and the body's texels say which have gone, a bit each, in a
spare channel of fire's second texel (no texel spent: 5 are still free). It goes with a baked body's snapshot and with
a top half cut from the body, and ends at reset.

**Over the cap on moving pieces** (`ChunkTuning.maxBodies`, 72: three full gibs are exactly that), the oldest piece in
flight used to give its body up and stop where it was, which with pieces thrown high for a second was in mid-air, for good.
It now flies on without a body (`ChunkField.ghost`): along its own arc under the world's gravity to the floor under it,
bouncing off nothing, and rests there. `gibs.test.ts` bursts eight at once and finds nothing left above 0.6 m.

**Caps.** Organs: lung 16, liver, heart and stomach 10 each; ribcage fragments 12 of each kind, all inside `ChunkTuning.maxBodies`
(72 live bodies), oldest first. Trunk pieces count as halves (`SliceTuning.maxHalves`, 20 live, now shared with the sword).
Guts 14 strands, spurts 8, oldest given back. Past `TorsoTuning.fullPerFrame` (3) gibs in one frame a gib is three pieces, two
organs, a strand and no ribcage.

**Co-op.** The host's gore writes its choice on the damage before the events go out: `damage.torso` on a gib or blow-out,
`damage.spill` on the hit that hung the guts. A guest's replay honours them, and the rest of the plan is seeded from the
damage's point and source (`planGib`), so a guest throws the same pieces, organs, ribs and strands.

**Measured** (Crucible, wave 1, three gibs forced through the kill path and a rocket blast every 0.8 s, 24 s, dpr 2 at
1440x900, A/B against the old burst in the same build, two runs each, load from other agents high): gib call p50 9 to 10 ms
against 6 to 8, first gib of a run 42 to 72 ms against 43 to 50 (after the polish pass, two runs: p50 7.3 and 10.2 ms, first
48 and 57 ms); gore update p50 0.3 ms against 0.1, p95 1.6 to 2.0 against
1.3 to 1.6; frame p50 19.8 to 21.9 ms against 17.3 to 21.4, inside the run-to-run spread; draw calls peak +45 to +75.

## Wounds

`wounds.ts`, `WoundPlanner`: what a hit leaves on a body. How it is drawn is in `docs/notes/characters.md`. `DamageModel.apply` calls `gore.wound` the moment the health comes off, so a killing shot marks the body too, and `damageCorpse` does the same for the dead. Severity is the share of the body's health the hit took. A corpse counts as 100 health.

| Hit | Leaves |
|---|---|
| SMG (and the Buzzsaw, with `?slot8=old`) | 1.25 cm hole. Stays in a trunk. Through a limb, a small exit |
| Trommel, the 7.62 mm rotary cannon (source `buzzsaw`) | 3 cm crater, 8.5 cm exit, 11 cm deep: two thirds of the autocannon's. Works a limb toward breaking at 2 a point of damage, so one round breaks a joint. Its burst's fragments carry no bone and leave no mark |
| Piledriver | 1.8 cm hole and a torn 7.5 cm exit. Breaks at 2.2 a point |
| Judge | 1.45 cm hole, and a torn 5.5 cm exit on the far side of the capsule, as the ray leaves it |
| Stakegun, Lance | Bigger of the same |
| Autocannon | 4.5 cm crater, 11.5 cm exit, 13 cm deep |
| Shotgun | Up to 4.7 cm of crater per pellet close in, 1.15 cm holes by 10 m. Within 11 cm of each other at point blank they merge, so one shell leaves one crater |
| Rocket, grenade, anything `explosive` | Opens the trunk on the side facing the blast, up to 18.5 cm across and 15 cm deep, with a burn round it and 3 to 9 shrapnel holes. Arms held in front do not stop it. Under 16% of health it only burns and peppers |
| Sword | A gash 8.5 to 20 cm long along the line where the blade's plane meets the skin, about 1 cm wide |
| Fire | A burn patch on whatever the flame reached. Nothing removed. Whole-body burning is `setBurn`, unchanged |
| Melee, crush | Bruising, and a strain on the limb |
| Anything on a machine | Dents. No interior exists, and a Titan counts |

**Wear you can see (2026-11-19).** Beside the wounds a hit leaves, a limb's skin is torn through to muscle and then bone as its health pool is spent, so a player can see which limb is about to come off: `docs/notes/characters.md`, "Wear you can see". The damage model writes it (`enemies/damage.ts` `showWear`); gore neither reads nor writes it.

Breaking: each hit on a limb adds `damage x breaks` to `char.stress` for that joint, and past `breakAt` (60, times size squared) it goes. One Judge round breaks a forearm, a shotgun takes three close pellets, and an SMG about seven rounds. A forearm or shin hit snaps the elbow or knee the wrong way. An upper arm or thigh hit kills the shoulder or hip. Either way a hole opens and a bone end comes out through it. A blast strains whichever limbs its shrapnel found. `updateMaim` counts a broken limb as lost for the AI, except that a broken leg never takes `legs` to 0, because crawling needs a body the animator can see has lost them.

**Gore setting.** Low paints and opens nothing and breaks nothing. Full is as tuned. Excessive cuts 25% wider and limbs go 1.5 times sooner. How much stays on the floor is the "Mess" setting's (see "The mess that stays"). Written from `applyGore` in `ui/settings.ts`.

## Tuning

| Knob | File | What it does |
|---|---|---|
| `WoundTuning`, `BITES` | `wounds.ts` | Gore level, what breaks a limb, pellet range and merging, each weapon's wound. A new weapon id needs a row or it bites like the SMG: the Harrow has the Judge's, the Rivet the SMG's, the Sabot the Lance's |
| `SHREDS`, `shredOf` | `wounds.ts` | Guns that shred rather than punch (the Tacker): its own `SHRED` bite over the small-arm line (skin wear round every hole, tier 2 ooze), a blood puff and spray floor (`blood.ts` `hitPuff`), bloodiness a round, and a bleed share (`enemies/damage.ts` `bleedShare`). docs/notes/weapons.md, the Tacker. |
| `GoreTuning` | `index.ts` | Caps, what the ragdoll budget may freeze and when, settle speed and time, sink, heartbeat, hit-stop, a headshot's twitch, whole-body share and lift of a hit, limb share of force, gib launch, corpse limb health, crawl time |
| `MuscleTuning` | `muscles.ts` | Everything in the muscle layer: ligaments, the knee's stop, resting pose, impact spin, collapse timing and how much of the trunk it holds up, twitching, jolts and how they and a blast's spin come down with mass |
| `FlinchSprings`, `flinchSize` | `HumanoidAnimator.ts`, `damage.ts` | The living flinch: the springs it rides on, and its size from the share of health a hit took |
| `ReflexTuning` | `reflex.ts` | A living body off its feet: strength by phase, when it counts as landed, how it braces and how the brace gives, how much of the arms' weight they carry in a fall, how long a thrown body guards its face, a knockout, and fighting up: how far, how hard, the lift and its cap, when it is up, how often a hurt body gives out (`giveOut`, the one knob for that) and what knocks it back down |
| `relax`, `role`, `collider` | `rig.ts` | Resting pose per joint, what each joint is for, and what a bone rests on where that is not its hit capsule |
| `RagTuning` | `rag.ts` | The tempo dial (`gravityScale`) and when a body killed in the air takes it, joint damping, death tone, hard limit strength and fade-in, rest damping, collider slimming, heel feet, speed clamps (one impulse on one body, a blast, a shove), blast lift, how far a broken joint opens |
| `swingShape()` | `rag.ts` | Asymmetric hip and shoulder reach |
| `BloodTuning` | `blood.ts` | Rays per frame (24), droplet and pool caps, smear spacing, the queued stains' speed, bleeders (32), drops (6) and sprays (6) a frame, how much wetter a hit makes a body |
| `ChunkTuning` | `chunks.ts` | Slots per kind, live bodies (72), linger, bounce |
| `SliceTuning` | `sliced.ts` | Hold before the halves part, slide speed, half cap |
| `CrawlTuning` | `crawl.ts` | Stroke time, reach, haul, lift |

## Blood that stays

`blood.ts`, `BloodField`, which `Gore` holds as `this.blood`. FX draws blood in the air; this decides where blood is left. The new parts
(2026-11-16), for anyone in gore who wants to leave blood:

```ts
blood.bleedAt(point, normal, amount);           // blood on a surface now, no ray: amount 1 is a hand-sized stain; a big one on a wall runs
blood.drip(point, velocity?, size?);            // one drop that falls and leaves a spot. False when the frame's 6 drops are spent
blood.bleed(bone, worldPoint, seconds, every?, owner?);  // a wound that drips for `seconds`, pinned to `bone`, slowing as it clots
blood.onHit(char, damage, severity, bone?, point?);      // what a round leaves outside a body; Gore calls it, see below
```

- `bleed` is the drip emitter: the point is kept in the bone's frame, so drops follow the body as it moves, falls and lies. `every` is the
  seconds between drops at first (0.4); they come up to three times slower and smaller as the wound ages. It stops by itself when `owner`
  (pass `char.root`) leaves the scene or is hidden. 32 at once, the oldest taken. Drops are `fx.bloodDrip`, a strand that lands as a stain,
  and all callers share `dripsPerFrame` (6), so a pile of bodies costs what six drops do.
- `bleedAt` puts a stain of `0.12 + 0.3 sqrt(amount)` m (quad edge) straight onto the surface. On a wall `decals.splat` grows a run down
  from it once it is 0.16 m or more. Use it where something wet touches a surface: a stump on the floor, an organ against a wall.
- `onHit` runs on every round into a living body (`Gore.wound`) and into the dead (`damageCorpse`), never on machines. It fires
  `fx.bloodSpray` at the hit along the shot with the round's `hitWeight` (`sprayOf`: bullets and pellets by weight, a blast radial, nothing
  for fire, shock or blades), makes the body wetter (`setBloodiness`, +0.1 and 1.1 times the share of health a hit took), and starts a
  dripping wound on the bone for 4 to 17 s. A shotgun's pellets on one body within 50 ms are one spray and one wound; they only add wet.
  `spraysPerFrame` (6) keeps a grenade into a crowd from spraying off every body.
- A co-op guest gets all of it from the wound event alone: `net/world.ts` calls `gore.wound` for each `hit`, which is all `onHit` needs. No
  extra traffic.
- Flying meat drips (`chunks.ts`): every piece but scrap and bone, three drops a second for its first 2.5 s, from the same budget.
- Wet bodies run: the skin shader stretches each wound's stain further down the body with bloodiness, to three times as far at 1, broken
  into rivulets (`op2RunWet` in `characters/anatomy/glsl.ts`, the stain in `characters/material.ts`).

Tests: `blood.test.ts` (spray classes, one spray a shotgun blast, the spray, bleeder and drop budgets, decal cap and runs). Renders:
`tools/scripts/gore-b.mjs` (scenes `spray runs pool wet drips bench`, header has the command) and `tools/scripts/gore-b-wet.mjs`.

**The impact puff (2026-11-18).** `BloodField.onHit` also fires `fx.bloodPuff` for every bullet and pellet (`puffOf`), on the
frame of the hit and before anything else it does: one for a round; for a shotgun's blast on one body one big one and up to
`BloodTuning.puffPellets` (3) small ones at its other pellets. It goes through `gore.wound` and `damageCorpse`, so the living,
the dying and corpses all give one, on every co-op screen, and a round a plate stopped gives none. The look and the numbers are
in `docs/notes/fx.md`, "The impact puff".

### Big stains (2026-11-19, the gore update)

The owner: the blood "is composed of a ton of small little decals... kind of detailed but lacks coverage". So a violent event
now lays **one or a few big stains at once** (`decals.big`, the compositions in `docs/notes/render.md`, "The decal sheet") and
the small traced drops are the detail on top of them and past their edge. All of it is in `BloodField` (`blood.ts`):

```ts
blood.burst(at, dir, size);        // a body came apart: one burst on the floor under `at`, thrown along `dir`
blood.fan(at, dir, size, delay?);  // a shot through a body: a fan on the floor past it, and a sheet on the wall behind
blood.sheetBehind(at, dir, size);  // the wall behind a killing shot, if one is within 3.2 m
blood.soak(at, size, along?);      // the patch a body soaks into the floor where it lies; the pool spreads from it
blood.drag(at, moveX, moveZ, len); // the long smear of a body sliding
blood.castOff(at, dir, len);       // a line of drops flung off a blade, on the floor below
blood.bigRay(kind, origin, dir, maxDist, size, along?, delay?, minor?);   // what they are all made of
```

| Event | What it lays | Where |
|---|---|---|
| A gib, an explosion kill (`fleshBurst`) | a `burst` 1.7 to 3 m under the body (by the push), 10 rays round it where there were 18 | `gore/index.ts` |
| Several die in one blast (within 0.25 s and 4.5 m) | the second lays a `ring` round them all (3 m and up); the later bursts are three quarters the size | `BloodField.burst` |
| A heavy round's blow-out, a point-blank shotgun kill (`blowOut`) | a `fan` 2.1 m along the shot and a `sheet` on the wall behind; 7 rays where there were 12 | `gore/index.ts` |
| A head bursting | a `fan` 1.5 m and a `sheet`; 5 rays where there were 9 | `gore/index.ts` |
| Any killing shot (`bleed`) | a `sheet` on the wall behind, within 3.2 m, two a frame | `gore/index.ts` |
| A body comes to rest | a `soak` 1.3 to 1.8 m, then the pool spreads out of it as before | `freezeBody` |
| A body thrown at over 3.2 m/s sliding | one `drag` 1.4 to 3.2 m in place of the next three small smears | the smear loop |
| A blade cuts a body in two | a `fan` 1.25 m along the cut and a cast-off line of drops | `gore/sliced.ts` |
| **Every bullet or pellet hit** (B1, more blood from one hit) | a `fan` 0.5 to 1.6 m by the round's weight on the floor past the body, 0.14 s after the hit, with the small stains (`minor`) | `BloodField.onHit` |

- **Rules.** Each is one ray in a queue of 16 (`BloodTuning.maxBig`), taken from the same per-frame budget as every other
  stain; a full queue drops the big stain and the drops still land. A sheet shrinks with the distance the blood flew (half at
  its full reach). Sizes scale with the gore setting (`BloodTuning.amount`: 0.65 Low, 1 Full, 1.3 Excessive).
- **Corners.** A decal is flat and is cut off where the surface leaves its plane (a wall's foot, a ledge). So a big floor
  stain probes ahead and to both sides (three rays), and where a wall stands inside its reach it lays a `sheet` low on that
  wall for what would have gone past the corner (`carryUpWalls`).
- **Budget.** A kill's big stains go in the `big` ring (256, kept longest); a single round's fan goes with the small stains
  (`minor`), or a magazine would push every burst out of that ring.
- **Co-op:** each screen lays its own from the events it already gets (`gore.wound`, the kill); nothing is sent.
- **Switches:** `?bigblood=0` (dev panel "Blood: big stains on a kill") leaves only the small drops; `?hitblood=0` ("Blood: a
  mark from every round") takes the per-hit fan away.
- Tests: `blood.test.ts`, "big stains". Scenes: `tools/scripts/decal-scenes.mjs` (the same seeded kills on any build).

### One look: flesh dries, and what a hard light does (the fit pass, 2026-11-19)

The six lanes each drew blood and flesh their own way. Seen together at night in The Crucible
(`tools/scripts/fit-look.mjs`), four things disagreed; each is one rule now.

- **Flesh dries, as the blood on the floor does.** A floor of stains that had dried dark was strewn with meat, torn
  faces and bodies as wet and bright as the second they were made. Loose pieces and cut faces: every piece's instance
  colour carries the world time it was made (`burnTint`'s green), and from 14 s after that over 75 s more (`DryTuning` in
  `cooked.ts`) its wet materials dull: darker, browner, rougher (0.56), a quarter of the clearcoat, 0.4 of their own
  red. Tacky, not matt. Bodies and limbs: gore dries the dead where they lie (`Gore.dryTheDead`, twice a second, six
  steps over the same times, each one write to the body's skin: `Character.setDry`), and the skin shader darkens and
  dulls the blood on the skin, each wound's stain and the flesh that wear or a wound has bared. A round into a dried
  corpse wets it again. A baked body is painted as dry as it was. `?dryflesh=0` (dev panel, "Flesh dries") turns all of
  it off. Not dried: what is inside a wound's hole (the modelled interior), and organs dry like any piece.
- **Bared flesh is lit by the light that reaches it** (`characters/material.ts`, `BARE`). Wear's torn flesh had a fixed
  warm fill so that red would read under this map's blue light; with a fixed fill a torn limb in a dark corner was the
  brightest thing on the screen at 20 m, a glowing orange, while the blood on the floor under it was nearly black. It
  is lit again by the brightness of what reaches it, as floor blood is (`opTint`), levelling off under a hard lamp.
  It still reads at 20 m (the night sheet), as a dark red in shadow.
- **Burnt things are dark whatever is shone on them** (`COAL`). Char's albedo is a hundredth, but the weapon light at
  two metres is bright enough to turn even that pale: a burnt-through corpse under it read as tan skin with wet red
  patches, raw and not burnt. What a burnt pixel gives back now levels off: char near black (0.035), the meat a fire
  bared a dark brown-red (0.08, and matt), bone a sooty grey (0.3). So a burnt body is black under any light, with its
  muscle and bone showing through, which is what the owner asked of a body that has clearly burned.
- **Blood on the floor stays red under the weapon light** (`render/decalShader.glsl.ts`). A stain lets a fifth of the
  floor through, and under the weapon light the floor is many times white: wet stains washed to pink, dried ones nearly
  away, and every drop's raised lip was ringed in white (the decal lane's "pale rims"). The harder the light, the less
  of the floor comes through a stain unreddened (its opacity rises with the light, where there is blood and not mist),
  and the glint off a lip levels off.

What was looked at and left: the colours themselves. Floor blood (wet 0.22 to 0.125 red, dry 0.115 to 0.05), the body's
stains (0.17 to 0.075), bared muscle (0.3 to 0.1), cut faces and the blood on the weapon are the same family of
saturated reds and read as one in the night frames; none was retuned.

### Blood that reacts (2026-11-19, the gore update's B1, B2, B4)

All of it is `BloodField` and `Tracks` (`blood.ts`, `tracks.ts`), from events the game already has; every screen makes its own
and nothing is sent.

- **A wounded man who walks leaves a trail.** Each dripping wound (`bleed`) remembers where its last drop fell. Once the
  wound is `trailFrom` (0.9 m) from there, a `trail` pattern is laid along the way he came (a line of five or six drops, one
  decal), whatever the wound's timer says; standing still he only drips, as before. Two wounds on one body are one trail.
  Inside the drip budget (6 a frame). `?hitblood=0` turns it off with the per-hit fan.
- **Wet spots.** A pool, and a kill's big stain on a floor (burst, soak, ring, fan), is remembered as wet for 75 s
  (`wetFor`; 32 spots, `wetAt(x, y, z)`): what a foot can step in and a falling piece can splash in.
- **Footprints** (`Tracks`). A foot that comes down in a wet spot is wet for 12 steps (`TrackTuning.steps`); each step
  after it leaves a boot print (`decals.print`, 0.38 m, left and right, toe the way he faces), each fainter than the last
  (`printThin`: the lugs thin out and drop away), then none. The player's steps are the stride his footstep sounds use
  (`stridePhase`); an enemy's are its animator's foot plants (`Gore.footfall`, from `CharacterLibrary.wireGround`; boots
  only, not machines, creatures or a crawler's hands). Enemy prints are rationed to 14 a second, within 30 m of the player;
  a foot too far or over the ration dries all the same. One ray and one decal a print.
- **A slide** through a wet spot picks blood up and lays it back as long smears, one every 0.7 m, each fainter
  (`decals.wipe`), two steps of blood a smear.
- **Drips from above.** Blood thrown onto a ceiling (a big stain, or a ray stain of 0.3 m and up) drips back down from
  there for 6 to 22 s, slower as it runs out (`dripFrom`, 16 at once). A pool laid within reach of a drop (four rays round
  it) runs over the edge: drops fall from the lip for 25 to 40 s, starting when the pool has spread that far.
- **Splashes.** Whatever stains the floor under it as it lands (a limb, a piece: `stainBelow`) throws a splash if that
  floor is a wet spot: a crown of strands (`fx.bloodHit` upward) and 4 to 8 drops that stain round it. Two a frame.
- **Soaked bodies.** A body that comes to rest in a wet spot that was there before it is as bloody as a body gets
  (`soakBody`, bloodiness 0.9), before it lays its own patch.
- Tests: `tracks.test.ts`; `blood.test.ts`, "blood that reacts". Scenes: `decal-scenes.mjs` `prints` and `walk`.
## Blood from the wounds (gore overhaul 2, the blood rethink, 2026-12-02)

The owner: big pasted splotches on a badly hurt body look like stickers; blood should come from the wounds, soak outward
and run down the body in thin Overgrowth streaks, dripping off; a man shot up badly enough still ends up drenched, he just
gets there by bleeding; and darker blood. **Switch: `?bloodflow=0`** (`DevFlags.bloodFlow`) gives the blood of before.

What was there: every bleeding wound (`gore/surfaceBlood.ts`, called from `Gore.wound`, `damageCorpse`, the stump spurts,
`enemies/wounds` and `enemies/damage.ts`) painted a collar into the body's blood map (`characters/anatomy/bloodSurface.ts`:
one 256 x 256 layer a body, 32 layers, a texel is 1.17 cm on a Trooper) and set off droplets that walk down the posed mesh.
Why the owner never saw streaks (measured on the Test Range, a Trooper shot once in the chest with the Gimlet):

- **Every droplet fell off within about 12 cm.** 100% of them ended at the first triangle facing downward (`overhangDot`):
  the bottom of a pouch or the vest under the wound. They lived 0.3 to 0.77 s at 0.2 to 0.34 m/s, so a "streak" was a
  smudge under the collar. Nothing was throttled or broken by the 27 Nov commits (`e779e6b9` only reset emitters properly;
  `6b9288b9` is the same maths, faster).
- **The collar piled up into a flat block.** It was repainted every 0.35 s and each repaint added to what was there
  (`stampPixel` accumulates), so its soft edge filled in to full thickness: a bright square over a vest panel, the sticker.
- **Body-wide blotches.** `setBloodiness` (blown-open chests 0.6, a burst head 0.3, lying in a pool 0.9, explosives and
  pellets) grew blood out of the creases over the whole body, at 0.35 strength even with a blood map.
- **Bright.** The map's blood was 0.2 to 0.32 red and lit by the bared-flesh fill (`sBare` up to 0.78), so it glowed.
- Not a cause: distance. The blood map is drawn at every level of detail but the last (LOD 2, 60 m and more for the
  living), where there are no UVs; there the body shows `bloodiness` as before.

What it does now (all in `surfaceBlood.ts` `FLOW_TIERS` and `SurfaceBloodTuning`, `bloodSurface.ts` `paintSoak`):

- **The soak grows from each wound** over seconds: tier 1 (small arms) from 1.4 cm to 6 cm at 0.5 cm/s, tier 2 (rifle,
  slash, blast, opened) 2.2 to 12 cm at 0.9 cm/s, tier 3 (artery, stump) 3.5 to 20 cm at 2 cm/s, slowing as the wound
  clots. It is thick in the middle and thins to a ragged, wicking edge (a noise table of 7-texel lobes and a finer fray);
  repainting only ever raises a texel (`stampMax`), so the edge stays soft. It reaches 1.9 times as far downhill as across
  and climbs a little, downhill being **world down as the body lies now** (sideways on a man on his side), recomputed
  each repaint; what it painted lying another way stays.
- **The body bleeds as a whole** (`bled`, 0..1): each new wound adds 0.045 / 0.1 / 0.2, each second of bleeding a little
  more, and blood the game put on the body in other ways (`bloodiness`, read through `Character.bloodiness`) counts too.
  Every soak on him spreads to `maxRadius x (1 + 1.6 bled)`, at most 46 cm, and grows faster, so on a man shot many times
  they meet. Shot 16 times in 8 s (`blood-rethink.mjs` `soaked`), a Trooper is spots at 3 s and drenched by 12 s. `bled`
  also raises his `bloodiness` (to 0.85 bled), which is what the far level of detail and a baked body show.
- **Streaks** set off from anywhere across the soak's width and a little below the wound (so they fan out as separate
  rivulets), 1.5 to 3 cm wide, at 9 to 26 cm/s, living 4 to 14 s. At a lip (a downward face) a drop falls off to the floor
  every 0.4 s (`blood.drip`, costing 0.3 of the streak's volume) and the rest looks 11 cm along gravity for cloth below
  (`findStepDownTri`) and runs on there; the same at an open hem and a crease. Shot once in the chest, a standing Trooper's
  streaks now run over the belt and down the thigh to the knee in 6 to 10 s; per 16 s about 80 catches, 50 lip drips, and
  7 streaks ending at a lip (before: every one ended at the first lip).
- **The dead go on bleeding:** at death each wound oozes on for 8 to 12 s (tier 1), 14 to 22 s (2), 18 to 28 s (3), its
  drops three and a half times rarer by the end, its soak spreading down the way the body now lies (before: stopped 3 to
  4.5 s after death). An arterial spurt still stops in 2 s.
- **No body-wide blotches** on a body with a blood map: the shader's crease blood (`gBlood`) is off there
  (`OP2_BLOOD_FLOW`, `characters/material.ts`); bodies without one (far, or past the pool's 32 layers) keep it.
- **Darker, still red:** thick blood 0.115 to 0.052 red (was 0.2 to 0.105), fresh 0.15 (was 0.32), cloth it only wicked
  into the cloth's own colour times (0.3, 0.05, 0.05) plus a little red; the bared-flesh fill on it 0.08 to 0.2 (was 0.34 to
  0.78). The same family as the wound stains and the darkened rim of an opening (0.13 to 0.055). A clutching hand is
  painted 0.7 and the forearm 0.22 (was 0.85 and 0.45).

**Cost.** Only the 6 bleeding bodies nearest the player within 32 m walk streaks (`nearBodies`, `nearRange`, re-ranked
twice a second); the rest only soak, repainted every 1.2 s with a longer downhill reach (2.2) standing in for streaks.
Near soaks repaint every 0.45 s, and only once they have grown a texel or a twelfth, or the body turned 14 degrees;
one soak repaint a frame at most. Droplets step 30 times a second. At most 4 dirty layers (128 KB each) go to the GPU a
frame. Measured (`blood-rethink.mjs` `CASE=ten PERF=1`, 10 Troopers each shot 3 times then 20 s of play, dpr 2,
1440 x 900, RTX 4090 machine, Chrome): the surface blood's own time a frame 0.28 ms on average, 1.6 ms at the 99th
percentile, 3.7 ms worst (the code before: 0.52 / 4.4 / 4.9; `?bloodflow=0`: 0.42 / 2.9 / 3.9); one soak repaint 0.6 ms on
average, 2.4 ms worst; 2.8 layers uploaded a frame (before: every dirty layer, up to 10). Not measured on the M1.

**Co-op.** Nothing new on the wire: each screen paints its own from the wounds it already gets.

Tests: `src/gore/surfaceBlood.test.ts` (the soak grows over seconds, faster and further for bigger wounds; thick in the
middle, thin at the edge after any number of repaints; reaches further down than up; follows the pose sideways; the dead
bleed on; many wounds drench; streaks run straight down a standing body as thin lines and sideways on one lying down; a
lip drips and the streak carries on below, and did not with `?bloodflow=0`; only the nearest bodies walk streaks) and
`src/characters/anatomy/bloodSurface.test.ts`. Pictures: `tools/scripts/blood-rethink.mjs` (cases `stand walk floor
soaked husk ten`; the header has the commands).

### Blood on the kit over the body (2026-12-06)

The owner: the streaks never showed on a Trooper's vest; they seemed to run under it and come out on his legs. Measured with
`tools/scripts/blood-on-gear.mjs` (a living Trooper on the Test Range, one SMG round at the top of the chest or three katana
cuts at the collar; `GEAR_PLATE=1` gives him the rifleman's front plate and helmet from `enemies/wounds/armour.ts`):

- **The Outpost rifleman's front plate is its own mesh** (`armour.ts` `CARRIER`, fitted by `EnemyManager.fitPlates`), with no
  share of the body's blood map. Everything the soak and the streaks painted under it was hidden: one SMG round, 12 s on,
  7 of 7 streaks ran under the plate, 6 of them came out below it on to the belt and legs, 0 showed on it.
- **The baked vest** (`soldiers.ts` `cuirass`, what a Test Range Trooper wears) is part of the one baked surface, so the
  streaks do run over it, mostly down the sternum seam and the shoulder straps (SMG: 4 of 7 chest streaks cross the vest's
  face; katana: 9 of 19). But blood on it was drawn as a tint of the paint (the paint times (0.3, 0.05, 0.05)), glossy and
  darker than the plate, so it mirrored the cold sky and read as the plate's own blue.

What it does now:

- **Plates carry blood** (`gore/gearBlood.ts`). A slab plate is fitted with `userData.bloodGear` (its width, height, depth).
  A tracked body finds up to two such plates on its bones. The plate has its own 128 x 128 map in local x and y
  (about 2.7 mm a texel across the 34 cm carrier). It takes sword cuts directly. For other wounds, `toGear` projects
  the soak and streaks under the face onto it. The soak has the same downhill reach and the streak is 1.15 times its
  body width. A streak that runs past the plate's bottom edge drops a drip off the edge (`ends.gearDrips`, no
  random draw) and goes on down the body below, as before. The plate wears a copy of its material that draws the map as a
  wet, glossy dark red film on the paint (0.1 thin to 0.052 thick red, roughness 0.3 to 0.12, metal off). Up to 12 plates
  hold blood at once (`GEAR_SLOTS`; each its own material, so its own batch in `PropBatcher`); a plate past that stays clean.
  When the body leaves, the original plate recovers its plain material. A copy attached to a slice keeps the blood
  slot until it detaches. In the original 64 x 64 SMG trial, seven streaks ran over the plate and six dripped off it.
- **Hard kit on the body** (painted metal and rubber: the baked vest, pauldrons, buckles; `characters/material.ts`,
  `OP2_BLOOD_FLOW`): blood lies on it as a film of the same dark red (0.1) instead of a tint of the paint, a thin soak covers it
  to 0.96 instead of 0.85, its wet roughness is 0.2 where thin, and it gets a little more of the warm fill (0.16 thin) so it does
  not just mirror the sky. Cloth still soaks it in darker; dark cloth (webbing, straps, the belt) keeps a floor of 0.085 red.
- The worn helmet and the Brute's and Juggernaut's sleeve plates still have no blood map. Each changed plate
  uploads 32 KB. In co-op each screen paints its own plates from the hits it already receives.

Test: `surfaceBlood.test.ts`, "blood on a plate worn over the body" (a streak set off above a plate runs down its face, drips
off its bottom edge and carries on down the body below; the plate gets its own material back).

### Pour-off and cohesive pools (2026-12-06)

Previously, when a surface streak reached a lip or armor plate hem (`surfaceBlood.ts`) or a wound bled (`gore/blood.ts`
`bleed`), each drop stamped its own independent ~4 cm floor decal, so standing or lying bodies accumulated dozens to hundreds
of overlapping coin-sized circles (442 blood decals at 30 s standing; 119 at 20 s lying).

What it does now (under `DevFlags.bloodFlow`, `?bloodflow=0` restores the old behaviour):

- **Per-body legacy drip gating (`src/gore/blood.ts`, `src/gore/index.ts`).** `BloodField.onHit` still registers every
  bleeder, and `updateBleeders` only suppresses stationary legacy `drip()` for a body that `SurfaceBloodField.isRunningFor`
  or `PourField.isPouringFor` is actually running this frame (~6 nearest bodies within 32 m). Far bodies outside the near
  set keep legacy drips (`26` drips at `35 m` on the Test Range), and walking wounded still seed their stride origin and
  leave `trailFrom` drip trails.
- **Higher physical pour edges (`src/gore/surfaceBlood.ts`).** Instead of walking all the way down the leg to the boot,
  streaks detach into `PourField` and stop when they reach a real overhang or hem:
  - armor/vest plate bottom edge (`gearStreak`);
  - jacket/vest hem and belt line on a standing body (`~0.9–1.1 m` high, plus torso-to-thigh crossings, pushed `1.8 cm`
    outward);
  - hanging hands/fingertips (`handL`/`handR`) and horizontal forearm undersides;
  - lowest side edge of a lying body's torso or limbs (`|hipUpY| < 0.50`, `n · g >= 0.26`).
- **Pour points, beads, and longer visible streams (`src/gore/pour.ts`, `PourField`).** Detached streaks funnel into up to
  `2` bone-attached pour points per body (`4.5 cm` merge radius, `28 cm` per-body funnel radius, global cap `8` nearest to
  the camera, zero hot-path allocations). Low flow gathers a hanging teardrop bead (`~2 mm` → `5–8 mm` over `0.3–0.8 s`)
  that wobbles and detaches. Higher flow transitions into a `3–6 mm` lit dark-red stream (`y = 0.96–1.10 m`, `dropHeight
  0.96–1.10 m` on a standing Trooper) with flow-dependent breakup (`0.34 m` at low flow breaking into beads, up to `1.25 m`
  unbroken at high flow). Rendered by appending negative-push ribbons into the existing `BLOOD_HOSE` layer
  (`src/fx/layers/hose.ts`, `0` new draw calls; arterial jet ribbons and venous spurts unchanged).
- **One smooth glossy growing pool per pour (`src/render/Decals.ts`, `src/render/decalShader.glsl.ts`).** Every drop or
  stream landing feeds one cohesive floor pool updated in-place via a single decal slot (`Decals.placePool` / `updatePool`,
  generation-checked handle). Pools start around `3 cm`, grow visibly to `15–25 cm` over 20 s of steady pouring (Test Range
  standing Trooper: `14.3 cm` at 5 s → `19.5 cm` at 10 s → `24.2 cm` at 20 s; lying Trooper side pool: `20.5 cm`), and cap
  at `40 cm`. Landings within `max(10 cm, 0.55 × diameter + 3 cm)` merge; moving the body leaves the pool behind. The decal
  shader's `opPourPool` branch replaces the spiky `cellPool` splat mask with an analytical smooth roundish SDF (low-order
  organic lobe wobble, zero star spikes) matched to `lipOf(CELL.pool, size)`: only the outer ~10% edge (`opPourEdge`) is
  translucent while the interior is near-opaque (`0.998`), deep dark red darker toward the centre (`(0.20, 0.010, 0.012)`
  near the edge to `(0.095, 0.0038, 0.0055)` in the thick core, never pink/salmon), with a gentle convex liquid dome +
  meniscus tilt (`0.088` + `0.022`), wet roughness `0.115–0.16`, Fresnel-driven sky sheen (`opPourSheen`) and bloom-safe
  broad specular reflection (`opPourSpec`), plus a thin brighter raised meniscus rim; drying reuses the existing decal
  drying curve unchanged.
- **Smooth resting-body floor stains (`src/gore/index.ts`, `src/gore/spurt.ts`, `src/gore/pour.ts`, `src/gore/blood.ts`).**
  Where a body's blood feeds a pour pool (`SurfaceBloodField.isRunningFor` or `PourField.isPouringFor`), `freezeBody` feeds
  `PourField.feedFloor` instead of dumping spiky `blood.soak` + `blood.pool` splats, and `SpurtField` routes low/lying
  body floor strokes, linger pools, and low shed-drop floor scatter into `PourField.feedFloorAt(..., 0.34)` while keeping
  bullet impact splatter flying away from the body, wall hits, and standing arterial arcs intact. `PourField.onWetSpot`
  registers pool footprints with `BloodField.addWetSpot` so boots still track wet blood out of pour pools.
- **Crown splashes (`src/fx/recipes/blood.ts`, `bloodPourSplash`).** Drop landings emit 2–5 capped fine crown droplets
  with no extra floor stains; steady streams keep small surface disturbance and occasional micro-droplets.

**Cost.** Zero new draw calls (`BLOOD_HOSE`, `BloodLayer`, and `Decals` are all reused). Measured on the Test Range with
6 bleeding Troopers over 10 s (`601` frames, `8` active streams, `8` pools): `pourAvgMs` `0.0221 ms` (`pourP95Ms` `0.10 ms`),
`sbAvgMs + pourAvgMs` `0.2005 ms` total average (faster than C's `0.2204 ms` and baseline `0.2362 ms`, `60 fps`, `238` draw calls).

**Co-op.** Nothing new on the wire; each client drives pour points and pools locally from the wounds it already receives.

Tests: `src/gore/pour.test.ts` (9 tests: bead gather/drop timing, high-flow unbroken stream / low-flow bead breakup /
thin-back, cohesive pool growth & 40 cm cap + single-slot `Decals.placePool`/`updatePool`, pool merging & body walk-away,
lip merge / per-body funneling & 8-lip nearest cap, splash caps & ripple decay, pool drying, humanoid hip-hem /
hanging-hand / lying-side detachment & `isRunningFor` near-set checks, plus `feedFloor`/`feedFloorAt`/`onWetSpot`),
`src/gore/spurt.test.ts` (8 tests including lying pouring-body floor pool routing vs standing/wall arcs),
`src/render/Decals.test.ts` (pour pool shader regression check), and `src/gore/blood.test.ts` (24 tests including
far-body legacy drips and walking-wounded `trailFrom` under active pouring).

## Fire rules (gore overhaul, 2026-12-02)

`?fireRules=0` restores the old damage and rolling rules. It can be used with either fire look.
Fire reaches health through plates and carried shields without spending armour. An ordinary fire, including fire from an
explosion, a neighbour, or burning scenery, can be rolled out. Napalm and a flamethrower hit stick for the length of the
coating; white phosphorus sticks for as long as it burns (its own rule: "White phosphorus" below). Fire started by a
coated body on its neighbour is ordinary.

The host adds up the time a body spends on fire. A Trooper cooks through after 2.5 s, with more time for larger bodies.
A direct flame or napalm coating cooks through after 1 s. Once cooked, the body stops fighting, stays alight, and dies
1.5 s later. A standing Outpost soldier stumbles through the mortal wound act. Fireproof bodies, machines, the Juggernaut
and bosses are exempt from cooking through. Fire can also kill by taking all of a body's health.

Test Range, stationary bodies and one ignition. Times are seconds from ignition to death.

| Enemy | 4 s ordinary, old → new | 8 s ordinary, old → new | Direct coating, new |
|---|---:|---:|---:|
| Trooper | 3.37 → 4.03 | 3.37 → 4.03 | 2.52 |
| Gunner | 3.88 → 4.60 | 3.88 → 4.60 | 2.52 |
| Riot | lives → 4.95 | 4.68 → 4.95 | 2.52 |
| Warden | lives → 4.93 | 5.18 → 4.93 | 2.52 |
| Brute | lives → lives | lives → 7.10 | 2.52 |

### The slow burn and burn survivors (2026-12-02)

The owner: on fire was about 100% fatal and fast (a flamethrower coat cooked a Trooper through in 1 s and killed him 1.5 s
later), so nobody ever saw the burn-survivor behaviour. Now ordinary fire on a man burns for half a minute, a third of
the men drop and roll it out, and those live on as burnt survivors out of the fight. Switch: `?slowburn=0`
(`DevFlags.slowBurn`) is the rules above, unchanged. Files: `src/enemies/slowBurn.ts` (every number and the rule),
`EnemyManager.ts` (`updateBurn`, `rollOut`, `burnThrough`, `mayRoll`, `burnPose`, the attack gate), `damage.ts` (the flame's
share), `wounds/index.ts` (`burnSurvived`), `behaviours.ts` (`scorched`), `characters/animation/postures.ts` (`scorched`),
`gore/fire.ts` (`through`, so the skin burns away at the slow pace on every screen).

- **Who.** A man with a human voice (`burnHuman`: Trooper, Gunner, Brute, Rocketeer, Sniper, Riot, Warden, the haywire
  clone; not zombies, machines or bosses) on ordinary fire: the Kiln's stream and its napalm coat, napalm strikes and
  patches, burning ground, a burning neighbour, incendiary rounds. **Thermite** (`burnRate` over 1) and **white phosphorus**
  stay fast (about 1.7 s and 3.5 s): thermite is "the surface of the sun", and white phosphorus is the same kind of burn
  with its own clawing reaction timed to 3.5 s, and it cannot be rolled out. **Zombies keep the fast rules** (a Husk is
  dead in under 4 s), so the flamethrower still clears a Crucible wave.
- **The fire takes hold.** Once alight his clothes burn on by themselves (`burning` held up every frame) until it kills him
  or he rolls it out. It burns him through in `SLOW_BURN_SECONDS` 30 s on a Trooper's build, longer on a bigger man
  (`scale² × bulk`, at most 1.5 times), then he gives out over 1.5 s as before (the mortal stumble) and dies. Burn ticks
  take `SLOW_BURN_HEALTH` 0.55 of his health over the whole burn (an Outpost soldier's wounds take 0.45 of that again), so
  the clock decides. The skin blackens over 12 s (`SLOW_CHAR_SECONDS`, 3.5 s on the fast burns) and burns away over the
  30 s (gore is told the time, `alight(..., through)`). He panics the whole time: runs about, flails (`panic`, `burning`
  posture), screams, never shoots.
- **The flame itself** lands at `FIRE_CONTACT` 0.065 of its damage on such a man: the stream sets him alight and the fire
  on him does the slow work. Held on one Trooper the whole stream still kills in 4.0 s (a Brute 14.8 s). Only flames
  (`FLAME_SOURCES`: `kiln`, `frame_flamer`, `world_fire`, `shack_fire`, `structure_fire`); other damage typed as fire (the
  orbital laser, the Frame's and TIAMAT's beams, spitter acid, a white phosphorus cloud's bite) lands in full.
- **Side effects to know.** A burning man frightens those who see him for as long as he burns (`FEAR.burning`, 9 a second,
  outpost/morale.ts). Passing fire to a squadmate requires a second within 1 m. That fire can spread only once. Waves with
  burning men in them end later (30 to 45 s each, survivors up to 2 minutes) unless the player finishes them.

Time from ignition to death, no roll, from the real status tick (`fire.test.ts`; coated or not, the same):

| Enemy | Before (ordinary / coated) | Now |
|---|---:|---:|
| Trooper | 4.0 / 2.5 s | 31.5 s |
| Sniper | | 32.7 s |
| Rocketeer | | 35.2 s |
| Gunner | 4.6 / 2.5 s | 38.5 s |
| Warden | 4.9 / 2.5 s | 42.5 s |
| Riot | 5.0 / 2.5 s | 42.6 s |
| Brute | 7.1 / 2.5 s | 46.5 s |

At 20 s a Trooper still has 66% of his health (the Brute 77%).

**Stop, drop and roll.** When he catches, `ROLL_CHANCE` 0.35 decides whether he will roll (200 Troopers in the test: 25 to
45%). One who will burns `ROLL_AFTER` 3 to 9 s first (running, flailing), and never while napalm is still on him (the 8 s
coat; sticky fuel cannot be rolled out), then throws himself down (`model.drop(e, 0.6, chest, roll)`) and rolls 2.2 to 3.2 s
(`ROLL_SECONDS`, the knockdown's `roll`: over and back every 0.6 s, "Physical reactions" above), and the fire is out
`ROLL_SMOTHER` 1.4 s after he goes down. Lit again by a flame he may roll again; a burning comrade brushing past does not
relight him. Before this, every Outpost soldier on ordinary fire rolled 1.5 to 3 s in (`WoundTuning.fireRoll`, kept for
`?slowburn=0`), the fire went out 0.7 s later and he got up and fought on; napalm and the flamethrower could never be rolled.

**The burn survivor** (`Enemy.burnSurvivor`, host):
- What was already there and is used as it was: the burnt mark (`enemies/burnt.ts`: `burnt` set, so `burnMuted` shuts his
  radio, callouts, barks and pain cries for good) and the burn voices (`audio/burnVoices.ts`: burnt and out of the fight he
  sobs, `burn_sob`, with his `burnDown` words now and then). "Out of the fight" now includes `burnSurvivor`, so a survivor on
  his feet sobs too. Nothing before stopped a burnt man fighting: the burnt mark was voice only.
- New: he is out of the fight for good (no attack starts: the `thinkAttacks` gate; no last stand; a medic who gets him up
  does not rearm him), with at most `SURVIVOR_HEALTH` 0.3 of his health, and nothing of the fire left to burn him.
- An Outpost soldier (`wounds.burnSurvived`): `SURVIVOR_CRAWLS` 0.45 of them stay on the floor, rifle left where they fell,
  and crawl as any floored man (`floor`, `crawlOn`); the rest get up without the rifle and shamble on a limp (`b.limp`, speed
  at most `SHAMBLE_SPEED` 0.6). Any other man shambles.
- Shambling (`behaviours.ts` `scorched`, score 5.2, in every human's and every soldier's list): a few metres at a time at
  `SHAMBLE_PACE` 0.32 of his run, mostly away from the player, standing bent over in between, in the `scorched` posture
  (stooped, head down, arms held in off the skin, hands up and shaking, no gun).
- His burns take him `SURVIVOR_LIVES` 60 to 120 s after the roll (a `true` hit from `burn`, not a fire death, so his body
  does not flare up), so a wave still ends. Until then he can be finished off. Enemies never despawn.

**Co-op.** The host decides all of it. Burning crosses as before (the `BURNING` flag), so a guest sees the long burn as long
as the host's; the roll is a knockdown and its `roll` seconds already cross (`net/world/moves.ts`); the crawl is `downed`; the
shamble is the new posture `scorched`, appended to `POSTURES` (index 22), and a guest's copy in that posture is marked
`burnSurvivor` and `burnt` (`EnemyManager.placeReplica`) so it sobs there too. A guest's skin burns away at the slow pace
because gore is told the burn's length from the copy's own kind and build.

Tests: `src/enemies/fire.test.ts` ("the slow burn": times to death, the flame's share, thermite, white phosphorus, the Husk,
the roll and the survivor's half minute after it, sticky fuel, the share who roll, the Outpost survivor's crawl or shamble,
a comrade not relighting him, only flames cut down, the switch; the old rules' tests kept under `?slowburn=0`). Co-op proofs:
`coop-burn-posture.mjs` now also has a fourth man roll his fire out and checks he is `scorched` and a burnt survivor on the
guest; `coop-burn-posture`, `coop-burn-audio` and `coop-gore-burn-torso` keep their men from rolling and hasten their
burn-through (`burnCooked`), since a 31.5 s burn would outlast their waits. Pictures:
`tools/scripts/burn-survivors.mjs` (`SF_CASE=burn|roll`, `SF_FATE=crawl|shamble`, on a real Endless Humans run).

### A boss that dies burning (2026-12-02)

The owner: "Burning a juggernaut and killing him glitches out he cant do his normal explode death when burned so it just
locks into an eternal slowmo." A boss's death slow-mo starts in its controller's `onDeath` and ends only in its `finish`
(the blast and the gibs), which runs from the enemies' dying list. The kill put the boss on that list at the very end of
`DamageModel.kill`, after its voice and every `enemy:killed` listener: anything that threw in between (any listener, the
Titan's own `onDeath`, which kills the whole field and every death in it) left him off the list, standing, never
exploding, with the world at 0.4 speed for good. Fixed three ways (`5d17e583`):
- `kill` puts a boss on the dying list before `onDeath` runs (`holdForDeath`, which no longer adds anyone twice).
- `EnemyManager.updateDying` catches a death step or last act that throws: the death goes straight to its last act, the
  rest of the list carries on, and the error is reported once. When the last dying boss has finished, `bossDeath` is let
  go whatever its `finish` managed.
- **The cap:** `core/time.ts` `SCALE_CAPS` lets `bossDeath` and the player's `hud-death` go by themselves after 9 s of
  real time (the Titan's death runs about 7 s, the Juggernaut's 4.5 s); each new boss death counts from its own start.
  Co-op's board already capped a boss's death at 9 s (`SLOW.bossDeath.cap`); Focus, SLOWMO and Time Warp keep their own
  rules. Tests: `src/enemies/bossDeath.test.ts`.
Not reproduced in the browser: 12 scripted runs of a burning Juggernaut (fire ticks, a gun, a rocket, a headshot, the Kiln's
real hose with and without thermite, white phosphorus, an 8 s burn first, Test Range and Crucible) all exploded and gave the
clock back. The fixes close the one path that gives exactly what the owner saw. Probes: `tools/scripts/jugg-burn-death.mjs`
(Test Range; `JB_SHEET=1` as a `sheet.mjs` trigger, a label showing the world clock), `jugg-burn-crucible.mjs` (inside a
Crucible run, every kill listener live), `jugg-burn-kiln.mjs` (the real Kiln hose, `JB_THERMITE=1`). Headgear pictures:
`burnaway-look.mjs` cases `helmet` (real fire, `BA_TYPE`, `BA_FLAMES=0` to see the shapes) and `melt` (close on the head).

## White phosphorus (gore overhaul 2, stage 3c, 2026-12-02)

**Switch: `?wpburn=0`** (`DevFlags.phosphorus`) is white phosphorus as it was on a body: napalm's flames, rule and panic.
The owner: "almost like thermite instead of napalm: no big flames, just sizzling, searing sparks, then maybe some flames",
and its own reaction for a man who walks into it. Files: `src/enemies/phosphorus.ts` (the rule and the reaction),
`src/gore/phosphorus.ts` (where the specks are, the tuning, the caps), `src/gore/fire.ts` (`burnPhos`, the drawing),
`src/fx/recipes/phosphorus.ts` (the three particles), `src/characters/animation/postures.ts` (`seared`, `searedKneel`).

- **What it is.** A burn whose `burnKind` is `'wp'`, set by what touched him: the rocket's cloud (`weapons/wp.ts`), the
  AC-130's round (`progression/callins/ac130.ts` `Phosphorus`) and the Frame's mortar (`frame/shoulders/mortar.ts`). Each
  calls `afflict(e, 'burn', s, 'sticky')` and marks `burnKind = 'wp'`; a co-op guest's drawn cloud only marks a copy
  already burning. The burn's look, rule and reaction all read `burnKind`.
- **On the body (`PhosTuning`).** 6 to 10 burning specks stuck to him (`specks`), each 1.6 to 3.4 cm in radius (`size`),
  catching over the first 0.7 s (`stagger`; the biggest at once). Each is a white-hot dot drawn 3 cm off the skin so the
  body does not hide it (`lift`; `fx.phosSpeck`: an additive heart at 9x white at least 5 cm across, half the time a pale
  blue-white halo 3 to 4 times that; 15 a second, each 0.08 to 0.13 s, so a steady flickering point) spitting short white
  sparks out of the skin (`fx.phosSpit`: 5.5 spits a second of 2 to 4 sparks, 0.25 to 0.7 s, falling at 11 m/s² and
  bouncing on the floor under him, found every 0.5 s). The glow in the cracks of his char is 0.3 while it burns (`ember`;
  an ordinary fire's is 1), so the body reads dark between the specks and not as orange-veined napalm char. Thick white smoke rolls up off the specks
  (`fx.phosSmoke`: 9 puffs a second, 1.8 to 3.2 s, growing 4 to 6.5 times). A cold white light (`0xe8f0ff`, 1.6 to 4.4 cd,
  5.5 m) flickers every 45 to 110 ms on the nearest 3 of everything alight (the fire's own `lights` cap). A few small flames
  only where his clothes catch: 12% of an ordinary fire's licks at 60% of their size. The skin chars as any fire's, from the
  biggest speck (`setBurnOrigin`). The corpse burns on with it (`burnOn`, `corpseBurn` 5 to 8 s), and a limb cut off takes
  the specks on it while the body keeps the rest; a rigid piece spits from anywhere on itself.
- **The clouds burn low and white too.** The rocket's cloud and the Frame mortar's patch drew the Kiln's napalm floor fire
  (big orange flames); under the switch they keep a third of it (`WP_FLOOR_FLAMES`, `weapons/wp.ts`) and white sparks
  spit off the ground under them instead (`groundSpits`: 14 spits a second of 2 to 3 sparks at full heat, more on a wide
  patch, a white-hot dot one time in three). The AC-130's cloud never had floor fire.
- **The caps.** The nearest 6 bodies burning with it (`full`) at the full rate; the rest at 30% (`farRate`) and on their 4
  biggest specks only (`farSpecks`); all of them together held to 700 sparks a second (`budget`), past which every body
  thins alike. The flames count against the fire's own budget at their 12%.
- **The rule (`enemies/phosphorus.ts`).** It cannot be rolled out (`stickyBurn` is held at the burn left), and it burns until
  he is dead or it runs out. It cooks a body through in 1.5 s (`PHOS_BURN_THROUGH_SECONDS`) whatever its build (a direct
  napalm hit is 1 s, an ordinary fire 2.5 s on a Trooper and more on a bigger man), and from there he gives out over 2 s
  (`PHOS_COLLAPSE_SECONDS`, napalm 1.5 s): every man and zombie caught is dead by 3.5 s, the Brute included. The rocket
  cloud's own bite (14 every 0.25 s) is left to what the rules do not cook (bosses, machines, the Juggernaut, what is built
  to burn; `cloudBites`): on a Trooper it killed him in about a second, before he was on his knees. Bosses, machines and
  the Juggernaut burn until it runs out (5 or 6 s after they leave it) and take the cloud's bite.
- **Caught by WP: the reaction (`searedReacts`; humans only).** A man (not a zombie, a machine, a boss, or anything built to
  burn) stops dead where it caught him: his orders stop (`EnemyManager.seared`, mode `hold`, facing locked, any attack
  dropped). He beats and claws at himself: the `seared` posture, bent over (0.38), head down at himself (0.38), the gun
  hanging (1.4 rad), hands at his body clawing (`claw`: each hand goes from place to place on him, chest, belly, the other
  shoulder, his face, every 0.42 s, the right half a beat behind, moving there in the first quarter and raking 0.22 arm
  lengths down over the rest), beating (`pump` 0.6) and shaking (`tremble` 2.2). He lurches on the spot every 0.55 to 1 s (a
  0.35 s stumble at a quarter strength). Burnt through at 1.5 s he goes to his knees still clawing (`searedKneel`: kneel 1,
  bend 0.62, pump 0.8, tremble 2.8), not through the Outpost soldier's stumbling mortal act, and at 3.5 s he dies there and
  falls from his knees into the boxer's curl. Zombies keep coming, sparking. If it runs out first (one the rules do not
  cook) his orders take him back at once. A man down on the floor stays down.
- **Co-op.** The enemy flag byte is full, so the host's word crosses as the top bit of the record's `bits` byte
  (`net/world/snapshot.ts` `PHOSPHORUS`, held as the ninth bit of `flags` at both ends; no new bytes, the magic unchanged);
  a guest's copy burning with that bit burns with white phosphorus (`EnemyManager.replicaStatus`). The specks are placed
  from the enemy's uid (`gore.alight(char, fireproof, kind, cooked, seed)`), the same on every screen. The postures ride
  the posture number (`POSTURES` 20 `seared`, 21 `searedKneel`). No status claim was added: a guest's own white
  phosphorus is the host's cloud. Proof: `coop-all.mjs --only wp-burn` (`coop-wp-burn.mjs`).
- **For stage 3a (the skin eaten into holes round each speck).** `gore.fire.specks(charOrLimb)` gives the specks burning on
  a body or a limb cut from one, or null (`Specks`, `gore/phosphorus.ts`): `count`, then for each, biggest first,
  `bone[i]` (the rig bone), `at[3i..3i+2]` (the point on the skin in that bone's own space, metres: world =
  `char.bones[bone[i]].matrixWorld` applied to it, as `FireField.speckAt` does), `out[3i..]` (the way out of the skin
  there, bone space), `size[i]` (its radius, metres) and `delay[i]` (seconds after he caught that it caught). Take the
  first 4 for the shader's burn points; they hold still on the body, so set them once when `specks` first answers, and
  again only if `count` changes (a limb came off). Without the fire entry (a body gore no longer has), the same specks come
  from `specksFor(uid, rigInfo(char.rig), makeSpecks(), bone => !char.isHidden(bone))`. Eat quickly: the owner asked for
  holes to the bone round each speck; the burn rules have the body dead in 3.5 s.
- **Measured** (`tools/scripts/wp-burn.mjs`, `WPB_CASE=measure`: Troopers set alight at once on the Test Range, the
  first 3 s, two runs each; RTX 4090 machine, Chrome, dpr 2, 1440x900, with other agents' jobs running). Live particles:
  6 bodies 510 to 580 with white phosphorus against 140 to 190 with napalm; 12 bodies 575 to 620 against 220 to 340 (the
  spark budget and the far bodies' thinner rate hold the second six to about 50 more). The game's own work a frame
  (`Game.cpuMs`): nobody burning 4.7 to 6.5 ms, 6 napalm 5.1, 6 white phosphorus 5.5; 12 nobody 5.2 to 5.8, 12 napalm
  6.1, 12 white phosphorus 6.6 to 7.7. The differences are inside the run-to-run noise of the idle runs (1.8 ms) except
  perhaps the 12-body case, about 1 ms over napalm. GPU time was not measured; no new layers or draw calls.
- **Tests:** `src/enemies/phosphorus.test.ts` (each source marks it; not rolled out; cooks through in 1.5 s and dead by
  3.5 s whatever the build; the reaction for men only, napalm the hunched man; the bit and the postures cross; the switch),
  `src/gore/phosphorus.test.ts` (specks from the id, the same every time, on the skin; the look; corpse and cut limb; the
  caps; the switch), `src/frame/shoulders/mortar.test.ts` (the mortar marks it). Pictures: `tools/scripts/wp-burn.mjs`.

## Nuclear blast

Use `/?sandbox=gore&scenario=nuke` for the cast. Add `&band=B&hold=1` and call `window.__gore.step(30)` to see
the X-ray flash. The other lanes are A, C, D, E, shelter and machine. `arch` changes the model, `uid` changes the
pose seed and `wall=1` puts a receiver behind A. Each lane has its own distance to the light. The lab follows the throw at
full speed. Its observer controls detail through landing. Add `&flight=1` for B in flight. Without it B shows the hold.

- A turns white and strips from the lit side. A brief skeleton dissolves into ash, sometimes leaving smoking boots.
  `BurnPrint` projects its posed silhouette onto the floor and folds it up a nearby wall.
- B raises both arms and turns away. The skin splits and chars before the pressure tears off gear, clothing and meat.
  After 0.24 to 0.31 s the chain launches at full speed. Its own Rapier joints and swept collisions carry the tearing
  skin and exposed skeleton until a hard impact sends loose bones on with the incoming velocity. The caller picks about
  one in five by distance, view and uid, up to four, for a longer standing tear and a 0.31 to 0.47 s hold before the
  same full-speed break.
- C keeps a burn direction in bind space, loses one or two limbs and falls on fire. D shields its eyes and stumbles, sometimes dropping to
  a knee. Each step checks for a wall and a walkable landing. The authority moves the actor and snapshots carry the
  path. It passes to the usual corpse fire at death. E takes a whole-body throw with four short head bleeds and normal impact splats.
- Downed A bodies ash and B bodies launch from their resting pose. C corpses char. Baked bodies return within the existing
  six-per-frame budget. Machines use a sagging hot skin and sparks with the usual fall or crash.

`nukeBodies.ts` keeps up to 112 poses and gives ten near the camera detailed surfaces, gear and denser trails.
An exhausted pool leaves the normal death path available. `nukeSurface.ts` draws skin and anatomy against a private
palette. When B breaks, `nukeRemains.ts` gives every bone a velocity and spin and sweeps its centre against the world.
The palette keeps drawing them together after the character returns to its pool. `nukeWind.ts` runs a ring of
4,608 tumbling tessellated scraps in one instanced draw. It skips new strips while the ring is full. Twenty-four prints and the
loose remains last up to 45 s. Layer 31 carries the shader samples through startup compile.

## Burnt away (gore overhaul 2, stage 3a, 2026-12-02)

**Switch: `?burnaway=0`** (`DevFlags.burnAway`) is the burn of stage 3b: a crust on the skin, no holes in it, the helmet
on, red round a hole in a burnt body, soot and no grease on the floor. The owner: burning changes the silhouette (flesh
burns away, the body shrinks and blackens, bone shows, charred muscle still on the bone, never a clean skeleton under
floating burnt cloth); a direct napalm or flamethrower hit "burns them up"; once the helmet or balaclava burns away the
face shows, the mask melted into it or a burnt skull with bared teeth; disturbing, not ashy. Files: `src/gore/burnBody.ts`
(what drives it), a few lines in `src/gore/fire.ts`, the skin's layer (`characters/anatomy/glsl.ts`, `material.ts`,
`interior.ts`, `backing.ts`, `Character.ts`; docs/notes/characters.md "The layer under the skin"), the floor
(`render/ScorchMap.ts`, the `grease` decal).

- **The skin burns off for real** (`BurnAwayTuning`). Each frame of a body's fire, `FireField.burnAway` drives
  `Character.setBurnOpen` from what this screen already knows. Alive: up to 0.4 as he cooks through (`aliveOpen`: the fire
  rules' share cooked, `burnCooked`, or on a co-op guest's copy its own seconds alight against the rules' times; nothing
  under 0.12 of it), then 0.05 more a second he burns on, at most 0.5: holes where the fire caught. Dead: on from there to
  0.55 (died barely cooked) up to 0.94 (burnt through: every death by napalm, the flamethrower or the fire rules), most of
  the way by 80% of the corpse's burning (5 to 8 s) (`corpseOpen`). The skin and clothes go in holes and the stage 1
  skinny charred body shows: shrunken charred muscle, ribs, skull, bones. Plate stays, sooted. It never closes again.
- **Several places it caught** (burn points, `EXTRA_BURN`). Besides where it first caught, every 0.3 to 0.65 s while
  flames are on the body (`pointEvery`) it catches somewhere new on its skin (`pointOn`, weighted by skin), up to 3 more
  places at least 28 cm from the others (`BURN_PLAIN`, `BURN_POINT_GAP`); a flamethrower's bites that land elsewhere on him
  add theirs the same way (`setBurnOrigin` after the first). Each opens on a clock of its own from when it caught and
  catches up by 70% of what was left (`BURN_POINT_CATCH`), its holes spreading over half the fire's reach
  (`BURN_POINT_LOCAL`): holes eat in from several places at once, not one front walking across him.
- **White phosphorus specks** (stage 3c's `gore.fire.specks`). The 3 biggest specks on a WP-burning body each eat a hole of
  their own (`setBurnSpeck`), whatever the rest of the body is doing: 1.6 times the speck's size the moment it catches, 5.5
  times 2.6 s later (`speckHole`, at most 14 cm), down to the bone and never through (`SPECK_DEEPEST` 0.86), ragged.
- **The face.** When a man first catches, `EnemyManager.burnLook` sets his burnt face from his id
  (`setBurntFace(burntFaceFor(uid))`): three in four the skull with bared teeth, one in four the mask melted into the face
  (it was half and half; 2026-12-02 the owner wanted the skulls seen), the same on every screen. With the skull face the
  face's own gear in the skin (goggles, respirator, a Burner's diver helmet) burns away with the balaclava above the neck
  (`op2FirePlate`), so the charred skull and teeth show; with the mask face it stays, melted into the face.
- **Headgear melts off** (`src/gore/headgearMelt.ts`, `HeadgearTuning`; 2026-12-02, the owner: "we arent melting helmets
  to reveal the skulls we made"). Any prop worn on the head bone melts: the Trooper's, Gunner's, Rocketeer's and Riot
  helmets and an Endless Humans plate helmet. What drives it is the burn-open at his brow (`fireOpenOver`, 10 cm over
  the head bone), which every screen already has.
  - From 0.04 at the brow it is charred black at once (his kit's charred material) and blisters.
  - It goes soft on a pooled copy of its own mesh (`MeltPiece`, 16 at most, melting or lying): the crown sinks 34% of
    its height, lumpy; the lower shell spreads 16% (measured by where most of it is: an aerial does not set the scale, it wilts over); it slumps forward 16% of its height over the face; the rim runs down
    in 7 drips up to 60% of its height long, thinner at the tips, placed from his uid. Normals are rebuilt with the
    seams welded (molten, it has no hard edges). On top, the prop itself sinks 2.2 cm, tips 0.14 rad forward and
    squashes (`meltHeadgear`).
  - Its melt `m` follows the brow from 0.04 (nothing) to 0.45 (`through`: his face has burnt through, all of it), never
    goes back, and moves at most 0.85 a second times his fire's rate, so a sudden flash still shows a melt and
    thermite (`burnRate` 6) runs it six times as fast. A corpse 85% through its burning lets go of headgear at least
    half melted, whatever its brow says.
  - At 1 it sloughs off, alive or dead: the prop on his head is hidden (shown again at reset) and the piece drops in
    its charred material from where it hung, off forward or aside (the direction from his uid), falls to the floor,
    does not bounce, and runs flatter for 1.6 s where it lands (to `heap` 1.4). A boxy Gunner bucket keeps much of its box
    shape on the floor. It lies there until its piece is the
    oldest of 16 and needed again; a body baked into the far batch or given back does not take it away.
  - Timing, Test Range, a Trooper: napalm (direct coating) has it off about 2.3 s after he caught, as he dies; an
    ordinary fire about 1 s after his death (5.4 s after he caught), as his corpse burns on.
  - Cost: a redraw is 1,699 vertices on the CPU (the Trooper's 2,400-triangle helmet), done only when the melt has moved
    1.2% and at most 6 pieces a frame; nothing is allocated after a piece first fits a helmet shape. The melting copy is
    batched with the other props (one batch per piece).
  - Co-op: nothing new crosses. The brow comes from the burn every screen already draws; the drips and the fall from
    the uid; the rate is the `burnRate` guests already get (a guest's own seconds alight now count at that rate too).
  - Body armour plates are left on: they are steel, they do not melt, and a burnt-through trunk shows its ribs and
    charred muscle round and under them already (the plate stays, sooted).
- **The mid-burn phase** (`material.ts`, `BURN_SURFACE`). Ahead of the char's edge the skin used to scald a glossy salmon
  red (0.24 red), so a man burning for a second or two went pink all over. Now skin sears dark red going brown (0.115 to
  0.05 red), mottled, with pale blisters that keep a wet shine, and darker the nearer the char; cloth scorches brown and
  dull (roughness 0.62 to 0.85).
- **Shooting or blowing open a charred body.** A hole in a body past the soot line (char 0.35 to 0.55 and over) draws no
  blood round it and a charred wall and rim (`material.ts`, `wCooked`): before, a burnt chest blown open was a red crater
  with blood soaked round it. Its pieces were already charred and dry (`chunks.char`, "A burnt body is dry" above); burnt
  bone keeps charred meat stuck on it in patches and is sootier (`interior.ts`).
- **The floor.** Under a burnt body, over its soot, a greasy residue (`grease`, a new decal kind, two cells of the sheet:
  rendered fat and char, dark brown-black, glossy where the fat pooled, with charred crumbs; `decalAtlas.glsl.ts`
  `greaseMark`), 0.8 of the mark's size (0.9 under a limb); and the floor itself charred (`stampScorchFloor`, 0.75 of the
  mark's size). **Why the floor scorch drew nothing on the Test Range:** a scorch tile's quad was laid at its floor
  level's rounded height (`round(y / 0.02) * 0.02`), and the range's floor is at 1 cm, half way between two levels: the
  quad sat a centimetre over the floor and the decals' own depth test (3 cm plus a little with distance, along the view)
  threw it away at any shallow angle. A tile is now laid at the height of the floor that was stamped (`ScorchMap.tileFor`).
  This also fixes the world fire's scorch on floors at odd centimetres. The dried-blood floor tiles (`BloodMap`) rounded the
  same way; the final check found Outpost's flat floors at 0.95 m and 1.15 m half way between two levels (the ground it sampled on
  the Test Range and Outpost is at 0, which was fine) and lays a blood tile at its stained floor's height too (`10269166`).
- **Co-op.** Nothing new crosses. Burn-open, burn points, the speck holes, the melt and the drop are each screen's own from
  what it already has: the fire status and its kind, a death by fire, its own seconds alight, the specks from the uid. The
  face comes from the uid. The burn points' places are each screen's own dice (flamethrower bites: where the bite landed on
  that screen), so two screens' holes can differ in where they are, not in how burnt the body is.
- **The cap.** A burnt-open body draws the full inner body only among the nearest 6 opened bodies (stage 2b's
  `?insides=`), the lighter one past that.
- **Cost, measured** (2026-12-02, RTX 4090, Test Range at 1440x900 dpr 2, `tools/scripts/fire-bench.mjs`, 480 frames
  with a GPU sync, new and `?burnaway=0` alternated, the machine shared with other agents). Ten corpses burning and burnt
  open (`FIRE_CASE=tendead`, 7 s in): 6.13 / 5.84 / 5.28 ms a frame against 4.99 / 5.53 / 5.19, about +0.5 ms, 139 draws
  against 119 (an inner body and a far wall each). Ten men alight (`ten`): 5.95 / 6.15 against 6.46 / 6.18, no difference.
  **The owner's M1 laptop is an estimate, not a measurement:** stage 1 put a burnt-open body up close at about 0.35 ms
  there, so ten close by about 2 to 3.5 ms; the cap of 6 full inner bodies keeps the rest on the lighter one.
- **Pictures** (`tools/scripts/burnaway-look.mjs` with `tools/sheet.mjs`; cases `napalm`, `fire`, `flame`, `face`
  (`BA_FACE` 0 skull, 1 mask), `melt`, `shoot`, `floor`; add `&burnaway=0` for before). `burnaway-floor-probe.mjs` stamps
  one floor scorch on the Test Range and reports the map.
- **Weak spots.** The ribs from behind read as a cage of separate bars with dark between them, a little clean at a
  distance. Under the weapon light the soot and the char on the floor read grey-brown, not black (the light is many times
  the night). A limb cut off a burning body
  keeps the burn-open it had and opens no further.

## Fire on bodies (`fire.ts`, the gore update's F1, 2026-11-19)

`FireField` (`gore.fire`) is one list of everything alight or smouldering: the living, corpses, and limbs cut from either. It only
draws; nothing in it hurts anything. Each screen runs its own from facts already sent (burning is a synced status, a death by
fire arrives as its damage type), so nothing of it is on the wire.

```ts
ctx.gore.alight?.(char, fireproof);   // a living body is on fire this frame: call it every frame it burns (EnemyManager.burnLook)
ctx.gore.burnOn?.(char, fireproof);   // it died burning or by fire: call before ragdoll/collapse/gib (DamageModel.kill)
gore.fire.sooted(charOrLimb);         // burnt enough (char 0.5) that it leaves soot where it lies, not blood
gore.fire.stats();                    // { alight, smouldering, licks } for checks
```

- **Flames come off the whole body.** Each lick is drawn at a random point on one of the rig's hit capsules still on the body,
  weighted by skin (length times radius), so a trunk burns more than a hand and a body that lost an arm has no fire where the
  arm was. 26 licks a second on a whole man (`rate`), sized by the capsule (20 cm on a wrist to 47 cm on a chest).
- **Living:** fed every frame by its owner; 0.2 s without a feed and the fire is out (`hold`). A charred man whose fire goes
  out smokes for 3 s (`putOut`).
- **Corpse:** `burnOn` makes it burn 5 to 8 s more (`corpseBurn`, longer the less charred it was), its char rising to 1 over
  that time, the flames dying down over the last 40% (`dieDown`). Then it smoulders for 30 s (`smoulder`): threads of smoke
  (2.4 a second falling to 0.25) and the ember glow in the cracks of its skin, `0.6 x (1 - k)^3`, so most of the glow is gone
  in the first 8 s. Then it is cold: black, with ash, for good. Only a body gore holds as a corpse burns on (`isCorpse`): one
  gibbed, sliced, vaporized or taken back by the library is dropped that frame.
- **Limbs:** `sever` and `gib` call `fire.split`: a limb off a burning or smoking body carries on as its own entry
  (`limbBurn` 3 to 5 s, then the same smoulder), with the body's char on its skin.
- **Soot for blood.** A sooted body leaves the decal sheet's own soot shape where it lies (`FireField.scorch`): one
  `soot` stain 1.3 times the mark's size, turned the way the body lies, a small `scorch` (0.55) for the burnt middle and a
  second `soot` off to one side; a limb or a piece (a mark under 0.9 m) leaves one `soot`. Laid 0.7 s after death once it
  is within 45 cm of the floor, or when it freezes. It gets no blood pool (`freezeBody`, `freezeLimb`) and smears no
  blood as it slides.
- **A burnt body is dry (`FireTuning.sootFrom`, char 0.5).** Past the soot line nothing red comes out of it, alive or
  dead: a round knocks ash and an ember or two out of it (`Gore.ashPuff`) where it would have thrown a puff and a spray;
  a limb cut from it has no blood trail, no ribbon and no spurt from either end, and thuds without a stain; a gut shot
  spills nothing and a blow-out throws dark meat; its organs crumble instead of splashing.
- **Light and heat.** The nearest 3 flaming things (`lights`) throw a flickering orange light: a `lights.flash` of 2.6 to 4.6
  cd, 6.5 m, every 0.11 to 0.2 s, each lasting 0.26 s, so about one and a half are alive per body. The nearest 3 also get a heat
  shimmer every 0.45 s. A burning corpse among the nearest 6 has an additive glow on the floor under it.
- **Caps.** 40 entries (`max`; a new fire past it takes the place of whatever is nearest cold, never of a living body's);
  the nearest 6 flaming things burn at the full rate and the rest at 45% (`near`, `farRate`); 300 licks a second over
  everything (`budget`), past which every fire thins alike.
- **It starts where it touched and burns through the skin (F2).** A flame that strikes a body gives the skin its
  origin (`DamageModel.run`: a fire hit with a bone, not the burn's own ticks); a body lit by something with no point (a
  napalm patch, the man beside him) catches at a random point on itself (`feed`). The skin's char then walks out from
  there (`docs/notes/characters.md`, "Burnt skin"). `FireField` also drives how far the fire is through the skin
  (`setBurnThrough`): alive, once the char is past 0.45 (`eatFrom`), 0.16 a second up to 0.65 (`eatAlive`, `eatAliveMax`:
  patches of bared muscle on a man who has burned for some seconds); a corpse goes on to 0.75 (`eatMax`; 1.0 from 23 Nov
  to 2 Dec, see "The charred look" below) over the first 85% of its burning; a limb leaves with what its body had
  and goes on to the same. Nothing fireproof is eaten.
- **A burning corpse draws up (F3).** Over the first 55% of its burning (`curlBy`) the nearest 4 burning corpses (`curls`)
  bend at the elbows (2 rad), knees (1.25), hips (0.75) and spine (0.3) (`curlPose`), through their own joint muscles:
  `FireField.drawUp` gives each named joint a flexed target and up to 0.9 of drive (`curlDrive`), and wakes the chain.
  Gore does not freeze a body while `fire.curling(char)` (`freezable`, and the settle check in `update`); 20% of the burn
  later (`curlHold`) it is let go and freezes as any body does, which is what holds the pose. Flesh humanoids only. A limb
  pinned under the body stays where it is.
  This is now the curl of `?boxer=0` only; the game's own is the boxer's curl below.
- **The boxer's curl (gore overhaul 2, stage 3b, 2026-12-02; `DevFlags.boxer`, `?boxer=0` for the curl above).** Heat
  shortens the muscles: a burnt corpse curls into the pugilistic pose and keeps it.
  - **The pose** (`FireTuning.curlPose`, `FireTuning.boxer`; `FireField.drawUpBoxer`): elbows 2.5 rad (the hinge stops at
    2.4), knees 2.2, hips 1.5 with the thighs 0.14 apart, the back rounded 0.7, the head drawn back 0.35 against it, and the
    shoulders brought forward and in (rotation vector -0.85, -0.95, -0.5 from bind for the left arm, mirrored for the right)
    so the fists come up by the chin. The hands and feet have no ragdoll bodies: their bones are turned directly, the
    wrists bent in (-0.25, 0, -1.0) and the toes pointed (0.5). The rig has no finger bones, so there is no claw beyond
    the bent wrist.
  - **How far and how fast go with the heat** (`curlPlan`, `doseOf`). The dose is how cooked the body was when it died,
    0..1: the fire rules' share burnt through (`burnCooked`, handed to gore by `EnemyManager.burnLook` through
    `gore.alight(char, fireproof, kind, cooked)`), or on a co-op guest's copy its own seconds alight over the rules' times
    (1 s for napalm, a flamethrower or white phosphorus, 2.5 s for ordinary fire). A body killed outright by fire, never
    alight, counts 0.7. Dose 1 draws all the way up in 1.2 s; dose 0 goes 35% of the way in 4.5 s; in between, straight
    lines. A man burnt through by napalm curls hard and fast; one shot a second after catching an ordinary fire curls a
    little, slowly.
  - **From where it fell.** The curl's clock starts when the fall is over (the collapse that plays a death on the feet
    out, `muscle.collapse`), and each joint's target goes from the pose it fell into to the boxer's, smoothstepped, with a
    drive of 0.35 rising to 1 by a third of the way, so nothing is pulled straight first and nothing pops.
  - **It holds.** A body still drawing up (its curl's seconds plus 1.2 s, `settle`) is kept awake and is not frozen
    (`fire.curling`); then it settles and freezes as any body does, which holds the pose for good, glow cooling, flames out.
    Shot or kicked awake again while its fire entry lasts (the 30 s smoulder), its muscles hold the curl rather than
    letting it flop. Past that a woken body is limp.
  - **The nearest 8** (`curls`, was 4) bodies whose ragdolls are awake curl; a frozen one takes no place. Flesh humanoids
    only: rigs without the humanoid's bones and archetypes with machine stumps (`MACHINES`) never curl.
  - **Measured** (`tools/scripts/boxer-curl.mjs`, Test Range): a Trooper shot dead and then lit ends with both fists 17 to
    20 cm from his chin, elbows 2.1, knees 1.7 to 1.8 (`?boxer=0`: fists 0.5 to 0.7 m away, knees 1.1 to 1.25). A Trooper
    burnt through by napalm falls forward from his hunch into a kneeling, face-down curl, knees 2.1 to 2.2, one arm under
    him (it cannot close: elbow 0.8 to 1.7). Eight corpses curling at once: physics step 1.28 to 1.34 ms a frame while all
    eight draw up, 0.79 ms over the first 8 s against 0.65 to 0.68 ms with `?boxer=0` (RTX 4090 machine, Chrome); gore's
    own update 0.26 to 0.32 ms against 0.21 to 0.28.
  - **The burning man** (`characters/animation/postures.ts` `burning`; `EnemyManager.burnPose`): a man on fire (not a
    zombie, machine or boss: `fearsFire`) hunches (bend 0.5), draws his hands in before his face (x -0.16, y 0.06,
    z 0.3 arm lengths from the shoulder) shaking (tremble 3.5) and beating (pump 0.35), and lets his gun hang, muzzle
    1.1 rad down (`droop`, read by `HumanoidAnimator.computeWeapon`). Set every frame just before his animator runs, over
    whatever his orders asked, except lying on the floor or in cuffs; when the fire is out he stands and his orders pose
    him again. It carries through the burned-through collapse into the death fall, so the corpse's curl starts from it.
    Zombies keep coming as before. Behind `?boxer=0` too.
  - **Co-op.** Each screen curls its own corpses from what it already knows (the death by fire, its own seconds
    alight). The living posture rides the posture number every guest already gets: `burning` is a new last value in
    `POSTURES` (`net/world/snapshot.ts`, index 19), no new bytes. Nothing else crosses. Proof:
  `coop-all.mjs --only burn-posture` (`coop-burn-posture.mjs`: the guest sees the burning posture on every burning man and
  the corpses curl on both screens).
- **A burnt body's pieces are burnt (F3, and the fit pass).** Every rigid piece of a body is drawn as an instance, and
  its instance colour says how burnt it is (`burnTint` in `fire.ts`: white is not at all). `Gore.gib`, `burstLimb` and
  `blowOut` set `chunks.char` to the body's char round their spawns. Three things read that colour: the skin's own
  material burns the piece as it burns a body, through the same noise, cold (`characters/material.ts`, "a rigid piece of
  a burnt body": the slabs' skin side, a limb's parts, the trunk's pieces, a blade's halves); the wet materials of loose
  meat, organs and every cut face cook to dry brown-black with no shine and no glow of their own (`cooked.ts`,
  `cookable`); and anything else is simply darkened. A piece off a body burnt past the soot line is **dry**
  (`Chunk.dry`, `Half.dry`): no ribbon, no strands, no drips, no stain where it lands. A dry body's burst throws no blood
  at all (no burst stain, jets, rays or pool, and no strands of gut): ash and embers where it burst and soot on the floor
  under it (`FireField.sootAt`). Limbs thrown off carry the body's skin and burn on, as before.
- **Burst or cut while it burns, the pieces burn on.** A trunk piece or a blade's half is a `BurningPiece` (`sliced.ts`
  `Half`): an instanced mesh of one when its body had any char or flames (`SliceField.meshFor`; a plain mesh otherwise,
  as before). `FireField.pieceOf(char, piece, share)` gives it its body's fire: flames off its own box for `limbBurn`
  (3 to 5 s) with its char rising to 1, then the same smoulder, and soot where it comes to rest. A blade through a
  burning man leaves two burning halves (0.6 of a body's fire each); a rocket through one throws his trunk's pieces out
  alight (0.35 each). A cold burnt corpse cut in two is two burnt, dry halves with no fire. The energy blade's
  vaporizing cut is unchanged.
- **Baked, a burnt body keeps what it had.** The far batch (below) paints into a baked body's vertices what the skin
  shader's far level would have drawn from its texels: char walking out from where the fire caught, the skin burnt
  through to cooked muscle and bone, and each limb's wear (`Character.bakeFar`). A body still smouldering when it is
  baked goes on smoking where it lies (`FireField.park`: threads of smoke off the points its capsules rest at), and has
  its fire back where it had got to when it is stood up again (`resume`); gone cold meanwhile, the glow its skin was
  baked with is put out. Its curl is its pose, which a bake keeps. What a baked body does not have is the glow in its
  cracks: a baked body has no texels to glow from, and most of that glow is gone 8 s into the smoulder.
- **The switch:** `DevFlags.fire` (`?fire=0`, and "New fire" in the dev panel) turns all of it off and gives fire as it was:
  a timer, one emitter on the chest, out at death, a blood pool. The skin's char is drawn by the new shader either way.

### The charred look (gore overhaul stage 0, 2026-12-02)

**Under the crust (gore overhaul 2, stage 1, 2026-12-02; `?underskin=0` for a build without it).** The skin can now
really open on to a charred inner body: `Character.setBurnOpen(0..1)` burns it away in holes spreading from where the
fire caught, and what shows is shrunken charred muscle on darkened bone, never a clean skeleton
(`docs/notes/characters.md`, "The layer under the skin"). Stage 3a drives it ("Burnt away" above). Two things did change for a burning body in this stage: a wound in a charred body shows
charred flesh and not raw, and the crust no longer has a pale blue line along every split (the rim light was catching
the splits' bump).

The owner's playtest: burnt bodies "turn white", an ash look painted over clothes and armour; "little orange triangles" come
off them when shot; and a burnt body should leave dark singed residue, not a red pool. The audit
(`tools/out/gore-overhaul/b/REPORT.md`, scratch) traced the white to commit `85801a32` (23 Nov): the corpse's burn-through
limit went from 0.75 to 1.0 and a painted cream skeleton (ribs, spine, skull, limb shafts) was added, so at 1.0 almost
every pixel of the clothed body was "bone". All of the below is `DevFlags.burnLook`; **`?burnlook=0` gives the look of
23 Nov to 2 Dec back** for comparing. Each screen draws it from what it already keeps; nothing new goes on the wire.

- **Limit back to 0.75** (`FireTuning.eatMax`; the living still stop at 0.65). The depth the fire bares is again
  `(eaten x 0.8 - from x 0.4 - patches) x 1.3` (`material.ts` `FIRE_DRIVER`), the same sum the far level and the baked far
  body use (`Character.ts` `bakeSkin`), so a near and a far burnt body match. At 0.75 that is up to 0.78 where the fire
  caught and nothing at the far end: charred meat in the splits of a black crust.
- **No cream.** The painted skeleton is gone. Bone shows only as the slivers the skin-gone code always drew, and for a burn
  only where the flesh over it is thinnest: the face (bind y over 1.5, front), the front of the shins (y 0.1 to 0.5) and the
  hands (|x| over 0.3, y under 1.0). Burnt bone is sooty grey-brown (0.3, 0.27, 0.22 to 0.06), and the most light it gives
  back is 0.2 (`COAL.bone`, was 0.48); cooked meat 0.02 (was 0.095) and char itself 0.022 (was 0.035), both nearly colourless (the crust goes from a brown edge to black 0.0095, 0.009, 0.0085), so under a weapon light the body is matt black and its splits read as deeper char, not as tan or mahogany patches. What the fire bares also counts as wholly burnt for that cap (`sCooked`, 1 where `sChar` is past 0.5): at its 0.95 a twentieth of a weapon light leaked past the cap and turned the bared patches tan. The eyes and nose still sink into dark hollows.
  Ash flecks in the crust are dark grey (0.085) at half strength (were 0.22 at 0.65).
- **The glow cools.** The cracks glow dull orange (0.95, 0.3, 0.05) by `heat` (1 while alight, then the smoulder's
  `0.6 x (1 - k)^3`, so it is mostly out in 8 s and gone by 30): `lit x 0.85` in the cracks and `0.07` in the warm band
  beside them (were a cherry-red 0.22 and 0.04, which read as no glow at all).
- **It shrinks.** As the fire burns through, the skin is pulled in along its own normal before skinning
  (`anatomy/glsl.ts` `BURN_SHRINK_VERTEX`, in the skin, its backing and the far level; `bakeSkin` does the same on the CPU).
  Metres at full (burn-through 0.75), by bone: hips 0.020, spine and chest 0.022, neck 0.012, head 0.005, upper arm 0.013,
  forearm 0.011, thigh 0.018, shin 0.013, hands and feet 0.004; 0.7 to 1.3 of that in lumps a hand across, so the crust is
  not a smooth shell; plate shrinks a fifth as much. Against each bone's hit capsule that is 20 to 22% off an arm or a leg
  (`burnlook.test.ts`). Only flesh humanoids burn through, so the bone order is always the humanoid's. The hidden body
  under the skin (`anatomy/interior.ts`) does not shrink; it only shows round a hole.
- **Soft ash, not triangles.** `Gore.ashPuff` now asks for `fx.ashFlakes(at, size, heat)` (`fx/recipes/ash.ts`), all soft
  sprites on the smoke ring: 4 grey flakes for a round (1.2 to 2.6 cm, up to 14 for a burst), lit from above, rising on a
  0.55 up-draught and gone in 1.1 to 2.1 s, plus a breath of dark soot. While the body is hot (`FireField.heatOf`: 1 with
  flames, then its smoulder glow) 1 or 2 of them are small orange glowing flakes (6 to 12 mm, 0.5 to 1.1 s), dimmer as it
  cools; none once it is under 0.05. A cold body gives grey ash only. A burning body's own spat embers (`update`, half of
  its spits) are the same glowing flake. Explosions, the WP cloud and anything else that calls `fx.embers` are unchanged.
  The big blue-grey shards seen in the same pictures are not from the puff: they are the concrete impact of the round,
  which goes through a corpse into the floor (`Combat.hitCorpses`), and are gone in a run with `fx.impact` switched off.
- **What it leaves on the floor.** Under the soot decals above, a body that burned lays a wide singe first: one more
  `soot` mark, `FireTuning.singe` (2) times the mark's size across (2.4 to 3.2 m for a man), so the darker marks sit on a
  singed patch of floor. One decal slot more a body (4 in the `scorch` ring, was 3); a limb leaves its one mark only. A
  body still alight when it comes to rest, even if its char is not yet past the soot line, also gets soot and not a red
  pool (`freezeBody`). Tried and dropped then: `decals.stampScorchFloor` (the `ScorchMap` floor charring the world fire uses)
  drew nothing visible on the Test Range (2026-12-02). Stage 3a found why and fixed it, and added the greasy residue
  ("Burnt away" above).
- **Cost, measured** (2026-12-02, RTX 4090, Test Range at 1440x900 dpr 2, `tools/scripts/fire-bench.mjs`, 600 frames, three
  rounds each, nothing else rendering): ten corpses burning, the charred look 7.25 / 7.42 / 7.67 ms a frame (mean), the old
  look (`?burnlook=0`) 7.00 / 7.36 / 7.48, nobody burning 6.54 / 7.27 / 7.48. No difference above run-to-run noise; the same
  121 draws either way. The shrink adds a few vertex-stage instructions on burnt bodies only; the flakes are a handful of
  soft sprites a round, fewer than the embers they replace.
- The later burn-to-bone stage (skin and clothes really gone, the hidden body charred under them) builds on these same two
  pieces: `FIRE_DRIVER`'s depth and `BURN_SHRINK_VERTEX`.

Where the char comes from is the enemies' side: `docs/notes/enemies.md`, "Burning". How the skin draws it:
`docs/notes/characters.md`, "Burnt skin".

Measured, Test Range at Retina size on the RTX 4090, whole frames with a GPU sync (`tools/scripts/fire-bench.mjs`): ten men
standing alight 4.97 to 5.54 ms a frame, ten corpses burning 5.44, the same ten not burning 5.02, fire as it was 4.78. The
spread between two runs of the same case on this shared machine (4.7 to 8.1 ms) is larger than any difference between cases.
Ten men alight are 203 licks a second, about 160 live particles (171 with the old emitters), 3 more draw calls (the light
pool's and the shimmer's), and no allocation after the first frame.

Looking at it: `tools/scripts/fire-look.mjs` is a trigger for `tools/sheet.mjs` (a man coated in napalm, the flamethrower's
own bites, a corpse, a cut arm, a burning Husk with its brain on, ten at once; from the player's eye at any distance),
`fire-probe.mjs` takes full-size stills at chosen times with the numbers behind them, `fire-bench.mjs` is the timing above.
`FIRE_TUNE='{"shimmers":0}'` changes `FireTuning` for one run.

## Forces

**The Mattock's distance fling and blunt loads (2026-12-02, `docs/proposals/mattock.md`).** The Mattock is the first pellet gun
with spin. Each pellet's push goes by its own distance (`weapons/mattock.ts` `flingForce`: 42 N·s times 15 up close, falling
smoothly to 1x at 22 m), and a `ragdollTorque` of 3.8 times the same fall-off lands once a body a pull, on the first
pellet to reach a body that 35% of the pull's 13 pellets reach (5) (`MattockFire.aim`). The momentum the shot bleeds from the
player adds up to +0.8 spin; above the Hyper Mag's 2.4, `throwShare` (`rag.ts`) lets the spin lift the top throw speed past
`maxBlastSpeed` (share 1 at 2.2 to 2.4, then +0.5 a unit to 1.4: 12 m/s); the Hyper Mag at 2.4 is unchanged. Measured: a Trooper
thrown 11.0 m at 2 m, 11.4 at 5 m, 4.4 at 10 m, 1.1 at 15 m, not at all at 25 m (round 4; it was 5.9, 8.3, 3.3, 1.0, 0; pump 2.7 m
at 2 m); `throwShare` runs to 2 above 2.4 (3.8 gives 1.7, 13.5 m/s). The rubber bullets
and the flash shell are **blunt** (`isBlunt`): `Gore.wound` returns at once (no wound, bore, bone, surface bleed or blood), a
corpse hit draws no blood, wound or opening, `wearScaleOf` is 0, the outpost wound model places no zone, and a killing head hit
keeps the head (as a club's). The rubber round knocks a man flat (`enemies.knockdown`, 9 m/s up close to 3.5 at range) and dazes him.

Measured throws per weapon are in `docs/notes/lab.md`. A body is 85 kg, and gravity is 19, twice the real thing, which is the fact everything below comes back to.

- **The tempo dial**, `RagTuning.gravityScale`, `?raggrav=`. At 19 m/s² every fall plays 1.41 times faster than real, which is
  how a body half the size falls at real gravity, the miniature effect. The dial lets a body fall under less: 0.75 is 14.25 m/s²,
  0.6 is 11.4. It is 1 until the owner chooses, and at 1 nothing changes: every death below runs the same to the last bit of every
  bone, on a fixed random stream, against the code before the dial. Under it:
  - each part of a chain is created at `Rag.gravity`, and every gravity write (a collapse's, a reflex's, `letGo`, `endCollapse`,
    sliced halves) multiplies by it, so a muscle's cut is a share of the dial's weight;
  - what moves a body is slowed by `Rag.throwScale`, the square root, because range is v²/g: `radialImpulse` and its ceiling,
    `shove` and its ceiling, a round's share on the bone (`applyImpulse`), a limb's spin (`kick`), `tip` (a knockdown's
    topple), a collapse's `toppleSpeed`, and a gib's limbs. The throw lands as far and stays in the air longer, 1.29 times at
    0.6. As first built, with rounds at full speed on the bone and friction raised, Judge kills sat back on their heels for
    0.3 to 0.6 s at 0.6, and the SMG walked a corpse 0.51 m against 0.28 at 1 (0.22 now);
  - muscles are sized for the weight that acts (`bind`), so holding up, standing, the resting pull and a twitch keep their
    share of it, and a crawling top half lifts that share;
  - speeds that count as a landing are read as they would be at full gravity: `ReflexTuning.landSpeed` and `stunThud`, the
    landing sounds (`hear`, a limb's splat, a half's thud), so nothing is quieter for falling slower. `ImpactTuning` is untouched,
    because chunks report through it too;
  - friction is not touched, 0.72 at every dial. Grip comes down with the weight, 14.4 m/s² at 1 to 8.7 at 0.6, as it would,
    so a throw slowed by the square root slides about as far: a rocket at 2 m throws a corpse 6.4 m at 0.6 against 5.7 at 1
    in the forces test, and 6.6 against 6.4 in the game. Raised to hold grip (`min(1.2, 0.72 / dial)`), a collapse's feet
    measured no better, nor with it raised only while the collapse runs; it sat a Judge kill on its heels longer (0.29 to
    0.58 s at 0.6 against 0.11 to 0.34, rounds unscaled) and stopped a thrown body 13% short in the sandbox;
  - a chain seeded faster than `loftSpeed` (2 m/s) up or down was killed in the air. It keeps full gravity until the floor
    gives back `landThud` (0.5 m/s) of upward speed in a frame, then takes the dial, with its muscles reweighed
    (`setGravity`). Gravity only takes upward speed away, so a long frame cannot read as a landing, and a frame in which gore
    pushed the chain (`Rag.pushed`: a round, a shove, a blast, a kick, a pin) is not read at all. A limb cut from a chain takes
    that chain's state, not its own seed's. A Leaper falls at 28 m/s² while it lives, and slowed the moment it died it would
    hang;
  - not scaled: a round's jolts, which are torque across joints and cannot move a body as a whole, so scaled they only made a
    dying body dance less (knockdown.test, 'jerks a dying body about'); the speed a body had when it died (see Known
    limitations); chunks, which keep world gravity and their speeds.
- **A hit** is `force` newton-seconds. `Gore.push` puts it on the struck bone, except that from 20 N·s to 90 N·s a growing share, up to `bodyShare`, moves the whole body through `Rag.shove`. Rocking a limb is what a bullet is for, so a bullet stays on the bone. All of a hard hit on one bone only folds a standing body at the knees: 288 N·s to the chest moved the hips 0.2 m.
- **Feet stop a standing body within 0.3 m** at under 3 m/s. Friction with all the weight on them is 14.4 m/s²: Rapier averages the body's 0.72 with the floor's 0.8. Under the tempo dial grip and speed come down together, so the distance holds. That is why hard hits have `bodyLift`, and why blasts aim `blastLift` metres high. Without them, more force only shows as limbs.
- **Shove has a ceiling**, `maxShoveSpeed`, so six pellets in one frame cannot add up to a rocket.
- **A blast spins the limbs by the body's mass.** The throw is shared out by mass already, but `kick`, the spin a blast gives
  the limbs in `Gore.throwFromBlast`, was not: a rocket 3 m from a Juggernaut corpse sent its hands at 5.7 times the speed of
  its hips. It is times `min(1.3, (85 / mass) ** MuscleTuning.blastMassExp)` (1): a Brute's 0.55, a Juggernaut's 0.20, a man's
  1. Now 1.9 to 2.0 (1.76 to 1.81 for the right hand alone), a Brute's 1.7 against 2.0, a Husk's and a Trooper's 1.4 as
  before, over two sessions. Less of the blast goes into the arms, so a Juggernaut's hips go 9 to 12% faster, 1.53 to 1.54 m/s
  against 1.37 to 1.42. A loose limb spins as it did: it has no trunk to go with, and its rig's mass is the whole body's.
- **A blast** throws through `Rag.radialImpulse`, in one line and under one ceiling for the chain, `maxBlastSpeed`. `Combat.blast` calls `radialImpulse` after the damage, so a body the blast kills is thrown like any other. Before, a rocket 2 m away moved a corpse 3.1 m and a body it killed 1.2 m. The current throws are in `docs/notes/lab.md`.
- **A blast wave that travels** (`Physics.radialBand`, `src/weapons/pressure.ts`: the thermobaric rocket, the fuel-air bomb) throws band by band as its front moves out. `Gore.blast` is in `physics.bandListeners`, so it hears each band and throws every chain whose centre lies in it, whole, through `Rag.radialImpulse` with the ceiling raised by `band.top` (17 m/s for the rocket where a blast has 10); `Physics` leaves ragdolls alone for a band and throws only gibs and debris. A chain is thrown once a wave (`Rag.waveId`), because a body thrown by one band flies on into the next, and a limb the wave cut off must be 0.25 s old before a later band may throw it again. Any other blast is as before.
- **`Physics.radialImpulse`** sets a light piece's speed from what is left of the blast, not from its mass: `DEBRIS_SPEED` per point, up to 16 m/s. On a 0.2 kg chunk any strength at all ran into a mass-based cap, so by the arithmetic a Juggernaut's footstep fired chunks in flight at the same speed as a rocket. Negative strength, which is how Black Sun pulls, works the same way.
- **A limb cut by a blast is not thrown by it again.** `Gore.blast` skips anything younger than one frame. Otherwise a rocket's direct hit gave five limbs their launch speed and then, by the arithmetic on the old numbers, about 30 m/s on top.
- `DevFlags.force` scales all of this, the ceilings included.

## How it works

- `Rag` is any bone chain driven by bodies: a whole body, an arm, a top half. A body's frame is its bone's world frame, so
  joint anchors are trivial and limits read straight off relative rotation.
- Bones are driven by **rotation only**, down from the chain root. Solver stretch cannot reach the mesh.
- Velocity seeding steps the animation 1/90 s ahead, differences the pose and restores it. No per-frame tracking of the living.
  A far body first spends the frames its level of detail saved up (`catchUp`), and the step poses at the detail it was
  drawn at. Before, a planted foot drawn under a root that had moved on read as metres a second, and bodies at LOD 1 and 2
  were seeded up to 1.7 times too fast. Now the worst seeded bone of a running Trooper is within 6% at every level.
- Feet rest on a ball under the ankle, `BoneDef.collider`, not on their hit capsule, so a dead shin cannot stand on its
  sole. The foot keeps its mass, and hits, cuts and slices still read the capsule. `RagTuning.heelFeet`.
- Cone and twist limits are velocity-level corrections in `preStep`. They can only remove closing speed, so they cannot
  explode at any stiffness. They fade in over 0.25 s because a running stride starts past them.
- `Rag.jointGap()` and `stats().jointGap` report joint error, for checks.
- A body's own parts collide (2026-12-02), except across a joint, the pairs `Rag.passes` names, and pairs already touching
  when the chain is built (`Rag.ignoreTouching`). Bodies collide with each other, so piles work. See "Ragdolls keep their
  shape" above.
- Blood in the air is FX. `BloodField` flies invisible droplets alongside it and turns landings into decals, from one ray budget.

## Muscles

`muscles.ts`, run from `Rag.preStep`. What makes a ragdoll read as heavy is tension: force in one limb arriving somewhere
else, and a body with a shape it wants to be. Five things, all on one layer.

- **Soft limits.** Damping and stiffness grow together across a zone inside each limit, and past it. Damping leads, so
  energy is lost and not given back. Knees and elbows use this too, with Rapier's hinge stop left behind it for what it
  cannot catch. Shoulders take up from shoulder height, which is most of what keeps arms from ending up overhead.
- **Neutral posture.** `relax` in the rig is the pose NASA measured in microgravity, varied per body. The pull is capped
  at 0.3 of the limb's own weight on the joint, so it can never lift it. It only shows in the air and in how bodies settle.
- **Rotational impact.** `kick` turns arms one way and legs the other about the joints they hang from.
- **Collapse.** The animator runs against a ghost root, and joints track what it writes. The spine hands the trunk's weight
  to the hips, and the hold and the legs carry it, so the body sinks from the first frame. See Collapse and twitching above.
- **Twitching.** Sine-squared torque bursts and whole-body spasms, on a schedule. They fade by getting rarer and shorter,
  because a limb on the floor does not stir at all below its own weight.

Tone lasts about 3 s after death and then nothing is pulling on the body. Below 0.35 m/s a ligament can only brake, so a
body has to come to rest. A corpse shot awake moves, but has no tone left.

### What has to stay true

Each of these was found the hard way. All but the four marked are guarded by a test, in `muscles.test.ts` unless another is
named, checked by breaking each one on purpose in a copy and seeing the test fail.

- **A knockdown begun inside an enemy's own update ends that update** (no unit test; `lab-contact.mjs`, `CONTACT=knock`, in
  the game). The body check knocks a body down from `updateContact`, in the middle of `EnemyManager.updateEnemy`. Left to run
  on, the update placed and animated the body, the animator wrote the hips bone, and gore read the instance as one the library
  had taken back (`reclaimed`) and let go of it the same frame: in the game a sprint knocked down 0 of 20, though every
  `gore.knockdown` said yes. `updateEnemy` returns once `e.downed` is set, as it already did after a fall.
- **A round that knocks a head cold turns the neck alone** (`knockdown.test.ts`, 'knocked cold, the head snaps back'). A
  `jolt` on the head passes most of it up the chain, the chest whips back harder than the head, and the head lags into a nod:
  about 1 rad the wrong way against the chest in two frames. With no snap at all, as on the code before, the test reads
  -0.08 rad and fails.
- **Arms and legs cannot push a body up on their own; the lift does the rest, capped** (`knockdown.test.ts`, 'the lift never
  carries more than its share of the weight'). The gain limit holds a drive to what turns a light limb, so on joint torque
  alone a body face down got its hips 0.05 m off the floor in 2 s, and at the plan's literal cap (0.55 of the weight times
  the arm and leg drives, 0.39) not much more. The lift is an impulse, never a torque, and the hook reads it on every sub-step:
  at most 0.55 of the weight. With no cap the test fails; with no lift every struggle test fails. The hook reads the lift
  only: the limbs carrying their own weight add about 0.36 at `struggle` strength, as they did 0.19 to 0.26 lying.
- **A body killed on its way up drops under its own weight** (`knockdown.test.ts`, 'killed on its way up'). `Reflex.die` only
  starts the muscles fading, and the lift is a cheat, not a muscle: left to fade with the limbs it went on carrying 0.53 to
  0.11 of the weight for half a second and face down lifted the shoulders 0.1 m more after the death. It stops on the frame
  it dies, with the push's gain; with either left on the test fails.
- **A body thrown while it pushes falls with its legs' weight** (`knockdown.test.ts`, 'thrown while it pushes up'). The
  fall writes neither the legs' gain nor their gravity, so they kept the push's, four times the strength and 0.3 of their
  weight, for the whole flight. `Reflex.thrown` puts them back and lets the lift go.
- **A body that gives out has got most of the way up first** (`knockdown.test.ts`, 'fights its way up'). Timed by the effort
  as planned, the attempt gave out at 0.7 to 0.9 of it, when the lift had only just come in: the hips 0.07 m up, nothing to
  drop back from. It gives out by how far up it is; timed by the effort again, the test fails.
- **The legs come up with the body, not before it** (no unit test; the `struggle` sheet of `react-seq`). Driven to the
  frame's pose at once, a body face up swung its legs 0.5 to 0.67 m into the air before it sat up, a backward roll; eased in
  by how far up it is, its feet stay on the floor, 0.06 to 0.09 m.
- **One SMG round only rocks a body fighting up** (`knockdown.test.ts`, 'a hard hit while it fights up'). A struck body's
  strength is `joltOf`, on which one SMG round is 0.47, so the plan's `struggleKnock` of 0.3 put a body down for every round;
  at 0.3 the test fails.

- **A pre-step impulse has a gain limit.** Four solver iterations cannot pass a torque down a chain inside one step. A
  torque sized for a whole limb overshoots, reverses and pumps energy in: speeds of 30 m/s that never settled. So torques
  are sized from the free bodies either side of the joint.
- **Ligaments turn the child about its joint** (no test, and not essential). Most of a swinging limb's momentum is its
  centre of mass travelling, so `resist` gives the child a linear impulse too, in `RagPart.push`. Measured, that takes a
  quarter off how far an arm runs past its reach, 0.54 to 0.39 rad, and changes nothing else: a pure torque is as stable and
  settles the same. It is the only muscle that crosses into Rapier by itself, and only while a joint is in its zone.
- **Throw a limb as one piece.** Spinning only the upper arm leaves the forearm behind: the elbow whips round, hits its
  stop and drags the arm back the way it came. `spinLimb` turns the whole limb about the shoulder.
- **Throw a body along one line.** An equal impulse on every body along its own line gives a forearm ten times the speed
  of the hips and fires shoulders out sideways. So on muscle chains `Rag.radialImpulse` uses one direction, shared out by
  mass, and they set `OWN_BLAST` so that `Gore.blast` throws them whatever their age. `kick` is what sends the legs forward,
  not this. Hard-limit bodies keep the old formula, each body along its own line, so compare `muscles=0` with care. The
  figures once here, 12.8 m/s and 9.7 m, were before the forces came down.
- **Never give a sleeping body a velocity.** Rapier keeps it and reports it for good without moving the body, which then
  never settles. `Rag.preStep` skips a sleeping chain, and anything that means to move it wakes it.
- **A spring on a light limb against the floor bounces for as long as it is allowed**, and the bouncing resets the quiet
  timer that would have let it go. That is why ligaments only spring back above `limitElasticLow`.
- **A working muscle carries its own weight** (`knockdown.test.ts`, 'a body lying down reaches its wound', on real Rapier). The drive's implicit step is sized for one light body, so its held torque is far under what lifts an arm. Collapses and reflexes both turn gravity down on a driven arm or head. It was why a body lay perfectly still. Lying on its back, the wrist gets to 0.24 to 0.31 m of a wound on the thigh with it, and 0.55 to 0.66 m without. The trunk is the exception: in a collapse its weight goes onto the hips, where the hold and the legs carry it, and that is what makes a dying body heavy. Left on the chest, it pitched the chest over the hold and turned the hips up to 1.1 rad off the animation's, which 'tracks the animation steadily' (limit 1) caught one run in ten; on the hips the worst of 40 bodies is 0.58. Falling, a living body's arms and head keep half their cut (`ReflexTuning.fallCarry` 0.5), so they fall with some weight and still reach the floor; with none of it the elbows folded flat under the body and some forward falls rolled onto the back. On the floor they carry all of it again.
- **Nothing a hit does to the animation may land in one frame** (no test). If the same burst kills, `measureAnimVelocity` reads the jump as speed. Arms snapping to a flail seeded 14 m/s. The hop gait snapping in put the hips 9 cm sideways, read as 8 m/s, which threw a body with a blown-off leg 2.8 m across the blast. That one is the owner's "ridiculous" throw, and it was there on kills too. Everything in `stumble` and the hop now eases in, and so do a collapse's stagger and topple, over 0.2 s. A knockdown from the body check, a head hit, or a hit that fells a body on its way up skips the animator's flinch, and the head hit its guard: `DamageModel.respond` decides first, and flinches only a body that stays up. Flinched first, an SMG round to the head started the ragdoll's head at 15.5 rad/s against its parent, and a knocked-cold head snapped 0.74 to 0.80 rad in 0.1 s against 0.53 to 0.64 from the whip alone (in the game, `?map=range`, four each).
- **A ragdoll's speed is read with the body plan held** (`muscles.test.ts`, on a real `hidden`). `measureAnimVelocity` steps the animator with `probing`, which skips `refreshPlan`, because a limb that went this frame is not motion. Without it the difference is read over 1/90 s, so 13 cm is 12 m/s. A burst head started every body at about 12 m/s in a random direction with most joints at the 18 rad/s clamp, and it hit the floor in 0.19 s, faster than gravity. Two arms in one blast read as 2.4 m/s on the whole body. The animator's old headless walk was the worst of it, and is gone: nothing living has no head.
- **In a collapse, the hold takes the reaction.** With every joint's reaction landing on the hips they thrash. While
  support lasts each body answers to one controller, and as it fades the reaction moves onto the parent, so what is left at
  the end are true joint torques with real weight on them.
- **Legs keep their gravity during a collapse** (`weight.test.ts`). Feet need weight on the floor for friction. Over three
  rounds of six bodies at different headings, the median foot got 0.07 m from where it stood in the first 0.6 s with it, and
  0.28 to 0.43 m without. One body facing one way does not show this, so the test takes several, and the median, because the
  death stumble now and then lurches a whole body 0.3 to 0.6 m whatever its feet do.
- **A dead foot rests on its heel** (`weight.test.ts`). On the whole sole a dead shin stood up by itself like a boot, and a
  body squatted on its heels for 0.5 to 1.2 s before it went over, a Brute up to 3.3 s. On a ball under the ankle the shin
  tips and the knees go: down in 0.3 s. Only the collider changed, so mass, hits, cuts and slices are as they were. It holds
  on the tempo dial too, at 0.75 and 0.6, over five rounds of six with the times stretched by the dial's pace (weight.test,
  'on the tempo dial'). With rounds on the bone at full speed and friction raised to hold grip, as the dial was first built,
  Judge kills sat on their heels 0.46 to 0.66 s at 0.6, and that build fails it every run.
- **Every chain's gravity write multiplies by the chain's share of it** (`ragdoll.test.ts`, 'no part outweighs the dial'). One
  that writes a plain number snaps that part back to full gravity under the tempo dial. Through a knockdown, getting up, dying
  on the floor, a collapse to its end and one ended by a head round, at 0.6, no jointed part goes over the dial and no chain
  weighs more than the dial allows. The hips of a collapse go over on purpose, carrying the trunk, so they are held to the
  chain's total. Each of the six writes, and the body's creation, broken on its own in a copy: the test fails on every one. Not
  covered: the two writes in `sliced.ts` (a half's hold and its release) and the crawler's lift, which no test runs on the dial.
- **A body killed in the air falls at full gravity until only the floor stops it** (`ragdoll.test.ts`, two tests). Without
  it, a Leaper shot falling at 28 m/s² would drop to 11.4 the frame it died, and hang. In the game, killed 2.2 m up and falling
  at 6 m/s, its hips reach the floor 0.27 s after the kill at 1 and 0.6 alike. Read as any loss of the chain's momentum, as it
  was first built, a body killed rising took the dial 2.3 m up at 30 fps and stayed in the air a third longer, and a round
  against a falling one's motion did the same; a limb cut from a body thrown on the dial went back to full gravity. In a copy,
  the second test fails with the old landing check, with pushed frames read, and with a limb deciding from its own seed.
- **The ragdoll budget never freezes a body in the air, or one just dead** (`ragdoll.test.ts`, 'a blast at the cap freezes
  nothing in the air'). Twelve knockdowns and four collapses running and a grenade killing six: nothing freezes with its hips
  above 0.5 m, nothing the budget freezes is under 0.6 s into its fall, nor moving above 1 m/s before its time is up, and the
  end of a collapse starts that clock again. In a copy: the old budget, oldest out, fails it before the grenade, freezing the
  last two collapses the frame each starts; freezing on age alone fails it with hips 1.5 m up at 0.6 s; dating a collapse's
  body from its death fails it the frame the collapse ends. A second grenade 0.9 s later, and a corpse under fire with the
  budget over, start a body's time again ('a body thrown or shot again starts its time over'): with the clock left at death
  it fails with hips 1.4 to 2.6 m up, and with a round not restarting it the shot corpse sleeps 12 frames of 90. In the game,
  `BLAST_CROWD=16` `blast-seq.mjs`: with `?mass=0` two to four tries of eight froze a body standing, hips 0.86 to 0.91 m, the
  frame it died; now none of twelve, every freeze with hips at 0.19 m or lower and 0.62 s or more into its fall.

## Measured

Shared 8 GB M1 under load average around 18, so treat these as upper bounds.

| What | Result |
|---|---|
| Physics step, 14 ragdolls + 22 live limbs, real husks, before muscles | median 1.5 ms, p90 1.8 ms, max 5.1 ms over 114 frames. An earlier run at higher load gave median 2.1, p90 3.4 |
| The same stress run, muscles against hard limits, same load | Chrome: median 4.6 ms against 4.3 ms, 92 frames each. The machine was far busier than the 1.5 ms above: compare these two with each other, not with that. In Node, interleaved, CPU time per step was 4.4 against 5.7, so inside the noise |
| `MuscleState.step` | About 8 µs of CPU per body per sub-step. Allocates about 1 byte per call, which is noise |
| Knee whipped into its limit at 18 rad/s, 1/240 s steps | Peak deceleration 3678 rad/s² hard, 447 with muscles. 892 and 365 at 1/60 s. Rebound 0.4 rad/s |
| Blast from the front, 14 frames on | Arms back 1.3 to 2.3 rad, against 0.3. Legs forward 0.3 to 0.9 rad, against 0.8 rad backward |
| Arms ending within 1 rad of straight up, 20 varied deaths | 0 of 20, against 6 of 20 |
| Frames to settle, same 20 deaths | Mean 113, against 106 |
| Weightless, mean joint error from resting pose | 0.86 rad down to under 0.12 in 6.5 s |
| `cutMesh`, husk, about 9-12k triangles | best 2.9 ms in Chrome. Target was about 2 ms: **missed**. Best 1.8 ms in Node on a plain 12k mesh |
| `bakePose` (characters system) | best 1.3-2 ms, on top of the cut |
| Pose jump at death, real animator | 0 |
| Crowd under fire: 24 bodies, AI on, a blast every 0.45 s, `react-chaos` at Retina size | 10 knockdowns, peak 5 down and 7 ragdolls at once, physics step peak 6.7 ms, CPU 4.7 ms a frame, every survivor back on its feet, no console errors |
| Bone movement in one frame across a handover | 0.003 to 0.026 m in Node, over four headings |
| Falls that settle by themselves | all 36 in the test, usually about 2 s |
| Weight pass, plain deaths (drop, headshot, Judge), Trooper and Brute, six headings, three rounds each in two sessions, against `?weight=0` | On its heels 0 to 0.01 s against 0.5 to 3.3 (a Brute's Judge death 0.5 to 1.2, see Known limitations). Knees down 0.27 to 0.31 s against 1.0 to 2.3. Hips on the floor 0.28 to 0.33 s against 0.34 to 0.45. First 0.25 s at -14.9 to -15.6 m/s² against -12.7 to -13.5. At rest 0.9 to 1.8 s against 1.1 to 2.0. Head to foot at rest, Trooper, 0.75 m against 0.96 |
| Weight pass, SMG collapses of 0.85, 1.1 and 1.4 s, plain and shot in the chest, Trooper and Brute, six rounds of six headings, same | Gravity over the first second 0.93 to 0.97 of full against 0.53 to 0.74. Weight cut 5 to 8% against 35 to 42%. First 0.25 s at -2.3 to -4.6 m/s² against -1.7 to -3.3. Fastest fall 1.75 to 2.26 m/s against 2.06 to 2.83. Knees 0.35 m down at 0.13 to 0.15 s against 0.20 to 0.32. Hips on the floor at 0.98 s for 1.1 s, against 0.97 to 1.03. Feet at rest 0.19 to 0.29 m from where they stood (Brute 0.30 to 0.47) against 0.26 to 0.48 (0.36 to 0.56) |
| Lethal headshot once down, husk, Trooper, Brute | Hips rise at most 0.03 m after 1 s, against 0.21 to 0.41. Head, hands and feet move 0.02 to 0.3 m between them against 2 to 4.4. Frozen at 1.3 to 1.6 s against 5 |
| Judge kills frozen with a knee above 0.25 m, 18 per round, two sessions | 1, 2, 2 and 1, 0, 0, all Brutes, against 4, 2, 4 and 3, 4, 5, from all three archetypes |
| Worst seeded bone, Trooper running at 3.8 and 2.2 m/s, mean of 48 frames | LOD 0 6.4 and 4.2 m/s, LOD 1 6.3 and 4.3, LOD 2 6.0 and 4.0. Before: LOD 1 8.5 and 6.4, LOD 2 10.4 and 9.3 |
| `react-chaos`, weight pass against `?weight=0`, three runs each, load 5 to 7 | Physics step peak 7.9 to 10.2 ms against 6.8 to 10.1, CPU 4.9 to 5.8 ms a frame against 4.1 to 6.0: no difference past the noise. Every survivor back up, no console errors. Once more after the trunk's weight moved to the hips, load 2: 10.1 ms and 5.5 ms, the same |
| Tempo dial at 1, against the code before it | Twenty-one deaths (drop, a running headshot, Judge and SMG collapse with a head round, on three archetypes; knockdowns by topple and blast; rocket, point-blank shotgun, sever, gib, killed falling and rising, a waist cut and its crawl), every bone every 0.1 s, the landing sounds and the loose limbs, on a fixed random stream: identical to the bit. The same run at 0.75 moves bones by 0.16 to 1.25 m, so it would show a difference. Again after the fix round (rounds and spin on the dial, plain friction, the landing check), with a second harness that hashes every rigid body every frame across the same twenty-one: identical |
| Tempo dial, plain deaths (drop, a still headshot, Judge), Trooper and Brute, six headings, six rounds at 1, 0.75 and 0.6, `PROBE=tempo` | Hips on the floor 0.28 to 0.36 s, 0.33 to 0.48, 0.38 to 0.51. First 0.25 s at -14.8 to -15.7 m/s², -11.0 to -11.7, -8.7 to -9.2. Knees down 0.26 to 0.31 s, 0.30 to 0.36, 0.33 to 0.39. At rest 0.7 to 1.9 s, 0.8 to 2.0, 1.0 to 2.0. Hips rebound up to 0.06 m on a Trooper at 1, 0.09 at 0.75, 0.12 at 0.6; a Brute's up to 0.13, 0.18, 0.20. Slide once lying up to 0.23 m at 1 (a Brute's Judge kill), 0.20 at 0.75 and 0.6. A Trooper never on its heels; a Brute's Judge kill 0.85, 1.03, 1.83 s on average, which is its knees up at rest (Known limitations) |
| Tempo dial, SMG collapses of 1.1 s shot in the chest, three rounds of six headings per round, same | Feet in the first 0.6 s, median: Trooper 0.13 m at 1, 0.18 at 0.75, 0.23 at 0.6 (rounds 0.20 to 0.29); Brute 0.14, 0.14, 0.18 (rounds 0.13 to 0.22). Feet at rest: Trooper 0.25, 0.28, 0.33 m; Brute 0.34, 0.41, 0.41, single rounds up to 0.55. At rest by 1.9 to 2.9 s at every dial |
| Tempo dial, body killed 1.2 m up falling at 6 m/s, same | Hips on the floor at 0.22 to 0.23 s at every dial: full gravity until it lands |
| Tempo dial, body killed rising at 6 m/s from 1 m, 30 fps | Takes the dial on landing, hips 0.14 m up, and is down at 0.767 s at 0.6 as at 1. As first built it took the dial 0.10 s after the kill, 2.29 m up, and came down at 1.000 s |
| Tempo dial, the forces test's own measures (deterministic) at 1, 0.75, 0.6 | Rocket at 2 m 5.71, 5.79, 6.43 m, peak 9.4, 8.7, 7.6 m/s. Rocket at 5 m 3.16, 3.08, 3.10. Nuke 5.49, 5.33, 5.08. Point-blank shotgun 1.84, 1.86, 1.97. SMG 1.5 s on a corpse 0.28, 0.17, 0.22 m (0.41 and 0.51 with rounds at full speed). Force dial 0 leaves 0.12, 0.03, 0.03 |
| Tempo dial, `knockdown.test.ts` and `weight.test.ts` run whole on the dial, one file at a time | knockdown at 0.6: 1 failure in 80 runs, 'jerks a dying body about' at a ratio of 1.21 against 1.3 (with jolts slowed too, 4 in 60, and as first built 2 in 33, the SMG walking a collapse 3.6 to 4.5 m); at 0.75, 8 of 8. weight at 0.75 and 0.6: about one run in four fails, in 'lies flat', 'lies still' or 'legs keep their gravity' (Known limitations); its heels on the dial, five rounds, pass 35 runs of 35 |
| `react-chaos`, tempo dial 1 against 0.6, alternating, load 2.5 to 12 | Physics step peak 6.9 to 10.4 ms over five runs at 1, and 8.1 to 9.6 over five of seven at 0.6. The other two peaked at 23.5 and 26.8, both while the load ran 7 to 12 with another process holding a core. CPU 3.9 to 7.0 ms a frame against 3.9 to 6.3. Every survivor back up in all twelve, no console errors. After the fix round, load 1.5 to 3.5: 9.7 ms against 9.8, every survivor up, no errors |
| Hits with mass, `PROBE=hitmass PROBE_ROUNDS=4`, 24 bodies a case, against the code before it in the same session | One SMG round on a body knocked down and lying 2.5 s, what the round adds to either hand's travel over 0.3 s (shot against unshot): Juggernaut 0.03 m against 0.15, Brute 0.03 against 0.08, Trooper 0.07 against 0.06, Husk 0.07 against 0.07. Shot 1.2 s after the knockdown, as the plan first measured, a Juggernaut's right hand moves 0.39 m against 0.43, but 0.42 unshot: that is the fall. One SMG round that lands on a lying corpse's forearm: the hand ends 0.01 to 0.02 m from where it lay on average, 0.09 at most, against 0.02 to 0.03 and 0.15. A second session, seeded, 36 bodies a case and 107 rays on the forearm: means 0.004 to 0.024 m, 0.175 at most (a Brute's) against 0.181, so this was inside 0.2 before as well. A Trooper's hand peaks at 0.48 m/s on average against 0.62, 1.4 at most against 1.9; a Brute's does not change (2.2 at most both ways), since its 4.2 kg forearm never reaches the 6 m/s ceiling from a 20 N·s round. A rocket 3 m from a corpse, fastest hand over fastest hips: Husk 1.35 against 1.36, Trooper 1.44 against 1.42, Brute 1.68 against 1.99, Juggernaut 1.98 against 5.69 (right hand alone 1.28, 1.35, 1.61, 1.81 against 1.29, 1.37, 1.89, 4.73); hips 8.57, 8.53, 4.55, 1.53 m/s against 8.58, 8.51, 4.50, 1.37. The seeded session: Husk 1.38, Brute 1.68, Juggernaut 1.93 against 1.37, 1.99, 5.13 (right hand 1.33, 1.59, 1.76 against 1.34, 1.80, 4.24); hips 8.61, 4.55, 1.54 against 8.60, 4.52, 1.42 |
| The living flinch, `PROBE=flinch`, against a twin not hit (exact) | One SMG round tips the chest: Trooper 0.164 rad against 0.257, Husk 0.242 against 0.322, Brute 0.045 against 0.076; a Judge round on a Trooper 0.233 against 0.289. Past rest the other way 0.001 rad, under 1%, against 14%. Within 0.02 rad of rest from 0.35 to 0.38 s against 0.42 |
| `forces.test.ts`'s own measures with the stage's knobs on and off (a logging copy, one session) | The same at every dial within a few hundredths: rocket at 2 m 4.47, 5.25 to 5.33, 5.34 to 5.42 m; point-blank shotgun 1.78, 1.81, 1.87; SMG 1.5 s on a corpse 0.28, 0.31, 0.81. Bullets on the test's 85 kg body are untouched, and the impulse ceiling does not reach its throws. The copy runs its bodies in another order from the file itself, so compare these with each other, not with the tempo row above |
| In the game, stage 3 against `?mass=0`, alternating, `lab-throw` | Shotgun at 2 m, 28 kills: 0.84 to 2.41 m, mean 1.78, against 1.34 to 4.00, mean 2.35, over 12. The impulse ceiling is not it (9 against 6 in one session: 1.75 and 1.91 against 1.79 and 1.89); the flinch of the shell's first pellets is (Known limitations). SMG kill at 8 m 0.87 to 1.66, mean 1.19, against 0.74 to 1.39, mean 1.07. Rocket 2 m from a corpse 4.89 to 6.87, mean 5.54, against 5.22 to 5.95, mean 5.58. SMG 1.5 s on a corpse 0.05 to 0.23 m against 0.03 to 0.26 |
| A grenade into 16, `BLAST_CROWD=16 blast-seq.mjs`, four tries each, Troopers and Husks, against `?mass=0` | Frozen standing the frame it died, hips 0.86 to 0.91 m: none of eight tries against four of eight (two of eight in a second session). Every freeze with hips at 0.18 m or lower, 0.62 s or more after the death. Peak chains 14 to 15. After the fix round, four tries on Troopers: none, every freeze at 0.19 m or lower and 0.63 s or more |
| `react-chaos`, stage 3 against `?mass=0`, alternating, load 3.5 to 8 | Physics step peak 7.6 to 10.6 ms, mean 8.8 over five, against 8.3 to 10.1, mean 9.4 over four. CPU 4.6 to 5.7 ms a frame against 4.8 to 8.1. Peak chains 11 to 13 against 11 to 14. Every survivor back up, no console errors. A second session, four each: 9.43 against 9.18 ms. After the fix round, three each at load 4 to 13: 7.4 to 9.0, mean 8.1, against 7.8 to 9.0, mean 8.6; every survivor up, no errors |
| The ragdoll budget over it, scratch probes in Node (`tools/out/fx`, the reviewer's in the session scratchpad) | Sixteen unfreezable running, a second grenade 0.9 or 1.1 s after the first: with the clock left at death a corpse froze 1.4 to 2.3 m up in five tries of five; now every freeze has its hips at 0.18 m or lower. One corpse shot every six frames for 4 s: 6 freezes, 7 wakes, 6 pools and 77 rigid bodies made, now 1 wake, 0 pools and 11, as with the budget not over. A grenade into 30 and 36 Troopers, two each: over 14 chains for 58 to 62 frames, 14 again by 1.0 to 1.2 s |
| Knocked over, a scratch probe on the `knockdown.test.ts` harness (`tools/out/knock/probe.test.ts`), Trooper, against a copy of the code before | Knocked cold, 8 rounds of 4 headings: the head turns 0.50 to 1.0 rad against the chest along the shot within 0.1 s; not knocked cold, -0.09 to -0.02, the head lagging the topple. With one `jolt` on the head the chest whipped back 0.6 to 0.8 rad on the hips in two frames and the head read -0.96 against it; with the neck alone at 11, 16 and 22 rad/s, 0.03 to 0.34, 0.10 to 0.64 and 0.40 to 1.00. Hands touch the floor before the chest in all 32 (0.27 to 0.38 s against 0.37 to 1.05) |
| The same, topples at 2 m/s over eight headings | Hands on the floor before the chest, per round of eight: 5, 6, 6 keeping all of the arms' cut in a fall (`fallCarry` 1, as before), 6 to 8 over ten rounds at 0.5, 7, 8, 8 at 0. At 0 the elbow of the first hand down is 2.15 to 2.47 rad 0.2 s on (medians at 1.7 and 2 m/s), and one or two forward falls in nine roll onto the back; at 0.5, 1.66 to 1.87, every forward fall prone. That elbow is 0.9 rad or more in 28 of 30 forward falls at 0.5. With the brace's give off, much the same (0.81 to 2.56 against 0.90 to 2.62 over nine); the chest's speed 0.1 s after the hand lands is 0.3 to 1.8 times its speed at the landing either way |
| The same, a survivor 3 m and 4 m from a rocket, ten each | A hand within 0.25 m of the head while the hips are above landing height: 0.22 to 0.38 s at 3 m (0.29 on average) and 0.12 to 0.25 at 4 m; on the code before, 0 to 0.32 (0.17) and 0 to 0.22. Both hands at once, at most 0.15 s either way. Not at all from the knockdown test's own blast (hips up to 1.0 m), either way |
| `react-chaos`, knocked over against `?knock=0`, alternating, five each, load 2.3 to 7.3 | Physics step peak 8.6 to 15.5 ms, mean 11.3 and median 10.3, against 9.1 to 12.2, 9.8 and 9.2. CPU 3.5 to 5.3 ms a frame, mean 4.5, against 3.5 to 6.3, 4.6. Knockdowns 23 to 27 a run against 14 to 23: the script's rounds to the head push with 22 N·s, which floors a body now. At most 14 chains either way. Every survivor back up, no console errors. Again with the head hits that floor a body skipping the animator's flinch and guard, three each, load 5.5 to 8.6: 8.2 to 9.7 ms, mean 9.1 and median 9.4, against 8.7 to 10.5, 9.3 and 8.8; CPU 4.9 against 6.0; knockdowns 19 to 28 against 18; every survivor up, no errors |
| A rocket survivor 4 m off, `tools/out/tempo/throw-tempo.mjs`, six each, alternating | 4.25 to 4.95 m, mean 4.58, in the air 0.58 s, against 4.54 to 4.94, 4.73 and 0.59 with `?knock=0` |
| Fighting up, a scratch probe on the `knockdown.test.ts` harness (`tools/out/struggle/probe.test.ts`), Trooper, eight headings at 2 m/s, hurt 0 and 0.9 | Sat up face up in 0.55 to 0.6 s unhurt and 0.73 to 0.75 hurt; up on straight arms face down in 0.73 to 1.13 s and 0.72 to 1.3, hips up to 0.29 to 0.31 m. A second probe (`tools/out/verify5`), 96 unhurt bodies over sixteen headings: face down 0.62 to 1.13 s (median 0.87), face up 0.55 to 1.17 (median 0.57), and the first probe's own section once 1.22 and 1.27 face up. Face up its feet stay 0.06 to 0.09 m off the floor, against 0.5 to 0.67 with the legs driven to the frame at once. Handover pops 0.039 to 0.079 m. On joint torque alone, before the lift, the hips rose 0.05 m in 2 s |
| The same, first attempt made to give out (`giveOut` 10, two tries), three rounds of the test's four headings | Gave out once, all twelve. The hips or shoulders, whichever rose more, which was the shoulders every time, rose 0.23 to 0.36 m and dropped 0.24 to 0.34; face down the hips alone rose 0.05 to 0.13 m before it gave out. Landing to standing 1.24 to 1.57 times the lie, gather and whole rise it took before. Pops 0.046 m at most. Unhurt, twelve: never gave out, one try each, face up 0.55 to 0.57 s (once 1.47, still rolling when it started), face down 0.73 to 1.13 |
| The same: the lift, and hits while fighting up | The lift carries at most 0.55 of the body's weight. Hit 70% of the way up face down: one SMG round, 3 of 3 carry on up; four pellets of a shell, 3 of 3 knocked back down and lying within 0.5 s, shoulders 0.10 to 0.25 m lower (0.09 to 0.25 over sixteen before the elbows gave on a knock), hips 0.16 m or lower. Twenty bodies at hurt 0.9: 6 first attempts gave out (5.1 expected at `giveOut` 0.45) |
| How often it gives out, in the game: `tools/out/struggle/rate.mjs`, the Test Range, AI on, each knockdown a fresh body put down by an SMG round to the head, a pellet to the head, a chest hit that falls and a 12.5 m/s body check in turn | Troopers, 72 knockdowns in three batches on different seeds: 28% gave out at least once (17, 33, 33%), 25% expected from their `hurt` (0.75 to 1); none more than twice; every one pushed up and got up; down 2.3 to 8.1 s. A fourth batch of 24 on another run: 42%, 6 of them twice. All 96: 31%. Husks, 12 and 12 more: none gave out, down 1.5 to 2.6 s |
| A body knocked down on its way up, `react-seq` `riseshot`: a shell's four pellets in the chest half way through the face-down clip | The head 0.64 to 0.20 m within 10 frames; the hips stay on its knees, 0.5 m, until frame 34, lying by 50. With `?struggle=0` it stays up and the clip plays on. Headless, felled half way up the face-down clip: hips under 0.25 m 41 to 56 frames on; with the arms and legs slack, or a 0.8 to 1.2 m/s topple, 31 to 89 |
| `react-chaos`, fighting up against `?struggle=0`, alternating, six each, load 2.9 to 5.5 | Physics step peak 9.6 to 15.4 ms, mean 11.5 and median 11.0, against 9.8 to 14.2, 11.35 and 11.2. Four more pairs on another run: 8.6 to 10.9 ms, mean 9.75, against 6.7 to 14.8, 10.05. Both inside the run-to-run spread. The script's CPU figure (3.8 to 7.2 ms against 3.7 to 6.4) is the last frame's, read once every body is up, so it says nothing of the struggle. At most 14 chains against 15. Every survivor back up, no console errors |

## The mess that stays (2026-11-19)

`mess.ts` (`MessField`, which `Gore` holds as `this.mess`), `Rag.freeze(true)` in `rag.ts`, the rings and the soak rule in
`render/Decals.ts`, `applyMess` in `ui/settings.ts`. Tests: `mess.test.ts`, `render/Decals.test.ts`. Judged with
`tools/scripts/mess-fight.mjs` (below). Every cap cites the next section.

**A body at rest is not a ghost.** When a chain freezes (`freezeBody`, `freezeLimb`), its rigid bodies leave the world as
before, and a **fixed capsule is left where each of its capsules lay**: the same shapes in the same places, in the
ragdolls' own collision group (`CG.Ragdoll` against `CG.Ragdoll | CG.Gib | CG.Debris`). So the next body lands on it
and a heap is as high as its bodies, and loose pieces lie on it (below). They meet nothing else: not the player (whose
capsule only sees `CG.World`), not the living, not a bullet, not the nav. A Trooper leaves 15. `Rag.resting`, `restCount`, `restMin`/`restMax` (a tight box round them),
`dropRest()`, `rest()`. `MessTuning.maxShapes` (2,600) is the most there may be; past it the oldest body at rest gives
its capsules up and is a ghost again.

**Waking.** `Rag.wake()` takes the fixed capsules away and puts dynamic bodies back at the same pose, so nothing lying on
the body is pushed: the shapes are the same. What wakes a body at rest:

- **A round or a blast**, as before (`damageCorpse`, `Gore.blast`).
- **The player walking into it** (`MessField.pushers`): the player is a standing cylinder 0.57 m wide and 1.8 m tall at
  their feet. A resting chain whose box and then whose bones it reaches is woken, at most `wakesPerFrame` (2), and may
  take the count of simulating chains `playerOver` (4) past the ragdoll budget for a moment. Every part of a simulating
  chain inside the cylinder is given speed away from its axis: `pushBase` (0.7 m/s) by how deep it is, plus `pushPerSpeed`
  (0.5) for each m/s the player closes on it, at most `pushMax` (5 m/s), with a fifth of it upward. **One way only**: a
  push adds speed up to that and never takes any, so nothing can be squeezed into flying. Standing on a body does nothing.
  The player is never moved, slowed or lifted: bodies are not in the player's collision world at all.
- **An enemy walking into it**, the same at `enemyPush` (0.4) of the strength, within 30 m of the player, and all the
  enemies together may wake one body at rest every `enemyWakeEvery` (0.6 s). At full strength with no limit a horde running
  down one lane ploughed every heap in it flat (150 kills on one spot: hips a hand's width off the floor, as before there
  were heaps).
- **A body landing on it** at `landSpeed` (2.2 m/s) or more: the heap gives under what falls on it.
- **Losing what it lay on** (`unrested`, `settleSupports`): when a chain's capsules leave the world (woken, sunk, gibbed,
  vaporized), each resting chain over it (boxes overlap, and its hips or its highest point are higher) waits to hear what
  became of it, and is woken to fall once that one has gone or moved `slipped` (0.14 m). So a body pulled from under a
  pile brings down what was on it, a few a frame, and one that only stirs brings down nothing.
- Loose **limbs** rest, heap and are pushed the same way. Loose **pieces** (meat, bone, ribs; not organs, which are
  theirs to burst) are kicked by the player (`ChunkField.kick`), and **trunk pieces and sword halves** shoved
  (`SliceField.shove`), a few a frame.

**What lies on the dead.** Loose pieces (meat, organs, ribs, slabs, a limb's parts) meet the world and bodies at rest
(`ChunkField.embody`: `CG.Debris` against `CG.World | CG.Ragdoll`, and of everything that is `Ragdoll` only a resting
body's fixed capsules will meet `Debris`), so what a gib throws over a heap lies on the heap. Trunk pieces and blade
halves always met them. A piece notes when it comes to rest on something that is not the world (`Chunk.perched`: a ray
from its middle as long as the piece, and 6 cm). When a resting body's capsules leave the world (`MessHost.unsettled`,
from the same `unrested` that lets a body fall off a heap), what lay in their box falls: each perched piece is put back
on physics where it lies (`ChunkField.unsettle`, 12 a call; over the cap on moving pieces it drops to the floor by
itself), a trunk piece or half there is woken (`SliceField.unsettle`), and a strand of gut is let go and finds its floor
again (`RopeField.unsettle`). With `?messrest=0` there is nothing to lie on, and everything falls to the floor as before.

**What a body at rest costs.** Its skeleton is not worked out again and its texture is sent only when something writes to
the texels after the bones (a wound, a burn: `stillSkeleton`, a checksum a frame). All but the newest `full` (8) are
**settled**: no shadow of their own, and beyond `nearDetail` (7 m) the next level of detail with nothing drawn under the
skin. A body is settled when nobody is looking, or once twice as many are full as should be.

**The caps** (`MessField.policy`, four times a second). Past `GoreTuning.maxCorpses` the oldest body the camera cannot
see goes first, at once. One in sight sinks only `hardOver` (12) past the cap. Loose limbs the same; trunk pieces and
halves go out of sight first (`SliceField.inView`). Loose pieces **no longer shrink away after 14 and 28 s**: a piece
lies until its slot is needed (`ChunkTuning.linger` Infinity), in `ChunkTuning.capacity` times `share` slots of its kind.

**Blood.** The rings are in `docs/notes/render.md`. A soaked spot stops spending slots (`Decals.soak`): the floor is cut
into half-metre cells, each counting its blood in layers; at `soak` layers a new small stain there takes the place of the
oldest stain the cell remembers, so the spot stays freshly wet and the ring stops filling from one place.

**The "Mess" setting** (Settings, Video; `MESS` in `mess.ts`; default **Standard**):

| | Low | Clear at wave break | Standard | Everything |
|---|---|---|---|---|
| Bodies kept | 40 | 120 | 120 | 200 |
| Drawn in full / drawn as characters at all (the rest are baked, see "Many more corpses") | 6 / 20 | 8 / 32 | 8 / 32 | 12 / 40 |
| Loose limbs | 24 | 48 | 48 | 64 |
| of them drawn as themselves at rest (the rest are baked, see "Loose limbs are baked too") | 6 | 12 | 12 | 20 |
| Trunk pieces and halves | 14 | 28 | 28 | 40 |
| Slots for pieces (meat) | 64 | 160 | 160 | 320 |
| Pieces lie | 20 s | until needed | until needed | until needed |
| Blood decals | 2,048 | 8,192 | 8,192 | 12,288 |
| Layers of blood on one spot | 4 | 6 | 6 | 10 |
| At the wave break | nothing | **the floor is swept** | nothing | nothing |
| The dead heap (a body at rest leaves its capsules) | **no** | yes | yes | yes |

"Clear at wave break" is Standard until `wave:clear`, then `Gore.sweep()`: the dead and their limbs sink, pieces shrink,
blood fades (`Decals.fadeOut`), over 2.2 s, with nothing popping. The old "Gore" setting no longer sets how many bodies,
limbs or pieces stay; it is how violently a body comes apart.

### What follows which setting (verify pass, 2026-11-19)

`applyLoad` in `ui/settings.ts` is the one place that writes the gore update's caps, from three hands (`GoreLoad` in
`gore/load.ts`). Tests: `ui/settings.test.ts`, `gore/load.test.ts`, `render/quality.test.ts`, `mess.test.ts` ("heaps
turned off"). **At High or Ultra quality with Mess at Standard, every number is the one its lane built.**

| Part | Follows | Low end |
|---|---|---|
| Bodies, limbs, pieces and blood kept; the wave-break sweep | **Mess** (the table above) | Low: 40 bodies, a fifth of the pieces' room, 2,048 stains |
| The dead heap (`HEAPS`, `MessTuning.heaps`, `leavesCapsules`) | **Mess** | Low: no capsules, bodies lie one deep as before the update |
| The decal sheet's size (`decalSheet`) | **Graphics quality** | Low and Medium: half size, 21 MB for 85 (`docs/notes/render.md`) |
| Floor tiles of old blood (`bloodTiles`) | **Graphics quality** | Medium 8 of 16, Low none |
| Big stains kept (`bigStains`, a share of Mess's `big`) | **Graphics quality** | Medium three quarters, Low half |
| Struck parts on physics at once (`swayBodies`, `SWAY.max`) | **Graphics quality** | Medium 5 of 8, Low 3 |
| Burning bodies that light the floor (`fireLights`) | **Graphics quality** | Medium 2 of 3, Low 1 |
| Limb wear, the flinch, the hand to the wound, blood on the gun | nothing | measured as free: painted in the skin's own shader, or a few bones of animation |

**The automatic step-down** (`LoadGovernor`, run once a frame from `Gore.update` by `stepLoad`). With adaptive optimization enabled, the game
lowers its resolution when frames are missed (`render/DynamicResolution.ts`); that answers a slow GPU, and what the gore
update costs is on the processor (below, "The whole update: what it costs"). So when the smoothed frame interval stays
over 18.4 ms for two seconds **and** resolution is already at 0.8 or under, or has gone through its range and given up
(`DynamicResolution.starved`), a step is taken; a second six seconds later if frames are still missed; one is given back
after thirty seconds at 60, and that wait doubles (to four minutes) each time giving one back was followed by a miss.

| Step | What it takes |
|---|---|
| 1 | The heap's capsules: bodies coming to rest leave none, and the ones already down are shed two a frame, longest at rest first (`MessField.shed`), so a heap comes down in order (what lies on a body is woken, falls and rests without capsules). Corpses drawn as characters 32 to 19 and in full 8 to 6 (the rest are baked, out of sight or past 11 m as always). Struck parts on physics and fire's lights halved. A still piece shrinks away after 30 s (12 s at step 2), as it does at Mess Low |
| 2 | Dead bodies simulating at once 14 to 10, bodies dying on their feet at once 8 to 4, and enemies no longer wake the dead they walk into (the player's own push is never eased). Characters 13, in full 4. One struck part in four, one light |

A step never shortens a decal ring or retires pieces (only a setting does: `applyLoad(ctx, trim)`), so nothing leaves the
floor in front of the player but the heap settling. It is off by default and whenever dynamic resolution is off.
A fresh automated test can turn both on with `?drs=1`. A new run starts
from the settings (`resetLoad`). Each screen eases its own in co-op: none of this is a rule of the game.

**Switches:** `?messrest=0` (bodies at rest keep no capsules: the flat carpet from before), `?messpush=0` (nothing at
rest is woken by being walked into) and `?messfar=0` (nothing is baked), all three also in the dev panel under BODIES.

**What each level costs** (the same 150-kill fight on one spot on the real clock, `MESS_LIVE=1`, on the development
machine, which holds its 60 Hz throughout; counted at the end of the fight, before the bodies in sight have been baked
down):

| | Low | Standard | Everything |
|---|---|---|---|
| Bodies on the floor: characters + baked | 28 + 10 | 77 + 41 | 90 + 47 |
| Frame interval: median / 95th / 99th, ms | 16.7 / 16.8 / 17.0 | 16.7 / 17.0 / 24.6 | 16.7 / 18.1 / 20.7 |
| Physics step: median / 95th / worst, ms | 1.6 / 3.3 / 6.8 | 1.8 / 3.9 / 6.9 | 1.7 / 3.6 / 9.0 |
| Gore's own update: median / 95th / worst, ms | 0.6 / 1.1 / 3.6 | 0.7 / 1.3 / 8.5 | 0.6 / 1.1 / 4.2 |
| Draw calls / triangles for the frame | 468 / 1.86 M | 678 / 4.20 M | 779 / 3.97 M |
| of which characters | 53 / 0.37 M | 233 / 1.93 M | 264 / 1.91 M |
| of which loose limbs | 67 / 0.24 M | 153 / 0.63 M | 199 / 0.83 M |
| of which loose pieces | 121 / 0.63 M | 107 / 1.03 M | 111 / 0.59 M |
| of which every baked body together | 1 / 0.03 M | 1 / 0.11 M | 1 / 0.12 M |
| Fixed capsules for the dead | 596 | 1,815 | 2,065 |
| Running through the heap: ragdolls awake, physics 95th | 6, 1.6 ms | 17, 3.4 ms | 14, 4.0 ms |
| Blood decals in the buffer | 2,048 | 8,192 | 12,288 |
| The far batch's arrays | 3.4 MB | 6.7 MB | 6.7 MB |

That Standard row is why `bakeOver` is 4: it was measured with bodies in sight left as characters until twelve past
their cap. With it at 4 the same fight still stops with 80 characters (4.87 M triangles in the frame, against 3.45 M for
the game before): during a long fight on one spot bodies are disturbed again before they have lain the 3 s a bake waits
for, and they are baked down to 36 only once the fighting stops. **That worst case is closed since the fit pass**
(467 draw calls and 2.71 M triangles after the same fight: "Loose limbs are baked too, and what a crowded heap costs",
below); the table above is P1's and is kept as its record.

**Why Standard is the default, and what is not known.** Once a floor has settled, Standard draws about what the game
before drew for its 40 corpses (36 characters, of which 28 settled, and every other body in one draw), with three times
the bodies and four times the blood. During a long fight on one spot it drew more than the game before did, by the
figures above, until the fit pass baked the limbs and hurried a crowded heap; it now draws less (2.71 M triangles
against 3.45 M). Low draws about half of what the game before drew (1.86 M triangles after the same fight, before the
fit pass). On the
development machine all three hold 60 Hz. **On the laptop nothing was measured**: if Standard drops frames there in a
heap, Low is the level that is cheaper than the game was.

**Co-op.** Each screen keeps its own mess and runs all of this on its own bodies, from positions it already has. Nothing
is sent. A pushed corpse is not in the same place on two screens, and never was: corpses do not block players or bullets
on any of them.

**How it is judged.** `tools/scripts/mess-fight.mjs` (header has the commands): a seeded bot on a frozen clock kills 30,
60 and 150 with the real guns, photographs the floor at each from three fixed cameras, then walks the player through
it and lays that out as two contact sheets (the player's eye, and from above). `MESS_CHOKE=1` is a chokepoint: one line,
no rockets, how high a heap gets. The same script runs on an old build for the "before".

| | Before (`66a33f1`) | After (Standard, every lane's work in) |
|---|---|---|
| A fight, 30 / 60 / 150 kills: bodies kept | 29 / 40 / 40 | 28 / 54 / 122 (42 of them baked) |
| The same: blood decals on the floor | 2,048 / 2,048 / 2,048, shared with every hole and full at the 14th kill | 4,995 / 8,454 / 8,852; the first is overwritten after about 40 kills |
| The same at 150: draw calls, triangles, one frame drawn | 640, 3.45 M, 5.08 ms | 838, 4.87 M, 5.18 ms (80 bodies still characters, 5 s after the last kill; they are baked down to 36) |
| A chokepoint, 20 / 46 / 80 kills: highest hips | 0.19 / 0.19 / 0.14 m | 0.26 / 0.37 / 0.63 m (0.32 / 0.70 / 0.88 in the first run of P1 alone) |
| The same at 80: bodies with hips over 0.35 m | 0 | 9 |
| The same: bodies kept | 20 / 40 / 40 | 20 / 46 / 80 (30 baked) |
| The same at 80: draw calls, triangles | 576, 3.31 M | 603, 2.95 M |
| Running through the heap: ragdolls awake at once | 0 (walked through untouched) | up to 18 |

## Many more corpses: the far batch (2026-11-19)

`far.ts` (`FarBatch`, which `Gore` holds as `this.far`), `Character.snapshot`, `restore` and `bakeFar`, the policy in
`MessField.farPolicy`. Tests: `mess.test.ts`, "the far batch". Proof: `tools/scripts/mess-far.mjs`.

Three ways a dead body is drawn, by age and by where the player is:

| | Which | What it is | Cost each, on the laptop (estimate) |
|---|---|---|---|
| Full | the newest `full` (8) | as it died: its own shadow, every level of detail, what is under its skin | 0.18 ms |
| Settled | the next, up to `drawn` (32) characters in all | still skeleton, no shadow of its own, coarser and closed up past 7 m | 0.06 ms |
| Baked | the rest, up to the cap on bodies | no character at all: its triangles in one shared mesh, one draw for all of them | 0.007 ms |

**Baking.** A settled body at rest for `bakeAfter` (3 s) is skinned once on the CPU at its coarsest level of detail (a
Trooper is 1,785 triangles) and written into a slot of one shared geometry, with its gear and any stand-in head as they
hang. The skin shader's own work is painted into the vertices, since a baked body has no texels to read: each wound's
stain to the shader's reach and its dark middle, a wet body's all-over darkening, char. Then its character goes back to
the library for the next enemy. One material draws every archetype (the characters' far material, which shades from the
vertices alone). Its chain and its fixed capsules stay in the world, so **a baked body is still part of its heap**.

**Standing up again.** `CorpseSnapshot` keeps what the bake cannot: where the body is, each bone's pose, what is cut off
it, the texels its wounds, blood, burns and wear live in, and copies of what it wore. `Gore.standUp` takes a fresh
character from the library, lays it out from the snapshot (`Character.restore`), hands it the same chain (`Rag.adopt`)
and takes the slot back: no bone is anywhere but where it was (0 m in the proof), and nothing enters or leaves the
physics world. It is at rest still; whoever asked wakes it. What asks:

- **A round** that would meet it (`raycastCorpses` stands up the baked body whose box the ray enters first).
- **A blast** (`Gore.blast`): the baked bodies it reaches, nearest first.
- **The player or an enemy walking into it, a body landing on it, or what it lay on going**, exactly as for any body
  at rest (the lists in `mess.ts` include the baked).
- At most 3 a frame for rounds and blasts, and the 2 a frame of every other wake.

**Which bodies are which** (`farPolicy`, four times a second). Past `drawn` characters the oldest settled bodies are
baked, two a look. With room, the nearest baked body is stood up. With neither, the nearest baked body and the furthest
drawn one change places when the baked one is `swapGain` (4 m) the nearer, so the bodies round the player are the drawn
ones. **Every one of those changes is made where it cannot be seen: out of the camera's sight, or at least `swapFar`
(11 m) from it.** A body in plain sight within 11 m is baked only when the characters are `bakeOver` (4) past their cap:
a heap of more than 36 killed in front of a player who never looks away, where the oldest bodies in it are baked as they lie. Past the cap on bodies, the oldest baked body
out of sight goes first of all. A burning body is not baked until its flames are out, and `gore.hold(char, seconds)`
keeps any body a character for as long as someone needs it to be.

**No pop** (`mess-far.mjs`: a row of six bodies photographed as characters, baked, and stood up again, the game stopped):

| Row at | Pixels that change when it is baked | And when it is stood up again, against the first picture |
|---|---|---|
| 6 m (in plain sight: only past 36 characters) | 5.7% of the crop round the bodies | 0.02% |
| 11 m (from here on, any time) | 2.5% | 0.15% |
| 18 m | 0.14% | 0.001% |

Stood up again a body is the body it was. Baked, it loses what the far level of detail always lost: the lit eye of a
visor, the weave on cloth, the ribs inside an opened chest (the hole is painted dark).

**Cost.** A bake is 0.2 to 0.3 ms (1 ms the first, while its tables are made), a stand-up 0.1 ms. Sixty mixed bodies in
view: **381 draw calls and 1.49 M triangles as characters, 126 and 0.50 M baked** (the empty map is 140 and 0.45 M): the
sixty are one draw of 110,180 triangles. The batch's arrays grow forty bodies at a time, 3.4 MB a step in the page and
again on the GPU, to 13.6 MB at 160.

**Switch:** `?messfar=0` (dev panel, "Far corpses baked"): nothing is baked, body or limb, and every body kept stays a character, as in P1.

### Loose limbs are baked too, and what a crowded heap costs (the fit pass, 2026-11-19)

After 150 kills on one spot at Standard the floor cost more than the game before the update did: 813 draw calls and
4.41 M triangles against 640 and 3.45 M (`mess-fight.mjs`, the same seeded fight). Of that, 48 loose limbs were 158 draws
and 0.61 M triangles, 28 trunk pieces 110 draws, the loose pieces 129 draws and 1.08 M, and 69 bodies were still
characters (2.04 M) because a body in a fight is disturbed again before it has lain the 3 s a bake waits for.

- **Limbs.** `Gore.farLimbs` is a second `FarBatch` with small slots (`FarTuning.limb`: 900 vertices and 800 triangles,
  72 slots, 24 at a time: 0.75 MB a step). A limb at rest is written into it at the body's coarsest level of detail
  (`SeveredPart.bakeFar`, the same `bakeSkin` a body uses, with its wounds, wear and char painted in, and what it holds:
  a hand keeps its gun or it is not baked), and **its own piece is only taken out of the scene, not given back**: the
  piece, its chain and its fixed capsules are kept, so a round, a boot or a blast finds it exactly as before and
  `unbakeLimb` puts it back as itself, on the frame, with nothing to restore. Not baked: one that burns or smokes, a top
  half trailing its guts or still crawling, one staked. The bake writes only the vertices a piece still has (`bakeSkin`
  packs them), so a limb takes a limb's room.
- **Which** (`MessField.limbBatch`, four times a second): one further than `swapFar` (11 m) is baked once it has lain
  `bakeAfter`; nearer, the `limbsDrawn` newest-and-nearest stay themselves (6 / 12 / 12 / 20 by level) and the rest are
  baked furthest first, out of sight before in it, and in it only `bakeOver` (4) past the number; a baked limb the player
  has come within 7 m of is put back when it is out of view and there is room.
- **Pieces and halves at rest cast no shadow** (`ChunkTuning.shadowFor`: a kind of piece casts one only while one of
  its pieces is in the air, and 1.5 s after; a half or trunk piece until it freezes). Every kind was drawn twice for the
  shadow of something a few centimetres high lying on the floor.
- **A crowded heap** (`MessField.crowded`: more bodies drawn as characters than the setting means to draw): settled
  bodies keep their finest level of detail and what is under their skin only within `nearCrowded` (4 m) where it is 7,
  and past `bakeOver` three times over (12) bodies are baked after 0.4 of `bakeAfter` (1.2 s) and four a look.

Measured, the same fight and the same chokepoint, before the fit pass and after (Standard, development machine):

| | Before | After | The game before the update |
|---|---|---|---|
| A fight, 150 kills on one spot: draw calls / triangles / one frame drawn | 813 / 4.41 M / 5.55 ms | **467 / 2.71 M / 2.87 ms** | 640 / 3.45 M / 5.08 ms |
| of which bodies as characters (how many) | 269 / 2.04 M (69) | 133 / 1.07 M (32) | |
| of which loose limbs | 158 / 0.61 M | 40 / 0.17 M (12 as themselves, 36 baked) | |
| of which trunk pieces and halves | 110 / 0.10 M | 56 / 0.05 M | |
| of which loose pieces | 129 / 1.08 M | 77 / 0.71 M | |
| A chokepoint, 80 kills: draw calls / triangles / one frame drawn | 583 / 2.98 M / 3.88 ms | 415 / 2.16 M / 2.95 ms | 576 / 3.31 M |
| The same: highest hips, bodies with hips over 35 cm | 0.68 m, 9 | 0.65 m, 13 | 0.14 m, 0 |

The heap is as high as it was: nothing here takes a capsule out of the world. Run again on the last build of the pass
(the fight plays out a little differently with every change to the dice): 463 draw calls, 2.59 M triangles, 2.81 ms,
highest hips 0.72 m; the chokepoint 419 / 2.09 M, highest hips 0.83 m.

### What a heap costs the physics step (the fit pass, 2026-11-19)

The verify lane's cost scene (`tools/scripts/gore-cost.mjs`: up to 48 alive in the Crucible, fought from one spot, real
time at 60 Hz) found the physics step at 5.0 ms a frame where the game before the update took 1.55. Measured here on a
45 s fight (a quarter fewer kills, so every number is lower), with Rapier's own profiler on (`world.profilerEnabled`):

- **It is not how many capsules lie in the world, and it is not the loose pieces.** A resting body keeping only its
  big shapes (4 or 5 of about 18: 2,820 colliders in the world where there were 3,890) took 3.4 ms against 3.4 to 3.5.
  A body landing on a heap waking nothing, 3.4. Loose pieces falling through the dead as they used to, 3.2 to 3.3, inside
  the run-to-run spread (3.1 to 3.5 on the same build). None of the three was kept.
- **How many chains are simulated is set by the ragdoll budget, with or without heaps**: 14.8 a frame (154 parts) with
  heaps and 13.6 (143) with `?messrest=0`. Bodies that lie on bodies are woken (120 to 170 times in 45 s: walked into,
  or what they lay on moved), and the budget freezes as many again.
- **What a heap adds is contacts**: one world step is 1.59 ms with heaps and 1.17 without, the solver 0.64 against 0.43
  and the narrow phase 0.39 against 0.31. A part lying on three capsules is three contacts where the floor was one.
- **And every step was being taken 1.57 times a frame.** `Physics.step` cut any frame longer than 1/60 s into two steps,
  and on a 60 Hz screen frames read 16.6 to 16.8 ms: more than half of them were a hair over and ran two steps of 8.4 ms,
  each costing as much as one whole one. This was so before the update too. A frame up to 6% over 1/60 s is one step now
  (`STEP_SLACK` in `src/physics/Physics.ts`, `physics/Physics.test.ts`; `?onestep=0` and the dev panel row "Physics: one
  step a 60 Hz frame" put it back). Every test, every seeded proof and every frozen-clock picture has always fed exactly
  1/60 s and taken one step, and so has a 120 or 144 Hz screen: this is the physics everything was tuned on.

| The 45 s fight, Standard, ms a frame | Physics step, mean (95th) | World steps a frame |
|---|---|---|
| Two steps (`?onestep=0`), five runs | 3.1 to 4.4, mean 3.6 (5.3 to 6.8) | 1.57 |
| One step, two runs | **2.1 and 2.5** (3.6) | 0.98 |
| Two steps, no capsules at rest (`?messrest=0`) | 2.2 and 2.3 (3.6 to 3.8) | 1.57 |

So the heap at one step a frame costs what no heap cost at two. It is still more than the old game, which gains the
same third. The spread between runs is wide (the machine is shared and the fight is played in real time); the verify
lane's 90 s scene is the one to quote for the whole update.

## The mess: measured budgets (M0, 2026-11-19)

Measured for the gore update on the development machine (i9-13900K, RTX 4090, load 7 to 9, game at its default quality,
which draws 1440x900 at dpr 2), with `tools/scripts/mess-m0.mjs` (the game stopped, the frame rendered between GPU syncs,
best of 8 rounds of 10 frames, variants round-robin) and `tools/scripts/mess-physics.probe.ts` (headless Rapier).
**There is no laptop here.** The laptop column is an estimate, and how it is made is under the tables. Every cap in "The
mess" below cites a row here.

**Corpses in view** (Troopers, Husks and Gunners lying in rows 4 to 25 m ahead, half of them opened by a shotgun round;
`ms` is the whole frame, `cpu` the script's share of it):

| Corpses | Frame ms | cpu ms | Draw calls | Triangles |
|---|---|---|---|---|
| 0 | 1.07 | 0.93 | 140 | 0.45 M |
| 20 | 2.21 | 2.10 | 264 | 1.34 M |
| 40 | 2.56 | 2.41 | 383 | 2.23 M |
| 80 | 3.95 | 3.66 | 596 | 3.82 M |
| 150 | 5.92 | 5.97 | 887 | 5.97 M |

The same 150 with one thing changed:

| Change | Frame ms | Draw calls | Triangles |
|---|---|---|---|
| as they are | 5.92 | 887 | 5.97 M |
| no body casts a shadow | 5.31 | 578 | 3.91 M |
| nothing under the skin drawn | 6.04 | 827 | 5.40 M |
| next level of detail (LOD 1) | 6.00 | 827 | 3.11 M |
| far level of detail (LOD 2) | 5.53 | 767 | 1.88 M |
| skeleton not worked out or sent again | 4.12 | 887 | 5.97 M |
| all of: LOD 1, no shadow, no interior, still skeleton ("tier 1") | 3.72 | 518 | 1.96 M |
| bodies hidden | 1.54 | 146 | 0.49 M |

- **A corpse costs 4.9 draw calls and 36,600 triangles** on average (5 and 44,000 for an opened one near, with its shadow),
  and **0.030 ms** of frame on this machine, **all of it the script's own work**, not the GPU's: three.js walks, sorts and
  submits each one, and every skeleton is worked out and its texture sent again every frame though the body lies still.
- **A still skeleton saves a third** (0.012 ms a body). Shadows are 2 draws and 13,700 triangles a body. Detail levels
  save triangles and no script time. Tier 1 as a whole is **0.0145 ms, 2.5 draws and 9,900 triangles a body**.
- `bakePose` (level 0, 10,700 to 12,600 vertices): best 1.1 to 1.3 ms, median 1.2 to 1.8, on a Husk, Trooper and Brute.
  The three levels of detail share one vertex buffer: 12,950 / 5,460 / 1,790 triangles on a Trooper.

**Decals** (the blood ring filled, all in view down a 40 m hall, then with the player standing on a 3 m spot where
they are all stacked, looking at their feet, so the stack fills the screen):

| Decals | Where | Frame ms | Without decals |
|---|---|---|---|
| 2,048 | spread over 40 m of floor | 1.04 | 1.09 |
| 8,192 | spread over 40 m of floor | 1.46 | 1.13 |
| 250 | stacked, filling the screen | 1.13 | 0.95 |
| 1,000 | stacked, filling the screen | 1.57 | 1.01 |
| 4,000 | stacked, filling the screen | 3.34 | 0.92 |
| 8,192 | stacked, filling the screen | 5.67 | 1.00 |

- Spread out, 8,192 decals cost 0.3 ms: the count is not what costs. **Stacked on screen they cost the GPU 0.57 ms a
  thousand** (the test's mix is about 0.7 m² a decal on 7 m² of floor, so a thousand is about a hundred layers: **0.006 ms
  a layer of a full screen**). Overdraw is the limit, so the rule that stops a soaked spot taking more is what holds it.

**Physics** (headless; fourteen ragdolls, the budget, dropped on a heap of fixed capsules in the ragdolls' own group; the
step over the two seconds of the landing):

| Fixed capsules | Median ms | 90th | Worst |
|---|---|---|---|
| 0 | 1.00 | 1.48 | 2.38 |
| 100 (3 a body) | 1.04 | 1.47 | 2.32 |
| 200 | 0.89 | 1.41 | 2.59 |
| 450 | 1.02 | 1.53 | 2.67 |
| 600 (15 a body) | 1.12 | 1.82 | 2.38 |
| 1,500 | 1.38 | 3.65 | 4.57 |
| 2,250 (150 bodies, every bone) | 1.30 | 2.04 | 2.90 |
| 4,500 | 4.10 | 4.88 | 8.11 |

- Fixed capsules are nearly free up to about 2,250: **a resting body can keep every bone's capsule**, not only its trunk
  and thighs, which is what lets it wake as a ragdoll in exactly the shape it lay in. Past 4,000 the step triples.

**The laptop estimate.** `docs/notes/render.md` timed the laptop (the 8 GB M1) at 7.5 to 9.9 ms for the map with eight
enemies and 12.3 to 15.6 ms with eighteen, both drawn stopped as here: about **0.5 ms a living body in view, at about
150,000 triangles each with its shadow and gear, so about 3.5 ms a million triangles**. The same eight Husks cost this
machine 0.32 ms, 0.04 each. So the laptop's GPU is what a body costs there, by triangles, and its script time is taken as
1.5 times this machine's. By that: a full corpse is about **0.18 ms** on the laptop (36,600 triangles and 0.03 ms of
script), a tier 1 corpse **0.06 ms**, and a baked far body in a shared draw (1,800 triangles, no script) **0.007 ms**.
Today's 40 full corpses all in view are about 7 ms there. A full-screen layer of decals is taken as 12 times this
machine's, 0.07 ms, so twenty layers under the player's feet are 1.4 ms.

## The whole update: what it costs (verify pass, 2026-11-19)

Measured on the final build (`00a6c7e`) against the game before the update (`d2e2f8a`, a second worktree and server) with
`tools/scripts/gore-cost.mjs` (`docs/notes/devtools.md`): a seeded bot fight in real time, every frame drawn at
1440x900 dpr 2, High quality, Mess at Standard, on the development machine (i9-13900K, RTX 4090, load 2 to 5).
**Heavy** is the worst case: up to 48 alive in the Crucible (men in Endless Humans), topped up at five a second and
fought from one spot so the heap grows, bullets, then rockets and grenades, then the Kiln, then bullets, about 420
kills in 75 s, then a walk through the heap. **Normal** is 16 alive, SMG and shotgun, moving. "Script" is the whole
frame's JavaScript, drawing calls included. Two runs of each heavy case, one of each normal. Raw runs:
`tools/out/gore-update/verify/cost/`.

**The physics step is taken twice on more than half of all 60 Hz frames** (fit, step 4). The fix is behind `?onestep=1`
and **off by default** (the lead's call); both are given.

| ms a frame (mean; 95th) | Before | Now, default | Now, `?onestep=1` |
|---|---|---|---|
| **Crucible heavy**: script | 10.3; 12.8 | **13.1; 17.2** | 12.1; 16.1 |
| physics step | 1.56; 2.65 | **5.14; 8.25** | 3.34; 4.5 |
| `gore.update` | 0.38 | 0.87 | 0.93 |
| `render()` | 6.7 | 5.7 | 6.3 |
| frame interval: mean; 95th; worst | 16.7; 16.8; 90 | 16.8; 17.8; 122 | 16.9; 18.0; 133 |
| frames over 16.9 ms | 1.1% | **9.4%** | 6.7% |
| draw calls: mean (most) | 691 (892) | 596 (1,083) | 627 (1,120) |
| triangles: mean (most) | 3.5 M (4.6 M) | 3.4 M (5.4 M) | 3.7 M (6.0 M) |
| walking the heap: script; physics | 10.2; 1.56 | 12.2; 4.94 | 11.2; 3.41 |
| **Endless Humans heavy**: script | 12.1; 14.7 | 11.6; 15.5 | 10.6; 13.6 |
| physics step | 1.81; 2.95 | 3.09; 4.8 | 2.18; 3.1 |
| draw calls; triangles | 908; 3.6 M | 822; 3.8 M | 762; 3.5 M |
| **Crucible normal**: script; physics | 10.0; 1.05 | 8.5; 1.85 | 8.5; 1.42 |
| draw calls; triangles | 504; 2.7 M | 438; 2.1 M | 464; 2.5 M |
| **Endless Humans normal**: script; physics | 7.3; 0.78 | 7.6; 1.57 | 7.0; 0.81 |

- **Drawing is cheaper than before the update** in every scene (fewer draw calls, the same or fewer triangles on
  average): corpses past 32 and loose limbs at rest are baked into two shared meshes, and a crowded heap is drawn
  coarser. The most triangles in one frame is higher (5.4 M against 4.6 M): a rocket in a crowd throws twice the pieces.
- **The cost is the physics step**, in the heap fight above all: 1.6 ms to 5.1 ms. Leaving one switch out at a time
  (on `bd37370`, before fit's last steps; script ms against 14.6 with all on): `?messrest=0` 11.6, `?messpush=0` 13.4,
  `?carry=0` 14.1; `?fire=0`, `?gibthrow=0`, the blood switches, the reaction switches and `?wear=0` are inside the
  noise between runs (about 1 ms); `?messfar=0` is 17.1, since baking is what pays for 120 bodies. So: bodies landing in
  a heap of resting capsules, enemies stirring the dead, and eight deaths on their feet at once.
- **The GPU's own time cannot be read on this machine**: the RTX 4090 is never what holds a frame (its timer reads 5 to
  7 ms in every case, which is the time the commands took to arrive). What a slower GPU pays is reasoned below.
- **Memory.** GPU 530 to 610 MB before, **660 to 780 MB now** (textures 475 to 550 to 600 to 685; buffers 21 to 48 to
  48 to 87). Of that: the decal sheet +43 MB, the floor tiles +6, the baked batches and cut pieces about +35 of buffers,
  and **about 100 to 130 MB of enemy skins that are now on the GPU from load**: the pieces cut from every archetype at
  load are meshes in the scene from the first frame, so each archetype's two 1024 textures are uploaded then, where the
  old game uploaded them when that enemy first appeared. In a long Crucible run both end the same; a mode with six kinds
  now holds all of them. Not fixed (the piece meshes are there so the first gib does not stall); it is the one thing
  here an 8 GB machine could feel. JS heap 54 to 65 MB before, 68 to 83 now. Low or Medium quality: 590 to 600 MB.
- **Load** (development server, page start to in play): Crucible 6.8 to 7.1 s before, 7.5 to 7.8 now; Endless Humans
  3.0 to 3.1 s, 3.9 now. About 0.75 s, as the lanes said.

**With the settings** (Crucible heavy, default physics): Mess at Low 9.3 ms script (physics 2.0, 489 draws, 2.5 M
triangles), under the old game's 10.3; Mess Low and quality Low 8.4 ms, 360 draws, 1.8 M triangles, 593 MB.

### A laptop, reasoned (there is none here)

**The processor.** `docs/notes/render.md` timed the owner's 8 GB M1 at 16.2 ms of script in an 18-husk Crucible fight
that takes this machine 7.8: about half this machine's speed. Chrome's own processor throttle at 2x and 4x, same scenes,
frames a second (fight; walking the heap):

| | Before | Now, as tests run it (no step-down) | Now, as a player gets it (dynamic resolution and the step-down on) | `?onestep=1`, as a player gets it |
|---|---|---|---|---|
| Normal fight, half speed | 58 | 59 | (no step taken) | 56 |
| Heavy fight, half speed | 46; 47 | 29; 26 | **53; 60** | 56; 59 |
| Heavy fight, quarter speed | 16; 20 | 13; 14 | 21; 26 | 21; 26 |

So on a processor like the M1's: **an ordinary fight is what it was; the heap fight would have halved the frame rate,
and with the automatic step-down it is better than the old game** (the step-down takes the heap's capsules, and what is
left draws less than the old game drew). On a machine a quarter of this one's speed the old game was at 16 and this is
at 21: neither is playable in the worst case, and Mess at Low with quality at Low is the setting for it.

**The GPU**, from counts, since nothing here can time one. The M1's own figures in `render.md` (9.5 to 9.9 ms for the
Crucible with eight enemies, 13.6 to 15.6 with eighteen at 2.7 M triangles) fit 5 ms plus 3.5 ms a million triangles.
- **Triangles:** normal 2.7 M before (about 14.5 ms there), 2.1 M now (12.4); heavy 3.5 M (17) and 3.4 M (17), with the
  worst frame 4.6 M (21) and 5.4 M (24). The heavy fight was over 60's budget on that GPU before the update and is
  still: the living are the bulk of it (48 within 26 m are all at full detail, 100,000 to 150,000 triangles each with
  shadow and kit), and that is the old game's, not the update's.
- **Fill:** four times the stains (8,700 against 2,048), up to 192 two-metre ones and sixteen floor tiles. The one view
  of the heap drawn with and without decals on this machine: 0.3 to 0.8 ms now against 0.5 before, which is inside its
  noise. By the mess lane's ratio (a layer costs a laptop twelve times what it costs here) that is 4 to 10 ms standing
  in the heap looking at the floor, against about 6 before: **the part of the update most likely to cost a laptop's
  GPU, and the least certain figure here.** It is fill, so dynamic resolution answers it (down to 38% of the pixels),
  the soak rule caps a spot at six layers, and Mess and quality scale it (2,048 stains and half the big ones at Low).
- **Burning bodies:** flames are particles in the transparent pass (0.1 to 0.5 ms here with a crowd alight) and three
  lights at most out of the preset's eight.
- **Memory:** above. About 0.2 GB more than the old game on a machine that shares 8 GB between everything.

**The original test configuration** used High quality, Standard Mess and adaptive optimization. Fresh installs now use hardware-based starting quality and Standard Mess, with adaptive optimization off. By these
figures a machine like the owner's M1 plays an ordinary fight as it did, and the worst case better than the old game
did (which did not hold 60 there either: 46). **Nothing here was run on a laptop.** The first things to check on one
are the heap fight with the dev overlay up, and memory with other programs open.

## What is proven after the gore update (check pass, 2026-11-19)

The game at the end of the update (`ad39861`) against the game before it (`d2e2f8a`, the live co-op build), each on its
own server. Evidence in `tools/out/gore-update/verify/` in the main checkout: `coop/` (the sweep's table and every run's
folder), `fxrep-*`, `rep-*`, `pods-*` (repeats on both builds), `parity/` (the single-player comparison), `balance/`,
`suite/`.

**Typecheck and tests:** `npx tsc --noEmit` clean; the whole suite three runs in a row on `ad39861`: 261 files, 3,103
tests passed and 7 skipped each time (40, 28.5 and 28.2 s).

### Co-op: 176 of 177 runs pass

Every proof `tools/scripts/coop-all.mjs` knows, suites `guest,clean,four,bad,rtc`. The sweep ran on `00a6c7e`; the one
game change after it (`cb9a461`, a destroyed trunk piece frees its GPU buffers) touches only bodies, so every proof that
touches them ran again on `ad39861` (27 runs: `gore-shots` on all three networks, `gore-bytes`, the six guest's-seat
sessions, `fixhits-predict`, `motion-moves`, `motion-vehicles`, `world-pods`, `fixsession-callins`): all pass.

| Transport, network, players | Passed |
|---|---|
| loopback, clean: 2 / 3 / 4 players | 52 / 27 / 11 of 52 / 27 / 11 |
| loopback, bad (`lag:120,jitter:40,loss:0.05`): 2 / 3 / 4 | 45 of 46 / 20 / 1 |
| real WebRTC, clean: 2 / 3 | 13 / 5 |
| one page | 2 |

Every run that failed on the way, and why. **None of them was the game.**

| Run | Verdict | What was done |
|---|---|---|
| `motion-moves`, 2 players, clean, bad and WebRTC: "burning on the host is burning on the copy, with flames" | **Proof out of date with the update.** It looked for the old single emitter on the chest (`e.burnEmitter`); a body's flames are gore's now, on the whole body | It reads `gore.fire.flaming(char)` as well. 19 of 19 on all three, on the tip |
| `fx-matrix`, 3 players, bad: "lance-beam / far: arc: as many as the shooter's own (72 and 45)" | **A flaky check that fails before the update too.** Five more runs pass (three on the gore build, two on the old); on the old build a watcher drew 45 against the shooter's 65, inside the 35 % allowed by 2.75. The watcher's count drops to about 45 now and then on both builds, and the shooter's count that run decides. The update has no code in the Lance or its effects | Left |
| `world-pods`, 4 players: "every player is offered the shop at the shared pod" | **Flaky proof, before the update too** (the old build failed it once in two). The fourth player was put 2.6 m from the pod on a side where the map's random spot can have a wall or a crate, and was pushed out of reach | A player not offered the shop where it was put is walked round the pod, 2 m out, until it is; where each stood is kept in the evidence. Three of three on the tip |
| `fixsession-callins`, 3 players, bad: "the sentry back on the others' screens once its caller returns" | **Proof timing, before the update too** (old build: two of two fail). The sentry stands 60 s; under the bad network the earlier steps and the 20 s a lost seat is kept took longer, and the sentry had powered down on its own page (`"own": []`) | The proof gives its sentry ten minutes. Six of six on the tip, three under the bad network |
| `guest-seat/defense`, 3 players: "they died by the airstrike" | **Proof too strict, before the update too** (old build: one of three, a target that burned to death; here one thrown below the map's floor, `fell`) | The step's targets are new men: death by the strike's fire, wound or fall counts as the strike's. Two of two on the tip |
| `motion-vehicles` (sweep, and twice on the tip), `guest-seat/outpost` and `outpost@office` (first try) | **The machine**: the balance bots beside them (load 34 to 36); `motion-vehicles` fails its own "the pages really ran at 40 a second" | Passed on a quiet machine; the two seats passed on the runner's retry |
| `fixhits-pins`, 2 players, bad, prediction off: "the body is nailed to the wall" | **Known before the update** (open item 12 in `coop-overhaul.md`): fails four of four here and three of three on the old build, the same numbers. Kill prediction is on in the game | Left |

### Single player: no unintended difference

`node tools/solo-parity.mjs --old <d2e2f8a> --new <ad39861> --long`: 36 scenarios. **15 play the same in every frame and
event** (the four Outpost sections and its death, two Foreclosure sections, Retraining, the main menu, ADS focus,
capture, dropped guns, both movement scenarios, Defense's walls). **21 differ**, and each was read for what must not
change: the end state, every wave's start and the kinds spawned in it, every damage value by weapon, part and type, the
score reasons, magazine sizes, the shortest gap between shots of each gun, and every text a menu or the HUD showed.

- **Where they part:** a round meets a body in another pose (the flinch, the hand to the wound, the struck part on
  physics), so it strikes another part (`death`, `tanks`, `chips`, `defense`, `foreclosure`); a blast moves the men it
  does not kill differently (`callins`); a brute's round 4 frames after he is wounded leaves from his flinch and hits
  (`office`); a man's walk differs by one to three centimetres from 71 s on, not traced further (`humans-waves`,
  `humans-shop`, which end with the same score, kills, credits and gear to the last point); the
  trunk crack's own fields in a kill's event (`damage.torso`, `damage.spill`: `crucible-waves`, `crucible-shop`, which
  otherwise play the same). Every later difference is the fight going another way.
- **Menus:** the one new text is the "Mess" row under Video settings (`menus`, `menus-humans`, `menus-campaign`).
- **Shop:** both shop scenarios end with the same credits, guns and mods: every price, lock and purchase the same.
- **Waves:** the same totals and kinds wherever the fight before was the same, to round 10 (`humans-waves`,
  `office-waves`). In `humans` round 2 is 10 men, not 12: the Commander read a different round 1 (the bot took 247
  damage, not 96) and fielded "rigged pickups" instead of "crossfire". His rule, on another fight.
- **Missions:** every section ends with the same objectives, tags, save and deaths; only which soldier speaks a radio line
  after a hit differs.
- **Weapons, score, credits:** magazine sizes, gaps between shots and per-round damage the same; no score rule differs (a
  different reason appears only for a different kill, e.g. PASTED for a gib).
- **Movement:** both movement scenarios the same. One difference: in `office-waves` at frame 334 the player moved 0.4 m
  when a blast went off 33 m away (G2); with `?gibthrow=0` he lands at frame 418 as on the old game. (On both builds the
  player hangs "in the air" 9.8 cm up for the first 6.7 s at the office start.) **Corrected by agent gore-nudge, the same
  day: no piece reached him.** Gore is not in the player's collision groups and never touched his capsule. The spawn presses
  him into the reception desk and its monitor at distance 0. Which of the two Rapier answered with was settled by its search
  tree, and every body in the world, gore included, is in that tree. The hang ended when that answer flipped, so the
  number of pieces in the world decided when and where he landed, on the old build as on the new. Fixed in the player's
  queries (`docs/notes/player.md`, "Nothing outside the mask changes an answer"): he is out of the desk and on the floor
  on the first frame, and the same with or without any gore.

### Balance: the two rules that change how enemies fight

`tools/scripts/gore-balance.mjs` (its header): one seeded bot plays the game's own waves on a frozen clock. This pass
made it count a hit that would kill as its damage and a heal (a death ended a run part way), damage by type, and every
attack an enemy makes and how many of them while a hit has his aim shaken.

**"A hit spoils his aim" (`?aimspoil=0` against on): no measurable change in damage taken.**

- **Endless Humans** (three seeds, to round 10 or 32 minutes of game time): men fire 4,339 to 6,285 rounds a run and
  **4 to 10 of them while shaken (0.06 to 0.22 %)**. Damage taken, on: 1,905, 10,953, 11,356; off: 1,905, 11,906,
  21,798. The rule on, seed 1, in two runs: 1,905 and 18,426. The script does not level the start as the single-player
  comparison does (when each model finishes loading moves the fight), so the spread from run to run is far larger than
  anything the rule could do.
- **Crucible** (ten seeds, six waves): 33 of 827 attacks (4 %) made while shaken. Damage taken on 221 ± 126 (58 to 517),
  off 200 ± 140 (71 to 560): no difference (Welch t = 0.3).
- **Why so rarely:** `shaken` is gone within `SPOIL.seconds` (0.35 s, sooner after a light hit), and a rifleman's next
  burst comes after a 0.5 to 1.05 s cooldown and a 0.26 s wind-up; only a hit during a burst or a wind-up changes a shot
  (the wind-up's delay of up to 0.2 s is not in the count). As tuned the rule is seen, as a flinch and a late swing,
  more than felt as fewer hits taken. Making it matter would mean a window near a burst's cooldown (about 1 s): a
  balance call for the owner, not changed.

**Fire chips morale (the Kiln in Endless Humans, three seeds; "without" zeroes `FEAR.burning`, `pyre` and
`burnedAlive` in the page): squads break about 7 s sooner, and a third more of the men break.** The same in every seed.

| Men seen, per run | With the rule | Without |
|---|---|---|
| panicked | 69 % (62 to 73) | 58 % (54 to 60) |
| broke | 48 % (44 to 51) | 36 % (28 to 40) |
| seconds from first seen to panic, median | 19.2 (18.2 to 20.2) | 24.8 (23.0 to 25.9) |
| seconds to break, median | 20.5 (19.2 to 21.1) | 27.4 (25.0 to 30.2) |
| lowest morale, mean | 29 | 39 |

A side effect worth knowing: with the rule the Kiln bot cleared 6 to 7 rounds in 32 minutes, without it 7 to 9. Men who
run from a 12 m flame are harder to reach.

## Known limitations

The fit pass (2026-11-19):

- **A baked burnt body goes pale under the weapon light.** A baked body is vertex colours through the far material,
  which has no rule for char: within the light's reach it is lit like anything dark. Bodies are baked at 11 m and
  beyond or out of sight, where the weapon light is weak; one baked in plain sight in a crowded heap can show it.
- **Inside a wound's hole the old fixed fill is unchanged** (`anatomy/interior.ts`): the modelled interior still has
  its own warm light whatever reaches it, so in a dark corner a blown-out chest is brighter than the worn skin round
  it. Left: it is the look of wounds the owner has had since before the update.
- **A body that dies on its feet still ends folded on its knees.** Measured (`PROBE=pose`, six headings): four of six
  SMG collapses and six of six plain drops end with both knees folded right up (2.6 to 2.9 rad). The two knobs that
  exist (topple speed 1.6 to 2.6, the weak leg's lead 0.14 to 0.32) leave it at four of six. Varying it needs a real
  change (a leg that slides out from under) judged by eye, and was not cheap; not done.
- **Two heap tests hang on the dice** (`mess.test.ts`, the strand and the trunk piece on a heap): whether a piece
  thrown onto eight bodies lodges or rolls off depends on its spin. They pass on the suite's seed.

The mess (2026-11-19):

- **The laptop figures are an estimate.** Everything was measured on a desktop (i9-13900K, RTX 4090) and scaled from
  what `docs/notes/render.md` measured on the laptop. Whether Standard holds 60 there in a heap needs the laptop.
- **Trunk pieces and halves are not baked.** At rest they cast no shadow now (28 of them were 110 draws, and are 56),
  and they are 0.05 M triangles between them: one more batch for one more draw was not worth its code. A top half with
  its arms, head and kit is too big for a limb's slot and stays a piece.
- **A baked limb seen close is coarse.** It is the body's coarsest level of detail, a couple of hundred triangles: the
  policy keeps the twelve nearest as themselves and bakes in plain sight only past sixteen, furthest first, so the
  coarse ones are the far ones; one the player then walks up to is put back as soon as it is out of view.
- **A body baked in plain sight softens.** Past 36 characters in front of a player who never looks away the oldest are
  baked where they lie: at 6 m that changes 6% of the pixels round them (the far level's flat colour for the skin's
  weave, a visor's light gone, an opened chest painted dark). Stood up again they are exactly what they were.
- **A round stands a baked body up only if it passes within 14 cm of where one of its capsules lay.** One that only
  clips the edge of a limb goes through it without a mark.
- **Blood still runs out.** The other lanes now put about 170 to 200 decals on the floor a kill; 8,192 is about the
  last forty kills, and a soaked spot stops at 6 layers. The floor texture that would keep it all is agent "decals"'s
  P2, and `Decals.onRetire` is its hook.
- **Heaps are as high as round, slim capsules stack**: about a metre at a chokepoint after 80 kills. A body's capsules
  are slimmer than the body drawn (`RagTuning.colliderScale`), so stacked bodies sink into each other a little.
- **One body holds little up.** A piece that comes down on a single body mostly rolls off it: capsules are round. A
  heap holds pieces in the gaps between its bodies. A trunk piece or a half at rest keeps no shape of its own, so
  nothing lies on one of those.
- **The living still walk through a heap.** Enemies are points on the nav graph: they shove bodies a little and wake one
  now and then, and are never slowed by them. Nor is the player, by the owner's rule.
- **Bodies woken by a walk run past the ragdoll budget for a moment**: up to 18 chains awake running through a heap of
  80, physics 3.4 ms at the 95th percentile on this machine.


- **A body that falls from a stagger leans more than it steps.** On stage 6's drive (`stumble` with no budget) its physical feet get 0.15 to 0.3 m of a catch step the animation swings 0.56 m in 8 frames, so reeling backward it leans over its feet from about frame 8 and goes over. Leg gain did not change it. A body catching its balance has pins on its ankles and covers 0.87 to 1.03 of each step. The same pins on the fall cover 0.69 to 1.05, but then it ends by hip gap, not momentum, which two of stage 6's tests read otherwise; left off until the owner has seen both.
- **A body catching its balance is `downed` to everything else** for up to 2.5 s: it cannot attack, and melee gives it a downed body's low hit volume (`Melee.ts`, `DOWNED_HEIGHT`). Its ghost root does not collide, so it can reel through a neighbour, and into a wall it leaves its animation behind and goes over.

- **A limp body running at 3.8 m/s can vault its planted leg.** Hips stay near 0.6 m for about 0.2 s before it goes down, and it can read as a held stride. Judged from a sheet, not in motion, so it needs someone to watch it. The heel did not change it: shot in the head on the range at 2.7 to 3.2 m/s, the hips were still 0.48 to 0.55 m up 18 frames later, and headless at 3.8 m/s they average 0.57 against 0.48 on the sole.
- **A dead body ends folded on its knees.** It drops through them in 0.3 s and lies back over its shins: head to foot 0.75 m on a Trooper, against 0.96 when it sat on its heels first. A stop at the knee's folded end, 0.1 to 0.35 rad past the rig limit, and a braking zone before it were tried: none laid a body out any longer, and every one propped bodies in a kneel for up to a second. The `sweep` section of the weight probe has the numbers.
- **A Brute killed by a Judge round can freeze with its knees up**, none to two in 18. Lying back, its folded legs are lifted with its thighs, and they stay there. The probe counts this as sitting on its heels.
- **Under the tempo dial more bodies end with a knee up.** At rest with a knee above 0.25 m, of 84 probe deaths a round: 4 to
  8 at 1, 7 to 11 at 0.75, 9 to 14 at 0.6. Nearly all are Brutes (Judge kills and collapses), and a Brute killed in the air
  can come to rest propped with its hips 0.36 to 0.43 m up (two in six rounds at 0.75, never at 1). The cause is the
  resting-pose pull, `neutralCap`, which holds the legs toward the microgravity pose: with it off, 0 of 84 at 1 and 1 of 84
  at 0.6, and nothing propped. Scaling its rate, the ligaments, the joint damping or the settle speeds with the dial changed
  nothing past the noise. Not changed: the pull is how every body settles, so it is the owner's call. It is also why the
  Brute above freezes with its knees up.
- **`weight.test.ts` holds only at 1 for lying flat and lying still.** Run whole on the dial, the file fails about one run in
  four at 0.75 and 0.6: 'lies flat', a dropped Trooper ending with a knee 0.28 to 0.39 m up (the pull above); 'a lethal
  headshot lies still', its hips 0.032 to 0.043 m above where they end, or 0.63 m of motion, after 1 s; now and then 'legs
  keep their gravity during a collapse', 0.165 m against 0.16 (the skate below). The headshot is mostly its window: a fall
  at 0.6 takes 1.29 times as long, and counted from 1.3 s it passes 24 bodies of 24 at 0.6. Only the heels are run on the
  dial in the suite. A default below 1 needs these, and `muscles.test.ts` 'falls at the speed of gravity', made to know the
  dial.
- **A body keeps the speed it died with, and under the dial it falls for longer, so it goes further.** Killed moving at 2 m/s,
  the hips travel 0.95 m at 1, 1.01 at 0.75 and 1.17 at 0.6, 12 bodies each; standing still, 0.12, 0.15 and 0.19. Holding grip
  makes no difference: it is the time in the air. A Brute killed in the air with 2 m/s across slides 0.32 m once lying at 1
  and 0.56 at 0.6. Slowing that speed at death would hold it, at the cost of a body visibly losing a quarter of its speed the
  frame it dies; not done, the owner's call. It is the likely reason a point-blank shotgun goes a little further in the game
  at 0.6: 2.67 m on average over 23 kills against 2.29 at 1 in the same sessions (medians 2.52 and 2.33), where the pellets'
  push is already in the body's speed when the last one kills it. Headless, where it is not, the same kill goes 1.97 against
  1.84.
- **Feet skate more in a collapse under the dial**: a median of 0.18 m in the first 0.6 s at 0.75 and 0.23 at 0.6 on a Trooper,
  against 0.13 at 1, and 0.18 at 0.6 on a Brute against 0.14. A collapse is held up by muscles and a hold on the hips that
  work on the clock, not on gravity, and the feet under them carry less weight. Grip held, at 1.2 and 1.73, or raised only
  while the collapse runs, measured no better.
- **'Jerks a dying body about' is close to its line at 0.6.** Rounds land slowed on the dial, the quiet collapse they are
  compared with does not, so the ratio falls from about 2.3 at 1 to about 1.9 against a line of 1.3: one run in 80 failed, at
  1.21.
- **Not everything that throws a body knows the dial.** Call-ins (the nuke's front, Black Sun) push what they find directly,
  chunks and corpses alike, so under the dial they throw a corpse up to 1/dial as far. `Physics.radialImpulse` throws
  hard-limit bodies (`muscles=0`) at full speed, and sliced halves too, which then fall on the dial, so a blast near the
  halves of a sword kill sends them up to 1/dial as far. Loose limbs (0.62) and sliced halves (0.7) keep their friction, and
  halves their slide speed, so they slide a little further.
- **The end of a collapse steps harder by the probe's measure.** The largest change in the fall's acceleration from 0.6 of the
  way to its fastest is 3.4 to 8.1 m/s² as a six-round mean, against 2.9 to 4.5 with `?weight=0`; single bodies range from 2
  to 15, so only many rounds say anything. The worst is the 0.85 s Trooper collapse. The hips come down steadily from the
  first frame, and in the last 0.3 s of a 1.1 s collapse they fall 0.30 m against 0.51 (0.39 against 0.47 at 0.85 s), so
  less is left for the end. Not looked into.
- **A Brute collapse can still skate**: its feet end 0.30 to 0.47 m from where it stood, against 0.36 to 0.56 before.
- **The death stumble can lurch a whole body** 0.3 to 0.6 m in the first 0.2 s of a collapse, feet and all, about one collapse in nine. It was there before the weight pass. Not looked into.
- **The ragdoll budget is not a hard cap.** Bodies that are fresh, or moving and inside their time, run over it: twelve
  knockdowns, four collapses and a grenade killing six hold 22 chains until the six are at rest, 1.5 s in the test, 1.6 s at
  most. A blast that kills more at once runs all of them for at least 0.6 s. The plan asked for at most 4 over for at most 1 s,
  but knockdowns and collapses are never frozen, so 16 of those plus 6 dead is 22 whatever the budget does, and the only way
  to hold 18 was to freeze four of the six in the air: with the plan's rule they froze 1.4 m up at 0.6 s. In `react-chaos`
  the peak stayed at 11 to 14 chains and the step peak did not rise. A big burst costs more: a grenade into 30 Troopers in
  Chrome held 26 to 27 chains for about 1.7 s, the physics step and gore's update together 5.3 to 5.9 ms at the 99th
  percentile against 4.1 to 4.2 with `?mass=0`. In Node, 30 to 36 killed by one grenade are back to 14 chains 1.0 to 1.2 s
  later, and the frame they die in is cheaper, 7.7 to 14.4 ms against 10.3 to 27.9 for 36, since the old budget froze 22 of
  them in it. The two ceilings tried are in The ragdoll budget. Not tried on the 8 GB M1 in a Crucible-sized wave.
- **A Husk's flinch is 0.242 rad**, against the plan's 0.24 at most, with the plan's own sizes. Left as specified.
- **The head's flinch spring still swings 6 to 8% past rest** (20 to 21% before). It is the plan's (160, 15), 0.59 of critical
  where the others are about 0.8; about (160, 21) would settle it, and would make a head hit's snap about a fifth smaller.
- **A Juggernaut's limbs still outrun its hips in a blast**: fastest hand 1.93 to 1.98 times its hips (1.76 to 1.81 for the
  right hand alone, which is what the plan measured), against the plan's 1.8. Spinning them less makes the hips faster, since
  less of the blast goes into the arms: already 9 to 12% at 1, and at 1.5 for the mass exponent the ratio is 1.63 with the
  hips 13% faster. The two targets pull against each other. In the sandbox `blast` sheet a Juggernaut holds one crouched pose,
  arms tucked, from 0.33 to 0.58 s before it goes down, where with `?mass=0` an arm swings out: heavier, or stiff, by eye.
- **The point-blank shotgun throws shorter in the game**, 1.78 to 1.86 m on average against 2.35 to 2.43 with `?mass=0` (28
  and 30 kills against 12 and 30). The impulse ceiling made no difference to it, and on a Trooper the mass factors are 1,
  which leaves the flinch: the first pellets of a shell flinch the living body on the frame the last one kills it, and the
  springs' speed is read into the speed it dies with (`measureAnimVelocity`). The flinch is smaller now. Not measured on its
  own. Inside the 1.2 to 2.4 m it was meant to stay in, on average; two to four kills in about thirty went under 1.2. The
  mean before was already over 2.4, so that band cannot say whether it got worse.
- **The tempo dial's 'only the floor ends a fall' test hangs on its draw.** Its blast from under a falling body lands with
  the hips over 0.6 m in 7 to 9 tries of 40, before stage 3 as well (`tools/out/fx/airblast.test.ts`, scratch), so it
  passes or fails by what ran before it in the file. 'a body thrown or shot again starts its time over' runs last for that.
- **An arm still passes through its own trunk and head** (`Rag.passes`), so a hand can reach a wound or the face. The rest
  of a body meets itself (2026-12-02).
- **Velocity at death is close, not exact.** Position is continuous, but in a run cycle a bone can change speed in the first
  frame. Feet stopping on the floor is correct. One knee moved 12 cm in that frame, against 2 cm the frame before, in one of
  four samples. I did not find the cause.
- **Slice drops props.** `bakePose` is the body only, so a held gun vanishes on a slice. Ragdoll, sever and gib keep them.
- **Sliced halves are rigid** and take hits on a local bounding box, not the mesh. They cannot be severed further.
- **Loose limbs do not split.** A shot-off arm cannot lose its forearm afterwards. Enough damage bursts it into chunks. The
  same goes for a top half's arms: `SeveredLimb` has no `spawnSevered`.
- **The torso only crawls if cut alive.** A waist cut on a ragdoll or corpse gives an inert top half. It is humanoid-only.
- **Archetypes checked in the browser:** husk, trooper, juggernaut, skitter and drone, with no console errors. Skitter and drone
  spark and throw scrap instead of bleeding. The other archetypes share the humanoid rig but I did not run them. Unit tests use
  the TestDummy.
- **The library pools 96 instances per archetype** and takes the oldest back when it runs out. Gore detects that and lets
  go, so a corpse whose instance went back simply disappears. 48 live enemies plus 40 corpses of one archetype is 88, inside it.
- Pools grow as stacked decals, since `DecalSystem` has no resize: 3 per corpse, each spreading over about four seconds in the shader.
- **`Physics.radialImpulse` moves what it finds.** It collects bodies inside Rapier's query and applies the impulses afterwards. A chunk at rest has given back its body, so a blast only reaches chunks in flight.
- **Get-ups assume flat ground.** Feet and hands are keyed relative to the root, and the root sits on the floor under the chest. On a ramp or stairs a foot will sink or float a little. Not tried. A body beside a wall can stand with the wall inside its stand point, and `trackProgress` walks it out.
- **With `?fire=0` a burn emitter sits on the chest bone** (`EnemyManager`), so it goes down with the body. Only a rig with no
  chest carries it on the root at chest height, and there the flames ride above a body that is down. The new fire has no
  emitter: its flames come off the capsules.
- **A burnt corpse makes no sound.** The burning loop (`audio/reactions.ts`) follows living enemies only; a corpse burns and
  smoulders silently. Sound was left out of the gore update on purpose.
- **Knocked-down bodies have no collision with the player.** They are walked through, like crawlers.
- **A body check needs to land near the middle.** Its strength is how fast the player closes on the body, so at a 12.5 m/s run
  it goes over only when the player meets it within about 0.43 m of its middle; further out it is a glancing blow, and it
  staggers as before. The body's own speed toward the player does not count, so a husk running at the player is no easier to
  floor than one standing. In `lab-contact`'s 'run into a pack' the player meets two husks 0.6 m to either side at about 9 m/s
  and neither goes down; with six in the run's lane (`charge`) all six do. `CHECK_FROM`, `CHECK_MIN`, or the body's own
  speed in the closing, are the knobs, after the owner has charged a Crucible pack.
- **A braced fall does not slow the chest.** Five times what holds an arm up is a few kilograms against an 85 kg trunk, so
  the chest comes down through the hands' landing as fast or faster 0.1 s on (0.3 to 1.8 times its speed at the contact,
  mostly over 1, with the brace giving or not), and on a fall forward the body mostly lands on its knees first and settles
  onto its forearms. The plan's 30 to 60% slower is not met. What the give changes is the arm: on a straight one the elbow
  could lock and prop the body 0.3 s; now it bends. The arms bend under the weight either way in most falls, so its test also
  reads what the reflex asks of the landing hand's elbow: 1.0 to 1.3 rad in 4 to 6 falls of 8, where the stiff brace of
  `?knock=0` never asks past 0.47.
- **Knocked cold, the hands reach the floor before the chest**, in 32 of 32: slack arms at nine tenths of their weight hang
  at the hips, and a body that crumples drops onto them (hands at 0.27 to 0.38 s, chest at 0.37 to 1.05 s). The plan asked for
  the chest first in 3 of 4; a sack does not do that. What tells it from a plain knockdown is the head and arms, not the order.
  Nor does it land sooner: the chest is down 0.03 s later than the same knockdown not knocked cold, on average over eight
  headings (frame 29 against 27), and a fall forward can kneel 0.4 m up for half a second either way. Hanging the slack arms
  bent along the trunk, so one caught under the body would fold, made it 0.06 s later still and was left out
  (`tools/out/fix4/ko.test.ts`).
- **Only one hand reaches the face in the air**, and for 0.22 to 0.38 s at 3 m from a rocket (0.29 on average; 0 to 0.32 and
  0.17 before). The arms wake 0.07 s after the hit and are strong by about 0.2 s, and the arm on the blast's side is thrown
  away from the face; both hands at once, at most 0.15 s. Three times the strength while guarding added 0.07 s on average,
  inside the noise, and was left out. The knockdown test's own blast is too weak to get a hand there at all.
- **A body that falls on its side and gets up face up can lose a wrist for a frame**, 0.3 s into the clip: the left hand
  jumps 0.37 to 0.78 m. Three of 24 sideways knockdowns did it on the code before this stage, two of eight knocked cold here.
  It is in the get-up (`getUp.ts`, `HumanoidAnimator`), not gore, and not looked into. The four headings' handover test
  passes; the knocked-cold test does not check the handover for this reason.
- **Knockdowns are spent by a charge.** Six husks run over hold six of the twelve slots for about a second and a half, so a
  grenade straight after may only stagger some survivors.
- **Pushing up takes 0.55 to 1.3 s, unhurt or not.** The plan asked for 0.5 s for a body that feels nothing. Arms and legs
  carry little of the trunk (the gain limit), so it rises as fast as a lift capped at 0.55 of its weight lets it; stronger
  limbs (`pushGain` 4, 6, 8) and a stiffer or less damped lift changed it by less than the run-to-run spread. Face down it is
  0.62 to 1.13 s (median 0.87); face up, sitting up, mostly 0.55 to 0.6 s, but 1.17 to 1.27 now and then from a body still
  rolling when it starts. The test allows 1.5 s. Each knockdown spends that much longer on physics, inside `maxKnockdowns`.
  For the owner: by the tuning's arithmetic (the push, `upGather` and 0.73 of the rise, against a 0.55 s gather and all of
  it), a Husk takes about as long from landing to standing face up as when the clip did all of it, and about 0.2 s longer
  face down (median); not measured side by side.
- **Face down it pushes to a push-up, not to hands and knees.** The prone clip's key at 0.24 has the arms straight and the
  legs out behind, the ankles where they lay; the knees come under at 0.46, which the clip plays.
- **Pushing up, about 0.9 of the body's weight is carried by help** that is not the floor: the lift's 0.55 and 0.36 from
  arms, legs and head carrying their own weight at `struggle` strength (lying it is 0.19 to 0.26). Counted together under
  the cap, the lift would be left 0.19 of the weight, under the 0.39 at which a body face down got its hips 0.05 m up in
  2 s. For the owner: whether a body pushing up looks light.
- **A Trooper face down pushes with one arm.** In the clip's frame a gun hand hugs the gun, so the other arm and the lift do
  the work, and the shoulders come up on that side first.
- **Knocked down from its knees, it lies on its face with its hips on its knees** for about half a second before it goes
  flat (`react-seq` `riseshot`). A body kneeling rests on its shins; slack arms and legs, or a topple, did not bring the
  hips down sooner past the noise. The upper body is down within 10 frames.
- **A rising Trooper or Gunner hit by a shotgun usually dies.** Felling a body on its way up takes `profile.fall` of shock,
  about four pellets in the chest of a Trooper, 80 damage, more than the 70 it starts with. In the game a Trooper on 52 of
  70 and a Gunner on 72 of 90 both died to one shell. Health grows 8.5% a wave (`waveScale`), so later bodies, and any hit
  that leaves one alive, show the rule; the `riseshot` sheet puts the health back to full and uses 15-damage pellets to show
  it. A Brute's `fall` of 2 is out of a shell's reach.
- **A shell's first pellets still flinch a rising body** before the one that fells it, and `measureAnimVelocity` reads the
  springs into the speed it goes down at, as with the point-blank shotgun below. Not measured on its own.
- **A struggle that never gets there** gathers for the clip's first frame after `upPatience` (2 s), letting the lift go: the
  body drops, then the clip does all of it in the shortened rise. Not seen in any of the probe's runs since the shoulders'
  height replaced the chest's tilt as the test of being up. The same for a limb broken or cut off while it lies there:
  `damage.ts` shortens the rise when it is knocked down, from the limbs it has then (`pushesUp`, the joints `Reflex.canPush`
  reads), and only gore knows at the hand-back.
- **A collapse assumes level ground.** The hips are held at the height they started, so one begun on stairs or at a ledge
  hovers until support fades, then drops. Not tried on stairs. Airborne, call `ragdoll`.
- **A very fast joint still reaches the hard stop.** Past about 30 rad/s the zone is used up in a step or two and the
  stop does the work: peak deceleration 1842 against 2161. Hits that hard are rare, and there the stop is what saves it.
- **The straight end of a hinge has a narrow stop:** 0.14 rad past the limit, not the wide margin of the folded end, because
  `knees and elbows only fold the way they fold` allows 0.25. It was 0.18, and that test sat on the edge of its noise: over
  10 headings the worst knee was 0.36 at 0.18, 0.31 at 0.14 and 0.25 at 0.12, but 0.12 fails the ordinary whip test.
- **Arms can run past their reach** in a full blast, by 0.1 to 1 rad, before ligaments catch them.
- **Twitching varies a lot from body to body.** A burst can move a hand a few centimeters or, rarely, flop a limb 30 to
  40 cm. Judged from numbers and stills, not in motion, so it needs someone to watch it.
- **Ankles ease to rest visually only.** The foot's collider is a ball under the ankle, fixed to the shin, and the visible
  foot reaches about 0.21 m ahead of it with nothing under it, so toes can dip into the floor on a body lying face down.
  Stairs looked right in the sandbox sheets; slopes were not tried. Spine and neck are merged too, and take their curve from
  the chest and head joints.
- **Drones occasionally hit the time limit** and freeze at 7 s instead of about 2.3 s. Seen a few times in long sequences,
  never in 13 isolated runs. On hard limits they always do.
- Rapier's JS API allocates a little inside some calls. Gore passes target objects everywhere it can, but spawning a chain
  allocates descriptors. That happens per event, never per frame.

### Katana slice internals (Step 1)

When a humanoid with internal anatomy (`a.interior` / `a.interiorFar`) is sliced (`Gore.slice` / `SliceField.cut`), the cut keeps the razor-clean planar slice line and 0.14 s hold (`SliceTuning.holdSeconds`) while opening large cavities to reveal the real posed skeleton, organs, coiled bowel, skull, jaw, teeth and brain:

- **Open cavities vs solid limbs (`cutMesh` cavity mode):** Trunk loops (`>= 0.012 m²`, verified by bone-proximity so thick thighs stay solid) and cranium loops (`>= 0.0065 m²` above the jaw line) emit a flat dermal/fat collar ring (`0.012 m`) plus an inward bevel lip (`0.008 m` inset, `-0.012 m` deep) and leave the interior open. A `THREE.BackSide` wet dark-crimson lining (`#240405`, roughness `0.26`, clearcoat `0.85`, `polygonOffset`, `cookable`) shares the clipped outer skin triangles via material group 2 so no sky leaks through at oblique angles. Small loops (limbs, neck) keep solid wet-meat flat caps.
- **Posed internal anatomy clip (`Character.bakeInteriorPose` + `cutInterior`):** Skins live interior triangles (skipping `Part.muscle`, dormant `Part.shard`, hidden/severed bones, already-taken organs in `char.organsGone`, and organs/brain scheduled to spill), clips them on the exact same plane, and closes every traced interior loop with per-part cross-section caps (ivory bone + red marrow lifted `+0.0015 m` above limb caps, hollow cranium rim with diploë so the brain cavity stays open, darker wet organ hues, bowel lumen ring, tooth enamel). Attached as a child `InstancedMesh` on `Half.interior` that tracks burn via `Half.setBurn` and disposes cleanly in `SliceField.remove` / `clear`.
- **Delayed spill on separation (`releaseAt`):** Nothing spills during the 0.14 s hold. Once `releaseAt` elapses in `SliceField.update`, `onSpill` fires once per cut by anatomical region (`classifySliceRegion` / `planSliceSpill`):
  - **Waist / abdomen:** 3 hanging gut ropes (`ropes.hang`) anchored to upper/lower open cavities, 2 loose gut strands (`ropes.spill`), and 1–2 abdominal organs (`stomach`, `liver`).
  - **Chest:** 1–2 thoracic organs (`heart`, `lung`).
  - **Diagonal torso:** up to 3 organs + 2 hanging gut ropes + 1 loose gut strand.
  - **Head (above jaw):** 2 `'brain'` chunks + 2 small `'meat'` scraps (`skipBrain: true` prevents duplicating the brain inside the cap).
  - **Neck / limbs:** zero spill.
  - **Special cases:** `machine`, `damage.vaporize` (molten `sear` cap), and charred bodies (`burn >= FireTuning.sootFrom`) skip wet spill. `SliceField.onDrop` drops hanging ropes when a half begins sinking or is removed.
- **LOD & budget tiers (`SliceTuning.lod`):** Camera distance `<= 14 m`, `<= 2` full slices/frame, `<= 12` active interior halves → `full` (`a.interior`); `14..26 m` or `3..4`/frame or `13..16` active → `far` (`a.interiorFar`); beyond that → fast `flat` cap with `crossings()`.
- **Toggle & sandbox:** `?sliceinsides=0` (or `?underskin=0`) reverts to flat caps for before/after diffs. `/?sandbox=gore&scenario=sliceclose&cut=waist|chest|diagonal|head|neck|vapor|motion` provides close-up proof views.

### Katana slice internals — Step 2 & polish

- **Bloody-red hollow cranium lining:** Clipped cranium `Part.bone` triangles emit a 3rd material group (`BackSide` wet bloody-red meningeal lining `#42080a`, emissive `#180203`, roughness `0.22`, clearcoat `0.95`, `polygonOffset`, `cookable`) inside the open skull bowl while keeping the outer skull table + cut cortical rim crisp pale ivory with its dark-red diploë border.
- **Extremity & cavity-slab culling (`Character.bakeInteriorPose`):** Cached per-archetype interior tables (`WeakMap`) and reusable scratch arrays skip `handL/R` and `footL/R` bones unless the cut plane actually passes through the hand/foot, cull uncut limb shafts / sealed far cavities, and trim interior geometry beyond `0.24 × scale` from the cut plane. Eliminates finger/toe and bent-ragdoll back-bone poke-through while cutting `full` slice time from ~14.8 ms down to ~5.6 ms (`~6.9k` triangles).
- **Cavity-origin coiled spilling (`RopeField.hang` / `spill` + `Gore.pendingSliceSpills`):** Hanging gut loops spawn coiled at the open cavity interior (`payOut` eases rest length from `0.16×` to `1.0×` over `0.26 s` as the halves separate), loose strands coil tightly inside the gap (`coilRadius`), and abdominal/thoracic organs and brain chunks emerge staggered over world time (`0.04 s`–`0.22 s` after release) along the outward gap direction instead of blinking out in front of the body.
- **Live multi-bone `Rag` ragdoll handoff (`SliceField` + `material.ts`):** After the katana hold and `0.16 s` crisp planar slide (`SliceTuning.slideSeconds`), organic multi-bone halves (`>= 2` ragdoll bodies, within `maxRagHalves = 12`) hand off seamlessly to real `Rag` physics with `THREE.SkinnedMesh` (`skinIndex`/`skinWeight` preserved through `bakePose`, `cutMesh`, and `cutInterior`, with `mat3(skinMatrix) * op2QM` normal composition in `material.ts`). Cut-loop vertices are locked to the nearest non-crossed bone so the cut rim never tears or stretches, hanging ropes re-anchor cleanly onto the new skinned `Rag` body (`onReanchor` → `RopeField.reanchor`), and upright standing lower halves receive a gentle knee-buckle nudge so legs collapse naturally instead of freezing upright. `?slicerag=0` reverts to rigid halves for A/B comparison.

### Katana multi-slash grace window & three-beat anime slice FX (Step 3)

- **Three-beat anime slice sequence (applies to BOTH single-slash and multi-slash kills):**
  1. **Beat 1** starts on the killing slash and each follow-up. `planeSegments(..., facing = -2)` traces the whole outer surface. A narrow ribbon bridges the closed cut while the pieces stay pinned and `fx.sliceLinePuff` fires along the blade path. The blood ribbon is `3.6 mm` wide with a `1.8 mm` lift. Scorch and machine seams stay `9 mm` wide and the amber energy-blade seam stays `11 mm` wide.
  2. **Beat 2 (pre-separation telegraph at `sprayAt = releaseAt - sprayLeadSeconds`, once per held body):** While all stacked pieces are still frozen together, pressurized arterial blood spray jets + crimson mist (`fx.sliceSeamSpray`) erupt outward from every stacked cut seam accompanied by the dedicated `katana_slice_spray` hiss SFX (`public/audio/sfx/katana/katana_slice_spray_1.mp3`, mono 44.1 kHz MP3, volume `0.30`, `perFrame: 2`, `pitchJitter: 0.07`). Non-blood targets (`machine`, `vaporize`, `sooted`) emit variant spark/ember/ash pops and skip `katana_slice_spray` and wet blood spills.
  3. **Beat 3 (`releaseAt`):** Immediately disposes all temporary seam ribbons (`activeSeamCount === 0`, zero floating lines), switches all pieces dynamic with distinct per-piece separation vectors across all cut planes, fires deduplicated per-region (`abdomen`, `chest`, `head`) organ/gut/brain spills with coiled cavity `payOut` (plus deferred `stumpSpray` + a brief `postReleaseSpraySeconds` follow-through spray pulse), and hands off `>= 2`-bone pieces to live `Rag` ragdolls after `slideSeconds` (`0.16 s`).
- **Smart multi-slash grace window (`SliceTuning` + `Gore` + `Melee.ts`):**
  - Idle single kill: `holdSeconds = 0.22 s` (`sprayLeadSeconds = 0.11 s`) so single kills stay snappy.
  - Active combo grace: when the player swings or queues another katana slash within melee reach, `gore.extendHeldSlices` extends single-cut held bodies to `comboHoldSeconds = 0.42 s`.
  - Follow-up stacking: katana slashes (not stabs/flurry thrusts) query `gore.queryHeldSlices` and stack additional planes via `gore.addSliceCut` (deduped per swing via `struckHeld`, purely local with zero co-op wire traffic), resetting remaining grace to `followupGraceSeconds = 0.38 s` (`multiSprayLeadSeconds = 0.14 s`), capped at `maxStackedCuts = 4` (hitting 4 cuts triggers Beat 2 immediately) and `maxHoldSeconds = 1.5 s`. Near-duplicate planes (`minPlaneCos = 0.978`, `minPlaneOffset = 0.045`) and post-`sprayAt` cuts are rejected; intersecting X-slashes across open cavities preserve BackSide crimson lining (`cutMesh`) and clipped real interiors (`cutInterior`).
- **Sandbox & tests:** `/?sandbox=gore&scenario=slicemulti&arch=trooper` (add `&audio=1` for real WebAudio, `&slow=0.25` for 4× slow-mo) showcases a 4-slash trooper combo (`cut1..cut4` ~`3–8 ms` per cut); `src/gore/multiSlash.test.ts` covers all 3 beats, grace extension/caps, spill deduplication, non-blood variants, `Melee` integration, cleanup, and 1/2/3/4-cut benchmarks.

### Katana and claymore cut edges and blood strands

`buildSliceWalkMesh` stores the distance to the cut on the connected outer surface in `aSliceRim`. The character shader uses the material weights and the original weave to draw frayed cloth, a raised skin edge and small nicks in armor. These details stay on each piece as it moves and fade under fresh blood.

`SliceStrands` matches vertices along opposite cut edges in the original pose. A widening gap stretches the blood between them, including on immediate claymore chops and the opening portion of a scripted bisection. Sliding faces stay clear. The strands follow each piece through the ragdoll handoff, thin at different rates and retract over `78 ms` after breaking. All visible strands share one draw call.

### Katana slice cut-muscle interior fill & gap sealing

- **Garment & armor gap sealing (`src/gore/cut.ts`):** For organic cuts (`sealGaps`), `cutMesh` repairs backwards-wound Group 0 skin triangles (`fn · vn < 0`), upgrades outline tracing with edge deduplication, smooth-turn branching, and bounded open-chain stitching (`STITCH_CHAIN_MAX_GAP = 0.08`, `STITCH_SELF_MAX_GAP = 0.12`), and seals double-walled shells, concentric enclosing vests (`bridgeAnnulus`), adjacent non-enclosing chest/backplates (`bridgeStripToLoop`), and unclosed single-sided garment `openChains` directly onto the open torso rim with wet cut-muscle cap triangles (Group 1) while suppressing spurious garment-pocket holes in solid caps.
- **Procedural 3D wet fibrous cut-muscle lining (`src/gore/sliced.ts` + `src/gore/sear.ts`):** `cavityWall()` replaces flat `#240405` with an object-space procedural wet fibrous cut-muscle `MeshPhysicalMaterial` (fascicle grain, dark inter-bundle clefts, pale sinew flecks, screen-space derivative normal perturbation, `clearcoat: 0.92`, `roughness: 0.22`, `BackSide`, `polygonOffset`, `cookable` + `materials.patch`). All organic cuts pass `alwaysLining: true` across every LOD and multi-plane stack (including solid limbs, flat LOD, and `vaporize` via `sear(..., lining)`) so clothing/armor diffuse never shows from inside a slice, while `machine === true` archetypes remain 2-material dark metal with no meat lining.
- **One muscle system (owner, 2026-12-06):** this is the only cut-muscle treatment. The katana-executions branch's own
  body-wall bands (skin, fat and muscle rings on cavity rims, the lining drawn inward, spongy lung faces, `bodyWall.test.ts`)
  were removed for it. A katana execution's precut cut (the rising split, the spin cut) passes its insides' cavity options
  with `alwaysLining: true`, so its halves carry this lining; the gut and rip's peel lines its tops as a cavity
  (`lineCavity`), so they carry it too. Where it does not reach: flat solid cap faces keep the cap material (group 1), and
  the real insides (bones, organs) keep their own anatomy material.

### Katana slice dynamic cut-seam bleeding

Organic sliced body parts dynamically bleed, drip, and progressively soak clothing and armor directly from their cut edges/seams (`src/gore/sliceSeamBleed.ts`, wired into `SliceField` in `src/gore/sliced.ts`; `material.ts` and `cut.ts` untouched):

- **Pooled per-victim UV atlas (`256×256×16` RG8 `DataArrayTexture`):** All severed pieces of a victim (including multi-slash stacked cuts up to 4 planes) share one `SliceBloodGroup` layer (`R` = coverage/soak depth, `G` = fresh wet arterial sheen). At `t = 0.0 s`, any pre-existing wound layer from the victim's living `BloodSurfacePool` is copied verbatim and zero pre-painted blood is added, so unwounded cloth starts completely clean. Shared living `char.skinMaterial` is never mutated; each group gets a cloned Group 0 material with an `OP2_BLOOD_FLOW`-calibrated dark wine-crimson fragment shader hook (`wrapSliceMaterial`, roughness down to `0.055`). LRU eviction (`> 16` victims) restores `baseSkin` cleanly.
- **Immediate emergent drips & progressive Overgrowth-style soaking:**
  - `buildSliceWalkMesh` builds zero-GC typed-array adjacency and cut-seam edge tables (welding UV seams across triangle boundaries, tight cut-lip padding `-0.02`, geodesic distance from every cut plane).
  - First wave fires immediately (`t = 0.05–0.25 s`, including during the Beat-1 kinematic hold): `14–22` crisp distinct rivulets (`0.62–1.44 px` brush radius with `0.55 px` min taper and brighter teardrop leading head, staggered speeds `0.10–0.38 m/s`, varied volumes, dual-harmonic cloth-weave meander, occasional forks) emerge around downhill cut perimeters plus sparse rim capillary beads and immediate detached world droplets (`BloodField.drip` / `droplet`) off overhanging lips.
  - Staggered waves pour over `0.25–15 s` alongside a ragged hash-broken downhill soaking front (`downReach` `0.005 → 0.21 m` vs tight uphill capillary wick `0.003 → 0.026 m` over `12.5 s`). Freshness cools at `32 byte/s` (`~8 s`) so live teardrop heads stand out over deeper wine-crimson older trails.
- **Dynamic world-space gravity (rigid + live `Rag`):** Reads rigid half orientation (`Half.q`) before handoff and per-bone world rotation (`onHandoffToRag`) after `handoffToRag`. Existing UV stains stay anchored to the cloth while active and newly spawned droplets bend toward world `-Y`; tilting triggers a fresh spill surge.
- **Wiring & exclusions:** Wired across `cut()`, `addSliceCut()` (lazy `addPlane`, children attached before parent removal), `cutKatana()`, `cutPeel()` (waist + kill planes), `handoffToRag()`, `update()` (runs outside the frozen-physics skip loop so settled pieces keep soaking), `remove()`, and `clear()`. PRNG is isolated (`withRng`) around `DataArrayTexture` / `base.clone()` / `blood.droplet()` calls. Skips `machine === true`, `damage.vaporize === true`, cold burnt/sooted corpses (`burn >= FireTuning.sootFrom`), and `throwPiece` / `throwWreck`.
- **Verification & benchmarks (Range Trooper `arch=trooper`):**
  - Headless progression (horizontal waist cut, upper tipped `-120°` at `0.75 s`): `t = 0.00 s` `0` texels → `0.20 s` `525` (`35` drips, `9` air drops, `0.16 m` down) → `0.75 s` `1,726` → `2.00 s` `3,502` → `5.00 s` `5,808` → `10.00 s` `7,141` (`218` drips, `143` air drops, lower `1.07 m` / tipped upper `0.30 m`). Diagonal 4-piece cut: `0 → 832 → 2,497 → 4,739` texels (`1` shared layer).
  - `src/gore/sliceSeamBleed.test.ts` (9 tests). Cut benchmarks: `sliceInsides` `full=5.33 ms`, `far=6.11 ms`, `flat=3.24 ms`, `5-kill-flurry=24.25 ms`; `multiSlash` `cut1=12.81 ms`, `cut2=10.13 ms`, `cut3=11.02 ms`, `cut4=4.25 ms` (`14` pieces).

### Katana slice anatomical cavities & limb-vs-torso separation barriers

Tightens katana plane-slice cavities to real human anatomy (filling all non-cavity body walls and limbs with solid wet fibrous meat) and emits crisp double skin/clothing separation barriers whenever limbs sit flush against or clip inside the torso (`src/gore/cut.ts`, `src/gore/sliced.ts`, `src/gore/peelBuild.ts`; `src/characters/material.ts` untouched):

- **True anatomical cavity volumes (`buildCavityOptions` + `computeAnatomicalHoles`):** Replaces the uniform `~1.8 cm` rim-only inset with posed 3D tapered super-ellipsoid `CavityVolume` definitions restricted by `BodyGroup` and refitted in 2D (`M = 36` radial bins) to near-plane `interiorGeo` anatomy:
  - **Thoracic (`trunk`):** Strictly inside the ribcage and in front of the thoracic spine (`rb - 0.002 m`); pecs, deltoids, shoulders, lats, arms, and thick posterior back muscles outside the ribs are filled solid with marbled cut meat.
  - **Abdominopelvic (`trunk`):** Anterior visceral pocket tapering into the upper pelvic basin above the pelvic floor (`backClipZ` keeps lumbar/erector-spinae muscles solid).
  - **Cranial (`head`):** Strictly inside the skull vault using a tight `<= 1.4 cm` near-plane diploë band (`sk - 0.0012 m`), filling outer scalp/helmet gaps solid.
  - **Oral (`head`, conditional):** Opens only when `>= 6` near-plane `Part.tooth` vertices cross the cut plane.
  - **100% solid regions & neck airways:** Arms, forearms, legs/thighs, glutes, lower pelvis, upper shoulders, and **neck** stay completely solid (`cavityArea = 0`). Neck slices stamp dark wet oval `AirwayLumen` openings (`cartilage` trachea ring + flattened posterior `mucosa` esophagus) onto the solid cap around the cervical vertebra.
  - **Cap assembly & physics:** Outer loops get a `4.5 mm` dermis ribbon, `bridgeAnnulus` fills everything between outer skin and clipped cavity holes, beveled wet cavity lips frame open windows, and `Part.bone` caps lift `+0.0020 m`. `finish()` samples the 56-point convex `hull` over `skinVertEnd` so extra cap verts do not distort physics hulls; every emitted ribbon/bevel/barrier quad pushes union-find `ties` to its host anchor vertex (zero floating cap islands). Two-pass `traceLoops` `openChains` stitching stitches same-`BodyGroup` first, then allows bounded cross-group stitches on remaining unclosed seams (`<= 0.025 m` limb shoulder seams; `<= 0.08 m` axial `head <-> trunk` neck collar seams). All `plane.p` origin subtractions keep cuts translation-invariant.
- **Limb-vs-torso separation barriers (`BodyGroup`):** Tags vertices/edges/loops into `trunk=0, head=1, armL=2, armR=3, legL=4, legR=5` from `skinIndex`/`skinWeight` (organic cuts bake skin weights even without ragdoll) and samples linearized `SRGB_TO_LIN` `aColor`. Never merges, nest-suppresses, cancels opposite edges, or bridges armor gaps across distinct `BodyGroup`s:
  - **Case 1 (separate loops within `2.5 cm`, touching, or clipping):** Per-loop inward sleeve/skin collar + host-owned recessed dark shadow groove V-trough and vest border.
  - **Case 2 (continuous single-loop armpit fold):** `findArmpitRuns` emits a continuous axilla clothing/skin divider across merged `armL`/`armR` + `trunk` loops strictly below the glenohumeral shoulder joint (`drop >= 0.058 * scale`), keeping true shoulder/deltoid cuts continuous meat.
- **Procedural 3D cut-muscle cap shader (`SliceField.cap`):** Adds object-space fibrous fascicle grain and pale perimysium `septa` webbing gated by `capMeatMask` (leaving ivory bones, pale dermis, blue sleeve collars, and dark shadow grooves clean), modulating `material.clearcoat *= mix(0.08, 1.0, capMeatMask)` in `#include <lights_physical_fragment>`. `CutSide` reports `cavityArea` and `hasBarrier`.
- **Measured Range Trooper (`arch=trooper`, before `0e994d7a1` vs after, zero WebGL/console errors):**
  - Chest (horizontal): `capArea 0.0751 → 0.1233 m² (+64%)`, `cavityArea 0.0434 m²` (`26%` hollow / `74%` solid), `hasBarrier=true`.
  - Waist (horizontal): `capArea 0.0415 → 0.1010 m² (+143%)`, `cavityArea 0.0179 m²` (`15%` hollow / `85%` solid), `hasBarrier=true`.
  - Diagonal torso: `capArea 0.0841 → 0.1237 m² (+47%)`, `cavityArea 0.0304 m²` (`20%` hollow / `80%` solid), `hasBarrier=true`.
  - Head (cranial vault): `capArea 0.0096 → 0.0287 m² (+199%)`, `cavityArea 0.0114 m²` (`28%` hollow, sub-mm diploë fit).
  - Arm clipped (`arms_flush`): `capArea 0.1065 → 0.1420 m² (+33%)`, `cavityArea 0.0434 m²`, `hasBarrier=true`, `pieces 1/1 → 2/2`.
  - Solid suite: thigh `0.0651 m²`, shoulder `0.1459 m²`, tilted neck `0.0588 m²` (all `cavityArea = 0`).
  - Benchmarks (isolated): `sliceInsides` `full=7.26 ms (int=2.06 ms, tris=6897) | far=5.92 ms (int=1.05 ms, tris=3197) | flat=3.24 ms | 5-kill-flurry=26.55 ms`; `multiSlash` `cut1=14.12 ms | cut2=11.70 ms | cut3=13.34 ms | cut4=7.61 ms | pieces=14`.
  - Tests: `src/gore/cut.test.ts` (12), `src/gore/sliceInsides.test.ts` (17), `src/gore/multiSlash.test.ts` (9), `src/gore/peelInsides.test.ts` (12), `src/gore/sliceSeamBleed.test.ts` (9).

### Katana slice anatomical vertebrae & segmented spine

Replaces the generic 7-sided spine tube cross-section with unmistakable anatomical human vertebrae on cut faces and a stacked 3D vertebral column inside open cavities (`src/gore/cut.ts`, `src/gore/sliced.ts`, `src/gore/cutBleed.ts`, `src/characters/anatomy/build.ts`; `src/characters/material.ts` untouched):

- **Posed spine polyline (`SpineCrossSectionSpec`):** `buildCavityOptions()` in `src/gore/sliced.ts` builds a 10-node orthonormalized spine polyline (`sacral → lumbar → thoracic → cervical`) matching `addSpine()`'s posterior offset and forwards it across primary `cutInterior`, `addSliceCut`, `precut`, and `splitInsides` (with `frameOffset` subtraction and `interiorGeoLocal` for translation invariance).
- **Axial / moderate-oblique butterfly cross-section (`|n · tangent| >= 0.42`):** Stamps pre-triangulated regional templates (`lumbar`, `thoracic`, `cervical` w/ bifid spinous process + bilateral transverse foramina strictly posterior to trachea/esophagus lumens with zero overlap, `sacral`) onto **both** `above` and `below` cut faces, aligned to `interiorGeo` via `snapSpineHitToInterior()` and oriented with body anterior (`+forward`) and spinous process posterior (`-forward`). Layered dark periosteal halo, warm ivory cortical rim, ochre trabecular marrow + basivertebral vein dot, recessed dark vertebral foramen, creamy oval spinal cord + organic tapered grey-matter butterfly horns. Fitted strictly inside `>= 4 mm` outer skin margin using a combined `(spinousScale, anteriorShift)` search before uniform scale reduction. All vertices tie to host `capBoneRef` (zero stray detached pieces).
- **Steep diagonal / longitudinal stacked column (`|n · tangent| < 0.42`):** Arc-length-anchored (translation-invariant) `33 mm` pitch emitting alternating ivory-rimmed barrel vertebral bodies (ochre trabecular core) and cool pearly blue-white intervertebral discs (darker nucleus pulposus), a continuous dark epidural spinal canal strip + creamy spinal cord ribbon + central grey line, and directionally clamped inferiorly angled posterior spinous process tips.
- **Zero z-fighting & recessed spine-tube caps:** `cutInterior()` identifies tucked spine-tube `Part.bone` caps (`outer.bone <= 4 && outer.area < 0.025`, within `0.062 * sc` radial / `0.036 * sc` lateral of the spine polyline) and recesses them to `boneLift = -0.0014 m` with warm bone colors so the legacy octagonal bone tube never peeks around stamped butterflies or longitudinal columns.
- **Warm linear palette & `cutBleedable` preservation:** All `VERT_*` linear colors keep `r - max(g, b) <= 0.14` (`VERT_CORTICAL=(0.88,0.79,0.56)`, `VERT_TRABECULAR=(0.54,0.41,0.27)`, `VERT_CORD=(0.90,0.83,0.65)`, `VERT_DISC=(0.68,0.74,0.82)`) so `op2-cut-cap` `capMeatMask == 0`. `src/gore/cutBleed.ts` extends `boneMask` with `isNeutralTissue` (`b >= 0.14`, `r - max(g, b) <= 0.145–0.205`) and lowers bone splash tint `0.42 → 0.24` so cut vertebrae/discs/cord stay readable ivory after delayed cut-face bleed-in (verified at `t = 1.75 s`).
- **Upgraded 3D stacked spine (`addSpine()`):** Lofted with distinct flared warm-ivory endplates (`SPINE_RIM_RGB`), hourglass waist, anterior ridge, posterior spinous nub, and recessed cool-grey intervertebral discs (`SPINE_DISC_RGB`). LOD 0: `768` tris (`+404` vs legacy `364`); LOD 1: `210` tris (`+70` vs legacy `140`).
- **Exclusions & `CutSide` metadata:** `CutSide` reports `hasVertebra`, `vertebraRegion`, `vertebraMode`, and `vertebraTris`. Skips `machine === true`, pure limbs (`BodyGroup !== trunk` / cervical `head`), and grazing front torso slices.
- **Measured Range Trooper (`arch=trooper`, zero WebGL/console errors):**
  - Vertebra tris per cut half: `lumbar` axial `304`, `thoracic` axial `218` (mid-chest) / `302` (`cavity_chest` & `diag_45`), `cervical` axial `304`, steep diagonal `thoracic` longitudinal `218` (`6` stacked barrel bodies + discs + continuous cord).
  - Benchmarks vs `dabd12c48` baseline (`load average ~3.7`): `sliceInsides` `full=7.16 ms` (`7.04 ms`, `int=2.28 ms`, `tris=7143` / `+246`) | `far=5.58 ms` (`5.23 ms`, `int=1.05 ms`, `tris=3244` / `+47`) | `flat=3.10 ms` (`3.18 ms`) | `5-kill-flurry=32.24 ms` (`27.68 ms`); `multiSlash` `cut1=14.48 ms` (`13.76 ms`) | `cut2=11.45 ms` (`11.48 ms`) | `cut3=13.36 ms` (`12.58 ms`) | `cut4=5.17 ms` (`7.62 ms`) | `pieces=14` (`+0`).
  - Tests (`11` files, `115` passing): `src/gore/cut.test.ts` (13), `src/gore/sliceInsides.test.ts` (18), `src/gore/multiSlash.test.ts` (9), `src/gore/peelInsides.test.ts` (12), `src/gore/sliceSeamBleed.test.ts` (9), `src/gore/cutBleed.test.ts` (9), `src/characters/anatomy/` (5 files, 45).

### Violent impact splatter, zero target discs & irregular death pools (`blood/pour` Round 3)

Restores directional spiky splatter for every violent impact, eliminates standalone round concentric-ring "target" discs, and replaces tiny stagnant lying-body puddles with one large irregular glossy body-aligned death pool (`src/gore/pour.ts`, `src/gore/spurt.ts`, `src/gore/index.ts`, `src/gore/rag.ts`, `src/gore/chunks.ts`, `src/render/Decals.ts`, `src/render/decalShader.glsl.ts`, `src/enemies/kickKills.ts`, `src/core/contracts.ts`):

- **Splatter restored for violent events:** Undid Round 2's spurt/floor-scatter routing to `PourField.feedFloorAt` in `src/gore/spurt.ts` so floor-landing arterial spurts paint directional `bleedStroke` streaks again. `Gore.hear()` now calls `splatImpact()` on hard wet ragdoll wall and floor slams (`dv >= 3.2 m/s`, throttled per body via `Rag.nextSlamSplatAt` / `slamSplatsLeft`, reconstructing incoming velocity `v_before = part.v - part.dvDir * part.dv` and firing a `40–80 cm` `decals.big` burst/fan + directional satellite drops + vertical wall drips `decals.run` + floor splash beneath walls; `markWallSplat` prevents double-painting with `KickKills`). `ChunkField` captures pre-step chunk velocity and casts directional `blood.splatRay` on fast limb/gib bounces.
- **Zero standalone round "target" discs:** Lone drops and small stream slices on dry floor (`volume < 0.45`) paint irregular `CELL.drop` droplets via `drySeeds` and promote to a cohesive `PourPool` only after multiple drops or sustained stationary volume (`>= 0.22`) accumulate at the same spot. Fast-moving/flying pour lips (`horizSpeed > 0.35 m/s`) emit throttled directional droplets instead of polka-dot pool trails. Concentric ripples are gated both on CPU (`pool.diameter >= 0.10 m`, never death pools) and in `decalShader.glsl.ts` (`!opDeathPool && opPoolFrac in (0.35, 0.68) && poolMinDim >= 0.14`).
- **One big irregular glossy death pool:** `PourField.startDeathPool()` / `stepDeathPools()` grows ONE body-aligned (`aspect 1.26–1.44`) multi-lobed (`6`-harmonic + domain-warped) deep dark venous-crimson glossy pool (`fract(aDecal.x) = 0.85`, never ripples, dries naturally once done) under each lying dead body, preserving existing floor splatter around it and merging slow drips into the same pool (`joinR = max(0.55, diameter * 0.65)`). Sized by wound severity (`limb < torso < sever`): torso `27.4 cm @ 5 s`, `57.8 cm @ 15 s`, `90.6 cm @ 30 s`; severed limb `91.8 cm @ 15 s` (vs `12.3 / 18.0 / 18.9 cm` and `15.4 cm` before).
- **Performance (6 bleeding Troopers over 10 s on Range, 3 standing + 3 dead/dying, 8 active streaming lips, 10 pools):** `PourField.update` avg `0.0302 ms` (`p95 0.10 ms`), zero extra draw calls, zero hot-path allocations, `ctx.time` only.


## A head cut half off (`gore/hang.ts`, 2026-12-07)

`Gore.severHanging(char, damage, intact)`: `sever` of the head, then a ball joint to the trunk on the side toward `intact`,
with a drive that lays the head onto that shoulder (numbers in `HangTuning`; at most 4 at once). Freezes and wakes with its
body. Used by the katana's face thrust (`docs/notes/executions.md`). Single player only: nothing is sent in co-op.

## A head split in a Y (`gore/ysplit.ts`, 2026-12-08)

`Gore.prepareHeadSplit(char, { seared })` builds it and returns a `HeadSplit`; nothing shows until `mount()`. Built once, in the
pause before the cut.

- **The halves** are his own head as it stands: the skin weighted to the head and neck, and every mesh on the head bone (the
  helmet, its visor, armour plates bolted on), clipped at his middle plane. Each side has a face painted by `tissueAt` (skin,
  fat, skull, brain and its folds, sinuses, teeth, tongue, the neck's bones and cord), capped at the top of the skull so a
  crest or tall hood stays a shell. A stump closes the neck under them.
- **They are drawn, not simulated.** The pair stands in for the head bone (`CharacterInstance.standIn`), so it rides him on
  his feet, on his knees and as a ragdoll, and goes with the body to the pool (`YSplits.update` then frees its geometry and
  shows the originals again). Whoever made it calls `open(left, right)`: each half is turned about its own upright so the cut
  face looks to his front (36 degrees), then leaned out from a hinge at the throat (41 degrees). Sinews stretch between the
  faces and part for good.
- `throat(k)`: a gaping wound on the front of the neck bone before the cut, 0 to 1.
- On mounting, gore stops the throat's pumping spray (`KatanaGore.quiet`) and the stab's artery (`SpurtField.stopOn`) and
  starts the disarm's pour down his front.
- Seared (the energy blade): burnt-dark faces with a thin hot edge (`glow`), no sinews, no blood.

Used by the katana's Y-split (`docs/notes/executions.md`). Single player only: nothing is sent in co-op. Machines and heads
already gone get none. At most 12 kept.

## The cleave: cut down the middle and held whole (`sliceOpts.cleave`, `gore/cleave.ts`, 2026-12-08)

Single player only; `katanaBisect` is its one user (docs/notes/executions.md has the staging). A one-plane cut with
`sliceOpts.cleave` (`SliceField.cutCleave`) makes two halves, **one piece a side whatever islands it holds**, with his real
insides, **pinned exactly where he stood** until `Gore.partCleave`. Nothing bleeds and no seam is drawn until then.
`Gore.cleaveHold()` hands the scene a `CleaveHold`: `open({ depth, slit, top, yaw })` moves the vertices of both halves,
their insides and their split plates (nothing under `depth` moves), `quiver(t, amount, rock, dip)` shivers them (and, for a
blow, rocks both back about their feet by `rock` radians and drops them `dip` metres), `group` is what they
hang in (the arms' occluder). `part()` bakes the ragdoll handoff from the shape they have then, tips each outward about its
foot (`CleaveTuning.spin`, `push`) and puts the handoff back to 0.46 s; `Gore.partCleave` also runs the peel's `revealCut`.

`SliceField.precut` with `{ cleave: true }` works it out ahead (`CleaveBuild`: bake with skin weights, skin cut, insides),
then splits the plates and helmet the plane crosses (`splitGeometry`: clipped triangles, an inner face for a one-sided
shell) and compiles what the halves will draw with, in the world pass and the occluder pass. No cut of any other kind goes
through this code. With the energy blade the halves start to burn away when they are let go, not before.

Tests: `gore/cleave.test.ts` (real Rapier, a skinned capsule man).

## The head canyon (`gore/headCanyon.ts`, `gore/headCanyonBuild.ts`, 2026-12-08)

The `headChop` execution's head: not a slice. `GoreSystem.canyon` (`HeadCanyonGore`: `prepare`, `split`, `carve`, `open`).
Single player only, no slow motion.

**The cut** (`headCanyonBuild.ts`, pure). The head's own skin is taken from his baked pose (triangles with 0.2 or more on the
head bone), into head space, and split twice (about 8,000 triangles) so a coarse head can have a ragged edge. A U-shaped
trench is cut out of it front to back: 6 cm wide at the crown, rounded at the bottom, down to 18.5 cm under the crown (about
the tongue). Each wall is torn its own way (slow bites 9 mm, quick tears 4.5 mm, a few teeth 12 mm) and the middle line
wanders 7 mm. What is left: a **plug** (the skin in the trench, in order of height, so a draw range removes it from the top
down), a **base** below the tongue, and **two halves**. The insides are built with the stump kit: the canyon walls in layers
(torn scalp, fat, a pale ring of skull with its spongy middle, the hollow the brain sat in; the face's meat lower down),
splinters of skull, half a brain a side, the roof of the mouth and upper teeth under each half, the tongue split down its
middle with the lower teeth, throat and brain stem on the floor, and a ragged red lip over the skin's cut edge (hidden until
the hand has passed). Built a piece a frame (`canyonSteps`) from `prepare`.

**On him** through `standIn` on the head bone (the helmet on it is split at the middle into two thrown halves). Skin pieces
wear the body's own material; the insides the stump material with its new `rest` option (grain drawn from the vertices' rest
places, so it does not swim as they bend).

**The halves are soft, not hinged** (`swingFlap`, pure): each has two chains of four joints (back, and a softer front, so it
twists), swinging under gravity less the head's own acceleration, with bend limits, little damping, and collision with the
floor and his shoulders. Let go, a half slaps out to about 130 degrees at its tip, swings back to 80 and flops out again
before it lies near 95; the head's jerks and the fall flap it. Vertices and normals are rewritten on the CPU each frame
while it moves (about 4,000 a half), then it sleeps until the head moves again. Three move at once; a fourth freezes the
oldest.

**What comes out:** strands of flesh across the canyon that thin and part; fine arterial drops in beats for 0.85 s
(`fx.bloodJetDrop`; the fat jet drops and `bloodHit` read as flat coins this close); one artery rope; skull chips; **each
half's brain slides down its side and falls as the very mesh that was in the skull** (lands and stays 30 s), with two small
brain chunks after it; surface blood down his front.

**Cost** (Trooper, RTX 4090 machine, shared load): the bake frame 6 to 10 ms, then the cut a piece a frame; the split under
3 ms, a carve step 1 to 4 ms, the opening 3 to 5 ms, a moving head about 1 ms a frame. Worst frames in the scene 32 to 40 ms
(the face dent's is 67 ms). Shaders are linked at load (`canyon.warm`) and for the arms' occluder pass at the cut.

**Not covered:** co-op (executions are single player); a far-off corpse is drawn from a coarse stand-in without the insides;
a brain or helmet half falls through other bodies (floor only).

## Cuts, sprays and floor contact (2026-12-11)

- A cut stops wound effects, pending pellet swells, delayed co-op openings and physics pins on the bones it takes. An older wound on a retained bone keeps flowing. Releasing a character drops the remaining effects before the same skeleton can be reused. A wave sweep also clears airborne stains associated with the bodies it removes.
- A cauterized cut stays dry through landing and freezing. An earlier open wound can still bleed, and a later penetrating hit can start bleeding again. The resting body retains its bleed severity and cauterization state when it comes back from the distant batch.
- Stump direction and pressure depend on the joint. The first pulse and smaller follow-up beats share the same local direction as the spray emitter. Overlapping follow-up sounds have a 120 ms cooldown. Ribbons on loose pieces sample the moving cut at fixed intervals and integrate gravity for the actual age of each sample.
- Jets share 20 raycasts per frame, including floor probes. Each glob remembers the last position checked, so its next turn covers the deferred distance. A stroke can continue across adjacent coplanar surfaces. A change of plane breaks it. Pour points share four downward probes, including misses over empty space.
- A falling bead books one landing. When the visible effect budget fills, a simulated drop can take its place. The separate blood field shares 24 casts between moving drops, stains and spills. Major marks and one-time landings get a turn even under sustained spray.
- A loose-piece spill grows in one stable decal slot at up to 20 updates per second. A death pool upgraded after settling resumes from its visible edge. Repeated wetness reports at one center refresh that spot, preserving other pools for footprint and soak checks.

### Verification

Use the gore sandbox with `scenario=spurt`, `blooddrip`, `limbs`, `slice`, `explosion`, `ragdoll` and `stairs`. To check late growth, use `hold=1` and `__gore.sheet([60,240,720,1740],2)`. The trail tests compare positions, ages and counts at 20, 60 and 144 Hz. The spurt tests include twelve simultaneous jets crossing a thin wall.

In a local Node CPU benchmark, rebuilding 40 eight-point blood ribbons took a median of 41 μs per draw after the change and 107 μs before it. Each run used one warmup batch and nine timed batches of 1,000 draws. A separate 120-frame test at 60 Hz with twelve jets over empty space measured peak jet queries falling from 32 to 20 per frame. These figures cover the mesh builder and ray counts only. They exclude GPU time and the rest of the game.

## The whip snap's leftover (`whipSnap.ts`, `whipSnapModel.ts`, 2026-12-08)

`gore.whip`, single player: a leg torn off as a held (not yet physical) severed piece with a bare pelvis and a hanging spine
mounted on it (`SeveredPart.mountEnd`, so it goes back with the piece), thrown later as an ordinary loose limb; plus the flesh
leaving a man one way, and the `execute_whipSnap` cone in `gibCone.ts` (`cloud: false` skips the gib's standing cloud). What it
is for: `docs/notes/executions.md`, "The whip snap".
