# Executions (as built)

Hold F on a broken or helpless Outpost soldier: the gun goes down and the player kills him by hand in a short first-person
scene. Plan and contract: `docs/proposals/executions-build.md`; spec: `docs/proposals/executions.md`. This note is what stage A
(the core) really built, with its numbers. Each later stage adds its own section at the end.

Single player only. No slow motion, no hit-stop. Head stomps and kicks are unchanged (`Kick.ts` is not edited).

## Stage A: the core

### Files

| File | What |
|---|---|
| `src/enemies/outpost/executions/index.ts` | `Executions`, owned by `Outpost` beside `Prisoners` and updated right after it. Focus, prompt, hold, the scene's run, the kill, the reward, aborts, `metrics()` |
| `executions/hold.ts` | Tap and hold timing (pure): `holdStep`, `ringFill` |
| `executions/targets.ts` | Who is a target and from where (pure): `execState`, `inReach`, `playerMay`, `BODY_OF`, `NEVER` |
| `executions/place.ts` | The stand spot (and sliding him toward open space) and the grenade's kick lane, on a small `PlaceWorld` |
| `executions/pick.ts` | Which scene: weights, the weapon in hand, no three running, placeholders weigh 0 |
| `executions/reward.ts` | 10 + 10 sure, 40 split by need (pure) |
| `executions/scene.ts` | The contract types (build plan 4.2), eases, key spans, the table of points on him, limits (`REACH`, framing ranges), `checkScene` |
| `executions/registry.ts`, `placeholder.ts`, `scenes/*.ts` | The six scene files; each starts as `export default placeholder('<id>')` |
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

`Weapons.frame`: with no target the kick starts on the press, the same frame as before. With one (`meleeHold.offer()`), the press
starts a hold (`hold.ts`): released under 0.20 s it kicks on the release; released 0.20 to 0.45 s nothing happens; held to 0.45 s
`meleeHold.begin()` starts the scene. The ring is `(held - 0.12) / 0.33` through `hud.hold`, nothing under 0.12 s, and full (1) on
the frame the hold completes. A cooked grenade in the hand: no hold is offered, and a grenade cooking ends a hold. The Hydraulic
Arm's melee grab is skipped while a target is offered or a hold runs; its interact grab is untouched.

**One hold, one man.** The press calls `meleeHold.press()`: the hold is for the man in focus at that moment and never moves to
another. Every frame of the hold he is checked whole (`Executions.check(s, state, true)`): the player free, he still in that state
and offered, in reach and in the cone, his chest in clear sight, and a place to stand found again. If any fails, the offer goes,
the hold ends with no kick, and the prompt goes with it. Between holds the man in focus gets the same check without the stand spot
every frame, the stand spot included (the full look over every man runs every 0.1 s), so turning away, stepping out of reach or
a blocked spot drops him at once. One answer a frame, cached; the rays write into one reused result (`raycastInto`), so the
check makes nothing. The grenade's kick lane (a sweep) is worked out only by the look and at the start. The prompt marker is placed again whenever the man changes, even with the same text.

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

`Hold [F] to execute` in `#ff6a3a` (`hud.follow` at his centre). On a kneeling prisoner `Prisoners.prompt` joins it onto its own
line: `Tap [E] to question · Hold [E] to capture · Hold [F] to execute`, in the prisoner prompt's colour, and no second label.

### A scene's run

On begin (`start`): his bones are noted (metrics), gore gives him back if he is on his muscles (`giveBack`), his attack ends,
`scriptedNpc`, `carried` and `pinned` are set, mode `hold`, velocity, push, reel and stagger zeroed, a `damageFilter` that lets
only `execute_` sources through, `Soldier.executing = <id>` (a fumbling or waiting fake surrender ends). His animator blends out of
whatever pose is on his bones over 0.15 s (`anim.blendFrom`), which also covers the hand-back from gore: the start jump went from
14 cm to 2.1 cm with it. The player is parked (untouchable), the gun holstered, both arms handed to `ExecHands`;
`execution:start`.

Each frame, on `playerDt`, before the men are animated (`Executions.update` from `Outpost.update`):

- The glide: over 0.2 s (smoothstep) the parked body is carried from where it was to the spot; yaw and pitch turn to aim at the
  framing's point on him; `player.forward` is written (a parked `Player.update` does not); `player.eye.y` is lowered by the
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
`camNearest`, `beginJump` and `handoffJump` (cm, head, chest, hips, both hands, both feet), `speedAfter` (m/s, 5 frames after the
kill), `landed`, `fovRatio`, `armEndSeen`, `frameMs`, `idleMs`, `worstMs`, `playerDamage` (to 0.5 s after the end), `gunRoll`
(degrees of twist about the barrel, added up frame to frame; rising and tipping up do not count), `muzzleGap` (cm, at the scene's
`contact`), `victimThroughWall`, `playerThroughWall`, `kills`, and `beginJumpBone`, `wasPhysical` for diagnosis.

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
