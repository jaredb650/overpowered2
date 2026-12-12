# ARBITRATION (PVP), as built

The design is `docs/proposals/pvp.md`. This note is what is in the game after Wave 3 (the engine wiring).

## How a match starts

A map cannot be swapped under a running world, so every way in is a page load. The address carries everything
(`src/pvp/urls.ts`); `startGame` (`src/core/Game.ts`) reads it through `PVP` in `src/contracts/select.ts`.

| Address | What happens |
|---|---|
| `?pvp=1` | The menu opens on the server browser (screen `pvp`). |
| `?server=wss://host[&name=][&team=1\|2][&password=]` | The page asks the server which map it is on (`GET /info`) and reloads as `?map=<its map>&server=...&autostart=1`. Already on that map: straight into the match. |
| `?map=<map>&pvp_quickhost=1&mode=<mode>&max=<2..8>&bots=<n>&mutators=<csv>&name=` | A Quick Host in this browser. `bots=1` fills the empty seats; a larger number is that many bots. |

- Main menu: **Arbitration (PVP)**, under Play. JOIN and LAUNCH QUICK HOST build these addresses (`src/ui/screens/pvpScreens.ts`).
- With `autostart=1` the match starts at once. Without it the page shows "Click to deploy" (a browser gives the mouse only to a click).
- A server that moves to another map after a vote: the page follows it (`bridge.ts` `mapChanged`).
- `npm run server` starts the dedicated server (`server/index.ts`). `npx tsc --noEmit` now checks `server/` too.

## The bridge (`src/pvp/bridge.ts`)

`ctx.pvp` is the only thing the engine knows: `active` (a match is on) and `update()` (once a frame, in every game state).
Everything else is in the bridge: the local player out to `PvpSession` 30 times a second, and the session's callbacks in.

- **Loadout:** `weapons.setLoadout([rifle, shotgun, pistol, 'sword'], 2, { mods, exclusiveMods: true })`, so every mod the
  loadout names is fitted with no shop or unlock check. Magazines and reserves are the PVP rows'. The trigger runs at the
  PVP rate (`weapons.modifiers.fireRate`), so the client does not spend rounds the server would refuse.
- **Health:** the server's, written to the player every frame (150 HP, armor as the server has it). `player.interceptor`
  swallows every local hit, so nothing on this screen kills the player.
- **Death:** the body is parked, the gun put away, and the camera orbits the place for 3 s (`camera.setSeat`). Never the
  game over screen. L opens the loadout form over the match.
- **Other players' deaths:** the game's own gore on a `bailiff` body: ragdoll, a severed limb or head, or a full gib.
  At most 4 bodies a frame (a nuke kills a whole side at once); the rest are blood only.
- **Vehicles:** the game's own hull models (`buildVehicleModel`) and the Frame's body (`StandIn`), with the stand-in hull if
  a model fails to build. In a seat the view rides behind the hull. On a dedicated server the server drives; on a Quick
  Host the driver's own report is the hull's place, so the bridge drives it simply (throttle, steer to the look, climb).
- **Sounds:** `PVP_AUDIO` maps every `pvp.*` id to the game's cues and plays the first that exists. A test checks every id
  has a row with a real cue (`src/pvp/__tests__/bridgeAudio.test.ts`).
- **Keys in a match:** Tab scoreboard, L loadout, T brain chip, E board / hijack / plant / defuse / swap, 5 6 7 the three
  streaks, 3 pistol, 4 katana, 8 and 9 the two power weapons carried. 5 and 6 are the game's katana and pistol keys: the
  bridge catches them first (a capture listener), so a streak key does not also draw a weapon.
- **HUD:** `body.pvp-live` hides the single player parts (wave, score, credits, perks, call-ins, the brain chip rack, the
  weapon key strip, the run report) in `src/ui/css/pvp.css`.
- **Tests read** `window.__OP2_PVP__`: `active, connected, slot, team, mapId, modeId, phase, players, vehicles, pickups,
  scores, streaks, session, openBrowser(), openLoadout()` and more.

## No slow motion

While a match is on, `ctx.time.gate` is `PVP_TIME_GATE`, which refuses every `pushScale` and `hitStop`: Focus, the SLOWMO
perk, Time Warp, a boss's death, the Judge's fan, the death beat and hit-stop all go through those two calls. On top of
that: `Game.pvpSkips` does not run waves, enemies, allies, the shop, perks or missions; `chips.ts` refuses Focus;
`Hud.onDeath` does nothing; and the session puts the clock back every frame and counts it (`slowmoCorrections`, 0).

## What the client and the dedicated server now share

One table or function each, in `src/pvp/balance.ts`, read by the client, the dedicated server and the Quick Host:

- `pvpPelletDirs`, `pvpShellSpread`, `pvpShotRounds`: a shell's pattern from its seed. The spread is the gun's own with
  its mods and is never changed here.
- `PVP_STRAFE_RUNS`, `strafeBlastAt`, `strafeBlastsDue`: where an airstrike's bombs and a Warthog's rounds land, and when.
  Airstrike: 8 bombs, 7 m apart, 0.3 s apart, 0.8 s in the air. Warthog: a 70 m lane in 1.6 s.
- `pvpChipWaitSec`: a brain chip's wait (the Signal Jammer's starts when it stops: 27 s). `PVP_KATA_HALF_ANGLE` (0.7 rad)
  and `PVP_KATA_MIN_CHARGE` (0.9).

Wire conventions (the same from both hosts):

- A streak's `active` event: for an airstrike or Warthog, a point 10 m along the run (its direction); for the Orbital
  Lance, where the beam is now; for a drone or the gunship, where it is in the sky (drawn there, so it can be shot down).
- A power weapon just handed over is named in the taker's own snapshot record (`ServerPlayer.handed`).
  The client keeps the requested item, what the player held and the remaining rounds until that snapshot or a timeout.
  A pad update can arrive first and remove the item from the map before the inventory changes.
- A Tier 3 pad is kind `orbital`, with the pad's index.
- The server leaves players further than 90 m, and the dead, out of every other snapshot, and sends parked vehicles in
  turns. The client keeps a player 600 ms and a vehicle 8 s after its last snapshot.
- With both hands full, a power weapon is only swapped for with E held, and the server does not hand back what a player
  just put down for 1.5 s.
- Air streaks treat anything more than 24 m overhead as sky (Docket 2 has an invisible lid at 29.5 m).

The proof is `src/pvp/__tests__/clientServerInterop.test.ts`: a real server on a real socket and two real sessions.

## Not done, or different on the two hosts

- **Hit shapes differ.** The client and the Quick Host test a shot against the body as drawn (`hitboxes.ts`); the dedicated
  server uses three larger volumes (`server/sim/lagcomp.ts`). The client's guess can miss a shot the server gives. The
  session handles it (the server's hit is shown), but the two should become one table.
- **A Quick Host has no guests yet.** `PvpP2pHost.attachRoom` exists; no address or screen joins a second browser to it.
- **Local server port.** The server browser's "this machine" row asks port 8080 (the Docker image's). A bare
  `npm run server` listens on 7777: pass `--port 8080`, or type the address into Direct Connect.
- **The AC-130 on a lidded map** (Docket 2) circles above the lid and cannot see anyone.
- **Orbital Lance warning:** the dedicated server warns for 2.5 s, the Quick Host and the loadout text say 1.5 s. The
  picture follows whichever host it is on.
- **Implants:** only the Jump Jet changes anything on the player's own screen. The rest are the server's (damage, healing).
- **Shotgun tracers** in first person are the game's own random pattern; what counts is the seeded one the server judges.
- A weapon swapped out is emptied, not removed from the hands (the weapon system has no way to take one away).
