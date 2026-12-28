# Overtime (Endless Humans past round 10)

The plan is `docs/proposals/endless-humans-overtime.md`; the contracts (round table, troop sheets, marks type, events) are
`src/enemies/outpost/overtime/plan.ts`. This note documents what is built. Each piece adds its own section.

## The wave loop (piece 1B)

Files: `src/enemies/outpost/overtime/` `loop.ts` (the loop), `compose.ts` (who comes, by which way), `troops.ts` (troop slots),
`marks.ts` (picking marks), `retire.ts` (the Commander's things), `dev.ts` (the dev link); `outpost/waves.ts` hands rounds 11 on
to the loop.

**Entering.** `OutpostWaves.enterOvertime()` is the handover's one call (1A calls it when the form is accepted). It retires the
Commander's things, emits `overtime:entered` and the commitments for round 11 (`overtime:commit`), and starts a 60 s break
(`ACCEPT_BREAK_SECONDS`). Every later round is Overtime's. Dev link: `/?contract=outpost&dev=1&cmdwave=20&ot=1` starts in round 20
as if the form had been accepted (any `cmdwave` of 11 or more with `ot=1`).

**A round.** `overtimeRound(n)` gives the men, "at once", the biggest squad and the share of each way in. `compose.ts`:
- squad sizes from three short of the biggest up to the biggest (never under 3), summing exactly to the men;
- each squad is one of the Outpost's eight templates grown with extra seats (mostly rifles; at most two machine guns, two
  rockets, two shields, one Warden, one marksman, and since 2026-12-27 always a lead and a Combat Medic: `docs/notes/troop-variants.md`), so a section of 10 still has a base of fire;
- ways by quota (largest remainder), dealt through the round so no way comes all at once; round 14 opens on ropes;
- the Commander's kept teams (anti-air, snipers) come inside the men, by gate, at most the gate's
  share of squads; kept `shotguns` swaps two rifles a squad for shotguns; no burner (the Flame Trooper replaces it).

**Arrivals.** Gate: the squad forms at a gate out of sight (`Outpost.formSquad`) and walks in 0.55 s a man; later men follow the
first through the same gate. Rope: Rooftop's `FastRopeHeli` flies in 125 m along an approach mark, hovers over a hover mark and
ropes them down. Parachute: Rooftop's `ParatrooperSystem` crosses a drop mark. Marks are picked 15 m or more from every player,
rested 14 s after use, and a mark with an arrival still on it (a transport hovering, men still coming down) is never picked.
Everything in the air is counted in one shared sky (`sky.ts` `SkySlots`): at most 2 transports, 2 drop planes and 5 aircraft of
any kind at once, so a later stage's machines registered there take slots from the waves. Transports and drop planes free their
own model geometry when they retire (`vehicles/transport.ts`, `rooftop/paratroopers.ts`). Squads go out 3.2 s apart (times Dread's hesitation) when
`fighting + prisoners (a prisoner can re-arm) + still aboard or walking + the squad <= at once` and `bodies + those <= 48`. A squad whose way is busy waits while a
later one goes; after 8 s of room and no way free it walks in by gate (`stats.fallbacks`).

**Nobody from thin air.** Every soldier spawned in Overtime is bound to his arrival (`enemy:spawned`: by squad for gate and
parachute, by the squad its transport mustered as it came to the hover for rope, bound that same frame). `stats.unbound` counts
anyone who is not, `stats.lateBinds` a squad bound only when its first man appeared, and `stats.queuedDrift` how far the
enemies-left count (`manager.queued`) ever was from the men still to come; all three must stay 0.

**Men stay men.** Bodies are built at round 10's health, damage and speed (`manager.setWave(statWave(n))`); fire rules go by the
round (they stop growing at 11). Training is the round's `ranks` (`Outpost.gradeRoll`), veteran or better by 30.

**Clearing.** The round clears when every squad is out, nobody is aboard, nobody is fighting and no hook holds it
(`OvertimeHooks.holdsClear`). It emits `wave:clear` (bonus `clearScore`), `overtime:cleared`, closes the Commander's notebook
round (kept so it stays small), emits the next round's commitments, and breaks 13 s (`OT_BREAK_S` in loop.ts, to tune after playtesting; the supply pod stretches
it).

**Troop slots** (`troops.ts`). Stage 3 troops register a builder (`registerTroop`). Composing a round, the ledger seats at most one
troop a squad, in its last rifle seats, under the sheet's per-round, alive and elite caps; when the man arrives `claim` checks the
caps on the field and calls the builder's `enlist`. The lead and the Combat Medic keep
their seats: if a troop leaves the squad short of rifles, another man's seat becomes one (`compose.ts`, 2026-12-27). With no builder registered, every seat is an ordinary man. Item 9: each
ordinary round from 15 rolls its chance (30 %, plus 10 % each round without him, to 60 %; `nextItem9Chance`), never on a machine or
boss round and never while one is out (`item9Roll`). Nothing is rolled and the pity does not move until his builder exists. He
walks in after the round's first squad (`bringItem9`) and is recorded in the ledger (`loose`), so his alive cap holds.

**Seats** (`compose.ts` `Seat`): each squad's members have seats: the first `leader`, the first other rifle `radio`, a troop's
seats `troop`, the rest `member`. Stage 2 may rewrite them in its `round` hook (`platoonLeader`, `platoonRadio`) before anyone
arrives; the `man` hook is told each man's seat as he appears.

**Hooks** (`OvertimeLoop.addHooks`): `round` (the squads are composed; seats may be rewritten), `squad` (formed, before its first
man), `man` (each man, with his seat), `place` (where a squad lands: a hover or drop mark by id, or a point for a squad walking in;
a busy or wrong-kind mark is ignored), `holdsArrivals` (nobody goes out while true; not counted as a gap), `update`, `boss` (the
round's boss slot), `holdsClear`, `cleared`. Stage 2's platoon leader, the reserve and "block every exit but one", the boss
entrances and the tank drop plug in here; the loop reads only `place`, `holdsArrivals` and `holdsClear`.

**What retires** (`retire.ts`, plan.ts `AFTER_ROUND_10`). Six of his thirteen answers (mortars, jammers, sappers, cloakers, the call-in jammer, radio silence) leave the Commander's record; his
devices, traps, shutters, mortar missions, jamming and unit jobs that belong to them are cleared; his radio orders stop; the Outpost
no longer calls his wave start (so he is never armed again and lays nothing). Surrender comes back on unless he had turned it off
with `noSurrender`. A cornered man's own fake surrender (`flight.ts`) is untouched.

**Proof.** `tools/scripts/overtime-sim.test.ts`: the real Kill House or Office with no browser. Always on, it runs a forced round
26 with test hooks (held 3 s, rope squads placed on one mark, squad and man hooks counted). `OT_SIM=1 OT_ROUNDS=11,14,20,26,30 OT_SEED=7 OT_MAP=killhouse npx vitest run tools/scripts/overtime-sim.test.ts` runs any rounds
and writes `tools/out/ot-1b/`, failing on any broken invariant; `OT_SCENARIO=retire` fields every answer on round 10, hands over and checks nothing is left. The
stand-in `progression` must not answer `driveables`/`frame`, or the AI reads a fake player vehicle and men's positions go NaN.
`tools/scripts/ot-perf.mjs` measures a forced round 26 in the browser with the processor throttled.

**Speed: still owed.** Round 26 at its peak (34 fighting, two transports) was measured only on a busy shared machine (load 9 to
25 on 32 cores): the median frame was 16.7 ms on one run and 33.3 ms on another at 2x throttle, and round 26's work was 1.20x and
1.44x round 10's for about twice the men (cheaper per man). Unthrottled, the peak's median frame was 8.3 ms with no Overtime
function in the trace's top 24. **A quiet-machine baseline of round 10 and round 26, back to back with `ot-perf.mjs`, is still
owed** before the 16.7 ms line can be called met or missed.

## General Whitcombe's lines and Item 9's (piece 1D)

The approved script (`docs/proposals/overtime-script.md`, 8dcb9ecb), sections 1, 2, 3 and 5, wired and voiced. The trooper rows of
section 4 (and the General's lines inside them) are chatter rows and come later, after `chatter-fire`'s rows.

**Where the words are.** `src/enemies/commander/overtimeLines.ts` (`OT_LINES`, 115 lines, stable ids that are also the clip names):
the handover (`ot.theatre.handover.*`, 4), the Council's objection and answers (`ot.council.*`, 6, text only until the owner approves a
Council session), Theatre's answers (`ot.theatre.answer.*`, 3), the six authorisations (`ot.theatre.auth.<troop>.<n>`, 15, each
with its printed stamp code OT-11, OT-12, OT-12A, OT-13, OT-15, OT-16), Item 9's notice (`ot.theatre.item9Notice.*`, 2), the
between-round lines (`ot.theatre.break.<band>.<n>`: measured 9, committed 9, everything 12, total 20, and `ot.theatre.break.closing`),
Item 9's own (`ot.item9.<kind>.<n>`, 28, with his answer when a trooper speaks to him, 4k) and his exchanges with the General on the net (`ot.net.item9.<key>.<n>`, 7). Each line has
a voice `direction`; Whitcombe's follows his mood (`WHITCOMBE_DIRECTION`). The form's printed words stay in
`ui/commander/overtime.ts` (`OVERTIME_TEXT.form`); its spoken words are read from the table.

**When he speaks between rounds** (`ui/commander/theatre.ts`, `TheatreDesk`, no DOM; the box takes its pages when it is free):
- *Authorisations*: on `overtime:commit` with a troop, the first time in a run, and only once the troop has a builder
  (`troops.ts isBuilt`): a troop nobody has built never walks in, so nothing is read for it today. A troop that arrives without its
  break (`overtime:troop` arrived, e.g. after a dev jump) has it read as it arrives. The stamp `AUTHORISED · THEATRE COMMAND · OT-nn`
  is printed under the words (`Page.stamp`, `.cmd-stamp`), never spoken.
- *One line at each break, after any authorisation, never repeated in a run.* The break before round n draws from n's band (11–15,
  16–20, 21–29, 30 on). A dry band draws from the bands below it. When the last band's 20 are used (the break before round 50) he says
  the closing line once; after that the box shows only `ORDERS STAND · THEATRE COMMAND · OT-n`. The break after accepting has no
  line: "Sixty seconds. Use them. I will." is his line there.
- *Item 9's notice*: the first time one arrives (he is rolled as the round starts, so the notice is read then, not in the break).
- Co-op: the desk raises `overtime:theatre` (round, troops read, line id, stamp) on the host; `TheatreDesk.play` shows a guest the
  same. Sending it is the co-op piece's.

**Item 9's voice** (`enemies/outpost/overtime/item9Talk.ts`, `Item9Talk`): his lines go out
as relayed chatter (`comms:line`, row -1, a clip key and voice `i9`), so bubbles, the voice bus and co-op's chatter relay carry them.
It follows `overtime:troop` (arrival: the General clears him on the net, "Yes, sir. Is my desk still there?", "No.", then his
greeting; death: his dying line, then the General's "Item 9 is lost...") and `overtime:limb` (damaged, each limb destroyed, the core
opening at the first lost limb, mending). His builder calls `say(id, kind)` for hunting, leaping, the cannon, a rocket on the shield, the past
and downing a player (a hunting line from a man with no head is a listening one), and `cut(id)` when he is hit. After 40 s alive with
both arms the General asks his status once. Pools are dealt like decks; chosen lines keep a gap per kind and 1.2 s after any line.

**New voices on the chatter list** (`chatter/voices.ts`): `gwhit` (14, General Whitcombe on the net) and `i9` (15, Item 9), on
the end, since co-op sends the index.

**Clips** (`tools/voice/overtime-lines.py`, Breeze voices `overtime_whitcombe` and `overtime_item9`, instruction = the line's
direction, cfg 2.0, up to five takes, every take read back by faster-whisper large-v3 as the player hears it):
- Whitcombe's 75 box lines: `public/audio/voice/<id>.mp3`, through the radio band (300 Hz to 3.2 kHz, baked in), levelled to the
  Commander's clips (-21.7 LUFS, the mean of 20 of his, measured), 64 kbit/s.
- Item 9's 30 field lines: `public/audio/chatter/<id>.i9.mp3`, with the script's "faint mechanical edge" (the voice job's comb,
  flanger and bit reduction under the dry voice), -18 LUFS (the chatter's level), 32 kbit/s. The General's 5 net lines in his
  exchanges with Item 9: `<id>.gwhit.mp3`, radio band, -18 LUFS.
- `--recheck` reads every shipped file back: 109 of 109 word for word, 5 of them by spelling or a sound-alike ("theater", "ton",
  "anymore", "too dark", "I have"). Loudness -21.9 to -17.9 LUFS by bus; peaks at or under -1.1 dBFS. One take ("The back's open"
  heard as "bag's" through the edge) was made again and passed. Nobody has listened yet.

**Tests**: `ui/commander/theatre.test.ts` (60 rounds with no repeat across four seeds, the bands, the fallback down and the closing
then stamp, each of the six authorisations from a synthetic `overtime:commit` with its clips and stamp, once a run, nothing for an
unbuilt troop, a dev-jump arrival, Item 9's notice once, a guest shown the host's draw, the script's counts, a recording for every
voiced line), `enemies/outpost/overtime/item9Talk.test.ts` (arrival exchange, limbs, core, mending, death and the General, status,
decks, cut), and `ui/commander/overtime.test.ts` (Theatre's handover lines carry their clips, the Council's are text).
Browser proof `tools/scripts/overtime-lines.mjs` (Kill House, round 10, dpr 2, 1440x900): the four handover clips, "Sixty
seconds", a synthetic Flame Trooper commitment's two clips with the OT-13 stamp and then a between-round line, each started and
played to its end.

### The trooper rows (`lines.json` rows 3198 to 3386)

Section 4 of the script, with the troopers' net lines of sections 1.3 and 2: **189 rows**, appended after `chatter-fire`'s last row
(3197) by `tools/voice/overtime-rows.py --append` (once; every earlier row left as it was), the same rows as the staging file
`tools/voice/overtime-rows.json`. Concepts `ot*` (in `CommsKind`; classes in `chatter/condition.ts`: briefing, net, authorisation
replies, rumour and near lines are callouts, the handover's hush, the fear and "they keep sending us" are fear, deaths and the burst
grief, "Yes, sir." an order): the handover's survivors (`otHandover`, `otHandoverHush`), the authorisations' orders and answers
(`otAuthOrder`, `otAuthReply`, `otAuthReply2`), round 11's briefing in four takes (`otBrief`, `otBriefAsk`, `otBriefAnswer`,
`otBriefMore`), Theatre on the net in eight exchanges (`otNetAsk`/`otNetReply`, `otNetCall`/`otNetAnswer`/`otNetClose`), his six orders
by drill (`otOrder`, `{squad}`) and the squad's `otOrderAck`, the different fear (`otFear`, `otFearAnswer`, criterion `theatreHeard`),
"they keep sending us" (`otSending`, `otSendingAnswer`, `overtimeLate`), and each troop's rumour, near, down (`troopDead`: `dead` is
Comms' own fact), taken and burst rows (`otTroop*`). 153 are personality rows (V t2, S t3, R t4, W t5), 36 shared. Every row has a
`direction`. Two new row fields (`rules.ts ChatterRule`): `voice` (the General's 21 carry `gwhit`: said by Theatre on the net, voiced
only in his voice, skipped by `chatter-breeze.py`) and `follow` (an opener whose answer must be its own names the answer's flag; only
the answer requires it). `fire.test.ts`'s checks on new rows stop where these begin: the script's lines keep their approved lengths.

**Wiring** (`Outpost.overtimeNet`, an `OvertimeNet` over `OutpostNetVoice`, `overtime/netVoice.ts`; host only):
- *The voice*: a trooper's row through `Comms.say`, by the man asked for or the nearest who has a row for the moment in his own
  personality and morale (`hasRow`); the General's rows picked by the same memory and sent as `comms:line` with voice `gwhit` and the
  row index, so co-op guests get them like any row.
- *Triggers* (`overtime/netTalk.ts`): survivors on the net 11 s after the Commander's death; each authorised troop's order on the net
  the first time it arrives, answered by its man (and a team's second man); one Theatre exchange in 40 % of rounds, 30 to 90 s in; near
  lines every 35 to 60 s per living troop (its fact on); down, taken, the gun set up or taken, a pair's clean or broken disconnect, a
  flamer's tanks (`burst`, for the flamer's builder); a question answered by a man whose personality has its answer.
- *The briefing* (`chatter/arrivals.ts`): round 11 in Overtime is one of the four takes, by who opens it (Veteran 1 or 4, Stickler 2,
  Wiseguy 3), the Rookie's question (from the squad or the net), the opener's own answer and one more thing (angle `overtime`). From
  round 12 the one more thing is the rumour of a troop in the round that has not had one, else from round 13, half the time, "they
  keep sending us"; a question there is answered by a man who has the answer.
- *Quiet moments* (`chatter/quiet.ts`): in Overtime half of them are a word about the General (once he has been on the net that round)
  or about being sent again (from round 13), with its answer.
- *Orders* (`commander/orders.ts`): on `overtime:entered` the radio orders are handed to Theatre (`RadioOrders.handOver`): the same
  drills, chosen and timed as the Commander's (every 12 to 18 s, only once the squad has taken the drill, so the radio never lies),
  said by the General on the net instead of in the box, and the squad's leader answers "Yes, sir." when it moves.

**Tests**: `overtime/wiring.test.ts` (rows after chatter-fire's and exactly as staged, every concept classed, the General's rows his
voice only; his order said by row index in his voice; a trooper's row through Comms by a man of the right personality and morale; a
question answered by the right man; round 11's briefing in four turns from one take; the orders driver handed to Theatre). The older
style checks on "new rows" (`condition.test.ts`, `talk2.test.ts`, `fire.test.ts`) stop where these rows begin, and the tier-word and
every-tier checks in `chatter.test.ts` leave them out (their "it" is a gun, a lane, the eye or Item 9, never the player; each is said by
its trigger with its facts, not drawn from a pool), as they leave the burn rows out; `review.test.ts` counts their 14 Wiseguy rows
said straight. In Theatre's hands the orders raise no `commander:order`/`commander:obeyed` (those stay the Commander's, retired); the
headless round 26 sim counted 7 of his orders given before that change.

**Clips**: the 168 trooper rows in the four voices, 234 clips (`chatter-breeze.py --only ch.garrison.ot`), plus the General's 91
(above). Every take read back by Whisper; `--recheck` over all 234: one mismatch ("Theatre, Golf" heard "Peter, golf"), re-made and
passed. One clip took 12 tries on the level check ("peaky"). `--check-plan` after: only the two old never-passed clips missing, nothing new.


---

## Stage 2: Tactics, Cover Thickness & Platoon Leader (2A, 2B, 2C, 2N)

- **Measuring Kit (2A):** `tools/scripts/tactics-bench.ts` runs 7 deterministic scripted player bots (`strafe`, `camp`, `run`, `sword`, `flamer`, `wallshoot`, `snipe`) on real Kill House and Office Rapier worlds (`docs/proposals/overtime-tactics-baseline.md`).
- **Cover Thickness & Through-Wall Telemetry (2B):** `src/enemies/outpost/cover.ts` precomputes per-direction `thin` vs `thick` wall bitmasks; `Combat.ts`, `Projectiles.ts`, and `augerFire.ts` tag `throughWall` hits so squads detect wall-shooting immediately.
- **Platoon Leader & Smarter Squads (2C, 2N):** `src/enemies/outpost/platoon/` (`exits.ts`, `habits.ts`, `orders.ts`, `platoon.ts`) runs strictly in Overtime (`overtimeActive`, zero changes to Rounds 1–10 and zero enemy stat/weapon buffs):
  - Precomputed room/doorway graph, `HabitTracker`, honest `OrderBook` (`100%` lead time `>= 1.0 s`, `0` phantom orders), `20 s` leaderless silence on leader death (`0` leaderless orders) followed by sergeant succession, and `0.014–0.020 ms` mean think time (`<= 0.3 ms` budget).
  - Co-op (`2N`): `PlatoonController.activeQuarry()` reads `outpost.crowd?.players()` to hunt living host/guest players seamlessly while orders ride on the existing chatter net.
  - Boss hooks: `OvertimeLoop` wires `capturedFrames.herdTarget` -> `platoon.requestHerdTo(...)` and `provost.setDoorCoordinator(...)` -> `platoon.requestHoldDoors(...)`.
  - Detailed benchmark report: `docs/notes/overtime-2c.md`.

## Stage 3: First-Batch Specialist Troops (3A–3F, 3N)

All 6 first-batch troops + Air Liaison register in `src/enemies/outpost/overtime/troops/` via `registerTroop`, have dedicated Dev Lab spawn buttons, and never appear in Rounds 1–10:

- **3A Flame Trooper** (`troops/flameTrooper.ts`, `docs/notes/overtime-3a.md`): Quilted grey coat, welder hood, twin tall tanks (`+0.383 m` above shoulder), 10 m Burner stream + doorway fire denial, rear 6 m tank burst, sets `ourFlamer` fact.
- **3B Morale Officer** (`troops/moraleOfficer.ts`, `docs/notes/overtime-3b.md`): Khaki tunic, peaked cap, clipboard, megaphone; 14 m anti-break/anti-surrender aura, immediate `<= 1 s` nerve collapse on death, 900 cr capture bounty, WebAudio megaphone speeches.
- **3C Optic** (`troops/optic.ts`, `docs/notes/overtime-3c.md`): Half-shaved head, steel lens, telemetry pack; 1-wall/smoke shared squad fix (`<= 1 s` / `<= 2 m`), 40 m through-wall white eye glow, live commentary.
- **3D Linked Pair** (`troops/linkedPair.ts`, `docs/notes/overtime-3d.md`): Synced ear plates + neck light strips (`cyan` / `berserk red` / `dark`), sympathetic stagger (`<= 0.2 s`), 10 s berserk + collapse on partner death, `CLEAN DISCONNECT` bonus (`<= 3 s`), split-sentence callouts.
- **3E Weapons Team** (`troops/weaponsTeam.ts`, `docs/notes/overtime-3e.md`): Gunner + Loader carrying tripod/gun/ammo; live physics `>= 25 m` lane picker, 4.0 s setup, max 3 guns, player `E` takeover (downs helicopter tail in ~7.5 s).
- **3F Item 9** (`troops/item9.ts`, `docs/notes/overtime-3f.md`): 2.12 m industrial cyborg (loose slot, R15+, never machine/boss rounds, no HUD bar, no slow-mo); 5 independent breakable parts (`180/180/220/150/250`) with body-light readouts, armoured core immune until a limb breaks, 1.5 s / 4 s pulse shield, 12 m leap + legless crawl, `Item9Talk` (`stockLabel` bubble).

## Stage 4: The Two Overtime Bosses (4A, 4B, 4N)

- **4A Captured Frame & Warrant Officer Rook** (`bosses/capturedFrame.ts`, `docs/notes/overtime-4a.md`): Rounds `18, 30, 42...` (2 Frames from ordinal 3); 6.2 m pad-bound Distraint Frame (zero wall clipping, jet descent onto `marks.ts` `MechPad` `>= 25 m` from players), 4 announced weapons (`<= 80` single hit), 6 breakable parts + 4,500 hull (`<= 5%` hit cap) with HUD part pips, blown canopy -> W.O. Rook on-foot/capture finale (slow-mo on Rook end only).
- **4B The Provost Marshal** (`bosses/provostMarshal.ts`, `docs/notes/overtime-4b.md`): Rounds `24, 36, 48...`; 1.95 m MP commander arriving on foot with 6-man shield detail; 3 named 2,000 HP segments (`CAUTION` / `ARREST` / `SENTENCE`, `<= 4%` hit cap, 2 s break stagger), baton combo, cuff shot + reel (2 melee frees; friend tether-cut frees in co-op), single-weapon confiscation (`>= 3 s` spacing), 2 segment-2 strafing drones, and 25 m aerial snatch lift.

## Duel rounds: the two swordsmen (2026-12-27)
The Retainer (samurai, round 15), the Incumbent (knight, round 21), both together from 27 and every sixth round after. All of it, numbers and
code: `duelists.md`.

## Getting about on the Office (2026-12-27)

**Arrivals.** The Office marks no gates. Until this date Item 9 therefore never came there (`bringItem9` gives up without one), and the
swordsmen and the Provost Marshal were put down some 22 m from the player. All of them now come in by the furthest entrance
(`Commander.farGate`), 54 to 101 m off, and walk.

**Stairs** (`climb.ts`, the Office only). The common flow looks four cells ahead: on a stair it turns for the next flight before the top of
this one, and a point move's wall probe takes the steps for a wall and falls back on it. So a loner went over the side and never got up.
`Climb.lead` walks Item 9, the swordsmen (out of sight of the player) and the Provost along the soldiers' own route, on its line, at 4.2 m/s
on a stair and with no jumping, until he is on the player's floor and 3.2 m clear of the steps. Three stalls running put him back on his line or
let him go for 2.5 s. The Provost also goes round when he can see the player through glass and not walk at him, does not step off a gallery,
and as a boss is not held outside the player's room by the soldiers' rule (`blocksRoomEntry`, every map).

**Long routes** (`routes.ts` `long`, the Office only). A search stopped after 7,000 nodes, which from the street does not reach even the second
floor: soldiers found their way there in short hops, and nobody at all came to the roof or up the tower. One search every 0.15 s may now go
on to 60,000 (2 to 8 ms).

Tests: `climb.test.ts` and `outpost/longRoute.test.ts`, on the real map. In the real game: `tools/scripts/office-arrivals.mjs`.

## Stage 5: Enemy Sky Strikes & Air Liaison (5A, 5N)

- `src/enemies/outpost/overtime/strikes.ts` & `troops/airLiaison.ts` (`docs/notes/overtime-5a.md`): Four strikes (`shelling`, `strafe`, `rocket`, `bombs`) with strict warning floors, zero damage under roofs (`isUnderRoof`), Air Liaison (back radio + 2.0 m aerial + red laser designator) whose death scatters strikes `>= 12 m` and cancels 1/3, shootable Strafe Jet, and HUD warning chip. Never fires on machine or boss rounds.

## Stage 6: Machine Rounds — Helicopters & Strike Jets (6A, 6N)

- `src/enemies/outpost/overtime/machines.ts` (`docs/notes/overtime-6a.md`): Attack helicopters (R14+, 150 s fuel egress) and Strike Jets (R17/R26+, `>= 2.5 s` view at `>= 10 deg`), Quiver air lock + AA Sentry 20 mm air targeting, safe wreck landing (`>= 8 m` from players, walking routes preserved across 14 wrecks), starter-gun winnability, and `MINI_BOSS_CLEAR_BONUS` withholding if every machine departs on fuel without a takedown.

## Stage 7: Tank Drop by Parachute (7A, 7N)

- `src/enemies/outpost/overtime/tankDrop.ts` (`docs/notes/overtime-7a.md`): Rounds `20, 29, 38...` (2 tanks from R38+); 4-turboprop cargo plane (`4.0 s` warning), `9.0 s` descent under 3 shootable `9.0 m` canopies on `12.0 m` lines over a `4.2 x 8.8 m` pallet, 3 canopy-shot outcomes (`engineFire`, `trackOff` / `-30%` HP, `DELIVERY REFUSED`), `220` dmg / `7.0 m` landing blast, 2.5 s cut-away delay into stationary fighting tank, and real-Rapier Office Car Park Level 2 firing coverage.

## Consolidated Net Writer (2D + 3W–7W)

- `src/enemies/outpost/chatter/lines.json` extended strictly append-only (`3,387 -> 4,006` rows, `+619` new rows across 29 new Overtime `CommsKind` concepts; all original rows `0..3386` preserved byte-for-byte).
- `OvertimeNet` (`netTalk.ts`) & `OutpostNetVoice` (`netVoice.ts`) wired live to `overtime:order`, `overtime:scheme`, `overtime:fact`, `overtime:boss`, `overtime:strike`, `overtime:machine`, `overtime:tankDrop`, and `overtime:canopy`, strictly gated to `round >= 11`.
- Speaker bubble styles in `src/ui/hud/bubbles.ts` & `src/ui/css/hud.css`: `stockLabel` (Item 9), `rank` (Platoon Leader), `capitals` (Morale Officer megaphone), `brackets`, and `floating`.
- Detailed breakdown: `docs/notes/overtime-net-writer.md`.

## Co-op Replication & Proofs (1N, 2N, 3N, 4N, 5N, 6N, 7N)

- Wire modules in `src/net/world/`: `overtime.ts` (1N choice/air/late-join), `overtimeTroops.ts` (3N all 7 troops + `otgun`), `overtimeStrikes.ts` (5N seed-driven marks + host-only damage), `overtimeBosses.ts` (4N Frame pose/parts + Provost cuffs/friend-rescue + slow-mo notice gate), `overtimeMachines.ts` (6N multi-heli + jets), `overtimeTankDrop.ts` (7N plane/canopies/pallet `<= 1 m` sync), and `credit.ts` attribution rules.
- All 9 Overtime browser co-op proofs registered in `tools/scripts/coop-all.mjs` (`overtime-choice`, `overtime-air`, `overtime-late`, `chatter-overtime`, `overtime-troops`, `overtime-strikes`, `overtime-bosses`, `overtime-machines`, `overtime-tankdrop`). Details in `docs/notes/overtime-3n5n.md` and `docs/notes/overtime-467n.md`.


## Overtime combat and character pass

The round table, appearance odds, elite troops and health pools are unchanged. The new armour rides the existing skeletons.
`combatPose.ts` drives the hands and body with the humanoid animation solver on both host and guest.

- **Item 9** circles between bursts. The red line marks where the third round will land. Reverse after the line stops
  tracking, or break the cannon arm to force a rush. A missed leap locks his turning for 1.15 seconds. Use that time to hit
  the white reactor on his back after breaking any limb. A closed optic means he can only chase sound.
- **Flame Trooper** sweeps the stream across the doorway. The raised tanks remain vulnerable from behind.
  **Air Liaison** keeps the tall aerial, pennant and bright designator. His strike rules are unchanged.
- **Captured Frame** plants for a 144-degree arm sweep when it cannot jump. The orange sector fills over 0.7 seconds.
  Get outside it, use cover or break the last arm. Jump at touchdown to clear the stomp. At half hull the four missiles
  come in two pairs 0.55 seconds apart. Breaking the pod cancels the second pair.
- **Provost Marshal** commits to a direction before three swings. Move behind him or break sight. He takes 50% more
  damage while winding the line back in after a miss and recovering from a completely missed combo. The per-hit cap
  still applies. Later stages add lateral footwork.

The 30 Rook and 16 Marshal rule clips use the saved Breeze speakers `overtime_rook` and `overtime_provost`.
The rule selects the actor so co-op keeps the existing voice indexes. Whitcombe and Item 9 still use `gwhit` and `i9`.
The Marshal's charge sheet uses the actual run totals as text. The recorded calls cover the surrounding exchange.
