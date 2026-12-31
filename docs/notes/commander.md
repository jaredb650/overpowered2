# The Commander

`src/enemies/commander/` and `src/ui/commander/`: Endless Humans, rounds 1 to 10. Version 2, built 2026-12-27 from the owner's own words.
**The spec is `docs/proposals/commander-2.md`** (what he asked for and why) and his approved lines are `docs/proposals/commander-lines.md`.
This note is how it is built. It lives on the Outpost, so it exists only when `ACTIVE.def.ai === 'outpost'`; on the swarm nothing here runs.

Four rules, which every change must keep: nothing appears by itself (a man you can kill sets it or throws it); a clean kill is never
punished; every answer can be stopped, and stopping it is worth something; he says little.

## Public API

```ts
const c = ctx.enemies.outpost.commander;
c.fielded;                 // answers in play, in order. Nothing leaves this list during a run
c.has('mortars');          // ever fielded
c.here('mortars');         // his team came this round
c.adopt('jammers');        // puts an answer into play now. Tests and dev flags use this
c.send('cloakers');        // sends that team now (the dev panel)
c.tracker.habits();        // 0..1 per habit, c.tracker.round is this wave's counts
c.describe();              // one read of everything in play, for bots
c.callInDelay;             // above 0 while a radio operator lives. Progression reads it
```

Events, typed in `events.ts`: `commander:briefing`, `skipped`, `status`, `bark`, `speaking`, `person`, `gift`, `defused`, `fulfilled`.

## Trying it

- The dev panel (`?dev=1`) has a section "The Commander": a button for each of his teams, the desperate men and the suit.
- `/?contract=outpost&map=killhouse&autostart=1&dev=1&cmd=mortars,jammers&cmdwave=6` fields those answers and starts on round 6.

## How it fits together

| File | Job |
|---|---|
| `adaptations.ts` | The 13 answers with their tell and counterplay, and the arc of a run. Data |
| `tracker.ts`, `books.ts` | What each player did, as counts. Touches nothing, so tests feed it a play style |
| `director.ts` | Which answer comes next, which teams come this round (`teamsFor`), who is in each (`plansFor`) |
| `units.ts`, `posts.ts` | Men with a job and a post. A `directed` squad skips its own brain |
| `mortars.ts`, `thrower.ts` | Fire missions; the man who throws the smoke for them |
| `sappers.ts` | Who sets the traps, and where |
| `jammerBox.ts`, `jam.ts` | The man with the box; what the sonar and the minimap may say |
| `cloakers.ts`, `cloakLook.ts`, `ambush.ts` | The men you cannot see, how that looks, and the Office room whose doors shut |
| `devices.ts` | Mines, wires, charges, decoy beacons, the jammer box, tubes |
| `smoke.ts`, `barricades.ts`, `props.ts`, `behaviours.ts` | The rest of the kit |
| `person.ts` | Round 10. The suit itself is `src/campaign/outpost/commanderBoss.ts`, its floor `bossGround.ts` |
| `orders.ts` | On the radio mid-fight |
| `said.ts`, `lines.ts` | His own approved words; every other word, with the ids and the takes |
| `outpost/desperate.ts` | The suicide runner and the counted fake surrenders |
| `src/ui/commander/pick.ts`, `index.ts` | What gets said about a round (no DOM); the box, the chips, the boss name |

A run: `Outpost` calls `compose` as a wave is built, `onSquadFormed` as each squad opens, `onWaveStart` once the banner is up, and
`intermission` when it clears: the books close, one answer is picked, `commander:briefing` is raised.

**The break.** Page 1 is one line about what the player did. About three times in ten the Council files one dry line on the same subject.
The last page is the intercept: his order and the man's reply, which is what explains the coming round. A break is stretched, to 42 s at the
very most, so that he is heard out; E moves on, and skipping the last page brings the wave to 3 s. A rant at most once in a break
and twice in a run (`RANTS`). Each line carries the rounds and the facts it needs, so it is never untrue.

## The answers

One new answer a break, to the strongest habit. All stay for the run, except `noSurrender` and `radioSilence`, which wear off after two
rounds. At most three of his teams come in a round (`MOST_TEAMS`), the newest always, on top of the ordinary wave. Cloakers come in two
rounds of a run at most.

| Answer | Habit | What happens |
|---|---|---|
| `mortars` | camping | Crew of two at a tube, a spotter with a guard. The spotter sees you: red line, marker round, red smoke, four shells. He has not for 5 s: he asks the nearest ordinary man 7 to 26 m from you, who pulls red smoke and throws it (0.85 s). Kill him first and nobody else tries for 8 s |
| `snipers` | camping | A canister of smoke on your spot, then a sniper pair |
| `smoke` | high ground | The same, for the high ground |
| `jammers` | sonar | One armed man with a box and a guard, far back. Down and working: jammed, with false blips. After 20 to 30 s, or with you within 16 m, he carries it elsewhere and sonar works meanwhile. Under 11 m he drops it and fights. Killing him or the box ends it. Decoys from its second round |
| `sappers` | pickups | Three men with packs set up to 6 traps, 8 from round 7, one at a time, 3 s each, on their knees: mines, wires across doors you use, bombs by pickups, a baited mega health, a charge on a body, a wired room late. Whatever is left is swept as the round ends |
| `spread` | explosives | Men stand apart |
| `shotguns` | melee | Shotgun pairs, a flamer late, riflemen back away |
| `cloakers` | speed | A pair who wait on your route. Still: a faint bend, off the radar and the sonar. Walking: on the radar. The cloak drops when he fires or is hit and takes 4 s to come back. On the Office, the door ambush |
| `manpads`, `radioJammer` | call-ins | The anti-air man; the man whose radio holds your call-ins |
| `helmets` | headshots | Heavy helmets |
| `noSurrender` | prisoners shot | Four or more in the run (`PRISONERS_SHOT`) |
| `radioSilence` | following the radio | The whole radio is off. Men near you (18 m) are still heard by voice |

**Defusing** a trap or the box from outside its blast pays whoever did it 120 credits and 200 score (`DEFUSE_PAY`, `STYLE.defused`).

**The door ambush** (Office only, twice a run at most) picks a room with two or three doorways that can all be sealed. Two cloakers wait
in it. When a player is well inside, every door drops and they open fire. The doors open the moment anybody in the room dies; a blast
also breaks one. Never with a player in a doorway or nearly dead. Rooms there have windows, which can be broken too.

**Desperate men** (`outpost/desperate.ts`, from round 4). The runner stops, pulls the pin in sight (0.9 s), screams and comes, and goes off on
you or after 5 s. Killed before the pin: no blast. After: the live grenade drops where he fell. One at a time. The rounds also count
on a fake surrender now and then, with the old tell.

**Round 10.** He walks in from the far gate in mission 1's green exosuit: shield, minigun, mortars, bash, stomp, weak reactor behind, three
phases, 1.25 times the mission's health. He walks by the soldiers' own routes. Under 22 % he begs. The suit breaks, he is thrown clear and
curls up on the floor with 1 health; killing him fulfils the contract. Mission 1 gives the same boss its own flat roof (`RoofGround`).
A mission that stages him (`person.stage`) still gets the old Juggernaut in a cap.
In Endless Humans he is never a Juggernaut: with no way in he tries again 2 s later. On the floor he is marked COMMANDER, the melee key
executes him, and his last words wait for the end of the execution.

**The suit is world.** Its plates are `CG.World` colliders round the point he looks from. Until 2026-12-30 both his look for the player and
his look at the sky stopped at them, so in Endless Humans he only ever called mortars, and on the Office did nothing at all. Any ray from
inside him has to leave out `exo.owns(collider)`. Proof, on both maps: `tools/scripts/commander-round10.mjs` (`ok` needs every attack).

## Decisions worth knowing

- **A device is a point, not a collider.** `weapon:fired` gives the line of a shot and `physics.radialListeners` hears every blast. Swords and
  rockets are left out of the line test: a sword reaches nothing, a rocket arrives as a blast.
- **`render.highlight` is wrapped**, so the sonar's one way of drawing goes through `jam.ts`; `Hud.ts` swaps `s.enemies` for `jam.radar()`.
- **The jammer shows through any wall in cyan.** The thing wrecking the sonar is the one thing it can still find.
- **Squads stop being directed when the regulars are gone.** A wave never stalls on a man in a back room.
- **His snipers find their own posts**: `outpost/sniperTeam.ts` (`docs/notes/troop-variants.md`).
- **Doors are indexed by `c.doorList`.** `outpost.doors` shrinks when a shutter drops.
- **A blast rarely kills a man now.** He goes down and bleeds, so a gift can land seconds after the shell.
- **Lines take their ids from a key beside them**, so moving a line keeps its audio. Changing the words needs a new take.
- **The page prints the true number and the take says it.** No take for that number, no voice.
- **A weapon is said by a word, never by its id** (`WEAPON_WORDS`).

## The mortar on the Office (2026-12-27)

The Office marks no gates, and `farGate` only looked at gates. So the tube was never put down there, its crew stood where they came in
(`crew` waits for `siteReady`), and the spotter watched for nobody. The owner had never seen one there; a forced round 6 fired 8 missions
in 75 s on the Kill House and none on the Office.

- **`farGate`** falls back on the `ground` spawns of a map with no `gate`, as `Outpost.gates` always did. It also brings in Item 9, the
  swordsmen and the Provost Marshal (`docs/notes/overtime.md`, "Getting about on the Office").
- **`Commander.roofed`** is the Office. There a shell cannot find anybody under a roof (`open`, the Overtime strikes' `isUnderRoof`): no
  painting, no danger close, shells of his own on round 10 only with him and the player both in the open, and a shell whose scatter would take it indoors lands on the smoke instead.
  Going under a roof while the red line is on you breaks it.  The tube stands in the open within 56 m.
- **Nothing is fired until a man of the crew is at the tube** (`served`), since on the Office he may be inside, fighting. The Kill
  House still fires while the crew walk to it. That is old, and was left alone.
- **Off duty** (`units.ts`, `watchSky`): 6 s with everybody under a roof and the crew and the spotter with his guard are ordinary
  squads, guns and all. 3 s with somebody in the open and they go back, unless one of them is within 14 m of a player or the squad has taken
  in somebody else's man.
- **A man who gets nowhere on the way to his post for 5 s** marks the place and goes round (`Outpost.shunAhead`); a spotter picks
  another post. The lobby's broken storefront has mullions a body does not fit between.

Test: `office.test.ts`. In the real game: `tools/scripts/office-mortar.mjs`.

## Orders on the radio

Section 22: in endless he is always there, directing the men, and they obey. Every 16 to 22 s `RadioOrders` picks the squad doing least, chooses from what the player is doing (still: frag, flash; running: cut-off; holding a prisoner: flank; few men left: rush), and asks `squad.obey`. That prices the drill at nothing and replans. If the plan does not contain the drill he tries his next choice, so **he is never heard ordering something his men cannot do.** The line goes through `commander:bark`, the squad's leader answers on the feed when it starts, and `commander:order` and `commander:obeyed` say so. `{squad}` is a new slot, and `cmd.order.<drill>.<key>` the new lines. A mission writes his words itself, so none of this runs under `MISSION_ID`. Radio silence stops it too. He is also silent while he is in the suit or dead. When his line
before the round was "expect us on your left" (`said.ts` `FEINT`), the first order is a flank round the player's right, so the lie is one he tells
the player and never one the radio tells. The words are the owner's (approved 2026-12-30): two for each drill, each recorded
for all eight squads, 4 to 7 s long, so he leaves 16 to 22 s between them. "He's not moving" is only said of a player who is not.

## Outpost Defense: the radio

`src/contracts/defense/radio.ts`, built by `contracts/index.ts` on the fort only. On this contract he is the one at the walls, so his Kill House
lines are off: the box drops every bark that is not a fort line (`isDefenseLine`), which takes out his first words, his line on a player's
death and `RadioOrders`' orders (the orders still move his squads; only the words go). He never briefs a break here anyway. In their place:

- **The Commander** threatens: 87 lines in `DEFENSE_CMD`, by event, each with its own emotion. He picks a line he has not said this run, as
  close to his mood as there is (smug for waves 1 to 5, irritated to 10, rattled to 15, cracked after), and once an event's lines are spent
  they come round again. The owner's `cmd.def.armour.bitch` is always his first line about a tank.
- **The Council** (the Office of Societal Compliance, the player's handler) says what is actually coming and from where: 48 lines in
  `DEFENSE_COUNCIL`. `{dir}` is one side or several, always in compass order (`sidesWord`: `north and east`, `north, east, south and west`).
- **The player's men** call out on the comms feed in the bottom left, in green (`--friend`; the enemy's chatter is cyan), as `kind: 'ally'` with the man's type as the
  speaker: breaches, gates, contact by side, charges, tanks, helicopters, incoming mortar fire, man down, killed, reloading, a shop hit or
  lost, wave clear. The nearest man standing says it; with nobody standing nothing is said. 2 s between any two (a breach, a man down or a
  machine cuts in) and a gap per call (contact 20 s a side, reload 14 s).

**How a wave sounds.** `wave:start`: his threat (a boss wave's own: armour, the helicopter, the Juggernaut, the Titan, everything; every
fourth wave from 8, how long this has gone on), then hers: `Wave 4. Hostiles massing to the north and east.` from the director's `fronts`.
The men at the fence call contact by side as the first squads come through. From 12 s in, fresh men at the fence are gathered for 4 s and
named as reinforcements by side, at most every 30 s. Machines are called as they appear, by the side they come from (`Tank approaching from
the south.`), bosses as they drop, bombers once in 30 s. Then the siege as it happens: a charge set (by ring and side, once in 12 s a
stretch), a mortar set up, a jump pad, cover in the field (once in 40 s), a breach or a gate down by ring and side, a shop under attack
(once in 25 s) or lost. Every 12 enemy dead he mourns. `wave:clear`: his line, hers (`Wave repelled. You have a break.`), a man's. Ten
seconds before the next wave she says so. Repairs and hires get a line of his.

**Pacing** (`Airwaves`). One line on the box at a time: a line is up for its length at the box's typing rate (`TYPE_RATE`, 70 a second) plus
`HOLD` (2.6 s, sent with the bark as `hold`), then 0.5 s of quiet. Her warnings queue and are never dropped; one already waiting with the
same words is not queued twice. His threats come first when he is due one (13 s since his last, a wave start may cut in, and a chance per
event in `THREAT`), and give way: one still waiting after 4 s goes, and so does any with two of her warnings behind it. Everything runs on
`realDt` and only while playing, as the box does, so the two keep the same clock.

**Lines to record** (none has a take; `voice.ts` plays only what the manifest lists, so the box prints them and plays nothing). Run
`voice-script.ts` to put them on the sheet: `{dir}` is recorded as the four sides, and the reinforcement lines as all fifteen sets of sides.
The wave and boss-wave calls carry `{n}` and `{dir}` both, so they stay text. `docs/voice` has not been regenerated for them.

- `cmd.def.open`: squatter, rings, wall
- `cmd.def.wave`: shed, key, lunch (smug); again, overtime, memo (irritated); volunteers, cooks, last (rattled); dog, dreams, giftshop (cracked)
- `cmd.def.armour`: bitch, parking, money (smug); ink (irritated); driven (rattled); margaret (cracked)
- `cmd.def.truck`: minibus (smug), delivery (irritated), carpool (rattled)
- `cmd.def.chopper`: wave, roof (smug); letter (irritated); cloud (rattled)
- `cmd.def.juggernaut`: when (smug), basement (rattled). `cmd.def.titan`: measured (smug), allowed (cracked). `cmd.def.all`: everything (rattled), crypt (cracked)
- `cmd.def.mortar`: diary, invent (smug); paperwork (irritated); aim (rattled)
- `cmd.def.charge`: doorbell, door (smug); seven (irritated); hands (rattled)
- `cmd.def.breach`: made, air, onion (smug); rubble (irritated); time (rattled); framed (cracked)
- `cmd.def.engineer`: sheep, neighbours (smug); permission (irritated)
- `cmd.def.shop`: paying, closing (smug); review (irritated). `cmd.def.lost`: business, feels (smug); receipt (rattled)
- `cmd.def.repair`: morning, quote (irritated); cheating (rattled); life (cracked)
- `cmd.def.losses`: plenty (smug); names, clive (irritated); brave, field (rattled); arm, hell (cracked)
- `cmd.def.long`: home, job (irritated); rent, pension (rattled); outside, dark (cracked)
- `cmd.def.hire`: double (smug), payroll (irritated), dennis (rattled)
- `cmd.def.clear`: regroup (smug), tea (irritated), count (rattled), stops (cracked)
- `cmd.def.tankDown`: signed (rattled), knew (cracked). `cmd.def.chopperDown`: piece (rattled), sky (cracked). `cmd.def.playerDead`: keys, bodies (smug)
- `council.def` (deadpan): `open.brief`, `open.hours`; `wave.massing`, `wave.inbound`, `wave.infantry` (text); `boss.tanks`, `boss.choppers`,
  `boss.juggernaut`, `boss.titan`, `boss.all` (text); `reinforce.a/b/c`; `tank.a/b`; `truck.a/b`; `humvee.a`; `chopper.a/b`; `juggernaut`;
  `titan`; `bombers`; `mortar.a/b`; `pad`; `cover`; `charge.outer/middle/core`; `breach.outer/middle/core`; `gate.outer/middle/core`;
  `shop.barracks/armoury/infirmary`; `lost.barracks/armoury/infirmary`; `tankDown`; `chopperDown`; `clear.a/b/c`; `soon`

**Knobs.** Top of `radio.ts`: `HOLD`, `STALE`, `COMMANDER_GAP`, `THREAT`, the reinforcement window (`OPENING`, `GATHER`, `REINFORCE_GAP`),
the per-event gaps, `LOSS_STEP`, `LONG_FROM`; the men's lines and gaps in `SQUAD`, `SQUAD_GAP`, `SQUAD_ANY`.

**Tests.** `src/contracts/defense/radio.test.ts`: a wave start names its wave and sides, his threat first; a boss wave by name with the
owner's line; a breach, a tank by its road and a shop; no line up before the last has had its time, in a burst and over twelve waves, and
none of her warnings dropped; only `cmd.def` lines from him, none twice before the set is spent; his old lines refused on the fort; every
fort line text with no take in the manifest and only slots a session can record; the men's contact once a side, a man down at once,
silence with nobody standing.

**Rough.** Nobody has listened to it for a whole run, and the gaps are guesses. When his lines get takes, a take longer than its text's
airtime will be cut by the next line: the radio times lines by their text, not by the recording. Fronts come from the director's `fronts`;
a director without it would make her say `fence` for the sides.

## Voice

His lines (`said.ts`) are recorded with the owner's ElevenLabs voice for him; the men's replies with Breeze voices trooper 1 to 4
(`docs/notes/voices.md`). Clips are `public/audio/voice/<file>.mp3`, listed under `clips` in `manifest.json`. A clip not listed stays text, and a
variant never falls back to another, because a voice saying the wrong number is worse than none. Thirteen Sump clips sit in that folder
unlisted on purpose: never rebuild the manifest by listing the folder. The men's calls for the marker and the jammer box are
`radio.marker.*` and `radio.jammer.*` in `public/audio/chatter`.

## Tuning knobs

| Want | Where |
|---|---|
| Arc, which wave is what | `phaseOf`, `FINAL_WAVE` in `adaptations.ts` |
| What counts as a habit | `habits()` and the top of `tracker.ts` |
| Teams a round, who is in them, what he does with no habit to go on | Top of `director.ts` |
| Mortar warning, damage, rate, who may throw | Top of `mortars.ts`; the throw in `thrower.ts` |
| How many traps, how long each takes | `MOST`, `MOST_LATE`, `SETTING` in `sappers.ts` |
| Trap reach, fuse, damage | Top of `devices.ts` |
| Jammer's stay and reach | Top of `jammerBox.ts`; `JAM_CLEAR` in `jam.ts` |
| Cloak, spring range, faintness | Top of `cloakers.ts`; `cloakMaterial` in `cloakLook.ts` |
| Ambush rooms and how often | Top of `ambush.ts` |
| Runner and fakes | Top of `outpost/desperate.ts` |
| Round 10 | Top of `person.ts` |
| How often the Council replies, rants | `COUNCIL_CHANCE`, `RANTS` in `pick.ts` |
| Pay | `DEFUSE_PAY`, `STYLE.defused`, `STYLE.gift` |

## Testing

```
npx vitest run src/enemies/commander src/enemies/outpost/desperate.test.ts
CMD_SIM=1 CMD_MAP=killhouse CMD_WAVE=6 CMD_ANSWERS=mortars,sappers npx vitest run tools/scripts/commander-sim.test.ts   # the real map, no browser
```

In the real game: `tools/scripts/commander-look.mjs` stages the kit for pictures (`CMD_LOOK=kit,box,throw,exo,ambush`), `commander-play.mjs` has a bot
play a round. Read their headers for the settings.

Measured 2026-12-27, Linux machine: rounds 7 and 10 on the Kill House by a bot at 60 fps with no slow frame and no error. Headless, sappers set 6 of 6 in
34 s; the runner came in 12 of 16 late rounds and a fake in 7 of 16; the ambush sprang in 4 seeds of 5 and opened on the first death each time.

## Known limitations

- **Nobody has played this.** Every number is a guess from bots.
- **Blasts that chain lose their cause**, so such a hit is not counted as his.

## Co-op

His props are the host's and are drawn on every guest, tripped by any player and shot by any player: `docs/notes/coop.md`, "The
villain's props on every screen" (`Devices.link`, `Barricades.link`, `Smoke.link`, set by `src/net/world/villainProps.ts`). His words and
warning chips reach guests through `src/net/world/villain.ts`.

**He treats every player as a player** (`docs/notes/coop.md`, "The enemy side and every player", which has the table mechanic by
mechanic). In short:

- **One notebook a player** (`books.ts`, `Commander.books`; the host's own is still `tracker`). A kill, a cut or an execution goes
  in the notebook of whoever's claim the host is applying; a guest's shots, sonar pings, pickups and damage come as that
  guest's notes (`Commander.learn`); what one of his own things did to a guest comes from the host's damage on them
  (`Commander.trapped`). He looks at each living player four times a second, into their own notebook.
- **What he answers:** each habit at the strength of whoever leans on it most, never added up. The box quotes the round of the
  player whose habit he is answering.
- **Where he lays things:** every player's door crossings and footfalls added up (`Books.hotDoors`, `hotCells`), out of every
  player's sight, never with a player standing in the room.
- **Whom he shells and watches:** every routine that says "the player" is run about the player it concerns
  (`Commander.focus`, which is `EnemyManager.focus`): the spotter paints the player he can see, a man with a post watches
  the player he is after. One mortar mission at a time, as alone.
- **The jammer** lies to every screen's sonar and minimap: `SonarJam.share` tells the guests who is working it and who is
  standing cloaked; a guest's `updateGuest` and `radar` do the rest from where that guest stands.

Alone there is no crowd (`Outpost.crowd` is null): one notebook, `focus` does nothing, and every dice roll is where it was.
- **The cloak** goes with a man's gear (`GEAR_CLOAK`, `GEAR_CLOAK_STILL` in `props.ts`, `src/net/world/identity.ts`). A new gear bit must
  stay under `GEAR_END`, or guests throw the whole number away: that is how the cloak was first lost.
- **The exosuit** is no ordinary enemy, so it has its own module, `src/net/world/commanderExo.ts`: the host sends where he is and what he is at
  ten times a second, each guest runs its own copy from that and sends its hits (`exohit`) to the host. Each extra player adds 60 % health.

Proof: `tools/scripts/coop-commander.mjs` (coop-all `commander`): a cloaked man, the jammer box, red smoke, the suit fought and broken by a
guest, and the man on his knees, on two screens.
