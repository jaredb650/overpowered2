# Endless Humans: Overtime — Round-10 Tactics Baseline (Stage 2A)

Measured by `tools/scripts/tactics-bench.ts` before any Stage 2B or Stage 2C changes to squad/platoon tactics.

- **Base commit:** `857fc2c8` (rounds 1–10 gameplay completely untouched)
- **Round:** `10` (3 squads, existing pre-Overtime squad brain)
- **Maps:** `killhouse` and `office`
- **Bots:** all 7 scripted bots (`camp`, `run`, `strafe`, `sword`, `flamer`, `wallshoot`, `snipe`)
- **Seeds:** `1, 2, 3, 4, 5` per bot per map (**70 total runs**, `120 s` max simulated combat duration at fixed `1/60 s` step)
- **Determinism:** verified bit-for-bit identical across repeated runs with the same seed (both in-process and cross-process)
- **Stability:** **0 NaNs** across all 70 runs (`nanMen = 0`, `nanPlayer = 0`)

## Reproduction Command

```bash
npx tsx tools/scripts/tactics-bench.ts --map both --round 10 --bots all --seeds 5 --duration 120
```

When measuring Stage 2C (e.g., at round 15 or round 25), pass the Round-10 reference baselines measured below so `swordKillDrop` and `damageSame` evaluate automatically:

```bash
# Kill House reference baselines (swordKpm=25.29, fixed-range dmg/man/min=21.8)
npx tsx tools/scripts/tactics-bench.ts --map killhouse --round 15 --bots all --seeds 5 --duration 120 \
  --baseline-sword-kpm 25.29 --baseline-dmg 21.8 --measure-think-ms

# Office reference baselines (swordKpm=20.51, fixed-range dmg/man/min=52.6)
npx tsx tools/scripts/tactics-bench.ts --map office --round 15 --bots all --seeds 5 --duration 120 \
  --baseline-sword-kpm 20.51 --baseline-dmg 52.6 --measure-think-ms
```

---

## Scripted Player Bots

| Bot | Weapon (`ctx.weapons.current`) | Behavior | Primary Metrics Exercised |
| :--- | :--- | :--- | :--- |
| `camp` | `rifle` | Holds a strong multi-door room corner (Kill House Room 2 LANES; Office Lobby) and engages visible enemies | `flankCamper`, `exitsShut`, `cleanEntries`, `doorwayDeaths`, `unseenDamage` |
| `run` | `smg` | Cycles continuously across rooms/corridors; flees through open exits when under fire/pressure | `herdedOut`, `ambushOpens`, `ambushesSet`, `coveredMoves` |
| `strafe` | `rifle` | Peeks, strafes laterally, and repositions between rooms mid-fight | `flankStrafer`, `unseenDamage`, `coveredMoves`, `coverTime` |
| `sword` | `sword` (`swordEnergy`) | Sprints aggressively into melee range and slashes spotted soldiers | `swordLoneKills`, `swordKillsPerMin` (`swordKillDrop`) |
| `flamer` | `flamethrower` | Pushes close inside rooms/doorways to burn grouped enemies | `flamerNear`, `flamerDoorwayStacks` |
| `wallshoot` | `railgun` | Spots enemies behind thin walls/drywall/plywood (`wallExit` + `PENETRATION.surface`) and fires penetrating rounds through cover | `thinCoverAfter`, `wallCallLatencyS`, `throughCoverDrop` |
| `snipe` | `sniper` | Holds long outdoor/catwalk sightlines and engages at long range | `coveredMoves`, `coverTime`, `unseenDamage`, `damagePerManPerMinFixedRange` |

---

## Round-10 Summary vs. `TACTICS_TARGETS`

Targets come directly from `TACTICS_TARGETS` in `src/enemies/outpost/overtime/plan.ts` (Section 2.4 of `docs/proposals/endless-humans-overtime.md`). Values are **medians** across the 5 seeds per map (except `ambushesSet`, which is the per-round **mean** as specified in Section 2.4).

| Target ID | Measure | Scope | Stage 2C Target | Kill House (R10) | The Office (R10) | Combined (R10) | Combined Status |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | :--- |
| `coveredMoves` | Exposed moves made while another element fires or smoke is up | all | `>= 85%` | `80.0%` | `80.5%` | `80.2%` | **FAIL** |
| `flankStrafer` | 20 s+ fights with a second element opening `>= 60°` off within 25 s | `strafe` | `>= 60%` | `100.0%` | `100.0%` | `100.0%` | PASS |
| `flankCamper` | 20 s+ fights with a second element opening `>= 60°` off within 25 s | `camp` | `>= 75%` | `100.0%` | `100.0%` | `100.0%` | PASS |
| `unseenDamage` | Damage arriving from outside the bot's view (`dot < 0.3`) | all | `>= 50%` | `28.7%` | `29.4%` | `29.2%` | **FAIL** |
| `exitsShut15` | Median time from first room contact until all exits blocked/under fire | all indoor | `<= 35 s` | `120.0 s` | `4.5 s` | `120.0 s` | **FAIL** |
| `exitsShut25` | Same, evaluated at round 25 | r25 only | `<= 25 s` | `N/A` | `N/A` | `N/A` | N/A |
| `herdedOut` | Pressured exits taken via the single open way left by defenders | `run` | `>= 60%` | `83.3%` | `44.4%` | `56.3%` | **FAIL** |
| `ambushOpens` | Of herded exits, ambush opens fire within 4 s | `run` | `>= 70%` | `50.0%` | `100.0%` | `83.3%` | PASS* |
| `ambushesSet` | Ambushes set per round (mean; target also requires `>= 50%` sprung) | all | `>= 1.5` | `1.89` | `0.71` | `1.30` | **FAIL** |
| `coverTime` | Time men within 40 m spend at a cover spot or in a rush `<= 5 s` | all | `>= 85%` | `29.3%` | `30.3%` | `29.3%` | **FAIL** |
| `cleanEntries` | Room entries with grenade/flash first or through two doors within 1.5 s | all | `>= 80%` | `35.0%` | `33.3%` | `34.2%` | **FAIL** |
| `doorwayDeaths` | Men killed in the doorway per room entry | all | `<= 1` | `0.13` | `0.17` | `0.15` | PASS |
| `thinCoverAfter` | Men still behind thin cover 10 s after 3 hits through thin cover in 1 min | `wallshoot` | `<= 10%` | `24.6%` | `57.5%` | `45.6%` | **FAIL** |
| `throughCoverDrop` | Drop in hits-through-cover/min after 3 hits in 1 min | `wallshoot` | `>= 60%` | `-2.5%` | `-135.1%` | `-43.4%` | **FAIL** |
| `swordLoneKills` | Sword bot's kills of a man with no ally within 6 m | `sword` | `<= 25%` | `65.5%` | `70.4%` | `67.8%` | **FAIL** |
| `swordKillDrop` | Sword bot kills/min reduction vs Round-10 baseline | `sword` | `>= 30%` | `N/A` (base `25.29`) | `N/A` (base `20.51`) | `N/A` (base `24.52`) | Baseline |
| `flamerNear` | Man-time within 12 m of flamethrower bot | `flamer` | `<= 15%` | `24.1%` | `15.0%` | `22.7%` | **FAIL** |
| `ordersLead` | Platoon orders spoken `>= 1 s` before the squad moves (Stage 2C) | all | `>= 100%` | `N/A` (0 orders) | `N/A` (0 orders) | `N/A` | Stage 2C |
| `ordersFalse` | Phantom platoon orders naming a place the squad never moves to (Stage 2C) | all | `<= 0` | `N/A` (0 orders) | `N/A` (0 orders) | `N/A` | Stage 2C |
| `leaderlessOrders` | Platoon orders issued within 20 s of platoon leader death (Stage 2C) | all | `<= 0` | `N/A` (0 deaths) | `N/A` (0 deaths) | `N/A` | Stage 2C |
| `damageSame` | Fixed-range (10–30 m) dmg/man/min drift vs Round-10 baseline | all | `<= 10%` | `N/A` (base `21.8`) | `N/A` (base `52.6`) | `N/A` (base `31.5`) | Baseline |
| `thinkMs` | Platoon leader think time per 2 s tick (Stage 2C) | all | `<= 0.3 ms` | `0.000 ms` | `0.000 ms` | `0.000 ms` | Stage 2C |

\*Note on `herdedOut` / `ambushOpens`: at Round 10 there is no platoon actively leaving a single exit open into an L-ambush, so Kill House `run` only had `9` pressured all-but-one exits across all 5 seeds (`6/9` took the open way; `3/6` took fire within 4 s). On Office `run`, `21/49` (`44.4%` median) took the sole open exit.

### Supplementary Round-10 Reference Baselines (Section 2.4 Sub-Metrics)

| Metric | Kill House (R10) | The Office (R10) | Combined (R10) | Stage 2B/2C Reference |
| :--- | ---: | ---: | ---: | :--- |
| Sword kills/min (median, `sword` bot) | `25.29` | `20.51` | `24.52` | Target `>= 30%` drop (`<= 17.70` KH / `<= 14.36` Office) |
| Fixed-range (10–30 m) dmg/man/min (median, all bots) | `21.8` | `52.6` | `31.5` | Stage 2C must stay within `+-10%` (`damageSame`) |
| Overall dmg/man/min (median, all bots) | `29.3` | `37.9` | `37.0` | Diagnostic (all ranges) |
| Ambushes sprung / set (totals across 35 runs/map) | `25 / 66` (`37.9%`) | `10 / 25` (`40.0%`) | `35 / 91` (`38.5%`) | Target `>= 50%` sprung on player |
| Wall-shoot call latency (`wallCallLatencyS`) | `N/A` (never called) | `N/A` (never called) | `N/A` | Target `<= 3 s` after 3rd through-cover hit |
| Wall-shoot through-thin hits per run (range across 5 seeds) | `49–85` | `93–133` | `49–133` | Confirms `wallshoot` bot reliably triggers `wallHits=3` |
| Flamer doorway stacks within 14 m (total across 5 seeds) | `0` | `1` | `1` | Target `0` stacks within 14 m of flamer |
| Camper `exitsShut` median (`camp` bot only) | `120.0 s` | `63.7 s` | `120.0 s` | Neither map closes a camper's room within `35 s` |

---

## Per-Seed & Per-Bot Baseline Results

Column key: `CovMoves` = `coveredMoves`, `Flank` = `flankRate`, `UnseenDmg` = `unseenDamage`, `ExitsShut` = `exitsShutMedianS` (`120.0s` denotes right-censored multi-exit room stay `>= 15 s` that never shut all exits), `Herded` = `herdedOut`, `AmbushOpen` = `ambushOpens`, `Ambush (S/P)` = `ambushesSet/ambushesSprung` (bot summary rows show per-round means), `CoverTime` = `coverTime`, `CleanEnt` = `cleanEntries`, `DoorDth` = `doorwayDeaths`, `ThinAfter` = `thinCoverAfter`, `WallDrop` = `throughCoverDrop`, `SwordLone` = `swordLoneKills`, `SwordKPM` = `swordKillsPerMin`, `FlamerNear` = `flamerNear`, `FlamerStk` = `flamerDoorwayStacks`, `Dmg/Man/m` = `damagePerManPerMinFixedRange`. Radio honesty (`ordersLead`, `ordersFalse`, `leaderlessOrders`) and `thinkMs` were `N/A` / `0` / `0.000 ms` across all 70 Round-10 runs and are omitted from the wide tables below.

### Kill House (`map=killhouse`, `round=10`, `seeds=1..5`)

| Bot | Seed | CovMoves | Flank | UnseenDmg | ExitsShut | Herded | AmbushOpen | Ambush (S/P) | CoverTime | CleanEnt | DoorDth | ThinAfter | WallDrop | SwordLone | SwordKPM | FlamerNear | FlamerStk | Dmg/Man/m | Kills | Deaths | CombatS | NaN |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| camp | 1 | 90.3% | 100.0% | 20.5% | 120.0s | N/A | N/A | 1/0 | 29.9% | 46.7% | 0.40 | N/A | N/A | N/A | N/A | N/A | 0 | 36.5 | 10 | 18 | 120.0 | 0 |
| camp | 2 | 91.9% | 100.0% | 28.7% | 120.0s | N/A | N/A | 0/0 | 24.6% | 68.8% | 0.09 | N/A | N/A | N/A | N/A | N/A | 0 | 46.9 | 15 | 40 | 120.0 | 0 |
| camp | 3 | 92.2% | 100.0% | 28.0% | 120.0s | N/A | N/A | 1/0 | 27.6% | 63.2% | 0.37 | N/A | N/A | N/A | N/A | N/A | 0 | 29.9 | 10 | 41 | 120.0 | 0 |
| camp | 4 | 80.0% | 100.0% | 53.5% | 120.0s | N/A | N/A | 0/0 | 42.0% | 47.6% | 0.24 | N/A | N/A | N/A | N/A | N/A | 0 | 44.8 | 14 | 49 | 120.0 | 0 |
| camp | 5 | 75.4% | 100.0% | 32.3% | 120.0s | N/A | N/A | 0/0 | 28.8% | 22.2% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 58.3 | 10 | 21 | 120.0 | 0 |
| **camp med** | **1–5** | **90.3%** | **100.0%** | **28.7%** | **120.0s** | **N/A** | **N/A** | **0.40/0.00** | **28.8%** | **47.6%** | **0.24** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **44.8** | **10** | **40** | **120.0** | **0** |
| run | 1 | 80.0% | N/A | 36.0% | N/A | 100.0% | 0.0% | 0/0 | 9.7% | 0.0% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 18.8 | 4 | 3 | 120.0 | 0 |
| run | 2 | 91.8% | N/A | 56.1% | N/A | 66.7% | 50.0% | 2/0 | 18.3% | 38.5% | 0.08 | N/A | N/A | N/A | N/A | N/A | 0 | 19.7 | 6 | 5 | 120.0 | 0 |
| run | 3 | 85.9% | N/A | 56.5% | N/A | 0.0% | N/A | 5/0 | 28.3% | 28.6% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 23.5 | 8 | 7 | 120.0 | 0 |
| run | 4 | 87.9% | N/A | 53.2% | 0.0s | N/A | N/A | 5/3 | 21.3% | 62.5% | 0.13 | N/A | N/A | N/A | N/A | N/A | 0 | 11.1 | 4 | 7 | 120.0 | 0 |
| run | 5 | 92.6% | N/A | 73.7% | N/A | 100.0% | 100.0% | 4/1 | 29.4% | 58.3% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 17.1 | 6 | 4 | 120.0 | 0 |
| **run med** | **1–5** | **87.9%** | **N/A** | **56.1%** | **0.0s** | **83.3%** | **50.0%** | **3.20/0.80** | **21.3%** | **38.5%** | **0.08** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **18.8** | **6** | **5** | **120.0** | **0** |
| strafe | 1 | 90.8% | 0.0% | 60.6% | 120.0s | N/A | N/A | 3/1 | 20.5% | 25.0% | 0.13 | N/A | N/A | N/A | N/A | N/A | 0 | 21.8 | 8 | 7 | 120.0 | 0 |
| strafe | 2 | 84.2% | N/A | 43.1% | 120.0s | N/A | N/A | 3/1 | 16.3% | 27.3% | 0.09 | N/A | N/A | N/A | N/A | N/A | 0 | 8.3 | 11 | 5 | 120.0 | 0 |
| strafe | 3 | 86.9% | 100.0% | 24.2% | 120.0s | 0.0% | N/A | 3/3 | 12.0% | 20.0% | 0.13 | N/A | N/A | N/A | N/A | N/A | 0 | 4.2 | 8 | 3 | 120.0 | 0 |
| strafe | 4 | 88.9% | N/A | 34.2% | N/A | N/A | N/A | 2/1 | 19.6% | 35.0% | 0.05 | N/A | N/A | N/A | N/A | N/A | 0 | 18.9 | 9 | 6 | 120.0 | 0 |
| strafe | 5 | 72.7% | 100.0% | 43.9% | 120.0s | N/A | N/A | 4/0 | 22.9% | 23.1% | 0.08 | N/A | N/A | N/A | N/A | N/A | 0 | 13.8 | 8 | 2 | 120.0 | 0 |
| **strafe med** | **1–5** | **86.9%** | **100.0%** | **43.1%** | **120.0s** | **0.0%** | **N/A** | **3.00/1.20** | **19.6%** | **25.0%** | **0.09** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **13.8** | **8** | **5** | **120.0** | **0** |
| sword | 1 | 21.2% | N/A | 24.1% | N/A | N/A | N/A | 0/0 | 67.7% | N/A | N/A | N/A | N/A | 69.0% | 30.68 | N/A | 0 | 81.0 | 29 | 6 | 56.7 | 0 |
| sword | 2 | 66.7% | 100.0% | 50.2% | N/A | N/A | N/A | 0/0 | 34.7% | 41.7% | 0.58 | N/A | N/A | 44.4% | 17.42 | N/A | 0 | 115.3 | 27 | 13 | 93.0 | 0 |
| sword | 3 | 29.0% | N/A | 10.7% | N/A | N/A | N/A | 1/0 | 42.7% | 0.0% | 4.00 | N/A | N/A | 60.7% | 25.29 | N/A | 0 | 9.7 | 28 | 3 | 66.4 | 0 |
| sword | 4 | 43.9% | 100.0% | 42.3% | N/A | N/A | N/A | 0/0 | 58.2% | N/A | N/A | N/A | N/A | 65.5% | 27.80 | N/A | 0 | 88.4 | 29 | 6 | 62.6 | 0 |
| sword | 5 | 43.5% | N/A | 23.8% | N/A | N/A | N/A | 0/0 | 55.0% | 0.0% | 1.33 | N/A | N/A | 76.7% | 24.76 | N/A | 0 | 32.5 | 30 | 4 | 72.7 | 0 |
| **sword med** | **1–5** | **43.5%** | **100.0%** | **24.1%** | **N/A** | **N/A** | **N/A** | **0.20/0.00** | **55.0%** | **0.0%** | **1.33** | **N/A** | **N/A** | **65.5%** | **25.29** | **N/A** | **0** | **81.0** | **29** | **6** | **66.4** | **0** |
| flamer | 1 | 86.7% | 100.0% | 13.1% | 120.0s | 33.3% | 0.0% | 0/0 | 22.5% | 0.0% | 0.00 | N/A | N/A | N/A | N/A | 23.4% | 0 | 17.1 | 2 | 16 | 120.0 | 0 |
| flamer | 2 | 94.5% | 100.0% | 16.2% | 61.6s | 33.3% | 0.0% | 0/0 | 16.6% | 52.9% | 0.00 | N/A | N/A | N/A | N/A | 28.7% | 0 | 24.4 | 8 | 23 | 120.0 | 0 |
| flamer | 3 | 95.4% | 100.0% | 17.4% | 120.0s | 0.0% | N/A | 1/1 | 26.2% | 44.4% | 0.00 | N/A | N/A | N/A | N/A | 30.1% | 0 | 26.8 | 3 | 26 | 120.0 | 0 |
| flamer | 4 | 96.2% | 100.0% | 23.5% | 1.9s | N/A | N/A | 2/2 | 25.5% | 0.0% | 0.00 | N/A | N/A | N/A | N/A | 22.0% | 0 | 31.6 | 6 | 28 | 120.0 | 0 |
| flamer | 5 | 91.7% | 100.0% | 24.1% | 0.0s | 33.3% | 100.0% | 3/2 | 30.3% | 40.0% | 0.10 | N/A | N/A | N/A | N/A | 24.1% | 0 | 29.4 | 7 | 19 | 120.0 | 0 |
| **flamer med** | **1–5** | **94.5%** | **100.0%** | **17.4%** | **61.6s** | **33.3%** | **0.0%** | **1.20/1.00** | **25.5%** | **40.0%** | **0.00** | **N/A** | **N/A** | **N/A** | **N/A** | **24.1%** | **0** | **26.8** | **6** | **23** | **120.0** | **0** |
| wallshoot | 1 | 49.1% | N/A | 62.2% | 120.0s | N/A | N/A | 2/1 | 37.2% | 61.5% | 0.77 | 36.3% | -28.9% | N/A | N/A | N/A | 0 | 7.7 | 26 | 1 | 115.9 | 0 |
| wallshoot | 2 | 58.9% | N/A | 37.7% | N/A | N/A | N/A | 2/0 | 25.6% | 16.7% | 0.25 | 21.7% | 15.3% | N/A | N/A | N/A | 0 | 1.4 | 27 | 0 | 90.3 | 0 |
| wallshoot | 3 | 67.6% | 100.0% | 33.0% | 120.0s | N/A | N/A | 1/0 | 29.6% | 35.7% | 0.50 | 31.1% | -19.8% | N/A | N/A | N/A | 0 | 13.3 | 28 | 1 | 120.0 | 0 |
| wallshoot | 4 | 48.3% | 100.0% | 12.5% | 120.0s | N/A | N/A | 5/2 | 33.5% | 11.1% | 0.00 | 20.7% | -2.5% | N/A | N/A | N/A | 0 | 4.8 | 23 | 1 | 120.0 | 0 |
| wallshoot | 5 | 64.2% | 100.0% | 24.9% | 120.0s | N/A | N/A | 3/3 | 39.5% | 57.1% | 1.00 | 24.6% | 9.9% | N/A | N/A | N/A | 0 | 12.8 | 27 | 0 | 120.0 | 0 |
| **wallshoot med** | **1–5** | **58.9%** | **100.0%** | **33.0%** | **120.0s** | **N/A** | **N/A** | **2.60/1.20** | **33.5%** | **35.7%** | **0.50** | **24.6%** | **-2.5%** | **N/A** | **N/A** | **N/A** | **0** | **7.7** | **27** | **1** | **120.0** | **0** |
| snipe | 1 | 69.6% | N/A | 6.1% | N/A | N/A | N/A | 1/0 | 29.6% | 0.0% | 0.50 | N/A | N/A | N/A | N/A | N/A | 0 | 64.9 | 14 | 12 | 120.0 | 0 |
| snipe | 2 | 80.9% | N/A | 18.7% | N/A | N/A | N/A | 3/0 | 32.9% | 40.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 21.9 | 16 | 3 | 120.0 | 0 |
| snipe | 3 | 78.0% | N/A | 25.2% | N/A | N/A | N/A | 4/2 | 29.3% | 25.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 16.5 | 21 | 3 | 120.0 | 0 |
| snipe | 4 | 47.6% | N/A | 13.4% | N/A | N/A | N/A | 2/1 | 45.9% | 0.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 28.7 | 16 | 2 | 120.0 | 0 |
| snipe | 5 | 46.3% | N/A | 36.0% | N/A | N/A | N/A | 3/1 | 32.6% | 50.0% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 19.1 | 15 | 4 | 120.0 | 0 |
| **snipe med** | **1–5** | **69.6%** | **N/A** | **18.7%** | **N/A** | **N/A** | **N/A** | **2.60/0.80** | **32.6%** | **25.0%** | **0.00** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **21.9** | **16** | **3** | **120.0** | **0** |

### The Office (`map=office`, `round=10`, `seeds=1..5`)

| Bot | Seed | CovMoves | Flank | UnseenDmg | ExitsShut | Herded | AmbushOpen | Ambush (S/P) | CoverTime | CleanEnt | DoorDth | ThinAfter | WallDrop | SwordLone | SwordKPM | FlamerNear | FlamerStk | Dmg/Man/m | Kills | Deaths | CombatS | NaN |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| camp | 1 | 50.0% | 100.0% | 0.0% | 120.0s | N/A | N/A | 0/0 | 18.1% | 50.0% | 0.50 | N/A | N/A | N/A | N/A | N/A | 0 | 2.0 | 6 | 0 | 120.0 | 0 |
| camp | 2 | 80.5% | 100.0% | 7.3% | 5.3s | N/A | N/A | 0/0 | 24.6% | 69.2% | 0.23 | N/A | N/A | N/A | N/A | N/A | 0 | 9.3 | 8 | 11 | 120.0 | 0 |
| camp | 3 | 86.9% | 100.0% | 18.9% | 120.0s | N/A | N/A | 1/0 | 16.3% | 75.0% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 57.7 | 8 | 34 | 120.0 | 0 |
| camp | 4 | 78.8% | 100.0% | 35.9% | 28.8s | N/A | N/A | 0/0 | 32.9% | 66.7% | 0.33 | N/A | N/A | N/A | N/A | N/A | 0 | 35.6 | 5 | 10 | 120.0 | 0 |
| camp | 5 | 89.5% | 100.0% | 36.2% | 63.7s | N/A | N/A | 0/0 | 30.8% | 100.0% | 3.00 | N/A | N/A | N/A | N/A | N/A | 0 | 13.6 | 8 | 15 | 120.0 | 0 |
| **camp med** | **1–5** | **80.5%** | **100.0%** | **18.9%** | **63.7s** | **N/A** | **N/A** | **0.20/0.00** | **24.6%** | **69.2%** | **0.33** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **13.6** | **8** | **11** | **120.0** | **0** |
| run | 1 | 92.2% | N/A | 40.8% | 0.0s | 60.0% | 33.3% | 0/0 | 16.0% | 0.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 42.0 | 5 | 7 | 120.0 | 0 |
| run | 2 | 91.3% | N/A | 61.4% | 0.0s | 27.3% | 66.7% | 0/0 | 25.3% | 11.1% | 0.11 | N/A | N/A | N/A | N/A | N/A | 0 | 74.9 | 6 | 12 | 120.0 | 0 |
| run | 3 | 97.7% | N/A | 62.5% | 0.0s | 56.3% | 100.0% | 1/1 | 17.9% | 11.1% | 0.11 | N/A | N/A | N/A | N/A | N/A | 0 | 45.9 | 9 | 9 | 120.0 | 0 |
| run | 4 | 96.7% | N/A | 46.2% | 0.0s | 44.4% | 100.0% | 2/1 | 25.5% | 25.0% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 100.5 | 10 | 23 | 120.0 | 0 |
| run | 5 | 89.9% | N/A | 41.6% | 0.0s | 25.0% | 100.0% | 1/0 | 27.5% | 83.3% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 44.9 | 10 | 9 | 120.0 | 0 |
| **run med** | **1–5** | **92.2%** | **N/A** | **46.2%** | **0.0s** | **44.4%** | **100.0%** | **0.80/0.40** | **25.3%** | **11.1%** | **0.11** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **45.9** | **9** | **9** | **120.0** | **0** |
| strafe | 1 | 90.4% | 100.0% | 43.3% | 120.0s | 0.0% | N/A | 1/0 | 23.5% | 81.8% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 36.5 | 7 | 9 | 120.0 | 0 |
| strafe | 2 | 99.1% | 100.0% | 38.4% | 0.1s | 0.0% | N/A | 3/1 | 16.7% | 33.3% | 0.17 | N/A | N/A | N/A | N/A | N/A | 0 | 33.3 | 6 | 8 | 120.0 | 0 |
| strafe | 3 | 92.7% | N/A | 29.4% | 0.8s | 33.3% | 0.0% | 2/0 | 21.0% | 72.7% | 0.27 | N/A | N/A | N/A | N/A | N/A | 0 | 52.6 | 15 | 14 | 120.0 | 0 |
| strafe | 4 | 86.2% | 100.0% | 27.3% | 120.0s | 50.0% | 0.0% | 1/1 | 38.8% | 0.0% | 0.33 | N/A | N/A | N/A | N/A | N/A | 0 | 30.2 | 6 | 2 | 120.0 | 0 |
| strafe | 5 | 96.2% | 100.0% | 28.8% | 0.0s | 66.7% | 100.0% | 0/0 | 33.5% | 50.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 35.4 | 16 | 7 | 120.0 | 0 |
| **strafe med** | **1–5** | **92.7%** | **100.0%** | **29.4%** | **0.8s** | **33.3%** | **0.0%** | **1.40/0.40** | **23.5%** | **50.0%** | **0.17** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **35.4** | **7** | **8** | **120.0** | **0** |
| sword | 1 | 42.9% | N/A | 36.1% | 0.0s | 0.0% | N/A | 0/0 | 59.4% | N/A | N/A | N/A | N/A | 66.7% | 18.32 | N/A | 0 | 256.0 | 30 | 14 | 98.2 | 0 |
| sword | 2 | 71.4% | N/A | 55.7% | N/A | 0.0% | N/A | 0/0 | 49.8% | N/A | N/A | N/A | N/A | 66.7% | 27.90 | N/A | 0 | 365.7 | 27 | 14 | 58.1 | 0 |
| sword | 3 | 55.0% | N/A | 34.9% | N/A | N/A | N/A | 0/0 | 61.9% | 0.0% | 0.00 | N/A | N/A | 70.4% | 20.51 | N/A | 0 | 253.8 | 27 | 7 | 79.0 | 0 |
| sword | 4 | 50.0% | N/A | 23.0% | N/A | N/A | N/A | 0/0 | 62.7% | N/A | N/A | N/A | N/A | 74.1% | 24.29 | N/A | 0 | 211.6 | 27 | 8 | 66.7 | 0 |
| sword | 5 | 68.2% | 100.0% | 40.8% | N/A | N/A | N/A | 0/0 | 39.8% | 0.0% | 4.00 | N/A | N/A | 80.0% | 16.34 | N/A | 0 | 122.4 | 30 | 5 | 110.1 | 0 |
| **sword med** | **1–5** | **55.0%** | **100.0%** | **36.1%** | **0.0s** | **0.0%** | **N/A** | **0.00/0.00** | **59.4%** | **0.0%** | **2.00** | **N/A** | **N/A** | **70.4%** | **20.51** | **N/A** | **0** | **253.8** | **27** | **8** | **79.0** | **0** |
| flamer | 1 | 91.5% | 100.0% | 28.1% | N/A | 0.0% | N/A | 0/0 | 14.8% | 33.3% | 0.00 | N/A | N/A | N/A | N/A | 15.0% | 0 | 55.5 | 7 | 17 | 120.0 | 0 |
| flamer | 2 | 94.1% | 100.0% | 32.1% | 0.5s | 0.0% | N/A | 2/0 | 22.1% | 50.0% | 0.33 | N/A | N/A | N/A | N/A | 24.6% | 0 | 31.3 | 6 | 16 | 120.0 | 0 |
| flamer | 3 | 97.3% | 100.0% | 29.7% | 120.0s | N/A | N/A | 0/0 | 23.8% | 50.0% | 0.00 | N/A | N/A | N/A | N/A | 20.0% | 1 | 91.4 | 10 | 23 | 120.0 | 0 |
| flamer | 4 | 91.5% | 100.0% | 23.6% | N/A | N/A | N/A | 2/1 | 30.3% | 100.0% | 0.00 | N/A | N/A | N/A | N/A | 10.6% | 0 | 74.5 | 7 | 14 | 120.0 | 0 |
| flamer | 5 | 95.8% | 100.0% | 28.6% | N/A | 0.0% | N/A | 0/0 | 34.9% | N/A | N/A | N/A | N/A | N/A | N/A | 10.0% | 0 | 163.7 | 5 | 20 | 120.0 | 0 |
| **flamer med** | **1–5** | **94.1%** | **100.0%** | **28.6%** | **60.3s** | **0.0%** | **N/A** | **0.80/0.20** | **23.8%** | **50.0%** | **0.00** | **N/A** | **N/A** | **N/A** | **N/A** | **15.0%** | **0** | **74.5** | **7** | **17** | **120.0** | **0** |
| wallshoot | 1 | 69.0% | 100.0% | 14.3% | 62.9s | N/A | N/A | 1/1 | 31.8% | 0.0% | 1.00 | 65.2% | -170.6% | N/A | N/A | N/A | 0 | 10.8 | 26 | 2 | 93.5 | 0 |
| wallshoot | 2 | 61.5% | N/A | 0.0% | 120.0s | N/A | N/A | 2/1 | 32.9% | 100.0% | 1.00 | 57.1% | -65.6% | N/A | N/A | N/A | 0 | 0.0 | 26 | 0 | 110.8 | 0 |
| wallshoot | 3 | 51.2% | 100.0% | 27.9% | 3.6s | 0.0% | N/A | 1/0 | 23.0% | 0.0% | 0.00 | 55.0% | -135.1% | N/A | N/A | N/A | 0 | 1.3 | 29 | 0 | 96.4 | 0 |
| wallshoot | 4 | 48.1% | 100.0% | 29.0% | 120.0s | N/A | N/A | 3/3 | 38.3% | 0.0% | 1.00 | 57.5% | -57.9% | N/A | N/A | N/A | 0 | 9.1 | 24 | 0 | 120.0 | 0 |
| wallshoot | 5 | 48.9% | N/A | 7.0% | N/A | N/A | N/A | 1/0 | 37.8% | 0.0% | 1.00 | 69.6% | -180.7% | N/A | N/A | N/A | 0 | 0.0 | 20 | 1 | 120.0 | 0 |
| **wallshoot med** | **1–5** | **51.2%** | **100.0%** | **14.3%** | **91.5s** | **0.0%** | **N/A** | **1.60/1.00** | **32.9%** | **0.0%** | **1.00** | **57.5%** | **-135.1%** | **N/A** | **N/A** | **N/A** | **0** | **1.3** | **26** | **0** | **110.8** | **0** |
| snipe | 1 | 45.5% | N/A | 58.2% | N/A | N/A | N/A | 0/0 | 38.4% | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 0 | 169.5 | 5 | 2 | 120.0 | 0 |
| snipe | 2 | 40.0% | N/A | 28.3% | N/A | N/A | N/A | 0/0 | 25.4% | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 0 | 223.1 | 21 | 8 | 120.0 | 0 |
| snipe | 3 | 50.0% | 0.0% | 19.9% | N/A | N/A | N/A | 0/0 | 44.1% | 0.0% | 0.00 | N/A | N/A | N/A | N/A | N/A | 0 | 54.3 | 21 | 2 | 120.0 | 0 |
| snipe | 4 | 51.7% | N/A | 23.2% | N/A | N/A | N/A | 0/0 | 24.8% | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 0 | 204.5 | 18 | 8 | 120.0 | 0 |
| snipe | 5 | 58.3% | N/A | 44.9% | N/A | N/A | N/A | 1/0 | 41.4% | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 0 | 217.1 | 19 | 9 | 120.0 | 0 |
| **snipe med** | **1–5** | **50.0%** | **0.0%** | **28.3%** | **N/A** | **N/A** | **N/A** | **0.20/0.00** | **38.4%** | **0.0%** | **0.00** | **N/A** | **N/A** | **N/A** | **N/A** | **N/A** | **0** | **204.5** | **19** | **8** | **120.0** | **0** |

---

## Key Takeaways for Stages 2B & 2C

1. **Cover discipline (`coverTime`: `29.3%` vs `>= 85%`) & thin cover (`thinCoverAfter`: `45.6%` vs `<= 10%`, `throughCoverDrop`: `-43.4%` vs `>= 60%`)** are the single largest baseline shortfalls. Stage 2B's cover-thickness tagging (`isThin` / thick vs thin bitmasks) and 5 s rush cap, plus Stage 2C's wall-shooting callout ("He's shooting through the drywall! Get behind concrete!"), directly address both.
2. **Unseen / crossfire damage (`unseenDamage`: `29.2%` vs `>= 50%`)** aligns closely with the proposal's prior measurement (`33.5%`). While independent squads occasionally flank during long fights (`flankCamper`/`flankStrafer` `100%`), most incoming fire still arrives from inside the player's forward cone rather than coordinated pin-and-envelop or rear/side hammers.
3. **Room containment (`exitsShut`: `120.0 s` on Kill House, `63.7 s` for `camp` on Office vs `<= 35 s`) and clean room entries (`cleanEntries`: `34.2%` vs `>= 80%`)** confirm squads currently trickle through single doors without coordinated blocking parties, synchronized 1.5 s two-door breaches, or reliable grenade/flash lead-ins.
4. **Counter-habit gaps are wide open:**
   - **Sword bot:** `65.5%` (KH) / `70.4%` (Office) of sword kills happen on isolated men with no ally within 6 m (`<= 25%` target), cutting through full rounds in `57–110 s` at `20.51–25.29` kills/min.
   - **Flamer bot:** men spend `24.1%` (KH) / `15.0%` (Office) of combat time within 12 m (`<= 15%` target), with `1` doorway stack within 14 m on Office.
   - **Sniper bot:** `coveredMoves` drops to `69.6%` (KH) / `50.0%` (Office) as squads cross long outdoor lanes without smoke or bounding overwatch.
5. **Ambushes & herding:** mean ambushes set per round are `1.30` combined (`1.89` KH, `0.71` Office) with only `38.5%` sprung (`35/91`), well short of `>= 1.5` set and `>= 50%` sprung on both maps.
6. **Stage 2C radio honesty & budget hooks** (`overtime:order`, `overtime:scheme`, `overtime:fact`, `outpost.platoon`) are wired and idle at Round 10 (`0` orders, `0.000 ms` think time), ready to measure Stage 2C's 200-order honesty checks and `<= 0.3 ms` think budget out of the box.
