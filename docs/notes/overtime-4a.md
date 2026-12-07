# Overtime Stage 4A — Boss 1: The Captured Frame & Warrant Officer Rook (`capturedFrame`)

Stage 4A implements Boss 1 for Endless Humans: Overtime (`BOSSES.capturedFrame`), reusing the Distraint Frame rig (`StandIn` + `ArmRack` + `FrameLoadout`) without modifying Foreclosure (`rivalFrame.ts`).

## Files
- `src/enemies/outpost/overtime/bosses/capturedFrame.ts` — `CapturedFrame` (`ExtraTarget` registered on `VehicleSystem.addExtra`), `CapturedFrameController`, standalone Lab helper (`getStandaloneFrameController` / `peekStandaloneFrameController`), repainted army-grey livery (`ARMY_GREY_PAINT`), chest stores stencil plate (`ST 04-01`…), visible seated W.O. Rook inside transparent canopy glass with 3 exterior crack stages, 4 animated missile hatches, pad-strict clamping & scoring, Kill House over-wall & Office kneeling/skylight LOF helpers, 4 announced weapons, 6 breakable parts, Rook foot phase (`dressWarrantOfficerRook`), co-op-safe slow-motion trigger, HUD state, and `NetBoss` snapshot.
- `src/enemies/outpost/overtime/bosses/capturedFrame.test.ts` — 15 unit, geometry, simulation, and performance tests covering round gating (18, 30, 42+; never rounds 1–10 or machine rounds), catalogue variants from ordinal 2+, 3.0 s jet arrival `>= 25 m` onto `marks.ts` pads, `<= 5%` (`225 HP`) `bossHit` damage cap, all 6 breakable parts + `0.25x` bullet weakspots + `2x` exposed pilot hull damage, all 4 weapons + arm sweep (`<= 80` max single hit), Kill House 100-spot over-wall occlusion check, Office window-kneeling & skylight angles, 5-minute 0-wall-clip / `>= 30%` LOF / 8 s -> 20 s jump run on both maps, stationary-open (`<= 5 s`) & cover-hopping (`>= 12/20`) bot survival simulations, round-18 (`90–180 s`) & starter-gun (`<= 360 s`) TTK checks, Rook foot phase (`200 HP`, climb-out `<= 2.0 s`, 3,000 kill vs 4,000 capture payouts, slow-mo ONLY on Rook end + co-op notice gate), and `< 3 ms`/frame tick budget.
- `src/enemies/outpost/overtime/loop.ts` — wires `capturedFrames: CapturedFrameController` into `boss`, `holdsClear`, `update`, `reset`, exposes `herdTarget` for Stage 2C's platoon, and guards `onSpawned` during Rook's enlist so `stats.unbound` stays `0`.
- `src/enemies/EnemyManager.ts` — ticks/resets standalone Lab controller when present and exposes `overtimeBossHud()` (strictly checking `waves?.overtime` so `OvertimeLoop` is never instantiated during rounds 1–10).
- `src/ui/state.ts`, `src/ui/hud/boss.ts`, `src/ui/css/hud.css` — adds `OvertimeBossHud` / `OvertimeBossPip` and renders the hull bar + 6 part pips (`POD`, `L ARM`, `R ARM`, `L LEG`, `R LEG`, `CANOPY` with crack stage `1/3` / `2/3` and damaged/broken highlights) plus the compact `W.O. ROOK` bar during her on-foot phase, leaving Titan/Juggernaut/Commander bars unchanged.
- `src/lab/spawn.ts`, `src/lab/panel.ts`, `src/lab/index.ts`, `src/lab/tips.ts` — adds the Test Range / Dev Lab **Captured Frame** spawn button (`spawner.capturedFrame()`).
- `tools/voice/ot-4a-frame-lines.json` — 52-item dialogue bank (22 cockpit Frame lines, 8 on-foot lines, 2 cut-offs, 14 squad reactions, 6 Whitcombe / platoon-leader exchanges) staged for Stage 4W Net Writer (`chatter/lines.json` untouched).

## Mechanics & Numbers (`BOSSES.capturedFrame`)
- **Schedule & Variants:** Strictly gated to Overtime Frame boss rounds (`18, 30, 42...`, `boss.kind === 'capturedFrame'`; never rounds 1–10 or machine rounds). Two Frames spawn from ordinal 3 (round 42+). Later ordinals (`ordinal >= 2`) swap catalogue arms & shoulders (`vulcan30`, `howitzer105`, `mirv`, `plasma`, `rail`, `storm`, `mortar`, `shotgun`, `cluster`, `twinGrenade`, `plasmaMissiles`) with incrementing chest stores numbers (`ST 04-01`, `ST 04-02`, …).
- **Arrival & Pad-Strict Movement:** Arrives by jet descent onto an unoccupied `marks.ts` `MechPad` `>= 25 m` from every player with a `3.0 s` world-space ground warning ring. Clamps movement strictly inside the active pad (`radius - 1.75 m`, `0` wall-clipping frames over 5-minute runs on both Kill House and Office). Reposition-jumps within `20 s` whenever out of LOF for `8 s` (`>= 30%` LOF uptime across both maps) and exposes `herdTarget` for platoon herding.
- **Map Behaviour:**
  - **Kill House:** At `6.2 m` height (`weaponElevationY = 5.65 m`), shoots over `4.2 m` walls into roofless rooms; players are only sheltered hugging the Frame-side wall (`<= 2.5 m`) or under a `4.5 m` catwalk deck. Catwalks sit at cockpit level.
  - **Office:** Stands off on plaza/street pads or jets up to car-park / roof pads; kneels (`weaponElevationY = 2.55 m`) on ground pads to rake ground-floor windows and fires through east skylights from roof pads.
- **Four Announced Weapons (on-foot tuned, max single hit `<= 80`):**
  - **Rotary gun:** `0.65 s` spin-up whine -> `1.45 s` sweeping burst, `9` damage/round.
  - **Heavy cannon:** `0.9 s` laser lock -> shell, `70` damage at center, `6.5 m` radius.
  - **Missile pod:** `0.5 s` 4 animated hatches open -> 4 arcing missiles, `45` each, `5.5 m` radius.
  - **Jet stomp (<= 12 m):** ground warning ring -> `60` damage in `11 m` radius (falls back to `55`-dmg arm sweep if legs cannot jump).
- **Hull & Six Breakable Parts:**
  - **Hull:** `4,500` HP, strictly capped at `<= 5%` (`225` HP) per hit through `bossHit`.
  - **Missile pod (`500` HP):** disables missiles.
  - **Left arm (`700` HP) / Right arm (`700` HP):** hides and disables that arm's weapon.
  - **Left leg (`900` HP) / Right leg (`900` HP):** 1 leg gone -> half speed & no jumps; both legs gone -> kneels and cannot move.
  - **Canopy (`900` HP = 3 × 300 crack stages):** exterior crack lines progress stages `1/3` -> `2/3` -> shattered; once shattered, hits on W.O. Rook deal `2×` hull damage (still capped at `<= 225` HP/hit). Bullets damage intact canopy glass and leg joints at `25%` (`0.25×`) so starter guns finish inside 6 minutes while round-18 shop kit finishes in `90–180 s`.
- **Last Phase — W.O. Rook on Foot:**
  - At hull `0`: canopy blows off, `+2,000` score is awarded, **no slow motion triggers**, and W.O. Rook climbs out within `2.0 s` (`1.2 s`) as a `200 HP` elite soldier with carbine, flight helmet/amber visor/harness props, and a compact `W.O. ROOK` HUD boss bar.
  - Killing Rook pays `+1,000` (`3,000` total); forcing surrender and capturing her via normal prisoner rules pays `+2,000` (`4,000` total).
  - Slow motion (`1.8 s`) fires **only** when Rook is killed or captured, respecting co-op's team slow-motion notice gate (`ctx.coop.notifySlowMo`).

## Visual Hero Proof (`tools/out/review/ot-4a/`)
Captured on port `5320` at DPR 2 (`1440×900`, `export TMPDIR=/tmp`, zero console errors, Vite stopped cleanly after capture) and inspected via individual frames + 8-panel `contact-sheet.png`:
1. `01-kh-closeup-dpr2.png` — Army-grey repaint over Bureau slate wear strips, crisp night-legible `THEATRE CMD · CAPTURED / ST 04-01 / W.O. ROOK // STORES ISSUE` chest stencil, seated W.O. Rook (olive helmet, glowing amber visor, face, console glow) cleanly visible behind transparent armoured canopy glass (with `StandIn`'s opaque visor slit suppressed), and full HUD boss bar + 6 pips.
2. `02-kh-overwall.png` — Kill House room POV looking up over the `4.2 m` concrete wall at the `6.2 m` Frame's cockpit staring into the roofless room.
3. `03-kh-catwalk-cockpit.png` — Kill House catwalk deck at cockpit level showing stage-2 exterior spiderweb canopy cracks and live HUD updates (`L ARM` amber, `CANOPY 2/3` amber).
4. `04-kh-yard-30m.png` — Full silhouette down the Kill House yard lane at 28 m.
5. `05-kh-overhead.png` — Straight-above overhead view verifying the Frame sits squarely inside its `7 m` pad with zero wall clipping.
6. `06-kh-rook-on-foot.png` — Hull `0` blown canopy, kneeling smoking Frame (`+2,000 CAPTURED FRAME`), feed transition (`W.O. ROOK ON FOOT — KILL OR CAPTURE!`), and compact `W.O. ROOK` HUD boss bar.
7. `07-office-plaza-40m.png` — Office plaza at ~36 m showing ordinal-2 catalogue variant (`ST 04-02`, Vulcan 30 + Howitzer 105 + MIRV shoulder).
8. `08-office-kneel-window.png` — Kneeling pose on `plaza-w` outside the Office ground-floor windows.
