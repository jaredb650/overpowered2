# Executions (as built)

Tap F at a broken or helpless Outpost soldier: the gun goes down and the player kills him by hand in a short first-person
scene. Plan and contract: `docs/proposals/executions-build.md`; spec: `docs/proposals/executions.md`. This note is what stage A
(the core) really built, with its numbers. Each later stage adds its own section at the end.

Single player only. No slow motion, no hit-stop. Head stomps and kicks are unchanged (`Kick.ts` is not edited).

## Stage A: the core

### Files

| File | What |
|---|---|
| `src/enemies/outpost/executions/index.ts` | `Executions`, owned by `Outpost` beside `Prisoners` and updated right after it. Focus, prompt, hold, the scene's run, the kill, the reward, aborts, `metrics()` |
| `executions/targets.ts` | Who is a target and from where (pure): `execState`, `inReach`, `playerMay`, `BODY_OF`, `NEVER` |
| `executions/place.ts` | The stand spot (and sliding him toward open space) and the grenade's kick lane, on a small `PlaceWorld` |
| `executions/pick.ts` | Which scene: weights, the weapon in hand, no three running, placeholders weigh 0 |
| `executions/reward.ts` | 10 + 10 sure, 40 split by need (pure) |
| `executions/scene.ts` | The contract types (build plan 4.2), eases, key spans, the table of points on him, limits (`REACH`, framing ranges), `checkScene` |
| `executions/registry.ts`, `placeholder.ts`, `scenes/*.ts` | The scene files (seven, then the katana's eight); each starts as `export default placeholder('<id>')` |
| `executions/cutMetrics.ts` | The katana's per-cut numbers from its history (pure): `edgeLead`, `windup`, `cutTip`, `stop`, `planeErr` (see "Katana") |
| `executions/voice.ts` | Today's voiced lines (stage D replaces its insides) |
| `src/weapons/viewmodels/execution.ts` | The two-hand layer (`ExecHands`) and the three props |
| `src/sandbox/executions.ts`, `tools/scripts/exec-sheet.mjs`, `exec-still.mjs`, `exec-measure.mjs`, `executions-live.mjs` | The test page and the picture and proof scripts |

Hooks in shared files (small): `Weapons.ts` (the hold on F), `core/gameplay.ts` (`MeleeHold`, `ViewmodelRig.execHands`/`toView`,
events), `core/contracts.ts` (`SeverResult.limb`, `GoreSystem.holdPart`), `core/devflags.ts` (`executions`, `?executions=0`),
`viewmodels/rig.ts` (builds `ExecHands`, skips its own arm solve while a scene owns the arms, `toView`, exports the shoulder
points), `EnemyManager.ts` (the victim steps on `playerDt`), `outpost/index.ts` (owns the system; witnesses; Dread),
`soldier.ts` (`executing`; `fighting` is false while set), `prisoners.ts` (refuse check and capture focus skip him; the joined
prompt), `morale.ts` (`KillBrutality.executed`, +5), `wounds/index.ts` (one guard: his wound clock waits), `postures.ts` and
`HumanoidAnimator.ts` (a scripted shape, `rightOnly`, an ease rate per shape), `gore/index.ts` (`holdPart`, `SeverResult.limb`),
`progression/data.ts` (style row `EXECUTED` +150), `progression/index.ts` (the style row on `execution:kill`; `execute_` trips
Adrenaline), `progression/hardware.ts` (Hydraulic Arm), `lab/panel.ts` (one row), `campaign/cutscene.ts` and `campaign/host.ts`
(emit `execution:abort`), `ui/hud/worldlayer.ts` (the melee key's prompts count as interact prompts, so the F prompt stays in the
world). Approved extras: `contracts/chips.ts` (no brain chip starts while the player is parked) and `net/world/credit.ts`
(`execute_` is a player-made source). From the fix round: `core/time.ts` (`scaleLock`: no hit-stop or new time scale while a
scene runs) and `enemies/outpost/chatter/outcomes.ts` (no outcome roll for a man being executed).

### The key

**Every execution is a tap of F** (owner, 2026-12-05; there is no hold, no ring and no "hold" in a prompt).
`Weapons.meleePress()` is the one place F is decided: if the executions system offers a man (`meleeHold.offer()`), the press
starts his scene at once (`meleeHold.begin()`); else the bayonet, if fitted; else the kick, on the press, the same frame as
before. A cooked grenade in the hand: nothing is offered. The Hydraulic Arm's melee grab is skipped while a target is offered;
its interact grab is untouched. (Stage A's tap-and-hold timing, `hold.ts`, was dead code after the switch to tap F and was
deleted with its test; the names `MeleeHold`, `holdOn` and `holdState` are names only.)

**One man.** The man in focus is checked whole every frame (`Executions.check(s, state, true)`): the player free, he still in that
state and offered, in reach and in the cone, his chest in clear sight, and a place to stand found again (the full look over every
man runs every 0.1 s), so turning away, stepping out of reach or a blocked spot drops him at once, prompt and all. One answer a
frame, cached; the rays write into one reused result (`raycastInto`), so the check makes nothing. The grenade's kick lane (a
sweep) is worked out only by the look and at the start. The prompt marker is placed again whenever the man changes, even with
the same text.

**The weapon takes no input** from that press to the scene's release (`meleeHold.locked()`): no switch, grenade, cook, fire,
reload, sticky or satchel detonation (RMB), or aiming down the sights. A draw under way goes on. Normal input comes back at
release; the 0.5 s after it is damage grace only (decision 2026-12-04). A grenade cooking in the hand: no target is offered, no
prompt shows and nothing starts (`WeaponSystem.grenadeCooking`).

### Who, and from where

`targets.ts`, checked in this order: surrendered on his knees (kneel), cowering (kneel), floored or crawling prone (floor: offered
only once a scene lists `floor`, so not before stage E), mortally wounded on his feet (stand), panicked or broken with no attack
under way (stand). Never: dead, a boss, a machine, a mission NPC (`scriptedNpc`), pinned, carried, burning, a Voice Box recruit,
headless, held down by gore after a knockdown (`gore.downed` and not `led`), cuffed, collared, released, already being executed,
a fake surrenderer with the pin out, a riot man (shield or not), a Brute.

Reach: 2.4 m flat feet to feet (panicked: 1.6 m), at most 0.6 m of height, his chest inside a cone of cos 0.6 round the look, and a
clear ray from the eye to his chest. The player: alive, `state === 'ground'` (not crouched, sliding, dashing, in the air, on a
wall, mantling or vaulting), not parked, no co-op world, no PvP match, `DevFlags.executions` on. The look runs every 0.1 s and
picks the best lined-up man (`cos * 4 - distance`).

A place to stand (`place.ts`): the framing distance of the nearest framing any scene lists for his body, on the player's side
first, then 35, 70 and 110 degrees either way. Good when the player's capsule (0.45 m, 1.8 m) fits against the world, the floor is
within one step (0.35 m) of his, and a waist-high ray from the player to the spot is clear. Else he is slid 0.2 or 0.4 m toward
open space (8 directions, his own capsule checked) and the spot is looked for again. No spot: no target, no prompt. The kick
lane: a 0.3 m capsule swept 6 m from his chest, toward the middle of up to three nearest fighting friends within 25 m when that is
within 75 degrees of straight away from the player, else straight away; no lane, `PickFacts.lane` false.

### The prompt

`[F] Execute` in `#ff6a3a` (`hud.follow` at his centre; the key's own label if rebound). On a kneeling prisoner
`Prisoners.prompt` joins it onto its own line: `Tap [E] to question · Hold [E] to capture · [F] Execute`, in the prisoner prompt's
colour, and no second label.

### A scene's run

On begin (`start`): his bones are noted (metrics), gore gives him back if he is on his muscles (`giveBack`), his attack ends,
`scriptedNpc`, `carried` and `pinned` are set, mode `hold`, velocity, push, reel and stagger zeroed, a `damageFilter` that lets
only `execute_` sources through, `Soldier.executing = <id>` (a fumbling or waiting fake surrender ends). His animator blends out of
whatever pose is on his bones over 0.15 s (`anim.blendFrom`), which also covers the hand-back from gore: the start jump went from
14 cm to 2.1 cm with it. The player is parked (untouchable), the gun holstered, both arms handed to `ExecHands`;
`execution:start`.

Each frame, on `playerDt`, before the men are animated (`Executions.update` from `Outpost.update`):

- The glide: over 0.2 s (smoothstep) the parked body is carried from where it was to the spot; yaw and pitch turn to aim at the
  framing's point on him (while he lives: once he is killed the look no longer follows him, see "The look after the kill"); `player.forward` is written (a parked `Player.update` does not); `player.eye.y` is lowered by the
  framing's `drop` plus the camera keys' `drop` (after `carry`, which resets the eye).
- His root: slid to his spot and turned to face the player over the same 0.2 s, then the victim keys' `pull`, `lift` and `yaw`
  (linear between keys, eased in from nothing to the first key), held still for `ROOT_STILL` (0.1 s) before the kill.
- His posture: his body's base shape (stand: flat; kneel and cower: the `kneel` row; floor: `downed`) with the key in force laid
  over it, through `HumanoidAnimator.scriptPosture` at the key's `rate` (default 9).
- Props and cues whose time falls in this frame; the kill at `killAt`.
- From `drawAt` the gun is drawn; at `length` the player is unparked with 0.5 s of grace, the arms go back to the gun,
  `execution:end`. A scene with a `tail` keeps its `hooks.frame` running after that (the grenade's fuse); if the tail ends with
  him alive, the default kill is given so he always dies once.

Late, in render `beforeDraw` (after he is posed and the scene's matrices are current):

- One field of view: the world camera eases from its own to the scene's `fov` (default 70) over the glide and back over 0.2 s from
  `drawAt`; the arms' camera equals the world's from 0.18 s (the gun is down) to `drawAt`, then goes back to its own (58). Measured
  `fovRatio` 1.000 from 0.2 s to `drawAt`.
- Each hand's target from its keys: a `view` spot, or an `on` point on him found again now and turned into view space by
  `rig.toView` (the inverse of `toWorld`, exact at any pair of FOVs); palm and finger directions in his body axes (yaw only) for
  `on` keys. Positions lerp, directions lerp and normalise, finger curls lerp, by the later key's ease.
- `hooks.frame`, then `ExecHands.solve()`, then the metrics.

### The look after the kill

Until the kill the look aims at the framing's point on him every frame, so it follows a yank or a head forced back. From the
kill on he is a body that falls, and the look does not follow it to the floor (it did, and every scene ended with the player
staring at their feet for half a second). `step()` keeps the aim as it was on the frame of the kill for `LOOK_HOLD` (0.15 s: the
shot, his head), then eases the pitch level by the end of the scene; the turn stays as it was. Camera keys are still added on
top, so a scene's own dip or kick goes on working, and a scene should bring its keys back to 0 by its end. A scene that hands
him to physics alive (the grenade's kick) is not killed yet, so there the look still follows him.

### The two-hand layer (`viewmodels/execution.ts`)

`ExecHands` owns both arms while `owns` is set (`Rig.solveArms` returns at once). A target is a palm centre plus the way the palm
faces and the fingers point, turned into the wrist frame exactly as `Model.grasp` authors a hand socket (`wristFrame`). The arms
are solved with full wrist relief, as the rig gives a hand on a grip. Props: a second Ultramag (`gripR`), a second Shiv (`gripR`)
and a second frag (`hold`), built at load with every mod part hidden; a shown prop is hung rigid from its hand at its own grip
socket every frame. `endR`/`endL` are where each sleeve's cut upper end went (`Arm.solve` slides the shoulder toward a far hand).

### Reach

`REACH` = 0.69 m, palm to eye: the furthest a hand in the lower half of the screen can be before a sleeve's cut end comes on screen,
measured over the whole lower half at the widest scene field of view, 80 degrees, at 16:10 and 16:9 (`execution.test.ts`: 0.76 m
to the palm less 6.7 cm palm to wrist; 0.77 at 70 degrees, 0.85 at 60). `checkScene` holds every keyed screen spot above the
bottom of the screen to it; `metrics().armEndSeen` checks every frame live.

### The kill and after

`Executions.kill`: the reward is given and fed (`EXECUTED  +h HEALTH  +a ARMOUR`) unless the scene already gave it, then
`Outpost.killOutright` with source `execute_<id>`, the scene's type, region, point and direction, damage his health + armour +
`over`, `gib` if asked. Then the scene's `fling` (metres a second along his body axes, plus `up`) times his mass
(`rigInfo(char.rig).mass`) goes to `gore.fling` as newton-seconds.

**Every death of a scene's man is counted once**, whatever dealt it (the scene's kill, `api.killNow`, a tail's `api.explode`, an
abort): `settle`, from `enemy:killed`, cuts his voice, gives the reward if not yet given, runs `hooks.killed` and emits
`execution:kill { health, armour }` (which pays the style row). `api.reward()` gives the reward early, once (the grenade's, at the
kick).

**No hit-stop and no slow motion from the execution.** The clock is held (`Executions.held`, core/time.ts `scaleLock`) only for
the length of the call that deals the scene's kill (`kill`) or its blast (`api.explode`): whatever those set off in the same
breath (a perk the kill grants, a blast's own freeze-frame) takes no hit-stop and no time scale. Scoped to the call, so nothing
else in the game loses a request: another fight's hit-stop during a scene, the death beat. (Before: a fitted Hellfire granted by
the kill froze the world 0.05 s, the grenade's blast in the tail 0.052 s; and a first, global lock cost the death beat.)

Through `Outpost.onKilled`, unchanged in shape: a surrendered man still counts (`captives.executed` +1, `enemy:executed` once),
anyone else does not; every fighting man in his squad or within 14 m loses `FEAR.execution + FEAR.brutal` = 27 (times his rank's
fear) for any execution; `killDread` adds +5 for `executed`. Progression: style row `EXECUTED` +150 on `execution:kill`, and
`execute_` sources trip Adrenaline like a kick.

### Interruptions

`execution:abort { reason }` (emitted by `CutscenePlayer.play` and `CampaignHost.deploy` before they take the player, when the
player is parked, as a scene always has them), a shop or a loadout screen opening (`shop:open`: a supply pod's E at a wave break;
`defense:open`: Outpost Defense's terminals), a teleport or anything else moving the parked player more than 0.25 m from where the
scene put them, the player dying (`player:died`, whatever got through), or the game state going to the menu or game over: the
kill happens now if it has not, the gun comes back, the player is free with no grace, once. The same for every fuse still
burning: each man killed if he is not dead, each run retired once. A wave's end alone (`wave:clear`, a banner) takes nothing. `run:start` (a reset) drops the
scene, and a running tail, with no kill (a tail's `hooks.end` runs with `aborted`). Pause stops it with the clock. Brain chips,
stims, call-ins and grenades cannot start while the player is parked (chips: the guard added in `contracts/chips.ts`).

**Tails** (a scene's `tail`, the grenade's fuse) are a list: a new execution may start while an earlier fuse burns, up to 4 at
once (past that the oldest goes off early). Each run has its own hook context (`Api`), so a tail's hooks act on its own man
even while a newer scene runs. Every run is retired exactly once (`retire`: off the list, `hooks.end`, its man let go),
whatever ends it: its fuse running out, an abort, a reset.

**One kill, always.** A scene with its own `kill` deals it at `killAt`. A hook-driven scene (`kill: null`) gets one last
`hooks.frame` call at `length` (a kill due at the very end is not missed), and if he is still alive with no tail to die in, the
system deals the default kill there, so no execution ever leaves a live man behind; with a tail, the same at the tail's end. The
contract check refuses hook-driven scenes that cannot reach a kill; this is the floor under it.

**The victim, isolated:** no brain (`scriptedNpc`, mode `hold`), no wound clock (`wounds/index.ts`), out of the fight
(`fighting` false, so no morale tick), no refuse check (`prisoners.ts`), and no outcome roll: `chatter/outcomes.ts tickOutcomes`
skips him (before, a surrendered man could be rolled a fake surrender mid-scene). On a man gore has on his feet on his muscles,
`giveBack` hands him back where his body stood, and the scene starts from there (his AI's place could be several cm off). His gun
goes to the floor at the start (`Outpost.dropWeapon`): it swept across the player's view before.

### Reward

`reward.ts`, max health 100, armour counted as enough at 100: 25/100 -> +50/+10; 100/0 -> +0/+50; 50/50 -> +30/+30; 80/20 ->
+18/+42; 100/150 -> +0/+10. Health never past max; armour to its cap. No ammo.

### Picking

`pick.ts`: a body is offered only when some scene lists it. When any real scene is allowed for a man, placeholders weigh 0. Base 1,
times the scene's own `weight`, times the weapon in hand (pistols x3 for `pistol`, `knife`/`sword` x3 for `knife`, clubs x2 for
`arm`, launchers x2 for `grenade`), each of the last two picks x0.15, never three running. The lab row forces a kind.

### Changes to the contract of build plan 4.2

No type of 4.2 was renamed or removed. Added: `ExecScene.contact?` (`{ t, at, off?, prop?, socket? }`, for `metrics().muzzleGap`);
`SceneApi.reward?()`; `PickFacts` and `ExecState` are defined in `scene.ts`; `MeleeHold.press?()` and `locked?()`;
`WeaponSystem.grenadeCooking?`. Nothing a scene file uses changed in the second fix round. Different from
the spec's 6.2:
`ViewmodelRig` has `execHands` (the `ExecHands` object) and `toView`, not `execute?(clip, victim)`. `GoreSystem.holdPart` takes a
world point, not a matrix: `holdPart(hit, at | null, velocity?)`.

**For stage C3 (the arm):** `holdPart` drives the held bone to the point with a velocity on the next physics step, so the limb
shows one frame behind the point it is given. Called from `hooks.frame` (late), lead the point by the hand's speed times a frame.

### The scene contract check (`checkScene`)

As before (order, length, `drawAt`, framing ranges, catalog sounds, hands off by `drawAt`, `REACH`), and: a scene with `kill: null`
must have a `frame` or `cue` hook that can deal the kill (`killed` deals none), a `killAt` inside the scene and its tail, and with
only a `cue` hook a `call` cue to run it; a scene with its own kill must kill before the player is free; the pistol only ever in
the right hand.

### The test page and the scripts

`/?sandbox=executions` (build plan section 5): Endless Humans' rules on the Test Range's floor. The player at (0, 0, 6) facing -Z
(a panicked man is offered only at arm's length, so for `state=panic` at 1.5 m), the victim at (0, 0, 4) facing the player. His
brain stays off until `play()` or `wake()` (the prompt's still: a man in a script is no target), with his feet held (`dummy`);
kneel and cower are forced on his knees with his gun dropped (`Outpost.dropWeapon`); `ready` after 150 frames with the player on
the ground. `play()` calls `Executions.startOn`, the same checks as a completed hold (reach, cone, sight, stand spot). Options:

- `hud=1` shows the HUD. It is hidden by default because its text fades in on real time, which the frozen clock does not stop, so
  two runs of a fixed view would differ in it. `wake()` shows it (the prompt stills).
- `warm=0` skips the warm-up. By default a man is killed in view well before the scene and lies small in the background, right
  of the victim: a page's first kill compiles gore's shaders in real time while the frozen clock steps frames at once, and a
  picture then caught, in some runs, a dark smeared frame at the kill or a quarter second after (the look check's black frame at
  0.48 s). With the warm-up, 0 of 6 runs; without it, 4 of 6 kneeling and 3 of 6 cowering. It was never the scene.
- `phys=1`: his brain on from the start, so he stands on his physics body (gore's led body) when the scene takes him.

`metrics()` adds `frameMs`, `idleMs` (the 60 frames before the scene's first) and `worstMs` from the game's own per-frame CPU
time, kept in a ring made once; under the frozen clock that timer is frozen too, so `exec-measure.mjs` takes them from a second,
real-clock run in a fresh browser context.

`metrics()`: `length`, `killAt`, `standError` (m, at 0.2 s), `framingError` (degrees), `contactErrL/R` (worst cm between a palm
and its `on` anchor while keyed on him), `wristL/R` (worst bend, the larger of extension and deviation, as `hands-grips.mjs`),
`camNearest`, `beginJump` and `handoffJump` (cm, head, chest, hips, both hands, both feet; a bone whose region is cut off, `char.severed`, is left out, so a head taken on the kill frame does not count), `speedAfter` (m/s, 5 frames after the
kill), `landed`, `fovRatio`, `armEndSeen`, `frameMs`, `idleMs`, `worstMs`, `playerDamage` (to 0.5 s after the end), `gunRoll`
(degrees of twist about the barrel, added up frame to frame; rising and tipping up do not count), `muzzleGap` (cm, at the scene's
`contact`: the socket and the point on him read on the frames either side of its moment and both carried to the moment itself,
so a contact exact in time reads 0 however fast it moves; the first frame after it alone read 20 cm at 18 m/s), `victimThroughWall`, `playerThroughWall`, `kills`, and `beginJumpBone`, `wasPhysical` for diagnosis.

### The placeholder, measured (Trooper, `exec=pistol` before stage B; after the stage A fix round)

The placeholder: the left hand takes his collar (5 cm in front of the collar point and 9 cm up, so the glove sits on the collar
under his chin with the forearm in front of his plate), the right fist punches his sternum at the kill, so both arms are drawn
and solved with the gun down. Standing framing 0.6 m, aimed at his chin: his whole face in frame at the contact.

| | stand | kneel |
|---|---|---|
| glide error at 0.2 s | 0.000 m, 0.0 deg | 0.000 m, 0.0 deg |
| contact error (left palm on the collar) | 0.0 cm | 0.0 cm |
| worst wrist bend, left / right (any frame) | 21.8 / 26.9 deg | 20.8 / 26.9 deg |
| `fovRatio` 0.2 s to `drawAt` | 1.000 | 1.000 |
| sleeve end on screen | never | never |
| start jump (brain off) | 2.6 cm | 0.4 cm |
| start jump off his physics body (`phys=1`, `wasPhysical`) | 0.5 cm | 0.7 cm |
| handoff jump / worst speed after, throw 1.5 m/s | 3.0 cm / 2.11 m/s | 3.5 cm / 2.27 m/s (limit 2.27) |
| nearest part of him to the camera | 0.51 m | 0.50 m |
| he lands from where he stood | 0.45 m | 0.48 m |

The start jump off a physics body was 8.5 cm (the code check's led-body probe): gore handed him back where his body stood and the
scene then put him where his AI had him. The scene now starts from where his body stood.

Frame times: not measured in the fix round (load average 17 on the machine; the rule is to measure only under 6).

`tools/diff.mjs` on two runs of the same V1 command, with the HUD hidden (the sandbox default): 0 % different.
Single-player parity (`tools/solo-parity.mjs` against the commit before this work): every
scenario the same frame for frame, except `office` and `capture`, which differ only by the new F prompt appearing over a man
who is a target (the comparison stops at the first difference).

The live proof (`executions-live.mjs`, Kill House, the real F key held 0.6 s): `execution:start` -> `enemy:executed` (once) ->
`execution:kill` -> `execution:end`, no kick during the hold, the reward, and with no target the kick on the same frame as the
press.

## Stage B: the pistol (`scenes/pistol.ts`)

The first real scene and the pattern for the others: the left hand shuts on his collar and yanks him in, the right brings the
Ultramag up from low right to under his jaw, the shot goes up through his skull, he drops where he stood or knelt. One file,
`scenes/pistol.ts`, and its test `scenes/pistol.test.ts`. Damage source `execute_pistol`. Offered when his head is on
(`allowed: headWhole`); bodies `stand` and `kneel` (so cowering and panicked men too).

### Times

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line (`say: victim`) |
| 0.10 | left hand on its way | hands up beside his head, head back 0.15 rad, shaking | |
| 0.20 | left hand shut on his collar (`HANDS.foregrip`) | head back 0.3 rad | `gear_rustle` |
| 0.20 to 0.30 | | yanked 0.12 m toward the player | |
| 0.30 to 0.55 | the Ultramag rises from low right, held over on its side, tipping up | at 0.48 his chin is forced up: head back 0.5 rad | `weapon_draw` at 0.30; the camera rises 0.14 m and dips 0.37 rad from 0.20 to 0.50 |
| 0.55 | the muzzle 2.2 cm under his jaw; the finger takes up the trigger | | `vox_pain` (pitch 1.15, volume 0.7) |
| 0.70 | **the shot and the kill**: trigger pulled, slide back, flash, light, a case to the right | bullet, head, his health + 60 | `ultramag_shot`, kick -0.05 rad, shake 0.3 |
| 0.70 to 0.85 | the gun kicks 13 degrees toward its own sights and 3.5 cm back and settles; the left hand stays on his collar as he falls | ragdoll | the look holds to 0.85 |
| 0.85 | the left hand opens and comes off him | | |
| 0.92 to 1.08 | both hands down and out of the picture | | the look eases level by 1.25 (the core), the camera's rise and dip back to 0 by 1.20 |
| 1.10 | the player's own gun starts back up | | |
| 1.25 | the player is free (0.5 s of grace) | | |

Length 1.25 s, field of view 80. Framing: standing 0.62 m feet to feet, aimed at his chin, no drop; kneeling 0.55 m, aimed at the
middle of his head, the eye 0.36 m lower (the player leans in over him; at the full 0.40 a kneeling Sniper's head came 1 mm
inside the 0.30 m the camera keeps from him).

### How it is made (what the next scenes copy)

- **The left hand is keyed on him** (`on: 'collar'`, 8.5 cm to his right, 7 cm up, 5 cm in front of the plate, so the gun has
  the middle). The core finds the point again every frame, so the hand stays shut on the collar through the yank and, after the
  kill, follows his body down for 0.15 s before it lets go.
- **The gun hand is keyed on the screen** (`view` keys) and finished by the frame hook. A prop rides its hand rigidly, so the
  hand that puts a muzzle on a point is found from the gun: `gunKey(t, at, pitch, { muzzle })` works out the palm and the hand's
  two directions from the Ultramag's own grip socket and muzzle (`GRIP`, `MUZZLE`; the test holds them to the real model). A
  knife's tip or a grenade in a vest is the same sum with that prop's sockets.
- **The frame hook makes the contact exact** (`hooks.frame`, no allocation). From the contact to 0.1 s after the kill it owns the
  right hand (`held(t)`, eased in over the rise and given back to the keys over 0.14 s): it turns the gun so the barrel is 55
  degrees up in the world, straight away from the lens (`ELEV`, less the camera's own pitch, so it is the same for a man on his
  feet and one on his knees), then moves the wrist so the muzzle is `GAP` (2.2 cm) short of the point under his jaw (`JAW`: 4 cm
  under and 3 cm behind the `chin` point, in his head's axes) along the barrel. So the muzzle is right on a trembling head, a tall
  man, a short one and one a step up; the keys only say how the gun is held and roughly where. After the kill the hook keeps the
  last correction and adds the kick.
- **The gun is held over on its side, and never rolls.** Held upright under his jaw the player looks down onto the top of the
  slide and the hand is behind the gun: it read as a thin stick. So the gun is turned 70 degrees about its own barrel, its top
  to the player's left and its grip to the right (`SIDE`), the same in every key from the first frame to the last: the slide's
  flank, the grip and the back of the hand with the fingers round it face the lens. Nothing turns about the barrel on the way:
  every key and the hook's own turn are that one gun pitched about one line across the screen (`pose(pitch)`, with a fixed
  0.12 rad lean so the hand sits right of the muzzle), and the kick is about the gun's own side-to-side axis. Keys are under
  25 degrees apart, because the core blends key directions in a straight line and a wide blend would lean the gun on the way.
  Measured `gunRoll` 0.6 to 0.8 degrees (limit 3).
- **The moving parts are the hook's**: slide (6.7 cm back by 0.04 s, hang, home by 0.245 s: the gun's own fire cycle), hammer,
  counterweight, trigger. The flash (`fx.muzzleFlash`, kind `revolver`, the Ultramag's own), a 0.07 s light and a pistol case are
  drawn by the `shot` call cue at the kill time, at his jaw where the muzzle is.
- **The camera.** He is 0.40 m from the lens and the Ultramag is 0.37 m from palm to muzzle. With the eye level with his chin,
  the hand on the grip is 52 degrees under the chin and off the bottom of the screen. So from 0.20 to 0.50 s the camera rises
  0.14 m over him (a camera key's `drop` of -0.14) and dips 0.37 rad: his chin sits in the upper middle of the screen and the
  hand on the grip in the lower part. Both are back to 0 by 1.20 s, as the core eases the look level after the kill ("The look
  after the kill" above), so the scene ends looking straight ahead.
- **His arms.** His hands go up beside his head (in arm lengths from each shoulder: 0.12 out, 0.42 up, 0.04 forward, `flare` 0).
  A posture gives a hand's place and one number for the elbow, `flare` (out to the side). The elbow goes where the animator's
  own hint (back, a little out and down) points across the line from shoulder to hand: a hand in front of the shoulder leaves
  only the "out" of it, and `flare` adds more, so the first version (0.27 out, 0.24 up, 0.15 forward, flare 0.9) had the upper
  arms straight out sideways with the fists at the ends, a scarecrow. A hand over the shoulder puts the elbow back behind it.
  Hands held up before the chest with the elbows down cannot be had from posture numbers; that needs an elbow-down number in
  `postures.ts`. The hands are fists: the baked hand has no fingers to open.
- **One track for two bodies.** The same keys serve a man on his feet and one on his knees; only the framing differs. Anything
  that must differ by body has to come from the framing or from the hook (`api.body`); the gun's angle comes from the hook.

### Different from the spec's table (6.5)

- Force 25 newton-seconds, not 90. The body's speed after the kill is limited to 2 m/s (finish line S11); a kneeling body already
  moves 1.1 to 1.5 m/s from 25.
- The camera rises and dips (above): the spec has no camera move for this scene.
- `vox_pain` is at the contact (0.55 s), after his voiced line, not during the rise.
- The muzzle point is 4 cm under and 3 cm behind the chin point, not "head bone 11 cm down, 5 cm forward" (that is below the
  neck on this rig).

### Measured (the fixed views, `metrics()`; Trooper unless named; after the fix round)

| | stand | kneel | cower | panic |
|---|---|---|---|---|
| muzzle to the point under his jaw at 0.56 s (`muzzleGap`) | 2.2 cm | 2.2 cm | 2.2 cm | 2.2 cm |
| barrel off his chin-to-crown line, 0.55 to 0.70 s (probe) | 14.9 to 16.1 deg | 6.8 to 7.2 deg | | |
| left palm off its collar anchor (`contactErrL`) | 0.0 cm | 0.0 cm | 0.0 cm | 0.0 cm |
| worst wrist bend, left / right | 18.8 / 22.6 deg | 18.8 / 22.6 deg | 18.8 / 22.6 deg | 18.8 / 22.6 deg |
| twist of the gun about its barrel (`gunRoll`) | 0.64 deg | 0.79 deg | 0.79 deg | 0.64 deg |
| glide error at 0.2 s | 0.000 m, 0.04 deg | 0.000 m, 0.04 deg | same | same |
| nearest part of him to the camera | 0.41 m | 0.38 m | 0.38 m | 0.41 m |
| start jump | 2.6 cm | 0.2 cm | 0.2 cm | 2.6 cm |
| handoff jump | 1.0 cm | 2.1 cm | 2.1 cm | 1.0 cm |
| worst bone speed in the 5 frames after the kill | 1.94 m/s | 1.45 m/s | 1.45 m/s | 1.94 m/s |
| he lands from where he stood or knelt | 0.24 m | 0.22 m | 0.22 m | 0.25 m |
| `fovRatio`, sleeve end on screen, player damage, through a wall | 1.000, never, 0, no | same | same | same |

The right wrist's 22.6 degrees is the hand waiting low out of shot in the first frames; under his jaw it is less.

The sizes, the stair and the wall were measured before the fix round (the gun upright): muzzle 2.2 cm on every one, the
camera never nearer than 0.31 m (a kneeling Sniper), neither body in a wall, no type taken off the list. After the fix round,
re-measured: a standing Warden (muzzle 2.2 cm, camera 0.45 m, `gunRoll` 0.49) and a kneeling Sniper (2.2 cm, 0.31 m, 0.58).

Known, and not the scene's to fix:

- **On a Warden the right wrist bends 28.4 degrees standing and 29.0 kneeling while the gun is held under his jaw** (the rule
  is 25 at a held key, 40 on any frame). With the gun upright it was 16.5; held on its side the palm sits beside the barrel
  and the forearm meets it at more of an angle on a tall man. Turning the gun less (60 degrees) did not help (28.2). More lean
  would, but a Warden's barrel is already 18.6 degrees off his chin-to-crown line (limit 20).
- **`speedAfter` reads 5 to 7.5 m/s in some runs.** It is the head bone alone, for one frame, 4 or 5 frames after the kill,
  when the burst head is taken away (the bone jumps about 10 cm; nothing is drawn there). Every other watched bone stays
  under 2 m/s in the 5 frames after the kill. In the runs where that frame falls outside the 5 it reads 1.45 to 1.94.
- **The long red line in the air after the kill is gore's arterial spurt**, not a call of the scene: `SpurtField`
  (`src/gore/spurt.ts`, a chain of blood globs drawn as one rope, up to 5.2 m/s) started by `Gore.startStump()` in
  `src/gore/index.ts` for the neck stump when the damage model bursts his head. Any head taken off gets it. From 0.4 m,
  looking along it, the rope reads as a straight red rod.
- A kneeling Warden lands 0.74 m from where he knelt (a Trooper 0.22). Kneeling on the stair the handoff jump is 4.3 cm.
- Frame times were last taken with the machine loaded (load average 13 to 21, where the rule is under 6), before the fix
  round: standing 8.0 ms in the scene against 6.2 idle, worst frame 33 ms; kneeling 5.1 against 4.2, worst 15 ms. The scene's
  frames include the head burst's own effects. The hooks allocate nothing. Measure again on a quiet machine.
- The sandbox's still script with the side camera (`exec-still.mjs`, `cam=side`, `state=stand`) did not start the scene in
  the fix round (the man stands there with his gun); the side sheet (`sheet.mjs`) does. Use the sheet for a standing man
  from the side.

## Stage C1: the knife (`scenes/knife.ts`)

The second real scene, built on the pistol's pattern: the left hand shuts on his collar and yanks him in, the right hand holds
the Shiv low in a hammer grip (blade up out of the thumb side), winds up, thrusts up under his ribs (the blade clipped to the
exact guard-to-chest gap so it reads as going in), jerks upward a second time, pulls the blade out, and the left hand opens flat
to shove him back. One file, `scenes/knife.ts`, and its test `scenes/knife.test.ts`. Damage source `execute_knife`. Offered for
any soldier on `stand` and `kneel` (covering cowering and panicked men too).

### Times

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line (`say: victim`) |
| 0.10 | left hand on its way; Shiv rising low right | hands up beside his head, head back 0.10 rad, trembling | |
| 0.20 | left hand shut on his collar (`HANDS.foregrip`); Shiv ready low right (`HANDS.hilt`) | head back 0.18 rad | `gear_rustle` |
| 0.20 to 0.30 | right hand drops 6 cm to wind up | yanked 0.10 m toward the player | `knife_swing` at 0.30 |
| 0.38 | **thrust up under the ribs**: guard closes to 5.5 cm from chest, blade shortened to match | up 3 cm on his toes, hands drop low toward ribs, head back 0.30 rad | `knife_flesh`, `vox_choke`, `blood` + `mark` (`slash`, 0.65), `fov` [-3, 0.25], `kick` [-0.03, 0]; camera pitches +0.05 rad |
| 0.55 | **second upward jerk**: guard closes to 2.5 cm from chest | up another 4 cm (7 cm total), head back 0.35 rad, tremble 2.8 | `flesh_slosh`, `blood` + `mark` (`slash`, 1.0), `shake` 0.14 |
| 0.85 to 0.95 | blade pulled out down and back, restored to full length by 0.95 | drops back to his feet and eases back to his spot (still for `ROOT_STILL` 0.10 s) | `flesh_slosh` and `blood` spurt at 0.95 |
| 0.97 | left hand opens flat on his collar (`PALM_SHOVE`) | | |
| 1.05 | **shove and kill**: opened left palm drives 15 cm straight forward | `slash` to `chest` (over 40, force 15), thrown 3.6 m/s away and 1.3 m/s up -> ragdoll | `shake` 0.18, `kick` [0.02, 0] |
| 1.12 to 1.28 | both hands down and out of the picture | | camera pitch returns to 0 by 1.40 as the core levels the look |
| 1.30 | the player's own gun starts back up | | |
| 1.45 | the player is free (0.5 s of grace) | | |

Length 1.45 s, field of view 80. Framing: standing 0.62 m feet to feet, aimed at his collar, no drop; kneeling 0.55 m, aimed at
his collar, eye lowered 0.32 m (keeps a kneeling Sniper at 0.331 m, comfortably outside the 0.30 m clearance).

### How it is made

- **The left hand** is keyed on his collar (`on: 'collar'`, 8.5 cm to his right, 6 cm up, 5 cm in front of the plate, keeping
  centre chest clear for the blade) from 0.20 to 0.97 s, opening from `HANDS.foregrip` to a flat palm (`PALM_SHOVE`) at 0.97 s.
  `hooks.frame` records the opened palm's exact view-space position just before 0.97 s and drives it 15 cm straight forward
  (`SHOVE_DIST = 0.15`, clamped within 0.66 m of the eye so the left sleeve end stays off screen) into the kill at 1.05 s before
  handing back to the exit key.
- **The Shiv hand** is keyed in view space (`view` keys) from the Shiv's `gripR` socket (`GRIP`, `GUARD_Z = -0.062`,
  `TIP_Z = -0.238`, checked against the real model in `knife.test.ts`), held in `HANDS.hilt` for the whole scene. Every key and
  the frame hook share one fixed thrust plane (`YAW_IN = 25°`, `CANT = -20°`) and one blade-flank roll (`SIDE = -65°`) and vary
  only pitch about the blade's perpendicular axis (`pose(pitch)`), so twist about the blade (`gunRoll`) is essentially zero
  (0.008 to 0.026 degrees, limit 3).
- **Exact chest entry and blade clipping (`hooks.frame`, zero allocation).** From wind-up through pull-out (`held(t)`), the hook
  aims the blade along `ELEV = 28°` up in the world (clamped to 22–58° in screen pitch so wrists stay under 22.5° on kneel and
  all archetypes) straight through `sternum` + `[0, -0.025, 0.005]`, places the guard at `guardGap(t)` (26 cm wind-up -> 5.5 cm
  thrust -> 2.5 cm second jerk -> 21 cm pull-out), and clips every blade vertex beyond the guard-to-chest distance (plus the
  `muzzle` socket used for `metrics().muzzleGap`) so zero blade draws past his chest surface. `begin` and `end` restore the
  original vertex Z positions cleanly.
- **His posture.** Hands up beside his head (`HANDS_UP`, `flare: 0`, same as `pistol.ts`) on grab/wind-up, then dropping low
  toward his ribs (`HANDS_IMPALED`, `y: -0.45`, `flare: 0`) on the thrust so elbows stay tucked back rather than flaring out.

### Different from the spec's table (6.5)

- `force: 15` newton-seconds (not 60) and `fling: { speed: 3.6, dir: [0, 0, -1], up: 1.3 }` (not 2.8 away, 0.6 up): with `fling=0`,
  `force: 15` keeps the handoff jump under 3 cm (1.92 cm stand, 2.68 cm kneel) and post-kill speed under 2 m/s (1.81 m/s both);
  with the throw on, `speed: 3.6, up: 1.3` lands both standing (1.75 m) and kneeling (1.02 m) Troopers inside K4's 1.0–2.5 m
  range while keeping `speedAfter` (4.02 / 4.01 m/s) well below 1.5× throw speed (5.74 m/s, and also under 1.5 × 2.8 = 4.20 m/s).
- Small camera pitch lift (`+0.05 rad`) from thrust through `KILL + 0.1`, returning to `0` by 1.40 s, keeps his face and helmet
  inside the top of the frame while holding the sternum entry inside the middle half of the screen.
- Entry point is `sternum` with chest-bone offset `[0, -0.025, 0.005]` instead of `sternum - 0.1, 0.25 m along his up-and-back`.
- Extra impact feedback: `shake: 0.14` at the second jerk (0.55 s); `shake: 0.18` and `kick: [0.02, 0]` at the shove kill (1.05 s).

### Measured (the fixed views, `metrics()`; Trooper unless named; Pass 3)

| | stand | kneel | cower | panic |
|---|---|---|---|---|
| clipped blade tip to sternum entry at 0.40 s (`muzzleGap`) | 0.0 cm | 0.0 cm | 0.0 cm | 0.0 cm |
| left palm off its collar anchor (`contactErrL`) | 0.0 cm | 0.0 cm | 0.0 cm | 0.0 cm |
| worst wrist bend, left / right | 17.2 / 21.7 deg | 17.2 / 21.9 deg | 17.2 / 21.9 deg | 17.2 / 21.7 deg |
| twist of the Shiv about its blade (`gunRoll`) | 0.012 deg | 0.009 deg | 0.016 deg | 0.026 deg |
| glide error at 0.2 s | 0.000 m, 0.016 deg | 0.000 m, 0.016 deg | 0.000 m, 0.016 deg | 0.000 m, 0.016 deg |
| nearest part of him to the camera (`camNearest`) | 0.426 m | 0.395 m | 0.392 m | 0.426 m |
| start jump (`beginJump`) | 2.58 cm | 0.18 cm | 0.24 cm | 2.58 cm |
| handoff jump / worst speed after, `fling=0` | 1.92 cm / 1.81 m/s | 2.68 cm / 1.81 m/s | | |
| handoff jump / worst speed after, with throw | 6.59 cm / 4.02 m/s | 6.59 cm / 4.01 m/s | 6.59 cm / 4.02 m/s | 6.59 cm / 4.02 m/s |
| he lands from where he stood or knelt (`landed`) | 1.75 m | 1.02 m | 1.03 m | 1.75 m |
| `fovRatio`, sleeve end on screen, player damage, through a wall | 1.000, never, 0, no | same | same | same |

Sizes, stair and wall (Pass 3, `metrics()`):

| config | `contactErrL` | `wristL` / `wristR` | `camNearest` | `muzzleGap` | `gunRoll` | `landed` | through wall |
|---|---|---|---|---|---|---|---|
| Warden stand | 0.0 cm | 17.2 / 22.2 deg | 0.482 m | 0.0 cm | 0.013 deg | 1.72 m | no |
| Warden kneel | 0.0 cm | 17.2 / 21.7 deg | 0.352 m | 0.0 cm | 0.026 deg | 1.10 m | no |
| Sniper stand | 0.0 cm | 17.2 / 21.7 deg | 0.397 m | 0.0 cm | 0.010 deg | 1.61 m | no |
| Sniper kneel | 0.0 cm | 17.2 / 21.7 deg | 0.331 m | 0.0 cm | 0.008 deg | 1.11 m | no |
| Trooper stand, `stair=1` | 0.0 cm | 17.2 / 21.7 deg | 0.425 m | 0.0 cm | 0.009 deg | 1.62 m | no |
| Trooper kneel, `stair=1` | 0.0 cm | 17.2 / 21.9 deg | 0.395 m | 0.0 cm | 0.026 deg | 0.50 m | no |
| Trooper stand, `wall=1` | 0.0 cm | 17.2 / 21.7 deg | 0.425 m | 0.0 cm | 0.024 deg | 0.25 m | no |
| Trooper kneel, `wall=1` | 0.0 cm | 17.2 / 21.9 deg | 0.395 m | 0.0 cm | 0.012 deg | 0.48 m | no |

Every archetype passes S3, S4, S7, S9, S14, S15 with no type taken off the allowed list.

Frame times (measured on a loaded machine, load average 19.03, where the rule is under 6): standing 5.231 ms in the scene against
4.292 ms idle (+0.94 ms), worst frame 11.4 ms (limit 25 ms); kneeling 5.367 ms against 4.007 ms idle (+1.36 ms), worst frame
15.6 ms. The scene's hooks allocate nothing per frame; re-measure on a quiet machine (< 6 load) for the strict +0.5 ms delta.

### `NEED:` notes

- `NEED: src/weapons/viewmodels/models/knife.ts`: expose a named `blade` part (`model.parts.blade`) on the Shiv model so `knife.ts` (and later `floorKnife.ts`) can shorten or clip the blade through `api.prop('knife').parts` instead of caching and clamping blade vertex Z coordinates directly on the merged mesh's `BufferAttribute`.
- `NEED: src/enemies/outpost/executions/scenes/pistol.test.ts`: force `'pistol'` explicitly in the integration cases that currently call `startOn` without a scene id (assuming `pistol` is the only real scene registered); with `knife` also registered as a real scene, 3 cases in `pistol.test.ts` fail when `pick` selects `'knife'`.

## Stage C2: the grenade (`scenes/grenade.ts`)

Held 1.10 s (`drawAt: 0.95`), fuse tail 1.05 s, detonation at 2.05 s (`kill: null`). One scene file, `scenes/grenade.ts`, and
its test `scenes/grenade.test.ts`. Damage source `execute_grenade`. Offered only when `api.lane` has 6 m clear behind him
(`allowed: f => f.lane`); bodies `stand` and `kneel` (covering `stand`, `kneel`, `cower`, `panic`). Uses no real projectile and
never changes the player's or victim's grenade count.

### Times

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line (`say: victim`) |
| 0.10 | left hand on its way | hands up beside his head (`HANDS_UP`, elbows back, `flare` 0), head back 0.14 rad | |
| 0.20 | left hand shut on his vest strap (`on: 'collar'`, `HANDS.foregrip`); right brings up the frag (`grenade` prop, `HANDS.grenade`) | | `gear_rustle` |
| 0.25 to 0.35 | frag held up in 3/4 profile with fingers round the body and steel pull ring clear | head back 0.24 rad, watching the grenade | camera dips gently (-0.05 rad stand / -0.07 rad kneel) |
| 0.36 to 0.45 | left hand leaves the strap, pinches the outer edge of the pull ring (`HANDS.pinch`) and pulls the pin out left | | `grenade_pin` at 0.45; `pin` part slides left and hides |
| 0.48 to 0.55 | right hand drives the frag into the front of his vest (`sternum`, 10 cm forward); left withdraws low-left | arms drop to claw at his chest (`CLAW`), head pitched down 0.28 rad | `gear_rustle` at 0.55; stuck chest grenade attaches to `HB.chest` |
| 0.58 to 0.70 | both hands drop cleanly out of shot (`shown = false` from 0.70) | clawing at the live grenade | |
| 0.75 to 0.80 | front Sparta kick (`viewmodel.kick('kick', 0.28)`): leg swings at 0.75, connects at 0.80 | kicked **alive** into ragdoll (`api.fling`) along `api.lane` toward his friends (`KICK_SPEED = 13.5`, `KICK_UP = 4.8`), lands 10–11 m out on flat ground | `kick_swing` at 0.75; `kick_hit` + `vox_scream` at 0.80; `shake` 0.32, `camKick` -0.06 rad; `api.reward()` pays at the kick |
| 0.95 | player's own weapon starts back up | tumbling / landing among his squad | look eases level by 1.10 |
| 1.10 | player is free (`e.damageFilter = null` so mid-air shooting is allowed); tail keeps ticking | live ragdoll with stuck chest frag (still shoots/kills once if shot before 2.05) | |
| 2.05 | | **the blast**: `api.explode(chestPos, 7, 190)` (radius 7 m, damage 190, source `execute_grenade`) kills and gibs him and blasts nearby squadmates; 0 player damage | stuck grenade hidden; core holds off explosion hit-stop |

Length 1.10 s, tail 1.05 s, field of view 78. Framing: standing 0.58 m feet to feet, aimed at his sternum, drop 0.04 m; kneeling
0.52 m, aimed at his sternum, drop 0.34 m.

### How it is made

- **No prop roll (`gunRoll` 0.032 deg).** Every right-hand view key uses a single fixed hand basis (`GREN_PALM` / `GREN_FING`)
  with `grenade` on `gripR` and `HANDS.grenade`, so the pineapple body stays upright in 3/4 profile throughout the reveal, pin
  pull, and chest jam with zero barrel-axis twist.
- **Exact chest jam (`hooks.frame`, zero per-frame allocation).** Between 0.45 and 0.62 s, `hooks.frame` blends the right wrist
  directly onto `HB.chest` + 10 cm along the victim's forward direction (`CONTACT_OFF = [0, 0, 0.10]`), tracking tall Wardens,
  short Snipers, kneeling postures, and 0.3 m stairs within 0.2–1.5 cm (`muzzleGap`).
- **Cosmetic stuck grenade (`execStuckGrenade`).** At 0.55 s, a pooled non-physics frag mesh (built once via `buildGrenadeMesh`,
  pin/spoon hidden, no projectile created) parents to `char.bones[HB.chest]` so the grenade rides his vest through the kick and
  flight until detonation or abort/reset (`hooks.end` detaches and returns it to the pool).
- **Flight distance under OP2's 19 m/s^2 world gravity.** `gore/rag.ts` runs at `19 m/s^2` (~2x real gravity). Launching at the
  spec's nominal 9 m/s and 3 m/s up landed only 5.4 m (stand) / 4.8 m (kneel). Scaling the kick impulse to `KICK_SPEED = 13.5`
  and `KICK_UP = 4.8` (multiplied by `rigInfo(char.rig).mass`, gated on `flingOn`) lands Troopers at 10.7–10.8 m standing and
  10.2 m kneeling (inside G3's 7–11 m window) and splashes the 4-man squad 12 m behind him (killing 3 of 4).
- **Mid-air shooting & single kill count (G4).** Once the player is free (`t > 1.10`), `hooks.frame` clears `e.damageFilter` so
  the player can shoot the flying victim before 2.05 s. If killed in mid-air, `Executions.onKilled` settles the execution once;
  the tail still detonates `api.explode` at 2.05 s at his chest to splash his squad without double-counting.
- **Never hurts the player (G5).** `api.explode` applies radial damage only to enemies (`Outpost` / enemy entities), never to the
  player — verified at 1 m distance in `grenade.test.ts`.
- **No yellow spark clutter.** Removed `ctx.fx.sparks` from the chest jam after Pass 1 showed bullet-ricochet sparks rendering as
  oversized yellow bars across the victim's chest/face in first person.

### Measured (fixed views, `metrics()`, `squad=1`, `EXEC_TIMING=0`; Trooper unless named)

| | stand | kneel | cower | panic |
|---|---|---|---|---|
| `length` / `killAt` | 1.10 s / 2.05 s | 1.10 s / 2.05 s | 1.10 s / 2.05 s | 1.10 s / 2.05 s |
| glide error at 0.2 s (`standError` / `framingError`) | 0.000 m / 0.009 deg | 0.000 m / 0.009 deg | 0.000 m / 0.009 deg | 0.000 m / 0.009 deg |
| left palm off collar anchor (`contactErrL`) | 0.000 cm | 0.000 cm | 0.000 cm | 0.000 cm |
| chest contact gap at 0.56 s (`muzzleGap`) | 0.99 cm | 1.45 cm | 1.45 cm | 1.02 cm |
| worst wrist bend, left / right | 18.4 / 24.1 deg | 18.4 / 24.2 deg | 18.4 / 24.2 deg | 18.4 / 24.1 deg |
| prop twist (`gunRoll`) | 0.032 deg | 0.032 deg | 0.032 deg | 0.032 deg |
| nearest part of him to camera (`camNearest`) | 0.453 m | 0.415 m | 0.415 m | 0.454 m |
| start jump (`beginJump`, brain off / `phys=1`) | 2.58 cm / 0.76 cm | 0.18 cm / 0.54 cm | 0.24 cm | 2.58 cm |
| landed distance (`landed`, `fling=1` / `fling=0`) | 10.80 m / 0.22 m | 10.19 m / 0.53 m | 10.17 m | 10.75 m |
| `fovRatio`, `armEndSeen`, `playerDamage`, through wall, `kills` | 1.000, no, 0, no, 1 | same | same | same |

Sizes and stair (S14, S15 — all pass S3 `contactErrL = 0.0 cm`, S4 `wristL = 18.4 deg` / `wristR <= 24.4 deg`, S7 `camNearest >= 0.30 m`; no type removed):
- Standing Warden: `camNearest` 0.335 m, `muzzleGap` 0.17 cm, `wristR` 24.4 deg, `landed` 11.35 m.
- Kneeling Warden: `camNearest` 0.317 m, `muzzleGap` 0.55 cm, `wristR` 24.2 deg, `landed` 10.74 m.
- Standing Sniper: `camNearest` 0.382 m, `muzzleGap` 0.69 cm, `wristR` 24.2 deg, `landed` 11.11 m.
- Kneeling Sniper: `camNearest` 0.353 m, `muzzleGap` 1.35 cm, `wristR` 24.2 deg, `landed` 10.60 m.
- Standing on 0.3 m stair: `camNearest` 0.454 m, `muzzleGap` 1.03 cm, `wristR` 24.1 deg, `landed` 11.32 m.
- Kneeling on 0.3 m stair: `camNearest` 0.410 m, `muzzleGap` 1.44 cm, `wristR` 24.2 deg (kicking from kneeling on the step lip catches his shins on the step edge, `landed` 0.17 m, still 0 player damage).

Known, and outside `scenes/grenade.ts`:
- **`V7` (`wall=1`) refuses `grenade` by design (G2):** the sandbox places a wall 0.6 m behind the victim, blocking the 6 m kick
  lane (`f.lane = false`), so `startOn` falls back to `pistol` (no body through the wall).
- **`handoffJump` reads `null` and `speedAfter` reads `0` in `metrics()`:** Stage A's `Executions.measure()` only snapshots
  handoff when `run.killed` triggers inside `run` (`t <= length`), whereas `grenade` hands off alive at the kick (`t = 0.80 s`)
  and kills in the tail (`t = 2.05 s`). Visual inspection of `V4`, `V5`, and `V5nofling` confirms a seamless pose-matched
  ragdoll handoff at `0.80 s` with zero pop (`landed` 0.22 m stand / 0.53 m kneel with `fling=0`).
- **`pistol.test.ts` lines 527 and 631** call `x.startOn(s)` without `'pistol'`, assuming `pistol` was the only real scene; now
  that `grenade` is non-placeholder too, unforced `startOn(s)` can pick `grenade`. Logged as `NEED:` in `PROGRESS.md`.

## Stage C3: the arm rip

Implemented in `src/enemies/outpost/executions/scenes/arm.ts`, tests in `src/enemies/outpost/executions/scenes/arm.test.ts`.
`length` 1.60 s, `GRAB` 0.20 s, `BRACE` 0.35 s, `SNAP` 0.45 s, `RIP` 0.55 s, `RAISE` 0.85 s, `killAt` 1.05 s, `THROW`
1.25 s, `drawAt` 1.45 s, `fov` 80. Runs on `stand`, `kneel`, `cower` and `panic`.

### Framing and tracks

- **Framing.** Standing: `dist` 0.62 m, `aim` `'chin'`, `drop` 0.02 m. Kneeling (`kneel` and `cower`): `dist` 0.55 m, `aim`
  `'collar'`, `drop` 0.34 m. Aiming at `chin` standing keeps the whole helmet inside the frame while keeping the shoulder rip
  and head blow squarely inside the middle half of the screen; `drop` 0.34 kneeling keeps a kneeling Sniper comfortably past
  0.30 m (`0.377 m`).
- **Which arm (R1).** Default rips his left arm (`armL`, on the player's right hand side). If `armL` is already gone and
  `armR` is intact, `hooks.begin` sets mirrored mode: `hooks.frame` mirrors the victim posture (`leftOnly`/`rightOnly`) and
  swaps/mirrors the hand tracks and anchors onto `forearmR` / `shoulderR`, `hooks.cue('rip')` severs `armR`, and
  `hooks.cue('strike')` calls `api.killNow(KILL_MIRROR)` so the sideways throw flips sign. If neither arm is intact,
  `allowed` returns false.
- **Hands and rip.** Both hands glide to `forearmL` by 0.20 s (`HANDS.foregrip` / `HANDS.fist`); at 0.35 s the left hand
  moves flat (`HANDS.open`) to `shoulderL` and pushes while the right pulls (`vox_scream` at 0.35 s, `bone_snap` + shake 0.12
  at 0.45 s). At 0.55 s (`RIP`), `hooks.cue('rip')` captures the live pre-rip wrist-to-shoulder direction, calls
  `api.sever(region)`, rebinds `api.limb.bone` to the forearm bone, and clears the initial sever impulse so the arm peels out
  of the shoulder socket with no 1-frame snap.
- **Held severed arm (R3, R5).** From 0.55 s to 1.25 s, `hooks.frame` computes the exact world palm position from the
  first-person camera (guarded against `cam=side` so the side camera never pulls the arm toward the spectator camera), keeps
  both held limb bones at least 0.24 m (`CLUB_MIN_CAM`) from the camera, calls `api.holdLimb(viewPoint)` every frame, and
  aligns the `LooseLimb` forearm/upperArm Rapier bodies to the wrist grip frame while zeroing their held linear/angular
  velocities (so the held arm cannot punch the newly spawned ragdoll head on `fling=0` frames). Over 0.55–0.85 s the arm
  raises cleanly over the player's right shoulder (`sword_swing` pitch 0.7), then sweeps down and across into the side of his
  helmet at 1.05 s (`type: 'melee'`, `region: 'head'`, keeping his head intact; `fling` 3.5 m/s sideways + 0.55 m/s up;
  `hit_punch`, `bone_crack`, shake 0.4). At 1.25 s (`THROW`), `api.holdLimb(null, vel)` releases the limb with the hand's
  throw velocity so it tumbles away as any severed limb; both hands drop out of frame before `drawAt` (1.45 s).
- **Victim posture.** During `RAISE`..`KILL` his remaining arm is tucked naturally up near his head (`flare: 0`,
  `rightOnly: 1`), avoiding both the scarecrow pose and chest/arm self-collision at ragdoll handoff.

### Different from the spec's table (6.5)

- `force` is 4 newton-seconds (not 80), with `fling: { speed: 3.5, dir: [-1, 0, -0.08], up: 0.55 }`. The kill's throw comes
  from `fling` (which A scales by ragdoll mass); keeping `force` at 4 lets the `fling=0` handoff check (S11) drop cleanly
  under 2.0 m/s (`1.68` standing, `1.97` kneeling) while `fling=1` still throws him at 3.5 m/s sideways (`landed` 1.61 m
  standing, 1.32 m kneeling).
- Because `GoreSystem.holdPart` only drives linear velocity on `hit.bone` with no wrist offset or orientation control,
  `arm.ts` additionally places the loose limb's forearm and upperArm rigid bodies via `api.limb.handle` each held frame (zero
  allocations, guarded for mock tests).

### Measured (the fixed views, `metrics()` + `window.__armMetrics`; Trooper unless named; Pass 3 final)

| | stand | kneel | cower | panic |
|---|---|---|---|---|
| `length` / `killAt` / `kills` | 1.60 s / 1.05 s / 1 | 1.60 s / 1.05 s / 1 | 1.60 s / 1.05 s / 1 | 1.60 s / 1.05 s / 1 |
| glide error at 0.2 s (`standError`, `framingError`) | 0.000 m, 0.02 deg | 0.000 m, 0.02 deg | 0.000 m, 0.02 deg | 0.000 m, 0.02 deg |
| palm off `on` anchor (`contactErrL` / `contactErrR`) | 0.0 / 0.0 cm | 0.0 / 0.0 cm | 0.0 / 0.0 cm | 0.0 / 0.0 cm |
| worst wrist bend, left / right (`wristL` / `wristR`) | 22.5 / 24.4 deg | 21.6 / 20.5 deg | 21.7 / 20.5 deg | 21.0 / 24.4 deg |
| nearest part of him to camera (`camNearest`) | 0.47 m | 0.43 m | 0.43 m | 0.47 m |
| held arm wrist error / nearest to camera (`__armMetrics`, R3) | 0.00 cm / 0.45 m | 0.00 cm / 0.45 m | | |
| start jump (`beginJump`) | 2.6 cm | 0.2 cm | 0.2 cm | 2.6 cm |
| handoff jump (`fling=0` / `fling=1`) | 1.1 cm / 6.3 cm | 2.3 cm / 6.7 cm | — / 6.7 cm | — / 6.3 cm |
| worst bone speed in 5 frames after kill (`fling=0` / `fling=1`) | 1.68 / 3.86 m/s | 1.97 / 5.04 m/s | — / 5.04 m/s | — / 3.86 m/s |
| he lands from where he stood or knelt (`fling=0` / `fling=1`) | 0.38 / 1.61 m | 0.42 / 1.32 m | — / 1.31 m | — / 1.59 m |
| wall (`wall=1`): `victimThroughWall` / `playerThroughWall` | no / no | no / no | | |
| `fovRatio`, `armEndSeen`, `playerDamage` | 1.000, no, 0 | 1.000, no, 0 | 1.000, no, 0 | 1.000, no, 0 |
| frame time (`frameMs` vs `idleMs`, `worstMs`) | 6.02 vs 4.91 ms, 23.6 ms | 5.19 vs 4.91 ms, 16.2 ms | | |

Sizes and stair (Pass 3):

| Variant | `contactErrL/R` | `wristL / wristR` | `camNearest` | `victimThroughWall` |
|---|---|---|---|---|
| `stand` Warden | 0.0 / 0.0 cm | 21.3 / 52.0 deg | 0.34 m | no |
| `kneel` Warden | 0.0 / 0.0 cm | 21.0 / 20.5 deg | 0.38 m | no |
| `stand` Sniper | 0.0 / 0.0 cm | 22.1 / 44.0 deg | 0.37 m | no |
| `kneel` Sniper | 0.0 / 0.0 cm | 21.3 / 20.5 deg | 0.38 m | no |
| `stand` stair (`stair=1`) | 0.0 / 0.0 cm | 21.4 / 24.3 deg | 0.47 m | no |
| `kneel` stair (`stair=1`) | 0.0 / 0.0 cm | 21.2 / 20.5 deg | 0.43 m | yes (ragdoll drops over step edge) |

Known items after 3 refine passes:

- **Standing Warden and Sniper `wristR` exceed the 40 deg limit** (`52.0` deg standing Warden, `44.0` deg standing Sniper;
  kneeling Warden and Sniper both pass at `20.5` deg, and standing/kneeling Trooper pass at `24.4` / `20.5` deg). Their
  `forearmL` sits at a different height/angle relative to the shoulder on the standing tall/slim rigs during the forearm grip.
- **Standing `frameMs` over `idleMs`** measured `+1.11 ms` (`6.02` vs `4.91 ms`, `worstMs` `23.6 ms`) on a busy machine
  (load average `4.87 / 9.76 / 12.56`), while kneeling passed cleanly at `+0.28 ms` (`5.19` vs `4.91 ms`, `worstMs`
  `16.2 ms`). The scene hooks allocate nothing per frame; the standing frames include the sever limb spawn and blood/gore
  bursts on the loaded host.
- **Existing `pistol.test.ts`** has 3 tests that assume only `pistol` is non-placeholder; left untouched per the 3-file
  stage boundary.

## Stage D: Voices (2026-12-04)

Execution victim and witness chatter wired and voiced (`src/enemies/outpost/executions/voice.ts`, `src/enemies/outpost/chatter/`, `src/enemies/outpost/comms.ts`, `public/audio/chatter/`, `tools/voice/exec-victim.py`).

### What was built

- **Victim lines (`execVictim`, 6 shared rows × 4 voices = 24 clips):** short panicked cut-off last words/expletives keyed by state (`execKneel` for `surrendered`/`cower`/`floor`, `execDying` for `mortal`, `execPanic` for `panic`). Generated in full with local Breeze TTS 2, checked pre-chop with `faster-whisper large-v3` (0 word errors), then chopped mid-word with a 10 ms fade-out and 0 ms tail (`0.28–0.84 s`, all `<= 1.0 s`).
- **Witness lines (`execWitness`, 6 shared rows × 4 voices + 4 personality rows = 28 clips):** 2–5 word gut reactions (`0.96–2.15 s`, all `<= 2.5 s`, 0 post-encode STT word errors). One witness within 14 m speaks 0.4–1.2 s after a non-surrendered execution, at most once every 20 s (`EXEC_WITNESS_GAP`), replacing `manDown`/`deathSeen`. Surrendered executions keep the existing `prisonerSeen` conversation and do not fire `execWitness`.
- **Fallback death flags (`chatter/kit.ts`):** `execute_grenade` -> `kicked`, `execute_arm` -> `blunt`.
- **Kill cut (`comms.ts`, `executions/voice.ts`):** `cut()` silences the victim on the kill frame; `Comms.cut()` emits `comms:cut` for `execVictim` throughout `now < talk.until` even after short text finished typing, so `Hud.voices.cut()` stops audio within one frame.
- **In-game proof (`tools/clip.mjs`):** `/?sandbox=executions&exec=pistol&state=kneel` recorded at 60 fps (`tools/out/review/executions-d-voice/victim-cut.mp4`): `comms:line` (`execVictim`, `"No, don't—"`, `ch.garrison.execVictim.kneel.2.t3`) fired +32 ms after `play()`; `comms:cut` fired at the exact same millisecond (`0 ms`, same frame) as `execution:kill`.
- **Follow-up outside Stage D allowed files:** `NEED: src/enemies/outpost/events.ts` — add `'execVictim' | 'execWitness'` to `CommsKind` (currently exported as `CommsKind` constants from `chatter/lines.ts`).
## Stage E: the floor (`scenes/floorPistol.ts` and `scenes/floorKnife.ts`)

Two floor scenes for a man down on the floor (`bodies: ['floor']`, so `injuries.floored` and `isCrawlingProne` become targets
while a man gore holds down after a knockdown remains excluded, E1): `scenes/floorPistol.ts` and `scenes/floorKnife.ts`, with
tests `scenes/floorPistol.test.ts` and `scenes/floorKnife.test.ts`. Neither `arm` nor `grenade` lists `floor`, so neither is
ever offered or picked for a man on the floor (E6). `Kick.ts` is untouched: a tap of F on a floored man still head-stomps on
release while a full hold begins the floor execution (E2).

### The real floor pose

Both a floored soldier (`injuries.floored`, posture `downed`) and a crawling prone soldier (`isCrawlingProne`) run the `crawl`
plan in `HumanoidAnimator.ts`: **face down (prone)** on the floor, propped slightly on both elbows/forearms with the upper back
arched up ~40-45 degrees, head lifted forward (`+Z`), hips low near the ground, and legs stretched behind (`-Z`).

Because he lies prone, both scenes turn his root sideways over the 0.2 s glide (`VictimKey.yaw`: `+1.88 rad` in `floorPistol`,
`-1.75 rad` in `floorKnife`) so the player kneels **beside his chest/flank** rather than over his head or legs: his body lies
parallel to any rear wall (`wall=1`), camera clearance stays above 0.60 m, and the player's hands never cross. Both scenes drop
the eye over the 0.2 s glide (`drop`: 0.82 m in `floorPistol`, 0.80 m in `floorKnife`, E3: 0.60 to 0.90 m by 0.25 s) and bring
the eye back to standing height (`cam.drop = -DROP`) by the end as the core eases the look back to level.

### `floorPistol` (`scenes/floorPistol.ts`)

Length 1.25 s, FOV 80, framing `{ dist: 0.60, aim: 'head', drop: 0.82 }`, `allowed: headWhole`. Damage source
`execute_floorPistol`.

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line (`say: victim`) |
| 0.20 | dropped to a knee beside his right flank (`drop` 0.82 m) | turned sideways (`yaw` +1.88 rad), trembling | |
| 0.22 | left hand flat on his upper back (`PALM_FLAT`, `on: 'back'`) | | `gear_rustle` |
| 0.28 to 0.54 | right hand brings the Ultramag up from low right, held over on its side (`SIDE` 58 deg) | | `weapon_draw` at 0.28; camera dips -0.12 rad by 0.48 |
| 0.54 | muzzle 3.0 cm off his right temple (`SKULL` `[-0.09, 0.02, -0.02]`), finger on trigger | | `vox_pain` |
| 0.70 | **the shot and the kill**: trigger pulled, slide back, flash, light, pistol casing | bullet, head, `force: 25`, `over: 60` | `ultramag_shot`, kick -0.05 rad, shake 0.3 |
| 0.70 to 0.85 | gun kicks 11 deg in its own barrel plane and 3.5 cm back; left hand holds his back smoothly | ragdoll, head burst | look holds to 0.85 |
| 0.85 to 1.08 | left hand lifts off, both hands drop out of shot | | camera rises back (`drop: -0.82`) and levels by 1.22 |
| 1.10 | player's own gun starts back up | | |
| 1.25 | player free (0.5 s grace) | | |

### `floorKnife` (`scenes/floorKnife.ts`)

Length 1.30 s, FOV 80, framing `{ dist: 0.58, aim: 'back', drop: 0.80 }`. Damage source `execute_floorKnife`.

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line (`say: victim`) |
| 0.20 | dropped to a knee beside his left flank (`drop` 0.80 m) | turned sideways (`yaw` -1.75 rad), trembling | |
| 0.22 | left hand flat on his upper back (`PALM_FLAT`, `on: 'back'`) | | `gear_rustle` |
| 0.40 | right fist (`HANDS.hilt`) cocks the Shiv up over his shoulder blades | | `knife_swing`; camera lifts +0.06 rad |
| 0.54 | **the stab and the kill**: Shiv plunges straight down between his shoulder blades (`STAB_OFF` `[0, 0.02, -0.04]`) | slash, chest, `force: 8`, `over: 50` | `knife_flesh`, `vox_choke`, blood & slash mark on `back`, kick -0.04 rad, shake 0.22 |
| 0.54 to 0.78 | guard held 3.0 cm off his back as his body settles; blade clipped to the exact gap | ragdoll settles flat | look holds to 0.69 |
| 0.78 to 0.96 | Shiv pulls straight back out to full blade length | | `flesh_slosh` + blood at 0.96 |
| 0.96 to 1.13 | left hand lifts off, both hands drop out of shot | | camera rises back (`drop: -0.80`) and levels by 1.27 |
| 1.15 | player's own gun starts back up | | |
| 1.30 | player free (0.5 s grace) | | |

### How they are made

- **Same zero-roll plane method as `pistol.ts`:** Both scenes construct a fixed weapon plane (`pose(pitch, out)`) that varies
  only pitch about one perpendicular axis, keeping barrel/blade twist (`gunRoll`) under 0.4 degrees.
- **Dynamic blade clipping in `floorKnife` (K2):** `buildKnife` has no separate `blade` node, so `clipBlade` shortens the blade
  vertices (`z < -0.0617` in knife space) and `muzzle` socket directly on the execution prop's `BufferGeometry` (original vertex
  arrays cached once per `Model`, zero per-frame allocation, restored cleanly in `begin` and `end`). The hook continues tracking
  his `back` point after `KILL` as his ragdoll settles onto the floor so zero blade ever pokes through him.
- **Post-kill left-hand orientation workaround:** On death, ragdoll zeroing clears `root.rotation.y` (`e.yaw -> 0` in
  `EnemyManager.ts`), which twists `on: 'back'` body-space hand directions when `VictimKey.yaw != 0`. Both scenes snapshot the
  left wrist orientation just before `KILL` and slerp it cleanly to the lift-off orientation after `KILL` (no snap).

### Measured (fixed views, `metrics()`, Trooper, `state=floor`)

| | `floorPistol` (`timing=true`) | `floorKnife` (`timing=true`) |
|---|---|---|
| length / killAt / kills | 1.25 s / 0.70 s / 1 | 1.30 s / 0.54 s / 1 |
| glide error at 0.2 s | 0.000 m, 0.017 deg | 0.000 m, 0.016 deg |
| left palm off its back anchor (`contactErrL`) | 0.00 cm | 0.00 cm |
| worst wrist bend, left / right | 26.44 / 28.00 deg | 26.94 / 24.40 deg |
| muzzle / clipped-tip gap at contact (`muzzleGap`) | 3.00 cm (at 0.55 s) | 0.00 cm (at 0.556 s) |
| twist about barrel / blade (`gunRoll`) | 0.31 deg | 0.01 deg |
| nearest part of him to the camera (`camNearest`) | 0.639 m | 0.616 m |
| start jump / handoff jump | 3.89 cm / 2.35 cm | 2.21 cm / 2.41 cm |
| worst bone speed in 5 frames after kill (`speedAfter`) | 2.27 m/s (head-burst ragdoll; 6.90 on `fling=0`) | 1.96 m/s |
| he lands from where he lay (`landed`) | 0.31 m | 0.28 m |
| `fovRatio`, sleeve end on screen, player damage | 1.000, never, 0 | 1.000, never, 0 |
| frame time (`frameMs` / `idleMs` / `worstMs`) | 5.10 / 4.30 / 24.7 ms | 6.37 / 5.26 / 18.5 ms |

Known, and outside the Stage E scene files (`NEED:` items for a core follow-up):

- **`index.ts` `e.yaw` after death:** Caching the last alive `e.yaw` for post-kill `on`-body hand keys when `VictimKey.yaw != 0`
  would remove the need for each floor scene's `hooks.frame` left-hand quaternion workaround.
- **`index.ts` `victimThroughWall` floor false positive:** In `floorPistol` (`timing=true`, `wall=0`), the burst head bone settles
  below `y = 0.08 m` and trips the `CG.World` floor collider (`victimThroughWall: true`), whereas the `fling=0` run reports `false`
  and V7 (`wall=1`) side sheets and after-kill FP stills visually confirm neither body touches either wall.
- **`exec-still.mjs` with `cam=side&wall=1`:** As in Stage B's `cam=side` note, `exec-still.mjs` returned `started: false` on
  `cam=side&wall=1` (`V7-*-after-side.png`); `sheet.mjs` (`V7-*-side.png`) starts cleanly and covers the full run and settle.
- **Headless WebGL frame times:** Both scenes allocate zero objects in `hooks.frame`; the `+0.79 ms` (`floorPistol`) and `+1.11 ms`
  (`floorKnife`) average delta above `idleMs` under headless software WebGL reflects head-burst gore / stab blood FX and worst
  frames stay under 25 ms (`24.7 ms` / `18.5 ms`).

## Katana

With the katana (`sword`) in hand, tap F plays a katana kill: the stab and twist on a man lying where he fell, one of seven full
scenes on a man on his feet or knees, each ending in a blood shake. Plan: `docs/proposals/katana-executions.md`. Single player
only; no slow motion, no hit-stop, no time scaling; tap F only. This section is piece E1 (the core); each scene builder adds its
own part at the end of it.

### The core (piece E1)

**Files.** `executions/scene.ts` (the new types and limits), `pick.ts` (weapon sets), `place.ts` (the steps' room check),
`index.ts` (the run), `cutMetrics.ts` (the per-cut numbers), `placeholder.ts` and `registry.ts` (the eight new ids),
`scenes/katana*.ts` (eight placeholders) and `scenes/katanaShake.ts` (empty until the template builder writes the blood shake),
`outpost/dropped.ts` (`fling`: a dropped gun thrown), `src/sandbox/executions.ts`.

**Ids.** `katanaStab`, `katanaDraw`, `katanaBehead`, `katanaSkewer`, `katanaCuts`, `katanaRise`, `katanaDisarm`, `katanaSpin`
(`KATANA_IDS`; also the damage source `execute_<id>`). Each scene file starts as `export default placeholder('<id>')`: the
stand-in punch with the katana scene's own fields (`weapons: ['sword']`, `blade`, the bodies of plan section 3, the behead's
and disarm's weights, the disarm's `armed` condition, the stab's `ground: { anchor: 'core' }`, the draw's 2.9 m dash and
let-go look), so the room check and the carry run before the real scenes exist.

**Weapon sets** (`ExecScene.weapons`, `pick.ts`). A scene with `weapons` is allowed only with one of them in hand. When the weapon
in hand owns at least one scene that can be played on this man (allowed and placed), only such scenes are drawn from: with the
katana out the stomp, pistol, knife, grenade and head rip never play; with any other weapon no katana scene plays; when no katana
scene fits (no room for the draw, no gun to knock away) the ordinary set plays, so F never does nothing. Among a weapon's own
scenes the last one played weighs 0 while another can be drawn, the one before it 0.3; one scene allowed (the stab) repeats.
`bodyOffered` counts only scenes the weapon in hand may use. The lab can still force any kind that is allowed.

**Blade limits** (`ExecScene.blade`). Standing distance 0.50 to 1.50 m, kneeling 0.45 to 1.30, floor and downed 0.45 to 0.90
(`FRAMING_RANGE_BLADE`; drops as before); length up to `MAX_LENGTH_BLADE` = 2.1 s (owner, 2026-12-05). Other scenes keep 1.6 s.

**A slice kill** (`KillSpec.slice`, a plane through a point on him: `at`, `off`, `normal` in his body axes, of length 1). The kill
sets `DamageInfo.slicePlaneNormal` (world) and the point; `more` (up to 3 planes), `hold`, `part` and `slide` go into
`DamageInfo.sliceOpts` for gore (piece E3). The damage model's own sword path cuts him (`gore.slice`), so the death is counted,
rewarded and voiced once. With the energy blade fitted every katana kill (a scene whose `weapons` hold `sword`) carries
`vaporize`.

**The player moves** (`ExecScene.steps`: keys of metres forward and right of the stand spot, facing him there). The path is
straight legs, spot to key 0 to key 1 and on (fwd and right blend with the same ease). `place.ts` `carryPath` samples every
leg every 0.10 m (`PATH_STEP`) and at each sample finds the **carry's floor**: the highest floor under the middle and four points
0.405 m round it (0.9 of the player's radius), so the player rides over a step's edge instead of through it. The scene is placed
only where, at every sample, that floor is found, is within 0.35 m of the spot's and of the sample before, and the player's full
capsule (0.45 m, 1.8 m) standing on it touches nothing. The core carries the player on the same heights (`carryPoint`: the glide,
then the steps, the profile written once at the start; `legAt`, `pathHeight`), so what was tested is what is played. Only
statics count, so the man never blocks it. A spot whose path fails is skipped and the next angle round him tried. Only overlap
tests and rays that write into one result: no sweeps, nothing made. `StepMemo` keeps each answer for a spot (to 1 cm, the yaw to
0.01 rad, the same steps) until the core moves its epoch on, every 0.5 s, so a focused man whose draw does not fit costs the test
once, not every frame. **An abort mid-carry** (anything that frees the player early) puts the player back on the last carried spot
where the capsule was clear (`Run.lastClear`, tested each carried frame) if the capsule touches something where they are.

**The look lets go** (`CamKey.free`, 0..1). At 1 the look keeps the direction it had while `free` was last 0 and no longer aims
at him (the player may move under it); back at 0 it turns to him again, the short way. The way round is picked when a blend
starts (the first frame `free` is between 0 and 1) and then followed frame to frame (`Run.freeDelta`), so if his bearing crosses
the one straight behind mid-turn the look carries on round the same side instead of flipping (the first version snapped up to
165 degrees in one frame there). The free track runs after the kill too: a `free: 0` key after the kill turns the look back to
where he was when he died (the point on him at the kill, from where the player is now, when the scene carries the player; the
kill's own angles when it does not, as before). Keys without `free` read 0, so every older scene looks exactly as before. **When any scene ends** the player's yaw is put back within half a turn of where it
started (the spin cut adds a full turn): the same direction, so nothing on screen moves (`metrics().lookAfter` watches 0.5 s).

**A man lying where he fell** (`ExecScene.ground: { anchor }`) replaced the three tests of `id === 'stomp'` in `index.ts`: the
stand spot is found round the floor projection of that point on him without sliding him, his body is left where it is, and a
live ragdoll thrown out of reach before the kill calls the scene off with no kill (`groundContactValid`, at the anchor). `scenes/stomp.ts`
has `ground: { anchor: 'head' }` (owner-approved one-field edit; `placeholder('stomp')` carries it too); the stomp plays exactly
as before (its tests unchanged).

**His gun.** `ExecScene.keepsGun` skips the drop at the start; `api.dropGun(dir, speed)` drops it thrown (`Outpost.dropWeapon`,
then `DroppedWeapons.fling` on that drop: the speed along `dir` in his body axes and a hard tumble). `PickFacts.armed` (he still
holds his long gun, `weapon === 'primary'`) and `PickFacts.energy` (the energy blade fitted, katana in hand).

**Points on him.** `core` (the chest bone itself), `nape` (neck bone, 4 cm up, 6 cm back), `throat` (neck bone, 2 cm up, 6 cm
forward), `flankL`, `flankR` (spine bone, 15 cm to his left or right, 6 cm up), `gun` (midway between his hands); in shares of his
height as the others. Damage regions: `core`, `nape`, `throat`, `gun` are `chest` (a mark on the neck must not go through the head
rules); `flankL`, `flankR` are `abdomen`. `api.topOf(p)`: the point on his drawn surface straight above the point's bone, from an
ellipsoid of his body round each bone (`BODY_HALF` in `scene.ts`: start values for a 1.85 m Trooper, to be checked against the
stab's stills).

**Two hands on one prop.** A hand key anchored `{ grip: 'katana', socket: 'gripL' }` puts that hand on the prop's socket every
frame, after the prop's own hand is placed and the scene's frame hook has run (`gripHands`, through E2's `gripTarget`), blended
with the key before or after it. `PropKey.socket` picks the socket the prop hangs from (`gripR`, or `gripRrev`).

**The scene's helpers** (`SceneApi`; each a no-op while its engine piece is missing). `api.energy`; `api.katana.pose(guard, dir,
edge, grip)` (view space, E2's `poseKatana`), `poseOn` (world), `clip`, `trail` (0.18 s steel, 0.24 s energy), `blood` (never
with the energy blade), `beam`, `tip`; `api.topOf`, `api.bodyDir`; `api.crescent(plane, start, arc, radius, kind)` (`fx.slash`
on him); E3's `api.cutLine` (a glowing seam with the energy blade), `api.precut`, `api.tear(from, to)`, `api.throatSpray(dir)`,
`api.flick(length)` (from the blade's point dropped to the floor, along the way the point moved on the last frame, flat; kind
`scorch` with the energy blade); `api.dropGun`. E2's `katanaKit.ts` is found through an eager `import.meta.glob` of its path, so
this piece builds without it and picks it up once E2 is merged.

**The hand layer's clock.** `ExecHands.solve` is called with `ctx.time.playerElapsed` (piece E2's `solve(now?)` ages the
afterimage ribbon by the player's clock; the stage A layer ignores it).

**Not in plan section 5, added:** `CutWindow.thrust` (a point-first window: see K5 below); `ExecScene.turns` (windows where a table asks the blade to turn about its length: the stab's
twist, the disarm's wrist turn), so `bladeRoll` leaves them out and `bladeTurn` measures them; `KATANA_IDS`, `CutWindow`,
`KatanaApi`, `maxLength`, `FRAMING_RANGE_BLADE`, `MAX_MORE`. **Different from section 5:** `PickFacts.energy` and `armed` are
optional (the older scenes' test files build `PickFacts` without them and are not edited); the core always sets both.

**`checkScene` learned:** `steps` in time order; `cuts` inside the scene and in order, each ending after it starts; `turns`
inside the scene; every slice normal of length 1; at most 3 `more`, and none without a `slice`; `ground` only on lying bodies;
a blade scene's length and distances by the blade's limits.

### The katana's numbers (`metrics()`)

Measured each drawn frame while the katana prop is shown (one history row: the point, the cutting part `mono`, the edge `-Y`,
a flat `+X`, the blade's line `-Z`, all world, and the point again in the player's own frame, the arms' camera's), and worked
out per cut in `readMetrics` (`cutMetrics.ts`), in the windows of `ExecScene.cuts`. **The blade's own moves are timed in the
player's frame** (`windup`, the arc's seconds, `stop`): the spin cut turns the whole player 6.58 rad round a blade held still in
the hands, which in the world read as a fast blade, hid the coil (0.34 to 0.38 s) and stretched the arc 0.028 s back into the
turn. What the blade does to him (`edgeLead`, the metres the point swept, `planeErr`, the flick's snap) stays in the world.

| Name | What |
|---|---|
| `bladeRoll` / `bladeTurn` | degrees of twist about the blade's length, added up, outside / inside the scene's `turns` (each frame split by how much of it lies inside) |
| `edgeLead` / `leads[]` | worst degrees (over all cuts / per cut) between what should lead and the way the cutting part moves: the edge for a cut, a flat face (either side) for `flat`, the point (the blade's line, guard to point) for `thrust`; frames under 0.5 m/s left out |
| `windup[]` | per cut, player's frame: metres the point moved away from where the cut ends, from the end of the cut before; seconds still (under 0.3 m/s) just before it |
| `cutTip[]` | per cut: seconds of the arc (the run of frames over 1 m/s in the player's frame round the fastest, to the frame) and metres the point travelled in the world |
| `stop[]` | per cut, player's frame: seconds from its end to the point under 0.2 m/s, and seconds it then stayed there |
| `gripErrL` | worst cm between the left palm and where a palm on its socket of the hilt would be (a socket is a wrist frame: palm against palm, the turned sockets too) while both of the left hand's keys are grips on the katana |
| `planeErr` | at a slice: degrees between the slice plane and the plane the blade swept in the last cut that starts by then; cm from the plane to the cutting part where it passed nearest his point |
| `flick` | at `api.flick`: the snap's seconds (the last run over 2 m/s), the line's metres, metres from the player's feet to its start |
| `stepErr` | worst cm between where the steps put the player and where the player is, as each frame is drawn |
| `lookAfter` | degrees the look turned in the 0.5 s after the scene ended |

`windup`, `cutTip`, `stop` and `edgeLead` are to the frame: at 60 fps an arc of 0.08 s that straddles a frame at each end reads up
to 0.10 s.

### Finish-line rows as built (changes to the plan's section 9.3)

- **K5, the edge leads (reworded):** 15 degrees or less in every `cuts` window between the edge and the cutting part's travel; in
  a window marked `flat`, a flat face and the travel; **in a window marked `thrust`, the blade's line (guard to point) and the
  travel: the point leads.** A point-first thrust measured as a cut reads 90 degrees by geometry (the edge is square to travel
  along the blade), so the stab's plunge and the skewer's run-through mark their windows `thrust: true`. `thrust` and `flat`
  never together (`checkScene`).
- **K9, wrists (katana scenes):** wrist bend **25 degrees or less at a held pose, 50 at the ends of a big cut** (decided
  2026-12-05 from piece E2's measurement: no two-handed 100 degree cut keeps both wrists under 25 with the current arm solver,
  best 46; the player's own resting katana hold is 34). Other scenes keep 25 held, 40 on any frame. The cut end of a sleeve is
  still never on screen.

### Smooth tracks (`ExecScene.smooth`, opt-in)

A scene's keyed tracks are sampled segment by segment, each with its own ease (`in`, `out`, `inOut`), so every track stops at
every key: hands, camera, steps and his root reach a pose, stand, and start again, which reads as stop-motion. A scene with
**`smooth: true`** has each of those tracks drawn as one curve through all its keys instead (scene.ts `smoothAt`,
`smoothSegment`): a cubic between each two keys, each key passed at one speed shared by the segments either side (the
time-weighted mean of the two slopes, held to three times the gentler one so no segment goes past a key's value: no
overshoot, no kink). A track still stops where it turns back, where it stands still on either side, at its first and last
keys, and at a key marked **`hold`**:

- `hold: true` (on any `HandKey`, `CamKey`, `StepKey`, `VictimKey`): it comes to rest at this key and leaves from rest. Two
  such keys with the same values are a still beat.
- `hold: 'dead'`: it arrives at the speed it came in with and stops dead (the end of a dash; a stop after a cut).
- A key's `ease` is not used in a smooth scene, except `'snap'` (the value jumps at the key's time).

What it covers: the hands' keyed targets (each number of the palm point and its directions, from the anchors of the four keys
round the time: `Executions.smoothHand`), the camera's yaw, pitch, drop and let-go share (`cameraAt`, `freeAt`), the steps
(one smooth curve of the distance travelled along the legs, so the player stays on the straight legs placement tested:
`stepLegSmooth`, `stepsAt`), his root's pull, lift and turn. His posture keeps its own rate. Grip anchors and a scene's
hooks are the scene's own business (a hook can use `smoothAt` on its own keys). The arm check plays a smooth scene the same
way. **Off by default:** a scene without the flag samples exactly as before (`smooth.test.ts`: the same numbers, frame for
frame). To switch a scene on: add `smooth: true`, and mark each still beat and stop dead with `hold`. Tests:
`executions/smooth.test.ts` (7); a scene can hold itself to it with a check that no key that is not a `hold` is a stop (see
`katanaDraw.test.ts`, "no key that is not a hold is a stop").

### The test page

`/?sandbox=executions` takes `exec=` with the eight ids, and: `weapon=<id>` (the weapon in hand: `sword` puts the katana there),
`energy=1` (fits `swordEnergy`), `armed=1` (a standing or panicked man keeps his gun; with the katana and no `armed=1` he drops it
when put in his state). With a blade scene the side camera stands 3.4 m out, not 2.4. `state=floor` and `state=downed` work with
`katanaStab`.


### The rising split and the blood shake (`scenes/katanaRise.ts`, `scenes/katanaShake.ts`): the template

One two-handed cut, upward, from his left hip to his right shoulder; the halves hang together for gore's 0.14 s and fall away
from each other; the blade stops dead and the scene ends with the blood shake. 1.50 s, `stand` and `kneel`, the katana only.
`katanaRise.ts` is written to be copied: four named parts in the order they play (`windUp`, `cut`, the stop, the shake).
Tests: `scenes/katanaRise.test.ts` (35), `scenes/katanaShake.test.ts` (15).

**Times.** Shown 0.18 · low guard 0.27 · top of the wind-up 0.40 · still to 0.46 · the cut 0.46 to 0.55 (hip 0.50, kill
0.52) · halves let go 0.66 · the blade held still in the world to 0.67 · shake 0.85 · prop hidden 1.27 · draw 1.35 · free 1.50.

**How it is made.**

- **One plane, read from him every frame.** `readPlane` takes a point and directions in his body axes into the world,
  `viewFrame` into view space, and the blade is placed by plane coordinates (`PlaneKey`: `a` metres forward, `b` metres up and
  to the left of the foot of the eye on the plane, `th` the blade's angle). From the kill on the plane stays where he stood.
- **The contacts are worked back from him, not keyed** (`contactKeys`): at 0.50 the guard is put where the cutting part
  (`mono`) is on his hip point; at 0.52 where the blade's line crosses the plane's point on him. The guard keeps going forward
  between the two (`fwd`): pulled back along the blade there, the edge stopped leading (28 degrees). `through` runs each
  coordinate smoothly through the four keys, from rest, arriving still moving.
- **`bladeArc` places the blade** with one turn of angles, so the edge it gives is always the one a rising cut leads with.
- **The swing plane is the slice plane turned 6 degrees about his own cut line** (`SWING_TILT`), toward the eye. The slice
  plane passes 17 to 25 cm from the eye (through the player's right hip and left shoulder), which put the hands under the
  screen for the whole wind-up. The gore cuts on the table's plane; the line the blade draws on him is the same line.
- **Grips locked** (`TURN = { R: false, L: true }`): the right hand the plain way round, the left on `gripLturn`. The left
  hand takes the hilt between 0.26 and 0.34, under the screen (grip keys); before that the hilt is close against the body,
  where a second hand bends 40 to 70 degrees.
- **The stop is held in the world until 0.67** (numbers along his front, his cut line and the normal), so the kill's shake
  and kick move the look and not the blade; after that it rides with the look (held in the world while the look came level
  it read as 5.2 degrees of roll).
- **A blade inside him is cut off at his skin** (`clipAt`, `api.katana.clip`) from 0.46 to 0.55.

**Different from the plan's table (7.6), and why.**

| The table | Built | Why |
|---|---|---|
| swing in the slice plane | 6 degrees off it (limit 8) | the hands would be under the screen all wind-up |
| wind-up guard at the bottom right corner | bottom, a little right of the middle | in a plane through his middle the hands lie on the screen's diagonal through its middle |
| ease `in` over the whole arc | from rest, then near-even: about 20 rad/s | hip at 0.50 and chest at 0.52 fix the speed in him (18 m/s); a pure ease-in from a blade pointing down and back cannot reach both |
| `flesh_slice`, the blood, `blood_spray_jet` as cues | call cues | the energy blade plays sparks and `lance_plasma` in their place |

**The blood shake** (`katanaShake.ts`). A scene gives `shakeFrame(api, t, S, from, hold)` the start time, the pose its last
cut stopped in (view space) and how the hilt was held (`ShakeHold`: `R` turned or not, `L` if the left hand was on it), and
adds `shakeCues(S)`, `shakeHide(S)`, `shakeRightOut(S)`, `shakeLeft(S, turned)`, `shakeTurn(S)`, `shakeDrawAt(S)`,
`shakeLength(S)`; its `hooks.cue` hands names to `shakeCue`. Carry to the wind-up 0.08 s (the blade turns over: the scene's
`turns` window), still 0.02, snap 0.067 (four frames at 60), still to 0.27, lowered and hidden by 0.42. The right hand stays
the way round the scene had it; a left hand leaves from where it was on the hilt, not from the turning blade.
**Different from 7.0:** a **flat leads the flick**, not the edge (with either grip the edge-led flick bends the wrist 87 to
170 degrees; a quarter turn keeps it under 31); the wind-up is 65 degrees above level, not 45 (the wrist); the blade ends 22
degrees below level and 15 left of ahead, lying across the bottom of the screen, not 35 below and 30 right (that pointed it
straight away from the eye: only the hilt's end showed).

**Measured** (`exec-measure.mjs`, Trooper, the final pass):

| Row | Stand | Kneel |
|---|---|---|
| K1 length, kill, kills | 1.50, 0.52, 1 | 1.50, 0.52, 1 |
| K2 stand error, framing | 0.00 m, 0.02 deg | 0.00 m, 0.02 deg |
| K3 wind-up: away, still | 0.59 m, 0.048 s | 0.63 m, 0.048 s |
| K4 arc: seconds, point | 0.096 s, 3.15 m | 0.096 s, 2.97 m |
| K5 edge lead | 14.3 deg | 13.4 deg |
| K6 stop: within, then still | 0.010 s, 0.096 s | 0.010 s, 0.096 s |
| K7 roll outside turns | 4.2 deg | 4.2 deg |
| K9 wrists L / R, sleeve end | 28.1 / 30.3, never | 34.5 / 33.8, never |
| K10 nearest, fov ratio, look after | 1.04 m, 1.000, 0 | 0.86 m, 1.000, 0 |
| K13 plane: degrees, cm | 6.0, 0.9 | 6.0, 1.3 |
| K15 flick: snap, line, from the feet | 0.048 s, 1.2 m, 1.17 m | 0.048 s, 1.2 m, 1.08 m |
| K16 player damage, clock scale | 0, 1 throughout | 0, 1 throughout |
| 9.4 eye sinks / rises | 0.10 / 0.15 m | 0.10 / 0.15 m |
| 9.4 halves 0.5 s after they let go | 1.43 m apart, opposite sides | 1.12 m apart, opposite sides |

K18: Warden 28.0 / 30.3 deg, lead 14.2, wind-up 0.54 m; Sniper 26.2 / 30.3, 14.3, 0.58 m; a 0.3 m step 27.5 / 30.3, 14.2,
0.56 m; kneeling Warden 25.0 / 30.3, 13.4. K19 with `wall=1`: neither through. K20 energy blade: wrists and lead the same,
sparks and a wave flash, no blood call or wet sound, the halves burn away, the beam snaps off 0.27 s into the shake.

**Not passed or not judged.**

- **K8 `gripErrL` read 6.76 cm, a fault of the measurement:** it compared the left palm with the socket's origin (the
  wrist). Fixed on `katana/engine-fix`: palm against palm, every socket (`executions.test.ts`, "gripErrL compares palm with
  palm").
- **K12 `muzzleGap` read 20 cm:** the contact was sampled on the first frame at or after 0.50, 12 ms late at 18 m/s. Fixed on
  `katana/engine-fix`: both read either side and carried to the moment (`executions.test.ts`, "muzzleGap is read at the
  contact's own moment"). In the scene test the cutting part is within 5 mm of his hip at t = 0.50.
- **K14 by `diff.mjs`: 41.8 % of pixels**, because the kill frame's flash recolours the whole frame. By eye his pose is the
  same in both stills. A body-only comparison needs the effects off.
- **K17 frame time, on a busy machine** (load 17, other agents' browsers): stand 7.50 ms against 6.05 idle (+1.45), worst
  frame 63.7 ms; kneel +3.0, worst 63.5. To be measured again on a quiet machine; if the worst frame is the slice,
  `api.precut([SLICE])` at the top of the wind-up is the thing to try.
- **Side-camera stills did not start a scene on the frozen clock:** with `cam=side` the test page said `ready` while the
  player was still in the air. Fixed on `katana/engine-fix`: `ready` waits for the ground with either camera.
- The wind-up shows the hilt and both fists low in the middle of the screen with the blade down and back out of view; the
  left forearm is large in the lower left. The blade is seen nearly edge-on through the cut (the swing plane passes 5 to 14
  cm from the eye): the ribbon and the flash carry the read.

### How to place hands and arms (the method that worked)

For a builder who has never seen the arm solver. The owner liked how the rising split's arms move with the cut; this is how
they were made, in the order to do it.

**What you are working with.** A hand is placed by where its palm is and which way it faces; the arm is then *solved*: a
shoulder that sits 0.62 m under the eye (so no sleeve end shows), an elbow, and a forearm that is turned part of the way
onto the hand's own line. What is left over is the wrist's bend. A hand on a hilt has its long axis (wrist to knuckles) square
to the hilt, toward the edge on `gripR`, toward the back of the blade on `gripL`. Because the shoulders are so low, a forearm
always comes **up** into a hand that is on the screen. So a hand is comfortable only when its long axis points up, forward or
across, and breaks (100 to 180 degrees) when it must point down or back at the player. Almost every bad arm is that.

1. **Measure before you key.** `node tools/arm-check.mjs <scene> [body]` (about 5 s, no browser) plays your scene file
   through the real hands and prints: every place a limit is passed (wrists over 25 degrees held, 40 on any frame, 50 at
   the ends of a big katana cut; a sleeve's cut end on the screen; a palm out of reach; an edge or point that does not lead;
   a blade that rolls), each cut's numbers, and both hands and the prop at every key time (bend, on or off the screen, where).
   It works on any `scenes/*.ts`, the knife and pistol scenes too. Run it on the first rough pose, before any picture: a
   picture costs two minutes and cannot tell 30 degrees from 60. Change one number, run it again. For a search (which roll,
   which wind-up angle) call `armCheck()` from a scratch test in a loop and print the worst wrist per try; delete the
   scratch test after. *katanaRise:* the wind-up angle was scanned from 62 to 120 degrees below level; 100 gave a right
   wrist of 29, 120 gave 53, so it is 100.
2. **Place the blade and the hands from points on him, not from screen spots.** Read a point and directions from his body
   each frame (`victimPoint`, `api.bodyDir`), turn them into view space (`api.toView`), and work the pose back from them:
   "the cutting part is on his hip, so the guard is 0.668 m back along the blade from it". Then a taller man, a step or a
   kneeling man moves the hands with him and the contact stays exact. Keep only the ends of a move (the wind-up, the stop) as
   body-attached numbers, and check those on a Warden and a 0.3 m step: a pose that is fine on a Trooper can sit against the
   camera on a taller man. *katanaRise:* the low guard broke the right wrist (120 degrees) on a Warden until it was moved
   10 cm forward, where it had been cramped against the body.
3. **Pick each hand's way round with `turn`, and lock it for the whole move.** `api.katana.pose(guard, dir, edge, grip,
   turn)`. A hand can hold the hilt the plain way (`gripR`, `gripL`) or turned half a turn about it (`gripRturn`,
   `gripLturn`). The rule: the right hand plain for an edge that faces up, left or away, turned for an edge that faces down;
   the left hand the other way about. Left out, `pose` picks the straighter wrist every frame, and a hand can flip over on
   the hilt in one frame as the blade swings past side-on. So decide once per move (the arm check tells you which is
   straighter at both ends), pass it on every frame of the move, and give the shake the same (`ShakeHold`). Change it only
   between moves, where a hand is off the screen or off the hilt. *katanaRise:* `{ R: false, L: true }` from the first
   frame to the shake: the sword is upside down, which `gripL` holds at 150 degrees and `gripLturn` at 23.
4. **If no way round works, turn the blade, not the hand.** The blood shake's flick goes down and to the right with the
   edge leading in the plan. Plain, that bends the right wrist 170 degrees at the stop; turned, 87 at the wind-up. Rolled a
   quarter turn about its own length (a flat leading) it stays under 31 the whole way, and at 0.067 s nobody can see which
   side leads. A roll is only allowed where the blade is not cutting: never inside a `cuts` window, and a turn between
   moves goes in the scene's `turns`.
   Inside a `turns` window a palm pressed on the pommel (`pommelL`, the sockets in `PALM_ON_END`, viewmodels/execution.ts)
   slides round it (`ExecHands.slideOnEnds`, switched on by the core and the arm check): it follows the pommel and the hilt's
   direction but keeps the turn about the hilt it had when the window started, so the right hand's grip takes the whole
   twist. A 90 degree clockwise stab twist in `reversePommel` folds a rigid left wrist from 14 to 134 degrees; sliding, it
   stays within 1.1 degrees, the palm on the pommel. Outside `turns` windows every socket is rigid.
5. **When the solver twists an arm** (a forearm through the hand, a hand folded back, a sleeve end on the screen), in this
   order: (a) run the arm check and find the frame; (b) look at which way the hand's long axis points there: if down or
   back, try the other way round (`turn`); (c) move the hand 5 to 10 cm forward or toward its own shoulder's side (a hand
   close against the body or across the middle is cramped); (d) lower or raise the end of the move a little (a hand above
   the eye and far out pulls the shoulder up into view); (e) roll the blade if the move is not a cut; (f) let that hand
   join later or leave earlier, off the screen (the rising split's left hand takes the hilt at 0.34, under the screen).
   Never fix it by turning the hand about the hilt mid-move, and never by keying the palm by hand: the grip stops being a grip.
6. **Then the pictures**, for what numbers cannot say: what the camera sees. A pose with straight wrists can still point the
   hilt at the eye (the shake's first end pose) or put a forearm across the man. Fix those by moving the pose, and run the
   arm check again after every such move.

### The quiet draw (`scenes/katanaDraw.ts`)

The sword starts in its sheath at the left hip. The thumb pushes the guard out; the player dashes 2.9 m past him to the
player's right (he is on the player's LEFT as they pass: owner, 2026-12-06), drawing as they go, the look turning right down
the dash line; one rising cut strikes him on the sheath side as the blade leaves the sheath, while he is still on the
screen; the player stops past him, the sword still pointing where he stood, and holds still looking away. Blood shake. The
look comes back over the left shoulder while the blade
goes home: its back slides across the left hand to the mouth, the point drops in, it is pushed home, click. Then he splits on
a slant (the same cut as on the old line). He is alive and locked from the cut to the click. 2.05 s, `stand` only. A `smooth`
scene. Tests: `scenes/katanaDraw.test.ts` (26).
Live checks: `tools/scripts/exec-draw-live.mjs` (his trunk frame by frame, hips, screen place at 1.40, every sound with its
time, the wrist timeline, the roll timeline, the travel).

**Times.** Shown 0.18 (both hands bring the sheathed sword up from under the screen) · at the hip 0.30 · thumb 0.34
(`katana_thumb`), still to 0.38 · dash and draw 0.38 (`blade_dash`, streaks, fov punch, the look let go and turning 21
degrees down the line by 0.44) · `katana_shing` 0.40 · the point leaves the mouth 0.425 · the flash 0.44 · the cutting part in his chest 0.45 · stopped dead 0.48 · dash over 0.50
· the drip 0.75 · shake 0.86 · onto the left hand 1.08 to 1.20 (the look starts back; the right hand turns over on the hilt
at 1.13, under the screen) · his back's cut line 1.15 · slide to 1.315, the point drops in by 1.34 (`katana_sheath`) · on him 1.40 · home 1.50 (`katana_click`; the energy blade
`katana_energy_off`, its beam gone by 1.48) · kill 1.52 · halves let go 1.66 · both hands under the screen 1.86 · draw 1.88 ·
free 2.05.

**How it is made.**

- **Everything is in view space, the player's frame,** because the player moves 2.9 m. The sheath is a line frame (`Line`:
  where a seated guard sits, the way in, the edge side); the left hand is put on its mouth through the sheath's own sockets
  (`leftOnMouth`), and while any of the blade is in the sheath it is placed by `sheathLine`. The katana prop hangs from the
  right hand, so both hands bring the sheathed sword up together (the plan's right hand reaching for a hilt already in the
  sheath would need the sword to hang from the left hand).
- **The cut's plane is the slice plane as it will be at 0.45, read from him every frame** (`contactFrame`): his point now, less
  the eye's travel from now to 0.45 (the steps and the camera's drop, both known ahead). The look is let go from 0.38, so that
  stands still on the screen and the cutting part lands on him to the millimetre (test). The sheath turns into that plane as
  the blade comes out, so the draw's last pose, the cut and the stop lie in one plane.
- **His side** (owner, 2026-12-06: "I wanted you to dash to the right side"). The line goes to the player's right
  (`SIDE` 1): the player passes on his left side and he is on the player's left at the cut (the scene test checks it on the
  real Outpost: left of the way the player faces and of the way the player runs, 0.3 m and more). **The cut on him is the
  same as before** (owner: the same slice plane, the same rising way, the same split): facing the player at the cut, the
  plane rises toward his left, which is now the side nearer the player, so its rising way points up, right and a little
  forward in the view; a blade leaving the sheath at the left hip pointing back, left and down is already in it. So the
  cut strikes on the sheath side, early in the draw's arc: from the mouth (blade at -80 degrees in the plane) it swings
  forward and up through him (-35 degrees at the hit) and stops at -15, still pointing where he stood, the hands carried
  from right of the middle to the middle and up. He turns 6 degrees toward the player's line (`FACE`, now to the screen's
  right). The look turns 21 degrees right down the line between 0.38 and 0.44 (`DASH_YAW`): he is left of the middle as the
  player closes; it comes back over the left shoulder, the short way. The right hand holds the hilt the plain way round
  from first to last (`PLAIN`; the cut no longer needs it turned over, so the dip that hid that is gone).
- **Smooth** (`smooth: true`, see "Smooth tracks"): the camera's still beats and the dash's start are `hold`, the dash's end
  is `hold: 'dead'` (through the cut at 19 m/s, no longer 12.9 then 49 m/s in one frame, a burst to 49 m/s and a dead stop).
  The hooks' own curves are smooth through their keys too: the cut leaves the mouth at the draw's own speed (`drawSpeed`),
  the empty sheath carries on from the way it was going, and the sheathing is four smooth channels (`GUARD_KEYS`,
  `MOUTH_KEYS`, `LIFT_KEYS`, `OPEN_KEYS`): the blade is carried from the shake onto the slide already under way, the sheath
  slides one way only (forward, to meet the guard), the push home goes on from the point's drop without a check and stops
  dead at the click.
- **The draw** (`drawLine`, `drawnAt`): the blade snaps out while the sheath is still at the hip, on the screen; the sheath
  turns late (into the cut's plane) and the left hand pulls it back 0.2 m along its line. The blade turns about its length
  with the sheath (the `turns` window 0.38 to `TURNED_BY`, one frame past the point leaving the mouth: the measure splits the
  straddling frame, and the cut after it turns the blade not at all).
- **The cut** (`cutPose`, `through`): three keys in the plane, where the blade left the mouth, the hit (worked back from his
  point), the stop; the edge leads in the plane. The right hand holds the hilt turned (`gripRturn`) from 0.42 to 1.134 and
  plain (`gripR`) before and after, changing only under the screen (`turnAt`); the shake is told turned.
- **The sheathing** (`notoLine`, `notoPose`): the mouth comes up to the lower left, turned right; the blade lies across the
  web 5 cm above the sheath's line, opened 16 degrees, and slides along its own length (no roll) until the point is 1.2 cm
  short of the mouth; the point drops in (1.315 to 1.34); home along the sheath's curve, slow for the first third, still
  moving at the click. Nothing of the blade is ever past the mouth off the slot (test).
- **He turns to face where the player will be at the cut** (`FACE`, 6 degrees toward the line, 0.24 to 0.34), then is locked with a breath
  (`BREATH`: his lean, head and knees between two settings every 0.15 to 0.2 s, one shiver at 0.95). The posture's tremble
  moves only his hands, so the breath is what keeps his trunk alive.
- **The cut line on his back only, at 1.15** (gore draws a line only where it faces the camera, and it drips): drawn late so
  its drops have not pooled under him by the reveal. No blood on him at the cut (the plan's mist is left out: he does not
  bleed until the split).

**Different from the plan's table (7.2), and why.**

| The table | Built | Why |
|---|---|---|
| dash line to (2.90, -0.45), passing 0.22 m from him level with him | 2.90 m on a line 26 degrees left, passing 0.62 m from his chest | the camera came within 0.26 m of him (limit 0.30); now 0.45 m |
| dash eased `out` | smooth from rest: 0.30 m by the cut, through it at 19 m/s, then 2.60 m in 0.05 s and a dead stop | with `out` the player is a metre past him at 0.45 and the cut is behind the eye; now he is on the screen when it lands |
| slice normal [0.81, -0.58, 0] (54 degrees) | 36 degrees (`SLANT`), through his spine 10 cm under the chest's middle | at a sword's reach beside him the 54 degree plane is at the player's knees, and a blade in it bends the right wrist 150 to 180 degrees; the table's own cut "rises 15 degrees" |
| he starts to turn away at 0.38 | turns to face the player's spot at the cut, 0.24 to 0.34 | the plane holds his front: facing the player it passes near the eye and the hands can reach it |
| the right hand comes from low right to the hilt | both hands bring the sheathed sword up | the prop hangs from the right hand (see above) |
| the blade points forward and right at 1.08, laid near the guard on the web | points into the sheath's line (left, down, back), the web point sliding toward the point | a blade laid that way never reaches the mouth; built as a real noto |
| the flash and `cutLine` at 0.45, a blood mist | flash at 0.44 (the last frame he is in front), the line on his back at 1.15, no mist | at 0.45 he is already beside the player; the front line is never seen and drips |
| ribbon 0.44 to 0.60 | 0.425 to 0.462 | in view space it lay as a white wedge over the floor through the stillness |
| `part`, `slide` gore's | 0.7 m/s apart, 1.8 m/s along the cut | at 1.1 m/s the split did not read by 1.70 |

**Measured** (`exec-measure.mjs` and `exec-draw-live.mjs`, Trooper, steel; the energy blade the same to the decimal):

| Row | Number |
|---|---|
| K1 length, kill, kills | 2.05, 1.52, 1 |
| K2 stand error, framing | 0.00 m, 0.02 deg |
| K4 arc, point travel | 0.096 s, 2.76 m |
| K5 edge lead | 8 deg in the player's frame (arm check); 118.7 deg in the world: from 0.45 to 0.50 the player moves at up to 49 m/s and that is most of the blade's motion in the world |
| K6 stop: within, still | 0.00 s, 0.35 s |
| K7 roll outside turns | 3.7 deg |
| K9 wrists in the game, worst | R 42.5, L 38.9; no sleeve end seen |
| K10 nearest, fov ratio, look after | 0.45 m, 1.000, 0 |
| K12 contact | exact at 0.45 (test, under 1 mm); `muzzleGap` reads 5.5 cm, the chord between frames 16 ms apart across an arc at about 40 m/s |
| K13 plane | 0.2 to 0.8 cm; 19.8 deg in the world (the dash, as K5) |
| K15 flick: snap, line, from the feet | 0.064 s, 1.2 m, 1.11 m |
| K16 player damage, clock scale | 0, unchanged (test) |
| K21 sounds | each within one frame of its time (live list and test) |
| 9.4 travel | 2.899 m |
| 9.4 hips 0.45 to 1.52 | within 1.2 cm |
| 9.4 on the screen at 1.40 | -0.06 across, -0.01 up (the middle) |
| 9.4 blade on the sheath's line | from the point at the mouth (1.34) to home, on it to the millimetre; before, it rides the web above it (as built) |
| victimStill | before the cut, no trunk bone still over 0.08 s; locked, median 1.0 to 1.2 mm a frame, never still over one frame (0.016 s) |
| swing travel | hands 0.90 m in the draw-cut; the wrist's share of the blade's 130 degree turn 3 % |
| sheath | no blade point off the slot inside the sheath's body; its far end never on the screen (test) |
| `wall=1` | placed from another angle round him; nobody through a wall, the carry exact |

**On the right-hand line** (2026-12-06, the numbers now): K4 0.096 s, 3.02 m · K5 7 to 11 deg in the player's frame (arm
check), 51.6 in the world (the cut now goes forward with the dash: it was 118 to 137) · K6 0.00 s, still 0.35 s · K7 3.4 deg ·
K9 in the game R 30.3, L 26.2, no sleeve end · K10 0.47 m, look after 0 · K12 exact (test), `muzzleGap` 2.3 cm (the chord) ·
K13 1.2 cm, 14.6 deg in the world · K15 0.064 s, 1.2 m, 1.11 m · travel 2.90 m · hips within 1.5 cm · on him at 1.40: +0.06
across · `wall=1`: placed from another angle, nobody through a wall · every sound within a frame of its time.
The stop shows the blade end on, pointing where he stood: turned up so more of it shows, the plain hold bends the wrist 63
to 130 degrees.

**After the side and smoothness changes, on the old line** (2026-12-06; same measures): K4 0.096 s, 2.82 m · K5 14.1 deg in the player's frame
(arm check), 137 in the world (the dash) · K6 0.00 s, then still 0.35 s · K7 3.6 deg · K9 in the game R 40.6, L 28.4, no
sleeve end · K10 0.45 m, look after 0 · K12 exact (test); `muzzleGap` 3.4 cm (the chord between frames) · K13 0.3 cm,
15.8 deg in the world · K15 0.064 s, 1.2 m, 1.11 m · travel 2.90 m · hips within 1.6 cm · on him at 1.40: -0.06 across ·
victimStill: before the cut never still over 0.08 s; locked, median 0.9 to 1.2 mm a frame, never still over 0.048 s.

Smoothness (`tools/scripts/exec-smooth.mjs`, frozen clock, quiet windows 0.29-0.40, 0.42-0.52, 0.48-0.86, 0.86-1.085,
1.48-1.67: the holds, the cut, the shake's beats and the click):

| Track | Before (3b792159c) | After |
|---|---|---|
| right hand, stops between moves | 1.36 (the push home starting from rest) | 1.20 only: a turn back (the hand brings the blade to the left hand, then draws it out along its length), passed through smoothly |
| left hand, stops | 1.216, 1.344 (laid, then pulled back and pushed) | none |
| eye, stops | 0.208 (the glide's end, the core's) | 0.208 |
| dash speed at the cut | 12.9 then 49 m/s from one frame to the next | 19.3 m/s, continuous; a burst to 49 m/s and the dead stop at 0.50 |
| largest speed change a frame outside the quiet windows: eye / left hand | 2.9 m/s / 14.7 m/s | 1.7 / 15.4 |
| the look | no turn in the dash | turns 21 degrees in 0.06 s (334 deg/s change at 0.40, the dash's own whip) |

**Not passed or not judged.**

- **The arm check names one one-frame number:** the right palm 0.81 m from the eye at 0.40 (mid-draw, the arm at full
  stretch; the game's live sleeve check sees no sleeve end).
- K14 (pixels at the hand-off), K17 (frame time), K18 (Warden, Sniper, a step) not measured.
- The top half's slide is judged by eye (the head bone is not what gore moves after the slice): apart at 1.84, legs standing
  at 1.98.
- The blood under him in the test page is his own: the test page's `stand` man is mortally wounded and bleeding before the tap.
