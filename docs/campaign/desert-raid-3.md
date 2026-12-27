# Desert Raid 3: the overhaul

Owner, 2026-12-22: "Go through desert raid mission and improve it in every conceivable way. Make the map way more pretty, make it more
fun, make it feel more complete and remove glitches, total overhaul, improve destruction etc. Also I think there's a minigun emplacement
you can't actually use because it's blocked by a barrier, so fix that as well. Basically overhaul it completely like we did the Sump."

**What stays:** the story, the eight sections in their order, the villain, TIAMAT, and every voiced line (72 clips). No new spoken lines:
nothing here needs voice generation. New information reaches the player through objectives, hints, feed lines and what he can see.

## Three jobs, three worktrees

| Job | Branch | Owns |
|---|---|---|
| The land and the look | `desert-raid-3` | `src/world/map/desert/**`, `src/render/**`, `src/world/destruction*.ts`, `src/world/structuralFracture.ts`, map tests |
| The ride (sections 1, 2, 8 and the ending) | `desert-ride` | `src/campaign/desert/convoy.ts`, the ending film and gunships in `airAndSquads.ts`, beats `approach`, `the_wall`, `exfil` |
| On foot (sections 3 to 7) | `desert-foot` | `src/campaign/desert/setpieces.ts`, `saltbloods.ts`, squads in `airAndSquads.ts`, beats `the_warren` to `the_plane`, the minigun |

`src/campaign/desertRaid.ts` (the director), `missions/desertRaid.ts` and `missions/desertRaid.places.ts` are shared: each job edits only
its own sections' lines, so the merge stays clean. Neither gameplay job edits anything under `src/world/map/desert/`.

## The shared contract

- `src/world/map/desert/plan.ts` is where things are. The ride in now starts at z = 400 (was 222), passes under the Needle's Eye
  (`NEEDLE_ARCH`, a sandstone arch at z = 338, destructible, cluster tag `needle.arch`) and is about 330 m long. The way out runs the same
  road in reverse to z = 400.
- `src/world/map/desert/land.ts` is the ground outside the town. `groundY(x, z)` is its exact height and `groundSlope` its slope; 0
  everywhere in the town. Everything on wheels, every wreck and every plume of dust out there stands on it. Up to 2.2 m of swell on the
  road (slope up to 0.2), up to 7 m at x = ±76.
- The town floor, terraces, cave and plane levels are unchanged (`DESERT_LEVELS`), and so are the doors, the sewer and the cave's floor.

## The ride, as built (sections 1, 2, 8 and the ending)

| File | What |
|---|---|
| `src/campaign/desert/ride.ts` | `GroundRide`: one rigid unit on `groundY`, tilted by the ground under its own axles, its body on springs, off the ground when a bike jumps. `rayGround` for shots, `lyingHeight` for wrecks |
| `src/campaign/desert/route.ts` | `CHASE_ROUTE` (the way out), how much room there is beside it, and `SOLID`, what stands on the open ground |
| `src/campaign/desert/convoy.ts` | The column, the turret, the raiders (`APPROACH_EVENTS`, `CHASE_EVENTS`), the wall's surges |
| `src/campaign/desert/hauler.ts`, `haulerModel.ts` | The Brine Hauler: numbers in `HAULER`; look at it with `/?sandbox=hauler` |
| `src/campaign/desert/prisoner.ts` | Quist on the tailgate, the same body and gear as the man who was cuffed |

- **The map must leave the chase its room.** Past the gate the way out does not follow `CONVOY_PATHS.exfil`: it runs out, comes about at
  z = 309, comes back to z = 101 and runs for the arch. Anything new and solid out there goes in `SOLID` in `route.ts`.
  `tools/scripts/desert-ride-clear.mjs` casts down on every road the ride uses and lists what stands on it.
- **Raiders ride the road's terms** (`steerRoad`): so many metres ahead of the column and so many to its right, carried at the column's
  speed plus what they can make up. Before this they steered at a point in the world with no speed of their own to match, and those
  spawned 30 m to the side in the bypass were inside its walls. Plans: `station`, `headon`, `leap`, `board` (alongside with a satchel,
  1.7 s of beeping, 34 damage, blows up in his hand if he is shot first), `swipe` (a technical, 20 damage).
- **The rig** has 15,000 of frame. Parts pay their own health into it, hull hits 40 %. Charge (1.7 s warning, 60 damage, broken by 540 into
  tyres or grille), broadside (1.5 s lit, four shells of 17), plough (1.2 s, ten rocks of 9), roof gun between them. Each part shot off gives
  the truck 30 back. It dies by driver, engine, frame, last tyre, or the arch.
- **At the Needle's Eye** the convoy goes through and the rig lines up for 3.4 s, then runs at 15 m/s. 700 damage into the arch, or its own
  strength, brings it down. If nobody shoots, the rig takes it down with its stacks (45 damage to the truck) and dies there. With no arch
  standing its boiler goes. The chase cannot end any other way than with the rig dead or the player dead.
- **A death after the rig has come out** starts again at the gate, on the gun, not at the plane (`resumesAtGate`). A death anywhere in the
  way out no longer loses the prisoner: `DesertRaid.reset` keeps him while `campaign.returning`.
- **Tests:** `ride.test.ts`, `hauler.test.ts`, `convoy.test.ts`. **Bot:** `tools/scripts/desert-ride-bot.mjs` plays any of the three sections
  and writes who was where, what hurt, and every line and signal with its time.

## State, 2026-12-22

All three jobs are merged on `desert-raid-3`. Probes that play it: `tools/scripts/desert-ride-bot.mjs` (on wheels), `desert-play.mjs` (on
foot), `desert-escort.mjs` (Quist from the tail to the truck), `desert-minigun.mjs`, `desert-marks.mjs`, `desert-break.mjs`,
`desert-look.mjs`. The final strike levels the town: everything built through `levellable` (`map/desert/craft.ts`) goes with it.
Squads whose mark has other places to come on (`Mark.or`) wait up to 5 s for one of them to be out of sight.
