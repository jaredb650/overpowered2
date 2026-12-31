# Player notes: input, movement, camera

Owned files: `src/input/**`, `src/player/**`, `src/sandbox/movement.ts`, `tools/scripts/movement-*`, `tools/scripts/parkour-live.mjs`. The first-person body layer is `src/player/moveAnim.ts`: see "The body in first person" below.

## Public API

```ts
import { createInput } from '../input';                       // createInput(canvas): Input
import { createPlayer, createCameraRig, MOVE, VIEW, FEEDBACK } from '../player';
```

`Game` builds all three. Update order: `player.update()` with gameplay, `camera.update()` after progression,
`input.endFrame()` last. `Player.reset()` spawns at `world.playerSpawns[0]`.

**Input** (`InputSystem`). Polled actions. `pressed` and `released` last one frame.

- `simulate(action, down)` and `simulateLook(dx, dy)` drive everything without pointer lock. Simulated state survives blur.
- `consumeLook()` belongs to the player. Everything else reads `input.frameLook` (this frame's motion, consumes nothing).
- Rebinding: `bindingsFor`, `labelFor`, `rebind`, `conflicts`, `resetBindings`, `captureNext`. Stored in `localStorage`.
- Defaults: Q injects a stim; last weapon has no key until bound in Settings. Y is free. Settings and the Guide show `Unbound` for an empty binding; HUD prompts read the current binding, including after returning from Settings.
- Bindings save as a full map in `op2.bindings.v2`, with `op2.bindings.v1` read as a legacy fallback. A legacy stim/last-weapon pair still at Y/Q (including missing entries) adopts Q/unbound. If either action differs, both legacy bindings stay as saved to avoid stealing a custom key. Other actions are untouched. Explicit v2 choices, even Y/Q, are preserved; restoring defaults clears both storage keys.
- Added actions: `callinWarthog`, `callinDoorGunner` (J), `callinChopper` (H), `callinOrbital`, `callinBlackSun`, `callinNuke`. `streak` is the airstrike key (X).
- Losing pointer lock fires `pressed('pause')`, because Chrome swallows the Esc keydown that ended the lock.

**Player** (`PlayerSystem`). `position` and `eye` are interpolated for display, `velocity` is the simulated velocity.

- Read: `speed` (horizontal, and it is what the feet really cover: see "Walls"), `state`, `grounded`, `sliding`, `crouched`, `wallRunning`, `wallSide`, `dashing`, `slamming`,
  `mantling`, `vaulting`, `dashCharges` (0..2, fractional while refilling), `stridePhase`, `groundSurface`. On the class only: `mantleProgress`, `mantleTopY`, `vaultProgress`, `kickSide`,
  `climbing`, `clinging`, `climbProgress`, `climbNormal`, `recovering` (seconds left on the floor after a big slam). `state` adds `climb` and `cling`.
- `moveAnim`: the body layer's pose for this frame (`MovePose` in contracts). CameraRig and the viewmodel rig read it. Nothing else should need to.
- Motion: `launch(v)` replaces vertical speed and adds horizontal. `push(v)` adds on all axes. `teleport(p, yaw?)` clears motion.
- Health: `takeDamage`, `heal(amount, overheal?)`, `addArmor`. Armor absorbs 2/3 of a hit; `true` and `hazard` damage skip it.
  Health pickups are stims carried in `progression.stims`, injected on the stim key (Q by default): see Stims in `docs/notes/progression.md`.
- `modifiers`: `speed`, `jump`, `damageTaken`, `invulnerable`, `infiniteDash`. `reset()` restores them in place.
- **Hold jump to hop** sets `holdToHop`. It defaults to off. When enabled, holding Space hops on every landing.
- Settings that reach the weapons (`ui/settings.ts`, saved with the rest): *Aim down sights* Toggle (default, for a trackpad) or Hold writes `Weapons.aimHold`; *Aim sensitivity* (0.3 to 1.5, default 0.8) writes `Weapons.aimSensitivity`, which `CameraRig.setAim` multiplies into `lookScale` while aimed. Aimed, the player walks (`TUNING.ads.speed`, 5 m/s), so a wall run has to be taken before aiming; aimed on one keeps its speed (docs/notes/weapons.md).

**Kick hooks** (kicks-and-parkour, called by `weapons/melee/Kick.ts`; numbers in `tuning.ts`):
- `refillMoves()`: +1 dash charge (half a tank on the long dash), the double jump, a third of the jet, `jetBurnT` 0, the
  spent wall and the slide boost back.
- `kickContact()`: for `enemyBounceWindow` (0.25 s; paused through a vault or a mantle) a jump press springs off the body
  (`enemyJump`): `enemyBounceUp` 10.5 up, along the keys (or the way you go) at min(30, max(speed, 12.5) + 2), the double
  jump kept, `player:jumped { enemy: true }`. It comes before every other jump in `handleJump`.
- `kickLunge(dirX, dirZ, speed, seconds, exit?)`: a lunge on the dash's own state (no charge, no `player:dashed`); `exit`
  is the flat speed it leaves (`lungeExit`). `seconds` 0 or less ends a running dash or lunge at once at `exit`.
- `hopOver(over, topY)`: the vault's scripted path over a man and down 1.6 m past him, at max(speed, 13), feet
  clamp(topY - feet, 1.2, 1.75) up; emits `player:vault`. False with no room.
- `jetBoost(seconds)`: burns that much jet (false under 0.5 s or without the jet) and starts `jetBoostDrive` (0.3 s): gravity
  off, no jet burn, no soft cap; `boosting` is true and `feedback.ts` runs the flame at full.

**CameraRig** (`CameraRig`). Only this writes `render.camera`, `render.viewCamera` and `audio.setListener`.

- `addTrauma(0..1)`: trauma takes the max of current and new. Amplitude is trauma squared, 0.09 rad of pitch at 1. The
  offset holds for 50 ms and then snaps to a new value, so it is the first game's snap with a decay.
- `kick(pitch, yaw, roll)`, `fovPunch(degrees, seconds)`, `setZoom(fov | null)`, `setBaseFov(degrees)`, `fov`.
- **Parkour camera motion** sets `movementMotion` from 0 to 1. It scales bob, lean, body offsets, movement shake and speed
  changes to the field of view. At zero the eye still follows the body and wall jumps still turn the player. The hands,
  legs, sounds, damage feedback and aim controls keep working.
- Listens to player events itself: landing dip, slam, dash, slide, mantle and hit shake need no calls.
- Every term on top of the look decays to exactly 0 (`settle`, and a rest threshold in `springStep`), so a level view is level.

**Seats.** `player.park(feet)` holds the body for a vehicle seat: no input, no motion, and `takeDamage`, `launch` and `push` all do nothing. The view it was left with is kept, and it reads as grounded. It also clears the body layer, which nothing steps in a seat: a slide's legs or a hand off the weapon would otherwise wait there and play out on the way out. `player.unpark(grace)` gives it back, untouchable for `grace` seconds. Look is still consumed while parked, because `input.frameLook` is what the seat aims with. `camera.setSeat(view)` hands the camera to a `SeatView`, with kicks and shake on top scaled by `view.shake`, and null gives it back. `camera.syncSeat()` places it at once, for shots fired before the rig's turn in the frame. Both `reset()`s clear all of this. Tests: `park.test.ts`.

**Events.** `player:jumped` now has `wall` and `bounce` flags; the wall jump off a climb or a cling is `wall` too. `player:slam` is
`{ impact, position, radius, big }`, where `impact` is meters fallen and `big` marks a big slam. New: `player:slamstart`,
`player:mantle { height }`, `player:vault { height, seconds }`. A `player:landed` event with `slam` set shares the slam's
impact so the rig and audio only play it once.

**The hands.** A big slam's stand-up and a wall climb keep the hands off the gun through `weapons.occupy(seconds)`, the same
call a stim uses, and give them back with `occupy(0)` when the move ends early. The weapon system is not in the core `Ctx`,
so the Player reaches it as an optional field and a headless game has nothing to block.

## Using it from gameplay code

```ts
ctx.player.launch(new THREE.Vector3(0, 30, -14));              // jump pad
ctx.player.modifiers.speed = 2;                                 // Berserk
ctx.camera.addTrauma(0.6);                                      // explosion nearby
if (ctx.player.state === 'wallrun') score.style('wallrun');
const sway = ctx.input.frameLook.x;                             // weapon sway
```

Two guns slow the player by writing `velocity` after the player has moved: the rotary cannon and the heavy machine gun on key 8,
through `src/weapons/handling.ts`. It holds an ordinary run and an ordinary jump to a share of run speed, and reads `dashing`,
`sliding`, `wallRunning`, `mantling`, `vaulting`, `slamming`, `hanging`, `pipeClimbing` and `dropAssassinating` so that it clamps nothing during a move, and nothing above 1.5 times
run speed. What a move leaves under that (`dashExit`, `dashKeep`) bleeds down to the cap at `TUNING.handling.carry` rather than
being cut the frame the move ends. `docs/notes/weapons.md`, "Heavy guns slow the player". `?slow=0` takes it out.

## How movement works

DESIGN section 13 overrides section 6: normal running is planted, and speed is something the player chooses and earns.

Fixed 120 Hz ticks on `time.playerDt` with the frame's mouse motion spread across its ticks. Input edges are latched per
frame and spent by the next tick.

**Why it was slippery.** Three causes worked together, and only the first is a matter of speed:

1. `landGrace` switched friction off after every landing, and `overspeedDecel` was 34. Holding Space made that the normal
   state, so the player spent most of a run in a friction-free bounce.
2. One acceleration did everything. `approachVector` moved velocity toward the wish at 100 m/s^2, so killing the old
   direction and building the new one shared a budget: 2.1 m of drift through a 90 degree turn.
3. Slide (52 m), dash (exit 24 against a run of 17) and strafing (52 m/s) all left the player faster than the ground
   could scrub off, in rooms a tenth of that size.

**Ground.** Speed along the wish and speed across it are separate jobs. `groundAccel` builds along it, 0 to run in 0.18 s.
`groundGrip` kills everything else at 240 m/s^2, which is what removes drift. Above run speed `overspeedDecel` scrubs at
75 m/s^2. There is no friction-free window any more. Friction starts on touchdown, and a hop in time restores the speed the
landing took: `hopVx/hopVz` hold it for `landGrace`, and `jumpBuffer` covers the press before touchdown. Anything else lands
with a stumble (`landWeight*`) that scales with impact and is gone in 0.14 s.

**Air**, in order of priority:

- **W + strafe** is Quake's accelerate. Speed gain only, turning slowly.
- **Strafe alone** is CPMA's: tiny wish speed, huge acceleration. Hard turns, smaller gain.
- **W alone** steers velocity toward the view at constant speed, so nobody has to know strafing to fly straight.
- **Below run speed** the air is responsive, so a standing jump goes somewhere.
- **Past `softCap`** drag pulls speed back, which sets the strafe ceiling near 27 m/s. Pads and blasts set `flung`, which
  skips the drag until landing, because pads are aimed.

**Movement inputs.** By default holding Space jumps once. Press crouch at speed to slide. A press just above the floor
or during a vault or mantle queues a slide while the key stays down. A running approach to a wall needs `wallRunMinAir` off the ground, W held, moving
along the wall, keys steering 9 to 53 degrees into it, and `wallRunAhead` meters of wall still in front. A wall kick needs
`wallKickMinInto` toward the wall, so a press beside a wall stays a double jump. Mantling only happens in the air, so the
player must jump to climb. The old beside-the-velocity wall scan is gone: a wall run starts from real contact. A wall climb
needs all of: `climbMinAir` off the ground, W held, the view within 40 degrees of straight at the wall (`climbFacing`),
not falling faster than `climbMinVy`, not crouching or slamming, a wall not already climbed since the last landing, and a
collider the map has not marked "no climb" (`kit.noClimb`, `physics.markNoClimb`: see `world.md`). A big
slam needs `bigSlamHeight` of real fall under the slam.

**The double jump comes back only on the ground.** Landing gives it back, and so do a mantle and a vault, which end on their
ledge or far side. A wall run, a wall kick and a wall jump give nothing back: they used to refill it. Wall kicks and wall
jumps are separate from it, so a double jump and then a kick or a wall jump is fine.

**Vault.** A jump pressed while running at waist-high cover goes over it on one hand instead of jumping: `tryVault` in
`Player.ts`. It needs all of: on the ground, W held, at least `vaultMinSpeed`, the run and the keys within about 40 degrees of
the cover's face, the face within `vaultReach`, a top 0.5 to 1.35 m up, an end to that top within `vaultMaxDepth`, walkable
floor behind it no higher than a step, and room for a crouched body over the top and on the far side. Anything else is a
jump as before: a platform, a wall, cover with something standing behind it, a walk up to it. Like a mantle it is scripted:
`pos` moves along a path, nothing collides, and `velocity` keeps saying the entry speed.
The feet go up over the top and down again, clipping the cover's corners on the way, which is why `endVault` checks for
overlap. The eye does not follow the feet: `vaultEye` carries the head across nearly level and down into a crouched landing,
because a head that rose and fell 1.2 m in a fifth of a second is a camera cut, not a vault. No landing event fires, so
there is no thud and no stumble. A launch, a death or a teleport ends it where it is.

**Chaining moves.** A fresh jump within `vaultGrace` (100 ms) of running into low cover can use the speed from the
approach. Pushing against cover while stationary never refreshes the window. During a vault or mantle, tap jump or
dash to use it at the exit. Hold crouch for a slide on touchdown. Steering forward into a turn redirects the exit
velocity by up to `exitSteer` (about 26 degrees) without reducing speed. A mantle eases into the crest with a cubic
curve matched to the incoming rise. An uphill climb into a mantle also carries approach speed up to running pace.

Rules of the vault that must stay true, each held by `vault.test.ts`:

- **The body really covers ground at the entry speed, every tick.** `velocity` cannot show this, because the vault holds
  it constant: the tests measure position. The path is a whole number of ticks long at exactly that speed, and the tick
  that starts the vault is its first step. It used to last `max(vaultMinTime, path / speed)`, so a press close to the
  cover crossed at 8 m/s while the readout said 12.5.
- **`vaultMinTime` lengthens the path, never slows the body.** The hand needs its fifth of a second, so a vault from close
  in carries on past the cover until it has had it (`vaultEnd`). Where the far side has no room for that, the vault ends
  as soon as the body is clear and is simply shorter. A crouched capsule checks the full width across the top,
  along the extended landing lane and down at the landing so off-centre posts are included.
- **A lower far side is a fall, not part of the vault.** Floor more than `vaultStepDown` below the feet: the path ends
  level with where it began, in the air past the cover, the head leaves as it arrived, and the drop and its landing belong
  to the simulation. Carried down inside the path, a 1.4 m drop moved the eye 21 cm in one frame.
- **A jump pressed on the way over is a jump off the far side.** The press is held (`holdJump`) and the end of the path
  counts as ground for `coyote` seconds (`finishTraversal`), so it is a ground jump and the double jump is kept. Left latched,
  it fired as a double jump on the tick the vault ended, with the feet on the floor.

Running into cover with no key does nothing, as before, so cover can still be stopped behind. `MOVE.vaultAuto` (off;
`?vault=auto`, or the lab panel) vaults from a run of `vaultAutoSpeed` straight into it with no key. `?vault=0` turns
vaulting off.

**Mantle, the top.** A climb ends beside the ledge, drops about a centimetre and is bumped onto it by the step logic: six
ticks in the air. A jump pressed in those ticks, or at any point during the climb, used to spend the double jump the
moment the climb ended. Now the end of a climb counts as ground for `mantleTopJump` seconds and a press made on the way
up is held for it, so it is a jump off the top with the double jump still to come. The body still ends where it always
did, so nothing that judges a climb by position changes.

`mantleCarry` would also take the six ticks away, by carrying the body in over the lip during the last third of the climb
(0.57 ends it standing on the ledge on the next tick). It is built and tested and **off by default**, because it moves
where a climb leaves the body and the campaign's lesson tests are pinned to that: see the campaign note under Known
limitations. A ledge too thin for the first ray, a rail or a 12 cm wall, gets a second ray just behind its face
(`mantleThin`) before it counts as a miss.

**Big slam** (the parkour update, part 1). A slam with at least `bigSlamHeight` (6 m) of real fall under it, measured from
where the slam started and not counting the speed bonus (a slam's own pull from 5 m is worth 6.3 m of `slamFall`). It lands
with all velocity set to 0, nothing kept for a hop, no bounce window and no slide, and the player is down for `bigSlamRecover`
(0.5 s): no moving, jumping, sliding or shooting, the eye at `bigSlamEye` (1 m) for the first 60% and back up after. A dash
in that time gets up at once and spends its charge like any dash. A launch, a death or a teleport also ends it. The hit
reaches `bigSlamReach` (1.5) times a small slam's from the same height, does `FEEDBACK.bigSlamDamage` (1.5) times the damage,
and inside its inner half pushes with `FEEDBACK.bigSlamKnock` (420 N s) up and outward, which is what takes a man off his feet
in `enemies/reactions.ts` (crush damage, so no limbs blown off and no fire). Below 6 m the slam is exactly the small one.

**Wall climb.** Jump at a wall looking at it with W held: three pulls (`climbSteps`), `climbHeight` (2.4 m) over `climbTime`
(0.45 s). Each pull blends a squared sine pulse with a steady rise (`climbFlow`), keeping the body moving between grips.
Whatever upward speed the jump still had rides on top and fades under gravity (from a standing jump at a wall the climb starts
0.1 s up and adds about 0.6 m). The body is pressed into the wall at `wallPress` (2 m/s), so it touches every tick, and every
touch asks `tryMantle` first: a ledge that comes into reach during the climb turns into today's mantle, which ends where it
always did. The gun is away (`occupy(climbTime)`, and the body layer drops it out of view). A wall that ends under the waist
lets go. From a run-up jump, one jump plus a climb plus the mantle's 2.2 m reaches a ledge about 5.5 m up.

**Climb into a wall run.** Keep holding forward and add a strafe after the first pull, or while clinging. The player
needs room along the face and enough clearance above the ground. The run starts in the chosen direction and leaves
the double jump available if it was available on entry. As the last steps approach, the arm drops, the boot skids
and the speedometer reads SLIP. The sound and the label both use `wallSlipAt`.

**Cling.** Still holding W when the climb ends, the body sticks and slides down at `clingSlideStart` (1.5 m/s), building
linearly to `clingSlideMax` (4 m/s) over `clingSlideBuild` (1 s). Releasing W drops off. Jump within `wallCoyote` (150 ms)
of release to kick away while keeping the view direction and the double jump. The ground, a dash, a slam or a
jump also end it. The hands are back, at full accuracy (nothing in the weapons reads movement for spread). The view can turn
anywhere but into the wall: a turn that takes the view further toward the wall is scaled down from `clingViewEase` (20
degrees) short of the wall's plane to nothing at it, and a turn away is always whole. The climb ends looking at the wall, so
that is never a snap: the view is just not let deeper in.

**Wall jump.** Space while climbing or clinging: off the wall at `wallJumpOut` (7.5 m/s) and `wallJumpUp` (9 m/s), and the
view turns over `wallJumpTurn` (0.22 s), smoothstep-eased, with the mouse added on top. The turn mirrors the view in the
wall: looking straight at it is a half turn, looking along it is none, so the player always comes off facing out. The keys
do not steer the air until the turn is done: W still points at the wall being left, and pulled the jump back so hard that a
3.8 m chimney reached the far wall falling too fast to climb. Gaps from 1.8 to 4.5 m climb without limit at 30, 60 and 144
fps. The wall is spent until landing, so a chimney is climbed by going wall to wall, with no limit: the test climbs 8 times up a 2.4 m gap to
over 20 m. Today's wall kick is untouched and still answers a press in the air into a wall that is not a climb or a run.

**Wall run to wall run** already worked and is unchanged: kicking off one run with the view turned across toward the other
wall starts a run there, back and forth. The kick steers the velocity toward the keys, so a kick with the view straight down
the corridor goes straight down it and does not reach the other wall; that has to be a look across (the tests use 0.5 rad).

**Wall run, the probe.** `wallStick` used to end the run on the first tick its capsule cast missed or came back with a
tilted normal. It now asks a ray at waist height before giving up, and allows `wallRunGrace` (0.05 s) with no wall at all.
The entry probe follows the wall tangent so it stays outside the wall even on angled approaches. Footsteps use the
surface at the current point of contact.

`?movefix=0` takes these three repairs back out (`mantleTopJump`, `mantleThin` and `wallRunGrace` all 0), for comparing
against the moves as they were.

### Parkour expansion, phase 1: ledge hang, pipes, springboard

All in `Player.ts`, numbers in `MOVE` (`tuning.ts`), tests in `parkour2.test.ts`. Nothing needs map changes: every move finds
its geometry with rays. Off-switches: `?hang=0`, `?pipe=0`, `?spring=0`.

**Ledge hang.** A ledge in reach (`mantleReach`, 2.2 m, and at least `hangMinRise`, 1 m, over the feet) whose top-out is blocked
is caught and hung from instead of being a fall: an intact window pane, or a wall behind a narrow lip. "Blocked" is less than
`hangRoomMin` (0.45 m, the body's width) of room on top at standing height and at crouch height. Holding Crouch against an open
ledge, or pressing Crouch in the air with a ledge within `hangGrabReach` (0.7 m) ahead, hangs on purpose (a perch behind a
parapet); a ledge too low to hang from then leaves the press a slam, as before. Without Crouch an open ledge is the same mantle
as always. Running along a wall, a hang needs the keys at least 0.85 into that same wall, so a sill or trim going by never
stops a run. The hang is scripted like the mantle: the body is placed `radius + skin` off the face with the eye `hangEyeBelow`
(0.2 m) under the lip, settles there at `hangSettleSpeed` (6 m/s), velocity 0, nothing falls. It does not give the double jump
back; it does free the building's walls for a new run or climb (`hasLastWall` cleared).

- **Why windows failed before.** The Office's outer wall is 0.6 m with the pane 4 cm thick down its middle. The mantle's ray
  0.75 m in from the body's centre lands 0.29 m into the wall, inside the pane, and a ray starting in solid reads "too tall".
  `findLip` now looks just inside the face (face + 8 cm), from the top of reach down, trying again lower when a ray starts in
  the wall over a low opening. The sill is found; the pane blocks the top-out; the player hangs.
- **Peek, automatic.** Facing the ledge (view at least 0.15 into it) with the view at or above `hangPeekPitch` (-0.12 rad, about
  level) or aiming down sights, the body comes up `hangPeekRise` (0.48 m) at `hangPeekRate` (12/s): the eye ends 0.28 m over the
  lip, so shots from the eye clear a parapet or go through the window. 0.12 rad lower, or turned away, ducks it. A sweep overhead
  caps the rise under a balcony. The gun is never taken (no `weapons.occupy`) and yaw is free all the way round.
- **Shimmy.** The keys projected on the lip, at `hangShimmySpeed` (3.2 m/s). The leading hand probes the face and the lip a step
  ahead; a lip step up to `hangStepMax` (0.25 m) is followed. Where the lip ends (a window jamb, a pillar) the body stops and holds.
  Where the face ends at an outside corner and the face round it has a lip within 0.25 m, the hang wraps round it on an arc in
  0.22 s, and a view facing the old face turns with it.
- **Climb in.** Hold crouch to stay on the lip even while pressing forward. Release crouch while holding forward
  to climb as soon as the top is clear. Jump while facing the ledge to climb explicitly. A low opening is climbed crouched and held crouched for `crouchEntryHold` (0.6 s) past the climb, so it does not stand into
  the header on the sill.
- **Off it.** Crouch lets go. Shift dashes off. Space: looking up (`hangDynePitch`, 0.5 rad) is a dyne, `hangDyneUp` 10.8 m/s up and
  0.8 out, and for `hangDyneGrab` (0.45 s) a lip at least `hangRegrabRise` (0.4 m) higher in front is caught without pushing at the
  wall: stacked 2 m lips chain. A key along the ledge leaps along the face at `hangLeapSide` 10.5 m/s (7.5 up), over
  `wallRunMinSpeed`. Turned away it kicks off along the look at `hangKickOut` 9.5 (9 up); facing the wall and pulling back it goes
  straight out with the cling's mirrored view turn. None spends the double jump. The same ledge waits `hangCooldown` (0.25 s).

**Pipes and narrow columns.** A jump at a face with W into it (wish at least 0.5 into it, `pipeMinAir` 0.08 s off the ground)
asks, after the mantle and the wall run and before the wall climb, whether it is a column: rays measure its depth from behind and
its width from both sides through its middle (`pipeExtent`, which steps in when a start is inside something else, such as a deck
right behind a post, or the wall a drainpipe is strapped to). 0.1 to 0.95 m both ways and there at the knees and `pipeMinHeight` (1.6 m) above them, and not "no climb".
So the Office car park's 0.6 and 0.8 m columns, the 0.3 m canopy post and lamp posts are pipes; walls, crates and `noClimb`
colliders are not. The body orbits the centre at the swept contact distance, so square columns keep their corners clear.
W climbs at `pipeClimbSpeed` (5 m/s) with both hands (`occupy` 0.15 s refreshed each tick, given back the tick the pull stops), S
slides at 4.5, Crouch is the fireman's slide at 11.5 and lets go standing at the bottom (no slam, landing impact 1). Still, one hand
holds and the gun is out. A and D orbit from 2.6 rad/s, building to 7.2. The direction is fixed until the strafe is released
so a full turn is possible. An adjacent wall still blocks the orbit. At the top (the column gone from the hands at
1.55 m) W climbs over onto a deck or roof in the look's direction within 1.75 m, else over onto the post itself (a perch, below). Space kicks off
along the look at `pipeJumpSpeed` 10.5 m/s (9.2 up), reflected out with the view turned when looking into the pole: enough to
start a wall run. `pipeCooldown` 0.28 s before the same column is caught again.

**Springboard.** A fresh press with a living enemy within `springReach` (1.45 m) across and the feet 0.4 below to 2.3 above his:
in the air it comes before the jet and the double jump; on the ground it needs W and the man within about 60 degrees of the view.
Up at `springUp` 11.2 m/s, along the keys (or the view) at least `springMinSpeed` 13.5. The double jump is kept. `player:jumped`
carries `spring: true`; `Player.sprung` is true until the next update, and the kick gives back its free air kick on it, as it does
on a hang or a pipe. Each man has a 0.5 s cooldown (an 8-slot ring, cleared on reset); a crowd can be crossed man by man. With no
enemy system (tests, sandboxes) it does nothing. Not done: a shove on the man underneath (no safe enemy call for it without a hit).

### The parkour overhaul (2026-12-26): one move carries into the next

The owner's words for what was wrong: climbs that start on things that are obviously not walls, a head stopped by the upper lip of
a window, a wall run killed by a tiny lip, hands that follow the camera off the wall, a pole climbed with flat palms and nothing
at the top of it. All in `Player.ts`; questions asked of the map in `probe.ts` (rays and sweeps, no state, no map marks); numbers
in `MOVE`; tests in `flow.test.ts`. Off-switches: `?lips=0`, `?lanes=0`, `?roll=0`, `?perch=0`, `?vault=press`, `?tumble=0`, `?holds=0`.

**What is a wall.** A climb needs a jump at it (`climbIntent`, 1.5 s from the press, or Space held, or thrown at it), and
`probe.isWall`: a face at the knees, the chest and over the head, two of three rays across a body's width at each. A pane set back
under its header is one face (0.34 m). There is no dead angle left between a run and a climb: a run takes up to 50 degrees
(`wallRunMaxInto`), a climb the rest (`climbFacing`). The same wall gives one run **and** one climb before the ground or another
wall (`lastWallUse`); a kick or a wall jump spends all of it. A run looked into the wall with W alone turns into its climb.

**Round a lip.** `planSlip` looks a tenth of a second ahead of a rising head. Something there that a short step sideways clears
(0.95 m out from a wall by the hands, 0.42 m any way in free air) is stepped round before it is hit, the upward speed is kept, and
a climb gets a pull back for it (`lipPull`, twice at most). A real ceiling ends the climb in a cling. Up the front of the Office
that is: ground floor window, out round its header, a hang on the sill above, Space looking up, round the next header, roof. A
header met head first is gone under tucked (`tryTuck`) when the way through is open, and is a wall like any other when it is not.
A ledge under a low ceiling is climbed in tucked. A dyne never stops on the ledge it left.

**Lanes.** `wallLane` sweeps 0.2 s ahead of a wall run. Trim, pipes, brackets, plinths and headers have a lane past them (a little
out, a hop, a duck: `probe.lane`, cheapest first) and the body is moved over before it gets there. A platform is never dodged
(`platformAhead`): it is where the run is going. The run holds its line past a recess instead of being drawn into it, and goes on
across a doorway up to `wallRunGap` (2.8 m) wide. A duct or a ledge just under the feet is skipped off, not landed on (`skipOff`). Two old faults went with this: an edge met side on was taken for the wall, which
turned the run into it and stopped it dead, and the capsule slid round every outside corner by itself.

**Ribs** (2026-12-27, for the Office's tower: columns stand 0.2 m proud of its windows). A shoulder that meets the side of a column while skimming a
wall used to be thrown off the building by the edge, with half its speed gone. `ribRun` looks at the column's own front: in the air with the keys held
into it, the run starts there and goes round it by its lane; otherwise, on foot too, the body steps out past it (`ribSlip`, up to 0.25 m) and keeps
its speed. A run that meets one its look ahead missed takes the lane as well (`ribLane`) instead of turning onto it as an inside corner.

**With the strafe key held into a wall** a run starts however far look and keys add up to, as long as the view is turned to the wall by less than 37 degrees
(`wallRunLookIn`). It used to need the two together under 58, so W + D with the look 15 degrees in did nothing.

**Run stops.** `physics.markRunStop(collider)` marks a screen that ends a wall run: the body drops beside it and does not turn onto it.

**Corners and slopes.** With the strafe key held into the wall a run follows it round an outside corner or an inside one, the view
after it over `wallCornerTurn`. Without the key it leaves an outside corner straight, and an inside one is climbed. The run goes
where the view goes: up to `wallRunRise` (3.4 m/s) looking up, `wallRunDive` down. A wall skimmed in the air at up to 40 degrees
takes no speed (and gives none). The camera starts leaning into a wall `wallSoon` (0.18 s) before the feet are on it.

**Landing roll.** A **tap** of the slide key round touchdown (`rollBefore` 0.26 s before to `rollAfter` 0.16 s after, let go of
within `rollTap`) goes over the shoulder: 0.52 s, 2 m/s faster from a plain jump and up to 6.5 from high up, capped at 20 to 23.
**Held**, the key is the slide it always was. That close to the floor the key is never a slam any more. A jump comes out of it
from half way (an earlier press waits), a dash cuts it, the key held slides out of it. It takes the hands (a reload runs on).
`flowTime`: after a roll, a vault or a mantle, speed over a run fades at 14 m/s^2 for 0.6 s instead of 75. Plain running is as
planted as it was.

**Posts.** At the top, W goes over onto the end of it (`pipeOver`, `probe.poleTop`), out round a lamp's head if it has one. Only a
ceiling stops that. `perch`: feet fixed, gun free, eye at 1.12 m, counts as ground. The key that climbed has to be let go of; then
a step is a step off, Space a leap of 13.5 m/s, the slide key back down the post. Coming down on a post with 1.4 m of drop all
round it is a perch too. A or D held builds the way round a post into a spin (`pipeSpinMax`), the view going round with the body,
and Space flings off along it, up to 6 m/s faster.

**Hands and boots are in the world** (`holds.ts`, `viewmodels/bodyView.ts`). They used to be poses on the screen, which is why
they came along when the view turned. Now each is a point on the real surface with the way its back faces. A climbing hand holds
one place while the body goes up past it, then reaches for the next. The rig puts it on the pixel the world draws that place on,
at any field of view, and folds the arm away when the place is out of the picture. A thin pole is held in fists, a fat pillar with
a palm on the front of it, a lip with the fingers over it. With a sheathed katana the left hand does all the climbing. The boots
are on the wall under it for whoever looks down. `moveAnim.ts` still owns when and how much; its screen poses are what a hand
comes from and goes back to, and all there is for a vault, which is over too fast for the real place to be seen.

**The roll turns the head right over** (`MoveAnim.tumble`), the one pitch in the body layer: the hands are off the gun until it is
level. *Parkour camera motion* under 50, or the cheat panel's "Head goes right over in a landing roll", leaves only the nod.

Measured, this build against the one before it, same bots, same seeds (`tools/scripts/parkour-snags.mjs`; 3,000 attempts a map on
the Office, Kill House, Outpost and Bank):

| | Before | After |
|---|---|---|
| Climbs started on something that is no wall | 369 | 42 |
| Heads stopped by a lip with a way round it | 357 | 109 |
| Wall runs stopped dead | 63 | 14 |
| Getting onto the Office's roof from outside, W and Space only (`--roof`, 600 tries) | 5%, 4.2 s | 42%, 2.3 s |
| The controller's cost on the Office, mean and 99% | 0.016, 0.13 ms | 0.027, 0.34 ms |

### Parkour expansion, phase 2: air assassination

All in `Player.ts` (the "Air assassination" section), numbers `dropKill*` in `MOVE`, tests in `airAssassinate.test.ts`. Off with
`?dropkill=0` (`MOVE.airAssassinate`). Crouch (C) in the air, or Crouch to let go of a ledge hang, with a living man in a tight
cone under the feet dives onto him and finishes him. With nobody in the cone, Crouch is exactly the slam (or the plain drop off a
ledge) it always was. On a pipe Crouch stays the fireman's slide.

- **Who.** `findDropTarget`: alive; feet `dropKillMinAbove` (1.4 m) to `dropKillMaxDrop` (18 m) over his feet; across, body centre
  to his, within `dropKillRadius` 2.4 m up to 3 m over him, then 0.06 m wider a metre higher, capped at 3.0 m. A ray from the feet
  to the top of his head (1.75 m) must meet nothing solid, so a man under a floor or a roof is no target. Nearest across wins; of
  two within 5 cm, the higher. One enemy query (a sphere round the column under the feet) and a ray per candidate; null on the
  ground and with no enemy system. `Player.dropAssassinateTarget` / `dropAssassinateReady` expose it (or the locked man mid-dive)
  for a reticle cue; nothing reads them yet.
- **Priority.** A ledge within `hangGrabReach` ahead still takes Crouch as a deliberate hang, unless the view is at or below
  `dropKillLookDown` (-0.6 rad) with a man below: then the dive wins.
- **The dive.** `v.y` to at least `dropKillSpeed` (32 m/s) down, gravity x `dropKillGravityScale` (2.0), never past
  `dropKillMaxSpeed` (55). Across, the velocity is steered (`dropKillSteer` 140 m/s²) toward what reaches his live position as the
  height runs out, capped at `dropKillHoming` (18 m/s). The body moves and collides as any fall (no tunnelling); a wall brushed on
  the way is slid along, never run, climbed, hung from or climbed as a pipe. The weapon in hand at the start picks the finisher:
  a melee weapon (`isMelee`: sword, knife, crowbar, shovel, baton) is the blade plunge, anything else the grab-and-slam. The hands
  are off the gun through the dive (`occupy` 0.15 s refreshed each tick). Space does nothing in it. It sends `player:slamstart`
  for the fall whistle (`slam_fall_loop`, cleared on `player:dropkill` as well as landing), while `MovementFeedback` plays
  `parkour_drop_dive` on entry instead of `slam_start` / `gear_rustle`.
- **Ways out.** Shift dashes out at any moment, hands back at once. He dies first (a teammate, a burn) or he is gone: the dive
  ends and the body falls on as air, nothing hit, no lock. Landing on the floor more than `dropKillImpactRadius` (2 m) across or
  `dropKillImpactHeight` (2.2 m) up or down from him is the plain landing it was. 1.6 s (`dropKillMaxTime`) gives up. Death, a
  launch, a teleport and reset all clear it.
- **The finisher.** On him (within `dropKillHitDist` 1.35 m across, feet at most `dropKillHitHeight` 1.45 m over his) or on the
  floor within 2 m of him: all velocity stops and he takes `bossHit(isBoss, 9999)` to the head, `headshotMult` 1 (so a boss takes
  900, never 1800), armour-piercing, through `ctx.enemies.applyDamage` (a co-op guest's goes to the host as a claim). Blade:
  `source: 'air_assassinate_blade'`, `slash` for sword and knife, `melee` for the clubs, force 260 down and a touch forward,
  `parkour_drop_blade`, a puff of dust. Slam: `source: 'air_assassinate_slam'`, `crush` straight down at force 480,
  `parkour_drop_slam`, a ring of dust, chips, a 3.6 m `crack` decal, a ragdoll push; and every other man within
  `dropKillShockRadius` (3.8 m) of him takes 40 falling to 25 at the rim, pushed out at 220. Hit-stop `dropKillHitStop` 0.065 s
  through `ctx.time.hitStop`, which does nothing in co-op. `player:dropkill` carries `kind`, `position`, `fall` and `targetUid`;
  the camera takes a thump (trauma 0.55 / 0.85, a dip, an FOV punch).
- **After.** `dropKillRecover` 0.28 s on the floor in the big slam's recovery state (no moving, jumping or shooting, the eye down to
  `dropKillEye` 1.05 m for its first two thirds), from any height: a drop kill from over 6 m never gets the big slam's 0.5 s. Shift
  gets up at once. The double jump comes back and `sprung` is set, so the kick gives back its free air kick.
- **Co-op.** The host's claim check classes the two sources as `other` (cap 20000, so a 9999 is not cut) and applies `bossHit`
  itself; `net/world/credit.ts` counts them as player-made. The pose during the dive is `airborne`; no new `MOVES` entry.
- **Sounds (`feedback.ts`, `public/audio/sfx/parkour/`).** Every new parkour move plays its own first-person foley instead of
  borrowed generic synths (`docs/notes/audio.md`, "Parkour sounds"): wall climb pulls (`parkour_wall_climb`, 3 rotating takes),
  wall cling friction loop (`parkour_wall_cling_loop`), ledge grab (`parkour_ledge_grab`), shimmy (`parkour_ledge_shimmy`, 3
  takes), peek up/duck (`parkour_ledge_peek`), plain release (`parkour_ledge_release`), ledge leaps (`parkour_ledge_leap`, tagged
  via `player:jumped` `ledge`), pipe grab (`parkour_pipe_grab`), pipe climb/orbit (`parkour_pipe_climb`, 3 takes), pipe slide
  friction loop and stop (`parkour_pipe_slide_loop`, `parkour_pipe_slide_stop`), pipe kick-off (`parkour_pipe_kickoff`, tagged via
  `player:jumped` `pipe`), springboard (`parkour_springboard`), dive (`parkour_drop_dive`), and both finishers
  (`parkour_drop_blade`, `parkour_drop_slam`). Both friction loops stop on move end, death, `game:state` (`menu`/`gameover`), and
  `reset()`.

**Walls.** Two bugs here cost more than any tuning, and both showed up as "stuck on things":

- `slideAlong` charged a tick for the distance to the hit, not the distance moved. It stops `skin / dn` short of a surface,
  which at a shallow angle is about a whole tick of motion, so the tick was spent standing still. At 6 degrees that left
  12% of the speed, while `player.speed` still read 12.4. Now only distance covered costs time. A hit that moves nothing
  still clips velocity, so the next iteration makes progress, and `MAX_SLIDE_ITERATIONS` bounds the rest.
- `groundGrip` measures against the wish, but a wall forces velocity along itself, so past about 15 degrees grip read the
  slide as drift and scrubbed it: 1.5 m/s at 45 degrees against an ideal 8.8. `clipAgainst` now records the wall in
  `wallPressN`, and `groundForces` measures against what the wall leaves of the wish, in the ground plane. The push into the
  wall stays in the velocity, so contact holds and the collision removes it, and the wish is whole the moment the wall ends.

Result: leaning into any wall gives run speed times cos(lean), and `player.speed` reports that. Speed is post-collision, so
it matches ground covered, with two known exceptions under Known limitations.

Collide-and-slide runs up to 5 iterations, with Quake's plane clipping and crease handling. A surface can mean five things
before it means "slide along it": stair or curb (step up, keeps velocity), real ramp (redirect, keeps speed), ledge
(mantle), wall (wall run), ceiling (clip). Ledge lips give the capsule a tilted normal, so every tilted contact gets a second
look with a ray. Taken at face value that normal launches the player off every stair. A step-up that still hits something
above step height is a ledge and is refused: the capsule's round bottom used to roll up edges of nearly a meter.

**Rapier query accuracy.** Capsule casts overshoot on large colliders: about 6 mm on a 300 m box, 5 cm on 600 m, 25 cm on
2 km, and any cast that starts in penetration may report nothing. So the ground check is ray-first (rays are exact), every
sweep hit is refined with a ray along the normal, overlap tests use a slightly smaller capsule, and `depenetrate` catches
anything left. See `findFloor`, `refineContact` and `collide.ts`.

**Nothing outside the mask changes an answer (`collide.ts`, 2026-11-19).** The mask (`MOVE.collisionMask`, World and
Barrier) keeps gore, the living and debris out of the player's casts, but not out of Rapier's search tree, and Rapier settles
a tie between two equally near colliders by the tree's order. Every body in the world changes that order: in the Office the
spawn presses the capsule into the reception desk and its monitor, both at distance 0, and a rocket kill 33 m off decided
which face pushed him and where he landed. So a sweep or a ray that hits is cast once more without the collider it hit; if
something else is at exactly the same distance, the tie goes to the face most square against the motion, then the most
upward, then by the numbers (`ahead`). `depenetrate` sums its pushes sorted the same way. A track never depends on what
else is in the world (`goreOneWay.test.ts`, `goreOneWayOffice.test.ts`). Without a tie, nothing changes: the course stress
bot's 28,803 frames are the same to the bit as before. Cost: about 0.8 µs a tick (every ground ray is cast twice). The
Office start no longer hangs 9.8 cm up in the desk for seconds: the player is pushed out and lands on the first frame.

**View.** Mouse look is raw: `Input.onMouseMove` adds `movementX/Y` with `unadjustedMovement`, `Player.update` multiplies by
`sensitivity * lookScale`, and `CameraRig.update` writes that into `camera.rotation` the same frame. Nothing smooths or damps
it, and a test holds that to 12 places. `lookScale` is 1 unless scoped. There is no strafe roll, because any roll on foot reads as
a tilted crosshair. Only slides, wall runs, kicks, shake and death roll, and all of them return to exactly 0.

## Bullet camera

The solo [director](../../src/player/bulletDirector.ts) borrows the lens for a confirmed finish. [BulletCam](../../src/player/bulletCam.ts) sweeps both shoulders, preferring the one the target faces, and frames low hits relative to chest height. Flight takes 500–880 ms plus a 380 ms final approach. The 1.45 s reaction starts at 15% world speed and rises to 39%. A new Slide press during playback stretches both clocks to 48% while held. Jump, dash and reload exit. See [controls and eligibility](../proposals/bullet-cam.md) and the [footage comparison](../research/bullet-camera.md).

**Through a wall** (2026-12-31). `Combat.playerRay` tells the director about each wall the gun's own round meets (`wallHit`, `wallPass`, `wallDone`). A kill with exactly one wall between the muzzle and the man, on the line of the shot (`wallTo`), gets a longer film: 420–780 ms to the near face, 200 ms on the hole, a cut, 100 ms on the bare far face, 220–440 ms out of it (short with a man right behind), then the usual approach and reaction. `BulletCam` keeps the lens 0.24 m and what it looks at 0.16 m off both faces, so the sweeps test each room and never the wall. It tries both shoulders, then both again closer in. A man within 2.4 m of the far face is reached in one move, a farther one after a cut. Measured with `tools/scripts/wallbang-rooms.mjs` over 500 random shots a map: 97% fit in the Crucible, 92% on the Outpost, 89% in the Office, 88% on the Defense map.

What the shot did to the wall is over before the film starts, so it is held back and shown on cue: marks by their sequence (`replayMarks`), chipped plaster and tile by a list of the texels the round changed (`Facing.noting` and `show`, through `objects.noteWear` and `showWear`), the flakes it knocked off (hidden until the strike), and its particles by a tag (`fx.beginWallCapture`, `dropWallCapture`). The dust and chips in the film are a second small set of the fx layers on the film's own clock ([film.ts](../../src/fx/film.ts)): the game's impact recipes, turbulent smoke for the close-up, extra pieces out of the far face, no chip within 0.4 m of the lens. A pane breaks again when the round reaches it, and an Auger shell goes off as it comes out (`wallBlast`). A door or prop the shot tears apart is not put back: its hole is there from the start. `tools/scripts/wallbang-film.mjs` stages all of it.

## Tuning knobs

`MOVE`, `VIEW` and `FEEDBACK` all live in `src/player/tuning.ts`, as plain mutable objects, so `__movement.MOVE.airAccel = 1`
works live in the sandbox.

| Want | Change |
|---|---|
| Faster or slower on foot | `runSpeed`. Keep `airWishSpeed` equal to it |
| Heavier push-off | `groundAccel`. 70 is 0.18 s to run speed; the limit is 0.25 s |
| More or less drift in turns | `groundGrip` |
| Stop distance | `stopDecel` |
| Faster return from overspeed | `overspeedDecel` |
| Landing weight | `landWeightSlow`, `landWeightTime`, `VIEW.dipPerImpact`, `VIEW.landNod` |
| Jump arc | `gravity`, `jumpSpeed`. Height is `jumpSpeed^2 / (2 * gravity)` |
| Forgiveness for late hops | `landGrace`, `jumpBuffer` |
| Strafe gain | `airAccel`. Perfect gain is `airAccel * airWishSpeed^2 / speed` m/s per second |
| Air speed ceiling | `softCap`, `softDrag`. Perfect strafing settles near 27 m/s |
| Sharper air turns | `sideAccel`, `sideWishSpeed`. W-only steer: `airControl` |
| Slide length | `slideFriction`, `slideOverDrag`, `slideEndSpeed`. Downhill: `slideGravity` |
| Dash | `dashSpeed`, `dashTime`, `dashExit`, `dashKeep` |
| Wall run strictness | `wallRunMinAir`, `wallRunWishMin/Max`, `wallRunWishAlong`, `wallRunAhead`, `wallRunMaxInto` |
| Wall run length | `wallRunHold`, `wallRunMax`, `wallRunFallScale`, `wallRunSpeed`. Kick: `wallKick*` |
| Mantle | `mantleReach`, `mantleFacing`, `mantleRiseSpeed`. The top: `mantleTopJump`, `mantleCarry` (off), `mantleCarryFrom`, `mantleThin` |
| Big slam | `bigSlamHeight`, `bigSlamRecover`, `bigSlamReach`, `bigSlamEye`. Hit: `FEEDBACK.bigSlamDamage`, `FEEDBACK.bigSlamKnock` |
| Wall climb | `climbFacing`, `climbSteps`, `climbHeight`, `climbTime`, `climbMinAir`, `climbMinVy`, `wallPress` |
| Cling | `clingSlideStart`, `clingSlideMax`, `clingSlideBuild`, `clingViewEase` |
| Wall jump | `wallJumpOut`, `wallJumpUp`, `wallJumpTurn` |
| Ledge hang | `hang`, `hangMinRise`, `hangRoomMin`, `hangEyeBelow`, `hangSettleSpeed`, `hangCooldown`, `hangRegrabRise`, `hangGrabReach`. Peek: `hangPeekRise`, `hangPeekPitch`, `hangPeekRate`. Shimmy: `hangShimmySpeed`, `hangStepMax`. Off it: `hangDyne*`, `hangLeap*`, `hangKick*`. Low window: `crouchEntryHold` |
| Pipe | `pipe`, `pipeMinWidth`, `pipeMaxWidth`, `pipeMinHeight`, `pipeMinAir`, `pipeClimbSpeed`, `pipeSlideSpeed`, `pipeFastSlide`, `pipeOrbitSpeed`, `pipeJumpSpeed`, `pipeJumpUp`, `pipeCooldown` |
| Springboard | `spring`, `springReach`, `springUp`, `springMinSpeed`, `springBelow`, `springAbove`, `springCooldown` |
| Air assassination | `airAssassinate`. Who: `dropKillMinAbove`, `dropKillMaxDrop`, `dropKillRadius*`, `dropKillLookDown`. Dive: `dropKillSpeed`, `dropKillGravityScale`, `dropKillMaxSpeed`, `dropKillHoming`, `dropKillSteer`, `dropKillMaxTime`. Hit: `dropKillHitDist`, `dropKillHitHeight`, `dropKillImpact*`, `dropKillDamage`, `dropKillBladeForce`, `dropKillSlamForce`, `dropKillShock*`, `dropKillHitStop`. After: `dropKillRecover`, `dropKillEye`. Poses: `ANIM.diveRoll`, `plungeTime`, `driveTime` |
| Climb start, lips | `climbIntent`, `climbGrace`, `lips`, `lipOutWall`, `lipOutAir`, `lipRise`, `lipAhead`, `lipPull`, `tuckTime` |
| Wall run lanes | `wallLanes`, `wallLaneAhead`, `wallLaneRate`, `ribSlip`, `wallRunLookIn`, `wallRunGap`, `wallRunRise`, `wallRunDive`, `wallRunLook*`, `wallCornerTurn`, `skimKeep`, `wallSoon`, `VIEW.wallSoonRoll` |
| Landing roll | `roll`, `rollBefore`, `rollAfter`, `rollTap`, `rollTime`, `rollBoost`, `rollBoostHard`, `rollCap`, `rollCapHard`, `rollSteer`, `rollJumpFrom`. After it: `flowDecel`, `flowTime`. The head: `ANIM.tumble`, `ANIM.tumbleLean` |
| Perch, spin | `perch`, `perchWidth`, `perchMinDrop`, `perchCatch`, `perchEye`, `perchTime`, `perchLeap`, `perchLeapUp`, `pipeSpinMax`, `pipeSpinBuild`, `pipeSpinFling` |
| Vault | `vault`, `vaultAuto`, `vaultHold`, `vaultMinSpeed`, `vaultAutoSpeed`, `vaultReach`, `vaultFacing`, `vaultMinRise`, `vaultMaxRise`, `vaultMaxDepth`, `vaultMaxDrop`, `vaultStepDown`. Shortest vault where there is room: `vaultMinTime`. Head path: `vaultEyeOver`, `vaultEyeLand` |
| Body animation | `ANIM` in `moveAnim.ts`. `ANIM.camera` is the comfort knob. Hand and leg placement: the targets in `MoveAnim.update` and `LEG_POSES` in `viewmodels/legs.ts` |
| Hands and boots, volume | `FEEDBACK.bodyVolume` |
| Ramp stickiness | `snapMaxSeparation`, `snapDown` |
| Speed feel | `VIEW.fovSpeedAdd`, `fovSpeedFrom`, `fovSpeedFull`, `FEEDBACK.speedLinesFrom/Full` |
| Head motion | `VIEW.bobHeight`, `bobSide`, `dipOmega`, `dipZeta` |
| Footsteps | `strideBase`, `strideFromSpeed`, `FEEDBACK.footstepPitch` |

## The body in first person

`src/player/moveAnim.ts`, one `MoveAnim` owned by the Player and stepped at the end of its frame. It reads movement state
and never changes it. It holds plain numbers, so `moveAnim.test.ts` drives it with a fake player. Three consumers:
CameraRig adds `camRoll`, `camX`, `camY`. The viewmodel rig adds `gun*` to the weapon, gives the left arm to `hand*` by
`handW` (the right arm, mirrored, when `handSide` is +1), passes the gun to the left hand by `swap`, and poses the legs from
`legs*` (docs/notes/viewmodels.md). `handCurl` closes the fingers on a grip. `pullHand` supplies the second
palm during a wall or pipe climb.

**The hand-off** (parkour update, part 2). A wall on the right takes the right hand: on a wall run with `wallSide` +1, and
clinging turned with the wall to the right of the view (the same `climbNormal` test the cling's left hand uses). A linear
clock runs 0 to 1 over `ANIM.handoff` (0.15 s) and back the same way when that ends; `swap` is it eased. While the clock is
above 0, `handSide` is +1 and `hand*` is the right hand on the wall, written as the left hand's wall pose and mirrored by the
rig; its weight is `smoothstep(0.5, 1, clock)`, so the right hand stays on the gun until the gun has crossed, and is back on it
before the gun leaves the left. When a new grip is needed, the return takes `ANIM.gripReturn` (60 ms). Nothing blocks firing: there is no
`weapons.occupy`, the shot leaves from the muzzle wherever the gun is, and the gun keeps full accuracy (nothing in the weapons
reads the hand). The climb still hides the gun with both hands on the wall.

Rules that must stay true, each held by a test:

- **No pitch and no yaw, for any move that leaves the gun in hand** (a landing roll turns the head over with the hands off it). Shots leave from the eye along the look, not from the camera, so a pitched camera
  is a crosshair that lies. The layer has roll and offsets only, and the offsets are clamped to `ANIM.maxOffset` (9 cm of
  parallel shift, less than the landing dip already there). The old pitch kick on a mantle is gone while the layer is on.
- **Every channel returns to exactly 0.** Weights fade with a snap at 0.001 and springs rest at 1e-4, so the level-view
  test still reads exactly 0 a second after any move.
- **A move can be cut at any moment.** Curves set targets and springs follow them, so a throw mid-mantle or a slam out
  of a wall jump never shows as a jump in a channel. Roll is clamped to `ANIM.maxRoll` (4.6 degrees) whatever stacks.
- **A working gun is left alone.** The rig scales the weapon part to a fifth while firing, reloading, swinging or drawing,
  and keeps the left hand on the weapon through a reload, a swing, akimbo and anything the off-hand is doing. The first
  shot counts too: it brings the gun out of the pose at once, and the muzzle the weapon system is given for it is already
  there (`settleMuzzle` in the rig), so the flash does not start from a dipped gun.
- **Its sounds go with it.** Hands and boots are played through `MovementFeedback.body`, which is silent while the layer
  is off. The vault's own `vault_over` stays, because the vault has its own switch.

| Move | Camera | Weapon | Hands | Legs | Sound added |
|---|---|---|---|---|---|
| Mantle | Roll toward the hand through the climb, a dip and counter-roll at the top | Dips down and away, muzzle low | On the ledge, coming down the screen as the body rises, then pushes off | | `hand_plant`, `boot_scuff` at the top |
| Vault | Roll and a shift over the planted hand, a dip on arrival. Head path is the Player's | Carried high, canted outward | Planted on the cover, sweeping back along the bottom of the view | Swing through on the right | `hand_plant`, `vault_over`, `boot_scuff` |
| Wall run | The rig's own roll, plus a shift away from the wall | The rig's own cant. With the wall on the right, passed to the left hand in 0.15 s and back after | Trails on a wall to the left, riding the stride. With the wall on the right it holds the gun, and the right hand trails on the wall | | `hand_plant` on either side, `wallrun_slip` as grip fades |
| Wall jump | Roll and shove away from the wall | Shoved, when the wall is on its side | Pushes off a wall to the left | | `boot_scuff` |
| Slide | Banks through turns and drops on entry | A little more cant | Touches the floor on the way down | Lead with the boots, inside knee tucked | `hand_plant`, a tenth of a second in |
| Slide-jump | A lift | Pops up out of the cant | | | `slide_jump` |
| Double jump | A lift | Tucks in | | | `gear_rustle` |
| Hard landing | Extra dip, scaled from 10 to 26 m/s | Drops and recovers slowly, scaled the same | | | `gear_rustle` |
| Dash | Roll into a side dash, none straight ahead | Lags the other way | | | |
| Slam | A dip on impact | Driven down in the fall | To the ground on impact | | `hand_plant` |
| Big slam | A harder dip; the eye goes down to 1 m and back (Player) | Driven into the floor, recovering over 0.6 s | A fist into the floor, knuckles down | | `hand_plant` twice, `land_hard` low, `slam_impact` low |
| Wall climb | A little roll into each pull, alternating | Put away: down and out of the view | Alternating reaches while the other hand bears weight | | `parkour_wall_climb` on each pull |
| Cling | | Out, as at rest; in the left hand with the wall to the right | Flat on the wall while facing it; trailing on it, as on a wall run, with the wall to the left; holding the gun with the wall to the right (the right hand on the wall); back on the gun with the wall behind | | `parkour_wall_cling_loop` follows slide speed |
| Long fall, ledge drop | A dip for the missing step | Floats up with fall speed | | | `boot_scuff` off the edge |
| Ledge hang | A small alternating roll per shimmy step | A touch low; comes up ready as the body peeks | Grips the lip ahead, high, coming down the screen as the body peeks; trails on it with the ledge to the left; with the ledge to the right the hand-off gives the gun to the left hand | | `parkour_ledge_grab`, `parkour_ledge_shimmy` every 0.55 m, peek and release cues |
| Pipe | Alternating roll per pull | Put away while pulling up; out while holding or sliding | Hand over hand up it while pulling; one hand on it ahead (or trailing, or the hand-off on the right) while holding | | `parkour_pipe_grab`, `parkour_pipe_climb` every 0.55 m up, slide loop and stop |
| Springboard | A lift | Tucked in, muzzle up | | | `parkour_springboard` |
| Air assassination dive | A small tension roll | Blade: high toward the middle, point down hard (pitch -0.85). Gun: angled down and out to the right (pitch -0.45, yaw +0.16) | Blade: forward, steadying. Gun: reaching ahead and down, open | | `slam_start`, `gear_rustle` |
| Air assassination finish | A drop and a kick of roll (opposite ways for blade and slam) | Blade: driven straight down 0.36 s and back. Slam: driven into the floor 0.42 s with a quick spring up | Blade: braced, following it down. Slam: open hand pressed down low | | Blade: `sword_hit2`, `wet_squelch`. Slam: `slam_impact`, `land_hard`, `hand_plant` |

A jump winds up through the shoulders. A bounce has a longer lift. The ledge leap reaches high, leads sideways or
pushes away according to the jump direction. The fall and landing poses give way to another jump or dash.

Off-switches: `?moveanim=0` removes the layer and its hand and boot sounds, and puts the mantle's old pitch kick back.
`?movecam=0` keeps hands, weapon and legs and drops the camera part. `?legs=0` hides the legs. The lab panel has all three
as boxes. The saved Parkour camera motion slider also scales the rig's own effects.

`VIEW.wallRoll`: the roll follows Titanfall, with the head tipping away so the wall rolls under the feet. DESIGN says "rolls
toward the wall". Flip the sign of `wallRoll` for the literal reading.

## Measured

From the bots, on real Rapier, in Chrome and in Node. Feel rows are at 240 fps for resolution. Before is the build the owner
played. Bots cannot judge feel: these are distances and times, not a verdict.

| Mechanic | Before | After | Target |
|---|---|---|---|
| Run speed, time to it | 17, 0.18 s | 12.5, 0.18 s | 11-13, 0.25 s or less |
| Stop time, distance | 0.16 s, 1.39 m | 0.13 s, 0.83 m | |
| Reversal (W to S, A to D) | 0.34 s, overrun 1.52 m | 0.23 s, overrun 0.38 m | |
| Drift after a 90 degree turn | 2.11 m in 0.24 s | 0.38 m in 0.06 s | almost none |
| Landing at 28 m/s, W held, back to a run | 0.38 s, 8.8 m | 0.20 s, 4.0 m | about 0.25 s |
| Landing with no keys, skate | 2.38 m | 0.83 m | |
| Held Space, 3 s | 5 jumps | 1 jump | timed skill |
| Hop 30 / 50 / 100 / 200 ms late, from 24 m/s | n/a | 24 / 24 / 15.3 / 12.5 | window, then friction |
| Timed hops, W only | 0 m/s lost | 0 m/s lost | |
| Strafe, near-perfect, 10 hops | 17 to 52.2 | 12.5 to 26.8 | 26-30 |
| Strafe, steady hand at 60 degrees/s | 35.7 | 23.7 | |
| Strafe key alone, near-perfect | 46.2 | 25.3 | |
| Slide on flat | 52 m, 3.8 s | 13.8 m, 1.2 s | 12-16 m |
| Slide downhill 20 degrees, peak | 29.5 | 25 | keeps gain |
| Dash exit, peak, press to full stop | 24, 34, 11.4 m | 13, 26, 4 m | near run speed |
| Jump, double jump | 1.93 m, 3.67 m | 1.38 m, 2.54 m | about 1.4 m |
| Air time | 0.73 s | 0.57 s | heavier |
| Wall lean 6 degrees, real / reported | 14.9 / 16.9 | 12.4 / 12.4 | |
| Wall lean 45 degrees, real / reported | 10.4 / 12.0 | 8.84 / 8.84 | |
| Wall runs from a jump while hugging a wall | 1 | 0 | none by accident |
| Unasked climb, running at a 1.2 m crate | 1 | 0 | none |
| Mantle from a jump, 2.4 m block, rise speed | 0.08 s, 15.3 m/s | 0.18 s, 7 m/s | no yank |
| Speed FOV at run / at 27 m/s | +4.2 / +8.4 | 0 / +5.5 | at most +6 |
| Strafe roll, peak | 1.6 degrees | 0 | tiny or zero |
| Roll left over, after any motion | up to 0.016 degrees | exactly 0 | exactly 0 |

**Parkour pass** (2026-11-10), headless at 120 fps unless it says live:

| | Before | After |
|---|---|---|
| Jump pressed 1.4 m from 1.1 m cover at 12.5 m/s | A jump over it | Vault: 2.6 m in 0.208 s, no landing event |
| Ground covered in a vault, press 0.6 to 1.8 m out, at 12.5 and at 20 m/s | n/a | The entry speed in every frame. Live on the range: 12.5 m/s real for presses 0.7, 1.0 and 1.5 m out |
| The same before the path was made whole ticks at the entry speed | n/a | 8.3 m/s from 0.6 m out, 10.3 from 1.0, and 8.6 to 13.4 at an entry of 20 |
| Eye through that vault | n/a | Up 0.14 m, then down to 1.42 m above the floor. Fastest it moves is 4 cm in a 120 Hz frame, 4.7 m/s |
| Vault off cover on the edge of a 1.4 m deck: fastest the eye moves inside the vault | n/a | 1.6 cm a frame, level. Then an ordinary fall and a landing at 9.3 m/s. It was 21 cm in one frame |
| Cover with a wall 1.5 m behind it, press 0.6 m out | A jump | A 0.15 s vault at 12.5 m/s |
| Jump pressed again during a vault | n/a | A ground jump off the far side, double jump kept. It was a double jump with the feet on the floor |
| Jump pressed during a climb | Double jump spent as the climb ends | A jump off the top, double jump kept |
| First shot half way up a climb: muzzle against its place at rest, live, shotgun | n/a | 2 cm. It was 20 cm low and 7 cm left |
| Vault over a 1.2 m crate 2 m deep | A jump | Over it at the entry speed |
| Run into cover, no key | Stops | Stops (vaults with `vaultAuto`) |
| After a mantle: ticks in the air, feet drop | 6, 13 mm | The same. 0 and 0 with `mantleCarry` 0.57, which is off |
| Camera pitch off the look in a mantle, live | 2.1 degrees | 0.6, all of it the landing nod that follows |
| Camera pitch or yaw added by the body layer | n/a | 0 |
| Most roll from the body layer, live: vault, mantle | n/a | 3.3, 1.6 degrees |
| Wall run on a 2 km wall, and on 4 m panels | 1.43 s | 1.43 s |

Wall lean at 12.5 m/s with each fix applied, real / reported: 6 degrees 1.45 / 12.43 before both, 12.43 / 12.44 after the
`slideAlong` fix, 12.43 / 12.43 after both. 45 degrees: 1.09 / 1.51, then 1.3 / 1.49, then 8.84 / 8.84. Every lean from 1 to 75
degrees matches run speed times cos(lean) to 0.02 m/s.

Chain: run 12.5, slide 13.7, jump 13.7, wall run 13.2 then 15, kick 18, dash 26, 18, slam, slide 20. No link drops below run speed.

| Other | Result |
|---|---|
| Wall run | gravity-free 0.93 s, 1.45 s and 21.6 m in total, 1.35 m lost, exit 14.4 |
| Corridor zig-zag, 5 m wide, 6 kicks | 12.8, 18.0, 18.8, 19.5, 20.0, 20.5, 20.9 |
| Mantle | 0.8 to 3.2 m from a jump at 12.5 m/s, none from the ground |
| Stairs at run speed | minimum 12.49, zero air frames |
| Curbs 8 to 44 cm at 12.5 and 40 m/s | no speed spike, peak vy 0 |
| Fired at a wall at 60 and 150 m/s | no tunnelling |
| Flat-ground exploit loops | jump-slam-slide 18, dash-jump 18, slide-hop 19.4. All below strafing |
| Frame rate | strafe 26.7 / 26.8 / 26.9 at 30 / 60 / 144 fps, and the planted-feet numbers agree within 0.12 m |

From a full run: a jump clears 7.3 m, jump and double jump 14 m, plus one dash 19.1 m, plus two dashes 23.8 m.

**Kill House, real map:** 6 degree lean along the ring and court walls holds 12.4 m/s real and reported. Every door from both
sides passes (796 of 796), 71 wall runs with no catches, 0 frames inside geometry. The lean carries the capsule 0.4 m into a
door gap, so it bumps the next jamb, a real collision, and recovers within 0.1 s.

CPU is about 0.2 ms per frame for the whole player on the course. A tick costs one ray plus one or two capsule casts.

## Contract changes

All additive, in `src/core/contracts.ts`:

- `Action`: `callinWarthog`, `callinOrbital`, `callinBlackSun`, `callinNuke`.
- `InputSystem`: `frameLook`, `bindingsFor`, `labelFor`, `rebind`, `conflicts`, `resetBindings`, `captureNext`.
- `CameraRig`: `fov`, `setBaseFov`.
- `PlayerSystem`: `push`, `speed`, `state`, `crouched`, `slamming`, `mantling`, `dashCharges`, `groundSurface`, `wallSide`,
  `stridePhase`, `sensitivity`, `invertY`, `lookScale`. `heal` gained an optional `overheal`.
- `PlayerModifiers.infiniteDash`, new type `PlayerMoveState`.
- `Player.holdToHop` is on the class only, not on `PlayerSystem`.
- `GameEvents`: `player:jumped` flags, `player:slam` radius and `big`, `player:slamstart`, `player:mantle`.
- `PlayerMoveState` adds `climb` and `cling`.
- `MovePose` adds `handSide` and `swap` (the hand-off).
- `PlayerMoveState` adds `hang` and `pipe`. `PlayerSystem` adds optional `hanging`, `peeking`, `pipeClimbing`, `sprung`.
  `player:jumped` adds `spring`. The co-op pose's `MOVES` gains `hang`, `peek`, `pipe` on the end (`src/net/pose.ts`); the remote body
  draws them standing, off the ground, and the host's targeting and attacks treat them as off the ground.
- The overhaul: `PlayerMoveState` adds `roll` and `perch`; `PlayerSystem` adds optional `rolling`, `rollProgress`, `perching`,
  `wallSoon`; `GameEvents` adds `player:roll`, `player:perch`, `player:lip`, `player:wallcorner`, and `roll` on `player:landed`.
  `MovePose` adds `holds`, `holdW`, `tumble`, `tumbleRoll`. The co-op pose's `MOVES` gains `roll` and `perch` on the end: a friend is
  seen going over (`remoteLegs.ts`), with the gun put away, and crouched on the post with it out.
- Phase 2: `PlayerSystem` adds optional `dropAssassinating`; `GameEvents` adds `player:dropkill`. `MoveSource` (`moveAnim.ts`) adds
  optional `dropAssassinating` and `dropKind`.

## Known limitations

- **This tuning has not been played by a human.** Every number comes from bots. `runSpeed`, `groundAccel`, `groundGrip`,
  `landWeightSlow` and `dipPerImpact` deserve hands first. All of it is live-tunable in the sandbox.
- **Other systems still assume the old numbers.** Not owned here, each one line: `PLAYER_GRAVITY = 28` in `world/objects.ts`
  and `GRAVITY` in `world/verify.ts`, so pads aimed for 28 now land short. `TUNING.groundSpeed = 17` in `weapons/data.ts`, so
  the Buzzsaw slows the player less than intended. `GROUND_TOP`, `REDLINE` and the 60 m/s dial in `ui/hud/tach.ts`.
  `overdriveFloorSpeed` 17 and `overdriveTopSpeed` 45, `OVERDRIVE_MIN_SPEED` 25 and `speedTiers` in `progression/data.ts`:
  25 m/s is now close to the strafe ceiling, and tiers above 20 need a pad or a blast. The 45 m/s in `ui/hud/crosshair.ts`
  and `smoothstep(13, 46)` in `audio/foley.ts`. Crucible gaps were tuned for 17 m/s: the 18 m ring gap now needs a dash.
- **`player.speed` during a mantle or a vault** keeps saying how fast the player was going, on purpose, so readouts and
  Overdrive do not blink to zero. In a mantle horizontal position does not change in that time (unless `mantleCarry` is
  set). In a vault the body really covers that speed, tick for tick, and a test measures it by position.
- **The campaign's cable gallery can be crossed without a wall run, and its tests do not see it.** Found here, not caused
  here. On `campaign/parkour.test.ts`'s own lane, 46 of its 238 jump-and-dash timings end on the far deck, 37 of them by
  catching the far lip, with the mantle carry and without it. The tests pass because `across` reads the first frame the
  body stands, and a body on the lip has its centre up to 0.25 m short of the edge. The mantle carry is how it showed:
  at 0.57 it puts the centre past the edge and turns two tests there and one in `outpost-map.test.ts` red, and at 0.25 it
  stands the body on the lip of the LZ cut before `onTop` thinks it has arrived. So the carry is off until those tests
  judge a crossing a moment later than the first standing frame. The 2 m face below the gallery's far deck is what gets
  caught: a deeper drop, or a far lip that cannot be climbed, would close the hole. Not owned here.
- **The body layer has not been played by a human.** Placement was judged from frozen stills, at a few frames a second
  on a busy machine, never in motion. Timing is the part to distrust: a vault at a run is 0.2 s, and the hand has to
  arrive, plant and leave inside it.
- **A vault takes the jump.** Within reach of cover no deeper than 2.6 m, a jump press while running at it is a vault, so
  jumping onto a crate needs a start further back, or `?vault=0`. Nothing has been played to say whether that is right.
- **A vault from close in lands further out.** The path is never shorter than `vaultMinTime` of running where there is
  room: 2.5 m at a run, 4 m at 20 m/s. That is where running would have put the body anyway, but the player has no
  steering for that fifth of a second. `vaultMinTime` 0 ends every vault as soon as the body is clear of the cover.
- **Vaulting is still on a key, not automatic.** Running into cover with no key stops, as before. Space held from before counts as the key (`vaultHold`). The no-key version is
  `?vault=auto` or the lab box. See DESIGN section 13 and "Movement inputs" above.
- **Two-handed pulls** use the standard first-person rig when both hands are available. A mantle stays one-handed.
  Custom rigs and active hand actions can keep a hand on the carried item.
- **The wall jump's gun shove ignores the hand-off.** Kicking off a wall on the right shoves the gun as if it were in the right
  hand, mirrored with it while the gun comes back.
- **Course design.** A run-up jump, climb and mantle can reach about 5.5 m. The campaign wreck uses `noClimb`
  on the hull to keep the double jump lesson intact. The campaign and Outpost route tests cover it.
- **The cling's view limit is on yaw only.** Pitch is free, as everywhere.
- **A vault goes through bodies.** `enemies/contact.ts` only names the mantle, but its nudge needs `state` to be ground,
  crouch or air, so a vault is never pushed off its path, and a solid body's hold-off only writes a velocity the vault
  ignores. Light bodies are still shoved aside by the run. Read from the code, not played.
- **`player.speed` in an inside corner** flickers between 0 and about 1 m/s, averaging 0.2, while real motion is 0. The second
  wall is inside the skin gap, so a tick can end before it clips. Nothing that reads speed reacts to that little.
- **Players pass through enemies.** The capsule only collides with `CG.World`. To change it, set `MOVE.collisionMask`, but
  enemy colliders would then need to stop the capsule without snagging it at 40 m/s.
- **Crushers push out through the stuck check**, which takes 3 ticks. Moving decks carry the player through `rideGround`,
  and that motion is not in `velocity` or `speed`.
- **A head-on wall hit stops the player**, unless the wall can be mantled. That is deliberate but it is the one remaining
  place momentum simply ends. An overhang lip clips speed the same way.
- **Slam damage lives in `feedback.ts`** (`slamEnemies`, type `crush`, source `slam`, 30 to 140 by height). No other system
  handled the base shockwave, so it is here. Move it if enemies grow their own handler.
- **Ctrl+W closes the tab** on Windows and Linux with Ctrl as the slide key, and a page cannot stop that. While locked,
  `beforeunload` asks first, and in fullscreen `navigator.keyboard.lock` blocks it. C is the safe binding.
- **Rapier allocates a small hit object per cast.** Two or three per tick, not avoidable from JS. Everything of ours is reused.
- **One stray fall** in a first 120 s map run ended at (80, -39, -105), under solid floor, and it did not repeat in 600 s of
  the later run. The origin was not found. `rescueIfLost` brings a player back to a spawn 25 m below the world bounds.

## Testing

```
node tools/scripts/parkour-snags.mjs office 3000                    # where a real map takes a run away from the player: counts, before against after
node tools/scripts/parkour-snags.mjs --roof 600                     # how often a plain try at the Office's roof makes it
PF_DO=lamp node tools/sheet.mjs --port 5284 --url "/?autostart=1&map=office" --script tools/scripts/parkour-flow.mjs --out tools/out/x/lamp.png
                                                                    # the new moves flown by a pilot: window, cling, lamp, spin, roll, sign, corner, pillar
npx vitest run src/player/movement.test.ts                         # one file at a time on this machine. Also moveMath, park, vault, moveAnim, climb
node tools/shot.mjs --url "/?map=range" --script tools/scripts/parkour-live.mjs --dpr 2 --w 1440 --h 900 --wait 500 --timeout 280 --out tools/out/parkour/pk.png
                                                                    # every move on the range's strip, frozen mid-move. PK_WEAPON, PK_ONLY, PK_SHOTS=0
                                                                    # PK_ONLY=bigslam,climb,cling,chimney for the parkour update
node tools/shot.mjs --port 5197 --url "/?map=range" --script tools/scripts/handoff-live.mjs --dpr 2 --w 1440 --h 900 --wait 500 --timeout 400 --out tools/out/handoff/h.png
                                                                    # the hand-off: every weapon on a right-side wall run, mid-motion, firing, a swing, the cling.
                                                                    # HO_IDS, HO_STEPS. --port 5197 runs a private server without HMR, which others' edits would reload
npx tsx tools/scripts/movement-headless.ts [bot...] [--fps 60]     # bot numbers in about a second
node tools/shot.mjs --url "/?sandbox=movement" --script tools/scripts/movement-bot.mjs --out tools/out/movement.png --wait 500
node tools/shot.mjs --url "/?sandbox=movement&map=killhouse&seconds=120" --script tools/scripts/movement-map.mjs --out tools/out/movement-map.png --wait 500
node tools/shot.mjs --url "/?sandbox=map&map=killhouse" --script tools/scripts/movement-killhouse.mjs --out tools/out/kh-move.png --wait 1500 --timeout 280
node tools/shot.mjs --url "/?autostart=1&map=killhouse" --dpr 2 --w 1440 --h 900 --script tools/scripts/movement-live.mjs --out tools/out/live.png --wait 500 --timeout 200
```

Bots `feel` (planted feet), `wallslide` (real progress against reported speed at every lean), `roll` (camera.rotation.z) and
`intent` (nothing by accident) are the ones to rerun after changing the ground numbers. Run `feel` with `--fps 240`.

Bots live in `src/player/testkit/bots.ts` and touch the game only through `input.simulate`. In the sandbox click to play: keys
1-0 pick a lane, R restarts it, T runs the chain bot. `?map=killhouse` or `?map=crucible` plays on a real map.
