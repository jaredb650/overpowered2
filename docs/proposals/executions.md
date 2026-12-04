# Executions (glory kills on human soldiers): spec

Status: proposal, 2026-12-04. Nothing here is built. The owner's decisions are fixed and marked **(owner)**; everything else is a
proposal with numbers to tune. The open questions are answered (section 14).

**The build plan is `docs/proposals/executions-build.md`** (stages, who builds what, the contract between the pieces, the fixed
pictures, finish lines, briefs). **Where this file and the build plan differ, the build plan wins.**

### Corrections after checking the code (2026-12-04)

The text below was patched where it was plainly wrong; these are the points a reader must not miss:

1. **The arms vanish with the gun.** `rig.solveArms` hides both arms whenever the gun is hidden, and the gun is holstered for the
   scene. The two-hand layer draws and solves the arms itself (6.2).
2. **The hands would trail him by a frame.** The viewmodel runs before the enemies in a frame. The arms are solved late, in
   `render.beforeDraw`, after he is posed (6.2).
3. **A parked player's `forward` and eye height are not refreshed** (`Player.update` returns early). The scene writes `forward`
   as well as yaw and pitch, lowers the eye itself when it leans or kneels, and a crouched player gets no target (6.1).
4. **There is no hard reach box** (5). `Arm.solve` slides the off-screen shoulder toward any target. What breaks is the arm's
   cut upper end coming on screen when the hand is far or high: stage A measures that limit.
5. **The two cameras matter everywhere, not only at the screen edge** (5, 13). Arms at 58 degrees over a world at 90 draw a
   glove or a pistol 1.8 times the size of his body at the same depth. Both cameras share one field of view during a scene.
6. **He is usually already on his physics body** (`enemies/alwaysOn.ts`, the nearest 8). Setting `carried` hands him back only
   at full strength, so the scene calls `gore.giveBack` at the start (6.3).
7. **`scriptedNpc` already turns his brain off** (no think, no behaviour frame). `flight.ts` needs no edit. The wound clock
   (`enemies/wounds/index.ts`), the morale tick and the prisoners' refuse check do need a guard (6.3).
8. **Units and names:** `gore.fling` takes newton-seconds, not metres a second. There is no damage type `blade`: the knife is
   `slash`, the arm `melee`. The pistol's kill has its own damage (his health + 60, which bursts a head), not `shootSelf`'s.
9. **Postures are one shared table**, so the scenes carry their own shapes as data through a scripted posture.
10. **Soldiers are not one size** (eye height 1.62 m for a Trooper, 1.92 m for a Warden): the camera aims at a point on him.
11. **The world camera's near plane is 0.1 m**, not 0.6 m (13).

## 1. What it is

Get close to a broken or helpless Outpost soldier and **hold the melee key**: the gun goes down and the player kills him by hand in
one of four short first-person scenes (about 1.3 to 1.6 s). The player cannot be hurt while it plays **(owner)**, and gets health
and armour weighted toward whatever is low **(owner)**. A tap of the same key still kicks or head-stomps as today **(owner)**.
Single player only for now **(owner)**. No slow motion **(owner)**.

The four **(owner)**:

| Id | What happens |
|---|---|
| `knife` | Knife up through the chest, then a shove off the blade |
| `pistol` | Grab him by the collar, pistol under the chin, fire |
| `arm` | Tear his arm off and beat him to death with it |
| `grenade` | Stuff a live grenade into his vest and kick him into his friends |

## 2. Who can be executed

Outpost soldiers only (`soldierOf(e)` not null). A man is a target when the player is within reach (below) and he is one of
**(owner)**:

| State | Test (existing code) | Body |
|---|---|---|
| Surrendered, on his knees | `s.surrendered && s.fate === 'surrender' && !s.released && !s.cuffed && !s.collared` (`prisoners.ts kneeling`) | kneeling |
| Cowering | `s.corner === 'cower'` (`flight.ts`) | crouched, counts as kneeling |
| Fatally wounded, on his feet | `s.injuries.condition === 'mortal'` and not floored | standing |
| Floored | `s.injuries.floored`, or `isCrawlingProne(e)` (`weapons/melee/Kick.ts`) | floor (stage E) |
| Panicked, at arm's length | morale state `panicked` or `broken` (`morale.ts moraleState`), no attack in progress (`!e.attack`), within 1.6 m | standing |

Never a target: a boss, a machine, a mission NPC (`e.scriptedNpc`), anyone `pinned` or `carried` (airlift, stakegun, collar),
cuffed or being airlifted, on fire (`e.burning > 0`), a Voice Box recruit (`e.nonHostile`), a fake surrenderer whose pin is out
(`s.fake === 'pinned'`; while he is only `'fumbling'` he can be taken, and that ends his plot), **a riot man, with or without
his shield (owner)**, a man without a head, a man gore is holding on the floor after a knockdown (`gore.downed(char)`).
**Brutes: not in this build (owner).**

**Reach** (flat distance feet to feet): 2.4 m, the man inside a cone of cos 0.6 (about 53 degrees) round the look, height
difference at most 0.6 m, and a clear line from the eye to his chest (`physics.raycast`). Panicked men: 1.6 m. For comparison the
capture prompt reaches 3.1 m (`prisoners.ts REACH`).

**The player** must be alive, on the ground, not crouched, sliding, dashing, mantling, vaulting, climbing or clinging, not
parked (seat, Frame, cutscene), not holding a cooked grenade, and the game not in a co-op session (section 9).

**A place to stand** must exist (section 5). If none does, no prompt: the prompt never offers what it cannot do.

## 3. The key: tap kicks, hold executes

`F` (`melee`) is read in `Weapons.frame` (`src/weapons/Weapons.ts`, `if (c.input.pressed('melee') && this.kicker.canStart ...)
this.startKick()`). Kick picks the stomp itself (`Kick.start` → `findStompTarget`). Executions add one gate there and leave
`Kick.ts` alone:

- **No target in focus: nothing changes.** The kick or stomp starts on the press, as now, with no added delay.
- **A target in focus:** the press starts a hold instead of a kick.
  - Released before **0.20 s**: the kick or stomp starts on release (so a tap near a target kicks, at most 0.2 s late).
  - Released between 0.20 and 0.45 s: nothing. The ring drains. (A half-hold that turned into a kick would hit a kneeling man,
    and `prisoners.ts refuse` makes any man hit on his knees run.)
  - Held to **0.45 s**: the execution starts. Capture's hold is 0.4 s (`capture.ts CUFF_HOLD`), so the two feel alike.
  - The target leaves reach or stops being valid during the hold: the hold ends silently, no kick.
- **The ring:** `ctx.hud.hold?.(fill)` (`ui/hud/holdRing.ts`), fill `(held − 0.12) / 0.33`, so a quick tap never flashes it.
- **Head stomps stay** **(owner)**: on a floored man a tap still stomps (`STOMP`, `Kick.ts`), a hold executes (from stage E; until
  then a floored man is not a target and F works on him exactly as today).
- **Hydraulic Arm** (`progression/hardware.ts`, grabs a limb on `pressed('melee')`): skip its melee grab while an execution target is
  in focus or an execution runs (its interact grab is untouched).

Hook: a small object on the weapon system, `weapons.meleeHold: MeleeHold | null`, set by the executions system at init:

```ts
interface MeleeHold {
  /** A target is in focus and an execution would start now. Read on the press and each frame of the hold. */
  offer(): boolean;
  /** The hold completed: take over. */
  begin(): void;
}
```

### The prompt

`"Hold [F] to execute"`, the key from `input.labelFor('melee')`, drawn with `hud.follow` at his centre like the prisoner prompt,
in a red-orange (`#ff6a3a`). On a surrendered man the prisoner prompt already shows `Tap [E] to question · Hold [E] to capture`
(`Prisoners.prompt`). Two floating labels on one man would overlap, so `Prisoners.prompt` asks the executions system for its part
and joins them on one line:

`Tap [E] to question · Hold [E] to capture · Hold [F] to execute`

The F part appears only inside execution reach (2.4 m); between 2.4 and 3.1 m only the prisoner part shows. Keys E and F never
clash, and only one hold can run at once (the ring shows the fuller).

## 4. Which execution

Picked when the hold completes, from the ones allowed for that man:

| Allowed when | knife | pistol | arm | grenade |
|---|---|---|---|---|
| Standing or kneeling | yes | yes | yes | yes |
| Floor (stage E) | yes | yes | no | no |
| Extra condition | | head whole | the arm nearest the player's right hand whole (`!char.severed.has('armR')`, else `armL` mirrored) | a clear kick lane (section 5) |

Weights, base 1 each:

- Weapon in hand: a pistol (`ultramag`, `judge`, `autoraffica`, `tacker`) → pistol × 3. A key-5 blade (`knife`, `sword`) → knife × 3.
  A club (`crowbar`, `shovel`, `baton`) → arm × 2. A launcher (`rocket`, `mgl`, `satchel`, `quiver`) → grenade × 2.
- Not repeating: each of the last two picked × 0.15, and never the same one three times running.
- `Math.random`, so tests are seeded like every other test.

The prompt does not name the execution: it is a surprise.

## 5. Placing the two bodies

**Arms first** (see corrections 4 and 5 at the top: there is no hard box, and both cameras share one field of view during a
scene). The first-person arms are short and their shoulders sit far under the view (`viewmodels/rig.ts SHOULDER_R/L`,
`docs/notes/viewmodels.md`, "Arms"): a hand can only reach a box in front of the camera, roughly view-space x −0.25..0.25,
y −0.35..0.05, z −0.35..−0.6. And the arms are drawn by a second camera at 58 degrees over a world drawn at 90
(`render/Renderer.ts viewCamera`; `rig.ts toWorld` scales x and y by the ratio of the tangents, about 1.8). So **the victim is
placed for the hands, not the hands for the victim**: the stand distance and camera pitch are chosen so every point the hands
touch on him (collar, chest, chin, wrist, vest) lands inside that box. A test checks it (section 10).

**Where the player stands**, measured from the victim's root along the line to the player:

| Victim | Distance | Camera aims at | Pitch, about |
|---|---|---|---|
| Standing | 0.62 m | his sternum, 0.15 m under the chin | −8° |
| Kneeling or cowering (pulled up straight on his knees) | 0.50 m | his collar | −28° |
| Floor (stage E) | 0.55 m to the side of his chest | his chest | −55° |

**Finding the spot.** Try the player's own side first, then ±35°, ±70°, ±110° round the victim. A spot is good when a capsule the
player's size fits there (`physics.overlapCapsule`), the floor under it is found by a ray down from 1 m up, its height is within
0.35 m of the victim's floor (stairs: one step), and a waist-high ray from the player to it is clear. If no spot is good, slide the
victim up to 0.4 m toward open space (his own capsule checked the same way) and try again. Still nothing: not a target. The check
runs for the focused man only, every 0.1 s, so the prompt is honest and cheap.

**The grenade's kick lane:** a capsule sweep (`physics.sweepCapsule`, radius 0.3) 6 m from his chest along the kick. The kick aims at
the centre of up to three nearest fighting soldiers within 25 m, if that is within ±75° of the player's approach (the stand spot is
then chosen on the far side of him from his friends); otherwise straight away from the player. No 6 m lane in any allowed
direction: grenade not allowed for him.

**Getting there.** Over the first 0.2 s (the "ease in") the player glides from where they were to the spot and turns to the
framing; the victim turns to face the player (yaw eased, same 0.2 s). The glide is at most about 1.9 m, about 9.5 m/s: quick, like a
lunge, never a cut.

## 6. Running the scene

### 6.1 The player and the camera

The same tools the cutscenes and seats use (`campaign/cutscene.ts`, `vehicles/seat.ts`), without handing the view to a seat:

- `player.park(feet)` at the start (`src/player/Player.ts`): no input, no motion, and **nothing can hurt the player**
  (`takeDamage` returns for a parked body unless `exposed`): this is the untouchable rule **(owner)**, hazards included.
- Each frame `player.carry(spot)` moves the parked body along the glide, and the execution writes `player.yaw` and `player.pitch`
  itself from its camera curve. `Player.update` consumes and drops the mouse while parked, so look is locked. The camera rig keeps
  composing from yaw and pitch as normal, so the viewmodel's `toWorld` stays right; `camera.setSeat` is not used.
- Camera curve: ease in to the framing over 0.2 s (smoothstep), then the small moves each scene lists, then hold. Shake and
  punches through `camera.kick`, `addTrauma`, `fovPunch`.
- `weapons.setHolstered(true)` lowers the gun (and stops fire, reload, grenades, kicks, ADS). Brain chips, stims and call-in
  targeting must also refuse while `player.parked`; the builder checks each and adds the guard where missing.
- End: `weapons.setHolstered(false)` about 0.15 s before the end, so the draw (0.14 to 0.34 s) overlaps the exit;
  `player.unpark(0.5)`: 0.5 s more of untouchable, because the fight is standing round the player.
- Clock: the whole scene runs on `ctx.time.playerDt` and nothing else; no `performance.now()`, no timers.

### 6.2 The hands (`src/weapons/viewmodels/execution.ts`, new)

Built like `offhand.ts`, which already plays scripted left-hand moves (grenade, stim, sonar tap) over the gun, but owning **both**
hands:

- A clip is a list of keys. Each key gives, per hand: a target (either a fixed view-space spot, or **on him**: a victim bone plus an
  offset, turned into view space each frame by a new `rig.toView`, the inverse of `rig.toWorld`), a finger pose (`poses.ts HANDS`),
  and what the hand holds. Between keys: the curves in `viewmodels/curves.ts`.
- `ExecHands.weight` (0 to 1, in over 0.12 s, out over 0.2 s) blends both arms in `rig.solveArms` from their normal targets to the
  clip's, and the fingers the same way. `Arm.solve` keeps its wrist relief.
- New finger poses in `poses.ts`: `collar` (fist shut on cloth), `knife` (hammer grip, blade up out of the thumb side), `palm` (flat,
  fingers a little curled, for the shove), `wrist` (round a forearm, like `foregrip` opened 0.15 rad), `stuff` (`ball` with the
  palm forward).
- Props, all view-scene models built once (at first execution, or at load if it costs no frame): the Shiv (`models/knife.ts`), the
  Ultramag (`models/ultramag.ts`) as the pistol, and a second copy of the off-hand grenade (`buildOffhand`). Grips by contact as for
  any gun (`model.hand` / `model.grasp`, `kit/model.ts`).
- New on `ViewmodelRig` (`core/gameplay.ts`, optional so stand-in rigs need not carry them): `execute?(clip: ExecClip | null, victim:
  CharacterInstance | null)` and `toView?(world, out)`.

**The viewmodel is drawn over the world** (the view pass draws first in its own near depth band, `Renderer.ts`, `VIEW_DEPTH_MAX`), so
the glove always covers his body. That is right for a hand on a collar, and wrong for a blade inside a chest: the knife's blade part
is **shortened along its length each frame** to the distance from the guard to his chest surface (chest bone, capsule radius), so it
looks like it goes in. The pistol's muzzle stops 2 cm short of his chin for the same reason.

### 6.3 The victim

He is scripted for the length of the scene, the way the airlift scripts a man on its line (`outpost/airlift.ts`: `pinned`,
`carried`, position set by hand, `resetFeet`):

- On begin: `gore.giveBack(char)` if he is on his physics body, `finishAttack(e, w, true)` (as `Prisoners.grab` does),
  `e.scriptedNpc = e.carried = e.pinned = true`, mode `hold`, velocity, push and
  reel zeroed, a new `s.executing = <id>`. `carried` also keeps him off the "always on his muscles" bodies (`enemies/alwaysOn.ts`
  skips `carried`), so **he is pure animation until the kill**: no physics body to fight the pose, and nothing to pop at the handoff.
- His root (position, yaw) is written by the execution each frame. His posture through `pose(e, ...)` (`outpost/soldier.ts`). His
  animator is stepped on `playerDt` while `s.executing` is set (EnemyManager passes it), so a world slowed by an earlier Focus does
  not split the two bodies; the execution itself never starts or stretches slow motion **(owner)**.
- New postures in `characters/animation/postures.ts`, plus an optional ease `rate` per posture (default 9 as now; the paired ones
  22, so a jolt is a jolt):
  - `held`: on his feet, pulled forward, back arched (bend −0.1), head back (−0.3), hands up at the player's arm (x 0.1, y 0.1,
    z 0.5), tremble 1.
  - `heldKneel`: `held` on his knees (kneel 1, drop 0.25).
  - `impaled`: up on his toes (drop −0.03), arched (bend −0.25), head thrown back (−0.45), hands at his chest (z 0.35), tremble 2.5.
  - `armOut`: one arm pulled straight out to the player, the other hand up; needs a `rightOnly` beside the existing `leftOnly`.
  - `stuffed`: the existing `fumble` (hands at his vest, head down) on his feet as well as on his knees.
  His hands are drawn behind the player's gloves anyway, so posture offsets are enough; hands that track the player's wrist through
  `animation/ik.ts` are a later polish, not needed for stage 1.
- **Wounds before the kill are marks only:** `gore.wound(char, ...)` and blood (`fx`), never `applyDamage`. So nothing changes
  `s.hitAt`, nothing fires `enemy:hit`, and `prisoners.ts refuse` (a man hit on his knees runs) cannot trigger.
- **Nothing else can hurt him:** `e.damageFilter = d => d.source.startsWith('execute_')` for the scene (the field exists on
  `Enemy`). His own squad's rounds at the untouchable player cannot kill him half way.
- The brain is off for him: `scriptedNpc` with mode `hold` already stops his think and his behaviour frame (so `Prisoners.look`,
  `flight.ts standOff` and `plotting` never run for him, and `flight.ts` is not edited). `Soldier.fighting` returns false while
  `executing`; the morale tick, `Prisoners.update`'s refuse check, the wound clock (`enemies/wounds/index.ts`) and the airlift
  skip a man with `s.executing` set.
- Voice: on begin `o.comms.silence(e)` then one existing voiced line, forced (`SayWith.force`): `beg` for a kneeling or cowering
  man, `dying` for a mortal one, `panic` for a panicked one. At the kill `o.comms.silence(e)` cuts it mid-word. Grunts and screams
  from the catalog (below). New written lines are stage D of the build plan **(owner: yes)**.

### 6.4 The kill and the handoff to gore

The kill always goes through the damage model so everything downstream is the same as any death: `o.killOutright(e, d)`
(`outpost/index.ts`, `manager.model.kill`), with `d.source = 'execute_<id>'`, the region and direction each scene gives, and **no
hit-stop** (`killStop` unset). That emits `enemy:killed`, which drives score, morale, Dread, chatter and stats.

Gore takes the body on that frame: the damage model calls `gore.ragdoll` / `headshot`, which start from the bones as posed
(`startRag` reads them and their speed). The victim's root is held still for the last 0.1 s before the kill so the measured speed
has no spike; then the scene's throw is given with `gore.fling(char, impulse)` on the same frame (a launch, not a round's push).
`fling` takes newton-seconds: the speeds in 6.5 are multiplied by his mass.

### 6.5 The four scenes

Times in seconds from the start. "Ease in" is 0 to 0.2 in all four. Sounds are existing ids (`src/audio/catalog.ts`, or synth recipes in
`audio/synth/recipes/` for `weapon_draw` and `grenade_pin`), played at the victim's chest. No new sound files are needed for stages 1 to 5.

**Knife (`execute_knife`), 1.45 s, standing; kneeling has him hauled up straight on his knees by the collar first.**

| t | Player | Victim | Sound |
|---|---|---|---|
| 0.20 | Left hand `collar` on his collar (on him: chest bone +0.12 up). Right hand low right, Shiv in `knife` grip, blade up | `held` (`heldKneel`), pulled 0.1 m in | `gear_rustle` |
| 0.30 | Right hand drops 6 cm, wind-up | | `knife_swing` |
| 0.38 | Thrust up under the ribs (on him: sternum −0.1, 0.25 m along his up-and-back), blade shortens into him. Camera `fovPunch(-3, 0.25)`, `kick(-0.03, 0)` | `impaled`, root up 3 cm. `gore.wound` at the point, `fx` blood burst | `knife_flesh`, `vox_choke` |
| 0.55 | Second jerk upward, 4 cm | tremble 2.5, blood runs (`gore.wound` severity up) | `flesh_slosh` |
| 0.95 | Blade pulled out down and back, full length again | spurt from the wound | `flesh_slosh` |
| 1.05 | **Kill.** Left hand to `palm`, shove 15 cm forward. `damage: slash, region chest, force 60`; thrown 2.8 m/s away, 0.6 up | ragdoll | (gore's landing sounds) |
| 1.05 to 1.45 | Hands out, draw starts at 1.30, unpark at 1.45 | | |

**Pistol (`execute_pistol`), 1.25 s.**

| t | Player | Victim | Sound |
|---|---|---|---|
| 0.20 | Left hand `collar`, yanks him 0.12 m in | `held` / `heldKneel`, chin forced up | `gear_rustle` |
| 0.30 to 0.55 | Right hand brings the Ultramag up from low right, muzzle under the jaw (on him: head bone −0.11 down, +0.05 forward), barrel pointing up and back through the skull | head back further, a whimper | `weapon_draw`, `vox_pain` (pitch 1.15) |
| 0.70 | **Kill.** Shot: flash on the model, slide back, `kick(-0.05, 0)`, `addTrauma(0.3)`. `damage: bullet, region head, force 90, dir up and back` (damage his health + 60, so the head bursts through the damage model's head outcomes) | ragdoll; collapses where he knelt | `ultramag_shot` |
| 0.70 to 0.85 | Left hand keeps the collar for 0.15 s, then opens (the hang by `gore.carry` is not in this build) | | |
| 0.85 to 1.25 | Hands out, draw from 1.10 | | |

**Arm (`execute_arm`), 1.6 s.**

| t | Player | Victim | Sound |
|---|---|---|---|
| 0.20 | Both hands `wrist` on his forearm (on him: forearm bone), pull 0.2 m | `armOut` | `gear_rustle` |
| 0.35 | Left hand moves to his shoulder, `palm`, pushing; right hand twists his arm out | scream starts | `vox_scream` |
| 0.45 | | shoulder gives | `bone_snap` |
| 0.55 | Right hand rips back 0.25 m. `gore.sever(char, 'armR', {type: 'melee', source: 'execute_arm'})` | the other hand to the stump (`hunched`-like), staggers back 0.15 m, spurt (gore's) | `limb_rip` (played here: a direct `gore.sever` emits no `enemy:severed`; not `flesh_tear`, which made mud layered on it, `audio.md`) |
| 0.55 to 0.85 | The torn arm, a **world** body held in the right hand by its wrist (below), comes up over the right shoulder | | |
| 0.85 to 1.05 | Overhead swing down and across, the shoulder end leading | | `sword_swing` pitched 0.7 |
| 1.05 | **Kill.** The shoulder end meets his head: `damage: melee, region head, force 140, dir across`; `gore.fling` 3.5 m/s sideways; camera `addTrauma(0.4)` | ragdoll | `hit_punch`, `bone_crack` |
| 1.25 | The arm is tossed aside (released to physics with the hand's speed) | | |
| 1.6 | draw from 1.45, unpark | | |

The torn arm stays in the **world** scene (it is his real limb, with his sleeve, light and blood), held kinematic at the right hand's
world position (`rig.toWorld` of the grip socket) each frame. The glove is drawn over it, which is exactly right for a fist round a
wrist. Needs two small gore additions: `SeverResult.limb?: CorpseHit` (the piece `sever` just made) and `gore.holdPart?(hit,
matrix | null, velocity?)` (kinematic while held, back to physics with that velocity when let go). The Hydraulic Arm's capsule is
not reusable for this.

**Grenade (`execute_grenade`), 1.10 s locked, blast at 2.05.**

| t | Player | Victim | Sound |
|---|---|---|---|
| 0.20 | Left hand `collar` on his vest strap. Right hand up from low right with a frag (`stuff`) | `held` | `gear_rustle` |
| 0.45 | Left hand pulls the ring off the grenade (thumb hook); the pin and ring fly off as a small cosmetic piece | sees it: head down | `grenade_pin` |
| 0.55 | Right hand jams it into the front of his vest (on him: chest bone, +0.14 forward). A frag projectile, fused **1.5 s**, stuck to his chest bone through the sticky hold (`weapons/Projectiles.ts`, `hold.ts`, as a sticky charge rides a body), `source: 'execute_grenade'` | `stuffed`: both hands claw at his vest | `gear_rustle` |
| 0.70 | Both hands let go and drop out of view | | |
| 0.75 to 0.80 | First-person **Sparta kick** clip (`viewmodel.kick('kick', 0.28)`, legs from `legs.ts`) | | `kick_swing` |
| 0.80 | Boot lands: `ragdoll` + `gore.fling` 9 m/s along the kick lane, 3 m/s up (lands about 8 to 10 m out); he is still alive in the air | screaming in flight | `kick_hit`, `vox_scream` |
| 1.10 | Unpark (0.5 s grace), draw already running from 0.95 | | |
| 2.05 | **Kill.** Blast at his chest: frag radius 7 m, damage 190 (`TUNING.grenade`), and he is gibbed outright (`gib: true`). **Never hurts the player.** Squad chatter's "something's stuck on him" talk (`stuckOnYou` / `stuckWhat`) can fire on its own, since it reads stuck bodies | gibs | the frag's own blast |

Whose grenade: **always a free one (owner).** Nobody's count changes. Built without a real projectile: the scene keeps the 1.5 s
fuse itself and sets off one blast at his chest that cannot hurt the player (`selfDamage: 0`); the "something's stuck on him"
chatter does not fire.

### 6.6 Interruptions

There are very few, by design: the player cannot be hurt (parked), the victim cannot be hurt by anyone else (`damageFilter`), and
he has no brain. What is left:

| What | What happens |
|---|---|
| A level script takes over (cutscene, section change, teleport, wave-end screen, shop, run end) | The mission runner and cutscene player call `executions.abort('script')` before they park the player or take the camera. Abort: if the kill has not happened, it happens now (the scene's kill damage, no animation, so the counts stay right); props hidden, hands out, gun drawn, player unparked with no grace, the camera left where the script wants it |
| Pause | Everything stops with the clock (`ctx.time.paused`); nothing to do |
| The run resets or the map unloads | `reset()` drops everything without a kill |
| The grenade victim is killed in the air by the player | Still counts as this execution (`s.executing` is still set; the grenade still goes off) |
| Player death | Impossible while parked; hazards included |

### 6.7 What the AI sees

- **No pause.** Squads keep fighting; their rounds hit nothing (the player is parked, the victim filtered). Doom works this way and
  the untouchable rule makes it fair. **(owner: they keep shooting.)**
- **Witnesses**, at the kill: every fighting man in his squad or within `WITNESS_RANGE` (14 m, `morale.ts`), as in
  `Outpost.onKilled`, loses `FEAR.execution` (20) + `FEAR.brutal` (7) = **27** morale for any execution (an ordinary death is 10 to 17,
  a prisoner shot is 20).
- Chatter reacts through what is already there: `enemy:executed` (prisoners) drives `prisonerSeen` etc. (`chatter/witness.ts`); for
  the others `kit.ts deathFlags` maps the source: `execute_grenade` reads as kicked (the "flew past" rows), `execute_arm` as blunt,
  `execute_pistol` and `execute_knife` as a plain "man down" until new rows exist.
- The pistol is a gunshot to `acoustics.ts`, the grenade a blast; the knife and the arm make no gunshot noise (quiet in stealth).

## 7. Morale, prisoners and Dread

- **A surrendered man executed counts as an executed prisoner (owner).** Because nothing before the kill goes through
  `applyDamage`, he is still `surrendered` when he dies, and the kill's source (`execute_*`) passes the existing check in
  `Outpost.onKilled` (`!(source in ROLE_OF) && source !== 'frag' && !GIFT_SOURCES`), so `captives.executed++` and `enemy:executed`
  fire exactly once. The grenade victim's blast carries `execute_grenade`, not `frag`, so he counts too. That feeds, unchanged:
  - `flight.ts cornerWeights`: each executed prisoner makes surrender rarer (`dread = 1 + executed × 0.5`), fighting likelier
    (`× (1 + executed × 0.25)`), and from 2 a cornered man may shoot himself (`SELF_EXECUTIONS`).
  - The Commander's `executions` habit (`commander/index.ts`, round.executions; adaptations `noSurrender` from 2,
    `falseSurrender` from 3).
  - Progression's `onExecuted`: the Geneva Suggestion score (+400) and perk.
- **Other targets** (cowering, mortal, floored, panicked) are not prisoners: they do not raise `captives.executed` **(owner)**.
- **Dread:** `KillBrutality` gets `executed?: boolean`, and `killDread` adds **+5** for it, on top of what the gore already adds
  (headshot +1.5 for the pistol, one limb +1.5 for the arm, gibbed +4 for the grenade). With the base 2.5 an execution is 7.5 to 11.5,
  before the spree multiplier.

## 8. The reward

Given at the kill (for the grenade, at the kick, so the player has it before they are exposed again), as numbers on the HUD feed
(`EXECUTED  +30 HEALTH  +30 ARMOUR`) and four to six small orbs flying from him to the player (`fx.arc`, as the Vampire drain does)
in the existing health and armour pickup colours with the existing pickup sounds.

Pool: **10 + 10 guaranteed, 40 split by need**, using max health 100 (`player/tuning.ts`) and treating 100 armour as "enough" (the cap
is 200):

```
h = 1 - health / maxHealth                 // 0 full .. 1 empty
a = 1 - min(armor, 100) / 100
w = h + a > 0 ? h / (h + a) : 0            // share for health
health += min(maxHealth - health, round(10 + 40 * w))
armor  += round(10 + 40 * (1 - w))         // addArmor caps at armorCap (200)
```

| Before | Gets |
|---|---|
| 25 health, 100 armour | +50 health, +10 armour |
| 100 health, 0 armour | +0 health, +50 armour |
| 50 health, 50 armour | +30 health, +30 armour |
| 80 health, 20 armour | +18 health (all that is missing), +42 armour |
| 100 health, 150 armour | +10 armour |

For scale: an armour pickup is 25, heavy armour 100 (`progression/data.ts`), regeneration 5 a second after 3 s.

**Score and streaks:** the kill scores as any kill (enemy score × combo), plus a new style row `executed: { label: 'EXECUTED', bonus:
150 }` in `STYLE` (`progression/data.ts`); prisoners also get the Geneva Suggestion as above. Add `execute` to the close-quarters
pattern (`progression/index.ts SWORD`), so it trips Adrenaline like a kick or stomp, and count it as brutal for the Executioner
implant ("sever, gib, slice, execution").

## 9. Single player only (owner)

`Executions.allowed()` is false whenever `ctx.coop?.world` exists (host or guest, any number of players), in PvP, and with the dev
switch `?executions=0` (`DevFlags.executions`, `core/devflags.ts`). When it is false the system does no target search, shows no
prompt, and `meleeHold.offer()` returns false, so **F behaves exactly as today in co-op**, with no added delay. Nothing is sent over
the network, so nothing needs a `REMOTE_FX` or `FireNote` row. For later: the host would have to own the victim (`net/authority.ts`),
the parked player's invulnerability would have to be the host's, and every screen would have to see the paired scene.

## 10. Where it lives and the events

- `src/enemies/outpost/executions/`: `index.ts` (the `Executions` system, owned by `Outpost` beside `Prisoners`, updated after it),
  `targets.ts` (who is a target, pure), `place.ts` (the stand spot and kick lane), `pick.ts` (which execution, pure), `reward.ts`
  (pure), `clips.ts` (the four timelines as data), plus tests. Everything reached through `w.ctx`: `weapons`, `viewmodel`, `player`,
  `camera`, `gore`, `audio`, `hud`, `fx`, `input`.
- Contract additions: `WeaponSystem.meleeHold`, `ViewmodelRig.execute?` and `toView?`, `GoreSystem.holdPart?` and
  `SeverResult.limb?`, `Soldier.executing`, `KillBrutality.executed`.
- Events (`GameEvents`): `execution:start { enemy, kind }`, `execution:kill { enemy, kind, health, armour }`, `execution:end { enemy,
  kind, aborted }`.
- No allocation per frame: one scene at a time, all vectors and the clip state reused.
- A cheat-panel row in the lab (`src/lab/`): executions on or off, and "next execution" forced to one kind.

## 11. Testing

**Vitest** (next to the code, pure where possible):

- `targets.test.ts`: every row of section 2, yes and no, including boss, burning, cuffed, collared, fake with the pin out, co-op
  world present, player sliding or parked.
- `hold.test.ts`: release at 0.1 s kicks; at 0.3 s does nothing; 0.45 s executes; no target kicks on the press with no delay; ring
  fill values; target lost mid-hold.
- `pick.test.ts`: weights by state and weapon; arm needs the arm; grenade needs the lane; no three in a row over 1,000 seeded picks.
- `reward.test.ts`: the table in section 8.
- `clips.test.ts`: per clip, keys in order, exactly one kill key, locked time ≤ 1.6 s, hands home and gun drawing by the end.
- `reach.test.ts`: with a stand-in camera at 90 and 58 degrees, every "on him" point of every clip, at every stand distance and
  pitch in section 5, lands inside the hands' box.
- `outpost` integration (stand-in world, as `outpost.test.ts` / `capture.test.ts` do): a surrendered man executed raises
  `captives.executed` once and emits `enemy:executed` once; a cowering one does not; the grenade victim killed by the blast counts;
  witnesses lose 27; the victim cannot be killed by another source mid-scene; `refuse` never fires; the player takes no damage
  during and for 0.5 s after.
- Then the whole suite.

**Sandbox `/?sandbox=executions`** (`src/sandbox/executions.ts`): a flat yard and a stair, one trooper in each state (standing
mortal, kneeling, cowering, panicked, floored), a wall close behind one of them, a squad 15 m off for the grenade. URL
`&exec=knife&state=kneel` and `window.__exec.play(kind, state)` / `step(seconds)` for scripts.

**Pictures** (`tools/out/executions/`):

- A contact sheet of each kind in each state (4 × 2 now, + floor later):
  `node tools/sheet.mjs --port <yours> --url "/?sandbox=executions&exec=knife&state=stand" --eval "window.__exec.play()" --out tools/out/executions/knife-stand.png`,
  and `--video` for each, since none of this reads from a single frame.
- Close-ups at **dpr 2, 1440 × 900** of the hands at grab, contact and kill for each kind, frozen with
  `tools/scripts/steady-shot.mjs`, and the wrist bends measured as `tools/scripts/hands-grips.mjs` does (relaxed within about 25°;
  past 40° reads as broken).
- The ragdoll handoff: a 24-frame sheet from 0.1 s before the kill to 0.5 s after, for each kind.
- A live proof `tools/scripts/executions-live.mjs`: Endless Humans, a bot gets a surrender and holds F; logs the kind, the counts,
  the morale drop of witnesses, the reward, and that F on no target still kicks on the press.

## 12. Build order

1. **Plumbing, no animation.** `MeleeHold` in `Weapons.frame`, targets, stand spot check, the prompt (with the prisoner prompt
   joined), the co-op gate, the dev switch. A completed hold kills at once with the right source, counts, fear, Dread, reward and
   score. All the logic tests. The owner can feel the tap and hold.
2. **One execution end to end: the pistol**, standing and kneeling. It is the shortest and its gore is the existing head shot. Park,
   glide, camera curve, `execution.ts` hands with `toView`, `collar` pose, the Ultramag prop, `held` postures, sounds, the handoff.
   Sandbox, sheets, close-ups. **Owner playtest before going on.**
3. **Knife**: the shortening blade, `impaled`, the shove.
4. **Grenade**: the stuck fused frag, kick lane and direction toward his friends, the kick clip, the blast that never hurts the player.
5. **Arm**: `gore.holdPart`, `SeverResult.limb`, the swing. The hardest, so last.
6. **Floor variants** (knife and pistol on a man down, including one gore holds, by `gore.carry` / `aloft`), Brutes at their size,
   the collar hang after the pistol shot, new voice rows if the owner approves.

**Superseded: the stages, builders and order are in `docs/proposals/executions-build.md`, section 2** (A core, B pistol, C knife
/ grenade / arm, D voice, E floor; Brutes and the collar hang are not in this build).

Each stage: notes in a new `docs/notes/executions.md`, plus `outpost.md` (targets, morale), `viewmodels.md` (the hands layer),
`player.md` (parking for it), `audio.md` if a sound is added.

## 13. Risks

- **Hand grips.** Hands have gone wrong before on three separate counts (socket, finger pose, forearm; `viewmodels.md`, "Hand
  frames and contact"). Mitigation: every grip authored by contact with `model.grasp`, new poses checked at dpr 2, wrist bends
  measured, the owner plays stage B before stage C copies the method.
- **Two cameras.** Contacts near the screen edge drift with the world FOV setting (the 90/58 ratio changes with it). Keep every
  contact within the middle half of the screen; "on him" targets are recomputed every frame, so they follow any FOV.
- **Clipping.** The glove covers his body (fine); his body can poke through walls if the spot check is wrong (the capsule checks
  exist for that); no part of him may come within 0.30 m of the camera (the near plane is 0.1 m; check in the close-ups); the knife's
  shortening must match his chest surface or the blade shows through his back.
- **Ragdoll pop at the handoff.** Mitigated by keeping him pure animation (`carried`), holding his root still for 0.1 s before the
  kill, and giving the throw with `gore.fling`. Checked with the 24-frame handoff sheets.
- **The tap delay.** Near a target a kick fires on release, up to 0.2 s late. Unavoidable with one key for tap and hold; the
  owner should feel it in stage 1.
- **Prisoner rules leaking.** Anything in the scene that counted as a hit would make a kneeling man run (`refuse`). Kept out by never
  calling `applyDamage` before the kill; tested.

## 14. The owner's answers (2026-12-04, final)

1. **Hold time:** 0.45 s to execute, a tap is under 0.2 s. Yes.
2. **Enemies during an execution:** they keep shooting. The player is untouchable.
3. **Reward:** as section 8. No ammo.
4. **The grenade:** always a free grenade.
5. **Men on the floor:** knife and pistol only, at first.
6. **Brutes:** later, not in this build.
7. **New voice lines:** yes. A few victim and witness lines, voiced locally with Breeze TTS 2.
8. **A man who did not surrender:** executing him is not a prisoner execution.
9. **The pistol:** always the Ultramag.
10. **Riot men:** no. They cannot be executed, even with the shield broken.

Also: single player only, no slow motion, head stomps stay as they are.
