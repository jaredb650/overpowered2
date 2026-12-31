# Executions (as built)

See the [finisher motion review](finisher-review.md) for the grounded choreography and both
Juggernaut sequences. The measurements in earlier stage reports describe the builds recorded at the time.

Tap F at a broken or helpless Outpost soldier: the gun goes down and the player kills him by hand in a short first-person
scene. Plan and contract: `docs/proposals/executions-build.md`; spec: `docs/proposals/executions.md`. This note is what stage A
(the core) really built, with its numbers. Each later stage adds its own section at the end.

Single player only. No slow motion, no hit-stop. Head stomps and kicks are unchanged (`Kick.ts` is not edited).
The same system also runs on the swarm's creatures: see "Creatures (The Sump)" at the end.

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
`Weapons.meleePress()` starts an offered execution immediately with `meleeHold.begin()`. Otherwise F kicks, including
when the Furrow's bayonet is fitted. A cooked grenade prevents an execution offer. The Hydraulic Arm's melee grab is skipped while a target is offered;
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

`targets.ts` checks surrender and cowering first, then grounded knockdowns and recovery, floor or crawl,
mortal wounds, standing openings and finally panic. Fire alone qualifies a standing soldier for an execution
or rear takedown and a grounded soldier for a head stomp, even at full health. The flames stay visible during
the scene while the victim's roll, collapse and fire spread wait. Airborne targets still have to land.

The usual exclusions apply to dead or headless targets, bosses, machines, mission NPCs, pinned or carried
soldiers, Voice Box recruits, cuffed, collared or released prisoners, active execution victims and fake
surrenderers with the pin out.

The standard rear pool has an over-shoulder stab (`takedownStab`), a direct back contact
(`takedownBack`) and `takedownSlit`. Brutes have a wider backplate and use `takedownBrute` instead.
The 2.40 s sequence links a sweep, knee drop and collar grab to three quick strikes at 1.048, 1.217 and 1.396 s.
The hand travels across the collar while clear. A longer lift leads into the last hit at 1.645 s. Each contact
shares its bone and offset with a surface opening, a sustained bleed and a spray sampled again as the hand leaves.
Brutes also exclude `boneSpear` for shoulder clearance.

Riot men can be executed and taken down since 2026-12-06 (owner). Known glitches accepted for now: in most scenes the dropped shield
tumbles past the camera at the start; on a downed riot man (stomp, katana stab) the shield stays in his hand and sinks through him;
katana disarm keeps the shield up and the blade passes through it; floor knife and katana stab go through intact helmet/chest plate;
hands clip the shoulder pads and wide helmet.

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
whatever pose is on his bones over 0.15 s (`anim.blendFrom`; 0.24 s, `COWER_BLEND`, for a man curled up on the floor), which also covers the hand-back from gore: the start jump went from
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
- `pose=<posture>`: the posture he waits in, over his state's own (`state=panic&pose=cowerPlead`, `state=floor&pose=floorFire`). A man curled up
  counts as cowering wherever he does it (`manFacts`), so he is taken from his knees and not as a man on his feet.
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

Both pistol shots play `ultramag_shot` at the player at unity gain on the 0.70 s kill cue. The muzzle flash stays at
contact. The kill requests `headBurst` so damage selects a burst every time. Both scenes use a curved lift and
the same damped recoil in `pistolMotion.ts`. The eye follows the falling target for 50 ms.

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
| 0.70 to 0.85 | the gun kicks 13 degrees toward its own sights and 5.2 cm back and settles; the left hand stays on his collar as he falls | ragdoll | the look holds to 0.85 |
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
- **His arms.** His hands go up beside his head (in arm lengths from each shoulder: 0.09 out, 0.26 up, 0.12 forward, `flare` 0).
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

### Approach and placement

`floorPistol` and `floorKnife` use the floor projection of the head. Both keep the original root position and yaw.
Once placement finds a clear spot, `approach.ts` measures the player's bearing there. The near hand braces the head,
and the other hand, contact check and effects follow the same strike point as the rig moves. The bearing stays fixed
through the release. To review all four approaches, set `approach=front`, `rear`, `left` or `right` in the sandbox.

Standing pistol and knife grabs on the flanks and rear use the near shoulder or collar. Thousand Cuts, Saltire and
Furrow Crosscut keep the original facing and resolve the blade and cut planes in the player's approach direction.
The picker considers these takes within the equipped weapon's pool. A forced selection or another eligible attack
after the last played weapon move may still require a turn. The separate rear takedown pool retains priority.

### `floorPistol` and `floorKnife`

Both last 1.25 s at FOV 80. Eye height drops by 0.20 s and recovers as the hands clear.

| Scene | Approach | Contact and release |
|---|---|---|
| `floorPistol` | 0.50 m from the anchor, 0.89 m drop. Brace at 0.22 s. | Align at 0.54 s, fire at 0.70 s and release the brace at 0.85 s as the pistol recovers. |
| `floorKnife` | 0.546 m from the anchor, 0.864 m drop. Brace at 0.20 s. | Load at 0.35 s, hit at 0.48 s, ease the pressure at 0.70 s and draw clear at 0.755 s. |

### How they are made

- **Same zero-roll plane method as `pistol.ts`:** Both scenes construct a fixed weapon plane (`pose(pitch, out)`) that varies
  only pitch about one perpendicular axis, keeping barrel/blade twist (`gunRoll`) under 0.4 degrees.
- **Dynamic blade clipping in `floorKnife` (K2):** `buildKnife` has no separate `blade` node, so `clipBlade` shortens the blade
  vertices (`z < -0.0617` in knife space) and `muzzle` socket directly on the execution prop's `BufferGeometry` (original vertex
  arrays cached once per `Model`, zero per-frame allocation, restored cleanly in `begin` and `end`). The hook continues tracking
  the head anchor after `KILL` as his ragdoll settles onto the floor so zero blade ever pokes through him.
- **Post-kill left-hand orientation workaround:** On death, ragdoll zeroing clears `root.rotation.y` (`e.yaw -> 0` in
  `EnemyManager.ts`), which can twist a body-relative hand direction. Both scenes snapshot the
  left wrist orientation just before `KILL` and slerp it cleanly to the lift-off orientation after `KILL` (no snap).

### Historical measurements before approach variants (Trooper, `state=floor`)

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

## The bone spear (`scenes/boneSpear.ts`, 2026-12-05)

The owner's idea: bare hands and karate chops. The left hand takes his left wrist and **pulls**: he is drawn half a step in
and his body turns side-on, his left shoulder toward the player and his chest to the player's left, so the arm is held
straight out from his shoulder, clear of his chest. A chop from over the player's head breaks the upper arm: it is left
with a dent and blood on it and hangs dead from the hand, swinging. The limp arm is hauled out a little past straight,
flopping as it comes, and turned over; a second overhead chop on the back of the elbow breaks it the wrong way, leaving a
jagged bone end out through the flesh on the end of the forearm. The forearm is brought round level with his face, bone end
first, drawn back 25 cm (the load) and rammed in: through the middle of his face and out of the back of his skull. That is
the kill: his head goes back with it and he falls in one movement, the forearm still going through as he goes; the hand
lets go mid-fall. His arm is still on at the shoulder. One file and its test (`scenes/boneSpear.test.ts`, 21). Damage source
`execute_boneSpear`. Single player, tap F, no slow motion or hit-stop.

**Second pass (owner, 2026-12-05):** the grab became a pull that turns him (his arm had been drawn across his own chest and
clipped through it); the upper arm is never drawn over 1.15 of its length; the spear comes in along his own face from the
player's left, so his head is side-on to three-quarter at the ram; his hand stays 0.34 m and more from the eye.

**Third pass (owner, 2026-12-06), edits to the same scene:** both chops start over the player's head, out of the top of the
screen ("nobody chops from eye level"), with a held beat and a dip of the view on the blow; the first chop visibly shatters
the arm (a crater and a graze where it lands, the flesh shaking, the arm dropping at once and hanging in a V); the hanging
arm swings and flops while it is hauled; the forearm is drawn back before the ram; and the hold after the ram is gone (he
had been held up on his own arm for 0.2 s "so you can see the damage"): the ram is the kill again and he falls with it.

**Who.** A man on his feet or his knees (so cowering and panicked men too) whose head is on and whose left arm (the one at the
player's right hand: `PickFacts.armR`) is whole. No weapon set: it is in the ordinary pool with the pistol, knife, grenade and
head rip, weight 1, and never plays with the katana out while a katana scene can.

**Length 2.35 s** (`ExecScene.long`: a bare-hand scene of several blows may run to `MAX_LENGTH_LONG` 2.4 s, the owner's limit
for this one; the others keep 1.6, the katana's 2.1). Field of view 80. Framing: standing 0.62 m, aimed at his chin;
kneeling 0.55 m, aimed at his head, the eye 0.24 m lower.

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.05 | | | his line |
| 0.22 | the left hand shuts on his left wrist, up beside his head | hands up, head back | `gear_rustle` |
| 0.22 to 0.42 | **the pull**: his wrist out toward the player, then down and across to the left; the player gives 0.20 m of ground | drawn 0.18 m in and turned 72 degrees (nine tenths of the turn by 0.31), leaning after his arm, his head back over his shoulder | `gear_rustle`; the look goes left and down onto the arm |
| 0.28 to 0.52 | the right hand goes up past his head and over the player's own, out of the top of the screen | arm held straight out from his shoulder (0.985 of its length) | the look lifts a little after it |
| 0.52 to 0.58 | held there | | |
| 0.65 | **the first chop**: the whole arm down, 0.55 m in 0.07 s, onto the middle of his upper arm | the upper arm shatters: a dent and blood where it landed, the flesh shaking; the arm drops at once | `knife_swing` (low) before; `exec_chop_break`, `bone_crack`, `hit_punch`; shake 0.42, kick, FOV punch; the look dips 0.13 rad and the eye 4.5 cm; `vox_scream` |
| 0.65 to 0.86 | the hand that holds it drops with it | the arm hangs dead from the hand in a V, the elbow 18 cm under where it was held, and swings | `flesh_slosh`; the look stays down on it |
| 0.86 to 1.04 | hauled out to 1.06 of its length and turned over, the back of the elbow up; the right hand goes up again, higher | it flops as it comes (slack until the end of the haul) | `flesh_slosh` |
| 1.10 to 1.16 | held over the head | | |
| 1.24 | **the second chop**, onto the back of his elbow; the left hand levers the wrist up and lets it in | the elbow breaks the wrong way (46 degrees and more past straight, eased in over 0.07 s) and the bone end comes out of it | `knife_swing` before; `exec_elbow_snap`, `bone_crack`, `hit_punch`, `flesh_slosh`; shake 0.55, kick, FOV punch; the look dips 0.11 rad and the eye 5.5 cm; `vox_scream` (lower) |
| 1.36 to 1.56 | the right hand leaves the picture; the left brings the forearm round level, at the left of the screen | dragged further round (112 degrees), his head turned back 60: his face three-quarters to the player | `gear_rustle`, `vox_pain`; the look goes further left |
| 1.56 | the bone end 5 cm from his face, on the line straight out of it | | |
| 1.60 to 1.71 | **the load**: the forearm drawn back 25 cm, most of it at once; the player rocks back 0.08 m | | `gear_rustle`, then `knife_swing` (lowest) |
| 1.79 | **the ram and the kill**: a lunge of 0.20 m and the arm driven across; the point reaches his face | the tunnel through his head; his helmet flies; blunt, to the head (his head stays on): 34 N s on his head along the tunnel and a throw of 2.8 m/s after it | `exec_skull_through`, `exec_skull_puncture`, `blood_spray_short`, `exec_bleed_gush`; shake 0.65, kick, FOV punch |
| 1.79 to 1.85 | the hand goes with him | falling: the forearm goes on through to its depth (elbow 20 cm in, 11 cm of bone out behind his skull) and is his head's from there | |
| 1.89 to 1.96 | the left hand opens and lets go, mid-fall | | the look follows him down and comes level by 2.31 |
| 2.20 | the player's weapon starts back up | | |
| 2.35 | free (0.5 s of grace) | | |

### How it is made

- **His arm is a `LimpArm`** (`src/gore/limpArm.ts`, taken through `gore.breaks.arm`) from the grab on: three points (his
  shoulder as his body has it that frame, the elbow, the wrist) that the upper arm and forearm are laid along after his
  animation has run. The wrist is wherever the player's left palm is, so the grip is exact by construction. Whole, the elbow
  is worked out from the two lengths. Once the upper arm is broken the elbow is a weight on the forearm that sags, jolts and
  swings. Once the elbow is broken it is kept the wrong way, `HYPER` (0.8 rad) and more. The upper arm is never drawn over
  `STRETCH_MOST` (1.15) of its length (`LimpArm.maxStretch`).
- **The shatter is faked with the joints** (the rig has one bone a segment). At the first chop the scene turns the arm's own
  slack up and its damping down (`LimpArm.slackMax` 1.15, `damping` 2.6 a second where the tuning's are 1.1 and 7), knocks
  the elbow down 7 m/s, lets the wrist in to 0.9 of the arm's length and down 7 degrees under level, so the shoulder and
  the elbow fold and the elbow hangs 18 cm under the line it was held on. While it hangs and is hauled the elbow is shoved
  2.4 m/s one way and then the other every 0.07 s (`LimpArm.jolt`), less as it comes straight; the haul is slack until its
  end (`holdReach` goes out as the square of the time). Where the hand landed: a crater 5 cm across and 3 deep, a graze
  8.5 cm round it, a swell of the flesh that rings for half a second (`char.wound`, `char.cavitate`) and a spit of blood.
- **The pull is his whole body's.** The victim keys turn his root (`yaw` -1.25 rad, most of it in the first 0.09 s so the
  arm is never drawn across his front) and draw it in (`pull` 0.18 m); the player's `steps` give 0.20 m of ground, so his
  shoulder, now toward the player, stays out of the lens. The hook (`turnHead`) turns his head back over his shoulder (0.75
  rad, then 1.05 for the spear).
- **A kneeling prisoner's own animation twists his belly, chest and head round to look at his captor**, which undid the turn
  (his chest stood 29 degrees off square where a standing man's stood 67). The hook takes that twist out of his spine, chest,
  neck and head each frame from the grab on (`untwist`), so his chest points where his body is turned.
- **The left hand is keyed on the screen and finished by the frame hook.** While it holds the arm out the hook sets how far
  the wrist is from his shoulder (`holdReach`: 0.985 of the arm's length for the first chop, 0.9 while it hangs, the forearm
  plus 1.06 upper arms for the second, 0.8 of the length once the elbow is broken), and keeps the arm out of his front
  whatever the framing: never under 4 degrees above level from his shoulder (7 under while it hangs: `holdDip`), never less
  than 20 degrees to his own left of straight ahead (23 while it hangs: `holdOut`). For the spear the hook puts the wrist on
  the line straight out of his face (`spearLine`: his head's own front-to-back line, 0 degrees off).
- **The chops are keyed on the screen and landed by the hook.** Each starts with the palm 0.47 and 0.52 m above the eye,
  0.27 and 0.35 m over the top edge of the screen at its depth, fingers up, held 0.06 s; it comes down in 0.07 s, `ease:
  'in'`, over 7 m/s. The hook puts the little-finger edge of the hand on the skin of his arm as it is that frame (the
  middle of the upper arm, then the elbow) and rides it down as it gives. The camera's pitch and the eye dip on the frame
  after each lands.
- **The load** (`standoff(t)`): the bone end is held 5 cm from his face, drawn back to 30 cm between 1.60 and 1.71 (three
  quarters of it in the first half), then comes in faster all the way and is at his face at the ram, never before. The
  player's `steps` rock back 0.08 m with it and lunge 0.20 m with the ram.
- **The ram is the kill** (`kill: null`, dealt by the `ram` cue, which bores his head before the frame is drawn). The arm is
  first settled into a pose of whole lengths in his bones' own turns (`LimpArm.settle`), so his ragdoll starts from a sane
  arm. Nothing holds him up: the blow is along the tunnel in his own axes, hard on his head, and the throw follows it. The
  hook goes on driving the forearm to its depth in his falling head (`through(t)`, 0.06 s), then `breaks.thread` keeps it
  there, and the left hand stays on his wrist for 0.1 s of the fall and opens.
- **The upper arm goes to the elbow inside his head**, not round to the mouth of the hole (`breaks.thread(..., false)`): the
  broken end of his upper arm shows its bone where the skin is torn, and at the mouth that bone stood up in front of his
  face like a horn.
- **His posture keys never set `drop`**: a key's numbers replace his body's own, and a kneeling man's own `drop` is what
  has him on his knees.

### No clipping, measured

`boneSpearMetrics.clearCm`: every frame from the grab to the ram, the lines of his upper arm (past the first 0.4 of it, where
it joins his body) and his forearm against the surfaces of the hit capsules of his hips, belly and chest, less the arm's own
half thickness (4.5 cm). Above 0, his arm, as a tube 9 cm across, was never inside his trunk. `clearPullCm` is the pull alone,
`clearHeldCm` from the hold to the ram. `armClearance` and `segmentGap` are exported and tested (an arm across the chest
reads under -3 cm, one straight out in front over 0).

### Measured (Trooper, `tools/scripts/bone-spear-look.mjs` at 1440 by 900, the third pass)

| | stand | kneel |
|---|---|---|
| length, kill, kills | 2.35, 1.79, 1 | 2.35, 1.79, 1 |
| his chest off square to the player at the first chop | 72 deg | 73 deg |
| his arm at the first chop / the second (wrist to shoulder over its whole length) | 0.98 / 1.04 | 0.96 / 1.05 |
| after the first chop: the elbow under the line it was held on; the most it moved in a frame while it swung | 18 cm; 4.0 cm | 18 cm; 3.6 cm |
| arm to trunk, nearest: held out for a chop / the pull / hanging and on to the ram | +4.1 / +2.1 / +1.3 cm | +5.9 / +3.7 / +2.9 cm |
| the upper arm at its longest, as drawn | 1.15 of its own length | 1.15 |
| the longest it was asked to be (the load, 1.71 s) | 1.63 | 1.53 |
| nearest part of him to the eye (`camNearest`) | 0.35 m | 0.34 m |
| the bone end's line off the line of sight after the ram (90: side on) | 86 deg | 82 deg |
| left palm off his wrist; edge of the right hand off his arm at a chop | 0.0 / 0.0 cm | 0.0 / 0.0 cm |
| the elbow past straight 0.1 s after the second chop | 80 deg | 79 deg |
| worst wrist bend, left / right | 27 / 21 deg | 28 / 20 deg |
| sleeve end on screen, player damage, steps error | never, 0, 0 | never, 0, 0 |

Arm check (`node tools/arm-check.mjs boneSpear`): nothing over the limits, standing and kneeling.

### Files, and how to look at it

`scenes/boneSpear.ts` and its test; `src/gore/breaks.ts`, `src/gore/limpArm.ts` and their tests (`docs/notes/gore.md`, "Breaks
dealt by hand"); `scene.ts` (`'boneSpear'` last in `EXEC_IDS`, `ExecScene.long`, `MAX_LENGTH_LONG`), `registry.ts`; three
sound packs in `audio/catalog.ts` (`exec_chop_break`, `exec_elbow_snap`, `exec_skull_through`: `docs/notes/audio.md`).
`executions/index.ts` is not touched: the scene reaches the gore pieces through `api.ctx.gore.breaks`.

- `tools/scripts/bone-spear-look.mjs`: plays it, returns the numbers, and takes close stills of his head and elbow
  (`LOOK_AT` stops part way; `LOOK_SHOTS` picks the stills).
- `tools/scripts/exec-seat-sheet.mjs`: `exec-sheet.mjs` with the side camera put where you want it (`EXEC_SEAT`). From the
  player's left (`-1.7,1.5,4.75,0,1.3,4.35`) his chest is toward the camera while he is held; from above
  (`0.05,3.5,4.75,0,1.2,4.45`) the arm is seen straight out from his shoulder.
- `tools/scripts/exec-clip.mjs`: the trigger for `tools/clip.mjs` on the executions test page (music off, then the scene).
- `tools/audio/bone-spear-sfx.py`: the prompts, the candidates kept and the encode of the three sounds.

### Still wrong

- **In the load the upper arm is asked for 1.5 to 1.6 of its length** (the elbow is drawn 43 cm out from his face while his
  shoulder stays). It is drawn at 1.15 and the skin at the elbow takes up the 13 cm between for 0.19 s.
- **The first chop's dent is an open crater** (bone shows in it): the wound system has no closed dent for flesh.
- **The margin against his trunk is thin while the arm hangs, standing: 1.3 cm.** The measure uses the hit capsules, which
  are a little fatter than his drawn chest. The scene test's own body has no animator and does not lean after its arm: it is
  held to 0 while the arm is held for a chop and allowed 2.5 cm while it hangs.
- **`handoffJump` 35 cm and `speedAfter` 16 to 18 m/s** are his left hand (from the settled arm to its place in the hole in
  one frame at the ram) and his head, which takes the blow.
- **On a window nearly square (900 by 700) a sleeve's cut end showed for a moment on the kneeling run**; not at 1440 by 900.
- **The break in the upper arm is the joints folding, not a kink in it**: the rig has one bone a segment.
- **His feet slide** through the pull and the turn (0.18 m and 72 degrees in 0.2 s): there is no step in his legs.
- **Which way he falls is his ragdoll's**; the forearm is laid in the hole whatever lies in the way (into the floor under a
  body that ends face down).
- **Only his left arm**: a man with that arm gone and the right whole is not offered the scene (no mirrored version).
- **With no 0.28 m of room behind the player the scene is not placed** and another plays.
- Not measured on a Warden, a Sniper, a step or against a wall; frame times not measured.

## The face dent and knee (`scenes/faceDent.ts`, 2026-12-07)

Bare hands, for a standing or kneeling man with his head whole (any weapon but the katana; the bone spear's weight).
The left hand takes his collar and pulls him in (hauling a kneeling man smoothly onto his feet over 220 ms); a right
cross caves his face in (prebuilt dented head, one eye hanging on its stalk and one out); the brainstem jolt locks his
whole body into the fencing response and he reels backward on two stiff steps while the player watches him go; the
player lunges in and catches him leaning back in the Muay Thai plum (forearms in an A down his neck, palms stacked
behind his crown, elbows in); after an 80 ms loaded load-step, two overlapping moves collide head-on (`-><-`): an
accelerating violent drag-down starting at 0.96 s while the player rips back 0.55 m, and a straight spear knee starting
at 1.07 s (45.8 % into the drag) that rises into view between the open forearms for 3 frames and meets his plunging face
at 1.20 s in the lower quarter of the screen, bursting his head into the knee stump; the hands drop straight down off
screen (no ta-da), the camera rises only to level as the stump passes dead center on the pop-up, he hands off mid-rise
at 1.30 s to an uneven ragdoll that rolls onto his back with feet toward the player, and he seizes in the `fencing`
posture on the floor before the weapon draws at 2.12 s. 2.40 s, `smooth`, no slow motion. Rebuilt in round 4 from
`docs/proposals/face-dent-neon-guide.md` (Revision 2).

### Times

| s | |
|---|---|
| 0.15 | left hand shut on his collar; kneeling haul starts (`rate: 8`, on his feet smoothly by 0.35) |
| 0.32 to 0.36 | top of the wind-up (moving hold); eye rises back to standing height (`rise: 1`) |
| 0.41 | **left hand lets go of his collar** as the punch drives in |
| 0.44 | **punch lands**: dented face, plates/helmet off, kick; brainstem jolt locks body (`ARMS_FENCE`, hips up 8.8 cm, chest snaps back 32.8 deg) |
| 0.44 to 0.60 | player holds position (steps < 3 cm) so the jolt and start of the reel read clearly |
| 0.50 | `reel` cue (`stumble(0.45, HB.head)`): he stumbles back 0.29 m on two stiff catch steps, leaning back 28.6 deg |
| 0.60 to 0.88 | player lunges in; left palm catches back of his skull at 0.82, right palm stacks over left at 0.88 (`free: 1`, camera at 16.3 deg down) |
| 0.88 to 0.96 | **the A, loaded** (80 ms): held leaning back (`12.7 deg` at 0.944), player sinks onto the back leg (`drop: 0.01 -> 0.05`) |
| 0.96 | **drag-down starts**: accelerating `trunkPitch` (`u^1.5`, −0.30 -> +1.00 rad), player rips back 0.55 m (peak 4.4 m/s) while root moves only 3 cm to 1.06 s then stops |
| 1.07 | **knee starts** (45.8 % through drag): `K0` rides with player body, aimed at foot-anchored `C` blending onto live face over 1.168–1.20 s; elbows open to 0.35 m |
| 1.09 to 1.18 | camera tilts down to 30.0 deg below level and eye rises 8 cm onto ball of standing foot; knee rises on screen for 3 frames (1.152, 1.168, 1.184) |
| 1.20 | **knee lands (`killAt`)**: head plunging down (`3.16 m/s`) and knee rising (`4.08 m/s`), closing `8.09 m/s`, impact at `(48.8, 70.2)`; head bursts (`[0, 0.55, -0.83]` up and away) |
| 1.20 to 1.32 | hands drop straight down off screen by 1.28; knee drives 5 cm up + 6 cm ahead to 1.26 and holds **in the world** to 1.32 (max height `1.21 m`); body pops up off floor with uneven arms (`ARMS_LEFT_BEHIND`) |
| 1.30 | **ragdoll hand-off (`ragdollAt`)**: `KILL_SPEC` (`headBurst: true`) + `gore.handOver(char, motion)` mid-rise (`1.31 m/s` up, wrists `0.24 m` apart) |
| 1.35 | stump passes center of screen `(52.2, 49.5)` with look 1.9 deg below level |
| 1.75 | lands on his back, feet to player; `watchFall` starts `SEIZE` (`pose: 'fencing'`) |
| 2.12 / 2.40 | weapon starts up / player free (0.5 s grace), camera 27.7 deg down on him |

### What it added to the engine (all opt-in)

- **`PostureShape.ax, ay, az`** (`src/characters/animation/postures.ts`, `postures.test.ts`): asymmetric hand offsets in arm lengths (chest axes), added to the right hand and subtracted from the left. Zero in every built-in row; drives `ARMS_FENCE` (fencing response) and `ARMS_LEFT_BEHIND` (uneven hand-off).
- Kept from rounds 2–3: `CamKey.rise`, `ExecScene.follow`, `ExecHandTarget.relief` / `.forearm`, `gore.handOver`, `gore.seizeBody`, `poseExecKnee(..., straight)`, `KillSpec.headBurst`. `CamKey.level` remains unused by `faceDent`.

### How it is made

- **Trunk overlay (`trunkPitch`, `neckPitch`, `headPitch`, `poseVictimOverlay`)**: `YANK_RAD` 0.08, `SNAP_RAD` 0.34, `TIP_RAD` 0.12, held −0.30 to `DRAG_GO` (0.96), `KNEE_RAD` 1.00 on `u^1.5` (`HAUL_POWER`), `WHIP_RAD` 0 by `RAGDOLL_AT` (1.30); neck/head pitch stay slightly open (`0.12` / `0.15` at 1.20) so the chin never tucks under the hands. Fine shake `rigid` runs full 0.44–0.88 and eases to half by 0.96.
- **Clinch hands (`clinchHand`, `clinchPalmWorld`, `clinchHandsHook`)**: placed on his skull every frame (left 1.2 cm off skull, right 1.5 cm further out, 1.2 cm each side); elbow separation eases from `0.24 m` (0.88–1.04) to `0.35 m` (1.14–1.20) so the head and knee show clearly between the forearms. At `1.20` palms and hand orientations (`qL`, `qR`) are snapshotted and carried straight into the downward release (zero jump/turn on contact) via quaternion slerp, dropping off the bottom edge by `1.28`.
- **Knee path (`poseExecKnee`, world-anchored)**: `K0` rides with the player's eye (`+0.20 m` flat forward, `+0.09 m` right, `−0.90 m` down); target `C` is fixed once on the first knee frame from his feet (`[0.019, 1.194, 0.42] * height / 1.85` in body axes) and blends onto `victimFaceWorld` over `1.168–1.20` (`u^1.15`). Contact error is 0 cm by construction. After 1.20 the knee drives `+0.05 m` up / `+0.06 m` forward (view axes at contact) to 1.26, holds fixed **in the world** to 1.32, and retracts to 1.54.
- **Pop-up & hand-off (`POP`)**: `{ up: 2.9, back: 0.9, spin: 0.6, ease: 0.8 }` over `1.20–1.30` (100 ms only, then `gore.handOver`). Burst throw direction `[0, 0.55, -0.83]` sends skull/brain up and away over his back.

### Measured (Revision 2, `faceDent.test.ts` on real Rapier physics, standing / kneeling Trooper)

| Check | Standing | Kneeling |
|---|---|---|
| J1 hip rise / J2 back snap / J4 `victimStill` | 0.088 m / 32.8 deg / 0.017 s | 0.089 m / 25.4 deg / 0.050 s |
| J3 wrists apart / height-diff frames / R above elbow | 0.973 m / 7 of 16* / 0.200 m | 0.980 m / 11 of 16* / 0.178 m |
| J5 min palm-head (500–700) / player step (440–600) | 0.320 m / 0.025 m | 0.299 m* / 0.025 m |
| R1 root back / ankle lifts / foot travels | 0.288 m / 0.142 & 0.142 m / 0.44 & 0.32 m | 0.288 m / 0.142 & 0.142 m / 0.45 & 0.32 m |
| R2 eye-to-head / R3 chest back @ 800 / R4 @ 656 | 1.048 m / 28.6 deg / head 43.7, chest 67.9 | 1.048 m / 26.7 deg / head 45.5, chest 69.8 |
| N1 kneeling haul: rise @ 190 / @ 350 / collar err | — | 0.071 m / 0.306 m / 0.00 cm |
| C1 skull / stack / neck side / reach / sleeve | 2.78 / 1.49 / 4.51 cm / 0.610 m / 0 | 2.78 / 1.49 / 4.08 cm / 0.623 m / 0 |
| C2 @ 944: palms / head / chest back | (43.2,33.9) (44.9,34.5) / 40.8 / 12.7 deg | (44.3,31.6) (46.1,32.4) / 38.9 / 8.9 deg |
| C3 elbows (early / 1152 / 1184) / C4 head below palms | 0.24–0.28 / 0.341 / 0.345 m / 9.5 pts | 0.24–0.29 / 0.354 / 0.345 m / 8.4 pts |
| H1 upright time (<= 0.11 s) / always forward | 0.067 s / yes | 0.050 s / yes |
| D1 overlap / first knee frame | 45.8 % / 1083 ms | 45.8 % / 1083 ms |
| D2 head down, toward / knee up, fwd / closing | 3.16, 2.11 / 4.08, 1.76 / 8.09 m/s | 4.57, 2.15 / 3.46, 1.41 / 8.95 m/s |
| D3 head falls & gap shrinks every frame | yes (0.71..0.08 m) | yes (0.72..0.06 m) |
| D4 pre-contact knee frames on screen | 3: (51.2,98.8), (50.1,87.1), (49.4,77.7) | 3: (51.2,98.6), (50.1,87.1), (49.2,79.0) |
| D5 head down @ 960 / pre-knee / kill / max up | 43.3 / 59.4 / 64.3 / 0.61 | 39.3* / 61.9 / 67.7 / 0.52 |
| D6 chest turn first / last 64 ms | 15.2 / 25.6 deg | 10.1 / 28.3 deg |
| D7 head drop / chest turn / player back (peak) | 0.344 m / 77.2 deg / 0.549 m (4.4 m/s) | 0.379 m / 77.8 deg / 0.549 m (4.4 m/s) |
| K1 look hold (spread) / @ 1184 / max before 1700 | 16.3 deg (0.03) / 30.0 deg / 30.0 deg | 16.8 deg (0.01) / 30.5 deg / 30.5 deg |
| K2 contact / head @ kill / K3 contact err | (48.8,70.2) / 64.3 / 0.00 cm | (48.4,73.4) / 67.7 / 0.00 cm |
| K4 knee contact / max height / max up-speed drop | 1.195 m / 1.209 m / 0.21 m/s | 1.170 m / 1.182 m / 0.75 m/s* |
| K5 knee after (1200–1328, world-held) | across 48.8..48.9, down 66.9..106.7* | across 48.3..48.6, down 69.9..112.4* |
| K6 eye drop 880–960 / rise 1088–1200 / move 1152–1200 | 0.039* / 0.079 / 0.020 m | 0.039* / 0.079 / 0.020 m |
| P1 palm move, turn / highest after 1250 / >95 after 1280 | 2.95 cm, 0 deg / 84.8 % / 0 | 2.94 cm, 0 deg / 84.9 % / 0 |
| P2 stump @ peak / look down / P3 slow max, max pitch | (52.2,49.5), 1.9 deg / 0.033 s, +0.27 deg* | (52.1,48.3), 2.5 deg / 0.033 s, −0.24 deg |
| P4 hand-off wrists / hips up / feet off floor / P5 bursts | 0.243 m / 1.31 m/s / 0.26 m / 0 | 0.231 m / 1.31 m/s / 0.26 m / 0 |
| F1 `handedOver`, max jump / F2 chestUp, stump, thrown | true, 0.44 m/s / 0.96,0.98, 0.64 m, 0.60 m | true, 0.44 m/s / 0.96,0.98, 0.64 m, 0.64 m |
| S1 seizeAt / wrist, knee @ 2000 / minChestUp | 1750 ms / 0.36, 0.36 m / 0.86 | 1750 ms / 0.34, 0.36 m / 0.89 |
| S2 chest @ 2000 / look down / E camNearest, wrists | (51.9,71.9), 27.7 deg / 0.434 m, 64.6/72.1 | (51.4,71.0), 27.8 deg / 0.418 m, 62.4/73.7 |

`*` Items under the exact Revision 2 guide keys that sit outside the guide's check limits (reported without altering the plan): `J3` wrist-height-diff frame count (7/16 stand, 11/16 kneel vs 12; `protect()` flail noise on top of `stumble`); `K5` world-held knee slides below 84 % down as the camera rises from −30 deg to −8 deg; `K6` 880–960 eye drop reads 0.039 m on linear 60 Hz interpolation of the `inOut` ease between `drop: 0.01` and `0.05`; `W` left foot steps (`0.13 m` ankle lift) during early drag while `stumble` reel finishes; `CAM` `w2` (`35 deg/s` from keyed `yaw: 0 -> -0.035` over 0.88–0.96) and `w4` (`221` vs `220 deg/s`); stand `P3` (`+0.27 deg` at 1.383); kneel `punchLineDevDeg` (`12.9 deg` with `GRAB` rate 8), `J5` (`0.299 m`), `D5.at960` (`39.3`), and `K4.maxUpDrop` (`0.75 m/s`).

### Files, and how to look at it

- `/?sandbox=executions&exec=faceDent&state=stand&cam=fp` (or `state=kneel`, `cam=side`, `&wall=1`, `state=cower`, `state=panic`, `type=warden`); `window.__faceDentMetrics` has the per-run metrics.
- Tests: `scenes/faceDent.test.ts` (`FD_TRACE=<folder>` writes per-frame traces and `checks-<mode>.json`), `characters/animation/postures.test.ts`, `gore/stumps/faceDent.test.ts`, `kneeStump.test.ts`, `weapons/viewmodels/execForearm.test.ts`.
- Known non-scene quirk: on a surrendered man (`state=kneel`), the GENEVA perk flash fires at the 1.30 s kill across the pop-up.


## Katana

With the katana (`sword`) in hand, tap F plays a katana kill: the stab and twist on a man lying where he fell, one of ten full
scenes on a man on his feet or knees, each ending in a blood shake. Plan: `docs/proposals/katana-executions.md`. Single player
only; no slow motion, no hit-stop, no time scaling; tap F only. This section is piece E1 (the core); each scene builder adds its
own part at the end of it.

**The switch.** `KATANA_EXECUTIONS` in `executions/registry.ts` is **on** (2026-12-06, the scenes finished; it was off while
they were built, when the owner shipped the knife takedowns first). The game picks from `scenesInPlay()`; off, that leaves out
every katana scene (`isKatanaScene`: a `katana*` id or `weapons: ['sword']`, the stab and the rising split included), so with
the katana in hand F plays exactly what an SMG gets: the ordinary scenes, the head stomp as the downed finisher, and the rear
knife takedowns from behind with any weapon. On, the katana plays its own set and the stab finishes the downed. `SCENES` lists
every scene file either way (the contract tests run over all of them), and the executions sandbox sets `x.scenes = SCENES`.
Tests: `executions/katanaSwitch.test.ts` (both states through the real pick); `scenes/katanaRise.test.ts` sets
`x.scenes = SCENES` for itself.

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
scenes the last one played weighs 0 while another can be drawn, the one before it 0.3; a lone eligible scene can repeat.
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
edge, grip)` (view space, E2's `poseKatana`), `poseOn` (world), `clip`, `trail(on, life?)` (0.18 s steel, 0.24 s energy unless the scene gives its own `life`), `blood` (never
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
| `victimStill` | seconds of the longest stretch any bone of his trunk (head, chest, hips) stood still (under 0.12 m/s: 2 mm in a 1/60 s frame) while he was alive; over 0.15 s reads as a frozen man |
| `handsPlanted` | while his palms are planted (posture `fours`, the animator's `plantAt`), alive: worst cm from either palm to the floor under it (a ray down), and worst cm a palm slid from where it landed; null if they never were |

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

**Precut on every katana cut that parts him** (2026-12-06). The rising split and the spin cut prepare their cut ahead like the
thousand cuts and the gut and rip (`api.precut` on the kill's own plane), and the man goes still for it, since gore throws a
precut away if anything of him moves 2 cm before the kill:

- **Rising split:** `PRECUT_AT` 0.44, at the top of the wind-up while the blade is still (8 frames before the kill). He freezes
  with fear as the blade goes back (`FREEZE` 0.34: tremble 2.2 to `FROZEN_TREMBLE` 0.3, rate 24), so he moves 0.5 to 0.75 cm
  from the precut to the kill (Trooper, Brute, Warden, standing and kneeling; `precutDrift`).
- **Spin cut:** `PRECUT_AT` 0.55, with the look turned about 180 degrees off him; he freezes at 0.46 (the look leaves him at
  about 0.455) and is back on the screen at about 0.645 shivering, not trembling. It used to call `precut` at `COIL_END`
  (0.32) and never take it: he trembled 2.9 to 4.1 cm off that pose by the kill (5.2 cm measured in the browser). Now 0.8 to
  1.4 cm.
- **Kill frame** (gore's slice call on the kill frame, real clock, the RTX 4090 machine, one run each): rise 43.8 ms fresh,
  now 5.9 to 6.2 ms from the precut (kneel 6.1); spin 19 ms fresh, now 2.6 to 3.9. The whole kill frame (render, blood, the
  new pieces drawn) 66 ms then 32 ms for the rise, 41 then 23 ms for the spin. The halves still hold, then part, with their
  insides (`Half.interior`) and the spill planned.
- The 55 to 85 ms frame about 0.2 s into both scenes (the first frame with the hands up) was not the katana: it was the
  view-occluder pass (`Renderer.drawViewOccluderDepth`) drawing the victim for the first time, through a camera on
  `OCCLUDER_LAYER` alone and so with no lights: three new programs for his materials plus the depth-fix pass, linked on the
  spot. `Renderer.warmViewOccluder(root)` now compiles those in the background (`compileAsync`) once per man, called when
  the system focuses him and as a scene starts: that frame is now 35 to 43 ms (real clock, RTX 4090, three runs each). The
  rest is the programs' first use (three's `onFirstUse` calls `getProgramInfoLog`, a sync with the GPU process, 6 + 11 ms):
  with `renderer.debug.checkShaderErrors = false` as well the frame is gone (worst frame then the kill), but that flag is
  game-wide and turns off shader error logging, so it is left for the owner to decide.

**Which scenes are smooth** (2026-12-06; `smooth.test.ts` checks it): every katana scene but the disarm (being rebuilt):
the quiet draw, the stab, the beheading, the gut and rip, the thousand cuts, the rising split and the spin cut. What each
needed beyond the flag:

- **Stab:** the look's drive down onto the stab stops dead at KILL (`hold: 'dead'`).
- **Gut and rip, rising split:** the thrust's and the rising cut's blade is drawn in the look, so the look keeps the speed
  curve the blade's lead was tuned on: a key at half time a quarter of the way (as the old `in` ease) and a dead stop. Plain
  smooth had the thrust's point lead at 13.5 to 19 degrees (7.4 before, limit 15) and the rise's edge lead at 9.8 (7.0);
  with the keys 7.4 and 8.1 (stand 8.8). The rip lands with a dead stop too.
- **Spin cut:** the blade is placed in the world from the look's yaw, which the scene carried as its own copy of the old
  eases (`camYawOffset`); it is now the camera's own smooth curve (`CAMERA`), with a key at KILL at the old yaw
  (`YAW_KILL`, 6.14 rad) so the blade still goes through his middle there. Without it the two were up to 0.13 rad apart.
- **Beheading, thousand cuts:** the flag only (the thousand cuts' keys are all still beats: nothing changes).

### The test page

`/?sandbox=executions` takes `exec=` with the eight ids, and: `weapon=<id>` (the weapon in hand: `sword` puts the katana there),
`energy=1` (fits `swordEnergy`), `armed=1` (a standing or panicked man keeps his gun; with the katana and no `armed=1` he drops it
when put in his state). With a blade scene the side camera stands 3.4 m out, not 2.4. `state=floor` and `state=downed` work with
`katanaStab` and `katanaReversal`.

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
   (with its `steps`; and, for a scene that puts him on his hands with `fours`, his own posture keys through the real
   animator instead of the rest-pose stand-in: `armCheck`'s `posed`)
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

### `katanaSpin` (the spin cut)

Two-handed full-body spin into a level horizontal waist cut with a 75 ms delayed split, followed by the shared right-hand blood shake (`katanaShake.ts`).
Lives in `src/enemies/outpost/executions/scenes/katanaSpin.ts` with tests in `src/enemies/outpost/executions/scenes/katanaSpin.test.ts`.

- **Length / kill / stance:** `length = 1.65 s` (blood shake starts at `1.00 s`, weapon re-draw at `1.50 s`, imported directly from `./katanaShake`), `killAt = 0.70 s`, `blade: true`, `weapons: ['sword']`, `bodies: ['stand', 'kneel']`, `framing: stand { dist: 1.05, aim: 'belly', drop: 0 } / kneel { dist: 1.00, aim: 'belly', drop: 0.40 }`.
- The shoulders sink 7.4 cm into the counterturn by 0.36 s. The elbow keeps coiling as the torso reverses.
  The scene calls `precut` at 0.55 s, while the victim is out of sight.
- **Spin & extension (`0.36..0.62 s`):** Camera accelerates left from `-0.30` to `+5.00 rad` (`0.36 -> 0.48 -> 0.62`), sweeping him off the right edge by `~0.45 s`. Once he is off screen (`0.44..0.60 s`, inside `turns`), the blade extends sideways out to the right and levels onto `y = state.sliceY` (`TRAIL_ALPHA = -0.82 rad`, ribbon on) like a spinning top, while the left hand stays low at the right hip and joins `gripL` under the bottom of the screen (`0.60..0.67 s`) with locked plain grips (`TURN = { R: false, L: false }`, `HOLD = { R: false, L: false }`).
- The waist cut lands at 0.70 s. The release sound follows the 75 ms catch. The torso overruns by 0.072 rad
  and the blade settles in the hands before the flick at 1.00 s.
- **Blood shake (`1.00..1.65 s`):** Shared `./katanaShake` (`shakeFrame`, `shakeCues`, `shakeCue`, `shakeTurn`, `shakeLeft`, `shakeRightOut`, `shakeHide`, `shakeLength`, `shakeDrawAt`) with `HOLD = { R: false, L: false }`.

#### Measured (Back-right coil pass, `arm-check` + fixed views `metrics()`, shared host)

- **`node tools/arm-check.mjs katanaSpin`:** `Nothing over the limits.` (worst wrists R `31°` at `1.03 s`, L `31°` at `0.67 s`; roll `0.4°`; `edgeLead` `10.0°`).
- **`node tools/arm-check.mjs katanaSpin kneel`:** `Nothing over the limits.` (worst wrists R `33°` at `0.74 s`, L `32°` at `0.67 s`; roll `0.8°`; `edgeLead` `8.2°`).

| Metric | `stand` (Trooper) | `kneel` (Trooper) |
|---|---|---|
| `wristL` / `wristR` | `40.95°` / `34.97°` | `44.73°` / `38.22°` |
| `bladeRoll` / `edgeLead` | `3.01°` / `8.09°` | `4.93°` / `5.64°` |
| `planeErr` (`deg` / `cm`) | `0.016°` / `0.00 cm` | `0.009°` / `0.00 cm` |
| `stop` (`secs` / `still`) | `0.012 s` / `0.128 s` | `0.012 s` / `0.112 s` |
| `flick` (`snap` / `len` / `fromFeet`) | `0.064 s` / `1.2 m` / `0.95 m` | `0.064 s` / `1.2 m` / `0.90 m` |
| `camNearest` / `fovRatio` / `armEndSeen` | `0.989 m` / `1.000` / `false` | `0.924 m` / `1.000` / `false` |
| `lookAfter` / `stepErr` / `kills` / `dmg` | `8.5e-7°` / `0` / `1` / `0` | `8.5e-7°` / `0` / `1` / `0` |
| `frameMs` / `idleMs` / `worstMs` (with `api.precut`) | `5.087` / `3.783` / `42.9 ms` | `6.869` / `5.717` / `34.2 ms` |

Known engine `NEED:` follow-ups outside `katanaSpin.ts` (handled separately):

- **`gripErrL` (`index.ts`):** `measureKatana` compares raw wrist socket vs. palm (`6.762 cm`).
- **`windup.still` / `cutTip.secs` (`cutMetrics.ts`):** The full-body spin moves the tip in world space during the 0.05 s pre-cut scan window.
- **K14 `exec-still.mjs` with `&cam=side` (`src/sandbox/executions.ts`):** Frozen-clock side stills return `started: false`.
- **Energy blade prop mesh / bloody player sword (`src/weapons/viewmodels/execution.ts` / `katanaKit.ts`):** Execution prop katana renders its steel blade mesh when `energy=1`, and the player's own weapon re-draws bloody in steel mode.

### A death in the tail (`ragdollAt` after `length`)

Since 2026-12-06 (the disarm's kneel) a scene's split ragdoll (`ragdollAt > killAt`) may fall in its `tail`, after the
player is let go: `checkScene` takes `ragdollAt` up to `length + tail` with or without the scene's own kill. The fatal
blow at `killAt` (`Executions.fatal`: his voice cut, the reward, `Enemy.doomed`) is as before; at `length` the player is
free and the run goes on the tail list alive; `stepTail` keeps laying his posture keys (`setPosture`; his root stays where
the scene left it), fires the cues and the frame hook, and deals the kill at `ragdollAt` (`KillSpec`, through the damage
model: score, credit, `execution:kill`). Until then he is still the scene's (`executing`, `scriptedNpc`, `pinned`, the
damage filter; `execState` refuses him), and `doomed`: `EnemyManager.standing` and the waves' `standing()` leave him out, so
a wave clears without waiting on him and the HUD's "left" does not count him (`src/enemies/doomed.test.ts`). An abort, the
player's death, a shop or a full tail list kills him at once, as any tail. A scene hook that runs in the tail must leave
the hands alone (the disarm's `live` guard): they are the player's again, or a newer scene's.

### Disarm and cut (`scenes/katanaDisarm.ts`)

The owner's original design, rebuilt 2026-12-06 (branch `katana/disarm-fable`): the flat of the blade knocks the rifle out of
his hands (his hands stay on), a throat cut opens a gash with one spurt to the screen's left, then the artery squirts with
his heart and he staggers back, drops to his knees and bleeds out there, still kneeling when the player is let go, and falls
limp a second later. The ending until 2026-12-06 (the artery threw him straight back as a ragdoll a tenth of a second after
the cut) is the energy blade's only now. The hands-cut version of the same day
(`katana/disarm2`) and the first bat version (he clutched his throat and sank) are both replaced. One-handed throughout
(`grip: 'one'`, the plain grip `gripR` from the first frame through the shake), standing only, `keepsGun: true`,
`allowed: f => f.armed === true`, `weight: f => (f.state === 'panic' ? 3 : 1)`. Length `2.01 s` (the player's lock, as
before), `killAt: 0.84` (the fatal blow: reward, voice cut), `ragdollAt: RAGDOLL 3.01` (his death, `BLEED 1.0 s` after the
release), `tail: TAIL 1.1`, `drawAt: 1.86`, FOV `78`, framing `{ stand: { dist: 1.35, aim: 'collar', drop: 0 } }`. Tests:
`scenes/katanaDisarm.test.ts` (25) and `scenes/katanaDisarm.fall.test.ts` (4, real physics). Single player only, as every
execution: nothing here is sent or shown in co-op.

**Times.** Shown `0.18` · the rise up and across to the left, top `0.34` (no hold: the blade is already turning back at
`260 deg/s` and the hand going right at `1.7 m/s` there) · the backhand, flat first, edge up; the flat on his rifle (`gun`) at
`BAT = 0.44` (`cuts[0]` `0.42` to `0.51`, `flat`, `noWind`, `noStop`): sparks, a flash, `katana_deflect_block`, the rifle
knocked away (`api.dropGun([1, 0.3, -0.2], 7.5)`), his arms thrown up empty · the coil `0.51` to `0.66`: the follow-through
carried on round to the right while the blade turns a quarter turn to edge first (`turns[0]`), the hand pulling back 8 cm
toward the shoulder · the forehand throat cut, tip only, `0.66` to `0.80` (`cuts[1]` from `0.72`), the point on `throat` at
`THROAT = 0.74`: the gash, one soft spurt left (`HIT_JET 0.35`, `HIT_DROPS 5`, no spray burst), `katana_flesh_hit` +
`katana_stab_rip` + `katana_throat` · stopped dead low on the left at `0.80` · a tenth of a second with his head thrown back ·
`ARTERY = KILL = 0.84`: the first squirt (`api.throatSpray([0, 0.2, 1], { pulse: true })`), the fatal blow, and the stagger
(`anim.stumble` straight back, `STAGGER 0.75`; his root eased back `STEP_BACK 0.42 m` to `KNEES_GIVE 1.30`) · his knees give
at `1.30` and are on the floor at `KNEES 1.50` (the thud) · on his knees, swaying, choking, the squirts weaker each beat
(`0.84`, `1.40`, `2.02`, `2.69`), the blood pouring down his front · blood shake `1.36` to `2.01` (`katanaShake.ts`) · the
player let go at `2.01`, he still kneeling · `RAGDOLL = 3.01`: limp (`FALL_SEIZE`: `headshot`, `skipTonic`, `0.75`), nudged
forward and to his left (`dir [0.35, 0, 1]`, `KILL_FORCE 6`), he falls where his weight takes him and twitches.

**How it is made.**

- **A swing is three curves in a plane through a point on him**: the guard's place (`a` right, `b` ahead) and the blade's
  angle (`th`), each a run of cubics through timed values with the speed given at each (`H`), so nothing stops at a join
  unless its speed there is 0. The values are worked back from the contact: the guard at the contact is the blade's length
  back from his rifle (or his throat) along the blade at its contact angle, and every other value is metres from there
  (`TUNE`). The bat's plane goes through his `gun` point tilted `BAT_TILT` 7 degrees (down away from the player); the
  cut's through his `throat`, rising away from the player.
- **The hand leads and travels.** At each contact the guard is well off to the side the swing is going to (the bat: 0.25 m
  right of his rifle with the blade trailing back to the left at 112 degrees; the cut: 0.18 m left of his throat with the
  blade trailing right at 78 degrees), so the blade crosses the view at 45 to 60 degrees and is never seen hilt-on, and the
  hand is in the lower part of the screen under the target, never across his chest. The guard covers 0.6 m in each swing
  (the old pivot-arc swings turned the blade about a point 18 cm from a hand that moved 0.25 m). The hand peaks a little
  before each hit and the blade's turn at it (`batRate 1100`, `throatRate 1000 deg/s`): the whip.
- **Nothing stops but the stop.** The rise arrives at its top already going back, so the turn is a loop. The coil is not a
  pose: `disarmPose` mixes the bat's own curve, still running down to rest at `REST1 0.63`, into the cut's own curve,
  already under way from `REST0 0.54` (`coilMix`, a quintic ease with no speed at either end; the guard lerped, the blade
  slerped, which is the quarter turn). The blade's point is under 1 m/s only where it turns round (the top of the rise, the
  back of the coil), each for under 0.05 s (test). The one dead stop is after the throat cut; the blade holds dead still
  for `SETTLE_AFTER 0.06 s`, then settles 1.5 cm down with the point dipping 2 degrees over `SETTLE 0.4 s`, under 0.2 m/s
  (`settlePose`), and the shake takes it from there.
- **A taller man.** The cut's plane steepens so the hand is at the same height on the screen at the contact (`cutTilt`,
  `CUT_GUARD_Y -0.15`: 8.6 degrees on a Trooper, 15.6 on a Sniper, 21.1 on a Warden, between `CUT_TILT_MAX 6` and
  `CUT_TILT_MIN 30`), set once as the katana comes up (`DisarmFrame.tilt`). Without it the hand came up to the middle of the
  screen on a Warden. The gash and the energy seam lie in that same plane (`neckPlane(tilt)`).
- **The ribbon** is on for each swing with a life of `TRAIL_LIFE 0.07 s` (`api.katana.trail(on, life)`): the core's own
  0.18 s lay over his chest as a white veil through the cut.
- **Him.** Shaking in his trunk too while he waits (`quake`, `breath`: a man with only trembling hands read as frozen,
  `victimStill` 0.40 s). The bat rocks him the blade's way (`roll -0.1`) and he is upright and square to the player again
  by `0.58` (`roll 0` on every key from there: the owner's note that the hit tilted him and the ragdoll then went off to a
  side). His root stands still from `0.58` to the artery. On the cut his head goes back and his arms start to fall.
- **The stagger and the knees** (owner, 2026-12-06: "active ragdoll" style, a living body keeping its balance, then the
  knees give; not a limp ragdoll). He stays on his animation: his root is eased back `STEP_BACK` from the artery to
  `KNEES_GIVE` and the animator, which reads its speed off the root, takes catch steps under him, faster and leaning hard
  for the `anim.stumble` given on the artery's frame; his arms are out for balance (`HANDS_REEL`). Then the kneel row's own
  numbers (`KNELT`: `drop 0.25`, `kneel 1`) with his hands hanging at his thighs (`HANDS_KNEEL`, nothing in front of his
  chest), his head going down and his breath and shaking fading on keys at `1.62`, `2.2`, `2.7`. Probe on the test page:
  hips `0.88 m` up through the stagger, `0.45 m` on his knees from `1.5`, `1.82 m` from the player's feet.
- **Past the release** (the core's tail, see "A death in the tail" below): the player is free at `2.01` exactly as
  before; he is the scene's until his fall (`executing`, `scriptedNpc`, out of the fight, the damage filter, no
  execution can take him) and `doomed` from the artery, so a wave does not wait on him. The fall (`katanaDisarm.fall.test.ts`,
  real physics, from the kneel): head on the floor within 1.2 s, within 0.9 m of his knees, forward or to a side, twitching,
  on Trooper, Warden and Sniper. In a real Endless Humans match (Kill House): alive, doomed and kneeling at the release and
  0.5 s after it, dead 1.00 s after it (`execute_katanaDisarm`, the usual kill score), face down by 1.5 s.
- **The blood.** Steel only: `throatSpray`'s `pulse` (gore notes, "The cut throat"): on each heartbeat one squirt (two
  on the first two beats), each a stream of drops, and the rope pumped on the same beat, strengths `1, 0.7, 0.45, 0.28`,
  following his neck as he moves; three tier 3 streams pour down his front (the throat and either side under it, fed
  again on each beat), over the vest's front plate as its blood film. The look follows his collar while he lives and sits
  `0.05 rad` under it as he kneels, so his chest stays in the picture. No fan, no mist, no wall sheet.
- **The energy blade** keeps the old ending (`ENERGY_KILL`, killed by the artery cue through `api.killNow`): sparks and
  embers at the camera (`ENERGY_SPRAY_DIR`), the kill's push `30` straight back, the throw `THROW` (`3.0 m/s`, `1.3` up),
  `DEATH_SEIZE`, burnt away where he stands. None of steel's stagger, kneel or bleed-out sounds.
- **The left hand** stays out of the picture (it sat open and still in the corner for the whole scene).
- **Sounds.** Each swing is heard ahead of its hit, not under it: `swingCues` alone puts a swing's loudest moment on the hit
  (where the game's own swings have it), and here the clang and the blade in his neck land there, so the stacks start
  `SWING_LEAD 0.06 s` earlier (`katana_swing_heavy` for the backhand, `katana_swing_light` for the cut). The katana's swing
  stacks are low whooshes, nearly all under 400 Hz, which is where a reactor room's bed (`amb_core`) is loudest, so each
  gets one bright layer of the katana's own over it (`BRIGHT`): `katana_cleave_air` x2 on the backhand, `katana_stab_air`
  x6 and `katana_shing` x2 on the cut. The neck is `katana_flesh_hit` x1.2, `katana_stab_rip` (the bright wet rip) and
  `katana_throat` x1.6, a tenth of a second before the kill's own feedback sounds. The clang starts `CLANG_LEAD 0.04 s`
  and the flesh hit and the rip `NECK_LEAD 0.05 s` before their contacts: those files are loudest 0 to 0.14 s and 0.03 to
  0.19 s in, by take, and started on the contact some takes had the clang trailing its sparks and the neck cut under the kill. His pain yell after the bat is gone (it
  ran over the second swing). The music is ducked `MUSIC_DUCK 0.85` from the first frame to `MUSIC_BACK 0.3 s` after the
  kill (`ctx.audio.duck`). Measured on real-time clips of the test page (`warm=0`, bed and music on, three takes, against
  takes with those sounds muted; RMS over 400 Hz / over 2 kHz): swing 1 `-15.6 / -24.7 dBFS` against `-27 / -29 to -42` muted;
  swing 2 `-12.4 / -14.2` against `-29 / -32` (and `-11.6 / -20.1` in a take where his own last words fall there); the neck
  `-11.6 / -12.0` against `-22.5 / -22.9` (and `-11.2 / -11.3` in a take where gore's own blood sounds are as loud). The
  limiter: under 1 dB until the bat in every take, 0 to 4 dB between the bat and the cut depending on the take, worst 3.5 to
  5.4 dB on the neck and the kill, over 3 dB on 4 to 22 % of the scene's frames.
  The bed alone peaks at 0 dBFS (40 and 60 Hz), which is most of that.
  From the artery, steel only (`BLEED_SOUNDS`, each a `disarm:bleed:<i>` call that is silent once he is dead):
  `blood_spritz` on each heartbeat at `0.7, 0.5, 0.35, 0.22`, `exec_takedown_gasp` as he staggers, `ragdoll_impact_soft`
  x1.4 and `gear_rustle` as his knees land, `exec_takedown_gurgle` at `1.62` and `2.82`, `vox_choke` at `2.3`.

**Measured** (`__exec.metrics()` on the frozen clock, as `tools/scripts/exec-measure.mjs` reads it, `warm=0`; Trooper / Warden / Sniper):

| Row | Value |
|---|---|
| K1 length, kill, kills | `2.01 s`, `0.84 s`, `1` |
| K2 stand error, framing | `0.000 m`, `0.016 deg` |
| K3 wind-up 2: away | `0.68 / 0.47 / 0.68 m` (the coil carries on from the bat's follow-through; no hold) |
| K4 arc 1 / 2: point | `1.36 m` / `1.33 m` |
| K5 lead: bat (flat) / cut (edge) | `9.5 deg` / `4.4 deg` (limit `15`); arm check `10.8` / `9.8` |
| K6 stop (cut): within, then still | `0.000 s`, `0.544 s` |
| K7 roll outside turns / turn inside | `2.6 / 3.4 / 2.8 deg` (limit `5`) / `93 / 83 / 89 deg` |
| K9 wrists L / R, sleeve end | `8.8` / `30.3 deg` (the shared shake; `24` in the scene's own part), never |
| 9.4 tip to throat at `0.74` (`muzzleGap`) | `1.6 / 1.9 / 1.8 cm` (limit `2.0`) |
| `victimStill` | `0.21 / 0.18 / 0.18 s` before the last shake was added (not re-measured) |
| His hips from the eye: standing, landed, at rest | `1.40`, `2.65`, `3.17 m` (Trooper) |

### Gut and rip (`scenes/katanaSkewer.ts`)

Replaces skewer-and-lift under the same scene id (`katanaSkewer`) so no core files change. Load a two-handed belly stab hard to
the right hip, thrust up-left into his belly button (blade clipped at his skin), beat with a small tremor, twist ~135 degrees
counter-clockwise from edge-right to edge-up-left while sawing across his lower stomach (~25 cm `tearOpen` with guts spilling
out), coil low-right, then rip diagonally up-left through his chest and out through the trap on his right shoulder (upper-left of
the screen), killing him with the banana-peel hinge and torn-open reveal (`GORE_RIP_OPTS` from `katana/peel`), settling high in
the top-left with a small recoil, and ending with the shared blood shake down to the bottom-right (`scenes/katanaShake.ts`).
Blade path on screen: lower right -> centre -> lower centre -> upper left -> lower right. 1.75 s (draw at 1.60 s), `stand` only,
katana only (`weapons: ['sword']`). Damage source `execute_katanaSkewer`. Tests: `scenes/katanaSkewer.test.ts` (17).

**Times.** Shown 0.18 (low bottom-right, victim defensive hands-up from `t = 0.01` with `flare: 0` and elbows tucked below shoulder height) · stab loaded 0.34 (hilt pulled back to right
hip, point 8 cm short of belly button, edge right, view dipped and turned slightly right; held coiled to 0.38) · thrust 0.38 to
0.46 (`thrust: true`, point meets belly at 0.42, blade clipped at his skin, view lunges forward, `exec_knife_stab` +
`exec_stab_grunt`) · beat in him 0.46 to 0.56 (small hand tremor, blood running) · twist and saw 0.56 to 0.72 (`turns[0]`
0.56..0.73: ~135 deg CCW roll from edge-right to edge-up-left while sawing sideways across lower stomach; smooth right-hand
regrip roll `gripRturn -> gripR` over `0.595..0.665` while left hand carries the blade on `gripLturn`; `tearOpen` at 0.66 opens
~25 cm and spills guts; victim settles into a stunned sag at 0.69 before precut; `exec_knife_twist`, `flesh_tear`,
`exec_bleed_gush`) · staged precut at 0.72 (`api.precut([SLICE], { hinge, reveal })`, 8+ frames before `KILL = 0.86`) · coil for
rip 0.72 to 0.80 (sink and lean right into diagonal rip plane 0.72..0.76, short hold to 0.80) · rip out 0.80 to 0.90 (`cuts[1]`:
diagonal rising slash through chest at 0.835 out through right shoulder trap at 0.86; kill at 0.86 with `SLICE` + `GORE_RIP_OPTS`,
blood fountain, `flesh_slice`, `bone_snap`, `blood_spray_jet`; unclip 0.875) · top-left recoil-settle 0.90 to 1.10 (pulled in/down
so `armEndSeen: false` on every variant, trail off 0.98, `organ_splat` + `limb_thud`) · blood shake 1.10 · draw 1.60 · free 1.75.

**How it is made.**

- **Stab load and elliptical skin clip (`0.18..0.875`).** `computeThrustLine` aims from the player's right hip up-left into his
  live `belly` (`f.B`) with edge right, keeping the blade well clear of him during glide-in (`SHOW`). From `IN = 0.42` through
  `UNCLIP = 0.875`, `clipAt` intersects the blade ray with an elliptical waist cylinder (`WAIST_RX = 0.16`, `WAIST_RZ = 0.13`,
  scaled by `rig.height / 1.85`) and passes the entry distance to `api.katana.clip`, so the steel never draws in front of his
  belly while impaled.
- **Locked two-hand grips with a smooth 4-frame mid-twist regrip (`0.595..0.665`).** Left hand stays locked on `gripLturn` for
  the entire scene (`gripErrL = 0.00 cm`). Right hand starts on `gripRturn` (`TURN_STAB = { R: true, L: true }`) for the
  edge-right load, thrust, and early twist, then `blendRegrip` hangs the blade rigidly on `'L'` (`gripLturn`) and smoothly rolls
  `'R'` 180 deg around the hilt axis (`gripRturn -> gripR`) over `0.595..0.665 s` (briefly relaxing fingers mid-roll, zero 1-frame
  knuckle flip) so the rip, settle, and `katanaShake` stay well within wrist limits (`wristR <= 30.3 deg`, `wristL <= 28.2 deg`
  across all variants).
- **Flare-free victim pose (`0.01..0.69`).** Victim keys start at `t = 0.01` (avoiding a `FLAT` arm drop on frames 1–3) with
  `flare: 0` and hand targets kept at `y <= 0`, inward `x` (`HANDS_UP -> HANDS_FLINCH -> HANDS_GUARD -> HANDS_BELLY`) below the
  arm IK pole singularity (`pole = (side * 0.5, -0.25, -1)`), so his elbows stay tucked below shoulder height with zero horizontal
  flare. At `0.69` (`claw: 0, tremble: 0.15, rate: 48`) he settles into a stunned sag before `PRE_CUT = 0.72`, keeping every
  capsule within `KatanaSlice.poseSlack` (2 cm) through `KILL = 0.86`.
- **Lower-stomach tear before the kill (`TEAR_AT = 0.66`).** Calls `ctx.gore.tearOpen` with `TEAR_FROM_OFF` / `TEAR_TO_OFF`
  spanning ~25 cm horizontally across his lower belly (`vaporize: energy || undefined`) while the blade sits low enough (`+6 deg`
  to `-2 deg` in the rip plane) that the spilling guts read cleanly above the hilt.
- **Diagonal rip plane, staged precut, and finished banana-peel gore (`PRE_CUT = 0.72`, `KILL = 0.86`).** `SLICE` runs from his
  belly button through mid-chest out through his right trapezius (`normal = normalize([0.844, 0.536, 0])`, `SWING_TILT = 6 deg`).
  `GORE_RIP_OPTS` (`{ hold: 0.05, hinge: { at: 'belly', angle: 2.1 }, reveal: true }`) uses the `katana/peel` default slow motor
  fold (`spin` 0.9, ~0.9 s to open) with limp ragdoll arms, dropped head strand, and diagonal-only energy glow. Staging
  `api.precut([SLICE], { hinge, reveal })` at `0.72 s` cuts kill-frame `gore.slice` cost from **50.0 ms** (`lastPeelFrom: "fresh"`,
  `worstMs: 59.2 ms`) to **3.6–3.7 ms** (`lastPeelFrom: "precut"`, `worstMs: 25.6 ms` on `exec-measure.mjs`). Every blood, wound,
  and wet sound call gates on `!api.energy` (K20).
- **Pulled-in top-left settle (`0.90..1.10`).** `ripStopOn: [-0.17, 0.41]`, `ripStopTh: 48 deg`, and `settleB: -0.018` keep right
  hand reach inside `ARM_REACH` (`0.561 m`) during the recoil settle and shake handoff so `armEndSeen` is `false` on every variant.

**Measured** (`exec-measure.mjs`, follow-up Pass 2 final, `state=stand&weapon=sword`):

| Row | Trooper (`timing=true`) | Warden | Sniper | Stair (`stair=1`) | Wall (`wall=1`) | Energy (`energy=1`) |
|---|---|---|---|---|---|---|
| K1 length, kill, kills | 1.75 s, 0.86 s, 1 | 1.75, 0.86, 1 | 1.75, 0.86, 1 | 1.75, 0.86, 1 | 1.75, 0.86, 1 | 1.75, 0.86, 1 |
| K2 stand error, framing | 0.000 m, 0.057 deg | 0.000 m, 0.058 deg | 0.000 m, 0.058 deg | 0.000 m, 0.058 deg | 0.000 m, 0.057 deg | 0.000 m, 0.057 deg |
| K3 wind-up (load / coil): away, still | 0.041 m 0.032 s / 0.228 m 0.032 s | 0.030 m 0.032 s / 0.213 m 0.032 s | 0.038 m 0.032 s / 0.213 m 0.032 s | 0.029 m 0.032 s / 0.229 m 0.032 s | 0.043 m 0.032 s / 0.227 m 0.032 s | 0.042 m 0.032 s / 0.226 m 0.032 s |
| K4 cut 0 (thrust) / cut 1 (rip) | 0.080 s 0.380 m / 0.128 s 1.575 m | 0.080 s 0.375 m / 0.128 s 1.592 m | 0.080 s 0.378 m / 0.128 s 1.586 m | 0.080 s 0.376 m / 0.128 s 1.594 m | 0.080 s 0.379 m / 0.128 s 1.577 m | 0.080 s 0.380 m / 0.128 s 1.573 m |
| K5 lead: thrust / rip (`arm-check` 7.4 / 12 deg) | 3.94 / 16.94 deg | 3.71 / 16.73 deg | 4.20 / 16.61 deg | 3.76 / 16.68 deg | 4.03 / 16.97 deg | 3.94 / 16.94 deg |
| K6 stop (rip): within, then still | 0.060 s, 0.112 s | 0.060 s, 0.112 s | 0.060 s, 0.112 s | 0.060 s, 0.112 s | 0.060 s, 0.112 s | 0.060 s, 0.112 s |
| K7 roll outside turns (`arm-check` 2.2 deg) | 6.01 deg | 4.61 deg | 6.70 deg | 5.18 deg | 6.13 deg | 6.40 deg |
| K8 `gripErrL` | 0.00 cm (1.1e-14) | 0.00 cm | 0.00 cm | 0.00 cm | 0.00 cm | 0.00 cm |
| K9 wrists L / R, sleeve end (`armEndSeen`) | 24.81 / 30.34 deg, no | 28.18 / 30.34, no | 24.88 / 30.34, no | 27.52 / 30.34, no | 24.84 / 30.34, no | 24.79 / 30.34, no |
| K10 nearest, fov ratio, look after | 1.067 m, 1.000, 0.000 deg | 1.014 m, 1.000, 0 | 1.007 m, 1.000, 0 | 1.046 m, 1.000, 0 | 1.068 m, 1.000, 0 | 1.067 m, 1.000, 0 |
| K12 tip at belly (`muzzleGap`) | 0.34 cm | 0.34 cm | 0.34 cm | 0.34 cm | 0.34 cm | 0.34 cm |
| K14 begin / handoff jump (peel swap) | 0.21 cm / 418.7 cm | 0.27 / 423.3 cm | 0.24 / 421.8 cm | 0.21 / 421.4 cm | 0.21 / 418.7 cm | 0.21 / 418.7 cm |
| K15 flick: snap, line, from feet | 0.064 s, 1.2 m, 1.08 m | 0.064 s, 1.2 m, 1.19 m | 0.064 s, 1.2 m, 1.13 m | 0.064 s, 1.2 m, 1.19 m | 0.064 s, 1.2 m, 1.08 m | 0.064 s, 1.2 m, 1.08 m |
| K16 / K19 damage, through wall | 0, no / no | 0, no / no | 0, no / no | 0, no / no | 0, no / no | 0, no / no |
| K17 frame time (`frameMs` / `idleMs` / `worstMs`) | 5.28 / 3.35 (+1.93) / 25.6 ms (kill `sliceMs` 3.7 ms, precut) | — | — | — | — | — |

**Known caveats / still wrong.**

- **Diagonal peel anatomy (`katana/peel`):** A diagonal plane from navel to right trapezius passes between his neck and right
  shoulder, so the screen-left half carries his right arm/shoulder while the screen-right half carries his head and left arm; both
  halves fold open over ~0.9 s with limp ragdoll arms and no head strand (`docs/notes/gore.md`).
- **`NEED: src/enemies/outpost/executions/index.ts` (`api.tear`):** Optional endpoint offsets on `api.tear(from, to, fromOff?, toOff?)` would let `katanaSkewer` avoid calling `ctx.gore.tearOpen` directly for the ~25 cm horizontal lower-stomach opening.

### Reversal (`scenes/katanaReversal.ts`)

The two grounded katana scenes alternate when both fit. Reversal lasts 1.49 s. The left hand releases the hilt
and the right catches it at 0.52 s. During the flip, `flight` positions the prop independently and `flightGrip` reads
the moving sockets so each hand can approach or leave without pulling the blade along. At the catch the right
hand takes over. The end hook also clears direct placement if the scene is interrupted.

At 0.69 s the impact cue runs before the death handoff, while armor is still attached. It converts the viewmodel
motion to world space and uses the same line for the plate check and the through wound. The entry point stays
in bone space so the visible blade follows it during recoil. The two wound emitters handle bleeding. A pool
beneath a body with an open channel only stains the floor-facing surface.

### The stab and twist (`scenes/katanaStab.ts`)

Quick finisher for a man lying where he fell: a live downed ragdoll (`downed`) or a floored soldier (`floor`), with the
katana in hand. Reverse grip with the left palm flat on the pommel (`reversePommel`), driven straight down through his
chest (`core`) into the floor, a 90-degree clockwise twist in place with an upward blood spray and arterial bleed wound,
a straight withdrawal and a short right-hand reverse flick. It lasts 1.51 s on either body state.

The hands appear at 0.18 s and reach the top at 0.31 s. The plunge runs from 0.36 to 0.44 s.
The tip meets the core at 0.42 s. The blade settles until 0.61 s, then turns in place until 0.75 s.
The spray starts at 0.69 s. The left hand releases at 0.775 s. The pull runs from 0.87 to 1.02 s
with clearance at 0.99 s. The flick runs from 1.085 to 1.195 s. The blade drops out of view at 1.34 s
and the weapon comes back at 1.36 s.

**How it is made.**

- **World-anchored on his chest (`api.topOf('core')`, `api.katana.poseOn`).** During the raise (`0.18..0.31`) the hook
  tracks `H = api.topOf('core')` live so a settling ragdoll or pulled floored soldier is targeted accurately; at `0.31`
  (`WIND`) `_H` is locked so top-of-wind-up stillness (`windup.still`) and the vertical plunge (`edgeLead`) are never
  jittered by `floor` tremble. `_fwd`/`_right` sync to the camera through the end of the yaw glide (`0.20`) and lock there.
- **Starting edge azimuth (`EDGE0_DEG = 85`).** In `gripRrev` the right fist's long axis runs along the back of the blade
  (`+Y`), so facing the edge straight away (`0 deg`) folds the right wrist ~179 degrees back toward the player. Starting
  at `85 deg` clockwise from `fwd` (ending at `175 deg` after the 90-degree clockwise twist) keeps both wrists under 23
  degrees through every phase and all three lying poses (`back`, `front`, `side`).
- The left palm slides on the pommel during the quarter turn and releases before the pull.
- **C1 plunge curve (`plungeY`).** Accelerates smoothly from rest (`PLUNGE = 0.36`) and drives linearly through
  `CONTACT = 0.42` (`tip` at `core`) to `KILL = 0.44` (`BURIED_H = 0.26 m`), avoiding linear-interpolation curvature sag
  at `CONTACT` (`muzzleGap = 0.16 cm` on `downed`). Clipped at `above = gy - H.y` whenever `above < TIP_ALONG`
  from entry to clearance.
- The planted pose, turn and withdrawal stay in one world frame. `levelOutAt` defers the camera return
  until `PULL_END`. The flick and lower then run in view space around the captured free blade.

**Different from the plan's table (7.1), and why.**

| The table | Built | Why |
|---|---|---|
| edge faces straight away (`0 deg`) | `85 deg` clockwise from `fwd`, twisting to `175 deg` | in `gripRrev` `0 deg` points the right wrist back at the player (~179 deg bend); `85 deg` keeps both wrists under 23 deg |
| guard `0.75 -> 1.05 -> 0.61 m` above `H`; pull `0.45 m` | `0.50 -> 1.00 -> 0.26 m` above `H`; pull to `0.82 m` | puts the buried guard comfortably in view (`0.26 m` above chest), drives the tip well into him (`TIP_ALONG = 0.869 m`), and keeps both hands inside `REACH` with no sleeve end on screen |
| camera `drop +0.07, pitch -0.07, shake 0.40, fov [4, 0.16]` | `drop +0.22, pitch +0.30, shake 0.28, kick [-0.022, 0]`, no `fov` pulse | deeper crouch dip brings the eye down with the plunge so neither sleeve end enters frame on 16:9; `fovRatio` stays `1.000` |
| kill `force: 20` | `force: 3` | keeps post-kill ragdoll hand-off speed under `2.0 m/s` (`0.13 m/s` downed, `1.91 m/s` floor) |
| floored man `tremble 2.0`, no `pull` | `tremble 1.6`, `pull: 0.08` at `0.12 s` | pulls the scripted prone body `8 cm` closer while keeping `dist: 0.45` inside `FRAMING_RANGE_BLADE`, so 16:9 `armEndSeen` stays `false` on `floor` |
| flick starts at `0.76` | `1.085..1.195` | keeps the flick separate from the withdrawal |

**Earlier 1.10 s recording** (`exec-measure.mjs`, Trooper, `timing=true`)

| Row | `downed` | `floor` |
|---|---|---|
| K1 length, kill, kills | 1.10 s, 0.44 s, 1 | 1.10 s, 0.44 s, 1 |
| K2 stand error, framing | 0.000 m, 0.069 deg | 0.000 m, 0.069 deg |
| K3 wind-up: away, still | 0.511 m, 0.048 s | 0.354 m, 0.032 s |
| K4 plunge: seconds, point | 0.080 s, 0.739 m | 0.080 s, 0.822 m |
| K5 point lead (`thrust: true`) | 2.37 deg | 3.36 deg |
| K6 stop: within, then still | 0.008 s, 0.160 s | 0.008 s, 0.160 s |
| K7 roll outside turns, twist inside | 2.31 deg, 89.35 deg | 2.08 deg, 89.31 deg |
| K8 left palm off `pommelL` (`gripErrL`) | 1.27e-14 cm | 1.36e-14 cm |
| K9 wrists L / R, sleeve end | 22.43 / 20.66 deg, never | 20.12 / 18.96 deg, never |
| K10 nearest, fov ratio, look after | 1.109 m, 1.000, 0 deg | 0.547 m, 1.000, 0 deg |
| K12 tip-to-core gap (`muzzleGap`) | 0.16 cm | 5.68 cm (see below) |
| K14 hand-off jump, `speedAfter`, `landed` | 0.16 cm, 0.13 m/s, 0.01 m | 1.29 cm, 1.91 m/s, 0.26 m |
| K15 flick: snap, line, from feet | 0.064 s, 1.0 m, 0.902 m | 0.064 s, 1.0 m, 0.875 m |
| K16 player damage, clock scale | 0, 1 throughout | 0, 1 throughout |
| K17 frame time (`frameMs` / `idleMs` / `worstMs`) | 5.77 / 4.47 (+1.30) / 13.9 ms | 6.88 / 5.82 (+1.06) / 16.1 ms |
| K19 walls (`victimThroughWall` / `playerThroughWall`) | false / false (`V3-wall.png` clear) | false / false |

**Arm-check (`tools/arm-check.mjs`, Trooper stand-in, all lying poses):** nothing over the limits on `downed` (`back`,
`front`, `side`) and `floor` (`front`, `back`, `side`). Worst wrists across all six: right `19–20 deg`, left `21 deg`;
point leads within `0 deg`; point travels `0.74 m`.

**Sizes, step, energy, row 9.4:**
- K18 (`armCheck` in `katanaStab.test.ts` on final build: Warden and Sniper both pass with zero limits exceeded; Pass 3
  browser `exec-measure.mjs` on `downed` Warden `wristL 22.2 / wristR 20.3 / armEndSeen false / muzzleGap 0.003 cm /
  edgeLead 2.24 deg`, Sniper `21.9 / 20.3 / false / 0.004 cm / 2.24 deg`, `stair=1` `22.3 / 20.5 / false / 0.003 cm /
  2.27 deg`).
- K20 energy blade (`V7-downed.png` + unit test): cyan sparks and orange embers at mark, impact, twist, spray, clear and
  flick; `lance_plasma` + `katana_energy_off`; zero blood calls, zero `bleedWound`, beam snaps off at `0.86 s`, body
  burns away.
- 9.4: upright within `0–3.4 deg` (`<= 8 deg`) from `0.31..0.76`; twist `89.3 deg` (within 5 of 90); blade clipped at
  his skin `0.41..0.70` (verified in `V1-downed`, `V1-floor`, `V6-downed-contact`, `V6-downed-twist`); plays on `downed`
  and `floor`; blast throw before `0.41` aborts with zero kill and zero reward (`katanaStab.test.ts`).

**Not passed / noted honestly:**
- **K12 `muzzleGap` on `floor` (`5.68 cm`):** `_H` is locked at `WIND (0.31)` so the scripted `floor` victim's
  `tremble: 1.6` cannot tilt the vertical plunge off-axis (`edgeLead` dropped from `42 deg` to `3.36 deg`). Because his
  chest still oscillates under `tremble` between `0.31` and `0.42`, `muzzleGap` reads `5.68 cm` on `floor` (while
  `downed` reads `0.16 cm`, well inside `1.5 cm`). Visually the blade enters squarely through the center of his back in
  `V1-floor.png` and `katanaStab-floor.mp4`.
- **K17 headless software WebGL mean delta:** `+1.30 ms` (`downed`) and `+1.06 ms` (`floor`) over `idleMs` (vs `0.5 ms`
  target), with `worstMs` well under `25 ms` (`13.9 ms` / `16.1 ms`) and zero per-frame allocations in `hooks`.
- **K18 browser `exec-measure.mjs` on Warden/Sniper/stair:** captured on Pass 3 (`DIST = 0.38`) prior to the final
  `DIST = 0.45` `checkScene` bump; `katanaStab.test.ts` verifies Warden and Sniper `armCheck` on the final build.

### `katanaBehead` (`scenes/katanaBehead.ts`)

Kneeling beheading (v3, 2026-12-06), on surrendered prisoners (`surrendered`, weight 3), cowering men (`cower`, weight 2),
and standing men (weight 2; a standing man drops to his knees as the player comes in) via `bodies: ['kneel', 'stand']`,
`blade: true`, `weapons: ['sword']`, `allowed: f => f.headWhole`. Length `2.10 s`, `killAt: 1.255 s`, `drawAt: 1.95 s`,
`fov: 78`, framing `kneel: { dist: 0.80, aim: 'nape', drop: 0.14 }` and `stand: { dist: 0.80, aim: 'nape', drop: 0.10 }`, `cuts: [{ from: 1.20, to: 1.276 }]`.
The design is the owner's (v2): step in, grab the back of his head, shove him down onto his hands, pin, release, slow
two-handed raise, hold, one straight chop square across his level neck, head off at the joint, settle, blood shake. v3
fixed what the owner saw.

**The man (no bone hacks in the scene).** His keys carry the `braced` posture's numbers (`postures.ts`, see
`docs/notes/characters.md`, "On hands and knees"): `fours` plants his palms flat on the floor under his shoulders and pins
them, the back bends with the shove, the neck is carried level and the head hangs; `breath` and `quake` keep every bone of
his trunk moving while he is down; `turn` turns his head up to the player before the grab. Keys: look (`quake 0.8`, `breath
0.8`, `turn 0.5`), grab (`quake 1.3`), pin from 0.42 (`braced` + `quake 1.7`, rate 16: palms land at 0.65), let go at 0.74
(`quake 1.2`, `breath 1.5`). v2's `refineVictimPose` (overriding `HB.neck`, `HB.head` and faking the breath) is gone.

**The chop (`CHOP`, `chopKey`, `chopWorld`).** One plane fixed in the world, square to his neck (level normal along the neck
axis, read live until the top of the raise). Plane coordinates are metres forward of the eye and up. The hands swing round
the player's own shoulders (`SHOULDER`: 4 cm back and 26 cm under the eye, so they ride the player's body as it drops into
the chop) on three keys of arm angle, arm length and the blade's angle to the arms:
- top (`topPhi` 100 deg, `topReach` 0.46 m, the blade 3 deg behind the arms): hands up and a little back over the head,
  behind the eye and out of sight (straight over the eye, 82 deg, the forearms rose through the middle of the picture);
- kill: worked back from his neck every frame (`neckInPlane`, `chopKeys`): the arms as long as puts the blade straight on from
  them (`killReach` 0.6 m at most, `minReach` 0.38 for a nearer neck), the cutting part (`mono`) on the neck joint;
- end (`endDrop` 20 deg further down, 6 cm shorter, `endSnap` 14 deg of wrist): hands at belt height.
`through3` runs each from rest at the top, fastest through the kill, still moving at the stop. The blade turns because the
arms swing it: wrist share about 11 %. Holds: `TURN` (right plain, left turned) for the raise, hold and top of the chop; the
left hand changes to plain at 0.4 of the chop and the right to turned at 0.5 (`TURN_LOW`), both while the hands are still
above the screen (they come into view at about 0.55); `TURN_LOW` holds through the stop and the shake.
- Raise 0.88 to 1.10 (a curve from `JOIN_GUARD` up past the face, `MID_GUARD`, to the top); hold 1.10 to 1.20.
- The player steps back to `CHOP_SPOT` (`fwd -0.30, right -0.56`) by 1.06: a sword's reach from his neck (1.0 to 1.1 m ahead,
  0.9 to 1.0 m below the eye), and with the eye in the chop's plane. The look aims at his nape, which is in that plane, so
  the plane is the screen's middle line and the blade and the hands come straight down the centre (the owner, 2026-12-06:
  at `right -0.36` the arms swung down 5 to 9 % of the width off to the left). `killScreenX`, `swingTiltDeg` (the cutting
  part) and `killHandsX`, `handsTiltDeg` (the hands) measure it on the world camera. The body follows the arms down a beat after they start (camera and step keys from 1.22,
  eased in and out to 1.276) and stays down to the shake.
- The stop is held in the hands (view space), with a 1.2 deg follow-through and 0.35 deg back, about a point on the blade's
  own line an arm's length behind the hands. The core times the stop in the player's frame.

**The kill.** `api.sever('head')`, the head released forward and down, `KILL_SPEC` drops the body onto its front, and one
sound: `katana_behead` (audio/catalog.ts; wet chop, neck crunch, head-off pop, gush, jet), counted in `beheadSounds`. Energy
blade: sparks and `lance_plasma`, no blood, no beheading stack.

**Measured (2026-12-06, the executions page, `__exec.metrics()` + `__katanaBeheadMetrics`):**

| | kneel | cower | warden | stair=1 | wall=1 | energy=1 |
|---|---|---|---|---|---|---|
| `victimStill` (core, s) | 0.016 | 0.016 | 0.016 | 0.016 | 0.016 | 0.016 |
| `handsPlanted` gap / slide (cm) | 1.5 / 0.11 | 1.5 / 0.11 | 1.6 / 0.12 | 0.2 / 0.02 | 1.5 / 0.11 | 0.6 / 0.05 |
| `handTravelM` / path (m) | 1.09 / 1.37 | 1.09 / 1.37 | 1.02 / 1.28 | 0.95 / 1.15 | 1.09 / 1.37 | 1.09 / 1.37 |
| `wristSharePct` | 11.1 | 11.1 | 11.5 | 12.0 | 11.1 | 11.1 |
| `cutNeckAngleDeg` / `neckLevelErrDeg` | 90.0 / 0.0 | 90.0 / 0.0 | 90.0 / 0.0 | 90.0 / 0.0 | 90.0 / 0.0 | 90.0 / 0.0 |
| `neckDistCm` (blade line) / `monoNeckDistCm` | 1.34 / 1.8 | 1.34 / 1.8 | 1.31 / 0.0 | 1.31 / 0.0 | 1.34 / 1.8 | 1.34 / 1.8 |
| `edgeLead` / `bladeRoll` (deg) | 3.9 / 2.6 | 3.9 / 2.6 | 4.1 / 2.3 | 3.1 / 2.6 | 3.9 / 2.6 | 3.9 / 2.6 |
| `wristL` / `wristR` (deg) | 35.9 / 30.0 | 35.9 / 30.0 | 43.6 / 33.6 | 39.4 / 29.5 | 35.9 / 30.0 | 35.9 / 30.0 |
| `stop` (s to stop / s still) | 0.02 / 0* | 0.02 / 0* | 0.02 / 0.128 | 0.02 / 0.128 | 0.02 / 0.128 | 0.02 / 0.128 |
| `beheadSounds` / `bodyOnFront` | 1 / yes | 1 / yes | 1 / yes | 1 / yes | 1 / yes | 0 / yes |

Framing, after the centring (2026-12-06, same page): the cutting part at the kill 0.7 to 0.8 % of the width from the centre,
its path 0.1 to 2.8 deg off straight down; the hands 1.0 to 2.1 %, 0.7 to 3.7 deg (kneel, cower, Warden, stair, wall). The
hands now travel 1.0 to 1.14 m, the wrist share is 9.9 to 10.7 %; the rest of the table holds. The scene test holds both
within 5 % and 10 deg on the arm check's Trooper, Warden and 0.3 m step.

`neckDistCm` is from the blade's centre line; the cutting part sits 1.3 cm toward the edge from it.
`*` On kneel and cower the core's stop reads still 0 s: the kill's camera shake turns the arms' camera 0.5 to 0.9 mrad a
frame, and with the blade's point 1.47 m out that alone reaches the 0.2 m/s "stopped" line. In the hands the blade is still
from 1.296 to 1.44 s (a probe of the point in the hands' space: under 0.1 m/s). The unit sweep reads 0.024 s / 0.133 s.

The arm check (`node tools/arm-check.mjs katanaBehead kneel`) plays this scene's steps and, because his keys put him on his
hands, his posture through the real animator (`armCheck`'s `posed`): nothing over the limits on a Trooper, a Warden and a
0.3 m step (worst wrists 31 to 44 deg, edge within 5 deg). The scene test (`katanaBehead.test.ts`) holds `victimStill < 0.15
s`, palms within 3 cm of the floor sliding under 1 cm, hands travelling at least 0.7 m in the chop, the wrist share under
30 %, the beheading sound once on the kill frame with nothing else, and the alignment numbers.

### The katana scenes' sounds (the katana's own set, 2026-12-06)

Every katana scene plays the katana's own sounds (`sfx/katana`, docs/notes/audio.md), as the owner asked in the katana makeover.
The scenes' non-katana layers (screams, choke, grunt, bone, blood and gore layers, cloth) stay as built.

- **Swings** are the game's own swing stacks, unchanged, and each is cued so its loudest moment lands on the hit:
  `swingCues(hit, id)` in `katanaShake.ts` starts it `SWING_PEAK[id]` early (Melee.ts `SOUND_PEAK`: light 0.09 s, heavy
  0.095, stab 0.03, cleave 0.05, tornado 0.09), and adds a `SHAKE_CALL.energySwing` call on the same time that plays
  `katana_energy_swing` over it when the energy blade is fitted (`shakeCue`). Rise and spin: `katana_swing_heavy` on KILL;
  spin's spin itself `katana_tornado` (0.40, with the energy call); thousand cuts: `katana_swing_light` on each of the six
  cuts at the cut's rising pitch (1.15 to 1.55; `cutSwingAt` starts it `0.09 / pitch` early, since a pitched-up swing peaks
  sooner), each with the energy call; disarm: `katana_swing_heavy` 0.06 s ahead of BAT and
  `katana_swing_light` 0.06 s ahead of THROAT, each under a bright layer (see "Disarm and cut", "Sounds");
  gut and rip: `katana_stab` on IN, `katana_swing_heavy` on KILL; stab: `katana_stab` on ENTER; beheading: `katana_cleave`
  on KILL (0.7, at the nape). The raise before a big cut (rise 0.24, beheading 0.88) is `katana_guard_raise`.
- **Blade into a body:** `katana_flesh_hit` (gut-and-rip's thrust, disarm's throat cut, each of the thousand cuts at its
  pitch). **A killing hit:** `katana_slice_kill` (the stab's plunge, as the game hears its own killing stab; the thousand cuts'
  coming apart at 1.32, after its lines' spray). **A body in two:** `katana_slice_half` (rise, spin, the
  gut-and-rip's peel at KILL). **The twist:** `katana_exec_stab_twist` (stab, gut and rip). **Blade pulled out:**
  `katana_stab_rip` (stab's RIP). **Blood shake:** `katana_exec_blood_shake` (`katanaShake.ts` and the stab's own flick).
- **Disarm's bat** on the rifle: `katana_deflect_block` (steel on steel; `katana_hit_armor` carries a body's thump).
- **Energy blade:** `katana_energy_sear` wherever steel would draw blood (quieter on the twist, spray and pull-out: 0.6,
  0.5, 0.45), `katana_energy_swing` for swings and the flick; `katana_energy_off` (the beam going out) stays.
- **The beheading** plays `katana_behead_full`: the owner's `katana_behead` with v3's built layers (`katana_behead_layers`)
  5 dB under it, one stack (audio.md has the measurements).
- Gore's slicing kill adds no blade sound for a katana execution (`isKatanaExecution`, audio/severSound.ts: the source
  `execute_katana*`), since the scene plays its own cut on that frame; it used to add a generic `sword_flesh`. Its blood
  spill stays. Tested on the real gore system in `gore/sliceSound.test.ts`.
- `api.sever` makes no sound of its own (gore's `sever` is silent for `melee`), so a scene that takes a part off plays its
  sound itself. No merged scene draws or sheathes on screen, so `katana_draw`, `katana_shing` and `katana_sheath` are not
  cued yet; the weapon's own draw plays when it comes back (`drawAt`).

### The thousand cuts (`scenes/katanaCuts.ts`)

Six one-handed cuts in 0.44 s in a zig-zag across the victim, each leaving a trail ribbon and a thin red line (glowing cyan/amber
seam on the energy blade), a short pause while he breathes and trembles, then the anime finish (owner's ask, 2026-12-06): he is
cut along the lines and held together, each line sprays blood along its length in turn with the slice spray's hiss, and then
the pieces slide apart off each other with his real insides showing (gore's multi-slash held slice, `KillSpec.spray`, below),
then the blood shake from `katanaShake.ts`. 2.07 s, `stand` and `kneel`, the katana only. Tests: `scenes/katanaCuts.test.ts`
(16) and `scenes/katanaCutsSpray.test.ts` (4, the real gore on a real trooper with the scene's own planes and times).

**Times.** Shown 0.18 · wind-up 0.20 to 0.32 · still to 0.36 · three pairs of 40 ms cuts. Contacts fall at
0.390, 0.455, 0.555, 0.622, 0.722 and 0.790 s · reveal 0.81 to 1.00 (`precut` at 0.86, blood
drips at 0.89 & 0.96, shudder at 0.93) · kill 1.00: cut and held (`KILL_HOLD` 0.32) · the lines spray 1.02 to 1.22, one every
0.05 s (`SPRAY_STEP`), highest first: E, A and C, B, D (four kneeling) · the pieces part at 1.32 (`katana_slice_kill`) · shake
1.44 (after the parting has read: its sweep crosses the screen and hid the parting at 1.26) · draw 1.90 · free 2.07.

**The spray and the parting** (`KILL_STAND`/`KILL_KNEEL`: `hold: 0.32`, `spray: { lead: 0.30, step: 0.05, lines: [PLANE_E] }`).
The precut at 0.86 asks for it (`api.precut(planes, { spray: true })`), so gore works it out with his insides through every
plane. At the kill the scene's `cutLine`s go and gore's own seams take their place (one per cut plane and one for E, which
sprays but is not cut). Gore sprays each line (`fx.sliceSeamSpray` and drops) and plays `katana_slice_spray` once, with the
first; the pieces then part with the multi-slash's separation and spills, and only the four biggest get a spurting stump
(ten at a metre hid the pieces). The energy blade: the seams glow, each line throws sparks and embers instead of blood, the
scene plays `katana_energy_sear` as they start (1.02) and again with sparks as they part (1.32), and the pieces burn away.

**How it is made.**

- **One-handed throughout, left hand open low on the left.** Right hand holds the hilt (`'one'`) with `turn` locked per cut
  alternating between `TURN_PLAIN` and `TURN_TURNED`. Between arcs the palm slides around the hilt as the edge turns.
  The elbow sinks 10.5 cm during the reveal and the shared flick starts from that lower pose.
- **Plane A (Cuts 1 & 6) elliptical planar arc (`TUNE_A`).** Tilted 4° (`stand`) / 3° (`kneel`) about his cut line toward the
  eye so the wind-up hold (`0.32–0.36`) and pause (`0.81–1.22`) keep the hilt cleanly clear of his torso on the upper-right and
  0.30+ m ahead of the eye, while Cut 6 sweeps within 4.1° / 1.77 cm of Plane A. The view-space basis is snapshotted at `0.32`
  (wind-up hold + Cut 1) and the stop pose at `0.81` (pause) so neither chases victim breathing.
- **Cuts 2–5 (`bladeArc`)** sweep wide planar arcs anchored to his body points (`belly`, `collar`, `sternum`, `hips - 0.22 m`):
  every cut moves the guard `0.34–0.51 m` (`>= 0.25 m`) and the tip `1.27–1.74 m` (`>= 1.0 m`), with wrist rotation share
  `21.9–29.6 %` (`< 30 %`) of blade angle change.
- **Lines match pieces.** `PLANE_A` (`/` sternum), `PLANE_B` (belly), `PLANE_C` (`\` sternum), and `PLANE_D` (thighs, standing
  only) are both drawn with `api.katana.cutLine` and passed to `api.precut` at 0.86 and `api.killNow` (`slice: PLANE_A`, `more:
  [PLANE_C, PLANE_B, PLANE_D]` standing / `[PLANE_C, PLANE_B]` kneeling) at 1.00; `PLANE_E` (collar) is a `cutLine` and a
  spraying line (`spray.lines`), never a cut.
- **Never frozen, still within precut tolerance.** Victim posture keys (`flare: 0`, never overwriting `drop`) keep every trunk
  bone moving (`victimStill` max `0.067 s <= 0.15 s`) with hit jolts on the six cuts, subtle breathing/tremble in the pause, and
  a shudder at 0.93 that settles back within 2 cm of the 0.86 precut pose by the kill at 1.00.
- **Sounds** (the katana's own set, 2026-12-06): a `katana_swing_light` per cut at its rising pitch, peaking on the hit
  (`cutSwingAt`), `katana_flesh_hit` on each hit, gore's `katana_slice_spray` hiss as the lines spray (1.02),
  `katana_slice_kill` as the pieces part (1.32).
- **Energy blade.** Draws glowing seams on every cut line, plays `katana_energy_sear` + cyan sparks (and `katana_energy_swing`
  over each swing) instead of `katana_flesh_hit` / blood drips / `katana_slice_kill`, leaves zero blood on the blade or world, and burns the pieces away cleanly.

**Measured** (`exec-measure.mjs` + scene test, Trooper, Pass 3 final):

| Row | Stand | Kneel |
|---|---|---|
| K1 length, kill, kills | 1.85, 1.14, 1 | 1.85, 1.14, 1 |
| K2 stand error, framing | 0.00 m, 0.00 deg | 0.00 m, 0.00 deg |
| K3 wind-up: away, still | 0.82 m, 0.032 s | 0.58 m, 0.032 s |
| K4 arcs: seconds, point (6 cuts) | 0.048 / 0.032×5 s · 1.43–1.67 m | 0.048 / 0.032×5 s · 1.27–1.67 m |
| K5 edge lead (6 cuts, limit 15) | 2.8, 1.5, 1.5, 1.5, 1.5, 6.2 deg | 2.9, 1.5, 1.6, 1.5, 1.5, 5.4 deg |
| K6 stop after Cut 6: within, still | 0.006 s, 0.384 s | 0.006 s, 0.384 s |
| K7 roll outside turns | 2.1 deg | 2.4 deg |
| K9 wrists L / R, sleeve end | 21.6 / 36.0 deg, never | 21.6 / 31.6 deg, never |
| K10 nearest, fov ratio, look after | 1.05 m, 1.000, 0 | 0.86 m, 1.000, 0 |
| K13 plane (Cut 6 vs Plane A): deg, cm | 4.1 deg, 1.77 cm | 3.1 deg, 1.85 cm |
| K15 flick: snap, line, from feet | 0.048 s, 1.20 m, 1.15 m | 0.048 s, 1.20 m, 1.00 m |
| K16 player damage, clock scale | 0, 1 throughout | 0, 1 throughout |
| `victimStill` max / precut delta | 0.067 s / 0.66 cm | 0.067 s / 0.62 cm |
| Cut travel (guard / tip, 6 cuts) | 0.41–0.51 m / 1.46–1.70 m | 0.34–0.51 m / 1.27–1.70 m |
| Wrist share (6 cuts, limit < 30%) | 22.0–27.8 % | 21.9–29.6 % |

K18: Warden (`type=warden`) 21.6 / 43.3 deg, leads 1.5–6.2 deg, plane 4.1 deg / 1.93 cm, nearest 1.09 m; Sniper (`type=sniper`)
21.6 / 39.2 deg, leads 1.5–6.2 deg, plane 4.1 deg / 2.37 cm, nearest 1.02 m; 0.3 m step (`stair=1`) 21.6 / 43.2 deg, leads
1.5–6.2 deg, plane 4.1 deg / 1.82 cm, nearest 1.07 m. K19 (`wall=1`): neither player nor victim through wall. K20 (`energy=1`):
wrists 21.6 / 36.0 deg, leads 1.5–6.2 deg, glowing seams + sparks, zero blood, pieces burn away cleanly.

**Notes / caveats.**

- **K13 on Sniper (`type=sniper`):** `planeErr.cm` measured 2.37 cm (vs 1.77 cm on Trooper, 1.85 cm kneel, 1.93 cm Warden)
  because the slimmer Sniper sternum shifts slightly relative to the fixed view-space elliptical arc; `planeErr.deg` stays 4.1°.
- **K17 frame time** on a shared host (other agents running Chromium): stand 5.77 ms vs 3.88 ms idle (worst 31.6 ms); kneel
  5.78 ms vs 4.54 ms idle (worst 24.2 ms).

### The quiet draw (`scenes/katanaDraw.ts`)

The sword starts in its sheath at the left hip. The thumb pushes the guard out; the player dashes 2.9 m past him to the
player's right (he is on the player's LEFT as they pass: owner, 2026-12-06), drawing as they go, the look turning right down
the dash line; one rising cut strikes him on the sheath side as the blade leaves the sheath, while he is still on the
screen; the player stops past him, the sword still pointing where he stood, and lets the shoulder settle before the blood shake. The
look comes back over the left shoulder while the blade
goes home: its back slides across the left hand to the mouth, the point drops in, it is pushed home, click. Then he splits on
a slant (the same cut as on the old line). He is alive and locked from the cut to the click. 2.05 s, `stand` only. A `smooth`
scene. Tests: `scenes/katanaDraw.test.ts` (26).
Live checks: `tools/scripts/exec-draw-live.mjs` (his trunk frame by frame, hips, screen place at 1.40, every sound with its
time, the wrist timeline, the roll timeline, the travel).

**Times.** Shown 0.18 (both hands bring the sheathed sword up from under the screen) · at the hip 0.30 · thumb 0.34
(`katana_thumb`) · draw from 0.355 · dash 0.38 (`blade_dash`, streaks, fov punch, the look let go and turning 21
degrees down the line by 0.44) · `katana_shing` 0.38 · the point leaves the mouth 0.40 · the flash 0.44 · the cutting part in his chest 0.45 · settling from 0.48 · dash over 0.50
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

## Katana Instinct & factored draw/noto helpers (2026-12-06)

Branch `katana-iai`. Single-player only (`playerMay` gate, disabled in co-op/PvP). Pure target selection and short-vs-long scene picking in `src/enemies/outpost/executions/instinct.ts`, lazy-pooled 3D X-ray vitals in `executions/instinctVisuals.ts`, HUD radial dim + skull markers + bottom-center prompt in `src/ui/hud/instinctHud.ts`, wired in `executions/index.ts`, `melee/Melee.ts`, `Weapons.ts` and `ui/Hud.ts`.

- **Activation:** holding RMB with the katana `drawn` keeps the bullet-deflecting guard active and enables Instinct (`Weapons.instinctExec`). While active, the HUD applies a slight radial edge dim and suppresses the on-body `[F] Execute` prompt.
- **12 m scan & visuals:** every already-executable Outpost soldier (`execState(manFacts(s)) !== null` and `bodyOffered(scenes, BODY_OF[state], 'sword')`, no new executable states) within `INSTINCT_RADIUS` (12 m) gets:
  - a 2D projected skull-and-crossbones HUD marker above his head (orange-red glow, brighter on the locked target);
  - 3D glowing dual-lobe brain at `HB.head` and lub-dub pulsing heart at `sternum` (`depthTest: false`, `depthWrite: false`, `toneMapped: false`, `renderOrder` 949–950) visible through bodies and walls. `InstinctVisuals` allocates its Three.js pool lazily on first use so unused scenes incur zero allocations or RNG calls.
- **Targeting & homing:** the highlighted soldier nearest the crosshair (`INSTINCT_MAX_CONE_COS` = 0.5) within `INSTINCT_HOMING_RANGE` (8 m) with clear world LOS (`CG.World`) becomes the locked target, showing `[LMB] EXECUTE` at bottom-center (never on the enemy's body). Clicking LMB while holding RMB plays `judge_fan_lock` and launches a `Player.kickLunge` home (`INSTINCT_HOMING_SPEED` 48 m/s, exact duration via `instinctLungeSeconds` with zero exit velocity to land inside `INSTINCT_HOMING_STOP` 1.65 m without overshoot, cap `INSTINCT_HOMING_MAX_TIME` 0.65 s, closing 8 m in ~0.13 s) that skips body-check (`enemies/contact.ts`) and shoves bystanders along the swept XZ segment aside laterally (`INSTINCT_BYSTANDER_RADIUS` 1.35 m, `INSTINCT_BYSTANDER_PUSH` 8.0 m/s, zero damage/cuts). On arrival (or immediate start if already close), `Executions.beginInstinct` starts the execution directly without requiring `player.state === 'ground'`, allowing mid-air or mid-dash starts.
- **Short vs long scene rule:** if any *other* executable soldier stands within 12 m (`shouldUseShortInstinctScene`), Instinct restricts selection to the short katana scenes (`SHORT_KATANA_SCENES`: `katanaStab`, `katanaRise`, `katanaSpin`) when available for that body; otherwise it picks normally across all allowed katana scenes.
- **Chaining:** holding RMB through an execution's finish unholsters the katana already `drawn` (0.02 s) so guard and Instinct resume immediately for the next target.
- **Factored `katanaDraw.ts` helpers:** `blendLine`, `copyLine`, `placeLeftOnMouth` and `blendPose` are exported from `scenes/katanaDraw.ts` and reused directly by `viewmodels/katanaIaido.ts` alongside `scenes/katanaShake.ts` so live sheath, draw slash, blood flick and sheathing share the exact execution geometry and motion curves.
- **Tests:** `executions/instinct.test.ts` (4).

## Bare-hand knife-hand through the chest + front kick (`spearHand`)

Branch `exec/spear-hand-3`. Bare-hand front execution (`bodies: ['stand', 'kneel']`, `weapons: 'any'`, excludes Brutes, Wardens and Snipers), `length: 2.40 s`, `killAt: 0.44 s`, `ragdollAt: 1.80 s`, `drawAt: 2.18 s`, `fov: 70`, `smooth: true`, framing `stand` (`dist: 0.62`, `aim: 'sternum'`, `drop: 0`) and `kneel` (`dist: 0.62`, `aim: 'sternum'`, `drop: 0.25`).

### Files

| File | What |
|---|---|
| `src/enemies/outpost/executions/scenes/spearHand.ts` | Scene, 12-moment key tables (victim, camera, steps, left/right hands), right-hand thrust/impale/retract and right-leg front-kick frame hooks, `KICK_KILL` directed cone burst, `clearExecLeg` in `hooks.end`/`abort`, `spearHandMetrics` |
| `src/enemies/outpost/executions/scenes/spearHand.test.ts` | Contract, key-table geometry, `LEG_POSES`, `armCheck` (`stand`/`kneel`), `warden`/`sniper` exclusion, live Outpost + Gore + leg solver simulation and mid-kick abort test |
| `src/weapons/viewmodels/legs.ts`, `rig.ts`, `src/core/gameplay.ts` | Execution leg override door (`poseExecLeg`, `clearExecLeg`, `SOLE`, `execOverride`) letting a scene pose the first-person right kick leg through the existing two-bone IK rig while keeping every ordinary kick untouched |
| `src/gore/gibCone.ts`, `src/gore/gibCone.test.ts`, `src/gore/index.ts` | Directed one-way gib cone (`GIB_CONES.execute_spearHand`, `coneThrow`, `coneLog`) so a front-kick gib throws every trunk piece, limb, rib, organ, slab, meat lump and gut away from the player in a tight forward cone without changing any blast burst |
| `src/gore/chestHole.ts`, `src/gore/chestHole.test.ts` | Dual-bore chest tunnel (`radius: 0.085`, `depth: 1.5`, `clearLobeRadius * 2 = 0.13175 m`), rear blood spurts, front/back pouring streams, live `queryRay` bore LOS check |
| `src/characters/anatomy/open.ts`, `open.test.ts`, `interior.ts`, `Character.ts`, `contracts.ts` | Per-body `cleanBores(on)` switch (`+0.25` in `OP2_OPEN.x`) discarding interior muscle strands past bone depth on marked bodies only |
| `src/enemies/outpost/executions/armCheck.ts`, `tools/scripts/exec-measure.mjs` | Supports `posed` pre-set kneeling posture; exposes `spearHandMetrics` in live measurements (`tools/scripts/spear-hand-look.mjs` removed) |

### Motion, kick and gore

- **Beats:** grab right shoulder (180 ms) → pull to feet / knife-hand load (340–380 ms) → straight 60 ms knife-hand thrust to sternum (440 ms, `contact`: dual chest bore, plate burst, rear blood spurts, kill; 0–560 ms untouched from round 2) → 120 ms impalement & chest-to-chest haul-in with camera `free: 1` and 20 cm left step (560–780 ms, `deep` + `coat`, bloody right hand sticking past his back) → straight rip-out on the entry line (780–896 ms), left-hand chest push-off (896–960 ms) while stepping back 85 cm (`z = -1.20` at 1400 ms) → dazed stagger backwards with open chest hole centred on screen (960–1700 ms, alternating two-foot stagger, fingertip drips 920–1700 ms) → quiet coil (1400–1620 ms) → step-in (+35 cm) and high right-knee chamber (1620–1710 ms) → snapping 90 ms straight front kick (`1800 ms`, `kick`: sole squarely on the chest hole, camera punch, `KICK_KILL` directed cone burst via `Gore.gib` with `source: 'execute_spearHand'`, zero ragdoll left standing) → 12 cm follow-through (`1850 ms`) and smooth leg return (`2020 ms`) / camera settle (`2400 ms`).

### Measured (`exec-measure.mjs`, `EXEC_TIMING=0`, Trooper, 1440×900)

| Check | Limit | Stand | Kneel |
|---|---|---|---|
| 1. `victimStill` | `< 0.15 s` | 0.032 s | 0.016 s |
| 2a / 2b / 2c. Thrust travel / dev / screen height | `>= 0.26 m` / `<= 3°` / `>= 20%` | 0.306 m / 0.00° / 29.78% | 0.269 m / 0.00° / 32.73% |
| 2d. Depth at DEEP (tip past sternum / palm past back) | `0.53±0.02 m` / `>= 0.09 m` | 0.530 m / 0.109 m | 0.530 m / 0.109 m |
| 3 / 4a. Wrist share / wrist roll | `<= 30%` / `<= 5°` | 6.59% / 0.00° | 11.71% / 0.00° |
| 4b. Wrist bend `wristL` / `wristR` | `<= 40°` | 24.7° / 27.1° | 24.6° / 27.1° |
| 5a / 5b. Contact err / `contactErrL` | `<= 4 cm` / `<= 2 cm` | 1.39 cm / 1.57 cm | 1.41 cm / 1.48 cm |
| 6a / 6b / 6c. Chest dist / head in cam / `camNearest` | `<= 0.32 m` / `>= 0.20 R, <= 0.15 ahead` / `>= 0.22 m` | 0.297 m / 0.400 R, 0.033 ahead / 0.309 m | 0.250 m / 0.287 R, -0.086 ahead / 0.249 m |
| 6d / 6e. Deep palm (600–780 ms) / `deepHandHidden` | X 55–88, Y 58–82 / `false` | X 62.6–72.7, Y 61.8–67.5 / false | X 75.5–87.6, Y 63.4–74.4 / false |
| 7a / 7b. Hold depth err / `PULL - DEEP` | `<= 0.01 m` / `0.22 s` | 0.000 m / 0.22 s | 0.000 m / 0.22 s |
| 7c / 7d / 7e. Rip rose & out / let-go dist / eye-sternum 1000 | `false`, `<= 0.936 s` / `>= 0.20 m` growing / `>= 0.75 m` | false, 0.896 s / 0.316→0.388 m / 0.888 m | false, 0.896 s / 0.258→0.329 m / 0.823 m |
| 8. Weight (`maxHipsRiseM` / unsupported / maxHop / maxAnkle) | `<= 2 cm` (`<= 3 cm` kneel) / `0` / `<= 0.06 s` / `<= 0.20 m` | +1.33 cm / 0 / 0.032 s / 0.148 m | +1.87 cm / 0 / 0.032 s / 0.148 m |
| 8b. Stagger steps (960–1500 ms) / feet travel | both feet lift / `>= 0.30 m` | both / 0.656 m | both / 0.656 m |
| 9a / 9b. `pull >= 0` / yaw at 1700–1800 ms | `>= 0` / `0` | min 0.00 / 0, 0 | min 0.00 / 0, 0 |
| 10a. Cam rate / accel 440–780 ms | `<= 60°/s` / `<= 3000°/s²` | 35.8°/s / 1823°/s² | 35.8°/s / 1823°/s² |
| 10b. Cam rate / accel 780–1000 ms | `<= 260°/s` / `<= 8000°/s²` | 167.1°/s / 4613°/s² | 226.2°/s / 4773°/s² |
| 10c. Cam rate / accel 1000–1800 ms | `<= 170°/s` / `<= 4500°/s²` | 113.5°/s / 2600°/s² | 126.4°/s / 2792°/s² |
| 10d. Cam rate / accel 1800–2400 ms | `<= 80°/s` / `<= 3000°/s²` | 43.1°/s / 944°/s² | 45.7°/s / 970°/s² |
| 11a / 11b / 11c. Look-down 1000 / 1100 / settle 2360 | `<= 26°` / `<= 20°` / `<= 3°` | 21.4° / 16.5° / 0.39° | 23.3° / 17.9° / 0.41° |
| 11d / 11e. Daze sternum (1000–1800) / min eye height | X 47–53, Y 47–55 / `>= 1.45 m` | X 48.8–50.0, Y 49.7–52.9 / 1.490 m | X 48.8–50.1, Y 49.6–52.9 / 1.490 m |
| 12a / 12b / 12c. Step back / coil move / step in | `>= 0.80 m` / `< 0.01 m` / `>= 0.30 m` | 0.850 m / 0.000 m / 0.349 m | 0.850 m / 0.000 m / 0.349 m |
| 12d / 12e / 12f. Chamber knee rise & thigh / screen / bend | `>= 0.20 m`, `>= 25°` / X 58–70, Y 66–80 / `70–95°` | 0.291 m, 41.3° / (63.7, 73.3) / 81.6° | 0.285 m, 40.3° / (63.7, 73.3) / 81.6° |
| 12g / 12h. Kick sole travel & dev / monotonic & last speed | `>= 0.45 m`, `<= 3°` / rising, `>= 6 m/s` | 0.545 m, 1.07° / rising, 7.95 m/s | 0.511 m, 1.16° / rising, 7.46 m/s |
| 12i / 12j / 12k. Contact knee / sole err / sternum screen | `>= 155°` / `<= 4 cm` / X 47–53, Y 49–57 | 160.1° / 0.0002 cm / (49.9, 52.9) | 160.1° / 0.0002 cm / (49.9, 52.9) |
| 12l / 12m. Follow-through past K1 / sole level & across | `0.12±0.01 m`, no pull-back / `<= 20°`, `<= 20°` | 0.120 m, false / 14.0°, 10.0° | 0.120 m, false / 13.1°, 10.3° |
| 12n / 12o / 12p. Contact knee screen / hip off bottom / roll | X 50–60, Y 62–78 / `>= 102%` / `<= 25°` | (55.0, 70.7) / 104.5% / 8.6° | (55.7, 72.9) / 114.5% / 8.6° |
| 13 / 16. `armEndSeen` / hole dia, bleeding, plates | `false` / `>= 0.13 m`, both, `>= 1` | false / 0.132 m, both, 1 | false / 0.132 m, both, 1 |
| 14a–14f. Cone pieces / limbs / slowest & widest / err / empty / trunk | `>= 30` / `5` / `>= 4 m/s`, `<= 0.70 rad` / `<= 3°` / `true` / `6` | 37 / 5 / 6.04 m/s, 0.518 rad / 0.00° / true / 6 | 37 / 5 / 6.20 m/s, 0.518 rad / 0.00° / true / 6 |

- **Other types & states (6c, 6e, 8, 12i, 12j, 14a–14c):** `cower` (`camNearest` 0.249 m, hidden false, rise +1.87 cm, unsupported 0, maxHop 0.032 s, maxAnkle 0.148 m, knee 160.1°, soleErr 0.0002 cm, 37 pieces / 5 limbs / slowest 5.48 m/s / widest 0.592 rad) and `panic` (`0.309 m`, false, +1.33 cm, 0, 0.032 s, 0.148 m, 160.1°, 0.0002 cm, 37 / 5 / 5.61 m/s / 0.518 rad) pass. `warden` (`scale 1.18`, `maxHop960_1800S = 0.208 s > 0.06 s`) and `sniper` (`scale 1.10`, `unsupportedFrames340_960 = 1 > 0`) fail Check 8 and are excluded in `spearHand.allowed` alongside Brutes.
- **Wall check (`wall=1`):** `started: true`, `victimThroughWall: false`, `playerThroughWall: false` (the sandbox rear wall at `z = 6.6` leaves 0.33 m clearance behind the player's capsule at peak `-1.20 m` step-back from framing `z = 4.62`; victim stays at `pull >= 0` in front of his rear wall at `z = 3.4`; gib cone blasts cleanly into the wall).
- **Arm check (`tools/arm-check.mjs`):** 0 violations on both `stand` (worst wrist R 27° / L 25°) and `kneel` (worst wrist R 27° / L 26°); 0 sleeve ends on screen.




## The face thrust and half-decapitation (`scenes/katanaFace.ts`, 2026-12-07)

The owner's spec: thrust straight through the face, blade vertical with the edge down, about a third of it out the back of the
skull; twist it sideways, wrenching the head; slash out through the side of the neck, a half-decapitation. "Swift, brutal,
and clinical." Built by Claude Sonnet 5.5 alone, as the owner's model test. Katana only, `stand` and `kneel`, 2.07 s.

**Round 2 (owner, 2026-12-07): straight on.** Round 1 turned him 35 degrees and thrust from the right so the point showed
behind his head. Not wanted: "the enemy will be standing straight in front of him. And he stabs straight forward like a
thrust." He now stands square, the blade lies in the middle plane, and neither the look nor the lunge slants
(`katanaFace.test.ts`, "is straight on"). The point out the back is hidden behind his head, which is accepted.

**Round 3 (owner, 2026-12-07): one swipe.** "The slash out of his head is stuttery and slow. It needs to be swift. In one fluid
motion... an arcing swipe out of his head." Round 2's exit was four moves (the edge laid over, a drop, a dead stop, a sweep).
It is now one curve of the hands, 0.12 s, one build of speed and one run down (`katanaFace.test.ts`, "swipes out in one swift
motion"). Everything else the owner called perfect and is unchanged.

**Times.** Load 0.04 to 0.30 (middle, low, point 4 cm off the visor) · still to 0.44 · thrust 0.44 to 0.54 (fatal 0.46) · held ·
twist 0.74 to 0.84 · **swipe 0.90 to 1.02** (the edge winds into it from 0.835), head half off 0.95 · stands with it hanging ·
drops 1.36 · blood shake 1.42 to 2.07.

**How it is made.**

- The blade is placed from his face: one line square into it (`thrustDir`), rising 15 degrees (`RISE`; flatter and the fists
  cover his face). Only depth and roll are timed. The thrust runs on one straight line, then follows the live face.
- The lunge (`steps`, 0.37 m) and the eye's rise (`camera.drop`) use the thrust's own curve, and the arms extend 0.23 m.
- **The right hand re-grips once** (`turnAt`), for the twist: straight ahead, it can hold an edge-down blade only turned on
  the hilt and an edge-out one only the plain way. It keeps that hold through the swipe and the shake.
- The head is wrenched **about the blade**: turned on the neck and head bones in `hooks.frame`, then slid back on its neck so
  the entry stays put (`ON_BLADE`). The head bone's position is restored in `end` and `abort` (rigs are pooled).
- **The swipe** is one cubic curve of the hands (`CUT_PATH`): off down, round without a corner, out wide on the left, with a
  smoothstep timing. The part of the blade that was in his head clears the side of the neck about 10 cm under where it went in.
  The edge turns to lead it as the arm starts (`WIND_IN`): no separate aiming beat.
- Dead ends, for the next builder: a flat sideways cut left through the cheek; moving straight down slid along the rising
  blade's own length; turning only the blade out ended it behind his body, where the occluder hides it; a cut then a sweep read
  as a stutter.
- Four stab slots down the side of the face are made just before the head leaves, so they go with it.
- No plate burst: the helmet stays on.

**Half a decapitation** (`gore/hang.ts`, `Gore.severHanging`, `SceneApi.halfSever(intact)`). The head is severed as usual,
then ball-jointed to the trunk at the side of the neck left whole. A drive lays it over 66 degrees onto that shoulder for
1.5 s, then only the joint and its weight hold it. Without the drive it swung down inside the chest; past about 70 degrees it
sinks into the shoulder armour. Before his death the joint is to the world. A hanging head never freezes by itself: it freezes
and wakes with its body. Single player only. Reusable by any scene.

**Measured** (Trooper, standing and kneeling): arm check clean; live right wrist at most 46 degrees (at the start of the
swipe); point 2.3 degrees off its line and edge 14 (limit 15); the hands travel 0.47 m in the swipe; point to the face at
contact 1.4 cm; never still more than 0.05 s; no sleeve end. **Blade roll outside turns reads 6.4 to 6.8 (aimed under 5)**,
nearly all of it in the shared blood shake's flick as the core levels the look; the swipe itself adds 0.5.

**Known.** **On a Brute or a Warden the hands end up squarely over his face** at full depth: they are taller than the player,
and no tilt of the blade clears it (the owner to say whether this scene should skip them; they are allowed until then). The
thrust and the cut are 3 to 6 frames each at 60 a second. The long neck spurt is gore's own stump artery. Tests:
`scenes/katanaFace.test.ts`, `gore/hang.test.ts`.

## The hilt bash and draw cut (`scenes/katanaBash.ts`, 2026-12-08)

The owner's spec: "Setup: Sword begins sheathed. Impact: Sharp hilt bash straight to the opponent's face; the enemy staggers
back. Finish: Clean draw cut straight through the staggered enemy for the kill." Standing and kneeling, the katana only, a
whole head, 2.03 s. Built by Sonnet alone as an owner test of its animation.

### Times (seconds from the tap)

| time | what |
|---|---|
| 0 to 0.26 | from the game's own sheathed carry (`HIP`), the handle swung up until its end points at his face |
| 0.30 to 0.38 | **the bash**: both hands and a 0.36 m lunge on one curve; the pommel lands on the mask. The blade stays in the sheath |
| 0.38 to 0.72 | his head snaps back, blood on the mask; he goes back 0.45 m (his left hand to his face); the sword comes down to the left hip |
| 0.76 / 0.78 | The player steps in as the thumb pushes the guard out. His shoulders roll and his hands fall. |
| 0.86 to 1.09 | **the draw cut**: one curve, one build of speed and one run down; on him at 0.985, he parts from 1.05 |
| 1.11 | the sword arm comes down and out to the right, off him |
| 1.38 to 2.03 | the blood shake |

### How it is made

- The sword is placed as a **line** (katanaDraw's `Line`), so the bash is the sheath sliding along itself with the hands on it.
  The line is aimed at his face every frame (`head` + `FACE`), turned only by the shortest way so it never rolls.
- The draw and the cut are one parameter, `along(t)`. While the blade is in the sheath, the sheath is placed **from the
  blade** (`sheathFor`, `sheathLine` run backwards).
- The cut is a **rising diagonal** (`CUT.slant` 52 degrees, lower left to upper right). A level draw cut cannot be held by
  these arms: with the plain grip the right wrist bends 130 to 170 degrees once the blade passes straight ahead, and the
  turned grip cannot hold the sheathed sword at the hip.
- Taller men are cut lower on their body (`fitCut`), at about the same height off the floor.
- The animator keeps driving the body through the stagger. The scene requests the split 52 ms before
  contact. The hands follow the live chest plane until impact. A catch step can take a foot beyond
  the 2 cm tolerance, in which case the slice uses the latest pose and rebuilds at contact.
- A drawn sword at the tap drops away as in the other katana scenes and the sheathed one comes up from below.

### What it added to the engine (opt-in)

- `ExecScene.sheathed`: the arms' camera goes to the scene's field of view with the glide and not with a snap at 0.18 s.
- `ExecScene.roomBehind` (`place.ts` `roomBehind`): his backward `pull` is held to the room behind him.
- `viewmodel.holster(0)` puts the gun away at once; the loose katana is never drawn while the sheath state is `sheathed`
  (before, it rose into view for the last 0.15 s of a scene that began sheathed).

### Measured (live; Trooper standing and kneeling unless named)

Edge lead 9.6 degrees; worst wrist 34 left, 32 right (Brute 41 / 39, Warden 34 / 42); blade roll 1.8 / 1.7; he never reads as
frozen (0.03 / 0.02 s, Riot 0.11); one kill, no damage, no sleeve end, nothing through a wall; he goes back 0.45 m, 0.25 m with
a wall 0.6 m behind him; the cut worked out ahead is taken (kill frame about 60 ms, as other katana scenes). The live contact
number (`muzzleGap`) reads 11 to 16 cm only because the point crosses 70 cm in one 60 Hz frame there; the scene test puts it
within 2.5 cm at 240 Hz. Arm check clean on both bodies, Sniper and Warden; on the Brute's stand-in the right wrist reaches 51
degrees (limit 50) at the end of the cut.

**Known.** The right fist hides most of the handle at the moment of the bash. The sword arm covers part of the right of the
screen just after the cut. The armour plate on his chest bursts with gore's usual white ring as the halves part. Tests:
`scenes/katanaBash.test.ts`.

## The overhead cleave and spine-brace bisection (`scenes/katanaBisect.ts`, 2026-12-08)

The owner's spec: a vertical overhead slash from the top of the head to the sternum; a brief pause as the head and upper body
begin to split; the dominant hand stays on the hilt while the off-hand palm drives the blade down through the torso and out
through the groin; he holds together while it does, and once the blade is withdrawn and the player steps back, all of him
peels apart. Built by Claude Sonnet 5.5 alone, as the owner's model test. Katana only, `stand` and `kneel`, 2.3 s (`long`),
any whole head (Brutes too).

**The slam (owner's one change, 2026-12-08).** First built as a palm laid on the back of the blade, pushing it down slowly.
The owner: "instead of just the side soft push, it should be like a palm strike on the spine of the sword that suddenly
pushes, like slams the blade through. Instead of a slow push that slowly saws through."

The sword appears at 0.042 s. The hands rise until 0.231 s and finish loading at 0.261 s.
The tip arcs forward over the hands, reaches the crown at 0.44 s and stops at the sternum at 0.49 s.
The left hand leaves the hilt at 0.70 s, loads until 0.85 s and strikes from 0.93 to 1.00 s.
The second stroke ends at 1.083 s. The blade withdraws at 1.28 s and the player steps back.
The halves separate at 1.47 s. The shake starts at 1.65 s and control returns at 2.30 s.

**How it is made.**

- **The cut is real from the stop** (`KillSpec.cleave`, `gore/cleave.ts`): the kill slices him on the middle plane and gore
  holds both halves exactly where he stood. The scene opens them by hand every frame (`CleaveHold.open`: a bend from the
  cut's low end up to the crown, each cut face turned to the front), shivers them, and makes them the arms' occluder so the
  blade is inside him. `partCleave` lets them go: they tip out about their feet for 0.46 s, then go over to ragdolls, with
  the peel's fountain, organs and gut out of the middle. Plates and helmet the plane crosses are split with him, not burst.
- **The cut's low end is taken from the blade before the halves are opened** on each frame. The other way round it trails by
  a frame, which on a 0.1 s stroke is some 10 cm.
- The blade is placed in **his** frame (`man`: his head, sternum and hips heights, his front and left), by guard and angle.
  The cutting part is keyed to the crown, face and sternum; the slam runs from there to under the groin.
- The player stands 1.065 m away, 2 cm left of centre. The 80° view shows the lower glove releasing at the bottom of
  the frame. The camera pitches up by as much as 0.085 radians during the hold to keep taller helmets in view.
- The right hand uses `gripRchop` by the guard and the left uses `gripLchop` near the pommel.
  Both thumbs face the guard. The first finger joints curl down around opposite sides of the hilt.
  The right hand holds through the closing flick. The left hand releases from the lower grip for the palm slam.
- `overheadGrip` brings the shoulders up and in. The forearms slope up to the fists at the top of the swing and
  at the stop. The right elbow stays down while the left hand comes off the grip.
  The rig distributes the glove roll along the forearm. The left shoulder settles as the hand opens.
  The point goes behind the hands at 122° above level and rotates through 108° to the crown.
  The guard follows a rounded path around the face and the edge carries its speed through contact.
- During the wind-up (`COCK`) the left hand goes round the outside of the blade to 28.2 cm above its place on the spine, 12 cm
  back and 18 cm to the player's left, palm turned down at the blade, fingers up. It keeps drawing back 1.5 cm through the
  held 80 ms.
- The palm accelerates over 70 ms and lands flat, 1.2 cm past the spine (`HEEL`) and 15 cm from the guard.
  It slides back to 3 cm from the guard as the arm follows through.
- **The stroke** (`slamU`): no ease in. It leaves at 1.2 times its mean speed (7.6 m/s standing, 6.1 kneeling), loses a
  little on the way and stops dead, 64 cm down (51 kneeling). One speed peak, nothing moving before the hit.
- The guard stays 3.9 cm off centre during the second stroke. The edge stays centred.
- **The view** follows the left hand slightly as it releases, then trails the downward stroke and settles looking
  down on the blade (further down for a tall man, `TALL_DOWN`).
- **The impact:** a nod and shake of the view and a 4 degree FOV punch at contact, both halves rocked back 1.3 degrees and
  down 1.8 cm (`JOLT`), the katana's trail on the stroke. Sound on the contact frame: `kick_impact` (pitched down),
  `stomp_sub`, `flesh_tear` and `katana_split_full`; nothing else until the blade is drawn out. Blood bursts along the whole
  stroke and out of the groin as the edge leaves. The energy blade: no wet sounds, no blood, few sparks (a burst for each
  spurt of blood whited him out). No slow motion.
- **A man taller than the player** (Brute, Warden): the look rises on its toes by up to 0.5 m for the chop, less by the end of
  the stroke (`tall`, read at 0.18 s once he is in his pose). Without it the chop had to go up first.
- Preparation starts at 0.21 s during the lift so the geometry work can finish ahead of the downswing.
  Splitting the plates and compiling the shaders in advance saves work at impact (especially on
  the kill frame). The cleave takes a precut with up to 4.5 cm of drift and 3 cm of plane (a big man's shiver).

**Measured** (Trooper, standing / kneeling; `exec-measure.mjs`): length 2.3, one kill, no damage; right wrist 29 / 28, left
18 / 18 degrees; edge within 8.4 / 8.4 in the chop and 5.0 / 2.9 in the slam; cut plane against swept plane 6.9 / 6.9; left
palm on its grip 0.00 cm; never still more than 0.05 s; no sleeve end; nearest 1.0 m; worst frame 38 / 35 ms. Blade roll
outside turns 6.1 / 5.7, of which the scene's own is 1.5 / 1.1 and the rest the shared shake's flick. Arm check clean on
Trooper, Brute, Warden, Riot and Sniper, standing and kneeling (edge in the slam within 14 degrees on the worst, the Brute).

**Still wrong.**

- **The energy blade's burn shows the whole cut from the chop**, down to the groin, before the slam gets there: `sear.ts`
  glows every point within 4.5 cm of the cut plane. Fix: a height limit uniform on the seam, default off, set to the cut's
  low end while he hangs.
- The chest plate's split shows down to its lower edge before the blade gets there.
- Overhead, both forearms cross the lower middle of the picture for about a tenth of a second and cover much of his chest.
- The left hand crosses in front of his face on its way up (about 0.75 to 0.80), and cocked it covers some of the left half of
  his split head.
- At the bottom the hands are at the bottom edge of the screen and the right hand mostly under it.
- Kneeling, the kill frame washes out: the engine's own effect, the rising split does it too.

Tests: `scenes/katanaBisect.test.ts`, `gore/cleave.test.ts`.

## The throat pierce and upward Y-split (`scenes/katanaYSplit.ts`, 2026-12-08)

The owner's spec, word for word: "Piercing stab straight into the throat. Brief pause as the throat opens up and starts
bleeding (similar to the disarm animation). Twist the blade upward and slash straight up out through the top of the head,
splitting it open in a Y so it peels apart like a banana. Player steps back; the enemy drops to their knees, then ragdolls and
keels over." Built by Claude Sonnet 5.5 alone, as the owner's model test. Katana only, `stand` and `kneel` (a surrendered man
is the commonest target of F; on him "drops to their knees" is a sag where he already is), any whole head, 1.99 s. Brutes too,
by the standing rule.

**Times.** Shown 0.14 (any sooner and the player's own katana is still on screen) · load 0.14 to 0.30, still to 0.36 · thrust
0.36 to 0.45, fatal 0.376 · the pause 0.45 to 0.80: the throat gapes from 0.50, a gash and the disarm's pulsing spray, a
second squirt at 0.70 · twist 0.80 to 0.90 · **stroke 0.90 to 1.02**, the head parts at 0.93 · blade carried off right
1.04 to 1.12 · step back 1.06 to 1.40 · knees give 1.20, land 1.40 · blood shake 1.34 to 1.99 · limp 1.62 (the ragdoll) ·
free 1.99 · the halves stay the scene's to 2.89 (`tail`).

**How it is made.**

- The blade is placed from his throat: one line into it, rising 12 degrees. Only depth and roll are timed. It goes 43 cm past
  the front of the neck, with a 20 cm lunge, so the arms extend 24 cm on screen.
- **Grips.** In with the edge to the player's right (right hand turned on the hilt, left on `gripLturn`); in the twist the
  right hand rolls round to the plain grip and the edge comes straight up. The hold of the rising split from there on.
- **The stroke** is a lift of the hands (40 cm on a Trooper, 15 cm back toward the player) with the point swinging from 12 to
  44 degrees above level, on one smoothstep: all in his middle plane, so nothing drifts sideways and the edge leads.
- **Taller men** (`TALL`, fitted from his throat's height as the blade is loaded): the thrust rises up to 28 degrees and the
  stroke lifts less, so the hands never go high enough to show the cut end of a sleeve.
- **After the stroke** the blade is carried off to the right (the shortest turn, no roll) so nothing is between the eye and
  him. The look is left tipped down at the end: the core eases its aim level after the kill, and the fall would be lost.
- **The halves** (`gore/ysplit.ts`, `SceneApi.headSplit`) are his own head and what he wears on it, cut down his middle: see
  `gore.md`. The scene opens them on `peel` (a slit at the cut, half open at 0.17 s, full by 0.3, a little over and back), bobs
  them as the knees land, and folds a half back only if it would go into the floor.

**Chosen by the builder, not given by the owner.** Edge sideways going in (so the twist is a quarter turn); the gaping wound
at the throat; the pumping stops when the head parts (it drew long red cables from between the halves); the step back (65 cm
from the end of the lunge); he keels to his left; the energy blade gives seared faces with a hot edge and no blood, and
burns him away at the ragdoll as every energy katana kill does.

**Measured** (Trooper, live, standing / kneeling): arm check clean on both; wrists L 26 / 28, R 37 / 39 degrees (any frame);
stroke's edge lead 14.0, thrust's point 2.2 (limit 15); blade roll outside turns 2.3 / 2.4; never still 0.03 s; point to
throat at contact 1.4 cm; nearest the camera 0.94 / 0.89 m; one kill, no damage; no sleeve end on Trooper, Brute, Warden,
Riot, Sniper; walls: nothing through.

**Known.** The stroke itself is behind the player's own hands (two hands going straight up through the middle of the view):
the split is seen from 1.07 s as they clear. On a Brute or Warden the hands cover much of the throat in the stab. A man
behind a riot shield stands still for 0.19 s as the scene begins (every katana scene's does: the face thrust 0.22). The kneeling
body ends soaked red all over, as the disarm's does. He falls forward and to his side more than purely sideways, and ends
partly behind the player's sheathed katana. Tests: `scenes/katanaYSplit.test.ts`, `gore/ysplit.test.ts`.

## The head chop (`scenes/headChop.ts`, 2026-12-08)

The owner: a vicious karate chop straight down the middle of his head; not a clean slice, a jagged U-shaped canyon burrowed
from the crown to about the tongue; the two halves banana-peel outward from the jaw, flopping like cloth; blood shoots out,
brains fall out, he falls over; a steady camera on the action. (An earlier draft by another builder was rejected as "like an
autopsy saw cut, with stiff hinges"; this one was built from the owner's words alone.) The head is gore's
(`gore/headCanyon.ts`, docs/notes/gore.md "The head canyon"); the scene file is the hands, the camera and his body.

Bare hands, any weapon but the katana, standing and kneeling men (so cowering and panicked too), every soldier type with
his head on, Brutes included. The scene runs for 1.88 s (`long`, `smooth`) at a 76° field of view.
The player stands 0.55 m away and lowers the eye 0.26 m for kneeling targets. Single player only.

| Time (s) | Action |
|---|---|
| 0.00–0.15 | The left hand takes the collar as the right hand rises. The incremental head build starts at 0.10. |
| 0.15–0.295 | The right palm reaches 56 cm above eye level, almost directly over the crown. |
| 0.295–0.35 | The hand accelerates into contact. The impact sounds, helmet split and fatal beat coincide. |
| 0.35–0.40 | The hand drives through to full depth as the head snaps down and the left hand releases. |
| 0.40–0.475 | The hand stays planted at full depth for 75 ms. The halves open at 0.44 while the camera holds steady. |
| 0.475–0.635 | The palm slides down toward the player and sweeps out to the right. The knees give at 0.50. The fingers stay flat until the palm leaves the frame. |
| 0.635–1.02 | The body recoils once, then folds forward. |
| 1.02–1.88 | The ragdoll takes over as the player steps back 0.76 m. The gun comes up at 1.68. |

- `strike` uses `u ** 2.4` to accelerate into contact. The palm covers 70% of the remaining depth in the next 25 ms.
  `hooks.frame` measures the drawn palm between `OVER` and `SUNK` to drive `canyon.carve`. The hand follows the head during the pause. The game clock runs at full speed.
- The camera frames the head during the lift, then locks its bearing (`free: 1`) before contact. A smooth pitch track
  follows the action down. Eye height tracks the fall with 60 ms of smoothing. The scene adds no shake, kick or FOV punch.
- **The topple** is the kill's own light push down and forward (a push back whips the head over and hides it), a small
  fling, and in `hooks.killed` two thrusts: chest and head. He lands on his front with the open head toward the player.
- A sharp `bone_crack` starts at contact. The recorded `exec_spear_upper_break` peaks about 55 ms later alongside
  `bone_snap` at full depth. A lower crack marks the split during the hold. The wet layers sit lower in the mix,
  and the scene leaves the slosh sounds to the physics simulation.

Earlier sandbox measurements (`exec-measure`, Trooper standing / kneeling, Brute, step up, wall) recorded one kill, nearest part
of him to the camera 0.36 to 0.45 m, right wrist at most 21 degrees, left 25, no sleeve end, no player damage, nothing
through a wall. Needs 0.76 m clear behind the player (`steps`), else it is not offered.

The 2026-12-11 revision keeps the high wind-up from the second version and brings contact forward from 540 to 350 ms.
The posed arm test samples the palm at 240 Hz and checks for a contact speed above 15 m/s, a continuous downward exit
and a steady camera bearing on both standing and kneeling targets.

Known: the forearm covers half his face for about 0.1 s as the hand lands. The thin red line to one side after the opening
is gore's own artery rope. With a step up, the handoff jump reads 8 cm (about 4 elsewhere). A Warden's tall hood splits into
two long tatters. Tests: `scenes/headChop.test.ts`, `gore/headCanyon.test.ts`.

## Highland Claymore finishers

Tap F on an eligible soldier with the Claymore (`greatsword`) equipped. The usual picker excludes the last move when
another fits. The rear takedown and aerial pools keep their existing rules.

| Scene | Target | Length | Action |
|---|---|---|---|
| `claymoreCrownfall` | Standing or kneeling | 1.31 s | Overhead cleave that opens the two halves around a hinge |
| `claymoreUndertow` | Standing or kneeling | 1.15 s | Low rising diagonal that lifts the upper half |
| `claymoreReaper` | Standing or kneeling | 1.44 s | Shoulder cut into a return sweep across the neck |
| `claymoreSaltire` | Standing or kneeling | 1.51 s | First diagonal leaves a seam, second opens both cuts |
| `claymoreBreaker` | Standing or kneeling | 1.49 s | Flat strike to the helmet into a waist-high sweep |
| `claymoreMillwheel` | Standing or kneeling | 1.71 s | Two shoulder cuts into a descending split |
| `claymoreAnvil` | Floored or downed | 1.14 s | Overhead slam onto the head |
| `claymoreStake` | Floored or downed | 1.36 s | Plunge, twist, pull and flick |

`scenes/claymore.ts` defines the moves. Each stroke uses the same target and plane for the arc, slash effect and cut.
`scenes/claymoreArc.ts` tracks the target during the wind-up and locks the arc before release. The hands lead the
point into the hit. Each swing accelerates for 65 to 105 ms, runs through contact at full speed and brakes
over the remaining arc. The last swing settles with a small rebound. Reaper and Millwheel carry their speed
into the next wind-up and use the second edge on the return swing.
`scenes/claymoreStake.ts` clips the point at the chest surface until the blade comes free.

For a repeatable playtest, load `/?sandbox=executions&weapon=greatsword&exec=claymoreMillwheel&state=stand` and
call `window.__exec.play()` once `window.__exec.ready` is true. Substitute any scene above and a supported state
(`stand`, `kneel`, `floor` or `downed`). Run `node tools/arm-check.mjs claymoreMillwheel` for the hand and blade measurements.


## The whip snap (`scenes/whipSnap.ts`, 2026-12-08)

The owner's idea: only from behind a man crawling on his stomach, grab one leg, swing him out to the side so his body curls
like a wet towel being whipped; at the crack his whole body gibs off his bones, flying flat the way of the snap; the held leg,
with its meat, stays on a bare pelvis with a piece of spine; the other leg goes; the leftover is thrown to the other side.
Bare right hand only. Damage source `execute_whipSnap`. Single player, tap F, no slow motion or hit-stop. No new sounds: catalog ids only.

**Who.** `floor` bodies only (floored or crawling prone, never a `downed` ragdoll), with `PickFacts.behind` (the rear
takedown's cone, 125 degrees and more off his heading) and `PickFacts.legs` (both legs whole, hip to foot), never with the
katana out. Weight 2 against the floor pistol, floor knife (1 each) and stomp (1.6): 36 percent on a first pick from behind.
All types, Brutes and Wardens included. A floored man faces the way
he crawls (or the player while he shoots), so this plays on one crawling away or busy elsewhere.

**Length 2.25 s** (`long`), field of view 80, framing 1.58 m back from his place at a 1.85 m man (times his height for a taller
one), the eye 0.9 m low at the grab.

| t (s) | Player | Him | Sound, camera |
|---|---|---|---|
| 0.02 to 0.22 | right hand down to his right ankle | squared up straight, face down, heading away | down on one knee |
| 0.22 | the hand shuts on his shin above the boot | | `exec_spear_grab`, `gear_rustle` |
| 0.34 | dragged back and up | elbows leave the floor last | `exec_spear_pull`, `vox_scream` |
| 0.59 to 0.705 | standing, hauled up and wound to the left | hangs off the floor, trailing to the right | the look goes level and left |
| 0.85 | the hand crosses to the right | curled back behind it to the left (a C) | `spade_swing` |
| 0.935 to 0.992 | out on the right | the curl runs out along him | `kick_swing` |
| 1.055 | **the snap**: the hand jerked back, stopped dead | straight out to the right; he bursts | `bullet_crack` low, `exec_neck_snap`, `bone_snap`, `flesh_tear`, `torso_gib`; shake 0.48, kick, FOV punch |
| 1.13 to 1.26 | the leftover swings back under the fist | | the view comes back left |
| 1.43 to 1.56 | held up: leg, bare pelvis, spine | | looking down at it; `gib_rain`, drips |
| 1.68 | drawn right | | `club_swing` |
| 1.80 | **thrown to the left**, 7.2 m/s | a loose limb from here | |
| 2.055 / 2.25 | gun back / free | | level by the end |

### How it is made

- **His body is the table's, not his animation's** (`scenes/whipSnapBody.ts`). From the grab on, every bone is laid each frame
  from the held ankle outward: for each part a bearing and a climb in the player's frame, one smooth curve through
  `BODY_KEYS`. Hands and the free foot are turned up where they would go through the floor (`clearFloor`).
- **Before the grab he is squared up** into the first key (blended from his live animation), because a floored man's legs can
  lie 40 degrees off his heading, which twisted the grabbing arm to 118 degrees.
- **The hand leads**: the grip is keyed in the player's frame, the right hand is put round the shin there, and his ankle is
  7.5 cm up the leg from it. One hand; the left is not in the scene.
- **The leftover** (`src/gore/whipSnap.ts`, `gore.whip`; model `src/gore/whipSnapModel.ts`): the leg leaves him as a severed
  piece of his own skin and gear with a torn top, **held, not physical**; on it a bare pelvis (iliac wings, sockets, pubis,
  ischium, sacrum, the held side's thigh-bone ball and neck; the other socket empty and torn) and 7 vertebrae with the cord,
  the spine a verlet chain. At the throw it becomes an ordinary loose limb with a ball on the pelvis; the spine swings 3 s more.
  Under 12,000 triangles. Cut short with it in hand, it drops; cut short before the crack, there is none.
- **The burst**: the ordinary gib thrown one way (`gibCone.ts`, `execute_whipSnap`: 9 to 19 m/s, almost no climb, and
  `cloud: false`, so no standing red cloud hides the pieces), his head to pieces first (no mist), and strips of meat and bone
  from hips to head (`gore.whip.burst`). The gib skips the held leg because it has already gone; the other leg and both arms
  leave as whole limbs.
- **Engine, all opt-in** (`scene.ts`): `ExecScene.behind` (stand at his feet, he keeps his heading), `room` (lines that must be
  clear of walls, or it is not placed), `freeLevel` (the let-go look is level from the spot); `VictimPoint` `ankleL`/`ankleR`;
  `PickFacts.behind`/`legs`.

### Replaying the scene

Tests: `scenes/whipSnap.test.ts` (9). Test page: `/?sandbox=executions&exec=whipSnap&state=floor&behind=1`;
`tools/scripts/whip-snap-look.mjs` takes stills at its moments (`WS_AT`, `WS_SEAT` for a fixed outside camera). In play, the
cheat panel's execution row can force it; with no room to swing, a forced press does nothing.

### Limits

- The held boot is large in the view and covers part of him at moments of the lift and swing.
- The Warden rolls his hips during the lift to keep the hem below the camera. The individual robe panels can still fan out at the turn.
- Seen from behind, he bursts nearly along the line of the pieces' flight, so they look bunched for the first few frames.
- His feet and hands do not drag on the floor or react; nothing of him collides with the world while he is swung (the room
  lines only keep it out of walls).

## Aerial assassinations

Press Crouch above a soldier or from a ledge hang. The controller steers the dive. As the player crosses head height
inside the landing radius, `Executions.beginAirAssassinate` checks the path and takes over the last part of the descent.
Only eligible solo Outpost soldiers use `airTakedown`. Blocked paths, other targets and multiplayer keep the instant finish.

The player keeps the incoming heading. The equipped model disappears as the hands switch to the shiv.
The soldier keeps hold of his gun until the shoulder catch at 125 ms, then drops it down and to the side. The knees buckle,
the hips drop and the player follows the torso to the floor. A soldier facing the player lands on his back. One facing
away lands on his front. The left palm stays on the shoulder while the right hand drives the execution shiv down.
The strike, kill and landing coincide at 405 ms. At impact the shiv uses its locked pose and the incoming view
to test the worn plates and locate the entry on the skinned mesh. A short stab opens a bounded channel through
the clothing. A plate beyond the tip stays attached. A slam also shoves nearby soldiers once. The player can dash out
from impact or let the recovery play through 1.02 s. The equipped weapon regains both hands when the draw
starts at 860 ms, or immediately on a dash cancel.

`AirFall` samples the exact impact pose before the kill even when a frame crosses that time. The scene calls
`gore.handOver` with the body at rest against the floor so the standing animator cannot seed upward velocity.
The hands track the settling torso until release.

In the execution sandbox, open `/?sandbox=executions&state=air&exec=airTakedown&weapon=smg` and call
`window.__exec.play()` when `window.__exec.ready` is true. Use `behind=1` for a rear approach or `facing=1.45`
for an oblique one. Add `cam=side` to inspect the fall without the first-person arms.


## Furrow bayonet executions

Equip the Furrow with the bayonet fitted and tap **F** at the usual single-player prompt. Both stances use this set.
The player returns to the same stance after the scene. Holding **R** remains the stance switch. The picker avoids an
immediate repeat when another move is available. A plain Furrow keeps the regular execution pool and the stock finish
on a recovering enemy. Rear takedowns and aerial attacks keep their own rules.

| Scene | Target | Duration | Motion |
| --- | --- | ---: | --- |
| `furrowRam` | Standing or kneeling | 1.595 s | Battering Ram kicks the enemy clear. The chest wound sprays in flight |
| `furrowSwitchback` | Standing or kneeling | 2.10 s | Switchback returns high after a diagonal cut. The neck wound pulses through the fall and seizures |
| `furrowReap` | Standing or kneeling | 2.01 s | Harvest Time pulls the enemy forward. The rising buttplate crushes the face |
| `furrowLift` | Standing or kneeling | 1.80 s | Heave Ho launches the enemy with a shot that tears open the belly |
| `furrowCrosscut` | Standing or kneeling | 1.735 s | Crosscut loops the point up and around between two descending diagonals |
| `furrowTriple` | Standing or kneeling | 2.10 s | Triple Time links a quick jab and hook to a heavier final drive |
| `furrowTwist` | Standing or kneeling | 1.785 s | Corkscrew rolls the rifle sideways, twisting the head with it before the shot |
| `furrowPin` | Floored or downed | 1.48 s | Pinned holds the impact before rocking back |
| `furrowChop` | Floored or downed | 1.205 s | Break Ground follows a high lift with a descending chop |
| `furrowFours` | Rising on all fours | 1.72 s | Stay Down follows the paired collapse and pulls free before the handoff |

`scenes/furrow.ts` owns the camera, poses, cues and reward timing. `scenes/furrowMotion.ts` shares the live hook's
timing curve and locks each contact in world space. The paired get-up clip lives in `fours/blades.ts`. Both paths use
`viewmodels/models/furrowFinish.ts` for the second rifle, its attachments, the wrist targets and blade clipping.

Battering Ram, Harvest Time, Heave Ho and Corkscrew award the kill on the second beat. The shots use the execution
clock and effects. They leave the magazine alone and cannot hit a second enemy. Switchback keeps the enemy posed
until the blade comes free. The neck effect follows the ragdoll after the handoff.

Corkscrew uses `scenes/headWrench.ts` to distribute the turn between the neck and
head and keeps the contact near its original position. Corkscrew reapplies the final pose on the shot cue
because the normal hand solve runs after the kill. The supplied crack starts with the roll and peaks about 80 ms
later. All four roll sounds use `cutAt` on the shot beat. These cues bypass room reverb and belong to that run.
The scene stops them before the report or on interruption and skips any that a long frame has already passed.

To replay a move, use `/?sandbox=executions&exec=furrowLift&state=stand` and call `window.__exec.play()` once ready.
The sandbox fits the bayonet automatically for these scene IDs. Add `&furrowLong=1&furrowScope=1` to check the attachments.
Run `npm run anim -- arms furrowSwitchback kneel` for hand and edge checks.

## All-fours recovery scenes

The single-player F prompt follows the get-up animation's normalized time. A prone recovery
uses the all-fours pool from 0.16 through just before 0.66. A supine recovery skips this pool.
The physics struggle keeps its own pose until the animator takes over. Eligibility still uses
the same compromised-target check throughout recovery.

The game and the review renderer share the tracks in `src/enemies/outpost/executions/fours/`.
The player moves to a tested spot. The victim blends from the current pose, takes the localized
impact and completes the paired fall before physics resumes. At that point `gore.handOver` starts
the ragdoll at rest in the landed pose. Sampling the interrupted get-up here would turn the
difference between the two poses into a sudden launch. Blade withdrawals trigger a second burst
at the moving wound. The usual execution path owns input, rewards, kill credit and cleanup.

| Scene | Equipment | Impact | Release |
| --- | --- | ---: | ---: |
| `foursFace` | Kick | 0.50 s | 1.20 s |
| `foursStock` | Stocked long gun | 0.55 s | 1.50 s |
| `foursPistol` | Pistol | 0.45 s | 1.30 s |
| `katanaFours` | Tachi | 0.50 s | 1.58 s |
| `claymoreFours` | Highland | 0.66 s | 1.95 s |
| `furrowFours` | Furrow with bayonet | 0.60 s | 1.72 s |

A matching equipped weapon takes priority. Other equipment uses the face kick.
The Tacker follows its stock upgrade. To inspect a scene, use
`/?sandbox=executions&state=fours&weapon=gimlet&exec=foursStock` and call
`window.__exec.play()` once ready. Use `window.__exec.wake()` for the normal F prompt.
`CHECK=1 node tools/fours/render.mjs` checks the shared tracks at 120 Hz.

## Dismissed (`scenes/backhand.ts`)

The player holsters the current weapon, takes the collar and lifts the target. The first right rises from
the ribs at 0.625 s, breaking the faceplate and denting one cheek. The fist dips and circles up for an
overhand that crushes the midface at 1.265 s. Both eyes stay attached and swing as the head recoils.
The hand opens across the body, winds past the left shoulder and cuts back through the neck at 1.966 s.
On each blow the player shifts weight before the hand reverses and keeps moving through contact.
The severed head carries the last facial damage with it. Control returns at 2.4 s.

Each punch sends a short `bloodPunch` puff and droplets past the cheek. The first leaves one bloodshot eye.
`FaceBlood` tracks the age of each wound in head space. The first stain keeps spreading down the mask
when the second face takes over, and drops fall from the lower edge. In the knee execution the punch
starts both wounds at once. The swinging eyes keep their own material.

At the cut, `bloodChop` opens a splash behind the collar and fans drops along the hand. The scene sets
the launch speed. `Gore.backhandChop` starts the head tumbling sideways at 24 rad/s. The cut leads
and the crown rolls back against the strike. A 0.78 s jet on the loose neck replaces the straight trail.
`SpurtField` interpolates its direction between frames to keep the coil round even at low frame rates.

The sandbox id remains `backhand`. This is an ordinary front-facing execution for standing and kneeling
targets with an intact head. Dedicated weapon scenes retain their usual priority.

Dismissed and the face dent and knee both use the soldier's original head surface around the wound.
`gore/stumps/faceShell.ts` copies the head in bind pose and cuts away the impact area. The damaged face sits
behind that opening. The two scenes share the shattered geometry, with a second swinging eye only in Dismissed.
Use `/?sandbox=executions&exec=backhand&helmet=0` or `exec=faceDent` with the same flag to check without a helmet.
The trooper's glowing eye slit and respirator are part of his base mesh and stay on until the punch.

## The three gags: You're Fired, Severance Package, Self Starter

Bare-hand scenes for standing and kneeling men, 2.4 s each, in the shared pool (every weapon but the blades that own their
pool). Sandbox ids `fingerGun`, `handshake`, `pullStart`. `scenes/gags.test.ts` checks the reach, the head's turns and the cord.

**You're Fired** (`scenes/fingerGun.ts`, 125). Collar in the left hand; the right folds into a gun beside his face (0.44 s), the
thumb goes back (0.56) and the fingertip goes to his forehead (0.76). He sees that it is a finger, stops shaking and tips his
head. At 1.2 s the thumb drops and it goes off with the Ultramag's report, a real muzzle flash from the fingertip and
`gore.kneeBurstHead`. He is dead on his feet (`ragdollAt` 1.98), held by the collar, while the player blows the smoke off the
finger (1.74). The smoke is `fx.smokeWisp` with `close`: the ordinary smoke fades out within 0.4 m of the camera.

**Severance Package** (`scenes/handshake.ts`, 150). The right hand is held out across the view, so his own hand is on the near
side and seen. He looks at it, takes it (0.56) and is shaken twice, nodding. From 0.38 s his right arm is a `LimpArm` driven by the
player's palm. At 1.12 s the player pushes on the shoulder and keeps the arm (`sever('armR')`). The clasp does not change: the
torn forearm is stiff in the grip and the upper arm swings loose at the elbow (`wield`). He looks at the stump. At 1.54 s it lands on
the side of his head, which caves in and goes round three whole times in 0.64 s, slowing down (`whirl`). Whole turns, so that his
ragdoll starts at 2.22 s from a neck that faces forward. Needs his right arm and his head. Not offered on a Brute, whose hand hangs
under the edge of the screen.

- *Nothing goes through him.* The player steps back 0.27 m to shake and his elbow is kept down and out from his side, so his forearm
  is in front of his chest and not in it (it was 10 to 13 cm inside). The torn arm is pushed off his trunk and his head, toward the
  player (`outside`), and its elbow bends no further than `BEND`.
- *The crushed side* (`src/gore/stumps/sideCrush.ts`) replaces his head at the hit: his own hood round a crater over the left eye and
  temple, five pieces of skull driven in, brain in the gap, both ends of the cheekbone. The helmet comes off first.
- *The eye* on that side is out on a `FaceStrand` made with `swing`: finer steps, a higher top speed and a skull it cannot enter. His
  head turns up to a radian a frame, so `fling` follows it round the turn in small steps. At the ragdoll the eye is given to
  `gore.faces.hang`, which keeps it swinging on the falling body until the body is cleared.
- *The ring of blood* comes off the rim of the wound and off the eye, each drop at the speed it was being carried round
  (`fx.bloodJetDrop`), one every 0.055 rad, so it thins out as the spin runs down.

**Self Starter** (`scenes/pullStart.ts`, 175). A flat hand opens his belly (0.4), takes hold of a length of gut and pulls it three times
(0.86, 1.13, 1.45). Two pulls cough; the third catches. He revs up to 1.92 s (`quake`, four steps of `moto_engine_loop`,
exhaust from the mouth) and leaves straight up at 17 m/s, the player shading their eyes to watch. `Cord` is its own strand of 14 points in
gore's gut material: fast in the hole and the fist, drawn out thinner as it is pulled, and handed to `gore.ropes` as a loose strand when
it is thrown away. Not offered on a Brute, whose belly is under the edge of the screen. Under a low ceiling he hits it.
Rare on purpose (owner, 2026-12-22: "almost too comical"): `weight` 0.15, about one draw in 75 to 90. `pick.test.ts` holds it under one in 40.

## Creatures (The Sump)

Executions used to exist only where there is an Outpost, so no creature could be executed, and the plain stomp was dead in
every swarm mode too: `Kick` stood back whenever `weapons.meleeHold` was set, and the Juggernaut's system sets it everywhere.
`Kick` now asks `weapons.execOwnsStomp`, which only a live `Executions` turns on.

**Who gets what.** In a mode without an Outpost, `EnemyManager` owns the `Executions` through `CreatureHost`
(`executions/creatures.ts`). The head stomp works on everything with a head that is no boss, machine or hound, in every
swarm mode, The Crucible included. The other scenes need a Sump contract and a place in `CREATURE_SCENES`, an allowlist by body:
**a new scene never reaches a creature until someone has watched it there and written its id in.** The gates, the prompt, the
reward and "single player only" are the soldiers'. Not targets: bosses (misprint, titan, remainder, Juggernaut), the hound (its
own system), anything pinned, carried, scripted, airborne or still making its entrance (a hanging lurker). In co-op the plain stomp stays.

**Not a soldier.** A creature gets a blank `Soldier` record that only the scenes read (`standIn`). It is never enlisted, so
`soldierOf` stays undefined and its brain, wounds and morale know nothing of it. Ask `executingOn(e)`, not `soldierOf(e)?.executing`,
when code must leave a body alone during its scene.

**Held under the boot, soldiers too.** A squad's rockets used to cancel most scenes on a lying body beside them. Its rounds never
touched the body (`damageFilter`), but a blast throws bodies through `gore.blast`, out to 1.35 times its damage radius, and asks nobody:
the ground check then let the victim go with no kill. And a body that was sliding or getting up went out of reach by itself. While a scene
has a ragdoll, `Gore.holdDown` keeps it: no blast throws it, its slide stops, it does not start up. Caught propped on its arms, it still
topples, and its head comes down up to half a metre further off: the player's spot goes with it (`keepReach`, 0.8 m at most). `groundContactValid` still calls the
scene off when the floor goes from under it. Proof: `tools/scripts/exec-hold-live.mjs`.

**No bursting on the player.** Spitter, butcher, bloater, howler, bomber and burner carry a tank that bursts at death (the bloater: 115 in 6 m).
`blowTank` (`src/enemies/damage.ts`) does nothing for a creature killed by a scene, then or later. The rest of the time it bursts as before.

**Fit.** `CREATURE_FIT` holds how much further ahead of its feet (m) and higher (m) each creature carries its head than a trooper; the
player's distance and eye height move with it. Husk +0.20/-0.12, spitter +0.22/-0.22, butcher +0.20/+0.25, bloater +0.10/+0.09,
howler +0.12/-0.02, lurker +0.38/0, turned Bailiff +0.03/+0.05, bomber +0.08/-0.05, burner 0/+0.06, leaper +0.18/-0.26,
stalker +0.08/0, haywire clone 0/0.

**What was watched.** Every scene that can start on a creature was filmed on each body, first person and from the side. "All" below means
every scene of the row that existed on 2026-12-22. Never possible on a creature: `whipSnap`, `katanaDisarm` (needs a gun in the
victim's hands), `takedownBrute`, `airTakedown`, Instinct (soldiers only). The stomp is on for every body.

| Body | On | Off, and why |
|---|---|---|
| Husk | All | |
| Turned Bailiff | All but one | `spearHand`: the camera cuts into the helmet |
| Haywire clone | All but three | `spearHand`: the camera cuts into the second head. `takedownStab`, `takedownSlit`: the player's arm passes through the spare arm |
| Leaper | All but three | `backhand`, `katanaBash`: the snout is swapped for a flat human face. `takedownSlit`: the back spines go through the player's arm |
| Spitter | All but seven | `spearHand`: the sacs fill the camera. `grenade`: tank. `foursStock`, `foursPistol`: the gun goes through the sacs. Takedowns: the back is all sacs |
| Howler | All but eight | `spearHand`, `faceDent`, `backhand`, `katanaBash`: the horn tears or stretches. `grenade`: tank. `floorPistol`, `floorKnife`: the horn fills the view. `furrowReap`: the horn stops the blade |
| Stalker | All but five | `spearHand`: helmet and arm blade cut the camera. `floorPistol`, `floorKnife`: its arm blades swing up through the camera. `takedownStab`, `takedownSlit`: they sweep through the player's arm |
| Lurker | All but eight | `knife`, `spearHand`: a back limb covers the camera. `backhand`, `katanaBash`: the mouth is swapped for a human face. `furrowReap`: the head whips upside down and the stock misses. Takedowns: skull and back limbs fill the camera |
| Butcher | All but nine | `spearHand`: the camera is inside the body. `grenade`: tank. `boneSpear`: tears off the cleaver or hook arm. `katanaBash`: the mask folds into the chest. `katanaYSplit`: the cleaver hides the cut. `claymoreStake`: did not start on the lying body, never seen. Takedowns: never on this body |
| Burner | All but ten | `boneSpear`: the gun arm's sleeve stretches. `grenade`: tank. `spearHand`: the camera cuts into the helmet. `katanaDraw`: the tanks vanish in sight. `katanaFours`, `claymoreFours`, `furrowFours`: the blade goes through the tanks. Takedowns: the tanks are the back (not filmed) |
| Bloater | `headRip`, `faceDent`, `headChop`, `backhand`, `floorKnife`, `foursFace`, `katanaFours`, `claymoreFours`; standing blade scenes but `katanaBehead`; `claymoreAnvil`, `furrowChop` | `pistol`, `knife`, `foursStock`, `foursPistol`, `furrowFours`, `floorPistol`: gun or hand goes into the belly, the grille or a vent. `boneSpear`, `spearHand`, `katanaStab`: the camera is in the flesh. `grenade`: tank. `katanaBehead`, `katanaReversal`: the body hides the head. `claymoreStake`, `furrowPin`: the blade or hand meets belly or cyst, not chest. Takedowns: never on this body |
| Bomber | `pistol`, `knife`, `boneSpear`, `faceDent`, `headChop`, `backhand`, `floorPistol`, `floorKnife`, `foursFace`, `foursPistol`, `katanaFace`, `katanaYSplit`, `claymoreReaper`; standing Furrow scenes but `furrowCrosscut`; all blade scenes on a lying body | `headRip`, `katanaBehead`, `spearHand`: the cylinder is in the way. `grenade`: tank. `foursStock`, `katanaFours`, `claymoreFours`, `furrowFours`: through the steel cylinder. The other katana and claymore scenes, `furrowCrosscut`: a cut through the body makes the cylinder vanish in sight. Takedowns: the cylinder is the back |

A cut through the body drops whatever is fixed to it (the stalker's arm blades, the burner's tanks, the clone's gun). That is how
slicing treats attached parts everywhere, not something the scenes do.

**Tools.** `/?sandbox=executions&type=<creature>&exec=<id>&state=<stand|floor|downed|fours|back>` opens any scene on a creature,
allowed or not. `tools/scripts/exec-creatures.mjs` films a set of scenes on a creature as a contact sheet (first person and side,
with the numbers); `tools/scripts/exec-creatures-live.mjs` kills creatures in a real level with a real press of F. Tests:
`executions/creatures.test.ts`.

## Hounds (`src/enemies/hound/`)

The Graft-Hound (`hound`) has four executions of its own. They are their own small system, like the Juggernaut's: the soldier
scenes are built on the 17-bone human rig. `HoundExecutions` chains `ctx.weapons.meleeHold` and is wired in `EnemyManager`
beside `juggernautExecutions`. Single player only.

| Kind | When | Prompt | Length | Kill at |
| --- | --- | --- | ---: | ---: |
| `houndJawRip` | Counter | `[F] Counter` | 2.50 s | 1.44 s |
| `houndSlam` | Counter | `[F] Counter` | 1.88 s | 1.43 s, on the second slam (it first lands at 1.03 s) |
| `houndStomp` | On the floor | `[F] Execute` | 1.12 s | 0.57 s |
| `houndWrench` | On the floor | `[F] Execute` | 2.02 s | 1.46 s, when it is thrown down (the neck goes at 1.32 s) |

A counter adds 0.10 to 0.34 s before those times while the dog comes the rest of the way into the hands.

**The counter window** (`rules.ts`). It works at any health. In the pounce it opens 0.12 s into the 0.32 s windup
(`POUNCE_OPENS`) and shuts when the bite can land, 0.34 to 0.38 s after it leaves the ground: 540 to 580 ms. In the close `maul`
it is the whole 280 ms windup. The dog has to be aimed at this player, in front and in sight, within 9.5 m. A press outside the
window is an ordinary kick, and a missed one is a bite. A dog in the air goes ahead of anyone kneeling; one on the floor waits
for whatever had the key before it. There has to be 1.5 m of open air ahead at both
shoulders, so no pillar ends up between the eye and the dog, and the slam also needs 2.3 m of clear floor, 1.9 m of
air over the eye and 1.7 m to the side the dog is swung up by (it picks the side that has it). The same one never plays twice
running when another fits.

**Weight** (`body.ts`, `HoundBody`). Nothing poses the dog. One bone is held (the head in the jaw rip, the neck in the slam, the ribs
under the boot) and goes where the script says; every other bone hangs off the one before it on a sprung joint and is thrown about
by how that joint really accelerates, so the hips come late, swing through past the hands and drag on the arms (`sag`). Fighting is
short kicks at odd times, limb by limb, off a seed. Joints stop at their limits and the floor stops what falls on it. It runs in
fixed steps of 1/480 s and draws between two of them, so 30, 60 and 144 frames a second play the same, and it makes nothing while it
runs. At the kill, and as each torn half leaves the hand, `motion()` gives the ragdoll every bone's own speed and spin
(`Gore.handOver`, `Gore.dropTorn`).

**The script** (`direction.ts`) is written afresh for each playing from a seed: tracks for the eye, the held bone, the jaw, and how
hard the dog holds itself together, fights and drags. Each key says how it is reached: `flow` passes through, `in` speeds up all the
way and stops dead (every blow), `out` leaves fast and runs down (every recoil). A knock to the eye is a damped spring that is lowest
55 ms after the blow. Never ease in and out of a blow: that is what made the first version look robotic.

**Nothing may reach the lens.** The world camera cuts what is nearer than 0.1 m, and a head cut open by it is a broken model, not a
heavy one. `hound.test.ts` ("the eye") plays the scenes at 240 frames a second against the real model's vertices and fails under
0.15 m. In the slam the head goes past to one side at the top with the mouth shut and the eye leaning back.

**The wrench** is done from past the dog's head, looking back along the neck, so neither arm crosses it, with the boot of the leg on
the body's side; it needs 0.3 m of clear floor there, or the stomp is played. It bucks the player up, is put down, takes the first
wrench and drags it back, and goes on the second. The eye follows the neck (`gaze`), which stays in the middle of the picture until it
is on the floor. Its ribs are tipped up by the script (the fifth number of a `dog` key), so its shoulders come off the floor after the head.

**The jaw rip's split** (`split.ts`). The gore's plane cuts are straight and know only the human torso, so the hound's skin is cut
here along a curved line from the corners of the mouth to the tail: skull, back and tail above, jaw, legs and belly below. Each half
gets its own insides (spine and rib cage above; bowel, lungs, heart, windpipe and rib ends below) and its own skeleton, so it
bends open from the mouth back and hangs from the hand. `Gore.dropTorn` makes each half an ordinary torn ragdoll when it is
thrown. The kill carries `sliceOpts.torn`, which tells `Gore.slice` that the body is already in two.

**A living hound can be knocked flat.** It could not before: `Gore.knockdown` refuses a body whose animator has no `getUp`, and
the hound's had none, so a hard hit only staggered it. `HoundAnimator.getUp` rolls it onto its belly and shoves it up, and
`reactions.ts` gives it its times: its lie is 2 to 3 s, which a light hit shortens to about 1 s, time enough to walk up to it. It goes straight over: the
balance-catching stagger is for two legs. This holds for every weapon, kick and blast, not only for executions.

While a scene plays the rest of the pack is held outside 2.4 m of it (`keepOff`). Without `Gore.handOver`
at the kill the ragdoll reads the animator's pose as motion and does a headstand.

To look: `/?sandbox=hound&exec=houndJawRip` (`&view=side`, `&hud`, `&manual`), then `__hound.play(kind, view)`; `&seed=1` plays the
same one every time. `tools/scripts/hound-film.mjs` films them frame by frame and logs the speeds, which `hound-plot.py` draws: a
good blow is a slow load, a spike, a dead stop, then the hips late. `hound-down.mjs` films a knockdown and the get-up, `hound-live.mjs` plays all four
in the real first Sump level with a real F.

## Grounded Elites (`scenes/elite.ts`, 2026-12-27)

An Elite Troop on the floor (ragdoll, crawling or on all fours) no longer takes a stomp or any other finisher: **hold F** for
`CUFF_HOLD` (0.4 s, the capture's own time and ring), whatever is in hand. A tap is a kick. Standing Elites are unchanged. One
who loses his nerve while lying there is still finished on the floor.

Third draft, from the owner's notes on the second:

| Scene | Length, kill | What happens |
|---|---|---|
| `eliteSmash` | 5.6 s, 4.0 | Face driven into the floor four times (1.12, 1.98, 2.86, 4.0), each leaving less of it: gear and teeth, jaw off one hinge, eyes out, skull open. Lifted once more at 4.64 and dropped. He lies straight out on his belly, legs away from the player |
| `elitePress` | 6.72 s, 4.4 | Knee up, held, and driven out: a stomp that does nothing (0.74), one wound right up that cracks the helmet (1.76). His arm hauled dead straight (drawn so over the ragdoll, whose elbow will not) and stretched up to a quarter past its length in eight heaves as the boot sinks. At 4.4 the head pops and the arm comes off; a stumble back, a last stomp (5.6) and a twist on the ball of the foot |
| `eliteHeadRip` | 6.64 s, 2.8 | Stomp (0.7), hands clapped to his head (1.22), forward (1.46), back (1.66), six heaves, the neck opening at 2.8. At 4.0 it lets go: hands, head and look fly up and the player goes back 0.44 m. Down again, tossed up spinning (4.92), caught (5.5), thrown aside (6.12) |
| `eliteSlam` | 4.84 s, 3.48 | Bear hug, two lifts that fail (0.98, 1.5), to the chest, a dip, overhead on both arms with the player bent back (hips at 2.2 m, lower under a roof), and an arc down in front over 0.4 s. Keeps its ready-made head |

- **Turned over first** (`Hold.turnOver`): his chest, hips and head are rolled on to his front about his own length, the short way,
  from however he fell; a man already on his face hardly moves. The scene's clock waits for it at 0.42 s (`ExecScene.waitAt`,
  `hooks.wait`): 0.27 s more for one flat on his back. The player does it: a hand on the shoulder that comes over in the smash and the
  slam, a boot under his ribs in the press and the rip. His arms and legs follow by themselves and lie where they drop; one that ends
  across his neck, under his face or folded beneath him is put out to its own side (`clearLimbs`, `GrappleGoal.put`), never twice alike. When he is over every part is let go,
  `put` included (`eliteHold.test.ts`): his head once kept its `put` and the slam lifted a man nailed to the floor by the face.
  Look at the whole lift from several falls, not only the turn: `AT=20,48,80,110,145,175,205,222,240` for `elite-falls.mjs`.
  Before this he was eased into one stretched-out pose every time, which looked like a snap. Different falls side by side:
  `tools/scripts/elite-falls.mjs`. `ExecScene.crown` says which way his head points; the player walks round to that side
  (`WALK_ROUND`, 100 degrees at most).
- **The player's leg** (`Hold.leg`) stands in the world: hip under the eye, the knee bending in the plane of the leg and the toes.
- **Packs:** the Heavy Gunner's drum, the Ordnance's rockets and the Pyrotech's tanks are torn off at 0.3 s in the press and the rip
  (`GoreSystem.knockPack`), and tanks never go up on the man finishing him (`Enemy.tankSafe`).
- **Sound:** flesh first. A thump and a body hit lead every blow; plate crunches under it and never rings.
- **His own head, no stand-in** (smash and press): `GoreSystem.maulHead` breaks the parts a round breaks (gear, teeth, jaw, eyes, skull;
  `FacialTrauma.maul`) and `CharacterInstance.pressHead` (`characters/headPress.ts`) reshapes the skin and what is under it against
  flat faces. It lasts until the body is given back. Close-ups: `tools/scripts/elite-head-lab.mjs`; stills: `elite-ground-stills.mjs`.
- `ExecScene.grip`: the scene has his live ragdoll in its hands (`GoreSystem.grapple`: bones driven to places by velocity, the rest
  follows by its joints). Up to `MAX_LENGTH_GRIP` (7 s). `aimAfter` keeps the look on him after the kill.
- Hands are placed on his real bones every frame (`Hold.palm`), so they follow whatever physics does.
- **Heads that hung in the air:** a piece held still counted as at rest after 0.45 s, was frozen and laid away in mid-air, and the
  throw never reached it. `LooseLimb.heldUntil` keeps a held or just thrown piece awake (all executions).
- Elites are heavier: `RigDef.heft` 2 (light ones 1.5, Brute and Bulwark 2.3), `EnemyDef.mass` 0.45 or 0.2, reaction profile
  `PLATED`; one in good order takes the first plain kick on his feet.
- Look at them: `/?sandbox=executions&type=elite_trooper&exec=eliteSmash&state=downed`; sheets: `tools/scripts/elite-ground-sheet.sh`.

## The Gaff's four (2026-12-31)

`scenes/gaff.ts`, scenes with `haul: true`: a man reeled in on the grapple hook (`enemies/hook.ts`). Never offered on F: `allowedScenes` gives `haul` scenes only to `PickFacts.hauled`, and nothing else to him. Alone only.

| Scene | Length | What |
|---|---|---|
| `gaffHaymaker` | 1.22 s | A right hand as he arrives (0.25): his head goes on without him, his boots swing through |
| `gaffPiledriver` | 1.85 s | Throat and belt, thrown over backwards, down on the top of his head (0.95). Not Brutes; needs legs |
| `gaffRipcord` | 2.08 s | Held off by the collar, one pull that does not do it (0.62), one that has the hook out with his heart on it (0.96), a palm in the face (1.52). Only with the hook in his chest or belly |
| `gaffLeash` | 1.95 s | Spun round by the shoulder, the cable over his head, hung from it, and pulled through (1.30). Not Brutes |

- **Start:** `Executions.beginHaul` from the reel, `state` `hurt`, body `stand`. The player stays put (`findHaulSpot`: a floor within 0.6 m under them, his side first, then round); he covers the last 2.3 m in the glide with an ease out, so the reel's speed carries in. The gun is down and the hands are out by 0.09 s.
- **His body** is `manBody.ts`: hips, whole-body turn, back, head and eight limb directions in his own axes, keyed and drawn through one smooth curve each, written over his animation in the new `hooks.pose` (late, before the hands are placed, so an `on` key grips him as drawn). `jolt` is how hard he thrashes. A flip is `pitch` running to -pi.
- The ragdoll starts from the scene's own `fling.spin` after `handOver` with zeros (`hooks.killed`): never from the animator standing under the pose.
- Swarm creatures: `creatures.ts` `HAULED`, in every swarm mode. Watched on: trooper, sniper (from behind), Brute, Elite Rifleman, husk, leaper. The others share the rigs and have not been watched.
- Sounds are existing catalog ones.
