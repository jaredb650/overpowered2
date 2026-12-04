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
  rockets, two shields, one medic, one marksman), so a section of 10 still has a base of fire;
- ways by quota (largest remainder), dealt through the round so no way comes all at once; round 14 opens on ropes;
- the Commander's kept teams (anti-air, snipers, the crossfire lane, hiders) come inside the men, by gate, at most the gate's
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
caps on the field and calls the builder's `enlist`. With no builder registered, every seat is an ordinary man. Item 9: each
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

**What retires** (`retire.ts`, plan.ts `AFTER_ROUND_10`). The 21 retired answers and tricks leave the Commander's record; his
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
