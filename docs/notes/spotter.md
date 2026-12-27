# Spotter drone

Built 2026-12-27 as part of the soldier-AI overhaul (`docs/proposals/soldier-ai-2.md`, "Drone operator"). It is the thing that finds
a player nobody has seen for a while, and unlike Command's free fix it can be shot down.

| File | What |
|---|---|
| `src/enemies/outpost/spotter.ts` | `SpotterDrones` (who flies one, when, hits, the pool, co-op state) and `Drone` (one drone's mind). All numbers are in `SPOTTER` |
| `src/enemies/outpost/spotterRig.ts` | The body, camera gimbal, lamp, lights and sound |
| `src/net/world/spotter.ts` | Co-op |
| `spotter.test.ts` beside each | Real physics and route finder in the first, the mocked lobby in the second |

`Outpost.spotter` is the one instance. `Outpost` calls `prepare`, `update`, `reset` and `onDetach` and does nothing else with it.

## Who and when

- A squad's living, fighting radio man (`OutpostSquad.radioman`): not in a `directed` squad, not an Elite, not in stealth mode, and
  not while he sees the player, was hit in the last 3 s, is under fire, reloading, throwing or helping a casualty.
- From round 3. One in the air at a time up to round 6, two from round 7. In a mission only if it sets `outpost.spotter.enabled = true`
  (then the round does not matter). `reset` leaves that flag as it is.
- When no squad has seen the player for 7 s. The radio man nearest the last known position kneels (posture `tend`) for 1.2 s, turned
  to where there is room in front of him, then fights on. The kneeling is one behaviour, `launchDrone`, put on that man only: it
  outranks his orders and gives way to panic, fire and wounds.
- It goes home, lands at his feet and folds away after 12 s of plain contact. The next waits 12 s, or 35 s if one was lost. A man flies 2.
- `active`: one is up or being launched. `canFind`: someone could still fly one, **also during the 35 s after a loss**, so that Command
  can stay quiet while they are blind.

## The search

- **Open sky** over where the player was last known: it climbs to 13.5 m over that ground (5 m over any roof in the way) and flies six
  widening looks from 9 to 31 m out, then the map's zones, nearest first. 5 m/s, 7 on long legs.
- **Under a roof:** 2.35 m over the floor, along the soldiers' own routes (`RouteFinder`), zone by zone, nearest first. The ceiling is
  felt every 0.2 m of the way, so it ducks under a lintel (down to 1.05 m); 2.1 m/s through a door; 3 s in each room, turning
  left and then right.
- One leg can use both: it comes down onto open floor to go in, and climbs out as soon as there is sky over all of its hull.
- **A shut door, a shutter or anything else solid stops it** 0.12 m short of its hull. After 0.9 s it gives that place up and looks elsewhere.
  Doors open for soldiers, not for it. Shutting a door on it works.
- New word of the player (a shot heard, a sighting) more than 8 m from where it began starts the search again from there.

## Seeing

- A 70 degree cone round where the camera points; 26 m low, 45 m high; one ray to the eyes, then one to the chest, ten times a second.
  Smoke and the Ghost perk hide the player, a cloak shortens the range (`stealthScale`), any living player in co-op can be found.
- 0.8 s in view before it is sure. The tell: the lamp swings onto the player and goes from cold white to red, the small red lights stop
  blinking, and the beep (`stake_beep`) gets faster and higher. Then `drone_alert`.
- Found: `intel.report(pos, now, true)` and `squad.adopt` once a second, for squads with a living radio man, and for one without only if
  a man of it is within 22 m of one. `squad.seenAt` is not touched: the men themselves have not seen anybody.
- It follows: a 10 m circle outside; indoors it hangs back in the room and comes after the player when they get 8 m away or out of sight.
- Out of view for 4 s: `droneLost`, and it searches from the last place.

Lines asked for (`CommsKind`): `droneUp`, `droneFound`, `droneLost`, `droneDown`, all by the radio man.

## Bringing it down

- 40 health. Every weapon reaches it by the two roads things that are not soldiers have: `WorldObjects.colliderHitHandler` (whatever
  meets a collider: rounds, blades, fists, flame) and `VehicleSystem.addExtra` (rockets, blasts, and it can be painted by a
  lock-on launcher). A bullet takes both, one after the other, and counts once. A blast needs a clear line. The garrison's own rounds do nothing.
- Hit: sparks and a lurch. Killed: it tumbles, bounces and lies there 14 s. 50 points and 50 credits.
- Its man dies, goes down, gives up or breaks: it hangs 1.5 s with its lights stuttering and drops. No reward.
- The hit box is 0.62 m across and steps aside for the player's own body, so nobody stands on it or is stopped by it in the air.

## The body

0.55 m across: four ducted rotors on swept arms, a bevelled two-deck hull with a battery behind, wire skids, whip aerials, a camera on a
yoke and ball. Three materials (paint, bare steel, carbon). The rotors are drawn as smears at speed and as blades when still. The lamp is
an additive cone, a soft pool where it lands and a glint when it points at the camera; seen from inside, the cone fades so it does not fog the
picture. Geometry is built once. Five bodies at most (2 flying, 3 wrecks), the first built with the map.

Sound: `liftdrone_rotor_loop` pitched up (1.1 to 1.95) and quiet, with Doppler. No new sound files.

## Co-op

The host flies it. `SIDE.spotter` carries every drone's row ten times a second on the unreliable lane (once a second for wrecks alone, nothing
when there are none), and guests fly smoothed copies with the same lamp, beep and fall. A guest's direct hits go as `spothit`, one a frame;
its blasts go the way every blast on a machine does, and `Claims.blasting` says whose it was. Whoever brought it down is paid on their
own screen (`spotpay`). Late joiners get the list as they arrive.

## Looking at it

- Test Range panel, "Overtime & Bosses", **Spotter drone** (on a humans map: `?contract=outpost&dev=1`), or
  `__op2.ctx.enemies.outpost.spotter.launchNow()`. It ignores the round and the timers.
- `tools/scripts/spotter-look.mjs` (`SPOT=close|trace|hits`), `tools/scripts/spotter-film.mjs` for `sheet.mjs`
  (`FILM=launch|room|high|lock|down|orphan`), `tools/scripts/coop-spotter.mjs` (in `coop-all.mjs` as `spotter`).

## Known limits

- Its sight and its flight pass small hanging things (signs, lamps, what stands on a desk: `CG.Sturdy`), so its hull can brush a sign.
- It has no tag from the Tag implant, which only marks soldiers.
- The Test Range has no garrison, so the button only says so there.
