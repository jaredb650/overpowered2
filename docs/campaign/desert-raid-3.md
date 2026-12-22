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
