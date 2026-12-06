# Katana Sound Makeover — Stage 1 Sound Plan

This plan covers every sound the player makes or hears with the katana (key 5, `sword`), including its energy-blade mod (`swordEnergy`), its combo moves, its guard and deflects, its gore cuts, and the upcoming katana executions.

**Goal:** make the katana sound like a razor-sharp, cold-steel blade in a fast sci-fi action game — crisp air shear, real steel bite, heavy visceral cuts, clear kill payoff, and zero cheesy cartoon "shing" on normal swings (one tight stylised ring stays for combo callouts).

---

## 1. What plays today (full inventory)

| # | Moment | Where in code | What plays today | Kind | Problem / Gap |
|---|---|---|---|---|---|
| 1 | **Draw / equip** | `Weapons.beginDraw` (`drawSound`) | `weapon_draw_blade` | Synth | White noise + metallic bar tone; shared with Shiv. Sounds artificial. |
| 2 | **Put away / holster** | `Weapons.setHolstered` / `switchTo` | **Nothing** (`weapon_holster` unused) | Gap | Putting the blade away is completely silent. |
| 3 | **Swing 1 (`light1`, 0.25 s)** | `MELEE.sword.chain[0]` | `sword_swing.mp3` | 1 old sample | Thin, generic stick whoosh; zero steel edge; only 1 file so every swing repeats. |
| 4 | **Swing 2 (`light2`, 0.30 s)** | `MELEE.sword.chain[1]` | `sword_swing.mp3` | 1 old sample | Identical sound and pitch to Swing 1; no chain build-up. |
| 5 | **Swing 3 (`light3`, 0.35 s)** | `MELEE.sword.chain[2]` | `sword_swing.mp3` + `extra: sword_hit2.mp3` | 1 old sample + dull clank | `sword_hit2` plays even on a miss, sounding like a stray dull clunk in mid-air. |
| 6 | **Miss vs. hit** | `Melee.beginSwing` / `strike` | Swing plays on click; contact stacks on hit | Mixed | Fine structurally, but the swing needs crisp air-only read so hits jump out on top. |
| 7 | **Step-in (`stepIn`, 0.8 m)** | `Melee.stepIn` | **Nothing** | Gap | Small lunge step is silent (keep subtle or silent so fast chains stay clean). |
| 8 | **Dash cut & chain stab lock** | `Melee.dash` / `approach` | `blade_dash` (`sword_sweep` synth @1.35) | Stand-in synth | Filtered noise rush; lacks sudden blade-first velocity. |
| 9 | **Stab (RMB, 0.26 s) & Flurry (6 jabs)** | `KATANA.stab` / `Melee.jabs` | `katana_stab` (`sword_swing` @1.35 + `sword_sweep` @2.0) | Stand-in stack | Sped-up chipmunk whoosh, not a fast needle-sharp thrust. |
| 10 | **Combo callout sting** | `Melee.startMove` | `katana_shing` (`sword_deflect` synth @0.75) | Stand-in synth | Weak dull ping under the HUD callout. |
| 11 | **CLEAVE swing (`sst`, 0.50 s)** | `KATANA.moves.cleave` | `katana_cleave` (`sword_windup` @2.2 + `sword_swing` @0.78) | Stand-in stack | Squeaky synth windup into a slowed stick whoosh. |
| 12 | **CLEAVE floor split** | `Melee.cleaveFx` | `katana_cleave_land` (`sword_slam.mp3` @1.1 + `impact_concrete`) | Old sample + synth | `sword_slam.mp3` is a muddy thump; lacks heavy steel splitting concrete. |
| 13 | **TORNADO (`ssst`, 0.50 s)** | `KATANA.moves.tornado` | `katana_tornado` (2× synth `sword_sweep` + `sword_swing`) | Stand-in stack | Pure filtered noise, no 360-degree blade-edge whip. |
| 14 | **FLYING SLASH (`tts`, 0.42 s)** | `KATANA.moves.wave` | `katana_wave` (`sword_windup` @3 + `sword_sweep` + `sword_swing`) | Stand-in stack | Very synthy chirp; wall burst uses generic `finisher` blast. |
| 15 | **Guard raise (hold RMB)** | `Melee.startGuard` | **Nothing** (`sword_block` synth unused) | Gap | Raising the blade across your chest makes no sound at all. |
| 16 | **Bullet block (held guard)** | `Combat.deflected` (`block`) | `sword_deflect` (synth modal bar + grains) | Synth | Sounds electronic, not hard lead/steel glancing off flat katana steel. |
| 17 | **Perfect parry (first 0.24 s)** | `Combat.deflected` (`parry`) | Same `sword_deflect` | Synth / Gap | **Identical** to passive block; a clutch reflect gets no special payoff. |
| 18 | **Grenade bat** | `Melee.swingScan` | `metal_clang` synth @1.28 | Synth | Generic plate clank; can share our crisp steel deflect/parry sound. |
| 19 | **Contact — flesh hit** | `MELEE.sword.flesh` + `Melee.strike` | `sword_contact` (`gore/sword_flesh_1..3.mp3`) + synth `flesh_slice` | 3 old samples + synth | Synth `flesh_slice` adds fizz on every hit; existing takes are thin with weak steel bite. |
| 20 | **Contact — armour plate** | `MELEE.sword.armourSound` | `impact_armor` (bullet-on-plate synth) | Synth | Sounds like a bullet hitting a vest, not a sword scraping/biting plate. |
| 21 | **Contact — machine** | `MELEE.sword.machine` | `impact_metal` (bullet-on-metal synth) | Synth | Generic ricochet ping, not heavy steel chopping into a drone/skitter hull. |
| 22 | **Contact — wall / floor** | `MELEE.sword.wall` | `sword_hit2.mp3` (1 take) | 1 old sample | Dull single metallic thump; doesn't read as a blade gouging concrete with sparks. |
| 23 | **Severing a limb** | `Reactions.onSevered` + `gore/index.ts` | `limb_rip` (2 takes) + `bone_snap` + `head_burst` + `blood_spray_jet` | Gun gore samples | Built for gunshot tears; lacks a clean razor-through-joint sword chop. |
| 24 | **Slicing a body in two** | `gore/sliced.ts` | **Nothing** for flesh (`impact_armor` on machines only) | **Major gap** | The katana's signature kill has zero dedicated bisect sound. |
| 25 | **Beheading** | Future katana executions / neck slice | **Nothing** (`head_pop` is an exploding head, wrong for steel) | **Major gap** | Clean neck decapitation needs a swift slice + single spine snap, not a watermelon pop. |
| 26 | **Katana kill confirm** | `Reactions.onKilled` | `hit_marker_kill` only (`kill_body` skips `slash`) | **Major gap** | Guns get `kill_body` on top of `hit_marker_kill`; katana kills get no extra audio punch. |
| 27 | **Energy blade — draw / ignite** | `Weapons.beginDraw` | `weapon_draw_blade` (steel synth) | Gap | Visually ignites from an emitter hilt, but plays a steel scrape. |
| 28 | **Energy blade — idle hum** | `Melee.humTick` (`ENERGY.hum`) | `railgun_charge_loop` (@0.32 rest / @0.50 swing) | Borrowed synth | Sounds like a railgun transformer buzz, not a clean plasma blade hum. |
| 29 | **Energy blade — swing** | `Melee.beginSwing` | `sword_swing` + `lance_plasma` (@1.35, vol 0.35) | Old sample + synth laser | Sounds like a laser pistol "pew" layered on a wooden stick. |
| 30 | **Energy blade — cauterized hit** | `Melee.strike` / `sliced.ts` | Wet `sword_contact` + `flesh_slice` | Gap | Visually cauterizes with sparks and zero blood, yet sounds wet and bloody. |
| 31 | **Executions (upcoming `katana-exec-plan`)** | Future execution scenes | **Nothing** | Gap | Needs quiet draw, stab-and-twist finisher, blood-shake flick, sheath click, and clean execution cuts (behead, torso bisect, quick slash). *(Note: `katana-executions.md` on `katana-exec-plan` was still being written during Stage 1, so we cover every execution moment requested in the brief.)* |

---

## 2. How the katana should feel and layer

### Core design rules
- **Real sharp steel, not cartoon tropes.** Normal swings should sound like a real heavy katana cutting air fast: taut steel edge whisper + brisk wind shear. Save the stylised metallic ring (`katana_shing`) strictly for combo callouts and perfect parries.
- **Zero repetition fatigue.** Anything heard back-to-back gets multiple recordings plus small pitch randomisation (`pitchJitter: 0.04–0.06`):
  - Light swings (`katana_swing_light`): **4 takes** (played across swings 1 & 2, never the same take twice in a row).
  - Heavy swing (`katana_swing_heavy`): **3 takes** (swing 3).
  - Flesh hits (`katana_flesh_hit`): **4 takes** (clean steel-on-flesh contact).
  - Slice / kill bisect (`katana_slice_kill`): **3 takes** (so chaining 5 kills in a row stays fresh).
  - Stab (`katana_stab`): **3 takes** (flurry pitches up cleanly `1.00 → 1.30` across 6 jabs without sounding robotic).
  - Wall / armour / machine impacts: **2–3 takes** each with `pitchJitter: 0.06–0.08`.
- **Chain escalation (1 → 2 → 3).**
  - **Swing 1 (`light1`, 0.25 s):** `katana_swing_light` at pitch `1.02` — fast, crisp downward diagonal cut.
  - **Swing 2 (`light2`, 0.30 s):** `katana_swing_light` at pitch `0.97` — slightly wider rising cut, a touch fuller.
  - **Swing 3 (`light3`, 0.35 s):** `katana_swing_heavy` at pitch `1.00` — full-bodied horizontal finisher sweep with deeper air weight and stronger steel edge. Remove the stray `extra: 'sword_hit2'` on swing 3 so misses sound clean.
- **How hits layer in game (via catalog `stack`).**
  Every strike keeps crisp separation so the attack stays sharp and never turns to mud:
  - **Swing (2D, frame 0):** air whoosh + tight steel edge (`katana_swing_light` / `katana_swing_heavy`).
  - **Non-fatal flesh hit (3D at contact):** `katana_flesh_hit` (razor steel entry + crisp wet meat bite) + optional quiet existing `sword_flesh` wet tail (-6 dB, 15 ms delay) if extra wetness is wanted. Drop the fizzy synth `flesh_slice`.
  - **Limb sever (3D at stump):** `katana_sever` (clean steel chop + crisp bone snap) over the existing delayed `blood_spray_jet` (0.3 s).
  - **Body slice / katana kill (3D at body + 2D confirm):**
    - 3D at cut: `katana_slice_kill` (deep steel pass through flesh and spine + short wet burst).
    - 2D kill confirm: a tight sub-weight/cut confirm layered with `hit_marker_kill` (either `katana_slice_kill` dry at low level or a dedicated short kill thump), giving katana kills the same unmistakable payoff guns get from `kill_body`.
  - **Combo finisher sting:** `katana_shing` plays cleanly in 2D right under the HUD callout (`CLEAVE`, `TORNADO`, `FLYING SLASH`, `FLURRY`) and does NOT drown out the move's own swing sound.
  - **Energy blade (`swordEnergy`):** swaps steel draw for `katana_energy_ignite`, swaps steel swings for `katana_energy_swing` (with a subtle low air-cut under it, NO `lance_plasma` pew-pew), replaces `railgun_charge_loop` with a smooth focused `katana_energy_hum` loop, and swaps wet `katana_flesh_hit` / `katana_slice_kill` for dry cauterized `katana_energy_sear` so cuts sound seared instead of bloody.

### Co-op audibility
Other players must clearly hear a teammate's katana in 3D space (`src/weapons/watch.ts` + `src/weapons/melee/show.ts`):
- **Already wired in `watch.ts`:** `swing()` plays `note.swing.sound` at the teammate's muzzle (`katana_swing_light`, `katana_swing_heavy`, `katana_stab`, `katana_cleave_swing`, `katana_tornado`, `katana_wave`), and `meleeFx()` plays `katana_cleave_land` on `slam` and `katana_shing` / `blade_dash` via `show.sound()`.
- **Stage 2 co-op checks to keep:**
  - Route `katana_energy_swing` through `watch.ts` in place of `lance_plasma` when `told.energy` is true, and give teammates a subtle 3D `katana_energy_hum` range cap (short `near: 2, far: 12`) so it never clutters the mix.
  - Keep all 3D hit, armour, wall, sever, slice, and parry deflect sounds on world positions with `near: 6–10 m, far: 65–95 m` so teammates fighting beside a katana player hear the clashes, slices, and parries.
  - Keep `katana_guard_raise` and `katana_sheath` quiet and close (`near: 2, far: 15`) or local-only so they don't spam across the map.

---

## 3. Ranked generation list (most impact first)

We generate in priority order with ElevenLabs (4 takes per sound, short clean durations, `prompt_influence` ~0.55, mono 44.1 kHz 160 kbps MP3, peak-normalised, trailing silence trimmed without clipping attacks) and score every take with Earshot (`rank` + `realness`) plus direct listening. Budget ceiling: **4,000 credits**.

| Priority | Folder / Moment | Replaces | Target takes to keep | What it should sound like |
|---|---|---|---|---|
| **1** | `katana_swing_light` | `sword_swing.mp3` (swings 1–2) | 3–4 | Fast razor-sharp katana slicing air; tight steel whisper, dry, zero cartoon chime. |
| **2** | `katana_swing_heavy` | `sword_swing` + `sword_hit2` (swing 3) | 2–3 | Wide, heavy horizontal katana sweep; deeper air weight and taut blade whip. |
| **3** | `katana_flesh_hit` | `sword_flesh_1..3` + synth `flesh_slice` | 3–4 | Razor steel biting cleanly into dense wet flesh; crisp entry cut + short wet snap. |
| **4** | `katana_slice_kill` | Nothing (slice/kill gap) | 2–3 | Decisive full-body bisect: razor cut straight through meat and spine/bone with a short wet burst. |
| **5** | `katana_stab` | Stand-in `katana_stab` | 2–3 | Needle-fast forward steel thrust through air (~0.25 s) for RMB stab and 6-jab Flurry. |
| **6** | `katana_draw` | Synth `weapon_draw_blade` | 2–3 | Cold steel katana sliding briskly from a rigid sheath into guard; crisp friction, subtle natural ring. |
| **7** | `katana_shing` | Stand-in `katana_shing` | 2–3 | One sleek, cold-steel stylised ring-gleam for the combo callout sting (~0.5 s). |
| **8** | `katana_cleave_swing` | Stand-in `katana_cleave` | 2–3 | Heavy two-handed overhead blade rise whipping down into a massive vertical cleave. |
| **9** | `katana_cleave_land` | `sword_slam.mp3` + synth concrete | 2–3 | Heavy steel edge slamming hard into concrete floor with stone crack and spark grit. |
| **10** | `katana_tornado` | Stand-in `katana_tornado` | 2–3 | 360-degree spinning katana vortex whipping rapidly around the player (~0.55 s). |
| **11** | `katana_wave` | Stand-in `katana_wave` | 2–3 | Sharp steel slash launching a tearing pressurized wind-arc crescent forward. |
| **12** | `katana_dash` | Stand-in `blade_dash` | 2–3 | Sudden explosive forward lunge wind-rush led by a taut cutting steel edge (~0.3 s). |
| **13** | `katana_deflect_parry` | Synth `sword_deflect` (parry) | 2–3 | Bright, electrifying high-speed bullet parry off katana steel with singing resonance and spark crackle. |
| **14** | `katana_deflect_block` | Synth `sword_deflect` (block) | 2–3 | Tight, dry metallic bullet ricochet clink off flat steel (distinctly calmer than a parry). |
| **15** | `katana_guard_raise` | Nothing (unused `sword_block`) | 2–3 | Crisp blade snap across the chest into guard; tight gloved grip + brief steel shift. |
| **16** | `katana_hit_armor` | Synth `impact_armor` | 2–3 | Sharp steel edge glancing and scraping off hard ballistic armour plate with sparks. |
| **17** | `katana_hit_machine` | Synth `impact_metal` | 2–3 | Steel blade chopping into thin robotic metal hull with hollow crunch and short electric spark. |
| **18** | `katana_hit_wall` | `sword_hit2.mp3` | 2–3 | Sharp steel edge gouging and chipping concrete with a crisp metallic scrape-ting. |
| **19** | `katana_sever` | Gun gore `limb_rip` | 2–3 | Surgical clean chop straight through limb flesh and joint bone. |
| **20** | `katana_behead` | Nothing (gap) | 2–3 | Swift razor slice cleanly through neck and single cervical bone snap. |
| **21** | `katana_energy_ignite` | Steel `weapon_draw_blade` | 2–3 | Cold sci-fi energy katana igniting from emitter hilt; crisp magnetic snap into focused plasma bloom. |
| **22** | `katana_energy_swing` | Synth `lance_plasma` @1.35 | 2–3 | Focused electromagnetic plasma-blade air shear with crisp ion crackle (industrial sci-fi, not lightsaber cliché). |
| **23** | `katana_energy_sear` | Wet blood sound on energy cuts | 2–3 | Instant white-hot plasma sear slicing dry through flesh/armour with violent electric sizzle. |
| **24** | `katana_sheath` | Nothing (holster + exec *noto*) | 2–3 | Cold steel sliding cleanly into a rigid scabbard and locking shut with a crisp metallic click. |
| **25** | `katana_exec_draw_quiet` | Nothing (exec gap) | 2–3 | Slow, tense close-up steel draw slipping quietly out of a scabbard. |
| **26** | `katana_exec_stab_twist` | Nothing (exec gap) | 2–3 | Close-up brutal blade plunge into chest ribs, wet grinding twist, and sharp pull-out. |
| **27** | `katana_exec_blood_shake` | Nothing (exec gap) | 2–3 | Crisp *chiburi* wrist-flick whip of steel flinging wet blood droplets off the blade. |

*(Optional if budget permits: `katana_energy_hum` seamless idle plasma loop to replace `railgun_charge_loop`; otherwise `railgun_charge_loop` stays noted for Stage 2 or a small follow-up.)*

---

## 4. What is kept vs. replaced

- **Keep untouched:** `public/audio/music/` (never touched), existing gun-gore sounds (`limb_rip`, `bone_snap`, `blood_spray_jet`, `blood_splash`) for firearms, and existing `hit_marker_kill` (layered with our new katana kill/slice payoff).
- **Audition A/B against current recordings:** `sword_swing.mp3`, `sword_hit2.mp3`, `sword_slam.mp3`, and `gore/sword_flesh_1.mp3` get side-by-side `ab_<moment>.mp3` files in the review kit so the owner can compare old vs. new in one click.
- **No game code changes in Stage 1:** Nothing in `src/` or `public/` is modified yet. Once the owner picks their favourites from `tools/out/review/katana-sound/`, Stage 2 wires them into `src/audio/catalog.ts`, `src/weapons/melee/`, `src/weapons/Combat.ts`, `src/weapons/watch.ts`, `src/gore/sliced.ts`, and `docs/notes/audio.md`.
