# Desert Raid on foot: the Warren to the plane

As built, December 2026. The mission's rows are `src/campaign/missions/desertRaid.ts` and `desertRaid.places.ts`; the set pieces are in
`src/campaign/desert/`. No line of dialogue was added.

| Section | The idea | Code |
|---|---|---|
| Warren | A crewed .50 covers the middle of the avenue. The gate and the street's east side are outside its arc, so the way past is round the side. Its crew dead, it is the player's. Then the bounty: 13 men and a troop truck that comes through a house. The rooftop minigun is there to meet them. | `warrenGuns.ts` |
| Pump yard | Quist has mined the tower's two north legs. A charge takes 45 damage, a leg 320, the south pair none. It falls on the street either way (or he drops it as the player passes z = -28), kills whoever stands in `TOWER_FOOTPRINT`, and floods the yard. | `setpieces.ts`, `waterworks.ts` |
| Sewer | Fills to 0.72 m in 70 s. Every 11 to 16 s a slug of water comes down it, heard 1.5 s before, and shoves everything north. No damage. Five lamps die as the player reaches them. | `waterworks.ts` |
| Terraces | One sniper to each of four towers, kept up there. A wink of glass and the game's own laser come before each shot. The far pair hold fire until the near pair are down or the player is on the stairs. Legs of towers, tents and gantries take rifle fire here. Four men ride lines down the west cliff. | `perches.ts` |
| Salt cave | Six lamps, each a share of the cave's light. Quist throws the breaker on four in the middle. At four out the rest of the garrison stops waiting (`dr:cave_dark`). | `caveLamps.ts` |
| Plane | Each bulkhead stays shut until the men behind it are in and the men before it are dead. Quist cannot be hurt while a guard stands in the last bay (25 s at most), then he talks. Five endings. | `setpieces.ts` |

**Quist is seen three times before the plane** (`sightings.ts`): in front of the pump station, on the lip of the second terrace, and at the
cave's far ramp. He cannot be hurt there, and runs when shot at or approached.

## Rules the sections share

- **Nobody appears in view.** A squad's mark can carry other places (`Mark.or` in `types.ts`); the host takes the first no player can see into
  as the first man comes on. Squads for the next section are ordered while the player is still under or behind something.
- **Nobody vanishes in view.** Use `dr.leave` with a list of tags, not `sweep`, when a section is left (`leaving.ts`).
- **Nobody stands on nothing** (`footing.ts`): a man whose floor is shot away falls and is hurt, 24 a metre.
- **Garrisons keep their ground** (`GROUND` in `onFoot.ts`), so a fight next door does not empty the plane or the sewer.
- **One radio.** A set piece's line goes through `runner.voice`, in the same queue as the script's.
- **A run opens with `clear`.** Anything that puts colliders or hooks in must be able to put them back (`goLive` in `setpieces.ts`). Sections after
  the wall and the pump yard use `settleMainGate` and `settleWaterTower`, which make no noise.
- The convoy's road east of the pump yard is fenced off until the convoy arrives. It led straight past four sections.

## Lamps

`CAVE_LAMPS` repeats the positions in `src/world/map/desert/cave.ts`. Move one and move the other.

## Checking it

All run through `tools/shot.mjs` with your own `--port`; the header of each has its command.

- `desert-play.mjs`: a bot plays the five sections and lists glitches. `PLAY_HP=1` for real damage, `PLAY_RUSH=1` to run past everything,
  `PLAY_QUIST=capture|shoot|talk|near|far` for the endings.
- `desert-minigun.mjs`: climbs to the rooftop gun, mounts it and shoots four men in the street.
- `desert-deaths.mjs`: dies at every checkpoint with the set pieces spent and checks what comes back.
- `desert-moments.mjs`: pictures of one set piece. `desert-marks.mjs` and `desert-hidden.mjs`: spawn marks against the map.
