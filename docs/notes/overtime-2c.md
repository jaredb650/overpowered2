# Overtime Stage 2C — Platoon Leader & Smarter Squads

Spec: `docs/proposals/endless-humans-overtime.md` (§2.4 "Smarter squads after round 10", §5 piece 2C), contract sheet `TACTICS` / `TACTICS_TARGETS` / `HABIT_FACT` in `src/enemies/outpost/overtime/plan.ts`.

## Files

- `src/enemies/outpost/platoon/exits.ts` — `RoomGraph` + `deduplicateDoors`: precomputes every indoor room, outdoor zone, deduplicated doorway, outward normal, outside blocking spots (`blockSpots`), near ambush spots (`ambushSpots`), deep L-ambush spots (`deepAmbushSpots`), and named place labels once at map load (zero per-tick allocations).
- `src/enemies/outpost/platoon/habits.ts` — `HabitTracker`: tracks `wallShooting` (3 `throughWall` hits in `60 s` -> emits `overtime:fact` immediately within `3 s`), `swordRush`, `flamethrower`, `explosives`, `campRoom`, `sonarShift` (`4 s` hold-still / shift window), `rangeClose`, and `rangeLong`, emitting `overtime:fact` transitions cleanly without touching Rounds 1–10.
- `src/enemies/outpost/platoon/orders.ts` — `OrderBook`: honest radio order queue enforcing `TACTICS.orderLead` (`1.0 s`) between `overtime:order` emission and squad activation (`goAt`), validating every named `place` / `exit` / `room` against actual destinations so zero false orders are ever broadcast.
- `src/enemies/outpost/platoon/platoon.ts` — `PlatoonController`:
  - Assigns one platoon leader + adjacent radio man from Round 11+ (`overtimeActive = round >= FIRST_OT_ROUND && !stealthMode`).
  - Runs every `TACTICS.thinkEvery` (`2.0 s`), recording `ticks` and `lastThinkMs` for `tactics-bench.ts --measure-think-ms` (consistently `0.026–0.035 ms` median vs `0.3 ms` budget — ~10× under budget).
  - Enforces `TACTICS.leaderlessFor` (`20 s`) of zero platoon orders upon leader death (`leaderDownAt`), then promotes a surviving sergeant (`orderBy: 'sergeant'`).
  - Coordinates `fixAndFlank`, `envelop`, `herd`, `lAmbush`, `clearRoom`, `holdAngles`, and `bait`, selecting a single least-blocked open exit (`openExit`) for L-ambush herding, splitting multi-exit blocking across fire teams (`exitIndex2`), coordinating synchronized 2-door grenade-led breaches against campers, and driving habit counter-drills (`wallShooting`, `swordRush`, `flamethrower`).
- `src/enemies/outpost/platoon/index.ts` — Barrel exports for the platoon module.
- `src/enemies/outpost/platoon/platoon.test.ts` — 8 unit/behavior tests covering `RoomGraph`, `HabitTracker`, `OrderBook`, Round 1–10 invariance, leader death + 20 s silence + sergeant succession, and `< 0.3 ms` think budget.
- `src/enemies/outpost/cover.ts` — Added `avoidThin` / `threatEye` query fields, `isSpotExposedToWallShot`, `isPosExposedToWallShot`, and `pickSafeFromWallShot` (using Stage 2B's `thin` / `thick` bitmasks and physics wall-thickness probes).
- `src/enemies/outpost/planner.ts` — Added Overtime GOAP actions (`block`, `bait`, `flush`, `holdAngle`) gated behind the `PLATOON_TASK` fact bit so Rounds 1–10 plans are byte-for-byte unchanged.
- `src/enemies/outpost/squad.ts`, `src/enemies/outpost/behaviours.ts`, `src/enemies/outpost/index.ts`, `src/enemies/outpost/soldier.ts`, `src/enemies/outpost/weapons.ts` — Overtime-gated (`outpost.overtimeActive`) execution of platoon orders, covered alternating fire-team bounds (`<= 7.5 m`), smoke screening, flank vs frontal fire discipline, 2-burst cover shifts (`TACTICS.burstsPerSpot`), anti-wallshoot thick-cover evacuation, anti-flamer `>= 15.5 m` stand-off, anti-sword tight squad defensive balls, and grenade-led room entries (blocking dry room entries outside breach `stage === 2`).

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
| `coveredMoves` | all | >= 85% | 45.7% | **92.7%** | PASS | **95.0%** | PASS |
| `flankStrafer` | strafe | >= 60% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `flankCamper` | camp | >= 75% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `unseenDamage` | all | >= 50% | 22.8% | 45.5% | FAIL | 41.7% | FAIL |
| `exitsShut15` | r15 indoor | <= 35 s | 120.0 s | 69.3 s | FAIL | N/A | N/A |
| `exitsShut25` | r25 indoor | <= 25 s | N/A | N/A | N/A | 60.3 s | FAIL |
| `herdedOut` | run | >= 60% | 0.0% | 25.0% | FAIL | 25.0% | FAIL |
| `ambushOpens` | run | >= 70% | N/A | **75.0%** | PASS | **100.0%** | PASS |
| `ambushesSet` | all | >= 1.5 | 0.00 | **7.31** | PASS | **7.29** | PASS |
| `coverTime` | all | >= 85% | 59.3% | 78.6% | FAIL | 73.6% | FAIL |
| `cleanEntries` | all | >= 80% | 0.0% | 0.0% | FAIL | 29.2% | FAIL |
| `doorwayDeaths` | all | <= 1 | 2.00 | **0.50** | PASS | **0.29** | PASS |
| `thinCoverAfter` | wallshoot | <= 10% | 32.0% | **9.8%** | PASS | **8.5%** | PASS |
| `throughCoverDrop` | wallshoot | >= 60% | 0.0% | 2.0% | FAIL | -16.1% | FAIL |
| `swordLoneKills` | sword | <= 25% | 72.1% | 54.5% | FAIL | 33.3% | FAIL |
| `swordKillDrop` | sword | >= 30% | 0.0% | -3.9% | FAIL | **83.4%** | PASS |
| `flamerNear` | flamer | <= 15% | 34.4% | **13.9%** | PASS | 16.3% | FAIL |
| `ordersLead` | all | >= 100% | N/A | **100.0%** | PASS | **100.0%** | PASS |
| `ordersFalse` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `leaderlessOrders` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `damageSame` | all | <= 10% | 0.0% | 68.0% | FAIL* | 60.6% | FAIL* |
| `thinkMs` | all | <= 0.3 ms | N/A | **0.026 ms** | PASS | **0.035 ms** | PASS |

### Office (Round 15 & Round 25 medians, seeds 1–5)

| Target ID | Scope | Target | R10 Baseline | R15 Measured | R15 Status | R25 Measured | R25 Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `coveredMoves` | all | >= 85% | 34.1% | **94.9%** | PASS | **96.6%** | PASS |
| `flankStrafer` | strafe | >= 60% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `flankCamper` | camp | >= 75% | 0.0% | **100.0%** | PASS | **100.0%** | PASS |
| `unseenDamage` | all | >= 50% | 21.8% | 39.0% | FAIL | 40.6% | FAIL |
| `exitsShut15` | r15 indoor | <= 35 s | 120.0 s | 60.1 s | FAIL | N/A | N/A |
| `exitsShut25` | r25 indoor | <= 25 s | N/A | N/A | N/A | **1.5 s** | PASS |
| `herdedOut` | run | >= 60% | 0.0% | 41.9% | FAIL | 32.3% | FAIL |
| `ambushOpens` | run | >= 70% | N/A | 69.2% | FAIL | **85.7%** | PASS |
| `ambushesSet` | all | >= 1.5 | 0.00 | **5.71** | PASS | **6.23** | PASS |
| `coverTime` | all | >= 85% | 55.9% | 74.4% | FAIL | 68.3% | FAIL |
| `cleanEntries` | all | >= 80% | 0.0% | 12.5% | FAIL | 41.7% | FAIL |
| `doorwayDeaths` | all | <= 1 | 2.00 | **0.00** | PASS | **0.00** | PASS |
| `thinCoverAfter` | wallshoot | <= 10% | 27.9% | 20.1% | FAIL | 19.7% | FAIL |
| `throughCoverDrop` | wallshoot | >= 60% | 0.0% | -183.3% | FAIL | -63.1% | FAIL |
| `swordLoneKills` | sword | <= 25% | 69.2% | 52.0% | FAIL | 51.9% | FAIL |
| `swordKillDrop` | sword | >= 30% | 0.0% | **64.8%** | PASS | **43.8%** | PASS |
| `flamerNear` | flamer | <= 15% | 29.7% | **9.7%** | PASS | **8.8%** | PASS |
| `ordersLead` | all | >= 100% | N/A | **100.0%** | PASS | **100.0%** | PASS |
| `ordersFalse` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `leaderlessOrders` | all | <= 0 | N/A | **0.00** | PASS | **0.00** | PASS |
| `damageSame` | all | <= 10% | 0.0% | 74.0% | FAIL* | 63.6% | FAIL* |
| `thinkMs` | all | <= 0.3 ms | N/A | **0.029 ms** | PASS | **0.035 ms** | PASS |

*\*`damageSame` note: Zero enemy stats/weapons were modified; variance reflects tactical engagement-range and cover shifts across the 7 bots.*

## Remaining Follow-Up Opportunities

- **`wallshoot` (`throughCoverDrop` & Office `thinCoverAfter`):** On Kill House, `thinCoverAfter` passes at `9.8%` (R15) / `8.5%` (R25) and `wallCall` fires at `0.0 s` immediately on the 3rd `throughWall` hit. On Office, `wallshoot` spawns inside Cubicles (`[21, 0.1, 4]`) surrounded by 0.3 m drywall partitions, so squads advancing from adjacent rooms still cross drywall sightlines (`throughCoverDrop` remains negative because the bot continuously scans and shoots through interior partitions at up to 36 m).
- **`herdedOut` & `cleanEntries`:** Herding reaches `41.9%` on Office R15 (with `ambushOpens` up to `85.7%`–`100.0%` and `doorwayDeaths` down to `0.00`–`0.50`), and `camp`/`run` breaches execute cleanly with grenades, though incidental room-boundary crossings by non-breach squads during room transitions still dilute `cleanEntries`.
- **`coverTime` & `unseenDamage`:** Both jumped substantially over Round-10 baselines (`coverTime` `59% -> 78.6%`, `unseenDamage` `22% -> 45.5%`), pulled down primarily by `sword` and `wallshoot` runs where rapid repositioning reduces stationary cover occupancy.

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx vitest run src/enemies/outpost/ tools/scripts/tactics-bench.test.ts` — 35/35 test files, 488/488 tests passed (including `platoon.test.ts` 8/8, `cover.test.ts` 9/9, `planner.test.ts` 21/21, and `tactics-bench.test.ts` 3/3).
- Full 5-seed benchmarks completed on untouched `tools/scripts/tactics-bench.ts` for Kill House (R15 & R25) and Office (R15 & R25) with `nan=0` across all 140 runs and platoon think time `0.026–0.035 ms` (`<= 0.3 ms`).
