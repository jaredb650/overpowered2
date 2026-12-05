# Overtime — Stages 4N, 6N & 7N: Co-op Replication & Proofs for Bosses, Machine Rounds, and Tank Drop by Parachute

Implements Stage 4N (co-op replication for Captured Frame + W.O. Rook, The Provost Marshal, multi-player Cuffs & friend tether-cut rescue, and the Co-op Slow-Motion Notice Gate), Stage 6N (co-op replication for Machine Rounds: multi-chopper flights, Overtime helicopter tail-loss/RTB egress telemetry, and `OvertimeStrikeJet` passes + guest shoot-downs), and Stage 7N (co-op replication for Tank Drop by Parachute, `<= 1 m` pallet sync, guest canopy hits -> `DELIVERY REFUSED`, and host-authoritative 220 dmg touchdown blast) from `docs/proposals/endless-humans-overtime.md` §5.

## Files

### Stage 4N — Bosses & Co-op Slow-Motion Notice Gate
- `src/net/world/overtimeBosses.ts` — `OvertimeBossesNet` (`WorldModule`) replicating Captured Frame (`otframe`), guest Frame/part hit claims (`otframehit`), and Provost Marshal (`otprovost`) with strict wire sanitization (`cleanOvertimeFrame`, `cleanOvertimeFrameHit`, `cleanOvertimeProvost`), late-join `catchUp()`, guest 6-part / compact Rook / 3-segment Provost HUD state, guest drone mirrors & tether line visuals, and `OVERTIME_BOSSES_WIRE` classes (`fact`).
- `src/net/world/clock.ts`, `src/net/world/slow.ts`, `src/net/world/capture.ts` — wires the Co-op Slow-Motion Notice Gate (`canSlowBoss()`, `noticeEnabled`, `noteBossSlow()`, `readNotice()`, and `captorSlot()`) so boss defeat/capture slow motion activates ONLY when the team slow-motion notice is enabled and names who killed or captured the boss on every screen.
- `src/enemies/outpost/overtime/bosses/capturedFrame.ts` — adds remote guest visual/hitbox mode (`remoteMode`, `onRemoteHit` guard in `applyHit`, `applyNetSnapshot`, `getNetSnapshot`) and gates `triggerRookEndSlowMo()` behind `canSlowBoss()` + `killerSlot()` / `captorSlot()`.
- `src/enemies/outpost/overtime/bosses/provostMarshal.ts` — adds multi-player co-op cuff targeting (`cuffPeer`, `cutTetherByFriend`, `cuffUntil` synced by lobby peer/slot), drone hit forwarding, `getNetSnapshot()`, and gates `triggerProvostEndSlowMo()` behind `canSlowBoss()` + `killerSlot()`.

### Stage 6N — Machine Rounds (Helicopters & Strike Jets)
- `src/net/world/overtimeMachines.ts` — `OvertimeMachinesNet` (`WorldModule`) replicating `OvertimeStrikeJet` passes (`otmachine`: `jetPass`, `jetHp`, `jetDown`, `jetGone`, `jethit`) and Overtime helicopter lifecycle/tail-loss/RTB egress events (`heli`) with `cleanOvertimeMachine()`, late-join `catchUp()`, and `OVERTIME_MACHINES_WIRE` (`fact`).
- `src/net/world/vehicles.ts` & `src/net/world/vehicleHits.ts` — upgrades `Vehicles` from a single helicopter slot to a multi-chopper `helis` Map (`MAX_CHOPPERS = 3` for Round 23's 2 simultaneous choppers + wrecks + guest hit claims).
- `src/enemies/outpost/overtime/machines.ts` — adds `OvertimeStrikeJet` remote guest mode (`remoteMode`, `onRemoteHit` guard in `applyDamage`, `remoteDown`) and host sync hooks (`onJetPass`, `onJetDown`, `onJetDepart`, `onHeliEvent`, `applyRemoteJetHit`, `getActiveJetPasses`, `getHeliStates`).

### Stage 7N — Tank Drop by Parachute
- `src/net/world/overtimeTankDrop.ts` — `OvertimeTankDropNet` (`WorldModule`) replicating Tank Drop by Parachute (`ottankdrop`: `sync` + 10 Hz `pos`, and `otcanopyhit`) with `cleanOvertimeTankDrop()`, `cleanOvertimeCanopyHit()`, late-join `catchUp()`, and `OVERTIME_TANK_DROP_WIRE` (`fact`).
- `src/enemies/outpost/overtime/tankDrop.ts` — adds guest mirror replay (`receiveRemoteDrop`, `applyRemotePos`, `tickRemote`), remote canopy hit forwarding (`otcanopyhit` -> `applyRemoteCanopyHit`), and strict host-only damage guard (`applyLandingBlast(at, true)` is cosmetic-only on guests while host applies the single authoritative 220 dmg blast across `hostPlayers()`).

### Integration, Credit, Tests & Browser Proofs
- `src/net/worldProtocol.ts`, `src/net/world.ts`, `src/net/world/credit.ts`, `src/enemies/EnemyManager.ts`, `src/enemies/vehicles/index.ts` — registers all 4N/6N/7N wire events, credit rules (`captured_frame_*`, `provost_*`, `overtime_jet_*`, `tank_drop`), module lifecycle hooks, HUD wiring, and late-join `catchUp()`.
- `src/net/world/overtime467n.test.ts` — 8 unit test suites covering wire cleaners/malformed rejection, Captured Frame pose/part breaks/Rook climb-out, Provost 3-segment/drones/guest cuff/friend tether-cut rescue, Co-op Slow-Motion Notice Gate (OFF blocks both; ON slows both naming killer), Strike Jet passes + guest shoot-down + heli tail-loss/egress, and Tank Drop `<= 1 m` descent + guest canopy shots (`1`/`2`/`3` -> `engineFire` / `trackOff` / `wreck` = `DELIVERY REFUSED`) + `0` local guest damage + `< 2,000 B/s` bandwidth.
- `tools/scripts/coop-overtime-bosses.mjs`, `tools/scripts/coop-overtime-machines.mjs`, `tools/scripts/coop-overtime-tankdrop.mjs`, & `tools/scripts/coop-all.mjs` — 2-player loopback browser co-op proofs registered as `overtime-bosses`, `overtime-machines`, and `overtime-tankdrop`.

## Wire Formats & Measured Bandwidth

All 4N/6N/7N wire types use `'fact'` wire class so boss part breaks, cuffs, jet shoot-downs, and canopy severs never drop under backpressure:

- **`otframe` / `otframehit` (Stage 4N):** Host sends compact Frame pose, yaw, action, hull HP, 6 breakable part HP values, and W.O. Rook state; guests forward hits against any specific part via `otframehit`.
- **`otprovost` (Stage 4N):** Host syncs Provost visual kit, 3-segment state (`CAUTION` / `ARREST` / `SENTENCE`), active move/tell, 2 segment-2 strafing drones, and cuffed peer slot + remaining duration; guests forward drone hits and friend tether cuts (`cutTether`).
- **`otmachine` (Stage 6N):** Single `jetPass` order per pass (with `age` for catch-up) + `jetHp` / `jetDown` / `jetGone` + `heli` lifecycle (`inbound`, `engaged`, `tailLost`, `leaving`, `gone`, `downed`); guests forward strike jet hits via `jethit`. Multi-chopper flight transforms reuse `world/vehicles.ts`'s `helis` Map.
- **`ottankdrop` / `otcanopyhit` (Stage 7N):** `sync` on drop start, pallet release, canopy sever, touchdown, cut-free, and catch-up + compact 10 Hz `pos` (`~65 B`) during active descent; guests forward canopy shots via `otcanopyhit`.

### Measured Loopback Metrics & Bandwidth (Port `5323`, 2-Player Loopback)

| Stage / Proof | Key Measured Deltas | Per-Guest Wire Bandwidth |
|---|---|---|
| **4N · `overtime-bosses`** | Frame pose delta: **`0.00 m`** (`<= 1 m`); part break sync: **`84 ms`** (`<= 0.3 s`); Provost cuff sync delta: **`0.0017 s`** (`<= 0.2 s`); friend tether-cut rescue sync: **`2 ms`**; slow-mo notice gate OFF -> `1.0x` on both, ON -> `0.40x` on both naming `GUEST-TWO` | **`1,645.9 B/s`** (`otframe`: `7,218 B`, `otprovost`: `577 B`, `ottheatre`: `56 B` over `4.77 s`) |
| **6N · `overtime-machines`** | 2 simultaneous helicopters mirrored with **`3.55e-15 m`** formation delta; `OvertimeStrikeJet` pass delta: **`0.61 m`**; guest shoot-down -> host downed -> guest safe wreck **`54.86 m`** (`>= 8 m`) from guest; `tailLost` + `leaving` telemetry synced | **`120.0 B/s`** (`otmachine`: `292 B`, `ottheatre`: `56 B` over `2.90 s`) |
| **7N · `overtime-tankdrop`** | Pallet descent max height delta across 5 samples: **`0.21 m`** (`<= 1.0 m`); guest 3-canopy sever -> `DELIVERY REFUSED` (`outcome: 'wreck'`) on both screens; guest local blast dmg: **`0`**, single authoritative host blast dmg: **`220`** | **`661.5 B/s`** (`ottankdrop`: `2,610 B`, `ottheatre`: `56 B` over `4.03 s`) |

## Verification

- **TypeScript:** `npx tsc --noEmit` — 0 errors.
- **Unit Tests:** `npx vitest run src/net/ src/enemies/outpost/overtime/` — **85/85 test files, 1,182/1,182 tests passed** (including all 8 suites in `src/net/world/overtime467n.test.ts`).
- **Browser Co-op Proofs (`export TMPDIR=/tmp && node tools/scripts/coop-all.mjs --port 5323 --jobs 1 --only '/overtime/'`):** **9/9 suites passed (75/75 checks, 0 errors):**
  - `overtime-bosses` (9/9 checks, 42 s)
  - `overtime-machines` (5/5 checks, 40 s)
  - `overtime-tankdrop` (4/4 checks, 42 s)
  - Existing Overtime suites all green: `overtime-choice` (10 checks), `overtime-air` (9 checks), `overtime-late` (8 checks), `overtime-troops` (15 checks), `overtime-strikes` (8 checks), `chatter-overtime` (7 checks).
- **Visual Inspection (`tools/out/coop/ot-467n/`):** Inspected all 6 host + guest screenshots (`bosses-{host,guest}.png`, `machines-{host,guest}.png`, `tankdrop-{host,guest}.png`), confirming full-body Captured Frame + 6-part HUD bar parity on both screens, dual simultaneous attack helicopters in matching formation overhead, and identical descending `4.2 × 8.8 m` pallet + tank beneath three `9.0 m` canopies on `12.0 m` lines.
