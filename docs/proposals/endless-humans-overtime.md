# Endless Humans: Overtime (the makeover)

A plan, not built. Written 2026-12-04 from the owner's two requests of that day: Endless Humans should not stop at round 10,
and the mode should get a makeover whose heart is **new human troops and elites** for the rounds after 10. Nothing here
changes rounds 1 to 10.

## The short version

1. Killing the Commander on round 10 still fulfils the contract. Then a higher authority, **Theatre Command**, comes on the
   radio, and the Council offers **Overtime**: accept and the run goes on for ever, or clock out with the win.
2. Overtime is "the whole military, not one commander". Waves and squads get bigger, men arrive by gate, by rope from
   helicopters and by parachute, and Command reads out each new thing as a signed **authorisation**, with its weakness.
3. **The new troops are the heart.** 25 candidates are listed below: plain specialists, elite sections, cybernetic soldiers,
   and a cyborg micro-boss with no health bar (**Item 9**). A first batch of six is recommended.
4. Every new troop brings its own talk: what he says, what the squads say about him, and what Command says to him. The radio
   net and the text bubbles are the thing the owner loves, so this is treated as part of each troop, not an extra.
5. The sky comes after: shelling and air strikes on the player with fair warning, an attack helicopter and strike jets as
   mini-bosses, and a tank delivered by parachute (on the Office it lands on the car park roof).
6. Men never get tougher. Overtime gets harder by numbers, training, new troops, new ways in and the sky.
7. Much of the flying kit already exists in the Rooftop and Badlands modes and is reused. The handover, the Overtime wave
   loop, the strikes on the player, the tank drop and every new troop are new work.
8. **First playable stage:** the continue choice, bigger waves and squads, rope and parachute arrivals. Then the first six
   troops. Then the sky.

The owner can jump to any Overtime round with a dev link once stage 1 is in, so nothing has to be reached by playing an hour.

---

## 1. What exists today

Checked in the code at `origin/dev` 92838a3e. File names are under `src/`.

### How round 10 ends

| Thing | Where | Numbers |
|---|---|---|
| The last round | `FINAL_WAVE = 10`, `enemies/commander/adaptations.ts` | Phases: Contact 1–2, Adaptation 3–5, Desperation 6–8, Last Stand 9–10 |
| The Commander comes down | `enemies/commander/person.ts`, `arm()` then `arrive()` | 26 s into round 10, or sooner when 2 men are left. He is a Juggernaut (2,600 health) wearing a cap, calling 5 shells on himself every 16 s |
| His death | `Person.fall()` | Every man still fighting breaks. `commander:fulfilled` is raised |
| The ending | `ui/commander/index.ts onFulfil`, `ui/Hud.ts fulfilled()` | His last words, then two Council lines ("Contract 7742-C is fulfilled…"), then the band `CONTRACT FULFILLED` and the end screen |
| Co-op ending | `net/team.ts`, `finish('fulfilled')` | The host ends the run for everyone; a 25 s backstop if the last words never finish |
| After the last wave | `Commander.intermission` returns `RUN_OVER` (60 s) | No wave 11 is ever built |
| Shop locks | `lockWave()` in `contracts/shop/data.ts` | For contract `outpost`: `min(FINAL_WAVE - 1, ceil(wave / 2))`, so every ware is on sale by the break after wave 9 |
| Trooper talk about it | `enemies/outpost/chatter/arrivals.ts` | Round 10's briefing: "That's everyone. Nobody after us." / "Then who comes for us?" / "We are the reserves." |

### Wave and squad sizes

`enemies/outpost/doctrine.ts` and `waves.ts`.

| Round | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Men in the round (`waveStrength`: 8 + 2 a round, cap 40) | 8 | 10 | 12 | 14 | 16 | 18 | 20 | 22 | 24 | 26 |

- At most **18 men fighting at once** (`MAX_HOSTILE`). The rest wait outside until there is room.
- Squads are **3 to 6 men** (`MIN_SQUAD`, `MAX_SQUAD`), picked from 8 squad templates. The Commander may add 2 men with a job.
- Men walk in through the gates 0.55 s apart, squads 3.5 s apart (longer when Dread is high). The break is 8 s, 25 s with the
  supply pod, 45 s in co-op (60 s before a boss round).
- Up to 10 men shoot at once from round 10, bursts 0.11 s apart (`fireRules`). It stops growing at round 11.
- Training by round (`rank.ts`): from round 9 a squad is 25 % regular, 45 % veteran, 30 % elite.
- Score for a cleared round: 500 + 150 a round. Credits: 20 a kill, 30 a headshot, **160 x round** for a cleared round (not capped).

### Every human enemy type

| Id | Job in a squad | Health | Notes |
|---|---|---|---|
| `trooper` | Rifle | 70 | The base |
| `gunner` | Shotgun | 90 | Pushes in |
| `brute` | Machine gun | 260 | Base of fire, 34-round bursts |
| `rocketeer` | Rockets | 90 | Also hunts the player's aircraft |
| `sniper` | Marksman | 70 | Laser, heavy shot |
| `riot` | Shield | 130 | Blocks from the front |
| `warden` | Medic | 160 | Drags and revives |
| `burner` | **No squad job** | 140 | A flamethrower body from the swarm game. The Commander's "shotguns" answer adds one to the first squad from round 6, but he has no squad brain, no morale role and a zombie's voice. So a rough human flamer exists today in some runs |
| The Commander's men with a job | `commander/units.ts` | | Spotter, mortar crew, sonar jammer, call-in jammer, anti-air team, hiders, men playing dead. They are troopers with a prop and a post |
| The Commander in person | `commander/person.ts` | 2,600 | A Juggernaut in a cap |

Ranks (conscript, regular, veteran, elite) change aim, nerve and surrender. Nobody has cybernetics. There is no elite unit
with its own name, look or voice.

### Enemy vehicles already built

| Machine | File | Health | State |
|---|---|---|---|
| Scout car, troop truck | `enemies/vehicles/ground.ts` | 520, 680 | Driven on authored routes; men get out |
| Main battle tank | same | 1,000 | 3.7 m wide, 8.2 m long. Tracks, engine, turret break separately. Weak points: roof hatch, turret ring, vents |
| Attack helicopter | `vehicles/chopper.ts` | 620 | Chin gun, rocket salvos. Tail or rotor off brings it down. Bullets do nothing |
| Fast-rope transport | `vehicles/transport.ts` (`FastRopeHeli`) | 620 | Flies in, hovers, drops 3 to 5 men down two ropes, leaves. Shot down, everyone aboard dies and pays |
| Enemy door gunner | `vehicles/doorGunner.ts` | 750 | A helicopter circling the player with a side gun |
| Paratroopers | `enemies/rooftop/paratroopers.ts` | | A jet crosses and drops a squad under canopies. Men can be shot in the air |
| Strike jets | `enemies/dogfight/aiJet.ts`, `badlands/airstrike.ts` | | Five jet kinds that strafe, rocket and bomb, can be shot down, and break into wreckage with a pilot who may bail out |
| Flak tower, rival Frame, the salt crawler | `vehicles/flakTower.ts`, `rivalFrame.ts`, `crawler.ts` | | Built for Foreclosure. Not used here |

**None of these appear in Endless Humans today.** The Rooftop mode already runs ropes, parachutes, the door gunner and the
attack helicopter on its own map (`enemies/rooftop/waves.ts`), and Badlands runs the jets. Limits: 8 ground vehicles alive,
14 wrecks, 2 transports at once (Rooftop's rule).

### The player's call-ins, and what can be turned round

Airstrike (X), Warthog (Z), AA Sentry (I), Orbital Lance (V), Distraint Frame (K), Black Sun (B), Nuke (N), and the three
aircraft: door gunner (J), attack helicopter (H), AC-130 (M). In Endless Humans they are earned by combo.

| Part | Reuse as an enemy version? |
|---|---|
| Helicopter bodies (`callins/airframe.ts`, `vehicles/utilityModel.ts`) | Already reused: the enemy transport, door gunner and attack helicopter are these bodies |
| The Warthog jet model | Already reused as the paratroopers' drop plane |
| The AC-130 model (`callins/ac130Model.ts`) | Can be the cargo plane for the tank, guns taken off. Not done yet |
| The Airstrike and Warthog strikes themselves | Not as they are: both are written as the player's (`team: 'player'` in `airstrike.ts` and `warthog.ts`). They need a side switch |
| The Commander's shelling (`commander/mortars.ts`) | Yes: `call(at, cause, shells, false)` is already a fire mission with no crew, with red smoke, a whistle and rings. A roof stops it |
| Shot-down crash (`callins/crash.ts`), wreckage (`dogfight/wreckage.ts`) | Yes |
| The AA Sentry | Today it shoots only drones and missiles. It would need to accept enemy aircraft |

### The two maps' limits

| | Kill House | The Office |
|---|---|---|
| Size | 71 m square | Site 144 x 102 m; the building is 56 x 36 m |
| Roofs | **None.** Every room is open to the sky. Only the catwalk decks (4.5 m up, 4 m wide) are overhead cover | Two floors with roofs. Open sky on the plaza, street, yard, alley, the building's roof and the car park roof (30 x 38 m, 8.8 m up) |
| Sky ceiling | About 33 m | 34 m |
| Tightest ways | Yard ring 8.5 m wide with wall S-bends; doors 4 m; gates 6 m | Doors 2.4 m; corridors 4 m; car park ramps 6 m |
| A tank | Barely fits the yard and cannot see over the 4.2 m room walls | Cannot enter the building at all. It fits the street, the plaza and the car park |

### Caps, the frame budget and co-op rules

- **Bodies:** 48 enemies alive (`MAX_ALIVE`; prisoners, the wounded and men on ropes or under canopies count), 14 thinking a
  frame, 14 live ragdolls, 40 corpses, 3 speech bubbles at once.
- **Budget** (`docs/DESIGN.md` section 4): 60 frames a second in a heavy fight, under 500 draw calls, under 1.5 million
  triangles, 12 ms of processor time a frame. Measured today with 15 men and nine of the Commander's answers: 58 to 60 fps,
  5.7 ms, 218 draw calls.
- **Co-op:** the host runs everything. Guests send hit claims. Enemies go out every 100 ms, vehicles and helicopters 5 times a
  second (the transport, door gunner, attack helicopter and jets are already drawn on guests). A run ends only by the host's
  `finish`. The break is a team vote. Slow motion needs a notice naming who caused it.
- **Not on guests today, as far as the code shows:** the parachute canopies and the drop plane (nothing in `src/net` mentions
  them). To be checked first by the co-op piece.

---

## 2. The design

### 2.1 The higher authority and the handover

**Theatre Command**, spoken for by **General Pryce**. The Commander was one angry man who learned your habits. Pryce is the
opposite: calm, senior, and in charge of everything the army owns. She does not study the player. She signs for things. Each
new threat is an **authorisation** she reads out in the break before it first appears, and each one names its weak point,
"because the form requires me to list weaknesses". That keeps the game's rule that every threat is announced and has an answer.

Her mood moves the other way from his: he went from smug to cracked; she goes from frugal to reckless. Rounds 11–13
`measured`, 14–19 `stern`, 20–29 `lavish`, 30 on `unbounded` ("I have stopped reading the totals").

The Council stays unbothered, as always. Two bureaucracies fight through the player: hers sends helicopters, the Council
sends invoices.

**How the handover plays** (about 20 seconds, skippable like the Commander's box):

1. The Commander dies. His last words and the Council's two closing lines play as now.
2. The box crackles and a new name plate comes up: `THEATRE COMMAND · Gen. Pryce`.
   - "This is Theatre Command. Your commander has stopped answering his radio. I have read his file. I have read yours. Yours has more pages."
   - "He asked me for helicopters eleven times. I said no eleven times. I am saying yes now. Stay where you are."
3. The Council: "An objection has been lodged, in force. Objections are heard in the order received. Overtime is available."
4. The continue choice (below).

### 2.2 The continue choice

A Council form over the game, in the look of the mission notices:

```
NOTICE OF EXTENSION                                   Form 7742-D/OT
Contract 7742-D is fulfilled. The human military has objected, in force.
Overtime is available at time and a half. It is not compulsory. It is expected.

   [ ACCEPT OVERTIME ]        [ CLOCK OUT ]
```

- **When:** once, right after the handover on round 10. Then again at the break after every mini-boss round (14, 17, 20…),
  as a small "Clock out" row on the supply pod's menu, not a full-screen form.
- **Accept:** a 60 s break with the supply pod, then round 11 with the banner `ROUND 11 · OVERTIME`.
- **Clock out:** today's ending, unchanged: `CONTRACT FULFILLED`, score saved. Council: "Timesheet accepted. Please leave the
  site as you found it. Absent."
- **Solo:** the game is paused under the form, like the shop. **Co-op:** the world cannot pause, so the form shows during the
  60 s break; the host chooses and every screen says so ("KESTREL accepted overtime"). No answer in 30 s clocks the team out,
  because that keeps the win.

### 2.3 Round by round

"Men" is how many walk in during the round. "At once" is the most fighting at one time. Mini-boss rounds bring 60 % of the
men, as escorts.

| Round | Men | At once | Biggest squad | Ways in | From the sky | Mini-boss | New troops (first batch in bold) |
|---|---|---|---|---|---|---|---|
| 10 | 26 | 18 | 6 | Gates | | The Commander | |
| 11 | 30 | 22 | 7 | Gates, **ropes** | | | **Morale Officer** |
| 12 | 34 | 22 | 7 | Gates, ropes, **parachutes** | **Shelling** | | Air Liaison, **Optic** |
| 13 | 38 | 22 | 7 | All three | Shelling, **door gunner** on station | | **Flame Trooper** |
| 14 | 25 | 26 | 8 | Ropes first | | **Attack helicopter** | |
| 15 | 46 | 26 | 8 | All three | + **strafing run** | | **Weapons Team** |
| 16 | 50 | 26 | 8 | All three | + **rocket run** | | **Linked Pair**; **Item 9** (one) |
| 17 | 32 | 26 | 8 | All three | | **Two strike jets** | |
| 18 | 58 | 26 | 8 | All three | + **stick of bombs** | | Batch 2 troops from here |
| 19 | 62 | 26 | 8 | All three | All four kinds | | Heavy Suit Section |
| 20 | 40 | 30 | 9 | All three | | **The tank, by parachute** | |
| 21 | 70 | 30 | 9 | All three | Strikes every 22 s | | |
| 22 | 74 | 30 | 9 | All three | Attack helicopter as plain support, every third round | | Belt Troopers |
| 23 | 47 | 30 | 9 | All three | | **Two attack helicopters** | |
| 24 | 82 | 30 | 9 | All three | Two strikes may overlap | | Item 9 (two) |
| 25 | 86 | 30 | 9 | Fewer gates, more sky | Strikes every 18 s | | |
| 26 | 54 | 34 | 10 | | | **Three strike jets** | |
| 27 | 94 | 34 | 10 | | | | A Heavy Suit every round |
| 28 | 98 | 34 | 10 | | | | |
| 29 | 61 | 34 | 10 | | | **Combined arms:** tank + helicopter + two jets | |
| 30 | 106 | 34 | 10 | | Strikes every 14 s | | |

**Round 31 and beyond.** Four more men a round until 120 (round 34), then the count holds. A mini-boss every third round,
cycling helicopter, jets, tank, combined arms, one more machine each cycle up to the caps (2 helicopters, 3 jets, 2 tanks).
By round 30 every squad is veteran or elite. Past about round 35 everything is at its cap and the run is a plateau that wears
the player down; new troop types from later batches are what keep it fresh.

**The rules behind the table**

- Men in a round: 26 + 4 for each round past 10, cap 120.
- Ways in, as a share of squads: rounds 11–12 gates 60 %, ropes 40 %; 13–14 gates 40, ropes 30, parachutes 30; 15–24 gates 30,
  ropes 35, parachutes 35; 25 on gates 20, ropes 40, parachutes 40. **Nobody ever appears out of thin air.**
- A helicopter can be shot down before the ropes drop, and a man can be shot under his canopy. Both are the player's reward
  for looking up.
- **Men stay men.** Health and damage stay at round 10's numbers for ever. (The game scales stats by wave through
  `waveScale`; the build must hold that at round 10 for humans.)
- **The Commander's things retire with him.** What his men learned stays (standing apart, shotgun pairs, heavy helmets, no
  surrender if he had turned it off, the anti-air team). What he personally ran goes after round 10: mortar crews, sonar
  jammers, decoys, mines, tripwires, claymores, snares, rigged pickups and bodies, shutters, false chatter, radio orders.
  The floor is clean when the sky gets busy.

### 2.4 Strikes on the player

Every strike has a mark on the ground showing its true footprint, a sound, and a warning chip on the HUD. **A roof stops all
of them.** On the Office that means indoors is safe from the sky, and indoors is where the entry teams come for you. On the
roofless Kill House the only overhead cover is the catwalk decks, so the answer there is to move.

| From round | Strike | Warning | What lands | How to survive |
|---|---|---|---|---|
| 12 | **Shelling** (off-map guns; the Commander's existing fire mission) | Red smoke 2.8 s before, whistle 2 s before | 4 shells, 55 damage each in 6 m | Leave the smoke |
| 15 | **Strafing run** (a jet's cannon) | A red line 60 m long on the ground, 3 s before; the jet is heard 2 s before | Shells walk the line; 35 each | Step 4 m off the line. Or shoot the jet on the way in: no jet, no run |
| 16 | **Rocket run** | A 12 m ring, 2.5 s before | 8 rockets in the ring | Leave the ring |
| 18 | **Stick of bombs** | A siren and a row of five rings over 50 m, 3.5 s before | 5 bombs, 120 at the centre, 9 m each | Leave the row, or get under a roof |

- **How often:** one every 40 s at round 12, down to every 14 s by round 30. Never two marks on one player within 3 s before
  round 24.
- **The Air Liaison** (a new trooper, built with this stage): strikes are accurate only while he lives and can see the player.
  He carries a tall aerial and a designator. With him dead, strikes fall on where the player was last seen, 12 m wide of it,
  and every third one is cancelled. One Liaison a round, two from round 20.
- The troopers are warned to clear the area too, on the radio. Hearing "Fast air inbound, get off the yard!" is a second
  warning for a player who listens.

### 2.5 The mini-bosses

A mini-boss round must be winnable with any weapon set, so every aircraft **goes home when its fuel runs out**. Shooting it
down pays; waiting it out pays nothing.

| Mini-boss | What it is | How it is beaten | Leaves after |
|---|---|---|---|
| Attack helicopter | The existing machine: chin gun, rocket salvos | Rockets, the autocannon into the cockpit, the Quiver, the player's own aircraft, a captured tripod gun on the tail | 150 s |
| Two strike jets | Existing jets on a small-map flight plan. They take turns making runs on the player | The Quiver's lock, flak rounds, the AA Sentry (taught to shoot aircraft), the tripod gun | 6 passes each |
| The tank | Section 2.6 | Rockets and shells on the weak points; one rocket through the roof hatch | It does not leave |
| Combined arms | All of the above together, staggered 20 s apart | | |

No boss bar is needed for the aircraft (their state is visible: smoke, a missing tail). The tank shows the existing armour marker.

### 2.6 The tank, by parachute

**Pryce:** "Authorising armour. The roads are closed, so it will arrive by air. I am told this is not how it is done. I have
signed it anyway."

1. A cargo plane is heard 4 s out and crosses high. A pallet leaves the ramp.
2. The tank comes down on its pallet under **three large canopies** for about 9 s. A mark on the ground shows where.
3. **The canopies can be shot.** One gone: it lands hard with its engine on fire. Two gone: a track comes off and it loses
   30 % of its health. All three: it falls, and arrives as a wreck (`DELIVERY REFUSED`, full score).
4. It lands with a blast that flattens whatever is under it, its own men included.
5. The canopies drop over the hull, the crew cut them away, and 2.5 s later it fights.

It does **not drive around** on either map at first: it fights from where it landed, as a turret with a hull. That needs no
roads and cannot get stuck.

- **Kill House:** it lands in the yard. Council: "Deliveries are asked to use the gate."
- **The Office gag:** it cannot fit through a 2.4 m door, so it is delivered to the only flat open space the map has for it:
  **the car park roof.** Feed: `MAIN BATTLE TANK DELIVERED · CAR PARK, LEVEL 2`.
  - Tank commander, on the radio: "Command, we are on a roof." Pryce: "Which roof." "Car park. Level two." Pryce: "Then you are parked. Engage."
  - Council: "A vehicle has been left on Level 2 without a ticket. The contractor is authorised to remove it."
  - From there its gun covers the plaza and fires across the 12 m gap into the upstairs windows, so a player inside sees a
    tank looking in at the first floor. The player can cross the rooftop gap and put a rocket through the hatch.
  - A second tank (round 29 on) lands on the plaza by the fountain.

### 2.7 How this is its own thing, not the Crucible

| The Crucible | Endless Humans Overtime |
|---|---|
| Bodies that feel nothing | People. Every new threat has a man on the end of it who can be frightened, captured or overheard |
| Gets harder by health, numbers and stranger monsters | Never by health. By numbers, training, **named specialists**, ways in and the sky |
| Things just appear at spawn points | Everything arrives in a way you can see and stop: shoot the helicopter, the canopy, the pallet |
| No story between waves | A chain of command you listen in on: Pryce signs for it, the squads complain about it, the elite turns up |
| Drones, bombers, ninjas | Flame sections, a morale officer with a megaphone, soldiers with rushed cybernetics, a cyborg on loan |
| Bosses with health bars | Mini-bosses you read by looking at them, and a micro-boss you take apart limb by limb |

Dread, surrender, prisoners and questioning all keep working. A questioned prisoner in Overtime also gives up one true thing
about what is coming: where the next helicopter will hover, or where the Air Liaison is.

### 2.8 Score, money and the shop

- **The shop rule does not change.** `lockWave` is left alone and every ware is still on sale by the break after wave 9.
  Nothing is ever locked behind an Overtime round. The supply pod keeps coming every break.
- **Score:** "time and a half". Everything scores x1.5 from round 11 and x2 ("double time") from round 21, shown on the HUD.
  A cleared round still pays 500 + 150 a round, +400 on a mini-boss round. Aircraft and the tank pay their existing scores.
- **Credits:** pay for a cleared round stops growing at round 10's 1,600. Kills pay 30 in Overtime.
- **Something to spend it on (owner question 5):** by round 10 the player owns what they want, so money has no use. The
  recommended sink is **call-ins sold at the pod**, as often as wanted: Airstrike 1,200, Warthog 1,800, AA Sentry 1,800,
  attack helicopter 3,000, AC-130 3,500, Frame 4,000. They go on sale at the break after wave 9, so the rule holds.
- The capture bounty stays about 300. New troops that pay more say so in the roster.
- The high score table stays per map. The end screen adds the round reached.

### 2.9 How a run ends

| Ending | When | Headline |
|---|---|---|
| Death before round 10 is won | As now | As now |
| Clock out | At the form after round 10, or at the pod after any mini-boss round | `CONTRACT FULFILLED` · `CLOCKED OUT, ROUND N` |
| Death in Overtime | Solo: death. Co-op: nobody left standing | `CONTRACT FULFILLED` · `OVERTIME ENDED, ROUND N`. The contract was already fulfilled, so it still counts as a win. Council: "Overtime ended. Timesheet rejected: unsigned." |

The score is saved in all three. Whether dying should cost anything is owner question 3.

### 2.10 The radio net: leaning into the eavesdropping

What the owner described, hearing a conversation, seeing the bubble, killing the speaker and hearing the others react, is
built on the squad chatter engine (`enemies/outpost/chatter/`). Overtime adds four things to it.

**a. Every new troop has three layers of talk.** This is a rule for the roster, and part of each troop's finish line:

1. **His own voice:** a way of speaking that is his alone, heard and shown in his bubble.
2. **What the squads say about him:** before he arrives (rumour in the round's briefing), while he is near ("Don't stand
   behind the flame section"), and when he dies (relief, grief, or "who signs for that?").
3. **Command talking to him, and him answering.** Elites are addressed by form or stock number.

**b. Theatre Command is on the troopers' net, not only in the box.** The squads can answer her, ask her for things and be
refused, and the player hears all of it:
- "Theatre, Bravo. Say again 'by air'?" / "By air, Bravo."
- "Bravo requests extraction." / "Denied. The form is not in."
- Round 11's briefing answers round 10's: "Command's dead." / "Then who sent us?" / "Theatre. Theatre sent everyone."

**c. Bubbles that say something about the speaker.** Small changes to the bubble look (`ui/hud/bubbles.ts`), each one a tell:
hand-signal bubbles in brackets for the Quiet Section, capital letters for the Voice, a bubble hanging over empty air for the
cloaked Ghost, a stock-label frame for Item 9.

**d. Being cut off is part of the writing.** A line already stops mid-word when the speaker is hit. New troops are written
for it: the Optic is cut while describing the player aiming at him; one of a Linked Pair finishes the dead one's sentence.

**Rows are append-only.** New rows go at the end of `chatter/lines.json`, after whatever the jobs running now add. Row
numbers are never changed, because the recorded clips are named by them. One agent owns that file for the whole project.
Lines ship as text and bubbles first; they are voiced later in the four trooper voices, with the owner's go-ahead.

**Staying out of other jobs' areas.** Four jobs are running now and this plan only points at them: fear of the player's fire
(`chatter-fire`), reactions to the sword, chatter about throwing grenades back, and the flashbang fix with an eye-protection
upgrade. Where a new troop touches one of those, the roster says "uses what that job ships" and builds nothing of its own.

**Voices.** Pryce is a new speaking character with no saved Breeze voice, and so is Item 9 (owner question 1). The tank
crews, helicopter crews and pilots already have saved voices and existing radio lines (`chatter/airRadio.ts`).

---

## 3. The new troops: 25 candidates

All are human. All designs are original: they are described by their parts, not after any other game's units. Cybernetic
hardware is the same family of bolt-on parts the player wears (`characters/implants.ts`), glowing cold white-blue, going dark
when broken. Most candidates are an existing soldier body with gear fitted to its bones (`commander/props.ts` does this
today), which is what keeps them small.

Size is relative only: **S** is the unit (one small job for one agent), **M** is about three S, **L** is about three M.

### A. Line specialists

**1. Flame Trooper** (M) — *first batch; the owner asked for him*
- **Does:** walks in behind a shield man and hoses rooms out to 10 m. Fire holds a doorway shut for a few seconds.
- **Beat him:** the two tanks on his back are the weak point. Hit from behind, they burst: he and anyone within 6 m burn.
  From the front, shoot the legs or keep range.
- **Looks:** a trooper in a quilted grey coat and a welder's hood with a narrow slot; two tall thin tanks standing above his
  shoulder line so he reads at 25 m; a hose to a long lance with a small blue pilot light, the only glow on him.
- **Says:** flat, bored, a tradesman. "Room's done." "Mind the hose."
- **Squads say:** "Do not stand behind him. I mean it." When he bursts: "I told him. I told all of them."
- **Reuses:** the `burner`'s flame attack and bursting tank, the soldier body, shield squads. **New:** a squad job for him
  (`flamer`), human nerve and voice, the look. Sets one fact, "our side has a flamer", for the `chatter-fire` job's lines to
  read. He builds no fear rules of his own.

**2. Air Liaison** (S) — *built with the strikes stage, not counted in the batch*
- **Does:** makes strikes accurate (section 2.4). Stays back, with a line of sight.
- **Beat him:** kill him. He shows up clearly: a 2 m aerial and a red designator beam.
- **Looks:** trooper with a back radio, a tall whip aerial with a small pennant, a boxy designator held to his eye.
- **Says:** calm numbers. "Mark is good. Thirty seconds." Cut off mid-count if killed.
- **Squads say:** "Observer's down! We're blind!" (which tells the player the strikes just got worse).
- **Reuses:** the Commander's spotter and his props. **New:** the link to strikes, lines.

**3. Weapons Team** (M) — *first batch*
- **Does:** two men carry a tripod heavy gun, set it up in 4 s where it has a long lane, and pin the player.
- **Beat them:** kill the crew, flank it (the shield only covers the front). **Then the gun is yours:** press E, and it is the
  player's best answer to helicopters.
- **Looks:** one man with the gun across his shoulders, one with the folded tripod and an ammunition box.
- **Say:** an old married couple. "Left leg. Your other left." "It was level when I put it down."
- **Squads say:** "Gun's up! Stay out of its lane!" and, once the player has it, "He's got our gun. Why has he got our gun?"
- **Reuses:** the mounted gun (`vehicles/emplacement.ts`), which a soldier can already man and which already works for the
  player. **New:** carrying and setting up, crew rules, lines.

**4. Grenadier** (S)
- **Does:** lobs 40 mm rounds in a high arc onto where the player was last seen. Very good on the roofless Kill House.
- **Beat him:** move when you hear the thump; a ring shows the landing. He is slow to reload.
- **Looks:** a short fat-barrelled launcher, a bandolier of round-nosed shells across the chest.
- **Says:** "Shot out." "Splash." "…Splash?" when it misses.
- **Squads say:** "Not danger close! That was danger close!"
- **Reuses:** the rocketeer and projectile arcs. **New:** the arc aim. Whether his rounds can be thrown back is the
  grenade-return job's call.

**5. Heavy Rifle Pair** (M)
- **Does:** a shooter with a very long rifle and a spotter. The round goes through one wall. A bright line shows where it
  will go for 1.5 s.
- **Beat them:** the spotter talks him onto you out loud, so a listening player knows he is being lined up. Kill the spotter
  and the rifle is slow and blind.
- **Looks:** a rifle as long as the man on a bipod; the spotter with a tripod scope and a notebook.
- **Say:** "Two fingers left. Wait. He's stopped. Send it."
- **Reuses:** the sniper. **New:** the pair, the wall-piercing round, the lines.

**6. Morale Officer** (S) — *first batch*
- **Does:** a man with a megaphone who reads regulations at his own side. While he lives, nobody within 14 m of him breaks
  or surrenders. When he dies, every man who was leaning on him loses his nerve at once.
- **Beat him:** kill him first and the squad around him folds. Or capture him, for a large bounty.
- **Looks:** a pressed uniform among dirty ones, a peaked cap, a clipboard, a square megaphone on a strap.
- **Says:** all the time. "Fear is not an approved category of leave." "Section four: you will hold. Section five: see section four."
- **Squads say:** "Shut him up or shoot him, I don't care which." When he dies: a pause, then "…is he? Oh thank God. RUN."
- **Reuses:** the morale rules, a trooper body, a prop. **New:** the aura, a megaphone sound filter, about 40 lines.

**7. Paymaster** (S)
- **Does:** does not fight. Carries the payroll satchel and runs between squads. A bonus target.
- **Beat him:** capturing him pays about 1,500. Killing him scatters the notes for a smaller sum. The squads guard him.
- **Looks:** a small man in a too-big helmet, a locked satchel chained to his wrist.
- **Says:** "I'm not a combatant. I have a letter."
- **Squads say:** "Don't let it get the Paymaster. We haven't been paid since round six."
- **Reuses:** fleeing, cowering, capture, the wallet. **New:** guarding him, lines.

**8. Legal Observer** (S)
- **Does:** a civilian with a clipboard who follows the squads and writes down what the player does. Each execution or
  dismemberment he sees costs the player credits ("A claim has been filed").
- **Beat him:** do it where he cannot see, kill him (one last, larger claim), or capture him and the claims are refunded.
- **Looks:** a grey suit, a hard hat, a high-visibility vest marked OBSERVER.
- **Says:** "That's one. That's also one. That one I'll have to look up."
- **Squads say:** "Stay near the lawyer. It hates the lawyer."
- **Reuses:** non-fighter behaviour, the wallet, what the chatter already notices of the player. **New:** the claims, lines.

**9. Field Surgeon** (S)
- **Does:** an elite medic. Gets a downed man up in 3 s, and injects men near him so they feel no fear for 10 s.
- **Beat him:** kill him first; shoot the men he is working on.
- **Looks:** a medic with a chest rig of injectors and blue gloves to the elbow.
- **Says:** "This will void your pension. Hold still."
- **Squads say:** "I don't want the needle. Last time I could taste colours."
- **Reuses:** the medic (`warden`), drag and revive, morale. **New:** the injection, lines.

**10. Draftees** (S)
- **Does:** when the army runs short, the clerks and cooks come with rifles. Poor shots, break fast, surrender in groups,
  never stop talking. They pad the big late rounds cheaply and feed Dread.
- **Beat them:** frighten them. Capture them in bulk.
- **Looks:** office shirts and lanyards under a flak vest; helmets worn wrong. On the Office they are the building's staff.
- **Say:** "I'm in accounts!" "Which end is the… oh."
- **Squads say:** "Who gave Dennis a rifle." A veteran: "Stand behind me. No. Further."
- **Reuses:** the conscript rank. **New:** a gear set, about 50 lines.

**11. Blast Tech** (M)
- **Does:** a bomb-disposal man in a thick suit. Blasts do nothing to him. Slow, close, a shotgun. The army's answer to a
  player who lives on rockets and call-ins.
- **Beat him:** bullets, the sword, the legs. His visor is glass.
- **Looks:** a huge padded collar up past the ears, a square glass faceplate, mitten gloves.
- **Says:** muffled. "Go on. Rocket me. I'm paid by the bang."
- **Squads say:** "Send the suit in first."
- **Reuses:** the `brute` body. **New:** blast immunity by body zone, the suit, lines.

**12. Field Engineer** (M)
- **Does:** builds cover in the open in 5 s, fixes a Weapons Team's gun, and plants a mast that delays the player's call-ins
  within 20 m.
- **Beat him:** kill him while he is building; knock the mast over.
- **Looks:** a tool belt, a folded steel screen on his back, a mallet.
- **Says:** "Nobody shoot for five seconds. Nobody ever listens."
- **Reuses:** Outpost Defense's engineers and field cover, the Commander's call-in jammer. **New:** bringing them here.

**13. Dog Team** (L)
- **Does:** a handler and a military dog that finds a hiding player fast and holds an arm. If the dog dies the handler
  either breaks or goes berserk.
- **Beat them:** the dog first, or the handler and the dog guards the body.
- **Looks:** a lean dog in a padded harness with a small camera; a handler with a long lead.
- **Says:** only to the dog. "Find him, Biscuit." Then: "Biscuit? BISCUIT."
- **Reuses:** the four-legged body the swarm's hound uses. **New:** a dog model, its behaviour, the pair. A taste call for
  the owner before any work.

**14. Drone Wrangler** (M)
- **Does:** an operator with three small gun drones. Kill him and they fall out of the air.
- **Beat him:** find the man with the tablet. The AA Sentry eats his drones.
- **Looks:** a tablet on a neck strap, goggles pushed up, three drone cradles on his pack.
- **Says:** to the drones, like bad pets. "Three, stop hitting the wall."
- **Reuses:** the `drone` enemy. **New:** the link, lines.

### B. Elite sections

**15. Quiet Section** (M)
- **Does:** a four-man entry team that never speaks. They always stack and breach, and all fire on the same moment.
- **Beat them:** they are quiet, not invisible: **their bubbles show hand signals** ("[two fingers, the door]",
  "[fist: hold]"), so a player who watches the bubbles sees the breach coming.
- **Looks:** matte dark kit with nothing loose, soft caps instead of helmets, taped boots.
- **Say:** nothing aloud. One whisper when the last one is alone: "…bugger."
- **Squads say:** "Quiet lot's here. Don't talk to them. They don't."
- **Reuses:** the squad brain's breach drill, elite rank. **New:** signal bubbles, their rules. No clips to record. They use
  whatever flashbang the flashbang job ships.

**16. Belt Troopers** (L)
- **Does:** soldiers with rocket belts who hop onto catwalks and roofs and come down behind the player.
- **Beat them:** shoot the belt and he spins off; they are helpless in the air.
- **Looks:** a twin-nozzle pack on a wide belt, blue exhaust, a crash helmet with a chin bar.
- **Say:** "Up! Going up! Too far up!"
- **Squads say:** "Show-offs."
- **Reuses:** little. **New:** flight between levels, landing, the look. The largest of the plain humans.

**17. Heavy Suit Section** (M)
- **Does:** the Commander wore "the only heavy suit left in the armoury". It was not the only one. A man in a powered suit
  with a rotary gun, walking with six escorts.
- **Beat him:** armour plates come off in stages as now; rockets; the legs.
- **Looks:** the Juggernaut body in army grey with a stores number stencilled on the chest.
- **Says:** "It was not the only suit. It was the only suit he had signed for."
- **Squads say:** "Stores issue number two. Don't ask what happened to number one. You shot number one."
- **Reuses:** the Juggernaut and the kit the Commander's staged fight already gives him. **New:** escorts, lines.

**18. Snare Team** (M)
- **Does:** fires a weighted line that pins the player's legs for 1.5 s.
- **Beat them:** a whirr before the shot; it can be dodged; a melee swing cuts it.
- **Looks:** a fat-barrelled launcher with a reel on top.
- **Risk:** stopping a fast player is the least fun thing in this list. Listed for completeness; build last or never.

### C. Cybernetic soldiers ("the Augmentation Programme")

The army's rushed answer to the player: volunteers, fitted in a hurry, with waivers. Each one has hardware that works, a
visible tell, and a way it goes wrong.

**19. Optic** (S) — *first batch; the best one for eavesdropping*
- **Does:** an artificial eye that sees through one wall and through smoke. While he lives the squads always know where the
  player is, and **he describes what the player is doing, live, on the radio.**
- **Beat him:** his eye shows as a white point through walls. Kill him and the squads go back to guessing.
- **Looks:** one side of the head shaved, a lens the size of a jar lid set in a steel ring over the eye, a cable to a pack.
- **Says:** "He's in Records. He's behind the copier. He's picked up the copier." Then: "He's looking at me. He's aiming at m—"
- **Squads say:** "Ask the eye." "The eye says left." "The eye's gone quiet."
- **Reuses:** Command's fix on the player, the jammer's through-wall glow, what the chatter already notices of the player's
  gear and tricks. **New:** the live commentary rules, the look, about 60 lines.

**20. Reflex** (M)
- **Does:** powered legs. He side-steps 6 m when aimed at for more than 0.4 s. After three dashes the legs overheat and he
  is slow for 4 s.
- **Beat him:** bait the three dashes, or use anything with an area.
- **Looks:** steel frames down both shins with pistons at the knee, lights that fill as he charges and smoke when spent.
- **Says:** "Legs are doing it again! I didn't ask them to!"
- **Squads say:** "Stay away from his knees."
- **Reuses:** the swarm stalker's dodge, the shin parts of the player's implants. **New:** the heat rule, a human brain for it.

**21. Hardline** (M)
- **Does:** steel arms. He walks at you with a forearm up as a shield; bullets spark off the arms and they cannot be cut
  off. A punch throws the player 6 m.
- **Beat him:** head, legs, or the power cell between his shoulder blades.
- **Looks:** arms thicker than his legs, plain grey with rivet lines, a cell with cooling fins on his back.
- **Says:** "They said I'd get used to the weight. They said a lot."
- **Squads say:** "Don't shake his hand."
- **Reuses:** shield logic, armour sparks, the forearm parts. **New:** arms that deflect and do not sever, the punch.

**22. Ghost** (M)
- **Does:** a cloaked scout with a knife and a pistol who comes from behind. A faint shimmer.
- **Beat him:** sonar and thermal see him. And he still talks on the radio, so **his text bubble hangs in the air over
  nobody.** The eavesdropping gives him away.
- **Looks:** when seen: a ribbed grey over-suit with a hood and a mesh face.
- **Says:** "…I'm right behind him. Don't look at me. Stop looking at me."
- **Squads say:** "Is the ghost with us? Ghost? …He never says."
- **Reuses:** sonar and thermal marking, bubbles. **New:** the shimmer on a body, his approach.

**23. The Voice** (M)
- **Does:** an amplified throat. One shout pushes the player back 5 m in a cone and deafens the sound for 2 s. The same
  shout gets broken men back on their feet.
- **Beat him:** he breathes in for a second first, and a grille on his neck lights. Stay out of the cone or kill him mid-breath.
- **Looks:** a steel collar with a speaker grille, a tube to a chest unit, ear defenders he never takes off.
- **Says:** everything in capitals, including the things he means to whisper. "I AM BEING QUIET."
- **Squads say:** "Inside voice, Dennis."
- **Reuses:** push forces, the rally. **New:** the shout, capital-letter bubbles.

**24. Linked Pair** (S to M) — *first batch*
- **Does:** two soldiers sharing one nerve link. Hurt one and the other staggers. Kill one and the other goes berserk, fast
  and fearless, for 10 s, then drops.
- **Beat them:** kill both within 3 s (`CLEAN DISCONNECT`, a bonus), or kill one and stay away for 10 s.
- **Looks:** matching troopers with a steel plate behind the ear and a thin light strip down the neck, pulsing in step.
- **Say:** each other's sentences. "He's in the / yard, by the / gate." When one dies the other finishes the line alone, slowly.
- **Squads say:** "Don't split the twins. You remember what happened when we split the twins."
- **Reuses:** stagger, the berserk and collapse states, the conversation engine (two speakers alternating). **New:** the link.

**25. Item 9, the cyborg micro-boss** (L) — *first batch; the owner asked for him*
- **What he is:** the army's one full conversion: a man with most of himself replaced. He used to work in payroll. Command
  calls him by his stock number and he is on loan: "Item 9 is on loan. Do not scratch Item 9."
- **No health bar. His body is the readout.** Each limb is its own system with a light line: white when working, flickering
  when damaged, dark when dead. The player takes him apart.

  | Part | What it does while it works | When it is destroyed |
  |---|---|---|
  | Left arm | Throws up a pulse shield for 1.5 s when a rocket or shell comes at his front (4 s to recharge) | Explosives reach him |
  | Right arm | A built-in cannon: 3-round bursts after a visible charge | He closes in to hit with what is left |
  | Legs | A 15 m leap to close the distance | He drags himself, still shooting |
  | Head | A lens that tracks the player through one wall | He hunts by sound only, and can be led |
  | Core (on his back) | Keeps him going | **He dies.** It is armoured until two limbs are gone |

- **Hard to handle:** he ignores the squad's plans and takes the shortest way to the player. He cannot be pinned, frightened
  or captured. Left alone for 12 s he re-seats a damaged limb (not a destroyed one), so the player has to keep at him.
- **Beat him:** break two limbs to open the core, then get behind him. Any weapon works on something.
- **Looks:** taller than a trooper and narrow. Bare steel limbs with cable bundles and stencilled stock numbers; a human
  jaw and one human eye under a steel brow; his old lanyard still round his neck.
- **Says:** quiet, polite, tired, straight to the player. "I used to be in payroll." "Please hold still. It's quicker."
  Dying: "Please return me to stores."
- **Squads say:** before: "They're sending Item 9." / "They said they wouldn't." Near: "Don't look at it. It remembers
  faces." After: "Who signs for that? I'm not signing for that."
- **Command says:** "Item 9, you are cleared." / "Yes, ma'am. Is my desk still there?" / "No."
- **No slow motion on his death** (he is not a boss, and co-op slow motion needs a notice).
- **Reuses:** limb-by-limb damage (the gore system's own strength), the leap, the through-wall fix, the implant part
  language. **New:** his body parts, the shield, the repair, his whole behaviour, a voice. The hero piece of the project.

### Recommended first batch, and the order after

**First batch (six):** chosen for variety, for how much each adds to the radio net, and for reuse.

| # | Troop | Size | Why first |
|---|---|---|---|
| 1 | Flame Trooper | M | The owner asked; the fire jobs already running make him matter |
| 6 | Morale Officer | S | Cheapest, talks the most, and makes morale a target you can shoot |
| 19 | Optic | S | The mode commentating on the player; the purest eavesdropping troop |
| 24 | Linked Pair | S–M | A new kind of conversation, and a kill-order puzzle |
| 3 | Weapons Team | M | Gives the player a captured gun in time for the helicopters |
| 25 | Item 9 | L | The owner asked; the hero |

The Air Liaison (2) arrives with the strikes stage.

| Later batch | Troops | Why this order |
|---|---|---|
| Batch 2 | Paymaster, Draftees, Quiet Section, Reflex, Heavy Suit Section, Blast Tech | Four cheap ones and two that change how the player fights |
| Batch 3 | Ghost, The Voice, Hardline, Heavy Rifle Pair, Grenadier, Field Surgeon, Legal Observer | The rest of the cybernetics, and specialists that lean on batch 1's systems |
| Batch 4 | Belt Troopers, Drone Wrangler, Field Engineer, Dog Team, Snare Team | The largest or least certain. Each needs the owner's go |

**How troops are rationed** so they stay special: at most one specialist in a squad; at most 2 elites alive at round 11,
4 by round 20, 6 by round 30; Item 9 alone until round 24.

---

## 4. Reuse and new work

| Thing | Reuse | Must be built |
|---|---|---|
| Rounds 1–10 | All of it, untouched | Nothing |
| Handover and the form | The Commander's box, the notice look, the end screens | Pryce as a speaker, her face on the box, the form, clock out |
| Overtime waves | Squad building, gates, Dread, the supply pod | The Overtime wave loop, bigger squads (the squad brain assumes 6 today), the cap by round, retiring the Commander's things |
| Ropes | `FastRopeHeli`, its sounds and crew lines, its co-op copy | Hover points for both maps |
| Parachutes | `ParatrooperSystem`, canopies, the drop plane | Drop points for both maps; canopies on a co-op guest |
| Shelling | The Commander's fire mission | Calling it without him |
| Strafing, rockets, bombs | The player's Warthog and Airstrike shells, marks and sounds; the jets | An enemy side for them, the ground marks, fairness rules, the Air Liaison's link |
| Attack helicopter, door gunner | Both machines, their co-op copies, their crews' voices | Flight marks on both maps; going home on fuel |
| Strike jets | Jets, wreckage, pilots, their co-op stream | A flight plan for a 71 m map under a 33 m ceiling; AA Sentry shooting aircraft |
| The tank drop | The tank, its wreck, its crews' voices; the AC-130 model as the cargo plane; the canopy | The pallet, big canopies, the fall, shooting the canopies, the landing, the Office and Kill House pads |
| New troops | Soldier bodies, gear on bones, the implant part family, squad brain, morale, capture, chatter engine, bubbles | Each troop's rules, look and lines; **Item 9's body is the one truly new model**; the dog if chosen |
| Radio net | Chatter engine, conversations, cut-off lines, bubbles, air radio | Command as a speaker on the net, bubble styles, several hundred rows |
| Models | Everything flying and driving exists | Cargo plane re-dress, pallet and canopies, Pryce's face, gear sets for each troop, Item 9 |

**Things to check before building on them** (seen in the code but not proven here):
1. Whether the invisible walls that keep the player inside the Kill House and the Office also stop bullets and missiles
   aimed at aircraft above them.
2. What `waveScale` does to a human's health and damage past round 10.
3. Whether a co-op guest sees the canopies and the drop plane at all.
4. The code allows 3 helicopters (`MAX_CHOPPERS`) where the notes say one.
5. A soldier's gear goes to guests as bits, and 9 of the 12 are used. New gear needs more room.
6. Whether a squad of 7 to 10 men plans and moves properly; the brain was written for 6.

---

## 5. The build plan

Branch `endless-overtime` from `origin/dev`, each piece in its own worktree on disk (`/home/jared/jared/op2-wt/`; `/dev/shm`
is full). Nothing is pushed until the owner says. Effort is relative only: S, M, L as in section 3.

### The team

| Role | Who |
|---|---|
| Plan, the contracts file, advice at turning points, review of the riskiest diffs (the wave loop, co-op endings, Item 9) | Fable (judgement only; no permission needed) |
| Watchdog for the whole job, read-only | ChatGPT Sol (`gpt-6.2-sol`), plus a script for simple stalls |
| Code checker for every piece: tests run, diff against the finish line, co-op rows | Sol |
| Look checker for every visual piece | A Claude model that did not build it: Opus, and Fable for Item 9 and the tank drop |
| Last look | The main agent, then the owner plays it |

Every brief carries the progress file, the finish line, the 3-pass cap, our picture tools only, and the stuck rule.

### Stage 0: the contracts file (S, Code team)

One small piece first, so everything after can run side by side. Opus `high` writes `enemies/outpost/overtime/plan.ts` from
this document: the round table as data, the troop sheet type, the map marks type, the event names. Sol checks that
`overtimeRound(n)` gives this document's table exactly for rounds 11 to 40.

### Stage 1: the first playable stage

**Continue choice, bigger waves and squads, ropes and parachutes.** After this the owner can accept Overtime and play
rounds 11 on with more men arriving three ways and Command talking.

| Piece | Team | Builder | Size | Owns |
|---|---|---|---|---|
| **1A Handover and form** | Code | Opus `high` | M | `ui/commander/`, the form screen, `Hud.fulfilled`, `commander/person.ts`, `commander/index.ts` (the end), end screens, score rate, pay cap |
| **1B Overtime wave loop and troop slots** | Code | Opus `high` | L | `enemies/outpost/overtime/`, `outpost/waves.ts`, `doctrine.ts`, squad size in `squad.ts`, `enemies/index.ts`, the lab's "jump to round" |
| **1C Map marks** | Code | Opus `medium` | S | Hover, drop, pad and approach marks in the Kill House and Office plans, with tests |
| **1D Command's script and Overtime trooper rows** | Code (writing) | Opus `high` | M | Pryce's lines in `commander/lines.ts`; new rows at the end of `chatter/lines.json` |
| **1E Form and face** | Visual | Opus `medium` | S | The form's look, Pryce's portrait in `ui/commander/portrait.ts` |
| **1N Co-op** | Code | ChatGPT (netcode) | M | `net/team.ts`, `net/teamBreak.ts`, a new `net/world/overtime.ts`; canopies on guests |

Finish lines:

- **1A.** The form is up within 1.0 s of the last page closing. Solo: the world is paused under it. Accept leads to a 60 s
  break with the pod and then a round 11 banner. Clock out gives today's end screen with the same score as the old build.
  Death in round 12 shows `OVERTIME ENDED, ROUND 12` and saves the score. Score is x1.5 in rounds 11–20 and x2 from 21;
  round pay is 1,600 flat. The existing `lockWave` tests pass unedited. 6 new tests. `tools/solo-parity.mjs` reports no
  change for anything before the form. Whole suite passes.
- **1B.** Forced rounds 11, 14, 20, 26 and 30 in the headless sim: men fighting never exceed the table's "at once"; men
  entering equal the table's "men" exactly; never more than 48 alive; **0 men appear without a gate, rope or canopy**; the
  round clears within 10 s of the last man falling; no gap over 20 s with men waiting and room for them. Ways in are within
  10 points of the table's shares over 20 seeded rounds. 9 of 10 squads of 8 to 10 men start a drill within 3 s of contact.
  Health and damage of a trooper at round 30 equal round 10's. After the handover none of the Commander's retired things is
  on the map. Forced round 26 (34 men, 2 transports) at 1440x900, dpr 2: median frame 16.7 ms or better with the processor
  throttled 2x; under 500 draw calls; under 1.5 million triangles. Ten Overtime rounds of soak: memory grows under 5 % after
  the third. `/?contract=outpost&dev=1&cmdwave=20&ot=1` starts in round 20.
- **1C.** Each map has at least 6 hover points, 6 drop points, 2 tank pads (a clear box 6 x 11 x 4 m) and 4 approach
  headings. Every one has open sky to the ceiling, a walkable floor within 3 m, a walking route to the rest of the map (no
  stranded men), and is 15 m or more from the player's start. The Office has marks on the ground, the building's roof and
  the car park roof. A top-down picture of each map with the marks drawn goes to the main agent.
- **1D.** The owner reads and approves the handover and the first six authorisations before anything is voiced. Every new
  row is after the last existing row; no existing row's number or text changes (a test compares against `origin/dev`). Each
  line is under 110 characters. Lines ship as text.
- **1E.** Views: the form at 1440x900 dpr 2 and at 1280x720; the box with Pryce's face in each of her four moods; the box
  next to the Commander's for comparison. Text is readable at 720p; the form uses the notice's own type and colours.
- **1N.** The whole co-op suite passes (`coop-all.mjs`). Three new proofs: the host accepts and the guest's round counter
  matches on the same wave start; a guest sees the transport and the same number of canopies as the host at three sample
  times, men within 1.5 m; a late joiner in round 12 sees round 12 and Pryce's name. No answer in 30 s clocks the team out.
  Overtime adds under 1.5 kB a second per guest in a round 15 fight.

### Stage 2: the first six troops (the heart)

Each troop is its own agent from first shape to polish. They share no files except the two owned by the "net writer".

| Piece | Team | Builder | Size |
|---|---|---|---|
| **2A Flame Trooper** | Visual | Neon `high` | M |
| **2B Morale Officer** | Visual | Opus `medium` | S |
| **2C Optic** | Visual | Opus `high` | S |
| **2D Linked Pair** | Visual | Opus `medium` | S–M |
| **2E Weapons Team** | Code, with a look check | Opus `high` | M |
| **2F Item 9** | Visual, hero | Neon `high` (Fable if the owner says yes: question 6) | L |
| **2W Net writer** | Code (writing) | Opus `high` | M |
| **2N Co-op for troops** | Code | ChatGPT | M |

**Finish line every troop shares:**
1. One sheet in the troop table: the round it starts, how many alive, its job in a squad. It appears only from round 11.
2. A lab button that spawns it on the Test Range, and a Vitest test beside its code.
3. Its rule works as written in section 3, proved by a number (below).
4. Its three layers of talk exist: at least 12 lines of his own, 8 squad lines about him, 4 exchanges with Command, and one
   line written to be cut off. A bot run shows at least one of each within two rounds.
5. It is told apart from a plain trooper at 25 m in the Kill House's light by its outline alone.
6. Co-op: a guest sees its gear, its effect and its bubbles. A row in the co-op proof list.
7. Under 2 ms a frame extra with the most allowed alive.
8. A note in `docs/notes/overtime.md`.

**Fixed camera views for every troop's contact sheet:** front, three-quarter left, side, back, three-quarter from above;
a close-up of the gear at dpr 2; beside a plain trooper for scale; in the Kill House yard at 9 m and at 25 m; and a motion
sheet (`tools/sheet.mjs`) of its one special action, with a video for the owner.

**Each troop's own numbers:**

| Troop | Numbers |
|---|---|
| Flame Trooper | Same height as a trooper within 2 %. Tanks stand at least 15 cm above the shoulder line. Flame reaches 10 m (the `burner`'s numbers, unchanged). A hit on the tanks from behind bursts them: 6 m. From round 13; 1 a squad; 2 alive, 3 from round 20. The pilot light is the only warm colour and under 2 % of his outline. The fact "our side has a flamer" is true while one lives. No change to any fear-of-fire code |
| Morale Officer | Nobody within 14 m breaks or surrenders while he lives (0 in 50 trials). On his death every man who was inside drops to shaken or worse within 1 s. Capture pays 900. He speaks at least once every 8 s |
| Optic | While he lives the squads' fix on the player is never older than 1 s and never more than 2 m out. His eye shows through walls to 40 m. He names the player's room, weapon or action correctly in 9 of 10 commentary lines. Killed, the fix returns to normal within 1 s |
| Linked Pair | A hit on one staggers the other within 0.2 s. One dead: the other is fearless and 40 % faster for 10 s, then falls. Both dead within 3 s pays the bonus. Their split sentences alternate speakers at least 3 times in a line |
| Weapons Team | Set up in 4.0 s. They pick a spot with a clear lane of 25 m or more. With the crew dead the player mans it with E. From the gun, the attack helicopter's tail comes off in 6 to 10 s of steady fire. One gun placed a round, 3 on the map |
| Item 9 | Five parts with the states in section 3, each shown by its light with no HUD bar. Core takes no damage until two limbs are destroyed (0 in 100 hits). The shield stops a rocket from the front and is down for 4 s after. The leap covers 15 m. A damaged limb left 12 s returns to working; a destroyed one never does. A bot with the round 16 shop kit kills him in 40 to 90 s; a bot that only shoots his chest does not kill him in 180 s. No slow motion on death. One alive until round 24, then two |

- **2W, the net writer,** is the only agent that edits `chatter/lines.json` and Command's lines during stage 2. Troop
  agents hand it their lines as a list; it appends them in one pass, after the rows of the jobs running now, and runs the
  append-only test. It also builds the bubble styles and Command's place on the net.
- **2N:** every troop has a proof with a host and a guest picture pair; the whole co-op suite passes.

### Stage 3: strikes on the player, with the Air Liaison

| Piece | Team | Builder | Size |
|---|---|---|---|
| **3A Strikes and the Air Liaison** | Visual | Opus `high` | L |
| **3N Co-op** | Code | ChatGPT | S |

- **Finish line:** the four strikes with the numbers in section 2.4. The warning is never shorter than the table's (100 of
  100 measured). **Nobody under a roof is ever hurt** (0 in 200). A bot standing still in the middle takes 80 damage or
  dies; a bot that runs out when the mark appears takes 20 or less in 95 of 100. With the Liaison dead the spread is 12 m or
  more and every third strike is cancelled. Never two marks on one player within 3 s before round 24. A stick of bombs
  costs under 2 ms on its worst frame and stays inside the particle cap. Co-op: a guest sees the same mark in the same place
  within 0.2 s, and is hurt by the host's count only.
- **Views:** for each strike, on the Kill House yard and the Office plaza: from the player's eye in the middle of the mark
  looking at where it comes from; from the eye 15 m to the side; from 40 m straight above; and on the Office from inside
  the lobby looking out. Each as a motion sheet, plus one video with sound (`tools/clip.mjs`) per strike.

### Stage 4: the helicopter and jet mini-bosses

| Piece | Team | Builder | Size |
|---|---|---|---|
| **4A Mini-boss rounds, helicopter, jets** | Code, with a look check | Opus `high` | L |
| **4N Co-op** | Code | ChatGPT | S |

- **Finish line:** the helicopter appears within 10 s of round 14 starting and goes home at 150 s; the round clears without
  it. Jets: two, up to 6 passes each, 12 to 18 s apart, in the player's view for 2.5 s or more a pass from the middle of
  either map, 10 degrees or more above the horizon. The Quiver locks on 9 of 10 passes in a bot test. A bot with only the
  starting guns still clears rounds 14 and 17. The AA Sentry fires on both. A wreck never lands within 8 m of a player.
  After 14 wrecks every gate still has a walking route to the middle of the map.
- **Views:** a pass from the player's eye in the Kill House court and the Office plaza; the helicopter at 40 m and 15 m;
  a shoot-down, as motion sheets and video.

### Stage 5: the tank, by parachute

| Piece | Team | Builder | Size |
|---|---|---|---|
| **5A The tank drop** | Visual, hero | Neon `high` | L |
| **5N Co-op** | Code | ChatGPT | S |

- **Finish line:** plane heard 4 s before; 9 s under three canopies, each 9 m across on 12 m lines, over a pallet 4.2 x 8.8 m;
  the ground mark from the moment the pallet leaves. One, two, three canopies shot give the three outcomes in section 2.6.
  Landing: 220 damage in 7 m to everything. It fights 2.5 s after landing and does not drive. On the Office it lands on the
  car park roof pad facing the building, and its gun can reach the upstairs east windows and any plaza point 14 m or more
  from the car park. The feed and the three radio lines play. Co-op: the pallet on a guest is within 1 m of the host's.
- **Views:** from the plaza 40 m from the pad; from the open office window across the gap; side-on at pad level for the
  landing; straight above; a three-quarter close-up at 6 m of the tank under its fallen canopies at dpr 2; from the Kill
  House yard. A motion sheet from the plane's entry to the canopies being cut, and a video.

### Stage 6 and after: troop batches 2, 3, 4

Same shape as stage 2: one agent a troop, the net writer, a co-op piece. Batch 4 only with the owner's go for each troop.

### What hands off to what

| From | To | The contract |
|---|---|---|
| Stage 0 | Everyone | `plan.ts`: the round table, the troop sheet, the marks type, the events. Nobody else edits it without the main agent |
| 1A | 1B | `waves.enterOvertime()` is called once when the form is accepted. 1B provides it; 1A calls it |
| 1B | 1A | `overtime:round` is raised each round with the round number and whether it is a mini-boss round |
| 1C | 1B, 3A, 4A, 5A | Marks are read from the map's plan. A builder never hard-codes a position |
| 1B | Stage 2 troops | A troop is one sheet in the table plus its own file. The wave loop asks the table who may come |
| Troops | 2W | Lines are handed over as a list by concept name. Only 2W touches the rows file |
| 3A | 1B | The wave loop tells the strikes the round; the strikes ask the squads who the Liaison is |
| Solo pieces | Co-op pieces | A co-op piece starts only when its solo piece is merged to the branch |

**What the co-op host decides and sends**

| The host decides | The host sends |
|---|---|
| Accept or clock out | The choice and who made it; the run's end as today |
| The round, its men, which squad comes which way, which marks | The round number and "Overtime" with the wave start; a late joiner gets the round, Command's name and what was retired |
| Helicopters, door gunner, jets, the tank | Already sent 5 or 10 times a second. New: the canopies and drop plane (path, a seed, each canopy's state), and the pallet's fall |
| Each strike: kind, place, time, seed | One order per strike; the guest draws the same mark and shells from the seed and takes damage only from the host |
| Each troop's state | Gear bits and posture on the existing snapshot; the Optic's glow, the pair's link, Item 9's limb lights as small state fields |
| Every line said | As today, by row number |

A strike is aimed at one player at a time, as the Commander's shelling is, and two may run on two different players from
round 24.

### The "do not" list

- Do not change anything in rounds 1 to 10. `FINAL_WAVE` stays 10 and now means "the Commander's round".
- Do not touch `lockWave` or lock any ware behind an Overtime round.
- Do not make men tougher by round. No spread on bullets; do not touch shotgun spread; there is no sprint.
- Do not spawn anyone out of thin air. Men who arrive never vanish.
- Do not raise the 48-alive cap or let any pool grow without a hard cap.
- Do not let any strike land without its full warning, or hurt anyone under a roof.
- Do not make a round that needs one particular weapon to finish.
- Do not start slow motion in co-op without the notice. Item 9 has none.
- Do not copy another game's unit, and put no real-world names or brands in anything the player reads.
- Do not rewrite the Rooftop, Badlands or Dogfight modes. Use their parts as they are; their tests stay green.
- Do not insert, reorder or renumber chatter rows. Append only, after the jobs running now.
- Do not build fear of fire, sword reactions, grenade-return talk, or anything about flashbangs or eye protection. Those are
  other jobs; use what they ship.
- Do not generate voices without the owner's go. Never touch the ElevenLabs key.
- Do not steer a Neon agent mid-task. Stop and restart it with a better brief.
- Do not push. Do not use port 5173. Stage by name through a private index.

---

## 6. CLAUDE.md changes (not made here)

To be applied **when stage 1 is merged**, not before, so the file never says something is in the game that is not.

**In "What it is",** replace `Endless Humans (id \`outpost\`, ends at round 10)` with:

> Endless Humans (id `outpost`: the Commander dies on round 10, then optional endless Overtime)

**In "Game facts — never get these wrong",** replace the bullet that begins "Endless Humans is not endless" with:

> - **Endless Humans has two parts.** Rounds 1 to 10 are the Commander's: he comes down himself on round 10
>   (`FINAL_WAVE = 10`, `src/enemies/commander/adaptations.ts`) and killing him fulfils the contract. The player is then
>   offered **Overtime** (accept, or clock out with the win). From round 11 Theatre Command (General Pryce) runs the humans
>   and the mode is truly endless (`src/enemies/outpost/overtime/`, `docs/notes/overtime.md`); a run then ends by death or
>   by clocking out at the break after a mini-boss round. **Every unlock must still land by the break after wave 9:**
>   `lockWave()` in `src/contracts/shop/data.ts` maps a ware's wave to `min(FINAL_WAVE - 1, ceil(wave / 2))` for contract
>   `outpost`, and nothing may be locked behind an Overtime round. **Overtime never makes men tougher:** it gets harder by
>   numbers, training, new troop types, ways in and the sky, and nobody arrives out of thin air (gate, rope or parachute).
>   Crucible ("Crucible mode" in UI) is truly endless with slower unlocks.

**In the codebase map,** add to the `src/enemies/` row: `outpost/overtime/` (rounds 11 on: the wave loop, the troop table,
strikes, the tank drop), with the note `docs/notes/overtime.md`.

**In "Conventions",** add one line under the mod/weapon list:

> **Adding a human troop type:** a sheet in the troop table (`src/enemies/outpost/overtime/`), a lab spawn button, a Vitest
> test, its look on the body, its three layers of talk (his own lines, the squads' lines about him, Command's exchanges with
> him; rows appended to `chatter/lines.json`), a co-op proof row, and its section in `docs/notes/overtime.md`.

---

## 7. Questions for the owner

Building can start on the defaults.

1. **Voices.** "Do you have a voice sample for General Pryce yet?" and "Do you have a voice sample for Item 9 yet?"
   *Default:* no for both. Their lines ship as text in the box and in bubbles, and are voiced later.
2. **The first six troops:** Flame Trooper, Morale Officer, Optic, Linked Pair, Weapons Team, Item 9. Swap any?
   *Default:* build these six.
3. **Clocking out.** May the player leave with the win at the break after each mini-boss round, or is death the only way
   out of Overtime? *Default:* clocking out is offered; dying in Overtime still keeps the win and the score.
4. **The Commander's traps after he dies.** Keep them all, or retire his devices and keep only what his men learned?
   *Default:* retire the devices (mines, wires, mortar crews, jammers, shutters), so the floor is clean when the sky gets busy.
5. **Money in Overtime.** Sell call-ins at the supply pod as the thing to spend on (on sale from the break after wave 9)?
   *Default:* yes, at the prices in section 2.8, and round pay stops growing at round 10's.
6. **Item 9's builder.** Fable would be best for Item 9, because he is the one new body in the project and is judged up
   close; OK to use Fable for that one piece? *Default:* no; Neon at `high` builds him and Fable only judges the look.

Decided without asking, easy to change: the name "Overtime"; General Pryce and "authorisations"; a mini-boss every third
round from 14; the Office tank lands on the car park roof and does not drive; in co-op the host answers the form.
