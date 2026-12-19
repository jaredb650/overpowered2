# Elite Troops: the foundation (as built, 2026-12-08)

The base of Endless Humans Overtime's second faction: the eleven units, their guns, the wide shield, the teams and when they
come, what every Elite does, and the seams the later builders plug into. Design: `docs/proposals/elite-troops.md` (its
section 0 holds the owner's later decisions). Code: `src/enemies/outpost/elite/`. Rounds 1 to 10 and other modes are as
they were.

## Who owns what (read before editing)

| File | Owner | What |
|---|---|---|
| `plan.ts` | foundation | Contracts: ids, `ELITES` sheets, `ELITE_GUNS`, `ELITE_SHIELD`, `ELITE_TEAMS`, caps, adaptation ids, radio keys, `isElite()`, `bodyTypeOf()`. Data only. Add numbers of your own in your own file |
| `module.ts` | foundation | The hooks (`EliteModule`, `EliteHost`), `EliteState`, the `elite:*` events |
| `index.ts` | foundation | `EliteSystem` (on `Outpost.elite`): enlisting, teams, `say`, `adapt`, the abandoned last man, calling the modules |
| `weapons.ts`, `units.ts`, `shield.ts`, `body.ts`, `arrival.ts`, `chatter.ts` | foundation | Guns, the rows in `ENEMIES`, the shield's hit surface, barrels and wings, which teams come, the radio keys |
| `tactics.ts` | **tactics builder** | Formations, shelter and fan-out, gap fire, doors, pursuit, VIP escort, adaptations about position |
| `survival.ts` | **survival builder** | Wounded rescue, fire stages and extinguishers, mercy shot, deserters, the lift to normal troops |
| `advisors.ts` | **advisor builder** | The hunt, smoke, vaults, dive-shoot, kick, sidestep, the Advisor who patches his team, team-wiped event |
| `coop.ts` | **co-op builder** | What guests must be told beyond what already crosses |
| `dress.ts` | **models builder** | The look. Placeholder now |

Three builders can work at once because each has a file of its own, and nobody needs to edit `outpost/index.ts`: a module
is a factory `(host: EliteHost) => EliteModule` already listed in `EliteSystem.modules`, in this order: survival, tactics,
advisors, coop. Each also owns its per-man state (`TacticsState`, `SurvivalState`, `AdvisorState`, on `Soldier.elite`).

### The hooks (`module.ts`)

`init`, `reset`, `update(dt, now)`, `spawned(s)`, `teamFormed(team)`, `removed(s)`, `hit(s, damage, result)`,
`killed(s, kill)`, `squadThink(squad, team, now)` (return true: you gave its orders, its own planner is skipped),
`claimCasualty(hurt, now)` (return true: the ordinary rescue leaves him), `behaviours`, `attacks(id)`,
`composeTeam(type, members, round)` (adaptations change who comes), `roundStart`, `roundCleared`.

Everything runs on the machine that decides. Behaviour scores: downed 9, cuffed 8, held 7.5, bolted 6, surrender 5.5,
flee 5, scramble 3.4, selfAid 3.2, aid 3, posted/move 1.4, hold 1.

`EliteHost`: `outpost`, `w`, `soldiers`, `teams`, `round`, `adaptations`, `adapt(id, on)`, `say(soldier, key, force)`.

Events: `elite:spawned`, `elite:team`, `elite:teamWiped`, `elite:abandoned`, `elite:adapt`, `elite:minigun`
(`spinup` / `fire` / `spindown`, for clearing the lane).

### The look (`dress.ts`)

One hook: `dressElite(enemy, id, ctx): EliteRig`, called by `EnemyManager.spawn` on every screen before plates are fitted.
It may swap `enemy.char`, hang gear and set `char.muzzle`; it returns `{ spinner, wings }` (the minigun's barrels, turned
about their local Z; the shield's two wings, pivoting about local Y, left one first). In Endless Humans,
`enemies/overtimePreload.ts` loads one body at a time in the menu, during solo pauses and between waves.
Round 11 gets priority. Late joins, forced Overtime, Sandbox and opening the Lab request the roster immediately.

The placeholder: a normal man's mesh in black with red where it glowed (`ph_elite_*` in `characters/archetypes.ts`, each
its own pool; `ArchetypeDef.base` / `look`, `OP2_ELITE` in `characters/material.ts`), red eyes, shoulder slabs, a long
six-barrel minigun and drum, a belt-fed gun, a wide shield with folding wings, a medic's pack. Flat blocks: replace it.
If you drop the `ph_elite_*` rows, nothing else refers to them but `dress.ts`; the gore fit tables follow `base` by
themselves. Match `ELITE_SHIELD` (the hit surface is measured from his feet, not from your mesh).

## Units

Health is flat (no wave or rank scaling, `EnemyDef.fixedStats`): 3x the round-10 counterpart. Plates are today's 1x size.
Limb and head pools are trimmed to 0.6 of the usual share (`LIMB_TRIM`), about 1.8x a man's, so they still come apart.

| id | Health | Plates | Gun | Damage |
|---|---|---|---|---|
| `elite_trooper` | 372 | 62, 37 | 4-round burst carbine | 8 |
| `elite_smg` | 372 | 37, 25 | 12 rounds at 800 a minute | 4.5 |
| `elite_lmg` | 372 | 62, 37 | enemy Flail: 24 at 800 a minute, 100 box, 2.8 s reload | 4.5 |
| `elite_gunner` | 477 | 80, 48 | auto shotgun, 9 pellets, 14 m, 8 shells | 6 each |
| `elite_brute` | 1377 | 69, 64, 50, 32, 32, 37 | minigun: 0.95 s spin-up, 68 rounds at 1,500 a minute, swings 0.85 rad/s | 4.5 |
| `elite_rocketeer` | 477 | 80, 48 | rocket, 5 m, 1.1 s red laser; back pack bursts (5.5 m, 160) | 50 |
| `elite_sniper` | 372 | 37 (vest) | marksman rifle, 1.5 s laser (last 0.35 s locked) | 62, 88 if you stood 1 s |
| `elite_riot` | 687 | 69 (helmet) | sidearm 3-round bursts; shield bash 22 | 8 |
| `elite_warden` | 372 | 62 | carbine, 3 rounds (the Corpsman) | 7.5 |
| `elite_flamer` | 372 | 56, 37 | flame, 11.5 m, burning floor; fireproof; tanks burst (6 m, 150) | 5 a pulse |
| `elite_advisor` | 500 | 43, 31 | suppressed carbine, 9 rounds at 920 a minute | 6 |

**No spread.** Every round of a burst leaves along the line the gun is held on; the shooter's error is picked once a burst
(`weapons.ts` `pickError`), and the minigun has none. Only the shotgun's pellets spread.

**Harrow body shots to kill** (measured on the Test Range): Rifleman, SMG, LMG, Marksman, Corpsman, Pyrotech 8; Breacher,
Ordnance 9; Advisor 10; Heavy Gunner 24. The minigun takes a standing player from 100 to 10 in 0.75 s.

**What is different from a normal man's wounds** (`wounds/index.ts` `takePlaced`): a head or heart hit is not death by
itself, and a lung wound starts no clock: his health decides. Neck, spine, pelvis and huge hits act as usual. Once his
health is gone he stumbles like any man, and the next solid hit finishes him.

## What every Elite does

- No Dread, no morale at all, no fear of fire or the flamethrower: `scare`, `collapse` and the morale tick skip him.
- Keeps fighting while alight (fire stages are `survival.ts`'s). The Pyrotech takes no ordinary fire.
- Reduced pain (`reactions.ts` `CYBER`: pain 0.2, up in 1.4 s) and 0.4 of a hit's aim spoil.
- Never runs. **The one surrender:** the last enemy of a wave, nobody coming, and he is under 35% health, has no gun, or
  has been in the player's sight 4 s alone. Prisoner controls are the usual; the drone pays 650. Advisors never.
- Shot on his knees, he stays on them. No fake surrender, no rearming.
- Squads: Elites never share a squad with the garrison, and Advisors only with Advisors. A garrison Platoon Leader is never
  an Elite, but the platoon still gives Elite squads orders until `tactics.ts` takes them (`squadThink`).
- A kill pays 60 over the ordinary 30 (`ELITE_KILL_BONUS`) and scores 300 to 1000.

## The wide shield

2.2 m across (a 1.2 m middle and two wings raked back 30 degrees), 0.42 to 1.92 m above his feet, with a firing port on his
gun side. `shield.ts` `shieldRay` is a second hit surface in `EnemyManager.rayEnemy`: a round meeting it before his body is
a hit on his front, so every `shieldRules.ts` counter works unchanged (strain to shatter is 140, not 100). Rounds that
pierce shields (`piercesShields`) skip it and go on to whoever is behind. Wings fold when the way (sideways rays where he
stands and 1.1 m ahead) is under 2.6 m; each screen folds its own. Three can shelter (`ELITE_SHIELD.shelter`); putting
them there is `tactics.ts`'s work.

Checked in game (`tools/scripts/elite-shield.mjs`): 20 Harrow rounds aimed at a man behind it hurt nobody, a piercing ray
reaches him, a direct explosive hit shatters it, and it folds in a 2.4 m Office door.

## Teams and arrival

Every team but the Advisors has one Corpsman; the room clearers have three shotguns.

| Team | Men |
|---|---|
| Phalanx (6) | Rifleman, Bulwark, Breacher, SMG, Machine Gunner (from round 15 maybe the Heavy Gunner), Corpsman |
| Breach and Flush (6) | Bulwark, 3 Breachers, Pyrotech, Corpsman |
| Blitz (5) | Rifleman, 2 SMG, Machine Gunner, Corpsman |
| Hammer and Anvil (6) | Rifleman, Heavy Gunner, Ordnance, Marksman, Machine Gunner, Corpsman |
| VIP Escort (5) | Bulwark, Breacher, SMG, Machine Gunner, Corpsman |
| Advisors (3 or 4) | Advisors only |

`arrival.ts` `eliteRound(n, men)`: 11 one Phalanx (cap 6 alive); 12-13 Phalanx and an Escort or Blitz (10); 14 one of those
(5); 15 Hammer and Breach (12); 16-18 two teams (15); 19-24 three (16, then 18 from 22); 25 on about half the round (18);
boss rounds one Escort (5). Advisors on 16 and every third round (never a boss round), three, four from 22, mid-round.
Their men are part of the round's men, each team one squad by gate, rope or canopy (`overtime/compose.ts`, `loop.ts`), held
back while the Elite cap or the 48 bodies have no room.

## Radio

`say(soldier, key)` (`Comms.sayElite`): the lines of the speaker's own voice for that key (`chatter/elite.ts`
`eliteLineRows`), through the squad's turn, the feed, the recording and the pain cut. A squad leader speaks as `el1`
(an Advisor always `el4`). A garrison call an Elite's squad brain makes is turned into the Elite key for the same moment
(`chatter.ts` `ELITE_FOR`) or dropped. Said by the foundation: spot, order, formationHold, fanOut, gapFire, flank, cutOff,
shieldDown, comradeDown, rescueGo, painSelf, reload, grenadeOut, grenadeIn, lastAlive, questioned, killPlayer, and the
adapt line when a module calls `adapt`. The rest wait for their builders.

## Lab

Dev panel, "ELITE TROOPS": eleven unit buttons (pick, then Spawn), six team buttons and a "Learnt" toggle for each habit
they adapt to (formations and habits as built: `docs/notes/elite-tactics.md`). In Endless Humans a team comes as one
squad; on the Test Range they stand and fight with no squad.

Probes: `tools/scripts/elite-smoke.mjs` (all eleven), `elite-arrival.mjs` (round 11), `elite-shield.mjs`,
`elite-team-shot.mjs`, `elite-minigun-clip.mjs`, `coop-elite.mjs` (a guest builds the same bodies and plays their attacks).
Playing whole rounds against them: `docs/notes/elite-play.md`.

## Not built here

Formations and shelter, rescue, fire stages and extinguishers, mercy shot, deserter hunting, the lift to normal troops, VIP
escort behaviour, Advisor moves and the Advisor medic, the team-wiped event's three beats, the adaptations' triggers and
answers, Elite versions of the Overtime specialists (built since: `docs/notes/elite-specialists.md`), and the real models.
Until they land an Elite squad fights with the Outpost's own squad brain.

Known limits: a far or severed placeholder piece may show the normal man's colours; the shield's shards are the small riot
shield's; a dead Bulwark's shield does not block; splash from an explosion is not blocked for men behind the shield.
