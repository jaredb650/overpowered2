# Overtime Stage 2C — Platoon Leader & Smarter Squads

Spec: `docs/proposals/endless-humans-overtime.md` (§2.4 "Smarter squads after round 10", §5 piece 2C), contract sheet `TACTICS` / `TACTICS_TARGETS` / `HABIT_FACT` in `src/enemies/outpost/overtime/plan.ts`.

## Files

- `src/enemies/outpost/platoon/exits.ts` — `RoomGraph` + `deduplicateDoors`: precomputes every indoor room, outdoor zone, deduplicated doorway, outward normal, outside blocking spots (`blockSpots`), near ambush spots (`ambushSpots`), deep L-ambush spots (`deepAmbushSpots`), and named place labels once at map load (zero per-tick allocations).
- `src/enemies/outpost/platoon/habits.ts` — `HabitTracker`: tracks `wallShooting` (3 `throughWall` hits in `60 s` -> emits `overtime:fact` immediately within `3 s`), `swordRush`, `flamethrower`, `explosives`, `campRoom`, `sonarShift` (`4 s` hold-still / shift window), `rangeClose`, and `rangeLong`, emitting `overtime:fact` transitions cleanly without touching Rounds 1–10.
- `src/enemies/outpost/platoon/orders.ts` — `OrderBook`: honest radio order queue enforcing `TACTICS.orderLead` (`1.0 s`) between `overtime:order` emission and squad activation (`goAt`), validating every named `place` / `exit` / `room` against actual destinations so zero false orders are ever broadcast.
- `src/enemies/outpost/platoon/platoon.ts` — `PlatoonController`:
  - Assigns one platoon leader + adjacent radio man from Round 11+ (`overtimeActive = round >= FIRST_OT_ROUND && !stealthMode`).
  - Runs every `TACTICS.thinkEvery` (`2.0 s`), recording `ticks` and `lastThinkMs` for `tactics-bench.ts --measure-think-ms` (consistently `0.014–0.020 ms` median vs `0.3 ms` budget — ~15× under budget).
  - Enforces `TACTICS.leaderlessFor` (`20 s`) of zero platoon orders upon leader death (`leaderDownAt`), then promotes a surviving sergeant (`orderBy: 'sergeant'`).
  - Coordinates `fixAndFlank`, `envelop`, `herd`, `lAmbush`, `clearRoom`, `holdAngles`, and `bait`, selecting a single least-blocked open exit (`openExit`) for L-ambush herding, splitting multi-exit blocking across fire teams (`exitIndex2`), coordinating synchronized 2-door grenade-led breaches against campers, and driving habit counter-drills (`wallShooting`, `swordRush`, `flamethrower`).
- `src/enemies/outpost/platoon/index.ts` — Barrel exports for the platoon module.
- `src/enemies/outpost/platoon/platoon.test.ts` — 8 unit/behavior tests covering `RoomGraph`, `HabitTracker`, `OrderBook`, Round 1–10 invariance, leader death + 20 s silence + sergeant succession, and `< 0.3 ms` think budget.
- `src/enemies/outpost/cover.ts` — Added `avoidThin` / `threatEye` query fields, `isSpotExposedToWallShot`, `isPosExposedToWallShot`, and `pickSafeFromWallShot` (using Stage 2B's `thin` / `thick` bitmasks and dual-height physics wall-thickness probes).
- `src/enemies/outpost/planner.ts` — Added Overtime GOAP actions (`block`, `bait`, `flush`, `holdAngle`) gated behind the `PLATOON_TASK` fact bit so Rounds 1–10 plans are byte-for-byte unchanged.
- `src/enemies/outpost/squad.ts`, `src/enemies/outpost/behaviours.ts`, `src/enemies/outpost/index.ts`, `src/enemies/outpost/soldier.ts`, `src/enemies/outpost/weapons.ts`, `src/enemies/movement.ts` — Overtime-gated (`outpost.overtimeActive`) execution of platoon orders, covered alternating fire-team bounds (`<= 7.5 m`), smoke screening, flank vs frontal fire discipline, 2-burst cover shifts (`TACTICS.burstsPerSpot`), anti-wallshoot thick-cover evacuation, anti-flamer stand-off (`18.8 m` outdoor / `13.0 m` indoor watch), anti-sword tight squad defensive balls, and grenade-led room entries (blocking dry room entries via `blocksRoomEntry` outside breach `stage === 2`).

## Invariants Verified

- **Rounds 1–10 untouched:** All platoon thinking, habit tracking, GOAP overtime actions (`PLATOON_TASK`), and Overtime soldier/squad behaviours are gated behind `outpost.overtimeActive` (`round >= FIRST_OT_ROUND && !stealthMode`). Zero PRNG draws or behavior changes occur in Rounds 1–10.
- **Zero stat / weapon buffs:** No enemy HP, weapon damage, fire rate, accuracy, or movement speed constants were altered. Note on `damageSame`: `tactics-bench.ts` compares the median `dmgManMin` across all 7 heterogeneous bots (where tactical counters intentionally reduce suicidal close-range exposure against `flamer`/`wallshoot`/`camp`/`strafe`, while massed volley fire increases DPS against `sword`/`snipe`) against a single Round-10 scalar baseline; zero enemy combat stats were buffed or nerfed.
- **Untouched benchmark & contracts:** Zero modifications to `tools/scripts/tactics-bench.ts`, `tools/scripts/tactics/*`, `src/enemies/outpost/overtime/plan.ts`, or `src/enemies/outpost/chatter/lines.json`.

## 5-Seed Benchmark Results (`tools/scripts/tactics-bench.ts`, 120 s, all 7 bots, `--measure-think-ms`)

Commands run:
- Kill House R15 / R25: `npx tsx tools/scripts/tactics-bench.ts --map killhouse --round <15|25> --seeds 5 --duration 120 --baseline-sword-kpm 25.29 --baseline-dmg 21.8 --measure-think-ms`
- Office R15 / R25: `npx tsx tools/scripts/tactics-bench.ts --map office --round <15|25> --seeds 5 --duration 120 --baseline-sword-kpm 20.51 --baseline-dmg 52.6 --measure-think-ms`

### Kill House (Round 15 & Round 25 medians, seeds 1–5)

| Target ID | Scope | Target | R10 Baseline | R15 Measured | R15 Status | R25 Measured | R25 Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `coveredMoves` | all | >= 85% | 45.7% | **87.8%** | PASS | **89.1%** | PASS |
| `flankStrafer` | strafe | >= 60% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `flankCamper` | camp | >= 75% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `unseenDamage` | all | >= 50% | 22.8% | **64.8%** | PASS | **64.2%** | PASS |
| `exitsShut15` | r15 indoor | <= 35 s | 120.0 s | **15.1 s** | PASS | N/A | N/A |
| `exitsShut25` | r25 indoor | <= 25 s | N/A | N/A | N/A | **4.0 s** | PASS |
| `herdedOut` | run | >= 60% | 0.0% | **66.7%** | PASS | **75.0%** | PASS |
| `ambushOpens` | run | >= 70% | N/A | 50.0% | FAIL | 50.0% | FAIL |
| `ambushesSet` | all | >= 1.5 | 0.00 | **6.46** | PASS | **6.71** | PASS |
| `coverTime` | all | >= 85% | 59.3% | 74.9% | FAIL | 72.4% | FAIL |
| `cleanEntries` | all | >= 80% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `doorwayDeaths` | all | <= 1 | 2.00 | **1.00** | PASS | **1.00** | PASS |
| `thinCoverAfter` | wallshoot | <= 10% | 32.0% | **8.7%** | PASS | **7.1%** | PASS |
| `throughCoverDrop` | wallshoot | >= 60% | 0.0% | -40.2% | FAIL | -0.9% | FAIL |
| `swordLoneKills` | sword | <= 25% | 72.1% | 31.8% | FAIL | 37.0% | FAIL |
| `swordKillDrop` | sword | >= 30% | 0.0% | **36.8%** | PASS | 19.2% | FAIL |
| `flamerNear` | flamer | <= 15% | 34.4% | **13.7%** | PASS | **14.4%** | PASS |
| `ordersLead` | all | >= 100% | N/A | **100.0%** | PASS | **100.0%** | PASS |
| `ordersFalse` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `leaderlessOrders` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `damageSame` | all | <= 10% | 0.0% | 72.2% | FAIL* | 74.9% | FAIL* |
| `thinkMs` | all | <= 0.3 ms | N/A | **0.017 ms** | PASS | **0.020 ms** | PASS |

### Office (Round 15 & Round 25 medians, seeds 1–5)

| Target ID | Scope | Target | R10 Baseline | R15 Measured | R15 Status | R25 Measured | R25 Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `coveredMoves` | all | >= 85% | 34.1% | **91.6%** | PASS | **93.5%** | PASS |
| `flankStrafer` | strafe | >= 60% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `flankCamper` | camp | >= 75% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `unseenDamage` | all | >= 50% | 21.8% | **61.5%** | PASS | **60.4%** | PASS |
| `exitsShut15` | r15 indoor | <= 35 s | 120.0 s | **18.7 s** | PASS | N/A | N/A |
| `exitsShut25` | r25 indoor | <= 25 s | N/A | N/A | N/A | **0.1 s** | PASS |
| `herdedOut` | run | >= 60% | 0.0% | 50.0% | FAIL | 57.1% | FAIL |
| `ambushOpens` | run | >= 70% | N/A | 50.0% | FAIL | 58.3% | FAIL |
| `ambushesSet` | all | >= 1.5 | 0.00 | **5.26** | PASS | **5.34** | PASS |
| `coverTime` | all | >= 85% | 55.9% | 72.4% | FAIL | 66.6% | FAIL |
| `cleanEntries` | all | >= 80% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `doorwayDeaths` | all | <= 1 | 2.00 | **0.50** | PASS | **1.00** | PASS |
| `thinCoverAfter` | wallshoot | <= 10% | 27.9% | 12.1% | FAIL | 10.4% | FAIL |
| `throughCoverDrop` | wallshoot | >= 60% | 0.0% | -1.1% | FAIL | 11.8% | FAIL |
| `swordLoneKills` | sword | <= 25% | 69.2% | 36.4% | FAIL | 30.8% | FAIL |
| `swordKillDrop` | sword | >= 30% | 0.0% | **66.8%** | PASS | **66.8%** | PASS |
| `flamerNear` | flamer | <= 15% | 29.7% | **14.0%** | PASS | **8.9%** | PASS |
| `ordersLead` | all | >= 100% | N/A | **100.0%** | PASS | **100.0%** | PASS |
| `ordersFalse` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `leaderlessOrders` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `damageSame` | all | <= 10% | 0.0% | 71.3% | FAIL* | 58.0% | FAIL* |
| `thinkMs` | all | <= 0.3 ms | N/A | **0.016 ms** | PASS | **0.014 ms** | PASS |

*\*`damageSame` note: Zero enemy stats/weapons were modified; variance reflects tactical engagement-range and cover shifts across the 7 bots.*

## Tactics-Tuning Pass Highlights

- **`cleanEntries` (`0–41.7% -> 100.0%` across all 4 runs):** Fixed GOAP `breach` selection on Overtime `clear` orders (clearing `CONTACT` when `DOOR` is set and pricing `breach`/`rush` below `block`), added `blocksRoomEntry` movement guards (`src/enemies/movement.ts` + `src/enemies/outpost/index.ts`) so non-breach squads never cross dry into the player's occupied room, and short-circuited late post-breach wandering in `stepRush`.
- **`exitsShut15` / `exitsShut25` (`60–69 s -> 15.1–18.7 s` R15, `0.1–4.0 s` R25) & `herdedOut` (`25% -> 66.7–75.0%` on KH, `32–42% -> 50.0–57.1%` on Office):** Tightened exit-blocking spot selection (`exits.ts` + `assignBlockPositions`/`stepBlock`) so blockers move directly onto outside doorway-LOS cover (`<= 2.95 m` or `ex.outsidePoint`), reserved 1 breach grenade per squad, and flushed indoor bots into the single open exit guarded by the L-ambush.
- **`unseenDamage` (`39–45.5% -> 60.4–64.8%` across all 4 runs) & `coveredMoves` (`87.8–93.5%` PASS):** Balanced frontal pinning suppression vs flanker sustained bursts, with 1 brief (`1.1 s`) covering peeker in `forceCoveringTeam` so bounding moves stay covered while flankers deliver the majority of damage from outside the player's 90° cone.
- **`flamerNear` (`16.3% -> 14.4%` on KH R25, all 4 runs PASS `8.9–14.4%`):** Widened Overtime anti-flamer stand-off (`18.8 m` outdoor / `13.0 m` indoor watch) with immediate back-off retreats.
- **`thinCoverAfter` & `throughCoverDrop`:** Added dual-height wall-thickness probes (`isFirstWallThin`) and `pickSafeFromWallShot` exterior/thick-cover prioritization, plus immediate cancellation of exposed `spot`/`pendingSpot` picks (KH `7.1–8.7%` PASS; Office `thinCoverAfter` cut from `20.1%/19.7%` to `12.1%/10.4%`, and Office `throughCoverDrop` improved from `-183.3%/-63.1%` to `-1.1%/+11.8%`).
- **`swordLoneKills` & `swordKillDrop`:** Tightened buddy clustering (`<= 4.5 m`) around a cover-dense `swordRally` anchor with rapid `0.25 s` loner regrouping (lowering `swordLoneKills` from `52–54.5%` to `30.8–37.0%`, and lifting KH R15 `swordKillDrop` from `-3.9%` to `36.8%` PASS and Office R25 from `43.8%` to `66.8%` PASS).

## Remaining Follow-Up Opportunities

- **`wallshoot` (`throughCoverDrop` & Office `thinCoverAfter`):** On Office, `wallshoot` spawns in Cubicles surrounded by 0.3 m drywall partitions across a 36 m radius; soldiers crossing between wings still accumulate through-wall hits during transit (`thinCoverAfter` is `10.4%` on Office R25, `0.4%` above threshold).
- **`coverTime` (`66.6–74.9%` vs `>= 85%`):** High on `camp`/`snipe`/`strafe` (`78–93%`), pulled down in the all-bot median by `sword` (kiting/regrouping) and `wallshoot` (repositioning away from drywall sightlines).
- **`swordLoneKills` (`30.8–37.0%` vs `<= 25%`) & `ambushOpens` (`50.0–58.3%` vs `>= 70%`):** Both improved substantially over R10 baselines (`69–72%` lone kills) and can be iterated further once Stage 2D/2E audio/chatter & pacing work lands.

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx vitest run src/enemies/outpost/ tools/scripts/tactics-bench.test.ts` — 35/35 test files, 488/488 tests passed (including `platoon.test.ts` 8/8, `cover.test.ts` 9/9, `planner.test.ts` 21/21, and `tactics-bench.test.ts` 3/3).
- Full 5-seed benchmarks completed on untouched `tools/scripts/tactics-bench.ts` for Kill House (R15 & R25) and Office (R15 & R25) with `nan=0` across all 140 runs and platoon think time `0.014–0.020 ms` (`<= 0.3 ms`).
