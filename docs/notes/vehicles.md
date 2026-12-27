# Enemy vehicles

`src/enemies/vehicles/`, sections 17 and 22 of DESIGN.md, `docs/campaign/MISSION.md` for where they go. `EnemyManager.vehicles` builds only on the Outpost, a mission or the Test Range. On the swarm it is null and nothing here runs. The header of each file says what it holds.

## What is built

| Kind | Name in play | Bullets | Dies to | Weapons |
|---|---|---|---|---|
| `humvee` | Scout car | Count, cab goes through to the driver | About a magazine, one rocket, a grenade or two | Roof gun with a real gunner |
| `truck` | Troop truck | Count, as above | The same, a little more | Roof gun with a real gunner, men out of the back |
| `tank` | Main battle tank | Sparks and the armour marker | Direct rockets and shells. Five on the hull, measured with the real launcher, and three on the engine | Laid main gun, roof gun |
| `chopper` | Attack helicopter | Nothing, but the door gun counts on tail, rotor and cockpit (`SKIN_BULLETS`, 0.22 of a round: 13 of its 60 now, 30 times a second, where the M134 did 4.8 sixty times) | Tail or rotor off, one perfect autocannon round in the cockpit, or enough of anything else that is direct | Chin gun, rocket salvos |

**Locational damage.** Each part in `data.ts` is a box and a real collider, so what the bullet stops on is what took the hit.

| Part | Breaks at | What it does |
|---|---|---|
| Track | 190 | Stops the tank where it is. The turret still fights |
| Engine | 420 | Top speed 45%, reload 1.6 times longer, burns 14 health a second |
| Turret | 460 | Ring jammed: 22% traverse, and the roof gun goes |
| Tail | 200 | Spins and comes down over about 4 s |
| Rotor | 420 | Drops like a stone. Two rockets, because its box is wide and a near miss from below lands on it |
| Cockpit | none | 1.6 times, and 5 times on top for an aimed shell |

**Weak points** (`weak` in `data.ts`, found by `Vehicle.weakAt` from where the round landed, not by a collider). A rocket or
shell direct hit, a Sabot dart, or an AUGER 20 mm round that lands in one takes at least its share of the whole machine, plays
`vehicle_weak_point` and shows the broken-armour marker. Both the Sabot (`SABOT_ON_ARMOUR` = 0.1 of its 600: 17 tank hull, 11
chopper body) and the AUGER (`AUGER_ON_ARMOUR` = 0.2 of its 650 / 800 Tungsten: 8 / 7 tank hull, 5 / 4 chopper body; spall
fragments `auger_spall` bounce) hurt armour anywhere; weak points are where it counts.

| Weak point | Where | Rockets to kill | Sabot darts | Also |
|---|---|---|---|---|
| Roof | The hatch on top of the turret, turning with it | 1 | 2 | "THROUGH THE HATCH" |
| Ring | The thin band under the turret's overhang | 2 | 4 | Locks the main gun: it stops turning, reloads 2.5 times slower and fires where it points. The roof gun still turns |
| Vents | The engine deck | 2 | 8 | |
| Pilot | The glass over the helicopter's pilot | 1 | 1 | "PILOT DOWN" |
| Tail rotor | The end of the tail boom | | | Takes the tail: it spins down |

A soft-skin at 28% health stops, its men get out, and it goes up 4.5 s later unless something finishes it first. Shooting the driver through the cab stops it dead with the horn stuck on.

## Using it

A mission orders them with the `vehicle` step. `state: 'parked'` is a machine with nobody in it and `state: 'wrecked'` is one that died before this beat: both go on nobody's books. `holds` drives the route tail first, keeps it there, and turns to the mark's `yaw`. A held tank's wreck has `keep`, so nothing clears it.

```ts
const v = ctx.enemies.vehicles;
v.spawnGround('truck', { x, y, z, route: [{ x, z, hold: 0 }], tag: null, crew: ['trooper'], crewTag: null, holds: false, holdYaw: NaN, parked: false });
v.spawnChopper(from, marks, null);      // replaces any chopper already up
v.describe();                           // one read of everything
```

`vehicle:destroyed` is the event. At most one chopper is alive: a mission's second order waits for the first to go. Eight ground vehicles at once and 14 wrecks, oldest first, except any with `keep`.

**Air to air.** `GunnerStrike.scan` flies the player's pilot at the enemy chopper when one is up. The enemy chopper drops 16 m under the player's aircraft and bursts of its gun cost him 1.2 s of seat time each.

**The ride.** A `ride` step with a route is `progression.boardFlight`, on `src/vehicles/flight.ts`: the Packmule follows the marks, calls `ride:<mark>`, cannot be left, and its belt never runs out. A mark with `hit: true` sets it on fire. The body waits at the last mark, and the aircraft stays there with its rotors running down.

**Painted by the Quiver.** `paintable(out)` lists every live vehicle and the chopper for the player's launcher, and a `Vehicle` is a `MissileTarget` as it stands: `center`, `alive`, and two getters, `aimLift` (half the roof height on the ground, 0 on the chopper, so a missile flies at the hull and not the wheel base) and `paintRadius` (its larger half extent, so its own hull is not cover in front of it on the line-of-sight ray, and so a spare mark prefers it). One salvo took a tank from 1000 to dead on the range: four direct hits at the shaped charge's double, 220 each, and their splash.

**Lab.** On `/?map=range` the panel has a row of vehicle buttons. AI off parks one at the crosshair to shoot at. AI on drives it in past the player, with men, shooting. `tools/scripts/vehicles-live.mjs` is the bot, with `VEHICLES_STEP` set to `models`, `fight`, `threat`, `wreck`, `air`, `dogfight` on the range or Kill House, and `soft`, `heavy`, `turn`, `insertion` on the real map.

**The main menu flies the Packmule too.** `src/ui/backdrop/cabin.ts` builds `UTILITY_AIRFRAME` and the `M134` spec from `src/vehicles/` into its
own scene with plain materials, so a change to the cabin, the door or the gun shows in the menu's background as well. The spec is still
named `M134`, and is the 20 mm rotary cannon since the door gun's rework: thicker barrels on a wider circle, in a muzzle clamp. It adds a lining over the
forward bulkhead, because the cabin's front wall and the nose's end cap share the plane z = 2.5 and fight where both can be seen from inside,
and some fittings only the menu has: hazard stripes on the sill, a seal and grab handle on the forward door post, and a pedestal from the
pintle down to the sill, with an ammunition can at the end of the feed chute. In the game the gunner holds the gun and nothing shows under
the pintle; parked and unmanned, it needed a stand.

## Why it is like this

- **No physics bodies.** A kinematic chassis along a route, with weight added by `Driver`: limited acceleration, a braking curve worked out from the road left, wheels that lag the driver, and a spring under the body. A tank a blast can shove is a tank that can leave the road and strand a mission.
- **Moved colliders, like the campaign's doors.** One per part, and they stay with the wreck as cover.
- **The roof gunner is a real soldier**, pinned to the seat with no brain, so he can be shot off it and gore works. If his legs go he falls off, and the gun stops.
- **The tank's gun is a rhythm.** Traverse, lay with the laser up, a window to move, fire. It remembers for 8 s, so hiding from it does not stop the shell.
- **Wrecks are shut doors to the soldiers.** `closeGround` takes the ground off the route graph. They are not in the cover map, which is built at load, so men do not choose to use one.
- **A wreck is never its own ground.** `groundUnder` leaves out live craft and what a wreck passes as `ignore`, down to
  `nav.groundHeight` (`solid`): without that a helicopter shot down in the air stood on its own hull and climbed 40 to 140 m, a step a frame.
  A drifting hull that meets a wall (`WALL_STEP`, `inSolid`) drops down its face. Live check: `tools/scripts/heli-wreck-rise.mjs`.
- **Men have no bodies.** `shoveFrom` moves them out of vehicles and wrecks.

## Co-op

Vehicles live on the host. A guest draws each one as a working copy (wheels, tracks, springs, turret, barrel, roof gun, thrown
tracks, fires, engine sound) from `GroundVehicle.wire()`, cannot walk or shoot through it, and gets the same wreck when it dies
(`Wreck` with `ghost`, on its own colliders, the tank's turret thrown the same way). `docs/notes/coop.md`, "Enemy vehicles on a
guest are working machines". The attack helicopter flies on guests too, and comes down as the same wreck.

## Not done

- No vehicle shows on the minimap, apart from a roof gunner.
- Drones and ATVs from section 17 are not built.
- Men in a truck are not visible until they get out.

# Taking and leaving a vehicle

`VehicleSystem.hijack` releases the driver, any live gunner and the passengers still aboard. The tank's default crew
uses three hatches. A truck uses its cab and tailgate. `Crew.next` accounts for a passenger once, including anyone
who already dismounted. An empty parked vehicle has nobody to throw out.

Local takeovers pass the original ground model or helicopter airframe to `DriveableManager`. The gunship pool gets
its frame back when the captured vehicle is disposed. `HIJACK_MAP` selects driving controls. The captured kind selects
the body, dimensions and stations. The hull keeps its velocity and remaining fraction of health.

The Jackal carries the hybrid roof mount, including the Jackal in Desert Raid. Captured trucks, scout cars and tanks
use a single .50 with zoom. The Aegis has separate first-person models for its main gun and commander station.
The Warthog pilot hears one sustained burst while shots are leaving the plane. A bailout cuts the burst immediately
and leaves the abandoned engine running.

On wheels, easing off the throttle lets the vehicle coast. Hold the handbrake with steering and throttle to slide,
then release it to regain grip. A straight handbrake pull stops much faster. Jet throttle changes by elapsed time.

The quad and motorcycle drivers can use slot 6 in either camera view. The chase camera looks over the shoulder,
but shots originate at the saddle so firing over a wall still requires a clear line from the rider.

An occupied hull takes damage through the driver's interceptor. Once empty, it takes direct hits through its parked
collider and blast damage by distance to the hull, even while coasting. Crashes and hits bend the nearby body panels
on a private copy of the mesh. Dents survive a local takeover. They do not change the collision shape or replicate
over the network. Moving tank tracks progressively fold lighter ground vehicles and wrecks along the path they cross.
A second pass can crush the remaining panels. Crushed shells no longer block the road or offer a seat.

Fast-rope passengers bail out when their aircraft goes down, including troops on the ropes. Survivors of the initial
hit are protected from its splash and the immediate wreck blast for 160 ms. A descending helicopter checks the space
between its previous belly height and the current one to catch decks crossed in a single frame.

# Player vehicles in co-op

After a player jumps off a motorcycle or leaves another driveable vehicle, the host takes over the empty chassis from the
last driven pose and velocity. The bike coasts, aircraft fall, and blasts can shove an empty vehicle on the host. Guests
smooth that motion and can board the same hull when they catch up to it.
Vehicles staged by a guest join the host's world while they are still empty. Both occupied and empty snapshots carry
the captured kind and hull health in the upper bits of the pose flags. Panel dents are local visual effects.

Satchel charges and RGL sticky bombs hold the same point on the body in both screens' copies and stay attached when the
driver bails. The host sets off a guest's charge from its current position and counts the damage there. See
`docs/notes/coop.md`, “Player vehicles between rides.”

# Mounted guns

`src/vehicles/emplacement.ts`. A heavy gun on a tripod behind a steel shield, that any map can place and anyone can man.
Piece 3 of `docs/proposals/outpost-defense.md`.

## Using it

- **A map** calls `spec.emplacement(x, y, z, yaw, arc = 1, level = 1)` in its author function: the tripod's foot, a facing as a
  camera's yaw (0 looks down -Z) and the radians it swings either way. The call-in manager builds them on the first run and
  they stay for every run after. The Test Range has two at (-5, 0, 10) and (5, 0, 10), facing down the field.
- **The lab:** `Mounted gun` (next to Kill all) puts one on the floor under the crosshair, facing away from the player.
  Pressed again with the crosshair on that gun, it goes up a level (1, 2, 3, 1).
- **The player** walks up (1.7 m of the gun or the spot behind it) and presses E (the prompt says `E MAN GUN`). Fire shoots,
  aim zooms, E leaves. The player's own gun is holstered while on it. Death, a new run or another seat empties it.
- **Code:** `CallInManager.emplacements` (an `Emplacements`) has `place(spec)` and `all`. Each `Emplacement` has `upgrade(level)`,
  `levelNumber`, `heat` and `occupant`.

## The gun

The player goes through the gunner's seat (`GunnerSeat` in `seat.ts`) with the plan's `exposed` set: the body is parked at the
spot behind the gun with `player.park(feet, true)`, which keeps it still but lets hits through. No shell, no silhouettes
through walls, no cut flash, no grace on the way out. The HUD is the gunner's overlay in tone `mount`: no clock, no sensor
readouts or brackets, the health bar stays up, and the bar under the sight is heat (`OVERHEAT` in red while locked out).

The shield is a steel box collider that swings with the gun. Enemy rounds stop on it, and the gunner's head and shoulders
(eye at 1.62 m) stand above every rung's plate, so he can be shot; blasts reach him as anywhere. Rounds leave the muzzle,
ahead of the shield, toward the point under the sight, or straight down the bore when the sight is on something within 4 m.
**The gun cannot be destroyed**, for now.

| Level | Gun | Rate | Damage | Heat | Shield (w, top) | Sound |
|---|---|---|---|---|---|---|
| 1 | M2 .50 (`HMG`) | 8/s | 70, 1.2 m pen | 64 rounds (8 s) to overheat | 1.1 m, 1.28 m | `hmg_shot` |
| 2 | M2A1 .50 | 11/s | 70, 1.2 m pen | 88 rounds (8 s) | 1.6 m, 1.36 m | `hmg_shot` pitched 1.1 |
| 3 | M134 rotary (the door gun's model) | 33/s after a 0.6 s spin-up | 32, 0.4 m pen | 200 rounds (6 s) | 1.6 m, 1.36 m | the `minigun_*` five, as the door gun plays them |

Heat (`Heat`): each round adds `heatPerShot`, off the trigger it falls at `cool` (0.25 to 0.3 a second). At 1 the gun locks out
(`steam_burst`, and `weapon_dry` on a pull) and vents at `vent` (0.33 to 0.4 a second) all the way to 0 before it fires again,
about 2.5 to 3 s. Ammunition never runs out. The numbers are `MOUNT_LEVELS`, data for a shop to sell.

## For allies

An AI mans a gun with `occupy(who)` (false if taken), points it with `aimAt(point)`, holds the trigger with `trigger(held)` and
gets off with `vacate(who)`. It stands at `standAt`. The gun swings toward the point at 2.5 rad/s inside its arc, and heat, the
arc and the rounds are the same code the player goes through. Its rounds are `team: 'player'`, source `emplacement`, so kills
by an ally on a gun count as the player's for now; the ally piece decides that. Nothing about the AI itself lives here.

## Co-op

One gun, one gunner on every screen: `docs/notes/coop.md`, "Mounted guns: one gun, one gunner". `Emplacement.remote` marks a gun
whose gunner is on another screen: it moves, fires and sounds here, and its rounds are only drawn.

## Not done

- The gun cannot be destroyed or knocked out, and enemies do not single out a manned gun.
- While seated, enemy grenade flashes and lens blood are skipped, because they read `player.parked`.

# Mortar, AA gun and grenade-launcher mount

Three more kinds of emplacement beside the mounted gun, for the player to man. Solo only for now (see Co-op below).

## Files

- `src/vehicles/emplacement.ts`: `EmplacementSpec.kind` is `'mg'` (the default, the mounted gun above, unchanged), `'mortar'`,
  `'aa'` or `'gl'`. A non-`mg` kind gets an `EmplacementController` in `Emplacement.controller`; the `mg` code path is as before.
- `src/vehicles/emplacements/controller.ts`: per-kind seat plan, firing, reload, recoil, HUD state and hands (`EXTENDED_META`
  has each kind's label, prompt, HP, pivot height and default arc; `MOUNT_VIEW` each manned camera's eye and field of view;
  `eyeFor(yaw, pitch)` places that eye exactly as `GunnerSeat` does).
- `src/vehicles/emplacements/ballistics.ts`: all the numbers below, the mortar solution, the terrain-following landing ring
  (`MortarLandingRing`), AA lead and proximity fuze, and `EmplacementOrdnance`, the pooled shells (16 mortar, 64 AA, 32 GL).
- `src/vehicles/emplacements/{mortarModel,aaModel,glModel,kit}.ts`: the models; `arms.ts`: the player's own arms gripping
  the controls (one shared pair); `types.ts`: kinds and the HUD bridge (`MountHudState`).
- `src/vehicles/hud.ts`, `gunner.css`: the gunner overlay shows the mortar's range and flight time, AA lead markers, heat for
  the AA gun only, and ammo/reload for the mortar and GL.
- Tests: `src/vehicles/emplacements/emplacements.test.ts`. Studio page: `/?sandbox=emplacements` (`kind=mortar|aa|gl|all`,
  `view=front34|side|rear34|top|1p|hands|action`; `1p` is the game's own manned camera, `hands` looks down at the grips from
  the same eye; the arms show only in those two, as in the game, or anywhere with `hands=1`). The page waits for the GPU after
  each frame (`gl.finish()`): without it, headless Chromium on Linux screenshots unfinished frames and the farthest parts
  (floor, tripod, gun) go missing on random frames of a motion sheet. The game was never affected.

## The manned view

The eye orbits the gun's pivot along the aim (`SeatPlan.eye`: right, up, back), so the elevating gun and the hands on it hold
still on screen while the player aims. Each is set so the barrel or tube and both hands sit in the lower third:

| | Eye (right, up, back) | FOV | What the player sees |
|---|---|---|---|
| Mortar | -0.30, 0.45, 0.74 (pivot 1.05 m) | 74 | Tube rising on the right of the aim point, left hand on the wheel, right on the clamp. The view's pitch is the range, so the tube moves a little: muzzle 9 to 19 deg below the centre and 11 to 19 deg right of it, hands 26 to 34 deg below (the screen edge is 37). |
| AA gun | 0, 0.25, 0.94 (pivot 1.18 m) | 72 | Both barrels over the low cradle, the open ring sight (10 cm, on the eye line) round the aim point, hands on the two grips at about 26 deg. |
| GL mount | 0, 0.27, 1.0 (pivot 1.0 m) | 72 | Barrel and front sight past the flat feed cover just under the aim point, short ladder sight to its left, hands on the spade grips at about 28 deg. |

**The arms** (`arms.ts`) are the weapon viewmodel's `Arm` meshes, placed the same way: the shoulders sit in camera space
(0.4 m out, 0.95 m down, 0.12 m back), far under the view. The grips are further away than an arm reaches (0.57 m), so each
arm is solved to a stand-in shoulder in reach on the line to the real one, then its upper bone is turned and stretched back to
the real shoulder. The forearms come in from the bottom corners and the capped end of the sleeve is never on screen. Only the
manned camera sees them: they hide when nobody is on the gun.

## Placing one

- **Code:** `CallInManager.emplacements.place({ kind: 'mortar' | 'aa' | 'gl', pos, yaw, arc? })`. `arc` defaults to pi (all
  round) for the mortar and AA gun and 1.35 rad for the GL. `level` and `upgrade()` apply to `mg` only.
- **The lab** (Spawn section): one row of four buttons, `Mounted gun`, `Mortar`, `AA gun`, `GL mount`. Each puts that kind on
  the floor under the crosshair, facing away from the player (`setNextEmplacementKind` in `src/lab/spawn.ts`). `Mounted gun`
  pressed on an existing gun still raises its level.
- **The player** presses E as at the mounted gun; the prompt says `MAN MORTAR`, `MAN AA GUN` or `MAN GRENADE LAUNCHER`.

## The numbers

| | Mortar (81 mm) | AA gun (twin 30 mm) | GL mount (40 mm, belt) |
|---|---|---|---|
| Fire | one shell per 2.5 s; 0.34 s from trigger to launch (shell dropped into the tube) | 6 rounds/s, barrels alternate, tracer each round | 5 rounds/s |
| Aim | mouse left/right turns; mouse up/down sets range 40 to 350 m | free aim, pitch -0.22 to 1.32 rad | pitch -0.26 to 0.62 rad |
| Flight | 4.2 s at 40 m to 8.6 s at 350 m (`mortarFlightTime`), lands on the ring | 240 m/s, 2 m/s2 drop | 75 m/s, 18 m/s2 drop (real arc) |
| Blast | 8 m, 138 damage (`rocket`) | near aircraft: 6 m fuze, 9.5 m burst, 110 damage (`shell`); ground/obstacle 2.6 m, 68; at 800 m a harmless burst | 3.5 m, 145 (`grenade`) |
| Supply | none | heat: 36 rounds (6 s) to overheat, 3 s to vent | 48-round belt, 4 s can swap (R, or automatic when empty) |
| HP | 220 | 360 | 260 |

- **Mortar ring:** an amber 8 m ring and a cyan 5 m ring draped on the ground where the shell will land, plus a faint arc, shown
  only while manned. The landing point is sampled straight down from 140 m above, so it sits on roofs and slopes. Until
  2026-12-04 it never drew (its first-update check compared against NaN) and, once drawn, could be culled after a range change
  (stale bounding sphere); both fixed, with a unit check.
- **AA lead markers:** one per enemy aircraft (choppers, transports, door gunners, drones; at most 6), where to aim for a 240 m/s
  round. The fuze bursts when a round passes within 6 m of an aircraft's centre.
- **Damage to them:** enemies shoot and blast them through the same path as the mounted gun (`Emplacements` is
  an `ExtraTarget`: `shot` and blast radii, into `Emplacement.damage`); at 0 HP they become a charred wreck, throw the gunner off and post `EMPLACED MORTAR / AA GUN / GL
  DESTROYED`. `clear()` restores them for a new run.
- **Recoil** moves the mount's parts (tube 11 cm, barrels 14 cm, receiver 8.5 cm), settling in about 0.15 to 0.25 s so it reads
  on screen, and adds camera trauma only; nothing rolls or twists the camera.
- **Models:** the AA gun has trunnion cheeks with two cut-outs each, bent splash-shield wings with a sighting slot, spoked
  elevation and traverse handwheels, a tubular seat frame under the gunner's eye, a low chamfered cradle with cut-out side
  armour, two slanted box magazines and a handlebar with two ribbed grips. The GL has 24 cm ribbed spade grips in steel loops, a
  backplate with cut-outs, the ammo can hung low on the left and a belt of linked rounds arching up out of it into the feedway.
- **Sounds** are existing catalog ids, no new ones: `launcher_thump`, `reload_shell_in` (mortar), `autocannon_blast`,
  `steam_burst` (AA), `mgl_shot`, `reload_bolt`, `reload_mag_out`, `reload_mag_in` (GL).

## Measured in the game (Test Range, 2026-12-04)

Through the real game loop with an AI occupant (`occupy`/`aimAt`/`trigger`):

- Mortar: 50 m, lands 0.00 m from the ring after 4.33 s (predicted 4.34); 60 m on the diagonal, 0.00 m after 4.48 s. The room
  is 64 x 52 m, so 150 and 300 m are covered by the unit test only (terrain-following, within 3 m, flight 4 to 9 s).
- AA vs a real attack helicopter (620 HP) at about 45 m: the fatal hit lands 2.83 s after the first shot (34 rounds at 5.95/s,
  30 airbursts); heat 0.94, no overheat. A helicopter at 0 HP crash-dives at 1 HP and is destroyed when it reaches the ground
  (`EnemyChopper.take`), 5.55 s here; time to kill means the fatal hit. With 165 damage the fatal hit came at about 1.9 s.
- GL: 48 rounds in 9.4 s (5.0/s), can swap 4.02 s, every blast 3.5 m.
- All three in view add 18 draw calls. No console errors.

## Co-op (not done: solo only)

Nothing about these three is sent over the network yet. What it would need:

- **One gunner per mount:** the same claim as the mounted gun (`docs/notes/coop.md`, "Mounted guns: one gun, one gunner"),
  with `kind` in the place message so a guest builds the same model.
- **Pose:** yaw, pitch and the mortar's range for a remote gunner (`Emplacement.remote`), so the turret moves on every screen.
  The landing ring stays on the gunner's screen.
- **Shells:** `EmplacementOrdnance` runs only on the screen that fired. The host should own the shells and their explosions
  (they go through `combat.explode`, which is already host-authoritative); a guest gunner sends a fire request, and other
  screens draw the shells from a `FireNote` kind per mount (`src/weapons/watch.ts`) and hear the shot sounds.
- **State:** HP/wreck, AA heat and GL belt/reload in the world snapshot.

## Not done

- A hostile occupant (`occupy(who, true)`) on these kinds still fires player-team ordnance; nothing places one for the enemy yet.
- Allies can man them (`src/allies/index.ts`), but the mortar's range only follows the player's mouse, and their rounds count
  as the player's (`emplacement_mortar`, `emplacement_aa`, `emplacement_gl`), not `ally_`.
- `VehicleSystem.listTargetsPooled` (used by the AA gun, up to twice a frame) allocates nothing for the system's own vehicles,
  but extras (`ExtraTarget.radarTargets`: bosses, dogfight jets, defence targets) still push new objects of their own.
  `listTargets` is unchanged for its other callers.
