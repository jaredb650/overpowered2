# Endless Humans: Overtime (the makeover)

A plan, not built. First written 2026-12-04 (commit 368d1e19), **revised the same day after the owner read it**. Nothing here
changes rounds 1 to 10.

## The short version

1. Killing the Commander on round 10 still fulfils the contract. Then **General Whitcombe** of Theatre Command comes on the
   radio, and the Council offers **Overtime**: accept, or clock out with the win. Once accepted, **death is the only way out.**
2. Whitcombe is the Commander's opposite: intelligent, professional, cunning. He uses no traps and no tricks. When he
   arrives the feeling is that you are in the big leagues now.
3. **The squads get smarter after round 10. This is central.** A platoon leader runs the squads as one plan: they pin you
   before they move, cut off your ways out, herd you towards ground they chose, set real ambushes, clear rooms properly,
   and read your habits (your routes, your camping spots, your range, shooting through walls, a sword rush, the
   flamethrower). All of it is said on the radio first, where you can overhear it, and the radio never lies.
4. **New troops and elites** arrive from round 11: 25 candidates, a first batch of six. **Item 9**, the cyborg, is no longer
   an event: from round 15 each wave has a chance of one.
5. **Two bosses, both people.** A pilot in a **captured Distraint Frame** (juggernaut tier, round 18) and **the Provost
   Marshal**, an original boss on foot who tries to arrest you with the game's own cuffs and snatch drone (titan tier, round 24).
6. Waves and squads get bigger and arrive by gate, rope and parachute. The sky comes after: shelling and air strikes with
   fair warning, a helicopter, jets, and a tank delivered by parachute.
7. Men never get tougher or better shots. Overtime gets harder by numbers, training, tactics, new troops and the sky.
8. Call-ins are not sold. Bigger waves mean more kills, and kills earn them.
9. **First playable stage:** the continue choice, bigger waves and squads, rope and parachute arrivals. Then the smarter
   squads and the first six troops, side by side. Then the bosses. Then the sky.

The owner can jump to any Overtime round with a dev link once stage 1 is in.

---

## Changes since 368d1e19

Stage 0 (the contracts file, `src/enemies/outpost/overtime/plan.ts`, commit 3b558c10 on `endless-overtime`) was built from
368d1e19. This section is the list of what it must change, and the answer to the 18 judgement calls in its header.

### The owner's decisions, and where they land in this plan

| # | Decision | Section |
|---|---|---|
| 1 | The general is a man, **General Whitcombe**: cunning, professional, no jokes or sarcasm. All sample lines rewritten | 2.1, 2.12 |
| 2 | Death is the only way out of Overtime. The round-10 form stays (accept, or clock out with the win) | 2.2, 2.11 |
| 3 | The Commander's traps and gimmicks all retire with him. Whitcombe deploys none | 2.3 |
| 4 | **Smarter squads after round 10**: a new central section and a new build stage | 2.4, stage 2 |
| 5 | Call-ins are not sold. Pay stays as proposed | 2.10 |
| 6 | Item 9 is a chance per wave, not a round event; toughness cut to match; his build size drops from large to medium | 3, no. 25 |
| 7 | Two bosses that are people: a mech-suit pilot and an original human boss | 2.8, stage 4 |
| 8 | Whitcombe and Item 9 get voices designed in Breeze from text descriptions (a separate job, running now). Their lines are voiced once the script is approved | 2.12 |

### The 18 judgement calls in Stage 0's header

| Call | Verdict |
|---|---|
| 1. Round 12 has parachutes at the 40/30/30 shares | **Confirmed.** The rule text below now says so |
| 2. Round 14 opens on ropes, then all three ways | Confirmed |
| 3. Blank "ways in" cells carry on from the row above | Confirmed |
| 4. A mini-boss round has nothing else from the sky | Confirmed, and **the same now holds for boss rounds** |
| 5. Door gunner on every ordinary round from 13; support helicopter on 22, 25, 28, 31… | Confirmed. Neither flies on a boss round |
| 6. Strike spacing is a straight line between the anchors, 14 s from round 30 | Confirmed |
| 7. "At once" holds at 34 and biggest squad at 10 past round 30 | Confirmed |
| 8. Mini-boss machines past round 29 cycle and grow to the caps | Confirmed |
| 9. The second tank first comes on round 38 | Confirmed. Section 2.7 now agrees with the table |
| 10. Mini-boss rounds bring 60 % of the men, rounded | Confirmed. **Boss rounds too** |
| 11. "Elites" are troop types; the cap counts units; 2, 4, 6 by round | Confirmed. Item 9 keeps his own cap of one |
| 12. One specialist in a squad; a two-man team counts as one | Confirmed |
| 13. Alive caps for the Morale Officer, Optic, Linked Pair and Weapons Team | Confirmed |
| 14. The regular share falls in a straight line to 0 at round 30 | Confirmed |
| 15. Batch 2 troops from round 18; Belt Troopers at 22 with the owner's go | Confirmed |
| 16. The rocket ring is 12 m across; each bomb is 9 m in radius | Confirmed |
| 17. Which of the Commander's answers stay | **Corrected.** See the list below |
| 18. Kills pay 30; the headshot bonus is left alone | Confirmed |

### What stays of the Commander's after round 10 (the plain list)

The test is the owner's: real soldiering stays, tricks go.

| Stays (9) | Why |
|---|---|
| `snipers` | A marksman in overwatch is real tactics |
| `hiders` | Men lying in ambush are real tactics. They become the ambush element of the smarter squads |
| `crossfire` | Holding angles on a door is real tactics |
| `smoke` | Smoke to cross open ground is real tactics |
| `spread` | Standing apart against explosives is real tactics |
| `shotguns` | A close-quarters pair is real kit. The raw `burner` it added is replaced by the Flame Trooper |
| `manpads` | An anti-air team is real kit |
| `helmets` | Kit |
| `noSurrender` | Only if he had already turned it on. The player earned it |

**Everything else retires (21):** `mortars`, `jammers`, `decoys`, `mines`, `tripwires`, `riggedPickups`, `baitPickups`,
`claymores`, `snares`, `radioJammer`, `riggedCasualties`, `radioSilence`, `falseChatter`, `falseSurrender`, and all seven
tricks: `playDead`, `riggedCorpses`, `sacrifice`, `dangerClose`, `deadMan`, `riggedRooms`, `barricades`. His radio orders and
his own fire missions end with him too.

Two changes from what Stage 0 kept:
- **`playDead` retires.** It is a cheap trick.
- **`falseSurrender` retires, but only the Commander's ordered version.** A cornered man faking a surrender with a grenade
  is a base soldier behaviour (`enemies/outpost/flight.ts`, and a game fact in CLAUDE.md). That is untouched and still
  happens in Overtime. What goes is the Commander's policy of ordering it. When it retires, surrender is switched back on
  unless `noSurrender` is being kept.

### Exactly what Stage 0's file must change

1. **Names.** Every "Pryce" becomes Whitcombe. `PryceMood` becomes `WhitcombeMood` with the values `assessing` (rounds 11–13),
   `engaged` (14–19), `committed` (20–29), `total` (30 on).
2. **`Authorisation` becomes `Commitment`.** He no longer reads out forms with weaknesses. The type keeps its job (the thing
   announced in the break before it first appears) and gains `capturedFrame` and `provost`.
3. **No clocking out in Overtime.** `OvertimeEnd` is only `'died'`. The round-10 form's two answers are `'accept'` and
   `'clockOut'`. Remove anything for a clock-out row at the pod.
4. **`AFTER_ROUND_10`:** `playDead` and `falseSurrender` become `'retire'`, with the note above about `flight.ts`.
5. **Item 9.** `ITEM9_FROM = 15`, `ITEM9_CHANCE = 0.3`. Add `ITEM9_PITY = 0.1` (added for each ordinary round without him,
   back to 0.3 when he appears) and `ITEM9_CHANCE_MAX = 0.6`. Never on a mini-boss or boss round, never two. His sheet takes
   the new numbers in section 3.
6. **Bosses.** `BossKind = 'capturedFrame' | 'provost'`; `BossSlot = { tier, kind, ordinal }`; `FIRST_BOSS_ROUND = 18`,
   `BOSS_EVERY = 6`; `isBossRound(n)`; `bossAt(n)` alternates: 18 captured Frame (juggernaut tier), 24 Provost (titan tier),
   30 Frame, 36 Provost… A boss round brings 60 % of the men, has an empty sky and no Item 9. A `BOSSES` table holds the
   numbers in section 2.8.
7. **The table's rows 18, 24, 30, 36… change** (men 35, 49, 64, 72…; sky empty). **Bombs first fall on round 19**, since 18
   is now a boss round.
8. **A tactics block** for the smarter squads: the scheme ids, the squad tasks, the habit reads and the numbers in
   section 2.4, plus the events `overtime:order` (a platoon order was said) and `overtime:scheme`.
9. **Marks:** add `mechPads` to `OvertimeMarks` (8 or more a map, each a clear circle 7 m across under open sky) and its
   rule in `MARK_RULES`.
10. **Co-op payloads:** add `NetBoss` (the Frame's parts and pose; the Provost's segment and move) and `NetCuff` (which
    player is cuffed, until when, and the drone's pass).
11. **Chatter facts:** add the ones the tactics lines read (`wallShooting`, `swordRush`, `playerFlamer`, `favouriteDoor`,
    `campSpot`, `platoonLeaderDown`).
12. `CALL_INS_ON_SALE = false` stays. Nothing else in the pay block changes.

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

### What "juggernaut tier" and "titan tier" mean today

`enemies/bosses.ts` and `enemies/data.ts`.

| | Juggernaut | Titan |
|---|---|---|
| Role | Mini-boss | Boss |
| Health | 2,600 | 9,000 |
| Size | A very big man (eye height 2.9 m) | 7 m tall |
| Phases | Its armour plates, shot off in four stages | Its limbs: each one shot off removes the attacks it carried |
| Moves | Charge, ground slam, pummel, a four-rocket salvo | Stomp, arm sweep, rocket barrage, a beam, ground pound |
| One hit can take at most | 5 % of its health | 5 % |
| Score | 2,000 | 5,000 |
| When, in the Crucible | Wave 5, two on wave 15 | Every tenth wave |
| On death | A boss bar empties; hit-stop, then slow motion for about 1.8 s | The same, longer |

Both are swarm bodies. The Commander in person is a Juggernaut in a cap. So "tier" here means weight and rarity, not a look.

### Mech suits that exist

| Thing | Where | State |
|---|---|---|
| The player's Distraint Frame | `src/frame/` | 4,000 health, parts that break one by one, a canopy that cracks in three stages, jets, a stomp, a melee sweep, 14 arm weapons, 13 shoulder weapons, 8 bodies, 8 kinds of legs, a co-op copy |
| The rival Frame | `enemies/vehicles/rivalFrame.ts` | The only computer-driven mech. 6.2 m, 4,500 health. Circles at 22 to 55 m and uses four announced attacks: rotary bursts, a heavy cannon with a laser, four missiles, a jet jump that ends in a stomp. Built for one fight in Foreclosure: its numbers assume the player is also in a Frame, it is tied to that map's bounds, and on defeat its pilot leaves in a capsule |
| TIAMAT | `src/allies/tiamat/` | A friendly giant: a rotary cannon, a palm blast, grabs and throws cars and men, a shield, a rage state, swats jets, tears Juggernauts in half. **No new boss may borrow from him** |

### What the squad brain can already do

`enemies/outpost/planner.ts`, `squad.ts`, `cover.ts`, `routes.ts`, `perception.ts`; `enemies/commander/tracker.ts`, `books.ts`.

- **Each squad plans alone** from 13 drills: search, base of fire, flank, cut off, frag, flash, breach, rush, stand off, set
  an ambush, lie in wait, retreat, regroup. A flank already needs the player pinned first. Under fire only one team moves.
- **Routes** already avoid ground the player can see. **Cover** is found from the map by rays, low or tall, by direction.
  A cover spot does not know what it is made of.
- **Squads share** a sighting after 1.2 s, and a second squad goes round if the first has the player pinned. At most one
  squad lies in ambush, on one door. **There is no plan above the squad.**
- **The Commander's notebook** already counts the player's habits, per player in co-op: standing still, favourite doors and
  floor squares, kill range, sword kills, speed, high ground, explosives, call-ins, sonar pings.
- `squad.obey(drill, seconds)` lets something above the squad give an order the squad then plans for itself. It refuses if
  the squad cannot do it, so an order heard on the radio is always one that happens.
- Measured today: a flank got round in 8 of 10 tries against a strafing bot; 75 to 80 % of holding men had a cover spot;
  a third of the damage came from outside the bot's view.

---

## 2. The design

### 2.1 General Whitcombe and the handover

**General Whitcombe, Theatre Command.** The Commander was an idiot with a radio: loud, personal, full of gadgets, and
cracking by round 9. Whitcombe is a real general. He is intelligent, composed and exact. He does not taunt, joke or use
sarcasm. When he says something about the player it is an assessment, and it is usually correct. That is how he talks shit:
by being right, calmly.

- He mostly talks **to his own forces**, and the player intercepts it. Now and then he speaks to the player directly, in a
  sentence or two.
- He uses **no traps and no tricks**. Everything of the Commander's that was a gadget is gone (section 2.3). What he brings
  is competence: more men, better drilled, working to one plan (section 2.4).
- He **does not crack.** His tone moves from `assessing` (rounds 11–13: he is studying you) to `engaged` (14–19) to
  `committed` (20–29) to `total` (30 on: everything he has). It never becomes anger.
- **Who tells the player how to beat a new thing?** Not him: a cunning general does not list his weaknesses. The **Council**
  adds one dry note after each of his orders, and the troopers' own talk gives the rest away. The Council stays the comic
  voice; the contrast is now between its paperwork and his seriousness.

**How the handover plays** (about 20 seconds, skippable like the Commander's box):

1. The Commander dies. His last words and the Council's two closing lines play as now.
2. The box goes quiet, then a new name plate: `THEATRE COMMAND · Gen. Whitcombe`.
   - "This is General Whitcombe. The garrison you have just finished with was never going to stop you. Its job was to show me how you fight. It has."
   - "You are fast. You like to be close. You leave by the door you came in. I have that from ten rounds of other men's reports. I will now see it for myself."
   - "There will be no more traps. I do not need them."
3. The Council: "An objection has been lodged, in force. Objections are heard in the order received. Overtime is available."
4. The continue choice.

**More of his voice** (drafts for the script job; the owner approves the script before anything is voiced):

| When | Line |
|---|---|
| Round 11, to his forces | "All callsigns, Whitcombe. He is one man. Do not chase him. Close the doors behind him and let him run out of building." |
| Ropes first used | "Lift is committed. Two aircraft. Put the sections on the roof line, not in front of him." |
| Shelling first used | "Guns are laid. Observer, call it when he stops moving. Only when he stops." |
| Reading a habit (true numbers from the notebook) | "He has left by the east door four times. Two Section, the east door is yours." |
| To the player, rarely | "You are better than the reports. That is an observation." |
| A boss falls | "Noted." |
| The player dies | "Thank you. Stand the men down." |
| The platoon leader is killed | "Sergeant, you have the platoon. Same plan." |

### 2.2 The continue choice

A Council form over the game, in the look of the mission notices:

```
NOTICE OF EXTENSION                                   Form 7742-D/OT
Contract 7742-D is fulfilled. The human military has objected, in force.
Overtime is available at time and a half. It cannot be ended early.

   [ ACCEPT OVERTIME ]        [ CLOCK OUT ]
```

- **When:** once, right after the handover on round 10. **It is never offered again.** After accepting, the only way out
  is to die.
- **Accept:** a 60 s break with the supply pod, then round 11 with the banner `ROUND 11 · OVERTIME`.
- **Clock out:** today's ending, unchanged: `CONTRACT FULFILLED`, score saved. Council: "Timesheet accepted. Please leave the
  site as you found it. Absent."
- **Solo:** the game is paused under the form, like the shop. **Co-op:** the world cannot pause, so the form shows during the
  60 s break; the host chooses and every screen says so ("KESTREL accepted overtime"). No answer in 30 s clocks the team out,
  because that keeps the win.

### 2.3 Round by round

"Men" is how many walk in during the round. "At once" is the most fighting at one time. Machine rounds and boss rounds bring
60 % of the men, as escorts.

| Round | Men | At once | Biggest squad | Ways in | From the sky | Machine or **BOSS** | New troops (first batch in bold) |
|---|---|---|---|---|---|---|---|
| 10 | 26 | 18 | 6 | Gates | | The Commander | |
| 11 | 30 | 22 | 7 | Gates, **ropes** | | | **Morale Officer** |
| 12 | 34 | 22 | 7 | Gates, ropes, **parachutes** | **Shelling** | | Air Liaison, **Optic** |
| 13 | 38 | 22 | 7 | All three | Shelling, **door gunner** on station | | **Flame Trooper** |
| 14 | 25 | 26 | 8 | Ropes first | | Attack helicopter | |
| 15 | 46 | 26 | 8 | All three | + **strafing run** | | **Weapons Team**. **Item 9** may appear from here |
| 16 | 50 | 26 | 8 | All three | + **rocket run** | | **Linked Pair** |
| 17 | 32 | 26 | 8 | All three | | Two strike jets | |
| 18 | 35 | 26 | 8 | All three | | **BOSS: the captured Frame** | Batch 2 troops from here |
| 19 | 62 | 26 | 8 | All three | + **stick of bombs** | | Heavy Suit Section |
| 20 | 40 | 30 | 9 | All three | | The tank, by parachute | |
| 21 | 70 | 30 | 9 | All three | Strikes every 22 s | | |
| 22 | 74 | 30 | 9 | All three | Attack helicopter as plain support, every third round | | Belt Troopers |
| 23 | 47 | 30 | 9 | All three | | Two attack helicopters | |
| 24 | 49 | 30 | 9 | All three | | **BOSS: the Provost Marshal** | |
| 25 | 86 | 30 | 9 | Fewer gates, more sky | Strikes every 18 s; two may overlap | | |
| 26 | 54 | 34 | 10 | | | Three strike jets | |
| 27 | 94 | 34 | 10 | | | | A Heavy Suit every round |
| 28 | 98 | 34 | 10 | | | | |
| 29 | 61 | 34 | 10 | | | Combined arms: tank + helicopter + two jets | |
| 30 | 64 | 34 | 10 | | | **BOSS: a second captured Frame** | |

**Round 31 and beyond.** Four more men a round until 120 (round 34), then the count holds. A machine every third round
(32, 35, 38…), one more each cycle up to the caps (2 helicopters, 3 jets, 2 tanks). A boss every sixth round (36 the next
Provost, 42 the next Frame…). By round 30 every squad is veteran or elite. Past about round 35 everything is at its cap;
later troop batches are what keep it fresh.

**The rules behind the table**

- Men in a round: 26 + 4 for each round past 10, cap 120.
- Ways in, as a share of squads: round 11 gates 60 %, ropes 40 %; rounds 12–14 gates 40, ropes 30, parachutes 30; 15–24
  gates 30, ropes 35, parachutes 35; 25 on gates 20, ropes 40, parachutes 40. **Nobody ever appears out of thin air.**
- A helicopter can be shot down before the ropes drop, and a man can be shot under his canopy.
- **Men stay men.** Health, damage and aim stay at round 10's numbers for ever. Smarter is not the same as more accurate.
- **The Commander's traps and gimmicks all retire with him.** The full list is in "Changes since 368d1e19" above. In short:
  nine things that are real soldiering stay (marksmen, ambushers, held angles, smoke, standing apart, shotgun pairs, the
  anti-air team, heavy helmets, and no-surrender if the player earned it). Every device, every rigged thing, every lie on
  the radio, playing dead and his ordered false surrenders go. A cornered man may still fake a surrender on his own, as now.

### 2.4 Smarter squads after round 10 (central)

The owner: *"The squads should not be trying to get you with a little trick here and there; they should actually try to
corner you, ambush you. They should observe your behaviour and try to herd you … guide you towards where they have the upper
hand."*

Today each squad is clever on its own and there is nothing above it. From round 11 there is: **a platoon leader**.

#### The platoon leader

- One soldier each round is the platoon leader: a lieutenant with a radio man beside him, in one of the squads. He turns the
  squads into one plan. Every two seconds he looks at where the player is, which ways out the player has, and what the
  notebook says about the player, and gives each squad a **task**.
- **Every order is said on the radio at least one second before anyone moves.** "Two Section, block the east door. One,
  fix him from the yard. Three, you're the hammer, go round by the north hall." A player who listens knows the plan.
- **The radio never lies in Overtime.** If the player hears it, it is happening. That makes eavesdropping a skill.
- **Kill him and the plan stops.** For 20 s the squads fight on their own, as they do today. Then his sergeant takes over
  ("Sunray's down. Sergeant, it's yours."). He is a target worth hunting, and he can be found by listening.
- Whitcombe sets the round's **intent** in one line ("Tonight we do not chase him. We close doors."). The platoon leader
  does the rest.

#### The real tactics used, and how each fits our squad brain

From public sources: the US Army's *Infantry Platoon and Squad* (ATP 3-21.8, and FM 3-21.8 before it), the *Ranger
Handbook* (TC 3-21.76), *Combat Skills of the Soldier* (FM 21-75), a lessons-learned note on room clearing (CALL 97-20) and
a Modern War Institute article criticising it. Links are at the end of this section. The searches confirmed the battle-drill
list, bounding overwatch, the L-shaped ambush and its three elements, room clearing and its critique, cover against
concealment and the 3 to 5 second rush. The rest is the same manuals' standard teaching, described from general knowledge;
**the builder reads the chapters before coding.**

| Tactic | What real units do | In our game today | What is new after round 10 |
|---|---|---|---|
| **Fire and movement** | Nobody moves across open ground unless someone else is shooting at the enemy | The `baseOfFire` and `flank` drills; one team moves at a time | It becomes a rule across squads, and it is measured: a squad does not cross ground the player can see unless another squad is firing on him or smoke is up |
| **Bounding overwatch** | One element stops and watches while the other moves a short bound. Short careful bounds when contact is close, longer leapfrogs when it is far. Never bound past what the watchers can see | Inside a squad, 15 m bounds | Between squads on the approach, and the length changes with distance to the player |
| **Fix, then flank or envelop** | A base of fire pins the enemy; a second element goes round a covered way and hits the side or rear; the base shifts its fire as they close | `flank` needs the player pinned; a second squad "goes straight round" | The platoon leader names who fixes and who is the hammer, picks the covered route with the existing "what can he see" map, sends two hammers when he has three squads, and the base calls "Shift fire!" two seconds before the assault arrives |
| **Near and L-shaped ambush** | A long leg lies along the enemy's path, a short leg across its end, so fire comes from the side and from ahead. A security pair watches the back. The heaviest weapon fires first | One squad can lie in wait on one door | Two elements laid as an L along the way the player is expected to come (his favourite doors and lanes), a pair watching their rear, the machine gun opening it |
| **Cut off and herd into a kill zone** | Before assaulting a building, close its ways out. Put blocking parties on the exits you do not want used | `cutOff` heads off a runner at one door | The platoon leader knows every way out of the room or yard the player is in. He blocks all but one, pushes from the far side, and the one left open leads to the L. This is the herding the owner asked for |
| **Stack and clear a room** | Four men, each with his own part of the room, nobody stopping in the doorway. The critique: do not flood a room against a ready defender; hold the door from outside, grenade first | `breach`: stack, bang, enter | Two doors entered within 1.5 s of each other. A grenade or a flash first, always. And if the player is known to be watching the door, they do not come in: they hold the angle and flush him instead |
| **Cover discipline** | Cover stops bullets; concealment only hides you. Rushes of 3 to 5 seconds between cover. Do not pop up twice in the same place | Cover spots from the map; routes that avoid his view | Every cover spot learns what it is made of and how thick. Rushes are capped at 5 s in the open. A man moves after two bursts from one spot |
| **Grenades to flush** | A grenade is for the corner you cannot shoot into, to make him move | `frag` against a camper | The grenade is placed on the side away from the open way out, so he runs where they want. "Frag out. Go on the bang." |
| **Holding angles** | Each man has a sector; sectors overlap; you watch a door from depth, not from the doorway | The `crossfire` answer; machine guns that work a lane | Standing practice for every squad: every way out of his area has a gun on it before anyone goes in, and no two guns watch the same door while another is open |
| **Baiting** | A small party shows itself, breaks contact and falls back along the ambush | Squads fall back by bounds | A pair is seen, fires, and withdraws down the long leg of the L. Used only on a player whose notebook says he chases (sword kills, speed) |
| **A reserve, and a second in command** | Keep one element back for where he breaks out; a sergeant takes over when the officer falls | Squads already replace a dead leader | One squad is held back and sent where the player breaks through. The platoon passes to the sergeant after 20 s |

#### Reading the player, and saying so

The Commander's notebook stays open after he dies; Whitcombe's staff keep it, per player. What changes is the answer: not a
gadget, a drill. Each one is said on the net when it starts.

| The player's habit | How it is read | What the squads do | What the player overhears |
|---|---|---|---|
| **Routes** | The doors and lanes he has used most | The blocking party sits on his favourite door; the L is laid on his usual way | "He's used the east door four times. Two Section, it's yours." |
| **Camping spots** | Seconds stood still, and where | Nobody walks into his lane. Fix from two sides, grenade from the blind side, assault from behind his view | "He's set up in the north hall again. Don't feed it. One and Three, either side." |
| **Preferred range, long** | Mean kill distance | Smoke, covered routes, close the distance, no standing in long lanes | "It likes the long hall. Stay out of the long hall. Smoke, then go." |
| **Preferred range, close** | Mean kill distance; shotgun or sword kills | Keep 18 m or more, shoot from depth, fall back by bounds as he closes | "Don't let it close. Back by bounds. Keep it at arm's length." |
| **Shooting through walls** | Hits and kills that passed through cover | Everyone moves off thin cover to thick, and stays off it against him | **"He's shooting through the drywall! Get behind concrete!"** |
| **A sword rush** | Sword kills, closing speed | Nobody alone: pairs back to back, a shotgun at the front, open fire early, never chase | "Blade! Pair up, pair up! Nobody on his own!" |
| **The flamethrower** | The player's weapon | Open the range past its reach, never stack in a doorway near him, shoot from two sides | "It's got the flamer. Twelve metres, no closer. Off that door!" |
| **Sonar pings** | Pings counted | Men who were lit move at least 5 m within 3 s | "We're pinged. Shift. Everybody shift." |
| **Explosives and call-ins** | As now | Stand apart (as now); when a call-in is heard, get under cover | "Air! Under something, now!" |

This plan builds only the **squad-level** answer. How a single man fears fire, reacts to the blade, throws a grenade back or
is blinded belongs to the four jobs running now; the smarter squads use what those ship.

#### The numbers a bot measures

A measuring kit is built **first, by a different agent**, on the existing headless tools (`tools/scripts/outpost-sim.ts`,
`human-bench.ts`), with bots that camp, run, strafe, rush with a sword, use the flamethrower, shoot through walls and snipe.
It records the baseline at round 10 before the brain is touched. The finish line, at round 15 with three squads:

| Measure | Target | Today (where known) |
|---|---|---|
| Moves across ground the player can see that are made while another element is firing on him or smoke is up | 85 % or more | Not measured |
| Fights of 20 s or more in which a second element opens fire from 60° or more off the first, within 25 s | 60 % against a strafing bot, 75 % against a camper | Flanks got round in 8 of 10 |
| Damage arriving from outside the bot's view | 50 % or more | 33.5 % |
| Time from first contact until every way out of the bot's room is blocked or under fire | Median 35 s at round 15, 25 s at round 25 | Not measured |
| Of the times a running bot leaves under pressure, how often it leaves by the way the platoon left open | 60 % or more (chance is about 33 %) | Not measured |
| Of those, how often the ambush opens fire within 4 s | 70 % or more | Not measured |
| Ambushes set in a round | 1.5 or more on average, half of them sprung on the player | At most one squad, on one door |
| Time men within 40 m of the player spend at a cover spot or in a rush of 5 s or less | 85 % or more | 75 to 80 % had a spot |
| Room entries with a grenade or flash first, or through two doors within 1.5 s | 80 % or more | Not measured |
| Men killed in the doorway per entry | 1 or fewer | Not measured |
| After three hits through thin cover in a minute: men still behind thin cover 10 s later | 10 % or fewer; the line is said once, within 3 s; hits through cover fall by 60 % | Nothing happens |
| Against a sword bot: its kills of a man with nobody within 6 m | 25 % or fewer of its kills; its kills a minute down 30 % from the baseline | Baseline to be measured |
| Against a flamethrower bot: man-time spent within 12 m of it | 15 % or less; no stack in a doorway within 14 m | Baseline to be measured |
| Orders said on the net at least 1 s before the move | 100 % of 200 orders | |
| Orders that name a place the squad does not then go to | 0 of 200 | |
| Platoon orders in the 20 s after the leader dies | 0 | |
| Damage a man does a minute at the same range as round 10 | Within 10 % (they are smarter, not better shots) | |
| The platoon's thinking | Under 0.3 ms each time, every 2 s | |
| Rounds 1 to 10 | No change at all (`tools/solo-parity.mjs`) | |

What is reused: the 13 drills, the routes and the "what can he see" map, cover spots, shared sightings, the notebook,
`squad.obey`, the chatter engine. What is new: the platoon leader and his tasks, the model of the player's ways out, cover
that knows its thickness, four squad drills (block, bait, flush, hold the angle), the habit drills, and the lines.

Sources: [ATP 3-21.8](https://tamucc.edu/education/departments/rotc/files/atp_3-21.8.pdf),
[FM 3-21.8](https://www.marines.mil/Portals/1/Publications/FM%203-21.8%20%20The%20Infantry%20Rifle%20Platoon%20and%20Squad_1.pdf),
[Ranger Handbook TC 3-21.76](https://irp.fas.org/doddir/army/tc3-21-76.pdf),
[CALL 97-20 on room clearing](https://www.globalsecurity.org/military/library/report/call/call_97-20_btldrill.htm),
[The Tyranny of Battle Drill 6](https://mwi.westpoint.edu/the-tyranny-of-battle-drill-6/),
[Battle drill](https://www.wikipedia.org/wiki/Battle_drill),
[Bounding overwatch](https://en.wikipedia.org/wiki/Bounding_overwatch),
[Fire and movement](https://www.wikipedia.org/wiki/Fire_and_movement),
[an ROTC text on cover, concealment and the rush](https://www.uakron.edu/armyrotc/MS1/9.pdf).

### 2.5 Strikes on the player

Every strike has a mark on the ground showing its true footprint, a sound, and a warning chip on the HUD. **A roof stops all
of them.** On the Office that means indoors is safe from the sky, and indoors is where the entry teams come for you. On the
roofless Kill House the only overhead cover is the catwalk decks, so the answer there is to move.

| From round | Strike | Warning | What lands | How to survive |
|---|---|---|---|---|
| 12 | **Shelling** (off-map guns; the Commander's existing fire mission) | Red smoke 2.8 s before, whistle 2 s before | 4 shells, 55 damage each in 6 m | Leave the smoke |
| 15 | **Strafing run** (a jet's cannon) | A red line 60 m long on the ground, 3 s before; the jet is heard 2 s before | Shells walk the line; 35 each | Step 4 m off the line. Or shoot the jet on the way in: no jet, no run |
| 16 | **Rocket run** | A ring 12 m across, 2.5 s before | 8 rockets in the ring | Leave the ring |
| 19 | **Stick of bombs** | A siren and a row of five rings over 50 m, 3.5 s before | 5 bombs, 120 at the centre, 9 m each | Leave the row, or get under a roof |

- **How often:** one every 40 s at round 12, down to every 14 s by round 30. Never two marks on one player within 3 s before
  round 24. None on a machine round or a boss round.
- **The Air Liaison** (a new trooper, built with this stage): strikes are accurate only while he lives and can see the player.
  He carries a tall aerial and a designator. With him dead, strikes fall on where the player was last seen, 12 m wide of it,
  and every third one is cancelled. One Liaison a round, two from round 20.
- The troopers are warned to clear the area too, on the radio. "Fast air inbound, get off the yard!" is a second warning for
  a player who listens.

### 2.6 The machines

Every third round from 14 brings a machine. A machine round must be winnable with any weapon set, so every aircraft **goes
home when its fuel runs out**. Shooting it down pays; waiting it out pays nothing. None has a boss bar: its state is visible.

| Machine | What it is | How it is beaten | Leaves after |
|---|---|---|---|
| Attack helicopter | The existing machine: chin gun, rocket salvos | Rockets, the autocannon into the cockpit, the Quiver, the player's own aircraft, a captured tripod gun on the tail | 150 s |
| Two strike jets | Existing jets on a small-map flight plan. They take turns making runs on the player | The Quiver's lock, flak rounds, the AA Sentry (taught to shoot aircraft), the tripod gun | 6 passes each |
| The tank | Section 2.7 | Rockets and shells on the weak points; one rocket through the roof hatch | It does not leave |
| Combined arms | All of the above together, staggered 20 s apart | | |

### 2.7 The tank, by parachute

**Whitcombe, to his forces:** "Armour goes in by air. The roads are his. The sky is mine."

1. A cargo plane is heard 4 s out and crosses high. A pallet leaves the ramp.
2. The tank comes down on its pallet under **three large canopies** for about 9 s. A mark on the ground shows where.
3. **The canopies can be shot.** One gone: it lands hard with its engine on fire. Two gone: a track comes off and it loses
   30 % of its health. All three: it falls, and arrives as a wreck (`DELIVERY REFUSED`, full score).
4. It lands with a blast that flattens whatever is under it, its own men included.
5. The canopies drop over the hull, the crew cut them away, and 2.5 s later it fights.

It does **not drive around** on either map at first: it fights from where it landed. That needs no roads and cannot get stuck.

- **Kill House:** it lands in the yard. Council: "Deliveries are asked to use the gate."
- **The Office:** it cannot fit through a 2.4 m door, so Whitcombe puts it where it can see the most: **the car park roof.**
  This is deliberate on his part, and the joke is the Council's. Feed: `MAIN BATTLE TANK DELIVERED · CAR PARK, LEVEL 2`.
  - Tank commander: "Command, we are on a roof." Whitcombe: "You are where I put you. You have the first floor and the plaza."
  - Council: "A vehicle has been left on Level 2 without a ticket. The contractor is authorised to remove it."
  - From there its gun covers the plaza and fires across the 12 m gap into the upstairs windows. The player can cross the
    rooftop gap and put a rocket through the hatch.
  - When a round has two tanks (round 38 on), the second lands on the plaza by the fountain.

### 2.8 The two bosses

Both are people. A boss comes every sixth round from 18, taking turns. Each has a bar on the HUD, a break of 60 s before its
round in co-op, and no strikes or machines in its round: the boss is the round.

| | **The captured Frame** (W.O. Rook) | **The Provost Marshal** |
|---|---|---|
| Tier | **Juggernaut tier**: the heavy that comes back. Mostly rebuilt from parts we have | **Titan tier**: the hard one. Built from nothing |
| Rounds | 18, 30, 42… | 24, 36, 48… |
| Score | 2,000, and 1,000 for the pilot (2,000 if captured) | 5,000 |

The reason for this way round: the tier is weight and rarity, not size. The hand-built, hard boss should be the top one, and
in this game a person should be more frightening than a machine. (Owner question 1.)

#### (a) The captured Frame: Warrant Officer Rook

**What it is.** One of the Council's own Distraint Frames, left on the planet by a contractor who died there. The army has
had time to read the manual. It is repainted army grey over the Bureau's slate, with a stores number on the chest, and a
human pilot in the seat. The player has flown one; now one is hunting him.

- **Whitcombe:** "Rook, you have the yard. Sections, your job is to put him in front of her."
- **Rook** is a professional: clipped, calm, counting. "Guns hot." "Lost him. Sections, push him out."

**How it moves.** It is 6.2 m tall, so the two maps make two different fights.

| Where the player is | What it does |
|---|---|
| In the open, 22 to 55 m | Circles and side-steps at that range, the body turning on the legs, firing as it goes |
| **Kill House, behind the 4.2 m walls** | It is taller than every wall. It walks the yard and the court and **shoots over the walls into the roofless rooms**. A wall hides the player only if he hugs it on the Frame's side, or stands under a catwalk deck. The catwalks are level with its cockpit: the most dangerous place to stand, and the best place to shoot from |
| **Office, indoors** | It cannot come in. It stands off on the plaza or the street, and jets up onto the car park roof or the building's roof. It kneels and rakes the floor it faces through the windows, and sends its missiles through broken glass and skylights |
| Out of its sight for 8 s | It jumps to a new spot. Meanwhile the squads' job, by the platoon's plan, is to herd the player into the open where it waits. This is the smarter squads and the boss working as one |
| Within 12 m of its legs | A jet hop that ends in a stomp, or a sweep of the arm |

It only ever stands and lands on marked spots (a clear circle 7 m across under open sky), so it never clips a wall.

**Weapons.** The rival Frame's four, every one announced, with damage re-set for a player on foot:

| Weapon | Tell | Effect |
|---|---|---|
| Rotary gun | A spin-up whine for 0.65 s | A sweeping burst for 1.45 s, 9 a round |
| Heavy cannon | A laser on the player for 0.9 s | A shell, 70 at the centre, 6.5 m |
| Missile pod | Four hatches open, 0.5 s | Four arcing missiles, 45 each, 5.5 m |
| Jet stomp | A ring where it will land | 60 in 11 m |

**Phases are its parts**, shown as six pips under the hull bar. This is the player's own Frame damage, turned round.

| Break | Health | What changes |
|---|---|---|
| The missile pod | 500 | No more missiles |
| An arm | 700 each | That weapon is gone |
| A leg | 900 each | One leg: half speed, no jumps. Both: it kneels and cannot move |
| The canopy | Three stages of 300 | Cracked through, the pilot can be hit, and every hit on her counts double on the hull |
| The hull | 4,500, at most 5 % a hit | The canopy blows. **Rook climbs out in 2 s and fights on foot** |

**The last phase is a person.** Rook on foot is an elite soldier with a carbine, 200 health, wounded and alone. She can be
killed, and by the game's normal rules she can **surrender and be captured** (2,000). Whitcombe: "Rook, you are not cleared
to surrender." Rook: "With respect, sir, I'm out of suit." The boss ends when she is dead or taken.

**How you beat it.** Take the legs to pin it, or the arms to disarm it, or crack the canopy from a catwalk. Bullets count
on the canopy and the leg joints at a quarter, so any weapon set can finish it. Rockets, shells and the Quiver are faster.
Use the walls on the Kill House and the building on the Office.

**Later Frames** (round 30, 42…) wear different arms and shoulders from the Frame's own catalogue, so each one is a new fight
for almost no new work. From round 42 there are two.

**What is reused and new.** Reused: the rival Frame's brain and attacks, the Frame's bodies, weapons and part damage, the
canopy cracks, the co-op copy. New: freeing it from Foreclosure's map, standing spots and jumps on two maps, shooting over
walls and through windows, on-foot damage numbers, the pilot's last phase, the army paint.

#### (b) The Provost Marshal

**What he is.** The head of the army's military police. He is not there to kill the player. **He is there to arrest him.**
The player spends the whole game cuffing prisoners and having a drone snatch them into the sky. The Provost does it back.

- **Whitcombe:** "Provost Marshal, he is yours. I want him alive if it is convenient. It need not be convenient."
- **The Provost** speaks like a charge sheet, without heat, and reads the player's real numbers from the run. "Four hundred
  and twelve counts. Nineteen of them prisoners. You do not have to say anything."
- A man of ordinary size (1.95 m) in a long grey coat, a white helmet with a clear visor, a baton in the right hand and a
  boxy line launcher on the left forearm. No heavy armour. He comes with a detail of six military police with shields, whose
  job is to hold the doors.

**His bar is three segments, and they are the steps of an arrest:** `CAUTION`, `ARREST`, `SENTENCE`. 2,000 health each, at
most 4 % of his health a hit. When a segment empties he staggers for 2 s and changes how he fights.

**His moves.** Each has a tell of half a second or more, and each takes something from the player that is not just health.

| Move | Tell | What it does | The answer |
|---|---|---|---|
| **Baton** | The baton crackles white | Three swings in 1.4 s (18, 18, 30). If the third lands, the player is cuffed | Stay beyond 2.6 m, or break off after the second |
| **Cuff shot** | He raises the launcher; a click and a thin white line for 0.6 s | Linked cuffs on a line, out to 30 m. A hit locks the dash for 2 s and he reels himself to the player at 16 m/s. This is how a man on foot keeps up with a fast player | Side-step on the click; it does not track. A miss costs him 2.5 s to re-spool: **his opening** |
| **Confiscation** | He points the baton: "That is evidence." 0.5 s | Within 3 m, he knocks the gun out of the player's hands. It lands 6 to 10 m away and is picked up by walking over it | Keep out of 3 m, or change weapon and fetch it later |
| **The snatch** | Cuffs on; a drone is heard diving | Cuffed for 1.5 s without breaking free: the drone's hook takes the player 25 m up over the map, and drops him. 50 damage, landing among the detail | Two melee presses break the cuffs. In co-op a friend can shoot the line or the drone |

| Segment | What he adds |
|---|---|
| `CAUTION` | Baton, cuff shot, confiscation. His detail blocks the ways out of whatever room the player is in |
| `ARREST` | **Two snatch drones** of his own patrol the sky and make hook passes at the player every 9 s each, along a line shown 1.2 s ahead. They can be shot down (60 health) |
| `SENTENCE` | The coat comes off. He is hurt and faster (6 m/s), swings the baton two-handed (40), and uses the line to swing up to catwalks and roofs after the player. A full combo also strips 100 armour. His launcher arm can now be shot off, which ends the cuff shots and the line |

**Fairness limits.** Never two things taken within 3 s of each other. He can only take the gun in the player's hands. The
cuffs can always be broken. The fall never kills on its own.

**How you beat him.** Dodge the cuff shot and punish the re-spool. Stay out of baton reach. Kill the drones early in the
second segment. Use the open: his detail is trying to shut you in a room with him.

**What makes him original.** Checked move by move against what we have:

| | Juggernaut | Titan | TIAMAT | **The Provost** |
|---|---|---|---|---|
| Body | Giant in plate | 7 m giant | Giant ogre-machine | A man in a coat |
| Moves | Charge, slam, pummel, rockets | Stomp, sweep, barrage, beam, pound | Cannon, palm blast, throws cars and men, shield, rage | Baton, cuff shot and reel, confiscation, snatch drones, line swing |
| Phases | Armour plates | Limbs | Rage | The steps of an arrest |
| What a hit costs the player | Health | Health | (he is friendly) | The dash, the held gun, the ground, armour |

No single move in games is ever wholly new, and this plan does not claim that. What is his own is the whole: **he is this
game's prisoner system turned on the player** (the cuffs, the hold to break free, the drone that swoops with a hook, the
body yanked into the sky), which no other game has because it is ours. Nothing in him is a body, a move or a phase taken
from the Juggernaut, the Titan, TIAMAT, or a boss from another game. The fight is also built on the two things this game is
about: his cuff shot is aimed at the player's speed, and his words are the player's real record.

**Each later Provost** is the next officer promoted into the post ("The post of Provost Marshal has been filled."), with one
more drone and two more men.

**What is reused and new.** Reused: the snatch drone, its dive, hook and line (`enemies/outpost/airlift.ts`), the ragdoll on
a line, the hold-to-break ring, dropped guns, the boss bar, the Commander's reading of the player's numbers. New: his body,
every move, his three segments, the detail's door-holding, being cuffed and lifted as the player.

#### Rules both share

| | |
|---|---|
| **Health bar** | Bosses have one. The Frame: hull, with six part pips; then a small bar for Rook on foot. The Provost: three named segments. Item 9 and the machines have none |
| **A hit's limit** | 5 % of the Frame's hull, 4 % of the Provost, as the game's bosses have now. An instakill weapon is a 900 hit (`bossHit`) |
| **Co-op** | The host runs the boss. Guests' hits are claims, by part. The boss goes after one player at a time. Guests see the Frame's parts and pose, the Provost's moves, who is cuffed and the drone's pass. Health is not raised for more players, the same as the Crucible's bosses |
| **Slow motion on death** | Solo: the usual boss death. **Co-op: only with the team's notice** naming who did it, on every screen, through the team's slow-motion path, and counted in its 12 s limit. For the Frame it plays when Rook is killed or taken, not when the suit breaks |
| **Winnable with anything** | A bot with only the starting guns can finish either, slowly |

### 2.9 How this is its own thing, not the Crucible

| The Crucible | Endless Humans Overtime |
|---|---|
| Bodies that feel nothing | People. Every threat has someone on the end of it who can be frightened, captured or overheard |
| Gets harder by health, numbers and stranger monsters | Never by health or aim. By numbers, training, **tactics**, **named specialists**, ways in and the sky |
| A crowd that runs at you | A platoon that plans against you, and tells you so if you listen |
| Things just appear at spawn points | Everything arrives in a way you can see and stop: shoot the helicopter, the canopy, the pallet |
| No story between waves | A chain of command you listen in on: Whitcombe's intent, the platoon leader's orders, the squads' complaints |
| Drones, bombers, ninjas | A morale officer with a megaphone, soldiers with rushed cybernetics, a cyborg on loan |
| Bosses that are monsters | Bosses that are people: a pilot who climbs out, a policeman who wants you alive |

Dread, surrender, prisoners and questioning all keep working. A questioned prisoner in Overtime also gives up one true thing
about what is coming: where the next helicopter will hover, who the platoon leader is, or where the Air Liaison is.

### 2.10 Score, money and the shop

- **The shop rule does not change.** `lockWave` is left alone and every ware is still on sale by the break after wave 9.
  Nothing is ever locked behind an Overtime round. The supply pod keeps coming every break.
- **Call-ins are not sold.** They are earned by kills, as now, and bigger waves mean more of them.
- **Score:** "time and a half". Everything scores x1.5 from round 11 and x2 ("double time") from round 21, shown on the HUD.
  A cleared round still pays 500 + 150 a round, +400 on a machine or boss round.
- **Credits:** pay for a cleared round stops growing at round 10's 1,600. Kills pay 30 in Overtime; the headshot bonus is
  unchanged. With nothing new to buy, credits in Overtime are for ammunition, dressings and armour plates at the pod.
- The capture bounty stays about 300. New troops and Rook pay more where the roster and section 2.8 say so.
- The high score table stays per map. The end screen adds the round reached.

### 2.11 How a run ends

| Ending | When | Headline |
|---|---|---|
| Death before round 10 is won | As now | As now |
| Clock out | Only at the form after round 10 | `CONTRACT FULFILLED`, as now |
| Death in Overtime | Solo: death. Co-op: nobody left standing | `CONTRACT FULFILLED` · `OVERTIME ENDED, ROUND N`. The contract was fulfilled on round 10, so it still counts as a win. Council: "Overtime ended. Timesheet rejected: unsigned." |

The score is saved in all three. **Death is the only way out of Overtime.**

### 2.12 The radio net: leaning into the eavesdropping

What the owner described, hearing a conversation, seeing the bubble, killing the speaker and hearing the others react, is
built on the squad chatter engine (`enemies/outpost/chatter/`). Overtime adds five things to it.

**a. The plan is on the net.** The biggest addition is section 2.4: the platoon leader's orders, the squads' answers, the
habit calls. The player now overhears not just talk but what is about to happen to him, and it is always true.

**b. Every new troop has three layers of talk.** A rule for the roster, and part of each troop's finish line:

1. **His own voice:** a way of speaking that is his alone, heard and shown in his bubble.
2. **What the squads say about him:** before he arrives (rumour in the round's briefing), while he is near ("Don't stand
   behind the flame section"), and when he dies (relief, grief, or "who signs for that?").
3. **Whitcombe or the platoon leader talking to him, and him answering.**

**c. Whitcombe is on the troopers' net, not only in the box.** The squads answer him, and the player hears the whole chain:
- "All callsigns, Whitcombe. Tonight we do not chase him. We close doors." / "Sunray, roger. Two Section, east door."
- "Theatre, Bravo. Request we pull back." / "Negative, Bravo. You are the door."
- Round 11's briefing answers round 10's: "Command's dead." / "Then who sent us?" / "Whitcombe. Whitcombe sent everyone."
- The men are a little afraid of him. A veteran: "That's Whitcombe on the net. Stand up straight." The joke, where there is
  one, is theirs and never his.

**d. Bubbles that say something about the speaker.** Small changes to the bubble look (`ui/hud/bubbles.ts`), each one a tell:
hand-signal bubbles in brackets for the Quiet Section, capital letters for the Voice, a bubble hanging over empty air for the
cloaked Ghost, a stock-label frame for Item 9, and a small rank mark on the platoon leader's so he can be picked out.

**e. Being cut off is part of the writing.** A line already stops mid-word when the speaker is hit. New lines are written for
it: the Optic is cut while describing the player aiming at him; the platoon leader is cut mid-order, and the order does not
happen.

**Rows are append-only.** New rows go at the end of `chatter/lines.json`, after whatever the jobs running now add. Row
numbers are never changed, because the recorded clips are named by them. One agent owns that file for the whole project.

**Staying out of other jobs' areas.** Four jobs are running now and this plan only points at them: fear of the player's fire
(`chatter-fire`), reactions to the sword, chatter about throwing grenades back, and the flashbang fix with an eye-protection
upgrade. Where this plan touches one of those, it says "uses what that job ships" and builds nothing of its own.

**Voices.** General Whitcombe and Item 9 get voices **designed in Breeze from text descriptions**, with no samples, the way
trooper voices t4 and t5 were made; a separate job is doing that now. Rook, the Provost and the platoon leader need voices
too (owner question 4). All lines ship as text and bubbles first and are voiced once the owner has approved the script. The
tank crews, helicopter crews and pilots already have saved voices and radio lines (`chatter/airRadio.ts`).

---

## 3. The new troops: 25 candidates

All are human. They are the troops; the two bosses are in section 2.8. All designs are original: they are described by their parts, not after any other game's units. Cybernetic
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

**25. Item 9, the cyborg** (M) — *first batch; the owner asked for him*
- **What he is:** the army's full conversions: men with most of themselves replaced. This one used to work in payroll. He
  is known by his stock number and he is on loan.
- **He is not a boss and not an event.** From round 15, each ordinary wave has a 30 % chance of one. Each wave without him
  adds 10 % (to 60 % at most), and it goes back to 30 % when he comes. Never two, never on a machine or boss round. Expect
  three or four in rounds 15 to 30. He walks in with the men. Nobody announces him.
- **No health bar. His body is the readout.** Each limb is its own system with a light line: white when working, flickering
  when damaged, dark when dead. The player takes him apart. Roughly a Brute and a half in total.

  | Part | Health | What it does while it works | When it is destroyed |
  |---|---|---|---|
  | Left arm | 180 | Throws up a pulse shield for 1.5 s when a rocket or shell comes at his front (4 s to recharge) | Explosives reach him |
  | Right arm | 180 | A built-in cannon: 3-round bursts after a visible charge | He closes in to hit with what is left |
  | Legs | 220 | A 12 m leap to close the distance | He drags himself, still shooting |
  | Head | 150 | A lens that tracks the player through one wall | He hunts by sound only, and can be led |
  | Core (on his back) | 250 | Keeps him going | **He dies.** It is armoured until one limb is gone |

- **Awkward, not epic:** he ignores the squad's plan and takes the shortest way to the player. He cannot be pinned,
  frightened or captured. He no longer repairs himself.
- **Beat him:** break any one limb to open the core, then get behind him, or just take him to pieces. Any weapon works.
- **Looks:** taller than a trooper and narrow. Bare steel limbs with cable bundles and stencilled stock numbers; a human
  jaw and one human eye under a steel brow; his old lanyard still round his neck.
- **Says:** quiet, polite, tired, straight to the player. "I used to be in payroll." "Please hold still. It's quicker."
  Dying: "Please return me to stores."
- **Squads say:** "Is that one of the Items?" / "Don't look at it. It remembers faces." After: "Who signs for that? I'm not
  signing for that."
- **The platoon leader says:** "Item 9, you are released to the line." / "Yes, sir. Is my desk still there?" / "No."
- **No slow motion on his death.**
- **Reuses:** limb-by-limb damage (the gore system's own strength), the leap, the through-wall fix, the implant part
  language. **New:** his body parts, the shield, his simple hunt, a voice.
- **Build size: medium, down from large.** The repair, the two-limb gate, the long tuned fight and the Command exchanges
  are gone. What is left that is real work is his body, which is still the one new body among the troops.

### Recommended first batch, and the order after

**First batch (six):** chosen for variety, for how much each adds to the radio net, and for reuse.

| # | Troop | Size | Why first |
|---|---|---|---|
| 1 | Flame Trooper | M | The owner asked; the fire jobs already running make him matter |
| 6 | Morale Officer | S | Cheapest, talks the most, and makes morale a target you can shoot |
| 19 | Optic | S | The mode commentating on the player; the purest eavesdropping troop |
| 24 | Linked Pair | S–M | A new kind of conversation, and a kill-order puzzle |
| 3 | Weapons Team | M | Gives the player a captured gun in time for the helicopters |
| 25 | Item 9 | M | The owner asked. Now a rare elite that walks in with the men, not an event |

The Air Liaison (2) arrives with the strikes stage.

| Later batch | Troops | Why this order |
|---|---|---|
| Batch 2 | Paymaster, Draftees, Quiet Section, Reflex, Heavy Suit Section, Blast Tech | Four cheap ones and two that change how the player fights |
| Batch 3 | Ghost, The Voice, Hardline, Heavy Rifle Pair, Grenadier, Field Surgeon, Legal Observer | The rest of the cybernetics, and specialists that lean on batch 1's systems |
| Batch 4 | Belt Troopers, Drone Wrangler, Field Engineer, Dog Team, Snare Team | The largest or least certain. Each needs the owner's go |

**How troops are rationed** so they stay special: at most one specialist in a squad; at most 2 elites alive at round 11,
4 by round 20, 6 by round 30. Item 9 is rationed by chance (section 3, no. 25) and is never two.

---

## 4. Reuse and new work

| Thing | Reuse | Must be built |
|---|---|---|
| Rounds 1–10 | All of it, untouched | Nothing |
| Handover and the form | The Commander's box, the notice look, the end screens | Whitcombe as a speaker, his face on the box, the form |
| Overtime waves | Squad building, gates, Dread, the supply pod | The Overtime wave loop, bigger squads (the squad brain assumes 6 today), the cap by round, retiring the Commander's things |
| **Smarter squads** | 13 drills, routes that avoid his view, cover spots, shared sightings, the habit notebook, `squad.obey`, the chatter engine | The platoon leader and his tasks, the model of the player's ways out, cover that knows its thickness, four squad drills, the habit drills, the measuring kit, about 150 lines |
| Ropes | `FastRopeHeli`, its sounds and crew lines, its co-op copy | Hover points for both maps |
| Parachutes | `ParatrooperSystem`, canopies, the drop plane | Drop points for both maps; canopies on a co-op guest |
| **The captured Frame** | The rival Frame's brain and four attacks, the Frame's bodies, weapons, part damage and canopy cracks, its co-op copy | Freeing it from Foreclosure's map, standing spots and jumps on two maps, shooting over walls and through windows, on-foot damage, the pilot's last phase, army paint |
| **The Provost** | The snatch drone with its dive, hook and line, the ragdoll on a line, the hold-to-break ring, dropped guns, the boss bar, the reading of the player's numbers | His body, every move, three segments, the detail holding doors, the player being cuffed and lifted |
| Shelling | The Commander's fire mission | Calling it without him |
| Strafing, rockets, bombs | The player's Warthog and Airstrike shells, marks and sounds; the jets | An enemy side for them, the ground marks, fairness rules, the Air Liaison's link |
| Attack helicopter, door gunner | Both machines, their co-op copies, their crews' voices | Flight marks on both maps; going home on fuel |
| Strike jets | Jets, wreckage, pilots, their co-op stream | A flight plan for a 71 m map under a 33 m ceiling; AA Sentry shooting aircraft |
| The tank drop | The tank, its wreck, its crews' voices; the AC-130 model as the cargo plane; the canopy | The pallet, big canopies, the fall, shooting the canopies, the landing, the pads |
| New troops | Soldier bodies, gear on bones, the implant part family, squad brain, morale, capture, chatter engine, bubbles | Each troop's rules, look and lines; Item 9's body; the dog if chosen |
| Radio net | Chatter engine, conversations, cut-off lines, bubbles, air radio | Whitcombe and the platoon leader as speakers on the net, bubble styles, several hundred rows |
| Models | Everything flying and driving exists; the Frame exists | The Provost, Item 9, Whitcombe's face, cargo plane re-dress, pallet and canopies, gear sets for each troop, the Frame's army paint |

**Things to check before building on them** (seen in the code but not proven here):
1. Whether the invisible walls that keep the player inside the Kill House and the Office also stop bullets and missiles
   aimed at aircraft above them.
2. What `waveScale` does to a human's health and damage past round 10.
3. Whether a co-op guest sees the canopies and the drop plane at all.
4. The code allows 3 helicopters (`MAX_CHOPPERS`) where the notes say one.
5. A soldier's gear goes to guests as bits, and 9 of the 12 are used. New gear needs more room.
6. Whether a squad of 7 to 10 men plans and moves properly; the brain was written for 6.
7. Whether a hit carries "this round came through a wall". The wall-shooting habit needs it.
8. Whether the rival Frame can be run outside Foreclosure without that mission's code, and whether it already has a co-op copy.
9. Whether a 6.2 m Frame has room to stand in the Kill House yard, court and rooms, and on the Office's two roofs.
10. Whether the player can be put on a line and lifted the way a prisoner is, in first person, without breaking the camera.

---

## 5. The build plan

Branch `endless-overtime` (Stage 0 is on it), each piece in its own worktree on disk (`/home/jared/jared/op2-wt/`; `/dev/shm`
is full). Nothing is pushed until the owner says. Effort is relative only: S is the unit, M about three S, L about three M.

### The team

| Role | Who |
|---|---|
| Plan, the contracts file, advice at turning points, review of the riskiest diffs (the wave loop, the platoon leader, co-op endings, both bosses), and the Provost's move sheet | Fable (judgement only; no permission needed) |
| Watchdog for the whole job, read-only | ChatGPT Sol (`gpt-6.2-sol`), plus a script for simple stalls |
| Code checker for every piece: tests run, diff against the finish line, co-op rows | Sol |
| Look checker for every visual piece | A Claude model that did not build it: Opus, and Fable for the Provost, the captured Frame, Item 9 and the tank drop |
| Last look | The main agent, then the owner plays it |

**Where Fable building would be best (each needs the owner's OK; question 3):** the Provost (4B), and the platoon leader
(2C). Without a yes, the builders named below do them.

Every brief carries the progress file, the finish line, the 3-pass cap, our picture tools only, and the stuck rule.

### Stage 0: the contracts file — built (3b558c10), needs one revision

Opus `high` applies the list in "Changes since 368d1e19" to `enemies/outpost/overtime/plan.ts` and its test. Sol checks that
`overtimeRound(n)` gives this document's table for rounds 11 to 40, that `bossAt` gives 18, 24, 30, 36, and that the kept
and retired lists match this document exactly. Size S.

### Stage 1: the first playable stage

**Continue choice, bigger waves and squads, ropes and parachutes.** After this the owner can accept Overtime and play
rounds 11 on with more men arriving three ways and Whitcombe talking. The squads are not yet smarter and no new troop or boss
is in.

| Piece | Team | Builder | Size | Owns |
|---|---|---|---|---|
| **1A Handover and form** | Code | Opus `high` | M | `ui/commander/`, the form screen, `Hud.fulfilled`, `commander/person.ts`, `commander/index.ts` (the end), end screens, score rate, pay cap |
| **1B Overtime wave loop and troop slots** | Code | Opus `high` | L | `enemies/outpost/overtime/`, `outpost/waves.ts`, `doctrine.ts`, squad size in `squad.ts`, `enemies/index.ts`, the lab's "jump to round" |
| **1C Map marks** | Code | Opus `medium` | S | Hover, drop, tank pad, Frame pad and approach marks in the Kill House and Office plans, with tests |
| **1D Whitcombe's script and Overtime trooper rows** | Code (writing) | Opus `high` | M | His lines in `commander/lines.ts`; new rows at the end of `chatter/lines.json` |
| **1E Form and face** | Visual | Opus `medium` | S | The form's look, Whitcombe's portrait in `ui/commander/portrait.ts` |
| **1N Co-op** | Code | ChatGPT (netcode) | M | `net/team.ts`, `net/teamBreak.ts`, a new `net/world/overtime.ts`; canopies on guests |

Finish lines:

- **1A.** The form is up within 1.0 s of the last page closing. Solo: the world is paused under it. Accept leads to a 60 s
  break with the pod and then a round 11 banner. Clock out gives today's end screen with the same score as the old build.
  **The form is never shown again and no menu offers a way out after it.** Death in round 12 shows `OVERTIME ENDED, ROUND 12`
  and saves the score. Score is x1.5 in rounds 11–20 and x2 from 21; round pay is 1,600 flat; no call-in is on sale. The
  existing `lockWave` tests pass unedited. 6 new tests. `tools/solo-parity.mjs` reports no change for anything before the
  form. Whole suite passes.
- **1B.** Forced rounds 11, 14, 20, 26 and 30 in the headless sim: men fighting never exceed the table's "at once"; men
  entering equal the table's "men" exactly; never more than 48 alive; **0 men appear without a gate, rope or canopy**; the
  round clears within 10 s of the last man falling; no gap over 20 s with men waiting and room for them. Ways in are within
  10 points of the table's shares over 20 seeded rounds. 9 of 10 squads of 8 to 10 men start a drill within 3 s of contact.
  Health, damage and aim of a trooper at round 30 equal round 10's. After the handover none of the 21 retired things is on
  the map or in a squad's orders, and a cornered man can still fake a surrender. Forced round 26 (34 men, 2 transports) at
  1440x900, dpr 2: median frame 16.7 ms or better with the processor throttled 2x; under 500 draw calls; under 1.5 million
  triangles. Ten Overtime rounds of soak: memory grows under 5 % after the third.
  `/?contract=outpost&dev=1&cmdwave=20&ot=1` starts in round 20.
- **1C.** Each map has at least 6 hover points, 6 drop points, 2 tank pads (a clear box 6 x 11 x 4 m), 8 Frame pads (a clear
  circle 7 m across) and 4 approach headings. Every one has open sky to the ceiling, a walkable floor within 3 m, a walking
  route to the rest of the map (no stranded men), and is 15 m or more from the player's start. The Office has marks on the
  ground, the building's roof and the car park roof. A top-down picture of each map with the marks drawn goes to the main agent.
- **1D.** The owner reads and approves the handover and the first orders before anything is voiced. Whitcombe never jokes,
  taunts or is sarcastic in any line (checked by a reader who did not write them). Every new row is after the last existing
  row; no existing row's number or text changes (a test compares against `origin/dev`). Each line is under 110 characters.
- **1E.** Views: the form at 1440x900 dpr 2 and at 1280x720; the box with Whitcombe's face in each of his four tones; the box
  next to the Commander's for comparison. He must read as the Commander's opposite at a glance: still, neat, older.
- **1N.** The whole co-op suite passes (`coop-all.mjs`). Three new proofs: the host accepts and the guest's round counter
  matches on the same wave start; a guest sees the transport and the same number of canopies as the host at three sample
  times, men within 1.5 m; a late joiner in round 12 sees round 12 and Whitcombe's name. No answer in 30 s clocks the team
  out. Overtime adds under 1.5 kB a second per guest in a round 15 fight.

### Stage 2: the smarter squads (central)

Starts when 1B is merged, because both touch the squad's files. Runs beside stage 3.

| Piece | Team | Builder | Size | Owns |
|---|---|---|---|---|
| **2A The measuring kit** | Code | ChatGPT (logic) | M | `tools/scripts/tactics-bench.ts` and its bots. Built first, and never by the agent that builds 2C |
| **2B Cover that knows what it is made of** | Code | Opus `high` | S–M | `outpost/cover.ts`; the "came through a wall" mark on a hit |
| **2C The platoon leader and the squad drills** | Code | Opus `high` (Fable if the owner says yes) | L | A new `outpost/platoon/`, `planner.ts`, `squad.ts`. One agent for both, because they only work together |
| **2D Tactics on the net** | Code (writing) | Opus `high` (the net writer) | M | About 150 rows: orders by task and place, answers, the habit calls in each of the four trooper voices, the leader down |
| **2N Co-op** | Code | ChatGPT | S | A check, mostly: the brain is the host's. Each player is herded by their own notebook; lines reach guests |

- **Before 2C writes code** it sends Fable a one-page design note (how tasks are chosen, how the ways out are found, how the
  open way is picked) for a short critique. Fable reviews the diff before merge.
- **2A's finish line:** bots that camp, run, strafe, rush with a sword, use the flamethrower, shoot through walls and snipe;
  every measure in section 2.4's table printed as one line a run; a baseline at round 10 on both maps over 5 seeds each,
  written down; two runs of one seed give the same numbers.
- **2B's finish line:** every cover spot knows thin or thick in each direction. It agrees with a hand-checked list of 20
  spots a map (Office dividers, glass and plasterboard thin; concrete thick). It agrees with what really happens: of 10 thin
  and 10 thick spots a map, a round that should pass does pass, and none passes thick. Adds 0.5 s or less to a map's load.
- **2C's finish line is section 2.4's table**, run by Sol on 2A's kit, on both maps, 5 seeds each, at rounds 15 and 25.
  Every target met on the median. Plus: no order is said that does not happen (0 of 200); rounds 1 to 10 unchanged; the
  whole suite passes; frame time at 34 men no worse than stage 1's by more than 1 ms.
- **2D's finish line:** every order the platoon can give has a line, and every habit call has one in each of the four
  voices. In a bot run of two rounds the player's log shows an order, an answer, a habit call and a cut-off order.
- **2N's finish line:** a proof with two players in different rooms: each is blocked and herded by the squads fighting them,
  and the guest reads the same orders the host does. The co-op suite passes.

### Stage 3: the first six troops

Each troop is its own agent from first shape to polish. Troop agents do not edit the squad brain's files (`squad.ts`,
`planner.ts`, `cover.ts`); they ask the main agent for a hook.

| Piece | Team | Builder | Size |
|---|---|---|---|
| **3A Flame Trooper** | Visual | Neon `high` | M |
| **3B Morale Officer** | Visual | Opus `medium` | S |
| **3C Optic** | Visual | Opus `high` | S |
| **3D Linked Pair** | Visual | Opus `medium` | S–M |
| **3E Weapons Team** | Code, with a look check | Opus `high` | M |
| **3F Item 9** | Visual | Neon `high` | M |
| **3W Net writer** | Code (writing) | Opus `high` | M |
| **3N Co-op for troops** | Code | ChatGPT | M |

**Finish line every troop shares:**
1. One sheet in the troop table: the round it starts, how many alive, its job in a squad. It appears only from round 11.
2. A lab button that spawns it on the Test Range, and a Vitest test beside its code.
3. Its rule works as written in section 3, proved by a number (below).
4. Its three layers of talk exist: at least 12 lines of his own, 8 squad lines about him, 4 exchanges with Whitcombe or the
   platoon leader, and one line written to be cut off. A bot run shows at least one of each within two rounds.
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
| Item 9 | Five parts with the health and states in section 3, each shown by its light with no HUD bar. The core takes no damage until one limb is destroyed (0 in 100 hits). The shield stops a rocket from the front and is down for 4 s after. The leap covers 12 m. Over 200 simulated runs of rounds 15 to 30 he appears 3 to 4 times a run on average, never twice in a round, never on a machine or boss round. A bot with the round 15 shop kit kills him in 12 to 30 s; a bot that only shoots his chest does not kill him in 60 s. No slow motion |

- **3W, the net writer,** is the only agent that edits `chatter/lines.json` and Whitcombe's lines during stages 2 to 4. Other
  agents hand it their lines as a list; it appends them in one pass, after the rows of the jobs running now, and runs the
  append-only test. It also builds the bubble styles and Whitcombe's place on the net.
- **3N:** every troop has a proof with a host and a guest picture pair; the whole co-op suite passes.

### Stage 4: the two bosses

Needs stage 2 (the squads herd the player to the Frame and hold doors for the Provost) and 1C's Frame pads.

| Piece | Team | Builder | Size |
|---|---|---|---|
| **4A The captured Frame and W.O. Rook** | Visual, hero | Neon `high` | L |
| **4B The Provost Marshal** | Visual, hero | Neon `high`, from a move sheet Fable writes (Fable builds if the owner says yes) | L |
| **4W Their lines** | Code (writing) | The net writer | S |
| **4N Co-op for bosses** | Code | ChatGPT | M |

- **4A's finish line.** Arrives on round 18 by a jet landing on a Frame pad 25 m or more from any player, with a ground ring
  for 3 s. Hull 4,500 with the six parts and their health in section 2.8; at most 5 % a hit. Weapon damage as the table.
  A bot standing still in the open dies within 5 s; a bot that moves between cover every 3 s survives 60 s in 12 of 20 runs;
  no single hit does more than 80. Over a 5-minute run on each map it is never inside a wall (0 frames) and never stands off
  a pad. It has a line of fire to the player for 30 % or more of the fight on both maps, and jumps within 20 s whenever it
  has had none for 8 s. On the Kill House, of 100 sample spots, the player is hidden from it only within 2.5 m of a wall on
  its side or under a deck. At hull 0 the canopy blows and Rook is on foot within 2.0 s; killing or capturing her ends the
  round's boss and pays as stated. A bot with the round 18 shop kit finishes in 90 to 180 s; a bot with only the starting
  guns finishes inside 6 minutes. Slow motion plays on Rook's end only. Under 3 ms a frame extra.
- **4A's views:** from inside a Kill House room looking up at it over the wall; from a catwalk at cockpit level at 15 m;
  from the yard at 30 m; straight above; from the Office plaza at 40 m; from the open office window with it kneeling
  outside; a close-up of the army paint and stores number at dpr 2. Motion sheets of each of the four attacks, the kneel,
  and the canopy blowing with Rook climbing out. A video of one whole fight on each map.
- **4B's finish line.** Arrives on round 24 on foot through a gate with his detail of six. 1.95 m tall. Three segments of
  2,000, at most 4 % a hit, a 2 s stagger at each break. Every move has the numbers and the tell in section 2.8, and no tell
  is shorter than 0.5 s. A bot that side-steps on each tell avoids 8 of 10 cuff shots; a bot that never dodges is dead within
  60 s; a bot with the round 24 shop kit that dodges finishes in 120 to 240 s. The cuffs break on two melee presses in 100 of
  100 tries. Never two things taken within 3 s (0 in a 10-minute run). The lift takes the player 25 m up and puts him down
  alive at a marked spot 15 m or more away, with the camera never inside a wall. The two drones in the second segment make a
  pass every 9 s each with the line shown 1.2 s ahead, and die to 60 damage. **A written check, by a reader who did not build
  him, that no move, body or phase matches the Juggernaut, the Titan or TIAMAT.** Under 2 ms a frame extra.
- **4B's views:** front, three-quarter, side, back, from above; beside a trooper for scale; close-ups of the coat, the
  launcher and the baton at dpr 2; at 9 m and 25 m in the Kill House. Motion sheets: the baton combo, the cuff shot and reel,
  the confiscation, a drone pass, the line swing, each segment change, and the snatch twice (from the player's own eyes, and
  from 30 m to the side). Videos with sound of each move and of one whole fight.
- **4N's finish line.** A guest sees the Frame's parts break in step with the host (within 0.3 s) and the same pose within
  1 m. A cuffed guest is cuffed on both screens for the same time within 0.2 s; a friend shooting the line frees them. In
  both fights the death slows the world **with the notice on every screen** naming who did it, and without it no slow motion
  starts (checked on host and guest). The co-op suite passes.

### Stage 5: strikes on the player, with the Air Liaison

| Piece | Team | Builder | Size |
|---|---|---|---|
| **5A Strikes and the Air Liaison** | Visual | Opus `high` | L |
| **5N Co-op** | Code | ChatGPT | S |

- **Finish line:** the four strikes with the numbers in section 2.5. The warning is never shorter than the table's (100 of
  100 measured). **Nobody under a roof is ever hurt** (0 in 200). A bot standing still in the middle takes 80 damage or
  dies; a bot that runs out when the mark appears takes 20 or less in 95 of 100. With the Liaison dead the spread is 12 m or
  more and every third strike is cancelled. Never two marks on one player within 3 s before round 24. None on a machine or
  boss round. A stick of bombs costs under 2 ms on its worst frame and stays inside the particle cap. Co-op: a guest sees
  the same mark in the same place within 0.2 s, and is hurt by the host's count only.
- **Views:** for each strike, on the Kill House yard and the Office plaza: from the player's eye in the middle of the mark
  looking at where it comes from; from the eye 15 m to the side; from 40 m straight above; and on the Office from inside
  the lobby looking out. Each as a motion sheet, plus one video with sound (`tools/clip.mjs`) per strike.

### Stage 6: the helicopter and the jets

| Piece | Team | Builder | Size |
|---|---|---|---|
| **6A Machine rounds, helicopter, jets** | Code, with a look check | Opus `high` | L |
| **6N Co-op** | Code | ChatGPT | S |

- **Finish line:** the helicopter appears within 10 s of round 14 starting and goes home at 150 s; the round clears without
  it. Jets: two, up to 6 passes each, 12 to 18 s apart, in the player's view for 2.5 s or more a pass from the middle of
  either map, 10 degrees or more above the horizon. The Quiver locks on 9 of 10 passes in a bot test. A bot with only the
  starting guns still clears rounds 14 and 17. The AA Sentry fires on both. A wreck never lands within 8 m of a player.
  After 14 wrecks every gate still has a walking route to the middle of the map.
- **Views:** a pass from the player's eye in the Kill House court and the Office plaza; the helicopter at 40 m and 15 m;
  a shoot-down, as motion sheets and video.

### Stage 7: the tank, by parachute

| Piece | Team | Builder | Size |
|---|---|---|---|
| **7A The tank drop** | Visual, hero | Neon `high` | L |
| **7N Co-op** | Code | ChatGPT | S |

- **Finish line:** plane heard 4 s before; 9 s under three canopies, each 9 m across on 12 m lines, over a pallet 4.2 x 8.8 m;
  the ground mark from the moment the pallet leaves. One, two, three canopies shot give the three outcomes in section 2.7.
  Landing: 220 damage in 7 m to everything. It fights 2.5 s after landing and does not drive. On the Office it lands on the
  car park roof pad facing the building, and its gun can reach the upstairs east windows and any plaza point 14 m or more
  from the car park. The feed and the radio lines play. Co-op: the pallet on a guest is within 1 m of the host's.
- **Views:** from the plaza 40 m from the pad; from the open office window across the gap; side-on at pad level for the
  landing; straight above; a three-quarter close-up at 6 m of the tank under its fallen canopies at dpr 2; from the Kill
  House yard. A motion sheet from the plane's entry to the canopies being cut, and a video.

### Stage 8 and after: troop batches 2, 3, 4

Same shape as stage 3: one agent a troop, the net writer, a co-op piece. Batch 4 only with the owner's go for each troop.

### What hands off to what

| From | To | The contract |
|---|---|---|
| Stage 0 | Everyone | `plan.ts`: the round table, the troop sheets, the bosses, the tactics numbers, the marks type, the events. Nobody else edits it without the main agent |
| 1A | 1B | `waves.enterOvertime()` is called once when the form is accepted. 1B provides it; 1A calls it |
| 1B | 1A | `overtime:round` is raised each round with the round number and whether it is a machine or boss round |
| 1C | 1B, 4A, 5A, 6A, 7A | Marks are read from the map's plan. A builder never hard-codes a position |
| 1B | Stage 3 troops | A troop is one sheet in the table plus its own file. The wave loop asks the table who may come |
| 2A | 2C | The kit is the grader. 2C may read it and may not change it |
| 2B | 2C | A cover spot answers "thin or thick, from this direction", and a hit says whether it came through a wall |
| 2C | Squads | The platoon gives a squad a task and a place through `squad.obey`. A squad that cannot do it says no, and no line is said |
| 2C | 4A, 4B | The platoon can be asked to "herd him to this spot" (the Frame's field of fire) and to "hold these doors" (the Provost's detail) |
| Everyone with lines | The net writer | Lines are handed over as a list by concept name. Only the net writer touches the rows file |
| 5A | 1B | The wave loop tells the strikes the round; the strikes ask the squads who the Liaison is |
| Solo pieces | Co-op pieces | A co-op piece starts only when its solo piece is merged to the branch |

**What the co-op host decides and sends**

| The host decides | The host sends |
|---|---|
| Accept or clock out, once, on round 10 | The choice and who made it; the run's end as today |
| The round, its men, which squad comes which way, which marks | The round number and "Overtime" with the wave start; a late joiner gets the round, Whitcombe's name and what was retired |
| The platoon leader's plan, for each player being hunted | Nothing new: the orders travel as chatter rows, and the men move in the existing snapshot |
| Helicopters, door gunner, jets, the tank | Already sent 5 or 10 times a second. New: the canopies and drop plane (path, a seed, each canopy's state), and the pallet's fall |
| Each strike: kind, place, time, seed | One order per strike; the guest draws the same mark and shells from the seed and takes damage only from the host |
| The bosses | The Frame's parts and pose; the Provost's segment and move; who is cuffed, until when, and the drone's pass; the death, with the slow-motion notice |
| Each troop's state | Gear bits and posture on the existing snapshot; the Optic's glow, the pair's link, Item 9's limb lights as small state fields |
| Every line said | As today, by row number |

### The "do not" list

- Do not change anything in rounds 1 to 10. `FINAL_WAVE` stays 10 and now means "the Commander's round".
- Do not touch `lockWave`, lock any ware behind an Overtime round, or sell call-ins.
- Do not offer any way out of Overtime but death.
- Do not give Whitcombe a trap, a trick, a joke, a taunt or a sarcastic line. Do not bring back any retired answer.
- Do not let the radio lie in Overtime: no order is said that does not then happen.
- Do not make men tougher or better shots by round. No spread on bullets; do not touch shotgun spread; there is no sprint.
- Do not spawn anyone out of thin air. Men who arrive never vanish.
- Do not raise the 48-alive cap or let any pool grow without a hard cap.
- Do not let any strike land without its full warning, or hurt anyone under a roof.
- Do not make a round or a boss that needs one particular weapon to finish.
- Do not start slow motion in co-op without the notice. Item 9 and the machines have none.
- Do not build either boss from the Juggernaut's, the Titan's or TIAMAT's body, moves or phases, or from another game's boss.
  Put no real-world names or brands in anything the player reads.
- Do not rewrite the Rooftop, Badlands, Dogfight or Foreclosure code. Use their parts as they are; their tests stay green.
- Do not insert, reorder or renumber chatter rows. Append only, after the jobs running now.
- Do not build fear of fire, sword reactions, grenade-return talk, or anything about flashbangs or eye protection. Those are
  other jobs; use what they ship.
- Do not generate voices before the owner approves the script. Never touch the ElevenLabs key.
- Do not steer a Neon agent mid-task. Stop and restart it with a better brief.
- Do not push. Do not use port 5173. Stage by name through a private index.

---

## 6. CLAUDE.md changes (not made here)

To be applied **when stage 1 is merged**, not before, so the file never says something is in the game that is not. The
sentences about smarter squads and bosses are added when stages 2 and 4 are merged.

**In "What it is",** replace `Endless Humans (id \`outpost\`, ends at round 10)` with:

> Endless Humans (id `outpost`: the Commander dies on round 10, then optional endless Overtime)

**In "Game facts — never get these wrong",** replace the bullet that begins "Endless Humans is not endless" with:

> - **Endless Humans has two parts.** Rounds 1 to 10 are the Commander's: he comes down himself on round 10
>   (`FINAL_WAVE = 10`, `src/enemies/commander/adaptations.ts`) and killing him fulfils the contract. The player is then
>   offered **Overtime** once (accept, or clock out with the win). From round 11 General Whitcombe of Theatre Command runs
>   the humans and the mode is truly endless (`src/enemies/outpost/overtime/`, `docs/notes/overtime.md`); **after accepting,
>   death is the only way out.** **Every unlock must still land by the break after wave 9:** `lockWave()` in
>   `src/contracts/shop/data.ts` maps a ware's wave to `min(FINAL_WAVE - 1, ceil(wave / 2))` for contract `outpost`, nothing
>   may be locked behind an Overtime round, and call-ins are never sold. **Overtime never makes men tougher or better shots:**
>   it gets harder by numbers, training, tactics, new troop types, ways in and the sky, and nobody arrives out of thin air
>   (gate, rope or parachute). **Whitcombe uses no traps or tricks and never jokes;** the Commander's gadgets all retire with
>   him. **In Overtime the radio never lies:** an order the player overhears always happens. Crucible ("Crucible mode" in UI)
>   is truly endless with slower unlocks.

**When stage 4 is merged, add to "Game facts":**

> - **Overtime's two bosses are people:** a pilot in a captured Distraint Frame (W.O. Rook, round 18 and every twelfth
>   after), and the Provost Marshal (round 24 and every twelfth after), who arrests the player with cuffs and a snatch drone.
>   Neither may be rebuilt from the Juggernaut, the Titan or TIAMAT. Item 9, the cyborg, is not a boss: a chance each wave
>   from round 15, no health bar, no slow motion.

**In the codebase map,** add to the `src/enemies/` row: `outpost/overtime/` (rounds 11 on: the wave loop, the troop table,
the bosses, strikes, the tank drop) and `outpost/platoon/` (the platoon leader), with the note `docs/notes/overtime.md`.

**In "Conventions",** add one line under the mod/weapon list:

> **Adding a human troop type:** a sheet in the troop table (`src/enemies/outpost/overtime/`), a lab spawn button, a Vitest
> test, its look on the body, its three layers of talk (his own lines, the squads' lines about him, exchanges with Whitcombe
> or the platoon leader; rows appended to `chatter/lines.json`), a co-op proof row, and its section in `docs/notes/overtime.md`.

---

## 7. Questions for the owner

Only new ones. Building can start on the defaults.

1. **Which boss is the top one?** *Default:* the Provost Marshal is titan tier (round 24), the captured Frame is juggernaut
   tier (round 18), because the hand-built hard boss should be the bigger event and the Frame can come back more often.
2. **The Provost takes things from the player:** the dash for 2 s, the gun in his hands (it lands 6 to 10 m away), and, if
   the cuffs are not broken, the ground under him. Is that the right kind of hard? *Default:* yes, with the limits in
   section 2.8 (never two at once, the cuffs always break, the fall never kills).
3. **Fable as a builder, twice.** Fable would be best for the Provost, because he is an original boss whose worth is in how
   his moves feel; and for the platoon leader, because it is the hardest logic in the project and the owner called it
   central. OK to use Fable for either? *Default:* no to both. Neon `high` builds the Provost from a move sheet Fable
   writes, Opus `high` builds the platoon leader, and Fable reviews both.
4. **Voices for the two bosses.** "Do you have a voice sample for W.O. Rook yet?" and "Do you have a voice sample for the
   Provost Marshal yet?" *Default:* no; they are designed in Breeze from text, by the job already doing Whitcombe and Item 9.
   The platoon leader uses the existing trooper voices.
5. **Stealing the Frame.** Once Rook is out of it, may the player climb into the empty suit for 45 s? *Default:* not in the
   first build; the suit powers down. It can be added later because the Frame's seat already exists.

Decided without asking, easy to change: a boss every sixth round from 18; the pilot can surrender; the platoon leader can be
killed to stop the plan for 20 s; the radio never lies in Overtime; Item 9 from round 15 at 30 %; the Office tank lands on
the car park roof.
