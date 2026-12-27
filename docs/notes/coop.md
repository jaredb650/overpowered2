# Co-op

The plan is `docs/proposals/coop.md`. All five stages are built: the lobby (0), walking together (1), host-authoritative combat (2),
the Crucible fully playable (3), Endless Humans and Outpost Defense on any map, the Office included (4), and the campaign's two missions,
The Outpost and Foreclosure (5). Stage 1 and 2 sections further down are the history of how the base was laid; where they and this top
part disagree (respawn timers, free roam, the pose and snapshot formats), this top part is current.

## Playing with friends

1. Play > Multiplayer > Host a lobby. Pick a password. Send your friends the invite link (Copy link) and tell them the password.
2. Each friend opens the link **on a computer** (phones and touch-only tablets are told the game needs keyboard and mouse, and cannot
   join). The link skips the splash and opens on "Joining lobby CODE" with the password field focused: type it, Join lobby. Up to
   four of you. Everyone can set a callsign; the mode's starter gun (SMG, or the Harrow in Endless Humans) is already picked.
3. A guest sees "1. Pick your weapon (optional) → 2. Press READY → 3. The host starts the match"; a pick points a callout at READY.
   The host picks a mode (Crucible mode, Endless Humans mode, Outpost Defense mode, either of the first two on the Office, or mission
   1 or 2), which guests see, and presses Start: dimmed and refused, with "Waiting for X to ready up", until every friend is ready.
   A five-second countdown runs on every screen; Start again cancels it, and so does a friend going unready or joining. While
   someone is not ready the host also has **Force start** (press twice): it starts at once, each guest on their pick or the mode's gun.
4. Play. Tab shows the team board, Enter opens chat, E beside a downed friend revives them, the middle mouse button (or P) pings
   the spot you are looking at for everyone. Between waves L readies you up: the break ends early once everyone alive is ready.
   Esc opens a menu over the live game.
5. When everyone is down, or the run is won (the Commander dead in Endless Humans, a mission finished), the team board shows on
   every screen with its buttons: **Back to lobby** for anyone, and for the host **Back to lobby (everyone)** and **Start again**.
   Left alone it takes everyone back to the lobby after 20 s. The host's "End match (all to lobby)" in the Esc menu does the same
   at any time (it asks first); a friend's "Leave match (to lobby)" steps out while the others play on, and "Rejoin match" takes
   them back with their kit.

If a friend cannot connect at all, set up TURN once (below).

## Files

| File | What |
|---|---|
| `src/net/room.ts` | The seam: `NetRoom` (named channels of two kinds, peer join and leave, errors, backpressure) and `LobbyRooms`. Tests pass a fake |
| `src/net/lanes.ts` | `LaneRoom`: the `NetRoom` both transports share. Reliable and unreliable lanes, the fallback, the simulator and the counters hooked in, a malformed message never throws into the game |
| `src/net/trystero.ts`, `src/net/fast.ts` | The real transport: trystero (8 Nostr relays, TURN when configured) for the reliable path, and a second, unreliable data channel per peer (`fast.ts`). `openLobby` is the one way in |
| `src/net/loopback.ts`, `src/net/mode.ts` | The loopback test transport (`?net=loop`, dev pages only) and the switch that picks it |
| `src/net/netsim.ts` | The network simulator: lag, jitter, loss, resend stalls, a slow link (`?netsim=`), one peer's link squeezed (`throttle`) |
| `src/net/batch.ts`, `tree.ts`, `pressure.ts` | The reliable lane's envelope: a frame's events as one message per peer; the packed form every event travels in; the rule for a peer that is behind. See "The wire" |
| `src/net/metrics.ts`, `src/net/debug.ts` | Counters per lane and peer, round trips, named series and timers; `window.__op2.net` for scripts |
| `src/net/turn.ts` | **The TURN config slot** (`WORKER_URL`), fetching and cleaning the Worker's credentials, never hanging (4 s cap) |
| `tools/turn-worker/worker.js` | The Cloudflare Worker that mints TURN credentials. Setup below |
| `src/net/lobby.ts` | `Lobby`: players, ready, chat, ping, heartbeat, countdown, full lobby, code clash, end match and away/rejoin, every check on what peers send |
| `src/ui/screens/coop.ts`, `src/ui/css/coop.css` | Play > Multiplayer: start, host, join and lobby pages; the in-match co-op HUD styles |
| `src/net/session.ts` | Tab-local match handoff (kept for the match's life, with the roster), early room reconnect across the map page load, reloads |
| `src/net/sessionHud.ts`, `src/ui/css/coopsession.css` | The deploy gate, the waiting and reconnecting line, the host-lost board |
| `src/net/lobbyText.ts` | Every reason a room closes, in words |
| `src/net/fakeHub.ts` | The lobby tests' in-memory transport (mute, sever and mend a link) |
| `src/net/index.ts` | `CoopSession`: the game-facing session, remote bodies, poses, chat lines in the feed, leaving to the lobby, the co-op cost meter |
| `src/net/remote.ts` | A friend's body: the Bailiff with the nearest third-person prop to their gun, posture, tag |
| `src/net/pose.ts` | Binary pose codec and arrival-time interpolation buffer |
| `src/net/world.ts`, `src/net/world/*.ts`, `src/net/worldProtocol.ts`, `src/net/authority.ts` | The host's world: enemy snapshots, hit claims and their checks, kill attribution, explosions, call-ins, slow-mo, prisoners, vehicles, the garrison. One module per feature: see "Code layout" below |
| `src/net/team.ts` | The team's rules: down, revive, bleed-out, spectate, respawn at wave clear, endings (`finish`), cards, seats (a returning player's purse, kit and life), the late joiner's `sync`. See "The team's rules" |
| `src/net/teamBreak.ts`, `kit.ts`, `marks.ts` | The break's length and ready vote; a player's kit read, cleaned and put back; pings |
| `src/net/world/credit.ts` | Whose kill, whose reward (`notMine`, `award`), and the kill feed's news (`coop:kill`) |
| `src/net/mission.ts`, `src/campaign/coop.ts` | Campaign co-op: the host's mission played on every screen, every player's actions counted, regrouping, film votes, checkpoint restarts, late-joiner catch-up. See "Missions" |
| `src/net/coopHud.ts` | Teammates strip, the break's clock and vote, the kill feed, Tab board, Enter chat, the end-of-run board and its buttons |
| `src/net/*.test.ts`, `src/core/coop.test.ts`, `src/campaign/crowd.test.ts` | Unit tests over the mocked transport |
| `tools/scripts/coop-kit.mjs` | The test kit every multi-page proof shares: `startParty`, `live`, `measure` and the rest (see Testing) |
| `tools/scripts/coop-smoke.mjs`, `coop-baseline.mjs` | The rig's own proofs: any mode with 2 to 4 players reaches a fight; the baseline numbers |
| `tools/scripts/coop-stage3.mjs`, `coop-modes.mjs`, `coop-mission.mjs`, `coop-robust.mjs` | The two-page proofs (below) |
| `tools/scripts/coop-all.mjs` | Runs every co-op proof with its parameters and writes one results table: the regression suite. See "Testing" |
| `tools/scripts/coop-guest-seat.mjs` | One scripted session per mode from a guest's seat: a fight, kills and credit, slow-mo, a call-in, a shared gun, a revive, the break, a rejoin, the ending |
| `tools/scripts/coop-missions-play.mjs` | Plays either mission from the first line to the team board on 2 or 3 pages and checks every guest's screen at every section. See "Missions", "Proofs" |

Small hooks outside `src/net`, each marked with a co-op comment: `Game.ts` (which systems run where, the shared slow-mo clock, the hidden
tab's worker tick), `Player.ts` (`downed` and its crawl), `time.ts` (`gate`, `share`, `hostSteps`: see "Time: the team's slow motion"), `Hud.ts` (shops and loadout over the live world in
co-op, `mount`, quitting to the lobby), `Screens.ts`/`pause.ts` (lobby return, labels), `progression/index.ts`, `contracts/shop/index.ts`,
`contracts/defense/index.ts`, `Weapons.ts`, `runreport.ts` (a teammate's kill is not yours), `progression/score.ts` (no solo record from
a co-op run), `EnemyManager.placeReplica` (posture), `allies/fire.ts` (garrison tracers), `campaign/index.ts`, `watch.ts`, `types.ts`.

## Code layout

The co-op world was one class in `src/net/world.ts`. Since the overhaul's stage 0b it is split by feature, with no change in what it
does or sends. Older sections below that say "`world.ts`" mean the module named here.

`CoopWorld` (`src/net/world.ts`) is what the rest of the game calls, as `ctx.coop.world`. It keeps no feature state. It builds the
modules, runs them every frame and passes calls on (`claim`, `notMine`, `select`, `steer`, `enemyRay`, `blast`, `clock`, and so on:
the names the game used before).

| File | Owns | Events on the wire |
|---|---|---|
| `world/context.ts` | `WorldContext`, handed to every module: the game `ctx`, the session, `send` (the reliable `action` lane, batched: see "The wire"), the snapshot lane, the router, `listen` (game events), the stats, the claim validator, `ready`, and the shared lookups `sender`, `playerOf`, `relay`, `visible`, `life`. Also `Later` (the host's delayed work) and `unpackDamage` | |
| `world/pack.ts` | The world's events as packed trees inside a batch (`worldPacker`), the word list both ends hold (`WORDS`), and `batchOf` / `unbatch` / `eventOf` for tests | |
| `world/router.ts` | `Router`: which handler gets an arriving event, by type and by side (host or guest) | |
| `world/wire.ts` | `Vec`, `validVec`, `WireDamage`, `packDamage`, `ENEMY_IDS`, `REGIONS` | |
| `world/snapshot.ts` | The enemy snapshot's bytes, version 4: chunks (`ChunkWriter`, `ChunkReader`), the rate tiers (`tierOf`, `dueOn`), `POSTURES`, the flag bits. See "Enemy motion" | (the `world` lane, unreliable) |
| `world/motion.ts` | No game imports: `HostClock` (the host's clock from its stamps, and the jitter), `MotionBuffer` (one thing's last states, its playhead, interpolation, short extrapolation, easing), `SendClock` (the host's steady tick) | |
| `world/replicas.ts` | Host: the 20-a-second tick, tiers and chunks per guest, backpressure, the roster. Guest: the enemy copies, their buffers and playheads (`animate`), their own ragdolls, the bounded `dead` set, `whenSeen` (something for an enemy not drawn yet waits for it) | (the `world` lane, unreliable) |
| `world/moves.ts` | Enemy moves no hit explains: stagger, stumble, daze, roar, land, leap, block, a living knockdown (`down`) and `getUp`. The host listens at the animator and at gore; a guest plays each when the copy's playhead reaches it | `move` |
| `world/identity.ts` | Each soldier's names, rank, seat, voice and squad, told once per guest | `who` |
| `world/targeting.ts` | Host: every player as a target (`players()`, and `hostPlayers()` as the game's own player type for dangers that test them all), `select`, line of sight, `steer` and its routes, `targetPlayer`, sending `hurt` and `shove`, a guest's dodge grace (`dodged`), who holds Ghost. Guest: taking `hurt` (a sword block still works) and `shove`, `allowsLocalDamage`, telling the host about Ghost | `hurt`, `shove`, `ghost` |
| `world/claims.ts` | A guest's damage as claims: `claim` (a `hit`, with its shot id, the shooter's clock and the guess at the result), `status` (fire, frost, a live bolt), `vehicleHit` / `vehicleBlast`; the host's check and apply for each; whose claim is being applied (`applying`, `applyingShot`) and who last hit an enemy (`lastHit`). See "Claims" below | `hit`, `status`, `vhit` |
| `world/vehicleHits.ts` | Guest: the hit boxes of the host's trucks, humvees and tanks, moved with their drawings, and what a round on one becomes (owned and run by `Claims`) | |
| `world/hits.ts` | What the host's damage did, as every other screen shows it: the host's `hitfx`, `ack`, `sever` and `kill`; a guest drawing its own hit at once (`stamp`, `predict`), putting right what it guessed wrong (`ackIn`) and showing the hits, cuts and deaths the host decided; `whenKilled`; `selfDestruct`. See "Gore on every screen" | `hitfx`, `ack`, `kill`, `sever` |
| `world/hitWire.ts` | The round and the host's findings as ids and whole numbers: `packHit`/`unpackHit`, `packFacts`/`unpackFacts`, `packKill`/`unpackKill` | |
| `world/credit.ts` | Whose kill and whose hit (`notMine`, `crediting`, `creditAs` for work put off to a later frame); rewards sent to the guest who earned them; `coop:kill` on every screen | `award` |
| `world/remoteFire.ts` | A player's weapons on other screens: what is sent of a shot, a projectile, a swing and the gun in hand, the host's check and relay, and handing each to that friend's `Watcher` (`src/weapons/watch.ts`), which draws it. See "Weapons on other screens". Gun Kata's notice | `fire`, `round`, `loop`, `held`, `mfx`, `kata` |
| `world/enemyFire.ts` | Host: enemy rays against remote players (`enemyRay`), every enemy projectile described once as it leaves (`projectile`), flashes and sounds of things that are not an enemy's attack, the scope and shot recorder attacks.ts uses. Guest: tracers with the near-miss crack, harmless projectile copies, removing one at the host's word, asking the host to blow up one it shot | `ray`, `proj`, `projx`, `projhit`, `projret`, `projok`, `gbang`, `efx` |
| `world/attacks.ts` | Enemy attacks on every screen: the host's three events per attack, and the guest running the same `AttackDef` on its copy against a world that cannot hurt. Also a line said outside an attack and a boss's phase effects | `atk`, `atkf`, `atke`, `say`, `bossfx` |
| `world/warnings.ts` | Ground rings, falling shells, ground shocks, flashbangs, and the stars and lasers of things that are not an enemy's attack | `zone`, `strike`, `shock`, `bang`, `glint`, `laser` |
| `world/villain.ts` | The Commander's briefing, barks, warning chips, arrival and last words raised on guests as the same game events | `cmd` |
| `world/hostTime.ts` | `HostTime`: how much later than usual a host-stamped event arrived, so a late wind-up starts that far in | |
| `world/booms.ts` | `blast`: explosions sent to other screens on a two-bucket budget (24 a second of anything, 12 more for large or near ones), an enemy blast's damage on remote players, a guest's blast on the host's vehicles. `show` (`CoopWorld.boom`) is the API for a blast combat did not make. It carries no damage: a guest's blast on the host's vehicles is a `vhit` claim (claims.ts) | `boom` |
| `world/callins.ts` | Call-ins, the Frame and streak-perk effects on every screen: the order, the news, the pose, the checks and the relay; the host's note that lets the caller's call-in damage pass. See "Call-ins on every screen" | `callin`, `cin`, `cnews`, `mech`, `aadown`, `pfx` |
| `world/airlift.ts` | The capture skyhook: the host says when a drone is sent for a cuffed man, every guest flies the same pass | `airlift` |
| `world/sonar.ts` | The shared Sonar ping | `sonar` |
| `world/chatter.ts` | The soldiers' lines on every screen | `chatter`, `chatcut` |
| `world/slow.ts` | The team's slow-mo rules with no game in them: the kinds, their scales and caps, the host's list and the team's budget (`SlowBoard`), the notice's words | |
| `world/clock.ts` | The clock's gate (`ctx.time.gate`): every slow-mo request the game makes, on host and guest; the host's answer; `clock()` applies the list to this screen's clock; the host's long-frame steps | `slow`, `slowstate`, `slowno` |
| `world/slowNotice.ts` | The notice every screen shows while the world is slow (its own element in the HUD root, `ui/css/cooptime.css`) | |
| `world/capture.ts` | Prisoners for every player: a guest's tap (question, release) and 0.4 s hold (capture) carried out by the host, the reveal for the team, the bounty to the captor, the shield (off in the game). See "Prisoners for every player" | `capture`, `credit`, `prisoner` |
| `world/guns.ts` | Carries the news of dropped guns for `weapons/dropped.ts` | `gun` |
| `world/pods.ts` | Carries the news of the drop pods for `progression/pickups/pods.ts` | `pod` |
| `world/props.ts` | Barrels, tanks and props: a guest's hits, the host's breaks, chairs, the late guest's state, the machinery clock | `prop` |
| `world/vehicles.ts` | The host's ground vehicles drawn on guests, 5 Hz, stamped with the host's clock and drawn through a `MotionBuffer`; their working parts (wheels, tracks, springs, guns, fires, engine) and their wrecks. See "Enemy vehicles on a guest are working machines" | `vehicles`, `wreck` |
| `world/villainProps.ts` | The villain's devices, shutters and smoke on every screen; a guest's round on a device; a snare on a guest. See "The villain's props on every screen" | `dev`, `devshot`, `snared`, `shutter`, `smoke` |
| `world/fort.ts` | Outpost Defense's fort for the whole team: walls, gates and shacks by index, the fort's facts, a guest's blasts, boarding up and Barracks purchases, mortar rounds, the Defense radio. See "Outpost Defense: one fort" | `fort`, `fortstate`, `wallblast`, `wallhit`, `repair`, `repaired`, `fortbuy`, `fortsold`, `shell`, `fortsay`, `fortradio`, `gunseat` |
| `world/allies.ts` | The host's garrison drawn on guests, 5 Hz, the same way, and its tracers (30 a second); a guest's E key on them, asked of the host | `allies`, `ashot`, `aorder`, `arefund` |
| `world/crowd.ts` | Every player for the host's soldiers and their Commander (`Outpost.crowd`); a guest's notes of itself; the jammer's word to guests. See "The enemy side and every player" | `note`, `jam` |
| `team.ts` | The team's rules ("The team's rules" below); registers its own events with the router (`plug`) | `life`, `card`, `team`, `revive`, `up`, `wave`, `over`, `restore`, `kit`, `ready`, `vote`, `sync`, `mark` |
| `mission.ts` | The campaign's mirror (see "Missions"); registers its own events with the router (`plug`). `mission` goes both ways: an operation to play from the host, a report (`did`, `took`, `skip`, `rounds`) from a guest | `mission`, `gather` |
| `worldProtocol.ts` | For code outside `world/`: re-exports `wire.ts` and `snapshot.ts`, and defines `WorldEvent` as the union of every module's event types | |

Rules that keep it working:

- **A module keeps its own state.** It reaches another module only through that module's public methods, and gets it as a constructor
  argument in `world.ts` (for example `Claims` is given `Replicas`, `Targeting` and `Vehicles`). Nothing reaches into another module's
  private fields.
- **Order.** Modules add their game listeners (`w.listen`) as they are built. Listeners on one game event run in the order added, and
  the world is built before any system's `init`, so `Hits` hears `enemy:killed` before every system (who killed it is known first).
  Each frame `CoopWorld.update` runs the team, the mission, then its `modules` list in order: capture, vehicles, allies, targeting,
  hits, the delayed work, and last the snapshot. After a snapshot goes out the `snapshotSent` hooks run (per-enemy state of dead
  enemies is forgotten).
- **Nothing arrives before `begin()`.** Events are dropped until `ready`; the latest snapshot is kept and taken at `begin()`.
- **A handler that throws drops that one event** with a console warning (`WorldContext.receive`); junk from a peer never stops the game.

**To add an event:**

1. Declare its shape in your module's file, as an exported type with a `t` name no other event uses, and class it in the
   module's `…_WIRE` table at the foot of the file: `fact` (never left out), `cosmetic` (a picture or sound of one moment) or
   `latest` (a whole state sent again and again). The last two are not sent to a peer that is behind ("The wire",
   Backpressure). When unsure, `fact`. A type with no class does not compile (`worldProtocol.ts` `gather`).
2. Add that type to the `WorldEvent` union in `src/net/worldProtocol.ts` (one line). Nothing is needed for its bytes: every
   event is packed the same way (`world/pack.ts`); a key or word it uses often can be added to `WORDS` there.
3. In your module's constructor register who hears it: `w.router.host('name', handler)` for what a guest sends the host,
   `w.router.guest('name', handler)` for what the host sends guests, `w.router.both(...)` for either. A handler gets
   `(event, from, now)`: the sender's lobby id and `performance.now()`. Check every field: it came from another browser. A second
   handler for the same event and side throws when the world is built.
4. Send it with `w.send(event)` (a guest's goes to the host, the host's to every guest) or `w.send(event, id)` (the host, to one
   guest). The host passes a guest's event on to the others with `w.relay(event, from)`. It leaves at the end of the frame's
   script with everything else sent in that frame, in order, as one message per peer.

**To add a module:** a class in `src/net/world/` that takes `WorldContext` (and the modules it needs), built in `CoopWorld`'s
constructor. If it needs a frame tick or cleanup, give it `update(now)` / `dispose()` and add it to the `modules` list. If the game
must call it, add a method on `CoopWorld` that passes the call on.

## Enemy motion (overhaul lane "enemy-motion", 2026-11-18)

What a guest sees of the host's enemies. It replaces the stage 2 lane described in "Stage 2 (history)" further down: that one sent
the whole crowd in one reliable message about nine times a second and slid each enemy from wherever it was drawn to the newest
position, so enemies stepped, stopped between messages and froze together whenever a packet was resent.

### What the host sends

- **A steady tick, 20 a second** (`SendClock`, `TICK_MS` 50). The next tick is counted from the last tick's own time, never from the
  frame that noticed it, so a 60 fps host ticks 20 times a second (the old lane managed 9.2 of its 10). After a stall it catches up
  by one tick and drops the rest. A host slower than 20 fps ticks every frame and says so in the header (`tickMs`).
- **Rate tiers, per guest** (`tierOf`). An enemy is *near* for a guest if it is within 25 m of them, or inside the cone 60 degrees
  either side of where they look out to 70 m, or a boss, or one of the last 4 alive. Near enemies go every tick (20 Hz). The rest
  are *far* and go every fourth tick (5 Hz), taking turns by uid so every tick carries about the same load. A new enemy goes to
  everyone on its first two ticks. If a guest's snapshot bytes pass 64,000 a second the far tier thins to 2 Hz (it cannot happen
  at the 48-enemy cap; it is the research doc's ceiling).
- **Leaving the near tier takes a second** (`NEAR_HOLD_TICKS` 20, `FALL_BACK_TICKS` 12; verify pass, 2026-11-19). An enemy that
  stops being near is still sent every tick for 20 more ticks. For the first 8 its records still say "near"; for the last 12 they
  say "far" while the states keep coming every tick, so the guest's playhead falls back to the far tier's delay (about half a
  second of running slow) *before* the states thin out. Before this the guest learned of the change only when the states
  thinned: its playhead, 70 ms behind, ran past the newest state and the enemy slowed to a stop until the next one came, at
  every change; and an enemy at the edge of the ring or the cone flipped between the tiers (measured: a change every 5.6 s
  per enemy, one in ten undone within 200 ms). Becoming near is immediate, as before. Costs about 1 KB/s at the 48-enemy cap.
  Off while a guest is over the byte ceiling.
- **Chunks, each one packet.** A tick's enemies for one guest are cut into chunks of at most `UNRELIABLE_SAFE_BYTES` (1,100).
  Every chunk stands alone: a 16-byte header (format `0xc204`, kind, count, **the host's clock in ms**, tick, wave, phase, seconds
  to the next wave, enemies alive, the host's real tick length) and then records. A lost chunk costs the enemies in it one update.
  **One bad number costs one record, not the chunk** (fix-hits): the writer sends no number a reader would refuse (`sane`:
  a place that is not a number goes as 0 and is held to 100 km, health and armour to 0 and up), and a reader that still meets
  a record with a place, health or kind no enemy can have passes over that record alone (`ChunkReader.skipped`). A chunk of the
  wrong shape (cut short, a uid twice) is still refused whole. It used to be refused whole for one `NaN` health, which stalled
  every enemy sharing the chunk, up to 40, on every guest (`hardening.property.test.ts`).
  Nothing waits for it.
- **Two record sizes.** Every record has the 27 **motion** bytes: uid, bits (full, tier, legs it can stand on, getting up, aiming),
  the flag byte (airborne, downed, frozen, burning, shield, ward, boss entry, can be cuffed), the coarse animation and the slot of
  the player it is after, position (3 x f32), yaw (i16), velocity (3 x i16 cm/s). A **full** record adds 17: archetype, plates,
  posture, severed regions, health, max health, armour. An enemy sends full records when it is new, for 8 ticks after anything in
  them changes, and once a second regardless; a guest can only make an enemy from a full record. The byte layout is the comment
  at the top of `snapshot.ts`.
- **A roster twice a second:** the uid of everyone alive (also sent 4 times a second while nobody is alive, so the wave clock
  still arrives).
- **Backpressure.** The lane is `{ unreliable: true, latest: true }`, and the host asks `lobby.behind(id)` before building a
  guest's tick: a guest whose connection is behind gets nothing this tick instead of stale data queued behind more stale data.
- **Moves and identities** go on the reliable lane (below).

Sizes: 48 new enemies are 2 chunks, 2,144 bytes, once. After that, with nothing changing, a tick of 48 near enemies is 2 chunks
of 27-byte records. Budgets from the unit test (`replicas.test.ts`): 20 near and 28 far, the split the research doc budgets at
25 KB/s, costs under 17 KB/s; all 48 next to the guest, the worst case, under 30 KB/s. Measured figures are in the table below.

### What a guest does with it

- **The host's clock** (`HostClock`). A chunk stamped `host` arriving at local `now` says the clocks differ by at least `host - now`.
  The largest such figure over the last few seconds (the fastest packet) is the offset; how late every other packet runs against
  it gives the **jitter** (mean plus twice the mean deviation). Two 2.5 s windows, so a route that got slower is followed.
- **A buffer and a playhead per enemy** (`MotionBuffer`): its last 8 states, sorted by host time whatever order they came in, a
  repeat dropped. The enemy is drawn at its playhead, between the two states either side: position, yaw (the short way round) and
  velocity (which drives its gait, as the host's does). The playhead aims at `host now - delay`, where
  `delay = that enemy's send interval + jitter + 20 ms`, kept between 50 and 450 ms: about **70 ms behind on a clean link for a
  near enemy at 20 Hz, 120 to 150 at 10 Hz, 220 for a far one at 5 Hz**, and more by exactly the measured jitter on a bad link.
  It closes on that by running up to 25% fast or slow, so a change of tier or of jitter never shows as a jump.
- **When the buffer runs dry** (a lost packet, a stalled host) the enemy goes on along its last velocity for 100 ms at full speed,
  then slows to a stop over about 150 ms more: it never freezes mid-step and never runs off. When the next state lands, the gap
  between where it was drawn and where the states now put it is carried as an offset and eased away (90 ms, and never faster
  than 4 m/s): no snap. The same easing takes in a state that arrives late and fills a hole.
- **A real teleport** (the host re-entering a stranded enemy through a spawn point: over 6 m in a step no speed explains) is drawn
  as a cut at its own moment, not a slide across the map. A tab that slept is put on the present, not played through.
- **The body's state takes effect when the playhead reaches it:** airborne, posture, frozen, burning. Health, armour and
  plates apply the moment a newer state arrives. A limb the state has off and the copy still has waits 800 ms for its `sever`
  event (the real cut: the round, the way the limb flew), which a lost packet can hold up on the reliable lane; only if the
  event never comes does the limb simply drop.
- **Frozen and burning are the copy's own state** (`EnemyManager.placeReplica`, `replicaStatus`): `enemy.frozen` and
  `enemy.burning` are held above zero while the host's flag is on, so a kill on a frozen copy is a shatter on the guest too, and a
  burning copy carries the same flames, sizzle and charring skin as the host's (`burnLook`, shared with single player's
  `updateBurn`), hurting nothing. What the guest's own weapon just put on a copy (`afflict`, ahead of the host's answer) runs out
  by itself unless the host confirms it.
- **It aims at who it is after.** The record says which player's slot the enemy has picked and whether it is aiming; the copy's
  aim offsets point at that player (this one, or a friend's body). Before, a copy never aimed at all.
- **Spawning and leaving.** A copy is made from the first full record seen. A copy the roster no longer names waits 500 ms for its
  `kill`, then is withdrawn; a late state older than that roster cannot bring it back. A killed uid is remembered in `dead`, now
  bounded at 1,024 (`RecentSet`): only the newest kills can still have a chunk in the air.
- **Something for an enemy not drawn yet** (`Replicas.whenSeen(uid, run)`): events are reliable and states are not, so a `hitfx`,
  `sever`, `move` or `who` can arrive before the enemy's first state. It is kept up to 1.5 s and runs when the copy appears, instead
  of being dropped. `hits.ts` uses it for `hitfx` and `sever`; any module may.
- Chunks that arrive while the map loads are kept (64) and taken at `begin()`, each at its own arrival time.

### Moves (`world/moves.ts`, event `move`)

Positions cannot say that a boss roared or that a man was knocked off his feet. Those are facts, so they go once on the reliable
lane: `{ t: 'move', uid, at, m, a }`, `at` the host's clock, `a` the move's numbers.

| Move | From | On the guest |
|---|---|---|
| `stagger`, `stumble`, `daze` | A shove, an electric floor, a blast that left it standing, a wound | The same clip, or `stumble` with the host's direction, strength and bone |
| `roar`, `land`, `leap`, `block` | A boss arriving and changing phase, a leaper, a drop-in, a guard | `anim.play` at the host's speed |
| `down` | Any living knockdown (`gore.knockdown`): a slide, a blast, a wound, a fall after a stagger | The copy is knocked down by the guest's own gore with the host's push: velocity, impact, topple, lie and rise times, the wound. A real ragdoll, landing where the guest's physics puts it (owner decision 2). A body a blast threw is thrown the way the host's went, read from its next states |
| `getUp` | Gore handing the host's body back, or a medic's hand | A copy in its own ragdoll is told to rise (`gore.rouse`); one that never fell plays the get-up clip |
| `rise` | A downed body beginning to get itself up (the host polls `gore.rising` for the bodies gore has), or one handed back without lying (it caught its balance) | A copy in its own ragdoll starts up now (`gore.rouse`). Without it a copy waited for `getUp`, which the host's body only reaches after pushing itself up, and stood up about a second behind it |

- **The host changes no enemy code for this.** While a match is hosted the module wraps each enemy's `play`, `stumble`, `daze` and
  `getUp`, and gore's `knockdown`, and puts them back when the match ends. The attack clips (`attackMelee`, `attackHeavy`, `shoot`,
  `throw`) are deliberately not sent: `world/attacks.ts` runs the attack itself on the copy. Nothing is started from the
  snapshot's coarse animation bits any more (they are still carried).
- **A move plays when the copy's playhead reaches its stamp** (so it starts where the motion shows it starting), at the latest
  700 ms after it came.
- **The contract with the gore lane:** a guest's gore starts staggers and knockdowns itself from the hits it sees. A move never
  restarts a clip of the same kind (`stagger`/`stumble`, or `down`) that began on that copy in the last 400 ms (`SAME_KIND_MS`),
  whoever began it: the module listens at the copy's animator and at gore on the guest too.
- **A copy in its own ragdoll** is gore's until gore hands it back: `Replicas.ragdoll` neither places nor animates it. It lies
  2.5 s longer than the host said, so only the host's `getUp` gets it up; if that word is missed it is roused 600 ms after the
  host's enemy is seen standing. When it gets up it is where its own physics left it, and the buffer eases it to the host's place
  (measured: 0 cm apart 2.5 s after getting up), walking it there at no more than 4 m/s from the very frame it is handed back
  (`MotionBuffer.drawnAt(..., sample)`). Until the verify pass that one frame was drawn at the host's place and the next back
  where the body lay: a pop of up to a metre or two, there and back, on every get-up (seen in the recordings as two "jumps" of
  0.9 to 1.3 m a frame apart). If gore has no room for another body it lies in the `downed` posture as before.
- At most 90 moves a second from the host, and the same move for the same enemy not twice in 120 ms.

### Who each soldier is (`world/identity.ts`, event `who`)

A copy is made by the same outpost code as the host's man, which deals names and ranks at random. The host now tells each guest
once per man (batches of 16, five times a second, so a late joiner hears about everyone): surname, designation, nickname, rank,
seat, voice, whether he is known by name, leads his squad and talks big, and the squad's name. The copy takes them, so
`Sgt Alpha-1` is `Sgt Alpha-1` on every screen.

### Vehicles and the garrison

Both go 5 times a second as JSON with the host's clock (`at`). **Since 2026-11-19 (lane "fix-session") they ride the
unreliable `world` lane, not the reliable one**, where under loss they queued behind the stall, arrived in a burst and held real
events behind them (review minor 7). They are "side packets" beside the enemies' snapshot chunks (`context.ts` `sendSide`: two
bytes `05 c2`, a kind byte, then the JSON; a snapshot chunk has its own magic), cut into parts of at most `PART_BYTES` = 900
so each fits a packet under the safe unreliable size (`world/sideList.ts`: `{ at, i, n, list }`). A guest draws a list when it
has every part of one stamp and drops a part older than the stamp it is on, so a lost packet costs only that list (the next is
200 ms later) and none is ever resent. The lane's own rule (`latest`) skips a guest that is behind. Only the sending and the
gathering changed: the drawing and its buffer below are as they were. On a guest each has a
`MotionBuffer` (`place`: velocity worked out from its last two places), so they are drawn between two states about 220 ms back
and carried on when one is late. A vehicle's attitude rides in the buffer's four spare numbers and is slerped between the same
two states; its turret is the buffer's yaw. The old per-frame `slerp(0.25)` turned faster at higher frame rates; this does not
(`puppets.test.ts`: the same at 30 and 120 fps). An ally's gait comes from that velocity, not from the frame's step.

### Proofs

- Unit: `world/motion.test.ts` (the clock, the buffer, loss, outage, easing, tier change, the send clock), `worldProtocol.test.ts`
  (the bytes, chunk sizes, malformed input, the tiers), `world/replicas.test.ts` (the host's tick, budgets, backpressure, a guest
  under loss and reordering, the roster, `dead`, `whenSeen`), `world/moves.test.ts` (moves and identity), `world/puppets.test.ts`.
- `tools/scripts/coop-motion-measure.mjs`: two pages, **drawn** (`look: true`: this proof is about what is seen, and the old
  build cannot be told not to draw), and a crowd that never stops moving. The host runs in circles; the guest keeps 14 m from
  the host, in the crowd, and pans its view across the crowd and away (110 degrees either side, every 7 s), so enemies are 6 to
  40 m off, cross the screen, leave it and come back (`MOTION_GUEST=circles` is the first version: the guest runs its own
  circle and ends up 40 to 70 m from the crowd, the far tier's case). Every frame the guest records where it drew each enemy
  and the host where each really was, whether it is far by the host's rule and whether it is knocked down. The two
  recordings are kept (`.raw.json.gz`) and measured by `analyse()`, the yardstick described under "Measured".
  `MOTION_STRICT=1` makes one run fail outside its limits, or if a page was starved.
- `tools/scripts/coop-motion-matrix.mjs`: the whole table from one command, unattended:
  `node tools/scripts/coop-motion-matrix.mjs --baseline d9ecffb --ports <old>,<new> --out <dir>`. It starts a Vite for this
  checkout if none answers on its port, makes a worktree of the baseline commit (`--baseline-dir`, default the temp folder)
  with its own Vite, runs the 12 cases on both, one run at a time through `tools/shot.mjs` (it waits for a browser slot like
  any proof, and before each run for the machine's load to be 12 or less, `--max-load`), and takes down what it started. **A
  case only counts if its pages really ran:** under 40 frames a second (the host: under 80% of its cap) the page was starved
  by the machine and its numbers are the machine's, so the run is thrown away and tried again (`--tries`, default 3); a case
  with no clean run is written as "not measured", never as numbers. It writes `motion-results.json` and `motion-table.md`
  (the tables below) in `--out` and exits 3 if any case was not measured. `--only 48e`, `--budget <minutes>`, `--seconds`,
  `--keep` as its header says; `--reanalyse --out <dir>` measures an earlier run's recordings again with no browser (after a
  change to the yardstick), `--table <motion-results.json>` prints its tables again. Any commit can be the baseline: the tier
  hold was judged with `--baseline <the commit before it>`.
- `tools/scripts/coop-motion-vehicles.mjs`: Outpost Defense, two pages, drawn. The garrison is told to follow the host, who runs
  about; then a scout car is driven round a block of the north field and a tank along it. Each copy on the guest is recorded
  against the host's and measured with the same yardstick (no copy may dart; none may stand still while the host's moves;
  on the host's path within 15 cm 95% of the time, 35 cm on the bad network), and once the host's have come to rest each
  copy must be where the host's is (8 cm, 2 degrees of hull, the turret within 12). `COOP_SIM=lag:120,jitter:40,loss:0.05`.
- `tools/scripts/coop-motion-moves.mjs`: on the guest, a knocked-down enemy is a ragdoll of the guest's own and gets up with the
  host's, ending where the host's stands; a roar and a hitless stagger play; attack clips are not sent; frozen and burning are
  the copy's state and end with the host's; a withdrawn enemy leaves, a killed one stays dead; the lane is unreliable.
  `MOVES_MODE=outpost`: every soldier has the host's name, rank, squad and voice.

### Measured (verify pass, 2026-11-19)

`node tools/scripts/coop-motion-matrix.mjs --baseline d9ecffb`, 12 cases on the old lane (`d9ecffb`) and on the new, 30 s
recorded each, loopback transport, the Crucible, both pages drawn at 1280x720. The new lane is this branch as it stood with
the two fixes below in it; nothing in the enemy lane's code has changed at the tip since (`replicas.ts` gained one line at
spawn, `motion.ts` and `snapshot.ts` none), and one case run again on the landed tip, after the wire pass (48 enemies, the
worst network: on screen 287 ms old, 1.7 cm off the path at the 95th percentile, 0.01% of frames stood still, no jumps),
agrees with its row. **All 24 runs counted on the first try**: the
guest page ran at 59.9 to 60 frames a second in every one, the host at 56.5 to 58.7 (19.6 to 22.9 with its cap), and the
machine's 1-minute load before a run was 4.6 to 11.7 on 32 cores (other agents' proofs were running; the runner waits while
it is over 12). The crowd is husks, troopers and stalkers; the host runs in circles and the guest stays 14 m from the host,
in the crowd, panning its view across it and away, so enemies are 6 to 40 m off and cross the screen all the time.

**One yardstick for both lanes.** The first table here measured the new lane against its own playhead and the old one at
one best-fit delay, which are not the same thing. Now nothing a lane says of itself is used: only the two recordings (where
the guest drew each enemy each frame, where the host really had it each frame, both on one clock). For each drawn frame
the point of the host twin's path nearest the drawn body is found (searched around the delay that fits that enemy's last
2 s best). That gives, the same way for any netcode:

- **How old the picture is**: when the twin was at that point. This is the real delay behind the host, network included.
- **Off the host's path**: how far the drawn body is from that point. It is somewhere the real one never was.
- **Stood still**: frames the copy moved under 0.03 m/s while its twin, at that moment, moved over 0.5 m/s; counted as a share
  of the frames the twin was moving, as stalls a minute per enemy, and by the longest.
- **Jumps**: frames the copy moved over 10 cm further than its twin's fastest speed within 150 ms explains.
- **Speed error**: the difference between the copy's frame-to-frame velocity and its twin's.
- **Off the host's true place at that instant**: the plain distance to where the host has it right then, age and all.

Enemies are told apart by what a player can see: **on the guest's screen** (inside their real field of view, any distance),
**just come onto it** (under a second), off it; and **near** or **far** by the host's own rule at that moment. A knocked-down
enemy is a ragdoll on each screen's own physics, by the owner's decision, so the frames an enemy is down on either screen
and the 3 s after are kept out of every figure and looked at apart. Half a second either side of the host itself moving an
enemy over a metre in one frame (a re-entry through a spawn point, a body set on a ledge) is left out too.

**On the guest's screen** (what a player looks at; about a third of the crowd at any moment):

| Enemies | Host, fps | Network | Lane | Picture is this old, ms (p50 / p95) | Off the host's path, cm (p50 / p95 / p99) | Stood still, % of moving frames | Stalls a minute per enemy (longest, ms) | Jumps a minute per enemy | Speed error p95, m/s |
|---:|---:|---|---|---|---|---:|---|---:|---:|
| 48 | 60 | clean | old | 112 / 123 | 0.3 / 3.7 / 9.9 | 0.01 | 0.12 (33) | 0 | 3.1 |
| 48 | 60 | clean | **new** | 78 / 137 | 0.1 / 0.8 / 3.3 | 0 | 0.12 (15) | 0.12 | 1.0 |
| 48 | 60 | bad (80 ms, 3% lost) | old | 214 / 415 | 0.3 / 5.3 / 23.1 | 14.24 | 99.05 (300) | 134.18 | 8.9 |
| 48 | 60 | bad (80 ms, 3% lost) | **new** | 185 / 276 | 0.1 / 0.9 / 3.6 | 0.01 | 0.11 (33) | 0 | 1.0 |
| 48 | 60 | worst (150 ms, 8% lost) | old | 317 / 598 | 0.2 / 10.7 / 46.3 | 32.98 | 127.64 (600) | 296.58 | 10.9 |
| 48 | 60 | worst (150 ms, 8% lost) | **new** | 288 / 410 | 0.1 / 1.3 / 7.1 | 0.02 | 0.63 (17) | 0 | 1.1 |
| 48 | 20 | clean | old | 115 / 148 | 0.3 / 3.9 / 11.3 | 13.48 | 241.64 (66) | 9.12 | 5.6 |
| 48 | 20 | clean | **new** | 78 / 138 | 0.1 / 0.7 / 3.0 | 0.07 | 2.68 (18) | 0.81 | 2.4 |
| 48 | 20 | bad (80 ms, 3% lost) | old | 228 / 449 | 0.2 / 6.5 / 21.4 | 27.46 | 206.6 (350) | 192.95 | 10.4 |
| 48 | 20 | bad (80 ms, 3% lost) | **new** | 185 / 255 | 0.1 / 0.8 / 3.4 | 0.08 | 1.73 (35) | 0.32 | 2.4 |
| 48 | 20 | worst (150 ms, 8% lost) | old | 315 / 581 | 0.2 / 7.2 / 27.4 | 28.73 | 219.81 (584) | 232.06 | 10.4 |
| 48 | 20 | worst (150 ms, 8% lost) | **new** | 284 / 409 | 0.1 / 1.4 / 17.1 | 0.11 | 1.85 (68) | 2.06 | 2.5 |
| 20 | 60 | clean | old | 109 / 120 | 0.3 / 3.3 / 9.1 | 0 | 0 (0) | 0 | 3.1 |
| 20 | 60 | clean | **new** | 80 / 132 | 0.1 / 0.8 / 2.6 | 0.01 | 0.27 (17) | 0 | 1.0 |
| 20 | 60 | bad (80 ms, 3% lost) | old | 216 / 449 | 0.2 / 5.9 / 39.3 | 20.8 | 110.31 (317) | 211.3 | 10.4 |
| 20 | 60 | bad (80 ms, 3% lost) | **new** | 185 / 279 | 0.1 / 1.3 / 8.9 | 0.03 | 0.74 (33) | 0 | 1.0 |
| 20 | 60 | worst (150 ms, 8% lost) | old | 322 / 615 | 0.2 / 8.1 / 38.5 | 35.17 | 149.13 (633) | 316.02 | 11.1 |
| 20 | 60 | worst (150 ms, 8% lost) | **new** | 285 / 391 | 0.1 / 1.2 / 12.3 | 0 | 0 (0) | 0 | 1.0 |
| 20 | 20 | clean | old | 114 / 148 | 0.2 / 3.7 / 10.8 | 13.52 | 239.38 (51) | 19.39 | 5.9 |
| 20 | 20 | clean | **new** | 79 / 173 | 0.1 / 1.0 / 5.6 | 0.08 | 2.86 (18) | 1.82 | 3.5 |
| 20 | 20 | bad (80 ms, 3% lost) | old | 227 / 414 | 0.2 / 5.9 / 18.7 | 22.43 | 255.67 (617) | 110.99 | 10.0 |
| 20 | 20 | bad (80 ms, 3% lost) | **new** | 186 / 288 | 0.1 / 1.3 / 7.3 | 0.03 | 0.52 (34) | 0.26 | 2.7 |
| 20 | 20 | worst (150 ms, 8% lost) | old | 332 / 612 | 0.2 / 6.9 / 32.5 | 36.65 | 170.88 (550) | 329.12 | 11.2 |
| 20 | 20 | worst (150 ms, 8% lost) | **new** | 286 / 419 | 0.1 / 1.4 / 7.5 | 0.13 | 2.65 (34) | 0.53 | 2.8 |

**The whole crowd, and how each run went:**

| Enemies | Host, fps | Network | Lane | Pages ran at, fps (host / guest) | Guest's frames, ms (p95 / longest) | Load before the run | Picture is this old, ms (p50 / p95) | Off the host's true place at that instant, cm (p50 / p95) | Off its path, cm (p50 / p95 / p99) | Stood still, % | Jumps a minute per enemy | Snapshot B/s | All lanes B/s |
|---:|---:|---|---|---|---|---:|---|---|---|---:|---:|---:|---:|
| 48 | 60 | clean | old | 56.9 / 60 | 18 / 19 | 10.9 | 111 / 123 | 40.9 / 124.6 | 0.3 / 3.9 / 12.5 | 0.27 | 0.04 | 19904 | 22668 |
| 48 | 60 | clean | **new** | 57 / 60 | 18 / 20 | 9.8 | 78 / 213 | 29.1 / 89.3 | 0.1 / 1.0 / 14.8 | 0 | 0.09 | 26615 | 31323 |
| 48 | 60 | bad (80 ms, 3% lost) | old | 56.8 / 60 | 18 / 19 | 6.8 | 215 / 448 | 80.3 / 281.0 | 0.3 / 8.4 / 44.5 | 20.85 | 185.6 | 19837 | 22604 |
| 48 | 60 | bad (80 ms, 3% lost) | **new** | 56.9 / 60 | 18 / 30 | 6.8 | 186 / 316 | 68.7 / 201.9 | 0.1 / 1.3 / 17.1 | 0.01 | 0 | 26675 | 31465 |
| 48 | 60 | worst (150 ms, 8% lost) | old | 56.9 / 60 | 18 / 19 | 7.6 | 319 / 588 | 122.4 / 398.7 | 0.2 / 10.7 / 64.5 | 33.25 | 278.25 | 19687 | 22483 |
| 48 | 60 | worst (150 ms, 8% lost) | **new** | 56.5 / 59.9 | 18 / 35 | 7.9 | 286 / 405 | 107.0 / 310.2 | 0.1 / 1.7 / 34.1 | 0.02 | 0.04 | 26909 | 31863 |
| 48 | 20 | clean | old | 19.6 / 60 | 18 / 20 | 8.8 | 116 / 149 | 43.1 / 138.5 | 0.2 / 4.8 / 21.2 | 14.66 | 9.17 | 16868 | 19587 |
| 48 | 20 | clean | **new** | 22.5 / 60 | 18 / 21 | 5.8 | 77 / 205 | 29.8 / 91.5 | 0.1 / 1.0 / 18.0 | 0.08 | 1.13 | 26763 | 31457 |
| 48 | 20 | bad (80 ms, 3% lost) | old | 19.7 / 60 | 18 / 21 | 4.6 | 227 / 449 | 83.3 / 265.7 | 0.2 / 7.2 / 36.5 | 27.3 | 177.14 | 17013 | 19736 |
| 48 | 20 | bad (80 ms, 3% lost) | **new** | 22.2 / 60 | 18 / 27 | 6.1 | 186 / 316 | 68.6 / 204.7 | 0.1 / 1.1 / 23.6 | 0.09 | 0.31 | 26697 | 31422 |
| 48 | 20 | worst (150 ms, 8% lost) | old | 19.7 / 60 | 18 / 19 | 7.1 | 330 / 630 | 123.0 / 423.8 | 0.2 / 10.0 / 166.4 | 37.39 | 288.29 | 16722 | 19401 |
| 48 | 20 | worst (150 ms, 8% lost) | **new** | 22.5 / 60 | 18 / 22 | 6 | 285 / 428 | 103.7 / 313.9 | 0.1 / 1.9 / 41.1 | 0.09 | 1.11 | 26527 | 31140 |
| 20 | 60 | clean | old | 58.7 / 60 | 18 / 19 | 6.9 | 109 / 120 | 41.3 / 122.9 | 0.3 / 3.7 / 19.5 | 0 | 0.52 | 8390 | 11084 |
| 20 | 60 | clean | **new** | 58.3 / 60 | 18 / 25 | 5.1 | 80 / 198 | 30.1 / 90.6 | 0.1 / 1.0 / 13.8 | 0.01 | 0.31 | 11296 | 15399 |
| 20 | 60 | bad (80 ms, 3% lost) | old | 58.4 / 60 | 18 / 32 | 11.7 | 215 / 449 | 85.2 / 287.5 | 0.2 / 6.7 / 44.2 | 20.34 | 194.01 | 8266 | 11002 |
| 20 | 60 | bad (80 ms, 3% lost) | **new** | 58.4 / 60 | 18 / 20 | 11.2 | 185 / 308 | 72.6 / 200.1 | 0.1 / 1.4 / 31.6 | 0.03 | 0.31 | 11266 | 15528 |
| 20 | 60 | worst (150 ms, 8% lost) | old | 58.6 / 60 | 18 / 24 | 7.5 | 331 / 602 | 126.6 / 455.6 | 0.2 / 11.7 / 96.3 | 37.88 | 312.91 | 8266 | 10944 |
| 20 | 60 | worst (150 ms, 8% lost) | **new** | 58.6 / 60 | 18 / 21 | 8.2 | 284 / 417 | 108.5 / 306.5 | 0.1 / 1.5 / 41.5 | 0 | 0 | 11177 | 15370 |
| 20 | 20 | clean | old | 19.8 / 60 | 17 / 21 | 9.6 | 115 / 148 | 44.3 / 144.2 | 0.2 / 4.1 / 23.3 | 14.3 | 13.45 | 7143 | 9730 |
| 20 | 20 | clean | **new** | 22.9 / 60 | 18 / 30 | 10 | 78 / 207 | 30.6 / 97.6 | 0.1 / 1.0 / 15.3 | 0.08 | 1.02 | 11209 | 15176 |
| 20 | 20 | bad (80 ms, 3% lost) | old | 19.8 / 60 | 18 / 27 | 7.3 | 230 / 483 | 87.5 / 300.5 | 0.2 / 6.9 / 37.4 | 27.37 | 174.53 | 7141 | 9745 |
| 20 | 20 | bad (80 ms, 3% lost) | **new** | 22.8 / 60 | 18 / 24 | 11.2 | 186 / 322 | 71.5 / 203.6 | 0.1 / 1.4 / 23.3 | 0.06 | 0.1 | 11115 | 15031 |
| 20 | 20 | worst (150 ms, 8% lost) | old | 19.8 / 60 | 17 / 19 | 10.7 | 332 / 594 | 127.3 / 458.8 | 0.2 / 8.1 / 42.6 | 38.07 | 319.25 | 7173 | 9728 |
| 20 | 20 | worst (150 ms, 8% lost) | **new** | 22.7 / 60 | 18 / 32 | 8.3 | 286 / 427 | 110.6 / 321.4 | 0.1 / 1.5 / 23.9 | 0.1 | 0.42 | 11030 | 15059 |

**The new lane's near and far enemies apart** (the old lane sends all alike):

| Enemies | Host, fps | Network | Near: share | age, ms (p50 / p95) | off its path, cm (p50 / p95 / p99) | stood still, % | Far: share | age, ms (p50 / p95) | off its path, cm (p50 / p95 / p99) | stood still, % | jumps a minute per enemy |
|---:|---:|---|---:|---|---|---:|---:|---|---|---:|---:|
| 48 | 60 | clean | 85% | 77 / 91 | 0.1 / 0.8 / 13.1 | 0 | 13% | 195 / 227 | 0.2 / 2.5 / 24.3 | 0 | 0 |
| 48 | 60 | bad (80 ms, 3% lost) | 86% | 185 / 201 | 0.1 / 1.2 / 15.5 | 0.01 | 13% | 294 / 335 | 0.2 / 2.1 / 28.8 | 0 | 0 |
| 48 | 60 | worst (150 ms, 8% lost) | 87% | 285 / 301 | 0.1 / 1.7 / 36.6 | 0.02 | 12% | 389 / 442 | 0.1 / 1.8 / 27.8 | 0 | 0 |
| 48 | 20 | clean | 87% | 77 / 91 | 0.1 / 0.9 / 13.5 | 0.09 | 11% | 194 / 231 | 0.1 / 1.8 / 29.4 | 0 | 0.38 |
| 48 | 20 | bad (80 ms, 3% lost) | 85% | 186 / 199 | 0.1 / 0.9 / 20.8 | 0.1 | 12% | 306 / 345 | 0.1 / 2.3 / 33.7 | 0.03 | 1.12 |
| 48 | 20 | worst (150 ms, 8% lost) | 86% | 284 / 303 | 0.1 / 1.6 / 44.3 | 0.1 | 13% | 407 / 450 | 0.2 / 4.2 / 32.5 | 0 | 1.96 |
| 20 | 60 | clean | 91% | 80 / 89 | 0.1 / 0.9 / 9.5 | 0.01 | 9% | 204 / 233 | 0.2 / 3.9 / 29.0 | 0 | 0 |
| 20 | 60 | bad (80 ms, 3% lost) | 89% | 185 / 195 | 0.1 / 1.2 / 33.9 | 0.03 | 11% | 300 / 336 | 0.1 / 2.9 / 26.8 | 0 | 0 |
| 20 | 60 | worst (150 ms, 8% lost) | 84% | 283 / 300 | 0.1 / 1.3 / 46.9 | 0 | 12% | 401 / 437 | 0.1 / 2.6 / 24.4 | 0 | 0 |
| 20 | 20 | clean | 84% | 78 / 104 | 0.1 / 0.9 / 8.4 | 0.07 | 17% | 170 / 231 | 0.1 / 3.4 / 24.3 | 0.12 | 0.63 |
| 20 | 20 | bad (80 ms, 3% lost) | 86% | 186 / 204 | 0.1 / 1.1 / 23.6 | 0.06 | 14% | 303 / 345 | 0.1 / 4.2 / 20.9 | 0.06 | 0 |
| 20 | 20 | worst (150 ms, 8% lost) | 81% | 285 / 312 | 0.1 / 1.2 / 28.0 | 0.12 | 18% | 397 / 447 | 0.1 / 2.8 / 17.5 | 0 | 0.57 |

**What it means.**

- **On a good connection** the old lane was already fine with the host at 60 fps, and the new one is better at everything
  a player can see: the picture is 78 to 80 ms old instead of 109 to 115, the copy is within 0.8 cm of the host's path 95% of
  the time instead of 3.3 to 3.9, its speed is three times closer to the host's, and nothing stalls or jumps on either.
- **With a host at 20 fps** the old lane stepped: an enemy stood still for 13.5% of the frames it should have been moving in
  (240 short stalls a minute per enemy). The new lane: 0.07 to 0.08%. This is the largest difference a player on a good
  connection will see.
- **On a bad connection the old lane broke and the new one does not.** At 80 ms and 3% loss the old lane stood enemies
  still for 14 to 27% of their moving frames, in stalls of up to 300 to 600 ms, and darted them 110 to 210 times a minute
  each; at 150 ms and 8% loss, 29 to 37% of frames, 230 to 330 darts a minute each, and the picture was up to 600 ms old.
  The new lane on the same links: 0 to 0.13% of frames, 0 to 2 small darts a minute, the picture 185 ms old (bad) and
  285 ms (worst), which is the clean link's 78 plus the link's lag plus what the lane adds to hide its jitter (27 ms on the
  bad link, 58 on the worst), and it stays on the host's path (1.4 cm at the 95th percentile on the worst link). The old lane rode a reliable channel, where one lost packet holds
  everything behind it; the new one loses that enemy's one update and nothing else.
- **48 enemies cost the new lane nothing in smoothness** against 20, on any network.
- **The weakest case measured** is 48 enemies, a 20 fps host and the worst network: on screen 0.11% of frames stood still
  (the longest 68 ms), 2 darts a minute per enemy of 11 to 13 cm, over half of them a stalker in mid-leap whose 50 ms host
  frames the yardstick itself cannot resolve finer. Nothing there called for a fix.
- **Bytes: the new lane costs more in this scene, not the same.** 26.6 KB/s of snapshots to one guest at 48 enemies against
  19.9 (31.3 against 22.6 over all lanes), and 11.2 against 8.3 at 20 enemies. The earlier "same bytes" was a guest standing
  off from the crowd with most of it far; here the guest is in the fight and 81 to 91% of the crowd is near and sent 20 times
  a second. About 1 KB/s of it is the one-second hold when an enemy leaves the near tier. It is a little over the research
  doc's 25 KB/s target at the cap and well under its 64 KB/s ceiling.

**Near and far.** A far enemy (over 25 m from the guest and outside the cone they look down, or over 70 m) is sent 5 times a
second and drawn about 225 ms back on a clean link against 77 for a near one (332 against 185 on the bad link, 438 against
284 on the worst): 150 ms staler, by design. Against its own playhead a far enemy is within 0.5 cm of the host's at the
median, 4 to 7 cm at the 95th percentile and 8 to 37 cm at the 99th (a near one: 0.2 and 1.6 to 2.5 cm); in a run with the
guest 40 to 70 m from the whole crowd and 70% of it far, 1.1 / 19.5 / 85 cm. It does not stall and it does not jump. On the
yardstick it is stale and a little loose, not rough, and it is off the screen or over 70 m away. One that comes onto the
screen is near at once: in its first second on screen the picture is already 78 to 81 ms old at the median on a clean
link (176 to 202 at the 95th percentile) and within 0.8 to 1.1 cm of the path 95% of the time. **Two things for the owner to know:** the
cone is 60 degrees either side, which is the edge of the screen at the default field of view on a 16:9 screen (60.6
degrees) and inside it on his 16:10 one (58), but a field of view set above 90 shows a strip at each edge of the screen where
enemies over 25 m off are far ones (up to 72 degrees at the slider's top). And **10 Hz for the far tier would cost 135
bytes a second per far enemy**: 0.8 KB/s in the fight measured here (6 of 48 far), 3.8 KB/s at the research doc's split of
20 near and 28 far (16.3 to 20.1 KB/s by the unit test's count), 6.5 KB/s at the most (all 48 far, 8.0 to 14.5). It would
draw them about 125 ms back instead of 225 and, for a body that turns, about a quarter as far off its path (not measured:
`FAR_EVERY` is left at 4 until the owner has played it).

**Knocked down.** While an enemy is down the two screens run their own ragdolls and the copy lies 0.9 to 1.8 m from the
host's at the 95th percentile, as designed. In the 3 s after it gets up it walks to the host's place at no more than 4 m/s.
The recordings showed a real fault here, fixed in this pass: on the frame gore handed the body back the copy was drawn at
the host's place and on the next back where it had lain (two "jumps" of 0.9 to 1.3 m, a frame apart, on every get-up). See
"Moves", the copy in its own ragdoll.

**Vehicles and the garrison in the browser** (`coop-motion-vehicles.mjs`, Outpost Defense, pages drawn):

| What | Network | Pages, fps (host / guest) | Picture is this old, ms (p50 / p95) | Off the host's path, cm (p50 / p95 / p99) | Heading error p95, deg | Stood still | Jumps | At rest: copy from the host's |
|---|---|---|---|---|---:|---|---:|---|
| The garrison (6 men following the host for 20 s) | clean | 52.7 / 60.1 | 228 / 268 | 0.7 / 7.0 / 14.1 | 9.1 | 0% (none) | 0 | 0.2 to 0.6 cm, 0.2 degrees (all 6 standing) |
| A scout car round a block and a tank, 25 s | clean | 59.8 / 60 | 228 / 232 | 0.3 / 5.0 / 8.7 | 0.7 | 0% (none) | 0 | the car: 0 cm, 0 degrees of hull and turret |
| The garrison | `lag:120,jitter:40,loss:0.05` | 48.6 / 60.1 | 404 / 454 | 0.3 / 4.1 / 20.8 | 19.2 | 0.21% (4 stalls, the longest 116 ms) | 0 | 0.3 to 0.5 cm, 0.2 degrees (5 standing) |
| The scout car and the tank | the same | 59.8 / 60 | 383 / 390 | 0.3 / 5.0 / 9.2 | 0.9 | 0% (none) | 0 | the car: 0 cm, 0 degrees |

20 of 20 checks on each network, on the tip with their states on the unreliable lane (lane "fix-session", landed while this
was measured). Both move without steps and end where the host's are. The tank never comes to rest (it goes on hunting), so
only the car's end is compared; a man still walking is left out the same way. On the bad link a lost list leaves a 400 ms
gap against a delay of about 270, so a man slows for a moment about once in 5 s among the six (never over 116 ms); the
vehicles did not. The same proof run before that change, with the states still on the reliable lane, gave the same picture
(392 and 385 ms old, two stalls of 101 and 234 ms among the men), so the move cost the motion nothing. A garrison man's copy
turns its body later and more loosely than an enemy's (heading 9 degrees off at the 95th percentile, 19 on the bad link, its
frame-to-frame speed up to 4.6 m/s from his): five states a second with the velocity worked out from the last two places
is coarse for a man who weaves; he is on the host's path within 4 to 7 cm all the same.

**Not measured, and why.** Real WebRTC (every run here is the loopback transport with the game's own simulator: the lane
code is the same, the transport under it is not). More than one guest. Enemies other than husks, troopers and stalkers
(human squads in cover, bosses). A guest page that itself runs slowly: every guest here held 60 frames a second, and a
guest that hitches draws late whatever the netcode does. The far tier at 10 Hz. The attack helicopter on the buffer (the
vehicle proof drives a scout car and a tank).

## Enemy attacks on guests (overhaul lane "enemy-attacks")

Before this, everything an enemy did existed only on the host: a guest fought silent enemies with no wind-up, flash, laser or
sound, and several dangers hurt only the host. Now an enemy attacks the same way on every screen and every player is in the same danger.

**The Tallow zombies (2026-12-04).** The Sump's seven regular enemies joined the Crucible (`docs/notes/enemies.md`, "Tallow
zombies in the Crucible"): their ids are appended to `ENEMY_IDS` (`wire.ts`) and the `pack.ts` words, the Bile Spitter's glob
is a wire projectile kind (`acid`, `enemyFire.ts`), a relayed acid `boom` leaves a cosmetic puddle on guests (`booms.ts`), and
the host's acid puddle burns every player through `hostPlayers()` (`weapons/acid.ts`). Proof: `coop-tallow.mjs`
(`coop-all` case `attacks-tallow`).

**How an attack reaches a guest.** An attack is data the enemy's brain runs (`AttackDef`, `src/enemies/brain.ts`): `begin` (pose,
voice, muzzle star, laser), `windupTick` (the laser following its target), `fire` (swing, flash, shot, sound), `activeTick`, `end`.
The host runs it for real and sends three small events on the reliable lane (`src/net/world/attacks.ts`):

| Event | Fields | When |
|---|---|---|
| `atk` | enemy `uid`, attack name `a`, wind-up seconds `w`, target player slot `to`, host time `ht`, and the point (`ap`) and direction (`ad`) the attack locked, if any | `a.begin` has run |
| `atkf` | `uid`, `a`, shot number `n`, `to`, the shots it made (`sh`), `ap`, `ad` | each `a.fire` |
| `atke` | `uid`, `i` if it was cut short | the attack stopped |

A guest runs **the very same `AttackDef`** on its copy of the enemy, on the same timeline, against a world marked `cosmetic`
(`AiWorld.cosmetic`): the player it senses is the one the host named (the local player or a friend's body), `ctx.player.takeDamage`,
`launch` and `push` do nothing, `ctx.combat.spawnProjectile` becomes a harmless copy of the host's projectile, `fireRay` a tracer to
the host's end point, and every call only the host may make (`strike`, `selfDestruct`, `trample`, `reinforce`, a ground ring) is a
no-op. So the wind-up clip, voice, star, laser, flash and sounds are made by the code single player uses, and a new attack needs
nothing extra. No random seed is sent: every outcome that matters (each projectile's velocity, each ray's end, each grenade's fuse,
each locked aim point) is sent as the outcome.

- **Timing.** A wind-up starts when its event arrives, never delayed by the enemies' interpolation buffer. `HostTime` measures how
  much later than usual an event came (against the smallest delay seen lately, so the two clocks need not agree) and the wind-up
  starts that far in (at most 0.4 s), so the shot lands when the host's `hurt` does. The shot itself is the host's call: a copy
  whose wind-up is over waits for `atkf` (laser still tracking), and gives the attack up after 1.2 s of silence.
- **A shot that beats the wind-up.** If `atkf` arrives while the copy is still winding up (its start was late, or this page's
  game clock ran slower than the host's), the wind-up is run to its end first, so what it leads to (a laser going solid, a lane
  locking) has happened before the shot.
- **An enemy not drawn yet.** A start that arrives before its enemy's first snapshot is kept for 0.6 s and begun that far in. A
  shot whose start was lost joins the attack at that shot.
- **Streams for show.** A Burner's flame (`AttackDef.local`) sends only its first shot; every screen makes the rest of the globs
  from the timeline. This replaced one `ray` event and one physics raycast on the host per glob (about 12 a second per Burner).
- **What is recorded per shot.** While `a.fire` runs on the host, `enemyFire.ts` gathers what it spawns (at most 16 a shot, a
  shotgun's pellets) instead of sending each: a projectile as `{ o, v, k, id?, tr?, g?, l?, fu?, tl?, sz?, x? }` (origin, velocity,
  kind, number if it explodes, tracer, gravity, lifetime, fuse, trail, size, carries a blast), a ray as `{ o, e, tr?, wz? }`.
- **Soldiers.** A guest's copy of a soldier has no squad mind behind it, so before a shot the copy's magazine is topped up and
  its line of sight to the local player is checked once (for the suppression a near miss causes). The guest's `Suppression` ticks,
  so rounds cracking past a guest blur and jolt the view as they do in single player.
- **A soldier's round at a guest** is the same slow bullet the host's own player gets (85 m/s, half led, scattered by the gun's
  miss), so a guest sees it coming and can dodge it. Until now a soldier shot a guest with an instant ray, the stand-in meant
  for allied soldiers (`Foe.shotAt` in `targeting.ts`), and a rocket at a guest exploded twice (`Foe.blast`, now nothing: the
  real rocket's blast already reaches every player).
- **The old animation byte.** The snapshot's coarse `animation` byte no longer plays `attackMelee` or `shoot` on a copy
  (`replicas.ts`): attack clips come from the attack itself. Its value 3 (stagger) is still played until lane "enemy-motion"
  replaces it.

**Projectiles.** Every enemy bullet, rocket, grenade and shell flies as a harmless copy on every guest
(`ProjectileSpec.cosmetic`, `Projectiles.spawn(spec, netId)`, `Combat.spawnCopy`): it draws and collides with the world, stops at
the local player without hurting, and never explodes. It leaves the guest's own copy of the gun and slides onto the host's line
(`visualFrom`). One that explodes carries a number: when the host's ends (`projx`) the copy goes too, and a guest who shoots the
copy out of the air (`Projectiles.detonate`) sends `projhit` and the host blows the real one up. The blast is still the host's
`boom`. **A guest sending an enemy grenade back** (thrown, kicked, batted, or a katana deflection of a flash: `Projectiles.convertToPlayerGrenade`; 2026-12-04, one
grenade, one blast on every screen in every order):
- The guest sends `projret { id, how }`. Its grenade takes the new flight path but is **held** (`awaiting`): it cannot go off,
  even if its fuse runs out, until the host answers (`RETURN_WAIT` 4 s, then it goes quietly).
- The host answers that guest alone with `projok { id, ok }`. Yes (1) if its real grenade was still live and still the enemy's:
  it lets it go without a blast (`Combat.returnProjectile`, the copies go with `projx`), fires `grenade:returned` with the guest's
  `how`, and grants the grenade to that guest. No (0) if its own already went off (a slow link) or another player sent it back
  first: the guest's goes quietly (`returnVerdict`).
- A guest can guard or parry its copy of a flashbang. If the host resolved that katana guard first, the host's return flies
  and the guest's request is refused. After approval, a returned flash flies on the other screens as a harmless `round` copy.
- The host alone fires `flashbang:bang` and `grenade:returned`. A granted flash that goes off on the guest sends
  `gbang { id, at }`. The host checks the owner and the flash grant, uses the original thrower, and broadcasts one burst.
It used to send `projhit`, so the host blew its real grenade up at the guest's feet; with the guest's own copy also going off, a
slow link could flash the guest twice. A
flashbang's `proj` carries `fl: 1`, so a guest's copy is a flashbang too (`source` 'flashbang', where every copy was 'coop'): its HUD
warning reads FLASHBANG, and sent back it becomes a returned flash, where it used to become a frag. Proof:
`tools/scripts/coop-flash-eyes.mjs` (coop-all `flash-eyes`: a guest with and without Glare Shutters, an in-time throw and
katana parry, and a late throw over a 700 ms link that the host refuses). Orders tested in `src/weapons/throwback.test.ts`:
in time, late, two guests, the host's player first, the fuse running out while waiting, no answer. A projectile that no attack event carries (a tank's shell, a helicopter's rocket, a grenade a dying man dropped, the
Commander's smoke) goes out alone as `proj`, 60 a second at most.

**Dangers that test every player** (host: `CoopWorld.hostPlayers()`, the host's own first, then a stand-in per guest whose
`takeDamage` is `hurt` and whose `launch` and `push` are `shove`):

| Danger | Where | Before |
|---|---|---|
| A boss's ground slam, stomp and landing (`shockwave`) | `enemies/bosses.ts` | Only its target, who could not jump it and was never thrown |
| The Titan's beam | `enemies/bosses.ts` | Only its target |
| Melee swings, lunges, the Titan's sweep, the Juggernaut's charge (`meleeConnect`) | `enemies/attacks.ts` | Only its target |
| Burner flames (`Flames.lickPlayer`) | `weapons/Flames.ts` | Only the host |
| Vehicle rams | `enemies/vehicles/ground.ts` | Only the host |
| Wreck fire | `enemies/vehicles/wreck.ts` | Only the host |

A guest's stand-in reads `grounded` from their newest pose (`airborne`, `jet`, `wallrun`, `wallrunR`, `mantle` are off the
ground), so a guest can jump a slam. Enemy vehicles look for the nearest living player on foot (`VehicleSystem.quarry`), not only
the host's. `Commander.hurt` takes the victim as a fourth argument, for lane "world-b"'s devices.

**Dodge grace.** The host draws a guest 100 ms behind their poses. A melee swing spares a guest whose newest pose, no older than
150 ms (`DODGE_FRESH_MS`), is more than 0.5 m (`DODGE_MARGIN`) outside its reach (`Targeting.dodged`, counted in `dodges`).

**Warnings** (`src/net/world/warnings.ts`). A ground ring is always the host's word: `Telegraphs.zone` sends `zone` with the host
time and a guest draws it with the seconds it has left. `strike` is the shell that comes down in a ring (the Titan's barrage, the
Commander's mortars), `shock` a ground shock's ring, dust, crack and sound (`shockFx`), `bang` a flashbang: it goes off on every
screen. The host sends `bang` with `d` 0 at the moment and place the grenade itself explodes (`Outpost.bang`).
Each guest judges an enemy flash from that point using their own view and Glare Shutters. A returned flash carries
`returned: 1` so both screens show the light and the host dazes the soldiers. Stars and lasers inside an attack are that attack's own on every
screen; outside one (a tank laying its gun, a mortar spotter, a fumbling fake surrender) they are sent, a laser's two ends at 10 Hz
and glided between.

**Voices.** A line inside an attack is said by each screen's copy of the attack. A line only the host works out (a bark, a taunt
on a dodge, a burning man's scream, a choke) goes through `shout()` (`enemies/attacks.ts`) and is heard everywhere (`say`, 20 a
second at most). Pain, sever and death cries stay with each screen's own damage model (lane "gore").

**Bosses.** What a phase change looks and sounds like is separate from what it does (`BOSS_FX` in `bosses.ts`: landing, armour
break, limb lost, the Titan's fall, the Juggernaut's wall stun). The host runs one as it happens and every guest runs the same one
(`bossfx`). A guest's own copy of a boss never decides anything: its controller's callbacks return at once on a guest, and a
Titan's death no longer clears the field locally (the host's `kill`s do).

**The Commander** (`src/net/world/villain.ts`). `commander:briefing`, `bark`, `status`, `person`, `fulfilled` and `quiet` go to
guests as `cmd` and are raised there as the same game events, so the guest's own box and chips (`ui/commander`) show them. A late
guest is told which chips are up. A briefing is checked field by field (`cleanBriefing`).

**Ghost.** A guest tells the host when its Ghost power-up goes on or off (`ghost`); `Targeting.select` sets `sense.ghost` for the
host's own from its perks and for a guest from that word (it used to force it off for everyone).

**A guest's sword.** A bullet the host says hit a guest is still theirs to block or send back (`hurtIn` asks `Combat.guard`).

**Proofs** (`tools/scripts/`, each through `shot.mjs`, evidence JSON beside the screenshots; `COOP_SIM`, `COOP_PLAYERS` and
`ATTACKS`/`PARTS`/`SHOTS` narrow or stress a run). Unit tests: `src/net/world/attacks.test.ts` (17).

| Script | What it proves on the guest's page |
|---|---|
| `coop-attacks-kit.mjs` | The recorder the others use: every sound, flash, tracer, star, laser, ring, projectile copy, `hurt` and throw a page shows, with the wall clock, so a guest's times can be set against the host's |
| `coop-attacks-crucible.mjs` | One row per Crucible attack, 29 of them, each staged alone at the guest: the wind-up's clip, voice, star, laser or ring; the shot's flash, sound and projectile bodies; the host's damage and throw; each step's delay behind the host |
| `coop-attacks-humans.mjs` | A real Endless Humans wave (every attack the host's men start is played on the guest); each of the 10 soldier weapons forced once; a tank's laser, cannon, shell and blast; a ram; a burning wreck; the Commander's chip, bark and briefing in the guest's own box |
| `coop-attacks-hazards.mjs` | Three players: a slam hurts and throws both guests in the ring; a guest who jumps it takes nothing; a last-moment step out of a swing is spared; Ghost; a guest shoots an enemy rocket down; a guest who is not the target sees the laser sit on the friend it is aimed at |
| `coop-attacks-shots.mjs` | Four pictures from the guest's eyes at 1440x900, dpr 2, each of one exact frame |

**Measured** (2026-11-18, loopback transport, one machine). The machine was shared with eleven other lanes' browser runs for the
whole day (load average 45 to 100, swap full), which starves a test page of frames. A row's timing is only judged when every
page ran at 40 frames a second or more; on a starved page a start and its shot arrive in one late lump, and that measures the
machine. Re-measure on a quiet machine before quoting the tail figures.

| Run | Result |
|---|---|
| Crucible table, 2 players, clean line, pages at 60 fps | 29 of 29 attacks whole on the guest. Each start 1 to 55 ms behind the host's (most 6 to 13), each first shot 4 to 47 ms behind; the guest's wind-up within 33 ms of the host's length. Two rows needed a second go for a stall (121 and 301 ms), then 6 to 12 ms |
| Crucible table, 2 players, `lag:120,jitter:40,loss:0.05`, 12 attacks, pages starved (1 to 14 fps) | Every wind-up, shot, projectile body, `hurt` and throw arrived. Starts 139 to 769 ms behind, shots 159 to 898 ms; the one row at speed 279 and 168 ms (the simulator's own delay is 120 to 160 ms) |
| Crucible table, 3 players, clean line, pages starved | The 11 attacks that ran inside the time limit (claw, burst, shotgun, minigun, rocket, sniper, pounce, fuse, flame, slam, stomp) were all whole on the guest; timings not judged |
| Endless Humans, a real wave, 28 s | 32 of 32 attacks the host's men started were played on the guest; median 12 ms behind, 95th percentile 455 ms (stalls); 123 flashes, 87 bullet bodies, 22 `hurt`s; no attack code threw on a copy |
| Endless Humans, each weapon forced | 10 of 10: rifle, shotgun (8 pellet bodies a blast), machine gun, rocket, marksman's rifle, pistol, carbine, grenade (with its ring and blast), rifle butt, shield bash (both throw the guest) |
| Vehicles | Tank: the laser lays on the guest, the lay tone, the cannon's sound and flash, the shell's body, the blast. Scout car: 35 damage and a throw from the ram, the clang heard, its gun heard. Wreck: two burns in 400 ms |
| The Commander | PAINTED chip up and "There are mines in it now." typed in the guest's box; then the briefing typed and the chip down |
| Slam, 3 players | Both guests in the ring hurt (21.4 and 20.4) and thrown (9.8 m/s up). The guest who jumped 640 ms into the wind-up took nothing; the one on the ground took it |
| Dodge grace, 2 players | A step 6 m back 430 and 460 ms into a 500 ms swing: the host still drew the guest in reach (2.0 m) and spared them, their newest pose being 7.5 m clear and 2 to 19 ms old. Earlier steps (300, 380 ms) were out of reach by the ordinary test |
| Ghost, rocket, watcher, 3 players | The host listed the guest's Ghost and its enemy sensed them hidden. A guest shot the rocket's copy 191 ms into its flight: the host's real one blew up there and the copy went. The third player saw the laser, flash and tracer, the laser 0.00 m from the friend and 3.0 m from themselves |

Not proven: four players; real WebRTC (`COOP_NET=rtc`); the full Crucible table under bad network at speed; Outpost Defense and the
two missions (they use the same enemies and the same code, and were not run); the helicopter's rockets; the Commander's mortars
on a guest in a real round. (A flashbang's blinding on a guest is proven since: `coop-fixtail-small`, humans.)

## The life of a session (overhaul lane "session", 2026-11-18)

From the moment a lobby opens to the moment everyone is back in it: `src/net/lobby.ts` (the rules), `session.ts` (the handoff
between pages), `index.ts` (`CoopSession`: the gate, the hold, the hooks), `sessionHud.ts` (what it draws), `lobbyText.ts` (every
closing reason in words), `ui/screens/coop.ts` (the lobby page, regrouping). Findings fixed are those of
`docs/notes/coop-audit-life.md` listed for this lane in `coop-overhaul.md`.

### Seats

- A **seat** is one player in a room: `LobbyPlayer.seat` (`s1`, `s2`…), given by the host to a browser the first time it says
  hello and kept for the room's whole life, across the host's own page loads (the handoff carries the table). The browser's id
  is the one in localStorage (`op2_browser`; per tab on the loopback transport). **Slot** (colour, tag, spawn, side-step) stays
  with the seat: the same in the lobby, in the match, after a reload, in the next match.
- `LobbyPlayer.id` is only the seat's **current connection** (the transport's peer id). It changes on every page load. Keep
  nothing by it that must outlive a reload; key by `seat` (or on the host `lobby.browserOf(id)`, which the team's purses and kits use).
- `away` now means **not in the match's world right now**: nothing of the game is sent to or taken from that player, no body is
  drawn, nothing targets them, no wipe waits on them. `state` says why: `'loading'` (their map page is booting, or they have not
  connected yet), `'ready'` (booted, at "Click to deploy"), `'lost'` (connection dropped, seat kept). `away` with no `state` is
  the old meaning: on the lobby page by choice. Code that filters on `!p.away` is right for all four.
- Callsigns are unique in a room: the second `VIPER-27` is `VIPER-27 (2)` (host, on hello and on every rename).

### Which page is talking (the match id in hello)

A match is played on a fresh page per player. `hello` carries `page` (the match this page was built for, null on a lobby
page) and, from a host, `match` (the match it is running or starting). A host whose `page` is not its `match` is on its way
out to a new page: a guest already on a map page ignores it and waits for its successor, and such a host ignores guests arriving
for its next page. `Lobby.page` is reset to null when a match ends or is left, so the rule holds for the second and third match
in a room (the old one-time `deployed` flag did not). The lobby list carries `on` (the running match's id or null), so a page
that missed an `end` while loading still learns its match is over.

### Start, the load barrier and the deploy gate

1. The host's Start (or Force start) first asks `canStart` (tab storage writable), then sends `start`. Guests acknowledge and
   change page. The host waits for the acknowledgements at most `START_ACK_MS` = 5 s (the lobby status reads "Starting ·
   waiting for NAME"), then changes page too; a guest that was slow gets `start` again when its page says hello.
2. The handoff (sessionStorage `op2_coop_match`) carries the **roster** (browser, seat, name, slot, starter) to the host's map
   page, whose lobby pre-seats everyone as `'loading'` before they connect.
3. Every map page boots, then stops at **"Click to deploy"** (`CoopSession.gate`, drawn by `sessionHud.ts`): the map behind,
   the list of players with "loading the map / at the deploy screen / in". The click is that page's first gesture: it takes the
   mouse, unlocks the sound and starts the local run (`hud.startRun`), so nobody starts in the pause menu. The page tells the
   host `loaded` twice: booted (`click: false`), then in (`click: true`).
4. **The host's world is held** until the barrier lifts: `CoopSession.holding` keeps `Game.newRun` from calling `waves.start()`
   (all three wave directors, and with them the Commander and the Defense director) and skips the host's campaign update (a
   mission's runner opens on its first update). Players who are in walk the map meanwhile, with one line on every screen:
   "Waiting for NAME · starting without them in 54 s".
5. The barrier lifts (`Lobby.live`, `onGo`) when every seat is in, or when the wait has run out for each missing one:
   `LOAD_WAIT_MS` = 90 s from the host's own deploy click for a player still loading, `CLICK_WAIT_MS` = 20 s for one sitting
   at the deploy screen, nothing for a lost seat. A lobby line names who it started without. They join later as late joiners:
   their `loaded` makes them present, and the team's first-card catch-up hands them the rest.
6. Liveness while loading: a guest's map page waits `MATCH_HOST_WAIT_MS` = 120 s for its host (a lobby page 30 s), judges no
   silence until it has booted, and forgives a host whose own row still says loading; the host applies no silence rule to a
   loading seat (the barrier bounds it; an unconnected seat is dropped after `LOADING_SEAT_MS` = 3 min).
7. The barrier exists only on the map page of its own match (`Lobby.barrier`). A lobby that plays a match without a page of its
   own (every unit test) admits a mid-match newcomer directly, as before.

### A blip is not the end

| Side | What happens | Numbers |
|---|---|---|
| Guest, host silent | "Reconnecting to host… 30" (red line), the room stays open, poses stop. Anything heard from the host ends it | silent `QUIET_MS` = 6 s, then `RECONNECT_MS` = 30 s |
| Guest, host's connection closed | The same line. A hello from the host (the same page reconnected by trystero, or its reloaded page) ends it | 30 s |
| Guest, grace over | The room closes with `lost` or `host-left`; see "Host loss" | |
| Host, guest silent | The seat goes `'lost'` ("NAME lost connection."), body out of the world, slot and everything kept by seat stay | `SILENCE_MS` = 20 s |
| Host, guest's connection closed | The same at once | |
| Host, the guest is back | Same browser id (or the same connection answering again): seat back, `'loading'` until its page says where it is, then "NAME is back." | within `SEAT_GRACE_MS` = 60 s |
| Host, grace over | "NAME left.", seat and slot freed | 60 s |
| Either, a deliberate quit | `leave()` sends `bye`: "NAME left." at once, no grace; a host's `bye` closes guests at once. The room stays up `BYE_FLUSH_MS` after it, so the word gets out on a slow link | 600 ms |
| Either, its own page stalled | A heartbeat that last ran more than `STALL_MS` = 5 s ago restarts every peer's silence from now | |

A guest's page always reconciles with the host's list: if the list has it as loading or lost while it is in the world, it says
`loaded` again (once a second). So a lost message or a host that gave the seat up too early heals itself.

A full lobby never turns a live player away for a ghost: a fifth hello evicts the seat lost longest. The transport's own cap
(`TRANSPORT_MAX_USERS` = 12, trystero's `maxUsers` and the loopback's alike) is far above four, because around a match start
every player has two pages in the room: only the lobby's own check says "full".

### Reloads

The handoff stays in sessionStorage for as long as the match does (only `clearSession` removes it: leaving, or the match ending).

- **A guest reloads** (F5, the error panel's Reload): the new page rejoins the same match, takes its seat back, stops at the
  gate ("already running") and is announced "lost connection" then "is back". It is never a solo run. What the player gets back
  (purse, kit, life) is the team lane's restore, keyed by browser.
- **The host reloads:** its page was the world, which cannot be picked up again. The new page opens a **new match of the same
  mode** for the same roster; the guests, who were on "Reconnecting to host", get `start` for a match that is not theirs and
  follow it to a fresh page (`Lobby.onMatch`), through the gate again. Everyone restarts from the beginning, in the same room.
- A match that ends, or changes, while a page is still loading it: the page lands on the lobby page with "The match ended while
  you were loading", or goes to the new match.
- Closing or reloading a tab mid-match asks first (`beforeunload`), except for the game's own page changes.
- **A reload on the lobby page, between matches,** walks back into the room. The tab keeps a second note beside the match
  handoff (`op2_coop_room`: code, password, callsign, hosting, and for a host every seat it has given out), written whenever a
  lobby is attached to the lobby page and removed by Leave or when the room closes for good (`session.ts` `rememberRoom`,
  `roomToRejoin`, `forgetRoom`). The boot finds it once the match handoff has been tried and opens Multiplayer on the room
  (`CoopScreen.rejoin`): a guest joins again and the host gives the same browser its seat and slot back ("lost connection",
  "reconnected"); a host opens its lobby again on the same code with the same seat table, and its guests, who were on
  "Reconnecting to host… 30", take it back and are listed in the seats they had. An invite link in the address wins over the note.

### Host loss

No host migration: the world lives only on the host's page. When the host is gone for good (grace over, or it quit):

1. Mid-match, guests get the team board "HOST LOST" with each player's kills, score and credits for `LOST_BOARD_MS` = 10 s.
2. Then everyone **regroups on the same code and password** (`CoopScreen.regroup`): the survivors in slot order as the host
   last listed them (`Lobby.successors`), the first hosts a new lobby, the others join it under the callsigns they had. Each
   joiner waits 14 s times its place in the line, then takes over if nobody ahead showed up; a host that finds the code
   already hosted joins instead. Players on the lobby page when the host goes regroup the same way, without the board.
3. The old host can come back with the invite link and joins as a guest.

**One room, one host.** Two hosts can meet on one code: a regroup where two took over at once, and a host whose page reloaded
for longer than its guests waited, coming back (as the host of a new match on its map page, or on its lobby page) to find them
regrouped. `Lobby.otherHost` settles it from the two hellos (each host's carries `born` and `n`, the guests connected to it,
and is said again on every heartbeat so the count acted on is current):

| This host | The other | Who gives way |
|---|---|---|
| nobody connected | has players | this one |
| nobody connected | nobody connected | the newer (`born`) |
| has players | anything | not this one (two hosts that both have players stay: rooms are not merged) |

The one that gives way closes with `code-taken` and remembers the other's callsign (`yieldedTo`); its page then joins that lobby
as a guest: the lobby page through `CoopScreen.ended`, a map page through `CoopSession.roomClosed`, which hands the screen a
regroup plan ("Your team regrouped while this page was away. NAME is hosting now; you have joined their lobby."). A host's own
other page (same browser id) and a host on its way out to a map page are never rivals. So a returning host never strands a
player: if its guests are under a new host it joins them, and if the new lobby is still empty and newer, that lobby's player
joins the old host's new match instead.

**A host answers a guest's hello with its own.** The hello a host sends as a connection comes up can be missed by a page that
left the room and came straight back; a guest that hears no host's hello has no host and gives up with "lobby not found" (seen
over real WebRTC, with the host that gave way). So every guest hello that is admitted is answered.

**A guest takes back only the host it knew.** While "Reconnecting", a guest accepts a host's hello from a new connection only
when it carries the browser id of the host it had (`hostBrowser`): its own host's new page or remade connection. Anyone else who
says "host" on the code is ignored (it used to be taken as the host). The regroup's elected host needs no exception: by then the
guest has closed its old lobby and joins the new one on purpose.

Measured on the loopback transport: tab closed to everyone in the new lobby, 41 s (30 s grace, 10 s board, about 1 s to meet).

### Joining

- Another peer's failed connection or wrong password never closes a joiner. Errors are kept per peer; the door tells a joiner
  which peer the host is (`{ t: 'host' }`), and only the host's own failure closes the join at once. With nobody at the door
  and nothing else in progress the join gives its only reason after `PENDING_ERROR_MS` = 8 s.
- A host that connects but never says hello (frozen, still loading) reads "its host is not answering" (`no-answer`).
- Join and Open lobby are one lobby however many presses (`busy`); the invite code stays in the address until the lobby is joined.
- Every close writes its reason to the console (`[coop] The room closed: lost (guest, joined, match crucible).`) and every
  screen shows `errorText()` (`lobbyText.ts`): the join page, the lobby page and a running match alike.
- Join and leave lines have one source, the lobby's own (`post`): "X joined.", "X is joining…" then "X joined." for a late
  joiner, "X lost connection.", "X is back.", "X reconnected." (back in the room but on the lobby page), "X left.", "X went
  back to the lobby.". The session's roster diff says nothing more.

### Standing still, and the other tab

- **In a menu, tabbed out.** A player whose Esc menu, shop or loadout is open, or whose tab is hidden, stands still under fire
  by design. The session tells the room (`LobbyPlayer.idle`: `'menu'` or `'hidden'`, sent with the player's `set`), and the tag
  over their body reads "NAME · in a menu" or "NAME · tabbed out" (one call site in `team.ts` `markers`).
- **"Play here instead" in another tab** makes the running tab reload (`core/oneTab.ts`). If that tab is in a co-op match, the
  waiting tab's notice now says so first: "A co-op match is being hosted in that tab. Playing here instead ends it for
  everyone in it." (or, for a guest, "takes you out of it"). The running tab answers the waiting tab's question over the same
  BroadcastChannel (`tabBusy`).

### Hooks for the other lanes (`CoopSession`)

| Hook | When |
|---|---|
| `onArrived.add((id, { seat, slot, name, rejoin, same }) => …)` | Host: a player is in the world. `rejoin` when that seat has been in this match before (reload, reconnect, back from the lobby page); `same` when it is also the same page as before (its connection dropped and came back), which still holds its own kit, purse and world |
| `onLost.add((id, seat) => …)` | Host: a player's connection dropped while they were in the world; the seat is kept 60 s |
| `onGone.add(seat => …)` | Host: a seat is given up for good |
| `onForget.add(id => …)` | Host: a connection id that will never be heard again: a seat's old page once it is back on a new one, or a seat gone |
| `holding` | True until the barrier lifts. Host-side timers that must not run before every player is in can read it |
| `lobby.live`, `lobby.waitingFor`, `lobby.holdLeft` | The barrier, who it waits for, seconds until it starts regardless |
| `lobby.reconnecting`, `lobby.reconnectIn` | Guest: the link to the host is in trouble |
| `deploy()` | Presses "Click to deploy" from a script (`coop-kit.mjs` `deploy`, used by `inMatch`) |

The hooks live in `src/net/seats.ts` (`SeatHooks`, fed by `Lobby.onSeat`) and have **one listener: `CoopWorld`** (`world.ts`,
`arrived` / `lost` / `forget`). Nothing else should subscribe; a module with a duty on one of them implements the matching
method of `WorldModule` (`world/context.ts`) and the world calls it:

| Moment | What the world does |
|---|---|
| **Arrived** (any way in) | `team.arrive(id, same)`: a new connection has its seat settled (`restore`: purse, kit, life), always, once; the same page back gets the last `wave` event it missed with the clock as it stands; everyone gets `sync` (wave, phase, break clock, vote, custom rules; `back` for the same page, which then shows no "joined late" banner), the board if the run is over, and then every catch-up (`team.onArrived`: mission, pods, guns, props, fort, villain's props, prisoners, vehicles, the Commander, friends' guns, call-ins). An arrival said before the host's own world is up is kept and run as it begins |
| **Lost** (`lostSeat(id, slot)`) | What the player held in the world is let go at once: their slow-mo (`clock.ts`), their Ghost flag (`targeting.ts`), their mounted gun (`fort.ts`, `Defense.leftSeats`), the man in their hands (`capture.ts`); the team starts the wipe grace (below). Their call-in copies and Frame puppet go on every screen, guests too, because `callins.ts` counts only players who are in the world; their vote stops counting with them (`teamBreak.ts`) |
| **Forget** (`forgetPeer(id)`) | Everything kept by connection id is dropped: stand-ins, Ghost and claim history (`targeting.ts`), the gun last told and budgets (`remoteFire.ts`), relay budgets (`booms.ts`), rates (`callins.ts`, `fort.ts`, `props.ts`, `capture.ts`). The lobby drops the id's ping and the lane layer its frame count when the peer leaves |

A lobby with no load barrier (every unit test's) says a seat's return only for the same connection coming back; a new page
there is known by its first card or its `worldsync`, which is also the spare in a real match:

**`worldsync`.** A guest says it as its world begins, after `loaded` (it used to be sent before, so the host, which still had
the guest as loading, always dropped it), and again every second until the host's `restore` has reached it (`ASK_MS`). The host
answers a page it does not know by arriving it (`team.asked`), and a page it knows but that is still not settled by sending the
seat again, at most once a second. So a host that was still booting when the session's own word came, or a `restore` that was
lost, heals itself.

### What a late or returning player is caught up on

Every fact that is said once, who hands it to a player who arrives late, reloads, or comes back on the same page after a drop,
and what proves it. "Arrive" is `team.arrive` and the catch-ups it runs.

| Fact | Who catches them up | Proven by |
|---|---|---|
| The seat: credits, score, kills, kit, life (`restore`) | Arrive, for a new connection; sent again if the page asks (`worldsync`) | `team.test.ts` (seats, "asks again"), `coop-team-rejoin`, `coop-fixsession-reload` defense |
| Where the waves stand: wave, phase, break clock, vote, and **the host's Crucible rules** (`sync { custom, rules }`: "The rules of the run are the host's") | Arrive, every time | `team.test.ts` (late joiner, same page back, the rules), `coop-fixsession-return`, `coop-fixtail-rules` |
| A wave event sent while their line was down (`wave`) | Arrive, same page: the last one, replayed with the clock of now (its pay, shop and banner follow) | `team.test.ts`, `coop-fixsession-return` part 1 |
| The run is over (`over`) | Arrive | `team.test.ts`, `coop-fixsession-return` part 3 |
| A respawn or revive that happened while away (`up`) | `team.update` (`rose`), as they come back; and a guest whose host has moved on to a later life stands up by itself after 2 s (`insist`) | `team.test.ts` |
| Lives, bleed, cards | Repeat 4 times a second | `team.test.ts` |
| The team's slow-mo (`slowstate`) | Repeats (4 a second while slow, every 2 s otherwise) | `clock.test.ts` (late joiner), `coop-time-team` |
| Enemies: place, health, plates, limbs, status | The full record once a second on the snapshot lane; `who` (names, rank, **what each man wears**) is told again after an absence and whenever a man's gear changes | `replicas.test.ts`, `moves.test.ts`, `coop-session-late`, `coop-fixtail-rules` (humans) |
| Vehicles, garrison, wrecks | Repeat 5 times a second; wrecks in `vehicles.catchUp` | `vehicleParts.test.ts`, `coop-worldb-vehicles` |
| Supply pods and caches | `pods.catchUp`, with their age | `pods.test.ts`, `coop-world-pods` |
| Dropped guns | `guns.catchUp`, with their age | `coop-drops` |
| Barrels, tanks, props, chairs, cars | `props.catchUp` | `props.test.ts` |
| The fort: walls, gates, shacks, shops, guns, hires | `fort.catchUp`, then `fortstate` repeats | `fort.test.ts`, `coop-worldb-defense` |
| The villain's devices, shutters, smoke | `villainProps.catchUp` | `villainProps.test.ts` |
| Prisoners: questioned, held, cuffed | `capture.catchUp` | `capture.test.ts` |
| The Commander's briefing and warning chips | `villain.catchUp` | `attacks.test.ts` |
| The gun each friend holds (`held`) | `shots.catchUp` | `remoteFire.test.ts` |
| A mission: place, section, doors, objectives, music, sky, lights, kit, chips, racks, the film or ride | `mission.catchUp` | `mission.test.ts`, `coop-missions-play` |
| Call-ins in flight, a friend's Frame | `calls.catchUp` (each running order with its age); Frame poses repeat 10 a second | `callins.test.ts`, `coop-fixsession-callins` |
| The skyhook on its way to a prisoner | `hook.catchUp` (the lift with the seconds left) | `callins.test.ts`, `coop-fixsession-callins` |
| Pings, feed lines, tracers, blasts, attack clips, sounds | Nobody, by design: they pass | |

And the other way, what a **guest** says once to the host, which the host drops while it has that guest marked away:

| Word | How it gets there anyway | Proven by |
|---|---|---|
| "I am down" (`life`) | Said again every second while the guest is down and the host's card says up on the same life (`team.insist`, `DISPUTE_MS`) | `team.test.ts`, `coop-fixsession-return` |
| Ghost on or off (`ghost`) | The host forgets it when the line drops; the guest says its state again on the host's `sync` (`resay`) | `seatHooks.test.ts`, `coop-fixsession-return` |
| The kit (`kit`) | Sent again on `sync`, whatever was sent before | `team.test.ts`, `coop-fixsession-return` |
| The gun in hand (`held`) | Said again on `sync` | `seatHooks.test.ts`, `coop-fixsession-return` |
| A cache share taken (`pod took`), a mission's round counts (`rounds`) | Said again on `sync` | by reading; no proof of their own |
| A gun taken off a mission's rack (`mission took`) | Kept until the host says it is taken (`taken`), and said again on `sync` (`CoopMission.resay`). Before: the guest had the gun, the rack still stood for everyone else, and what the mission hung on the take waited for somebody else | `mission.test.ts` |
| Blinded by a flashbang (`note blind`) | Not said again: an opening lasts 5 s | `crowd.test.ts`, `openings.test.ts`, `coop-fixtail-small` (humans) |
| Call-ins still running (`cin`) | Said again on `sync` with their age (`Callins.resay`) | `callins.test.ts` |
| A slow-mo let go (`slow` off) | Said again while the host still lists it (`clock.ts`) | `clock.test.ts` |
| A vote, a revive, a prisoner key, a mission's skip | Press again: every one shows the host's word, not the guest's guess | |
| A fort purchase (`fortbuy`) | Refunded after `ASK_SECONDS` with "No answer from the host" | `fort.test.ts` |
| Hit claims, `fire`, pings | Not said again (claims: checklist C9 and C12) | |

`resay` is one method on `WorldModule`: the guest's world calls it on every module when the host's `sync` arrives, because that
is the host saying it has this player in the world.

### Proofs (`tools/scripts/coop-session-*.mjs`, helpers in `coop-session-kit.mjs`)

Each asserts on every page and runs on the loopback transport; `COOP_SIM='lag:120,jitter:40,loss:0.05'` reruns it on a bad network.

| Script | What it proves |
|---|---|
| `coop-session-start` | 3 players (`COOP_PLAYERS=4` for four; both run), one held back 25 s: real clicks on the gate, nobody in the pause menu, the host's world held with "Waiting for GUEST-THREE" on both screens, slots are the lobby's, no join/leave lines, wave 1 only when all are in |
| `coop-session-noshow` | A guest that never arrives: the countdown, the host starting alone after 90 s and naming them, the guest joining the running wave later, announced once |
| `coop-session-blip` | The link silent for 8 s (the guest shows "Reconnecting to host…", nobody dropped, credits and gun unchanged), then the guest's page frozen 22 s (still in the match, never "left"), then the "in a menu" tag |
| `coop-session-reload` | A guest reloads mid-wave and is back in its seat, never playing without a session; the host reloads and all three are in a new match with their seats |
| `coop-session-late` | A late joiner by invite ("is joining…", "joined.", the wave and its enemies); a match ended while a slow page loads lands that page in the lobby with the reason |
| `coop-session-hostquit` | The host's tab closes: "Reconnecting", the HOST LOST board, both guests in one new lobby on the same code with the lowest slot hosting, and a new match from there |
| `coop-session-three` | Three matches in one room with a 3 s hitch on one guest at every start: everyone in every match, seats kept, the host's mode pick remembered |
| `coop-session-password` | Someone typing the wrong password does not disturb a friend joining; "Wrong password" for the one, a double press is one lobby |
| `coop-session-modes` | Every co-op mode in turn in one room: world held while waiting (no wave running, mission not begun), started when the guest clicks |

| `coop-session-drop` (`COOP_NET=rtc` only) | A live WebRTC connection cut under the guest: "Reconnecting", the seat kept, trystero finds the peer again, the same page back in its seat with credits and gun |

Results, 2026-11-18. Clean network, loopback: all nine pass. `lag:120,jitter:40,loss:0.05`, loopback: all nine pass (that run
found one bug, fixed: a goodbye cut off by the room closing behind it, so a Leave read as "lost connection"). Real WebRTC
(three browser profiles, the public relays): `start`, `hostquit` and `drop` pass; regrouped 42 s after the host's tab closed
(41 s on loopback), and after a cut connection the host noticed in 0.06 s and the guest was back in the world in 1.3 s. A
later run of `three` failed once on the loopback's own four-page cap (a new map page refused while old pages were still in the
room, finding S8): both transports now share the raised cap. The
other six were not run over real WebRTC. Evidence JSON and screenshots: `tools/out/coop/session/` (not kept in the repo).
Screenshots of guest pages on loopback show stale tiles in the lower third (the kit's popup windows are shorter than their
viewport); the host's are clean.

Unit tests: `src/net/session.test.ts` (the gate, the hold, real reasons, the hooks, the host-lost board, a host that gave way),
`src/net/lobbyLife.test.ts` (each timer rule and each case above over the fake transport, `fakeHub.ts`; one room one host; the
lobby-page reload), `src/net/seatHooks.test.ts` (what a lost player lets go of, what is forgotten, what a guest says again),
`src/net/roomNote.test.ts` (the room a tab remembers).

**The fix pass (lane "fix-session", 2026-11-19)** added two proofs, results in the plan's log:

| Script | What it proves |
|---|---|
| `coop-fixsession-return` | A guest's line dead for 20 s and more while every page runs (`sim.cut`), then back on the same page: the seat kept, its slow-mo let go, the wave event it missed replayed with the host's clock, the vote, no second seat; "I am down", Ghost, the kit and the gun in hand said again and in force on the host. The last one standing losing their link: no wipe for 10 s, none if back in time, the wipe at 10 s if not, and the board for the page that was away |
| `coop-fixsession-reload` | `FIX_CASE=lobby`: a guest, then the host, reload on the lobby page and are back in the same room in the same seats, and a match starts from it. `defense`: a reload mid-match in Outpost Defense gives the kit back and opens no loadout screen. `hostlate`: a host whose page comes back after its guests regrouped gives way and joins their lobby; one room, one host, a match from it |

| `coop-fixsession-callins` | Endless Humans, three players and a late fourth. The skyhook for the host's prisoner and for a guest's: every guest flies the drone and lifts its copy of the man. The jammer: a guest's call is held and says why, and goes when it lifts. A late joiner has the host's gunship and a guest's sentry on its screen at once, as old as their callers'. A screen stalled 3 s catches its copy up. An enemy's missile at the host's gunship flies and bursts on the watchers' screens. A caller whose line drops: its copy leaves the other screens with the seat and is back, as old as the caller's, when the page returns |

Runs on 2026-11-19 (fast mode, 1280x720, the machine shared with nine other lanes' proofs):

| Proof | Players | Network | Transport | Result |
|---|---|---|---|---|
| return | 3 | clean | loopback | 26 of 26. Seat lost after 20.9 s of silence, back 1.6 s after the line, everything said again within 1.8 s, wipe 10.06 s after the loss |
| return | 3 | lag 120, jitter 40, loss 5% | loopback | 26 of 26. Lost 21.4 s, back 1.4 s, said again 2.0 s, back in time 2.0 s, wipe 10.05 s. (The first bad-network run found the wipe grace ending as the seat passed through `loading`: fixed, `LOST_BACK_MS`) |
| reload, lobby | 3 | clean | loopback | 19 of 19. The host's lobby open again 9.2 s after its reload. (The first run found two guests swapping slots: fixed, slots are kept by seat) |
| reload, defense | 2 | clean | loopback | 6 of 6 |
| reload, host late | 3 | clean | loopback | 8 of 8. Regrouped 40.2 s after the host's page went, the old host in their lobby as a guest at 48.6 s |
| call-ins | 3 + 1 late | clean | loopback | 24 of 24 (two runs: skyhook and jammer, then the rest). Late joiner's gunship 22.80 s old against the host's 22.83 s, 4 cm apart; after the stall the ages are 7 ms apart |
| call-ins | 3 + 1 late | lag 120, jitter 40, loss 5% | loopback | 24 of 24 |
| `coop-worldb-vehicles` (the vehicles' new lane) | 2 | clean | loopback | 27 checks, as before the lane changed |

Real WebRTC, four players and the lobby case under the bad network: see the plan's log (`coop-overhaul.md`, fix-session) for
what was run after this table was written.

### Not done

- The one-tab takeover warning (above) is not proven in a browser: the loopback proofs switch the one-tab rule off.
- A guest's own save recording a mission won in co-op is unit-tested only: on the loopback transport every page shares one
  browser profile's storage, so a browser proof could not tell the guest's flag from the host's.
- Two hosts that both have players on one code stay two rooms (it needs both to have gathered players apart; there is no merge).

## Gore on every screen

The owner's rule: the gore is computed on each client, never streamed from the host, and a guest's own hits are instant. Bodies are
this game's toy, so a guest must get all of it. How it works since the overhaul (lane "gore"):

**One damage model, with the facts on or off.** `DamageModel` (`src/enemies/damage.ts`) is the only code that marks, moves or
kills an enemy. It runs the same lines in four ways:

| Call | Who | What it does |
|---|---|---|
| `apply` | Solo, and the host (its own hits, a guest's claims) | Everything: decides and draws. Writes what it found to `found` (`HitFacts`) and, for a death, `foundKill` |
| `predict` | A guest, for its own hit, on the frame of the shot | Draws all of it and decides nothing: the wound at its real size (`amount / maxHealth`), exit wound, gut spill, head pellets, blood puff, spray, wet skin and drips, plate wear and a plate shot off, flinch, stagger, fall or knockdown, the pain voice, `updateMaim`. No health, armour, limb, status or death. `killSoon` on the result is its guess at the kill |
| `show` | A guest, for a hit the host decided (a teammate's, the host's own, the world's) | The same drawing from the host's findings instead of its own sums: the host's amount, what stopped the round, the plate and whether it broke, the headshot verdict, what the body did (reaction level and strength), the blast's roll |
| `severShown`, `killShown` | A guest, for a cut or a death the host decided | The model's own `sever` (limb, `limb_sever`, the scream, `updateMaim`: a body short of its legs crawls) and its one kill flow, with what only the host knows: the blast's roll (a waist cut is a waist cut), that it was frozen (it shatters), a bursting head, the killing round's wound |

While the facts are off (`facts === false`) nothing the host owns is touched, and nothing is cut or killed that the host has not
said. A guest keeps its own count of limb pools and plate wear on its copy, as a guess; the snapshot's plate mask and the host's
events are the truth. Ragdolls, gibs, severed limbs and corpses are each machine's own simulation and may land differently.

**The shooter's eye.** What gore sizes by range (a point-blank blowout, a gut shot, a pellet's wound) goes by where the shooter
stood, not the watcher: `DamageInfo.from`, set by the model from `DamageModel.shooter` (the host applying a guest's claim, a guest
shown a teammate's hit: the teammate's body plus 1.6 m). The local player's own hits carry none and read the local eye, as solo.

**A guest's own hit** (`CoopWorld.claim`): `Hits.stamp` numbers it (`DamageInfo.claim`, 1 to 65535), claims.ts sends the claim
with that number in its damage, and `Hits.predict` draws it now and keeps it in a ring of 256 (`Pending`: the enemy, what the guest
reckoned it took, whether armour stopped it, what the body did). `Enemy.owed` adds up the health its unanswered hits should take,
so the guess at a kill is "health last heard, less what I still have in the air". Unanswered after 2.5 s (the host dropped the
claim), a hit is forgotten.

**The host's answer.** For a guest's claim the host sends the shooter an `ack` and **no picture** (`hitOut`): the claim's number,
the enemy's health and armour after, and the host's findings. `ackIn` then puts right only what was drawn wrong:

| The guest drew | The host found | Then |
|---|---|---|
| blood | armour stopped it | the sparks and the ring of armour, late; the blood stays |
| sparks | it went in | the whole hit is shown now (`show`) |
| the body stayed up | it went down | it goes down now, with no second wound (`reactShown`) |
| the body went down | it only flinched | it is roused and gets up (`rouseReplica`; enemy-motion's wait would rouse it a moment later anyway) |
| a plain blast | the ring laid the body open | it is opened now |

Everyone else gets `hitfx` (host's own hits: every guest; a guest's claim: the other guests) and runs `show`. The host's own
screen, which a guest's gun never drew on, gets the round's landing from `Combat.remoteHit`: blood or sparks and its sound there.

**The health a guess starts from.** A guest's guess at a kill is "health last heard, less my hits still in the air"
(`Enemy.owed`). While any of its own hits on an enemy are unanswered, the health it keeps for that enemy comes only from the
host's answers (`ack`, `hitfx`: in order, each with the health after it), never from a snapshot's full record: a state may or
may not have those hits in it yet, and taking it would count a hit twice and run the guess ahead of the truth.

**A hit the host does not apply** is answered `nack` (`[the hit's number, the enemy, why]`, to the shooter alone): the enemy
was already dead there (`gone`, which is no refusal), or the check refused it. The blood already drawn stays. What is put
right at once, in place of 2.5 s later: the hit stops counting against the enemy's health, the limb pool it wore on the
guest's own count is given back, a kill the shooter was told of on its strength is taken back (the next round into the enemy
is a hit again, not a round into a corpse), and a body it floored gets up. A hit the host cut to its cap needs nothing new:
its `ack` carries the health it really left. `hitsSeen`: `nacks`, `gone`, and `wrongTold` (kills the shooter's marker announced
that the host then did not find).

**Kills.** The body dies on the host's word (`kill`), unless kill prediction (below) is on and sure. What tells the shooter of a
kill goes by `killSoon`, at once: the kill marker, `headshot` and not `headshot_crack`, the red mist, hit-stop (`toldKill()` in `core/gameplay.ts`, read by
Combat, Melee, the Kiln and explosions). A later round into a body already told dead is `doomed`: it marks the body and tells
the shooter nothing, as a round into a corpse does in single player. A kill the guess missed (a man's wounds decide it on the
host, or the host knew better) is announced when `kill` arrives (`Combat.killConfirm`). What needs the corpse waits for the
host's word through `CoopWorld.whenKilled`: a stake nails the body to the wall (`Projectiles.nailLate`), a blade flings it; both
within 1.5 s or not at all. The guest's own `enemy:killed` is emitted then, as before.

**A man with anatomy** (Endless Humans, the Outpost) dies by his wounds, on the host: his health running out is not his
death. One rule there is plain, and a guest now applies it to its own hit: a round that reaches his brain (the head zone, not
a skid off the skull) or his heart kills him outright (`wounds/index.ts` `takePlaced`). So a guest's killing headshot is told
as a kill at the shot (`headshot`, the puff, the mist, the kill marker), where it used to play the non-kill crack and then the
kill a round trip later. It is the host's own rule on the same spot of the same bone (`local`, in "Claims"), so the two agree
unless his head has turned between the two pictures; a guess the host does not confirm is counted (`wrongTold`). His body is
never dropped ahead of the host's word.

**What a shot counts as its kills** (`ShotResult.kills`, `killed`: the Lance's split past each body it kills and its kill
stop, the blood on the wall behind) goes by the same guess on a guest (`toldKill`), where it read the host-only `killed` and
was always 0.

**Kill prediction: ON by default.** (Three commit messages on the way say "off by default": they are the history of the
switch, not its state. The last word is `f16721f`.) In plain terms:

- **The switch:** `?predictKills=0` turns it off for a page and `?predictKills=1` on; `setPredictKills(on)` stores the choice
  for that browser (`net/feel.ts`; read through `world.feel`). With nothing set it is on.
- **What it does:** a guest's own hit that its numbers call clearly a kill drops the body on the frame of the shot, instead
  of one round trip later.
- **Never predicted:** a boss, a man with anatomy (Endless Humans, the missions: his wounds decide on the host), a machine, a
  drone, anything with a tank that may blow, an enemy with armour, a shield, a ward or frost in the sum, a pinned body, an
  enemy whose newest state is over 400 ms old, and **any blast** (the host rolls a blast's ring and the roll sets its damage).
  A kill it does not call waits for the host, as before. The score, the pay, the streak and whose kill it was always wait.
- **Measured** (three pages, `lag:150,jitter:60,loss:0.08`, 180 enemies, six guns): 64 bodies dropped for dead, 0 got up
  again; 9 whole deaths played at once, 0 wrong; no enemy seen alive after dying; the body leaves its feet at a median of
  0 ms after the shot that killed it, against 479 ms without. Table below.

The detail (`?predictKills=1` or `0`, stored by `setPredictKills`, `net/feel.ts`; `world.feel`). One round trip is
55 ms on a clean link and 640 ms on a bad one, and for that long a guest's enemy stood, flinching, after the round that killed
it. With prediction on, a guest's own hit that its numbers call clearly a kill starts the death on the frame of the shot:

- **Sure enough to drop it** (`sure: 'fall'`, `DamageModel.sureKill`): what the enemy has left (the answers' health less the
  guest's hits in the air; for a head, its head pool too) is under the hit by 15% of its whole health (6 at least). Never for
  a boss, a man with anatomy, a machine, a drone, anything with a tank that may blow, armour, a shield, a ward or frost in
  the sum, a pinned body, or an enemy whose newest state is older than 400 ms. The copy goes down limp at once, by the round's
  own force, in place of a living body's flinch. It is a **knockdown, not a corpse** (`fellForDead`: the knock-out path):
  the host's `kill` turns it into the corpse where it lies (through the one kill flow, with the round's force taken out so it
  is not kicked twice, and gibbed or cut then if that is what the host found), and if the host says it lives it gets up
  from the floor like any knocked-down body. It waits for the answer to its own hit, not for the host's body to be seen
  standing (`Enemy.predead`), and for 2.5 s at most.
- **Beyond doubt** (`sure: 'kill'`): the hit is three times what is left with half the enemy's whole health to spare, and
  nothing in the death is the host's to roll (never a blast: its ring is). The whole death is played at once through the
  one kill flow with the guest's own reading of what the host will find (`guessKill`: a head bursts by the host's rule, a
  trunk opens by the host's rule): a head burst, a cut in two, a gib, a ragdoll. The enemy is gone from that screen; whose
  kill it was, the score, the pay and the streak still wait for the host's `kill`.
- **Wrong guesses are counted** (`hitsSeen`): `falls`, `fallsRight`, `fallsWrong` (a body that got up: it reads as a
  knockdown) and `deaths`, `deathsRight`, `deathsWrong` (a whole death the host denied: the enemy is let back onto the
  screen from its next state, which is the one thing prediction must never do, and is logged).

**Prediction is on by default** (the lead's rule: on if a long noisy run shows no wrong resurrection). The proof is
`tools/scripts/coop-fixhits-predict.mjs`: three pages, guest 1 predicting and guest 2 not, side by side in the same fight on
the same link, both shooting the same held enemies round after round with a different gun each round (SMG, Harrow, shotgun,
Judge, Rivet, rocket). Results on 2026-11-19, loopback transport:

| Run | Enemies | Dropped for dead: right, wrong | Whole deaths: right, wrong | Seen alive after dying | Body leaves its feet, with and without (median; 90th centile) | Refused by the host |
|---|---:|---|---|---:|---|---:|
| `lag:150,jitter:60,loss:0.08`, 18 rounds | 180 | 64, 0 | 9, 0 | 0 | 0 ms and 479 ms; 709 and 821 | 0 of 1,067 hits |
| the same, 12 rounds, blasts still predicted | 120 | 47, **6** | 1, 0 | 0 | 0 ms and 621 ms; 662 and 1,005 | 0 of 605 |
| clean link, 12 rounds, blasts still predicted | 120 | 34, **5** | 17, 0 | 0 | 0 ms and 9 ms; 9 and 20 | 0 of 305 |

The wrong drops of the two earlier runs were why a blast is never predicted now (the host rolls its ring, and the roll
sets its damage). Each run also refuses one hit on purpose (its eye 500 m from the shooter's body): drawn at once (the
enemy reckoned at 340 of 400), and put back to 400 by the host's `nack` 20 ms later on the clean link and 398 to 645 ms
later on the noisy one. Stake pins, a shovel's fling and the Lance's kill stop on a guest, with prediction off and on:
`tools/scripts/coop-fixhits-pins.mjs`, 13 checks.

**Whose news it is.** A guest emits `enemy:hit` and `enemy:severed` for its own hits only (its own guess), so its hit-confirm
audio, headshot-hit score, Butcher, BACK SHOT and run report work as solo. On the host, audio's and the run report's listeners
skip a teammate's hit, cut or kill (`notMine`): the host no longer hears a guest's hit markers. What a death or a cut sounds like
where it happened (`limb_rip`, a gib's splatter, a head's pop) plays on every screen.

**Knockdowns on a copy.** A guest's gore knocks its copy down from its own hit, at once, or from a hit it is shown. From there
the body is enemy-motion's to wait out (`replicas.ts` `ragdoll`, `moves.ts`): gore has it, nothing places or poses it, it lies
until the host's body is up (the `getUp` move, or the host seen standing for a moment) and is then roused (`gore.rouse`) and
eased back under the host's position. The host also sends every knockdown of its own as a `down` move; a copy that began one
of its own in the last 400 ms ignores it. In its own model a guest's copy lies for `REPLICA_LIE` (20 s) at most, as a backstop.
`placeReplica` begins with gore's small part: a copy's shock fades as the host's does, a stagger that turns into a fall comes
due (`fallIn`), and what its hits pushed it by is dropped each frame, because the host's position is where it stands.

**Budgets.** Corpses, ragdolls, limbs, decals and blood are capped by `GoreTuning`, `BloodTuning` and the decal and particle
rings, set from the local quality setting alone. Nothing in `src/gore`, `src/fx` or `src/render` reads whether this machine hosts.

### The events

| `t` | Fields | From, to |
|---|---|---|
| `hitfx` | `u` uid, `by` shooter's slot, `h` `a` health and armour after (tenths), `f` findings, `d` the round | Host to every guest but the shooter |
| `ack` | `c` the claim's number, `u`, `h`, `a`, `f`, `k` it killed | Host to the shooter |
| `sever` | `uid`, `region` where the cut was made (one event a cut), `by`, `d` | Host to guests |
| `torsoOpen` | `u` uid, `d` the round that opened a living trunk | Host to all guests |
| `kill` | `uid`, `id`, `at`, `yaw`, `gib`, `by`, `head`, `k` the death's findings, `d` | Host to guests |

`d` (`packHit`): `[type, bone, region, dx, dy, dz (127ths), amount (tenths), force (tenths), bits, source, load]`, then a cut's
plane (3, with the slice bit), then the world point `x, y, z` (mm), then the spot the round struck (`packSurface`, 5) when the
precise hits found one; what follows the plane is told by its length (3 a point, 5 a spot, 8 both). `bits`: gib, pierces,
armour-piercing, vaporize, spill, the trunk's break (2 bits), slice. Millimetres because gore seeds a broken trunk's pieces, a
torn stump and the thrown bone from the point (`seedOf`, `planGib`), so every screen breaks it the same way.

The spot struck (`packSurface`): `[x, y, z, normal, what]`: the point in millimetres in the body's bind space on skin (in the
piece's own frame on armour), the normal folded onto an octahedron as one number (512 steps a side: 0.17 degrees on average,
at worst 0.47, as fine as the old 127ths a component), and what was struck as one number (on skin the index of its region
bits, 0 to 5; a helmet 6; plate `k` 7 + k). A `hitfx` whose round struck skin leaves the world point out (`packHit(d, true)`):
the watcher puts it on its own copy of the body from the skin spot, carried by the struck bone as three skins a vertex weighed
wholly to it (`skinImpactWorld`, `src/gore/surface.ts`), which lands the blood and the exit wound's ray on the body it draws
instead of where the host's body stood. So that every screen still seeds the same, `seedOf` takes a skin hit's seed from the
skin spot, which every event carries exactly; armour hits, kills, cuts and strips keep their world point. A host and a guest
must both run precise hits (or both `?preciseHits=0`) for skin hits' trunk pieces to match: a screen with it off ignores the
spot and seeds from the point. `f` (`packFacts`): `[amount
(tenths), bits, plate index, strength (hundredths)]`; bits: what stopped it (3), the armour outcome (2), broke, headshot, reaction
level (3), knockout, tripped, blast roll (4). `k` (`packKill`): blast roll, frozen, heavy head, and the killing hit's amount.

Sizes as JSON, before the match wrapper every message on the reliable lane carries today (58 bytes, the wire lane's to
remove): `hitfx` about 115 bytes, `ack` about 65; the old `hitfx` was about 330 and went to the shooter too
(`hitWire.test.ts` holds them under 120 and 70 for a sample). The precise hits' spot (eecb5a52, eight numbers: point, normal
in 127ths, part, region bits) took a Buzzsaw `hitfx` to 137 bytes and failed `gore-bytes` (limit 125); the packing above
brought it back to 119 (Buzzsaw) and 120 (pump shotgun), `ack` 65 and 67 as before (2026-12-02). Measured in the
browser, a guest emptying a gun into sixteen
bodies for six seconds at 60 fps on a clean link (`tools/scripts/coop-gore-bytes.mjs`, 2026-11-18):

| Gun | Shots a second | Hits a second | To each watching guest (`hitfx`) | To the shooter (`ack`) |
|---|---:|---:|---:|---:|
| Buzzsaw (the minigun; a round goes through more than one body) | 24.8 | 36.3 | 4,152 B/s (6,255 with the wrapper) | 2,360 B/s (4,463) |
| Pump shotgun | 1.8 | 9.1 | 1,058 B/s (1,588) | 610 B/s (1,141) |

No picture of its own hits went to the shooter in either. The wire lane will make these binary and batch a frame's worth.

### Contracts with the other lanes

- **claims:** the claim's damage carries `claim`; the validator must keep it (it copies the whole damage). The host reads it back
  off the damage in `enemy:hit`. `Hits.stamp` and claims.ts's `claim` must agree on what is the world's own and never claimed
  (an enemy's blast, `bleed`, `hazard`, `trample`, `coop`).
- **enemy-motion:** gore starts flinch, stagger and knockdown on a copy from its hits; a move never restarts one of the same
  kind begun in the last 400 ms (`SAME_KIND_MS`), and a copy's own ragdoll is waited out in `replicas.ts`. `placeReplica` begins
  with gore's part (shock, `fallIn`, the dropped push). The states' sever bits still cut at once with a made-up hit
  (`replicas.ts`): they should wait about 300 ms for the `sever` event, which carries the real round; when a state wins the race
  the limb drops without its sound, its scream or its flight. `hitfx` and `sever` for an enemy not drawn yet wait for it
  (`Replicas.whenSeen`).
- **wire:** keep `claim` in the claim's damage, and millimetre points in `kill`.
- **Mocked managers in tests** need the gore entry points: spread `goreDoubles()` (`src/net/world/goreDoubles.ts`) into them.

### Proofs

`src/enemies/damage.coop.test.ts` (the real manager and model, facts off), `src/net/world/hitWire.test.ts`, `src/net/world.test.ts`
(a hit, a cut and a death shown once; a guest's own hit drawn at once and answered without a picture; the four corrections; a
dropped claim forgotten; a late kill announced once and what waited on the body run).

`tools/scripts/coop-gore-shots.mjs`: three pages (host, a guest who shoots, a guest who watches). The host and guest each try nine cases.
They cover pistol, sustained fire, rifle, shotgun, rocket, sword against full and low health, a limb hit and a headshot kill. It reads
from every page what its gore, effects, sound and HUD were asked to do and checks: the guest's first blood is on the frame its gun
fired; the host answered; every screen wounds as often and as deep as the host decided, throws the puffs, cuts the same limbs off
the living body, leaves the body in the same state or kills it the same kind of way; nobody but the shooter gets a marker or a
hit sound; the shooter gets the same markers and sounds as host and as guest. Blood knocked out of a corpse is counted
apart from the body under test's (a round into the dead is each screen's own, and the earlier cases' dead lie round the
same spot: the "limb" case aims low, and about one full run in nine a watching screen counted two puffs too many from an
old corpse its copy of the pellets met, which was the last of that case's flakes). `COOP_SIM=lag:120,jitter:40,loss:0.05` runs it on
a bad network. Results on 2026-11-18, loopback transport, the dev box under heavy load from the other lanes: 267 checks pass on
a clean link (the host's answers took 55 ms on average, 114 at most) and 267 under lag 120, jitter 40, loss 5% (640 ms on
average, 1,020 at most: two simulated legs, a resend stall and slow frames); the first blood was on the frame of the shot in
every case, and no claim was rejected (two were answered `gone`: the rest of a blast into a body already dead on the host).
`tools/scripts/coop-gore-bytes.mjs` is the table above.

What a later pellet of the shooter's own blast does to the fresh corpse (a limb off the dead) is that screen's own gore. A
teammate's later rounds into a corpse are shown too, as marks on this screen's own corpse (see "Weapons on other screens").

## Weapons on other screens (the remote FX table)

The owner's rule: everything that happens on one player's screen happens on the others'. Until the overhaul a friend's gun, whatever
it was, was one bullet tracer, a muzzle flash and a sound. Now a friend's shot is **the shooter's own FX code run again on this
screen, from the friend's body**, with two switches that make it harmless:

- **`Combat.watching`** (a counter, `src/weapons/Combat.ts`). While it is above 0, `strike` and `explode` do nothing, corpses, map
  objects and vehicles are not touched, and no blood is drawn. Everything else in `fireRay` runs: tracers, wall impacts and bullet
  holes, flechette needles, API sparks, a 20 mm round's burst, exits through cover, ricochets, shock arcs. `Raufoss.fire`,
  `flakBurst` and the `Lance` run under it unchanged.
- **`ProjectileSpec.cosmetic`** (`src/weapons/Projectiles.ts`). A friend's rocket, shell, launcher grenade, thrown grenade, stake,
  exploding bolt, plasma ball or Quiver missile is a real entry in the projectile pool with this flag: it flies, trails, steers
  (a missile for the same enemy by uid, a wired rocket for the friend's own laser dot, a helix salvo by its six numbers), bounces,
  sticks, beeps and bursts as the shooter's does, stepped under `Combat.watching`. Its blast is not drawn by the copy: it arrives
  from the shooter's game as `boom`. An explosive round carries a number (`ProjectileSpec.tag`), and when the shooter's own goes
  off it says so (`loop`, kind `proj`, with where): the copy ends there and then, wherever it had got to on this screen (the body
  it met may stand somewhere else here), and a flak shell bursts at the shooter's own burst point.

The damage is always the shooter's own game's, as claims the host checks. The blood, the wound and the kill reach other screens by
`hitfx`, `sever` and `kill`. Nothing a watcher draws can hurt, burn, break or move anything that matters.

**The AUGER's fragments and crack** (`docs/proposals/auger.md` section 4, `src/weapons/augerFire.ts`). Nothing new on the wire but
the seed: a shot of the AUGER draws `note.seed` in co-op and sends it in the `fire` event's existing `s` field (the only gun with
one round, no cone and a seed; `world/remoteFire.ts`). Every screen re-runs the round in `Combat.fireRay`, which notes a cone at
each body and wall the round leaves and throws them after the ray (`Spall.flush`), the fragments' directions drawn in order from
that seed, so the cones are the same everywhere. Under `watching` they strike nobody; the fragments' damage is the shooter's game's,
as `pellet` claims of source `auger` that count against the round's `shot` (30 at most, under the 256 a shot). The crack beside the
path (`augerWave`: men within 1.2 m stagger 0.6 s, never knocked flat) is the host's: its own rounds, and a guest's through the
host's watcher (`WATCHED.augerWaves`). A braced bipod fires at 0.5 s; `authority.ts` `limitsOf` takes `brace.interval` into the
gun's fastest. Known drift, accepted: the cones match only while both screens note the same exits in the same order; a body that
stands elsewhere on one screen shifts them. It is cosmetic. `WATCHED.spall` counts cones drawn for a friend's round. Matrix
cases: `auger`, `auger-tungsten`, `auger-scab`, `auger-bipod`.

**The SPRIG's Auto Sear** (`docs/proposals/sprig.md`, section 4). A full-auto round is drawn by the shooter inside its cone (seeded in
co-op, as a shotgun's). On the wire a one-round shot with a cone goes as its drawn direction alone, so a SPRIG round also carries
the existing optional `c` (its cone) with no `s`: a watcher reads one round with a cone and seed 0 as already drawn (`Watcher.rounds`
does not draw it again) and, because the shooter's kit has `sprigSear` and the round had a cone, flashes `sprigAuto` and plays
`sprig_shot_auto` (the can's flash and report win). A semi round has no cone and looks like any pistol's. No new field. The host's
rate check takes `sear.interval` (`limitsOf`: 0.025 akimbo) and never tests the shooter's aim, so a round the cone threw off the
crosshair into a man passes (`authority.test.ts` documents it). Proof: `coop-fx-matrix.mjs` cases `sprig`, `sprig-sear`,
`sprig-sear-can`, host and guest firing.

**A blast whose wall of air travels** (the Rocket's thermobaric round `rocketThermo`, the planes' fuel-air bomb; `src/weapons/pressure.ts`,
`docs/notes/weapons.md`). On the shooter's screen each enemy is struck when the wall reaches it, so its claims leave as the
343 m/s front crosses the blast radius. The host checks each claim for range and rate. The `boom` carries
the kind as always; a watcher draws that kind's explosion, wall included, hears its own sounds, and `Combat.pressureWave` runs a
copy of the wave that only throws what lies loose there (ragdolls, limbs, gibs, debris), band by band as the wall passes, where a
`boom` used to throw it all at once. A bomb is `mirrored` (each screen flies its own copy), and its cosmetic blast runs the same
loose wave. The round in flight says it is thermobaric with `tb` on `round`, so the copy is the blunt banded rocket. Proof:
`coop-fx-matrix.mjs` case `rocket-thermo`, host firing and guest firing (the round, the blast's place and sounds, and the bands
counted on both watchers).

| Piece | File | What |
|---|---|---|
| The table | `src/weapons/watch.ts` `REMOTE_FX`, `REMOTE_MODS` | One row a weapon (`rounds`, `pellets`, `projectile`, `lance`, `hose`, `melee`, `bellows`) and one a mod, each with what a watcher sees in plain words. They are `Record`s over every `WeaponId` and `ModId`, so `tsc` refuses a new weapon or mod without its row, and `watch.test.ts` holds each row to what the weapon's own row fires |
| The dispatcher | `src/weapons/watch.ts` `Watcher` | One a friend. `fire` (a shot), `launch` (a projectile), `loop` (a beam, giant ball or stream ended), `meleeFx` (a slash in the air), `hold` (their gun and mods), `doing` (their pose's bits), `update` |
| The friend's body | `src/net/remote.ts` | `Shooter`: their eye and aim from the pose (20 Hz, interpolated), their third-person muzzle (the left gun's for akimbo), a gesture on the body, their seat (1 to 3) and their weapon light |
| The wire | `src/net/world/remoteFire.ts` | Below |
| The shooter's note | `FireNote` on `weapon:fired` (`src/core/gameplay.ts`), filled in `Weapons.ts`, `lance.ts`, `melee/Melee.ts` | Kind, hand, barrel, rounds, cone, seed, second load, locked head, swing |

**Events** travel on the reliable lane. The host checks a guest’s shot and hit claim against the newest pose, including
when it arrived before the next draw. It allows for latency and dashes, checks the sender’s life and limits the rate.
A cosmetic attack that beats the first pose waits up to two seconds. If the host stalls past that deadline, the kit still
applies and the expired attack is discarded. The host stamps the sender’s slot when relaying events.

| Event | When | Fields | Bytes |
|---|---|---|---:|
| `fire` | Every pull, swing, Lance shot; a held Kiln every 120 ms; the Bellows' shockwave and throw, and its carry every 120 ms | `weapon`, `origin` (mm), `dir` (1e-4), and only when needed: `k` kind (`rail`, `beam`, `ball`, `giant`, `hose`, `swing`, `punt`, `grab`), `u` and `d` for a `grab` (the living enemy carried, and how far out), `f` flags (left hand, second load, barrel; or heavy, energy for a swing), `n` rounds, `c` cone and `s` seed for a scatter, `snd` and `p` for a swing, plus optional `move` and `duration` in seconds | 80 to 110 before swing details |
| `round` | A gun's round or a thrown grenade leaves (`Combat.spawnProjectile`) | `k` kind, `src`, `o`, `v`, and when set: gravity, life, fuse, trail, size, tint, explodes, wired, flak, the target's uid, the missile's five flight numbers, a helix salvo's six | 90 to 190 |
| `loop` | The beam ends, the giant ball goes off (`at`, `n`), the Kiln stops, or the sender's own explosive round `i` went off at `at` (`k: 'proj'`) | `k` | 30 to 70 |
| `held` | At a weapon switch, on a periodic kit check, and before firing or reloading if the fitted kit changed. It shares the shot's ordered lane. The host repeats everyone's to a guest who arrives later | `weapon`, `mods` | 40 to 90 |
| `reload` | When a reload starts. The watcher plays the gesture and uses the fitted gun's cues, timed as fractions of the actual duration | `weapon`, `d` (seconds), `e` (1 for empty, 0 for tactical), optional `n` (shell count) or `l` (attached launcher) | ~50 |
| `mfx` | A swing draws in the air: a slash, a ring, dash streaks, a cleave's slam, a sound heard from the swinger; a kick's boot (`k: 'kick'`) | world-space vectors and two numbers (a kick: `a` where from, `b` which way, `x` the punt's impulse, `y` its reach, `l` the move) | 60 to 110 |

**Pellets come from a seed.** In co-op a scatter gun draws its spread from `SeededRandom` (`src/core/math.ts`) seeded per pull, and
sends the count, the cone it used (choke and ADS included) and the seed; the watcher draws the same directions with the same
generator. Single player still uses `Math.random` and is untouched. One round off the aim (the Trommel's wobble) is sent as its own
direction, and a locked shot (smart aim, a fanned shot, Gun Kata) as the direction to the head.

**Kicks on other screens (kicks and parkour, 2026-12-05; `docs/proposals/kick-parkour.md` 4.5 and 4.7).** What a kick does to the
living needs nothing new on the wire: the hit carries its source (`kickDash`, `kickVault`, `kickLedge`, `kickBoost`, `kickKnee`,
`kickHop`, `wallSplat`, `bodyBowl`, the eight appended at the end of `hitWire.ts` `SOURCES`) and its force, and every screen's
`damage.ts` throws, pops, juggles, launches and holds to a wall its own copy from that. A guest's new kicks are claims of class
`body`, `wallSplat` and `bodyBowl` of class `other`; `authority.ts` passes them unchanged. The flight tracker (`kickFlight.ts`:
bowling and the splat) runs on the kicker's screen only; its hits are the kicker's claims like any other. A dead body held to a
wall is the kicker's screen only. Two things travel: at the boot's hit time the kicker's `MeleeShow.kick` sends one `mfx` of kind
`kick` (where from, which way, the punt's impulse and reach, the move), and each friend's `Watcher.kick` punts **its own** dead
bodies and loose limbs with the same numbers (`gore.punt`, the move's lift from `KICK_RULES.corpse.throws`; nothing alive is
touched, no flight is watched) and hears `kick_swing` from the friend, with `kick_hit` and `impact_flesh` when something was
thrown there. `remoteFire.ts` drops a kick whose move kicks no dead, whose impulse is above the hardest any kick makes, whose
reach is over 6 m, or with no direction. A friend's kicking leg is not drawn (C17). Proofs: `coop-fx-matrix.mjs` case `kick`
(`FX_ONLY=kick`, about 3 min), and `coop-kicks.mjs` (about 4 min): a guest, then the host, does a dash kick, a wall splat, a bowl,
a juggle and the ground knee into a Sparta kick in a Crucible match, read from both screens. Known (2026-12-05): in that proof
the host's own standing splat fails after the guest's whole round has run in the same match (its body stops about 0.9 m short of
the wall) while it passes run alone; the guest's splat holds 0.98 to 1.0 s on both screens every time.

**The Bellows on other screens (2026-12-02).** `REMOTE_FX.autoclave` is kind `bellows`: the watcher keeps a `Bellows` of the
friend's own, built `cosmetic` (`src/weapons/bellows.ts`), which hurts nothing and takes nothing off its feet.

- **Shockwave** (`fire`, `k: 'punt'`): its rings, flash and report from the friend's muzzle, and this screen's own dead, loose
  limbs, gibs and debris in the cone are thrown by it (corpses are each screen's own, so each throws its own). The living are hit
  by the shooter's game alone: each body in the cone is a hit claim (source `autoclave`, type `melee`) the host checks as a gun's
  (`limitsOf('autoclave')`: one shot every 0.55 s with room, 110 damage) and applies, so the host's damage model throws the real
  enemy and its `down` move knocks the copies down on every guest.
- **Carry** (`fire`, `k: 'grab'`, every 120 ms while something is carried, with `u` the enemy's number or nothing for the dead,
  and `d` the distance; ended by a `loop` of kind `hose`, or 0.75 s without another word): the watcher draws the beam from the
  friend's muzzle and carries the same thing on this screen, following the friend's pose between words. For a **living** enemy
  that is this screen's copy of it, once it is down here. **On the host that carry is what moves the real enemy a guest holds**:
  the guest asked with a hit claim (source `autoclave`, type `shock`, 1 damage) that the host checked and its damage model
  answered by taking the body off its feet; the host's watcher then carries it only if it is down, liftable (`bellowsLifts`) and
  within 24 m of that guest's eye. A guest's own screen carries its own copy at once, on its own prediction of that hit. For the
  **dead**, the watcher takes the corpse on the friend's aim on this screen, if there is one: corpses are not shared, so it may
  be a different body, or none (then only the beam is drawn).
- **Throw** (`fire`, `k: 'punt'`, bit 2 of `f`): the watcher throws what it carries for them. A living enemy's throw is also a
  hit claim (60 damage, 2,200 N·s) that the host applies, and its damage model throws the real body.
- **Not shared:** the knock a thrown body gives the living it lands on is worked out on the thrower's screen, from where the
  body flies there, and claimed hit by hit like any other. On another screen the thrown corpse may land elsewhere.
- Proof: `tools/scripts/coop-fx-matrix.mjs`, cases `bellows-blast` and `bellows-carry`.

**Planted charges hold the same thing on every screen.** A satchel charge or a sticky bomb goes with what it is planted on
(`src/weapons/hold.ts`; docs/notes/weapons.md, "The Satchel Charge"). The copy on a watcher's screen flies and lands by
itself, which may be somewhere else (the body stands a tenth of a second back there), so when the thrower's own takes hold it
says where: `loop`, kind `stick`, `i` its number, and either `e` the enemy's uid, `b` the bone and `at`, `n` the point and
facing in that bone's own space (about 85 bytes), or `at`, `n` in the world. The copy is put there and takes hold of the same
bone of its own copy of that enemy, or of whatever moving hit box this screen has at that place (`Projectiles.hold`). The
word is sent again each time the thrower's charge drops and lands. The host checks a guest's (a point on a body is within 4 m
of the bone) and passes it on. Proof: `tools/scripts/coop-satchel.mjs` (`coop-all.mjs --only satchel`).

**Loops follow the pose.** The Lance's sustained beam and the Kiln's stream are not streamed. A `fire` starts them, the friend's
pose (eye and aim, already 20 a second on the unreliable lane) aims them, and a `loop` event or their own clock ends them: the beam
after its one second, the stream 0.45 s after the last `fire` that says it is still on. So a lost or late event can never leave one
stuck on.

**Equipped mods and aim.** The lobby advertises `poseMods` in its hello. A capable receiver gets version 3 poses
with a 41-byte header, the weapon id, a count and one byte per fitted mod. Each index uses the base weapon’s entries
in `MOD_ORDER`, including when the weapon carries the `-ak` suffix. The limit is 16 distinct, compatible mods.
A count of zero clears the kit. A peer without this capability gets the version 2 header and weapon id, with the
ordered `held` event still carrying the kit. Aim down sights uses bit 1 of `Pose.flags` from halfway through the raise.
After 500 ms without a new pose, playback holds the position, clears the action bits and stops the gait. The next
fresh pose resumes immediately. The body hides after three seconds without updates.

**Between shots**, a reload has its own ordered message with the shooter's duration and empty or tactical variant. The
watcher schedules each cue at its fraction of that duration. Stims, the rocket's laser sight and a Lance charge and its mode
ride in the pose (`Pose.flags`, `DOING` in `src/net/pose.ts`). The watcher plays the stim gesture and sounds, draws the laser
and steers that friend's wired rockets for its dot, and pulls a charge's slivers into their muzzle with the hum.

**The Lance** for a watcher is the same `Lance` class with a `LanceHolder` (the friend's eye, aim and muzzle): `replay('rail' |
'beam' | 'ball' | 'giant')`, `stop()`, `land(at, normal)`. Everything of the one who pulled the trigger is behind `self`: the cell,
the kick, the shove, hit-stop, hit markers and every screen effect (flash, chromatic, radial blur, FOV, trauma). The beam's two
loops and every other sound are placed at the friend's muzzle. A friend's giant ball does not decide what it touches: it flies its
line, waits up to 0.6 s at a wall, and goes off where the shooter's game says.

**The Kiln** for a watcher is the shooter's napalm (`Flames.friendGlob`): globs at 15 a second (the shooter's own are 30) from the
friend's nozzle down their aim, each friend their own strand of the one hose ribbon (the layer takes 148 points now, was 74),
splashing and feeding burning patches marked `cosmetic`, which set nobody alight (who burns is the host's word).

**Weapon lights.** Three spotlights are made with the session, before the first frame, and kept in the scene dark
(`friendTorches`, `src/net/remote.ts`): adding a light later recompiles every lit shader. A friend's is lit while the gun in their
hand has its `<gun>Light` mod, from their muzzle down their aim, with the viewmodel torch's own numbers.

**Sounds** are placed at the friend's muzzle and fade with distance as any world sound. A friend's gun report plays at 0.65 of its
level (`REPORT`). The rotary cannon has no report a round: its barrage loop runs from the friend's gun while rounds keep coming.

**Known limits.** The Bailiff body has no reload or stim clip: a short brace of the arms (`block`) stands in for both. The energy
blade is its hum, its zap, its light on what is near and its slashes; the blade model on the body is still the steel one. The
Trommel's spin-up whine before it fires is not sent. A friend's perk looks (a perk's tracer colour, its extra sound layer) are
not sent. A friend's muzzle flash within 3 m of the camera is lifted into the view scene, as an enemy's is (`docs/notes/fx.md`).
A stake or a bullet-kind round that stopped in a body on the shooter's screen flies on to the wall behind on a screen where
that body stands elsewhere (only explosive rounds are ended by number).

**Measured** (the events' own JSON, before the transport's envelope of about 30 bytes; `coop-fx-matrix.mjs` records it a case):

| Weapon | An event | A second, held |
|---|---:|---:|
| SMG | 78 B a round | 1.0 KB/s at 800 a minute |
| Pump shotgun | 112 B a pull (count, cone, seed) | 0.2 KB/s |
| Thresher | 122 B a shell | 0.6 KB/s at 5 a second |
| Deuce, both barrels or all four | 112 B | one event a pull |
| Trommel | 89 B a round | 2.2 KB/s at 25 a second |
| Lance rail | 96 B | |
| **Lance beam, held its whole second** | 101 B to start, 22 B to end | **0.12 KB for the beam** (its aim is the pose, which is sent anyway) |
| Lance ball, giant ball | 218 B, 176 B (start and end) | |
| Kiln | 88 B every 120 ms | 0.7 KB/s (was a `fire` a glob: 30 a second) |
| Rocket | 215 B (`fire` and `round`), and 58 B when it goes off | |
| Quiver salvo of four | 1.1 KB | |
| A sword swing | 127 B with its slash | |

**What the last pass added** (fix-hits, checklist C15):

- **Rounds into a corpse.** A friend's hitscan rounds mark the corpses on this screen as the player's own do
  (`Combat.hitCorpses` now runs under `watching` too). Bodies on the floor are each screen's own and marking one decides
  nothing, so this needs nothing on the wire.
- **Stakes.** A stake is numbered like an explosive round. A watcher's copy no longer stops in the first body it meets (that
  body may stand somewhere else on the shooter's screen, and the copy could not tell a kill, which lets the stake fly on,
  from a hit, which stops it): it flies on, and ends where the shooter says theirs stopped in a body (`loop`, kind `proj`).
- **The rotary cannon's barrels.** Its spin-up and run-down are told (`weapon:loop`, kind `whine`; on the wire `loop` `whine`
  with `on: 1` for the spin-up) and heard from the friend's gun.
- **Perk tracers.** A shot says the tracer a perk gives it (`fire.tc`: 1 Hellfire, 2 Bloodthirst, 3 Berserk), since the
  others do not know the shooter's perks; the watcher draws the round in that colour.
- **A friend dashing on a slow link.** A shot or a round was dropped if its origin was 7 m from where the host had the
  friend's body; a dash covers that in 0.27 s. The gate is now the hit claim's own allowance, `7 + 26 x (0.35 + ping)` m
  (`originSlack`: 16 m at no ping, 24 m at 300 ms).
- **Counts a second, each its own** (`PER_SECOND`): launches 80, landings 240, other loop ends 30, swing effects 60. They
  shared one count of 40, so a gun firing 20 explosive rounds a second ran it out with its launches and landings together
  and copies were never told where they ended. What is left out is counted (`RemoteFire.dropped`).

**Proofs.** `src/weapons/watch.test.ts` (the table; pellets from the seed landing on the shooter's spots; flechettes; a suppressor
by kit; a round through cover; Raufoss; the rail, the beam, the giant ball; rockets and stakes; the Kiln; swings; the pose's
bits), `src/net/world/remoteFire.test.ts` (the wire, the host's checks, sizes), and the three-page browser proof
`tools/scripts/coop-fx-matrix.mjs`: one player fires every weapon, load and special while a second stands beside them and a third
watches from across the room; on both watchers it compares the fx, decal, light and sound calls with the shooter's own, and where
things ended. Host firing, then a guest firing. 46 cases: the Lance's four shots and its charge; SMG plain, suppressed, akimbo and
with its light; Gimlet and its launcher; Harrow and API; Flail; pump, flechettes, choke; Thresher; Deuce one barrel, both, and the
quad's four; Rocket with and without its laser; a Quiver salvo; Sabot and Raufoss; Awl; autocannon and flak; katana, energy
blade, stab; Judge, Rivet, Ultramag suppressed, Autoraffica; Trommel and its 12 mm; Piledriver and Raufoss; Kiln; stakes and an
exploding bolt; a thrown grenade; a reload; a stim. Added by fix-hits (2026-11-19, clean link, host firing and guest firing, 511
checks, none failed): the knife, crowbar, shovel and baton; the Judge's fan, the Autoraffica's smart aim and Gun Kata (every
locked round arrives and ends where the shooter's ended); the Quiver's painted salvo; a stake that stops in a living body (as
many stand in the wall on a watcher's screen as on the shooter's); the rotary cannon's spin-up and run-down; a perk's tracer.
Harrow switch cases fire before the periodic kit check and verify the first suppressed and short-barrel shots on both
watchers. The reload cases check the SMG's tactical cues and both Harrow variants, including a slap 1.0935 s into the empty
reload. Rounds into a corpse: `watch.test.ts`, and in the browser `tools/scripts/coop-fixtail-small.mjs` (a body on the floor of every screen; one player puts an SMG burst through the spot where it lies on the *watcher's* screen, and the watcher's own `damageCorpse` is counted: 17 rounds into it with a guest shooting and the host watching, 17 with the host shooting and a guest watching, none before the trigger).

Run on 2026-11-18 (loopback transport, three pages; the machine was overloaded by other lanes' runs, so the pages made 1 to 12
frames a second: these runs prove what is drawn and where, not how smooth it is). Clean network: 90 of the 92 case-rounds passed
with every check (1,581 checks); the two that did not were the Trommel's barrage sound restarting when the shooter's page
hitched, fixed with the `spin` stop and passed on a re-run. `lag:120,jitter:40,loss:0.05`: 88 of 92; the four misses were a late
watcher having less of something that ends on the shooter's clock (a flak shell's trail rings, a bolt's beeps, a beam not yet
begun 350 ms in), which is what lag does; those checks now allow for it, but that re-run was not completed (the pages fell to
2 frames a second and a guest dropped). After the rebase onto the other lanes' work: 43 of 44 case-rounds of a 22-case subset,
the one miss a fixed spark count that a 2 fps page could not reach (now relative to the shooter's). Not run: four players,
real WebRTC (`COOP_NET=rtc`), and any mode but the Crucible.

**The Furrow's bayonet** (`src/weapons/bayonet.ts`, 2026-12-04). Each offensive swing is a
`weapon:fired` with a `swing` note from weapon `furrow`, sent as the ordinary `fire` event (`k: 'swing'`, `snd` from the swing,
`heavy` for the drive, heavy cut, charge and downward stab): the watcher plays the swing on the friend's body and its sound from them. The
charge also sends the katana dash's two `mfx` rows through a `MeleeShow` (the streaks and `blade_dash`). A guest's blow is a hit
claim, source `furrow`, type `slash`, and **the host checks it as a blade, not as the rifle's round** (`net/authority.ts`
`bladeKind`, `BLADE`): the cuts carry `bayonetHook` or `bayonetHeavyHook`, and the drive carries `bayonetDrive`. For other
blows a head is the downward stab, a pierce the lunge, else the jab; the man must be within that blow's reach of the claim's eye (both jabs bounded at 2.36 m, lunge 2.46 m with the long barrel's 0.16,
the downward stab the stomp's 4.2 m) plus half his height, `BLADE_SLACK` 1 m (a snapshot's lag, a lunge frame of eye travel)
and his own speed over the round trip, measured to the host's body only (a man who is down gets 2.5 m more for his ragdoll,
which lies its own way on each screen, `BLADE_RAGDOLL`; a gun's "anywhere he has been" allowance is not used); one target per shot id except the cuts, which take up to three distinct targets of the same swing; each kind no faster than it can be made (1.5 times its
pace, three at once); and its damage (capped at the kind's damage times the perks' cap, 6) and pierce (set, or taken off) are
the kind's, whatever the claim said; no head multiplier rides on it (`headshotMult` 1: a head is a body to the blade). So a guest's charge goes through a plate on the host as it does alone, and a stab cannot.
Carrying and pinning the body are the lunger's own screen only (as the Gaff's skewered bodies are); others see the body thrown
by the hit. **A guest's guess of the kill:** a guest is told a man's death by the host, and only the host's kill confirms one: the
guest's own prediction (`killSoon`) is a guess like any other. For the 600 blade it also guesses from its copy of his health
(dead if the blow is at least his health). Once the corpse is in hand it stays there even if the enemy object is reused. The guess
keeps the charge riding on, as alone. `RUN THROUGH` is said at once only when the guess is near-certain (his health at most half
the blow) or the kill is told; otherwise when the host's kill arrives. At withdrawal or after 0.25 s without confirmation, the
guess is dropped: the carry lets go, the charge (if still running) stops on him as on a survivor, and it no longer counts as a
kill. Hit-stop does nothing in co-op, as everywhere. The stab is no
shot to anyone counting shots (`bladeNotShot`), including `crowd.ts`'s count for the villain. **Known limits:** the wind-up
pose is not shown on the friend's body, and the bayonet is not on the third-person rifle prop. Proofs: matrix cases
`furrow-stab` and `furrow-charge`, and `FB_DO=guest tools/scripts/furrow-bayonet.mjs` (two pages, loopback, Endless Humans: a
guest's charge kills a Trooper on the host and takes off a plated Warden on the host what the host's own charge takes off).

**The katana's guard and cuts** (2026-12-05, `docs/proposals/katana-animation.md`). One new pose bit, `DOING.guard` (64, on the end
of `Pose.flags`, `net/pose.ts`), set while the guard is up (`WeaponSystem.guarding`, sent by `world/remoteFire.ts` `doing()`): the
friend's body holds both hands and the blade up before the face (`Shooter.guard`, the animator's own `guard()`, renewed each pose
for 0.2 s, so one lost pose does not drop it), and `katana_guard_raise` is heard from them as it comes up. Each shot the guard
cuts is a new `melee:fx` kind, `deflect` (`a` the cut point, `b` the shot's way, `x` 1 for a parry, `l` the sound), told by
`MeleeShow.deflect`: the watcher draws the sparks and the two halves there (`deflectFx`) and plays the block's or parry's sound
there. A parry's returned shot is a player ray as before. The first contact of each katana swing is also told as a `sound`
row (heard from the swinger); a kill that cuts a body in two is heard from gore's `slice` on every screen
(`katana_slice_kill`). The energy blade's swing is `katana_energy_swing` with the steel low under it, its hum
`katana_energy_hum`. Matrix rows `sword`, `sword-energy`, `sword-stab` and the new `sword-guard` (five shots cut while the guard
is up): all pass, host and guest firing, 80 s for the four (`FX_ONLY=sword`). **A stab's kill held on the blade, and its pull-out** (2026-12-05, `melee/stabSink.ts`): two more `melee:fx` kinds. `hold` (`a` the wound, `b` the blade's line), sent by `MeleeShow.held` when the swinger's hold starts (host or solo: on the strike that killed; a guest: when the host's kill reaches it): each watcher's `StabHold` takes the first dead body on that line on its own screen (`gore.raycastCorpses`, from 1.2 m back along it, 2.4 m long; the host's kill may arrive later, so it keeps looking) and carries it by the part the line meets along the friend's pose line until `pull` or 0.5 s. `pull` (`a` the wound, `b` back along the blade, `y` 1 on a kill), sent by `MeleeShow.pull` at the pull-out in place of the old `sound` row: the watcher draws the same blood jet and `bloodHit` and plays `exec_knife_rip` at the wound (`pullFx`, shared with the swinger), and throws its held body off the blade toward the friend. Counters `WATCHED.stabHolds`, `stabHeld` (frames a body was held), `pulls`. Matrix row `sword-stab-kill` (one 1-health husk 2.6 m out, `dummyAt`, `frail`): the shooter's jet and tear, the hold arrived, held 6 to 7 frames, the pull-out arrived, the jet seen and the tear heard once, on both watchers, host and guest firing. The matrix counts `bloodJet` now. **A cut shot's tracer ends at the cut on every screen** (2026-12-05): the host's `enemyRay` (`world/enemyFire.ts`) ends a shot at
a guarding player's cut point before sending it: its own guard as `Combat.enemyRay` asks it, a teammate's from their pose (the
guard bit, the katana in hand, `guardCovers` for the cone, `cutFrom` on the line from the shooter to their eye, the line their own
`hurtIn` cuts on). A guest whose own guard takes a shot that ends at it re-ends it at its own cut point. Matrix row
`sword-guard-net` fires the shots from the host's enemy code, so they go the real way: every screen's tracer ends on the cut
(0.000 m, both rounds); with the fix off it fails (0.63 to 0.70 m, in the body).

## The shared world: pods, dropped guns, things that break (overhaul lane "world-a", 2026-11-18)

Owner decision 4: everything is shared. One supply pod, guns on the ground that anyone can take, and one set of barrels, windows
and props. The host decides each of them; every screen draws its own copy.

| File | What |
|---|---|
| `src/progression/pickups/pods.ts` | The pods and every rule about them, solo and co-op |
| `src/net/world/pods.ts` | Carries the pods' news (`pod`) |
| `src/weapons/dropped.ts` | Guns on the ground and every rule about them |
| `src/net/world/guns.ts` | Carries their news (`gun`) |
| `src/world/objects.ts`, `src/world/breakables.ts` | Barrels, tanks and props; `PropLink` is what they need of the wire |
| `src/net/world/props.ts` | That wire (`prop`): hits, breaks, chairs, the late guest's state, the machinery clock |
| `src/net/world.ts` | `catchUp(id)`: pods, guns and props for a guest whose world has just come up; `worldsync` |
| `src/net/world/sharedkit.ts` | Test kit: a host and guests over a mocked relay, on stub games or real ones (`makeRange`) |
| `tools/scripts/coop-world-pods.mjs`, `coop-world-drops.mjs`, `coop-world-props.mjs` | The browser proofs |

### A guest that arrives late

"Late" is any guest whose world comes up after something happened: it was still loading the map, it joined mid-match, or it
came back. Events are dropped until a guest's world has begun, so each of those would miss a pod, a gun or a broken window.
(2026-11-19: the triggers are now the session's arrival word and, as its spare, `worldsync`; see "Hooks for the other lanes".)
Two triggers cover it, on purpose both: the guest sends `{ t: 'worldsync' }` the moment its world begins, and the host also runs the
same catch-up on that guest's first card (`team.onArrived`). The catch-up sends every pod out (with its age), every gun lying
(with its age), and the world's broken state. Everything is keyed by a number and applied once, so being told twice is harmless.
Each of the three parts runs on its own: one that throws does not cost the guest the others.

### Supply pods and weapon caches

- **One pod.** The host calls it (`DropPods.call`) and sends `{ t: 'pod', op: 'call', id, at, yaw, age, supply }`. A guest never calls
  its own (`onWaveClear` and `call` do nothing on a guest; a mission's mirrored cache op is a no-op there too) and flies the
  host's from the same spot, turned the same way. The spot is picked from the middle of every player in the world, 25 to 110 m
  out, so it is a fair run for all.
- **One clock.** In co-op the pods run on the wall clock: the game's `realDt` is capped at 50 ms a frame, and a page that hitched
  would fly its pod late for good. A guest's pod is behind the host's only by the message's delay.
  **Under the team's slow-mo a pod and a dropped gun keep full speed, and that is what single player does** (checked for the
  review's finding 8, 2026-11-19): alone they are stepped on the real clock (`progression/index.ts` `pods.update(realDt)`,
  `Weapons.ts` `dropped.update(realDt)`, as on `dev` before the overhaul), so SLOWMO, Focus and Time Warp have never slowed a
  pod's fall or a gun's drop. The wall clock is that same real time, the same on every page. Putting them on the shared world
  clock would make co-op the one place a pod falls slowly, so they stay (`world/pods.test.ts`, "under the team's slow-mo").
- **One blast.** The pod lands once, on the host. A guest skips `combat.explode` in `land()`: its own would hit the enemies again and
  be mirrored back to everyone (the "three unexplained blasts" of the audit). The host's landing reaches a guest as the usual
  explosion (`boom`) at the moment its own copy touches down.
- **Each player's own shop.** E at the open pod opens that player's own Procurement: own credits, own unlocks, own purchases.
- **Ends on the host's word.** The host retires the pod when its break ends and sends `gone`. A guest's own copy of the waves cannot
  end it (that was the race of audit A5); only if the host's word never comes does a guest drop it, 10 s after its own break ended.
- **The race (audit A5), fixed twice over.** Both wave directors (`enemies/waves.ts`, `enemies/outpost/waves.ts`) enter the break before
  they announce `wave:clear`. The `wave` event carries `phase` and `next`, and `Team.followPhase` sets them on the guest before
  replaying the event; a clear is always the break, whatever the director said (Outpost Defense's still announces first).
- **Weapon caches** (missions, and `?shop=0`): the same shared pod. Each player who walks in gets their own share once: the next gun
  their own arsenal is due, or the full resupply. The pod stays for the others, unmarked for whoever has taken, until every
  player in the match has had theirs or its 90 s run out; the host says when (`took` from a guest, `gone` to all). Nobody can take
  another's share.
- **Ordinary pickups stay each player's own** (ammo, stims, armour, the mega items, power-up capsules, kill drops), as the lead
  decided. Checked for anything visibly wrong in co-op: each browser lays out and marks only its own, a pickup one player
  takes was never on another's screen, and a mission's handed-out pickups are mirrored to every player as their own copy. Nothing
  was changed.

### Dropped guns

A drop is how players share guns. It carries the gun's mods (held and fitted), its magazine and its reserve.

- **Where it lies.** `settle()`: 1.3 m ahead of the feet, stopped 0.4 m short of a wall in the way, then down to the floor under that
  point (up to 80 m: off a ledge it falls and lies below). The fall is drawn (`fall` metres, the same gravity as the old 0.35 s
  throw). On level open ground a solo drop is exactly where and how it was.
- **Seen.** In co-op every drop has a 7 m column of light and a ring on the ground once it has landed, and the feed says "NAME
  dropped a GUN". The prompt reads "[E] Take GUN (from NAME)".
- **Taken on purpose.** In co-op a gun is taken only with E. Walking over one takes it only solo, as before. (Decision: a gun on
  the ground may be a gift for someone else; with auto-take the nearest player hoovers it up.)
- **Two players at once.** The host gives it to the first `take` it hears (`give` to them, `gone` to all with the taker's name). The
  other's screen says "NAME got to the GUN first". The host's own E is settled on the host's frame like anyone's.
- **A guest's drop is never lost** (audit-play W2). It lies on the guest's own screen at once, unnumbered, and goes to the host with a
  request number (`drop`, `q`). The host numbers it and tells everyone (`add` with `q` and the dropper's `slot`); the guest's own
  drop takes the number. If the host refuses it (`back`), or says nothing for 4 s, the gun returns to the guest's hands with a
  feed line. A number that arrives after that is withdrawn (`void`), so there is never a second gun.
- **Whose drop** is by roster slot, not by callsign.
- **Host's checks:** a real gun with only its own mods and rounds it could carry (`cleanKit`); the resting spot within 8 m of the
  guest's body on the host's screen, else its feet; a take within 10.2 m; at most 24 guns lying (the oldest goes).
- **Logged, on a dev page only.** Every gun message is `console.info`'d on both sides as `[coop gun] ...` (audit E11), and the pods' as `[coop pod]`; the built site logs neither (`DEV_TOOLS`).
- 150 s on the ground, on the host's clock; a late guest gets each gun with its age.

### Barrels, tanks and props

- **By number.** The map is built from one seed, so `explosives[i]` and `props[i]` are the same thing on every screen (the proofs
  compare the lists). `set` is `'x'` (explosive) or `'b'` (breakable prop).
- **A guest's hit** goes to the host: `hit` (added up per target and gun, one message a frame) and `blast` (its own explosions).
  What its own hit breaks, it breaks at once on its own screen: a guess. The host applies the same damage to its own copy and
  sends `break`, which every other screen draws with the same pieces and which confirms the guess. A guess not confirmed in
  2.5 s asks for the host's state (`ask`), which stands the thing up again.
- **A barrel goes off once.** On a guest a barrel or an exploding prop is only drawn: no `world:explosion`, so no damage to enemies
  from there (that was audit-play W1, the barrel used twice), no chain, no wear on walls. The host's copy does all of that, as the
  doing of the guest who set it off (`credit.as`, carried down the chain), so kills go to the right player.
- **Everyone in reach feels it** (audit-play E7). Each player's own game works out what a world blast does to that player from
  where they really stand: damage, push and shake, through a blast marked `playerOnly` (`Combat` skips enemies, vehicles and the
  world for it). That includes the player who shot the barrel, and teammates standing beside it: a barrel is the world's, not a
  player's weapon. (Decision; see the owner question in the overhaul log.)
- **Movement** can send a chair tumbling or break a monitor or plant during a dash or slide. A guest predicts the contact and
  sends `bump`. The host checks the distance, prop, speed and player state before applying the same rules. The guest suppresses
  the repeat impact when the host confirms the throw (`knock`, up to 90 per second). Every screen takes the final pose from `rest`.
  Teammates stir loose debris locally using the distance their visible bodies travel and how hard they land.
- **Partial glass breaks** use `holes` in live `pane` events and late-join `state` snapshots. A numeric key selects a prop and a string selects structural glass. The local impact coordinates, radius and entry side reproduce the same opening on each screen. Guest shots on a pane carry their individual hit positions so two distinct hits can break it in stages.
- **Furniture parts** ride `break` and `state` as `f`: one number a part, `id * 4 + mode` (0 open or leaking, 1 hung, 2 down, 3 gone),
  up to 128 a message. A guest's hit names the part; it predicts what it breaks, and `ask` puts a wrong guess back.
- **Facing** (`op: 'face'`): the host sends each changed tile as its number and its 225 missing cells in 57 hex characters. A guest chips its
  own hits at once and lays the host's cells on top. A late guest gets every damaged tile, and lies the fallen parts where the host's fell, without a sound.
- **Street trees** (`op: 'tree'`, and `trees` in `state`; `world/trees.ts` `row`): a row of numbers for each tree that changed: standing,
  falling or down, alight, which way and where it is cut, its lean, its lost boughs and its lost leaves as bits. A guest's rounds thin
  a crown on its own screen at once; its hits on a trunk or bough go to the host as set `'t'`. The host alone decides a lost bough, a snap and
  a fire, and each guest then runs the same fall. A late guest finds the trees as they lie.
- **Structural glass** uses the cluster and node IDs. A guest sends `pane` for contact or a direct hit. The host checks the hit
  against the oriented pane and applies area damage from the existing `blast` event. The host groups up to 64 broken panes
  per message. Predictions let the player cross immediately. An unconfirmed break triggers the same state request as a prop.
- **Cars** (the Office, `src/world/cars.ts`). A guest's hit goes as set `c` with where it landed, and marks the car at once on its own screen.
  The host alone decides stage, parts, place and the explosion, and sends rows (`op: 'car'`, 17 numbers a car, at most ten times a second,
  changed cars only). A guest draws the explosion and feels it, but its copy hurts nobody else. A late guest gets every damaged car in
  `state`. **Not the same on every screen:** where a panel that flew off comes to rest, and, for a late guest, the bullet holes made before
  it came. A car rolling into a guest does not hurt them.
- **The window cleaners' platforms** (the Office, `src/world/cradles.ts`) go the same way: a guest's hit is set `g`, the host decides which cable
  or arm goes and sends rows (`op: 'cradle'`, 12 numbers a platform: arms, cables, place). A guest moves its copy to the row and folds the rail
  by itself; a late guest gets every damaged one in `state`. **Not the same on every screen:** the loose cables and a fallen arm.
- **Barrels come back** on the host's clock only (`restore`), and never within 20 m of any player.
- **A late guest** silently applies the host's `state` for missing explosives, broken props, structural glass and moved chairs.
- **The map's machinery.** Crushers, live plates and gantries are a function of the world clock; a guest adds `clockSkew` so they are
  in the host's phase (`clock`, every 2 s; eased, or snapped past 0.75 s). The reactor's state is set by the host's waves and
  rides the same message.
- **Host's checks:** a living sender whose body is in the world, a target within 450 m, an amount capped at 5,000, 300 hits and 40
  blasts a second per guest.
- **Not this lane's:** walls, gates and shacks (`world/structures.ts`) are lane world-b's. A guest's blast is applied on the host to
  barrels and props only.

Checked and left alone in `src/world/`: mission doors (mirrored by `mission.ts`), jump pads and launch ramps (each player's own
trigger), hazards (each player's own damage), nav blocks (the host's AI only).

### Verification

Unit: `src/net/world/pods.test.ts` (9), `src/weapons/dropped.test.ts` (9), `src/net/world/props.test.ts` (10), and the older
`handover.test.ts` and `progression/pickups/pods.test.ts` unchanged.

Browser, each asserting on every page (`node tools/shot.mjs --port <port> --script tools/scripts/<name>.mjs ...`, options in each
file's header): `coop-world-pods.mjs`, `coop-world-drops.mjs`, `coop-world-props.mjs`, `coop-world-cache.mjs`,
`coop-office-cars.mjs`.

Runs of 2026-11-18, loopback transport, on a machine loaded by eleven other agents (load average 60 to 90, so frame rates and
waits are worse than a quiet machine's). "Bad network" is the game's simulator at `lag:120,jitter:40,loss:0.05` on every page.
"+ late" is a third page that joins mid-match.

| Proof | Mode and map | Pages | Network | Checks passed |
|---|---|---|---|---|
| pods | Crucible | 2 + late | clean | 16 of 16 |
| pods | Crucible | 3 | clean | 14 of 14 |
| pods | Crucible | 2 + late | bad | 16 of 16 |
| pods | Endless Humans, Office | 2 + late | clean | 16 of 16 |
| pods | Endless Humans, Office | 3 | bad | 14 of 14 |
| cache | Mission 1 | 2 | clean | 9 of 9 |
| props (barrels) | Crucible | 2 + late | clean | 14 of 14 |
| props (barrels) | Crucible | 2 + late | bad | 14 of 14 |
| props (windows, monitors, the tank) | Crucible, Office | 2 + late | clean | 16 of 16 |
| props (windows, monitors, the tank) | Crucible, Office | 2 + late | bad | 16 of 16 |
| drops | Crucible | 3 | clean | 17 of 17 (before the last steps were added to the script) |
| drops | Crucible | 2 + a guest still loading | clean | 21 of 21 |
| drops | Crucible | 3 | bad | 18 of 18 |

Numbers from those runs. Pods: each page's pod within 26 to 52 ms of the true clock since its call; the pages' pods began to fall,
landed and opened 12 to 46 ms apart on a clean network and 242 to 280 ms apart on the bad one (the simulated delay itself).
Windows: the shooter's own screen broke the pane 42 to 164 ms after the first round was fired (its own guess); the other pages
within about 115 ms of that. Barrels: one explosion drawn per barrel that went off on every page, `world:explosion` raised on
the host only (3, 0 and 2, 0 in the two-page runs), the guest's game sent 0 damage claims, the guest who shot from 5 m lost
health and the host 22 m away lost none. Host refused 0 of the guests' hits.

Not run: four pages and real WebRTC (`COOP_NET=rtc`), under the lead's limit of three pages and one browser a lane.

## The team's rules (overhaul lane "team", 2026-11-18)

What it means to play as a team: how a run ends, who gets up when, the break between waves, what a player keeps across a drop,
who is paid for what, and the HUD that says so. Co-op only: single player's endings, break and shop are untouched. Code:
`src/net/team.ts` (lives, endings, seats), `teamBreak.ts`, `kit.ts`, `marks.ts`, `world/credit.ts`, `coopHud.ts`.

### Endings

A co-op run ends in exactly one way: the host calls `team.finish(how)`, which sends `over { how, cards, wave }`, and every screen
puts up the team board. No page ever shows the solo "Run over" or "Mission complete" screen, and the host's game never enters the
`gameover` state, so the host's world keeps running under the board.

| Ending | What triggers it on the host | Headline |
|---|---|---|
| `wipe` | Nobody who is in the world is up (and, in a mission, there is no checkpoint to go back to) | TEAM WIPED |
| `fulfilled` | Endless Humans: the Commander is dead. `Hud.fulfilled()` calls it once his last words are read; if they never finish, the team calls it itself after 25 s | CONTRACT FULFILLED |
| `mission` | `campaign:complete` | MISSION COMPLETE |

- **The board** (`coopHud.showEnd`) sits over everything (`Hud.teamBoard`): the co-op "paused" state lets the mouse go and never
  stops the clock. Buttons: a guest has **Back to lobby** (steps out alone); the host has **Back to lobby (everyone)** and **Start
  again** (`CoopSession.playAgain`: everyone lands on the lobby page and the same mode starts at once, each on their gun). Arrow
  keys pick, Enter presses. After `END_SECONDS` = 20 s the host's page takes everyone back to the lobby.
- Only players **whose world is up** count for the wipe (`present()`): not someone still loading or on the lobby page. A guest
  who arrives after the run ended is sent the board at once.
- **A dropped connection is not a wipe on that frame.** A player who was on their feet when their line dropped still counts as
  up for `LOST_UP_MS` = 10 s (the session keeps the seat 60 s and they are usually back in a few); once their line answers again
  they get at least `LOST_BACK_MS` = 5 s more to arrive. Not back by then, the wipe rules apply. Someone who was already down
  holds nothing off, and a deliberate leave is not a lost seat. (Before, the last one standing losing their link for a second
  ended the run.)
- A host that is gone for good is the session's own board ("The life of a session", Host loss).

### Lives

- Down at 0 health, 30 s to bleed out (`BLEED_MS`), revived by a teammate's held E: as stage 3.
- **Everyone dead or down gets up when the wave is cleared**, before the wave's pay and pod go out, and again as the next wave
  starts (for someone who fell during the break). In a mission the dead wait for a checkpoint, and are told so ("back at the
  checkpoint", never "next wave").
- The bleed clock never counts a stalled host: a host frame longer than 250 ms gives the excess back to every downed player. A
  player whose connection has dropped does not bleed at all until they are back.
- Perks are still lost on going down (lead's decision).

### The break and the ready vote (`teamBreak.ts`)

- **45 s** after a cleared wave (`TEAM_BREAK`), **60 s** before a boss wave (`BOSS_BREAK`: the Crucible's boss waves by the host's
  rules, Endless Humans' wave 10). The host sets it as the break begins, so the clock that goes out with the wave's news is the
  team's. The first countdown of a run is not a break.
- **The next-wave key (L) is a vote.** A guest's key sends `ready`; the host's own key is a vote like anyone's. When **every living
  player in the world** has voted the break drops to its last 3 s (`CUT_TO`). One player alone never cuts another's shopping; the
  dead never hold the team up; a player in the shop can vote from the shop screen; a voter who leaves stops counting.
- Every screen is told with `vote { ready: slots, need, by }`: the chip under the teammates strip reads `NEXT WAVE IN 36 s · 1/2
  READY · [L] READY UP` (or `YOU ARE READY`), teammates who are ready carry READY on the strip, and the feed says who ("GUEST-TWO is
  ready (1/2)", then "EVERYONE READY · next wave in 3").
- **The shop screen tells the truth** in co-op: "Break. Wave 6 in 12 s. The clock is running: 1/2 ready. L: ready up." It counts
  down live, and when the wave starts it says so and shuts itself, once a wave has been running under it for 0.75 s (`SHUT_AFTER`:
  a guest hears of the waves from the wave's own event and from snapshots, and the two may disagree for a moment). Single player
  still reads "when you leave", because there the run does wait.
- In co-op the solo shortcuts that ended a break for everyone are off: the Crucible shop's and Outpost Defense's L, and skipping
  the Commander's briefing (which now only shuts him up).

### Seats: dropping out and coming back

The host keeps, for every guest, under the lobby's **seat** (one per browser, the same through reloads and reconnects):

| Kept | From | Given back |
|---|---|---|
| The purse: credits, score, kills (and health and armour) | The guest's 4 Hz card, once that guest says its seat is settled (`ok`) | `restore` on arrival |
| The kit (`kit.ts`): every gun with its mods and rounds, the gun in hand, grenades, stims, implants and slots, brain chips and slots, call-ins held, the combo, headshots | `kit`, sent by the guest when it has changed, at most every 2 s (`KIT_MS`) | `restore { kit }`, put back through the game's own calls (`applyKit`) |
| Whether they left dead or down | The host's own life for them | `restore { dead }` |

- A guest's world coming up (its first card) always gets one `restore`, empty for a new player. Until it has applied it, the guest's
  cards do not say `ok` and its kit is not sent, so a fresh page's zeros can never overwrite what the host is keeping.
- **A rejoin is not a free revive.** Someone who left dead or down comes back dead and gets up at the team's next respawn. If the
  team respawned while they were away, they come back alive.
- The kit is cleaned on the host (`cleanKit`: known guns, mods, implants, chips and call-ins only, every number bounded) and again
  on the guest before it is applied.
- **Money owed follows the seat** (`team.payee`): a prisoner's bounty for a captor who reloaded goes to their new page; for one who
  is out, it waits in their purse.
- **A late joiner** (and every arrival) gets `sync { wave, phase, left, rest, custom, ready, need, back? }`: the banner the others had
  ("WAVE 4 · in progress · you joined late", or the break's "WAVE 4 CLEAR · wave 5 in 31 s"), the break's clock and the vote as
  they stand, and the custom-rules line. The break's pod reaches them through the shared world's own catch-up (`world/pods.ts`).

### The rules of the run are the host's (lane "fix-tail", 2026-11-19)

The world is the host's, so everything a page reads off "the rules of the run" must be the host's. A guest's page used to
work several of them out for itself, from its own wave number (its manager never left wave 1), its own saved Crucible rules
and its own Commander (who fields nothing). fix-hits found the first symptom (a copy's limb pools); this is the whole list.

| What a guest read from its own page | What showed | Now |
|---|---|---|
| **Its own saved Crucible rules** (`contracts/crucible.ts`: health, damage, helmets, start wave, sizes, types, bosses) | A guest with custom rules of its own built its copies with them and its HUD said "unranked" in a standard run; the host's custom rules reached a guest only as a feed line | The host's rules cross in `sync` (`rules`: what differs from the standard game, `diffRules`; every field put on its grid and in range by `sanitizeRules`). A guest plays the standard game from the moment its team is built (`adoptRules(DEFAULT_RULES)`), then the host's; never stored, and its own are untouched for its next run alone. `EnemyManager.tune` sets the numbers every copy is made with, `Waves.adopt` the run's rules, and both are set again when the guest's own run starts (`run:start`: its click to deploy can come after the host's word). In every other mode a guest's manager is left alone, as the host's is (only the Crucible's game sets it from the rules) |
| **The wave enemies are scaled for** (`EnemyManager.wave`, +8.5 % health and +5 % damage a wave) | Every copy was made at wave 1: health came right from the host's state, the rest did not | A guest's manager follows the wave in every snapshot chunk's header (`Replicas`, before the chunk's records are read), in the survival modes. In a mission the host scales by a threat level that is not a wave: left, because every number of a copy that shows comes from the host's records there |
| **How many enemies are left** (`EnemyManager.remaining`: alive, plus the wave's queue, less the prisoners) | A guest has no queue and no prisoners: its HUD counted only the copies alive (8 where the host said 31), and its minimap "revealed the last few" with dozens still to come | The host's count beyond its enemies alive goes with the cards four times a second (`team { more }`); a guest adds it to the copies alive on its own screen (`hostMore`) |
| **A copy's armour plates** (a plate is a share of the body's health when it is fitted) | Cut from the guest's idea of his health: a helmet came off under fewer or more rounds than the host's | Scaled with the limb pools when the copy is fitted to the host's health (`fitReplicaHealth`) |
| **A soldier's rank** (rolled on each page; toughness multiplies health *after* the limb pools are cut) | Limb pools 15 to 35 % too strong or too weak on a copy whose rank the guest rolled differently | Put right when the host says his rank (`who`, `rerankReplica`) |
| **What each man wears** (`commander/props.ts`: the jammer's whip antenna, the radio man's mast, the spotter's designator, a hider's foil, a rigged casualty's vest, a raised grenade, a dead man's switch, the elite's visor, the Commander's cap; and the "helmets" answer's heavy helmet, three times the plate) | A guest dressed its copies by its own roll of their rank and its own Commander: no tell was on the right man, and most were on nobody. These are the tells the design promises for every one of the villain's answers | The host says each man's gear in his `who` row (a tenth number: `Commander.gearOf`, the props as bits and `GEAR_HEAVY`), and says it again when it changes; a guest dresses the copy by it (`Commander.wear`, `Props.dress`) and fits nothing of its own |
| The wave number, the phase, the break clock | Already the host's (every chunk, and the wave's own events) | Unchanged |
| What the shop has released (`lockWave`, `cleared`) | Already the host's wave; the contract is the match's | Unchanged; proven below |
| Prices, kill pay, wave pay, streak thresholds, score | Fixed tables, and paid on the host's events (`wave`, `kill`) | Unchanged |
| The damage a guest takes | The host's (`hurt`) | Unchanged; a copy's own multiplier now agrees with it |
| Kill prediction's sums | A copy's health and limb pools are the host's; armour, a shield, a ward, frost and a man with anatomy are never predicted | Unchanged; the plates and ranks above make the copy's numbers the host's where it is |
| Outpost Defense | The fort, its prices and its purchases are the host's (`fort.ts`); the loadout is each player's | Unchanged |
| "Titan inbound" on the wave banner | Already the host's (`wave { titan }`) | Unchanged |

Not done: a mission's threat level on a guest (above); a copy made part-way through a fight has whole plates where the host's
are worn (the state says which plates are on, not how worn each is).

**Proof:** `tools/scripts/coop-fixtail-rules.mjs`. The Crucible: the host's saved rules are custom (enemy health 200 %,
damage 150 %, helmets from wave 1, Gunners from wave 1) and the guest's own saved rules are different again (health 50 %,
damage 400 %, no helmets, start on wave 7, triple size). On wave 1 and on wave 21 the same eight enemies stand in front of
both, with 23 more "to come" on the host, and every number is read on both pages; then a third player joins on wave 21.

| | Host | Guest | Late joiner |
|---|---|---|---|
| Wave 1: a Husk's health, what it hits for | 100, x1.50 | 100, x1.50 | |
| Wave 1: a Gunner's helmet (health 180) | 54 | 54, worn | |
| Wave 1: a Brute's six plates | 78, 72.8, 57.2, 36.4, 36.4, 41.6 | the same | |
| Wave 21: a Husk's health, what it hits for | 270, x3.00 | 270, x3.00 | 270, x3.00 |
| Wave 21: a Brute's health and armour | 1,404 and 870.48 | the same | the same |
| Enemies left, on the HUD | 31 | 31 | 31 |
| The shop: last wave cleared, rows locked (wave 1; wave 21) | 0, 82; 20, 0 | the same | 20, 0 |
| Rules in play, the unranked tag | 200 / 150 / 1, unranked | the same, and none of its own | the same |

75 of 75 checks on a clean link and 75 of 75 under `lag:120,jitter:40,loss:0.05`. Endless Humans (`RULES_PART=humans`):
with the Commander fielding heavy helmets and one man made the sonar jammer after he was in the field, every man's gear,
helmet plate, armour, health, limb pools and rank are the host's on the guest: 36 of 36, clean and under the same bad
network. The first runs of this proof failed three ways, each a real mistake in the first version of the fix and each
fixed: the guest's enemy numbers were put back to the standard game's by its own run starting after the host's word; a
guest's waves are never set up, so setting the numbers through them threw; and the limb pools of a copy whose rank the
guest had rolled differently. Unit: `team.test.ts` (the rules cross, are cleaned, are set again at run start; the count),
`crucible.test.ts`, `damage.coop.test.ts` (plates, ranks, the wave, the count), `replicas.test.ts`, `moves.test.ts` and
`commander/gear.test.ts` (gear).

### Kill credit and rewards (`world/credit.ts`)

The host decides who did each piece of damage. A kill belongs to, in order: the guest whose claim is being applied; the player
whose delayed work is running (a chain blast queued by their hit: `Combat`'s queue notes `crediting` and runs under `creditAs`);
nobody, for a garrison ally's; the last player to hurt that enemy within 30 s (`LINGER_MS`) when no player's hand was on what
killed it; the host otherwise. The host's own hits are remembered as a guest's are, so a guest's one hit minutes ago never takes
the host's airstrike kill.

Which rule a death falls under is read off its damage source by one table, `creditRule` (`credit.ts`):

| Rule | Sources | Whose kill |
|---|---|---|
| `player` | every weapon id, `grenade`, `sword…`, `slam`, `gib`, `kick`, `stomp`, `barrel`, the call-ins (`airstrike`, `warthog`, `chopper…`, `door_gun…`, `gunship…`, `orbital`, `ac130…`, `black_sun`, `nuke`, `sentry`, `drop_pod`, `frame…`, `mech`, `harrow_…`, `attack…`), the perks (`chain…`, `skyfall`, `frost…`, `rigged`, `deadman`, `vampire`, `overdrive`), `emplacement`, `mounted`, `turret`, the cheat panel's `lab` | the player acting: the claim's guest, the queued blast's owner, else the host |
| `ally` | `ally_…` (the garrison, the Defense mortar teams) | nobody |
| `linger` | time: `bleed`, `burn`; the map: `lava`, `crusher`, `electric`, `fell`, `hazard`; other enemies: every enemy id (a blast, a rocket), `trample`, `crash` (a drone coming down), `titan_death`, `frag`, `flashbang`, `smoke`, `manpads`, `mortar`, `tank_cannon`, `enemy_emplacement`, `vehicle_ram`, `wreck…`, `vehicle_blast`; the villain's devices: `mine`, `tripwire`, `claymore`, `snare` | the last player to hurt it in the last 30 s, else the host |

- **A burn's source is `burn`** (`EnemyManager.updateBurn`). The table once matched a made-up `fire`, so a guest's kills by the
  Kiln, napalm, API rounds, the orbital beam and white phosphorus went to the host, and each burn tick (four a second) also
  handed a later bleed to the host. A hit from a `linger` source never changes who hurt the enemy last.
- **Whose fire it is** is noted when it is lit, not only when it hurts: a guest's `status` claim is applied as that guest
  (`claims.ts` sets `applying` round `afflict`), the host's own `afflict` notes the host (`credit.lit`), and fire that spreads
  from one enemy to the next keeps the first fire's owner (`credit.spread`, from `updateBurn`).
- **A source the table does not name** is counted as the host's own, kept in `world.creditUnknown` and written to the console
  once. `credit.test.ts` reads the game's code for every source name written in it (`source: '…'`, `statusDamage(e, '…')`,
  `killAll('…')`, `…_SOURCE = '…'`, a device's `cause`) and fails on one with no rule, so a new source cannot fall through to
  "the host's" unseen. The same file kills with the real status tick of the real `EnemyManager` (burning, bleeding, fire that
  spreads), not with a made-up event.

- Each player's own browser pays, scores and grants only what they did (`notMine`), as before.
- Rewards the host's world raises for a guest's doing are not paid on the host and go to that guest as `award`: a wound's bonus
  (`score`), an execution (`executed`: the guest's own browser scores it and grants Geneva), a BACK SHOT label (`label`).
- Every kill is announced on every screen as the game event `coop:kill { by, id, boss, head }`: the host's from its own
  `enemy:killed`, a guest's from the `kill` it already receives. Nothing new on the wire for the kill feed.

### Told to the team

- **Cheats:** a player's card carries `cheats`. The first card that says so puts "NAME has cheats on · unranked" in every feed and
  the lobby chat, and CHEATS on the strip and both boards. In the lobby, before a match, the list tags them too ("Cheats on ·
  unranked": `LobbyPlayer.cheats`, sent with the player's `set`; `CoopScreen` tells the lobby from `core/cheats.ts`).
- **Custom rules:** when the host plays the Crucible on its own saved rules every player gets "HOST'S CUSTOM RULES APPLY · unranked"
  as they arrive, and a boss wave's banner names the host's boss (`wave { titan }`), not what the guest's own saved rules say.
- **In a menu:** a player standing in the Esc menu, a shop or the loadout shows IN A MENU on the strip, SHOPPING during a break.
- **Pause menu:** the host's "End match (all to lobby)" asks first (a second press within 4 s). In a mission a guest has no
  checkpoint item; the host's reads "Checkpoint (whole team)" and takes everyone back with a line in every feed.

### Co-op HUD

- **Minimap:** each teammate is a round dot in the colour of their tag with a tick the way they face, held on the rim when off the
  map; a downed one pulses red; the dead are not drawn.
- **Kill feed** (left, mid-height, five lines, 4.5 s each): who killed what, in the killer's colour ("YOU" for your own). One
  player's kills of one kind within 2.5 s share a line ("HUSK ×3"); a headshot adds "· HEAD". A boss is also named in the main feed
  ("VIPER killed the Juggernaut").
- **Ping** (`marks.ts`, action `ping`: middle mouse or P, rebindable in Settings): a marker where the player is looking (300 m; a
  ping at nothing lands on the ground 40 m ahead), "PING · NAME" in their colour, on every screen and the minimap for 6 s. The
  pinger's own is instant; the host stamps whose it is and passes it on. Two markers a player at most, one every 350 ms.
  For a player whose saved keys already use the middle button or P, the ping takes only the one that is free (neither: it starts
  unbound, and they pick a key in Settings), so no saved map ends up with two actions on a key (`loadBindings`). In the dev
  panel P still pauses the Test Range: the panel's keys are off in co-op and the ping does nothing alone.

- **Name tags** (`ui/hud/worldlayer.ts` `stackTags`, the fourth argument of `hud.follow`): two friends in the same direction
  (one behind the other, or both pinned to the same point of the ring when they are off screen) had one tag printed over the
  other ("HOST-ONE 38m" over "GUEST-THREE"). Friends' tags that would touch are now set on lines of their own: the first
  keeps its place, the next goes on the line under it (`--row` on the marker, 1.45 rem a line), a third under that. They are
  taken lowest on the screen first, so the tag that keeps its line is right under its own pin and no pin sits on another
  friend's text; a tag that has its line keeps it while two are level, so friends side by side do not swap every frame. Only
  markers placed as a friend's tag are stacked; pods, caches, prompts and every marker of the solo game are drawn as before.
- **The now-playing tag** (`ui/css/nowplaying.css`) was drawn over the top edge of the teammates strip for the seven seconds
  it shows. In a match with a strip it keeps to the screen's edge above it (top 0, 0.9 rem tall; the strip starts at 1 rem).
  Alone it is where it was.

### Proofs (`tools/scripts/coop-team-*.mjs`, helpers in `coop-team-kit.mjs`)

Unit: `src/net/team.test.ts` (31 tests, two to four players over the mocked transport).

| Script | What it asserts on every page |
|---|---|
| `coop-team-endings.mjs` | `TEAM_CASE=wipe`: the board, no solo screen, the host's clock and the guests' snapshots still running under it, Start again, a guest's own Back to lobby, the host's Enter. `humans`: wave 10 by the dev hooks, a guest kills the Commander, CONTRACT FULFILLED, the kill is the guest's. `mission`: a guest's pause menu has no checkpoint item, End match asks first, MISSION COMPLETE, the board's own clock takes everyone back |
| `coop-team-break.mjs` | The dead player is up at wave clear; 45 s on every page; the HUD chip; the shop's clock running; one vote does not cut the break; a dead player's key is not a vote; the last living player votes from the shop and the break drops to 3 s; the shop shuts itself; the vote is cleared |
| `coop-team-rejoin.mjs` | A guest's page dies and the same browser comes back: fifteen parts of the kit and purse are equal before and after; the seat is the same under a new connection; after bleeding out the rejoin is dead on both sides and gets up at wave clear |
| `coop-team-ui.mjs` | Ping (instant, same spot, name and colour, gone after 6 s); the kill feed's line on every page; three guest kills pay the guest and not the host; a boss kill named in every feed; IN A MENU and CHEATS on the strip and the Tab board |

| `coop-team-solo.mjs` | One page, no lobby: the solo break is still 25 s with "L: START NOW", the shop still says "when you leave" and the run is paused under it, L alone still calls the next wave in, and there is no co-op HUD |

`TEAM_PLAYERS=2|3|4`, `TEAM_NET=bad` (the simulator at `lag:120,jitter:40,loss:0.05`), `COOP_NET=rtc` for real WebRTC. One run
at a time (the machine is shared); each writes its evidence JSON and screenshots beside `--out`.

Runs on 2026-11-18, all on a heavily loaded machine (pages at 2 to 15 frames a second), every check passing:

| Proof | Players | Network | Transport | Checks |
|---|---|---|---|---:|
| endings, wipe (with Start again) | 2 | clean | loopback | 32 |
| endings, wipe | 4 | lag 120, jitter 40, loss 5% | loopback | 60 |
| endings, Endless Humans won | 2 | lag 120, jitter 40, loss 5% | loopback | 18 |
| endings, mission won (and the pause menu) | 2 | lag 120, jitter 40, loss 5% | loopback | 20 |
| break and vote | 3 | clean, then lag 120, jitter 40, loss 5% | loopback | 27, 27 |
| break and vote | 4 | clean | loopback | 30 |
| rejoin with the kit | 2 | lag 120, jitter 40, loss 5% | loopback | 25 |
| rejoin with the kit | 2 | clean | real WebRTC | 25 |
| ping, kill feed, credit, strip | 3 | clean, then lag 120, jitter 40, loss 5% | loopback | 19, 19 |
| ping, kill feed, credit, strip | 2 | clean | real WebRTC | 17 |
| single player untouched | 1 | | | 6 |

The three endings also passed over real WebRTC with two players before the session lane's deploy gate landed (32, 18 and 16
checks); they have not been run on WebRTC since.

### Not done

- (Fixed, 2026-11-19.) Outpost Defense on a rejoin: a guest's loadout screen now waits for the host's word on the seat
  (`team.seated`), and a player who came back with a kit is not asked at all (`Defense.resumed`): the restored kit wins.
- **A lost player's body:** while a connection is down the host still shows nothing of that player, and whether enemies should
  keep hunting the spot is the targeting module's (not checked here).
- **The kill feed for a garrison ally's kill** shows nothing (it is nobody's kill); a line for it would be easy to add.
- **Three- and four-player runs over real WebRTC**, and any run on an idle machine: every timing above was taken under load.
- **Perks and a call-in seat lost on going down** stay lost (lead's decision D4); **waves and pay do not scale** with players (P4).

## Claims: what the host does with a guest's damage

Rule: **favour the shooter.** This is a game among friends. An honest player never loses a hit, on any weapon, with any perk, mod
or implant, on a bad connection; the checks only stop the absurd. Code: `src/net/authority.ts` (`ClaimValidator`),
`src/net/world/claims.ts`. Tests: `authority.test.ts`, `claims.matrix.test.ts` (604 weapon/mod/perk cases on three kinds of link, 1.2
million claims, none refused or cut), `world.test.ts`; browser proof `tools/scripts/coop-claims-matrix.mjs`.

**The three claims** (guest to host, reliable lane):

| Event | Fields | Host applies |
|---|---|---|
| `hit` | `shot`, `at`, `target` (enemy uid), `weapon` (in hand, not relied on), `origin` (the shooter's eye), `damage` (see "what a claim may say"), `hop?`, `local?` (the hit in the struck bone's own axes) | `applyDamage` as that guest, after `bossHit` |
| `status` | `uid`, `kind` (`burn`, `freeze`, `bolt`), `s` seconds, `at` | `EnemyManager.afflict`: the same write the weapon makes alone |
| `vhit` | `id` (the vehicle, as the `vehicles` event numbers it), `part`, `point` (in the vehicle's own frame), `amount`, `source`, `kind?` (a rocket or shell landing on it); or with `radius`: a blast at world `point`, `inst?` an instakill | `VehicleSystem.claimed` (as `shot` / `direct`, no host hit marker), or `blast` |

- **Shot id and clock.** `shot` is the shooter's own count of shots, swings and bursts (it moves on every `weapon:fired`, and on a
  claim made more than 100 ms after it last moved: a stake landing, a beam still on). `at` is the shooter's `performance.now()`.
  No claim ever sends a made-up `fire`. `ctx.coop.world.shot` (guest) and `.applying` / `.applyingShot` (host, during the apply) are
  how other code reads them.
- **`hop`.** Set by the guest when a gun's round did not come straight from the eye: its direction is more than 12 degrees off the
  eye line (a ricochet, a hop off a body, an arc, a fragment) or the guest's own world has a wall on that line (a round that
  passes walls). The host then has no straight line to test.

**What made the damage decides the check** (`claimClass`, by `damage.source` and `type`):

| Class | Sources | Rate | Sight | Needs the shooter up |
|---|---|---|---|---|
| gun | a weapon id, not explosive | shots, per gun | a straight shot only, see below | yes |
| melee | a melee weapon id, `sword…` | swings, per weapon | none | yes |
| blast | anything `explosive` not below | 400 hits/s, 800 at once | none | no |
| callin | `airstrike`, `warthog`, `chopper…`, `door_gun`, `gunship…`, `orbital`, `ac130…`, `black_sun`, `nuke`, `sentry`, `drop_pod`, `frame…`, `mech`, `harrow_…`, `attack…` | 600 / 1200 | none | no |
| perk | `chain…`, `skyfall`, `frost`, `rigged`, `deadman` | 200 / 400 | none | no |
| mounted | `emplacement` | 200 / 400 | straight shot, from the claim's origin | yes |
| body | `slam`, `sword_deflect`, `gib` | 100 / 200 | none | yes |
| world | `mortar`, `mine`, `tripwire`, `claymore`, `barrel` | 200 / 400 | none | no |
| other | anything else: never refused for being unknown | 200 / 400 | straight shot | no |

- **Rate.** A hit belongs to a shot; once a shot is in, all its hits are (up to `max(256, pellets x 64)`, far more than a shot lands).
  Shots are counted per guest and gun in a token bucket that fills on the **shooter's** clock, so bunching from lag, a resend or a
  host hitch costs nothing. The bucket fills at `RATE_ROOM` (8) times the gun's fastest cadence and holds 1.5 s of that (12 at
  least). The fastest cadence comes from the weapon table (`limitsOf`): the shortest interval over the bare row, each mod and all
  mods together, the smart aim's and the Judge fan's gap, halved for a gun that takes akimbo and never slower than Gun Kata's
  85 ms; a melee swing over the energy blade's speed. 8 covers every fire-rate perk at once (capped at 2 with implants, 7.2 with
  implants off). The shooter's clock may lag as it likes but not run more than 4 s ahead of where it stood when first heard; a
  reloaded page's new clock is followed. `kata` and `fire.ak` are no longer needed by the check.
- **Amount: cut, never dropped.** Cap: a gun's round times 64 (2000 at least); 20000 for the other classes; 4000 mounted. A claim
  over it is cut to it. Kept whole as kills: a gun whose row is an instakill (the autocannon's shell, direct or splash), a Hellfire
  rocket's blast, and, with a call-in announced in the last 10 minutes, the airstrike's finale, Black Sun, the **AC-130's bomb**
  and the nuke. `bossHit` then turns 9999 or more on a boss into 900, for host and guest alike.
- **Where.** The claim's eye within `7 + 26 x (0.35 + ping)` m of the host's copy of the shooter (16 m at no ping, 24 m at
  300 ms: a 26 m/s dash; 80 m for a mounted gun; not checked for blasts, call-ins, perks). Range from the eye: 850 m for guns
  (Combat's own is 800), 60 melee, anywhere for call-ins and perks. The hit point within `10 + the enemy's height + its speed x
  the delay` of the enemy on the host, **or** of the upright body over its root (what a guest draws),  **or** of anywhere its centre or root has been in the last 6 s (the host notes them every 100 ms: a man
  the last shot threw across the room is still where he stood on the shooter's screen, seconds longer on a bad link), **or** the enemy that near the line from the
  eye to the point (the Lance beam names its far end, up to 400 m out). **Not checked while the enemy is down on the host:** a
  knocked-down man is each screen's own ragdoll, fallen its own way, and the two lie metres apart by design.
- **Sight.** Tested only for a straight shot (no `hop`) from a gun whose row does not pass walls on its own, without an AP or
  API load, not a flame, from more than 6 m. From the claim's eye to the hit point, the last metre not looked at; failing that
  from the host's copy of the eye, and to the enemy's centre and head as the host has it. If all fail, the hit still passes on an
  allowance (8 at once, one more a second: corners, cover, worlds that differ); past that it is refused.
- **Down.** A downed or dead shooter's gun, blade, body and mounted gun are refused; what was already in the air (a grenade, a
  rocket) and what stands by itself (a sentry, an aircraft, burning ground) still counts.
- **Never counted as lost:** a claim on an enemy the host had already killed (`refused.gone`).
- **The same hit twice.** A hit is known by its own number (`damage.claim`, a new one every hit) with the shooter's clock
  (`at`): the host remembers the last 1,024 of each guest and applies an exact repeat once (`replay`). Two different hits never
  share that pair (six pellets of one pull have six numbers; a reloaded page counts from 1 again, but not at the same
  millisecond of a clock that also started again), so the guard cannot cost an honest player a shot. A claim that does not say
  which hit it is, is not guessed at. The old "a call-in only if called lately" rule is **not** back for ordinary call-in
  damage: an announcement lost to a dropped link would then lose honest damage. It stands for the instakills (10 minutes).
- **What a claim may say.** The host builds the damage it applies field by field (`claimedDamage`): amount, type, point,
  direction, force, source, region, bone, a cut's plane, `gib`, `pierces`, `armorPiercing`, `vaporize` (each only as `true`),
  `severMult`, `headshotMult`, `reach` (0 to 1000), a blast kind the game has, a load, an armour class, the blast's serial, the
  hit's number. Anything else in the object, and what is the host's alone to set (where the shooter stood, how a trunk broke,
  whether the guts spilled), never reaches the damage model.
- **Where the hit lands on the host's body.** `local` is the hit point in the struck bone's own axes on the guest's copy. The
  host's body is a moment ahead of that copy and in another stride, so the world point the guest saw is off the body by then
  (0.6 m for a man running at 4 m/s on a 150 ms picture). The host puts the hit back on the same spot of the same bone
  (`Claims.place`), after the checks: the wound is drawn on the body, and what a man's wounds read off the point (his brain, his
  heart, a skid off the skull: `wounds/zones.ts`) is what the shooter saw.
- **Counters** for proofs and the dev log, all on `world.claimBooks`: a guest's `sent`; on the host `received` (by kind),
  `accepted`, `refusedTotal` (must stay 0 in an honest game; `gone` is not in it), `refused` by reason (`shape`, `down`, `eye`,
  `range`, `point`, `rate`, `hits`, `flood`, `sight`, `replay`, `gone`), the last 64 `refusals` each with who, what and why,
  `clamped`, `doubted`, and `late` (below). Every refusal is also written to the console (`[coop] Refused a claim from NAME:
  why (…)`: the first 40, then every hundredth).

**No honest claim is lost.** Three places used to drop a guest's word without a trace, and do not now:

- **No body yet.** The host looked up the sender's body and returned if no pose had arrived (a first pose crosses on the
  unreliable lane, a first shot on the reliable one, so the shot can win; the same in the moment a returning player's body is
  rebuilt). A `hit`, `status` or `vhit` is now applied at once, body or no body: a hit is checked against the eye it names
  itself, which is all the eye test bounds. What needs the body to be drawn from or measured against (`fire`, `round`, `loop`,
  `mfx`, a prisoner's `capture` key) waits for it in order, up to 2 s and 96 events a sender (`world/late.ts`), and is counted
  and logged if the body never comes (`claimBooks.late`: `held`, `run`, `dropped`).
- **A refusal** is counted, kept and logged (above), and answered (`nack`, below).
- **Not fixed here:** an event from a guest the host has marked away (loading, at the deploy gate, or silent for 20 s) is
  still dropped in `lobby.ts` before the world sees it (review-net M2, the session fix lane's).

**The Warthog that dealt no damage** (checklist C9) was not a lost claim. The call-ins proof stood its six targets in a ring on
a mark that sat on a walkway about 2 m wide, with ground 6 to 8 m lower on both sides, and most of the targets (held still, no
gravity) floated over the drop. The Warthog's 50 shells land on the real ground, so unless one of them happened to land on the
walkway every blast went off 5.9 to 7.9 m under the men, out of its 5 m reach, on every screen alike. Caught with the books on:
the caller sent 0 claims and the host refused none. The same luck made the host's own Warthog kill 3 or 5 of 6 in other runs.
The proof now puts its mark on ground that is level for 7 m round.

**Status effects.** Fire, frost and the exploding bolt's panic go through `ctx.enemies.afflict(enemy, kind, seconds)` from the
Kiln's stream and napalm, the Lance beam, the AC-130's white phosphorus, the orbital beam, Frost Nova and the stuck bolt. Alone and
on the host it is the write the weapon used to make. On a guest it also sends `status` (one that is renewed every frame goes out
four times a second and once more when it stops); the host caps it at 30 s of fire, 20 s of frost, 12 s of bolt. Stagger, flinch
and knockdown need no claim: the host's damage model works them out from each `hit`. A guest's copy shows burning and frost from
the snapshot's flags.

**Vehicles.** On a guest each drawn truck, humvee and tank has the real one's boxes in the physics world, so a guest's round
stops on the hull, sparks there, and a vehicle is cover and solid, as on the host. The hit names the part and the point in the
vehicle's own frame, so a hit on the hatch on the shooter's screen is a hit on the hatch. The host's enemy helicopter is not drawn
on guests and has no boxes; a guest's blast still reaches it.

### The same work for a guest's gun (fix-hits, 2026-11-19)

The claims matrix applied every claim a guest sent, yet several guest rows dealt well under the host's damage a shot on a clean
link: Ultramag akimbo 11 hits against the host's 21 for 20 shots, Piledriver 23 against 44, SMG with AP 46 against 60. Found
with `tools/scripts/coop-claims-matrix.mjs` (each trial now records how its targets stood on the shooter's own screen: the
share of the time they were off their feet) and `tools/scripts/coop-fixhits-onehit.mjs` (one still man, strings of rounds,
and on both screens every 50 ms whether his body is on its feet, balancing or on the floor, what each damage model chose, the
moves sent and played, and the push-up's own measurements).

- **Not the cause:** hit detection against the copies, the second gun of an akimbo pair, a fast cadence, a pierce through a
  column of bodies. Every row in which no target leaves its feet matched hit for hit (Rivet 19 and 19, Rivet akimbo 31 and 31,
  SMG akimbo 54 and 54, a boss 5 and 5).
- **The cause: a copy's limbs read as part gone.** A limb's strength is its pool over the body's whole health
  (`poolStrength`, weak once 45% is gone). A guest makes each copy with its own page's idea of the enemy's health
  (`def.hp x waveScale(its own wave) x its own rules`), sizes the limb pools from that, and then takes the host's health from
  the snapshot. Where the host's enemy has more health the copy's every limb was that much "worn": it could not catch its
  balance on its muscles (the budget scales with strength) and could not push itself up off the floor (effort 1, progress 0,
  for the reflex's whole 2 s of patience, where the host's body is up in 0.8 s). It lay about 2 s longer after every fall and
  was out of the line of fire that long: with the Ultramag a guest's copies were off their feet 70 to 79% of a trial against
  the host's 7 to 21%. **In the proof this was extreme** (targets of 10,000,000 health whose limb pools the proof sets by hand
  on the host only). **In play it is smaller and real** wherever the two pages disagree on an enemy's health by more than
  1.8 times: enemy health grows 8.5% a wave and nothing in the co-op code sets the wave on a guest's enemy manager (from about
  wave 11 in the Crucible), and the host's "Enemy health" rule goes to 400%.
  **Fix:** `EnemyManager.fitReplicaHealth`, called as a copy is made (`replicas.ts`): the limb pools are scaled to the host's
  health, so each limb is as whole on the copy as on the host. A head pool that is a fixed number is left alone.
- **Also fixed on the way, both real:**
  - *Two sets of dice.* A hit's reaction (flinch, stagger, fall) was rolled by the guest when it drew its own hit and again by
    the host when it decided it. A guest's own hit now carries a seed both ends take from the hit's number
    (`reactions.ts` `reactionSeed`, `dice`), so the body does the same thing on both screens; single player and the host's
    own hits roll `Math.random` as before.
  - *Standing up a second late.* The host's `getUp` move is sent when the get-up clip takes over, after the body has pushed
    itself up and gathered (0.55 to 1.3 s). A copy began its own push-up only then. The host now sends `rise` the moment a
    downed body begins to get itself up (`gore.rising`), and when one is handed back without lying at all (it caught its
    balance); a copy starts up then (`moves.ts`).
- **The proof's own noise:** the melee rows. A still shooter's first blow shoves or floors the one man in reach, and what the
  next eleven swings meet is luck on either screen: the host's own baton landed 2 of 12 in one run and 12 of 12 in another.

After the fix, clean link, the same rows (hits, host and guest): Ultramag 9 and 9, Ultramag akimbo under Berserk and Haste 21
and 21, SMG with AP 60 and 60, SMG ricochet 105 and 105, Harrow API 60 and 60, Piledriver 44 and 47, Buzzsaw 12 mm 54 and 78,
Judge fan of six 14 and 14; the targets were off their feet the same share of the time on both screens (Ultramag akimbo 0.22
and 0.20). What still differs rolls dice of its own on each machine (a shotgun's pellets 21 and 18, Hellfire rounds' blasts
85 and 76) or is the melee noise above.

## How it works

- **trystero 0.27.0, pinned**, with its default strategy, Nostr: peers meet through public Nostr relays, then talk browser to browser
  over WebRTC. `appId` is `overpowered-2-coop`, the room id is the code, and `identity: 'none'` stores nothing and makes each tab its own
  player. trystero's own `maxUsers` is 12, so the lobby's check is the only cap of four. **Relays:** 12 of trystero's 30 public relays (`RELAY_REDUNDANCY`); trystero picks the same 12 for everyone from
  the app id, so all players share them, and one answering is enough. If none answers, the lobby stops with a plain "could not reach any of
  the matchmaking relays" instead of waiting.
- **Code and password.** The host picks the password, and the game picks a 6 character code (no 0, O, 1, I or L). The password is
  trystero's room `password`: it encrypts the handshake, so the relays only ever carry hashed topics and encrypted offers.
  Passwords stay in the handshake and tab-local storage; they never enter the game messages or invite URL.
- **Invite link:** `<page>?join=CODE`. The splash click goes straight to the join page with the code filled in.
- **Host-authoritative.** The host keeps the player list and sends it to each guest, with that guest's own id. Guests only send to the
  host. Names are 16 characters and chat lines are 160, with control characters stripped.
- **Build check.** Every peer says `hello` with `BUILD` on connect. A guest that meets a host on another build stops with "your friend
  has a different version (theirs X, yours Y), both reload".
- **Wrong password:** told on both ends, through the **door** room when trystero only tells the host (stage 0 notes below).
- **Ping and heartbeat.** The host pings every guest every 2 s; the round trip shows in the lobby, on the teammates strip and on the Tab
  board. A peer silent for 20 s is gone even if WebRTC has not noticed (a closed lid, dropped Wi-Fi): the host drops the guest, a guest
  stops with "Lost the connection to the host".
- **Start.** The host's Start counts down 5 s for everyone (`countdown`); Start again cancels. It waits for every guest to be ready, and a
  guest going unready or a new guest stops the count (`holdCount`). The match handoff takes each player's own starter pick (`Lobby.starter`),
  so a pick made as the count ran out is the gun they get even if the host's list had not caught up. `forceStart` skips the ready
  check (a lobby line names who was not ready) and goes through the same `startMatch`. The host's mode pick rides on the lobby list
  (`pick`), so a guest's untouched starter shows the gun `startMatch` will give it.
- **Sonar is shared.** A player's `sonar:ping` goes out as `{ t: 'sonar', at }` (the host relays a guest's to the others); every other
  player runs the same ring and reveal from that point (`Sonar.share`, their own cooldown untouched) with "<callsign> used sonar" in the
  feed. Thermal is never sent. Focus slows the world for everyone (below, "Time: the team's slow motion").
- **Joining, in stages.** A guest's status line reads Contacting lobby servers… (no Nostr relay socket open yet), Looking for lobby…,
  Connecting to host… (an offer or answer came back: WebRTC/ICE under way), Checking version…, then Connected. No relay in 10 s stops
  with 'relays'; at 30 s the stage that stalled names the error ('connect' when a host was found but never connected, else 'no-host').
  Every peer connection logs `[coop] Peer connection connected|failed. Our candidates: host n, srflx n, prflx n, relay n. Theirs: ...`
  to the console: no srflx means STUN failed; srflx on both sides and still failed means a NAT only TURN gets through. The host's line
  shows "Waiting for players…", "n trying to connect" and "n not ready", and a lobby line "A player failed to connect (network)".
- **Relays and STUN (checked 2026-11-16).** trystero 0.27 picks 8 of its 30 public Nostr relays from the app id; 7 of ours answered,
  `nostr.chaima.info` returns 404. One dead relay blocks nothing: every peer announces and listens on all 8, and any one shared relay
  that works is enough. STUN is trystero's default, three Google servers and Cloudflare's: two independent providers, enough, since
  more STUN servers do not get through a NAT that STUN cannot; that needs TURN.
- **Callsign** is stored in `localStorage` under `op2_coop_name`. The first default is a random `VIPER-27`.

## Transport: two lanes, loopback, the network simulator, metrics

Built in the overhaul's stage 0a. Everything the game sends goes through `NetRoom` (`src/net/room.ts`). Two transports sit behind
it, and both are a thin `Wire` under one shared class, `LaneRoom` (`src/net/lanes.ts`), so lanes, the simulator and the counters
behave the same on both.

### Two kinds of lane

`room.channel(name, options)`, or in a match `lobby.gameplay(name, receive, options)`:

| | Reliable (default) | Unreliable (`{ unreliable: true }`) |
|---|---|---|
| Arrives | Always, in order | Once or never, in any order |
| A lost packet | Is sent again; everything behind it to that peer waits | Is gone; nothing waits |
| For | Facts: events, the lobby, chat | Latest-wins data that is sent again anyway: poses, snapshots |
| Carries | Objects (as JSON) or bytes | Bytes only (`ArrayBuffer`/`Uint8Array`), to one peer at a time |

- **Fallback, silent:** an unreliable channel uses the reliable path of the same name whenever the fast path to that peer is not up,
  the message is not bytes, or it is over 16,000 bytes. The receiver's handler hears it either way, so a broken fast path leaves co-op
  exactly as it was before the lane existed. `room.fast(peerId)` says which path is live.
- **Safe size: 1,100 bytes** (`UNRELIABLE_SAFE_BYTES`). One message then fits one packet. WebRTC cuts a larger message into packets
  of about 1,200 bytes, and with no resend one lost packet loses the whole message, so a 2-packet message is lost about twice as
  often. A snapshot of 48 enemies is 2,172 bytes today: the enemy lane should send it in chunks under the safe size.
- **Backpressure:** `room.buffered(peerId, unreliable)` is the bytes handed over that the network has not taken yet
  (`RTCDataChannel.bufferedAmount`, plus what trystero itself is holding back on the reliable path, plus the simulator's slow
  link). Over 8,192 (`BEHIND_BYTES`) the peer is behind: `lobby.behind(playerId)` says so, and a channel opened with
  `{ latest: true }` skips that peer by itself and counts the skip. The reliable event lane has its own rule ("The wire").
- **On the wire**, an unreliable message is one frame: `[name length u8][lane name, ASCII][sequence u16 LE][payload]`, 7 bytes over
  the payload for `pose`. The sequence number is per lane and peer and exists for the loss count.
- **Today:** the 20 Hz player poses and the enemy snapshots (`world`) are on the unreliable lane (`{ unreliable: true, latest: true }`).
  Events (`action`) are reliable, batched and packed: see "The wire".

**Real WebRTC** (`src/net/fast.ts`, `trystero.ts`): trystero 0.27 has one reliable, ordered data channel per peer and no option for
another. Once a peer connection is connected, both ends open a second channel on it with the same number (`negotiated`, id 100,
label `op2-fast`, `ordered: false, maxRetransmits: 0`). It is made only after the connection is up, because a channel made earlier
makes trystero's answering side start an offer of its own. A link counts as up only after this end has heard the far end on it (each
end sends a 2-byte probe four times a second until then, at most 10 s); until then, and after the channel closes, sends fall back.

### Loopback: co-op with no network (`?net=loop`)

`src/net/loopback.ts`. Pages of one browser profile talk through a `BroadcastChannel`: no WebRTC, no Nostr relays, a lobby in under
a second, and runs that never meet each other. The real Lobby and game run on top, with the same codes and passwords, joins and leaves,
four players, both lane kinds. It is a test transport.

- **On only when both are true:** `?net=loop` is in the address, and the page is a dev build or served from this computer
  (localhost). The public site ignores the word, so no link can put a player on a transport that reaches nobody. The console says
  `[coop] LOOPBACK transport` when it is on. The invite link of a loopback lobby carries `&net=loop`, and the match page keeps it.
- **By hand:** open `http://127.0.0.1:<port>/?net=loop` in two **windows** of the same browser (not two tabs of one window: a tab
  in the background stops drawing). Host in one, open the invite link in the other. The one-tab rule is off for these pages, and each
  tab is its own player to the host (the browser id is kept per tab).
- What it copies from the real transport: a peer id per page, objects as JSON and bytes as `Uint8Array`, a wrong password told only
  to the peer already in the room (the guest hears through the door), a fifth player refused, and a page that closes or reloads
  leaving at once (a Web Lock the others wait on). It never loses or delays anything by itself: that is the simulator's job.

### The network simulator (`?netsim=`)

`src/net/netsim.ts`. It is inside the game, so it works in a normal browser on localhost and on both transports. Each page delays
or drops **what it sends**; to feel 80 ms each way, set it on both pages.

```
http://127.0.0.1:5173/?netsim=lag:80,jitter:30,loss:0.03        read as the page loads; kept from the lobby into the match
window.__op2.net.sim.set('lag:150,loss:0.1')                    while playing, in the console (merges with what is set)
window.__op2.net.sim.set('off')                                 back to normal
```

| Word | Meaning |
|---|---|
| `lag` | ms added to every message this page sends |
| `jitter` | up to this many more ms, at random per message |
| `loss` | share of packets lost, 0 to 1 (a number over 1 is read as a percentage) |
| `stall` | ms a reliable lane takes to resend a lost packet (default 300) |
| `kbps` | this page's upload speed to each peer; what does not fit queues, and the peer reads as behind |

`window.__op2.net.sim.throttle(peerId, kbps)` squeezes this page's link to **one** peer (0 lifts it; what is already queued
still leaves at the old speed): one slow or stalled guest among healthy ones, as `tools/scripts/coop-wire-stall.mjs` uses it.

The two lane kinds suffer differently, as for real. On a **reliable** lane nothing is lost or reordered: a lost packet costs `stall`
more ms and every later reliable message to that peer waits behind it. On an **unreliable** lane a lost message is really gone, and
jitter lets a later one overtake an earlier one. Off unless asked for; a friend joining by the invite link is not affected by the
host's setting. A guest adds `&netsim=...` to their own link.

### Metrics (`window.__op2.net`)

`src/net/metrics.ts` counts, per lane and per peer, bytes and packets both ways, the gap between arrivals, loss and late packets on
unreliable lanes, and the round trip to each peer once a second on both paths (lanes `net` and `netu`, 9 bytes each).
`window.__op2.net.snapshot()` returns it all as plain JSON, with the simulator's settings, which peers have the fast path up, what is
queued for each, and co-op's own frame cost (`CoopSession.cpuMs`, which is unchanged). `window.__op2.net.metrics.reset()` starts a
measuring window. Object messages (the lobby's) are sized by their JSON text, near enough to the wire; the event lane's batches are bytes and
are counted exactly.

Two more tables in the snapshot: `events` (the reliable lane by event type and direction: how many, their bytes as they
travelled, bytes each; `out` counts one per recipient) and `costs` (`coop.update`, `coop.send`, `coop.receive`, `coop.flush`:
ms spent, how many times, ms a second; `coop.update`'s count is the frames in the window).

Later lanes can feed their own numbers, all allocation-free once a name exists:

```ts
import { metrics } from './metrics';
metrics.gap('snapshot');                 // time since the last call with this name
metrics.sample('snapshot.enemies', 31);  // any value
metrics.start('shot', id); /* ... */ metrics.stop('shot', id);   // a named timer, e.g. shot to the host's answer
```

Each shows up under `series` in the snapshot as `{ n, mean, p50, p90, p99, max, last }`.

## The wire: one message a frame, packed events, and a rule for a guest that is behind (overhaul lane "wire", 2026-11-19)

The last pass on how co-op's messages travel. Nothing a lane sends changed its meaning: the modules build and read their
events as before. Code: `src/net/batch.ts` (the batch), `tree.ts` (the packed form), `pressure.ts` (the rule),
`world/pack.ts` (the world's word list), `lobby.ts` (`events`, `batching`, `flushEvents`, `stall`), `world/context.ts`
(`send`, `relay`), `trystero.ts` (what trystero holds back and gives up on), `world/targeting.ts` (`players`, `pickTarget`).
Tests: `batch.test.ts`, `batch.property.test.ts`, `tree.property.test.ts`, `pressure.test.ts`, `events.test.ts`,
`world/targeting.property.test.ts`, `netsim.test.ts`. Browser: `tools/scripts/coop-wire-heavy.mjs` (the measurement),
`coop-wire-stall.mjs` (the stalled guest), `coop-wire-relay.mjs` (guest to guest), with `coop-wire-kit.mjs` (the fight).

### What it was

Every reliable event was its own message: JSON `{ "match": "<36 characters>", "data": event }`, 56 bytes of wrapper on
each, plus trystero's 36-byte frame header on real WebRTC. To count bytes the event was turned to text a second time, and
the lane layer did it a third time per recipient, so an event for three guests was stringified seven times. In the heaviest
fight the host sent 435 event messages a second for three guests. A guest whose link stalled was queued for without limit:
trystero holds a message back while the data channel has more than 64 KB waiting and, after ten seconds of that, throws it
away without a word, so a fact could be lost while the connection still looked up.

### The batch (`batch.ts`)

Everything a page sends on the reliable lane in one frame leaves as **one message per peer**, as bytes:

```
[0xB1][match tag, u32 LE]  then one record per event, in the order sent:  [kind u8][payload length, LEB128][payload]
```

- **The match tag** is a 32-bit hash of the match id, once per message. A page drops a batch whose tag is not its own
  match's, as it dropped an event with another match's id.
- **When it leaves.** `CoopSession` turns batching on with `lobby.batching(queueMicrotask)`: the queue is flushed when the
  script that filled it ends. For a frame that is the end of the frame's own work, before the page draws; for an arriving
  message (a guest's claims) it is the end of handling it, so the host's answers and relays go out at once, as one message
  per peer, and wait for no frame. Nothing is marked urgent because nothing waits longer than the task it was sent in.
  Anything the lobby itself says (`end`, a list, a ping) flushes the queue first, so it keeps its place after the events
  sent before it, and a closing lobby flushes too. A `Lobby` nobody has called `batching` on (the unit tests) sends each
  event as it is queued, a batch of one, through the same code.
- **One encode per event**, whoever it is for: the record is copied into each recipient's batch. `w.relay` is one encode
  for all the others. The record's length is the event's size, so the counters (`world.stats.eventBytes`, the per-type
  table in `__op2.net.snapshot().events`) cost nothing, and the lane layer counts a batch by its `byteLength`.
- **At most 15,000 bytes a batch**, so trystero sends it as one inline frame (16,348 is its limit; past it it negotiates
  a transfer). A batch that would outgrow that leaves early, in order; one event larger than that travels alone, as before.
- **Reading never throws.** Not a batch: dropped whole. Cut short: the whole records are read. A record that cannot be
  read: skipped. A handler that throws loses that event only. An event that ends the match, or sends its sender away,
  stops the rest of its batch.
- **Old and new forms never meet.** Both ends are always the same build: the lobby's `hello` carries the build id and a
  guest on another build stops with "your friend has a different version". So nothing reads the old form, and the word
  list below may change with any build.

### The packed form (`tree.ts`, `world/pack.ts`)

Each record is the event as a **packed tree** (kind 1): the same objects, arrays, numbers and strings JSON would carry, in
bytes, read back as exactly what `JSON.parse(JSON.stringify(event))` gives. It knows nothing of what an event means, so
every event type gets it and a new one needs nothing. Why it is small: a key or common word is one or two bytes from a
list both ends hold (`WORDS`, the first 64 one byte each); a whole number is one to five bytes (0 to 127 and -1 to -16 are
one); a number with up to four decimals (a position in millimetres, a direction in ten-thousandths: what the lanes round
to) is its digits and a scale; anything else is a 4- or 8-byte float, exactly. An event the tree declines (a class
instance, a `toJSON`, a bigint: none today) goes as JSON text, kind 0. The byte layout is in the file's header.

This is why no event type got a packed form of its own. After it, the two heaviest (`hitfx`, `kill`) are 1.5 KB a second
per guest in the heaviest fight, the mark the plan set for hand-packing one, and the files those would live in
(`hits.ts`, `claims.ts`, `remoteFire.ts`) were being changed by other lanes.

### Backpressure (`pressure.ts`)

The host judges each guest every time it flushes to it, from the bytes queued for that guest that the network has not
taken: the data channel's `bufferedAmount`, plus what trystero is holding back, plus the simulator's slow link.

| | When | What happens |
|---|---|---|
| ok | under 16 KB queued (`SLOW_BYTES`) | everything is sent |
| slow | from 16 KB until back under 4 KB (`CLEAR_BYTES`) | events classed `cosmetic` or `latest` are not queued for that guest; facts are |
| stalled | 128 KB queued (`STALLED_BYTES`), or slow for 10 s on end (`STALLED_MS`), or the transport lost a reliable message to it | the guest is cut: nothing more is queued, its seat is `lost` |

- **Classes.** Each module declares its events' classes in a `…_WIRE` table at the foot of its file, and
  `worldProtocol.ts` gathers them; a type with no class does not compile. Left out for a slow guest: the pictures and
  sounds of one moment (`hitfx`, `fire`, `round`, `mfx`, `ray`, `efx`, `say`, `shock`, `boom`, `ashot`, `chatter`, `chatcut`,
  `pfx`) and the whole states sent again and again (`card`, `team`, `allies`, `vehicles`). Everything else is a fact. The
  test in `pressure.test.ts` lists them, so adding one is a decision.
- **Stalled is the session's lost seat.** `Lobby.stall` marks the seat lost exactly as silence does (the body leaves the
  world, no wipe waits on it, the seat is kept 60 s) with the line "NAME fell behind (a slow connection)." **The guest's own
  screen says "Connection too slow. Catching up…"** in the session's status line (the place and the red of "Reconnecting
  to host…"), from a second after the host stops feeding it until the first packet of the catch-up. The host cannot tell
  it: the list that says `lost`, and any other word, reliable or not, is behind the very backlog the guest was cut for
  and arrives as the cut ends (the first version waited for that list, so for the 13 s it was out the guest saw a world
  that had stopped and no word why). So the guest reads it off the feed: `net/starved.ts` counts the time since the
  host's latest-wins data last arrived (its own pose, 20 a second whatever the wave is doing, and anything on the `world`
  lane), in frames of at most 100 ms each so a page that stood still itself is not "starved", and `CoopSession.feed`
  sets the line. It shows a little before the cut too (a guest that is merely behind is already skipped for snapshots
  and poses), which is the same truth. Not counted as a drought: a line that is down (that is "Reconnecting"), the
  host's tab hidden or its page loading (each has its own line), and a run that is over. While the queue is still over
  4 KB the seat stays out whatever is heard from it; once it has drained, the guest's next word brings it back through
  the session's own return path (`seatBack`, then `team.onArrived`: the kit, the wave, the pods, dropped guns, what is
  broken, the mission), because facts were kept from it. A link that is gone for good ends as it always did (20 s of
  silence, the seat's grace).
- **A guest's own queue to the host** follows the slow rule (its `fire`, `round`, `boom` and `card` are left out) and is
  never cut from its side: the session's own rules bound it (six seconds of silence is "Reconnecting", thirty more closes).
- The unreliable lanes (`pose`, `world`) keep their own rule: a peer more than 8 KB behind is skipped.

### Host cost

`Targeting.players()` was built again for every enemy every frame: each friend's pose sampled twice, three arrays a
player, then `selectTarget` over copies. It is now built once a frame (each pose read once) and shared by every caller
(target picks, enemy rays, blasts, props, the fort, capture, the villain's devices); `pickTarget` picks without making
anything and is checked against `selectTarget` by property. The snapshot sender builds no list of recipients per chunk.
What is left on the host grows with players only where it must: a friend's body is animated (`RemotePlayer.update`, about
0.06 ms each), a guest's claims are applied (the game's own damage model), and each guest gets its own snapshot chunks.

### Guest to guest

What one guest sees of another goes through the host. Measured (`coop-wire-relay.mjs`, three pages, loopback, 60 frames a
second on each), milliseconds from guest A's send to the arrival, p50 / p90:

| | A to the host | A to guest B |
|---|---:|---:|
| A shot (`fire`), clean network | 6.2 / 8.6 | 7.4 / 9.6 |
| A pose, clean network | 1.2 / 3.7 | 1.9 / 4.4 |
| A shot, 40 ms added to everything each page sends | 48 / 55 | 91 / 98 |
| A pose, 40 ms added | 41 / 44 | 86 / 88 |

The host's own handling adds about 1 ms: it passes a pose on as it arrives, and a relayed event leaves when the message
that brought it has been handled. What the relay costs is the second link, whatever that link's delay is. (An event waits
for the end of its sender's frame, which is the 5 ms a shot takes over a pose on a clean network.)

**The mesh is up and unused.** On real WebRTC every page of a four-player match has three connected peer connections
(the browser's own count), so guests are already linked to each other; the lobby only ever listens to the host. Not
built, and what it would take: (1) **poses direct**, the small part: a guest sends its pose to every guest it has a
live unreliable link to as well as to the host; the receiver takes it only from a peer id on the host's list and takes
the slot from that list, never from the packet; the host keeps relaying, and `PoseBuffer.push` already drops a pose it
has seen (`seq`), so a pair with no direct link (two strict routers) loses nothing. About 60 lines and a proof on real
WebRTC with one pair blocked. (2) **Events direct** is not small: the host checks and rate-limits a guest's `fire`,
`round`, `mfx` and `boom` before passing them on, so each guest would have to run those checks, and a direct event could
overtake the host's `kill` for the same shot. Whether it is worth it: a friend's body is drawn from a pose buffer 100 ms
in the past and nothing is hit-tested against it, so one link's delay less on a friend's tracers and body is hard to
see in a co-op game against the world. Left for the owner to ask for.

### Measured

The scene (`tools/scripts/coop-wire-heavy.mjs`): Crucible, the host keeps 48 enemies alive (husks, stalkers, leapers,
troopers, gunners, rocketeers, about 46 on average) within 26 m, and fires the rotary cannon (25 rounds a second); the
guests fire a pump shotgun, rockets and a held Lance beam; the host's gunship is on station; kills earn nothing, so no
slow-mo comes and goes. 30 s windows, pages at 60 frames a second, headless, fast mode. "Before" is the lanes' finished
code with only the counters added (`fb0096f`). The machine was shared throughout (1-minute load 8 to 20 on 32 cores):
bytes and message counts do not depend on that, times do.

**The host's upload, three guests** (loopback counts payload bytes per lane; the WebRTC rows are the browser's own count
on the host's two data channels, trystero's 36-byte frame header included):

| | Before | After |
|---|---:|---:|
| Events (`action`), KB/s | 77.6 | 19.2 |
| Event messages a second | 435 | 151 |
| Events a second inside them | 435 | 391 |
| Enemy snapshots (`world`, unreliable), KB/s | 76.1 | 71.0 |
| Poses (unreliable), KB/s | 8.3 | 8.3 |
| Lobby and pings, KB/s | 1.1 | 1.1 |
| **All lanes, KB/s** | **163.1** | **99.6** |
| WebRTC, reliable channel: KB/s / messages a second | 109.3 / 507 | 29.7 / 160 |
| WebRTC, unreliable channel: KB/s / messages a second | 95.0 / 315 | 91.9 / 311 |
| **WebRTC, both channels** | **204 KB/s (1.6 Mbit/s)** | **122 KB/s (1.0 Mbit/s)** |
| WebRTC, reliable channel in from the three guests, KB/s | 17.7 | 5.7 |
| One guest's upload, all lanes, KB/s | 5.6 | 2.3 |

With one guest the host's events are 21.4 to 6.1 KB/s (132 to 47 messages a second), with two 47.1 to 13.8 (273 to 95).

**By event type** (four players, loopback; bytes each as they travel: before, the JSON with its 56-byte wrapper):

| Event | Per guest a second | Bytes each: before | after | KB/s per guest: before | after |
|---|---:|---:|---:|---:|---:|
| `hitfx` (host) | 30 to 38 | 170 | 53 | 6.21 | 1.54 |
| `kill` | 18 to 20 | 263 | 86 | 5.19 | 1.50 |
| `fire` (the host's cannon) | 28 | 157 | 34 | 4.27 | 0.91 |
| `team` | 3.8 | 779 | 156 | 2.93 | 0.59 |
| `move` | 15 to 18 | 143 | 37 | 2.46 | 0.55 |
| `cnews` (the gunship) | 11 to 12 | 115 | 23 | 1.33 | 0.25 |
| `sever` | 7 | 159 | 45 | 1.07 | 0.29 |
| `ack` | 4 to 5 | 120 | 28 | 0.58 | 0.11 |
| `say` | 4 to 5 | 105 | 29 | 0.48 | 0.11 |
| `boom` | 2 | 165 | 43 | 0.35 | 0.08 |
| `hit` (a guest's claim, up) | 5 to 6 | 461 | 154 | 2.5 | 0.8 |
| `card` (up) | 3.9 | 250 | 43 | 0.95 | 0.16 |
| `status` (up) | 2.5 to 2.9 | 111 | 20 | 0.31 | 0.05 |

A batch adds 5 bytes a message and 2 an event. After the pass the enemy snapshots are 71% of the host's upload: 25 KB/s
a guest when all 48 enemies are in the near tier (27 bytes each, 20 times a second), inside that lane's own limit of
30 KB/s a guest. That is where the next saving would be (see "Not done").

**Co-op's cost on the host, ms a frame** (V8's sampling profile of the host page, 200 µs samples, over the same 30 s;
"co-op code and what it called" is every stack under a function in `src/net`, so it includes applying a guest's claims;
"busy" is the whole page):

| Guests | Before: co-op code and what it called | of which co-op code itself | page busy / load | After: and what it called | itself | page busy / load |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 0.54 | 0.33 | 10.6 / 9 | 0.47 | 0.29 | 9.7 / 8 |
| 2 | 1.06 | 0.57 | 15.8 / 20 | 0.50 | 0.25 | 8.4 / 8 |
| 3 | 1.06 | 0.57 | 13.1 / 11 | 0.90 | 0.42 | 13.0 / 11 |
| 3, WebRTC | 1.48 | not kept | 16.9 / 14 | 1.17 | 0.54 | 17.0 / 12 |

- The per-enemy target pick (`select` and what it called) went from 0.32 to 0.13 ms a frame with three guests; sending
  (`coop.send` plus `coop.flush`) from 0.099 to 0.068, though an event is now packed by the game's own code instead of
  the browser's JSON.
- What is left with three guests, by whole function: the friends' bodies animated 0.19 (`RemotePlayer.update`), guests'
  claims applied 0.13 (`Claims.hitIn`, the game's damage model), target picks 0.13 (two thirds of it the line-of-sight
  ray each enemy casts five times a second), the snapshot tick 0.06.
- The two-guest "before" row was taken at load 20, so it reads high; the rows at equal load (one guest, three guests,
  WebRTC) are the fair pairs. Co-op is 5 to 7% of the host's frame either way.

### Proofs

| Proof | Result |
|---|---|
| `coop-wire-stall.mjs` (four pages, the heavy fight, the host's link to one guest at 16 kbit/s) | 23 of 23. Judged slow 2 s in, at 16 KB queued; 869 cosmetic events left out for it over the next 10 s while its queue stayed under 28 KB (the peak); cut at 12 s, once; nothing of the game queued for it while out; back 14 s later, when the 28 KB had drained at the squeezed speed, with 45 enemies on its screen and on the host's. The other two guests: 60 frames a second throughout, event gap p90 39 to 46 ms, 42 to 45 batches a second before and 40 to 42 during |
| `coop-wire-heavy.mjs` at 2, 3 and 4 players on loopback and at 4 on real WebRTC | every run: the fight stayed full, every guest got snapshots, guests' claims reached the host, none refused but for an enemy already dead, no page exceptions |
| `coop-wire-relay.mjs` | 3 of 3 |
| `coop-smoke` (Crucible), `coop-stage3` on loopback | 5 of 5, 12 of 12 |
`coop-session-start` (3 pages), `coop-gore-shots` (3 pages), `coop-motion-moves` on loopback | 18, 267 and 19 checks, all passed |
| `coop-fx-matrix`, the Lance, SMG, shotgun and rocket cases (3 pages, loopback) | 500 checks, none failed |
| The same on **real WebRTC**: `coop-smoke`, `coop-stage3`, `coop-session-start`, `coop-gore-shots`, `coop-motion-moves` | 5, 12, 18, 267 and 19 checks, all passed |
| `coop-smoke` (Crucible and Endless Humans), `coop-stage3` and the heavy scene again on the rebased code (`7384a34`) | 5 of 5, 5 of 5, 12 of 12; the heavy scene as in the table (host events 20.0 KB/s, 154 messages a second) |
| `coop-callins-matrix`, the airstrike, gunship and Orbital Lance called by the host and by a guest, and a guest's earned airstrike (3 pages, loopback) | 85 checks passed, 1 failed: "host-airstrike: the blasts arrive on guest1 (12 of 16 within 3 m)". The same check gave 10 or 12 of 16 in six of eleven runs other lanes made before this pass (their evidence files), so it is that proof's, not the wire's; every strike killed its six on every screen |

### Not done

- **The enemy snapshots** are now most of the host's upload and were not touched (they are the enemy-motion lane's, and
  inside its limit). The cheap levers, if a host on a thin uplink needs them: the near tier at 15 a second when more
  than 32 enemies are near a guest, or a shorter motion record.
- **A guest's own queue** to the host is never cut from the guest's side (it leaves its cosmetics out when behind); the
  session's silence rules bound it.
- **Poses direct between guests** (above): described, not built.
- **A stall on real WebRTC** is proven only through the simulator and the unit tests (`events.test.ts`: a message the
  transport lost cuts the guest). Chrome's own packet loss was not used to stall a real data channel.

## Brain chips a guest casts that run on the host (Dread, Decoy, Bulwark)

The enemies are the host's, so a guest's chip that acts on enemies or fire must run there (`src/net/world/implants.ts`, test
`src/net/world/chipsRemote.test.ts`, proof `tools/scripts/coop-chips-host.mjs`, `coop-all` id `chips-host`). Scramble works the
same way (`contracts/scramble.ts applyRemote`).

- **The request.** The guest's chip does its local part (sound, callout, cooldown) and spawns nothing; it emits `dread:cast`,
  `decoy:deployed` (now with `yaw` and the Phantom `twin`) or `bulwark:deployed`, and `implants.ts` sends it to the host as an
  `implant` fact. The host drops it unless the caster is up, has a pose, and is within 16 m (Decoy, Bulwark) or 10 m (Dread) of
  the place it names, and unless 1.5 s have passed since that guest's last one of the kind (cooldowns are 16 to 22 s). Hp and time
  are clamped to the chip's own: a Decoy is 180 HP and at most 10 s, a Bulwark at most 750 HP (Rampart 2pc's +25%) and 12 s,
  one wall per guest, at most two holograms per guest. A bad payload (NaN, hp over 2000, time over 20 s) is dropped.
- **Dread.** `DreadChip.applyRemote(origin, comm2, massDefection)`: every host man within 26 m of the guest (x1.35 with the
  Compliance 2pc, which the guest says) loses 55 morale and gets the dread spike, as in single player; machines are untouched. The
  feed line "X broadcast Dread (n panicked)" and the violet sweep are on every screen.
- **Decoy.** `DecoyChip.applyRemote(owner, ...)` calls `spawnAt` with the guest as `owner`: it joins `ctx.decoys` on the host, so
  host enemies sense, chase, aim at and shoot it, its HP, expiry and Volatile blast are the host's. **Bulwark.**
  `BulwarkChip.applyRemote` calls `placeAt`: enemy rays (`Combat.enemyRay`), projectiles and blasts on the host stop on it, where
  the damage is decided; teammates' fire passes. A guest's hologram or wall is stepped on the host (`stepRemote`) fitted or not,
  and survives the host's own chip being dropped; a round reset clears every one.
- **On every screen.** The host walks `decoy.clones` and `bulwark.walls` each frame and says each new one as an `implant`
  `prop` event (id, kind, place, yaw, seconds left), and `off` when it is gone (broken, expired, let go). It says them all again
  every 3 s, so a screen that missed one has it. A guest draws the meshes (`buildDecoyMesh`, `buildBulwarkMesh`) from those and
  only those, and drops one the host stopped repeating once its time is up. The host's own casts go out the same way.
- **In the fight.** In co-op a hologram in reach now also takes the melee (`everyPlayer` returns null while the enemy fights a
  hologram), draws a soldier's aimed round (`soldier.foe` is cleared when a hologram is picked), draws the walk when there is no
  line to it (`Targeting.steer` paths to the hologram) and shields a friend standing behind it from the same ray
  (`Combat.enemyRay` clips the ray at the hologram before asking `world.enemyRay`).
- **Not done.** A guest's cooldown is not shortened by what the wall absorbs on the host (that charge is the host's chip). The
  tracers a guest sees of rounds aimed at them do not visibly end at the wall, though the damage does.
## Trunks opened by hits

The host sends a living trunk opening once to every guest, including the shooter. The reliable `torsoOpen` event carries
the same packed hit and two torso bits as a killing shot. A killing hit uses those bits in the existing `kill` event.
Further shots into the corpse play on each screen's own body, where it fell there.

## Limb cuts and strips

The host spends the living body's limb pools and decides if the hit strips a segment or cuts at a joint. A reliable
`strip` event tells all guests, including the shooter, which bone to mark and where. It uses the existing packed hit
with the point and direction in the struck bone's own frame, so the wound follows each copy's pose. A shot that kills
can send its strip before the death. The existing `sever` event and snapshot mask carry cuts. The hand and foot region
IDs follow the original eleven. Further hits on corpses are effects on each screen's own copy.

## Sticky fire claims

A guest reports napalm and white phosphorus through the existing `status` claim. The `stickyBurn` and `directBurn`
kinds tell the host how it caught. The host uses the same rules as for its own weapons, including the cap on claimed
duration. Guests still see the one burning flag and get an ordinary fire death. The enemy snapshot and kill layouts
stay the same.

## Testing

Unit tests: `src/net/lanes.test.ts`, `fast.test.ts` (the fallback), `loopback.test.ts` (the real Lobby over it), `netsim.test.ts`,
`metrics.test.ts`, beside the older ones.

### Every proof, one command (`tools/scripts/coop-all.mjs`)

The regression suite for co-op. It knows every browser proof with its parameters (players, mode, map, transport, network), runs
them through `tools/shot.mjs` (so the machine's browser slots are honoured), one at a time unless `--jobs 2` (up to 4), each under its own
time limit, and writes one table. **Run this, not the proofs one by one, after any change to co-op.**

```sh
node tools/scripts/coop-all.mjs --port <your port> --list                      # what it would run
node tools/scripts/coop-all.mjs --port <your port>                             # every proof, loopback, clean network
node tools/scripts/coop-all.mjs --port <your port> --suite clean,bad --jobs 2  # and under lag:120,jitter:40,loss:0.05
node tools/scripts/coop-all.mjs --port <your port> --suite rtc                 # each lane's main proof over real WebRTC
node tools/scripts/coop-all.mjs --port <your port> --lane team,session         # some lanes;  --only <text or /regex/>  some runs
```

- **Suites:** `clean` (every proof, loopback), `bad` (the same under `lag:120,jitter:40,loss:0.05`, for proofs that take a
  network), `rtc` (each lane's main proof over real WebRTC and the public relays: never two at once, 45 s apart), `four` (each
  lane's main proof with four pages), `guest` (every mode from a guest's seat, `coop-guest-seat.mjs`, with pictures at 1440x900
  dpr 2), `legacy` (the oldest proofs as they were written, their own pages over the relays: the starter picker and the non-gamer's path), `all`.
- **When the tip moves:** the table names the commit of every row. Do not run everything again: `--any-commit` keeps the
  passes there are, and `--force --lane <lanes>` (or `--only`) runs again what the new commit touched. `--ledger` prints the
  table for a document; `docs/notes/coop.md` "What is proven" is that printout. Two runners may write one results folder at
  once (the real-WebRTC sweep beside a loopback one): each puts in only its own rows.
- **The server:** it starts its own Vite on `--port` (HMR off) and stops it at the end, so it never serves modules from before
  an edit or a rebase. Never port 5173.
- **Results:** `results.json` and `results.md` in `--out` (default `tools/out/coop/all/`): proof, players, mode, transport,
  network, pass or FAIL, checks passed / failed, seconds, the commit, the first failing check, and the run's folder. Each run's
  folder (one per run and commit, so a later run does not wipe an earlier failure's evidence) holds the proof's own evidence
  JSON and screenshots, `report.json` (shot.mjs's), `log.txt` and `cost.json` (`tools/proof-cost.mjs`: wall time, the wait
  for a slot, CPU, peak memory, the machine's load). The kit's evidence also keeps where each distinct page exception was
  thrown (`stacks`).
- **Resumable:** a run that passed on the same game (the tree of `src/` at HEAD plus uncommitted changes to it) with the same
  proof text is skipped, so stop it and start it again at will. `--force` runs everything again; `--any-commit` accepts an old
  pass. A commit that touches only docs or tools does not make the game new.
- **Retries:** a failed run is run once more only when it failed for a harness reason: it hit its time limit, a page was
  starved, the browser died, the machine's load was over 1.5 times `--max-load` (default 20: it also waits for the load to be
  under that before each run), or on `rtc` the lobby or the match never formed (the relays). A run that passes the second
  time reads `pass (2nd try)` with the first try's reason. `--retry all` retries any failure once; `--retry none` none.
- **Starved or broken:** the kit samples every page's loop rate every 3 s while it plays into `out.frames` (`{ n, mean, min,
  low }` per page, `low` = samples under 20 a second). A failed proof with a page under 20 in over 40% of its samples was
  starved. Proofs that slow, stall or hide a page on purpose are marked `slow` in the list and are not judged by it.
- **Adding a proof:** one line in `PROOFS` at the top of the file (`sim` and `count` name the environment variables the proof
  reads for the network and the player count; `rtc: true` / `four: true` put it in those suites). `tools/lib/coop-all.test.ts`
  checks that every listed script exists and that ids are unique.
- **A match that is already running** is joined with the kit's `lateGuest(party, name)` (then `inMatch([page], contract)`): a
  kit page like the others. World-a's and world-b's own copies of it are gone (their late joiners used to be the one page of a
  proof with the real pointer lock, drawing every frame).
- `COOP_SIM=lag:120,jitter:40,loss:0.05` is now the network of any kit proof that names none itself.

Browser proofs run through `tools/shot.mjs` with the kit, `tools/scripts/coop-kit.mjs` (its header lists every helper). Your own Vite
with HMR off, never port 5173:

```sh
OP2_NO_HMR=1 npx vite --port <port> --strictPort
node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 300 --script tools/scripts/coop-smoke.mjs --out tools/out/coop/<you>/smoke.png
```

```js
import { kit, live, measure, startParty, shootLoop, setNet } from './coop-kit.mjs';
export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'mine', out, sleep);
  const party = await startParty(host, { transport: 'loop', players: 2, mode: 'crucible', net: 'lag:80,jitter:30,loss:0.03', out, progress, sleep });
  await live(party, { enemies: 6 });          // a running wave on every screen
  await shootLoop(party.guest);               // a scripted guest shooting
  const numbers = await measure(party, 10);   // { host, guests: [...] } with lanes, gaps, round trips, fps
  check(numbers.guests[0].lanes.world.in.packets > 0, 'the guest gets snapshots');
}
```

- `startParty(host, { transport: 'loop' | 'rtc', players: 2..4, mode, map, net, fps })`. Modes: `crucible`, `outpost` (Endless
  Humans), `defense`, `campaign`, `foreclosure`, and `map: 'office'` for the first two. `startPair` is two players. `openGuest(party,
  { late: true })` joins or rejoins a running match.
- **Loopback is the default** (`COOP_NET=rtc` or `transport: 'rtc'` for real WebRTC over the public relays). Each loopback page is
  its own window of one profile; a second tab of one window would stop drawing.
- `live(party)` gets to a fight fast: skips the first break in the survival modes, presses Deploy in Outpost Defense, and in the
  missions puts husks in front of the host instead of waiting out the briefing (`natural: true` waits for the mission's own).
- `give`, `spawn`, `dummy`, `calm`, `teleport`, `aimAt`, `fireAt`, `shootLoop`/`stopShooting`, `state`, `netStats`, `resetNet`,
  `setNet`, `measure`, `rtcChannels`. Fire through `fireAt`/`shootLoop`, not the mouse: under pointer lock a mouse press in a
  loopback page's window also turns the view.
- **Frame rate:** no cap by default (60 a page). `fps: 15` or `COOP_FPS=15` for a proof about a slow host; the old kit always capped
  at 15 for the 8 GB Mac. `COOP_FPS=30` halves what a page's simulation costs (about 0.15 of a core per page in a fight) and
  is safe for a proof with no bound that depends on the frame rate; it is not the default because three proofs loosen or skip a
  check below 40 frames a second (`coop-time-solo`, `coop-time-team`, `coop-attacks-humans`).
- **Fast mode, on by default:** every page of a kit proof simulates every frame as a visible, focused page, but **draws no
  frame until a picture is asked for** (`draw: 0`) and **keeps its Web Audio suspended** (`audio: false`). Drawing was most of
  a page's main thread and its only dependence on a GPU that every run shares; the audio thread alone was 0.8 of a core per
  page. Nothing else changes: the loop runs on animation frames at 60, the window keeps the size you asked for, sounds are still
  asked for. Every screenshot (`page.screenshot`, the kit's `shot`, shot.mjs's `shot`) draws fresh frames first, so pictures are
  as before. A frame rate the kit reports (`measure`, `netStats`) is the loop's: frames simulated a second, drawn or not;
  `measure(party, s, { draw: 'all' })` draws every frame for one window. **Opt out:** `look: true` in
  `startParty` (or `draw: 'all'`, `audio: true` singly), or `COOP_LOOK=1` on the command line (`COOP_DRAW=all|<n>`,
  `COOP_AUDIO=1`), for look-checks, videos, and anything about smoothness, the cost of drawing, or sound really playing.
  `setDraw(pages, 'all' | n)` changes the rate mid-run; `fresh(page)` draws now. A kit of your own that opens pages itself
  passes `party.draw` and `party.audio` to the kit's `prepare(page, { fps, out, tag, draw, audio })`; pages it opens any other
  way are today's pages. Details and numbers: "What a proof costs" below.
- **A pretend pointer lock, on every kit page, in look mode too** (`fakeLock` in the kit; `realLock: true` or
  `COOP_REAL_LOCK=1` takes the browser's own). Headless Chromium's real pointer lock runs away in a window opened by a page,
  which every loopback guest is: 9,000 to 34,000 raw pointer updates a second with nobody touching the mouse, the browser
  process at 1.2 cores and growing to gigabytes, the guest's own process at twice the host's, and a mouse move every frame
  that turned the guest's view. **This was the guest page at 0 to 1 frame a second, and most of what a long proof cost.** The
  page now gets what a granted lock looks like (`document.pointerLockElement`, `pointerlockchange`, `exitPointerLock`, Esc
  ending it with the keydown swallowed, as Chrome does) and nothing is locked. A proof's own mouse moves arrive as before.
- **A dead line:** `page.evaluate(() => window.__op2.net.sim.cut(true))` drops everything that page sends and everything that
  arrives, reliable lanes included, and tells neither end, while both pages keep running; `cut(false)` brings the line back and
  what was said meanwhile is gone for good. It is how a proof makes a guest act behind a dropped connection on either transport
  (the host gives the seat up after `SILENCE_MS` = 20 s). Not a simulator setting: it is never carried to the next page.
- **What a run costs:** `node tools/proof-cost.mjs -- node tools/shot.mjs ...` runs any proof and prints its wall time, the wait for
  a slot, peak Chrome memory by process type and CPU seconds. `tools/scripts/page-cost.mjs` under it measures one page (boot stages,
  frame cost, memory split).
- **Slots:** `tools/shot.mjs` runs 3 at once on the machine, first come first served, and starts no run while less than 20 GB of
  memory is available (`OP2_SHOT_SLOTS`, `OP2_SHOT_FREE_GB`).
- **Headless GPU:** on Linux `tools/shot.mjs` asks ANGLE for the machine's OpenGL driver (`--use-angle=gl-egl`). Without it headless
  Chromium renders in software: measured 1 frame a second per page at 1440x900 dpr 2 in a two-page match, against 60 on the RTX
  4090. `OP2_ANGLE=vulkan|swiftshader` picks another back end (Vulkan also reaches the card but lost its WebGL context in one run of
  three). macOS keeps `--use-angle=metal` exactly as before.
- The evidence JSON of a kit proof has `console`: each page's warnings, errors, `[coop]` lines and every address it loaded.
- Proofs that passed on loopback with this kit: `coop-smoke.mjs` in all seven mode and map choices and with 4 players, `coop-stage3.mjs`
  (12 checks, also on real WebRTC), `coop-robust.mjs` (7), `coop-modes.mjs` (humans, defense, office), `coop-mission.mjs`,
  `coop-drops.mjs`, `coop-baseline.mjs`.

### Property tests (fast-check)

`fast-check` (dev-only) states a rule once and tries it on thousands of random cases, then shrinks a failure to the smallest
one. In place today: `src/net/pose.property.test.ts` (pose codec and buffer), `src/net/world/wire.property.test.ts` (event
router, `validVec`, `packDamage`), `src/net/batch.property.test.ts` (the event batch: round trip, order per peer at any batch
size, cut short, junk), `src/net/tree.property.test.ts` (the packed tree against JSON itself, junk and damage, the world's
packer through a batch), `src/net/world/targeting.property.test.ts` (the host's allocation-free target pick against the rule
it replaced) and the backpressure rule in `src/net/pressure.test.ts`. **Not yet covered, on purpose:** `world/snapshot.ts`, `replicas.ts`, `hits.ts`, `claims.ts`
were being rewritten when these were written. Whoever finishes them, or the verification pass, adds theirs like this:

```ts
import fc from 'fast-check';
// 1. An arbitrary that builds only values the wire accepts (ranges from the codec's own limits). `enemy` is one more record.
const frame = fc.record({ seq: fc.integer({ min: 0, max: 0xffffffff }), wave: fc.integer({ min: 0, max: 65535 }), enemies: fc.array(enemy, { maxLength: 48 }) });
// 2. The rule, in a normal vitest `it`. `encode`, `decode` and `quantized` stand for your codec and its rounding.
it('decode(encode(frame)) is the frame, to the precision the wire keeps', () => {
  fc.assert(fc.property(frame, f => { expect(decode(encode(f))).toEqual(quantized(f)); }));
});
```

Rules worth stating for this protocol: a round trip equals the input at the wire's precision (write the rounding down as a
function, as the pose test does with `Math.fround`); junk, truncated and damaged bytes never throw and are either refused or a
valid value (`fc.uint8Array`, or overwrite random bytes of a valid packet); applying a delta to the old state gives the new
state; packets delivered twice or out of order leave the same state as once in order (generate an order with
`fc.array(fc.integer(...))`, keep a small model of what should be accepted, compare); a rate bucket never goes negative; a
clamp never raises a value. Keep each file under a few hundred milliseconds (the default 100 cases a rule is enough; raise
`numRuns` only for a rule that has failed before). A failure prints a seed and the shrunk case: paste the case into an
ordinary test so it stays fixed.

### What a proof costs, and fast mode (lane "proof-speed", 2026-11-18)

Measured with `tools/proof-cost.mjs` (every process under a run, once a second, from `/proc`) and `tools/scripts/page-cost.mjs`
(one page: boot stages, frame cost, Chrome's own memory account). The machine was busy throughout (1-minute load 44 to 75 on 32
cores, other agents' proofs), so times are loose and memory and CPU seconds are firm.

**Memory: 1.6 GB for Chrome with one game page, and nothing a proof can turn off changes it.**

| | MB |
|---|---:|
| Chrome with an empty page (browser 42, GPU process 71, utility 24, two small renderers 51, zygote 14) | 203 |
| Chrome with one game page in a Crucible fight | 1,530 to 1,680 |
| ... of which the page's own process | 1,155 to 1,260 |
| ... the GPU process | 190 to 250 |
| ... utility (network, audio, storage), browser, zygote | 95 + 85 + 14 |
| A two-page proof at its peak | 3,000 to 3,400 |

- The page's own process, by kind of memory: 456 MB in V8's cage, of which **JavaScript objects are only 35 to 58 MB** and
  **ArrayBuffers 400 to 409 MB** (typed arrays kept on the CPU side: geometry, the baked light, the nav mesh, the character
  models, the physics engine's wasm memory); **530 MB in Chrome's own allocator** (not split further: decoded images, WebGL's
  client-side state and copies); 23 MB of code. `performance.memory.usedJSHeapSize` reads 374 to 481 MB because it counts the
  ArrayBuffers. A forced collection frees nothing (39 to 35 MB).
- It does not depend on the window: 1,602 MB at 1440x900 dpr 2 against 1,547 MB at 640x360 dpr 1. The kit's pages run at
  quality Low, which caps the canvas (854x480 in a 1280x720 window, 960x600 at 1440x900 dpr 2), so a small window saves nothing.
- It does not depend on the server (dev 1,606, production build 1,559), on drawing (1,633 with no frame drawn), or on audio
  (1,645 with no sound file decoded).
- Pages grow in long runs: other agents' three and four minute runs had single pages at 2.4 to 4.3 GB (RSS).

**Boot: 8 s of one core on a quiet machine, 15 to 25 s under load, and a two-page proof boots four times** (each page loads the
game for the lobby, then again for the match). Stages of one boot on the production build, ms from the page's start: engine 100,
materials 400 to 1,600, audio 300, armoury 200, systems 1,300, the map 2,800 (of which the nav mesh 1,900), the light bake 1,000
(a worker), characters and gore warm-up 1,000. No one stage dominates and none is waiting on the network: it is the game's
own work, so only a cache inside the game could shorten it (not built). In `coop-smoke` the boots are 64 to 76 s of the run.

**A frame: drawing is most of the main thread, and the audio thread is a second core.**

| Per game page, steady fight | Cost |
|---|---:|
| Main thread, a frame with drawing (`stats().cpuMs`) | 13.6 ms at 640x360, 19 to 22 ms at 854x480 and 960x600 |
| Main thread, a frame with the scene matrices brought up to date and nothing drawn | 7 ms (busy machine) |
| Main thread, a frame with no drawing at all | 2.5 to 6 ms |
| The page's Web Audio thread (`AudioOutputDevice`) | 0.8 of a core, all the time, drawing or not |
| The run's GPU process, every frame drawn / none | 0.5 to 0.7 / 0.04 to 0.28 of a core |

- In one whole two-page run the audio threads took 92 CPU seconds, the pages' main threads 79 (four boots and the fight), Chrome's
  thread pool 25, the bake workers 19, the GPU process 24. **The audio thread was the largest single cost of a proof.** It is the
  game's live audio graph mixing for nobody; it may be worth a look for real players too (not investigated).
- Drawing ties a page to the GPU, which every run on the machine shares. In one probe, with other runs busy, a guest page drawing
  4 frames a second got 0 to 9 animation frames a second and, drawing every frame, 0 to 58; the same page seconds later drawing
  nothing held 43 to 60. That is the "guest at 1 frame a second" other lanes reported. A page that sends nothing to the GPU
  cannot be held up by it.

**What fast mode is** (`tools/scripts/coop-kit.mjs`, `src/core/proofmode.ts`):

- `draw` (default 0): the kit's init script puts `window.__op2Proof = { draw }` on the page before the game loads. The game reads
  it **only on a dev build or a page served from this computer** (the loopback transport's gate; the public site ignores it,
  `proofmode.test.ts`). `Game.frame` then asks a `DrawGate` whether this frame is drawn; a frame that is not calls
  `Renderer.settle()` instead of `render()`: the scenes' world matrices, the live lights' lifetimes and the post effects' pulses
  are brought up to date exactly as `render()` does first (33 files of game code read `matrixWorld`), and nothing goes to the
  GPU. `window.__op2.proof` is the gate: `show(n)` draws the next n frames, `rate(hz)` changes the rate, `drawn`/`skipped` count.
- `audio` (default false): the kit's init script wraps `AudioContext` so each one is suspended as it is made and `resume()`
  does nothing; `window.__coopAudio(true)` lets them run. No game code: it is the state the game puts itself in when its tab is
  hidden. Sounds started while suspended never end, so the voice pool fills and later ones are refused, as in a hidden tab.
- `clock` (default 0, off; `clock: 60` to try it): the game's loop steps on a worker's timer at that rate instead of on
  animation frames (`tickOnProofClock` in `Game.ts`, same gate), so a busy GPU process cannot hand a guest window its frames
  late. Off by default because a proof that caps or counts frames through `requestAnimationFrame` itself (`coop-time-slowhost`,
  `coop-motion-measure`, `coop-claims-matrix`) would no longer be in step with the game, and its gain was not separated from the
  two above. A hidden tab is still stepped by the game's own hidden-tab worker.
- The guests of a three or four player party boot side by side instead of one after another.
- Not changed: the window size (it costs nothing), the frame-rate cap (none), the dev server (see "Not done").
- **Page frame rates, three pages in a live fight, both modes at the same moment** (load 70): fast mode 13 to 54 loop frames a
  second on every page, about 38 on average; today's mode 0 to 20, about 5 on average (that fast run also had `clock: 60`).
  Two-page smoke runs without the clock: host 47 to 56 and guest 8 to 28 in fast mode; host 24 to 32 and guest 0 to 26 in
  today's mode. All of these were taken with the real pointer lock, whose runaway (below) is what held the guests down.

**Before and after, the same proof in both modes at the same moment** (so the same machine load):

| Proof (two pages, dev server, 1280x720) | Mode | Checks passed | Seconds running (after the wait for a slot) | Chrome CPU seconds | of which audio threads | Peak Chrome memory |
|---|---|---:|---:|---:|---:|---:|
| `coop-smoke` (load 75) | today's (`COOP_LOOK=1`) | 5 of 5 | 81 | 186 | (not split in that run) | 3.0 GB |
| `coop-smoke` (load 72 to 75, two runs) | fast | 5 of 5 | 68 and 70 | 144 and 164 | 0 | 3.0 and 3.1 GB |
| `coop-stage3` (same moment, load 73) | today's | 12 of 12 | 123 | 334 | 75 | 3.4 GB |
| `coop-stage3` | fast | 12 of 12 | 126 | 265 | 0 | 3.3 GB |
| `coop-drops` (same moment, load 60 to 77) | today's | 8, the same 8 | 366 | 954 | 128 | 11.1 GB |
| `coop-drops` | fast | 8, the same 8 | 357 | 815 | 0 | 9.4 GB |

- **What it buys: CPU, a fifth to a quarter less per proof on these three, all of it the audio threads and the drawing; not
  wall time and not memory.** A proof's length is its own waits, its screenshots and its four boots (about 30 CPU seconds
  each: 12 on the page's thread, 7 in Chrome's pool, 5 in the bake worker, 6 in the GPU process), which fast mode does not touch.
- **The pages run steadier** (the frame rates above), which is what makes a proof's waits end on time when the machine is busy.
- An earlier smoke pair, taken while the first version of fast mode still drew every frame inside `measure()`, is not in the
  table: its guest page starved in both modes (0 frames a second) and both runs took over two minutes.
- `coop-robust` fails in fast mode at "the guest's tab dies; the host is alone within 40 s". Not run in today's mode, so not
  compared: the session lane now keeps a dropped guest's seat for 60 s, which would fail that wait in either mode.
- `coop-session-start` and a 4-page run were queued and cut when the machine had to be relieved: not run.
- In `coop-drops` the browser process itself took 225 to 236 CPU seconds on its main thread and grew to 2.3 to 3.1 GB, and the
  pages' compositor threads took 154 to 159 more, in both modes; the proof also stopped at 8 of its 12 checks. That was the
  runaway pointer lock, found next.

**The runaway pointer lock (found second, the biggest single fix).** A probe counting events on each page of a live two-page
fight: the host got no pointer events; the guest, a window opened by `window.open`, got 9,000 to 34,000 `pointerrawupdate` a
second and a `mousemove` every frame while under pointer lock, with the browser process at 1.2 cores and the guest's process at
1.93 (the host's 0.79). With the kit's pretend lock: no events, the browser process under 0.02 cores, both pages' processes at
0.8, both at 60 frames a second. Same proofs, fast mode, before and after the pretend lock:

| Proof | Lock | Checks | Seconds running | Chrome CPU seconds | Browser process CPU / peak | Peak Chrome memory |
|---|---|---:|---:|---:|---:|---:|
| `coop-drops` (load 60 to 77) | real | 8 of 12 | 357 | 815 | 292 s / 2.3 GB | 9.4 GB |
| `coop-drops` (load 14 to 26) | pretend | **12 of 12** | **57** | **148** | 6 s / 0.15 GB | 3.2 GB |
| `coop-stage3` (same moment, load 30) | real | fails at check 8 (see below) | 75 | 226 | 40 s | 3.1 GB |
| `coop-stage3` | pretend | fails at the same check 8 | 75 | 180 | 8 s | 3.1 GB |
| `coop-smoke` (load 72 to 75) | real | 5 of 5 | 68 and 70 | 144 and 164 | 17 and 18 s | 3.0 GB |
| `coop-smoke` (load about 20) | pretend | 5 of 5 | 45 | 122 | 5 s | 3.0 GB |

In that last smoke run both pages measured 60 frames a second (host and guest), and the fight began 38 s after the start.

The drops rows were not taken at the same load (the slots were cut between them), so the seconds flatter the pretend lock; the
CPU seconds and the memory do not depend on load. Against today's mode with the real lock (954 CPU seconds, 11.1 GB, 8 checks),
`coop-drops` now costs **a sixth of the CPU and under a third of the memory, and passes**.

- `coop-stage3` passed 12 of 12 in both modes before my rebase at 22:55 and fails since at "The guest shops while the world
  runs on" (the guest's `shop:open` leaves it `playing`), with the real lock as with the pretend one: a change another lane
  landed (the shop or the break rules), not this work. It needs that lane's eye.

**Slots.** `tools/shot.mjs` keeps **3** runs at once (the lead's cut, kept). The machine is shared: of 32 cores and 62 GB, 8
cores and 16 GB are another person's and the agents' own compilers, test runs and servers take about 8 cores and 13 GB, which
leaves the proofs 16 cores and 33 GB. Memory: a run is 3.0 to 3.4 GB with two pages and 6 to 7 GB with four, and runs grow when
they are long (`coop-drops` above reached 11 GB), so three runs are 9 to 21 GB at their peaks and 33 at the worst seen: three
fits, four only while runs are short. CPU: a two-page run averages 2.1 to 2.7 cores over its life, a four-page run about twice
that, so three runs are 6 to 16 cores: three fits, four four-page runs (22 cores) do not. Fast mode's fifth to a quarter less
CPU does not buy another slot, and it frees no memory. Two rules were added to the slots: a run does not start while less than
20 GB is available (the other person's 16 and the run's own; `OP2_SHOT_FREE_GB`; it waits at most 10 minutes), and waiting runs
are served in order of arrival (a run of mine waited 12 minutes while later ones went in). While the numbers above were taken
the machine had 4.5 GB available at one point with eight runs alive, and the swap was full.

**Not done.** Serving proofs from a production build: memory is the same and one paired boot comparison was not conclusive on a
busy machine; a run would need a build step and a static server per worktree. A boot cache (nav mesh, light bake) inside the
game. Booting only once per page (opening straight into a match) would halve a short proof but skips the lobby the proofs are
also about. The 530 MB in Chrome's allocator is not attributed. `coop-team-kit.mjs` opens its third and fourth pages itself, so
those two draw and play audio as before.

### Co-op tests without a browser (written down, not built)

Most rules and protocol proofs do not need Chrome: they need two or more worlds, a transport between them and a clock.

**What exists.**
- `src/net/world.test.ts`: `pair()` joins a host and a guest `CoopWorld` (the real one, with every module under
  `src/net/world/`) through the real `Lobby` over a 30-line in-memory `Relay`, each side on a hand-made `Ctx` of mocks
  (`context()`: a real `EventBus` and real `Enemy` objects, everything else `vi.fn()`). 30 tests run on it in under a second.
- `src/net/fakeHub.ts` (`Hub`, `FakeRoom`): an in-memory relay with passwords and links that can be muted, cut and mended;
  the lobby and session tests use it with fake timers.
- `src/net/loopback.test.ts` and `netsim.test.ts`: the real `LaneRoom` with both lane kinds, and the simulator's lag, jitter and
  loss, over an in-memory `BroadcastChannel`.
- `src/core/stubs.ts` `noop()`: a stand-in for a whole system. Real systems that already run under Vitest in Node: Rapier
  physics, the enemy manager, gore ragdolls, structures (see `gore/ragdoll.test.ts`, `world/structures.test.ts`).

**What is missing.**
- A real `Ctx` outside the browser. `createCtx` needs a canvas, WebGL, an `AudioContext` and the DOM HUD. A headless one needs
  the real time, events, physics, player, weapons and combat, enemies, waves, progression and contracts, with `noop()` for render
  (a `THREE.Scene` needs no GPU), fx, audio, hud and viewmodels, and characters either read from `public/assets/characters/` off
  disk or replaced by a bare rig with the same bone names.
- A map without the browser: the map build and nav mesh run in Node in principle; the light bake (a worker and textures) must
  be skipped.
- A loop that is not `requestAnimationFrame`: `Game.frame` is private. It needs one exported `step(dt)` that N worlds call in
  turn under fake timers (the net code stamps and interpolates on `performance.now()`, which Vitest's fake timers move).
- `CoopSession` outside the browser: it reads `document.hidden`, the session storage handoff and builds remote players' bodies.
- One shared helper for the transport: today each test file has its own relay.

**First step.** Move `Relay`, `context()` and `pair()` out of `world.test.ts` into `src/net/testing/party.ts` as
`party(n, { net })`: N worlds on the real `LaneRoom` over the in-memory channel with the simulator, under fake timers. Then
replace one mock at a time with the real system, starting with physics and the real `EnemyManager` on a flat test floor, so one
test can run "a guest's claim, the host's damage, the kill event, the guest's copy dying" through real code at 3% loss. The
team, claims, time and session-timer proofs can then move to Vitest; the browser keeps the look-checks, real WebRTC, and one
smoke per lane.

### Baseline (stage 0a, 2026-11-18)

`tools/scripts/coop-baseline.mjs`: a pair in a live Crucible wave, the guest shooting an SMG by script, 20 s on a clean network and
20 s with `lag:80,jitter:30,loss:0.03` on both pages, 1280x720, no frame cap, RTX 4090. Full JSON: `baseline-loop.json` and
`baseline-rtc.json` in the rig's output folder; `summary` in each is this table. **The machine was busy with a dozen other agents
when these were taken** (1-minute load 47 to 92 on 32 cores), which lowers the frame rates and stretches every p90 and max; the
rates and sizes per lane are not affected. Re-measure on a quiet machine before comparing a p90.

| | Loopback, clean | Loopback, bad | WebRTC, clean | WebRTC, bad |
|---|---:|---:|---:|---:|
| Machine load (1 min) | 50 | 47 | 92 | 88 |
| Frames a second, host / guest (mean) | 56 / 41 | 47 / 30 | 18 / 14 | 27 / 22 |
| Enemies alive (mean) | 7 | 20 | 13 | 16 |
| **Enemy snapshot gap at the guest, ms: p50 / p90 / max** | **112 / 131 / 174** | **109 / 160 / 688** | **121 / 247 / 635** | **119 / 257 / 589** |
| Snapshots a second at the guest | 9.1 | 8.9 | 6.9 | 7.3 |
| Pose gap at the guest, ms: p50 / p90 / max | 50 / 75 / 174 | 52 / 97 / 197 | 65 / 168 / 635 | 52 / 145 / 449 |
| Host sends, bytes a second: `world` (snapshots) | 2,851 | 8,043 | 4,159 | 5,252 |
| Host sends: `action` (events) | 2,994 | 3,168 | 2,860 | 2,790 |
| Host sends: `pose` (unreliable) | 858 | 857 | 546 | 660 |
| Host sends: `lobby` + round-trip pings | 192 | 190 | 196 | 188 |
| Host total | 6,896 | 12,259 | 7,760 | 8,891 |
| Guest sends: `action` (claims, fire) | 4,313 | 5,277 | 2,937 | 4,997 |
| Guest sends: `pose` | 794 | 747 | 450 | 622 |
| Guest total | 5,161 | 6,077 | 3,441 | 5,671 |
| Round trip from the guest, unreliable path, ms: p50 / p90 | 26 / 63 | 247 / 302 | 80 / 209 | 286 / 389 |
| Round trip from the guest, reliable path, ms: p50 / p90 | 26 / 63 | 288 / 443 | 80 / 208 | 297 / 463 |
| Poses lost on the way (host's / guest's) | 0% / 0% | 3.6% / 4.4% | 0% / 0% | 2.9% / 2.2% |
| Poses that fell back to the reliable path | 0 | 0 | 0 | 0 |
| Guest kills in 20 s; host accepted / rejected claims | 20; 40 / 0 | 18; 49 / 0 | 23; 38 / 0 | 15; 51 / 0 |
| Co-op's own cost a frame, host / guest, ms | 0.15 / 0.10 | 0.17 / 0.29 | 0.76 / 0.47 | 0.28 / 0.45 |

What it shows:

- The snapshot lane runs at 7 to 9 a second, not 10: the send is gated on the host's frame (audit C1). The gap's p50 is 109-121 ms
  on every network, and one lost packet on the reliable lane stretches the max to 590-690 ms. That is the stall the enemy lane
  removes by moving snapshots to the unreliable lane with a buffer.
- On the bad network the reliable path's round trip p90 (443-463 ms) is well above the unreliable path's (302-389 ms): resends and
  the queue behind them. The unreliable path loses about the asked 3% each way and never waits.
- On real WebRTC the browser's own counts (`RTCPeerConnection.getStats`) show the `op2-fast` data channel open and carrying the
  traffic both ways (guest: 894 messages sent, 1,104 received over the run) beside trystero's `data` channel.
- A two-page loopback match on a machine with nothing else running holds 60 frames a second on both pages (the smoke proof, 4 pages
  too) with a round trip of 0.2 to 1.4 ms.
- Before the GPU flags the same headless pair ran at 1 frame a second per page (software rendering, 1440x900 dpr 2).

## What is proven

The last pass's ledger: every co-op browser proof the runner knows (`tools/scripts/coop-all.mjs`, "Testing" above), at which
player counts, on which transport and network, with the commit each result was run on. **A row is true of its commit only.** A
proof is run again on a newer commit when that commit touched its area; a row left on an older commit says so by its commit.
`loop` is the offline loopback transport, `rtc` real WebRTC over the public relays; `bad` is `lag:120,jitter:40,loss:0.05` on
every page. "Checks" are the proof's own assertions; a proof stops at its first failure unless it is a matrix.

Not in the table, by design: the smoothness matrix (`coop-motion-matrix.mjs`, agent verify-motion's, in "Enemy motion"),
`coop-fixhits-onehit.mjs` (a diagnostic), `coop-wire-relay.mjs` (a measurement), `coop-solo-check.mjs` and the single-player
comparisons (agent verify-solo's).

**Sweeps, in the order they were run** (the state of each is in the plan's log, "Last pass: verify-proofs"): the guest's seat
in six mode and map choices; every proof on loopback, clean; the same under the bad network; each lane's main proof over real
WebRTC; each lane's main proof with four players; the four oldest proofs.

**Retired in the last pass, with why:** `coop-stage1.mjs` and `coop-stage2.mjs`, the first two proofs ever written (two
hand-made pages over the real relays, before the kit). Both wait for a splash screen that an invite link no longer shows, and
what they then assert is either covered by a newer proof or is a rule that has since changed: a match starts and both are on
the same map and mode with bodies and poses (`coop-smoke`, seven mode and map choices, and `coop-session-start`); Esc does not
stop the co-op clock (`coop-stage3`, `coop-session-blip`, `coop-team-ui`); a guest leaving and the host leaving (they asserted
"left" and "host left" at once: now a kept seat, a grace and a regroup, `coop-session-*`, `coop-lobby`); solo play after
co-op (`coop-team-solo`, `coop-time-solo`); snapshot traffic bounded (`coop-baseline`, `coop-wire-heavy`); a guest's fire
reaching the host's damage (`coop-claims-matrix`); an enemy hurting a guest (`coop-attacks-*`); death and respawn (they
asserted an instant respawn: now down, revive, bleed-out and the team's respawn, `coop-stage3`, `coop-team-*`). They were run
once on `19b1f47`: both timed out at the splash, zero checks. `coop-lobby.mjs` was rewritten on the kit instead (it had no
assertions). `coop-picker.mjs` (the starter picker while the count runs; a phone is refused) and `coop-dad.mjs` (the
non-gamer's path, ready and force start) still run as written, over the relays, the picker with one line added to pass the
deploy gate.

<!-- ledger:start -->
Written 2026-11-19 08:45 from the runner's `results.json` (`node tools/scripts/coop-all.mjs --ledger`). 180 of 181 runs passed.

- loop, bad network, 2 players: 45 passed, 1 failed
- loop, bad network, 3 players: 20 passed
- loop, bad network, 4 players: 1 passed
- loop, clean network, 2 players: 52 passed
- loop, clean network, 3 players: 27 passed
- loop, clean network, 4 players: 11 passed
- one page, clean network, 1 players: 2 passed
- rtc, clean network, 2 players: 17 passed
- rtc, clean network, 3 players: 5 passed

| Lane | Proof | Players | Mode | Transport | Network | Result | Checks passed / failed | Commit | First failing check |
|---|---|---:|---|---|---|---|---:|---|---|
| call-ins | `callins-matrix` | 3 | crucible | loop | bad | pass | 333 / 0 | `93cac4d` |  |
| call-ins | `callins-matrix` | 3 | crucible | loop | clean | pass | 333 / 0 | `2f58315` |  |
| call-ins | `callins-matrix` | 3 | crucible | rtc | clean | pass | 333 / 0 | `19b1f47` |  |
| call-ins | `callins-matrix` | 4 | crucible | loop | clean | pass | 465 / 0 | `2f58315` |  |
| claims | `claims-matrix` | 2 | outpost | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| claims | `claims-matrix` | 2 | outpost | loop | clean | pass | 5 / 0 | `19b1f47` |  |
| claims | `claims-matrix` | 2 | outpost | rtc | clean | pass | 5 / 0 | `19b1f47` |  |
| claims | `claims-matrix/hitch` | 2 | outpost | loop | clean | pass | 5 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-crucible` | 2 | crucible | loop | bad | pass | 3 / 0 | `42e7c20` |  |
| enemy-attacks | `attacks-crucible` | 2 | crucible | loop | clean | pass | 3 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-crucible` | 2 | crucible | rtc | clean | pass | 3 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-hazards` | 3 | crucible | loop | bad | pass | 12 / 0 | `42e7c20` |  |
| enemy-attacks | `attacks-hazards` | 3 | crucible | loop | clean | pass | 13 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-hazards` | 4 | crucible | loop | clean | pass | 13 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-humans` | 2 | outpost | loop | bad | pass | 15 / 0 | `42e7c20` |  |
| enemy-attacks | `attacks-humans` | 2 | outpost | loop | clean | pass | 15 / 0 | `19b1f47` |  |
| enemy-attacks | `attacks-shots` | 2 | crucible | loop | clean | pass | 2 / 0 | `19b1f47` |  |
| enemy-motion | `motion-moves` | 2 | crucible | loop | bad | pass | 19 / 0 | `42e7c20` |  |
| enemy-motion | `motion-moves` | 2 | crucible | loop | clean | pass | 19 / 0 | `e0334ec` |  |
| enemy-motion | `motion-moves` | 2 | crucible | rtc | clean | pass | 19 / 0 | `42e7c20` |  |
| enemy-motion | `motion-moves/outpost` | 2 | outpost | loop | bad | pass | 3 / 0 | `42e7c20` |  |
| enemy-motion | `motion-moves/outpost` | 2 | outpost | loop | clean | pass | 3 / 0 | `e0334ec` |  |
| enemy-motion | `motion-vehicles` | 2 | defense | loop | bad | pass | 20 / 0 | `42e7c20` |  |
| enemy-motion | `motion-vehicles` | 2 | defense | loop | clean | pass | 20 / 0 | `6445d5d` |  |
| fixes | `fixgame-notice` | 2 | crucible | loop | clean | pass | 37 / 0 | `19b1f47` |  |
| fixes | `fixgame-villain` | 2 | outpost | loop | bad | pass | 29 / 0 | `42e7c20` |  |
| fixes | `fixgame-villain` | 2 | outpost | loop | clean | pass | 29 / 0 | `19b1f47` |  |
| fixes | `fixhits-pins` | 2 | crucible | loop | bad | FAIL | 1 / 1 | `2f58315` | prediction off: the body is nailed to the wall behind it on the guest's screen (0 pin) :: {"pins":0,"flings":0,"stops":[0.05],"deaths":1,"seen":{"predicted":1,"shown":0,"acks":1,"corrected":0,"lateKil |
| fixes | `fixhits-pins` | 2 | crucible | loop | clean | pass | 13 / 0 | `19b1f47` |  |
| fixes | `fixhits-pins/prediction-on` | 2 | crucible | loop | bad | pass | 9 / 0 | `2f58315` |  |
| fixes | `fixhits-pins/prediction-on` | 2 | crucible | loop | clean | pass | 9 / 0 | `2f58315` |  |
| fixes | `fixhits-predict` | 3 | crucible | loop | bad | pass | 11 / 0 | `42e7c20` |  |
| fixes | `fixhits-predict` | 3 | crucible | loop | clean | pass | 11 / 0 | `19b1f47` |  |
| fixes | `fixsession-callins` | 3 | outpost | loop | bad | pass | 24 / 0 | `2f58315` |  |
| fixes | `fixsession-callins` | 3 | outpost | loop | clean | pass | 24 / 0 | `19b1f47` |  |
| fixes | `fixsession-reload/defense` | 2 | defense | loop | bad | pass | 6 / 0 | `42e7c20` |  |
| fixes | `fixsession-reload/defense` | 2 | defense | loop | clean | pass | 6 / 0 | `2f58315` |  |
| fixes | `fixsession-reload/hostlate` | 3 | crucible | loop | bad | pass | 8 / 0 | `42e7c20` |  |
| fixes | `fixsession-reload/hostlate` | 3 | crucible | loop | clean | pass | 8 / 0 | `2f58315` |  |
| fixes | `fixsession-reload/lobby` | 3 | crucible | loop | bad | pass | 19 / 0 | `19b1f47` |  |
| fixes | `fixsession-reload/lobby` | 3 | crucible | loop | clean | pass | 19 / 0 | `2f58315` |  |
| fixes | `fixsession-return` | 3 | crucible | loop | bad | pass | 26 / 0 | `42e7c20` |  |
| fixes | `fixsession-return` | 3 | crucible | loop | clean | pass | 26 / 0 | `19b1f47` |  |
| fixes | `fixtail-rules` | 3 | crucible | loop | bad | pass | 75 / 0 | `19b1f47` |  |
| fixes | `fixtail-rules` | 3 | crucible | loop | clean | pass | 75 / 0 | `19b1f47` |  |
| fixes | `fixtail-rules/humans` | 2 | outpost | loop | bad | pass | 36 / 0 | `19b1f47` |  |
| fixes | `fixtail-rules/humans` | 2 | outpost | loop | clean | pass | 36 / 0 | `19b1f47` |  |
| fixes | `fixtail-small` | 3 | crucible | loop | bad | pass | 18 / 0 | `19b1f47` |  |
| fixes | `fixtail-small` | 3 | crucible | loop | clean | pass | 18 / 0 | `19b1f47` |  |
| fixes | `fixtail-small/humans` | 3 | outpost | loop | bad | pass | 19 / 0 | `19b1f47` |  |
| fixes | `fixtail-small/humans` | 3 | outpost | loop | clean | pass | 19 / 0 | `19b1f47` |  |
| gore | `gore-bytes` | 3 | crucible | loop | clean | pass | 9 / 0 | `19b1f47` |  |
| gore | `gore-shots` | 3 | crucible | loop | bad | pass | 267 / 0 | `93cac4d` |  |
| gore | `gore-shots` | 3 | crucible | loop | clean | pass | 267 / 0 | `19b1f47` |  |
| gore | `gore-shots` | 3 | crucible | rtc | clean | pass | 267 / 0 | `93cac4d` |  |
| guest | `guest-seat/campaign` | 3 | campaign | loop | clean | pass | 67 / 0 | `2f58315` |  |
| guest | `guest-seat/crucible` | 3 | crucible | loop | clean | pass | 75 / 0 | `2f58315` |  |
| guest | `guest-seat/defense` | 3 | defense | loop | clean | pass | 71 / 0 | `2f58315` |  |
| guest | `guest-seat/foreclosure` | 3 | foreclosure | loop | clean | pass | 67 / 0 | `2f58315` |  |
| guest | `guest-seat/outpost` | 3 | outpost | loop | clean | pass | 75 / 0 | `2f58315` |  |
| guest | `guest-seat/outpost@office` | 3 | outpost (office) | loop | clean | pass | 75 / 0 | `2f58315` |  |
| missions | `missions-play/campaign` | 2 | campaign | loop | bad | pass | 242 / 0 | `42e7c20` |  |
| missions | `missions-play/campaign` | 2 | campaign | loop | clean | pass | 242 / 0 | `19b1f47` |  |
| missions | `missions-play/campaign` | 2 | campaign | rtc | clean | pass | 242 / 0 | `19b1f47` |  |
| missions | `missions-play/foreclosure` | 2 | foreclosure | loop | bad | pass | 187 / 0 | `42e7c20` |  |
| missions | `missions-play/foreclosure` | 2 | foreclosure | loop | clean | pass | 187 / 0 | `19b1f47` |  |
| old | `baseline` | 2 | crucible | loop | clean | pass | 8 / 0 | `19b1f47` |  |
| old | `dad/force` | 2 | crucible | rtc | clean | pass | 11 / 0 | `19b1f47` |  |
| old | `dad/ready` | 2 | crucible | rtc | clean | pass | 11 / 0 | `19b1f47` |  |
| old | `drops` | 2 | crucible | loop | bad | pass | 12 / 0 | `42e7c20` |  |
| old | `drops` | 2 | crucible | loop | clean | pass | 12 / 0 | `19b1f47` |  |
| old | `lobby` | 2 | crucible | loop | bad | pass | 14 / 0 | `19b1f47` |  |
| old | `lobby` | 2 | crucible | loop | clean | pass | 14 / 0 | `2f58315` |  |
| old | `lobby` | 2 | crucible | rtc | clean | pass | 14 / 0 | `19b1f47` |  |
| old | `mission` | 2 | campaign | loop | bad | pass | 6 / 0 | `42e7c20` |  |
| old | `mission` | 2 | campaign | loop | clean | pass | 6 / 0 | `19b1f47` |  |
| old | `modes/defense` | 2 | defense | loop | bad | pass | 4 / 0 | `42e7c20` |  |
| old | `modes/defense` | 2 | defense | loop | clean | pass | 4 / 0 | `19b1f47` |  |
| old | `modes/humans` | 2 | outpost | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `modes/humans` | 2 | outpost | loop | clean | pass | 5 / 0 | `19b1f47` |  |
| old | `modes/office` | 2 | crucible (office) | loop | bad | pass | 4 / 0 | `42e7c20` |  |
| old | `modes/office` | 2 | crucible (office) | loop | clean | pass | 4 / 0 | `19b1f47` |  |
| old | `picker/desktop` | 2 | crucible | rtc | clean | pass | 8 / 0 | `2f58315` |  |
| old | `picker/phone` | 2 | crucible | rtc | clean | pass | 2 / 0 | `19b1f47` |  |
| old | `robust` | 2 | crucible | loop | clean | pass | 7 / 0 | `19b1f47` |  |
| old | `smoke/campaign` | 2 | campaign | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/campaign` | 2 | campaign | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/crucible` | 2 | crucible | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/crucible` | 2 | crucible | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/crucible` | 2 | crucible | rtc | clean | pass | 5 / 0 | `19b1f47` |  |
| old | `smoke/crucible` | 4 | crucible | loop | clean | pass | 5 / 0 | `19b1f47` |  |
| old | `smoke/crucible@office` | 2 | crucible (office) | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/crucible@office` | 2 | crucible (office) | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/defense` | 2 | defense | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/defense` | 2 | defense | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/foreclosure` | 2 | foreclosure | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/foreclosure` | 2 | foreclosure | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/outpost` | 2 | outpost | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/outpost` | 2 | outpost | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `smoke/outpost@office` | 2 | outpost (office) | loop | bad | pass | 5 / 0 | `42e7c20` |  |
| old | `smoke/outpost@office` | 2 | outpost (office) | loop | clean | pass | 5 / 0 | `2f58315` |  |
| old | `stage3` | 2 | crucible | loop | bad | pass | 12 / 0 | `42e7c20` |  |
| old | `stage3` | 2 | crucible | loop | clean | pass | 12 / 0 | `19b1f47` |  |
| old | `stage3` | 2 | crucible | rtc | clean | pass | 12 / 0 | `19b1f47` |  |
| session | `session-blip` | 2 | crucible | loop | bad | pass | 9 / 0 | `19b1f47` |  |
| session | `session-blip` | 2 | crucible | loop | clean | pass | 9 / 0 | `2f58315` |  |
| session | `session-drop` | 2 | crucible | rtc | clean | pass | 7 / 0 | `93cac4d` |  |
| session | `session-hostquit` | 3 | crucible | loop | bad | pass | 11 / 0 | `93cac4d` |  |
| session | `session-hostquit` | 3 | crucible | loop | clean | pass | 11 / 0 | `2f58315` |  |
| session | `session-late` | 2 | crucible | loop | bad | pass | 9 / 0 | `3350938` |  |
| session | `session-late` | 2 | crucible | loop | clean | pass | 9 / 0 | `2f58315` |  |
| session | `session-modes` | 2 | every mode | loop | bad | pass | 30 / 0 | `3350938` |  |
| session | `session-modes` | 2 | every mode | loop | clean | pass | 30 / 0 | `2f58315` |  |
| session | `session-noshow` | 2 | crucible | loop | bad | pass | 8 / 0 | `3350938` |  |
| session | `session-noshow` | 2 | crucible | loop | clean | pass | 8 / 0 | `2f58315` |  |
| session | `session-password` | 2 | crucible | loop | bad | pass | 8 / 0 | `3350938` |  |
| session | `session-password` | 2 | crucible | loop | clean | pass | 8 / 0 | `2f58315` |  |
| session | `session-reload` | 3 | crucible | loop | bad | pass | 9 / 0 | `252a8a3` |  |
| session | `session-reload` | 3 | crucible | loop | clean | pass | 9 / 0 | `2f58315` |  |
| session | `session-start` | 3 | crucible | loop | bad | pass | 18 / 0 | `3350938` |  |
| session | `session-start` | 3 | crucible | loop | clean | pass | 18 / 0 | `2f58315` |  |
| session | `session-start` | 3 | crucible | rtc | clean | pass | 18 / 0 | `93cac4d` |  |
| session | `session-start` | 4 | crucible | loop | clean | pass | 21 / 0 | `19b1f47` |  |
| session | `session-three` | 3 | crucible | loop | bad | pass | 45 / 0 | `93cac4d` |  |
| session | `session-three` | 3 | crucible | loop | clean | pass | 45 / 0 | `2f58315` |  |
| team | `team-break` | 3 | crucible | loop | bad | pass | 27 / 0 | `93cac4d` |  |
| team | `team-break` | 3 | crucible | loop | clean | pass | 27 / 0 | `19b1f47` |  |
| team | `team-break` | 4 | crucible | loop | clean | pass | 30 / 0 | `19b1f47` |  |
| team | `team-endings/humans` | 2 | outpost | loop | bad | pass | 18 / 0 | `93cac4d` |  |
| team | `team-endings/humans` | 2 | outpost | loop | clean | pass | 18 / 0 | `19b1f47` |  |
| team | `team-endings/mission` | 2 | campaign | loop | bad | pass | 20 / 0 | `93cac4d` |  |
| team | `team-endings/mission` | 2 | campaign | loop | clean | pass | 20 / 0 | `19b1f47` |  |
| team | `team-endings/wipe` | 2 | crucible | loop | bad | pass | 32 / 0 | `19b1f47` |  |
| team | `team-endings/wipe` | 2 | crucible | loop | clean | pass | 32 / 0 | `19b1f47` |  |
| team | `team-endings/wipe` | 2 | crucible | rtc | clean | pass | 32 / 0 | `93cac4d` |  |
| team | `team-endings/wipe` | 4 | crucible | loop | clean | pass | 60 / 0 | `19b1f47` |  |
| team | `team-rejoin` | 2 | crucible | loop | bad | pass | 25 / 0 | `93cac4d` |  |
| team | `team-rejoin` | 2 | crucible | loop | clean | pass | 25 / 0 | `19b1f47` |  |
| team | `team-rejoin` | 2 | crucible | rtc | clean | pass | 25 / 0 | `93cac4d` |  |
| team | `team-solo` | 1 | crucible | one page | clean | pass | 6 / 0 | `19b1f47` |  |
| team | `team-ui` | 2 | crucible | loop | bad | pass | 17 / 0 | `93cac4d` |  |
| team | `team-ui` | 2 | crucible | loop | clean | pass | 17 / 0 | `19b1f47` |  |
| time | `time-slowhost` | 2 | crucible | loop | clean | pass | 11 / 0 | `e0334ec` |  |
| time | `time-solo` | 1 | crucible | one page | clean | pass | 11 / 0 | `e0334ec` |  |
| time | `time-team` | 2 | crucible | loop | bad | pass | 96 / 0 | `42e7c20` |  |
| time | `time-team` | 2 | crucible | loop | clean | pass | 96 / 0 | `e0334ec` |  |
| time | `time-team` | 2 | crucible | rtc | clean | pass | 96 / 0 | `42e7c20` |  |
| time | `time-team` | 4 | crucible | loop | clean | pass | 92 / 0 | `2f58315` |  |
| weapons-fx | `fx-matrix` | 3 | crucible | loop | bad | pass | 1844 / 0 | `19b1f47` |  |
| weapons-fx | `fx-matrix` | 3 | crucible | loop | clean | pass | 1844 / 0 | `19b1f47` |  |
| weapons-fx | `fx-matrix` | 3 | crucible | rtc | clean | pass | 1844 / 0 | `93cac4d` |  |
| wire | `wire-heavy` | 4 | crucible | loop | bad | pass | 4 / 0 | `42e7c20` |  |
| wire | `wire-heavy` | 4 | crucible | loop | clean | pass | 4 / 0 | `19b1f47` |  |
| wire | `wire-stall` | 4 | crucible | loop | clean | pass | 25 / 0 | `19b1f47` |  |
| world-a | `world-cache/campaign` | 2 | campaign | loop | bad | pass | 9 / 0 | `93cac4d` |  |
| world-a | `world-cache/campaign` | 2 | campaign | loop | clean | pass | 9 / 0 | `e0334ec` |  |
| world-a | `world-cache/foreclosure` | 2 | foreclosure | loop | bad | pass | 9 / 0 | `93cac4d` |  |
| world-a | `world-cache/foreclosure` | 2 | foreclosure | loop | clean | pass | 9 / 0 | `e0334ec` |  |
| world-a | `world-drops` | 3 | crucible | loop | bad | pass | 18 / 0 | `93cac4d` |  |
| world-a | `world-drops` | 3 | crucible | loop | clean | pass | 18 / 0 | `e0334ec` |  |
| world-a | `world-drops` | 3 | crucible | rtc | clean | pass | 18 / 0 | `42e7c20` |  |
| world-a | `world-pods` | 2 | crucible | loop | bad | pass | 16 / 0 | `93cac4d` |  |
| world-a | `world-pods` | 2 | crucible | loop | clean | pass | 16 / 0 | `e0334ec` |  |
| world-a | `world-pods` | 2 | crucible | rtc | clean | pass | 16 / 0 | `42e7c20` |  |
| world-a | `world-pods` | 4 | crucible | loop | clean | pass | 14 / 0 | `2f58315` |  |
| world-a | `world-pods/outpost` | 2 | outpost | loop | bad | pass | 16 / 0 | `93cac4d` |  |
| world-a | `world-pods/outpost` | 2 | outpost | loop | clean | pass | 16 / 0 | `e0334ec` |  |
| world-a | `world-props` | 2 | crucible | loop | bad | pass | 14 / 0 | `93cac4d` |  |
| world-a | `world-props` | 2 | crucible | loop | clean | pass | 14 / 0 | `e0334ec` |  |
| world-a | `world-props/office` | 2 | crucible (office) | loop | bad | pass | 16 / 0 | `93cac4d` |  |
| world-a | `world-props/office` | 2 | crucible (office) | loop | clean | pass | 16 / 0 | `e0334ec` |  |
| world-b | `worldb-defense` | 2 | defense | loop | bad | pass | 64 / 0 | `93cac4d` |  |
| world-b | `worldb-defense` | 2 | defense | loop | clean | pass | 64 / 0 | `e0334ec` |  |
| world-b | `worldb-defense` | 2 | defense | rtc | clean | pass | 64 / 0 | `42e7c20` |  |
| world-b | `worldb-defense` | 4 | defense | loop | clean | pass | 79 / 0 | `2f58315` |  |
| world-b | `worldb-prisoners` | 3 | outpost | loop | bad | pass | 34 / 0 | `93cac4d` |  |
| world-b | `worldb-prisoners` | 3 | outpost | loop | clean | pass | 34 / 0 | `e0334ec` |  |
| world-b | `worldb-props` | 3 | outpost | loop | bad | pass | 40 / 0 | `93cac4d` |  |
| world-b | `worldb-props` | 3 | outpost | loop | clean | pass | 40 / 0 | `e0334ec` |  |
| world-b | `worldb-vehicles` | 2 | defense | loop | bad | pass | 27 / 0 | `93cac4d` |  |
| world-b | `worldb-vehicles` | 2 | defense | loop | clean | pass | 27 / 0 | `e0334ec` |  |
<!-- ledger:end -->

## Cloudflare worker: relay + error log (TURN setup, once by the owner)

Most pairs of home connections link directly. Strict routers, mobile data, some offices and some university networks do not; for those
the browsers need a relay, TURN. Cloudflare's is free for the first 1,000 GB a month (shared with its SFU), then $0.05/GB; a 3-hour
evening with three friends through it is about 1.5 GB at the measured rates. Its credentials must be minted with a secret key, so a tiny
Cloudflare Worker does that and the page only knows the Worker's address.

1. Sign up or log in at dash.cloudflare.com (free plan).
2. In the left menu open **Realtime** and choose **TURN Server** (if the menu has moved, search the dashboard for "TURN"). Click
   **Create** (or "Create TURN app"), name it `op2-turn`, create it. The page shows a **Turn Token ID** and an **API Token**. Copy both
   somewhere safe now: the API Token is shown once.
3. In the left menu open **Workers & Pages** > **Create** > **Create Worker** (the "Hello World" starter is fine). Name it `op2-turn`
   and click **Deploy**.
4. Click **Edit code**. Delete everything in `worker.js`, paste the whole of `tools/turn-worker/worker.js` from this repo, click **Deploy**.
5. Back on the Worker, open **Settings** > **Variables and Secrets** > **Add**:
   - Type **Secret**, name `TURN_KEY_ID`, value: the Turn Token ID from step 2.
   - Type **Secret**, name `TURN_KEY_API_TOKEN`, value: the API Token from step 2.
   - Type **Secret**, name `LOG_READ_KEY`: generate a fresh random key (at least 32 random bytes) in your password manager. Keep it
     there; the local reading tool uses the same value. Never paste it into this repo, a URL, or any `VITE_` variable.
   - Type **Text**, name `ALLOWED_ORIGINS`, value: your game's **origin**, e.g. `https://jaredb650.github.io` (no project path).
     If omitted it defaults to `https://jaredb650.github.io`. Local `http://localhost` and `http://127.0.0.1` on any port also work.
   Click **Deploy** (or **Save and deploy**).
6. Copy the Worker's address from its overview, e.g. `https://op2-turn.yourname.workers.dev`. Open it in a browser tab: you should see
   JSON starting `{"iceServers":[`. If it says a variable is not set, recheck step 5.
7. Put that address in the game: in `src/net/turn.ts` set `const WORKER_URL = 'https://op2-turn.yourname.workers.dev';`, commit and
   push. That is the only config slot; the address is not a secret (the key stays in the Worker). A build can also set `VITE_TURN_URL`.
8. In Cloudflare's left menu open **Storage & databases** > **D1 SQL Database** > **Create database**, name it `op2-logs`, and create
   it on the free plan. Open that database's **Console**, paste the contents of `tools/turn-worker/schema.sql`, and click **Execute**.
   If the console accepts only one statement at a time, execute the `CREATE TABLE` first and then the `CREATE INDEX`.
9. Return to **Workers & Pages** > `op2-turn` > **Bindings** > **Add binding** > **D1 database**. Variable name: **`LOG_DB`**.
   Select **`op2-logs`**, click **Add binding**, and deploy the Worker again.
10. Worker > **Settings** > **Triggers** > **Cron Triggers** > **Add**. Use **`0 * * * *`** (hourly) and save. The scheduled handler
    deletes reports older than 30 days; writes also delete expired rows, and reads always exclude them. With no traffic, physical
    deletion can lag expiry by up to an hour. D1 backups may follow Cloudflare's separate recovery window.
11. On the owner's computer, create `~/.config/op2/` and save **only** the `LOG_READ_KEY` value in `~/.config/op2/errlog.key` using
    a local editor. Make the directory private (`chmod 700 ~/.config/op2`) and the file private (`chmod 600 ~/.config/op2/errlog.key`).
    The file is outside the checkout. Do not send its contents to players or put it in build/deploy settings.
12. After the configured game is deployed, load it once and run from the repository: `node tools/scripts/errlog.mjs`. It reads the
    public Worker address from `src/net/turn.ts` and the private local key, then lists code counts, likely fault category, platform
    families and the three latest examples per code. `--since 2026-11-17T00:00:00Z --limit 1000` selects a window (maximum 1000 rows).
    `--raw` prints JSON. A full limit means the summary is truncated; narrow the time window. Read access is read-only and uses an
    Authorization header; the tool never prints the key. `VITE_TURN_URL` can override the address for a local configured build.

### Anonymous diagnostics and limits

The same public Worker address enables `POST /log` and key-protected `GET /logs`. Until it is filled in, reporting is a no-op.
The client queues up to 150 events per page session, deduplicates repeated errors for a minute, and sends at most five per batch every
five seconds or on exit. Each connection attempt resets deduplication so retrying is recorded. Delivery is best effort: closing or
crashing the browser, an offline connection, an opt-out or a blocked Worker can prevent delivery. It cannot guarantee every crash.
The last 50 reports are kept in localStorage for **Copy error report**, across reloads; this browser-local history does not expire on
its own. **Settings > Privacy > Anonymous error reports > Off** stops collection and sending and clears this history and the
pending queue immediately. Local copy still includes the current displayed technical error when reporting is off.

Reports contain a random session id, build commit, contract, host/guest/solo role, SHA-256 lobby digest, coarse browser/OS and memory
bucket, catalog code/message, trimmed stack frames and technical stage/candidate counts. No callsigns, chat, passwords, raw lobby
codes, full user agents, GPU model or ICE addresses are sent. A lobby digest pairs host and guest; it is pseudonymous, not a strong
secret (invite codes have a small search space). The Worker never stores IPs: it uses only ephemeral minute-window SHA-256 IP counters
in isolate memory, capped at 30 write requests per minute per IP and 4096 counters; this is a best-effort abuse guard per isolate,
not a global quota. `POST /log` caps streamed request bytes at 8192, accepts 1–5 strictly shaped events, and bounds field lengths.
D1 retains reports for 30 days. Anonymous submissions are untrusted evidence; a fault tag is a triage hint, not proof of cause.
Keep Cloudflare Worker **Observability > Logs** disabled if you do not want Cloudflare request diagnostics retained separately.

The game isolates throwing frame systems and reports each system's first failure; remaining systems and future frames keep ticking.
Boot failures and lost WebGL contexts show a friendly catalog message, Reload, and a Details disclosure with Copy error report.
Join failures use the same panel and preserve the more specific ICE guidance under Details. Kick and desync codes are available in the
catalog, but the current lobby protocol has no kick action or authoritative desync detector; those future call sites must use them.

The game asks the Worker once before joining (4 s at most; it never blocks a lobby if the Worker is down), caches the answer for an hour
in the tab, drops the port-53 entries that hang browsers, and passes the rest to trystero as `turnConfig`. The lobby's notes change to
say the relay is on.

**Without TURN** a pair that cannot link directly gets, after trystero gives up on the connection: "Found the lobby, but your networks
can't connect directly. Set up TURN (docs/notes/coop.md) or try a different network." A guest that never even finds the host gets the
30-second "No lobby answered" with the same advice. **Free public TURN:** none was found that is both genuinely free and reputable
without an account: the anonymous "Open Relay" credentials Metered used to publish are gone (it now needs a signup and a key in the
page), and the others are trials. Cloudflare's free tier is the free option, so there is no anonymous fallback built in.

## Stage 3: the Crucible together

- **Down, revive, bleed-out.** At 0 health a player is DOWN, not dead: `Player.downed` lets them look around and crawl (1.3 m/s) but
  not shoot. A teammate holding E within 2.4 m for `ALLY.revive` seconds (the allies' hold, `OrderKey`; no stim spent) gets them up at
  40 health where they lay; the host checks the two bodies really were within 4.5 m. After 30 s (`BLEED_MS`) down they are DEAD.
- **Spectate.** The dead ride over a living teammate's shoulder (`camera.setSeat`, gun hidden); Fire cycles teammates.
- **Respawn.** The dead and anyone still down come back at the spawn **when the wave is cleared**, so everyone shops; a second
  pass runs as the next wave starts. (Before the overhaul: only the dead, only at wave start.)
- **Wipe.** Nobody up: the run is over for everyone. The final board (kills, score, credits, downs, revives, ping) shows on every
  screen with its buttons; 20 s later (or the host's button or Enter) everyone is back in the same lobby. A co-op run never writes
  a solo high score. Every other ending goes through the same board: see "The team's rules".
- **Economy: each player's own purse.** Every browser runs its own Crucible shop and credits. The host attributes every kill
  (`world/credit.ts`, rules in "The team's rules").
  A teammate's kill skips the host's score, combo, perks, kill pay, sword ammo and run report (`CoopWorld.notMine`). A guest replays its
  own kills (the host's `kill` event carries the killer's slot and the headshot) as local `enemy:killed`, so its score, combo, perks,
  call-in offers and kill pay work as solo. **Shared wave bonus: every player, alive, down or dead, is paid the full wave-clear pay**,
  because the host's `wave:clear` is replayed on every guest (with `wave:start`: banners, shop breaks, supply pods, ammo top-up).
- **Loot and the shop.** Since the overhaul there is one supply pod and one weapon cache for everyone, at the same spot on every
  screen; each player shops there with their own purse, and takes their own share of a cache. Ordinary pickups are still each
  player's own. See "The shared world" above. The pod's shop opens over the live world (the co-op "paused" state releases
  controls but never stops the clock).
- **Slow motion.** One player slows everyone, and every screen says who: see "Time: the team's slow motion" below.
- **Call-ins.** Each player calls their own (earned from their own combo). A strike, the AA sentry, the mech, the door gunner or the
  AC-130 runs on the caller's screen; its damage reaches the host as call-in claims, with no line-of-sight test and no time limit
  (see "Claims"; only the instakills need a call-in announced in the last 10 minutes). Every explosion anyone's game makes is
  drawn and heard on every screen (`boom`), and the others get a feed line "VIPER called in AIRSTRIKE". Since the overhaul
  the call-in itself plays on every screen: see "Call-ins on every screen".
- **Bodies.** A friend holds the nearest baked prop to their gun (SMG, shotgun, launcher, minigun, pistol, sniper rifle, blade, flamer),
  and everything their gun does is drawn from it (see "Weapons on other screens"). Poses: crouch, slide (a crouch at speed), wall run left and right (lean),
  jump and mantle (the airborne gait), downed (prone), kneeling over a friend they revive. Tags sit above the head, clear of the HUD's
  chest-height markers; a downed friend's tag turns red with their seconds left. Implant parts are not drawn (not cheap).
- **HUD.** Teammates strip at the top (health, DOWN/DEAD, SHOPPING or IN A MENU, CHEATS, READY, ping); the break's clock and vote
  under it; the kill feed at the left; teammates on the minimap; Tab board; Enter chat (Esc cancels; lines show in the feed);
  revive prompt over the downed friend; the end-of-run board with its buttons.
- **Esc never pauses co-op** (stage 1). Leaving: the host's "End match (all to lobby)", a guest's "Leave match (to lobby)".

## Time: the team's slow motion

**SLOWMO length (Implants v2).** A guest's request carries the perk's own length at its Mk tier (`progression.perkSeconds`: 5 / 6.25 / 7.5 s, plus a 0.25 s margin). The host clamps every request to the kind's cap: SLOWMO 7.75 s (the Mk III length), Time Warp 5.5 s, so a forged 20 s is cut short. The 12 s team budget and the down/dead rule are unchanged. Proof: `tools/scripts/coop-time-mk3.mjs` (`time-mk3` in coop-all).

The owner's rule (decision 3 of the overhaul): **one player slows everyone, and every screen says who and with what. No slow-mo
starts on any screen without that notice**, the causer's own screen included.

**What slows the world, for everyone:** the Focus brain chip (0.35x), the SLOWMO perk and a Time Warp capsule (0.25x), and a
boss's death (0.4x Juggernaut, 0.45x Titan). These are the scales and blend-ins of single player. **What does nothing in co-op:**
hit-stop (every freeze-frame: gore, perks, call-ins, bosses, the Lance), the Judge's fan half speed, the solo death beat
(`hud-death`) and the dev panel's world speed. A freeze-frame or the fan would put the whole team in and out of slow motion many
times a minute.

**How it feels.** The world clock slows on every screen: enemies, their projectiles, physics, ragdolls, gore, particles, the
audio's pitch, and for SLOWMO and Time Warp the SLOWMO colour grade. Each player's own clock does not: body, aim, guns, reloads,
stims and the Focus meter keep full speed, exactly as in single-player slow-mo. A guest's screen in a teammate's slow-mo runs the
same code path as a solo screen in its own slow-mo (one shared request on `GameTime`, `dt` scaled, `playerDt` not), so whatever
single player does with tracers, impacts and the viewmodel, a guest does too. Other players' bodies are drawn from their pose
stream on real time, so they move at full speed through the slowed world, as the player does on their own screen. The world blends
in over the cause's own time (0.05 to 0.18 s) and back over **0.5 s** (0.6 s after a boss), on every screen's own clock, so a late
or lost message never makes a step. In co-op the blends run on true wall time (`GameTime.tick`, `blend`), so a screen with long
frames is back at full speed when the others are; single player blends on its clamped step, as before.

**The notice** (`world/slowNotice.ts`): top centre under the teammates strip. Top centre is shared, top to bottom: the
teammates strip, the break's ready-vote chip, this notice, the wave banner. Each makes room for the one above
(`ui/css/cooptime.css`): the notice drops under the chip in a break, and the wave banner comes in under the notice, a line
lower for each player slowing the world, so none is drawn over another (before, the notice sat on "WAVE 7" by 28 px at
1440x900; look-check `tools/scripts/coop-fixgame-notice.mjs`, 37 box checks on both screens). One line per cause in the causer's colour:
"KESTREL used Focus", "KESTREL earned SLOWMO", "KESTREL took Time Warp", "KESTREL killed the JUGGERNAUT" ("The TITAN is dead"
when no player did it); your own carries "(you)". Under them "WORLD AT 0.35x · YOU AT FULL SPEED", and a bar per line that
drains to its end. When the last one ends it reads "WORLD BACK TO FULL SPEED" for 1.1 s, then goes. A teammate's slow-mo also
plays `time_warp_in` and `time_warp_out`; the causer hears what single player plays.

**Rules (the host's `SlowBoard`, `world/slow.ts`):**

| Rule | Value |
|---|---|
| Two players at once | The deeper scale wins; both are named, each with its own bar. The world eases between scales |
| Asking again while yours runs (a second Time Warp) | Its clock goes back to full. It never adds |
| Longest one request can run | Focus 4.5 s, SLOWMO and Time Warp 5.5 s, a boss's death 9 s (real time). Focus asks for what its meter holds |
| Each player's own limits | Unchanged: Focus's 4 s meter, 25% to start, 1.5 s rest, 18 s refill; a perk's 5 s; SLOWMO's rearm |
| Down or dead | Refused ("NO SLOW-MO WHILE DOWN"); whatever they had running ends. The same when a player leaves |
| A lobby walk (a session with no world yet) | Focus is refused ("NO FOCUS BRAIN CHIP IN THE LOBBY"): there is no host clock to ask and nobody to show the notice to, and no slow-mo starts without it |
| The team's budget | Players can keep the world slow **12 s in a row**. The budget fills at 1 s per second of full speed. Run dry, the world returns to full speed and nothing a player asks for is granted until **3 s** are back ("TEAM SLOW-MO SPENT · 3 S"). So: at most 12 s at once, and half the time over a long fight |
| A boss's death | The world's own: never refused, spends none of the budget |

A lone player's Focus (4 s of every 23.5) and SLOWMO never meet the budget; it exists for three or four players chaining.

**Wire** (reliable `action` lane):

| Event | Direction | Fields |
|---|---|---|
| `slow` | Guest to host | `id` (`focus`, `slowmo`, `timeWarp`), `on`, `s` seconds it means to run |
| `slowstate` | Host to guests | `list` of `{ k kind, s slot (-1 the world), sc scale, ms left, of ms granted, nm boss name }`, `lock` ms until the budget allows a new one |
| `slowno` | Host to one guest | `id`, `why` (`down`, `spent`), `ms` to wait |

`slowstate` goes out on every change, every 250 ms while the world is slow and every 2 s otherwise, so a lost message or a late
joiner is put right within a quarter second. Every entry also carries its own end: a guest lets go of an entry 0.5 s after its
deadline if the end never arrives. A guest's own request is applied on its own screen at once and confirmed by the next state
(700 ms to arrive, or it comes off), so the key has no network lag. Asking again while it runs does not renew those 700 ms:
when the host ends a slow-mo its owner keeps re-asking for, that screen lets go with everyone else. **The scale is not in the snapshot header**: the periodic
`slowstate` does that job, and the snapshot lane stays the enemy-motion lane's alone.

**Code path.** `ctx.time.gate` (`core/time.ts`) is set by `Clock` while a co-op world lives. With a gate, `pushScale`, `popScale`
and `hitStop` from anywhere in the game go to the gate and not to the clock, so no system needed a co-op branch: Focus
(`contracts/chips.ts`), the perks (`progression/index.ts`) and the bosses call what they call alone. The gate keeps the four team
kinds and drops the rest. Each frame before the tick, `Clock.clock()` applies the current list with `ctx.time.share` /
`unshare` (one request per entry, so the blends are the clock's own). Focus reads `world.slowHeld('focus')` and turns off when the
host has refused or ended it. A teammate's SLOWMO look comes through `progression.shareGrade` (it ranks as the perk would).
Single player has no gate: `pushScale` is the code it was.

**Clocks, for every lane:** `ctx.time.dt` is the world clock and on a guest it now follows the team's slow-mo: everything
cosmetic that should slow with the world (replica animation, enemy projectiles in flight, gore, ragdolls, particles) uses it.
`ctx.time.playerDt` is the player's own and never slows. `ctx.time.realDt` is for UI and for other players' bodies. Enemy
interpolation between snapshots runs on the host's wall clock (`performance.now()`), never on `ctx.time.elapsed`: a slowed enemy
simply moves less between stamps. Team timers that belong to players run on real time and are not stretched by slow-mo: the
30 s bleed-out, the revive hold, the end board (a slowed bleed-out would be a free extension, since the rescuer moves at full
speed). Timers that belong to the world stretch with it: waves and breaks (the host's director on `dt`), and an enemy's blast on
a remote player, which now burns on the world clock (`Later.after`, T2).

**A slow host (T1).** `GameTime.tick` clamps a frame to 1/20 s. Alone that is right; a co-op host at 10 fps was running the world at
half speed for everyone. Now a co-op host cuts a long frame into world steps of at most 1/20 s (`GameTime.split`, `Game.run`): two
at 10 fps, up to five (4 fps), drawn once. The first step takes the frame's input; the later ones see only what is still held.
If the steps themselves are what is slow (they would cost over half the frame), there are fewer and longer ones, up to 0.125 s,
which still keeps real speed down to 8 fps. After a stall at most 0.25 s of world is played out. Guests and single player are
unchanged.
## Call-ins on every screen

The owner's rule: everyone can call them in, and it is global. A call-in made by any player plays on every screen as it does for the
caller. Damage stays the caller's: its own game claims every hit with the host, and a watcher's copy never deals any.

**How.** The caller's game sends an **order** (`cin`: which call-in, its own number 0-255, the mark, one angle, a seed) and every
other screen starts the same call-in through the *same strike class* (`progression/callins/mirror.ts`), on a context that cannot
hurt anything (`ghost.ts`): `combat.explode` and `spawnProjectile` draw, sound and shake but hurt nobody (`ExplosionSpec.cosmetic`,
`ProjectileSpec.ghost`: a copy's round bursts on the first body or wall in its way, as its caller's does), `fireRay` is a tracer and an impact, `enemies.applyDamage` and `afflict` do nothing, banners and crew
chatter are muted, no key is ever down. Each player has their own set of what a strike borrows (jet, missiles, gunship and its
rounds, both helicopters, sentry, Frame), built the first time they call something that needs it. What an order cannot say goes as
**news** (`cnews`), named by the call-in's number. A copy starts when its order arrives, so it runs one network delay behind the
caller's, in step with the kills and blasts that arrive on the same ordered lane.

| Call-in | What keeps it the same everywhere | What a watcher sees |
|---|---|---|
| Airstrike | The seed and the heading: the same Lancer, the same 24 bombs from the same places | The ring, the Lancer's pass, 24 bombs falling and their blasts, the big bomb on its drogue and its blast, flash and shake |
| Warthog | The seed and the heading | The strip, the jet on the same pass with its trails and flares, 50 shells with tracers from its nose, their blasts, the roar |
| Orbital Lance | `steer` 10 times a second (the caller's aim on the ground), `release` | The pilot laser, the column and pool following the caller's aim at the beam's own speed, the ignition blast, embers, scorch marks, the hum |
| Black Sun | The order (a place and a clock) | The singularity growing, the streaks, bodies pulled in, the implosion and its blast. The host's copy drags the real enemies; the pull tugs every player |
| Tactical Nuke | The order | The siren and countdown banner (for everyone), the missile, the white flash, the shock front, the mushroom cloud and burnt sky. The front shoves every player |
| AA sentry | The order and the seed | The pod falling on the mark, the landing blast, the gun unfolding, tracking and firing at what flies (by itself, at the same drones), powering down |
| AC-130 | Its circle is the order (centre and side) and its clock (`clock` once a second, so a screen that dropped frames does not fall behind on the circle); `round` for every round with the exact spot it flies to, `bomb`, `laser` 10 times a second while guiding, `flares`, `down` | The ship on the same circle, the ring, every 25, 40 and 105 mm round in flight with its muzzle flash and report, each round's own blast (HE, AP, flak cone, white phosphorus cloud), the glide bomb steering onto the laser, flares, the crash. The same whether the crew or a player is on the guns |
| Attack chopper, door gunner | `pose` 10 times a second (position, attitude, the gun's aim and the triggers), `flares`, `down` (with where it was and how fast it was going, so every wreck lands on the same spot), `end` | The helicopter where the caller's is, rotors and engine sound, the gun pointing where the caller's points, its cannon shells, rockets or 20 mm stream with tracers, flashes and bursts, flares, the crash and wreck |
| The Frame (drop) | The order: the spot and the facing | The pod coming down on its jets, the landing blast, the Frame standing open. Its own pilot boards it; nobody else is offered the seat |
| The Frame (crewed) | `mech`: its pose 10 times a second (feet, legs, hull, stride, sink, sway, the guns' spot, firing and jets) and a word for each shell, missile, stomp, smoke and backhand | A puppet of the same body and arms walking where the pilot walks, footfalls, jets, the rotary's tracers, 40 mm shells in flight and their blasts, pod missiles, the stomp, the smoke. The pilot's own body is not drawn while they are in it |
| A mission's courier (`flyFlight`) | As a helicopter: `pose`, `down` | The host's Packmule crossing and being shot down |

Also on the wire: `aadown` (host to one guest: the Commander's missile brought your aircraft down; the host raises
`callin:teammate` for every guest's call-in, which the Commander and the Outpost's dread hear as they hear the host's own),
`pfx` (a streak perk's effect in the world: Chain Storm's arcs, Frost Nova's ring; Skyfall, Chain Reaction and Hellfire rounds are
blasts and already travel as `boom`), and `airlift` (the skyhook: `uid`, where the hook takes the man, the heading, the seconds
until it does; every guest flies its own drone, hook and line and carries its copy of the man up).

**Blasts.** A blast is sent as `boom` unless it is `cosmetic` (it is a copy), `mirrored` (the copies draw it themselves: every
call-in's rounds, so a gunship run costs no booms at all) or `worldObject` (its owner drew it). The budget is two buckets a sender:
24 a second for anything, and 12 more that only a large blast (5 m or more) or one near another player may use, so a storm of small
far blasts is thinned first. The host keeps a pair for itself and one for each guest it relays. `CoopWorld.boomsDropped` counts
what was left out.

**Checks.** Every field of what arrives is checked, numbers are bounded and rounded to a millimetre, and a sender is capped at 4
orders, 90 news, 40 Frame messages and 30 perk effects a second. A guest's goes to the host, which stamps the caller's slot and
passes it on. A player who leaves takes their copies with them. At most 6 copies a player.

**Cost on the wire** (measured by the proof, `Callins.cost`: bytes of the events as JSON, without the lane's envelope):

| Call-in | Bytes for the whole call | Messages | Rate while it runs |
|---|---:|---:|---|
| Airstrike, Warthog, Black Sun, nuke | 123 to 127 | 2 (the order, the end) | nothing |
| AA sentry (shot down at 9 s in the proof) | 158 | 3 | nothing |
| Orbital Lance | 4,300 | 72 | 60 bytes, 10 a second, for 7 s |
| AC-130, crew on the guns (50 s of a 141 s sortie) | 12,800 | 214 | about 60 bytes a round, plus its clock once a second |
| AC-130, a player on the guns (same) | 9,300 | 164 | the same per round |
| Attack chopper (27 s) | 32,000 | 270 | a pose of about 120 bytes 10 a second: 1.2 KB/s |
| Door gunner (27 s) | 30,300 | 268 | 1.1 KB/s |
| The Frame, crewed (20 s, walking and firing) | 17,000 | 200 | a pose of about 86 bytes 10 a second, and a word a shell |

The `wire` lane will pack these (the poses are thirteen numbers as text).

**Added by the fix pass (lane "fix-session", 2026-11-19):**

- **Late and returning players.** An order carries `age`, the seconds its call-in has been running (`cin { age }`, bounded to
  900). The host tells a player who arrives every call-in running now, its own (`CallInManager.runningOrders`) and its copies of
  the other players' (`copyOrders(slot)`), each with its age (`Callins.catchUp`). A guest whose line dropped has its copies
  dropped on every other screen with the seat; when the same page is back it says again what it still has up, with ages
  (`Callins.resay`; the host passes those on under their own budget of 16 a second and does not wake the Commander again).
  The same number told twice is still one copy.
- **Copies keep the wall clock, and lose nothing to a hitch** (the second half: lane "fix-tail"). A copy is born at "now
  minus age" and each frame is run up to the wall clock since then, not to the sum of that screen's frames
  (`CallinMirror.update`). How it catches up depends on how far behind it is:
  - **In step** (under `BEHIND_S` = 0.02 s): the frame's own step, nothing more.
  - **A little behind** (a hitch, a frame rate under 20, a screenshot; under `QUIET_S` = 4 s): the same strike **faster, with
    everything drawn and heard**: up to `FAST_STEPS` = 2 more steps of the frame's own length a frame, so at most three times
    speed (four seconds are made up in two). No round, blast or sound of it is left out.
  - **Far behind** (4 s or more: a tab that was hidden, a long freeze), and **the stretch before a late or returning player
    was told** (`Copy.late`, the order's `age`): run forward in steps of 1/30 s, at most 20 s of strike time a frame, with the
    context quiet (`GhostStats.quiet`: no blast, round, tracer, sound or shake), its rounds in flight advanced with it.
  So a late joiner's gunship is on the host's place of the circle one frame after it is told, a short strike that is already
  over is never shown, one in its last moments shows only what is left, and a screen that dropped frames catches up instead
  of flying late for the rest of the strike. The gunship's own `clock` news still works and agrees with it. A strike that
  cannot be run forward blind (it throws) is dropped for that screen: the next one is seen whole.
  **The bug this replaced (2026-11-19):** the quiet path began at 0.25 s behind, so any ordinary hitch on a watcher's screen
  during an airstrike's volley cost that screen its rockets and their blasts, and one near the end cost the finale. The
  call-ins matrix showed it as "the host's copy of a guest's airstrike fires 10, then 8, of 15 rockets": the watcher that
  lost them was always the one the proof took its picture on (a 1440x900 dpr 2 screenshot freezes a page for 0.6 to 2.9 s),
  the other watcher always had 15. A unit test holds it (`copies.test.ts`: 0.7 s of hitch in the volley, 8 of 15 on the old
  code, 15 of 15 now; the same test on the code before the wall clock: 15). `mirror.stats.fast` and `.skipped` count the
  seconds made up drawn and run unseen; the matrix prints them per watcher and counts each watcher's rounds and blasts
  against the caller's own.
- **The uplink jammer holds every player.** A guest has no radio men of its own, so its game goes by the host's word
  (`commander:status`, flag `uplink`, already mirrored and told to an arriving player by `villain.ts`): `uplinkJammed()` in
  `callins/link.ts`. A guest's call under the jammer reads "HELD: UPLINK JAMMED" and goes when the jammer stops or after the
  same 12 s patience as the host's.
- **The missile an enemy fires at an aircraft** is told by the aircraft's own game as news of that call-in: `aa` (it left from
  here) and `aax` (it burst there: on the aircraft, on a flare, or spent). Every screen flying a copy flies a missile of its own
  from the same spot at its copy (the same speed, climb and turn as `antiAir.ts`), and ends it where the caller's ended.
- **The skyhook** tells a player who arrives of a drone still on its way, with the seconds it has left (`Skyhook.catchUp`),
  and of one that already has its man, with the seconds since (a negative `in`, down to `-AFTER` = -4.5 s: he hangs from the
  hook that long before he is out of sight). The copy joins the pass that far past the hook with the man on the line, and
  plays no snatch (`AirliftCopy.begin` with a negative lead). Before this a player arriving in those seconds saw a cuffed
  man rise into the air with no drone and no line.

**Not mirrored:** enemy helicopters fighting a guest's helicopter (vehicles are the host's); a mission's rides, where every
player mans their own copy. A late joiner does not see rounds that were already in flight when they arrived: decided, not
forgotten. A round is in the air for under two seconds and a page takes eight or more to arrive, its blast and its damage
reach the newcomer anyway (`boom`, the enemies' states), and telling them would mean a list of every round in flight kept
on the host for a picture nobody is there to miss.

Files: `src/progression/callins/link.ts` (the plain-number types both sides share), `ghost.ts`, `mirror.ts`, each strike's
`news`/`tell` (`shared.ts` `StrikeNet`), `src/frame/puppet.ts`, `src/enemies/outpost/airlift.ts` (`AirliftCopy`),
`src/net/world/callins.ts`, `airlift.ts`, `booms.ts`. Tests: `src/net/world/callins.test.ts`, `booms.test.ts`,
`src/progression/callins/copies.test.ts`. Proof: `tools/scripts/coop-callins-matrix.mjs`.

**Tests and proofs (2026-11-18).** Unit: `src/net/world/slow.test.ts` (the rules: scales, caps, reset not add, down, the
budget, a boss's death, a stalled host), `src/net/world/clock.test.ts` (host and two guests over the mocked transport: each
cause on every screen, two at once, the blends, refusals, a player going down or leaving, the budget, a lost start, a lost end, a
lost "I let go", a late joiner, junk from the wire, the clock given back to single player), `src/core/time.test.ts` (the gate,
single player below 20 fps unchanged, the host's steps at 15, 10, 8 and 5 fps, the stall cap, wall-time blends in co-op only),
`src/contracts/chips.test.ts` (Focus in co-op). Browser, on your own port, one run at a time:

```sh
node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 900 --script tools/scripts/coop-time-team.mjs --out tools/out/coop/time/team.png
#   COOP_PLAYERS=3, COOP_SIM=lag:120,jitter:40,loss:0.05, COOP_ONLY=late,budget (one part), COOP_SHOTS=1 with --dpr 2 --w 1440 --h 900
node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 600 --script tools/scripts/coop-time-slowhost.mjs --out tools/out/coop/time/slowhost.png
node tools/shot.mjs --port <port> --url "/?contract=crucible&autostart=1" --wait 3000 --timeout 300 --script tools/scripts/coop-time-solo.mjs --out tools/out/coop/time/solo.png
```

`coop-time-team.mjs` asserts on **every** page, for a guest's Focus, the host's Focus, both at once with a perk, a Time Warp and a
boss's death: the notice's words and the world's speed on it, the notice no later than the slowing, the world clock at the cause's
scale, the player's own clock at 1.00, walking speed and fire rate against the same page at full speed, enemies' movement against
their own speed, and a clean return to 1. Then a dropped end both ways, a late joiner mid-slow-mo, the 12 s budget and a downed
player. Two pages at 60 fps, 91 checks each (three pages: 87 checks, the late joiner left out to stay at three pages, the notice
on all three screens 13 to 50 ms after the cause, the same scales and speeds):

| | Clean network | `lag:120,jitter:40,loss:0.05` |
|---|---|---|
| Notice after the cause, causer's own screen | 9 to 36 ms | 9 to 32 ms |
| Notice after the cause, the other screen | 20 to 103 ms | 75 to 464 ms (a resent packet) |
| Back at full speed after the end | 495 to 623 ms | 500 to 767 ms |
| World clock on every screen | 0.35 / 0.25 / 0.40, exact | the same |
| Own clock | 1.00 | 1.00 |
| Walking, at full speed and in a teammate's slow-mo | 12.5 and 12.5 m/s | 12.5 and 12.5 m/s |
| Fire rate (SMG), full speed and slow-mo | 13.0 to 14.2 and 13.1 to 14.2 a second | 13.1 to 14.2 and 12.9 to 14.2 |
| Enemies against their own speed | 0.35, 0.25, 0.40 to 0.41 | 0.35, 0.23 to 0.25, 0.40 |
| A lost end (host to guests) | the guest lets go 1.0 s after the entry's own deadline | the same |
| A lost "I let go" (guest to host) | every screen at full speed 1.5 s after | 1.5 s |
| The budget, every player chaining Time Warps | slow for 12.50 to 12.53 s, then "TEAM SLOW-MO SPENT · 2 S" | the same shape |

`coop-time-solo.mjs` is the single-player reference on a solo page (11 checks): SLOWMO runs the world at 0.25 and Focus at 0.35
with the own clock at 1.00, walking 12.5 m/s before and during, the same fire rate (13.3 a second both), enemies at 0.24 and 0.33
of their speed, hit-stop intact, no gate and no notice. A teammate's slow-mo on a guest gives the same figures.
`coop-time-slowhost.mjs` (T1, 11 checks), the guest running free at about 55 fps:

| Host page | Host's world clock against real time | Guest's enemies against their own speed | World steps a second |
|---|---|---|---|
| Uncapped (60 fps) | 1.00 | 1.00 | 60 |
| 15 fps | 1.00 | 1.00 | 30 |
| 10 fps | 1.00 | 1.01 | 22 |
| 10 fps, the fix switched off (as before) | 0.50 | 0.50 | 10 |

One click of a semi-automatic on the 10 fps host fired one round, and a mouse move turned the view once. The proofs measure on
frame boundaries, wait for every page to be drawing at 15 fps before each part, and discount time a page's main thread was
blocked: the dev box is shared, and a starved page says nothing about timing.

Screenshots (dpr 2, 1440x900, `COOP_SHOTS=1`): the notice on the causer's screen and a teammate's for a Focus, two causes at once
and a boss's death.

**Not done.** Hit-stop in co-op (it would have to be per screen; owner's call). The Judge's fan slow-mo in co-op (owner's call).
KF2's "lite" slow-mo for a player far from the fight (research 5.6): everyone gets the same effect. The host's frame rate on its
team card ("host lagging"). Four pages were not run (three were). The late joiner was measured from the moment its page had finished
joining, by when the notice was already up; the quarter-second figure for it is the unit test's. Whether the notice ever sits
on top of a wave banner was not looked at.

## TIAMAT on every screen

One TIAMAT, the host's. His AI, damage, threat memory, timers, physics and every choice run on the host only; each guest
draws a copy (`src/allies/tiamat/puppet.ts`) with the same model, rig and animation, driven by what the host sends
(`src/net/world/tiamat.ts`, plan `docs/proposals/tiamat-coop.md`). Owner's decisions (2026-12-02): the host deploys and
recalls him with no limit on deploy or full-health redeploy (a guest's terminal shows "HOST DEPLOYS TIAMAT", and its
deploy and dismiss events do nothing); when anyone presses [E] TALK, everyone near hears the answer; no TIAMAT-specific
time effects (the team's slow motion rules are unchanged).

What travels:

| What | How | Size (measured) |
| --- | --- | --- |
| His pose | Binary side packet on the unreliable `world` lane (`SIDE.tiamat` = 5, after the driveables' 4, `context.ts` `sendSideBytes`), 20 a second while he is deployed (`SendClock`, 50 ms). Layout in `tiamatWire.ts`: root, yaw, velocity, action, model pose and phase, health, shield, six angles, sixteen 0..1 model inputs, beam level, and when used the aim point, throw direction and both beam ends | 79 B at rest, 121 B at most; 83 B on average in a fight; **1.67 KB/s per guest** |
| His effects and sounds | `tfx` (cosmetic: may be left out for a guest that is behind). The controller's `ctx` is a tap (`presentation.ts` `TiamatTap`): every `fx.*`, `audio.play/playOneOf/layer`, `render.lights.flash`, camera shake (`tap.shake`: each player feels it by their own distance), gun kick and howitzer round he makes is recorded as a row and replayed by `TiamatOpPlayer` on guests | about 150 B an event, 7 a second in a fight |
| His looped sounds | `tloop` (facts): start, volume, pitch, stop. Moves of a loop at most 5 a second, pitch/volume 10 | 25 B an event |
| Things a guest flies or holds | `tcue` (facts): palm orb out / gone (`orb`, `orbx`), a car, truck or tank lifted (`carry`, by the wreck's number in `vehicles.ts`), thrown (`launch`) or let go (`drop`) | 39 B |
| Deploy, recall, death | `tlife` (facts), each deploy a new generation number | 46 B |
| His lines | `tsay` (facts): line id and subject | 50 B |
| A guest's shot, blast or rocket on him | `tshot` (guest to host) | 54 B |
| A guest's [E] TALK | `ttalk` (guest to host) | 17 B |

Measured in a 30 s fight on Badlands with a barrage, the shield, a rocket catch, the eye beams, a leap and a taunt forced
in (`tools/out/tiamat-coop/bytes.mjs`): pose 1,670 B/s + events 1,322 B/s = **about 3.0 KB/s per guest**, so about
9 KB/s of host upload to three guests. The plan's budget was 5.6 KB/s per guest.

- **Generations.** Every deploy (also a full-health redeploy) gets the next number. A guest drops a pose, effect, cue or
  line of another generation; a recalled or destroyed generation is closed and never comes back, whatever arrives late. A
  pose that arrives before its deploy opens the generation (he is shown from it); the deploy then only adds its news.
  `run:start` closes the current one on a guest too.
- **Drawing him.** Poses go into a `MotionBuffer` (motion.ts) and a ring of 8 records; the copy is drawn a little in the
  past between two records (`blendPose`: the continuous inputs and angles blended, action, pose and flags from the earlier
  record; the pose phase only runs on inside one pose). Measured gap between host and guest while he walks: 0.77 m, which
  is his 6.8 m/s over the ~110 ms playback delay; 0 when he stands.
- **What a guest draws for itself from the pose:** his body and gear, the shield, the held rocket, the beams and their
  charge glow (`redBeam.ts`, from his own eye sockets to the host's beam ends), the palm orbs in flight with their trail, a
  car on his claw (posed from the guest's own model at the pose's phase), his marker with health, and the [E] TALK prompt.
  The host mutes those calls in its tap (`tap.mute`), and thins smoke trails behind things in flight to one call in three.
- **The howitzer's rounds** are a closed-form flight (`Ac130Rounds.fire`), so the guest flies its own copy from the
  recorded `fire` and it lands where the host's does; what the landing does is the host's (recorded effects, the existing
  `boom`, kill and wreck news). The host's own rounds draw from the plain `ctx`, so their trail is not recorded twice.
- **Shooting him.** On a guest the copy installs `ctx.allies.shootableProvider` and `blastReceiver`, as the host's TIAMAT
  does. A shot is tested on the copy's shape (`hitShape.ts`, shared with the controller: the four glowing weak spots
  first unless the raised shield covers that arc, then the helmet sphere and body cylinder), the shooter sees a spark and
  hears the hit at once, and the shot goes to the host as `tshot` with the host time the guest drew him at. The host
  checks it (`ClaimValidator.ally`: shape, replay by shot number, 120 a second with 240 at once, damage cut to 2,000;
  then the generation, the shooter up, and the shot starting within 15 m of the host's copy of their eye), moves the ray
  by how far he has moved and turned since that time (at most 750 ms back, from a 24-sample history of his root), and
  applies it with `TiamatAlly.applyRemoteShot` / `applyRemoteBlast`: exactly the host player's path (`takePlayerShot`),
  so a weak spot hurts, armour bounces for nothing, the shield blocks. Its sparks and sounds go to everyone but the
  shooter (`relay`). Damage is booked by player (`books.damageBy`). Player shots never feed his threat memory (the
  host's own never did), so guests count exactly as the host player does: his `player_shot` bark and talk's "you shot me"
  memory, no grudge.
- **Voice.** The host picks every line (combat barks, banter, talk answers) for whoever is in earshot of him: the radio's
  earshot test is "any player within 150 m" on a host (`radio.earshot`), so a line is picked even when the host player is
  too far to hear it. Each screen says the id with its own clip, subtitles, voice settings and 150 m rolloff from where it
  draws him (`TiamatRadio.sayLine`); a text-only line shows its subtitle only. Deploy and death lines use the radio box
  on every screen. The guest's radio never picks a line itself (`radio.puppet`).
- **[E] TALK.** The prompt is each player's own (reach, view, life, other prompts). A guest's press goes to the host
  (`ttalk`), which checks generation, a 250 ms flood gap per guest, that the guest is up and within 6.5 + 3 m, and
  answers with the host's own talk logic (`talk.answerFor`; one answer at a time, so two presses together give one answer
  and one "busy"). He turns his head to the guest he answers (`radio.talkLookFrom`); the head angles ride the pose.
- **Late join and catch-up.** `catchUp` (after the vehicles' wrecks) sends the deploy as it stands (silently), the loops
  still going, and the car in his claw; a closed generation is sent as closed.
- Single player is unchanged: the tap only passes calls on while `tap.on` is false, and the presenter is null.

- **A guest's rocket at him** has one outcome on every screen. The host's copy of a guest's round carries
  `seat << 16 | number` (weapons/watch.ts, the seat as the host numbers that player), so the wire names the shooter by
  lobby slot and their own round number (`tcue` `rkt`, `i` and `sl`); each screen works out its own key. Either his scan
  on the host catches (or blocks) the copy first: every screen retires that rocket, the shooter's own one mid-air, with no
  blast (measured: retired on the guest, no damage). Or the guest's own rocket reaches its copy of him first: the guest
  holds it (`allies.interceptRocket` on the copy: no blast) and tells the host (`tshot` with `rk`); the host retires its
  copy and catches it if he can (`TiamatAlly.catchRemoteRocket`, the host player's rule), else draws the rocket's blast
  on every screen and applies it as the host player's rocket. A later word about the same rocket does nothing.

Not done yet: thrown soldiers fly as the existing enemy replicas and ragdolls do, with no extra flight correction; the
plan's per-object flight correction rows were not needed and are not sent; the terminal's status line on a guest is
read when the tab opens and not refreshed while it stays open.

Proof: `tools/scripts/coop-tiamat.mjs` (coop-all `tiamat`, lane call-ins; also `tiamat/endless_war`). Unit tests:
`src/net/world/tiamatWire.test.ts`, `src/net/world/tiamat.test.ts`, `src/allies/tiamat/presentation.test.ts`, the
co-op block of `src/allies/tiamat/tiamat.test.ts`, and the big-ally block of `src/net/authority.test.ts`.

## Stage 4: Endless Humans, Outpost Defense, any map

The host runs the world for all three survival modes, on whichever map the lobby picked; nothing in `src/net` names a map, so the Office
(`Crucible: Office`, `Humans: Office`) needed no code of its own.

- **Endless Humans.** The snapshot carries each man's posture (hands up, kneeling, cuffed, cowering, in cover, crouched, down) and a
  "can be cuffed" bit. A guest holds E on a surrendered man in reach and in view; the host cuffs him for them through the drone's own
  cuff (not the prisoners' key path, which would drop whatever the host holds). When the drone secures him the bounty moves from the
  host's purse to the captor's. Grabbing a man as a shield and questioning him stay the host's own. Trucks, humvees and tanks are drawn
  on the guests at 5 Hz; a guest's bullets, rockets and blasts are applied to them on the host as claims (`vhit`). Squad chatter
  and voices replicate (stage 2). The Commander's box on guests shows only what reaches them.
- **Outpost Defense.** Every player deploys from their own loadout screen and spends their own credits at the Armoury and Infirmary,
  over the live world. The fort is one fort for the team since the overhaul: see "Outpost Defense: one fort" below.
  The garrison runs on the host and is drawn on guests at 5 Hz with posture and tracers. Kill pay goes to the killer, wave pay to all.

## Outpost Defense: one fort (overhaul, lane world-b)

The fort is the host's and every guest sees and uses the same one. `src/net/world/fort.ts` carries it; `world/structures.ts` and
`contracts/defense/` each have a small `link` the module sets once the world is up (null in a solo run, where nothing changed).

- **Walls, gates and shacks** (`Structures.link`, a `StructureLink`). On the host every change of a piece is reported and goes out as
  `fort { pieces: [[index, stage, health, gate up, repair 0..1 or -1, repair seconds]] }`: a stage change in the frame it happens,
  with the indexes that changed loudly and the blast behind them (`loud`, `at`, `power`) so the guest's dust, sound and debris fly
  the same way; health alone every 150 ms. Health is sent exact, so every page reads the same number. On a guest
  `Structures.damage`, `blast` and `hit` change nothing: the guest's own blast goes to the host as `wallblast` (bounded: radius 60,
  3000 a blast, 24 a second, never the tank shell's x4) and its rounds on a shack as `wallhit`; the host's word comes back through
  `Structures.apply`, which swaps the mesh stage and the colliders, so what a guest sees is what stops it and its shots.
- **Lift gates** rise on the host for any player (`link.others`, every living player's feet from `Targeting.players()`), and never
  drop on one. A guest's own gate also rises as that guest comes within 4.5 m, without waiting for the host, and drops on the
  host's word once the guest is 6 m away.
- **A late or returning player** gets `fort { full: true }` (every piece that is not whole and shut) and `fortstate` from
  `Fort.catchUp`, called by `team.onArrived`.
- **Boarding up by hand.** A guest's `HandRepair` runs as solo (prompt, ring, hammering). When a stage is done it sends
  `repair { i, from }` (again every 0.35 s while E is held); the host checks the guest stands within 6 m of the piece, the piece is
  still at stage `from`, no crew has it, nobody is in the gap, and 0.9 s have passed since that guest's last one, puts the stage up
  with its own `setStage`, and answers that guest `repaired { pay }` (or `blocked`: CLEAR THE GAP). The guest's own purse is
  paid; the host's is not. Two players on one stage: the first is paid, the second is refused and starts the next stage.
- **The Barracks and the fort's other purchases** (`fortAct`: a hire, a work crew, a mortar team, a mounted gun's upgrade, a shop
  rebuilt). A guest's `Defense.buy` checks its own shop view, takes the price from its own credits, and sends
  `fortbuy { n, shop, act }`. The host checks every rule but the price where the fort is (`Defense.buyFor`: squad full, nothing to
  repair, posts manned, only in a break) and carries it out; `fortsold { n, why }` answers, and a refusal (or 6 s of silence) puts
  the price back with a feed line. Everyone's feed says who hired or bought what. Weapons, ammunition, stims, call-ins and
  implants stay each player's own, as before.
- **The fort's facts** go out as `fortstate` when they change (checked 4 times a second): hired men, each gun's level, mortar
  teams, the three shops' health, the next wave's line in a break, the uids of the men carrying charges, and the attackers'
  works (jump pads by wall index, sandbag walls and mortar pits by place). A guest's shop view, HUD chips, shop signs, gun
  models, mortar tubes, red carrier outlines, pads and sandbags (with their colliders) are made to match.
- **Mortar rounds** of both sides fly on every screen (`shell`): the team's own burst as a drawn rocket blast, the attackers'
  land as the host's `boom` and `hurt`.
- **The attackers** read every player: the siege goes on in toward the deepest defender, a squad fights the nearest player it can
  reach from its ring, and the enemy mortars shell any player inside the walls (`Defense.players()`, solo unchanged).
- **A guest's blast** also reaches what stands only on the host: sandbags, pads (and, in the villain's lane, shutters and devices)
  hear `coop:blast`, a game event raised on the host by `wallblast`. **Contract:** a cosmetic copy of somebody else's explosion
  must not go through `combat.explode` with damage on a guest, or it would be sent to the host as that guest's own.
- **The radio.** A guest's `DefenseRadio` is silent (its director, siege and garrison run on the host). The host's lines on the box
  (the Council's and the villain's) reach guests as every bark does (`world/villain.ts`, `cmd`); the garrison's callouts on the
  squad feed go out as `fortradio` and are said on guests through the same `comms:line` event. The wave-start sounds, the boss
  banner and the shop LOST and REBUILT banners reach guests too.
- **The break** is the team's (`net/teamBreak.ts`, the ready vote); the guest's Defense never times or skips it.

Proof: `tools/scripts/coop-worldb-defense.mjs` (a host, a guest and a late joiner; `COOP_PLAYERS=3` is a host and two guests),
57 checks; unit tests `src/net/world/fort.test.ts` (12, real Rapier walls on every side).

## The villain's props on every screen (overhaul, lane world-b)

His words and warning chips are `world/villain.ts`; what he leaves lying around is `src/net/world/villainProps.ts`. All of it is the
host's: laid, lit, tripped and blown there. `Devices`, `Barricades` and `Smoke` (enemies/commander/) each have a `link` the module
sets (null alone, where nothing changed).

- **Devices** (mines, tripwires, claymores, snares, beacons, charges, mortar tubes; Outpost Defense's satchels and tubes are the
  same class). The host numbers each one as it is laid and sends `dev { add: [[id, kind, place, far post, facing, model yaw, fuse]] }`,
  `dev { lit: [id, fuse] }` when a fuse lights and `dev { gone: [id, how] }` (0 taken away, 1 shot apart with sparks, 2 gone off).
  A guest draws the same model in the same place with the same blink, and hears the tick quicken as its own player closes
  (`Devices.animate`, run from the module because a guest's Commander never runs). Nothing trips or blows on a guest.
- **Any player sets one off.** On the host `Devices.update` reads every living player (`link.walkers()`, from
  `Targeting.players()`): a mine under any feet, a wire any shin crosses, a claymore's fan, a snare. The blast is the host's
  `combat.explode`, which already reaches every player (`boom` and `hurt`). A snare on a running guest sends that guest `snared`
  (the stop and the jolt are felt on its own screen) and the 8 damage as `hurt`.
- **Any player shoots one.** A guest's own shot is tested against its own copies (`Devices.onShot`, as solo); a hit sends
  `devshot { id }`; the host checks the device is live, within 400 m of the guest's body and not behind the world, then does
  what a round does (`Devices.shoot`): a mine, wire, claymore or charge goes off, a beacon or a cable dies with sparks. 30 a second.
- **Blasts.** A guest's blast reaches the host's devices and shutters through `coop:blast` (raised by `fort.ts` on `wallblast`).
- **Shutters** are real colliders on every screen: `shutter { put: [x, z, dx, dz, width, floor] }` drops one (it falls, with the
  dust and the slam), `shutter { take, blown }` removes it. The host never drops one on any player standing in a doorway.
- **Smoke:** `smoke { at, left }`; a guest's cloud is drawn for the seconds it has left. The canister is thrown at whichever
  player is up high.
- **A late or returning player** gets every device (`dev { full }`, which also clears anything stale), every shutter already
  down (`settled`) and every cloud with its seconds left (`Props.catchUp`, from `team.onArrived`).
- Not built: the sonar jammer's false men (`jam.ts`) are still only on the host's sonar; the tracker still learns from the
  host's shots, pickups, sonar and call-ins (and everyone's kills).

Proof: `tools/scripts/coop-worldb-props.mjs` (a host and two guests in Endless Humans: 40 checks), unit tests
`src/net/world/villainProps.test.ts` (9, his real `Devices`, `Barricades` and `Smoke` on every side).

## The enemy side and every player (review fix "fix-game", 2026-11-19)

The soldiers and their Commander run on the host and were written about one player. Per enemy that was already right
(`Targeting.select` points each enemy at its own target before its update). Everything that runs **outside** one enemy's update
still saw only the host's player: guests were never mortared or trapped, their footsteps and gunfire were silent to the men, and
the Commander learned only from the host. The lead's ruling, with the owner away: **the villain reacts to whichever player the
mechanic is about, learns from every player, and nothing is multiplied by the number of players.** Alone, none of this exists:
`Outpost.crowd` is null and every routine takes the path and throws the dice it always did.

**How.** Three small pieces, no rewrite of any routine:

- **Who is "the player" right now** (`EnemyManager.focus(player)`): points the AI's picture of the player (`w.player`, and
  `ctx.player` inside the enemy system) at one player, as `select` does per enemy. A routine about a particular player is run
  under it and needs no co-op branch. `focus(null)` puts the host's own back. Each enemy records its quarry (`Enemy.quarry`) as
  it is updated, for the routines that ask "whom is this man after".
- **One state a player** where the men kept one: how long a player has stood still and how they are moving (`Outpost.stillFor`,
  `Outpost.track`, now read for whichever player the reader is after: `outpost/crowd.ts` `Mind`), and the Commander's notebook
  (`commander/books.ts`: `Books`, one `StyleTracker` a player, the host's still `commander.tracker`).
- **What the host cannot see of a guest**, told by the guest (`net/world/crowd.ts`, event `note`): shots (gathered, one note
  every 0.3 s with the count, the weapon and the place), a landing, a slam, a pickup, a sonar ping, a reload, and being hurt
  (the damage and the health left). Footsteps need no note: the host reads them off the guest's body. The host takes at most
  14 notes a second from a guest, only from a living guest whose body is in the world, and only for something within 30 m of
  that body.

**Each mechanic, and whose it is:**

| Mechanic | Alone | Co-op |
|---|---|---|
| A soldier's sight (`perception.sense`) | the player | the player that soldier is after, so a squad's reports and its plan follow the player it is fighting |
| A squad's plan (`OutpostSquad.think`), the Commander's order to it (`orders.wanted`) | the player | the squad's quarry (its leader's, `Outpost.quarryOf`): "he is camping" and "he is running" are about that player |
| Footsteps (`listenToFeet`) | the player's | each living player's own, heard where they are, as loud as they are fast |
| Gunfire, a landing, a slam | the player's events | the host's own events, and each guest's notes, at that guest's place |
| An opening (a reload, a player badly hurt) | every squad in contact takes it | only the squads fighting the player who gave it |
| Command's fix on a hidden player | the player | one living player, at random, per pass (so nobody on the team can win by hiding) |
| A gate out of sight, a prisoner's way out, where it is safe to drag a casualty | the player | out of every player's sight; measured from the nearest living player |
| The spotter and the mortars (`mortars.watch`, `lase`) | the player he sees | the player the spotter is after and can see: that one is painted and shelled. One mission at a time, as ever |
| Danger close | 3 men within 8 m of the player | 3 men after one player and within 8 m of them; one call, on the player with the most |
| In person, on the roof | shells on the player | on the player he is fighting |
| Men with a job (`units.tick`: spotter, sniper, possum, bait, lane, ambush) | about the player | about the player that man is after (where to watch from, whose back is turned) |
| Keeping their distance | back away from the player | from the player the man is after |
| Traps: where (`traps.watched`, claymore side, the wired room) | out of the player's sight; the far side of the door from the player; not with the player in the room | out of every player's sight; the far side from the nearest player; not with any player in the room, and it goes off for whoever walks in |
| Traps and ambushes: which doors and floor (`hotDoors`, `hotCells`) | the player's crossings | every player's crossings added up: the routes the team uses, weighted by who uses them |
| The far gate for the tubes | far from the player | far from the nearest player |
| What he answers (`pickAdaptation`) | the player's habits | each habit at the strength of whoever leans on it most (never a sum); `Books.leader` names them |
| What the box quotes (`Briefing.report`) | the player's round | the round of the player whose habit he is answering (the host's when he answers nobody's) |
| Kills, cuts, executions | the notebook | the notebook of whoever's claim the host is applying (`CrowdLink.applying`) |
| Shots, sonar, pickups, damage taken, his traps that landed | the notebook | each guest's own, from their notes and from `coop:hurt` (what the host's damage on a guest was and what did it) |
| Call-ins | the notebook | the caller's (`callin:teammate` carries the slot) |
| Walking toward a voice on the radio | the player | whichever players walked toward it |
| The jammer on the sonar and minimap (`jam.ts`) | hides men past 13 m, five false blips | the same on every screen, each from its own player's place: the host sends who is working a jammer, hiding under foil or playing dead (`jam`, on change and every 2 s), and a guest's `SonarJam.updateGuest` hides, invents and lights from that |

**Squad allies for a guest** (`net/world/allies.ts`). A guest has the game's own E key on the garrison (`allies/orders.ts`, run on
stand-ins for the bodies it draws), with the same prompts: a tap sends one man after the guest or back to his post, a hold the
squad, a longer hold on a man who is down puts the guest's own stim into him. Each is asked of the host (`aorder`: `toggle`,
`squad`, `revive`), which checks the guest is alive, in reach of the man where the host has them (3.6 m and 3 m of slack; the
squad: any man within 63 m) and under 6 orders a second, and carries it out with the same code as its own key (`Allies.toggle`,
`toggleSquad`, `reviveBy`). A man told to follow a guest follows that guest (`Ally.leader`), and the host again if the guest
goes down or leaves. A stim the host could not use (the man was already up, dead or out of reach) comes back (`arefund`). The
garrison's `allies` rows carry who is following (bit 1 of the state), so a guest's prompt reads right. `ally:revived` is
raised on the host, so a mission that teaches the revive counts a guest's.

**Decisions** (the lead's, recorded): a habit is one player's and is never summed; routes are everyone's and are summed;
the box quotes one player's round, with no name on it (its lines say "you"; naming the player is dialogue work, left);
the fix on a hidden team picks a living player at random each pass; an opening is taken only by the squads fighting the
player who gave it; an ally told to follow by a guest stops following the host.

**Not done:** the squads still share one picture of where "the player" is (`Outpost.intel`): it is now fed by every soldier's
sight of his own quarry and every player's noise, so it moves between players rather than tracking each. A guest's time in a
room (`lastRoom`) and high ground are read only from their notebook.

**A flashbang's opening is the blinded player's** (lane "fix-tail"). The bang goes off on every screen and each player's own
eyes decide (`Suppression.flash`). The men used to take the opening by the host's eyes alone: a guest blind in a room was
left be, and the host blinded sent every squad in, the ones fighting a guest across the map too. Now the host's own eyes are
the host's opening (`seizeOpening(..., own())`), and a guest whose eyes were caught says so (`note` kind `blind`, sent by
`Crowd.blinded()` from `warnings.ts`), which the host hands to the Outpost as that guest's (`Outpost.told`): only the squads
fighting the blinded player go in. Alone nothing changed (no "whose": every squad in contact, as always).

**Tests:** `src/enemies/commander/books.test.ts` (8), `crowd.test.ts` (12, the real Commander), `src/enemies/focus.coop.test.ts`
(3), `src/net/world/crowd.test.ts` (7), `allyOrders.test.ts` (6). **Proof:** `tools/scripts/coop-fixgame-villain.mjs`
(Endless Humans; `COOP_PLAYERS=2|3`, `COOP_SIM`, `PARTS`): the crowd, a guest's footsteps heard at the guest and none at the
still host, the guest's shots, kill and ping in the guest's notebook and not the host's, the spotter's mission on the guest
he can see (target on the guest to the centimetre, the host 50 m off), the jammer's five false men on the guest's minimap,
an ally following the guest and a downed one revived by the guest's stim. Results: see the plan's log.

## Prisoners for every player (overhaul, lane world-b)

`src/net/world/capture.ts`. A guest's E on a kneeling man is the designed key, read by the same `gesture()` and `holdFill()` the
host's own key uses (`enemies/outpost/capture.ts`): **tap to question, tap again to release, hold 0.4 s to capture**, the prompt
"Tap [E] to question · Hold [E] to capture" (then "Tap [E] to release · ..."), the fill ring. Reach 3.1 m and the 0.55 cone, as solo.

- The guest sends `capture { uid, act: question | release | cuff }`. The host checks the sender is up and within 4.5 m of the man
  (bodies, as the host sees them) and does it through `Prisoners.questionFor`, `releaseFor`, `cuffFor`: the same code the host's key
  runs. Two players on one man are settled by arrival: a man already cuffed, questioned or gone refuses the second key. 20 keys a second.
- **What he gives up is the team's.** `prisoner:questioned` now carries the marks his word put on the map; the host sends
  `prisoner { op: 'questioned', marks, seconds, reveal }` and every guest gets the markers for 9 s and, when he told the truth,
  every fighting man lit through the walls, exactly as the host's screen does. A lie puts "SQUAD?" on everyone's map.
- Every screen's feed says who questioned, released or cuffed him; the captor's own reads PRISONER CUFFED as solo.
- **The bounty** (250 to 450 by rank, about 300) goes to the captor when the drone lifts him: the host's purse is paid by the
  drone and passes it on (`credit`), to the captor's seat if they reloaded (team.ts `payee`).
- **A late or returning player** gets `prisoner { op: 'state' }`: who is already questioned and who holds whom.
- **The skyhook drone** is the call-ins lane's (`world/airlift.ts` there hooks the host's `Airlift` directly). What this module
  gives it: the host's `prisoner:cuffed` and `prisoner:secured` game events fire for a guest's capture as for the host's, and the
  `prisoner` event names the captor's slot.
- **The human shield is off in the game** (`HOSTAGES.on = false` in prisoners.ts, the owner's decision of 2026-11-15: hold E cuffs
  at once). It is built for co-op for the day it returns, and proven with the switch on: `act: grab` puts the man in the guest's
  hands (`Prisoners.grabFor`; the host keeps him in front of that guest's body, so every screen sees it), `drop` lets him go,
  hold E 0.6 s cuffs him; on the holder's own screen rounds from the front stop on him (`shield`, applied to him on the host)
  and the holder walks at his pace; his friends hold their fire for whoever they are after (`stopsFire`).

Proof: `tools/scripts/coop-worldb-prisoners.mjs` (a host and two guests: prompt, question and reveal on every screen, release,
capture with the ring, the bounty of 300 to the captor alone, two guests holding E on one man, the shield with its switch on:
34 checks, clean and under `lag:120,jitter:40,loss:0.05`); unit tests `src/net/world/capture.test.ts` (7).

## Enemy vehicles on a guest are working machines (overhaul, lane world-b)

`src/net/world/vehicles.ts` (the copy and its parts; the interpolation in it is the enemy-motion lane's, the hit boxes are
`vehicleHits.ts`, the claims lane's, and the guns' flashes, shots and sounds are the enemy-attacks lane's `enemyMuzzle` and
`enemySound`, which arrive at the muzzle in the world).

- **Parts.** Each 5 Hz state carries `x`, from `GroundVehicle.wire()`: speed along the road, the front wheels' angle, the body's
  pitch and roll on its springs, the main gun's lift, the roof gun's world yaw and pitch, and flags (left and right track thrown,
  engine fire, fuel fire, a roof gun fitted, the roof gun firing). The guest eases each toward the host's last word and poses the
  model as `GroundVehicle.pose` does: wheels turn by the distance run, the front pair steer, the tracks' links swap, the body rides
  its springs, the barrel lifts. The roof gun is the same `Gun` model off the same rack, swung at the pintle (`pintleOf`), and it
  kicks at its own rate while the host's fires. A thrown track is gone; an engine fire and a fuel fire burn with the same
  emitters; the engine is heard (`EngineSound`, pitched by speed).
- **It is solid.** The claims lane's hit boxes are the host's part boxes moved with the copy: a guest cannot walk or shoot through
  one (proven: a round stops on the hull, a guest walking at it is stopped).
- **Wrecks.** When a vehicle dies the host sends `wreck { op: 'add', wid, id, p, r, body, hop, tumble, flung }` once (found by
  watching `VehicleSystem.wrecks`). The guest's copy becomes the same `Wreck` class run as a `ghost`: scorched, hopping and
  tumbling with the host's own numbers, burning and smoking for as long, the tank's turret thrown with the host's velocity and
  spin; it sets off no cook-off blast and burns nobody (both are the host's, and reach guests as `boom` and `hurt`). It stands on
  colliders of its own (one per part), so it is cover on every screen. `wreck { op: 'gone' }` clears one the host cleared.
- **A late or returning player** gets every wreck standing (`Vehicles.catchUp`), lying where it lies with its seconds of fire left.
- **The attack helicopter** flies on guests too: the vehicle system's own airframe (there is only ever one), placed from the
  same 5 Hz states, with `EnemyChopper.wire()` for its rotors' rate, its chin gun's aim, and flags (tail on, main rotor on, going
  down, gun firing). Its rotors turn, the tail and its rotor go when the host's are shot off, it trails fire and black smoke
  as it falls, and its engine is heard. On the ground it becomes the same wreck (`Fleet.gunshipWreck`), on the boxes of what is
  left of it. It has hit boxes on a guest as the ground vehicles do.
- **Not built:** the barrel's recoil on a guest's copy when the tank fires; a wreck's cook-off blasts are seen as the host's
  explosions only.

Proof: `tools/scripts/coop-worldb-vehicles.mjs` (Outpost Defense's open field); unit tests `src/net/world/vehicleParts.test.ts` (5,
the real models, airframe and wreck class on both sides).

## Player vehicles between rides

`world/driveBodies.ts` gives each player vehicle a shared hull ID. The driver still sends occupied poses through `drv`.
On exit, `drvx` carries the last pose and velocity. The host runs the empty hull's physics, including coasting, falling
and pushes from explosions. Guests smooth poses from the same unreliable world lane as the enemy snapshots. Empty hulls
send at up to 15 Hz while moving and 2 Hz at rest. A returning guest can receive the current list on arrival.
An empty hull staged by a guest joins the same stream after the host checks its owner, location and ground. It can be
used for planting a charge before anyone boards it.

Satchel charges and RGL sticky bombs use `loop/stick` with the hull ID and a position and facing in the body model's own
space. The same attachment survives a change between a driven copy and a riderless hull. The host checks a guest's
attachment against the live hull and the guest's tracked projectile. A guest detonation sends the projectile ID. The host
uses the charge's current pose and the weapon's blast tuning, credits the thrower and sends the blast through `boom`.

Run `tools/scripts/coop-all.mjs --port <port> --only coop-vehicles --suite clean,bad,rtc` for the motorcycle and sticky bomb
proof. Unit coverage is in `src/net/world/driveBodies.test.ts`.

## Mounted guns: one gun, one gunner (overhaul, lane world-b)

Each browser builds its own `Emplacement` for every mounted gun, so before this two players could man the same gun, a guest could
sit on a gun the host's garrison was firing, and nobody saw anyone else's gun move.

- A guest who steps onto a gun says so (`gunseat { gun, on, yaw, pitch, firing }`, about 7 a second while seated). The host keeps
  the seat for them (`Defense.seatFor`): its own copy of the gun is occupied by a stand-in, so neither the host's player nor a
  garrison gunner can take it. A gun that is already someone's is refused: the guest steps off with "THAT GUN IS TAKEN".
- `fortstate.guns` tells every screen who is on each gun (a player's slot, the garrison, nobody) with where it points and whether
  it fires. On every other screen that gun is occupied too (no prompt to man it) and is `remote`: it swings there, spins, kicks,
  flashes, sounds and throws casings as the gunner's does, with tracers drawn to whatever the world puts in the way, and its
  rounds hurt nothing (the damage is done on the gunner's own screen, through the claims lane's mounted-gun kind).
- A seat with no word from its guest for 2.5 s is free again (they left, dropped or died).

Unit test: `src/net/world/fort.test.ts`, "one mounted gun, one gunner"; in the browser, the mounted-gun step of `coop-worldb-defense.mjs`.

## Missions (the campaign together)

The lobby offers **Mission 1: The Outpost** and **Mission 2: Foreclosure**. Retraining (the tutorial) is single player only. The
host's browser runs the mission: the runner, its triggers, the spawns, the battles. Every guest's own mission host runs inert (its
runner never starts) and plays what the host's does, so a guest plays the same mission from the first line to the ending, and
every player's actions count.

Files: `src/campaign/coop.ts` (the tables below, plain data), `src/net/mission.ts` (carries them out), `src/campaign/host.ts`
(`cue`, `show`, `issue`, `taken`), `src/campaign/index.ts` (`follow`, `tally`), tests `src/campaign/coop.test.ts` and
`src/net/mission.test.ts`.

### Where each operation happens

Every operation of the mission host (`MissionHost`, `src/campaign/types.ts`) is in one of three classes. **Mirrored:** the host
does it and every guest plays the same at once. **Shared, with catch-up:** mirrored, and the host also keeps the latest, so a late
joiner, a reconnecting player and a team back at a checkpoint get it. **Host's:** the host's alone by design; the last column says
how it reaches a guest anyway. `coop.test.ts` fails (and a new `MissionHost` method does not compile) until a new operation, step,
`call`, cue, trigger kind or trigger event has a row.

| Operation | Class | What a guest gets |
|---|---|---|
| `playerAt` | Host's | The runner's own feet. Zones read `crowd`, which is every living player |
| `crowd` | Host's | Every living player's feet, read on the host from the pose lane |
| `listen` | Host's | The host's own events, plus every guest's player actions, forwarded (`EVENTS`) |
| `speak` | Mirrored | The line: its box, its portrait and its voice, as the host's radio starts it |
| `isSpeaking` | Host's | The host picks the reply to an interruption and sends the chosen line to everyone |
| `hush` | Mirrored | The radio cut off |
| `objectives` | Shared, with catch-up | The whole list, with its world markers |
| `hint` | Mirrored | A teaching prompt, with each player's own keys |
| `banner` | Mirrored | A banner across the screen |
| `door` | Shared, with catch-up | Each door as it last moved; a closing door regroups the team |
| `squad` | Host's | Enemies are the host's world: guests get them in the enemy snapshot |
| `release` | Host's | Enemy orders: the host's AI |
| `sweep` | Host's | The host withdraws them; they leave the snapshot, and the vehicles their own lane |
| `drill` | Host's | Enemy orders: the host's AI |
| `place` | Mirrored | Everyone to the mark, a step apart |
| `vehicle` | Host's | The host's vehicles, drawn on guests by the vehicles lane (net/world/vehicles.ts) |
| `boss` | Host's | An enemy: the snapshot |
| `health` | Host's | A question about an enemy |
| `rounds` | Host's | A question: the lowest count among the players who own the gun (guests report theirs) |
| `give` | Shared, with catch-up | A gun handed to every player; part of the kit a late joiner gets |
| `grenades` | Shared, with catch-up | Grenades handed to every player; part of the kit |
| `rack` | Shared, with catch-up | A gun on the map: the first player to reach it takes it for the team, and everyone is issued one |
| `drop` | Shared, with catch-up | A pickup on every screen (each player's own); a late joiner gets those since the checkpoint |
| `cutscene` | Shared, with catch-up | The film on every screen in step; a skip is by vote; a late joiner comes in part way |
| `ride` | Shared, with catch-up | Everyone rides their own copy of the same flight; it ends for all when the host's does |
| `sortie` | Shared, with catch-up | Everyone gets a gunship seat over the same mark; it ends for all when the host's does |
| `frame` | Mirrored | The stand-in the game has today: its banner, and the eject's landing mark for everyone |
| `roster` | Host's | The squad is the host's allies: drawn on guests by the allies lane |
| `callins` | Shared, with catch-up | The sky shut or open for every player |
| `battle` | Host's | Allies and enemies: the allies lane and the snapshot |
| `stop` | Host's | As `battle` |
| `adapt` | Host's | The Commander's box between rounds: the villain's own mirror (the enemy-attacks lane) carries it |
| `field` | Host's | Enemy doctrine: the host's AI |
| `threat` | Host's | How hard the enemy hits: the host's AI |
| `music` | Shared, with catch-up | The music state |
| `call` | Mirrored | By name: see `CALLS` |
| `deploy` | Shared, with catch-up | The mark and the kit: each player lands a step apart with their own starter gun |
| `saved` | Mirrored | The "Checkpoint" notice; everyone down or dead gets up |
| `finished` | Mirrored | The mission is won on every screen, with its result for the team board |
| `cue` | Mirrored | A set piece's look: see `CUES` |

The `call` steps, by name (`CALLS`). Retraining's own (`tut.*`) are single player only.

| `call` name | Class | What a guest gets |
|---|---|---|
| `lights` | Shared, with catch-up | The blackout grade and its sound |
| `crash` | Mirrored | The curtain, the shake and the ring in the ears |
| `shatter` | Mirrored | The glass going |
| `comeAbout` | Shared, with catch-up | The circling ride turns for its route, on every player's copy |
| `mark` | Host's | A kill mark on a host vehicle: the vehicles lane draws vehicles, not their marks |
| `quiet` | Mirrored | The Commander's box closed |
| `commanderToRoof` | Host's | An enemy's order |
| `crew` | Host's | An enemy on a mounted gun: the host's war |
| `charge` | Host's | An ally's job: the host's war. Its countdown label is a `cue` |
| `watch` | Host's | The host watches its own walls; the breach reaches guests as a signal's consequences |
| `wound` | Host's | An ally shot: the host's allies. The round's tracer and report are a `cue` |
| `lose` | Host's | As `wound` |
| `courier` | Shared, with catch-up | The courier's flight and the flak round it, on every screen |
| `wreck` | Shared, with catch-up | The smoke over the wreck |
| `chip` | Shared, with catch-up | A brain chip fitted for the mission, for every player |

Cues (`CUES`): a set piece's look, sent by the host's `cue(name, ...)` and drawn by a guest's `show`. Alone, `cue` does nothing.

| Cue | What it draws on a guest |
|---|---|
| `alight` | The ride or the sortie is over on the host: anyone still in a seat is out of it |
| `filmEnd` | The film is over on the host (run out, or skipped by vote): it ends here too |
| `votes` | How many have voted to skip the film, on the film's bar |
| `callout` | A call-out of the war, on the comms feed |
| `charge` | The breaching charge's countdown over the man setting it |
| `sniped` | A sniper's round into one of the squad: its tracer and report |
| `frame` | The Frame's stand-in banner |

How each kind of trigger counts players (`TRIGGERS`):

| Trigger | Who counts |
|---|---|
| zone | Any living player inside |
| zone outside | Every living player has left |
| zone that ends a section | Any living player; the others get REGROUP_SECONDS to get into the zone, then are moved onto that player's spot |
| after | The host's mission clock |
| kills | Kills by anyone: the host's world counts them |
| cleared | The host's books |
| left | The host's books |
| below | The host's enemy |
| signal | The host's signals; `took:<weapon>` is raised by any player taking the rack |
| event | A player's action: any player. A world event: the host's (`EVENTS`) |
| ammo | The player worst off among those who own the gun |


Events a trigger may wait on (`EVENTS`). A player's own action, forwarded from every guest (only the ones the mission waits on,
at most 4 a second each): `weapon:fired`, `weapon:unlocked`, `weapon:switched`, `weapon:reload`, `stim:inject`, `player:slam`,
`player:dashed`, `player:jumped`, `player:wallrun`, `player:slide`, `player:mantle`, `sonar:ping`, `chip:kata`, `callin:used`,
`prisoner:questioned`. The host's world, heard on the host's own bus: `commander:done`, `enemy:surrendered`, `enemy:killed`,
`vehicle:destroyed`. A forwarded action reaches the runner's trigger only: it is never emitted on the host's bus, so the host's HUD
and guns hear nothing of it.

### A mission won together is won by each player

The host's `finished` word carries `counts` when the win opens what the mission opens (`mission.unlocks`, and not a run begun
part-way from a dev flag). Each guest's own browser then records it in its own save (`recordCampaignBeaten`, the flag that
opens Endless Humans), exactly as the host's does in `campaign/index.ts`, and its result says whether that opened something
there. A word from a guest cannot write anyone's save. The other things the game keeps per player: the **high score** is not
written by a co-op run for anyone, host or guest (`progression/score.ts`, a rule from before the overhaul: a team's run would
overwrite a solo record); the first-launch flag is untouched. Lead's call if co-op should keep high scores of its own.

### The rules, per trigger and set piece

| Thing | Decision |
|---|---|
| Zone triggers | Any living player entering counts; an `outside` trigger waits until all have left |
| A zone that ends a section (The Outpost: `easternApron`, `sallyHall`, `northCorridor`, `coolantNear`, `coolantFar`, `galleryFar`, `stackTop`; Foreclosure: `westGate`) | The mission moves on with the first player in. Everyone else gets **10 s** on the real clock ("REGROUP · moving you up to NAME in 10") and is then put on that player's own spot, unless they got into the zone first. Being near the leader is not enough: a door that has just shut may stand between. So nobody is left behind the blast door, the coolant pit or the gallery |
| A door closing | Regroups on the living player nearest the door: anyone more than 30 m from them gets **5 s**, then is put on their spot. Each screen's own door leaf still waits above its own player, so a door never closes on anyone |
| `place`, `deploy` | Everyone goes to the mark, a step (1.3 m) to the side per slot where that step is floor at the mark's height; on a narrow deck or against a wall, onto the mark itself (players' bodies do not collide). Each player keeps the starter gun they picked in the lobby: the host's stands in the kit where theirs goes |
| Guns on racks | A rack is the team's. The first player to walk over their copy takes it: the runner hears `took:<gun>`, every other player is issued the gun in the hand they hold ("NAME took the X: one issued to you") and the rack goes from every screen. A second take is ignored |
| `ammo` (rockets running out) | The player worst off among the living who carry the gun. Guests report their rounds when they change, at most twice a second |
| Kills, `cleared`, `left`, `below` | The host's world: any player's kill counts |
| Lines, hints, banners, music | Start on every screen when the host's start. A menu open over the live world no longer pauses the voice in co-op |
| Films | Everyone watches; whoever is down or dead is got up first. **A film is skipped by vote:** the skip key is a vote, the bar shows "1/2", and the film ends on every screen when every player in the match has pressed it. When the host's film ends, every screen's ends. A player arriving while it runs comes in part way |
| The door-gunner ride (The Outpost), the gunship sortie (Foreclosure) | Everyone rides: each player has a seat on their own copy of the same flight; whoever is down or dead is got up first; their rounds count through the host as call-in hits. The come-about reaches every copy. When the host's ride ends, anyone still in a seat is taken out of it |
| The courier going down (Foreclosure) | Every screen flies its own copy of the same flight with its own flak round it; the host's decides `war:hit` and `war:downed`. The smoke over the wreck is state |
| The war (Foreclosure) | A front is joined when any player walks within 32 m. A militia gunner on a wall gun turns on any player in his arc and sight, not only the host. Call-outs are said if any player is in earshot, and each player hears those in their own. The breaching charge's countdown shows on every screen. The sniper's round into the squad has its tracer and report on every screen |
| The Frame (the mech) | In both missions the `frame` steps are still the game's stand-in, alone as in co-op: a banner, and the eject's landing mark. Every screen gets both. When the real Frame is provided for missions: one Frame, piloted by the first player to reach it (decision), the others on foot beside it, drawn by the call-ins lane's puppet. As a call-in it is each player's own |
| The sky (`callins`) | Shut and opened for every player |
| A brain chip the mission hands out (`call chip`) | Fitted for every player |
| Checkpoints | "Checkpoint" on every screen; everyone down or dead gets up beside the leading player |
| One player down | The team's to revive; the mission does not fail |
| Everyone down, or the host's "Restart from checkpoint" | The whole team goes back to the last checkpoint. **Every screen rebuilds its run** (`reset`, then the same `Game.newRun()` the host does): enemies, corpses, pickups, dropped guns, doors, racks and the set pieces go, each player lands at the checkpoint's mark with its kit, the Council takes its 10% of each player's own score, and the doors, objectives and kit are sent again. The sky opens and the lights come back, as alone. A guest cannot send the team back |
| Mission won | `finished` gives every screen the mission's numbers (`ctx.coop.world.mission.result`: title, seconds, replacements, vehicles) before the team's end goes out; the board is the team lane's |
| A late or returning player | Is put beside a living player, then gets: the section's title, every door as it stands, the objectives, the music, the sky, the lights, the kit handed out so far (the last checkpoint's, plus every gun and grenade issued since), the brain chips, the wreck's smoke, the racks still standing, the pickups dropped since the checkpoint, and the film (part way) or the ride in progress |
| Villain lines | As written ("you") |

For the other lanes: a checkpoint restart is `run:start` on every screen in the middle of a match. A module that holds copies of the
host's world drops them then (`CoopWorld` does it for the enemy and vehicle copies before a guest's run is rebuilt), and state that
both sides rebuild the same way from a new run needs nothing sent.

Hooks: `ctx.coop.world.mission.restart()` (host: the team back to the checkpoint; the team's wipe and the pause menu's item go
through `campaign.restart()`, which is the same thing), `.catchUp(id)` (host: one arriving player; called on their first card),
`.result` (every screen, once won), `team.respawnAll(at?, yaw?)`.

### Proofs (2026-11-18 and 19)

Unit: `src/campaign/coop.test.ts` (9: every operation, step, `call`, cue, trigger kind and trigger event has a class and is
carried; what a mission waits on from a player; the zones that end a section) and `src/net/mission.test.ts` (9: the host's real
mission runner over the mocked transport: what is mirrored and what is not, a guest's shot, a rack taken by either side, low
rockets on a guest, the two regroups, a regroup dropped by a `place`, the film vote, the ride's end, the result, the checkpoint
restart, the late joiner's catch-up, and that a guest cannot drive the mission).

Browser: `tools/scripts/coop-missions-play.mjs`. A bot plays the mission on 2 or 3 pages. The ACTOR (the host, or the first
guest) walks into every zone, takes every gun off its rack, fires and votes; enemies get a dev kill on the host four seconds
after they appear, and the Commander is brought down in three steps, so every wave, set piece, film and ride still runs. At
every section each guest's screen is checked against the host's: the title, the objectives, the doors, the lights, the sky,
the kit, the racks, the enemies present, the film and the ride, the lines heard (same ids, same order, how far apart they
started), and ten seconds after a section change that nobody was left behind. At the end: the team board, the mission's
result, every checkpoint notice and hint.

```sh
OP2_NO_HMR=1 npx vite --port <port> --strictPort
COOP_MISSION=campaign|foreclosure COOP_ACTOR=host|guest COOP_PLAYERS=2|3 COOP_SIM=lag:120,jitter:40,loss:0.05 \
COOP_EXTRAS=skip,restart:<section>,rejoin:<section> COOP_BEAT=<start section> COOP_STOP=<end section> COOP_NET=rtc \
  node tools/shot.mjs --port <port> --dpr 2 --w 1440 --h 900 --wait 500 --timeout 1700 \
    --script tools/scripts/coop-missions-play.mjs --out tools/out/coop/missions/<name>.png
```

| Run | Sections | Checks | Lines on a guest behind the host's (median, worst) |
|---|---|---|---|
| The Outpost, host acting, 2 players | all 18, 540 s | 236 (1 note: timing not measured in the briefing, a page paused 1.4 s) | 1 to 3 ms, 99 ms |
| The Outpost, guest acting, films skipped by vote, 2 players | all 18, 441 s | 241 | 0 to 1 ms, 12 ms |
| The Outpost, guest acting, 3 players, films skipped by 3 votes | all 18, 466 s | 452 | 0 ms, 2 ms |
| The Outpost, a guest's shot brings the line that waits on one (`heavy`) | 2, 67 s | 28 | 1 ms, 1 ms |
| The Outpost under `lag:120,jitter:40,loss:0.05`: everyone put down at the gate (checkpoint restart), the guest leaves and rejoins in the breather | `softskins` to `heavy`, 166 s | 76 | 162 ms, 430 ms |
| The Outpost over real WebRTC, guest acting | `lockout`, `softskins`, 111 s | 29 | 1 ms, 1 ms |
| Foreclosure, host acting, 2 players | all 16, 325 s | 192 | 0 to 1 ms, 6 ms |
| Foreclosure, guest acting, under the same bad network, films by vote, restart at the wall, rejoin at the Slip (sky shut) | all 16, 332 s | 225 | up to 285 ms, 447 ms |
| Foreclosure, 3 players, bad network | all 16, 360 s | 358 (and 4 notes: the proof read the film's end in the same instant on every page; fixed and proven in the next row) | up to 362 ms, 589 ms |
| Foreclosure, 3 players, bad network: the film ends on every guest when the host's does | 2, 172 s | 36 | up to 428 ms, 695 ms |

Single player, same build: the Outpost's film with one press of skip, no co-op in the page (`crowd` unset, no skip hook), and the
mission's own tests (`runner.test.ts`, `outpost.test.ts`, `foreclosure.test.ts`, `war.test.ts`) unedited and green.

The pages ran in the kit's fast mode (no picture between screenshots) with the loop on a 30 Hz timer. Screenshots are the guest's
view at 1440x900, dpr 2, one per section.

What the play-throughs found and fixed on the way: a straggler "near the leader" was treated as arrived, so a regroup was
cancelled the moment it began (and would have left a teammate outside a sealed door); a regroup that ran out as the mission
placed the team sent a player back; a player landing a step beside a mark could fall off a narrow deck; and **a hidden co-op tab
on a slow machine froze**: it took a step for every 33 ms worker tick, the queue grew without end, and the page never reached
its timers or its network, so the match dropped as "lost" (`Game.ts`, `keepTickingWhenHidden`: queued ticks are now skipped).

Not done, missions:

- **A guest cannot order or revive the host's Bailiffs** (Foreclosure's squad): E on a Bailiff is the host's. Foreclosure teaches
  the revive on a downed Bailiff, and only the host can do it.
- **The enemy chopper** (The Outpost, `turn`), **scenery vehicles** (`state: 'parked' | 'wrecked'`, the tank jammed in the gate)
  and **the kill marks on vehicles** (`call mark`) are not drawn on a guest: `net/world/vehicles.ts` draws living humvees, trucks
  and tanks only.
- **Holdfast's wall breach** is a structure stage on the host; whether a guest's wall opens with it depends on the fort's
  structure sync covering Holdfast (not checked here).
- **The Commander's box between rounds** (`adapt`) is the host's; a guest gets the mission's lines, not that box.
- **The courier's door gun** on a guest's copy fires for real through claims the host may accept (within four minutes of a ride):
  a little extra fire on the militia in the Square per guest.
- **The Frame in missions** is the game's stand-in, alone and in co-op (see the table).
- **A friend's name tag shows through a film.**
- **Each player's own starter gun** is kept by the code and unit-tested; the browser proofs' pages share one browser profile,
  so every page had the same pick.
- A line that is in the air when a player arrives is not said again for them; they get the next one.

## Failure cases handled

| Case | What happens |
|---|---|
| Host leaves or crashes | Guests wait on "Reconnecting to host… 30" (a host that only reloaded restarts the match for everyone), then get the team board and regroup in a new lobby on the same code with the next player as host. **No host migration:** the host's browser *is* the world. See "The life of a session" |
| Guest disconnects | "NAME lost connection.", body and tag go, the seat is kept 60 s, the run goes on; then "NAME left." |
| Guest rejoins mid-match, even mid-wave | A reload rejoins by itself; otherwise the invite link and password. Same seat and slot, the deploy gate, the full enemy state from the next snapshot, and the team's restore (purse, kit, life) by browser |
| A network blip | Nobody is dropped: "Reconnecting to host…" on the guest for up to 30 s, a kept seat on the host for 60 s |
| A slow or absent player at match start | The host's world waits at most 90 s, naming them; they join in progress when they arrive |
| Wrong password | Told on both ends, never silence (the door) |
| Version mismatch | "Version mismatch: the host has X, you have Y. Both of you hard reload (Ctrl+Shift+R, or Cmd+Shift+R on a Mac)" |
| A phone | The invite asks the player to open the link on a computer before the game loads. |
| A touch-only tablet | Multiplayer explains that a keyboard and mouse are required and blocks Join and Host. |
| A match handoff that fails on the new page | Multiplayer with why ("could not be carried over" or "could not reconnect"), never a silent splash |
| Lobby full | The fifth player is told at once ("That lobby is full: four players") |
| Code reused by another host | The newer empty lobby steps aside with "That code was already in use" |
| Stale invite link | "Lobby not found: nobody answered on code X ... an old invite link points at a lobby that has closed" after 30 s |
| No relay reachable | "Could not reach any of the matchmaking relays. Check your internet connection (a VPN or firewall can block them)" |
| Networks cannot link | The TURN message above, or a precise cause read from the ICE candidates each side offered (`src/net/ice.ts`; trystero already trickles each side's candidates to the other over Nostr, so no extra message): a side with no addresses at all, a side hiding its LAN address (Brave's WebRTC policy, a privacy extension), or **the same network** (same public address on both sides) that will not link its own computers |
| Same home Wi-Fi fails, other networks work | Seen 2026-11-17, both on Chrome: one player on a phone hotspot played fine. Chrome hides LAN addresses behind random `.local` names that need multicast to resolve; a router that blocks that (or isolates Wi-Fi clients, or a Mac whose Local Network permission is off for the browser) plus no NAT loop-back leaves no working pair. The page cannot get raw LAN addresses (only with camera or microphone permission). Fixes: macOS Local Network permission, a phone hotspot, or TURN. The console line `[coop] Peer connection failed. Our candidates: host N (N as .local), srflx N ... Theirs: ...` shows what each side offered |
| A file download fails while loading (flaky connection) | `fetchAsset` (`src/core/fetchAsset.ts`) retries network errors, 5xx and 429 three times; still failing, the page says "Network hiccup while loading" with a Reload button, and a co-op match's handoff is put back first so the reload rejoins the match instead of starting a solo run |
| The game open in two tabs of one browser | Before: a second tab on the invite link joined as a second player under the same callsign, and tabs share localStorage (settings are saved whole, last tab wins). Now one tab runs the game (`core/oneTab.ts`, a Web Lock); another shows "OVERPOWERED 2 is already open in another tab" with **Play here instead**, which makes the running tab reload into that notice (leaving its room). The host also replaces a guest's old seat when the same browser (an id in localStorage) says hello again. To test two players on one machine, use a second browser profile or a private window |
| Host tab hidden or minimised | See below |
| Lag, loss, reordering, duplicates, clock drift | Events ride the reliable lane, so loss there arrives as delay. Poses and enemy snapshots ride the unreliable lane: a lost packet is simply replaced by the next. Enemy states carry the host's clock; the guest reads that clock from the fastest packet of the last few seconds and draws each enemy a little in the past, so the two pages' clocks never need to agree and may drift ("Enemy motion" below). A lost `up` or bleed-out is healed by the 4 Hz team cards |
| Desync | Every enemy sends a full record at least once a second, so a missing one is made within a second; twice a second a roster names everyone alive, and a copy the roster no longer names is withdrawn after 500 ms (time for its `kill` to arrive) |
| Cheating among friends | Hit claims are checked for the absurd only (see "Claims"): a flood, an amount no weapon makes (cut to a cap), a shot from where the shooter is not, a straight shot through a wall. Revives and captures are checked against the bodies' positions |
| Malformed messages | Every lane validates shape and range; a handler that throws is caught and logged per message (`trystero.ts`, `CoopWorld.receive`); the fuzz test throws 23 kinds of junk at both ends |
| Esc, menus, shops, loadout | Never pause co-op |

**A hidden host tab.** Browsers stop animation frames in a background tab and throttle its timers to once a second, which would freeze
the world for everyone. While a co-op tab is hidden, a tiny dedicated worker posts a message every 33 ms and the game steps on it,
without drawing (`keepTickingWhenHidden` in `Game.ts`); guests get a lobby line that the host stepped away and that they are back.
Measured: 5 s hidden, the host's world advanced 5.0 s and sent 41 snapshots (8 Hz). Chosen over silent keep-alive audio (unreliable once
the audio context suspends, which the game does when hidden) and over pausing everyone (friends frozen whenever the host alt-tabs).
It does not depend on any browser's own exemptions. Guests' hidden tabs keep sending poses the same way.

## Measurements

The figures in this section are from before the overhaul (one reliable 45-byte-per-enemy snapshot, 10 Hz). The enemy lane's
current sizes, rates and measured smoothness are in "Enemy motion" above.

Real WebRTC, two pages in one headless browser, each capped at 15 frames a second (two full worlds on one 8 GB machine), so the snapshot
rate was ~6 Hz instead of the production 10 Hz. A live Crucible wave of 13 to 21 enemies, host firing, under 150-300 ms lag with 5% resend
stalls (`coop-robust.mjs`):

| Traffic | Bytes per second |
|---|---:|
| Host enemy snapshots to one guest | 5,144 |
| Host events to one guest (fire, hits, kills, team cards, chatter) | 2,776 |
| Host total DataChannel bytes to one guest | 9,615 |
| Guest total DataChannel bytes | 1,786 |

Peak budget: a snapshot is 12 + 45 bytes per enemy, at most 2,172 bytes at the 48-enemy cap, so 21.7 KB/s per guest at 10 Hz, 65 KB/s
(0.52 Mbit/s) host upload for three guests, plus events (booms capped at 24/s, garrison tracers 30/s, cards 4 Hz) and the 5 Hz
garrison and vehicle lanes (about 4 KB/s with a full garrison). Fine on home broadband; through TURN a 3-hour evening for three guests is
1-2 GB of Cloudflare's 1,000 free.

Host CPU: what co-op itself costs a frame (remote bodies, snapshot packing, events, team, mirrors), `CoopSession.cpuMs`, averaged
0.42-0.74 ms with one guest during those waves. The remote bodies are the allies' Bailiffs (about 0.5 ms median for eight in a fight, docs/notes/allies.md), so
three guests add well under 1 ms to the M1's frame; the host's real cost is the same world it runs alone, plus gore from four guns.
Not measured: four real machines; a 4-player session on the 8 GB M1 (three extra full browsers would not fit beside it).

## Stage 1 (history): starting and running a match

Play > Multiplayer > Host a lobby, choose a password and share the invite link/code and password. Friends join and set their callsigns.
The host chooses **The Crucible**, **Endless Humans** or **Outpost Defense**, then presses **Start**. These select `crucible`, `outpost`
and `defense` respectively, on the Crucible, Kill House and fort maps. Stage 1 deliberately ignores the solo unlock gates.
All three are **free roam**: no enemies, allies, waves, campaign scripts, contract director or shops. Local player, movement, weapons
and viewmodel run as before. Remote bodies are visual only: no collision, hit tests, friendly fire or shooting replication yet.

Maps are fixed for a page's lifetime. Start uses the existing contract page-load path, rather than attempting to hot-swap Rapier,
light volumes and systems. Each guest saves the match in **sessionStorage** when it receives the reliable `start` message and
acknowledges `started`. Only after all current guests have acknowledged (or left) does the host deploy. The handoff contains room
code/password, callsign, host role and `{ id, mode }`; it is consumed on reload, never placed in the URL, and cleared on quit.
The room reconnects **before** the expensive world boot. The host republishes its match to reconnecting players. Hello carries a `deployed` flag: returning guests ignore the old lobby host while slower peers finish acknowledging, then adopt only the new host page. Duplicate starts
never reset a live run; a late join follows the same map handoff. Refresh after the handoff is consumed leaves the match.
A browser may require a **Resume click** after asynchronous deployment to take pointer lock; the co-op world keeps running meanwhile.

`Ctx.coop` is the flag and `src/net/index.ts` is the game-facing interface. `Game` skips enemy/allied AI, waves, contracts and campaign
init/reset/update while `freeRoam` is set. It defers their initialization until the first subsequent solo run, so quitting co-op does
not strand the solo waves with uninitialized systems. Stage 2 replaces these gates with host simulation and guest snapshot receivers.
No changes are made in Player, Weapons, viewmodels, shop implementation or progression.

### Pose lane

`Lobby.sendPose` sends at **20 Hz** (one every 50 ms at normal frame rate, no catch-up bursts after a stalled tab), including while the
Esc menu is open. Guests send to the host. The host identifies the actual sender, overwrites the claimed roster slot and forwards to
other guests; its own poses go to every guest. This adds a host hop between guests but needs only a guest-host link, works before the
full peer mesh is connected, and leaves a single place for stage 2 validation. No public relay carries plaintext game poses: Nostr
handles encrypted signaling and WebRTC DataChannels carry the game traffic.

The `pose` action is binary, little endian, **40 bytes plus 1-32 UTF-8 bytes** of weapon id:

| Offset | Type | Value |
|---|---|---|
| 0 | u8 | Format version, currently 1 |
| 1 | u8 | Host-assigned roster slot, 0-3; host is 0 |
| 2 | u8 | Move: walk, sprint, crouch, slide, airborne, wallrun (0-5) |
| 3 | u8 | Weapon id byte length |
| 4 | u32 | Per-sender sequence, wraps at 2^32 |
| 8 | 3 x f32 | Feet position x/y/z |
| 20 | 3 x f32 | Velocity x/y/z |
| 32 | f32 | View yaw |
| 36 | f32 | View pitch |
| 40 | UTF-8 | Current weapon id |

Decode accepts ArrayBuffer or trystero's Uint8Array (including an offset view), rejects malformed lengths/versions/states, NaN,
infinities and implausible bounds. Host start messages are `{ t: 'start', match: { id, mode } }`, acknowledgements `{ t: 'started', id }`.
Lobby ids remain trystero peer ids except the host's canonical `host`. Slots are stable for a connected player and recycled on departure.
Since the overhaul's stage 0a poses travel on the unreliable lane (see Transport above), 7 bytes of lane framing over the 40 + weapon id.

The buffer renders **100 ms behind receiver arrival time**, so peer clocks need no synchronization. It interpolates position,
velocity, pitch and shortest-path yaw; rejects duplicate/old sequence numbers (including across wrap), bounds history to 32 frames,
holds the last received pose without unbounded extrapolation, and snaps teleports over 10 m. A frozen/background tab therefore leaves
a stationary remote body until it sends again; connection loss removes it through the roster.

### Bodies, menus and departures

Remote players use the allies' **Bailiff** body and **HumanoidAnimator**, armed with the allies' generic SMG. No Soldier AI or ally
registration is created. Each player's roster slot selects a private skin tint and matching floating callsign. Materials, props,
markers and pooled bodies are released on departure. Weapon ids arrive and are stored on the remote root for stage 2; the prop does
not yet change with the local weapon. Sprint is inferred from speed (>8 m/s); this game has no separate sprint input.

Crouch uses the existing crouch posture, slide falls back to crouch, wall-run falls back to lean-left plus airborne locomotion.
**New poses needed:** sliding, left/right wall-running, dash, mantle/vault/climb/cling, and a dedicated airborne/jump layer. Existing
procedural gait handles walk/run, strafing and aim pitch. Stage 1 maps other airborne special moves to airborne.

Esc shows **Co-op menu · world live**, releases local controls and hides Restart run. World time, physics, remote interpolation and
pose traffic continue; Guide and Settings opened there also keep the world live. A guest's quit removes its body and shows
`CALLSIGN left.` in the host/other guests' feed. If the host quits or disconnects, guests clear the run and return to Multiplayer with
an explicit host-left message. There is no host migration. Back from Multiplayer lands on **PLAY**.

**Still local/out of scope:** slow-mo requests and hit-stop still affect that browser's clocks; world props, pickups, damage, guns,
projectiles, deaths/game-over and effects are not synchronized. Death/game-over still stops that browser's world; revive and respawn
are stage 2+. Shops/loadout are disabled by the free-roam contract gate; their underlying solo pause paths are unchanged and will
need integration when enabled. Opening a paused shop through an external debug call uses the same live co-op paused-state clock,
but has not been made into a shared shop. Background tabs still throttle; keep the host foregrounded. TURN is still absent.

### Verification

Run Vitest one file at a time (`nice npx vitest run <file> --testTimeout=60000`): `src/net/pose.test.ts`, `src/net/lobby.test.ts`,
`src/net/session.test.ts`, `src/core/coop.test.ts`. The mocked transport copies binary packets and exercises all modes, start acknowledgements, host identity,
late joins, guest departure/slot reuse and host loss. Existing lobby coverage includes password and version failures.

For the real two-page run, use one browser and a private server on 5268; wait while another `node tools/shot.mjs` is running:

```sh
node tools/shot.mjs --port 5268 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 420 \
  --script tools/scripts/coop-stage1.mjs --out tools/out/coop/stage1-final.png
```

The script arranges the two real local controllers on a common spawn for framing, then uses keyboard movement and checks the remote
mesh's coordinates against the moving local player. It captures `tools/out/coop/stage1-*.png` at 1440x900 CSS pixels, DPR 2.
`COOP_MODE='Endless Humans'` or `COOP_MODE='Outpost Defense'` selects either other host mode.

The 2026-11-15 two-page Crucible run passed all assertions: keyboard movement in both directions, settled remote coordinates,
world/remote updates under Esc, zero enemies/waves, departure feed, late rejoin, host-left menu message, PLAY Back navigation,
and a solo wave after quitting. All eight captures were inspected at DPR 2. `stage1-evidence-crucible.json` records the assertions.
The two-page Outpost Defense start smoke also passed: both browsers loaded `fort` with zero enemies/waves and remote bodies,
and host quit ended the guest's match (`stage1-defense-host.png`, `stage1-defense-guest.png`).
The two-page Endless Humans start smoke passed as well: both browsers loaded `killhouse` with zero enemies/waves and remote bodies,
and host quit ended the guest's match (`stage1-outpost-host.png`, `stage1-outpost-guest.png`). These four smoke captures were inspected.
All 31 focused tests pass. `npx tsc --noEmit` passes with only stage 1 changes applied to the stage 0 base; `npx vite build` passes.
The shared checkout temporarily had unrelated unfinished shop/defense type errors during final verification, so the isolated
checkout supplied the typecheck evidence. The only request failure in the successful Crucible run was menu audio aborted by navigation;
no game/page exceptions were reported by any successful run.
The final reconnect-generation smoke passed after the multi-guest handoff fix (`stage1-evidence-crucible-smoke.json`).
The shared checkout's typecheck was repeated once the other agents' shop/defense edits settled and passed too.

## Stage 2 (history): Crucible shooting and enemies

Only **The Crucible** enables stage 2. The host runs the original enemy manager, wave director, damage model and progression.
Guests initialize the normal character library and enemy manager for visuals and bone hit tests, but run no enemy AI, wave director,
status damage, reinforcements or navigation simulation. Their local controller, guns, ammo, recoil, muzzle flashes, sounds and tracers
are immediate. `src/net/world.ts` owns the replication, combat admission, player-target adapters and respawn timers. Solo code paths
keep their original behavior. Co-op contracts/allies/campaign remain gated off, so neither co-op peer can use the shop.
Guest pickup layout, pickup spawning/collection and pod updates are disabled until their authoritative replication is built.

The small integration hooks are in `Game`, `EnemyManager`, enemy steering/damage, Combat's enemy rays/explosions/projectile spawning,
projectile player sweeps, Player's guest-damage gate, and the HUD/progression death handlers. Crucible combat and projectiles continue
under Esc; only local controls and viewmodel updates stop. Co-op clears local hit-stop and slow-motion requests before clock ticks,
instead of allowing one player's perk or boss death to silently slow their own simulation. Shared slow-mo rules remain stage 3.

### Enemy snapshot lane

The host sends a **10 Hz** `world` action, binary all the way through trystero, not an ArrayBuffer nested in JSON. The receiver
accepts ArrayBuffer and trystero's Uint8Array, including offset views. Sequence numbers reject duplicates/older packets across wrap.
Each frame is **12 + 44 × live enemies bytes**; the 48-enemy cap is **2,124 bytes**, or **21,240 B/s per guest at 10 Hz** before
transport overhead. The host sends one copy to each guest. Interpolation is over the next 100 ms of receiver time, with no unbounded
extrapolation. A missing enemy is removed after a 500 ms grace for its death event. Killed IDs are tombstoned against stale snapshots.

| Offset | Type | Meaning |
|---|---|---|
| 0 | u16 | Magic/version `0xc202`, little endian |
| 2 | u32 | Snapshot sequence |
| 6 | u16 | Wave |
| 8 | u16 | Enemy count, at most 48 |
| 10 | u8 | Wave phase: intermission/spawning/clearing/boss |
| 11 | u8 | Rounded-up seconds to next wave, capped at 255 |

Each 44-byte record:

| Offset | Type | Meaning |
|---|---|---|
| 0 | u32 | Host-assigned enemy UID |
| 4 | u8 | Archetype index, fixed table in `worldProtocol.ts` |
| 5 | u8 | Airborne, downed, frozen, burning, shield, ward, boss-entry immunity bits |
| 6 | u8 | Locomotion / attack windup / attack active / stagger state |
| 7 | u8 | Intact plate mask, including all eight Juggernaut plates |
| 8 | 3 × f32 | Feet position |
| 20 | f32 | Facing yaw |
| 24 | f32 | Health |
| 28 | f32 | Max health |
| 32 | f32 | Remaining armour |
| 36 | 3 × i16 | Velocity in centimetres/second |
| 42 | u16 | Eleven-region sever mask |

The guest uses each archetype's normal mesh/rig/props and procedural animator, including downed posture, frost/burn skin and missing
limbs. Wounds and death effects use the normal gore system, which owns local ragdolls, droplets and blood decals. Bones and corpse
physics are cosmetic and need not match. The coarse attack/stagger/downed states do not synchronize every muscle, catch step or
get-up clip; a full living-knockdown interpolation pass is still needed. Late joiners get living state, not historical corpse piles.

### Reliable game events and hit claims

`action` carries JSON `{ match, data }`. Only admitted peers in the current match are accepted. Guests accept only their host's
events; the host stamps roster slots on forwarded fire and never accepts guest-forged enemy kills, wounds, player-hurt or world events. Messages contain
game state only. Passwords, storage contents, device information and account data are never in these lanes. Nostr remains encrypted
signaling; WebRTC carries game traffic. trystero's channels are reliable/ordered; congestion/backpressure and an unreliable world
lane remain future work.

| `data.t` | Fields | Direction |
|---|---|---|
| `fire` | shot sequence, weapon, origin, direction; host-stamped slot | Guest→host→other guests, or host→guests |
| `hit` | shot, target UID, weapon, origin, complete damage inputs | Guest→host only |
| `hitfx` | UID, damage inputs, final health/armour, blocked | Host→guests |
| `sever` | UID, region, damage inputs | Host→guests |
| `kill` | UID, archetype, position/yaw, damage inputs, gib flag | Host→guests |
| `ray` | Enemy shot origin/end | Host→guests, cosmetic |
| `hurt` | Amount, source position, type/source, life generation | Host→one guest |
| `life` | Slot, alive flag, life generation | Guest death acknowledgement→host; host→guests |

Damage vectors are arrays. Other inputs retain the existing `DamageInfo` names: amount/type/source, region/bone, force, ammo `load`,
sever/headshot multipliers, penetration flags, blast reach/kind, explosion ID and optional slice plane. No second AP/HP or Raufoss
damage implementation exists: accepted claims call the host's normal `applyDamage`. Guests return a local predicted plate stop to
their firing code, so Raufoss's existing behind-the-plate pellet path also submits its component hits. The host is the only side
that spends armour/health. (When this stage was written prediction did not kill a guest's replica before the host confirmed it. It does now, by default, within the limits in "Gore on every screen", "Kill prediction".)

The loose friends-only validator requires a known weapon, admitted living sender, monotonically increasing/rate-limited fire,
the matching recent shot, bounded finite inputs, a plausible hit point and origin, a 350 m maximum range, world line of sight
with a 1 m cover tolerance, and a bounded number of component hits per shot. It deliberately does not implement rewind, anti-cheat,
inventory proofs or exact server-side projectile replay. Late impact/continuous attacks may use a new rate-limited claim group.
Remote teammates show their firing tracer, muzzle flash and positional sound, but still hold the generic Bailiff SMG: first-person
weapons are code-built viewmodels rather than a complete matching third-person prop set.

### Targets and respawn

The host selects the nearest living player per enemy, with 20% hysteresis before switching. It refreshes the AI's PlayerSense for
that enemy and supplies a player adapter (and `Soldier.foe` where a soldier exists) without moving or simulating a friend's
controller. Remote-target walking can reuse the existing RouteFinder around cover, with one bounded search per frame. Enemy rays
and projectile sweeps test all living player segments; blasts also reach guests. The host sends the resulting damage to a guest's
own normal health/armour code. Cosmetic replay on a guest cannot independently hurt that guest.

A local death is acknowledged to the host. Host-owned real-time timers respawn either player after **3.5 seconds**, using the
existing player reset and a slot-selected map spawn, while enemies, physics, networking and the other players continue. Guns/ammo
are retained. Life generations reject delayed damage from a previous life. There is no revive, downed team wipe, checkpoint,
respawn protection, host migration or persistent player-health reconciliation yet. Other modes still use the stage 1 free-roam gate.

### Stage 2 verification

Isolated verification on 2026-11-16: `npx tsc --noEmit`, `npx vite build`, and **75 tests in 12 files** passed, one file per run.
Focused tests: `src/net/worldProtocol.test.ts`, `authority.test.ts`, `world.test.ts`, plus the existing pose/lobby/session and
`src/core/coop.test.ts`. The new mocked-relay tests exercise raw binary transport, host identity, actual damage-input delivery,
out-of-order and boot-time snapshots, wound/sever/death replay, guest targeting/damage, renamed remote bodies, rejection of
cosmetic secondary damage, respawn epochs and a live host during death. `src/net/economy.test.ts` checks that only solo/host
progression ticks pickups and pods; guests cannot generate their own economy. Existing
armour/headshot/blast/contact tests guard the solo damage and contact paths. Run each file separately with
`nice npx vitest run <file> --testTimeout=60000`.

(`tools/scripts/coop-stage2.mjs`, the proof this section describes, was retired in the last pass: see "What is proven". What follows is how it was run.) The two-page real WebRTC proof was `tools/scripts/coop-stage2.mjs`. Use your own server on 5268 with HMR disabled and a private Vite
`cacheDir` (concurrent dev servers otherwise invalidate each other's optimized dependencies); wait for any other
`node tools/shot.mjs` process first. Run one Chrome with two pages, 1440×900 CSS pixels and DPR 2:

```sh
node tools/shot.mjs --port 5268 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 600 \
  --script tools/scripts/coop-stage2.mjs --out tools/out/coop/stage2-final.png
```

The proof caps each test page at 15 animation frames per second to fit two full worlds on the shared 8 GB machine. This is a
harness setting, not a production frame limit or a game performance benchmark. It measures a ten-second live wave with host fire before
arranging controlled normal enemy spawns for an actual guest mouse-trigger kill. After the traffic sample and wave screenshots,
it stops the wave feed and withdraws the crowd so the subsequent combat assertions isolate one ordinary enemy at a time:
enemy-AI damage to that guest, guest and host deaths/respawns, and live Esc. It records payload counters and WebRTC data-channel
bytes, not an estimate from object sizes alone. `tools/out/coop/stage2-evidence.json` is the evidence receipt; screenshots use
`tools/out/coop/stage2-*.png`.

The completed run passed all **nine assertions**, with no browser console, page, request or script errors. It started the Crucible
over the real password lobby/WebRTC path, rendered a host wave on both peers, fired the guest's local SMG through mouse input
(16 rounds; two accepted host damage claims; no rejected claims), and confirmed the same enemy UID dead on both. The host's ordinary
enemy AI damaged the guest from **100 to 88 health**. Both guest and host died and respawned while the other peer's world clock
continued. Esc left the clock and simulation live. The ten captured PNGs are **2880×1800** (1440×900 CSS, DPR 2); wave, kill, damage
and menu screenshots were visually inspected. The screenshot helper dismisses a focus-loss menu before non-menu captures; it does
not freeze the game. Pickups and powers visible in this combat receipt were not an economy-sync assertion; the final guest-economy
guard is covered by its separate unit test.

Measured **10.0785 seconds**, early wave 1 with **17–20 enemies**, one host and one guest:

| Traffic | Bytes per second |
|---|---:|
| Host enemy snapshot payload | 3,905 |
| Host action-event JSON payload, including shooting | 990 |
| Host total DataChannel application bytes, including poses and trystero framing | 5,989 |
| Guest total DataChannel application bytes | 792 |

The observed snapshot send rate was **4.86 Hz** under the shared-machine load and test frame cap, not a claim that production
is limited to that rate. The production cap is 10 Hz. At the 48-enemy cap, snapshots alone are at most **21,240 B/s per guest**,
or **63,720 B/s host upload for three guests** before events, poses and framing. DataChannel counters exclude DTLS/SCTP/UDP/IP
overhead. This is a bounded snapshot budget and a measured two-peer smoke test, not a four-machine throughput/latency benchmark.

## Verification (stages 3 to 5)

Unit tests, one file at a time (`nice npx vitest run <file> --testTimeout=60000`): `src/net/lobby.test.ts` (29: ping, heartbeat both
ways, full lobby, countdown and cancel, code clash, end match, away and rejoin, plus stage 0), `world.test.ts` (19: kill attribution and
replay, revive reach, bleed-out and wipe, wave replay and respawn, purse restore, explosions without damage, shared slow-mo, the fuzz,
mission mirroring, any-player zones, gathering, checkpoints), `authority.test.ts` (10: claim kinds, blasts round corners, call-in
window, down/revive/bleed/respawn, wipes, card clamping), `turn.test.ts` (4), `pose.test.ts`, `session.test.ts`, `economy.test.ts`,
`worldProtocol.test.ts`, `starter.test.ts`, `src/core/coop.test.ts`, `src/campaign/crowd.test.ts`.

Two-page proofs, one browser over the real relays, your own dev server with HMR off (`OP2_NO_HMR=1`), screenshots at 1440x900 DPR 2:

```sh
node tools/shot.mjs --port <port> --dpr 2 --w 1440 --h 900 --wait 500 --timeout 900 --script tools/scripts/coop-stage3.mjs --out tools/out/coop3/stage3-final.png
COOP_MODE=humans|defense|office node tools/shot.mjs ... --script tools/scripts/coop-modes.mjs --out tools/out/coop3/modes-final.png
node tools/shot.mjs ... --script tools/scripts/coop-mission.mjs --out tools/out/coop3/mission-final.png
node tools/shot.mjs ... --script tools/scripts/coop-robust.mjs --out tools/out/coop3/robust-final.png
```

`coop-stage3.mjs`: lobby ping and countdown, the guest's kill paid to the guest and not the host, down and crawl, revive by the host's
held E, bleed-out and spectating, respawn on the next wave, the guest's shop over the live world, a guest's call-in strike killing on the
host and drawn there, the host's tab hidden for 5 s with the world running, the team wipe and both back in one lobby.
`coop-modes.mjs`: each mode's wave on both screens; Endless Humans' surrender seen with hands up and cuffed by the guest; Outpost
Defense's two loadouts and the garrison drawn on the guest; the Office map loaded on both. `coop-mission.mjs`: mission 1's briefing
lines, cutscene, objectives and the door-gunner ride on both, the guest's runner idle. `coop-robust.mjs`: as in Measurements, plus a
guest's tab dying mid-wave, rejoining by link with credits back, and leaving to the lobby and rejoining. Evidence JSON beside the PNGs.

## Not done, and why

- **Host migration:** see Failure cases.
- **Four-player and multi-machine testing:** only two pages fit on the 8 GB machine; the 4-player numbers above are budgets, not runs.
- **Anti-air missiles at another player's aircraft, and a call-in already running when a player joins:** see "Call-ins on every screen".
- Guest repairs and Barracks hires in Outpost Defense, questioning and releasing a prisoner as a guest, and the shield for a
  guest (switched off in the game, as in single player) are built: "Outpost Defense: one fort", "Prisoners for every player".
  Guest bullets on vehicles are the claims lane's, and built.
- **Per-muscle wound animation** on guests (a stage 2 limit) is unchanged. Living knockdowns and get-ups are done: "Enemy motion", Moves.
- **Implant parts** on friends' bodies.
- **The shared world** (lane world-a): walls, gates and shacks are not in it (lane world-b's). A prop two players have each
  half-damaged breaks when the host's count says so: a guest only knows its own hits, so it can see that break one message later
  than its own guess would have shown it. A late guest gets what is broken, not the scorch marks or the wreck fires. Ordinary
  pickups are each player's own by decision. Weapon caches are unit-tested and proven once in the browser in a mission; four
  pages and real WebRTC were not run for these proofs (the machine's page limit).
- **Campaign:** both missions are played from start to end by 2 and 3 pages ("Missions", "Proofs"), where what is still not done
  for missions is listed.

## The regular troops' subtypes, medics and Wardens (2026-12-27)

A guest is told which subtype a man is and how he was issued (two bytes) and what dressings he wears (seven bytes and three a patch), in the
full record and only for men who have any: snapshot version 5. `VARIANT_IDS` is a wire order, append only. The Warden's bubble is the `WARD`
flag, which guests now read in every mode. Rules: `docs/notes/troop-variants.md`, "Co-op". Proof: `tools/scripts/coop-troops.mjs`
(`coop-all.mjs --only regular-troops`), 23 checks; loopback only, not run over WebRTC or with a bad network.
