# Overtime — Stage 5A: Strikes on the Player & Air Liaison

Implements `STRIKES` (`shelling`, `strafe`, `rocket`, `bombs`) and `TROOPS.airLiaison` (`docs/proposals/endless-humans-overtime.md` §§2.5, 3A #2, 5; contracts in `src/enemies/outpost/overtime/plan.ts`).

## Files

- `src/enemies/outpost/overtime/troops/airLiaison.ts` — `AirLiaisonController`, procedural back radio pack + `2 m` whip aerial with red/white pennant + eye-level boxy laser designator and crisp red marking beam (`dressAirLiaisonChar`), standoff LOS logic, `observerUp` fact emission, mid-count cut-off (`comms:cut`), and `registerTroop({ id: 'airLiaison', enlist })`.
- `src/enemies/outpost/overtime/strikes.ts` — `OvertimeStrikes` scheduler/executor and shootable `StrafeJet` (`ExtraTarget` built on `warthogModel` with Rapier hit collider), sky-projected ground marks, absolute roof-safety raycasts, HUD/radio warnings, and deterministic seed-driven `overtime:strike` / `overtime:strikeCancelled` events for Stage 5N co-op replication.
- `src/enemies/outpost/overtime/strikes.test.ts` — unit & behavior tests (14 tests) covering warning duration floors across 100 generated strikes, 0/200 hits under roofs (Office interior & Kill House catwalk deck), stationary vs dodging bot survival across 100 trials, dead-liaison `>= 12 m` spread + every-3rd-strike cancellation, shooting down the strafe jet cancels the run, 3 s same-player mark gap before R24, gating off rounds 1–10 / machine / boss rounds, and `< 2 ms` worst-frame bomb stick tick.
- `src/enemies/outpost/overtime/loop.ts` — side-effect import of `./troops/airLiaison` and lifecycle wiring (`reset`, `begin`, `update`, `cleared`) of `readonly strikes: OvertimeStrikes` (with dev handle `window.__otStrikes`).
- `src/ui/commander/index.ts` & `src/ui/commander/commander.css` — pulsing crimson HUD warning chip (`SHELLING INBOUND`, `STRAFE INBOUND`, `ROCKET RUN INBOUND`, `BOMBS INBOUND`) driven by `overtime:strike` and cleared on expiry or `overtime:strikeCancelled`.
- `src/lab/` (`spawn.ts`, `panel.ts`, `index.ts`, `tips.ts`) — adds the **Air Liaison** Test Range spawn button (`window.__lab.airLiaison()`).
- `src/sandbox/models.ts` — adds `&troop=airLiaison&beam=8` studio turntable & designator close-up support.
- `tools/voice/ot-5a-strikes-lines.json` — Stage 3W Net Writer staging sheet (14 Air Liaison own lines, 4 mid-count cut-offs with `—`, 10 squad warnings/callouts, 5 Whitcombe / command exchanges; all `< 110` chars). `chatter/lines.json` is untouched.

## Mechanics & Numbers

All thresholds are read directly from `STRIKES` and `TROOPS.airLiaison.numbers` in `plan.ts`:

- **Gating & Cadence:** Runs only on Overtime ordinary rounds (`round >= 12` with `round.sky.strikes.length > 0`). Never fires on rounds 1–10, machine rounds, or boss rounds. Uses `round.sky.strikeEvery` (40 s at R12 down to 14 s by R30). Before round 24, enforces `minMarkGap = 3.0 s` between marks on the same player.
- **Air Liaison & Blind Fire:** Seated from round 12+ (1/squad, 1 alive, 2 from round 20). Sets `overtime:fact` `{ fact: 'observerUp', on: true/false }`. While alive with clear LOS to the player, strikes land accurately on the player's position. When dead (or no live Liaison sees the player), strikes target the last-seen position with `>= 12 m` (`blindSpread`) random offset and every 3rd strike is cancelled (`observerDownCancel: 3`).
- **Four Strike Types:**
  1. **`shelling` (R12+):** Red smoke `>= 2.8 s` before + incoming whistle `2.0 s` before → 4 shells, `55` damage each in `6 m` radius.
  2. **`strafe` (R15+):** `60 m` red ground strip `>= 3.0 s` before + jet audio `2.0 s` before → 34 cannon shells walking the 60 m strip (`0.045 s` cadence, `35` damage, `4 m` half-width). Shooting down the incoming `StrafeJet` cancels the run immediately (`overtime:strikeCancelled`).
  3. **`rocket` (R16+):** `12 m` ground ring (`6 m` radius) `>= 2.5 s` before → 8 rockets inside the ring (`45` damage each).
  4. **`bombs` (R19+):** Siren + 5 ground rings over `50 m` `>= 3.5 s` before → 5 bombs, `120` center damage, `9 m` radius each, staying well within particle caps and `< 2 ms` worst frame.
- **Absolute Roof Safety & Sky-Projected Marks:** Every impact checks `isUnderRoof(physics, pos, ceiling)` (`CG.World | CG.Air`), guaranteeing 0 hits under roofs or catwalk decks. Ground rings, strafe strips, and red smoke are projected downward from sky height (`resolveSkyImpact`) so marks over roofed structures land on the roof rather than painting false warnings onto safe indoor floors.
- **Replication Events:** Emits `overtime:strike` (`id`, `kind`, `seed`, `at`, `yaw`, `warning`, `cancelled`, `accurate`, `targetId`) and `overtime:strikeCancelled` (`id`, `kind`, `reason`) so Stage 5N co-op clients can reproduce every mark and impact deterministically from the seed.

## Visual Silhouette & Proof

- **Gear:** Back olive field radio pack (`HumanoidBone.UpperChest`) with dual knobs, recessed status LED, coiled handset cord, and a `2.0 m` (`aerial: 2`) segmented whip aerial angled clear of the helmet with a high-contrast red/white triangular pennant and red tip bead; right-hand boxy binocular laser designator held at eye level (`HumanoidBone.Head`) with glowing crimson emitter lens projecting a crisp red marking beam toward the player (`untilReset = true` for clean pool reuse).
- **Contact sheets (`tools/out/review/ot-5a/`):**
  - Studio turnaround, 2× DPR designator/aerial close-up, and scale comparison beside a plain trooper (`studio-liaison-{front,three,side,back,designator}.png`, `liaison-compare.png`): zero clipping, unmistakable `2 m` aerial + pennant + red beam silhouette.
  - Unobstructed Kill House catwalk readability at 9 m and 25 m (`ingame-kh-open-kh-liaison-{9m,25m}.png`): 60 FPS, 0 errors; `2 m` aerial + pennant silhouette and red laser designator beam remain clearly readable in dusk Kill House light.
  - All four strikes live in Kill House (`ingame-kh-kh-strike-{shelling,strafe,rocket,bombs}.png`) and 5-ring bomb stick across the open Office plaza (`ingame-office-office-plaza-bombs.png`): 60 FPS, 0 errors; true-footprint crimson ground marks, pulsing HUD warning chips, and squad radio warnings all verified.
