# Overtime — Stage 3N & Stage 5N: Co-op Replication & Proofs for Troops & Strikes

Implements Stage 3N (co-op replication for all 7 Overtime troops, deployed Weapons Team emplacements, and Overtime troop speech bubbles/radio relays) and Stage 5N (co-op replication for all 4 Stage 5A strikes, deterministic seed replay, strafe jet shoot-down sync, and host-authoritative roof-safe damage) from `docs/proposals/endless-humans-overtime.md` §5.

## Files

- `src/net/world/overtimeTroops.ts` — `OvertimeTroops` (`WorldModule`) replicating all 7 Overtime troop kinds (`ottroop`) and deployed Weapons Team emplacements (`otgun`) with compact numeric bitfields, strict wire validation (`cleanOvertimeTroop`, `cleanOvertimeGun`), late-join `catchUp()`, and `OVERTIME_TROOPS_WIRE` classes.
- `src/net/world/overtimeStrikes.ts` — `OvertimeStrikesNet` (`WorldModule`) replicating all 4 Stage 5A strikes (`otstrike`: `order`, `cancel`, `jethit`) with strict wire validation (`cleanOvertimeStrike`), lazy `guestActive` ticking (zero overhead in non-Overtime matches), and `OVERTIME_STRIKES_WIRE` classes.
- `src/net/world/chatter.ts` — extends `chatter` relay to carry Overtime troop speech bubbles and custom voiced/unvoiced relays (`line: -1` with bounded `text`/`clip`/`speaker`) so Morale Officer, Optic, Weapons Team, Linked Pair, Item 9, and Air Liaison bubbles & radio lines appear verbatim on every client.
- `src/net/world/credit.ts` — registers Overtime kill/damage attribution sources (`item9_cannon`, `linkedPairCollapse`, `overtime_shelling`, `overtime_strafe`, `overtime_rocket`, `overtime_bombs`, `coop_weapon`).
- `src/net/worldProtocol.ts` & `src/net/world.ts` — registers `OvertimeTroopsEvent` (`ottroop`, `otgun`), `OvertimeStrikesEvent` (`otstrike`), wire priority classes, lifecycle hooks, and late-join `catchUp()`.
- `src/enemies/outpost/overtime/troops/` (`flameTrooper.ts`, `moraleOfficer.ts`, `optic.ts`, `linkedPair.ts`, `weaponsTeam.ts`, `item9.ts`, `airLiaison.ts`) — adds read-only host snapshot helpers and guest-safe cosmetic sync hooks (no local AI/damage on guests).
- `src/enemies/outpost/overtime/strikes.ts` — adds guest replay API (`playRemoteOrder`, `cancelRemoteStrike`, `damageStrafeJet`), remote `StrafeJet` hit forwarding (`onJetHit`), and strict host-only damage guard (`!s.remote && !isGuest(this.ctx)`) preserving absolute roof safety.
- `src/net/world/overtimeTroopsStrikes.test.ts` — 16 unit tests covering wire sanitization/round-trip, guest dressing & state application across all 7 troop kinds, emplaced gun manning, late-join catch-up, deterministic replay across all 4 strike kinds, `< 0.2 s` sync & cancellation, host-only damage, roof safety, and `< 1,500 B/s` bandwidth ceiling.
- `tools/scripts/coop-overtime-troops.mjs`, `tools/scripts/coop-overtime-strikes.mjs`, & `tools/scripts/coop-all.mjs` — 2-player loopback browser co-op proofs registered as `overtime-troops` and `overtime-strikes`.

## Wire Formats & Bandwidth

All Overtime troop, gun, and strike replication stays well below the `< 1,500 B/s` per-guest budget:

- **`ottroop` (host → guest):**
  - `sync`: compact tuple rows `[uid, kindCode, stateBits, pairId?, tx?, ty?, tz?]` (`kindCode` `0..6` for `flame`, `morale`, `optic`, `linked`, `weapons`, `item9`, `airLiaison`), sent on state change or late-join `full: true` catch-up (polled at 10 Hz, delta-only).
    - **Flame Trooper (`0`):** `stateBits` bit 0 = `tankBlown` (hides twin tanks & extinguishes pilot light).
    - **Morale Officer (`1`):** `stateBits` bit 0 = `megaphoneRaised`.
    - **Optic (`2`):** `stateBits` bit 0 = `eyeGlow` (guest renders 40 m through-wall white eye glow regardless of LOS occlusion).
    - **Linked Pair (`3`):** `stateBits` `0 = normal cyan`, `1 = berserk red`, `2 = dead dark`; `pairId` synchronizes pulse phase across both twins; `disconnect` event relays `CLEAN DISCONNECT` bonus notice.
    - **Weapons Team (`4`):** `stateBits` bit 0 = `isLoader`, bit 1 = `carrying` (shows/hides carried gun/tripod/ammo packs on deployment).
    - **Item 9 (`5`):** 12-bit packed `stateBits`: 5 × 2-bit independent part states (`working` / `damaged` / `destroyed` for `leftArm`, `rightArm`, `legs`, `head`, `core`), bit 10 = `coreOpen` (back reactor shutters), bit 11 = `shieldActive` (frontal pulse shield); destroyed `legs` drives replica crawl pose (`maim.legs = 0`) and emits `overtime:limb` on transitions.
    - **Air Liaison (`6`):** `stateBits` bit 0 = `designating`; optional `[tx, ty, tz]` (quantized to `0.25 m`) drives the live red laser designator beam from the guest's Liaison rig to the exact target point.
  - `remove`: `[uid, ...]` when an Overtime troop leaves the world.
  - `disconnect`: `{ id, clean }` for Linked Pair `CLEAN DISCONNECT` HUD/event sync.
- **`otgun` (host ↔ guest):**
  - `place` / `state` / `remove` (host → guest) syncs Weapons Team deployed emplacements (position, yaw, arc, occupant slot, aim angles, firing state).
  - `seat` (guest → host) lets guests walk up and press `E` to man/aim/fire/dismount deployed Weapons Team guns with host seat arbitration.
- **`otstrike` (host ↔ guest):**
  - `order` (host → guest): single compact message `{ id, kind, seed, at: [x,y,z], yaw, warn, accurate }` (`~80–95 B`). Guests compute the exact same ground rings/strafe strip, impact schedule, red smoke, tracers, cosmetic explosions, Strafe Jet trajectory, and HUD warning chip deterministically from `seed` with zero local player damage (`remote: true`).
  - `cancel` (host → guest): `{ id }` immediately aborts the strike, hides marks, removes the jet, and clears the HUD warning chip.
  - `jethit` (guest → host): `{ id, dmg }` forwards guest gunfire/ordnance hits on a Strafe Jet to the host so shooting down the jet on any player's screen cancels the strafe run everywhere.

### Measured Loopback Wire Bandwidth
- **`overtime-troops`** (all 9 troops across all 7 kinds + state transitions + emplaced gun + speech bubbles): **`374.9 B/s`** per guest (`ottroop`: `1,289 B`, `otgun`: `166 B`, `ottheatre`: `56 B` over `4.03 s`).
- **`overtime-strikes`** (all 4 strike types + strafe jet shoot-down cancel): **`30.5 B/s`** per guest (`otstrike`: `357 B` over `11.7 s`).

## Verification

- **TypeScript:** `npx tsc --noEmit` — 0 errors.
- **Unit Tests:** `npx vitest run src/net/ src/enemies/outpost/overtime/` — **79/79 test files, 1,103/1,103 tests passed** (including 16/16 in `src/net/world/overtimeTroopsStrikes.test.ts`).
- **Browser Co-op Proofs (`export TMPDIR=/tmp && node tools/scripts/coop-all.mjs --port 5322 --jobs 1 --only '/overtime/'`):** **6/6 suites passed (57/57 checks, 0 errors):**
  - `overtime-troops` (15/15 checks, 46 s): all 7 troop silhouettes & gear dressed on host + guest; Morale Officer speech bubble; Optic 40 m through-wall eye glow behind Kill House wall; Flame Trooper tank burst hiding tanks; Linked Pair cyan → berserk red + `CLEAN DISCONNECT`; Weapons Team gear stow + emplaced gun manned by guest via `KeyE`; Item 9 independent limb states + open back core shutters + crawl pose; Air Liaison `2 m` aerial/pennant + red designator beam.
  - `overtime-strikes` (8/8 checks, 52 s): shelling mark sync (`7 ms`, `0 m` position error, exact seed), strafe + jet sync (`7 ms`), guest Strafe Jet shoot-down → host → cancel (`15 ms`), exposed guest rocket damage strictly host-authoritative (`8` host hits, `0` local self-damage), roofed guest under Kill House catwalk deck at `[0, 0, -13.3]` takes `0` damage (`5/5` bomb impacts blocked by `isUnderRoof`, `health = 100`).
  - Existing Overtime suites all green: `overtime-choice` (10 checks), `overtime-air` (9 checks), `overtime-late` (8 checks), `chatter-overtime` (7 checks).
- **Visual Inspection (`tools/out/coop/ot-3n5n/`):** Inspected host + guest screenshot pairs (`troops-lineup-{host,guest}.png`, `troops-states-{host,guest}.png`, `strikes-mark-{host,guest}.png`) confirming full visual parity across all 7 troop models/effects, speech bubbles, radio feed, deployed gun, and crimson shelling ground mark + HUD chip.
