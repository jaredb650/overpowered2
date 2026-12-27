# Contracts, sonar and the comms feed

`src/contracts/`. Section 15 of DESIGN.md is the source of truth. `createContracts(ctx)` from `index.ts`, on `ctx.contracts`.

| File | What it is |
|---|---|
| `data.ts` | `CONTRACTS`, the Council's copy, `SONAR`. No three.js, so anything can read it |
| `select.ts` | `ACTIVE`: which contract and map this page runs. The URL rules, and the route to another contract |
| `scores.ts` | One high score per contract in localStorage |
| `sonar.ts` | Key T's Sonar brain chip: cooldown, ping, reveal |
| `chips.ts` | Key T's brain chips: the slots, tap and hold, Thermal, Focus, the HUD badge |
| `rewards.ts` | The back-shot bonus |
| `index.ts` | The system: `def`, `sonar`, frame update, reset |

## Adding a society

Add a row to `CONTRACTS`: map, faction, wave source, AI rule set, wound rules, rewards, briefing, score key. The menu, the high score table, the map choice and the URL all follow from the row: a row with a `mission` lands under Play / Campaign, any other under Play / Survival on its map. A survival row on a map the menu has not listed also needs that map in `SURVIVAL_MAPS` (`ui/screens/mainmenu.ts`), and `mainmenu.test.ts` says so. `ContractId` needs the new id, and a new rule set needs its id added to the union it belongs to. Nothing else in this folder changes.

**A mode on another map.** `alsoOn` lists maps a contract also plays on, each with its own notice: the Crucible and Endless Humans both have
`office`. The rules, shop, starting guns, waves and AI stay the contract's own; `ACTIVE.ranked` is true there, and the record is kept apart
under `scoreKey` plus the map (`scores.ts`, `scoreKeyOf`). The menu lists the mode under each of its maps and `contractSearch` carries the map.
Co-op's `Match` carries one of `COOP_MAPS` the same way. `contracts/office.test.ts` holds all of this.

## Reading the contract

```ts
import { ACTIVE } from '../contracts/select';   // from anywhere, at any time, including before systems exist
ACTIVE.def.ai === 'outpost';                    // also .waves, .wounds, .faction, .rewards
ctx.contracts.def;                              // the same row, from a system
ACTIVE.ranked;                                  // false on a map the contract does not own
```

`waves`, `ai` and `wounds` are ids. This folder does not implement them: the enemy systems choose their behaviour from them. The Crucible's row has to keep meaning exactly what the game did before contracts: `swarm`, `swarm`, `limbs`, and a back-shot multiplier of 1.

## URLs

| URL | Contract | Map | Scores |
|---|---|---|---|
| `/` | The Crucible | Crucible | Kept |
| `/?contract=campaign` | The Campaign: the Outpost mission | Outpost | Kept |
| `/?map=outpost` | The Campaign: nothing else plays there until it is beaten | Outpost | Kept |
| `/?contract=outpost` | Endless Humans. The id is older than the campaign | Kill House | Kept |
| `/?map=killhouse` | Endless Humans: the contract that plays there | Kill House | Kept |
| `/?map=crucible` | The Crucible | Crucible | Kept |
| `/?map=range` | The Crucible's rules. No contract owns it | Test Range | Not kept |
| `/?contract=defense` | Outpost Defense: the economy, shops and loadout. On the Test Range until the fort map lands | Test Range | Kept |
| `/?contract=crucible&map=killhouse` | The Crucible's rules | Kill House | Not kept |
| `/?map=office` | The Crucible: the first contract that also plays there | Office | Kept, its own |
| `/?contract=outpost&map=office` | Endless Humans | Office | Kept, its own |

`/` is always the default contract. There is no remembered choice, so the URL is the only state and a sandbox can never open on the wrong map.

## Starting weapons

One weapon per number key at spawn. Purchases and pickups may add another member later: cycling a key still works, and the lab's
**Give all weapons** button and explicit **Arsenal** cheat still grant every weapon in play. These are not restrictions on inventory.

The inventory below records the old starts at `9345e6c`, before this change; the source locations are from that revision.

| Mode | Before | Now | Original source |
|---|---|---|---|
| The Outpost campaign | SMG, Sword; no grenades | Unchanged | `src/campaign/missions/outpost.ts:19`, deployed by `src/campaign/host.ts:492` |
| Foreclosure campaign | SMG, pump Shotgun, Sword; 2 grenades | Unchanged | `src/campaign/missions/foreclosure.ts:23` |
| The Crucible | SMG + Harrow (1), Shotgun + Thresher (2), Rocket + Quiver (3), Sabot (4), Sword (5) | SMG (1), pump Shotgun (2), Sword (5), Rivet (6) | `src/weapons/data.ts:525`, `src/weapons/Weapons.ts:223` and `:282` |
| Endless Humans (`outpost`) | The same eight-weapon survival kit | Harrow (1), pump Shotgun (2), Sword (5), Rivet (6) | The same shared weapon constructor/reset |
| Outpost Defense | Loadout-screen primary + secondary + Sword; defaults Harrow, Rivet, Sword | Unchanged; selection additionally rejects shared number keys | `src/contracts/defense/data.ts:103`, `src/contracts/defense/index.ts:387` |
| Test Range (`?map=range`) | Every weapon in play: the range enabled Arsenal by default | The selected contract's small survival kit; Arsenal off on a fresh range | `src/lab/settings.ts:36`, `src/lab/index.ts:145` and `:149` |
| Mission development stub (`?mission=stub`) | SMG, Sword; no grenades | Unchanged | `src/campaign/missions/stub.ts:21` |
| Unranked map overrides / no mission | Shared survival kit before mission or Defense deployment | The selected contract's small survival kit; default SMG, Shotgun, Rivet, Sword | `src/weapons/Weapons.ts:223`, `src/contracts/select.ts:35` |

`contracts/loadouts.ts` chooses **one** key-1 gun, deterministically: SMG in the Crucible, Harrow in Endless Humans. The Gimlet is
the early alternative for sale (450, after wave 1), not a second issued gun. The gun in hand on construction and reset is that
mode's primary, so Endless Humans does not start holding an unowned SMG. `?families=0` hides the Harrow and Rivet: that legacy
page instead issues the SMG and Judge, still one per key. `?slot4=old` changes key 4's order, not the starting kit, and never
adds either heavy weapon. A range with an explicitly saved Arsenal setting still honours that cheat.

Campaign scripts keep their weapons and grenade counts. The Outpost's wreck still supplies its Rocket mid-mission, its shotgun
and armoury racks still work, and its checkpoint kits still promise the next fight's required weapon. Foreclosure's later quay/deck
checkpoint kits now carry the Thresher **instead of** also spawning with the pump; its live pickup can still add the Thresher to
an existing inventory. Mission validation permits a checkpoint to substitute another guaranteed pickup on the same key, but
still rejects losing a key's weapon without an earned replacement. The mission-1 arrival sequence is untouched.

Defense's screen remains authoritative: one paid primary, one paid pistol, the free Sword, no explosives at deployment. Every
accepted primary/secondary pairing is tested against the weapons' actual number keys. Its prices and budget do not change.
The `?sandbox=` pages are diagnostic fixtures, not deployable contracts: UI/progression mocks and scripted firing scenarios may
deliberately own many guns. The explicit live firing harness remains available for weapon testing.

With `?shop=0`, caches still skip guns already owned. Their existing order is kept and the SMG/Harrow/Gimlet alternatives,
Thresher, Rocket, Sabot and Quiver are appended, so removing issue never removes access. Hidden legacy-family weapons are
filtered out. `contracts/loadouts.test.ts` checks every contract, every mission checkpoint, every accepted Defense pairing,
both survival shops' issue sets, every purchase's wave gate and complete cache coverage.

## Outpost Defense

`src/contracts/defense/`, pieces 5, 7 and 8 of `docs/proposals/outpost-defense.md`. The contract row `defense` (`economy: true`, `map: 'fort'`)
under Endless Humans: its AI and wounds on the fort (`docs/notes/fort.md`), with its own wave director, credits, a loadout screen, three shops,
breaks and the player's mortar teams. Locked with Endless Humans until the campaign is beaten
(`?unlock=1`, or the dev server, opens it).

| File | Job |
|---|---|
| `defense/data.ts` | Every number: `ECONOMY` (budget, pay, breaks, squad cap, repair time), `WEAPON_PRICES`, `ALLY_PRICES`, `CALLIN_PRICES`, `MOUNT_PRICES`, `REPAIR_PRICES`, `STIM_PRICE`, `SHOPS` (health, rebuild) |
| `defense/economy.ts` | Pure rules over a `ShopView` snapshot: `offers(shop, view)` with each row's price and why it is shut, `checkLoadout`, `ShopState` |
| `defense/index.ts` | `Defense` on `ctx.contracts.defense`: credits, the counters in the world and E, buying, the break hook, shop loss, `window.__defense` and a DEFENSE lab section |
| `ui/screens/loadout.ts`, `ui/screens/shop.ts` | The two menus, on the settings sheet's rail and rows |
| `defense/waves.ts` | The wave plan as data: `planWave(wave)`, the boss order, `previewLine`, `DIRECTOR` (alive cap, men a wave, breaks) |
| `defense/director.ts` | `DefenseDirector`, `ctx.waves` on the fort: feeds squads from the fence, trucks and tanks up the lanes, helicopters, bosses, bombers |
| `defense/siege.ts` | What every attacker does: assault, sappers and their charges, engineers' sandbags and jump pads, enemy mortar teams, bosses at the walls, shop raids |
| `defense/field.ts` | The rules as arithmetic: rings and depth, `SATCHEL` and `satchelBlast`, `MortarCrew`, `pickMortarTarget` |
| `defense/shells.ts` | Mortar rounds in the air for both sides: thump, arc with a smoke trail, whistle, floor ring, landing |
| `defense/teams.ts` | The player's mortar teams (piece 8) |
| `defense/repair.ts` | `HandRepair`: boarding up walls and gates by hand, hold E, paid per stage |
| `defense/garrison.ts` | `Garrison`: who defends what. Moves allies' posts to the wave's fronts, the breach and the next ring in; puts gunners on their guns |
| `defense/keepers.ts` | `Keepers`: a shopkeeper behind each counter |
| `ui/hud/defense.ts` | Credits, the next wave's line in a break with `L: START NOW`, the three shops (red while lost), under the wave plate; the progress ring under the crosshair while boarding up |

**Start it.** `/?contract=defense` (or `/?map=fort`), or Play / Survival / Outpost / Outpost Defense on the menu: the fort. `?contract=defense&map=range` is the old
Test Range stand-in (counters behind the spawn, Endless Humans' squads as waves, no mortar posts); a bare `?map=range` stays the lab's.

**How to play it.** Pick a primary and a secondary, deploy, and use the 20 s break: the Barracks is in the outer ring's south band, the
Armoury in the middle ring's north band, the Infirmary in the core's north-west corner; the minimap shows each as a lettered tile in its
colour (B, A, I; grey while lost; held on the rim when off the map, so it points the way), and every ally as a cyan dot (amber while down).
You start with a free garrison, `ECONOMY.startRiflemen` (6, two squads of three), already on six of the outer ring's twelve rifleman posts,
every other one (`startPosts`), so each side has two or one; on the range stand-in they stand in a 10 m ring round the rally point, facing
out. They are ordinary allies (E, revive, death) and count toward the squad cap. Walk in and press E at the counter. Hires gather
outside the Barracks door and walk to a post of their type (`FORT_POSTS`; riot police to `FORT_BREACH_POINTS`, and to any breach as it
opens). The break line says what the next wave brings; **L** starts it now (its countdown drops to 3 s). Hold the walls from the catwalks,
shoot the men with charges before they reach the wall, kill mortar crews in the field pits (a red `MORTAR` marker hangs over a manned one),
blow engineers' sandbags and jump pads, and repair walls from the Barracks between fights.

**Flow.** A new run opens the loadout over a paused game. Deploy arms the player (`weapons.setLoadout([primary, secondary, 'knife'], 0)`),
the budget left becomes credits, and the first break (20 s) starts. Walk up to a counter (2.6 m) and press E: the run pauses under its menu.
Enter or a click buys, Esc, E or Close goes back. A shop menu pauses the world, so shopping under fire costs the walk, not the clock.

**Credits.** `killPay`: 10 a kill, 15 a head, the player's and his call-ins'; an ally's pay nothing. `wavePay`: 125 + 25 per wave number when
a wave clears. Budget 1,600: the Harrow and the Rivet leave 300. Killing everything in waves 1 to 3 leaves 1,125, short of the rocketeer at
1,200; wave 4 takes it to about 1,490 (Q4; `economy.test.ts`).

| Shop | Sells | Lost means |
|---|---|---|
| Barracks | Rifleman 250, machine gunner 500, shotgunner 500, riot 750, medic 750, sniper 1,100, rocketeer 1,200; mortar team 1,200, one a mortar post (4 on the fort, outside the squad cap). Squad cap 20 with the free six, so 14 more can be hired, up or down, so a dead man frees his place. Repairs: wall 250 and gate 350 a stage, half for a chip, 4 s of work through `Structure.repair`: the work crew, for a wall the player cannot get to | No troops, no crews |
| Armoury | Weapons only in a break (a base brings its family member and is priced for both). Ammunition by gun: a box is half the most reserve, 50 to 90 for basic, 200 to 300 specialty, 260 to 450 explosive (the Quiver cheapest). Grenades 150. Mounted gun to level 2 for 700, 3 for 1,600. Call-ins 600 (airstrike) to 8,000 (nuke), any time, not while one is held or rearming | No weapons, special ammo, upgrades or call-ins |
| Infirmary | Stim 150 up to 5. Basic ammo 100: half a reserve for every basic gun | No stims, no resupply |

A lost shop (`damageShop(id, amount)`, `ShopState`, 1,500 health each) sells only its rebuild, in a break: barracks 2,500, armoury 3,000,
infirmary 3,500. Its sign and HUD chip go red and the banner says so. Attackers inside a ring shoot its shop: 10 a second each within 6 m of the
building (`FORT_SHOPS` target box), so four men take a shop in under 40 s.

**What else this contract turns off** (`economy` on the row): combo call-ins (`progression/index.ts` skips `offer`), weapon cache pods and kill
drops, and the wave-end ammo floor (`Weapons.ts`). Every mounted gun goes back to level 1 at a new run.

**The wave hook** (`DefenseWaves` in `defense/index.ts`). Whatever `ctx.waves` is on this contract: Defense reads `wave` and `phase`,
listens to `wave:start` and `wave:clear`, writes `nextWaveIn` once as each break begins, and calls `preview(wave)` and `breakSeconds(wave)`
if they exist. On the fort `createWaves` builds the `DefenseDirector`; on the range stand-in it is Endless Humans' `OutpostWaves`.

**The waves** (`waves.ts`). Humans only, endless. Each band keeps what came before it. Men on foot: 8 on wave 1, 2 more a wave, to 64,
fed through the fence 20 alive at most (`DIRECTOR.aliveCap`, under the game's 48); their health climbs with the wave (`waveScale`, 8.5% a
wave) and their rank odds with it. One or two sides of the fort early, three from wave 4, all four from 10.

| Wave | Who comes |
|---|---|
| 1 to 3 | Riflemen and shotgunners in squads of 4 or 5. 2, 2 and 3 of the riflemen carry satchel charges |
| 4 to 6 | Plus enemy mortar teams (1, 1, 2; two men each) and engineers (1, then one more every third wave, to 4) |
| 7 to 9 | Plus a troop truck (5 men) and a scout car (2) up the lanes, more later; rocketeers in the squads |
| 10 on | Plus bombers (2, one more every third wave, to 8), snipers and machine gunners in the squads |
| 5, 10, 15, 20, 25 | Tanks, attack helicopters, the Juggernaut, the Titan, then all four; 60% of a wave's men as escort |
| 30, 35, ... | The order again with one more of each (a second Titan every other round) |

Breaks: 20 s before wave 1, 30 s, 40 s before a boss wave. The break line is `previewLine` (`1 TANK, 12 men on foot, 1 with charges, ...`).

**The siege** (`siege.ts`). The Outpost's squad brain hunts a player it can route to; behind shut gates it stands at the fence. So every
man is in a directed squad and the siege gives each squad, read off its leader: the shop in its ring if it stands, else a way into the next
ring (a breached wall or blown gate, as a point inside it, or an engineer's jump pad), else cover 20 m out from that wall (7 m in a yard),
facing it. A squad with no way in for 30 s hands a rifleman a charge. In the player's ring, within 30 m of him, the squad brain takes over;
further off the siege walks them to cover near him. Routes go through `RouteFinder.find` with a bigger budget (30,000 nodes) and round
the ring's corners a leg at a time; men from trucks and gun seats are taken on as they appear.

- **Satchel charges** (`SATCHEL`): the sapper runs to the nearest standing wall or gate of the next ring (a gate counts 14 m nearer), kneels
  2.2 s, sets the Commander's charge model with its blink and a 5 m red ring on the floor, and runs back. 7 s later it wears the wall
  through `world.objects.damageExplosivesInRadius` (420: a gate in one, a wall stage in each) and blasts anyone there (70, 5 m). Shoot the
  carrier and there is no charge; shoot the charge and it pops early for 42, a chip on the wall.
- **Enemy mortar teams**: two men walk to a free `FORT_MORTARS` pit on their side. Standing still at the pit for 4 s sets up the tube (the
  Commander's model) and hangs `MORTAR` over it; then a salvo of 3 every 11 s, 60% on the player when he is inside the walls, else along
  the walls they face, each round 50 in 6 m with the red ring and the whistle. A crewman moving or knocked off the pit starts the setup
  over (`MortarCrew`); kill both, or blast the tube, and the team is done and its men join the assault.
- **Engineers**: over a damaged wall of the next ring with no pad yet, 5 s of work puts a jump pad 1.5 m out from it; any attacker taking that
  way is thrown onto the rampart (`leapTo`, 0.95 s, 4 m over). Otherwise, out in the field, a sandbag wall (3.2 by 1.15 m, a real collider)
  16 to 26 m out, that squads with no way in take cover behind. Two blasts take a sandbag wall, one a pad; a breach under a pad removes it.
- **Bosses and bombers** keep the swarm's brain. While they have no path to the player a `siege` behaviour walks them to the wall in the
  way: a bomber blows himself up against it (380 to the wall); a Juggernaut beats it for 70 a second, a Titan 140. Tanks drive up a lane to
  the track and shell (their shells count 4 times on walls); helicopters come one at a time from the air spawns and circle the fort.

**The Commander** is built with the Outpost but never asked to compose a wave or brief a break here, and `Person.arm` refuses an economy
contract, so he never comes down in person and nothing can end the run with CONTRACT FULFILLED.

**The radio** (`radio.ts`, on the fort; docs/notes/commander.md, "Outpost Defense: the radio"). His Kill House lines are off here. He threatens
in lines written for the fort (a wave, armour, the helicopter, a charge, a breach, a shop, a repair, his losses), and the Council, as the
player's handler, says what is coming and from which side: `Wave 4. Hostiles massing to the north and east.`, reinforcements by side,
each machine by the side it comes from, bosses, mortars, engineers, charges and breaches by ring and side, shops under attack and lost,
the wave cleared, ten seconds to the next. One speaker at a time; her warnings are never dropped. The player's own men call out on the
comms feed in green: `Breach! Outer wall, north side!`, contact by side, man down, reloading, a shop under attack. Text only: no line has
a recording.

**Boarding up by hand** (`repair.ts`, the owner's playtest: a hole should not be the end). Stand within `ECONOMY.handReach` (2.4 m) of a
damaged or breached wall or gate, from the catwalk or the yard or outside, and **hold E**: `HOLD E BOARD UP WALL +20` hangs over the stretch
nearest you, a ring fills under the crosshair, and each stage takes `handSeconds` (3 s) to the hammering (`stake_hit_wall` over
`impact_concrete`, or `impact_metal` on a gate, with dust). Each stage pays `handPay` (20) as it goes up, with a `+20` floating off the wall;
a chip on a standing wall is half the time and half the pay. A breached wall is two stages: 6 s and 40 credits. Letting go or walking off
starts the stage over; a hit (`player:damaged`) does too, and E has to come up before it counts again. The last stage of a breach waits
(`CLEAR THE GAP`) while anyone stands in it. In a wave and in a break. E goes to a counter, a man in front of the player or a mounted gun
within 2.2 m first; a wall offered takes the held E from the squad's hold gesture (`AllySystem.keyTaken`). A piece the Barracks' crew is
on is theirs. The first wall or gate of a run to wear puts `WALL HIT: HOLD E AT IT TO BOARD UP, +20` on the feed. The Barracks' paid
repair stays as the remote option: a crew on any wall, wherever the player is fighting.

**Men with charges.** Sappers on their way to a wall (`Siege.sappers`, until the charge is set) and every bomber are outlined red through
walls, pulsing (`render.highlight`, the sonar's x-ray: a rim in plain sight, a full silhouette behind cover), carry a blinking red light over
the head that grows with distance so it still reads at the fence, and show on the minimap as a red bomb with a lit fuse, held on the rim
when off the map (`Defense.carriers`, uids).

**Who defends what** (`garrison.ts`, on the fort). Every man the Barracks posts (and the free six) is enlisted with his home post. In a
wave, twice a second: men on the sides the wave comes from (`DefenseDirector.fronts`) hold; a quiet side keeps one rifleman per ring
(`GARRISON.keep`) and the rest of that side's riflemen shift to the threatened side of their ring, spaced along the wall; shotgunners go to
the breach the riot line holds; when four attackers (`GARRISON.overrun`) are inside a ring's yard at once, everyone posted in it falls back
to the nearest post of the next ring in, for the rest of the wave. A machine gunner is posted on the nearest free mounted gun first and
**mans it** (`Ally.mount`, allies.md): aimed at what he sees inside its arc, bursts of 1.4 s, its rounds `ally_emplacement` (unpaid). He
steps aside along the wall while the player is within 2.2 m of the gun's seat, so E takes it, and gets back on after. At a wave's end
everyone goes home.

**Shopkeepers** (`keepers.ts`). A rifleman's body in the allies' kit behind each counter, at the fort's `FORT_SHOPS[].keeper` (or 0.9 m
behind the box on the Test Range): idle, turning to face the player inside 7 m, a nod when something is bought. Not an ally: not in the
squad, not on the minimap, nothing shoots him.

**The shop menus** show the thing on every row (`offerIcon` in `ui/screens/shop.ts`): the gun's silhouette, the same gun with a box of
rounds for its ammunition, a soldier's bust with his trade's mark for each troop type (`troopIcon`), the call-in icons from the HUD, and
icons for the grenade, stims, basic ammo, the mounted gun, walls and gates, a rebuild and the mortar team (`ui/icons.ts`). A row that
cannot be bought is dimmed and says why in amber.

**The player's mortar teams** (`teams.ts`, piece 8). Bought at the Barracks for 1,200, posted at the next free mortar post (four, in the
middle ring's yards): a tube, crates and a cyan beacon, no crew to fight anything. During a wave each fires every 8 to 13 s
(`TEAM_MORTAR`): `pickMortarTarget` weighs every enemy body and ground vehicle out in the field (1 each, 4 for a vehicle, plus the
square of the bodies within 7 m), adds 3.5 m of scatter and pushes the point out to 9 m past the outer wall's line; with nothing out
there a round still lands somewhere in the field. The round thumps out of the tube, climbs on a lit arc with a smoke trail, whistles and
lands as an ally's rocket does: enemies, vehicles, shacks and sandbags, never the player or his men. Its kills are `ally_mortar`, paid
nothing.

**Who is paid** (`paysFor` in `data.ts`): the player's kills and his call-ins'. Not an ally's (`ally_`), including an ally on a mounted gun
(the gun's rounds are `ally_emplacement` whenever the seat is not the player's, `gunSource` in `vehicles/emplacement.ts`) and the mortar
teams; not the enemy's own mortars, mines or charges.

**Dev.** `window.__defense` (`earn(n)`, `skipBreak()`, `startNow()`, `damageShop(id, n)`, `offers(id)`, `buy(id, act)`, `mortars`), the DEFENSE
lab section (+1000, skip break, hit each shop 500), `__op2.ctx.waves.jumpTo(n)` and `.describe()` (with `siege` in it), and
`tools/scripts/defense-live.mjs`:

```
node tools/shot.mjs --url "/?contract=defense&autostart=1" --script tools/scripts/defense-live.mjs --wait 500 --timeout 280 --dpr 2 --w 1440 --h 900 --out tools/out/economy/live.png
DEFENSE_STEP=waves node tools/shot.mjs --url "/?contract=defense&autostart=1" --script tools/scripts/defense-live.mjs --wait 500 --timeout 900 --dpr 2 --w 1440 --h 900 --out tools/out/defense/w.png
```

A private server for long runs: `OP2_NO_HMR=1 npx vite --port <n>`, and `--port <n>` on `shot.mjs`; with HMR on, another agent's edit
reloads the page mid-run. Tests: `src/contracts/defense/director.test.ts` (the plan, charges on a real wall, mortar crews, the Commander,
the early start, who is paid, the player's mortars, boarding up a real wall and stopping on a hit, the carriers marked, the garrison
shifting to the fronts, falling back and manning a gun) and `economy.test.ts`; `src/allies/allies.test.ts` for a man on a gun.
`tools/scripts/defense-board.mjs` photographs the playtest's fixes (`BOARD_STEP=bomber` for the wave alone).

**Verified** (2026-11-14, real Chrome at 1440x900, dpr 2, `defense-live.mjs` on a private server of the commit): the loadout by
keys (Judge picked, 50 left, back to the Rivet, Deploy: 300 credits, Harrow, Rivet and Shiv owned); the 20 s break with the plate's countdown,
the credits and the next-wave line; E at each counter; a rifleman hired (squad 1), an airstrike bought (held, banner READY), a stim (2);
credits 300 + 4,000 - 250 - 600 - 150 = 3,300; in wave 1 every weapon row read `Only in a break`; the infirmary lost (red sign, red chip,
banner) offered only its rebuild, `Only in a break`. Screens in `tools/out/economy/`.

**Garrison and the minimap** (2026-11-14, `defense-garrison.mjs`, dpr 2, 1440x900, the owner's dev server): six riflemen up at deploy,
at (-49, 20), (-13, 51) and the rest round the outer ring; the minimap with B, A and I and the cyan dots (`tools/out/defense2/g-start.png`),
one downed and amber on it (`g-down.png`). Then 14 hired to the cap of 20 (two more refused, `Squad full, 20`) and wave 5 for 45 s in god
mode: `AllySystem.update` median 0.2 ms, p95 1.4 ms, worst 4.2 ms over 2,712 frames; frames median 16.7, p95 16.8 ms (the harness's
60 Hz cap). A light fight: 3 of the 20 shooting at the end, 8 enemies alive.

**Verified, the waves** (2026-11-14, `DEFENSE_STEP=waves`, real Chrome 1440x900 dpr 2, a private no-HMR server; the bot holds the outer
catwalk with an aimbot, health and ammunition topped up, two mortar teams and four allies bought). Wave 1: sappers set charges on the north
wall; one blew a segment to damaged, a second breached it, the rest of the squad went in and shot at the Barracks (smoke run: 83 hits in 20 s).
Wave 4 with nobody shooting back (diagnosis run): squads from the west and south rounded the corners to a breach, raided the Barracks to
nothing in about 35 s, then hunted the player along the yard; the mortar team set up in its pit and fired 6 salvos; the engineer built a
pad over a damaged wall and three sandbag walls. Wave 5 under the bot: 5 men leapt over two pads, the tank drove up the north lane and
shelled, the Barracks fell at about 100 s. Wave 15: the Juggernaut dropped onto the field and walked to the wall; charges and pads kept
coming. The player's two teams fired 94 rounds over the run; none landed inside the walls. Frame cost in wave 5 (10 enemies, 4 allies, the
tank, shells in the air): 307 draw calls, 576k triangles, frames at the harness's 60 Hz cap (median and p95 16.7 ms); wave 15 with 22
enemies: 384 calls, 786k triangles. No console errors. Screens in `tools/out/defense/`.

**Verified, the playtest's fixes** (2026-11-14, `defense-board.mjs`, real Chrome 1440x900 dpr 2, a private no-HMR server of the
working tree, with the fort overhaul half-landed in it). A shopkeeper behind each of the three counters, facing the player
(`tools/out/defense3/b-keeper.png`); the Barracks' and Armoury's menus on E with icons (`b-shop-barracks.png`, `b-shop-armoury.png`); a
breached stretch of the outer north wall boarded up by holding the real E key from the catwalk, two stages, +40 credits, with the prompt,
the ring and the hint (`b-repair-prompt.png`, `b-repair-ring.png`, `b-repair-done.png`); three gunners hired, the outer south-west and
west guns manned after the walk (`b-gun.png`); wave 2 from the east and south moved one of the north side's two riflemen east; a bomber
in the field outlined and lit, with two sappers, on the minimap as red bombs (`w-bomber.png`, `w-bomber-zoom.png`,
`w-minimap-zoom.png`). No console errors.

**Rough.**
- **Nobody has played it, and the prices are first guesses** held to Q3 and Q4 by tests, not by feel. Hand repair's 3 s and 20 credits
  a stage too.
- **The third gunner, posted on the middle ring's west gun, got through the middle gate but stalled at the foot of a stair** the fort
  overhaul is adding (its first route node 1.8 m over him). Recheck once that overhaul is committed.
- **A shop's menu pauses the world.** See the proposal's section on the build.
- **On the Test Range stand-in** the waves are Endless Humans' from the corner spawns, the counters are boxes, and hires share one rally point.
- **Mounted guns are reached through a cast** to the call-in manager's private `emplacements`, as the lab does. A public getter on
  progression would be cleaner.
- **The garrison only moves posts.** Fronts are whole sides; nobody anticipates a wave in the break, and riflemen do not shift between
  rings, only along their own. Overrun is a count of attackers in a yard and lasts the wave.
- **Shopkeepers hold the rifleman's aim pose** (the body is the rifleman's, rifle and all), and have no idle beyond breathing and turning.
- **The siege is tactics by hand.** Squads with no way in sit in cover until a charge, a pad or a 30 s stall gets them moving; engineers'
  sandbags are not in the cover map, and men go behind them by hand. The squad brain's flanks and grenades only come in near the player.
- **Shop raids are tracers and a number.** Men at a shop fire visible rounds at its wall and its health goes down; the building does not
  show wear, and nothing but the HUD chip and the banner says it is lost.
- **Enemy mortars land on allies without hurting them** (allies are hurt only by rounds aimed at them), and the player's mortar crews are
  a tube and a beacon, no men.
- **Bosses beat on a wall standing still**; there is no animation for it, only dust.

## The Crucible's shop

`src/contracts/shop/`, section 10 of `docs/proposals/weapons-update.md`. In every endless survival game but Outpost Defense
(`SHOP_CONTRACTS`: the Crucible and Endless Humans, `crucible` and `outpost`; `SHOP_ON` on their own game, not a mission, the range or a
sandbox; `?shop=0` brings the old cache pickups back) the weapon caches stop and the guns they brought are sold here instead, and the drop pods bring the shop: a **supply pod** every break (`progression/pickups/pods.ts`, supply mode). Outpost Defense's economy, reused: the pay is its `killPay`, `wavePay` and `paysFor`, the menu pauses
the run as its shops do (`Hud.openDefense`), and the HUD's credits are its look (`ui/hud/shop.ts` on its classes).

| File | Job |
|---|---|
| `shop/data.ts` | `SHOP_ON`, `BOSS_PAY`, `WEAPON_WARES` and `MOD_WARES` (price, the wave to clear, the catalogue's line), `SHOP_COPY` |
| `shop/rules.ts` | Pure: `weaponOffers(view)`, `modOffers(view)`, `offerFor`, each row's lock and why it cannot be had |
| `shop/index.ts` | `CrucibleShop` on `ctx.contracts.shop`: credits, the break stretched to `SUPPLY_BREAK`, L, `buy(act)`; `window.__shop` |
| `progression/pickups/pods.ts` | `DropPods` with `supply`: a pod every break, nearer, with a beacon, E at it emits `shop:open`, gone with the break |
| `ui/screens/procurement.ts`, `ui/backdrop/gunstage.ts` | The menu, and the gun turning in a lit studio drawn in place of the world (`Renderer.backdrop`) |

**Reaching it: the supply pod, and only there.** Each wave cleared sends one drop pod (the cache's: the same landing logic and spots,
the 3 s warning ring, the 1.7 s fall, the doors at 1.3 s), amber, called `SHOP POD` on the feed, marked `SHOP` over it and with a money
bag (`shop` in `ui/hud/mapIcons.ts`, as big as the mech's icon) on the minimap and the compass. Its impact still hurts enemies (160 in
7 m) but breaks nothing: `ExplosionSpec.sparesWorld` skips walls, props, barrels, parked vehicles and allied TIAMAT. It passes over spots with less than
1.5 m of clear floor (`SUPPLY.room`) while there is another. A weapon cache still flattens what is under it. The model is its own (`pickups/shopPod.ts`): a kiosk whose
three doors fall as ramps, a counter with a screen behind each (four pages, changing every 2.6 s), goods on the shelf, and a turning SHOP
and money bag sign that rises out of the top. Its worn paint, stencils and stickers are `pickups/shopPodArt.ts`: one 2048x1024 colour sheet and one
of height, roughness and metal, both drawn in code; the hardware wears the Frame's rolled steel. 17 meshes, about 43,000 triangles. Proof: `tools/scripts/shop-pod.mjs`. It comes down with a column of amber light 70 m tall over its spot from the moment it is
called, so the run starts before it lands. It prefers a spot
25 to 110 m from the player (`SUPPLY`), else any. It carries no gun and is not a pickup: once its doors are open, within 4 m, the prompt
`E SHOP` hangs over it and **E** (interact) opens the menu; walking into it does nothing. The break with the shop on is at least
`SUPPLY_BREAK`, 25 s (the rules' own 8 s, 12 before a boss, would end before the pod opens at about 6 s): about 19 s to get there and
shop. Walking there is on the clock; the menu itself pauses the run as Outpost Defense's shops do, and the countdown waits under it.
When the break ends the pod is gone, reached or not, so there is no shop in a wave. **L** (`nextWave`) calls the next wave in early
(its countdown to 3 s), as in Outpost Defense. The HUD shows the credits under the wave plate and, in a break, `Shop: the supply pod, E
at it · L: START NOW`. There is no pod in the 3 s before wave 1, when nothing has been earned.

**The free shop (The Sandbox).** `SHOP_FREE` in `shop/data.ts` (`shopFreeFor(contract)`: `proving_ground` only) is the one switch:
`priceOf(ware)` shows every price as 0 in Procurement, the afford check in `rules.ts` passes (`ShopView.free`), `CrucibleShop.buy`
charges nothing, and a gun sold back pays nothing. The price data is never changed, and every other contract charges as before
(`shop.test.ts`, "the free shop"). There the shop is terminal 1 at the hub (src/proving, `docs/notes/proving-ground.md`), not a supply
pod: `DropPods.onWaveClear` calls none, the HUD hint reads `Shop: terminal 1 at the hub, E at it`, and with waves on standby
Procurement's top line reads `Waves on standby. Everything here is free of charge.`

**Credits.** In the Crucible, 10 a kill, 15 a headshot (Outpost Defense's), a boss 300 more; an ally's or a gift's kill pays nothing. A
wave cleared pays 125 + 25 x wave. Endless Humans pays its own rate (`ENDLESS_PAY` in `shop/data.ts`): 20 a kill, 30 a headshot, 160 x
wave for a wave cleared, so a run that ends at wave 10 goes from a field dressing after wave 1 to a gun of choice by the fifth break
and the Lance within reach by the ninth (`shop/economy.test.ts` walks a decent and a weak player through it). Everything killed in waves 1 and 2 (24 and 28 men, a fifth to the head) is about 900: the Judge (600) or the Harrow
(700, in the Crucible) in the break before wave 3, not the autocannon (`shop.test.ts`). The Rivet is now issued. A new run starts at 0. `ctx.contracts.wallet` is
the page's purse, Outpost Defense's or this one, and a prisoner's bounty goes into it (`enemies/outpost/airlift.ts`, 250 to 450 by
rank, about 300): in Endless Humans that is a capture paying ten kills' worth or more. The swarm never surrenders, so in the Crucible's own game it
only pays where the Crucible's rules are played with prisoners. Outpost Defense keeps its own shops and is not on the list.

| Weapon | Price | After wave | | Mod (its gun) | Price | After wave |
|---|---|---|---|---|---|---|
| Shiv (`?melee=four`) | 250 | 1 | | Suppressor (SMG) | 900 | any |
| Rivet | Issued | 0 | | Red dot sight (Harrow) | 500 | any |
| Judge | 600 | 2 | | Raufoss rounds (Sabot) | 2,400 | 10 |
| Cosh (`?melee=four`) | 300 | 3 | | HP rounds (SMG, Gimlet, Harrow, Rivet, Ultramag, Judge) | 400, 500, 600, 300, 700, 600 | any |
| Autocannon | 1,800 | 4 | | AP rounds (the same six) | the same | 2 |
| Prybar (`?melee=four`) | 450 | 5 | | | | |
| Deuce | 1,400 | 6 | | | | |
| Spade (`?melee=four`) | 500 | 7 | | | | |
| Trommel | 2,600 | 8 | | | | |
| Kiln | 2,200 | 10 | | | | |
| Stakegun | 2,000 | 12 | | | | |
| Ultramag | 1,200 | 4 | | | | |
| Piledriver | 3,200 | 16 | | | | |
| Lance | 4,500 | 18 | | | | |
| SMG | Issued in Crucible; 350 in Endless Humans | 0 / 1 | | | | |
| Harrow | 700 in Crucible; issued in Endless Humans | 2 / 0 | | | | |
| Gimlet | 450 | 1 | | | | |
| Thresher | 1,000 | 3 | | | | |
| Rocket | 1,500 | 4 | | | | |
| Sabot | 1,800 | 6 | | | | |
| Quiver | 2,400 | 8 | | | | |
| Pump Shotgun, Sword | Issued in both | 0 | | | | |

**Resupply** (`SUPPLY_WARES`, 2026-11-17): three rows at the head of the Weapons page, bought as often as wanted between waves and
shut (`Full`) while they would do nothing. **Ammunition** 250: every carried gun's reserve to full. **Field dressing** 150: health to
full (regeneration gets there too, slower). **Armour plate** 300: 100 armour, up to the player's 200, the pickups' armour (two thirds
of every hit, reset with the player). Priced against a break's pay (about 550 after wave 3, 700 after 5, 1,000 after 10). In co-op
each player buys at their own pod, and it works for a guest: health and armour are each browser's own, the host only sends hits.
The Ultramag came down from 1,700 after wave 14 to 1,200 after wave 4 (2026-11-17, owner: it took far too long), 2 in Endless Humans.

The original cache weapons keep their shop gates, with the Lance last; the removed issue is priced between the early sidearms
and the heavy weapons. **Every player weapon is listed** (`listedWeapons`: every weapon `inPlay` on the page, weapons/families.ts), so the
catalogue is the whole arsenal and nothing is a secret: what cannot be bought yet shows a padlock and the wave it waits for. The
starting guns alone are issued (price 0, wave 0), labelled `Issued`, never sold. `weaponWares` derives that state from the same
per-contract loadout the weapon system uses; a purchased alternative says `Owned`, not `Issued`. On `?families=0`, the Judge
replaces the hidden Rivet as the issued pistol. Every catalogue entry retains its line, price and gate when it is not issued.
A weapon not in play on the page (`?slot8=old`'s Piledriver,
the melee four without `?melee=four`) is not listed. The owner once asked where the Piledriver and the Kiln were: they were always
rows 6 and 9, locked and greyed until waves 10 and 16; there is no second page.
Buying a gun is `weapons.give(id)`: that gun and no other, a full magazine and reserve, the unlock banner. A mod bought is fitted at once;
its row then fits it or takes it off, free, in any break and never in a wave. A mod needs its gun.

**The menu.** Weapons and Mods pages on a rail at the left (left and right turn them, or click), a row a ware with its silhouette and
its price, `Owned`, `Issued`, `Fitted`, or a padlock and the wave it waits for. Rows are 2.4 rem, so the 18 weapon rows all fit at
1440x900 with none cut; on a wider window, where the page is shorter in rem, the list scrolls with a thin bar showing and the row in
focus is scrolled to. The row in focus turns on the right (the first-person model at rest,
cloned from the rig's `allDefs`, 0.42 rad/s, lit by a key, a cool rim and a studio environment), over a card: name, key and role, four
bars (damage a trigger pull, rate, magazine, reload; a mod lights what it adds in green), the catalogue's line, the price and what Enter
does or why not. Enter or a click buys; Esc, E or *Back to the fight* goes back. While it is up the renderer draws at the menu's rate.

## Unlocks

Endless Humans has `locked: true`. `unlocks.ts` holds one flag, `op2_campaign_beaten` in localStorage, set when a mission with `unlocks` is won from its first beat. A win reached through `?beat=` beats nothing. `?unlock=1` opens it for that page and any it moves on to. The menu shows a shut contract and refuses to start it. A URL or `?autostart=1` still reaches it, because every bot and sandbox on the Kill House goes in that way.

## Changing contract is a page load

`World` builds one map at boot, and pulling a map out from under physics, nav, the light volume, the pickups and every pool is a far bigger job than a load of about 10 s. A reload also hands back all of the old map's GPU memory, which matters on 8 GB.

Pointer lock and audio both need a fresh gesture after a load, so the click cannot be saved. Instead Play sends the browser to `?contract=<id>&deploy=1`, and the splash reads `Click to deploy: <name>`. That one click unlocks audio, takes the mouse and starts the run. `takeDeploy` strips the flag, so a refresh shows the normal splash. Dev flags such as `?dev=1` survive the move. `map` and `autostart` do not.

## Sonar

Key T, action `sonar`, rebindable. `SONAR` in `data.ts` has every number.

Press, then `sonar:tap` raises the left hand. `tapLead` later the fingers land, the sound plays, the ring leaves and `sonar:ping` goes out. The ring crosses any map in 1.6 s, so it runs at about 60 m/s in the Kill House and 230 m/s at The Crucible. Enemies are lit as it reaches them, for the rest of 4 s, and fade over the last 0.7 s. The cooldown runs from the key press: 8 s, or 3 s at 3 or fewer `enemies.remaining`, and it shortens the moment the count falls. A press on cooldown plays `ui_error`.

It runs on `playerDt`: SLOWMO does not stretch it, a hit-stop does.

A hand holding a grenade or a device keeps it. The ping goes out without the tap.

Rendering is in `docs/notes/render.md`. The minimap pulses every enemy while the reveal runs. The chip is `ui/hud/sonar.ts`.

## Brain chips (key T)

`chips.ts`. T is a brain chip slot; Sonar is the issued brain chip and `sonar.ts` is unchanged, except that `Chips` reads the key and
hands it the press. Every number is in `THERMAL`, `FOCUS`, `CHIPS` and `CHIP_SLOT`.

- **One brain chip fitted:** T works it on the press, as Sonar always has.
- **Two fitted:** a tap (released before `HOLD_SWITCH`, 0.32 s) works the brain chip in hand; holding T moves to the next, with a
  `hud.callout` (`THERMAL BRAIN CHIP`) and `ui_click`, and works nothing. A toggled brain chip stays on when the hand moves away from it.
- **Thermal** (1,400, after wave 3): the AC-130's black-hot view on foot, toggled, no limit. The canvas gets the gunship's CSS
  inversion, dimmed for the ground (`grayscale(1) invert(1) brightness(0.6) contrast(1.3)`: from below, the night sky inverts to
  white and the HUD's white text vanished on it), progression holds the `thermal` grade (`Progression.holdGrade`, the seats' hold),
  and every enemy within 40 m is lit white through `render.highlight`, which the filter turns black. The HUD is DOM over the canvas,
  so it keeps its colours. A gunner's seat or the Frame (`player.parked`) gets the screen to itself; death, a menu or the shop's
  studio get it back clean, and play puts it up again.
- **Focus** (2,200, after wave 6): `time.pushScale('focus', 0.35)` while on; the player keeps full speed, as in SLOWMO. A 4 s
  meter on `playerDt`, refilled in 18 s after a 1.5 s rest; it needs a quarter of the meter to start and stops itself dry. In co-op
  the same request goes to the host, who slows the world for the whole team and names the player on every screen ("KESTREL used
  Focus"); the meter, the start share and the refill stay each player's own. The host can refuse or end it (the player is down, or
  the team's 12 s slow-mo budget is spent), and the chip turns off with it (`coop.md`, "Time: the team's slow motion").
- **Slots:** one; the second is 1,600 after wave 4. A brain chip fitted with every slot full takes the last slot's place.
- **Shop:** Procurement's Implants page, under the implants (`chipOffers` in `shop/rules.ts`), with two brain chip boxes under the
  implant slots. Outpost Defense's Infirmary does not sell them yet. Purchases last one run; `reset` puts Sonar back alone.
- **Missions:** Sonar alone, unless the script fits one: `{ do: 'call', name: 'chip', arg: 'thermal' }` (`campaign/host.ts`).
- **HUD:** `ui/hud/sonar.ts` draws the badge from `chips.badge`: `BRAIN · SONAR`, `BRAIN · THERMAL` or `BRAIN · FOCUS` (compact brain chip labels), then Sonar's seconds, Thermal's ON or OFF, or
  Focus's meter as a percentage and a bar; two pips with two brain chips fitted.
- **Cheat panel:** BRAIN CHIPS rows grant, fit or remove each brain chip, and open Brain chip slot 2.
- **Thermal's cost** on the 8 GB M1, at dpr 2, 1440x900, 14 enemies in range (`tools/scripts/brainchip-live.mjs`, step `cost`):
  the frozen frame's GPU time, best of 8, went from 18.5 to 20.5 ms and from 22.3 to 24.5 ms in two runs, about 2 ms for the
  silhouette pass (the same pass Sonar draws for its 4 s) and the grade. The CSS filter is the compositor's and shows only in
  live frame intervals, which on a machine shared with other agents moved by 1 to 8 ms; read those as noise until the owner
  plays it. With fewer enemies in range the silhouette pass shrinks with them.
- **Renders:** `BC_STEPS=badges,thermal,focus,shop,cost node tools/shot.mjs --port <n> --url "/?autostart=1" --script
  tools/scripts/brainchip-live.mjs --wait 500 --timeout 600 --dpr 2 --w 1440 --h 900 --quiet --out tools/out/brainchip/chip.png`.

## Rewards

**Geneva Suggestion.** `enemy:executed`, from the Outpost, pays `STYLE.geneva` through the usual multipliers on top of the kill, and grants the `geneva` effect: 6 s, stacks to 5, +20% damage and +12% fire rate a stack. Numbers are in `progression/data.ts`.

**Back shots.** `enemy:backshot`, from the Outpost, pays `rewards.backShot - 1` of the hit again as a second hit on the same spot, through `enemies.applyDamage`. That way armour, limb pools and the kill all go through the damage model. A head hit is skipped: it has its own multiplier, and a second one would pay its score twice. A `BACK SHOT` label floats at most once a second.

It is a second hit and not a multiplier on the first because the first has already been dealt by the time the event goes out. A multiplier in the damage model would be cleaner if whoever owns that file wants it, and then `BackShots` can shrink to the label.

## Comms feed

`comms:line` (`CommsLine` in `enemies/outpost/events.ts`) goes to `CommsFeed` in `ui/hud/feed.ts`: four lines at most, six seconds each, above the Sonar brain chip. The speaker shows, or the squad when the speaker is null. `fear`, `panic`, `surrender` and `squadGone` show amber, the player's own men (`ally`, Outpost Defense's `radio.ts`) green (`--friend`), everything else cold. Text only for now.

## Tuning knobs

| Want | Change |
|---|---|
| Sonar timing, range, colours | `SONAR` |
| How a silhouette looks | `SILHOUETTE_FRAG` in `render/XRay.ts` |
| How the ring looks | `SWEEP_FRAG` in `render/XRay.ts` |
| Tap pose | `TAP_*` in `weapons/viewmodels/offhand.ts`, `HANDS.tap` |
| Ping sound | `sonar_ping` in `audio/synth/recipes/rewards.ts` |
| Council copy | `briefing` rows and `NOTICE_*` in `data.ts` |
| Geneva | `STYLE.geneva`, `STACK.geneva*`, `EFFECTS.geneva` in `progression/data.ts` |
| Back shots | `rewards.backShot` on the contract |

## Verified

Real headless Chrome through `tools/shot.mjs` at `--dpr 2 --w 1440 --h 900`, on real clicks and keys unless noted. The machine was shared with other agents throughout, so no frame rate here means anything.

| Thing | How | Result |
|---|---|---|
| Contract select | Mouse, arrow keys, Enter | Tabs, notices and focus agree. Guide, Settings and Play all still reachable |
| High scores | Seeded both keys, read the menu, reloaded | The Outpost's record shows from a Crucible page, and each contract keeps its own key |
| Switching | Play with The Outpost selected, from `/` | Page load, `Click to deploy: The Outpost`, URL left as `?contract=outpost`, one click: playing, mouse locked, `def.id` outpost, map killhouse |
| Sonar key | Real T with the mouse locked | Ping fired. A second press during the cooldown changed nothing |
| Cooldown | Read from `ctx.contracts.sonar` | 8 with 18 left, 3 with 3 or fewer, and it fell the moment the count did |
| Reveal | 5 to 18 enemies, Kill House and Crucible | Red silhouettes through concrete, behind walls and on a lit wall. Not drawn over the gun |
| Geneva Suggestion | Raised `enemy:executed` from a script | +400, damage 1.2 then 1.4, fire rate 1.12 then 1.24, 2 stacks, 6 s, banner, feed and row all show |
| Back shots | `applyDamage` on a live soldier, so the Outpost's own check raised the event | 20 damage took 30 from behind, 20 from the front |
| Comms | Lines raised by script, and the Outpost's own | Speaker, squad fallback, amber for panic, wrapping |
| Guide | All seven tabs at 1280x720 | Every panel fits with no scroll |
| Sandboxes | `/?sandbox=progression`, `/?sandbox=ui` | 116 of 116. The UI sandbox shows the key cell as `sonar`, because its stub has no label for it |

**Cost.** With nothing lit, a frame pays one branch and no draw. With 18 husks lit at The Crucible, the whole frame between GPU syncs went from 8.0 to 8.15 ms, best of six, twice over. `render()` on the first ping peaked at 7 ms against 3 ms on the second, and both 1.4 s windows held 83 or 84 frames, so the first compile did not show up as a hitch here. A slower driver may differ.

## Known limitations

- **Nobody has played this with hands, and nothing here has been listened to.** The ping's level, the tap's timing and whether 4 s and 8 s feel right are all unjudged. The ring has only been seen in stills, held at a chosen radius.
- **The body only.** `highlight` is given `char.mesh`, so a carried gun or a riot shield does not show in the silhouette.
- **Far enemies are small.** At The Crucible a body 150 m away is a few red pixels. Nothing scales it up. The minimap pulse covers the distance, and with 3 left the HUD markers do.
- **Silhouettes leave during pause.** A paused frame runs no `update`, so nothing calls `highlight`. They are back on resume, and the clock has not moved.
- **SSR can catch a silhouette** on a wet floor, because SSR reads last frame's HDR image.
- **The ring only runs over surfaces.** Looking straight up in the open Kill House shows none of it.
- **`faction`, `waves` and `wounds` are read by nothing yet.** The Outpost keys off `ACTIVE.def.ai` for all of it, and swaps its wave loop in behind `ctx.waves`. They are in the table because a contract is defined by them, and the first second-faction contract will need to split them.

### Starter gun

Before deploying into the Crucible or Endless Humans, the menu opens a starter-gun level: SMG,
Gimlet or Harrow, each with its silhouette, damage, fire rate and magazine size. Deploy keeps all other issued equipment.
The first choice defaults to the mode's original gun (Harrow for Endless Humans, SMG otherwise); `op2_starter` remembers
an explicit choice in localStorage, with blocked-storage fallback. `?starter=smg|gimlet|harrow` overrides the saved choice.
Procurement marks that gun Issued and sells the other two at their usual price and wave. The Gimlet retains its issued
ACOG and suppressor. Co-op campaign startup adapts both the opening kit and every checkpoint before mission validation, retaining
scripted pickups and Foreclosure's guaranteed same-key replacement rule. Each co-op lobby member chooses independently;
the roster and tab handoff carry their gun. Outpost Defense keeps its own pre-wave selection.

### Custom campaign loadout

On a first playthrough, **Start mission** uses the mission's original weapons and attachments. The briefing shows
the starting weapons. Survival preferences and old starter links cannot change the singleplayer mission kit.

Completing a mission once unlocks **Custom loadout** for replays of that mission. Crossfire and The Sump count
their final chapter. **Start with mission gear** still uses the original equipment. In a custom loadout, choose one
to three distinct weapons in draw order and fit any compatible attachments for free. Weapons on
the same number key cycle with repeated presses. The first pick starts in hand. Mission grenades, chips and later
pickups still apply, including on checkpoint restarts.

The arsenal uses Procurement’s weapon categories. The Melee section offers Sword and Claymore. Older saved
loadouts and deployment links skip other melee picks and keep the remaining selections in order.

Custom loadout shares Procurement’s 3D weapon preview, attachment tiles, fitted labels and stat bars. Hovering
or focusing a tile previews the change on the current build and marks any attachments it would replace. Click or
press Enter to fit or remove an attachment. Only those choices change the saved build.

The editor remembers the last kit in `op2_campaign_loadout`. Deploy sends a snapshot in `?starter=custom:gun,mod:gun,mod`
so the kit travels even if saving the selection fails. The destination checks the clear again. Crossfire and The Sump carry it between chapters. Starting a new mission with
standard gear clears that snapshot and leaves the saved custom kit available for next time.
