# Allies: friendly soldiers

`src/allies/`, on `ctx.allies`. Outpost Defense piece 2 (`docs/proposals/outpost-defense.md`) and the hive mission's Bailiffs
(`docs/notes/hive-mission-plan.md`, stage 2). A reusable system: nothing here knows about a mode or a mission. With no allies spawned
it costs one length check a frame.

## Try it

| Where | What |
|---|---|
| `/?map=range&contract=outpost&allies=6&foes=5` | Six allies posted 7 m ahead of the spawn, an enemy squad 32 m out. `&breach=1` marks a breach 14 m ahead for the riot line |
| Lab panel (F1), section ALLIES | Squad of 6 or 8, one of each type at the crosshair, an enemy squad 32 m ahead, breach at the crosshair, down the nearest, clear |
| `window.__allies` | `squad(n)`, `spawn(type)`, `foes(n)`, `breachAhead()`, `breachAtCrosshair()`, `downNearest()`, `clear()`, `.system` |

Without `&contract=outpost` the enemies are the swarm, who never target allies (see Rough). Scripts:

```
node tools/shot.mjs --url "/?map=range&contract=outpost" --script tools/scripts/allies-check.mjs --wait 500 --timeout 150 --dpr 2 --w 1440 --h 900 --out tools/out/allies/check.png
ALLIES=8 FOES=7 BREACH=1 node tools/shot.mjs --url "/?map=range&contract=outpost" --script tools/scripts/allies-fight.mjs --wait 500 --timeout 150 --dpr 2 --w 1440 --h 900 --out tools/out/allies/fight.png
node tools/shot.mjs --url "/?map=range&contract=outpost&allies=6&foes=5" --script tools/scripts/allies-live.mjs --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/allies/live.png
```

`allies-check` is one man standing still: green crosshair, CHECK FIRE, tap and hold E, down and revive. `allies-fight` is a timeline of
a squad fight. `allies-live` is everything in one run, plus the frame cost of eight.

## Public API

```ts
const allies = ctx.allies;                       // AllySystem
allies.spawn('rifleman', at, post?, radius?, yaw?);
allies.spawnSquad(count, center, yaw, ahead?, types?);
allies.setOrder(a, 'follow' | 'post'); allies.toggle(a); allies.toggleSquad();   // the hold: every man not `detached`
allies.dismiss(a);                               // off the map unseen, body and all
allies.markBreach(point, yawOut); allies.clearBreach();
a.mount = gun;                                   // an AllyMount (a mounted gun): he mans it while he holds his post
allies.keyTaken = () => boolean;                 // another use of a held E is on offer: the squad hold stands down
allies.playerRevive(a);                          // spends one of the player's stims
allies.hurt(a, amount, point, dir, bone, region, type, source);
allies.raycast(origin, dir, max);                // the crosshair's test
allies.focusDistance;                            // metres to the man E would address, or Infinity
allies.allies;                                   // Ally[]: up or down. The dead leave the list
```

Events (`events.ts`): `ally:order`, `ally:down`, `ally:revived`, `ally:dead`, `ally:checkFire`. Nothing listens yet; they are for a voice
bank, a roster on the HUD and the mode's economy. Allies have no lines.

## Files

| File | Job |
|---|---|
| `data.ts` | `ALLY_TYPES` (stand-in body, what he wears, health, gun, stance), `ALLY` (the lab's squad of 8, `maxAlive` 20 for Outpost Defense's cap, timings, reaches), `ALLY_SOURCE`, colours |
| `rules.ts` | Plain arithmetic: follow slots, `crosshairRead`, `prefersAlly`, the `OrderKey` gesture, `takeHit`, `revive`, `reviveCost` |
| `ally.ts` | One man. His body is an `Enemy` struct that is never in `enemies.alive` |
| `index.ts` | `AllySystem`: spawning, thinking, steering, firing, hurt/down/revive/dead, the enemy's foes, rays and CHECK FIRE |
| `fire.ts` | Their guns and rockets |
| `orders.ts` | The E key and its prompts |
| `props.ts` | The pack frame, aerial, beacon and red marks |
| `lab.ts` | URL flags, `window.__allies`, the lab section |

## What is reused

- **Bodies and animation:** the Bureau's own, the Bailiffs (`docs/notes/characters.md`), posed with `setPosture` and `setLocomotion` like
  a soldier. `AllySystem.body(type)` spawns `ALLY_TYPES[type].wears.model` and fits his gun with `library.arm`:

  | Type | Body | Gun, stance |
  |---|---|---|
  | Rifleman | `bailiff` | SMG, rifle |
  | Machine gunner | `bailiffHeavy` | Minigun, heavy |
  | Sniper | `bailiff` | Sniper rifle, rifle |
  | Rocketeer | `bailiff` | Launcher, shoulder |
  | Shotgunner | `bailiff` | Shotgun, rifle |
  | Riot police | `bailiffHeavy` | Shield and pistol, shield |
  | Medic | `bailiff` | Pistol, pistol |

  The Bailiffs are `onRequest`: `AllySystem.preload()` loads them and the guns, and pages with allies call it early (Outpost Defense's
  `init`, the lab when `&allies=` is set, waiting for it before the squad goes up). `ready` is true once that has finished or failed.
  A man spawned before then wears his type's `body`, the enemy he stands in for (rifleman `trooper`, machine gunner `brute`, sniper
  `sniper`, rocketeer `rocketeer`, shotgunner `gunner`, riot `riot`, medic `warden`), with its own gun, plus the red band and chest bar.
  That `body` is also where his `Enemy` numbers come from (eye height, radius, voice), whichever body he wears.
  Outpost Defense's shopkeepers are `body('rifleman')` too, raised once `ready`.
- **Steering:** `updateMovement` from `enemies/movement.ts` with an `AiWorld` of our own. `footbound` and `probeAt = Infinity` keep it off the
  director, and `flowUntil` is cleared every frame, because the flow field leads to the player.
- **Routes and cover:** the Outpost's `RouteFinder` and `CoverMap` when it runs, our own built once otherwise. Our bodies take uids from
  1,000,000, so a cover spot one of them claims never reads as an enemy's.
- **Wounds:** each hit goes through `resolveZone` and `Injuries.add`, so allies limp, hunch, bleed and lose speed by the same table as the
  enemy. What a hit means for life and death is `takeHit` (below), not the wound system's.
- **Gore:** `gore.wound` marks the body, `gore.ragdoll` takes the dead.

## The friendly rules

| Rule | How |
|---|---|
| The player's rounds pass through an ally | Allies are not in `enemies.alive`, so `Combat` never meets them (fact 11). `weapon:fired` is tested against allies for a green spark (`#3dff7a`), a flinch and CHECK FIRE, at most every 3 s |
| The player's blasts | Never hurt an ally: `physics.radialListeners` only flinches him |
| An ally's rounds never hurt the player or each other | `fire.ts` tests the world and `enemies.raycast` and nothing else, and hands hits to `enemies.applyDamage`. It holds a burst while the player stands within 0.75 m of the line |
| An ally's rockets | Burst in `fire.ts`, never `combat.explode`: no self damage, no push, no hit marker |
| An ally's kills pay nothing | `ALLY_SOURCE = /^ally_/`. `progression/index.ts` drops kills, hits, severs and wound points; `audio/reactions.ts` confirms nothing; the wound labels do not float (fact 10) |
| The crosshair | `crosshair.ts` asks `ctx.allies.raycast` beside `enemies.raycast`: the nearer wins, nothing shows through a wall, and an enemy in front of an ally is red (`crosshairRead`). Green is the `friendly` class, `--friend` |
| Nothing on the body is green | A black Bailiff with a red slit and a red stripe down the left sleeve; a grey pack frame with a thin red bar across its back, a whip aerial with a cold white beacon (amber while he is down). Our red stays small, so the red crosshair still means hostile: a red chest bar read as a red block at 25 m and is only on a stand-in body |

## How enemies fight them

The Outpost's squads stay built round the player. Every 0.4 s up to 8 enemy soldiers look for the nearest ally within 55 m that they can
see (one ray each) and set `Soldier.foe` when `prefersAlly` says so: the player out of their sight, or the ally nearer. `weapons.ts` then
fires the rifle, belt, pistol, carbine, shotgun and rocket at the foe through `Foe.shotAt` and `Foe.blast`. `shotAt` rolls a miss of
0.3 m plus 2.2% of the range times the shooter's nerve, and tests our bodies and the world. A riot shield stops what comes from the front.
An enemy rocket at an ally is the real projectile (it still hurts the player near it) plus a burst on allies when it arrives.

## A man's life

`takeHit` in `rules.ts`:

- **Up.** Damage comes off his health. A head hit is x1.6 (x0.6 glancing) and a heart hit x2: hard hits, not deaths, because he wears a
  helmet and is worth reviving. A spine, pelvis or carotid wound, or a destroyed leg, puts him down at once. One hit of 1.6x his health
  kills him where he stands.
- **Down** at 0 health: lies in the `downed` posture on 30% of his health for 45 s, beacon amber, MAN DOWN tag within 70 m. A hit that
  empties the pool kills him; so does the clock.
- **Revived** by the player (hold E 1.1 s, one stim from `ctx.progression.stims.spend()`) or a medic (3.5 s kneeling, three stims of his
  own): up on half health with his wounds cleared. On a page with no stim kit a revive is free.
- **Dead stays dead.** A ragdoll with his kit on until the corpse goes. Every spawn of any body strips it.

## Types

| Type | Gun | Holds | Notes |
|---|---|---|---|
| Rifleman | 3 to 4 round bursts, 11 a round, 48 m | Patrols his post | Polished first: cover near his anchor, leans out to fire, crouches between bursts |
| Machine gunner | 10 to 18 round bursts, 55 m | Holds | Only fires standing still |
| Sniper | 70 a round, 90 m, 2 s between shots | Holds; cover spots score height | Bad inside 10 m: 4x spread and slower. Prefers snipers, rocketeers and far targets |
| Rocketeer | Rocket, 120 in 5 m, 60 m | Holds | Vehicles first (`enemies.vehicles.live`), then bosses and Brutes. Bad inside 8 m |
| Shotgunner | 8 pellets of 9, 16 m | Guards: patrols half his post | |
| Riot police | Pistol, 18 m | Holds; with a breach marked, forms a line across it | Shield stops rounds from the front. Line slots 1.05 m apart, square to the way out |
| Medic | Carbine, 34 m | Holds | Goes to the nearest downed ally within 32 m, revives him |

## Mounted guns

A man whose `mount` is set (Outpost Defense's garrison sets it for a machine gunner posted on a gun) walks to the gun's `standAt`, takes
it with `occupy` once he is within 0.75 m, and while he holds his post works it in `manGun`: his own gun is quiet, he engages to 85 m but
only what is inside the gun's arc, `aimAt` his target, and the trigger in bursts of 1.4 s with 0.8 s off (the gun has heat). He `vacate`s
for the player (within 2.2 m of the seat, so E takes it; he waits a step along the wall), when he follows, goes down, dies or leaves the
seat. `AllyMount` in `ally.ts` is the shape; the allies never import the vehicles.

## Long routes and lift gates

A destination more than 35 m away is searched with 120,000 nodes (`LONG_ROUTE`, about 6 ms on the fort) instead of the default, at most
one such search a frame, and a man keeps a long route through stalls for 6 s rather than search it again. When there is no route because
a shut lift gate is in the way (the fort's gates rise only for someone at them), `gateway` routes him to the near side of the lift gate
that best lies between; he waits there for it to rise, then goes on.

## Orders

Look at a man within 3.6 m and **tap E**: he follows, or goes back to his post. **Hold E** (0.55 s), on a man or with any ally within
60 m: if anyone is on his post the whole squad follows, otherwise all go back. The squad is the player's own: a man marked
`detached` (another squad's, in a mission's `battle`) is left to his fight by the hold, though a tap still reaches him. **Hold E on a downed man** (1.1 s): a stim. Followers take a
fan behind the player 4 to 8 m back, run past 12 m off, and take cover within 7 m of their slot when they see something.

E is shared. A prisoner in reach and in view keeps it. With `keyTaken` saying yes (a wall to board up) and nobody in front, the hold is not
the squad's. A mounted gun yields to an ally the player is looking at
(`Emplacements.update` reads `ctx.allies.focusDistance`); otherwise a gun in reach takes the press.

## Never left behind

`src/campaign/keepUp.ts` runs in every mission, on the player's own following men only (the list `roster` fills). One man is looked at
every 0.1 s. A man with no floor left to walk to the player on (a scripted door shut between them) for 0.9 s, or more than 55 m back for
5 s, is brought up beside the player (`AllySystem.bringUp`): on the player's side, on ground joined to them, and only where neither the
place he leaves nor the place he lands can be seen by any player (`watched`: 68 degrees either side of the view, walls count, and never
within 2.5 m). Posted, detached, scripted, carried, mounted, treating and downed men are left alone, and so are a mission's staged
battles. Doors do their half (`doors.ts`, `docs/campaign/MISSION.md`): a shut one leaves the squad's own routes as well as the soldiers' (`floors`; a page with no soldiers, as all of The Sump, has only the squad's, made with its first man), and they wait up to 4 s for men within 14 m and walk anyone out from under the leaf. `spawnSquad` takes the ends of the line in closer in a room too
narrow for it, rather than lose the men.

`Ally.spared`: he goes down and gets up, and nothing in a fight finishes him. The Sump sets it on its Bailiffs, whose deaths are all
staged (`src/campaign/sump/losses.ts`), so the count the radio gives is the count standing.

### Co-op: a friend's orders

On a co-op host the same orders can come from a guest (`src/net/world/allies.ts`, `docs/notes/coop.md`, "The enemy side and every
player"): `toggle(a, by)`, `toggleSquad(by)` and `reviveBy(a)` are the host's own code with `by` the friend who asked. A man told
to follow by a friend follows that friend (`Ally.leader`; `leaderOf` falls back to the host's player while the friend is down or
gone), and the host's own screen shows no float text, feed line or click for an order it did not give. `reviveBy` spends
nothing on the host: the friend's own game took the stim. Alone `leader` is always null and nothing differs.

## Measured

Real Chrome, 1440x900 at dpr 2, Test Range, `contract=outpost`, on the shared machine (load average 4 to 15).

- `allies-check`: crosshair `friendly` over a standing ally, the player's burst through him left him on 150 of 150, tap set `follow`,
  hold set the squad back to `post`, a downed man was revived on one stim (1 to 0) to 75 of 150.
- Six against five (before the head rule above): three allies down in the first 3 s, the medic revived all three by 18 s, five kills, no
  ally lost. Eight against seven with a breach: every enemy dead in about 22 s, no ally down, kills by sniper, rifles and the gun. Score and
  combo stayed 0 throughout.
- **Cost of eight in a fight:** `AllySystem.update` median 0.5 ms, p95 1.3 ms (one run); 0.1 to 0.8 ms sampled in the fight runs.
- **Cost of twenty on the fort** (Outpost Defense's cap, wave 5, 45 s, `defense-garrison.mjs`): median 0.2 ms, p95 1.4 ms, worst 4.2 ms;
  frames held 16.7 ms (p95 16.8). Thinks are staggered, so the median barely moves; the p95 is the bursts of sight rays. A light fight
  (3 of 20 firing): a wave that engages them all has not been measured.

## On the minimap

Every ally is a small head and shoulders on the minimap in every mode that has them (`&allies=`, the fort): cyan (`ALLY_TEXT`, the plan's question 8: the
minimap keeps its ally colour, the bodies went black and red), a person where
enemies are square; amber and pulsing while down, like his beacon; gone once dead (he leaves `allies`). Only those inside the map are
drawn. `ui/hud/minimap.ts` reads `ctx.allies.allies` directly.

## Rough

- **By value, a Bailiff stands apart from the Trooper, Sniper, Rocketeer and Warden at 25 m, not from the Gunner, Brute and Riot**, who are
  as dark (`tools/out/bureau/sheet-full.png`, chest values in grey 40 to 45 against 35 to 41 for those three). Against them it is the red
  slit and stripe, the beacon and the aerial. Stage 2's colourful militia is the plan's answer.
- **A man spawned before the Bailiffs load wears the enemy's body** for the rest of his life. Pages with allies preload, the campaign
  included (a mission with `roster` or `battle` steps, `campaign/index.ts`).

- **Nobody has played it.** Balance is bots and two fights. With the head rule a squad of eight beats seven enemies without a scratch.
- **Swarm enemies ignore allies.** Husks and the swarm's guns only ever choose the player. The plan's `prey` behaviour is not built.
- **Enemy grenades never hurt allies,** and the player's blasts only flinch them. Only enemy rockets aimed at an ally burst on allies.
- **An enemy shooting an ally still points his arms at the player** (`EnemyManager.animate`), and snaps his body round to fire.
- **Enemy squads still plan round the player.** They shoot allies they see, but flank and search for the player.
- **Enemy rounds aimed at the player pass through allies;** only rounds aimed at an ally can hit one.
- **Revive is a posture change:** he lies down and gets up by blending, with no get-up clip.
- **The riot line** is unverified by eye: the bench marked a breach, but no picture shows the line formed. No shield-up pose of its own.
- **The gunner seat's reticle** (`vehicles/hud.ts`) has no friendly or hostile class, and seat guns raise no `weapon:fired`, so no CHECK FIRE
  from a mounted gun.
- **Followers do not use jump links or pads,** and a player who parkours away loses them until he walks back.
- **Mortar teams** are a later piece.

## TIAMAT: how he is animated

TIAMAT (`src/allies/tiamat/`) is not one of the soldiers above: he is a boss-sized ally with his own controller
(`controller.ts`), rig (`model.ts`) and voice (`radio.ts`, `lines.ts`). This section is his animation as built. The maths is
in `anim.ts` and has its own tests (`anim.test.ts`); `tiamat.test.ts` holds the controller's side.

**The rule everything else follows: a shot goes where the weapon is pointing.** Cannon rounds leave the muzzle along the
real bore (inside the gun's own 0.028 rad cone); palm orbs leave the palm along the forearm; a thrown body leaves the claw
along the line the claw is travelling. The pose is solved onto the target first, and the shot is let go after the rig has
been posed for the frame (`releaseAimedShots`), so barrel, muzzle flash, tracer and hit all agree.

### Layers (bottom to top, every frame in `TiamatModel.update`)

| Layer | Where | What it does |
|---|---|---|
| 1. Walk | `HumanoidAnimator` (`tiamat` gait style) | Legs, hips, stride, idle arms. It is given a stand-in root (`gaitFrame`) that carries his real heading, so planted feet hold their ground when he turns and step round instead of swivelling with him. Because it now sees him turn, it also leans him into the turn: see "Turning at speed". |
| 2. Action | `applyCombatBoneOverrides` + `applyActionCrossfade` | One pose per `TiamatClawAction` (stances, howitzer, leap, melee, rip, taunts, eye beams). A change of action is cross-faded from the pose he was in over `blendTimeFor()` seconds: 0.10 into a blow, 0.14 into a grab, 0.18 to 0.30 into a wind-up, 0.24 to 0.34 back to idle. Legs let go of a stance in 0.12 s; legs no pose touches are never held. |
| 3. Aim | `stepAimState` + `applyAimLayer` | Turns the trunk part of the way to the aim point (58 % of the yaw up to 0.62 rad, 30 % of the pitch up to 0.26 rad, split 42/58 over spine and chest), then solves an arm onto it. Each aimed attack has its own weight that fades in and out: cannon 0.42 s in / 0.6 s out, palm burst 0.17 / 0.3, charged blast 0.3 / 0.34, throw 0.12 / 0.3. |
| 4. Additive | inside `applyAimLayer` | Cannon recoil (trunk and shoulder jolt, elbow driven back 0.085 rad a round), palm kick, damage flinch. They go on *before* the arm is solved, so they shake him without moving the line of fire. |
| 5. Head & eyes | end of `TiamatModel.update` | Turns `head` and ocular flares smoothly (`lookYaw` clamped ±0.88 rad, `lookPitch` ±0.52 rad) toward what he is about to attack, or toward a talking player (`radio.talkLookPoint()`) whenever he is not mid-attack, without pointing weapons at the player. |

### The cannon (`vulcan_windup`, `vulcan_fire`)

- `AimTracker` follows the aim point like a heavy powered mount: a spring at 11 rad/s with damping 0.6, slew limited to
  2.6 rad/s (150 degrees a second) and 26 rad/s² of acceleration. A new target is swung onto at the rate limit and overshoots
  by one to two degrees; a target that moves steadily is tracked without falling behind (the damping acts on the difference
  between the gun's speed and the target's).
- `solveGunArm` lays the bore through the tracked point. The cannon is the forearm, so its bore passes through the elbow: the
  upper arm is set from the bore's direction and an elbow bend (0.62 rad, more as it elevates), which places the elbow, and the
  forearm is then turned so the line from that elbow to the aim point is the bore. Exact for any trunk pose.
- Reach of trunk plus arm, measured from his heading: 0.8 rad to his left (across the chest), 1.45 rad to his right, 0.7 rad
  down, 1.15 rad up. **He holds fire while the bore is more than 3 degrees (`AIM.fireGate`) off the line to the target.** A
  held trigger-pull is not owed later: the burst is that much shorter. Damage, rate (9.5 a second), burst length and cooldown
  are unchanged. A target above 1.15 rad of elevation is never fired on with the cannon.
- Standing to fire he keeps his feet where they are while the target is between 0.42 rad left and 0.95 rad right of his
  heading. Outside that he turns his feet in place at up to 2.1 rad/s until it is well inside (`pivotWanted`, `pivotGoal`);
  the stance lets go while he turns (`TiamatPoseInput.pivoting`) and each foot he puts down is heard.

### The palm (mobile `palm_shot` burst; `palm_charge` then `palm_blast_release`)

- The claw arm is posed by a two-bone reach (`solveReachArm`) and the forearm is then laid on the line from the elbow to the
  aim point (`aimForearm`); the palm and the claw's axis are on that line, so `TiamatModel.palmAxis()` is where an orb goes.
- Burst: an upper-body layer over the walk or run. The arm comes up for 0.2 s (`TIMING.palmRaise`) before the first orb, so
  nothing leaves a hanging arm. On the frame of each orb the elbow is 0.14 rad off straight; between orbs it snaps back to
  0.82 rad and drives out again (`palmPunch`). The trunk turns up to 0.5 rad toward the target. Legs are not touched.
- Charged blast: planted. Over the charge the hub is drawn in beside the ribs with the elbow back and the trunk wound 0.46 rad
  away; the shove takes the first 30 % of the release (0.15 s, `TIMING.palmShovePhase`, `palmShove`) and the orb leaves on the
  frame it reaches full extension.

### The throw (`grab_hold` 0.58 s, then `throw_release` 0.42 s)

- While he holds the victim the controller plans the throw afresh every frame (`planThrow`): where the body is to land, and
  the launch velocity from where the claw will be at the release. He squares up to that line as he winds up (at most 6.5 rad/s)
  rather than snapping to it, and slows to 30 % of his speed if it is well off his line of march.
- The claw follows a path in the throw's own frame (`throwGripDuringHold`, `throwGripAfterRelease`): hoisted in front for the
  first 26 % of the hold, drawn back and up behind the left shoulder until 70 %, then whipped forward. At the end of the hold
  it is at the release point and moving along the launch direction; the body is let go on that frame (the one nearest the end
  of the hold). The follow-through carries on along the same line and down across him. The trunk winds back 0.58 rad and drives
  through (`throwCoil`); legs keep striding.

### Turning at speed

The walk animator banks any body into a turn: a side lean of up to 0.32 rad, growing with turn rate times speed, half of
it laid on the hips and 0.3 each on the spine and the chest. That is set for a man and stacks to 20 degrees at the head.
TIAMAT keeps the bank of the hips and takes the spine's and the chest's part back out (`trimTurnLean`, `TURN_LEAN` in
`anim.ts`, called right after the animator in `TiamatModel.update`), so the trunk rides square on the hips: he leans into a
turn by about 10 degrees on a tight circle at a run (a single frame reads up to 16 with the rock of his stride on top; it
was 24). `TURN_LEAN.keep` (0 to 1) gives
some of the trunk's part back if more is wanted. The lean always goes toward the inside of the turn.

His feet still slide in a turn, as they did before the layers were built: he moves straight at his target while his body
is still turning to face it (`turnRate` 6), so in a tight turn he travels up to 19 degrees off the way he faces and a
planted foot is dragged sideways (up to 3.2 m/s on a 5 m circle at a run; 4.8 m/s on the old build). Running straight they
do not slide at all. Not fixed.

### Checking it

`tools/scripts/tiamat-anim.mjs` stands him on the Test Range, scripts his aim point, forces one attack and either makes a
contact sheet (through `tools/sheet.mjs`) or reports numbers. It runs on a build from before this system too, so the same case
can be shot on both. Measured at 60 frames a second (old build in brackets):

| Case | Result |
|---|---|
| Cannon, target sweeping 19 m across and 3 m up and down at 32 m | 20 of 20 rounds; bore to tracer 0.8° mean, never over 1.6° (the cone) [26° mean]; bore to target 0.3° mean, 0.4° max |
| Cannon, target starts 90° to either side | He turns his feet during the 0.9 s wind-up; 20 of 20 rounds, bore to target under 0.7° |
| Cannon, target jumps 100° round mid-burst | 13 rounds fired, 7 held while he turns; every round within 2.8° of the target [all 20 fired, up to 85° off the barrel] |
| Palm burst standing, walking, running | Orb within 1.0° of the arm (its cone is 1.3°), arm within 0.7° of the target, elbow 5.7° off straight |
| Charged blast | Orb exactly along the arm; arm 0.15° off the moving target |
| Throw, standing and at a run | Claw's travel on the release frame within 3.6° of the launch velocity, at 30 to 40 m/s; facing within 0.2° of the throw |

Turning cases (`run-circle`, `run-circle-left`, `walk-circle`, `run-s`, `run-snap`; cameras `head-on` and `beside` turn with
him, `high` shows the path) report `turn`: the trunk's sideways tilt from hips to head, in degrees, toward the inside of the
turn. Smoothed over 0.4 s (one step), mean then largest (old build, then with the animator's full lean, then as built):

| Case | Old | Full lean | As built |
|---|---|---|---|
| 5 m circle at a run (10.2 m/s, 115 degrees a second) | 2.5, 4.3 | 17.9, 21.7 | 10.3, 13.5 |
| S-curve at a run | 1.4, 3.9 | 11.2, 19.8 | 6.3, 11.9 |
| Running straight, the target jumps 90 degrees to one side | 2.2, 4.2 | 13.9, 18.9 | 8.2, 11.8 |
| Circle at a walk (7.5 m/s) | 1.6, 5.4 | 13.8, 19.3 | 7.7, 11.4 |

Running straight the trunk rocks 5.4 degrees either way with his stride on every build, so single frames read up to 3
degrees over these. The largest turn of a trunk bone in one frame is 1.7 degrees in every case (on the old build the target
jump turned it 14 degrees in a frame).

`tools/scripts/tiamat-frames.mjs` plays one of the same cases a frame at a time and keeps, for a window of frames, the
picture, its brightness and every effect, light and explosion the game asked for on that frame; `TIAMAT_HIDE` switches one
thing off to find what a fault needs, `TIAMAT_DUMP=1` saves the renderer's in-between pictures, `TIAMAT_LIVE=1` runs on the
real clock. It found the one black frame on the first explosion of a session, which is the renderer's and not his (the
first decal drawn after the render targets are made wipes the scene's colour for that frame: `Renderer.allocateTargets`
sets up `sceneTarget`, `hdrTarget` and `depthCopy` ahead of time but not `decalTarget`, which shares the scene's texture).

Nothing of TIAMAT is sent to co-op guests (no pose, no shots): he exists on the machine that deployed him.

### Threat awareness, Roman scutum, rockets, rage, anti-air, and between-waves behaviour

All systems live in `src/allies/tiamat/` with flat serializable action/phase fields on `TiamatController` for future co-op replication, and without ally-only assumptions so a future story boss TIAMAT can reuse them:

- **Threat awareness (`threat.ts`, `ThreatTracker`):** Every bullet, weak-spot hit, and explosive that reaches `takeDamage`, `onEnemyInfantryShot`, or `onBlastReceived` is logged against the resolved attacker (`Enemy`, `Vehicle`, or an 8-sector compass bucket fallback) in a zero-allocation pool (`MAX_THREATS = 24`, `MAX_RECENT_HITS = 40`). Subject classification delegates directly to `subjects.ts` (`tiamatSubjectOfEnemy`, `tiamatSubjectOfVehicleKind`) so there is a single mapping. Scores decay exponentially (`decayTau = 5.8 s`), weighting orange weak-spot hits heavily (`2.2x` damage + `26` per hit) so high-ROF minigunners spike immediately. `acquireTarget` gives the highest active threat above `grudgeThreshold` (`45`, with 15 % hysteresis) priority over distance, barking `'grudge'` on lock and `'revenge'` when that attacker dies.
- **Telescoping Roman *scutum* and shield charge (`shield.ts`, `model.ts`, `controller.ts`):** Mounted on the left siege-claw forearm (`foreArmL`). Retracted (`deploy = 0`), it sits flush as a compact curved vambrace; deployed (`deploy = 1`), twin hydraulic rails telescope curved upper and lower cylindrical shell plates (`buildScutumPatch`, radius `1.05 m`, wrap ~`96°`) and curved flank wings into a ~2.22 m × 1.54 m curved Roman tower shield with a bevelled dark-iron and gilded-bronze rim, crimson legion field, vertical *spina* rib, lathed domed central *umbo*, and thin inset amber-to-crimson glow lines (`glowMat`). `TiamatModel.update` swivels the rig upright in world space when deployed so the top brow sits right below his red visor eyes, covering his chest furnace while leaving his right 30 mm arm cannon free (`vulcan_fire` stays available; left-arm claw/palm/grab/car-throw actions wait while the shield is up).
  - **Triggers & blocking:** Raised automatically when sustained fire from one arc hits `4` weak-spot hits or `95` damage within `2.6 s`, or when an incoming rocket/shell is detected. `isIncomingBlockedByShield` blocks bullets and explosives within the front arc (`±1.18 rad` / `~68°`), with sparks and armour-bounce SFX, draining integrity/heat (`shieldIntegrity = 1400`, recharge `110/s`); depletion folds the shield on cooldown (`7.5 s`, or `3.2 s` after voluntary stow) and barks `'shield_down'`.
  - **Shield charge (`shield_charge_windup` -> `shield_charge` -> `shield_bash`):** With the shield up against a ground threat at `5.5–38 m`, he winds up (`0.52 s`) with a shockwave telegraph, bull-rushes straight at the fire at `16.5 m/s` behind the vertical shield, and triggers an explosive shield bash on contact (`7.6 m` radius, `260` damage) that ragdolls infantry, flattens gunner nests, and slams ground vehicles.
- **Incoming rockets: shield block and mid-air catch-and-return (`controller.ts`, `model.ts`, `src/weapons/Projectiles.ts`, `src/enemies/vehicles/index.ts`):**
  - Enemy rockets in flight (`ctx.combat.projectiles`, `kind === 'rocket' | 'missile'`) and queued vehicle/heli rocket blasts are scanned every tick (`rocketScanRange = 44 m`). When a rocket is closing inside `rocketBlockRange` (`3.6 m`), TIAMAT either raises the curved *scutum* to detonate it harmlessly against the front face (`'rocket_block'`, tagged with shooter subject) or—with probability `rocketCatchChance = 0.38` when the left arm is free and `rocketCatchCooldown` (`2.8 s`) is clear—snatches it out of the air inside `rocketCatchRange` (`4.8 m`) with his siege claw (`rocket_catch`, hold `0.68 s`, visible spinning/smoking warhead in `heldRocketGroup`, barks `'rocket_catch'`), then whips it back (`rocket_return`, `0.52 s`, releases at `42 %` at `58 m/s`, barks `'rocket_return'`) at the original shooter (or the nearest enemy aircraft if the shooter is dead/unknown).
  - Player-fired rockets heading straight into TIAMAT (`Projectiles.ts` -> `allies.interceptRocket`) are always caught cleanly out of the air and hurled at the highest-priority enemy (or nearest aircraft) with subject `'player'`.
- **Low-health Rage (`rage.ts`, `TiamatRageState`, `controller.ts`, `model.ts`):**
  - Enters automatically at or below `30 %` health (`enterFraction = 0.30`) and exits once health regenerates past `45 %` (`exitFraction = 0.45`); a future story boss can reuse `TiamatRageState` as Phase 2 by setting `exitFraction > 1` or calling `setForced(true, now)`.
  - On entry, barks `'rage'` once, vents an ember/steam shockwave, and ramps `rage.intensity` (`0..1`) to blaze his chest furnace and twin back exhaust weak spots molten orange-gold and intensify his crimson eyes inside the ocular sockets.
  - While enraged: `+24 %` move speed (`moveSpeedMult = 1.24`), `+32 %` turn rate (`turnRateMult = 1.32`), `+48 %` faster cooldown recovery (`cooldownTickMult = 1.48`), `0.65×` `heavyRecovery`, and higher aggression toward leap slams, shield charges, melee sweeps, and anti-air throws.
- **Anti-air vehicle throwing, anti-jet flak, and airborne Jet Swat (`ballistics.ts`, `controller.ts`, `src/enemies/vehicles/wreck.ts`, `ground.ts`):**
  - Enemy aircraft are favoured targets (no distance penalty). When a helicopter is in range (`<= 148 m`) and a ground vehicle or wreck (`humvee`, `truck`, `tank`, or `vehicles.wrecks`) is within `38 m`, he fetches it (`car_fetch`), lifts it overhead (`car_pickup` -> `car_hold`), solves the lead-intercept arc (`solveThrownVehicleArc`), and hurls it (`car_throw`) via `wreck.toss(vel)`. Mid-air hits (`carAirHitRadius = 5.8 m`) detonate both in a fireball (`'car_hit_air'`); misses blast on landing (`10.5 m`, `'car_miss'`). Grabbed soldiers (`grab_hold`) are likewise lobbed along `SOLDIER_AIR_THROW_OPTS` at helicopters within `115 m`.
  - Fast enemy jets (`jetDetectRange = 310 m`) are engaged with proximity-fused 105 mm flak (`solveLeadIntercept`, `260 m/s`, `23 m` burst, `295` damage) and swept lead eye-beams (`jetEyeBeamRange = 215 m`, `'anti_jet'`).
  - **Jet Swat (`solveJetSwatIntercept`, `leap_windup` -> `leap_air` -> `jet_swat_slash` -> `leap_slam`):** When a low-passing enemy jet flies within TIAMAT's leap envelope, he solves the airborne intercept, leaps skyward using the existing leap rig, and slashes across its flight path (`jetSwatHitRadius = 7.5 m`, `jetSwatCooldown = 14 s`). A hit destroys the jet in mid-air (`'jet_swat'`); a miss barks `'jet_swat_miss'` on touchdown.
- **Between-waves idle antics (`controller.ts`, `model.ts`, `src/gore/index.ts`):** After `idleQuietDelay = 5.5 s` with no live target or active threat (and respecting the follow leash so he never wanders off from a player he is following), he cycles every `8–13 s` through three idle behaviours within `idleSearchRange = 14 m`: walking to a nearby wreck (or crouching on the spot) to sit heavily (`idle_walk` -> `idle_sit`, `6.2 s`, `'idle_sit'`), walking to a nearby corpse (`gore.nearestCorpse`) and booting it across the ground (`idle_kick`, `1.25 s`, `gore.punt`, `'idle_kick'`), or lifting his siege claw to inspect and scrape the talons with sparks (`idle_clean`, `4.2 s`, `'idle_clean'`). Any new target, incoming hit, or player follow-leash pull cancels the antic immediately.
- **Voice hookups (`controller.ts` -> `radio.bark`, `subjects.ts`):** Sets `this.radio.healthShare = () => this.health / this.maxHealth` in the constructor, and supplies `TiamatSubject` tags from `subjects.ts` across combat, throw, kill, melee, eye-beam, shield, rocket, rage, jet-swat, and idle barks.
- **Verification:**
  - `tools/scripts/tiamat-ai.mjs`: shield expand/charge, humvee-vs-helicopter throw, 105 mm flak + eye-beams, live autonomous minigunner combat.
  - `tools/scripts/tiamat-ai2.mjs`: high-res `dpr 2` close-ups (`closeups`: curved *scutum* stowed/front/3/4, calm vs molten rage, talk-look, rocket held in claw) and 8 motion contact sheets (`rocket-block`, `rocket-catch`, `rage-entry`, `jet-swat`, `talk-look`, `idle-sit`, `idle-kick`, `idle-clean`).

### Co-op

In co-op the host's TIAMAT is the only one; every guest draws a copy (`puppet.ts`) from a 20 Hz binary pose (79 to 121
bytes) and replays his recorded effects and sounds (`presentation.ts`: his `ctx` is a `TiamatTap`, which records only
while `tap.on`, so a solo game behaves exactly as before). Guests shoot their copy with the shared hit shape
(`hitShape.ts`); the host re-tests each shot on its own TIAMAT, moved back to where the guest saw him (up to 750 ms), and
applies it as the host player's own shot (`applyRemoteShot`). The host picks every line for whoever is within 150 m; a
guest's [E] TALK is answered by the host for everyone near. The host deploys and recalls him (no limits); a guest's
terminal shows "HOST DEPLOYS TIAMAT". Measured in a busy fight: about 3.0 KB/s per guest (1.67 KB/s pose, 1.32 KB/s
events). Details: `docs/notes/coop.md`, "TIAMAT on every screen".
