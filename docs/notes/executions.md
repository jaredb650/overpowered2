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
(`execute_` is a player-made source).

### The key

`Weapons.frame`: with no target the kick starts on the press, the same frame as before. With one (`meleeHold.offer()`), the press
starts a hold (`hold.ts`): released under 0.20 s it kicks on the release; released 0.20 to 0.45 s nothing happens; held to 0.45 s
`meleeHold.begin()` starts the scene. The ring is `(held - 0.12) / 0.33` through `hud.hold`, nothing under 0.12 s. A target that
stops being one mid-hold ends the hold silently. A cooked grenade in the hand: no hold is offered. The Hydraulic Arm's melee grab
is skipped while a target is offered or a hold runs; its interact grab is untouched.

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

`Executions.kill`: his voice is cut (`voice.cut`), the reward is given and fed (`EXECUTED  +h HEALTH  +a ARMOUR`), then
`Outpost.killOutright` with source `execute_<id>`, the scene's type, region, point and direction, damage his health + armour +
`over`, `gib` if asked, and no hit-stop. Then the scene's `fling` (metres a second along his body axes, plus `up`) times his mass
(`rigInfo(char.rig).mass`) goes to `gore.fling` as newton-seconds. `execution:kill { health, armour }`.

Through `Outpost.onKilled`, unchanged in shape: a surrendered man still counts (`captives.executed` +1, `enemy:executed` once),
anyone else does not; every fighting man in his squad or within 14 m loses `FEAR.execution + FEAR.brutal` = 27 (times his rank's
fear) for any execution; `killDread` adds +5 for `executed`. Progression: style row `EXECUTED` +150 on `execution:kill`, and
`execute_` sources trip Adrenaline like a kick.

### Interruptions

`execution:abort { reason }` (emitted by `CutscenePlayer.play` and `CampaignHost.deploy` before they take the player, when the player is parked, as a scene always has them), a teleport
or anything else moving the parked player more than 0.25 m from where the scene put them, or the game state going to the menu or
game over: the kill happens now if it has not, the gun comes back, the player is free with no grace. `run:start` (a reset) drops
the scene with no kill. Pause stops it with the clock. Brain chips, stims, call-ins and grenades cannot start while the player is
parked (chips: the guard added in `contracts/chips.ts`).

### Reward

`reward.ts`, max health 100, armour counted as enough at 100: 25/100 -> +50/+10; 100/0 -> +0/+50; 50/50 -> +30/+30; 80/20 ->
+18/+42; 100/150 -> +0/+10. Health never past max; armour to its cap. No ammo.

### Picking

`pick.ts`: a body is offered only when some scene lists it. When any real scene is allowed for a man, placeholders weigh 0. Base 1,
times the scene's own `weight`, times the weapon in hand (pistols x3 for `pistol`, `knife`/`sword` x3 for `knife`, clubs x2 for
`arm`, launchers x2 for `grenade`), each of the last two picks x0.15, never three running. The lab row forces a kind.

### Changes to the contract of build plan 4.2

No type of 4.2 was renamed or removed. Added: `ExecScene.contact?` (`{ t, at, off?, prop?, socket? }`, for `metrics().muzzleGap`);
`PickFacts` and `ExecState` are defined in `scene.ts`; `MeleeHold.fill?` (optional, unused). Different from the spec's 6.2:
`ViewmodelRig` has `execHands` (the `ExecHands` object) and `toView`, not `execute?(clip, victim)`. `GoreSystem.holdPart` takes a
world point, not a matrix: `holdPart(hit, at | null, velocity?)`.

**For stage C3 (the arm):** `holdPart` drives the held bone to the point with a velocity on the next physics step, so the limb
shows one frame behind the point it is given. Called from `hooks.frame` (late), lead the point by the hand's speed times a frame.

### The test page and the scripts

`/?sandbox=executions` (build plan section 5): Endless Humans' rules on the Test Range's floor. The player at (0, 0, 6) facing -Z,
the victim at (0, 0, 4) facing the player. His brain stays off until `play()` (so two runs of a picture are the same) or `wake()` (the
prompt's still: a man in a script is no target), with his feet held (`dummy`); kneel and cower are forced on his knees with the
gun dropped; `ready` after 150 frames with the player on the ground. `play()` calls
`Executions.startOn`, the same path as a completed hold. `metrics()` adds `frameMs`, `idleMs` and `worstMs` from the game's own
per-frame CPU time; under the frozen clock that timer is frozen too, so `exec-measure.mjs` takes them from a second, real-clock
run in a fresh browser context.

`metrics()`: `length`, `killAt`, `standError` (m, at 0.2 s), `framingError` (degrees), `contactErrL/R` (worst cm between a palm
and its `on` anchor while keyed on him), `wristL/R` (worst bend, the larger of extension and deviation, as `hands-grips.mjs`),
`camNearest`, `beginJump` and `handoffJump` (cm, head, chest, hips, both hands, both feet), `speedAfter` (m/s, 5 frames after the
kill), `landed`, `fovRatio`, `armEndSeen`, `frameMs`, `idleMs`, `worstMs`, `playerDamage` (to 0.5 s after the end), `gunRoll`
(degrees of twist about the barrel, added up frame to frame; rising and tipping up do not count), `muzzleGap` (cm, at the scene's
`contact`), `victimThroughWall`, `playerThroughWall`, `kills`, and `beginJumpBone`, `wasPhysical` for diagnosis.

### The placeholder, measured (Trooper, `exec=pistol` before stage B)

| | stand | kneel |
|---|---|---|
| glide error at 0.2 s | 0.000 m, 0.0 deg | 0.000 m, 0.0 deg |
| contact error (left palm on the collar) | 0.0 cm | 0.0 cm |
| worst wrist bend | 23.1 deg | 22.2 deg |
| `fovRatio` 0.2 s to `drawAt` | 1.000 | 1.000 |
| sleeve end on screen | never | never |
| start jump (on the sandbox, brain off) | 0.3 cm | 0.4 cm |
| start jump, taken off his physics body (`wasPhysical`) | 2.1 cm | 2.2 cm |
| handoff jump / worst speed after, throw 1.5 m/s | 2.9 cm / 2.13 m/s | 3.3 cm / 2.26 m/s |
| handoff jump / worst speed after, `fling=0` | 1.8 cm / 1.64 m/s | 2.6 cm / 1.74 m/s |
| nearest part of him to the camera | 0.33 m | 0.50 m |
| he lands from where he stood | 0.47 m | 0.56 m |

Frame times were measured with other agents' browsers busy on the machine (load average 16), and moved run to run: the scene's
mean was 0.5 to 2 ms over the idle second before it, its worst frame 22 to 38 ms. They need a quiet machine before they mean anything.

`tools/diff.mjs` on two runs of the same V1 command: 0.72 % of pixels differ, all of it HUD text fading in (DOM animations,
which the frozen clock does not freeze) and the blood drops painted on the gun after the kill; the man, the hands and the room
are the same pixel for pixel. Single-player parity (`tools/solo-parity.mjs` against the commit before this work): every
scenario the same frame for frame, except `office` and `capture`, which differ only by the new F prompt appearing over a man
who is a target (the comparison stops at the first difference).

The live proof (`executions-live.mjs`, Kill House, the real F key held 0.6 s): `execution:start` -> `enemy:executed` (once) ->
`execution:kill` -> `execution:end`, no kick during the hold, the reward, and with no target the kick on the same frame as the
press.
