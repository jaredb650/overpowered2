# The Outpost: squads, cover, morale

`src/enemies/outpost/`. The human faction of sections 14 to 16. It runs when `ACTIVE.def.ai === 'outpost'`: `?contract=outpost`, or
`?map=killhouse`, which now resolves to that contract. For the swarm on that map use `?contract=crucible&map=killhouse`.

On every other contract `EnemyManager.outpost` is null and none of this runs. The swarm's only cost is a null check at seven hooks,
and `Postures.step` returning at once.

## Public API

```ts
const o = ctx.enemies.outpost;          // EnemyManager; null off the contract
o.wounds;                               // src/enemies/wounds, see docs/notes/wounds.md
o.soldierOf(enemy);                     // Soldier: morale, state, fate, squad, role...
o.doctrine;                             // The Commander's lever, see below
o.dread.value;                          // 0..100
o.hostile; o.prisoners;
```

Events, typed in `events.ts`: `comms:line`, `enemy:broken`, `enemy:surrendered`, `enemy:executed`, `enemy:backshot`, `enemy:escaped`,
`squad:broken`, `dread:spike`, `squad:drill`, `prisoner:grabbed`, `prisoner:questioned`, `prisoner:freed`, `prisoner:refused`, `prisoner:rearmed`,
`prisoner:cuffed`, `prisoner:secured` (with the `bounty` paid, 0 without credits).

```ts
o.captives;                             // Prisoners: .held, .signs(s), .freed
o.captives.airlift;                     // cuffed men and the drones: .of(s) his Capture, .flying
o.suppression;                          // .level 0..1, .blind, .cracks
o.track; o.stillFor;                    // the player's motion as the men read it, and seconds in one place
squad.goal; squad.drill; squad.grade;   // what it wants, what it is doing, what it is
squad.lieStill(); squad.stopLying();    // a mission's 'hold'
squad.obey(drill, seconds);             // the Commander. False if the squad cannot do it, and then nothing changed
```

| Listener | Event |
|---|---|
| `progression/` | `enemy:executed` for the Geneva Suggestion |
| `contracts/rewards.ts` | `enemy:backshot`, which pays the bonus as a second hit |
| `ui/Hud.ts` | `comms:line` for the feed. The kinds are what a voice bank will key on (section 19) |

## How it fits together

| File | Job |
|---|---|
| `index.ts` | The `Outpost` controller. Roster, orders, radio, fear events, hooks for EnemyManager |
| `doctrine.ts` | Numbers, roles, squad templates, wave strength, `Doctrine` |
| `morale.ts` | Morale states and Dread, as plain arithmetic |
| `perception.ts` | Sight, hearing, `Intel`: the shared picture and the view fan |
| `cover.ts` | Cover spots from physics rays at load, and choosing one |
| `routes.ts` | A* over the nav nodes, with a cost for ground the threat can see |
| `planner.ts` | Facts, drills, goals, and a search for the cheapest chain. No game state |
| `squad.ts` | The squad's brain: reads the facts, picks a goal, runs one drill at a time |
| `behaviours.ts` | What a man does with his legs: hold, move, flee, surrender, held, aid, downed |
| `weapons.ts` | Loadouts, suppressive fire, grenades |
| `aim.ts` | How a man hits something that moves |
| `rank.ts` | Conscript, regular, veteran, elite, as a table |
| `suppression.ts` | What being shot at, and a flashbang, do to the player |
| `prisoners.ts` | The signs, giving up, what a kneeling man does, and the E key |
| `capture.ts` | The E key, the snatch's timing, the line, one capture as a state machine and the bounty paid once. No three.js |
| `airlift.ts` | Cuffs, walking to open sky or the map edge, the drone and its hook, the ragdoll and the bounty |
| `waves.ts` | The wave loop. `createWaves` hands this to the game on a squads contract |
| `comms.ts`, `dropped.ts`, `soldier.ts` | Radio lines, guns on the floor, one man's state |
| `src/characters/animation/postures.ts` | Crouch, cover, lean, hands up, kneel, cower, drag, revive, cuffed, bound |

The squad thinks twice a second and gives orders. Men carry them out alone, so all tactics live in `squad.ts` as a choice of where
to send whom. Morale outranks orders: `collapse` takes a man out of the squad.

## The squad's mind (F.E.A.R.)

**Changed a good deal on 2026-12-27 (`docs/notes/soldier-ai.md`):** they shoot it out from cover before they try anything, remember what failed, pull back together, fight as two
squads, look after each other's nerve, and end a wave on a stand or a charge. Where this note and that one disagree, that one is right.

A squad holds facts as bits, wants a goal, and `makePlan` searches 12 drills for the cheapest chain. Nothing is scripted, so the same drills come out differently:

| What the player does | What the planner gets to |
|---|---|
| Nothing seen yet | `search`, both teams, sprinting if the trail is fresh, aiming ahead of a runner |
| Fights in the open | `baseOfFire`, `flank`, `rush` |
| Another squad already has it pinned | `flank`, `rush`: the fire is shared, so a fresh squad goes straight round |
| Sits still 4 s | `frag` or `flash`, `rush`, because the moment prices them at about 1 |
| Runs | `cutOff`, for the door it is heading to, then `rush` if anyone gets eyes on |
| Goes through a door and out of sight | `breach`: stack, bang, enter |
| Reloads, gets blinded, or drops under 40% | The whole side gets OPENING, and that squad replans to `rush` at once |
| Holds a prisoner | `flank` costs almost nothing and `frag` is forbidden |

Goals are `destroy`, `survive`, `recover`, `waylay`. A drill that fails is off the table for 9 s. Facts that change in the squad's favour (`REACT_TO`) throw the plan away. Prices get 12% jitter.

**Narration.** Each drill announces itself as it starts, and every new kind of line is in `comms.ts`. A player credits only what they hear, and a line such as "It's running! Cut it off!" is also the warning.

**Ambush.** One squad at most, only if another is pushing and the threat is heading for a door near it, or after a retreat. "On the door. Not a sound." goes out, then every man is `silent`: no fire, no voice. It springs at 15 m, on 2.2 s of being stared at, or on being shot at, and everyone opens up on the same frame. A mission's `orders: 'hold'` is this with no time limit, and `host.ts` calls `lieStill`.

**Towers and lanes** come from the map, with no hand-placed data. Cover spots already exist on every floor. Base men score height, `climb()` looks on other floors, and `holdsHeight` keeps a gun up there instead of walking it down to search. Guns work the lane when they lose sight. Blind fire stops 7 s after the last sighting, because a belt on an empty lane is a wasted belt.

## Decisions worth knowing

- **Under fire only one team moves.** A flank, a cut-off and a retreat each send one team while the other covers. A `search` sends both a beat apart, because waiting for turns on the way to a fight was 40% of why men sat idle. Team 0 holds the heavy weapons, so a machine gun is never sent round the side.
- **Routes are not the flow field.** The flow field leads to the player, and a flank is exactly the route that does not. `RouteFinder`
  rebuilds walk links from the nav grid's public arrays. Soldiers do not use pads or jump links.
- **The view fan makes hidden routes cheap.** `Intel` sweeps 72 rays round the threat at most once a second, so "can it see that?" is
  a lookup during A*. Smoothing has to respect it too: straightening a route used to undo the detour. A test covers this.
- **Nobody gets the position for free.** A man needs a clear line, the right facing and time to be sure. A man with his head down
  sees nothing. Gunfire carries 42 m, with an error of 18% of the distance. A sighting goes round the squad at once, and to other squads
  1.2 s later.
- **Command's fix stops hiders winning.** After 6 s of nobody knowing, `Outpost.fix` passes on a position within 5 m. It also gives
  squads their first objective, including in a mission, where no wave ever starts.
- **`movement.ts` assumes the swarm**, and soldiers work round three things in it. `e.flowUntil` is cleared every frame, or a stalled
  point move would walk a retreating man to the player. `e.probeAt` is Infinity, because routes are checked when made. `e.footbound`
  stops `tryJumpUp`, because a body blocked at a door jamb leapt onto the catwalk 4.5 m up.
- **`Soldier.downed` is not `Enemy.downed`.** The Enemy flag means gore has the body for a knockdown. The Soldier flag is the wounded state.
- **Prisoners stay in `alive`** because they can still be shot, and `hostile` and `remaining` subtract them. After 45 s, or past 8 held,
  they walk to a gate with their hands up. Killing one on the way is still an execution. A round or grenade from his own side is not.
- **A refusal is read a frame late.** A shotgun shell is eight hits, and all eight have to land on a man with his hands up, or the first one
  gets him off his knees and the other seven find the plate.
- **Orders never lie.** `squad.obey` plans first, and the Commander only speaks if the drill is really in the plan.
- **A squad breaks at 60% lost inside 7 s.** That is 3 of 4 and 4 of 6, the "one or two survivors" of section 14.3. At half, an SMG
  broke every squad on first contact.
- **Soldier state lives in a WeakMap**, not on `Enemy`, because only this contract needs it. A soldier leaves the roster a frame late,
  because `enemy:killed` still reads him, and the pool can hand his body to a new man first. `flushLeaving` checks for that.

## Posture: fighting or afraid (2026-12-26)

What each looks like is in `docs/notes/characters.md`, "Fighting, wounded, afraid". This is who does what.

- **`pose()` in `soldier.ts` keeps the two apart.** It records the posture on the man (`Soldier.posture`). Going into a fear posture stops any
  attack under way, a throw included; every weapon's `requires` asks `calm(s)`; and coming out of one, no attack starts for 0.45 s, so the
  gun is back in his hands first. No behaviour can get round it. Before this, a panicked man fired out of his cower: 163
  frames of attack in a fear posture over three bot runs, and 0 now.
- **Panicked, no wall:** he goes down where he is, and stays there until his nerve or an order gets him up. Then 0.8 s at the low ready before
  he fires. Which of the three ways he cowers is picked when his nerve goes (`cowerPose`) and kept until it is back. **Panicked, with a
  wall:** he cowers behind it and now and then sticks the gun round it blind, as before (60% of his looks). A **holdout** is
  `panicked` too but has chosen to fight: he never cowers (`terrified`).
- **Panicked, on the move** (`move`): whoever sent him, he runs in `panicRun`, so he cannot fire, reload or look where he shoots; the last part of the
  way is a run too, not a backing off. Arriving still panicked he goes straight down into his cower; if his nerve is only just back he
  gathers himself first; if it came back on the way he is fighting again already. A shaken man and a holdout keep the fighting run.
- **In the open** (`kneels`): on his feet inside 7.5 m; on one knee from 15 m once he has stood still 0.6 s, or from 9 m after 4 s; in between he
  stays as he was. Shield men and machine gunners never kneel in the open. With nobody to aim at he is at the low ready.
- **On the move:** gun up and eyes on the player inside 14 m, as before, if he can fire on the move. For the last 9 m of a way that does not lead toward
  the threat he backs or sidesteps, facing it; in an ordered fall back that part is at 3.4 m/s and not a sprint. Longer than
  that he turns and runs. Sprints to cover are as they were.
- **Wounded** (`worn`, called by `pose`): the wound picks the look of whatever he was told to do, and never whether he fights. The last order is kept in
  `Soldier.asked`, and `WoundSystem.tick` poses him again when a wound comes or goes. One wound shows at a time, the first that fits:
  concussed `dazed`; gun arm gone `armRight`; gut `hunched`; leg `limpLeft`/`limpRight`, or `limpKneel...` where he would kneel; lung, or a mortal wound,
  `lung`; the other arm `armLeft`. Hurt in the leg, gut or lung he runs as `fleeHurt...` or `panicRun...`. Cover, leans, cowers and prisoners do not change.
  On the floor: `floorFire` with a pistol while he holds still or shoots, `floorCrawl...` while he moves, `floorDying` when he stops.
  A hand on a wound leaves it for the gun while an attack runs, and goes back after (looks only: the pressure it counts for is as it was).
- **Seeing to himself** (`selfAid`, posture `tend`) he uses no weapon either, by the same `calm(s)`.
- **Broken:** `flee`, `fleeDuck` for 0.8 s after rounds go close by (`Enemy.pressure`), `breather` when nobody can see him.
- **Elites** (`tac/move.ts` `wear`): their `crouch` is `kneelFire` and their `stand` is `ready`. **Allies** the same, and they carry the gun by the same rule.

It is looks, not lethality: over 48 two-minute fights a build (`human-bench.ts`), men fired 226 and 227 rounds a minute at the bot that holds
its ground and 162 and 165 at the one that runs, before and after.

## Attention, memory and squad reactions

A regular soldier now looks toward a sound or a partial glimpse before committing to a target. A glance toward
a speaker is cosmetic. A deliberate scan can catch movement near the edge of vision. The two members of a pair
start their sweeps on opposite sides. Voice personality and morale set the pace. Scripted posts, silent ambushes,
the wounded and the Elite teams keep their own behaviour.

- **Sight and memory.** A blocked view ends live tracking on the next sight check. Remaining confidence helps
  with reacquisition. A body breaking through glass makes one local sound, even across several panes. Nearby
  soldiers brace at a world explosion. Neither event gives them direct sight. A squad remembers the last sighting separately from its best current clue. A later sound
  can redirect a search without changing the direction given in a last-seen call. A delayed radio message cannot
  overwrite a more recent local observation. Command's periodic approximate fix still applies.
- **Contact.** A spotter can warn a nearby teammate facing away. The listener turns and braces but still needs
  to see the player. After a break in contact, the last observer can call the loss. At a fresh trail's end, up to
  two free soldiers check opposite sides while someone stays back. A squad checks each trail once.
- **Search and pursuit.** A fresh sighting interrupts an ordinary search. The spotter can cover the others
  as they move. A squad predicts a runner's destination from the last observed velocity and checks nearby
  exits. A successful cut-off needs someone near the exit who can see the runner. A reversal or lost
  contact ends the attempt. A squad follows a grenade in only once the thrower has released it.
- **Cover that is shot away.** `world:coverGone` (a big piece of furniture or a blocking prop has gone) makes every soldier with a
  spot within 2.4 m check it at once instead of at his next look (1.25 s), in Overtime too. Elites keep their own logic. Cover rays
  ignore signs, lamps and blinds.
- **Cover and danger.** A soldier under fire tries the other side of cover on the next peek. If the wall no
  longer protects him, he looks for a reachable spot with shelter and a firing line. During a protected lull
  he can reload a nearly empty magazine if he has at least two spares and another soldier can cover an active
  engagement. Ordinary soldiers can scatter from a nearby player grenade they see or hear. A wall blocks
  detection. They check the floor, hazards, movement limits and other grenades before committing.
- **Conversation.** The speaker nods and a nearby free teammate can look over. An interruption ends the gesture.
  A delayed answer needs a live caller and a speaker who can still answer. A spotter who loses the player during a
  question can say so. The rear warning, loss and reply use the existing recorded pools across the four voices.
- **Teamwork.** Reloading uses the character's hand animation and a glance down. A free teammate can cover the
  reload even when the audio channel is busy. A compatible neighbour with a spare can share it at close range.
  A staggered move keeps the original cover until departure. A stalled route no longer earns an arrival call.
- **Co-op.** Each guest target needs its own sight check. The host runs perception and squad decisions. Guest
  replicas use the existing speech events for nods and announced reloads. Silent reloads, incidental looks and
  the exact search pose are local to the simulation and have no new network messages.

The regression cases are in `response.test.ts`, `chatter/chatter.test.ts`, `net/world.test.ts` and
`characters/animation/flinch.test.ts`. The headless runs use real navigation and AI with stand-in characters.
Use the rig tests to check bone motion. Judge the timing, audio mix and difficulty in play.

```sh
npx tsx tools/scripts/human-bench.ts runner 90 19 4
npx tsx tools/scripts/human-bench.ts duelist 90 42 4
npx tsx tools/scripts/human-bench.ts camper 90 18 4
npx tsx tools/scripts/human-bench.ts fighter 90 7 4
npx tsx tools/scripts/human-cases.ts rescue,rearm,ambush 7
```

## Squad chatter 2

What a man may say by his condition (dazed, hurt, armless, down, dying, broken, captive), helmet lines apart from plate lines, and
the conversations (the rescue and its turns, own goals, where is he...): `docs/notes/chatter.md`.

## Hooks for later work

**Wounds.** Built: see `docs/notes/wounds.md`. `outpost.setDowned` is now the wounds' own call. Calling it from outside puts a man on the floor with no clock, so go through
damage or `wounds` instead. **The Combat Medic comes first** (`medic.ts`, `docs/notes/troop-variants.md`): one in every squad since 2026-12-27.
`assignAid` sends the nearest squadmate only when no medic can be there in time; he drags him out of the threat's view if he is exposed.

**The Commander.** `outpost.doctrine` is the lever: `surrender` for "nobody surrenders any more", `spacing` against explosives,
`grenades`, `flankAngle`, `fixAfter`, `fixError`. It resets each run. Add a field where an answer needs a new rule. `SQUAD_TEMPLATES` is
who turns up. The Commander reads the player from events, none of which it needs added.

## Lethality

The swarm's `aimAtPlayer` makes speed armour, and that is why humans could not touch a runner. `aim.ts` solves the intercept. Error comes from range, rank and nerve, and speed is only a 30% tax. What the eye cannot read is a turn: `TargetTrack` lags the real velocity by about 0.2 s, so **the counter is a change of direction, not speed.**

Hit rate at 25 m, one aimed round, from `aim.test.ts`'s model:

| Rank | Still | 6 m/s | 12 m/s |
|---|---|---|---|
| Regular | 90% | 41% | 30% |
| Veteran | 100% | 64% | 54% |
| Elite | 100% | 91% | 82% |

A machine gun fires 34-round bursts and swings at 1.15 rad/s, so it walks across the ground and getting out of the lane is the answer. Snipers lead with the laser, and a target still for 1 s takes 85 and not 58. Grenades are cooked by rank: an elite's lands with 0.45 s left.

**Suppression.** Every round calls `suppression.round`. Closeness adds level (up to 0.18 a round inside 3.4 m; it was 0.05) **only while the fire is heavy**: close rounds fill a counter (`stream`) that drains by 3 a second, and nothing builds until it is past 2.5. A machine gun gets there in about 0.3 s and fills the blur in about a second; several riflemen hitting close at once build it too; one rifleman, a sniper or a single shot never does (it still jolts the view). The Runner's, Flasher's and Combat Medic's submachine guns count for 0.45 of a rifle round each (`SMG_PRESS`, `variants/weapons.ts`), so one of them alone never blurs either and three do. A round tells, but only if the gun has a clear run at the player's eyes at that moment: rounds going over the top of his cover add nothing. It is short (owner, 2026-12-27: it should push the player out of heavy fire and behind cover). In the open it holds 0.2 s after the last round and a full dose is gone 0.63 s later (it was 0.35 s and 2.4 s). Out of sight of the gun that last told, looked at ten times a second, it does not wait and a full dose is gone in 0.25 s. **On foot only:** nothing builds, and what there was clears, in the Frame, a vehicle, a gunner's seat or at an emplacement. A flashbang's blur is kept apart (`daze`) with its old length. Suppression shakes the camera, jolts the real aim, tears the image, ducks the music and blurs the whole picture, the crosshair area included (`post.setSuppression`, `uSoft` in `Composite.ts`). It never takes health.

**Flashbang** (reworked 2026-12-04, owner: "if you kick a grenade, or throw a flashbang back, I still get flashed"). The bang
goes off **where and when the grenade itself explodes**: `Projectiles.explode` emits `flashbang:bang` for a `flashbang` or a
returned `throwback_flash`, and `Outpost.bang` draws the light and judges eyes. It used to be booked at the throw's aim point when it left
the soldier's hand (`lob` called `flashbang(_target, fuse)`), so a kicked or thrown-back flash still went off at the player's
feet on the original fuse. `flashbang(at, fuse, by)` is kept for scripts and probes only.
An enemy flash can blind players and daze soldiers. A returned flash only dazes the soldiers. Both use the same rules (`suppression.ts`, `flashStrength`): a wall in the way stops it; distance is
full to 2 m (`BLIND_NEAR`) and gone at 13 m (`BLIND_RANGE`) on a smoothstep (0.79 at 5 m, 0.17 at 10 m, 0.02 at 12 m);
where the eyes look scales it by `0.1 + 0.9 * ((cos + 1) / 2)^2`: all of it dead ahead, a third side on, a tenth with the back
turned (`BACK_TURNED`, was 0.42). Under 0.03 (`FLASH_FLOOR`) it is only heard. Seconds of white are `0.4 + 5.1 * strength`
(`flashSeconds`); the white added in post is `11 * strength^2` (it saturates past about 1, so a weak bang is a haze, not a
white-out). Glare Shutters (hardware) multiply strength by 0.4 and seconds by 0.5 (`GLARE_SHUTTERS`, read off
`player.flashStrengthScale` / `flashSecondsScale`). A second, fainter bang never cuts a worse one short.
Measured (`tools/scripts/flash-eyes.mjs`, a real soldier's throw 10 m off, landing at the player):

| Case | Before | After | With Glare Shutters |
|---|---|---|---|
| Facing it (3.2 m) | 0.94 for 5.3 s | 0.96 for 5.3 s | 0.38 for 1.2 s |
| Back turned | 0.41 for 3.7 s | 0.10 for 0.9 s | 0.04 for 0.3 s |
| Behind a wall | none | none | none |
| Kicked (went off 13 m away) | 0.97 for 5.4 s | none | none |
| Thrown back (went off 12 m away) | 0.82 for 5.0 s | none | none |
| Ran 13 m | none | none (it rolled to 10 m: 0.02) | none |

The men are judged by exactly the player's rules from their heads (1.6 m up) and their facing (`soldierDaze`): the same strength
curve, the same floor (`FLASH_FLOOR` 0.03) and the same seconds (`flashSeconds`), as a daze (`injuries.concussedUntil`): up to
5.5 s full in the face, about 0.9 s with his back to a bang 3 m off (the player's brief haze), nothing where the player would only
hear it. A flash thrown back into a squad can daze the whole group without dealing blast damage.
Every thrown or dropped enemy grenade carries its thrower (`ProjectileSpec.thrower`). Soldiers dazed by one of their own
can say "Who threw that?" An enemy flash that blinds a player gives the squads an opening.

## Fire

Watching a comrade burn is the fastest steady loss of nerve there is (`morale.ts`, the owner, 2026-11-18: "burning chips away
at morale faster"). Every morale tick (0.25 s) each fighting man loses `burnFear(alight, pyres)` a second: 9 for each comrade
alight (`FEAR.burning`; rounds going past are 5, the monster at arm's length 7) and 4 for each burnt comrade's body still in
flames (`FEAR.pyre`, for `PYRE_SECONDS` = 6 after the death), no more than two of each counted (`BURN_WATCHED`). His own
squad's count wherever they are, anyone else's inside `WITNESS_RANGE` (14 m); his own fire does not (he is already running in
circles). One man alight for five seconds takes a steady man (100) to shaken, two for four seconds take him to panicked. A man
who dies burning or by fire costs those near him `FEAR.burnedAlive` (9) on top of the usual 10, and adds 3 to that kill's
Dread. `Outpost.watchingBurn`, called from `tickMorale`. Host only, like all morale.

**Fear of the flamethrower** (`fireFear.ts`, owner 2026-12-04: "they should be like terrified of you if you have a flamethrower ...
or more determined to kill you"). No system of its own: numbers fed into morale, the squad's fall-back and the surrender judge.
Each morale tick the players holding the Kiln are listed (`Hoses`: the host from `ctx.weapons`, each guest from its watcher's
`held` word, thermite from `kilnThermite`), and a fighting man after one of them within `sightRange` 30 m has `fireLevel` 1 (2 with
thermite) while he sees him (`sees`) or his squad did in the last 3 s.
- **Sight.** Seeing the hose costs `seen` 2.4 morale a second, `close` 5 inside its reach (13 m), times 1.6 with thermite, times the
  rank's `fear`. The sight alone stops at `fireFloor`: 24 (thermite 14), and never lower than one point above the morale at
  which this Dread breaks a man. At full Dread the break threshold is 40 and the floor is 41. He can still break from
  watching them burn and die. Watching a man burn with thermite on him (`burnRate` above 1) is 1.6 times `burnFear`.
- **Distance.** A frightened man (not determined) will not go inside `KEEP` 14 m of the hose: `Outpost.order` stops an order his
  squad gives while it plans its own drills (`squadPlanning`, set around `OutpostSquad.think`) at that line (`keepOut`, the point
  pushed out along the line from the hose, snapped to the navmesh; the cover spot dropped). Never an objective: an alarm run and
  anything else stealth drives, a Commander's post, a mission's order, a directed squad, or anything in stealth mode is carried out
  (a frightened guard still reaches the panel; `Soldier.squadOrder` marks which orders fear may change). A man inside the line
  with no order, or on one his own squad or fear gave him, backs out to the line (every 1.5 s at most).
- **Breaking.** His squad falls back sooner: `fallBack` 12 is added to both of `shouldFallBack`'s morale bars. Facing the hose is a
  sixth sign for the surrender judge (`Prisoners.signs`) and adds 0.12 to his willingness (0.22 with thermite).
- **Resolve.** Leaders and the Veteran personality are determined (`isDetermined`): they take `grit` 0.3 of the sight fear and are
  not held back from the hose. A determined leader facing it within 26 m orders "Kill him now!" (`killHimNow`, a 0.12 chance each
  tick, once per squad every 22 s): an opening and the rush drill priced at nothing (`OutpostSquad.fireRush`, `obey('rush', 6)`).
  The determined men run in to the rush's 9 m (3.2 m for shotguns and shields); the frightened ones stop at the line and the rush
  keeps its cover fire going. `squad:fireRush` is raised for the probe.
- Not changed: the flamethrower's damage, its burn, its reach. No human trooper carries a flamethrower (the Burner is the
  Crucible's).

## Rank

A squad has a grade from `rollGrade(level)`, its leader sits a step above, and belts and long rifles are never conscripts. It shows as `Pvt`, `Cpl`, `Sgt`, `Lt` on the feed. An elite wears a visor. `RANKS` sets aim, lead, sight, fear, toughness, what pins him, how long his gun stays up, surrender, rearming, talking, cook time and how long he holds fire on a hostage.

## Surrender and prisoners

With no Dread, soldiers become shaken at 60 morale, panic at 32 and break at 10. Each point of Dread raises
all three thresholds by 0.3. Close proximity costs morale only after detection. After five quiet seconds,
morale can recover faster near a fighting leader who has kept their nerve.

A soldier counts five signs of defeat. These are losing half the squad, having nobody within 14 m, the side
falling to a third of its recent strength, running out of ammunition and being badly hurt. Facing a flamethrower
adds a sixth sign. Rank sets the minimum at two, three, four or five. A shaken soldier at exactly that minimum
waits if a teammate within 24 m fired in the last two seconds. Steady soldiers skip the check. A hit prevents
surrender for 2.5 s. After choosing to fight on, a soldier waits four seconds before reconsidering.

Breaking triggers one decision. The soldier can surrender with one fewer sign, flee or make a last stand.
A holdout or a prisoner whose surrender was refused keeps that decision.

| What happens | Result |
|---|---|
| Shot on his knees | Plates ignored, damage x5, a fatal hit is death. A shotgun shell kills |
| Shot and lives | `refused`: gets up and runs for a gate, and will not surrender again. Witnesses are frightened |
| Friends firing within 24 m | After 4 s kneeling, goes for his gun if it is within 7 m (55%), otherwise bolts. Not with the player within 4 m |
| Unwatched 6 s, player over 12 m away | Rolls `rearms`, again every 15 s. If it hits he goes for his gun, rejoins the nearest squad and fights |
| Tap E | Questioned, once. `talks` says whether it is true. True: every squad marked and shown through walls for 9 s, and he names the worst of it, an ambush first. A lie: a marker on empty ground |
| Tap E again | Let go. He walks out, and each man freed adds 6% to the next man's odds, up to 24%, never for elites |
| Hold E (0.4 s) | Cuffed at once: hands behind his back, cuffs on, on his knees, and the drone snatches him (below). Questioned or not. The hold ring round the crosshair (`ui/hud/holdRing.ts`, revive's too) fills over the hold |

## Cornered (`flight.ts`)

A broken man runs from cover to cover and never leaves the map. Caught (a player within 5 m and in sight, or in sight within 12 m
for 3.5 s, or nowhere left to run with one within 18 m) he picks one reaction from `cornerWeights`: surrender, fight, a fake
surrender (the pin), cower, taunt, or `self`. Out of time (50 s running) he only gives up or fights, so a wave always ends.

**`self`: the pistol to his own head** (reworked 2026-12-04; owner: "rare, but you should see it about once in a run").

| | Before | Now |
|---|---|---|
| Gate | morale at most 4, a pistol in the left hand, and the player had shot at least 2 prisoners this run | a pistol in a right hand that can hold it (`pistol`: sidearm role, not spent, right arm and hand whole), not on a timeout |
| Odds | weight 0.07 among the others (about 3 % once through the gate) | `selfShare`: 12 % of the roll (`SELF_SHARE`), whatever the others weigh |
| Executions | required (2) | +50 % of the share for each prisoner shot this run, up to 4 (`SELF_PER_EXECUTION`, `SELF_EXECUTIONS_MAX`): at most 3x |
| Over a run | (nobody had ever seen one) | until one man has done it, each man who could have and did not adds 40 % (`SELF_PER_MISS`, Outpost `selfMissed`); after, each one done multiplies it by 0.25 instead (`SELF_AFTER`, Outpost `selves`). Never over 60 % (`SELF_CAP`). Both counts reset with the run |

**How many a run.** Exact arithmetic over n cornered men who could (`flight.test.ts`, no executions): n = 4: 0.60 (one or more 58 %),
6: 0.88 (81 %), 8: 1.05 (94 %), 12: 1.21, 18: 1.36 (two or more 34 %). The gore-balance bot (`tools/scripts/self-rate.mjs`: it plays the
game's own waves on a frozen clock and logs every cornered man's facts) gives n:

| Run | Rounds | Men seen | Broke | Cornered (in sight) | Could (`pistol`) | Expected selves (as played / no executions) | Happened |
|---|---|---|---|---|---|---|---|
| hunter bot, seed 3 (`SELF_CHASE=1`: walks at runners, holds fire on them) | 9 (died in 10) | 182 | 69 | 15 | 10 | 1.46 / 1.15 | 2 |
| hunter bot, seed 4 | 10 | 196 | 86 | 22 | 8 | 1.27 / 1.05 | 1 |
| hunter bot, seeds 1 and 2 (six rounds) | 6 | 89, 86 | 33, 30 | 17, 8 | 9, 2 | 1.39 / 1.11, 0.47 / 0.27 | not counted |
| plain bot (shoots whatever is nearest, runners too), seed 2 | 10 | 194 | 117 | 16 | 9 | 1.33 / 1.11 | 2 |
| plain bot, seed 1 (six rounds) | 6 | 95 | 34 | 0 (7 out of time, 26 to 56 m off) | 0 | 0 | 0 |

Over a whole run both bots cornered 8 to 10 men who could, so about one a run is expected (1.05 to 1.15 with no prisoners shot,
1.3 to 1.5 as the bots played, shooting 2 to 4 prisoners), and a second in about one run in five to eight. Early rounds give few:
the plain bot shot every runner in its first six rounds and cornered nobody; from round 3 on the later, bigger rounds bring men into
reach. It is a cornered man's act: a player who never lets a runner get close sees fewer.

**What he does** (`selfFrame`, every frame, on the posture `selfShot`; the timeline is `characters/animation/selfShot.ts`):

| s | |
|---|---|
| 0 to 0.3 | posture `selfShot`: knees soft, shoulders in, the left hand a shaking fist before his belly; the right hand goes down to the holster on his right hip and his eyes follow it |
| 0.3 | the pistol appears in his hand at the holster (`drawSidearm(s, b, true)`: right hand, posture left alone), `weapon_draw` |
| 0.3 to 0.85 | drawn, muzzle down, up to in front of his chest |
| 0.45 | his line: one of his personality's three `selfEnd` rows, said with `force` after `comms.silence` (`docs/notes/chatter.md`, "A cornered man's last words"). It replaced the generic `dying` line |
| 0.85 to 1.5 | held there, muzzle down, head bowed over it (0.8 rad), shaking |
| 1.5 to 2.05 | up to his right temple; the muzzle turns into his head (yaw to 1.5 rad), the head turns (0.38) and tilts (0.22) away |
| 2.05 to 2.75 | pressed there, shaking hard |
| 2.75 to 3.35 | he falters (the muzzle 5 cm off, his face coming back round), then jams it in again, head turned away 0.5 rad |
| 3.7 | the shot (`shootSelf`) |

The gun only turns about its up axis and tips its nose: it never rolls about the barrel. The pistol stays in the right hand: with no
right hand he cannot take this reaction. The muzzle is placed off his head bone (last frame's), so it stays on his temple as the head
moves. A shaking hand moves the gun up to 5 mm at 13 to 21 Hz and tips it 0.025 rad.

**The shot** (`shootSelf`): `enemy_pistol` at his head, a muzzle flash and a glint at his right temple, then a 30-damage bullet
(under `HEAD_BURST_DAMAGE` 40, so a hole and not a burst head) in at the right temple going left, force 140. The gore's `wound`
puts the hole and the blood on him first (as any killing round does), then `killOutright` gives a head shot's death: the ragdoll
with a head shot's twitch, thrown to his left. It used to be a burst head from a left-hand temple, with `health + 60` damage.

**Co-op.** The posture `selfShot` is appended to `net/world/snapshot.ts POSTURES` (a guest reads the index), so a guest's copy plays
the same timeline from when the snapshot arrives; with no pistol on a guest's copy (sidearms are not sent), the empty right hand goes
to his head. The line goes as a row, the death as the host's kill. Not checked in a browser.

Proof: `tools/scripts/self-end.mjs` forces it in Endless Humans in front of the player (stills at its beats; `SELF_SHEET=1` as a
`tools/sheet.mjs` trigger; `SELF_ZOOM`, `SELF_CLEAN`, `SELF_DIST`). `tools/scripts/flee-live.mjs` `self` case waits for the new stages.

The prompt over him is `Tap [E] to question · Hold [E] to capture`, then `Tap [E] to release · Hold [E] to capture` once he is
questioned, with the player's own bind. A co-op guest's E only captures: `Hold [E] to capture`, a 0.6 s hold (`net/world.ts`).

The human shield (hold E: him by the collar, in front of the player, bullets from the front hitting him, his friends holding fire) is
switched off for now (owner, 2026-11-15): `HOSTAGES` in `prisoners.ts`. Its code (`grab`, `carry`, `intercept`, `stopsFire`) is left
dormant there; true brings back hold E = grab, and on the man held, tap E = let go, hold E = cuff.

### Captured: the cuffs and the snatch

`airlift.ts`, with `capture.ts` for the key (`gesture`), the timings, the line (`rope`) and the state machine: cuffing (0.7 s, clicks
at 0.3 and 0.55) then cuffed, hooked, gone. On foot he goes straight from cuffed to gone at the edge. A cuffed man is out of everything else: no refusing, rearming, bolting or release, the ally
orders and the kneeling prompt skip him, and `MAX_PRISONERS` never lets him go. He is still shootable, at the kneeling x5.

- **The snatch.** With a clear pass, 1.5 s after the cuffs go on (1.2 s after the first click) the hook takes him off the floor, on a fly-by. The drone
  is in the picture from 1.2 s before: it dives in at about 50 degrees at 22 m/s with the hook trailing on a 9 m line (4 m behind,
  8 m under), the hook's path a parabola that bottoms out at his back (`SWOOP` 18 s², nearly 4 g at the bottom), and climbs out
  steeper still (`CLIMB`). It never stops. Gone 4.5 s after the snatch, or past 140 m from the player.
- **On the line** he is the game's ragdoll, alive: `gore.knockdown` (down 8 s, `LIE`) with a yank up and along the pass, then every
  frame `gore.tug` pulls his chest by its velocity toward the winch, never further than the line (`rope`), and the joints bring the
  rest, limp and flailing, swinging behind and under the drone as it climbs. It is not a kill. With no room for another ragdoll
  (`GoreTuning.maxKnockdowns`) he hangs as he stands under a swinging weight instead.
- **Clear passes.** Rays along the hook's path and the drone's, and from hook to drone where the line is low, pick a heading with
  nothing in the way: 16 tried, across the player's view first. The drone never flies through anything.
- **Roofs.** A prisoner under cover walks in cuffs to open sky. `RouteFinder.reachable` searches outward over walkable floors,
  spreading the ceiling and pass checks over frames. He uses the usual soldier waypoints in the standing `bound` posture.
  The drone waits for a clear pass at his actual stopping point. With no reachable pickup he walks to the outermost reachable
  floor at the map edge and leaves without a drone. Both exits count as captures. Only the drone triggers lift chatter.
- **The bounty** is paid on pickup or arrival at the edge, once (`Capture.secure`): `BOUNTY` in `contracts/defense/data.ts`, 250, 300,
  350, 450 credits by rank (the owner raised them to about 300, 2026-11-17, from 120/180/270/450), into `ctx.contracts.wallet` (Outpost Defense's purse, or the
  supply-pod shop's in Endless Humans and the Crucible), with a `+N BOUNTY SECURED` float (the Hit text setting) and a
  `BOUNTY SECURED +N CREDITS` feed line. With no wallet, the feed line `BOUNTY SECURED` only. In Outpost Defense a player who kills
  every man of waves 1 to 3 is 75 credits short of the first rocketeer (1,200), so one conscript taken alive instead of killed (+110)
  hires him a break early; the kills-only pacing (`economy.test.ts`) is unchanged, and taking a man alive is meant to pay.
- **Four drones** in the air at most (`MAX_DRONES`): a pass takes about six seconds, so that keeps every snatch on time however fast
  the player cuffs. Off the line alive (shot loose, or snagged 5 m past it for half a second), he lies there, gets up in his cuffs and
  waits for the next pass; paid already, he is not paid again. Killed, the drone flies on with the empty hook.
- The sounds are stand-ins: `liftdrone_rotor_loop` (Doppler), `liftdrone_snatch`, `cuff_click`.

## Tuning knobs

| Where | What |
|---|---|
| `rank.ts` `RANKS` | Everything that makes a veteran a veteran |
| `aim.ts` | `MISS_*`, `SPEED_TAX`, `EYE_RATE` |
| `planner.ts` `ACTIONS` | What each drill needs, gives and costs |
| `suppression.ts` | `PER_ROUND`, `STREAM_*`, `LINGER`, `FADE`, `COVER_FADE`, `JOLT`, `BLUR`, `BLIND_*` |
| `prisoners.ts` | The signs, `HIT_GRACE`, `HOLD_*`, `RESCUE_RANGE`, `SAFE_*`, `HOSTAGES` |
| `capture.ts` | `CUFF_HOLD`, `CLICKS`, `CUFFING_SECONDS`, `SNATCH_AT` |
| `airlift.ts` | `MAX_DRONES`, `SPEED`, `SWOOP`, `CLIMB`, `LEAD`, `AFTER`, `TRAIL`, `DROP`, `PULL`, `LIE`, `SKY_CHECKS`, `PASS_CHECKS` |
| `doctrine.ts` `ROLES` | Range band, magazine, reload, starting morale, fires on the move, base of fire |
| `doctrine.ts` | `SQUAD_TEMPLATES`, `MAX_HOSTILE`, `waveStrength`, `fireRules`, `defaultDoctrine` |
| `morale.ts` | State bars, `DREAD_LIFT`, `FEAR`, `DREAD_SPIKES`, `AIM_BY_STATE`, `PEEK_WAIT_BY_STATE`, `RAPID_*` |
| `perception.ts` | `VIEW_COS`, `NOTICE_*`, `HEARING_ERROR` |
| `squad.ts` | `BOUND_RANGE`, `BOUND_LENGTH`, `MAX_MANOEUVRE`, `AMBUSH_*`, `RUSH_*`, `STACK_*`, `GRENADE_*`, `FALLBACK_*`, `PLAN_LIFE` |
| `weapons.ts` | Every gun's numbers, `SUPPRESS_SCATTER`, `FRAG_*`, `SNIPE_*` |
| `postures.ts` | `SHAPES`: one row per posture |

## Testing

```
nice -n 19 npx tsx tools/scripts/human-bench.ts runner 120 3 1  # real Player and ballistics. runner strafe fighter duelist camper. seconds seed wave
nice -n 19 npx tsx tools/scripts/human-cases.ts all 7           # every surrender and prisoner rule on the real systems
HUMAN_MAP=outpost nice -n 19 npx tsx tools/scripts/human-cases.ts tower,climb,sniper 7
nice -n 19 npx vite-node tools/scripts/human-cases.ts cuff 7    # cuffed in the open, under a roof, four in a row. tsx fails on import.meta.env today; vite-node runs it
node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1" --wait 0 --quiet --w 480 --h 270 --script tools/scripts/soldier-postures.mjs --out tools/out/<you>/p.png  # who is in what posture, frame by frame, and whether anyone fires while afraid
node tools/shot.mjs --url "/?contract=defense&autostart=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/prisoners-live.mjs --out tools/out/prisoners/prisoners.png --wait 500 --timeout 220
HUMAN_CASES=suppress,flash node tools/shot.mjs --url "/?contract=outpost&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/humans-live.mjs --out tools/out/humans.png --wait 500 --timeout 170
nice -n 19 npx tsx tools/scripts/outpost-sim.ts hold 120 7      # about 3 s, no browser. camp, hold, hunter, spree, rescue, tour
python3 tools/scripts/outpost-plot.py tools/out/outpost-hold.json 3
node tools/shot.mjs --url "/?contract=outpost&autostart=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/outpost-trails.mjs --out tools/out/outpost-live.png --wait 500 --timeout 175
node tools/shot.mjs --url "/?contract=outpost&autostart=1" --script tools/scripts/outpost-poses.mjs --out tools/out/outpost-poses.png --wait 500 --timeout 120
```

`outpost-sim.ts` is the real EnemyManager, squads, Rapier and nav on the real Kill House, with rendering, gore and bullets stood in for.
It proves movement and decisions and nothing about looks or feel. `outpost-plot.py` reads either JSON and prints the numbers below.

## Measured

**Damage to a player who moves.** `human-bench.ts`, wave 1, 120 s. Real Player on real Rapier, every round flown and swept against the player's capsule. Damage per minute, with deaths in brackets on the real 100 health and regen. The "before" column is the code as it stood when the owner played it.

| Bot | Before | After |
|---|---|---|
| Runner, full speed, never fires (seed 3 / 11) | 20 / 26 | 168 / 169 |
| Fighter, runs the map and shoots (3 / 11) | 18 / 11 | 85 / 73 |
| Strafe, sidesteps in the open, never fires (3) | 87 | 836 (16) |
| Camper, stands still (3) | 453 (8) | 1307 (24) |
| Duelist, stands, sidesteps, shoots back (3 / 11) | not run | 48 / 140 (1) |

Runner at wave 5: 302 per minute, 4 deaths in 150 s. Strafe seed 3 before and after:

| | Before | After |
|---|---|---|
| Share of rifle rounds that hit the runner | 12% | 19% |
| Man-time idle, runner | 33% | 28% |
| Man-time idle, strafe | 33% | 13% |
| Man-time firing, strafe | 28% | 43% |
| Under fire, strafe | 62% | 82% |

**Real bullets in Chrome.** 16 men at a strafing player, no stand-ins: 1680 per minute over 46 s, 105 per man. The bench's strafe is 104 per man, so its numbers can be trusted.

**Sniper,** veteran on Tower Two at 49 m, 40 s: standing 7 of 7 hits for 595, running straight 6 of 8, jinking 1 of 7.

**Drills.** Commander's orders carried out, of those given: 9/9, 8/8, 8/8 on three bots. Flanks that got round: 8 of 10 strafing, 16 of 20 camping. Damage from outside the view of a strafer who always faces the nearest man: 33.5%, and it was 32%, so **the flank's effect on a watching player is not proven by that number.**

**Surrender,** `human-cases.ts`. One man of a healthy squad shot once, 60 squads: nobody gave up. The last man alive, alone, hurt and dry: conscript 83%, regular 55%, veteran 37%, elite 12% within 6 s. A shotgun shell on a kneeling man: 12 of 12 dead. Friends firing: 15 rejoined, 15 fled, 0 stayed.

**Outpost map.** A gun and a marksman on Tower Two stayed up and fired 145 rounds and 5 sniper shots in 25 s at a player 49 m down the East lane.

**Cost.** The blur is free: median 16.7 ms with it forced off and full on, 8 men, 2880x1800, at a load average of 20. `stats.fps` reads low after a screenshot, so it is not evidence of anything.

**The older numbers below** are from the old brain, and no longer describe a run. They are kept for the method.

**Trails.** 12 headless runs of 120 s: camp, hold, hunter and tour, on seeds 3, 11 and 23.

| What | Result |
|---|---|
| Bounding: of the time a squad is moving by bounds, one team alone moving | 94% of 358 s |
| Fallback: the same | 90% of 51 s |
| Fire and manoeuvre: the same | 74% of 589 s. The rest is mostly men without a spot finding one |
| Door stacks | 36%, by design: the whole squad gathers and goes in together |
| Flank: furthest a squad's two teams got apart around the player | Median 106 degrees, best 180. 23 of 27 squads passed 60 |
| Crossfire: furthest two squads got apart around the player | Median 153 degrees per run, worst run 20 |
| Fallback: mean range to the player, start to end | Median 15.8 m to 26.2 m. 7 of 9 opened the range by over 2 m |
| Men holding who had a cover spot | 75% |
| Speed while moving | Median 3.3 m/s, p95 5.2, top 6.4. That top is the 6 m/s sprint plus the 7% spread between men |
| Longest stall while under orders to move | 2.25 s |
| First contact | Median 20.5 s after the run starts |
| Leaps cancelled by the old `stayGrounded`, now stopped at the source by `footbound` | 35 across the 12 runs |

**Waves.** Spree bot, 420 s: six waves, the most alive 13 (cap 18), Dread up to 89, every wave cleared with prisoners still kneeling.
A forced wave 7 reached exactly 18 alive and held there.

**Dread.** Berserk fired mid-fight, 8 men: Dread 0 to 44, and within a second 7 were panicked, 1 shaken and both squads falling back.

**Rescue.** A man down in the open: a squadmate reached him in 0.5 s, dragged him, revived him 14 s after he fell, and he rejoined the fight.

**Roles.** A sniper squad and a riot squad against a player in the yard: the sniper held a spot and fired, riot men stayed in the open
with no spot at all and used pistol and bash, and the gunner closed in.

**Real Chrome**, 1440x900 at 2x, on the shared machine. Bot aiming perfectly: 0 console errors, 60 fps, 16.7 ms median and 16.8 ms p95
frames, 177 draw calls, 612k triangles, 4.3 to 8.8 ms CPU. Wave 3 in 73 s. Surrender, flight and execution all fired, and the Geneva
Suggestion and comms feed answered.

The same with the bot holding fire, so that fights last, on one run: flanks to 170 and 158 degrees, crossfire to 143, 80% of holding men
with a spot, top speed 6.3 m/s, 0 console errors, 60 fps. That matches the headless numbers. It took 256 damage standing still in a hall, about
7 per second across the fight, though the script moves the camera to take its pictures, so treat that as rough.

**The swarm.** `/?autostart=1`: `enemies.outpost` null, `Waves` untouched, wave 1 at 24 husks and troopers on their usual behaviours, 0 console errors.

## Known limitations

- **Nobody has played this.** Everything above is bots and stills. Whether it feels like hunting frightened soldiers needs the owner.
- **Bounding needs a fight that lasts.** A bot with perfect aim breaks squads before they get through a cycle, so the live trails show
  far less manoeuvre than the headless ones. A strong player may see more breaking than flanking. That may be right, and it may not.
- **Men step off the open side of a ramp**, a drop of about 1.2 m. Harmless, and it reads as a hop down.
- **Squads do not throw smoke on their own.** The Commander's `smoke` answer does.
- **Nothing here has been felt.** Blur strength, the 5 s blind, how fast suppression builds and whether 836 damage a minute is fair all need the owner. The numbers say a careless player dies. They cannot say it is fun.
- **The Commander's orders are text until recorded.** 13 new lines, 8 takes each, are in the voice script.
- **Let go with no questions asked takes two presses,** hold then tap, because one key has only two gestures. If the owner wants it direct it needs its own gesture.
- **Towers have no walk route,** so men reach them only by being placed there, as the mission does. A climbing gunner stays on the ground if no route ends at the height.
- **Sniper lines are few on the Kill House.** He fires from the yard, and often never gets a line at a player inside a room.
- **The cover shot shows nothing.** The man is behind the wall, which is the point. Crouched cover is proved by the pose sheet and the trails, and leaning by `outpost-live-peek.png`.
- **Drag and revive have only been seen as stills and numbers.** A rescuer and casualty jostle a little, because crowd separation still
  pushes them apart at 1.1 m.

## Co-op: every player (`crowd.ts`)

On a co-op host `Outpost.crowd` (set by `src/net/world/crowd.ts`) is every player in the world and what the guests tell of
themselves; alone it is null and nothing below runs. `docs/notes/coop.md`, "The enemy side and every player".

- **Sight and plans.** Each soldier's `sense` runs about the player he is after (`Enemy.quarry`), and each squad's `think` about
  its quarry (`Outpost.quarryOf`: its leader's), through `Outpost.focus`.
- **Stillness and motion are a player's own.** `Outpost.stillFor` and `Outpost.track` are now read for whichever player the
  reader is after (a `Mind` each): a camping guest is the camper for the squad fighting them and the sniper aiming at them.
- **Noise.** `listenToFeet` hears every living player's footsteps where they are. A guest's gunfire, landings and slams come
  as notes (`Outpost.told`), with the same radii the host's own make (42 m a shot, 7 m a blade, 3 m per unit of landing).
- **Openings.** A reload or a player under 35% health is taken only by the squads fighting that player
  (`seizeOpening(..., whose)`).
- **The fix, gates, aid.** Command's fix finds one living player at random a pass; a gate counts as watched if any player can
  see it; a casualty is too dangerous to fetch within reach of any player.

## Co-op: prisoners

A guest's key on a kneeling man is the same key (tap to question, tap again to release, hold 0.4 s to capture), carried out by the
host through `Prisoners.questionFor`, `releaseFor`, `cuffFor` (and `grabFor`, `dropFor`, `shieldHit` for the shield, which stays off
with `HOSTAGES.on`). What a questioned man gives up is shown to the whole team. `docs/notes/coop.md`, "Prisoners for every player".

## The fire drill

`fireDrill.ts`. A burning man near water (26 m) may run for it: 35 % at his first look, 12 % at each of three more, so a little over half do.
He stands under a sprinkler, or throws himself into the fountain. A mate may (70 %, when one is near enough) take an extinguisher off the wall,
run to him and spray him; the burning man stops for it. A can holds three sprays, and two men at most do this at once. Put out before about 13 s
alight (`FIGHTS_ON`) a man goes back to the fight. Later than that he is a burn survivor, out of it. None of this happens for white phosphorus
or thermite. Elites keep their own drill, though water puts them out too. Co-op guests see the spray as the Elites' `spray` motion.
