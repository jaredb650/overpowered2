# Weapons and combat

`src/weapons/**` except `viewmodels/`, sandbox at `/?sandbox=range`. `createCombat(ctx)` and `createWeapons(ctx)` from `src/weapons/index.ts`.

## Trigger timing

A press and release between updates counts as one tap. Automatic and semi-automatic modes use the 140 ms
`TUNING.pressBuffer` window through cooldown and the end of a draw. An ordinary automatic tap spends one shot
on the first eligible frame. Holding fire keeps the existing cadence. A committed burst still finishes its burst.
Switching weapons, starting a kick or bayonet action, entering an execution, or dying clears the pending press.
See `src/weapons/trigger.test.ts` for the input sequences.

## Gimlet Retro Upgrades (`gimletCarry`, `gimletHeatShield`, `gimletStock`)

Three stackable furniture upgrades for the Gimlet (`src/weapons/mods.ts`, `src/contracts/shop/data.ts`, `src/weapons/watch.ts`, `src/ui/screens/catalogue.ts`; 7 tests in `src/weapons/gimletUpgrades.test.ts`):

- **Carry handle (`gimletCarry`, `300 cr`, wave 1):** Detachable AR-15/M16A2 carry handle with rear peep aperture and A2 triangular front sight post. Cuts `drawTime` ×0.75 and `ads.time` ×0.82 across iron sights and every Gimlet optic (`gimletAcog`, `gimletDot`, `gimletHolo`, which mount onto the carry handle's top rail).
- **Heat Shield (`gimletHeatShield`, `450 cr`, wave 2):** Perforated barrel-shroud handguard with dedicated lengths for the Short (`gimletShort`), Regular, and Long (`gimletLong`) barrels, supporting the carry handle's A2 front sight post and clearing the M203 launcher. Cuts kick and climb ×0.65 and recoil and camera shake ×0.75.
- **Polymer stock (`gimletStock`, `350 cr`, wave 1):** Plain fixed M16A2 matte black polymer stock replacing the collapsible stock. Boosts ADS breath hold ×1.6, cuts breath cooldown ×0.7, cuts kick and climb ×0.85, and cuts recoil ×0.88.

## Katana Knee Flurry (2026-12-06)

Single-player katana follow-up on the flying-knee slow-motion beat (`src/weapons/melee/kneeBeat.ts`). Since 2026-12-31 only for a knee inside a kick chain and only with the katana already in hand (see "The kick chain"). Core state, constants and torso draw-slash logic live in `src/weapons/melee/kneeFlurry.ts`; wired in `Weapons.ts`, `melee/Kick.ts`, `melee/kneeBeat.ts`, `melee/katanaSheath.ts`, `melee/Melee.ts`, `viewmodels/rig.ts`, `gore/sliced.ts`, `gore/index.ts`, `enemies/damage.ts`, and `lab/settings.ts` + `lab/panel.ts`.

- **Prompt:** On flying-knee contact with a non-boss man (alive or just killed by the knee), if single-player (`!ctx.coop && !ctx.time.gate`) and `'sword'` is owned, displays `Press [<melee>] to execute` via `ctx.hud.follow` over his torso for the first `KNEE_FLURRY_PROMPT_S` (`0.8 s` real time) of the `1.5 s` hold. If F is never pressed, the knee beat behaves identically to before.
- **Slow-mo restart, blink, cloud clear, held refraction shock ring, and instant draw slash (`F`):** On the first flying-knee hit (`Kick.ts`), `fx.beginImpactCapture()` / `fx.endImpactCapture()` tags only the particles allocated by that knee contact across `blood`, `smoke`, `puffs`, `streaks`, `chips`, `realWaves`, and `realShimmer` (`InstanceRing.setAllocTag` / `killTag` / `forEachTag` in `src/fx/gpu/ring.ts`). On the flying-knee slow-mo path (`kickBurst.ts`, `time.scale <= 0.1`), the air shock ring reads as warped transparent air like water (same screen-space refraction family as `kneeTrail.ts`'s in-flight sonic rings): `core.realShimmer.heldHoop` (`src/fx/layers/shimmer.ts`, dedicated real-time `ShimmerLayer` on `uTimeReal` so `core.shimmer` users are untouched) renders a liquid radial-lens refraction hoop (`strength = 0.85`, peak crest aligned at `ringRadius * k = 1.125 m`, smooth `smoothstep(0, 0.36, mask)` edge falloff, subtle living azimuthal ripple, `maxOff = 0.056`) paired with a faint non-HDR hairline on `core.realWaves` (`SLOW_RING`, `slowRingBand = 0.02`, `slowRingAlpha = 0.08`, `curve = -0.35`). Both ease out over `0.35 s` (`slowRingExpand`), hold at full radius, and fade smoothly across the `1.5 s` beat (`slowRingLife`) so the warped floor/walls frame the F prompt with no white edge glare (normal kicks keep their unchanged `0.12 s` ring on `core.waves`). Pressing F inside the prompt window immediately calls `fx.despawnImpactCapture(tag)` on the same frame as the blink—killing only the frozen knee-contact blood puffs and `kickBurst`/`kneeBoom` dust/grit (including staggered future-born slots)—while calling `fx.fadeImpactRings(tag, 0.3)` (`RingLayer.fadeTag` + `ShimmerLayer.fadeTag`) so the refraction hoop stays visible on arrival after the blink and smoothly fades off the slashes over `0.3 s` real time (and fades naturally over `1.5 s` if F is never pressed); floor stains/decals, unrelated scene FX, the flurry's own cuts/trails/jets/release puff, and the no-F path remain intact. F also restarts the full `1.5 s` slow-mo beat from the F press (`KneeBeat.restartHold`, rescheduling `knee_slowmo_undo` so its transient still lands on release; prompt window unaffected), blinks the player instantly (`resolveKneeFlurryBlinkSpot` + `Player.blinkPose`) to `KNEE_FLURRY_BLINK_DIST` (`1.7 m` default, tunable `1.0`–`3.0 m`) horizontally from his chest on the approach side (opposite horizontal flight velocity so he launches away from camera at release) at chest-to-neck eye height (`chest.y + KNEE_FLURRY_BLINK_HEIGHT_OFFSET`, `0.12 m`), facing his chest with zero camera roll (`CameraRig.clearRoll`), a small FOV punch (`KNEE_FLURRY_BLINK_FOV_PUNCH = 5.5°`), a `0.12 s` real-time peripheral afterimage streak (`fx.blinkStreak` on warmed `core.realLines` + `core.realWaves`), and a slow-mo-exempt teleport sound (`KNEE_FLURRY_BLINK_SOUND = 'ninja_teleport'`). If the ideal spot is blocked by geometry (`raycast` LOS + `overlapCapsule` clearance), the solver rotates around him in `30°` steps toward the approach side first; if all full-distance spots are blocked it picks the nearest free spot; if none is free it plays the flurry in place. After blinking, it switches to `'sword'` with zero holster/draw delay (cancelling the kick and leg animation without ending `kneeBeat`) and triggers the katana sheath draw slash (`KatanaSheath.forceDrawSlash` / `katanaIaido.ts`) at `KneeFlurryTuning.speed` (`FLURRY_SPEED = 2.0`, real duration `0.28 / 2 = 0.14 s`), aimed through his torso. It always hits, kills him if still alive, and slices him into an externally held `HeldSlice` (`flurrySlice`) while preserving the pre-F flying-knee velocity (`carryVelocity`).
- **Free cutting at 2×:** For the remainder of the restarted `1.5 s` hold, ONLY the katana (`Melee`) and hand/weapon viewmodel (`Rig` via `ctx.weapons.kneeFlurryDt`) step at `KneeFlurryTuning.speed * ctx.time.realDt` while the world and player body/camera position hang at `0.01x` (`slowPlayer = true`) and mouse look stays live. Each left-click swing plays at `FLURRY_SPEED`× real time and adds another cut plane up to `KNEE_FLURRY_MAX_CUTS` (`10`), respecting `SliceTuning.hardCap` / `maxHalves`. Normal katana kills keep their existing `SliceTuning` caps (`maxStackedCuts = 4`, `maxHoldSeconds = 1.5`).
- **Release, 150 m/s blood trails, CCD, flat-ground skids, floor painting, puff, audio, fall and return:** On draw-slash handoff, `kneeFlurry` retires the single-body flying-knee tracer (`fx.kneeTrailStop`) so the sliced pieces carry the visual read cleanly. When `kneeBeat` releases and snaps time back to `1.0`, the player falls normally from where they are with zero fall damage or slam stagger (`blinkPose` zeroes velocity and clears `slamming`), and the held body splits along all stacked planes at once with multi-cut arterial spray on every line, keeping the full ~150 m/s flying-knee velocity plus a `4`–`7 m/s` outward push (cut normal + radial from center), `3`–`8 rad/s` random 3D tumble, and `1`–`2 m/s` upward pop (`KNEE_FLURRY_PUSH_*`, `KNEE_FLURRY_TUMBLE_*`, `KNEE_FLURRY_POP_*`). Every released flurry piece uses an analytical exact-AABB `Cuboid` collider (`>= 0.03 m` half-extents, `restitution = 0.0`, `friction = 0.18`, `Min` combine rules) with Rapier CCD enabled (`body.enableCcd(true)`) and defers `handoffToRag` while ballistic (`speed >= CCD_ON`, `18 m/s`) so 150 m/s spinning pieces impact thin walls without tunneling (Rapier `convexHull` tunnels through thin walls while spinning at 150 m/s); `SliceField.dampFlurryFloorBounce` clamps flat-floor (`normal.y >= 0.85`) rebound on flurry pieces only (`FLURRY_MAX_BOUNCE_VY = 2.2`, spin cap `22 rad/s`) so concrete impacts turn into low tumbling skids (`~0.44 m` bounce height) without touching the regular flying-knee body. High-speed flurry spills strip hanging gut ropes (`hangRopes: 0`) and `RopeField` tears any rope loose if its anchor jumps `> 0.75 m/frame`, eliminating stretched straight pale-pink `gore.guts` rods on 150 m/s tumbling torso pieces. Every released flesh piece streams blood for `KNEE_FLURRY_TRAIL_S` (`1.0 s`) through both a high-speed `GibTrail` ribbon (`FastTrailTuning` in `src/gore/trail.ts`, `globs: 40`, `every: 0.024`, `life: 1.70`, `keep: 0.015`, `gravity: 2.4`, `gap: 12.0`, `GibTrail.points = 984`, `BLOOD_HOSE.points = 1480`, plus a fast-ribbon-only `push > 1.45` distance width floor in `src/fx/layers/hose.ts` so streaming crimson lanes stay readable from first person through `+1.0`–`1.2 s` post-release and fade cleanly by `1.70 s`) and a pooled `'flurryBloodTrail'` arterial-jet/mist emitter (`src/fx/emitters.ts`, `FLURRY_TRAIL_SPACING = 0.85 m`, `FLURRY_TRAIL_MAX_BEATS = 4` — `2–3` beats/frame at 60 Hz, up to `4` only on slow `> 23 ms` frames — primed at `attach()` to eliminate Frame-1 blind gaps, capped at 64, preserved across `handoffToRag`), keeping max per-piece trail gaps `<= 1.5 m`. Floor painting runs through `StainQueue` (`src/fx/stains.ts`, cap 256) and `FlurryStainBudget` (`src/fx/flurryStains.ts`, hard cap `KNEE_FLURRY_STAIN_CAP = 140` split `path = 54`, `drop = 26`, `ribbon = 40`, `land = 20` across `KNEE_FLURRY_STAIN_BANDS = [6, 13, 21, 30]` m and 6 long-range ribbon bands `KNEE_FLURRY_RIBBON_BANDS = [12, 28, 50, 80, 120]` m): path streaks every `KNEE_FLURRY_STAIN_SPACING = 1.2 m` per flying piece stretched along travel (`CELL.fan`, horizontal shed velocity clamped `<= 18 m/s` + `CG.World` wall raycast so stains never project behind walls), 1-in-4 (`KNEE_FLURRY_DROP_STAIN_RATE = 0.25`) airborne drops from trails and the release puff booking oversized floor stains (`KNEE_FLURRY_DROP_STAIN_MULT = 2.15`), falling `FastTrailTuning` blood ribbon globs stamping velocity-stretched floor lanes (`fx.flurryRibbonStain`) when they reach the floor (`minY`), plus a first-ground-hit splash and growing `blood.pool` under each landing flesh piece (`flurryPieceLand` / `checkFlurryLanding`). When extra cuts were added (`totalCuts > 1`), release pops a dense hanging crimson cloud (`flurryReleasePuff` in `src/fx/recipes/blood.ts`, ~1.5 m across scaled `1.0x`–`2.0x` by cuts, lingering ~0.4 s+ before fading) with wet burst audio (`torso_gib` + `blood_splash`); draw-slash-only (`totalCuts === 1`) and aborts skip the puff. Katana slash crescents spawned while `time.scale <= 0.1` render on `core.realSlashes` (`uTimeReal`, `src/fx/core.ts`) so flurry slashes fade out during the hold instead of stacking into a bright additive white bloom at release. Draw slash, swing, and hit sounds during the hold pass `unaffectedByTime: true` (`playbackRate = 1`). `KNEE_FLURRY_RETURN_DELAY_S` (`0.3 s` real time) after release, the player switches back normally to the weapon held before F (unless they switched manually).
- **Guards & Lab:** Disabled in co-op or without `'sword'`; aborts cleanly on player death, cutscene (`parked` / `holstered` / state leave / execution lock). Tunable `Flurry speed` (`0.5`–`4.0`) and `Flurry blink` (`1.0`–`3.0 m`) rows in the Lab cheat panel (`src/lab/panel.ts`).
- **Tests:** `src/weapons/melee/kneeFlurry.test.ts` (23 tests) and `src/fx/recipes/kickBurst.test.ts` (8 tests) covering prompt, 2× draw/swings, hold restart & undo rescheduling, blink framing/safety/wall avoidance, surgical knee-cloud despawn + held flying-knee refraction hoop & hairline (alive at `0.8 s`, gone within `0.35 s` after F, normal kicks `0.12 s`, `core.shimmer` untouched), 150 m/s carry velocity + `kneeTrailStop`, continuous 150 m/s trail spacing `<= 1.5 m`, real Rapier CCD thin-wall non-tunneling, flat-concrete flurry bounce height `<= 1.5 m` + zero hanging gut ropes, `RopeField` high-speed anchor-jump tear guard, ribbon glob floor staining across 6 runway bands, `>= 1.0 s` first-person blood ribbon lifetime, puff/stains, aborts, and Lab clamps.

## Katana Iaido: sheath, blood flick and Dash Slash (2026-12-06)

Branch `katana-iai`. Pure state and math in `src/weapons/melee/katanaSheath.ts` and `src/weapons/melee/katanaDashSlash.ts`; viewmodel driver in `src/weapons/viewmodels/katanaIaido.ts` (reusing factored sheath, draw, cut, blood flick and noto helpers from `enemies/outpost/executions/scenes/katanaDraw.ts` and `katanaShake.ts`, driven through `ExecHands.ownIaido` so executions always preempt Iaido). Wired in `melee/Melee.ts`, `Weapons.ts`, `Combat.ts` (`sliceOpts`), `enemies/contact.ts`, `viewmodels/execution.ts` and `viewmodels/rig.ts`.

- **Sheathed on switch:** switching to the katana (`sword`) starts `sheathed` at the left hip in its saya (reusing `katanaDraw`'s sheath and ready pose, `gear_rustle`, short 0.04 s raise). Unholstering after an execution keeps it `drawn` so holding RMB immediately resumes guard and Instinct.
- **In-place draw slash:** first LMB or RMB press while `sheathed` (or interrupting `sheathing`) plays the in-place draw cut (`DRAW_SLASH_DURATION` 0.28 s, impact at 0.11 s, `katana_exec_draw_quiet` + `katana_draw`), deals a normal slash hit in front through `Combat.strike` (real attack), then transitions to `drawn` where normal katana slashes, stabs, combos and guard apply.
- **Auto-sheath vs bloody blade:** while `drawn` and clean with no attacks, hits or guard for `AUTO_SHEATH_SECONDS` (30 s; dev hook `window.__op2.katanaIai.setAutoSheathSeconds(n)`), it auto-sheathes (`sheathing` 0.52 s, `katana_sheath` on slide + click). Any flesh hit with steel (or `viewmodel.weaponBlood('sword') > 0.08`) marks the blade bloody; a bloody blade never auto-sheathes. Pressing `R` (`reload`) while `drawn` and bloody runs the blood flick (`katanaShake.ts`, 0.27 s, sprays blood drops off the blade, clears `BloodCoat` on the snap) and flows straight into `sheathing`. Pressing `R` on a clean drawn blade (or `swordEnergy`, which cauterizes and never bloodies) goes straight to `sheathing`. Clicks during `sheathing` draw again; clicks during `flicking` cancel back to `drawn` for immediate attack.
- **Dash Slash (sheath-only):** pressing Shift (`dash`) + LMB/RMB within `DASH_SLASH_WINDOW` (0.15 s, either order or simultaneous) while `sheathed`, interrupting `sheathing`, or upgrading an early `drawing` launches a long horizontal lunge via `Player.kickLunge` (`DASH_SLASH_SPEED` 72 m/s for `DASH_SLASH_TIME` 0.18 s = `DASH_SLASH_DISTANCE` 12.96 m) with `katanaDraw`'s draw-cut motion (`DASH_SLASH_DURATION` 0.34 s), plays `katana_dash_slash` (co-op routed via `melee:fx` `sound`), and skips player body-check (`enemies/contact.ts`) while stopping cleanly on walls (`CG.World | CG.Barrier`). Sweeping starts from the Shift-press origin (or previous player position) so pre-click dash travel never misses close soldiers, and runs for the full lunge duration (skipping trigger-frame `dt` before `Player.update` steps). Every enemy whose body is within `DASH_SLASH_RADIUS` (1.6 m, widened for wider bodies) and `DASH_SLASH_HEIGHT` (2.6 m) of the swept segment (clear of walls) is hit once through `Combat.strike` (`sword_dash_slash`): every soldier — normal, armoured (`armor > 0`), or riot-shielded (`pierces: true`) — takes lethal katana slice damage (`9999`, existing dismemberment/halving); bosses keep `bossHit()` (`900`). Every sliced soldier receives `sliceOpts: { hold: dashSlashHoldDelay(dashLeft), part: 0.7, slide: 1.8 }` (`DASH_SLASH_SPLIT_HOLD` 0.30 s after dash end) so they stand frozen briefly and split apart together with no slow motion or hit-stop. Ends `drawn` and bloody (steel). While already `drawn`, Shift + click behaves as before. Co-op routes hits through `Combat.strike` as normal melee hits.
- **Boost Slash (sheath-only, Jump Jet equipped):** when the Jump Jet implant is fitted (`player.jumpJet === true`), the same sheath Shift + LMB/RMB trigger upgrades Dash Slash into **Boost Slash** (`Player.boostLunge`): accelerates faster and longer along the full 3D cursor direction (`BOOST_SLASH_SPEED` 104 m/s for `BOOST_SLASH_TIME` 0.25 s = `BOOST_SLASH_DISTANCE` 26.0 m, `BOOST_SLASH_EXIT` 12 m/s, `BOOST_SLASH_DURATION` 0.42 s), so upward angles launch off the ground and midair downward angles dive directly into targets below. Sweeps a wider 3D corridor (`BOOST_SLASH_RADIUS` 2.6 m via `findBoostSlashTargets` against upright `[y, y + 1.8]` enemy bodies), plays the owner's `katana_boost_slash` supersonic blast (co-op routed via `melee:fx` `sound`), draws bigger `'boost'` crescents (initial + mid-lunge), sonic shockwave rings, wider Iaido blade trail, and thruster `fx.jet` exhaust puffs, and strikes through `Combat.strike` (`sword_boost_slash`) with the same lethal soldier cut, `bossHit` 900 cap, and synchronized delayed split.
- **Tests:** `melee/katanaSheath.test.ts`, `melee/katanaDashSlash.test.ts`, `player/jumpjet.test.ts`.

## The kick chain (owner, 2026-12-31)

Punches and kicks stay separate (the owner's call). Numbers `CHAIN` in `melee/kickData.ts`, code `melee/Kick.ts` (`beginLink`,
`beginChase`, `runDown`, `addLink`), tests "the kick chain" in `melee/kick.test.ts`, proof `tools/scripts/kick-chain.mjs`
(`CHAIN=lift|chase|spin|axe|crowd|knee|kneeBlade|kneeSolo`, `CHAIN_MEASURE=1` for numbers). Off in PvP.

- **Cancel.** From 0.13 s after any landed kick, F cuts its recovery short and throws the next. An early F is kept 0.3 s with
  the keys it was pressed with (0.15 s after a miss). A miss runs its length. The chain stays open 1.35 s after a hit. The legs
  blend from one kick into the next over 0.09 s (`legs.ts` `blendCut`).
- **Damage.** Each link that is not the same kick as the last adds 15 % to the rest of the chain, up to 90 %. Hit-stop and an
  extra high `kick_hit` grow with it. Callouts from the second link: VERBAL WARNING, WRITTEN WARNING, FINAL WARNING, TERMINATED.
- **Keep him up** (source `kickLift`): A or D on a man in the air, from the other side than the last roundhouse, sets his hips
  going to 2.0 m over his floor, back to 1.8 m in front of you; 8 damage, never the kill, four a chain. The same side twice is
  the launch as before. This changes knee, A/D: the first now keeps him up where it used to launch.
- **Run him down.** F (or W + F) at the man the chain threw, 2.7 to 11 m off and not landed: a 36 m/s dash after him for at most
  0.42 s, the dash kick starting as he comes into reach. Three a chain. A Sparta kick throws flat, under the juggle's height, so
  a man counts here from 0.4 m (`thrown`), and `damage.ts` `juggled` throws him on.
- **Next man.** A chained Sparta kick or roundhouse with nobody in reach steps up to 5.2 m to the next man, to where the boot
  goes.
- **Spinning back kick** on W from the third link, with a man in the lane; after the axe kick as before.
- **The ground knee throws him 2.2 m/s away as he goes up** (was 0.6, with a topple): his boot swung through the player's eye. The axe
  still reaches him. **The spinning back kick steps back** out of a man nearer than a leg's length (`stopShort` 1.45 m) while it turns.
- **No spring off a man popped up** by the ground knee or a lift: a jump goes up after him, not over him.
- **The flying knee.** In a chain: its 150 m/s launch and slow motion, 1.5 s with the katana in hand (F cuts him, see below),
  0.55 s with anything else and no prompt. On its own (source `kneeSolo`): no slow motion, no shockwall, no tracer, thrown at
  23.8 m/s; the damage is the same 150.

## Kicks and parkour: the player's side (K1, 2026-12-05)

Plan `docs/proposals/kick-parkour.md` (1.3, 1.4, 3.1 to 3.9, 3.14, 3.15). Code `src/weapons/melee/Kick.ts`, numbers
`melee/kickData.ts`, player hooks in `src/player/Player.ts` (see `docs/notes/player.md`). Tests: `melee/kick.test.ts`
(the picker row by row, the rules, every new move, the foot-contact rule) and `player/movement.test.ts`. Probe:
`tools/scripts/kick-parkour.mjs` (`KICK=dash|vault|ledge|hop|boost|chain|knee|backdash|speed|tackle`, `KICK_MEASURE=1`
prints the numbers, `KICK_LOG=1` adds the frame log; without `KICK_MEASURE` it is a `sheet.mjs` trigger that returns at
the press).

- **The picker** (`Kick.start`, top row wins): vault kick (vaulting, or 0.15 s after), ledge kick (mantling, or 0.2 s
  after), wall kick, air stomp (looking steeply down at a floored man), slide tackle, then a dash (during, or 0.25 s
  after): forward within 60 degrees is the hop over a stunned man with room, else the dash kick; backward (over 120
  degrees off the look) on the ground is the push-off back kick. Then the boost kick (in the air, Jump Jet, Space held,
  0.5 s of fuel), the air kicks by keys (A/D tornado, W side kick, S knee, none dive kick), the ground stomp, the crouched
  sweep, the run-in hop (W, 9 m/s or more, a stunned man within 3.2 m), roundhouse (A/D), **ground knee (S)** and the
  Sparta kick (W or none). S + F on the ground is the knee now; the back kick is on a backward dash.
- **Every kick:** damage and force x `kickSpeedScale(speed at the press)` (x1 at 12.5 m/s to x1.75 at 30; the dash, back
  and boost kicks count at least 26). On the first contact the flat speed is kept: min(30, max(speed at the press, speed
  at contact x 0.85)) along the way the body goes, each air kick keeping its own up speed (dive 7.6, side 5.2, knee 5.6,
  tornado 5.4, wall 6.8). Dive Kick reverses the player's horizontal velocity at the press, clamped to 5.4–30 m/s.
  At 0.5 m/s or less it bounces back along the initial kick path. Homing slows the approach to keep the target in
  front until the boots extend. Flying Side Kick
  carries the player through. The slide tackle keeps the speed it had at the press, excluding its surge. The dash kick keeps max(speed before
  the dash, 18), the boost max(press speed, 22) with 4 up. A kick that damaged a live man calls `player.refillMoves()` and
  `player.kickContact()` once (the hop refills, no spring). The dead in front of the leg are punted at the first impact
  (`gore.punt` with the move's row of `KICK_RULES.corpse.throws`, the bodies handed to `flight.watchCorpse`), a struck man
  is handed to `flight.watch`, and the others are told with `MeleeShow.kick` (`melee:fx` kind `kick`). A punt that struck
  nobody alive plays `kick_hit` at 0.8 with `impact_flesh` and a little blood.
- **The flight tracker** (K2's `KickFlight`) is attached as `kicker.flight`; it is null until K2 is merged, and the calls
  are skipped. Merge step: `this.flight = new KickFlight(ctx)` in the `Kick` constructor.
- **In the air** (gore has him, not landed, hips 1.35 m or more over his floor): the air kicks home on him by his hips (2 m
  further, preferred) and strike x1.5 damage, x1.3 force, callout `JUGGLE`; a grounded Sparta kick or roundhouse x1.75,
  x1.5, `LAUNCH`, the legs aimed up at him (`kickAim`).
- **Ground knee and follow-ups.** Hold S and press F to step in and pop the target up. Keep holding S and tap F
  again within 0.45 s of landing the knee for an axe kick. The old straight and roundhouse follow-ups still open
  0.12 s after contact. An axe kick drives an airborne body down at 19 m/s and arms one bounce when the body
  hits the floor. A standing target takes the blow to the head and staggers for 0.42 s.
- **Spinning back kick.** Switch to W and tap F within 0.48 s of the axe hit. The camera turns 390° left
  by 0.29 s, then snaps 30° right to meet the player's current aim at impact (0.34 s). The player can
  still aim during the turn. The player plants, then slides forward up to 0.8 m from 0.20 s until impact.
  The slide shortens to leave 0.46 m to a close target. The heel reaches 3.8 m from the new position.
  The base launch is 19 m/s forward and 4.2 m/s up, with total throw speed capped at 23 m/s. The hit
  keeps the air ring, grit and pressure wave. Two small puffs mark contact and leave the launch visible.
  A miss leaves
  the ordinary kicks in place. At rest the sequence deals
  50, 14 and 100 base damage, so a fresh 70 HP trooper can take all three hits.
- **Back kick on a backward dash:** K1's call beyond the plan: the dash would carry the body 2.3 m off before the boot
  lands at 0.09 s, past any chaser, so the kick turns the dash into a 3 m/s skid until just after the hit
  (`BACK_KICK.skid`), then the body goes on backward at max(8.5, max(speed before the dash, 18)), hit or miss.
- **Foot contact (owner playtest, 2026-12-05).** The homing kicks (dive, side, knee, wall, dash, boost:
  `LEG_CONTACT_MOVES`) land only where the leg is: a segment from the hip point (eye - 0.7 m) out `LEG_REACH[move]` (1.0 m,
  the knee 0.55) toward the target, tilted at most 30 degrees (the boost 70), must come within his radius + 0.15 m of his
  body (a vertical segment 0.2 to 1.5 m over his feet, or his hips +-0.3 m in the air). Passing over a man's head never hits
  him. The homing flies the hip point to his chest and stops 0.85 of the leg's reach short, beside him, coming down at up to
  12 m/s, and never slows the body below its own speed. `reachOf(move)` / `LEG_REACH` are the animators' numbers: the leg
  must be at exactly that reach at `impactAt`. The ground kicks still strike within their `reach` from the eye.
- **Times** (since 2026-12-31, for a wind-up the eye can see): every hit lands 0.03 to 0.05 s after `chamberEnd`: the Sparta kick
  0.145 s, back kick 0.14, roundhouse 0.17, dive 0.16, tornado 0.175, dash, tackle and ledge 0.115, vault 0.11, boost 0.125,
  ground knee 0.125; sweep 0.11 and wall kick 0.09 unchanged; see `kickData.ts`.
- **Sweeping kicks strike each man when the boot reaches him** (owner playtest, 2026-12-05: a swept man went down while
  the boot was still in the bottom-left corner). The leg sweep, roundhouse and tornado (`ARC_MOVES`,
  `src/weapons/melee/kickArc.ts`) no longer strike everyone in range at `impactAt`. Each has a table made once from its own
  pose function (the one the viewmodel draws), 480 steps a second on the miss path: the striking ankle's bearing from the
  look and its reach as a share of its furthest. The boot counts from the first step after `chamberEnd` where it is 0.6 of
  the way out (sweep 0.108 s, roundhouse 0.090, tornado 0.092) to `liveEnd`. Each frame `Kick.update` checks the steps
  since the last frame: a man is struck when the boot's bearing crosses his and (his distance - radius) is within the
  move's `reach` x the reach share then. Once each. The arc says who is reached, not a cone: the right sweep covers about
  -37 to +53 degrees (ahead at 0.198 s, 30 degrees right at 0.242 s), the right roundhouse about -27 to +27 (ahead at
  0.173 s), the right tornado about -40 to +47. A man past the arc's end is never struck (the roundhouse used to reach 87
  degrees). The roundhouse and tornado kick a wall where their boot crosses the look with nobody struck; the dead are still
  punted at `impactAt`. The roundhouse pose's follow-through after a late hit now loads from where the boot is, not the
  impact point. Co-op: a guest runs its own `Kick`, so its claims go out per man at the same moments.
- **The leg sweep's camera:** drops 0.25 m (`camY`, lowest at 0.14 s, back by 0.56 s), tips down 0.175 rad (10 degrees) and
  swings 0.435 rad (25 degrees) with the boot (`SWEEP_CAM` in `ground.ts`). Most of it is a held turn, a new cue field
  `camTurn: [pitch, yaw, seconds]` (`CameraRig.turn`, the lift's shape: there in the first quarter, eased back over the rest;
  view only): 0.095 down and 0.39 toward the sweep from 0.09 s for 0.48 s, fullest at 0.21 s as the boot crosses the middle.
  The spring kicks (`cam`) snap back in about 0.1 s, so 25 degrees of them only jerked the view (first try, seen in the
  video). Law 8 counts `camTurn` and has a per-move yaw cap now (`LawSpec.camYaw`, as `camPitch`); the sweep's caps are 0.18
  pitch and 0.44 yaw. Only the spinning back kick allows yaw past 2π. Its `camTurn` cue uses `'spin'`
  and a fifth value for the time of peak yaw. The remaining time takes the overshoot back to center.
  `tools/scripts/kick-sheet.mjs` uses the same camera curve as the game.
- **The dash kick never runs through him** (owner, 2026-12-05). Before the boot lands the dash closes no nearer than
  `DASH_KICK.holdShort` 1.15 m to the man it homes on (`Kick.holdShort`: this frame's speed toward him cut to what reaches
  that distance, the speed across kept, the lunge ended). He is thrown at its own cap `DASH_KICK.throwCap` 26 m/s (throw 16
  away x 1.3 x the dash's speed scale, at least x1.58), and the player keeps max(speed before the dash, 18) but at most
  `keepMax` 24, under his throw. On the Test Range (`kick-parkour.mjs`, `KICK=dash KICK_MEASURE=1`, `clear`): the player
  is 1.51 m or more from his chest through the 0.5 s after the hit; he goes 15.8 m (alive) or 16.5 m (dead).
- **The vault kick blasts him clear** (owner, 2026-12-05): throw 15 away x 1.5 = 22.5 m/s flat with 3 up (was 13.5 at the
  common cap 14), its own cap `VAULT_KICK.throwCap` 24. `KICK=vaultOpen` (the range's long panel, open floor behind): he is
  3.26 m past the landing spot when the feet touch down and 3.26 m or more away through the next 0.5 s; he goes 19.2 m.
- **A kill on a man stumbling on his feet** (gore has him, `standing`) is thrown as a man on his feet: `kickThrowOf` used the
  floor table for any body gore had, so a vault-kick kill on a trooper mid-stumble slid at 11 m/s instead of 22.
- **The flying knee blasts him backward** (owner, 2026-12-05; it used to throw him straight up). Strike way flat along the
  kick with 0.12 up (`FLYING_KNEE.lift`); throw `FLYING_KNEE.throw` (17 away, 1.0 up, topple 2.4, x the trooper's weight and
  the knee's scale 1.4: 23.8 m/s flat, 1.4 up), its own cap `FLYING_KNEE.throwCap` 28 (every other kick 14 to 18), reached
  with speed. On the Test Range a live trooper flies 23.8 m (`air-kicks.mjs`, `AIRKICK=knee AIRKICK_MEASURE=1
  AIRKICK_WATCH=3`; 18 away gave 27.4 m, 1.8 up 26.1 m). A kill and a body on the floor go the same way
  (`corpse.throws.flyingKnee` 24 m/s, lift 0.12). It is a juggle kick now, not a pop (the ground
  knee still pops him up), thrown at up to 28 in the air. It splats on walls and bowls men over (`KickFlight`, no longer in
  `NO_SPLAT`).

## Kick kills and the hard-kick burst (2026-12-06)

- **A kick kill is heard and marked** (`melee/kickKill.ts`): kicks cut nothing, so a man kicked dead looked knocked down. The
  kicker hears the owner's `kick_kill` over the kick's own `kick_hit` on every kick kill (any move, the stomp, the hop's plant,
  and a body their kick threw that kills by bowling or splatting a man, `KickFlight`), and sees the red kill hit marker (the
  kill marker is `var(--blood)` for every kill; all these paths ask for `kill`). The dying man grunts one of the owner's two
  `kick_kill_grunt` takes from his head instead of his dying line, on every screen, from the kill (enemies/damage.ts
  `kickGrunt`); not when his head went, or for a burning man, a husk or a machine. Levels: docs/notes/audio.md, "Kick kills".
- **The impact burst** (`melee/kickBurst.ts` picks, `fx/recipes/kickBurst.ts` draws): the flying knee, dive kick, boost kick,
  flying side kick, dash kick and vault kick always, and any other kick whose throw is over 18 m/s (`kickThrowSpeed` in
  enemies/damage.ts: the slide tackle at speed, 20; the dive, side, tornado and wall kicks reach 18 and no more). A cold grey
  pop, a puff of dust blown on along the throw, a ring of air square to it (1.5 m across at 18 m/s, in 0.12 s) and a few bits
  of grit at the contact, sized by the throw speed (x0.7 to x1.5). No blood. At most 4 a frame and 8 alive. In co-op the kicker
  sends `melee:fx` kind `kickBurst` (contact, way, throw speed) and every screen draws the same (watch.ts `kickBurst`).
  The spinning back kick sends `y = 2` for the air ring, grit and `kneeBoom` without burst or floor dust.
  The kick's `melee:fx` kind `kick` goes out at impact, before an arc kick's boot has reached anyone, so the burst is its own
  message sent from the hit.
- **Co-op fixes** (review of K2+K3): a guest's kick replayed on the host punts no body the host's own `KickFlight` follows
  (`gore.punt`'s `spare`, `Weapons.kickWatches`); a guest's copy of a bowled, Sparta-kicked, swept or splatted man goes down
  only if the host's did (`toldStands`); the host answers a hop on a man out of the fight with a `spared` nack, so the guest
  stops counting it; the flight tracker runs on world time (`ctx.time.dt`); the splat ray is skipped for a body flying slower
  than `SPLAT.minSpeed`.
- **A kick flying in throws the man, not the body ahead of it** (2026-12-06): flying in at 22 m/s the player's body-check
  (`enemies/contact.ts`) touched the man a frame or two before the boot, floored him at 3.5 m/s, and the kick then met a man on
  the floor and only pushed him: from a run-in, the side, dive and knee kicks threw a live trooper 3.4 to 4.2 m. While a kick
  is flying in and its boot has not landed (`Kick.kickingIn`, through `Weapons.kickingIn`), the body-check neither shoves nor
  floors anyone. The flying side kick also got its own throw (`FLYING_SIDE_KICK.throw`, 9.4 away, about 16.7 m/s on a trooper;
  it was 8.8 and held to the kicks' 14 from a stand) and cap (`throwCap` 18): a live trooper flies 10.1 to 14.5 m and bowls a
  file of three behind him. The flying knee stays the strongest throw (1.4 times it). `tools/scripts/live-throws.mjs` measures
  every air kick on a live trooper.
- **The leg sweep and the ledge hook kick his feet out** (owner, 2026-12-06; they used to pop him up, the sweep 7.0 m/s):
  `damage.ts` `feetOut` knocks him down with no pop (a `FEET_OUT` drift along the kick, 0.8 m/s for the sweep, 3.4 for the
  hook so he trips off the ledge, and the upper body tipped back against the kick), then gore drives both shins and feet along
  the boot's way (`sweepFeet`: 9 m/s for the sweep, 8 for the hook, the thighs at half, the chest and head 3 and 1.2 m/s the other
  way and down). The sweep's hit now goes across, the way the boot travels (`Kick.moveAxis`); the hook's goes back over the lip
  and to the side. Everything comes from the hit's source, way and bone, so a guest's gore does the same from the host's hit;
  a kill by either does the same on the death ragdoll. Measured on a real ragdoll (`gore/sweepFeet.test.ts`): his head is on the
  floor by 0.4 s and under his hips by 0.5, he lies 0.2 m from where he stood; on the range a live trooper never rises (chest
  down 1.04 m) and lies 0.5 m off; the hooked man goes from the 2 m block's top to the floor below, 2.2 m out. The juggle no
  longer starts from the sweep (it starts from the ground knee).
- **Arc kicks and a man flown past**: each frame the boot's bearing is checked against the man's bearing swept from where he
  was from last frame's eye to where he is now (`kickArc.ts` `arcCross`'s `bearing0`), so the new tornado, whose boot sweeps
  right as it flies you right, still meets a man it passes between two frames.
- **The wall kick's chop camera** (`viewmodels/kicks/parkour.ts` `WALL_CAM`): one held turn of 0.26 rad with the sweep and
  0.08 down plus a small snap, 18.6 degrees of yaw and 5.7 down in all, under the wall kick's own law-8 caps (`WALL_CAPS`, 0.14
  pitch, 0.34 yaw).

## Kick numbers and cues (kicks-and-parkour P0, 2026-12-05)

The prep step of the kicks-and-parkour plan (`docs/proposals/kick-parkour.md`, 4.2). Nothing a player sees changed.

- **Numbers:** every kick block (`KICK`, `STOMP`, `DIVE_KICK`, `FLYING_SIDE_KICK`, `FLYING_KNEE`, `SLIDE_TACKLE`, `LEG_SWEEP`,
  `ROUNDHOUSE`, `TORNADO`, `WALL_KICK`, `BACK_KICK`) moved from `Kick.ts` to `src/weapons/melee/kickData.ts`, unchanged but for a
  new `chamberEnd` (the wind-up's end, plan 3.15). `Kick.ts` re-exports them. The same file holds the new moves' blocks
  (`DASH_KICK`, `VAULT_KICK`, `LEDGE_KICK`, `BOOST_KICK`, `HOP_OVER`, `GROUND_KNEE`, `SPRING_OFF`; nothing plays them yet),
  `KICK_SOURCE_OF` (move to damage source), `KICK_BASE_FORCE`, `kickSpeedScale()` (x1 at 12.5 m/s to x1.75 at 30),
  `KICK_RULES` (the numbers of calls C6 to C16) and `timesOf(move)`, which replaced `KickTiming` and the five `*_TIMING`
  exports. Numbers only: no three.js, no game imports.
- **Cues:** each move's camera kick, FOV punch, shake and swing sound are data, `cues` on its `KickDef` in
  `src/weapons/viewmodels/kicks/` (`ground.ts`, `air.ts`, `parkour.ts`). `Kick.ts` is a cue player (`cue()`, `playCue()`):

| `at` | When `Kick.ts` plays it |
|---|---|
| a number | that many seconds after the press (0: on the press) |
| `hit` | the first hit on a live enemy; it also calls `ctx.viewmodel.kickHit?.(1)` so the leg can take the load |
| `kill` | the first kill |
| `miss` | the live window closed with nothing hit (the stomp: the heel found no head) |

  A cue is `{ at, cam?: [pitch, yaw, roll], camJitter?, fov?: [degrees, seconds], shake?, sound?: [id, volume, pitch, jitter?] }`.
  The numbers are the ones `Kick.ts` used inline: for example the Sparta kick is `kick_swing` (jitter 0.05), camera
  (-0.028, 0.016, -0.024), FOV 3.2 for 0.12 s on the press, and on the hit camera (0.056, ±0.02, 0.036), FOV 5.2 (6.8 for the
  dive, side and tornado kicks) for 0.16 s and the move's shake. The stomp's camera plunge at 0.095 s is a timed cue.
  **Not cues** (they depend on what was struck, or are scheduled on the audio clock): each struck man's `kick_hit` and its
  machine, shield and flesh variants with the side kick's `stomp_impact` and the knee's `hit_punch`; the wall kick's
  `impact_concrete` push-off; a kick meeting a wall (`kickWall`); a punted grenade; the stomp's `stomp_hit` (delayed to land
  with the heel) and its `impact_concrete` on a miss.
- **Rig:** `ViewmodelRig.kick?(move, seconds, variant?)`, `kickHit?(strength)` and `kickAim?(metres)`; `Legs.hit()` stamps
  `KickFrame.hitT`.

## Flying kick kills tear him apart; the knee launches comically hard; the side kick bursts and brakes (2026-12-06)

Owner: "the sound for killing someone with a kick is super violent, but then you see their body and it's pretty much
untouched. They should rip apart as they fly." Branch `kick/kill-gore`.

- **Kill gore** (`melee/kickGore.ts`, used by `enemies/damage.ts` `kickGoreDeath`): a kill by a flying move (`FLYING_KILL_SOURCES`:
  dive kick, flying side kick, flying knee, tornado, wall kick, dash kick, boost kick, vault kick) always throws a blood puff 0.35 m
  out along the kick (`bloodPuff` 'blowout' x1.1, `bloodHit` 1.6, a `gib_squelch` at 0.75) and does one of: `limbs` (1 or 2,
  45 % two), `head` (a full burst), `chest` (gore `blowOut` along the kick, in at the front of his chest: ribs, a lung or the
  heart out of his back, the inside open to the spine), `mix` (one limb and the chest). Weights [limbs, head, chest, mix]:
  35/25/25/15; the knee and the dive kick 15/35/40/10; the side kick and the boost kick 55/15/15/15. The chest goes before the
  throw, the head and the limbs after it; a torn limb is set at 1.05 to 1.2 times his throw, 1.5 to 4 m/s up and up to 2.5 m/s
  sideways (`holdPart`), so the pieces fly with him. Non-killing kicks and ground kicks: unchanged. He no longer grunts the kick
  grunt when his head went.
- **His flight & wall splat** (`enemies/kickKills.ts`, `DamageModel.kickKills`, ticked by `EnemyManager.update` on every screen;
  toned down on `kick/splat-tone`): for 1.6 s a blood trail (a 0.55 strand every 0.06 s and a drop every other one while he flies
  at 4 m/s or more). On the first wall he meets at 7 m/s or more into it (and on any lethal `wallSplat` via `enemies/damage.ts`
  `wallSplatDeath`), **no full gib** is produced at any speed. Instead it paints a big speed-scaled wall splatter
  (`wallSplatterSize`: ~1.0 m at 10 m/s to ~2.5 m at 40+ m/s via `decals.big` `sheet` + `burst` and `decals.run`) plus a short
  blood spray off the wall (`bloodSpray`/`bloodHit`/`bloodPuff`, `stomp_impact`, `gib_squelch`) and applies speed-scaled extra
  damage to remaining parts (`rollSplatGore`, reusing `headshot(..., 'burst')` and `sever` + `holdPart` bouncing back off the
  wall): `< 12 m/s` splatter only; `12–28 m/s` one extra wound (45 % head burst if head intact, else 1 limb preferring the wall
  side); `>= 28 m/s` head burst if intact plus 1–2 limbs, or 15 % waist split (`abdomen` sever) instead of limbs. `KickFlight`
  no longer holds such a body to the wall (`splatsOnWall`); non-lethal wall splats on live men are unchanged.
- **The flying knee** throws a trooper at **150 m/s** (measured **151.7 m/s** on the Proving Ground runway, flying **323–385 m**;
  was 60.3, earlier 43.4 / 23.8): `FLYING_KNEE.throw` 107 away (was 43), 4.5 up (was 2.2), cap `throwCap` 152 (was 62), clamped
  cleanly in `spartaKick` and `fling` on both standing and airborne targets. A body on the floor: `corpse.throws.flyingKnee` 32.
  **Lethality & first hard impact in Endless Humans (rounds 1–10):** `FLYING_KNEE.damage` is **150** (was 65); a non-boss flying
  knee shatters struck chest/body plates with full damage through (`enemies/damage.ts`), and `flyingKnee` is treated as blunt
  trauma in `enemies/wounds/index.ts` `read()` (no random penetrating heart instakill / lung mortal timer, and fatal `flyingKnee`
  or `wallSplat` hits kill outright instead of clamping to 5% HP `mortal`). On the **first hard contact** of a flying-knee
  launch against ANY `CG.World` surface (**wall, ground/floor, static prop/crate, or vehicle hull**), `KickFlight` watches up to
  `impactWatch = 3.0 s` / `splatMaxFlown = 300 m` (casting along 3D velocity plus a shallow downward ground-slam probe), deals
  speed-scaled `kneeImpactDamage(speed, enemy)` (`clamp(30 + (speed - 7) * 1.25, 30, 215)` for regular humans; `pierces`
  non-boss armour, `bossHit`-filtered on bosses) via `source: 'wallSplat'` (replicating to co-op guests through existing
  `hit`/`kill` and `ksplat` events; `KickKills` also detects `>= 40 m/s` ground slams on already-dead flying corpses and adapts
  splatter decals for flat floors), shows `'WALL SPLAT'` or `'GROUND SLAM'`, and stops the flight trail. **Brute scaling:** for
  non-boss Brutes (`id === 'brute'`), both the flying knee (`bruteKneeShare = 0.45`, speed-scale clamped `<= 1.06`) and first
  hard impact (`bruteImpactShare = 0.46`, full at `>= 55 m/s`) scale relative to `e.maxHealth` across all rounds 1–10 so a
  full-health Brute barely survives both with ~9% HP left (5–15% sliver), while a Brute already below ~85–90% HP (e.g. slashed
  twice or chipped) dies on impact. Over the full Endless Humans rounds 1–10 non-boss HP+armour table (`weapons/melee/knee150.test.ts`,
  1,700 real `EnemyManager` + `Outpost` spawns): the knee ALONE kills **52.4%** (target 45–55%), knee PLUS first hard impact
  kills **90.0%** (target 85–93%: 100% of trooper, gunner, sniper, rocketeer, and clean-hit riot, 86.3% of wardens), leaving
  **10.0%** (target 7–15%, full-health Brutes on a ~9% sliver and top late-round Elite Wardens) surviving both; bosses
  (`juggernaut`) go through `bossHit()` and keep full boss plate soak / `MAX_HIT_SHARE` so they are never instakilled. **Hit-stop** stays 0.12 s on hit and 0.16 s on kill (single player only; `GROUND_KNEE` keeps its own 0.08 / 0.10).
  **Impact boom:** every flying-knee hit (kill or not) layers the `kneeBoom` refracting pressure shockwave (`fx/recipes/explosions.ts`,
  0 → 4.5 m across in 0.12 s ease-out, fading by 0.25 s, plus 2 floor dust rings within 1.2 m of the floor) on top of `kickBurst`,
  plays `knee_land` (plus `knee_land_kill` on lethal hits) layered over `kick_hit` and `hit_punch`, and pulses local screen
  exposure +40% with a cool-white tint (20 ms rise, 30 ms hold, 90 ms fade; skipped when `reduceFlashes` is on). In co-op,
  `melee:fx` `kickBurst` carries `y = 1` (with `KICK_BURST_SPEED_MAX` raised to 200 in `net/world/remoteFire.ts`) so teammates see
  the 150 m/s launch, `kneeBoom`, and positional `knee_land` without the local screen flash. **Flight trail**
  (`fx/recipes/kneeTrail.ts`, `fx.kneeTrail` / `fx.kneeTrailStop`; see `docs/notes/fx.md`, "The flying-knee flight trail"): rebuilt
  around the long-barrel supersonic round look (`SUPERSONIC.scoutLong` in `fx/recipes/supersonic.ts`) scaled to a ~0.3–0.5 m
  body at 150 m/s — body-riding flickering `LineLayer.bolt` + hot nose following his actual curved path, chained `VaporLayer`
  torn air wake, `ShimmerLayer.tube` air bending, plus subtle speed-spaced sonic rings (`kneeRingSpacing(speed) = max(3.5, speed * 0.11)`,
  ~16.5 m apart at 150 m/s) and tiny smoke wisps (~3/m). Waits through the 1% slow-mo hold (starts immediately in co-op), follows
  the pelvis/torso (or severed torso on a waist split) on world time, and stops emitting under 10 m/s, on first hard impact, or
  after 1.5 s; already-emitted wake fades naturally. Co-op guests drive it cosmetically from the existing `hit`/`kill`
  (`source === 'flyingKnee'`) and `ksplat`/`wallSplat` events with zero new network messages. **Ragdolls sweep at speed** (`rag.ts`
  `CCD_ON` 18 m/s, off under `CCD_OFF` 9): Rapier CCD is now enabled on every part in `Rag.create()` for fast-seeded knockdowns/limbs,
  in `Rag.shove()`, and in `GoreSystem.carry()` on fast `holdPart` releases, so a 150 m/s body hits and wall-splats on a 0.3 m
  thin wall without tunnelling (verified in `weapons/melee/knee150.test.ts`).
- **The flying side kick's free launch** bursts and brakes (owner: "travels too far ... it should accelerate you way harder"):
  the press puts you at clamp(fwd + 14, 34, max(42, fwd)) m/s (was clamp(fwd + 10, 23, 30): 1.48 times), held for 0.05 s, then
  eased at 30/s toward the dive kick's lurch for the same run-up (`diveLurch`: max(fwd + 8.5, 16.5)) x `cruise` 1.0, never under
  your speed before the press. Lift 0.6 (was 0.8), gravity 85 % held off to 0.12 s (was 0.34). Measured in the game from the
  top of a standing jump (press to landing): the dive kick 6.46 m, the side kick 8.07 m (1.25 times; its speed 34 at the press,
  22.9 at 0.08 s, 16.5 by 0.18 s). It went about 14 m before (23 m/s for 0.61 s; 2.2 times the dive kick). Homing:
  `magnetSpeed` 32 (was 22).
- **Co-op:** the host is authoritative for both kill gore and wall splat outcomes. Kill gore rides on `kill` as `kg` bits 0..6
  (`packKickGore`: kind + 1 in bits 0..2, limb mask in bits 3..6), and lethal `wallSplat` outcomes pack into `kg` bits 7..13
  (`packKickWire` / `packSplatGore`: splat present in bit 7, head in bit 8, split in bit 9, limb mask in bits 10..13). In-flight
  kick-killed corpse wall splats emit `kick:splat` on the host, sent as `ksplat` (`net/world/hits.ts`, `pack.ts` `WORDS`
  appended; `hitWire.ts` `SOURCES` untouched), and guests apply the host's exact outcome via `KickKills.applyRemote`.
- **Lab:** `?kickgore=limbs|head|chest|mix` (or `__lab.flags.kickGore`) forces the kill outcome, to look at each.
- **Tests:** `melee/kickGore.test.ts` (kill roll/weights/wire, `wallSplatterSize` scaling, `rollSplatGore` speed bands and
  remaining-part rules, `packSplatGore` / `packKickWire` round-trips), `enemies/kicks.test.ts` (kill gore, no gib on any wall
  splat, `< 12` / `12–28` / `>= 28` m/s splat damage, splatter growth with speed, severed limb bounce away from wall, non-lethal
  splat unchanged, co-op host/guest splat authority), `net/world/hitWire.test.ts` (`ksplat` + extended `kill.kg` wire tests),
  `melee/kick.test.ts` (side kick burst/distance).
- **Clips:** `tools/scripts/kick-reel.mjs` chapters `kgKnee`, `kgWall`, `kgDive`, `kgSide` (with the free launches side by side),
  `kgDash`.

## Air kicks: flying side kick and flying knee (2026-12-05)

F in the air picks the kick by the keys held (`src/weapons/melee/Kick.ts`, `start()`); a wall (run, climb, cling), a slide and
the look-down stomp keep their priority. Strafing (A/D) is the **Tornado** as before. **W** is the **Flying Side Kick** (`flyingSideKick`,
source `sideKick`), **S** with no strafe the **Flying Knee** (`flyingKnee`, source `flyingKnee`), and no keys the **Dive Kick**.
W + A/D is a side kick unless the strafe is carrying you more sideways than forward
(the tornado's own test, `|lateral speed| > max(2, forward speed x 0.9)`); S + A/D is the tornado.

| | Dive kick | Flying side kick | Flying knee |
|---|---|---|---|
| Free launch, nothing in range | forward max(fwd + 8.5, 16.5) m/s, up 2.8, full gravity | forward clamp(fwd + 10, 23, 30) m/s, up 0.8, 85 % of gravity held off for 0.34 s | hop: forward max(fwd, 6) m/s, up 3.2 |
| Over 0.42 s from a level start (test) | 6.9 m forward, peak 0.10 m, ends 1.7 m lower | 9.6 m forward, peak 0.01 m, ends 0.36 m lower | 2.3 m forward in 0.38 s |
| Homing | 7.2 m, dot 0.48, 17.5 m/s | 9.5 m, dot 0.62 (narrower), 22 m/s | 4.2 m, dot 0.5, 12 m/s |
| Damage, force | 65, 300 | 85, 380 (a `heavy` kick: Riot shield stays open longer) | 65, 300 |
| Throw, standing trooper (`kickScale` x `KICK_THROW`) | 11.2 m/s away, 3.4 up | 15.4 m/s away, 2.6 up (cap 14) | 23.8 m/s away, 1.4 up (cap 28; was 1.3 away, 10.6 up) |
| On the Test Range (`air-kicks.mjs`) | body lands 6.8 m away | kill lands 11.4 m away, flat | blasted 23.8 m backward along the floor (was: chest rises 3.1 m) |
| Player on hit | bounce up 7.6, reverse run-up (5.4–30) | bounce up 5.2, carries forward | bounce up 5.6, keeps 0.3 of horizontal speed |

**The flying knee is slowed** (owner, 2026-12-06; `docs/notes/viewmodels.md`): 0.70 s long, the left knee up by 0.18 s, the switch
0.24 to 0.38, the hit at `impactAt` 0.38, live to 0.56, held in him to `holdEnd` 0.52. The homing still flies at 12 m/s and gets
there first, so for the knee it glides in (`Kick.ts`, `holdShort` with the time left to the hit): its speed toward him is cut to
what reaches striking distance (0.5 m) by 0.38 s, and it waits there until the knee lands, never flying into him. The blast,
the burst and the kill sound play on that hit as before; `kickingIn` stays on until it.
Then made 25 % faster (owner, same day): every time / 1.25, so 0.56 s long, the switch 0.192 to 0.304, the hit at 0.304, live
to 0.448, held to 0.416; the glide reaches striking distance by 0.304 (it reads `impactAt`).

**Chambered flying side kick and grounded side kick (2026-12-10):**
- **Flying side kick (`flyingSideKick`, W + F in the air, source `sideKick`):** 0.62 s total — LOAD 0.000–0.140 s (`gear_rustle`), held folded COIL 0.140–0.200 s (`chamberEnd = 0.20`), straight THRUST 0.200–0.245 s (`kick_swing` whoosh at 0.200 s, `impactAt = 0.245`), live to 0.40 s, then re-chamber and drop. Homing paces approach (`holdShort`, `Kick.ts`) so the player arrives at `impactAt` without bumping or hitting a close enemy during the chamber, and on contact restores the unbraked homing keep-speed (`min(keepSpeed.cap, max(carry, contactShare * max(pressSpeed + 5, magnetSpeed)))`, 27.2 m/s from a standing or running jump) with the same `bounceUp`. Free launch from top of a standing jump keeps its ~8.0 m distance (measured 7.97 m on Test Range).
- **Grounded side kick (`groundSideKick`, W + F on the ground, source `kickSide`):** neutral grounded F stays the Sparta kick (`kick`); W + F throws a chambered side kick with the same 0.62 s LOAD/COIL/THRUST timeline (`chamberEnd = 0.20`, `impactAt = 0.245`, `liveEnd = 0.36`, cooldown `0.07` matching Sparta). With no target in homing reach, no lunge runs so normal running continues at full speed (and pressing from a stand accelerates normally with W held). With a live target inside `max(3.2, pressSpeed * 0.245 + 1.5)` (`homeDot = 0.4`), paces one steady approach at up to `max(pressSpeed, homeSpeed = 8.5)` to arrive at `stopShort = 1.25 m` right at `impactAt` with no early bump or dead stop; hit or miss never leaves you slower than the press speed (restoring `carry`). Damage 55, force 260, `kickScale = 1.18`, `throw = { away: 7.75, up: 2.15, topple: 3.0 }` (~1.35x Sparta trooper throw distance: measured 5.60–5.88 m vs Sparta 4.24 m, well below flying side kick's 13.78–16.40 m), and follows the Sparta kill path (not flying-kick gore). Synced in co-op via `hitWire.ts` (`'kickSide'` appended to `SOURCES`) and `melee:fx` (`kind: 'kick'`).

All four air kicks share the one free lurch per airtime (`airKickUsed`); landing, a wall run, a wall kick, or any of them
connecting gives it back. The knee's strike direction is 0.3 along the kick and 1 straight up, so the damage model throws the man
up along it: `spartaKick` reads `KICK_THROW[source]` (away, up, topple per unit of weight) and gives the knee's chest impulse the
same tilt. A kill by either new kick is thrown whole too (`RagdollOptions.throw`, which gore gives to a fresh ragdoll and to a
body already on its muscles, where `velocity` did nothing: the first build's side-kick kill slid 3 m). Both throws may reach
14 m/s (`KICK_THROW_MAX`; `KnockdownOptions.maxThrow` / `RagdollOptions.maxThrow`) where every other throw stays at the blast
cap of 10. Sounds reuse `kick_swing` and `kick_hit`, with `stomp_impact` (side kick) or `hit_punch` (knee) under the hit.

First person (`src/weapons/viewmodels/legs.ts`, `sideKickPose`, `kneePose`): the side kick chambers the right knee high, then
drives the leg out from the lower right to the middle of the view with the toes turned left (blade of the foot first), the left
leg glimpsed tucked at the bottom left. The knee swings the right thigh up from below so the knee rises into the lower middle of
the view, the shin folded back under it; the leg is placed by its thigh and shin directions, not by the foot.

Co-op: as the dive kick. A guest's hit goes out as a claim with its source (class `other`, as `diveKick`); the host's hit goes
to every screen with source and full 3D direction (`hitWire.ts`), so each copy runs the same throw, the knock-up included. Kicks
are not drawn on another player's body (nothing in `watch.ts` or `remote.ts` shows any kick), so neither new move is either.
The new sources are listed with the kicks in `damage.ts` (`KICK_SOURCES`), `net/world/credit.ts` (`PLAYER_MADE`),
`progression/hardware.ts` (`MELEE_SRC`, the Hydraulic Arm) and `enemies/outpost/chatter/kit.ts` (`KICK_SOURCES`). Tests:
`src/weapons/melee/kick.test.ts`, "Air kick variations". Probe: `tools/scripts/air-kicks.mjs` (`AIRKICK=side|knee|dive`,
`AIRKICK_MEASURE=1` for numbers).

## Wall kick, leg sweep and slide tackle (2026-12-05)

The picker (`Kick.start()`) now checks walls first: on a wall run, a climb or a cling, F is the **Wall Kick**; then the stomp;
then sliding is the **Slide Tackle**; airborne as above; grounded **crouched + A/D** is the **Leg Sweep**, then the roundhouse,
back kick and Sparta kick as before. The mantle is left alone (the gun is away and the body is going over a ledge).

**Wall Kick** (`wallKickL` / `wallKickR`, source `wallKick`), one behaviour for every wall state. It replaces the old wall-run
kick, which steered along the look and mostly kicked the wall. It homes onto the nearest live enemy within 8 m standing at least
0.4 m out from the wall's plane (`findWallTarget`: never one behind the wall, in sight, nearer and toward the look first), at
20 m/s with a ballistic lift, and the strike follows the kick's own way (`aimDir`), not the view; nothing behind the wall's plane
is struck and the kick never strikes the wall itself. With nobody in reach it is a movement tool: off the wall at 13 m/s along
(out of the wall x 0.7 + the look along the wall x 0.75, the part into the wall taken off) and 6.8 m/s up. When the way is more
than 1 rad off the look (always off a climb or cling, where you face the wall) the view turns to it over the wall jump's
0.22 s turn. Refreshes the air kick; on a hit, bounces 6.8 up and 4.5 back. 65 damage, force 265, kick scale 1.35, throw
`KICK_THROW.wallKick` (8.2 away, 2.6 up: a standing trooper goes 8.7 m on open floor). Live from 0.05 to 0.38 s of 0.46 s, long
enough to arrive from the edge of reach. Player hooks: `wallOut(out)` (the wall's normal for a run, climb or cling) and
`kickOffWall(velocity, face?)` (leaves the wall as any launch does, so that wall is spent until landing; sets the velocity;
turns the view) in `src/player/Player.ts`, optional on the `Player` contract. Mid-climb the hands are on the wall
(`Weapons.occupy`), so `Weapons.update` lets F through to the kick while `player.state === 'climb'`, and `occupy(0)` (the climb
letting go as the kick starts) no longer cancels a running kick.

**Leg Sweep** (`legSweepL` / `legSweepR`, source `legSweep`, was the slide's `slideKick`): crouched, not sliding, A or D. A low
spinning sweep toward the strafe side: shifts you 2.2 m/s that way, strikes the shins (`shinL`, `thighL`) of anything within
2.7 m not straight behind (dot -0.35), legs thrown sideways along the spin (0.85 sideways, 0.15 ahead) through
`DamageModel.legSweep`, which flips the body onto its back at your feet for the stomp, under a Riot shield too. 42 damage,
force 220, live 0.08 to 0.26 s of 0.42 s.

**Slide Tackle** (`slideTackle`, source `slideTackle`): sliding + F. One leg driven straight ahead along the slide; you stay in
the slide at your speed + 3.2 m/s (at least 12.5, at most 19 or what you had + 2). Strikes the thighs and hips (0.85 m up) of
what is ahead (dot 0.3, 2.9 m). On the first hit the slide keeps 0.55 of its speed so the body goes on ahead of you instead of
over you: thrown by `KICK_THROW.slideTackle` (9.4 away, 3.0 up, kick scale 1.25), about 9 m on the Test Range with the slide
3 to 5 m behind it. 50 damage, force 280, live 0.06 to 0.26 s of 0.36 s.

**Timing for the animation pass.** Superseded by the kick cues below: `timesOf(move)` in `melee/kickData.ts` gives every move's
`duration`, `chamberEnd`, `impactAt` and `liveEnd`. The legs for the wall kick, the sweep and the tackle are still part 2's
placeholders (now in `viewmodels/kicks/`), keyed to the move's hit and live end through `phaseU`.

Sources: `legSweep` and `slideTackle` replace `slideKick` in `damage.ts` (`KICK_SOURCES`, `KICK_SCALE`, `KICK_THROW`, the lift
table, the `legSweep` branch), `net/world/credit.ts`, `progression/hardware.ts` and `enemies/outpost/chatter/kit.ts`. Co-op as
the other kicks: the hit and its 3D direction go to every screen; no kick is drawn on another player's body. Probe:
`tools/scripts/wall-kicks.mjs` (`KICK=wallrun|climb|cling|sweep|tackle`, `KICK_MEASURE=1`).

## Trommel mods: Ammo backpack, Overdrive motor, Spiderweb sight (2026-12-04)

Three stackable mods for the Trommel (`buzzsaw`, key 8), each in its own slot so all three stack with each other and with `trommel12` (`src/core/gameplay.ts`, `src/weapons/data.ts`, `src/weapons/mods.ts`, `src/weapons/Weapons.ts`, `src/weapons/handling.ts`, `src/contracts/shop/data.ts`, `src/ui/screens/catalogue.ts`, `src/weapons/watch.ts`). `WEAPONS.buzzsaw.spread` (`0.012`) is untouched by all three.

| Mod | Id / Slot | What it does | Shop (Crucible / Endless Humans `lockWave`) |
|---|---|---|---|
| **Ammo backpack** | `trommelPack` / `mag` | Generalises `kilnTank` into `WeaponDef.packFed`: folds the 120-round magazine into one reserve pool (240 → 360 starting reserve, 360 → 480 max reserve), feeds straight to 0 with no reloading (`HudState.packFed`). Adds `carrySpeed: 0.92` (**8% slower movement** only while the Trommel is in hand, stacked on spin `0.8 × 0.92`, firing `0.5 × 0.92`, and ADS `0.45 × 0.92` caps in `Handling.cap` / `Weapons.applyHandling`). | 2,200 cr · wave 12 / wave 6 |
| **Overdrive motor** | `trommelMotor` / `motor` | Raises fire rate from **25 to 32 rounds/s** (`interval: 1 / 32 = 0.03125 s`) and cuts spin-up from **0.7 s to 0.45 s** via per-gun `WeaponDef.spin` (leaves global `TUNING.buzzsaw` untouched). Plays `minigun_spinup`, `minigun_spin_loop`, and `minigun_spindown` at `spin.pitch: 1.22` (on local and remote `Watcher` screens) with `spinupOffset(0.45, 0.7, 1.22)` (~0.183 s into the spin-up recording, `src/audio/minigun.ts`) so the spin-up finishes on beat while rounds keep their own `loopPitch`. | 1,800 cr · wave 11 / wave 6 |
| **Spiderweb sight** | `trommelSight` / `sight` | Gives the Trommel iron-sight ADS (`ads: { zoom: 0.3, time: 0.28 }`). Right click raises the anti-aircraft ring sight **and** spins the barrels (`wants = held || input.isDown('aim') || (!!s.def.ads && this.aimHeld)` in `Weapons.updateSpin`, working in both hold and toggle ADS). No ADS sway; Shift focus zoom (`src/weapons/adsZoom.ts`) unchanged. | 900 cr · wave 9 / wave 5 |

- **Tests & proofs:** `src/weapons/trommelMods.test.ts` (10 tests covering pack pool/no-reload/8% in-hand-only slowdown, 32 rps & 0.45 s spin-up + overdrive spin audio, spiderweb ADS hold/toggle/focus/spread, 4-mod stacking, shop `lockWave`, `MOD_ORDER`, `REMOTE_MODS`, viewmodel & studio parity) and `tools/scripts/coop-fx-matrix.mjs` (`trommel-motor`, `trommel-pack`).

## Trommel mods 2: gear ratio, tracer belt, twin, oversized holo (2026-12-31)

The owner's five. They stack with everything else on the gun; only the two sights exclude each other.

| Mod | id | What it does | Shop |
| --- | --- | --- | --- |
| **Improved gear ratio** | `trommelGear` | Rate x1.25 on whatever the motor gives (25 to 31.25; 40 with the Overdrive motor) and the cone x3, 0.012 to **0.036 rad** (`TROMMEL_GEAR`). The owner's order: the one mod that opens this gun's cone. The stock 0.012 stays. The hip brackets open to the real cone (`modCone`, `ui/hud/crosshair.ts`) | 1,600, wave 10 / 5 |
| **Tracer belt** | `trommelTracer` | Every fifth round is drawn as `trommelTracer` (`WeaponDef.tracerEvery`): a fat red streak at 220 m/s, an afterglow for 0.34 s and six embers where it lands. No number changes. It shows over a perk's tracer | 700, wave 8 / 4 |
| **Twin Trommel** | `trommelTwin` | A second gun geared to the first. Rate x2 after every other mod (50; 64 with the motor; **80** with both), magazine, reserve and cap x2 (240 / 480 / 720; 960 with the pack). Each round's recoil, kick, shake and FOV punch x0.6, so the whole is 1.2 times one gun's. The clusters fire in turn (`twinCluster`, barrel 0 and 1, sockets `muzzle1` and `muzzle31`), the second heard at 0.94 pitch | 5,500, wave 15 / 8 |
| **Oversized holo sight** | `trommelHolo` | Slot `sight`. Zoom 0.42 in 0.26 s; right click spins the barrels, as the spiderweb does. Window 80 x 58 mm | 1,100, wave 10 / 5 |
| **AP rounds** | `trommelAp` | Slot `ammo`, by every gun's AP rules (`AMMO.ap`): damage x0.8, 75% of it through a plate, the plate worn by the whole round, penetration +0.4 m. Worked out from the fitted row, so it stacks with the 12 mm (72 damage, 2.8 m). A 7.62 mm round still bursts on the first thing it strikes. AP's cold streak; the tracer belt's fifth stays red. No HP or +P for this gun | 1,400, wave 11 / 6 |

- Aimed with either sight the flash is drawn at 0.32 of its size (`aimFlash`), with no muzzle smoke, and the brass drops out and down: at full size both filled the picture.
- Co-op: the burning round goes on the fire event's `tc` (`PERK_TRACERS`, appended); the round's direction is already sent, so the wider cone needs nothing. `limitsOf` reads the 80 a second from the rows. `trommel_shot` has 12 voices and `RoundPacer` keeps 96 arrivals.
- A round that bursts on somebody throws no wall dust, chips or scorch (`fx.burst`'s `onBody`, from `Bursts.at`'s `struck`; owner, 2026-12-31): a flash 0.7 of the size and four sparks. At 80 a second the dust was a tan cloud that hid him and his blood. The world's is as it was. The door gun and the Raufoss rounds go by the same line.
- Filmed (`tools/scripts/trommel-crowd-film.mjs`: twin, both rate mods, one 3 s hip burst into 20 packed men, seven takes each, mean killed): plain rounds 15.4 of armoured men and 17.7 of bare ones, AP 18.0 of either, 12 mm 19.9 of armoured ones.
- Tests: `src/weapons/trommelMods2.test.ts`. Pictures: `tools/scripts/trommel-mods2-shots.mjs`; live rates and frames: `trommel-mods2-live.mjs`; co-op rows `trommel-gear` and `trommel-twin`.

## The Bellows: a shockwave and a draw (2026-12-02)

The microwave gun (the Autoclave) is gone: the owner's word was that it "sucks", and that key 7's second gun should be a physics
toy for playing with the ragdolls. The weapon id is still `autoclave` (saves, caches, the Commander and the wire know it by that);
its name is **BELLOWS**, a pressure instrument with no ammunition. `src/weapons/bellows.ts` (`Bellows`), numbers in `BELLOWS` in
`src/weapons/data.ts`, the row `WEAPONS.autoclave` (`bellows: true`, `mode: 'semi'`, `magSize: 0`). `src/weapons/microwave.ts`
and its test are deleted; the boiling, steam, swell and pop are gone with them.

| | What | Numbers |
|---|---|---|
| **Left click: the shockwave** | Everything in a cone ahead of the muzzle is thrown. A living body takes a blow (`melee`, source `autoclave`) through `enemies.applyDamage`; the damage model throws it as a real ragdoll (`DamageModel.punt`: `knockDown` then `gore.fling`) and it gets up when it has landed, or it dies and its corpse is thrown. A Riot's shield is knocked open as a heavy kick does. The dead, loose limbs, gibs, organs and debris in the cone are thrown by `GoreSystem.punt` and `PhysicsSystem.coneImpulse`; what its five lines meet in the world within 7 m (the aim and four at 60 % of the cone) takes 70 damage as a round's hit would give it, each thing once: furniture and glass break, a barrel goes off | 110 damage at the muzzle falling to 45 % at 12 m; 1,500 N·s falling to half (about 18 m/s on a Trooper at the muzzle); cone 26° either side, 12 m deep, plus anything within 2.4 m; one every 0.55 s; no ammunition |
| **Right click held: the draw** | The body under the crosshair is taken and carried on it. A corpse or loose limb is taken by the bone that was aimed at (a foot, a wrist); a living body by its chest, once the draw's own hit (`shock`, 1 damage, source `autoclave`) has taken it off its feet: limp, alive, a living ragdoll (`DamageModel.seize`, `gore.knockdown` with a 30 s lie). It gets up 0.9 s after it is let go and has landed. A near miss still takes a corpse (eight more lines within 4° of the aim) or the nearest living body within 4.5° | Reach 16 m. Carried at 4.2 m (a fresh take is reeled there at 7 m/s), 2.3 to 11 m on the wheel, 0.7 m a notch. Spring 95 /s², damping 11 /s, top speed 26 m/s; the rest of the body takes 60 % of the spring's pull and 70 % of gravity is taken off it (`GoreSystem.carry`). Let go if it is 6 m from the hold point for 0.6 s, and never held through a wall |
| **Left click while carrying: the throw** | The body leaves along the aim. A living one takes it as a blow (60 damage, 2,200 N·s) so the host decides it in co-op; a dead one is `gore.fling`. For 1.6 s it is a projectile: a living enemy within 1.15 m of it is hit once for 55 and knocked off its feet | About 26 m/s on a Trooper; the throw's top speed is `GoreTuning.flingMax`, 30 m/s |
| **What it cannot lift** | A boss, a machine, and anything with `mass` over 0.5 in `enemies/data.ts` (Brute, Hook Butcher, Vat Bloater, Juggernaut, Titan): `bellowsLifts`. The HUD line on the gun's name says `TOO HEAVY TO LIFT`, with the error blip; a body its hit could not take off its feet (frozen, mid-entrance, no room for another ragdoll, a shield in the way) says `NO GRIP`. Vehicles are not bodies and are not looked at. The shockwave still shoves and staggers what it cannot throw | |

- **The wheel** is the carried body's distance while something is carried, and the next gun otherwise (`Weapons.readSwitch` skips the
  cycle while `bellows.holding`). Nothing else read `input.consumeWheel()`; the Bellows does, every frame it is in hand.
- **The HUD line** (`WeaponSystem.ammoMode`): `LMB BLAST · HOLD RMB LIFT`, `HOLDING 4.2M · LMB THROW · WHEEL REACH`, or the two refusals.
- **What is seen:** a pulse is four rings of warm light leaving the muzzle 40 ms apart, each running down the aim and opening as
  it goes (own additive meshes, pooled, 12), with heat shimmer and floor dust under them and one flash of light. The carry is a
  camera-facing ribbon on a curve from the muzzle to the held bone (it leaves along the bore and bends to where the body really
  is, so a body that lags pulls it into an arc), a glow at the grab point, `fx.inhale` slivers and a small light there.
- **What is heard,** all from the catalogue, no new files: the shockwave is `slam_impact` + `launcher_thump` + `jump_pad` layered;
  the throw `slam_impact` + `launcher_thump` + `lance_thunder`; the take `magnet_pull`; the hum `railgun_charge_loop` at low pitch,
  rising as the body is pulled about; letting go `railgun_fizzle`; a refusal `ui_error`. The bodies' own landing sounds
  (`ragdoll_slam_heavy`, `ragdoll_armor_thud`, `limb_thud`, `body_fall_concrete` and the rest) are gore's, and fire for every
  body it throws.
- **Shop:** 3,400 credits, wave 14 (wave 7 in Endless Humans by `lockWave`). The cheat panel lists it with every weapon in play
  (`WEAPON_ORDER`). Outpost Defense's price row is unchanged.
- **Co-op:** `docs/notes/coop.md`, "Weapons on other screens": a friend's Bellows is a `Bellows` of their own on this screen.
- **Tests:** `src/weapons/bellows.test.ts` (31): the row, the cone, the take/carry/drop/throw state machine, the weight limit, a
  friend's copy, and gore's `fling`, `punt` and `carry` on real Rapier ragdolls. `tools/scripts/bellows-live.mjs` is the browser
  proof and the contact sheets' scenes.

## SHEAR Hyperburst Rifle & Bodkin OICW 20mm Smart Airburst Launcher

- **SHEAR (`shear`, key 1, `base: 'smg'`, `mode: 'auto'`):** AN-94-inspired delayed-blowback hyperburst assault rifle (44 damage, 30-round mag, 150 reserve / 300 max, 0.25 m penetration, zero bullet spread, falloff 55–120 m down to 0.72). Every trigger pull opens with a 2-round **1,800 RPM** (`0.0333 s`) zero-climb hyperburst (`hyperBurst`, `noClimb = true` on `shootGun`) that seamlessly transitions into **600 RPM** (`0.10 s`) full-auto with muzzle climb; releasing the trigger for `0.06 s` re-arms the hyperburst. Hold `R` cycles `HYPER AUTO → 2-RD BURST → SEMI`. Unlocked in its own cache (`CACHE_ORDER`), Procurement (`1,150 cr`, wave 5), and Outpost Defense (`1,150 cr`).
  - **15 shop mods:** `shearDot` (red dot), `shearAcog` (4× ACOG), `shearBurst3` (3-round 2,100 RPM hyperburst pulley conversion), `shearFast` (750 RPM sustained auto sear), `shearMag` (60-round casket mag, +20% reload), `shearLong` (match barrel: +0.2 m pen, +35% falloff, slower ADS), `shearShort` (CQB barrel: -25% ADS, -25% draw, -20% falloff), `shearCan` (suppressor), `shearBrake` (4-port brake: -45% sustained climb), `shearAp`, `shearHp`, `shearPlusP` (shared `AMMO_GUNS` suite), `shearMagwell` (`MAGWELL_GUNS`), `shearLight` (`LIGHT_GUNS`), `shearLam` (`LAM_GUNS`).
- **Bodkin OICW 20mm Smart Airburst Launcher (`bodkinOicw`, `1,500 cr`, wave 10):** Over-barrel 5-round semi-auto 20mm smart grenade launcher (`OICW_LAUNCHER`, 15 reserve, 20 max) mounted onto the Bodkin bullpup. Hold `R` toggles between the Flechette Rifle (preserving its 3-round burst or `bodkinAuto` mode) and the 20mm Launcher.
  - **Fast flat-arc impact by default:** `75 m/s` muzzle velocity, `12 m/s²` gravity, 78 blast / 5.5 m radius (`TUNING.oicw`).
  - **TA/FCS ADS laser rangefinder & Shift-to-lase airburst:** Aiming down sights (`bodkinAcog` magnification carries over) projects a live laser rangefinder (`WeaponSystem.oicw`, rendered in `src/ui/hud/crosshair.ts`). Tapping `Shift` (`dash`) while ADS lases the surface under the crosshair without dashing or triggering breath-zoom, locking a programmed airburst distance at `surface + 1.5 m` (5–160 m); re-lasing the same spot (within `±2.0 m`) or open sky clears back to `20MM IMPACT`.
  - **Mid-air detonation (`Projectiles.ts`):** Programmed shells track distance traveled (`airburstDist`) and detonate overhead in mid-air with radial/downward shrapnel rays (`Combat.fireRay`) that hit enemies behind cover, while retaining an early-impact failsafe if a closer obstacle is struck first. Synced in co-op via `ProjEvent.ab` (`src/net/world/remoteFire.ts`, `src/weapons/watch.ts`).

## Weapons Wishlist Update (2026-11-22)

Four new weapons, 43 shop mods, two pistol remodels, player-facing renames, and core weapon-mechanic additions following `docs/proposals/weapons-wishlist.md` (with all 10 owner decisions recorded in Section 5):

- **New weapons:**
  - **Bodkin** (`bodkin`, key 1, `base: 'smg'`, `mode: 'burst'`): bullpup high-velocity flechette rifle inspired by the Steyr ACR — 3-round burst, 27 damage/round, 0.35 m penetration, low recoil, 24-round mag; mods: `bodkinAcog`, `bodkinDot`, `bodkinLong`, `bodkinCan`, `bodkinMag`, `bodkinAuto` (full-auto conversion), `bodkinOicw` (over-barrel 20mm smart airburst launcher).
  - **Billhook** (`billhook`, key 2, `base: 'shotgun'`, `mode: 'semi'`): SPAS-12-inspired semi-auto combat shotgun — 8 shells, 6 pellets × 28, rapid semi-auto with tube reload; mods: `billhookChoke`, `billhookLong`, `billhookExt`, `billhookDot`, `billhookDragon` (Dragon's Breath incendiary), `billhookFlechette`, `billhookSlug`.
  - **Autoclave** (`autoclave`, key 7, `base: 'lance'`): the directed microwave emitter. **Replaced on 2026-12-02 by the Bellows**, under the same id: see "The Bellows" above.
  - **Gaff** (`gaff`, key 0, `base: 'stakegun'`): the spear skewers up to six enemies and pins them to a wall; hold R for the grapple hook. See "The Gaff's grapple hook" below.
- **Shop & UI renames:** `"MILKOR MGL"` → **`RGL`** and `"METAL STORM"` → **`IRON STORM`** across all player-facing UI, shop, HUD, and loadout copy; internal ids (`mgl`, `metalstorm`) remain unchanged.
- **Autoraffica smart-gun rework (`src/weapons/smartaim.ts`):** Hold `R` toggles between 3-round burst and smart fire. In smart mode, holding LMB paints up to 6 enemy heads inside the smart cone with a short per-head charge-up and an on-head radial loading indicator (`src/ui/hud/locks.ts`). Releasing LMB at **any** point (while painting or while firing) cancels the sequence immediately; keeping LMB held automatically snaps through every locked head. Akimbo pistols hide the static twin crosshair at rest and only reveal it when firing or moving.
- **Riot shield (`src/weapons/shield.ts`):** Available on all 4 pistols (`rivetShield`, `ultramagShield`, `judgeShield`, `autorafficaShield`, mutually exclusive with akimbo). Held down at rest and raised with right-click (hold RMB) behind a narrow armoured viewing slit; blocks frontal standard bullets, filling an arm-fatigue meter until full fatigue forces the shield down on cooldown. AP rounds, rockets/blasts, and flanking shots bypass it. Teammates' raised shields also intercept enemy shots in co-op.
- **Launcher & incendiary additions:**
  - **Dragon's Breath** (`thresherDragon`, `billhookDragon`, `src/fx/recipes/dragon.ts`): incandescent magnesium-fire tongues, hot embers, scorch decals, and enemy ignition synced in co-op.
  - **White Phosphorus** (`rocketWp`, `src/weapons/wp.ts`): spawns billowing, lingering toxic/incendiary WP smoke clouds (`WpCloud`) that obscure sightlines and burn enemies inside. It is in the Rocket's `ammo` slot now, with thermobaric: fitting one takes the other off.
  - **Thermobaric rockets** (`rocketThermo`, 1,400 credits, wave 8 in the Crucible, wave 4 in Endless Humans): see "The thermobaric rocket and the blast wave that travels" below.
  - **Howitzer blast & cluster shell** (`howitzerCluster`, `src/weapons/cluster.ts`): dedicated `'howitzer'` `ExplosionKind`, drawn as an artillery shell landing since 2026-12-02 (`docs/notes/fx.md`, "Blast waves and the 105"); cluster shell is an alternate ammo type toggled with Hold `R` that airbursts at standoff distance into a carpet of bomblets.
  - **Rocket LAM** (`rocketTube`, `src/weapons/laser.ts`): 400 m laser designator pod and extended launch tube.
  - **Autocannon long barrel** (`autocannonBarrel`): faster muzzle velocity and extra direct-hit damage against vehicles and bosses.
  - **Awl crosshair (`src/ui/hud/overlays.ts`):** Black CS-style fine duplex scope reticle.
- **Missions beaten twice (`src/contracts/starter.ts`, `src/campaign/starter.ts`):** Wins are tracked per mission; once a mission has 2 wins, its starter weapon loadout screen keeps the primary choice (SMG, Gimlet, or Harrow) and unlocks every mod for the chosen starter gun for free with no point cap.

## The Gaff's grapple hook

Reworked 2026-12-31 (owner). **Hold R (0.3 s) switches spear and hook** (the row's `altAmmo`, `Weapons.gaffHook`); **right click aims** (irons at zoom 0.3; the mod `gaffScope`, 700 credits, wave 13, Endless Humans wave 7, is the 4x ACOG). A mission that issues the Gaff starts it on the hook (`campaign/host.ts`, `setGaffHook`).

- **Hook controls:** fire throws it on its cable; **holding fire reels**, letting go swings, **R cuts** (a cut that is held on does not also switch). `src/weapons/harpoon.ts` flies it and draws the cable, `src/player/grapple.ts` constrains the player before the capsule sweep, `src/weapons/hookModel.ts` is its shape.
- **A body** is `src/enemies/hook.ts`'s to judge (`EnemySystem.hooks`, numbers in `HOOK`):
  - *Ordinary man:* out of the fight, unhurt, held on the line. Reeled in at 27 m/s off his feet, sliding round walls and lifted over ledges (`moveToPose`); 2.3 m out an execution takes him (`Executions.beginHaul`, `docs/notes/executions.md`, "The Gaff's four"). Not reeled for 5 s, he works loose. Player in the air: he is held 1.35 m off for up to 1.6 s until they land. Men in his way go down (`BOWLED OVER`, 50 points).
  - *Riot shield toward the hook:* the reel pulls it out of his hand; 1.25 s off balance, no damage.
  - *Armoured* (`armoured()`: a boss, a Brute, an Elite, 400 health, or 3 plates on): the reel tears off the plate the hook bit, else the nearest one left. One plate a throw, 0.75 s off balance, no damage. Bare and over 40 % health he takes 170 and the old two-way tug (`tow`); bare and under it he is hauled.
  - *Machines, bosses with no plates, mission people, a man already down, and anyone in co-op or PvP:* `bite` answers null and the hook lands as the harpoon always did (550, skewer, tug).
- **The hook comes home** on its cable after a man, a plate, a shield or a miss, and the round is given back (`Harpoon.recovered`). Cut on a wall or a man, it is spent.
- Pulled plates and shields fly to the player's feet whole and land (`PlateDebris.pull`, `pullShield`, `land`).
- Proofs: `src/enemies/hook.test.ts`; `/?sandbox=executions&exec=gaffRipcord&dist=9[&type=][&bare=1][&behind=1]` throws the real hook; `tools/scripts/gaff-live.mjs` is a bot in a real fight; `tools/scripts/gaff-gun.mjs` the gun's stills.

## The Flail light machine gun

`flail`, last on key 1 (SMG, Gimlet, Harrow, Flail; `base: 'smg'`, its own unlock): an M249-style belt-fed LMG. 36 damage at
800 a minute (0.075 s), between the SMG's 25 and the Harrow's 60; a box of 100 (300 reserve, 600 most), 0.2 m penetration (a
sheet of cover), falloff 50 to 120 m down to 0.7, a light climb (0.0018 pitch, 0.0014 yaw a round), no spread. Heavy to handle:
0.34 s draw, 0.3 s ADS at zoom 0.3, and a 2.8 s reload: cover up, box off, new box on, belt laid on the tray, cover down, the
charging handle (its `reloadFoley` times the viewmodel's clip). Its own cache at the end of `CACHE_ORDER`'s first list;
Procurement sells it for 1,600 after wave 7 (Endless Humans: wave 4), Outpost Defense for 1,500 as a primary, 150 a box.

The sight slot takes `flailDot` (red dot, 400), `flailHolo` or `flailAcog` (ACOG, 700). The other visual swaps include
`flailHeavy`, `flailBolt`, `flailStock` and `flailLam`. The remaining choices include
`flailBox`, the large box (1,200, wave 9; Endless Humans wave 5), 200 rounds and a 3.1 s reload, in the mag slot; AP, HP and
+P rounds as every `AMMO_GUNS` gun (600, 600, 550), and API (`API_GUNS`, 800, wave 7): its AP round traced red,
igniting about one man in eight (AMMO.api). Tests: `src/weapons/flail.test.ts`, `viewmodels/models/flail.test.ts`.

**Feel (owner, 2026-12-03: "a bullet emitter with no recoil", worst with the Lightened bolt).** Each round now hits about as
hard as a Harrow round: viewmodel `recoil` 1.15 (was 0.85), camera `kick` 0.0055 rad (was 0.003), `shake` 0.012 (was 0.008),
`fovPunch` 0.6° (was 0.3°). The visual spring in `viewmodels/models/flail.ts` moves straight back and up with back 0.052,
lift 0.004, pitch 0.022, zero yaw and roll, omega 39 and zeta 0.58. A held trigger builds a **rumble** (`rumble` on the row, `src/weapons/rumble.ts`): a level that
each round raises by 0.0625 and that loses 1.25 of itself a second, and that scales each round's shake by 1 + 1.5 × level, its
kick by 1 + 0.3 × level and its FOV punch by 1 + 0.5 × level. It is needed because the camera keeps the largest shake, not the
sum (`CameraRig.addTrauma`), so before it a held gun shook as hard on round 100 as on round 1. The level settles where rounds
in balance time out, so a faster gun settles higher: 0.70 at 800 a minute (shake about 2× the row's), 1.0 with the Lightened
bolt at 1200 (2.5×, the Trommel's 0.03 a round), 0.77 with the Heavy barrel (880). Three seconds off the trigger and the next
round is a first round again. Aimed, all of it is cut by `TUNING.ads.recoil` as every gun's is. None of it moves the aim:
the kick springs back, the climb is the row's own (unchanged), and there is no spread. Measured on the Test Range
(`tools/scripts/flail-feel-probe.mjs`, 1.5 s held, frozen clock): mean camera pitch off the aim over the last half second
0.08° before, 0.18° after; with the bolt 0.13° before, 0.36° after (peak 0.32° → 0.86°). There is no screen-shake setting in
the game to scale it by. Motion sheets: `tools/scripts/flail-feel.mjs`.

## The Awl scout

Key 4's family order is Sabot, Awl, Furrow, Autocannon (the Furrow since 2026-12-04, below). The scout is independently earned, not bundled with the Sabot.

`awl`, key 4 immediately after the Sabot: a separately unlocked bolt-action scout, not an anti-materiel rifle. Five rounds,
50 reserve (100 maximum), 180 damage, triple headshot damage (540), 0.8 m penetration, medium-class against plates rather
than armour bypass, no falloff, 0.65 s minimum between shots (0.95 until 2026-11-16), 1.65 s magazine reload. The Sabot remains 600/1,200 damage,
5 m penetration and armour bypass; the Harrow is 50/100, 0.5 m and automatic. Its own cache is appended to `CACHE_ORDER`
(eleventh cache); Procurement sells it for 950 after wave 2, Outpost Defense for 950 as a primary with basic ammo (110 a box).

The bolt follows `cycleFoley`, sped from 0.95 s to 0.65 s on 2026-11-16 with every cue scaled by the same 0.684: lift
0.068–0.164 s; pull 0.164–0.274 s, eject at 0.205; forward 0.383–0.506; lock 0.534–0.616; the hand is back on the grip at
0.65, which is the refire (`interval` and `cycleTime` both 0.65). `boltPose` in `models/awl.ts` runs on the same clock.
`cycleEject` selects the pull-back cue rather than the lift cue; unset keeps the pump's first-cue eject. `cycleTime` is a
floor under fire-rate bonuses, and blocks magazine reload until the bolt closes. The last case cycles before auto-reload.
The full-screen scope drops out after the shot, so the hand operation can be seen, and comes back on its own as the bolt
locks (`Weapons.rescope`): no click needed. Pressing aim during the cycle (the scope is a toggle) keeps it out; with
hold-to-aim on, so does letting go of the button. A weapon switch, a reload or anything else that clears the scope cancels it.

Its own circular scope and fine duplex reticle use 14.2500327-degree FOV (8x at a 90-degree hip FOV), versus the Sabot's unchanged 20.
Magnification is `tan(hip FOV / 2) / tan(scope FOV / 2)`, the HUD's convention; mouse look scales by its inverse
(0.125 at 8x). The scope was 32 degrees (about 3.5x) before the owner increased it on 2026-11-16.
`awlAcog` swaps the scope for the reusable four-power ACOG and ordinary ADS, and removing it restores the scout scope.
`awlCan` fits a suppressor, swaps the flash/report and leaves the ballistics alone. `awlAp` and `awlHp` use section 12's
shared `rounds` API: AP 144 damage and 1.2 m penetration; HP 270 and no penetration; only one ammo mod at a time. All four
are in Procurement and the cheat panel. AP/HP use their shared coloured tracers; ball and suppressed ball use `scout`.

`awlBarrel` (950, wave 6; Endless Humans 3), the extended barrel, slot `barrel`: 12 cm more barrel and a two-port brake in place
of the crown cap. +0.4 m penetration (0.8 to 1.2 ball, 1.6 AP; HP stays 0); plates met as a `heavy` round, so half of a ball
round gets past instead of none (the class rides on the shot, `DamageInfo.armour`, since `classOf` only knows the unmodded row);
with AP it is `armorPiercing`, the Sabot dart's rule: the plate it hits is torn off and the round lands in full, never blocked,
so it goes through four men in line, armoured or not. Its tracer is `scoutLong`, the long barrels' fast round
(`fx/recipes/supersonic.ts`: a 1200 m/s bolt and a torn wake hanging 0.55 s; docs/notes/fx.md, "Fast rounds and bullet impacts"),
shown over AP's streak. It stacks with the
can, which goes forward over the brake (`moves`), and with the ACOG. `awlBolt` (700, wave 4; Endless Humans 2), the greased bolt:
`cycleTime`, `interval` and every `cycleFoley` cue times `GREASE` 0.75 (0.65 to 0.49 s, 92 to 123 a minute); the bolt's pose runs
on the same clock, the scope comes back as it locks, and an amber film shows in the flutes. The cycle cues are read from the
fitted row (Weapons.updateCycle), not WEAPONS.

`awl50`, the .50 Cal conversion (no slot; stacks with the barrel, can, bolt, optics and rounds): damage x1.75 (315 ball),
penetration +0.8, a `heavy` round and armour-piercing except HP, 4-round magazine, refire x1.15, `severMult` 3.5, `gib` 0.05,
`killStop` 0.05. Since 2026-12-03 (owner) it throws a kill like the Hyper Mag Rebarrel and a touch more: `force` 620 (was 85;
Hyper Mag 560) and `ragdollTorque` 2.6 (Hyper Mag 2.4). The spin twists the body and lifts its top throw speed from 5 m/s to
10.5 (`throwShare` in `gore/rag.ts`; Hyper Mag 10), and a spun round never lets a man die slowly on his feet
(`diesOnFeet`). `killStop` is only the hit-stop freeze on a kill (`Combat`, `feel.stop`) and does nothing to the body; severs
and gibs keep their own odds (the force only flings a gib's pieces harder). In the range a chest kill on a trooper now ends
0.7–1.0 m back (Hyper Mag 0.7–0.8; old row: a crumple 0.35 m toward the shooter), because a body killed standing goes through
the muscle carry (`MuscleTuning.carryShare`); in free fall (`gore/forces.test.ts`) both throw 4–5 m and twist about 3 rad.

The ball round is `scout` (`fx/recipes/supersonic.ts`, since 2026-12-02): a 950 m/s bolt and a thinner wake that hangs 0.38 s,
no refraction. It used to be the Sabot's wake made thinner (three ruled lines muzzle to impact); the Sabot and enemy Sniper keep
that one (`fx/recipes/sabot.ts`).

## Quiver helix salvo

Right click still fires every loaded tube at once, with no target lock. The four start at the 0.6 m square's corners and
corkscrew around the eye's flight line: 0.7 m maximum radius, one turn per 15 m, easing from the tube radius over the first
4 m. Their radii close smoothly over the final 12 m to the same launch-time wall/body aim point (150 m if unobstructed).
It is dumb-fire: moving the crosshair after launch does not steer it. Two loaded tubes keep their own phases.

`helix.ts` computes distance-based offsets. `Projectiles.step` sweeps the resulting displacement through the same world/body
collision, fuse, direct-hit and blast code as before; acceleration, damage, blast radius, ammo and reload are unchanged.
Pool spawn and the shared projectile-spec reset clear helix state. Tests cover phase, pitch, convergence, four swept wall
hits at 20 fps, damage numbers and reuse. Smoke follows the actual curved positions, so its trails braid with the bodies.

| File | What it is |
|---|---|
| `data.ts` | Every number. `WEAPONS`, `TUNING`, `SWORD`, `EXPLOSIONS`, `HIT_STOP`. Tune here; the code reads this and nothing else |
| `Weapons.ts` | Input to shots: fire modes, reload, scope, grenades, ammo fallbacks. All on `time.playerDt` |
| `melee/` | Key 5 covers fists, the katana, the Claymore and four optional weapons. `Melee.ts` swings all of them (chain, step, the katana's dashes, its stab, its combo moves and flying slash, guard, slices); `sweep.ts` is what a swing touches, pure geometry; `combo.ts` reads the katana's combo inputs; `data.ts` is `MELEE` and `KATANA`, every swing and reach |
| `Combat.ts` | Hit resolution: rays, `strike` (the one door to `enemies.applyDamage`), blasts, the blast queue |
| `Projectiles.ts`, `ProjectileVisuals.ts` | Swept projectiles, 256 pool, oldest out. One InstancedMesh per shape |
| `Flames.ts` | The Burner's fire (invisible bodies in fx.flame, 160 pool) and the Kiln's napalm: globs on a 72 ring, the hose chain, burning patches (24 pool) |
| `Feel.ts` | Shake units and hit-stop pacing |
| `families.ts` | Which weapons share a number key, and what the key, the wheel and a base weapon's unlock do about it. No state |
| `swarm.ts` | The Quiver's mind: painting marks, filling a salvo, a missile's turn, weave and retarget. Pure functions and the `Painter`; no world |
| `lance.ts` | The Lance: the rules of its charge, the pool its plasma bursts wait in (`PlasmaChain`), and its trigger, beam and sweep (`Lance`). `Weapons` holds one and hands it a few closures (`LanceHost`) |
| `penetration.ts` | The budget a round spends on walls and bodies, and the probe that measures a wall. Hitscan and projectiles both ask here |
| `burst.ts` | A small cannon round going off where it lands: the look, the crack and the fragments. Never a blast. The Trommel's rounds and the door gun's |
| `smartaim.ts` | The Autoraffica's smart aim: which head holds the lock, for how long, and when it moves on. Pure rules; `Weapons` answers what is in the circle and in sight |
| `handling.ts` | A gun too heavy to run with: the cap a row's `slow` puts on the player's speed, how it eases, and the moves it leaves alone |
| `testkit.ts` | A firing range for Vitest: the real `Weapons` and `Combat` on real Rapier, stand-in enemies, a stepped clock |

## The Satchel Charge

Key 3 (`satchel`, `src/weapons/data.ts`, `TUNING.satchel`): a canvas demolition pack lobbed in a heavy arc (19 m/s, 3.5 m/s of
lift, gravity 22). It always sticks, and right click squeezes the clacker: every planted charge goes off, 420 damage in 10.5 m
with the structural blast (`source: 'satchel'`), **all in the same frame** (owner, 2026-12-27; it was one every second frame). Flash,
sound, damage and throw are of that frame; what the second and later charges break of the map follows one a frame (`Combat.salvo`), because
cutting up doors, walls and furniture for sixteen at once froze the Office for a third of a second. The MGL's sticky grenades still go one every
second frame (`Projectile.goesIn`). Measure: `tools/scripts/satchel-salvo.mjs`. Planted charges stay armed through a weapon switch; they go off when the player
dies or parts with the gun, and are cleared silently on a reset.

**It is counted** (owner, 2026-12-31: "it's annoying how it has infinite ammo"; it was bottomless from 2026-12-02): four in the pack,
8 spare, 16 at most, with a reload. At most **16 charges are out at once** (`TUNING.satchel.maxOut`, flying or planted:
`Projectiles.chargesOut`). With the last one thrown the clacker stays in hand until what is planted has gone off.

**To a wall it is a light charge** (owner, 2026-12-31). People take the same 420 in 10.5 m; walls are told `satchel_light`
(`ExplosionSpec.wreck`, `TUNING.satchel.wreck`), a quarter of what they were told before. On the Office one plain satchel takes 0.1 % and
seven on the car park's columns take nothing down, where seven demolition charges take half of it. Everyone else's charges (sappers,
missions) still say `satchel`. **The missions that hand out satchels hand them out with the demolition charge fitted**, since their levels
were built on it: Bank Run, Desert Raid, Crossfire, Deprecation, Foreclosure, Quiet Title.

### The satchel's charges

Six mods, one `ammo` slot (the shop calls it Charge), `WeaponDef.charge`. Numbers: `CHARGES` in `src/weapons/chargeData.ts`. What sets each off and
what comes out: `src/weapons/charges.ts`. The kill's source is `satchel_<kind>`.

| Mod | Price, wave (Endless Humans) | What it is |
|---|---|---|
| `satchelDemo` Demolition charge | 1,000, 6 (3) | The satchel as it was to buildings: it breaks what it is stuck to outright |
| `satchelMine` Anti-personnel mine | 800, 4 (2) | Falls to the floor off a wall or a man, arms in 0.75 s, goes off under the first man within 0.85 m. 170 to each leg first, then 260 in 4.5 m |
| `satchelClaymore` Claymore mine | 1,000, 5 (3) | Stands on its legs facing the way it was thrown, or out of a wall. 110 steel balls in a fan 60 degrees across and 16 high to 48 m, 46 each, and more at each man in it the nearer he is. Goes off by itself on a man within 5.5 m in front, never through a wall. Thrown over 6 frames |
| `satchelShaped` Shaped charge | 1,300, 7 (4) | Sticks anywhere, trip beam to 16 m. A copper jet 45 m long: 900 to everyone on it (1,100 a boss), through one thin wall. On a man or a hull it fires inward: 1,100 past the armour caps, a tank in one |
| `satchelTankMine` Anti-tank mine | 1,100, 7 (4) | Men walk over it. Goes off under a hull (looked for beside it and 0.6 m over it), a Juggernaut or a Titan: 1,300, or 1,500 to the machine. Thrown at a hull it clamps on and goes off half a second later |
| `satchelIed` IED | 1,600, 9 (5) | Below |

Right click sets off any of them by hand. Prisoners, the story's people and the player's own side never do. None but the demolition charge
and the IED hurts a building (`SATCHELS` in `world/framedBuilding.ts`, `destructionMaterials.ts`).

**The IED** (`Weapons.updateIed`, `updatePhone`). It cannot be thrown: hold fire 1.5 s on the floor or a wall within 2.7 m (looking at the sky, it goes at
the feet), and letting go early keeps it in the hand. Two at most lie about, and one is counted as four satchels (`ammoUnit`): 2 and 1 spare, 4 at most. Once one is
down the flip phone opens in the left hand; right click pulls its antenna out with the right, right click again dials, the thing rings on the
ground (`phone_ring`, on every screen: the `ring` word, `net/world/remoteFire.ts`) and both go at 1.75 s. The blast is the Distraint Frame's Guided Heavy
Missile at full size (`megaBlast` with `heavy`; owner, 2026-12-31: "a way bigger explosion than that"; it was a siege rocket's before): death to 26 m
unless something solid stands between (a boss takes what `bossHit` allows), a wall of air that throws and hurts men to 70 m, a fireball 27 m in radius and some 60 m high.
The man who rang it takes up to 80 inside those 26 m. Walls are broken inside 26 m only; past that the wind takes glass and props (`MegaBlastOptions.wave`). 6.4 % of the Office,
where it counts as an 18 m bomb like the missile. Watch it from 50 m or more: nearer, the fire fills the screen for some seconds. `iedPhone` is 0 shut, 1 open, 2 antenna out, 3 rung, and the clip
in `models/satchel.ts` (`ied`) is a function of it.

**One model, twice.** `viewmodels/models/charges.ts` builds each charge once: for the hand and the shop, and as one mesh with its colours on its vertices for
the thing lying in the world (`chargeGeometry`, drawn about twice life size as the satchel always was). The plain satchel is there too.

Tests: `src/weapons/charges.test.ts`. Pictures: `tools/scripts/satchel-shots.mjs` (hand, phone, studio), `satchel-ground.mjs` (all of them on the floor).
Clips with sound, and the numbers: `satchel-charges.mjs` (the IED from 70 m: `SATCHEL_AT=0,0 SATCHEL_FAR=70` on `/?map=badlands&dev=1`). Co-op: the `satchel-*` rows of `coop-fx-matrix.mjs` (`coop-all.mjs --only fx-satchel`).

**A planted charge goes with what it is on** (`src/weapons/hold.ts`, used by `Projectiles.stickCharge`; the MGL's sticky bombs
get the same). Each charge has a `Hold`:

| It landed on | It holds | How it follows |
|---|---|---|
| An enemy | The bone it struck | The bone's world matrix: with the man as he moves, on his ragdoll when he dies (the same bones) |
| A bone that is then cut off | The same bone of the cut limb | Gore says a limb came off (`gore:limb`, `gore/index.ts addLimb`, with which bones went) and the hold moves to the limb |
| An enemy vehicle, a wreck, anything whose hit box is moved by hand | The hit box | The box's own position and turn, read from Rapier. A box that has not moved for 30 looks is read one look in 6 |
| A player's vehicle (`vehicles/drive`) | The vehicle's model (`carry()` in its constructor) | Its hull box is put away under the map while the local player drives, so the box answers for the model. The charge is sat on the model's real surface, not on the plain box round it (`seat`) |
| The map (a triangle mesh) | Nothing | It stays where it is |

**When what it held is gone** the charge **drops**: it falls from where it was with the speed it was carried at, still armed,
and sticks to whatever it lands on (`Projectiles.dropCharge`). That is: a body cleared away or blown to pieces (the pooled
body's `epoch` counts up when it is given back, `Character.release`), a bone burst with no limb left (it is folded to nothing),
a vehicle destroyed (its box goes under the map, or its model leaves the scene). A dropping charge is still the player's: it
is counted on the HUD and right click sets it off in the air. It has 20 s to land before it goes off where it is.

It goes off **where it is now**: the blast is at the charge's present place, and on a vehicle it stands 0.15 m off the face as
the face is turned now.

**Drawn exactly on it.** Ragdolls and driven vehicles move after the projectiles' own step, so a charge on one would trail it
by a frame of its speed (half a metre on a motorcycle at 30 m/s). The renderer runs `beforeDraw` (`Renderer.beforeDraw`, a
set of callbacks, after the scene's matrices are up to date and before anything is drawn) and `Projectiles.settle` puts each
charge on a bone or a model where that is now and draws the projectiles again. Measured on the Test Range: 0 m off the bone
and off the hull, every drawn frame.

**A vehicle nobody is on rolls on** (`vehicles/drive/physics.ts`, `RIDERLESS_COAST`). It lost its speed at 4.5 a second
whatever it was, which stopped a motorcycle from 40 m/s in 9 m. Now a motorcycle loses 0.6 a second (67 m from top speed, 33 m
from 20 m/s), a wheeled truck 1.6, a hover bike 1, a tank 4.5 as before. So: plant charges on a bike, ride it at a crowd,
jump off, and set them off when it gets there. A riderless bike still runs men down on its way.

**Co-op.** A friend's charge is a copy this screen flies itself. When the thrower's own takes hold it says so (`loop`, kind
`stick`: on a body the enemy's uid, the bone and the point in the bone's own space; else the place in the world), and the
copy goes to the same place and holds the same thing (`Projectiles.hold`), again each time the thrower's drops and lands.
Bodies on the floor are each screen's own, so a charge on a ragdoll lies where that screen's ragdoll lies. The blast is the
thrower's, at the thrower's charge. Not done: a vehicle a teammate is driving is a copy without a hit box on the other
screens, and a vehicle nobody is on does not roll on the other screens (it is parked where its driver left it), so a charge
on a friend's rolling bike is seen on the parked one until it goes off, which is where the thrower's is.

Proofs: `src/weapons/satchel.test.ts`, `src/net/world/remoteFire.test.ts` (the `stick` word),
`tools/scripts/satchel-ride.mjs` (two motion sheets on the Test Range: a charge on a walking soldier, then on his ragdoll;
three charges tossed on a parked motorcycle, ridden, left, rolling 30 m into a group and set off there) and the co-op
proof `tools/scripts/coop-satchel.mjs` (`coop-all.mjs --only satchel`: 35 checks on a clean and on a bad network).

## Other players' weapons (co-op)

Every weapon, load and mod is drawn on the other players' screens by this code, not by a co-op look-alike: `src/weapons/watch.ts`
holds the remote FX table (`REMOTE_FX`, `REMOTE_MODS`) and the `Watcher` that runs a friend's shot here from their body. What
makes that safe is `Combat.watching` and `ProjectileSpec.cosmetic`; what the shooter says about a shot is the `FireNote` on
`weapon:fired`. The full description is `docs/notes/coop.md`, "Weapons on other screens". What it asks of this code:

- **A new weapon or mod needs its row** in `REMOTE_FX` or `REMOTE_MODS`. `tsc` refuses without it.
- **Draw through `ctx.fx`, `ctx.audio` and `ctx.render` only, and damage through `Combat.strike`, `Combat.explode` and
  `enemies.afflict`.** Then a watcher gets the look for free and none of the harm. Anything that writes to an enemy, the player,
  the camera, the HUD or the post chain directly has to be kept from a watcher by hand, as `lance.ts` does with `self`.
- **A scatter's spread goes through `randomInCone(..., random)`** with the pull's `SeededRandom` in co-op, one call a round and
  nothing else drawn from it, or the watcher's pellets land somewhere else.
- **`fillShot` is `src/weapons/shot.ts`**, shared by `Weapons` and the `Watcher`. `backblast` (the Quiver's vent) is there too.
- **The Lance takes a `LanceHolder`** for a friend's; **`Flames.friendGlob`** is a friend's napalm; **`melee/show.ts`** is what a
  swing draws in the air, told to the others as `melee:fx`.

## Using it

```ts
ctx.combat.fireRay(origin, dir, { damage: 40, source: 'sentry', team: 'player', tracer: 'bullet' });  // ShotResult
ctx.combat.spawnProjectile({ origin, velocity, kind: 'rocket', team: 'enemy', damage, source, explosion: {...} });
ctx.combat.explode(point, { radius: 8, damage: 100, kind: 'rocket', source: 'airstrike', team: 'player' });
ctx.combat.enemyMuzzle(muzzle, dir, 'enemy');

ctx.weapons.give('lance');          // unlocks, or tops up 50% of max reserve if already owned
ctx.weapons.addAmmo(0.25);          // fraction of max reserve, every weapon
ctx.weapons.modifiers.damage = 2;   // progression rewrites all of these every frame, so write them there, not here

ctx.weapons.slotMember(1);          // 'smg' or 'harrow': what key 1 draws now
ctx.weapons.paint;                  // the Quiver's marks while it is in hand (PaintView), else undefined
ctx.weapons.smartAim;               // the Autoraffica's smart aim (SmartAimView): on, its circle `cone`, the locked head or null
ctx.combat.spawnProjectile({ ..., kind: 'rocket', target, turnRate: 3.6, steerDelay: 0.14, weave: 0.1 }); // a guided missile
ctx.combat.fireRay(eye, dir, { damage: 60, source: 'harrow', team: 'player', penetrate: 0.5 });   // through a body or a sheet
ctx.combat.spawnProjectile({ ..., kind: 'bullet', penetrate: 3, bodyCost: 0.2 });                  // the same budget, with travel time
ctx.combat.fireRay(eye, dir, { damage: 32, source: 'buzzsaw', team: 'player', burst: { radius: 0.45, damage: 10 } }); // a 7.62 mm round: it bursts where it lands
```

Rules for callers:

- **`explode` may be deferred.** Called from inside a blast (a kill setting off a tank) it queues for 70 ms, so a stack ripples and the blast in progress keeps its scratch. Queue is capped at 48.
- **A blast damages first, then throws.** `blast` calls `physics.radialImpulse` after `blastEnemies`, so what it kills is thrown with what was already dead.
- `team` on a blast decides self-damage rules. `team: 'player'` caps damage to the player at the table's `selfCap`. Enemy blasts are not capped.
- `ShotResult` and `ExplosionSpec` objects are reused. Read them straight away.
- Enemy shots go through the sword's guard automatically, in `fireRay` and in projectile sweeps.

## Contract additions

All additive, in `src/core/gameplay.ts`.

- `ShotResult.kills`, enemies killed by this shot.
- `ShotSpec.cleave`, kills split along the line of the shot, up to this many.
- `ExplosionSpec.worldObject`, set by combat's own `world:explosion` handler. Skips FX, sound and neighbour damage, because the world did those.

- `WeaponId` gains `thresher` and `quiver` (this stream), after `harrow`, `rivet` and `sabot`. Every `Record<WeaponId, ...>` in the tree has them: `ui/data.ts`, `ui/icons.ts`, `ui/hud/crosshair.ts`.
- `WeaponSystem.slotMember(slot)`, optional so a stand-in weapon system need not have it.
- `ShotSpec.penetrate` was "walls up to this thick" and is now the budget described under Penetration. New beside it: `bodyCost`, `penetrateKeep`, `armorPiercing`, `falloff`, and `penetrateWalls`, which puts a round on the old per-wall rule and is how the Lance keeps it. `ProjectileSpec` gains `penetrate`, `bodyCost` and `armorPiercing`.
- `MuzzleKind` and `TracerKind` gain `carbine`, `pistol` and `sabot`, with rows in `src/fx/recipes/muzzle.ts`.
- `DamageInfo.reach` and `blastKind`, a blast's splash, which is what `src/enemies/blast.ts` rolls on. `DamageInfo.pierces`, a shaped charge's direct hit or an armour-piercing round on a plated body. `DamageInfo.armorPiercing`, an armour-piercing round on any body: `shieldStops` in `src/enemies/damage.ts` reads it and lets the round through a Riot's shield.
- **Quiver stream.** `MissileTarget` (anything a missile can be painted on: an enemy as it stands, a `Vehicle` through its new `aimLift` and `paintRadius` getters) and `PaintView` (what the HUD draws). `WeaponSystem.paint?`. `ProjectileSpec` gains `target`, `turnRate`, `steerDelay`, `weave`, `accel`, `topSpeed`, `size`; `ProjectileTrail` gains `swarm`; `MuzzleKind` gains `quiver`. `ViewmodelRig.muzzle(out, left, barrel?)` picks a barrel by socket `muzzle1`..`muzzle3`. `VehicleTargets.paintable?(out)` lists live vehicles and the chopper. In `data.ts`: `FireMode` gains `paint`, `WeaponDef` gains `climb`.
- **Melee stream.** `WeaponId` gains `knife`, `crowbar`, `shovel`, `baton`, after `sword`. `SwordMove` gains `heavy`, the right click of a melee weapon with no guard. Nothing else in the contract changed.
- **Lance stream.** `ShotSpec.struck`, a `StruckList` the caller owns: the ray adds each body it struck (`points`, `enemies`, `count`) and counts the walls it passed (`walls`), and passes over any body already in the list, so one round can be resolved in several rays. Unset, a ray does nothing new. `ExplosionKind` gains `plasmaBurst`, with rows in `EXPLOSIONS`, in `src/fx/recipes/explosions.ts` and in `BLAST.rings` (`src/enemies/blast.ts`). `ProjectileTrail` gains `plasma`. In `data.ts`: `ExplosionDef.noKillStop`, `LANCE_OLD`, `HIT_STOP.lanceShot`. `Weapons.lance` is public, for tests and the lab.
- `DecalKind` gains `exit`, the spall crater on the far side of a wall. It took the second bullet-hole cell of the atlas, so `bullet` has one variant now (`src/render/Decals.ts`, `materials/decalAtlas.glsl.ts`).
- **Key 8 stream.** `WeaponId` gains `piledriver`. `BurstSpec` (`radius`, `damage`, `scale`) and `ShotSpec.burst`: a round that bursts where it first strikes and where it stops. `FxSystem.burst?(position, normal, scale?)`, optional so a stand-in need not have it. `MuzzleKind` gains `rotary` and `hmg`. In `data.ts`, `WeaponDef` gains `burst`, `gib` (the chance a kill bursts the body) and `slow` (speed while it fires, as a share of run speed), and `TUNING` gains `handling` and `burst`. `Combat.bursts` is the `Bursts` instance, with `stats` for tests.

One change outside this system: `Player.rideGround` in `src/player/Player.ts` adds `world.objects.platformVelocity` to position while grounded, swept so a wall stops it. Added to position rather than velocity, so the deck's speed never reads as the player's own. `docs/notes/player.md` and `world.md` still say moving geometry does not carry the player; their owners should drop that line. `Weapons.ts` also imports the plain `MOVE` table from `src/player/tuning.ts`.

## Rules that must stay true

- **A round with no budget costs nothing.** `loadBudget` sets `left` to 0 and every penetration branch is behind `budget.left > 0`. One world ray per segment, as before: `penetration.test.ts` counts them.
- **One system, two callers.** `Combat.playerRay` and `Projectiles` both hold a `Budget` and call `passBody` and `passWall`. Do not give either its own rule for what a wall costs. The Lance's per-wall rule is a mode of the same `Budget` (`walls`), not a second system.
- **`severMult` is read through `canSever`.** A gun with `canSever: false` sends 0, whatever its `severMult`. Always Sever overrides both.
- **A family member is data.** See "Adding a family member". `Weapons.ts` picks the code that fires a gun by its row's `mode` and `round`, never by its id, and `families.ts` names no weapon at all.
- **The Lance's walls are as they were.** A full charge: two walls, each up to 1.6 m, of anything, at no cost in damage, and through a vehicle's hull if it is thin enough. `penetration.test.ts` has five tests that hold it there. `?pierce=0` does not touch it, as it never did. A weaker beam and a plasma ball go through no wall.
- **A tap is clean.** Nothing of the charge is shown or heard for `TUNING.lance.tapTime`, and a press let go before the first stage is always a ball, never a fizzle. Only right click fizzles.
- **No length of line is one frame's work.** A full beam strikes `sweep.perFrame` bodies a ray and one ray a frame, from `lance.tick()`; its bursts are booked into a fixed pool and set off `chain.perFrame` a frame. `tick` runs from `Weapons.update` before anything can return early, so a beam and its bursts finish whatever is in hand, holstered and dead included.
- **The shot every gun shares never keeps the Lance's list.** `step` sets `shot.struck` and `shot.skipCorpses` and clears both in a `finally`. A gun fired next must not add to the list or pass over corpses.
- **A sweep strikes corpses on its first ray only.** Every later ray sets `skipCorpses`: ahead of it lie the bodies the beam killed a frame before, and the old one-ray gun never struck its own kills twice.
- **The beam's FOV punch is the Lance's own zoom.** A charge narrows the view through `camera.setZoom`, and the camera's `fovPunch` sits under a zoom, so it would be lost while the zoom lets go. The Lance holds the zoom on the release: wide by the row's `fovPunch` times the stage's `weight` at once, back to where the charge began over `punchTime` on the real clock, then `setZoom(null)`. `cancel()` ends it, so a switch, reload, pause or death lets go of the view at once.
- **A plasma burst is quiet and never gibs.** `EXPLOSIONS.plasmaBurst` has no flash, no FOV punch and `noKillStop`, and its row in `BLAST.rings` has no fireball. Twenty go off in under a second.
- **The Lance's gore and reactions are data.** `force` on the ball, the beam's `severMult` and `cleave`, and the blast table's row for `plasmaBurst`. Nothing in `src/gore`, and one table row in `src/enemies/blast.ts`.
- **A Hellfire round bursts on the body it hits.** On every body it goes through, and where it stops. Not on a wall it passes.
- **An exit mark lies on the far face.** `exitWall` takes the face's normal from the probe, not the line of the shot. The decal pass cuts away anything that stands off the surface, so a mark laid along a slanted shot is a sliver.
- **A burst is never a blast.** `Bursts.at` must not call `explode`. A blast rolls every body in reach on the blast table, throws every ragdoll and chunk near it and punches the camera; a burst is `fx.burst`, `cannon_burst`, and a quiet bullet hit on bodies inside its radius other than the one the round struck. Fragments are `bullet` damage with no `reach` and no `blastKind`, so bodies answer them as they answer any light round. `heavy.test.ts` holds this.
- **Only the door gun has both.** On foot the Trommel bursts and goes through nothing, the Piledriver goes through and does not burst. The helicopter's door gun sets `burst` and `penetrate` on one spec, and is the only thing that does. `heavy.test.ts` checks the two rows.
- **A round bursts twice at most.** Where it first strikes anything, and where it stops if it went on. A round with Hellfire Rounds has that blast instead and no burst.
- **The slowdown leaves a move alone.** `holdSpeed` clamps nothing while the player dashes, slides, wall runs, climbs, vaults or slams, and nothing above 1.5 times run speed. What a move leaves under that (a dash's 13 m/s, a dash-jump's 18) bleeds down to the cap at `TUNING.handling.carry` and is never cut in one frame. An ordinary jump is held to the cap like the ground.
- **The rotary cannon's id is `buzzsaw`.** Saves, `CACHE_ORDER`, the dry-gun list, the Commander's lines and other streams' tests know it by that. Its name is a string in its row, and the Commander's word for it is `WEAPON_WORDS.buzzsaw`.

## How things work

**Families.** Every weapon on one number key is a family, in `WEAPON_ORDER`, which is the order of the rows in `WEAPONS`. The key draws the member last held there; pressing it while holding one steps to the next owned member and wraps. Q is still the weapon before this one, whichever key it is on. The wheel walks keys, not weapons, and lands on the member last held on each, so a family is one notch. Every weapon is its own unlock (2026-11-15): `own()` adds the one weapon it is given, so a rack, a pod, a cache, the Outpost's shop or a mission loadout that names the pump shotgun gives the pump shotgun and not the Thresher. Until then a member with a `base` came with its base, which is how picking up the shotgun also gave the Thresher. A run's start names its members in `STARTING_WEAPONS` (SMG, Harrow, Shotgun, Thresher, Rocket, Quiver, Sabot, katana, as before), and `CACHE_ORDER` ends with the Rivet and the Piledriver, which used to come with the Judge's and the Trommel's caches. The Deuce and the Ultramag, new on 2026-11-15, are third and seventh in it: Judge, Autocannon, Deuce, Lance, Trommel, Kiln, Ultramag, Stakegun, Rivet, Piledriver, one every second wave. The Autoraffica (2026-11-15) is ninth, after the Stakegun (wave 18), which puts the Rivet and the Piledriver a cache later. `base` now only says which gun a member hands over to first when dry. The lab's arsenal still adds every weapon in play straight to the set. Ammo is per member. A dry gun hands over to its family member before anything else: `nextLoaded` tries the other guns on the dry gun's own key first, then `TUNING.ammo.fallback`, which lists base weapons, each one's members straight after it. Before the cross-check of 2026-11-10 the key came second, so with the Trommel owned (it heads the list) a dry Harrow went to the Trommel and not the SMG. `?families=0` leaves each key with its first weapon, and implies `?slot4=old`, so key 4 is the explosive autocannon from the start, as before families.

| Key | Base | Member | The member's job |
|---|---|---|---|
| 1 | SMG | **Gimlet**, carbine | Between the two (2026-11-15): 40 damage at the SMG's 800 a minute, 30 rounds, 1.02 s reload (1.2 s until the owner cut it by 15%, 2026-11-16), no penetration. Keeps 0.75 of its round from 140 m (`falloff` 60 to 140), where the SMG halves past 35. A real climb (`climb` 0.0022 up, 0.0012 aside a round). Issued with an ACOG and a suppressor fitted; hold R for bursts of three or the launcher. Not issued: bought, 450 in the Crucible's shop after wave 1, 650 in Outpost Defense's. See "The Gimlet" |
| 1 | SMG | **Harrow**, battle rifle | 60 damage at 600 a minute (10 a second), 600 DPS against the SMG's 25 at 800 (333 DPS). Harrow tuned by the owner on 2026-11-16. Full damage at any range, where the SMG now fades from 35 m to half at 80. Goes through one body or 0.5 m of cover. Kicks 3.6 times as hard. Takes limbs (`severMult` 1.8). Hold R (2026-11-16, the owner): full auto or semi (`select.modes`, as the Gimlet's selector); a tap reloads. Semi uses the same 0.1 s interval cap |
| 2 | Shotgun | **Thresher**, drum shotgun | Full auto, 5 shells a second, 20 in the drum. 4 pellets of 22 to the pump's 6 of 26, so the pump stays the hard single hit (2026-11-17, owner: all three shotguns felt wimpy: the pump 23 to 26 a pellet, the Thresher 20 to 22 with `spread` 0.062 to 0.056, the Deuce 26 to 30; `force` up about an eighth on each). The pump fires one shell every 0.55 s (0.3 was near semi-auto; 0.85, tried on 2026-11-15, too slow), so the Thresher outdoes it held. Real climb (`climb`), a 2.7 s drum reload. Takes limbs like the pump (`severMult` 2.4, the point-blank rule) |
| 2 | Shotgun | **Deuce**, double-barrel | The third on the key. Two shells, a barrel every 0.3 s: 8 pellets of 26 a barrel (208, to the pump's 138), a wider cone (0.075 to 0.05), full damage to 9 m and 0.3 of it by 26. Right click fires both (`altBoth`). Breaks open to reload, 1.5 s. Its own cache, the third (wave 6). See "The Deuce". Mods: quad barrels, speed loader |
| 3 | Rocket | **Quiver**, four-tube box launcher | Hold to paint up to four marks, let go and four guided missiles leave a tube apart; right click braids all four in a helix onto the fixed aim point. See "The Quiver". The Rocket's right click is its laser sight, see "The Rocket's laser" |
| 4 | **Sabot**, slim anti-armour sniper rifle | Autocannon, shoulder-fired 20 mm cannon: the upgrade | The Sabot is first on the key and comes from the start: hitscan, 600 damage, no blast, through plates and through a Riot's shield, budget 5 m, bodies at 0.12 m each; 5 darts, one every 0.45 s. The autocannon fires an explosive `shell` from a clip of 3, one every 0.45 s (0.3 until 2026-12-03, owner: 2.2 a second where it was 3.3), and carries 42 more (84 at most; the Sabot 30 and 60, both doubled on 2026-11-15). Each shell shoves the player back along the shot, `TUNING.autocannon.push` (7 m/s) in the air and `groundPush` (0.6) of it along the floor on the ground. It has no `base`: a weapon cache brings it, the second one, after wave 4 (`CACHE_ORDER`), and its feed line says "PRESS 4 AGAIN". Each has its own reticle (see "Scope") |
| 5 | Fists | **Sword**, **Claymore** (`greatsword`); (**Shiv**, **Prybar**, **Spade**, **Cosh**: switched off) | Bare hands come first. Press 5 again to cycle through the katana (`sword`) and the giant two-handed Scottish Highland Claymore greatsword (`greatsword`, shop wave 4, $900). The Claymore shares the katana's combat framework tuned slower, wider, longer-reaching, and harder-hitting, with instant chop-apart bisection on contact (no delayed anime slide-apart). The other four stay off unless `?melee=four`. See "Key 5" |
| 6 | Judge | **Rivet**, pistol | 30 damage as fast as the trigger (9.5 a second), 15 rounds, out in 0.1 s. Headshots times 3. Half damage past 55 m, and no limbs. The Judge is six slow verdicts, this is the gun that is already up. A plain pistol: right click aims (`ads` 0.34, 0.15 s). Its right-click burst went to the Autoraffica on 2026-11-15 (`altBurst` is gone). The Judge's headshot ricochet is off (no `headHops`); its right click is the fanning, see "The Judge's fanning" |
| 6 | Judge | **Ultramag**, heavy pistol | The third on the key, and the hardest-hitting pistol: 150 damage (the Judge 120), headshots times 2.5, 7 rounds, one every 0.36 s, 1.3 s to reload. `force` 120, near the Sabot's 140, so a hit staggers most men and a kill is thrown. ADS. Its own cache, the seventh (wave 14); in the shop, 1,200 after wave 4 (2026-11-17). See "The Ultramag" |
| 6 | Judge | **Autoraffica**, machine pistol | The fourth on the key (2026-11-15): three rounds of 24 a pull at 1200 a minute (`pullBurst`: 0.05 s apart, then 0.3 s), 21 in the magazine, 1.1 s to reload. Headshots times 3, half damage from 30 to 65 m, no limbs, a light round to a plate. Always suppressed: the can is the gun. ADS. Hold R for the smart aim. Its own cache, the ninth (wave 18). See "The Autoraffica" |
| 8 | **Trommel**, 7.62 mm rotary cannon (id `buzzsaw`) | **Piledriver**, heavy machine gun | 90 damage at 8.3 a second against 32 at 25: about the same damage a second, in rounds nearly three times as big. Goes through 2.4 m of wall and everyone in line at 0.3 m a body, where the Trommel goes through nothing. Takes off any limb it touches (`severMult` 5), and three kills in ten burst the body (`gib`). Kicks, climbs, and slows the player to 0.72 of a run where the Trommel's firing is 0.5. No burst. Arrives in the Trommel's cache. See "Key 8" |

**The Sabot** (all new, 2026-12-30; second pass 2026-12-31 on the owner's word: "a super sharpshooter ... super precise, super penetrating, not destroying, not exploding"; the exploding sniper is the AUGER). The row: 600 damage, **2.5x head** (1,500: every Elite but nothing more; the most is the Brute's 1,377), 5 m of wall, bodies at 0.12 m, 5 darts, 0.45 s, 30 and 60 in reserve, 8x glass. **It pushes nobody** (force 60, was 140), blows no trunk open (`gore/torso.ts`), and **no longer breaks walls**: in `world/destructionMaterials.ts` it is a full-power round, a hole and no more. **It shatters a riot shield and goes on into the man** (`enemies/shieldRules.ts`, `shatterThrough`). Reload 1.45 s dry, 1.04 with darts left. Numbers and pure rules: `src/weapons/sabot.ts`; what its sights know: `sabotFire.ts`; the seeking dart: `seeker.ts`; tests: `sabotMods.test.ts`.

- *What a shot looks like:* `fx/recipes/dart.ts`. Three amber petals let go just off the muzzle and tumble away, a short white-hot needle, bent air and a thread of heat that comes apart. A thin white spike for a flash; with the scope up only its light (`MuzzleOptions.sight`).
- *The scope* (`ui/hud/sabotScope.ts`): three pictures, picked by the fitted sight. Every line is one pixel at any size and the aim is a point of a pixel and a half in an open gap (owner: "we don't want giant dots"). The four hairs jump apart with the shot and close as the bolt goes home (`Weapons.readiness`); the darts left stand along the glass.

| Mod | Slot | What it does |
|---|---|---|
| Holographic sight `sabotHolo` | sight | No scope: ADS, zoom 0.3 in 0.2 s |
| Analyser scope `sabotLong` | sight | 12x, 24x and 40x on the wheel while scoped (`WeaponDef.zooms`). `Analyser` reads the line of the shot twelve times a second: the first man's name, health, darts to the head and to the body, the cover before him, his speed, and how many men stand in line for the same dart, each numbered. On an armoured vehicle it marks every weak point with the darts it takes (`VehicleTargets.weakPoints`, `reading`) |
| Wall reader `sabotReader` | sight | `WallReader`: every man within 140 m near the crosshair is lit, in plain sight or behind a wall: amber if a dart gets to him (`reaches`), slate if not. The glass says how much wall, or "in the open" |
| Pyrophoric darts `sabotPyro` | ammo | `load: 'pyro'`: everyone it goes through burns 6 s (`AMMO.pyro`), sparks and heat on both faces of a wall, 900 on bosses and vehicles |
| Seeker fins `sabotFins` | ammo | Past the first man the dart bends through up to **three** more heads. Each at most **2.4 m** from the last and within 1 m (or 7 %) of the line of the shot, a third weaker each time (`SABOT_FINS`). `planRoute` tries every order and keeps the one through the most heads. Aiming draws the path it will take (`SeekPreview`, `SeekLine`) |
| Raufoss rounds `raufoss` | ammo | As before, now in the slot |
| Accelerator coils `sabotCoil` | barrel | 900 damage, 12 m of wall, bodies at 0.05 m, 1.35 times the wait. No wake: the shockwave that threw men down went on 2026-12-31 |
| Muzzle brake `sabotBrake` | muzzle | As before: a quarter faster |
| Suppressor `sabotCan` | muzzle | `sabot_quiet`, small flash |
| Nine-dart clip `sabotMag` | mag | 9 darts, reload 1.2 times as long |
| Two-way trigger `sabotBinary` | trigger | `WeaponDef.release`: a dart on the pull and one on letting go, 0.11 s after the first at the soonest |
| Bipod `sabotBipod` | forend | `brace`: stand still 0.25 s and it fires at 0.6 of the fitted gun's own wait with 0.45 of the kick |

**The bullet camera and the seeking dart** (`player/bulletDirector.ts` `guide`, `player/seekerCam.ts`). When the men on its path are the last ones in the fight, the camera rides the dart itself: nothing has happened yet, the world runs at a twentieth, and each man is struck for real when the dart gets to him (`SeekerFlight.fly`). The lens trails it by a shoulder, keeps 0.68 m from every head, banks into each turn, and swings out at the end to see them all fall. Fire, jump, dash or reload ends the ride and the rest are struck at once. Without the ride the heads go 0.055 s apart. Not in co-op, like every bullet camera; there the hits land together.

**Scope.** A row with `scope: true` raises it on right click (`Weapons.ts`, zoom in `TUNING.autocannon`). The overlay is `Scope` in `src/ui/hud/overlays.ts`. A gun with an entry in its `RETICLES` gets its own reticle, an inline SVG over the port, and sets `data-reticle` on the overlay; any other scoped gun keeps the first game's red cross. The autocannon's is heavy: thick orange posts, a chevron to lay on the target and a drop ladder under it marked 2, 4, 6, 8 for a lobbed shell. The Sabot has a scope of its own (`src/ui/hud/sabotScope.ts`, see "The Sabot"). The ladder's marks are a look, not a ballistic table: the shell flies at 200 m/s.

**Aim down sights.** A row with `ads: { zoom, time }` aims on right click, toggled by default or held with `Weapons.aimHold` (the *Aim down sights* setting). That is every gun whose right button did nothing: SMG, Gimlet, Harrow, Shotgun, Thresher, Rivet, Ultramag, Autoraffica, and the Piledriver since its Raufoss rounds went to hold R (2026-11-16; `ads` 0.3, 0.3 s, the ladder's notch on the post). The Sabot and autocannon keep their scope, the Lance its mode toggle, the Judge its fanning (see "The Judge's fanning"), the Stakegun its second round (`altAmmo`, see Raufoss rounds and Exploding bolts), the Quiver its paint cancel, the Trommel its spin-up, key 5 its block; the Kiln uses `ads: { zoom: 0.3, time: 0.15, hipZoom: true }` — right click narrows FOV like akimbo without raising sights (`viewmodel.setAim(0)`), keeping Shift focus zoom (`adsZoom`) and the hip crosshair. `Weapons.updateAim` runs every frame, holstered or dead too: `aimT` climbs to 1 over the row's `time` (0.15 Rivet to 0.3 Piledriver; the Rocket had 0.3 until its right click became the laser, 2026-11-15) and `aim` is it smoothstepped. A reload, a draw, a quick melee, a stim or slam (`occupy`), akimbo and a holster hold it down and a toggle comes back after; a dash or a slide drops the toggle, a switch drops it at once. Fully aimed, by `TUNING.ads`: the cone is 0.35 of itself (only the scatter guns, the Trommel and the Piledriver have one), recoil, kick, shake and FOV punch 0.55, the real climb 0.6, ground speed capped at 0.45 of run (a walk, through `holdSpeed`, so a dash, slide or wall run is never cut and a wall run can be aimed on), the view narrowed by the row's `zoom` (34 to 42 percent since 2026-11-15, about half again the magnification of the 10 to 20 it was; the scope is 20 degrees where it was 30; `CameraRig.setAim`) and the mouse by the *Aim sensitivity* setting (0.8). The crosshair hides past half way. A press while holstered is a call-in's cancel and is not read. The held-breath focus zoom (`adsZoom.ts`, Shift) magnifies the hands and gun exactly as much as the world, since it is the player's eye narrowing and not a lens on the gun (owner, 2026-12-27): `CameraRig` narrows the arms' camera by the world's own ratio (`focusArms`), and a scene that borrows that camera takes its resting view from `armsRestFov`. `src/weapons/ads.test.ts` holds the rules.

**The Kiln is napalm** (2026-11-15). Each of its 30 rounds a second is a glob of burning liquid (`TUNING.napalm`): 24 m/s, drag 0.9, gravity -10, so a flat shot from the eye lands about 11 m out and a lob about 20 (the old puff stream reached about 9). A glob bites anyone within 0.2 to 0.55 m of it for the gun's 9 (0.7 of that on each of up to 3 bodies, about 270 a second on one man) and coats him: he burns 8 s (`coatSeconds`). A glob that reaches the world splashes (`flame_splash`, a scorch decal) and feeds a patch there, on a floor or a wall: within 0.9 m of one on the same surface it grows it (0.55 m to 1.5 m) and relights it, else it starts one. A patch burns 7 s after its last glob, the last 2 dying down, and every 0.25 s sets alight anyone standing in it for the Burner's 4 s, as the white phosphorus does. 24 at most; a full pool puts out the oldest. Patches and globs never look for the player, as his flames never did. The chain of globs in firing order is the hose `fx.hose` draws, so it bends as the aim swings and sways a little held still (`wobble`). The Burner's fire is unchanged. `src/weapons/kiln.test.ts` holds the arc, the coat, the patch life and the pool.

**The Kiln's mods** (`src/weapons/kilnMods.ts`, `src/fx/recipes/kilnFuel.ts`, `src/weapons/kilnMods.test.ts`). All four unlock after the Kiln (wave 10; round 5 in Endless Humans) and by round 7 in Endless Humans (`lockWave`). Nozzle (`muzzle`), fuel (`ammo`) and tank (`mag`) are separate slots and stack; the two fuels share `ammo` and exclude each other. `STREAMS` holds all 6 nozzle × fuel combinations, carried in `ProjectileSpec.kiln` (`look`) and packed above `LOOK_STEP` (4096) in the hose ribbon serial (`fx/layers/hose.ts`).

- `kilnNozzle`, High-pressure nozzle (1,200, wave 11 / Endless Humans 6, `slot: 'muzzle'`): velocity ×1.35 (32.4 m/s), drag ×0.9, glob life 2.8 s. Flat shots reach ~16 m (stock ~12 m) and lobs ~31 m (stock ~20 m).
- `kilnGel`, Gel thickener (1,400, wave 12 / Endless Humans 6, `slot: 'ammo'`): gravity ×2.1, drag ×0.72, wobble ×0.4, glob hit radius 0.26–0.62 m. Drops ~33% sooner onto the floor (~9 m flat), builds wider longer-burning pools (`radius` 0.8 -> `maxRadius` 2.2 m, `life` 12 s, `fade` 3 s, `merge` 1.15 m), coats direct hits for 14 s (stock 8 s) and pool walkers for 7 s (stock 4 s), and stacks with `kilnNozzle`. Darker amber-crimson viscous hose, splatters and smouldering tarred pools (`fx.kilnSplash`, `fx.kilnPatch`).
- `kilnTank`, Backpack tank (2,400, wave 13 / Endless Humans 7, `slot: 'mag'`): direct reserve feed (`Weapons.packFed`, `HudState.packFed`; not infinite `bottomless`). Merges canister and reserve into one pool (`450` start / `750` max), depletes `reserve` directly with zero reloading, runs dry at `0`, and refills from ammo pickups / resupply.
- `kilnThermite`, Thermite additive (2,600, wave 14 / Endless Humans 7, `slot: 'ammo'`, excludes `kilnGel`): ×1.5 glob damage (13.5), pools deal 26 `sear` damage per 0.25 s tick on top of ignition, and melts vehicles/tanks/turrets (`vehicleGlob: 0.5` -> 6.75 per glob / 202.5 DPS on tank hull; pools sear within `radius + 1.2 m` for `vehicleSear: 35` per 0.25 s tick -> ~3.3 s sustained stream + pool on a 1,000 HP tank. However many pools surround a vehicle, it is seared at most once per `THERMITE_SEAR_GAP` (0.2 s, `enemies/vehicles/armour.ts`, `Vehicle.searedAt`), so pools do not stack; a co-op guest claims a pool only when one of the host's vehicles is within reach and not seared in the last gap (`VehicleHits.searable`). Co-op host-authoritative via `kiln_thermite`). White-gold crackling hose, spark showers, sizzling pool fountains and 3D-placed `char_sizzle` (plus `fireBed('wp', ...)` when present). **PINNED for burn-to-the-bone (`docs/proposals/gore-overhaul-2.md`):** `EnemyInstance.burnRate` (default `1`, set to `KILN_MODS.thermite.burnRate = 6` via `brand()`, reset to `1` on `burnOut`; bosses, machines and juggernauts stay at `1`). `EnemyManager.updateBurn` and replica `burnLook` multiply burn `dt` by `e.burnRate`; the later corpse-to-skeleton pass should read the same `burnRate` field.

**Adding a family member.** What it takes, in full:

1. Its id in the `WeaponId` union in `src/core/gameplay.ts`.
2. One row in `WEAPONS`, placed after its base, with the family's `slot` and `base: '<the base>'`. Where the row sits is its place on the key and on the wheel.
3. A viewmodel, and one line for it in `viewmodels/models/index.ts`.
4. Add the guide text in `ui/data.ts` and the crosshair in `ui/hud/crosshair.ts`.
5. Run `npx tsx tools/bake/weaponIcons.ts` after adding or reshaping a model. Commit the updated `src/ui/weaponProfiles.ts`. The bake projects the shop’s stock models into the 96 × 32 SVGs used by the HUD and menus. Pass `--check` to check for stale icons without writing files.

A member with no `base` is earned on its own (the autocannon): it needs its own place in `CACHE_ORDER` and in `TUNING.ammo.fallback`. A loadout (`setLoadout`) sets each key to the first weapon it names there, so a mission written for the autocannon still draws it on 4.

Nothing else is needed. The dry-gun list takes a member after its base, `gore/wounds.ts` gives a gun with no `BITES` row the SMG's wound, the Commander says a gun with no entry in `WEAPON_WORDS` by its name, and the lab's "Draw a weapon" buttons and the guide's weapon page are built from the table.

The row decides how it fires. `mode` picks the trigger code: `auto`, `semi`, `charge` (the Lance's, with `TUNING.lance`), `spin` (the rotary cannon's, with `TUNING.buzzsaw`: spin-up, the climb of its rate, and the slowdown while spun), `stream`, `melee` (`melee/Melee.ts`, reading the weapon's row in `MELEE`). `round` picks what leaves the barrel when it is not a hitscan round: `rocket`, `shell`, `stake`. More than one pellet makes it a scatter gun, with the point-blank rule and the pellet perks. `headHops`, `scope`, `penetration`, `bodyCost`, `armorPiercing`, `falloff`, `canSever`, `burst`, `gib` and `slow` are fields too. So a second gun on key 7 or 8 is a row with `mode: 'charge'` or `'spin'` and its own damage, rate, budget and tracer. It shares the spin-up or charge numbers and sounds of the first, which live in `TUNING`, not in the row: a member that needs its own will have to move those into the row. A melee member is not like that: its swings, reach and what it does to a body are its own row in `MELEE` (`melee/data.ts`); only the katana has the guard (`SWORD.windup`), and the stab, the dashes and the combo moves (`KATANA`).

Weapon ids still written in `Weapons.ts`, each for a reason: `smg` for akimbo, because the left gun is an SMG viewmodel; `sword` as the end of the dry-gun list; and the hand a run starts with. A quick melee swings whatever key 5 would draw (`slotMember(5)`), so with the Shiv last held there the melee key is a knife.

**The Quiver.** `mode: 'paint'` in its row; the rules are `swarm.ts` and the numbers `TUNING.quiver`.

- *Paint.* The press starts a `Painter` (`quiver_arm`). While the trigger is held a mark lands every `paintEvery` (0.2 s), the first 0.2 s after the press, so a tap leaves none. The mark goes on the unmarked target nearest the crosshair within `cone` (0.16 rad) and `range` (150 m) that a world ray reaches; with nobody new in view a spare stacks on a marked target still in view, a boss or a vehicle first (`heavy`: `isBoss`, or `paintRadius` over 1.5), else the nearest the crosshair. Each mark plays `quiver_lock` at a pitch that rises 0.16 a mark, and the fourth `quiver_full`. A marked target that dies drops its mark. The ray is only cast for targets in the cone, and only when a mark is due. Enemies come from `enemies.alive`, vehicles and the chopper from `vehicles.paintable`. Right click lets go of the marks and keeps the missiles (`quiver_cancel`).
- *Release.* Every missile gets a target: the live marks in the order painted, the spares on the same rule as a stacked mark. No live mark is a dumb salvo. The four leave `interval` (0.1 s) apart on the player's clock, tube 0 top left, 1 top right, 2 bottom left, 3 bottom right, each from its own muzzle socket with its own flash, sound, recoil and backblast (`Weapons.backblast`: smoke and sparks behind the shoulder). Each tube points `fan` off the crosshair, outward, and aimed ones a touch up, so the four leave in a fan; a dumb salvo is centred a little above the crosshair with `dumbSpread` on top, so the low pair does not go into the floor.
- *Flight.* `Projectiles.guide`: it leaves at 24 m/s and speeds up at 80 to 58. Straight for `steerDelay`, then it turns its nose at `turnRate` (3.6 rad/s, about a 16 m circle at full speed) toward its mark's `center` plus `aimLift`, weaving about that line by `weave` (0.1 rad side to side, half that up and down), fading inside 12 m. With no mark it weaves about a fixed `line`, its launch heading, never its current one, which would spiral. A mark that dies hands the missile to the nearest live enemy, vehicle or aircraft (`vehicles.paintable`) within `retargetRange` (45 m) and 70 degrees of its heading; with nobody it flies on straight. A guided missile's near-miss fuse is for its own mark only: it passes close by others and only a body square in its path stops it. The plain rocket's fuse is unchanged.
- *Blast.* Each is a small ROCKET: kind `rocket`, so the player's own blast follows the ROCKET's rules (self-damage, cap, rocket-jump push), 110 direct and 90 over `radius` 3.5 m against the ROCKET's 100 over 8, with the shaped charge on armour. Measured live: one salvo took 520 off a Juggernaut where four ROCKETs took 260, and killed a 1000-health tank from full.
- *Helix salvo.* Right click, when not painting: every loaded tube at once, `Weapons.squareSalvo`, so four rockets of ammo or what is left. Each leaves its corner of the 0.6 m tube square, then corkscrews around the shared line at 0.7 m maximum radius and 15 m per turn, closing over the last 12 m to the launch-time aim point. No marks, no target or homing weave, and the plain rocket's near-miss fuse. Right click while painting still lets go of the marks. See "Quiver helix salvo" for the geometry and tests.
- *Reload.* All four in one 2.8 s reload, which waits until the salvo has left.
- *Pooling.* Missiles are the projectile pool, trails the fx smoke pool, lock markers pooled DOM elements (`ui/hud/locks.ts`, six slots so the six-tube pod fits). Nothing is built while painting or firing.

**Quiver mods** (33 mods across 9 slots; the second batch, 17 of them, and what a right click ends as are in "The Quiver's second batch" below. The first 16, across 7 slots: `ammo` warhead, `loader` pod, `bus` MIRV, `sight` seeker, `motor`, `trigger`, `helix`; rules and numbers in `src/weapons/quiverMods.ts`, flight/terminal handlers in `src/weapons/quiverRounds.ts`, Spotter table in `src/weapons/quiverSpotter.ts`). Same-slot mods replace each other; different slots stack cleanly.

- *Warheads (`ammo`):*
  - **Cluster heads (`quiverCluster`):** standoff pop 5 m short of the target (ring + smoke + audio), scattering 7 bomblets (11 overcharged, 4 MIRV child, 3 micro) over a 7 × 5.5 m patch that land and ripple over 0.45 s (`radius` 2.4 m, `damage` 48). With a live mark the patch runs from the pop toward him (`warheadLine`), whichever way the round was pointing. Against walls and breakables a bomblet (`quiver_cluster`) counts as a grenade (`light_explosive` in `src/world/destructionMaterials.ts`), not as siege ordnance as the `_cluster` name rule for bomb bays would have it.
  - **Tandem penetrator (`quiverTandem`):** small precursor pop (`radius` 1.6 m, `blast` 35, a muzzle-flash and a warm light first) then a copper-white shaped-charge AP jet reaching 7 m (13 m overcharged) through up to 2 bodies (4 overcharged), ignoring armour plates (`damage` 340, `boss` 520, `vehicle` ×2.2, `falloff` 0.7), along the line the round was flying. A wall stops the jet at its face (`tandemJetLength`; `enemies.raycastAll` does not see walls, so the jet's length is what keeps it off a man behind one). Overcharged past 0.4 it goes through one wall no thicker than `wall` (1.2 m): a ray back from 1.2 m past the near face must find the far face (`wallFarFace`), else no pierce. Drawn as the `jet` beam (`fx/recipes/misc.ts`, copper-white, 0.15 m wide for 0.18 s plus a 0.05 m core for 0.11 s) with the `sabot` needle, spall out of each body and out of the far face of a pierced wall, a splash back off a wall that stopped it. Sheet: `tools/scripts/quiver-fix-sheets.mjs` (`QFX_CASE=tandem`).
  - **Delayed fuse (`quiverFuse`):** punches the target with heavy sever (`severMult` 4), ragdolls it, lodges the missile on that bone with live flame and smoke, then detonates (`radius` 5 m, `damage` 170, ×1.45 overcharged) after 1.0 s (1.7 s overcharged; up to 12 lodged at once). The burning motor throws the body (`gore/index.ts` `thrustBone`, `force` 3600 N a second, the whole body up to `maxSpeed` 10 m/s once `Rag.shove` takes a cap; before that, the shove's own 5 m/s): `drive` 0.65 of the push down the line the round flew, the rest along its nose as the body turns, `lift` 0.75 straight up, `wobble` 0.55 side to side, so the body leaves the floor and goes away from the shooter (measured on the range: about 10 m off and 3.5 m up over the second). It lets go of a body given back to its pool (`CharacterInstance.epoch`, as `weapons/hold.ts`) and of an enemy object reused for another (uid). A man who lives is pushed through his knockback (`Enemy.push`, up to `shove` 9 m/s, a boss a tenth), which the steering moves on the nav mesh: never through a wall. A near miss beside its body lodges in him as a strike would; out of time with nothing to lodge in, it just goes off. Co-op: the watchers' copy lodges from the `stick` message (a body already dead there is found among the last 16 deaths, `noteFuseDeath`) and throws its own copy of the ragdoll the same way. Sheet: `QFX_CASE=fuse`.
  - **Flechette heads (`quiverFlechette`):** no fireball — standoff canister pop 6 m short throws a 0.2 rad (0.32 rad overcharged) cone of 18 steel darts (30 overcharged, 8 MIRV child, 6 micro) out to 24 m (`damage` 34, `pierce` 2, `severMult` 3.2) with visible tracers and up to 8 darts biased toward live bodies in the cone. **Fuse with a live mark** (`checkStandoff`, both warheads): it goes the moment the round comes within the standoff (plus the mark's `paintRadius`) of the mark's centre, whichever way it points, and a wall or the floor sets it off only when the surface is not short of the mark (a round fanned or skimming low is still steering for him; if it does strike the ground first it bursts there). Without a mark, as before: the standoff short of the first wall or of the first body within `prox` 2.2 m of its line. **Aim:** a burst with a live mark inside the 24 m reach and not behind it (under 90° off its heading) throws its cone from the burst point at the mark's centre, and its first aimed dart goes straight at him (`warheadLine`; the other aimed darts, up to 8 in all, 4 a MIRV child, go to bodies in that cone). A watcher's copy has the same mark (`tg`) and draws the same line.
- *Pods (`loader`):*
  - **Six-tube pod (`quiverSix`):** 6 tubes (`muzzle`..`muzzle5`), 6 marks, 6 missiles, 3.8 s reload, 18 reserve / 36 max.
  - **Micro-missile pod (`quiverMicro`):** 24-tube full-auto pod (`interval` 0.085 s, `reload` 3.2 s, 72 / 144 reserve); holding fire streams small lightly homing missiles (`damage` 42, `blast` 38, `radius` 2 m, `turnRate` 2.4, `topSpeed` 66) onto whoever is nearest the crosshair (`cone` 0.14 rad, `range` 90 m). RMB fires an 8-round micro helix. Overrides MIRV and Overcharge (no painting, too small for a bus).
  - **SAM conversion (`quiverSam`):** 1 heavy missile (`reload` 2.6 s, 6 / 12 reserve), locks aircraft/vehicles first (`samFirst`, `cone` 0.3 rad, `range` 520 m, `paintEvery` 0.16 s), boosts (`accel` 260, `topSpeed` 190 m/s) and steers by 3D proportional navigation (`gain` 4, `turnRate` 5.5 rad/s) with a 9 m proximity fuse vs aircraft (`air` 1600, `direct` 900, `blast` 780 over 15 m; until 2026-12-22 700 and 520 over 11.5). Aircraft by what they are (`flyingKind`: a vehicle's `def.kind` chopper, transport or door gunner; the dogfight jets' `kind`; anything saying `airborne`), else by a centre more than 6 m over the ground under it (`samAirTarget`, one ray down, asked only of a hull already inside the fuse): ground hulls, gun sites, the destroyer and big crawlers take the ordinary blast, never the 1600 air blast, whatever their size. Stacks cleanly with every other slot (2026-12-02): **Top attack** climbs to 20 m and plunges straight down at SAM speed on ground targets (tanks, vehicles, sites, soldiers) while keeping lead pursuit + proximity fuse against aircraft and respecting ceilings (ceiling rays start clear of a target's own hull/turret); **MIRV** splits 28 m out into 3–5 multi-target mini-SAM interceptors (`samFuse` 6 m, `samAir` 850); **Loiter** climbs to a 26 m CAP orbit scanning 160 m for aircraft/vehicles; **Braid** RMB fires a single straight 4× breaching shot; **Air burst** adds dark flak cloud + 24 shrapnel darts on LMB proximity kills and heavy overhead flak on RMB; **Delayed fuse** lodges onto aircraft fuselages before blowing them out of the sky; **Wide** expands the lock cone to 0.45 rad. Measured on Badlands against 10 live AI jets (Hornet, Harrier, Warthog, 74 m/s Raptor at 175–239 m, `tools/scripts/quiver-sam-bench.mjs`): plain Quiver 6/10 locks, 5/10 hits, 5/10 kills (0/2 Raptors); SAM 10/10 locks, 10/10 hits, 10/10 kills.
    The single round trades four separate marks for a wide ground blast. Cover still blocks the blast. An uncharged
    Delayed fuse delivers 980 over 16 m on the ground. Each uncharged MIRV interceptor gets about 187 over 5.4 m
    on ground impact. The full-size impact adds a pressure ring and a low report.
- *Bus (`bus`):* **MIRV bus (`quiverMirv`):** splits 16 m short of its mark (or 0.55 s dumb) into 3 children (5 overcharged) fanning 0.5 rad and converging (each flies straight for `lead` 0.14 s plus `ripple` 0.07 s per child before it turns in, both shortened in proportion when the bus splits closer than 16 m, down to 0.4 of them; `turnRate` 6.5, `share` 0.5 damage, `radius` ×0.72). A child fanned downward is flattened to no steeper than keeps it `clear` 1 m off the floor (one ray down from the split) over its straight run and the turn back in; the rest of its spread goes sideways. Measured 2026-12-02 on the test range, 4 locked missiles at one dummy 25 to 40 m off, 20 seeds: before, 3 to 5 of the 12 MIRV × Flechette children burst into the floor about 14 m short and the salvo put 0 to 11 darts into the dummy (none at all on one seed, one dart on two); after, all 12 burst 6.0 m from him and 40 to 65 darts land (5-child overcharged salvo: 20 bursts, all at 6.0 m). Stacks with every warhead (MIRV + Cluster drops child clusters, MIRV + Flechette throws child dart cones, etc.). A helix salvo's missiles never split, helix charge or none. The parent is ended before its children are made, so a full projectile pool recycles some other old round for them, never the parent mid-split. **Micro pod + MIRV** splits 10 m short (0.42 s dumb) into 3 tiny nano rockets (`size` 0.19, 4 when overcharged, capped at `maxNano` 72 active) sharing a 1.12× damage budget with cute sparkling two-tone pops (`hellfireBullet` scale 0.24, pitched-up `hellfirebullet_explode` + `30mmshell_explode`); Cluster/Flechette/Tandem/Fuse warheads scale down to nano size too.
- *Sights (`sight`):* **Wide seeker (`quiverWide`):** `cone` 0.3 rad, `paintEvery` 0.12 s. **Spotter paint (`quiverSpotter`):** painted targets glow through walls in amber-orange (`quiverSpotter.ts`, up to 24 active) and take +25% damage from every source for 5 s; synced in co-op via `loop` kind `spot`. A mark is a uid and a kind (`SPOT_ENEMY`, `SPOT_VEHICLE`: enemies and `vehicles.paintable` count uids separately), on the wire too (`spot` with `vk` for a vehicle). `EnemyManager.applyDamage` raises the hit and puts the caller's record back as it was (Chain Storm, the orbital burn, the nuke reuse one record); on a boss the bonus never takes a hit past the instakill cap (`spottedAmount`, `TUNING.autocannon.bossDamage` 900). A re-mark is told to the others only when their copy has under 1.5 s left, so a held micro pod does not eat the 30 a second loop allowance.
- *Motors (`motor`):* **Sprint motor (`quiverSprint`):** launch ×1.4, accel ×2, top speed ×1.45, turn ×1.45, weave ×0.3. **Loiter motor (`quiverLoiter`):** dumb shots climb to 20 m, orbit at 9 m radius for up to 6 s (max 16 flying), and dive on the first spotted enemy within 46 m. Climb and circle fly at `speed` 30 m/s (the brake also takes back the motor's push that frame) with `turn` 4 rad/s (a 7.5 m tightest circle; 3.2 could not hold 9 m at 30 m/s), and the climb is a rising turn onto the orbit, nose up by how far it still has to climb, so it levels off at the top. Under a ceiling (over the shooter or over the orbit 12 m ahead) with less than `least` 5 m of room it does not loiter and flies on as a plain missile, Top attack's rule. Sheet: `QFX_CASE=loiter` (fixed 2026-12-02: it had flown at the motor's 58 m/s top speed and climbed to about 40 m, circling about 18 m wide; now it peaks 20.1 m over the launch and circles 9.1 to 9.25 m round the anchor at 30, 60 and 144 fps, `quiverFixes.test.ts`). **Top attack (`quiverTop`):** climbs to 16 m above the mark (clamped 1.5 m below any ceiling; falls back to direct below 5 m) and tips over 5 m out to dive vertically.
- *Trigger (`trigger`):* **Overcharge (`quiverOvercharge`):** holding fire past full marks charges over 1.2 s (`HUD` amber bar + viewmodel capacitor strip) for ×1.6 damage / ×1.5 radius on plain rounds, or larger warhead/MIRV payloads (`charged()`).
- *Helix (`helix`):* **Braid charge (`quiverBraid`):** RMB helix converges into one breaching blast (`radius` 7.5 m, 130 damage per missile, `wreck` 900) plus a secondary 0.75× blast 3.2 m past the impact face through cover. Every missile carries the salvo's number (`QuiverRound.salvoId`) and size: whichever ends first (its point, a body, a wall, a near miss, its time running out) sets off the one blast for the salvo (`braidFirst`), the rest add sparks, so it still goes when the lead is recycled or runs out. Walls are broken as the Quiver's own source (`quiver`, a heavy explosive), not the B-1 bomb's. **Air burst (`quiverAirburst`):** RMB helix climbs and bursts 7 m above the aim point (clamped 0.8 m below ceilings), showering 14 downward shrapnel pellets per missile (`cone` 0.62 rad, `damage` 46, `reach` 16 m). Both scale each missile by `share` = 4 / the pod's helix count (`helixShare`: micro 8 → 0.5, six-tube 6 → 0.67), so a full Braid or Air burst salvo hits as hard (520 for the Braid) from any pod. The plain four-tube block fires each missile from its own corner whatever is left loaded; the pods space theirs evenly.
- *Flight and endings:* the motor pushes once a frame for every guided round (`Projectiles.accelerate`, before any steering), so a modded missile reaches top speed when its numbers say (plain 0.43 s, SAM 0.6 s) where some used to get the push twice. A near miss and a round whose time runs out end through `endQuiverRound`: every warhead and helix ending goes off as itself, never as a plain blast; the tandem jet then goes at the body it went off for.
- *Co-op sync:* `ProjectileSpec.quiver` crosses the wire as a 10-number compact array (since 2026-12-22: the place in the salvo and the hops left are the last two, and the flags carry the wire seeker and a Top attack still climbing; 7 and 8 still read). Before that, an 8-number one (`qv` in `remoteFire.ts`, `encodeQuiverWire`/`decodeQuiverWire` in `quiverRounds.ts`: warhead, motor, mirv, charge, flags, helix, salvo size, salvo number; a 7-number one still reads), so watchers simulate identical warhead FX, MIRV splits, helix endings, and delayed detonations; Spotter outlines sync via `loop` `spot`. A missile's mark crosses as `tg` with `tk` set when it is a vehicle's uid, and the watcher looks it up in `vehicles.paintable` (a scratch list, no allocation), else in `enemies.alive`. Proofs: `quiverMods.test.ts` (29 tests, including the MIRV × Flechette salvo on 20 seeds a run), `quiverFixes.test.ts` (24 tests: the review fixes of 2026-12-02 and the Loiter climb and orbit at 30, 60 and 144 fps), `src/world/destructionMaterials.test.ts` (bomblets against walls), `swarm.test.ts` (32 tests), `remoteFire.test.ts` (22 tests), `quiver-fx.mjs` (12 live FX motion sheets), `quiver-fix-sheets.mjs` (tandem, fuse, loiter sheets for `tools/sheet.mjs`), `quiver-sam-bench.mjs`, and `coop-fx-matrix.mjs` (`quiver-*`).
- *Side screen:* the launcher's lock panel (`viewmodels/models/quiver.ts` `readout`) reads the pod from the fitted mods wherever they are known, and only a clone with no fit at all from the magazine. The shop's studio clone shares that screen's canvas: `dressModel` (`viewmodels/rest.ts`) draws the dressed fit on it, and the rig draws its own again after (`restScreens`, and on a new fit, `fittedVersion`).
- *Tandem penetrator vs armour (2026-12-02):* the jet's amount on a vehicle stays `damage` × `vehicle` (340 × 2.2 = 748 full size, × `samMult` 1.25 on a SAM, × up to 1.2 overcharged); on armour `directDamage` (`src/enemies/vehicles/armour.ts`, `source === 'quiver_tandem'`) skips the 300 shaped-charge clamp and counts it `TANDEM_ARMOUR_GAIN` 1.5 times (1122), at most `TANDEM_ARMOUR_MOST` 1600, the part's own scale only when above 1 (tracks count full). `src/net/authority.ts` cuts a guest's `quiver_tandem` vehicle claim to 1600 (the host then runs the same `directDamage`), so solo and co-op behave identically. A single full-size Quiver Tandem direct hit destroys the 1000 HP Tank on hull, turret, tracks or engine and the 620 HP Chopper; soft-skins (Humvee 520, Truck 680) already went in one. Shares on a 1000 HP tank: MIRV child ×0.5 = 561 (2 hits), Micro ×0.25 = 281 (4), Micro + MIRV nano ×0.125 = 140 (8). Bosses and sites that take vehicle hits as they come (Rival Frame, Old Mother's parts, facilities, AI jets: `VehicleSystem` extras) get the plain 748, as before this change; enemy bosses keep `bossHit()` and the jet's `boss` 520. `detonateTandem` evaluates vehicle hits before the precursor blast, checks solid hits even when overcharge pierces thin walls/roof gunners, always strikes `struckEnemy` first even flush against a wall (`jetLen === 0`), and uses a dedicated `_wallNormal` scratch vector.
- *Full Quiver combo matrix (all 7 slots stack cleanly; `quiverResolved` returns `{ ...fit }`):*

| Combo | Behaviour |
|---|---|
| **SAM + Top attack** | Ground targets (tanks, vehicles, sites, soldiers): climbs to 20 m (ceiling-clamped) and dives vertically at SAM speed with lead. Aircraft: keeps PN lead pursuit + 9 m proximity fuse. |
| **SAM + MIRV** | Splits 28 m out into 3 (5 overcharged) mini-SAM interceptors (`size` 0.72, `samFuse` 6 m, `samAir` 850) distributed across distinct live targets ahead. |
| **SAM + Loiter** | Dumb shots climb to a 26 m CAP orbit (12 m radius, 42 m/s), scanning 160 m for aircraft (hands off to SAM PN) then vehicles and ground troops. |
| **SAM + Braid (RMB)** | Single straight heavy breaching shot (`share` 4×, `radius` 0) delivering the full 4-tube breach blast + far-side blast through cover. |
| **SAM + Air burst** | LMB vs aircraft: dark flak cloud + 24 flak shrapnel darts on proximity trigger (ground warheads still fire on ground hits). RMB: single heavy overhead flak burst (24 darts × 48 dmg). |
| **SAM + Delayed fuse** | Latches onto aircraft fuselage (`lodgeAir = true`), burns with roaring sparks/smoke while riding it, then detonates for 1600 air blast. In co-op a watcher's copy takes hold of the nearest live aircraft within `COSMETIC_AIR_CATCH` 14 m of the shooter's lodge point (`lodgeCosmeticFuse`) and rides it too. |
| **SAM + Tandem / Cluster / Flechette** | Proximity kills on aircraft also fire the warhead at the target; ground hits deliver full SAM-scaled warheads (`samMult` 1.25× tandem, 11–15 cluster bomblets, 26–40 flechette darts). |
| **SAM + Wide** | Expands SAM lock cone from 0.30 to 0.45 rad. |
| **Micro + MIRV** | Easter egg: each micro missile splits 10 m out into 3 (4 overcharged) tiny nano rockets (`size` 0.19, `maxNano` 72) sharing 1.12× damage with sparkling gold/pink pops and pitched-up audio. |
| **Micro + Overcharge** | Holding LMB ramps thermal charge 0→1 over 1.2 s: +20% cadence, `hellfire` trail (> 0.45), bigger warheads/4-nano splits. |
| **Micro + Top / Loiter / Sprint** | Universal speed-scaled Top attack dive turn (`spd / 5.5`) prevents high-speed micro overshoot; Loiter & Sprint compose cleanly. |
| **Cluster + Top / Loiter** | Steep vertical approach (`_v2.y < -0.65`) switches `bombletCarpet` to `circular: true` overhead shower; standoff scales with Micro/Nano carpet length. |
| **Flechette + Top / Loiter** | Rains a tight severing dart cone straight down from overhead. |
| **Braid / Air burst + Cluster / Flechette** | Standoff fuze waits for helix convergence so braided salvos never burst prematurely mid-spiral. |

**The Quiver's second batch** (2026-12-22, owner: "add a ton new mods", "make sure every combo does something", "whatever your ammo is it does the jumbo version of that"). Numbers in `quiverMods.ts`; bursts and right-click endings in `quiverEndings.ts`; what lasts longer than a frame in `quiverFields.ts` (one pool of 64, stepped by `Projectiles.update`); flight in `quiverRounds.ts`; geometry in `viewmodels/models/quiverParts2.ts`. Tests: `quiverEndings.test.ts` (every warhead by every helix charge by every pod, no two endings alike, a watcher's copy hurts nobody) and `quiverCombos.property.test.ts` (random full fits; ten thousand were run once).

- *Warheads (`ammo`):* **Thermobaric** (`thermoRocket`, 6 m, 105, a travelling wall of air), **Napalm** (3 burning pools, everyone within 3 m alight for 6 s), **Arc** (60 over 2.6 m, then 85 down a chain of 4 men 7.5 m apart, each dazed 1.3 s), **Cryo** (everyone within 4.2 m frozen 3.2 s: a frozen man takes three times the damage and shatters), **Gravity** (0.7 s of pull over 6.5 m, then a 150 pop; the Lance's implosion pool in a warm colour, `ImplosionParams.warm`), **Acid** (goes through plates, leaves an acid pool).
- *Motors (`motor`):* **Ground runner** (0.9 m over the floor, over cover it can clear, up at the mark from 5 m out; its endings kick upward and its Air burst goes off waist high, 1.5 m), **Ram motor** (through 2 men who are not its mark, SAM 4, micro 1; a boss, a machine or a shield stops it).
- *Seekers (`sight`):* **Wire guidance** (a missile with no mark steers for the crosshair, `QUIVER_WIRE` in `laser.ts`; a right click's braid bends after it too), **Ground radar** (marks through walls to 45 m). Wide and radar also take the man nearest the crosshair as a right click's point.
- *Bus:* **Chain bus** (a missile that has gone off throws a smaller one at the nearest other man, 2 hops, SAM 4, micro 1; hops are rounds of their own on the wire). *Trigger:* **Salvo link** (every tube on one frame; a right click goes as two halves 0.42 s apart; a micro pod fires pairs). *`mag`:* **Loader's assistant** (62 % of any pod's reload). *`stock`:* **Scorch vent** (6.5 m of flame behind the shoulder, 48 a missile), **Kicker vent** (2.9 m/s the other way a missile, off the ground a jump when aimed down).
- *Right-click endings (`helix`), new:* **Cordon** (`quiverRing`: opens to 4.6 m round the point in 0.3 s and goes off inward together), **Procession** (`quiverLine`: each missile 3.4 m further on; along the wall when there is one in the way).
- *The other mods on a right click, which used to do nothing there:* a MIRV bus gives each tube a second, smaller strand (0.62 of a share each); Overcharge holds the salvo until the button comes up (up to 1.6 times); Top attack climbs 15 m and comes straight down; Loiter circles over the point up to 6 s until somebody is within 6.5 m.
- *A strand that strikes something more than 6 m short of its point* goes off as the one missile it is (`fellShort`) and leaves the salvo's one storm, snow or pull to the first that gets there. A Braid still goes wherever its first missile ends.

| Warhead | Air burst | Braid | Cordon | Procession |
|---|---|---|---|---|
| plain | shrapnel down | breach and a second blast beyond | four blasts inward | a blast a step |
| Cluster | an umbrella of bomblets, 13 m across | breach, bomblets thrown through the hole | carpets inward | a strip across at each step |
| Tandem | NLAW: each picks a hull or a man under it and fires its jet down through the top of him, one after another | one jet 36 m long through 4 walls and 12 bodies | jets crossing in the middle | jets stitched down and forward |
| Delayed fuse | darts: down into men or the floor, burn, blow | a drill that grinds through for 0.95 s and goes off beyond | thrown inward, lodge | stood in the floor, go off in turn |
| Flechette | 46 darts a missile straight down | a storm of darts through the hole | crossfire | the first ahead, then broadsides |
| Thermobaric | immediate blast through cover | breach and blast behind it on the same frame | walls of air meeting | a wave a step |
| Napalm | rain of fire | a tongue of fire 19 m down the line | a wall of fire round them | a burning strip |
| Arc | a storm cloud, 20 bolts | the whole charge down a chain of 12, three times | a live fence for 2.6 s | pylons with the line strung between |
| Cryo | freeze, then hail | freeze 9 m, shatter 0.75 s later | freeze inward, shatter in the middle | ice up out of the floor, broken in order |
| Gravity | hoists everyone off the floor into it | everything in 12.5 m into one knot | pulled every way at once, torn | handed on down the line |
| Acid | acid rain | both sides of the wall | a moat | a trail |

- *The SAM is the jumbo of each.* Plain and fuse use the mega-blast fireball and dome. Thermobaric heads detonate on impact for 1700 over 25 m through cover. Burning fuel starts falling after 0.25 s and the backdraft pulls bodies in after 0.55 s. Cordon and Procession keep their firing order, with no ignition delay on any charge. Other heads use `jumboShock` in their own colour. Cluster gets 36 bomblets, Flechette 130 darts and Tandem a 32 m jet through 9 bodies.
- *Found and fixed on the way (all live before):* MIRV + Sprint missed with the whole salvo about one time in four (children too fast for their turn, now `topSpeed / 7.2`); a Delayed fuse lodged in a floor or wall went off inside the surface and hurt nobody; a travelling wave forgot `ignoresCover`.
- *Pictures:* `tools/scripts/quiver-endings.mjs` (a sheet of any fit), `quiver-looks.mjs` (the parts), `quiver-cost.mjs` (frame times). Co-op: 22 `quiver-*` rows in `coop-fx-matrix.mjs`.

**The Rocket's laser.** `laser: true` in its row, no `ads` (docs/proposals/weapons-update.md section 4). Right click toggles the sight (`rocket_laser`, a click at 1.15 on, 0.85 off) and the HUD's name reads `ROCKET · LASER`. While it is up and the launcher is in hand, `Weapons.updateLaser` puts the dot where the crosshair meets the first wall or body, out to `TUNING.rocket.laserRange` (400 m), into `ROCKET_LASER.at` (`src/weapons/laser.ts`), and draws a thin red `laser` beam from the muzzle to it and a dot. Every rocket the Rocket fires is `wired`: while `ROCKET_LASER.on` it turns toward the dot as it is now at `laserTurn` (2.4 rad/s, a 17 m circle at 40 m/s), so it arcs onto a moved aim rather than snapping, HL2's wire guidance; the AC-130's glide bomb is the same idea with a lerp. `on` is cleared at the top of every frame and set only on a frame the launcher is up with its sight on, so switching off, a switch, a holster or a death leaves rockets in flight on the line they had, and putting the sight back up picks them up again. The toggle itself is kept across a switch and cleared by a reset. Laser off is the old dumbfire.

**The 105mm Howitzer.** Shoulder-fired recoilless field artillery on key 3 (`base: 'rocket'`, `mode: 'semi'`, `round: 'shell'`). Single-shot breech (`magSize` 1, `reserve` 8, `maxReserve` 16, `reloadTime` 2.35 s, `drawTime` 0.36 s), zero spread, side artillery optic ADS (`ads: { zoom: 0.42, time: 0.22 }`), and `slow: 0.72` handling. `Weapons.shootHowitzer` fires a 195 m/s, 6.5 m/s² gravity `shell` with `trail: 'howitzer'`, 580 direct damage (`gib: true`, `severMult` 3.5, `force` 180) and a `finisher`-class blast of 680 over 13.5 m (`blastScale` 1.65, `blastShake` 0.85, `selfDamage` 0.25, `playerPush` 18), accompanied by muzzle shockwave/vapor rings, sparks, flash light, rear venturi `backblast`, brass `'cannon'` casing ejection, and a 6.5 m/s shoulder shove (`groundPush` 0.55). Breaches Tier-3 reinforced concrete (`DESTRUCTION_SOURCE_MULT.howitzer` 8.0, `SOURCE_MULT.howitzer` 4.0). Sold in Procurement (`price: 2800`, `wave: 8` in Crucible / wave 4 in Outpost Defense) and available in the Weapons Lab and weapon caches; intentionally excluded from Mission 1 and Mission 2 loadouts.

**The Thresher.** `mode: 'auto'` with `pellets` 4, so it is a scatter gun with the point-blank rule and the pellet perks like the pump. `climb` moves the aim itself, up 0.011 rad and up to 0.0035 to a side a shell, and does not spring back, so a held burst walks up for the player to pull down; `kick` springs back on top as for every gun. `?climb=0` takes the climb out. Its `force` is 16, the least that clears `BLAST.pointBlankForce` (100) once the point-blank rule has multiplied it, so a trunk kill up close can tear a body in two as the pump's can. Its gore and reactions are the pump's through the pellet type, with nothing added in `src/gore` or `src/enemies`.

**The Deuce.** `mode: 'semi'`, `magSize` 2, `pellets` 8, so it is a scatter gun with the pump's point-blank rule and pellet perks. A left click fires the loaded barrel, right then left (`Weapons.shootGun` asks the viewmodel for `muzzle` or `muzzle1` by the shells left). A right click is `altBoth`: with both loaded it takes both shells and fires 16 pellets in one pull, half from each barrel with a flash at each, recoil, kick, shake and FOV punch times 1.8, and shoves the player back at 4.5 m/s along the aim (0.6 of it along the floor on the ground, all of it in the air, the autocannon's rule through `shoveBack`). With one loaded it fires that one; empty, it reloads. Its sound is played a second time 22 ms after the first at 0.95 pitch, so both barrels are heard as two triggers. `casing` is null: the empties come out by hand on the break-open. `falloff` 9 to 26 m, down to 0.3: a room gun.

**The Gimlet** (2026-11-15, docs/proposals/weapons-update.md section 11). A plain `auto` row with `ads`, `climb` and `select`, on key 1
between the SMG and the Harrow (the key steps SMG, Gimlet, Harrow). Its stats against its neighbours:

| | SMG | Gimlet | Harrow |
|---|---|---|---|
| Damage | 25 | 40 | 60 |
| Rate | 800 a minute | 800 | 600 |
| Damage a second | 333 | 533 | 600 |
| Magazine, reload | 30, 1.0 s | 30, 1.02 s | 24, 1.35 s |
| Reach | half from 80 m (35 to 80) | 0.75 from 140 m (60 to 140) | full at any range |
| Through | nothing | nothing | a body or 0.5 m of cover |
| Kick, climb | 0.0016, none | 0.0034, 0.0022 a round | 0.0058, none |
| Sight | irons, 0.35 | ACOG 4x (0.69), or red dot 2x (0.4), or irons 0.35 | irons 0.4; red dot or ACOG mods |

The owner asked for more damage than the SMG and a little less than the Harrow at 800 to 900 a minute. The Harrow's 2026-11-16 tune
raises it from 417 to 600 DPS, above the Gimlet's 533; the Harrow keeps its reach, its penetration, its limbs and its armour class (`medium`; the Gimlet's 40 is a light
round to a plate). Spread is 0 on every rifle here, so what wins at range is the falloff and the optic, not a cone. **R** (`select`):
a press shorter than `hold` (0.3 s) reloads on its release; held to 0.3 s it switches and plays `fire_select` with the mode called
under the crosshair (`hud.callout`) and worn on the HUD's name. With no launcher it steps the selector (`select.modes`, kept per
gun in `Weapons.selector`, 2026-11-16, the owner): full auto, bursts of three (`updateBurst`: a pull fires three at the row's rate,
letting go does not cut it short, then 0.22 s), semi (one round a pull, `updateSemi`), and back to auto (`AUTO`, `BURST`, `SEMI`;
the click a step higher each mode from auto). With the launcher fitted it raises and lowers it instead (`LAUNCHER`, `RIFLE`), and
the rifle is full auto: fitting the launcher or taking it off puts the selector back on auto. A hold during a reload is ignored.
**The launcher** (`gimletGl`, M203-style) is a second magazine on the gun (`Weapons.glSlot`, the `LAUNCHER` row in data.ts, not in
WEAPONS): one round, 6 in reserve (12 at most), a 1.6 s reload by hand, 0.25 s to bring it to bear. While it is up the trigger, R and
`ammo()` with no id are its (the HUD counts grenades). With the Heat Shield fitted, the side leaf unfolds and ADS uses it
at 0.78× FOV with a 0.21 s raise. Otherwise the launcher fires from the hip. Its round is `TUNING.launcher`: a `shell` projectile at 55 m/s
falling at 9.8, so a flat shot lands about 30 m out, that strikes a man for 60 and goes off on contact as a hand grenade's blast,
5.5 m and 170 (`kind: 'grenade'`, so its self-damage rules too; there is no arming distance). The last grenade gone puts the rifle
back; raising it with none says `NO GRENADES`. Ammo pickups, the wave floor and refills reach it. `src/weapons/gimlet.test.ts`.

**The Ultramag.** A plain `semi` row with `ads`: 150 a round, `armour: 'medium'` like the Judge (a plate stops it and is wrecked), `force` 120. In `src/enemies/reactions.ts` a hit's shock is its push over the body's mass plus its share of health, so 120 N·s on an 85 kg man is 1.4 of shock before the damage, past a Trooper's stagger (0.75) on any hit and into his fall (1.7) on many; the Judge's 40 is 0.47. The same number is the impulse on the ragdoll when it kills. Its wound is the Judge's with a bigger exit (`BITES` in `src/gore/wounds.ts`).

**The Ultramag's mods** (2026-11-16, `src/weapons/mods.ts`, the looks in its viewmodel): four, in four slots, so all four
stack, and a kind of round on top. `ultramagCan` (600): a square suppressor, `muzzle: 'suppressed'` and the owner's
`ultramag_suppressed_shot`; its top sits under the sight line, so the irons read over it. `ultramagDot` (500, `slot: 'sight'`):
a reflex sight on the slide ahead of the rear sight, riding the slide; aimed it is level with the eye 0.14 m behind its dot,
the window about 10 degrees wide, and the irons' rear dots go dark. `ultramagLam` (900, wave 4): a laser module under the dust
cover, `interval` 0.36 to 0.288 s (a quarter more shots a second, still one a click); the slide's cycle is home by 0.245 s.
`ultramagMag` (500): 11 rounds, not 7, `reloadTime` 1.4 s, a sleeve and a second pad under the stock pad. It needs
`Weapons.fitMod` to carry a fitted row's `magSize` onto the slot's ammo. `src/weapons/ultramagmods.test.ts` holds them.

**The Ultramag's later mods** (`src/weapons/mods.ts`; how each looks is in docs/notes/viewmodels.md, "The Ultramag's mods on the gun"):

- `ultramagComp`, Compensator (850, wave 6, `slot: 'muzzle'`, so it and the can take each other off): `COMP`, 15% more shots a
  minute (0.36 to 0.313 s) and 0.45 of the kick and of the muzzle flip.
- `ultramagSlide`, Lightened slide (800, wave 4, `slot: 'barrel'`): `ULTRAMAG_SLIDE`, 28% more shots a minute (0.36 to 0.281 s),
  and the slide runs its cycle in 0.56 of the time, so it is home inside that.
- `ultramagTrigger`, Hair trigger (650, wave 3, `slot: 'trigger'`): `ULTRAMAG_TRIGGER`, 25% more shots a minute (0.36 to 0.288 s)
  and a shorter pull. Slide, trigger, compensator and laser module all stack: 0.36 / 1.28 / 1.25 / 1.15 / 1.25 = 0.157 s.
- `ultramagHyper`, Hyper Mag Rebarrel (1,750, wave 8, `slot: 'barrel'`, so it takes the lightened slide off and the slide takes
  it off): the hand cannon (2026-12-01; its upper is the Twin Tail, 2026-12-02, `docs/notes/viewmodels.md`). Damage x1.55 (150 to 233), the wait between shots x1.45 (0.36 to 0.522 s), `armour:
  'heavy'`, 0.5 m more penetration (none with HP), `force` 560 with `ragdollTorque` 2.4 (the throw and the twist of the body it
  kills), `severMult` 3.2, `gib` 0.08, `impactScale` 2.3, a cannon's casing, its own report (`ultramag_hyper_shot`), recoil 2.15,
  kick 0.072, shake 0.068, FOV punch 4.8, and a real climb of 0.042 rad a shot. Its flash is `hypermag`.

*The Hyper Mag's flash* (`src/fx/recipes/muzzle.ts`, `HYPER_FLASH`). The first build's hid the target (owner's playtest,
2026-12-01): a 0.56 m star with four 1.35 m tongues for 0.06 s, three rings out to 0.54 m over 0.145 s, a second 0.4 m star to
0.1 s, 18 sparks and a 0.34 m wisp of smoke that grew to 1.1 m. Now a 0.17 m star with two 0.4 m tongues for 0.03 s, one fire
ring that opens to 0.115 m in 0.07 s with a hotter one inside it (0.069 m, 0.049 s), 6 sparks and a 0.06 m wisp; the light is
11 at 14 m for 0.07 s. (In the hands every size is about halved again, as every gun's flash is: the view model's scale.)
Measured on a shot at a Trooper 7 m off at 1440 x 900 (`tools/scripts/ultramag-hyper-flash.mjs` under `tools/sheet.mjs`): fire
covered up to 6.0% of the screen and was there for 144 ms; now up to 0.5%, gone by 96 ms, and the hit on him shows a
frame after the flash starts (0.6% and gone by 64 ms with the compensator).

*With the compensator* the gun's row says `muzzle: 'hypercomp'` (the compensator's `adjust` swaps it in when the flash it
finds is `hypermag`; on the stock gun and with the lightened slide it changes no flash). No ring: a 0.11 m star and one 0.2 m
tongue at the bore, and eight tongues out of the compensator's ports (`HYPER_FLASH.jet`) for 0.045 s. At each of its two
chambers (0.025 and 0.052 m behind the muzzle point) one leaves each flank (0.26 m; the chamber nearer the muzzle 0.8 of
that) and two leave the top in a V, 35 degrees either side of straight up (0.19 m), so the sight line between them stays
clear. With the can it is `suppressed`, as on the stock gun: the can's flash and report win, the Hyper Mag's hit stays.

*What fits with it.* Every Ultramag mod but the lightened slide: either muzzle or none, a kind of round, the second gun or
the shield, the magwell, the hair trigger, and the sight, laser, light and long magazine on or off, 2,304 sets in all.
`ultramagmods.test.ts` fits every one in the hands and checks a click puts a round out of the gun, and that the Hyper Mag
with the compensator empties a magazine, reloads and fires again; `tools/scripts/ultramag-hyper-live.mjs` does ten of them in
the real game, hip and aimed, across a reload and a weapon switch. The owner reported (2026-12-01) that adding the compensator
to the Hyper Mag left the gun unable to fire. It could not be reproduced on that build: the rows, the hands and the real game
all fired with both fitted. The tests above are there to hold it.

*The Heat Slug* (`src/fx/recipes/heatSlug.ts`, `src/fx/layers/shimmer.ts`, 2026-12-02). With `ultramagHyper` fitted, the
round swaps its `heavy` tracer for a Heat Slug so the air does the talking without a big bullet: a short, fast, white-hot core
with a thin warm-orange rim (6 m long at 700 m/s, 0.014 m wide — a third the length and twice the speed of `heavy`), plus a
1.3 m ember glow for the shooter's eye. Behind it a thin heat-haze refraction wake (0.095 m half-width, lingering 0.36 s and
fading from the muzzle forward) bends the scene through the shimmer layer's pooled wake bank (`WAKE_CAP` 256, `SHOT_RECORDS`
16), punctuated every 2.5 m by faint expanding pressure rings (0.24 m, 0.18 s, up to 12 per shot) and a small 0.36 m, 0.13 s
impact shimmer thump that leaves the target and gore unobstructed (ragdoll knockback untouched). With `ultramagComp` the tracer
becomes `heatSlugComp`: the wake opens as a symmetric V from `HYPER_FLASH.jet`'s compensator ports and closes into one line at
2.8 m. With `ultramagCan` it becomes `heatGhost`: no slug core or ember light at all, only the refraction wake and impact
thump ("ghost round"). Stock Ultramag, `ultramagSlide`, `ultramagTrigger`, and bare `ultramagComp` / `ultramagCan` keep their
existing tracers; no spread changes. Measured on a 7 m Trooper shot at 1440 x 900 dpr 2 (single-frame shimmer/tracer toggle):
the Heat Slug itself peaks at 0.21% of the screen hip bare (0.35% comp, 0.17% can) and 1.11% aimed bare on the +16 ms frame
(0.02% by +32 ms; 0.42% aimed comp, 0.06% aimed can), with the target and blood clearly visible on the frame after the shot.
`src/fx/recipes/heatSlug.test.ts` holds tracer selection across all mod sets, ring spacing, and pool caps.

*In co-op* a friend's shot is drawn from their fitted row, so a watcher sees the full side-on wavy wake, pressure rings, and
impact thump as well as the compensator V (`REMOTE_MODS.ultramagComp`) and suppressor ghost round (`REMOTE_MODS.ultramagCan`;
`watch.test.ts` holds the remote row); the browser cases are `ultramag-hyper`, `ultramag-hyper-comp`, and
`ultramag-hyper-can` in `tools/scripts/coop-fx-matrix.mjs`.

**The Autoraffica** (2026-11-15, docs/proposals/weapons-update.md section 14). A machine pistol with its suppressor built in. `mode: 'semi'` with `pullBurst` (`{ rounds: 3, recover: 0.3 }`): a pull fires three at the row's `interval` (0.05 s, so 1200 a minute in the burst) through `Weapons.updateBurst`, the Gimlet's, and letting go does not cut it short; holding the trigger is one pull. Then 0.3 s before the next, so a burst every 0.4 s: 7.5 rounds and 180 damage a second to the body at the fastest clicking, 540 to the head. 24 a round, headshots times 3, `falloff` 30 to 65 m to half, no limbs, `armour` unset (light: a plate stops it). A real climb of 0.002 a round, a third of a degree a burst. `muzzle: 'suppressed'` and the owner's suppressed shot (`autoraffica_shot`), so it is quiet always, and no mod of its own touches its report or flash; its mods are AP and HP rounds (`autorafficaAp`, `autorafficaHp`, through mods.ts `rounds()` like every pistol's) and the extended magazine (`autorafficaMag`, 2026-11-16: 30 rounds where it holds 21, reload 1.1 s to 1.25 s; the Crucible's 800 after wave 4). A mod that changes `magSize` resizes the gun's magazine in `Weapons.fitMod`: rounds over the new size go back to the reserve, and a reload fills the bigger one. ADS on right click (0.34, 0.16 s).

*Smart aim* (`smart` in the row, the rules `src/weapons/smartaim.ts`, the world side `Weapons.headNear` and `headSeen`, which the Judge's `fanLook` now uses too). R works as the Gimlet's: held `hold` (0.3 s) it switches the smart aim on or off (`fire_select`, callout `SMART` or `BURST`); a shorter press reloads. It is a toggle, not a hold, so the left hand stays free for moving: the owner can ask for a hold. It stays on across a switch away and back, and is off at a new run. While it is on, every frame:
- *Acquire:* the head nearest the crosshair inside `cone` (0.14 rad, 8 degrees: about 1.4 m at 10 m), within `range` (70 m), with no world geometry between the eye and the head (the Judge's line-of-sight test, `CG.World`), takes the lock (`judge_fan_lock` at 1.7).
- *Fire* (2026-11-16, the owner): with smart aim on, the trigger is `updateSmartFire`. While a head is locked a held trigger is full auto at the smart aim's `interval` (0.075 s, 800 a minute), each round into the locked head, the lock handing on to the next head in the circle as each man dies, and it stops by itself when no head is left in the circle, the trigger still down. With no lock it is semi-auto: one round a pull, down the crosshair. With smart aim off the trigger is the three-round burst. The HUD's name wears `BURST`, `SMART`, or `SMART · LOCK` while a head is locked (after AP or HP).
- *Hold:* the lock stays on its man while he lives, his head stays in sight and inside `keep` (1.25) times the circle, so he does not flicker on the edge. Out of sight or out of the circle it lasts `grace` (0.2 s) more, for a man passing a pillar mid-burst. It never jumps to a nearer head while it holds.
- *Let go:* after `track` (2 s) on one man the lock lets him go and he is passed over for `rest` (0.6 s): it moves to anyone else in the circle, or back to the plain crosshair, and takes him again after if he is still the one. So it tracks "for a moment", not for ever.
- *Switch:* a man who dies hands the lock on in the same frame to the next head in the circle, so a held trigger carries on to the next man.
- *Shots:* while locked every round is `Combat.fireAtHead` (the Judge's fanned shot): straight into his head with a tracer from the muzzle; cover or another man in the line at that moment takes it instead. Unlocked, rounds go down the crosshair as any gun's. A locked round does not carry AP's extra body.
- *HUD* (`ui/hud/crosshair.ts`, `updateSmart`): a circle the size of `cone` at the camera's FOV, with four ticks, round the reticle; locked, the reticle swings onto the head's screen point (a damp at 34 a second, so a snap in about 0.08 s), follows it and goes red with the circle; let go, it swings back. Aimed down sights the reticle stays while the smart aim is on, since it is the lock.
- *Viewmodel:* the rig eases `weapons.smartAim` into `Anim.smart`, `lock`, `lockYaw` and `lockPitch` (the head's bearing in the camera's frame); the clip turns the gun by the head's bearing and brings it 1.2 cm in and 6 mm up, so it is seen to aim itself. The slots in its rear sight and the visor in its grille light with the smart aim and pulse while it holds a head; switched off, he twirls it once back into his grip (docs/notes/viewmodels.md).

`src/weapons/autoraffica.test.ts`: the burst, a dry burst cut short, the R hold and tap, the nearest head in the circle and the rounds into it, a head outside the circle, no lock through a wall, holding against a nearer head and handing on when he dies mid-burst, the track time and rest, the grace, and off with another gun.

**The Judge's fanning** (2026-11-15, docs/proposals/weapons-update.md section 5; redesigned by the owner the same day: paint while charging, stacked locks, a dump on release). `altFan` in its row, so no `ads`: right click is the fan. The rules are `src/weapons/fan.ts`, the world side `Weapons.updateFan`. Hold right click and a bar fills every `perBar` (0.4 s), up to `bars` (3) and never past the rounds in the cylinder (`judge_fan_tick` each, 0.14 higher a bar, and `judge_fan_tension` under the hold, a step higher each bar). While it is held the crosshair paints: the head nearest the crosshair within `cone` (0.07 rad, about 1.4 m at 20 m), out to `range` (90 m), with nothing solid between, takes a lock as soon as a bar is free for it (`judge_fan_lock`); held on the same man `stack` (0.35 s) longer he takes another, so a full charge held on one man is three locks on him. Locks never outnumber the bars. The HUD's lock brackets (`ui/hud/locks.ts`, the Quiver's) sit on each locked head, follow it and count the stack (x2, x3); the bar is a short amber one in three under the crosshair. A man who dies gives his locks back. Let go and the hammer is fanned at once, a shot a charged bar, `gap` (0.1 s) apart, the first on the release frame: the locks first, in the order painted, then each bar with no lock down the crosshair with the gun's own cone (the Judge has none), the price of charge not spent on anyone. So a release with no lock dumps every charged round where the crosshair is. A locked shot is `Combat.fireAtHead`: straight into his head (120, times 2.5 for the head, so 300) with a tracer from the muzzle, sure to land while nothing is in the way, his own arms included; a wall or another man in the line at that moment takes it instead. With at least one lock the world slows to `slow` (0.5) from the release to the last shot (`GameTime.pushScale('judgeFan', 0.5, 0.05 s in, 0.15 s out)`, the clock's keyed requests, so it never stacks with another slow motion, the strongest wins, and it is popped on every way the fan ends: the last shot, a switch, a reload, a holster). The player's clock is not slowed, so the shots and the hand stay quick. A blind dump runs at normal speed. Each fanned shot kicks at 0.6 of a normal Judge shot (`FAN_KICK`), so three in 0.2 s do not throw the gun out of the view. `recover` (0.35 s) after the last shot before the next. The view is never moved: the tracers show where each round went. The off hand leaves the grip for the top strap from the press to the last slap (`fanHold`) and sweeps back over the hammer on each shot (`fanSlap`), which comes back at once. Perks that act inside `fireRay` (Hellfire, Shock, Ricochet) do not ride a locked shot that lands. A reload waits for the fan to finish; a reload started while charging, a switch or a holster lets the fan go with nothing fired. `src/weapons/fan.test.ts` holds the rules.

**The Lance.** `mode: 'charge'`; the rules are `lance.ts` and the numbers `TUNING.lance`. `?lance=old` brings back the gun from before, fired by `Weapons.updateCharge` as it was, with its old row.

*The overhaul (2026-11-15, plan section 1).* Right click toggles two modes (`Lance.mode`, shown on the HUD's weapon name and the charge bar, and as the gun's glow: blue for the beam, green for the ball, through `LANCE_LOOK`). In both a press let go short of full is the tap and a full charge (1.3 s after the 0.1 s tap window, was 1 s) the big shot (`shotFor`). The stages are gone: `marks` (0.3, 0.65) are only the ticks and capacitors on the way to full. Beam mode taps `rail`, the old full beam (1000 a body, through 31 bodies and 2 walls, a plasma burst at each, 3 of the cell; a ball when the cell holds less). Its full charge is `beam`: 1 s of sustained beam down the aim, stopping at the first wall, striking every body within 0.45 m of the line at 3000 a second in 0.05 s ticks through `Combat.strike` (`fire`, armour-piercing, quiet), setting survivors burning for 6 s, shoving the player back at 4.5 m/s², shaking the camera, and paying its 6 cells as it goes. It runs on the world clock and is drawn as two ribbons turned to the eye (a white-hot core in a blue corona, the Orbital Lance's pulses), 2.2 times as thick as it leaves the gun and narrowing to 0.12 by its end (`beamGirth`). Since 2026-11-16 (owner: a massive beam) it is drawn twice as wide, `width` 0.8 and `sheath` 1.2 where they were 0.4 and 0.6; what it strikes (`radius` 0.45, plus the 0.35 a body is given) is as it was, about the core's half-width as it leaves. Ball mode taps the old plasma ball and its full charge is `giant`: a 1.4 m ball at 15 m/s that goes off on the first wall or body it touches, or after 6 s, in a `plasma` blast of 10 m and 900 at the centre. A switch, reload, melee, pause or death ends a beam (paid in full); a giant ball flies on. Kills by the beam and the giant ball are vaporized: `DamageInfo.vaporize` (and `ExplosionSpec.vaporize`, copied through `Combat`) sends the kill to `Gore.vaporize` in `src/enemies/damage.ts`, where the body sags limp for 0.14 s, then floats up on a twentieth of gravity turned upward, turning slowly, glowing blue-white and burning away from the edges (`setBurn` past 1 is the dissolve in `characters/material.ts`) over 1.6 to 2.3 s, and is gone. Ten at once (`VaporTuning.max`), never frozen by the ragdoll budget; past that a body is ash on the spot. The charge-up pulls slivers and arcs into the muzzle (`fx.inhale`), shakes the gun harder as the cube of the charge and the camera with it.

*What was wrong with it.* A tap did nothing: under 22% charge the release was a fizzle, so the gun had no quick shot at all. A press made during the wait after a shot was thrown away, held or not. A full charge was 420 damage for 0.85 s of hold, beside a Sabot that does 600 on a click, through armour, 2.2 times a second. The cell held four shots and a weak shot cost the same as a full one. The charge was a bar and a hum: its rising sound was 1.6 s long under a 0.85 s charge and was never stopped, nothing changed in steps, the view did not move. At the far end there was a thin line and, with two kills or more, a hit-stop.

| Let go | Fires | Of the cell's 12 | Damage | Goes through | A burst at each body |
|---|---|---|---|---|---|
| before 0.4 s | a plasma ball, 80 m/s | 1 | 60 on what it hits, 40 over 2.2 m | nothing | its own splash |
| from 0.4 s (30%) | beam I | 2 | 200 | 1 body | 1.8 m, 60 |
| from 0.75 s (65%) | beam II | 2 | 450 | 4 bodies | 2.2 m, 100 |
| from 1.1 s (full) | beam III | 3 | 1000 | 31 bodies, 2 walls of 1.6 m, plates and shields | 2.8 m, 160 |

- *The trigger & modes.* The press comes from the same buffer the semi-autos use (`takePress`), and only once the wait after the last shot is over. Holding **R** (`TUNING.lance.modeHold`, 0.3 s) toggles between Beam mode (cyan) and Ball mode (green); tapping R reloads; RMB is free for ADS when `lanceScope` is fitted. In Beam mode, a tap fires the rail shot (2 walls, 1.6 m, plasma burst chain) and a full charge (1.3 s stock) fires a sustained beam lasting **2.0 s** (`TUNING.lance.beam.seconds`, doubled from 1.0 s) that continuously damages, burns, and vaporizes anything inside its cylinder. In Ball mode, a tap fires a plasma ball and a full charge fires a giant plasma ball. Anything that ends a loop ends a charge without a shot (`Weapons.endContinuous` → `lance.cancel()`).
- *What a full beam hurts (2026-12-02).* Every body whose upright axis (0.3 m off the floor to the top of its head) comes within half the drawn white core plus 0.35 m of the line: `beamHurtRadius` in `lance.ts`, `BEAM.width` x `beamGirth` x the width scale / 2, never under the beam's `radius`. Stock that is 1.27 m as it leaves the gun narrowing to 0.89 m (was a fixed 0.45 m, and three points on the body, so troopers standing visibly inside the beam 1.6 m off the line lived: 3 of 9 killed on the range, now 9 of 9). Overcharge 2.47 m (was 0.9). A Prism beam 0.51 m. The combo catch distance is that plus `combo.hitRadius`. Walls still stop it: a body whose nearest point is past the wall is not touched.
- *Beam + Plasma Ball Combo.* Any sustained Lance beam (yours or a teammate's) intersecting a flying plasma ball (regular or giant) detonates the ball in a massive emerald-cyan `lanceCombo` explosion (`TUNING.lance.combo`: radius 16 m, 1400 damage, vaporizes kills, `lance_combo` audio, host-authoritative in co-op). Its look fills the 16 m (2026-12-02, `lanceComboFx` in `lance.ts` and the pooled meshes in `lanceNova.ts`, 3 at once, oldest reused, built while the gun first charges): a boiling white-hot core 9 m across by 0.2 s that cools to cyan over 1.9 s, a bright-rimmed shock shell out to the full radius in 0.32 s, a slower emerald shell to 20 m, a ring along the floor to the full radius, 16 lightning arcs to the edge, and a hard camera hit close by (trauma 0.45 to 1, FOV punch up to 12°, kick, flash). The `lanceCombo` recipe (`fx/recipes/explosions.ts`) is now teal plasma fire that lingers (3.2x life, 26 tongues), 150 emerald spark streaks and floor dust, and no chips: the hundreds of square chips read as confetti. Guests draw the same from the `lanceCombo` boom (`net/world/booms.ts`).
- *Lance mods (`src/weapons/lanceMods.ts`, `src/weapons/lanceImplosion.ts`).* Nine shop mods unlocking before wave 10 in Endless Humans (`outpost`):
  - `lanceScope` (`sight`): 4x ACOG optic with RMB ADS and Shift focus zoom (`AdsZoom`), zero sway.
  - `lanceOvercharge` (`capacitor`, excludes `lanceQuickCap`): hold +1.0 s past full charge in Beam mode for a magenta-white Stage-3 `overbeam` (3.0 s, 5200 DPS, 0.9 m radius, 1.95× visual width, cost 8, vaporizes). Holding more than 1.4 s past full overcharge vents (`lance_vent`) and dumps the charge without firing, locking the gun for 1.8 s (`VENTING`).
  - `lanceQuickCap` (`capacitor`, excludes `lanceOvercharge`): full charge in 0.8 s (vs 1.3 s stock); rail tap loses 1 wall of penetration (`1` instead of `2`).
  - `lancePrism` (`barrel`): full-charge beams (`beam` and `overbeam`) split into 3 beams in a fixed fan: `±9°` (was ±4.5°), the side beams dipping a fixed 2.3° (`dip`), each drawn at 0.4 of a whole beam's width (was 0.78), core, glow, shell and bloom alike, and hurting within its own drawn core. Drawn only: the side beams leave the gun 0.22 m to either side of the muzzle (`spread`), and a Prism beam tapers from a tenth of its width at the muzzle to full 18 m out and fades in over 9 m (`PRISM_TAPER`; a whole beam is a fifth, 5 m and 2 m), so the three do not merge into one glow on the firer's own screen.
  - `lanceStorage` (`mag`): releasing a full charge (or full overcharge) banks it for 6.0 s while moving freely (dash, slide, wall run, ADS); next LMB fires immediately.
  - `lanceRapid` (`trigger`): halves plasma ball fire interval (`0.12` s vs `0.24` s stock); stacks with all ball mods.
  - `lanceSticky` (`ball`, excludes Arc/Implosion): plasma balls stick via `Hold` to enemy bones, severed limbs, vehicles, or walls, pulsing emerald-mint before detonating 1.0 s later (radius 3.4 m, 115 damage). Fixed 2026-12-02: a ball that cut off the very bone it struck (a hand held across the chest) took hold of that bone after gore had folded it away, lost it on its first look, and as a dropped charge hung weightless for 20 s without popping. It now holds the nearest bone still on the body (`boneOnBody` in `hold.ts`), and a sticky plasma ball whose hold is lost stays where it last was and pops on its fuse (`Projectiles.ride`).
  - `lanceArc` (`ball`, excludes Sticky/Implosion): flying plasma balls arc electricity (`fx.arc`, `lance_arc`) to up to 4 living enemies within 5.5 m every 0.08 s (38 damage, LOS-checked).
  - `lanceImplosion` (`ball`, excludes Sticky/Arc): plasma balls open a pooled violet-cyan gravity singularity on impact, pulling living enemies (13.5 m/s) and loose ragdolls/gibs inward for 0.85 s (`lance_implode_pull`) before popping (`lance_implode_pop`, 6.5 m radius, 185 damage, 135 outward impulse).
- *The cell.* Twelve: a ball takes 1, a beam 2, a full beam 3, so a cell is still four full shots, or twelve balls. The charge climbs only as far as the cell can pay for (`chargeCap`): with two left it stops at the second stage, with one left it does not start and the release is a ball. A bottomless magazine charges to full on nothing. 48 in reserve, 96 at most.
- *The ball.* A `plasma` projectile with the `plasma` trail, 60 direct as a bullet with `force` 95, and a `plasmaBurst` of 40 over 2.2 m where it stops. Its job is to put things off their feet: the direct hit is about 1.75 of shock on a Trooper, past its fall line, and the splash goes through the blast rings like any blast, which throws or dazes whoever stood beside. Plates stop it (a Brute's take both the hit and the splash) and it still goes over. 4.2 a second at most (`interval` 0.24).
- *The beam.* A hitscan ray with the stage's `pierce`, drawn as `fx.beam('rail')` at the stage's `width` for its `linger`. The full one is armour-piercing, splits up to 3 of its kills (`cleave`), and adds a wide sheath for 0.12 s and a bolt along metres 2.5 to 11 of it.
- *The sweep.* A full beam is not one ray. It strikes `sweep.perFrame` (3) bodies and stops on the last; the next frame `tick` fires on from that body's point with what is left of its bodies, walls and range, and so on down the line, one split kill a frame. The `StruckList` it hands every ray is what keeps a body that lived (a boss, a warded man) from being struck by the next ray too, and `skipCorpses` on every ray after the first keeps it off the bodies it has just killed; corpses that were already lying in the line are struck by the first ray only, so one lying beyond the first three bodies is passed over. A line of twenty is seven frames, inside the hit-stop the first ray starts. A weaker beam is one ray, and so is a full one under Hellfire Rounds or a ricochet perk, which would otherwise burst or bounce at the end of every piece.
- *The bursts.* Each ray books a burst for every body it struck, at `chain.first` (0.04 s) plus `chain.gap` (0.035 s) for each body before it, on the world clock from the moment of the shot. `tick` sets off those that are due, earliest first, `chain.perFrame` (2) a frame at most. Each is a real `combat.explode` of kind `plasmaBurst` with no damage to the player, a bolt to it from the body before, and a ring round the line of the beam. The world clock is what the hit-stop slows, so the line holds for the freeze and then ripples.
- *What a burst does to a body.* The existing blast table, on its `plasmaBurst` row: no fireball, so nobody is gibbed, a ring that maims out to 62% of the radius and a ring that throws past it. Live, the three bystanders of a column of eight all died, with four limbs off between them and one burned to death.
- *How it reads.* While charging: `railgun_charge_loop` started at 0.42 of its pitch and bent up to 1 with the charge, `lance_stage` at each stage, 0.26 higher each time, and `railgun_ready` at the last; the view narrows by up to 7 degrees (`fovPull`, through `camera.setZoom`, which also slows the look by up to 11%); the bar under the crosshair steps colour at each stage (`docs/notes/ui.md`); the capacitors and the shake are `docs/notes/viewmodels.md`. The full shot: `railgun_fire` and `railgun_beam` with `lance_thunder` over them, kick 0.075 rad, shake 0.14, an FOV punch of 7 thrown from the charged view (83 to 97 degrees in the frame of the shot, back to 90 over `punchTime`, 0.2 s; a weaker beam by its `weight`; for those 0.2 s the look is up to 13% faster, as the zoom sets it), chromatic and radial blur, a pale flash, and a forced hit-stop of 0.06 s plus 0.018 a kill up to 0.14 whenever it struck a body. It also takes 2.5 m/s off the player's velocity along the ground, which the feet cancel within a frame when standing and which only shows in the air.
- *Bosses.* No single hit takes more than 5% of a boss (`src/enemies/bosses.ts`), so a full beam is worth 130 on a Juggernaut and its burst goes into the plates. Against a boss the balls are the better use of a cell; the beam is for the crowd round it.
- *Pooling.* The bursts are a pool of 32 links, the struck list 32 points, the sweep one object, the ball's blast one spec the projectile pool copies from, and the ball is the projectile pool. Every FX layer a burst touches is a GPU ring. Nothing is allocated by a shot.

**Penetration.** A budget is meters of concrete, on `WeaponDef.penetration` for the guns and on the spec for anything else. A wall costs its measured thickness times `PENETRATION.surface` (steel 1.5, glass 0.2, a shield never). A body costs `PENETRATION.body`, 0.4, or the round's own `bodyCost`, and twice that if its armour or shield blocked the round. Damage falls in a line from all of it with the budget untouched to `keep`, 0.55, with it spent. Range and falloff are measured through the wall.

**An armour-piercing round and a shield.** `armorPiercing` on the row sets `DamageInfo.armorPiercing` on every body and `pierces` on a plated one. Plates do not stop it, and neither does a Riot's shield: before, the shield blocked the Sabot's dart outright and the dart went on to kill everyone behind the one man it could not hurt. A ward still takes the hit for its owner and the dart goes on, at twice the body cost.

**Hellfire Rounds on a round that goes through.** The perk's burst used to go off only where the round stopped. The Harrow and the Sabot go through the first body, so the burst landed on whatever was behind the target, or nowhere. Now a round with `blastRadius` bursts on every body its budget takes it through, as well as where it stops. A body it passes for free under `pierce`, which is the Lance's way, gets no burst, as before. A burst is a real blast and can kill the next man in line before the round reaches him; the round then passes a corpse and bursts nothing there.

`wallExit` measures a wall with reverse rays. Probes step 0.15 m into the wall along the shot and each looks back the way it came: a probe still inside a box reads a hit at zero distance, because the world's boxes are solid to rays, and the first probe in the open sees the far face behind it. That gives the exit point, the far face's normal and the thickness in one to twenty rays, only for a round that has a budget and has met a wall. Stepping from the near side is what makes it find the first wall's far face and not the next wall's: the old `findExit` cast one ray back from the full depth, and through two walls it found the second.

The exit is `Combat.exitWall`: the surface's own impact off the far face, an `exit` decal, a puff the colour of the wall thrown on along the shot, and for a round of impact scale 1.5 or more (the Sabot) a short light on the face. The `exit` decal is a spall crater: a small black hole in a ragged patch of pale broken material about four times as wide, with flakes past its rim. It is the only pale mark in the decal atlas, which is what makes it show on a wall in shadow, and it is what tells the two faces of a wall apart afterwards: a dark pinhole going in, a pale crater coming out. The quad is 0.3 m times the round's impact scale, so the Harrow's crater is about 18 cm across and the Sabot's 30. A body passed gets a blood burst out of its back (`exitBody`). The tracer is redrawn from each hole, which is why the Sabot's is fast: all its pieces are on screen at once. A vehicle is not cover: its part takes the round and the round ends.

Projectiles do the same through `sweepThrough` and `goThrough`. A round with a budget meets everyone on its step's line in order through `raycastAll`, so it cannot skip a body standing behind another inside one frame.

Normal walls in the maps are 0.6 to 1 m, outer walls 1.6. The Sabot goes through the range gallery's 0.3, 0.6, 1.0 and 1.6 m walls and a steel sheet in one shot, 3.65 m of budget, and still kills. `PENETRATION.maxWall`, 3 m, is the most any single wall can be.

**The Lance's rule.** A full charge is on the per-wall rule it had before budgets: `penetrateWalls: 2` with `penetrate: 1.6`. In `passWall` that means any wall up to 1.6 m thick is passed, whatever it is made of, an energy surface included, and costs one of the two walls and nothing else. No surface factor, no total, no damage lost (`penetrateKeep: 1`), and a vehicle's hull is a wall like any other to it. Bodies are its `pierce`, 31 of them at full charge (24 for the old gun), free (`bodyCost: Infinity` keeps the budget out of it). The two walls are counted across the rays of its sweep (`StruckList.walls`). `?pierce=0` does not reach it. An earlier version of this work put the Lance on the metered budget, which stopped it in any steel wall over 1.07 m and made its 1.6 m a total across walls; that is gone.

What is still not the old Lance, all three in its favour or for show:

- **The probe.** It uses the stepped probe above, so it comes out of the first wall. The old single ray from 1.6 m in found the far face of the last wall inside that depth: two thin walls close together cost it one wall and it skipped anyone standing between them, and a thin wall with another solid starting 1.6 m behind it stopped it dead.
- **The exit.** It gets the crater and the puff. It had the surface's impact only.
- **Range through a wall** now counts the wall's thickness. Out of 800 m.

Cost, real game, 300 shots down the gallery through five walls and five Juggernauts, three runs on a shared machine: 0.02 to 0.05 ms a shot with no budget, 0.05 to 0.10 ms with the Harrow's, 0.16 to 0.60 ms with the Sabot's. The Sabot fires twice a second.

**Muzzle flash.** `fx.muzzleFlash` lifts a flash near the camera into the view scene through `render.camera`, which `CameraRig` has not moved yet when weapons run, while `viewmodel.muzzle` is already placed for the player's new pose. So the flash was off by one frame of motion. That was the star in `playtest-t45.png`. It was the player's own gun, not an enemy: the star was yellow with 5 points and one petal, which is the `smg` recipe, and enemies use red-orange.

`Weapons.flashPoint` hands fx the muzzle's offset applied to the camera as it stands, so fx's lift lands exactly on the gun. **The `view` parameter is not the fix on its own**: with `view` true, `muzzleFlash` still uses `position` for the light, wisp and sparks, so they appear at view-scene coordinates, near the world origin. `flashPoint` undoes the same maths as the rig's private `toWorld`, using the pose `Weapons.update` records for it. If `toWorld` changes, this drifts by a few centimeters of bob rather than breaking.

Pixels from the gun at 1280x720, median / max, from `RL_GROUP=view`. Old is the world point passed straight to fx.

| Motion | Speed | Flash, old | Flash, now | Tracer start | Casing start |
|---|---|---|---|---|---|
| Still | 0 | 0 / 0 | 0 / 0 | 1.6 / 4.2 | 3.3 / 8.4 |
| Running | 12.5 | 42 / 53 | 0 / 0 | 4.5 / 6.9 | 9.8 / 11.9 |
| Strafing | 12.5 | 197 / 299 | 0 / 0 | 3.9 / 5.9 | 7.3 / 14 |
| Strafing and flicking | 12.5 | 163 / 285 | 0 / 0 | 5.8 / 11 | 8.6 / 17 |
| In the air | 30 | 406 / 477 | 0 / 0 | 3.9 / 70 | 10.6 / 91 |

12.5 m/s is the run speed since DESIGN section 13. An earlier run under the old 17 m/s tuning gave 223 / 363 old while strafing at 15 m/s. The 70 and 91 px in the air are single samples out of 7, and I did not find their cause. A landing frame's camera dip is my guess.

**Slash crescents.** The cut runs on the true swing plane, which is what `gore.slice` gets. But that plane contains the eye, so a crescent drawn on it is an invisible hairline from first person. `Sword.crescent` turns the drawn plane about the blade's direction, with its apex crossing the view. The trail you see is therefore not exactly where the cut is.

**Rocket fuse.** `PROXIMITY` goes off 1.25 m from a body's centre, for a skimming hit. That reaches further than a frame's flight plus the contact ray, so at 60 fps every straight shot went off short and no rocket ever touched anyone. `sweepEnemies` now looks `ON_COURSE` metres on, and a rocket that will land flies on and lands. A direct kill gibs, through `bursts`.

**Shaped charges.** `SHAPED_CHARGE` is the one table. On a body with armour left, `strike` multiplies a direct hit and sets `pierces`, so the plates are not touched, and `blastEnemies` cuts the splash. Everything else takes the blast as written. Measured with real rockets on a Brute: direct 200 through intact plates against 100 bare, splash at 3 m 32.5 against 81.3. An autocannon shell already kills what it hits, so on armour what matters is that it goes through, and that a boss takes 1800 instead of 900. Its splash is 105 on armour and the end of anything bare.

**Hit-stop.** `Feel.stop` drops any stop within `HIT_STOP.minGap` of the last, unless forced, so automatic fire does not stutter. `time.hitStop` takes the longest, so stops do not add up.

**Ammo.** The guns can run dry, the player cannot. In order:

1. A gun that empties plays the dry click and hands over after 0.2 s, by `TUNING.ammo.fallback`. Rockets are last, the sword is the end of the list. Drawing a dry gun on purpose does not bounce you off it; pulling its trigger does.
2. Every sword kill pays half a magazine into the last gun you held, or the gun in hand for a quick melee.
3. Every wave clear lifts each owned gun to 20% of max reserve. It is a floor, so a stocked gun gets nothing.

**Exploding bolts.** The Stakegun's right click (docs/proposals/weapons-update.md section 4). A row with `altAmmo: { label }` has no `ads`: right click loads the other round and back, on that gun only and kept while it is put away, with `reload_bolt` as the click (1.25 pitch on, 0.9 off), the label called out under the crosshair (`STANDARD` going back) and worn on the gun's name (`STAKEGUN · EXPLODING BOLTS`, `Weapons.ammoMode` to `HudState.ammoMode`). It never fires. A new run starts on the standard rounds. With bolts loaded `shootStake` gives the stake a `fuse` (`TUNING.stake.bomb`, 1.1 s) and a grenade's blast, 5.5 m and 170 (by the damage and blast perks). A stake with a fuse does not pin and goes past corpses: on a wall or the floor `stakeLands` sticks it (`Projectiles.stickBomb`), nose 0.28 m in; on a man it does `direct` 25 (he is meant to live) and sticks in the bone the ray struck, its place and line kept in that bone's space, so it rides him alive and his ragdoll dead. Stuck, it is `resting` and `stepBomb` runs it: beeps (`stake_beep`, 3D, each 0.06 higher) at 0, 0.45, 0.75 and 0.95 s after it stuck, each with a red light flash and its tail light lit for 0.09 s, and it goes off at 1.1 s on the wall's face or where it rides. The player takes the blast by the grenade's rules. A man with a bolt in him has `bolted` set to when it goes off, and while it is ahead his `bolted` behaviour (score 6, over a burning man's panic) runs him screaming to the nearest friend in 30 m, which is the worst thing he could do for his friends. `altammo.test.ts`.

**Stake pins.** `gore.pin` needs a ragdoll that has stepped once, so `Projectiles.nail` queues the pin and it goes in a frame later, for every stake. `pinReach` is 7.5 m because gore drags a bone at 26 m/s for 0.3 s; past that the bone stops short and the body hangs off the wall on nothing.

**Key 8.** The owner's words: no buzzsaw thing, thicker barrels, bigger bullets and not a super fast assault rifle, very small explosions, a lot of shake, and it slows you; and beside it a heavy machine gun that is slower, hits far harder a round, gibs more and is the one that goes through walls.

- *The Trommel* is the BUZZSAW reworked: a 7.62 mm rotary cannon. The saw was three things and all three are gone: the name, the sound (a 300 Hz sawtooth under a 50 Hz barrage, now a low drive and 25 blows a second; `docs/notes/audio.md`), and the look (thin barrels behind a red toothed disc, and a reticle that spun; `docs/notes/viewmodels.md`). 25 rounds a second for 50, 32 damage for 13, so 800 a second for 650. `force` 34 is over the 30 a body can die on its feet under and over the 15 that floors a body hit in the head, so what it kills is knocked down and a head hit that does not kill puts a man on the floor, where the Buzzsaw's 6 did neither: both come from the number in the row, through `src/enemies` as it stands. By the tables an arm is gone in one round on a Trooper in the swarm (83 against a pool of 35; `severMult` 2.6), and in two on the Outpost's men, whose limbs wear at 0.3. Big brass (`casing: 'cannon'`), a `heavy` tracer on every round, and the `rotary` flash. Belt of 120, 240 carried, 360 at most.
- *Its spin.* `TUNING.buzzsaw`: 0.7 s to full, firing from 0.8 of that (0.56 s), the rate climbing from 0.45 of full over the rest, 1.1 s to run down. Right click spins it with no round leaving, as before. `Weapons` turns the spin loop's pitch and level with the barrels and plays the run-down from part way in for a gun let go part way up (`audio/minigun.ts` `spindownOffset`).
- *Its sound* (2026-12-04, the owner's minigun recordings; `docs/notes/audio.md`, "The Trommel"). The spin is his spin-up, loop and run-down, shared by every rotary gun. The rounds are his alone: one dry shot (`trommel_shot`, cut to 130 ms) for every round fired, each placed on the audio clock where it was due in its frame, so the rhythm holds at any rate and frame rate (`weapons/trommelSound.ts`), with ± 3% pitch and ± 1.5 dB a round; the wet shot (`trommel_shot_last`) is the last round of a burst. No fire loop. Other players hear the same from the gun, spread back out to the rate the rounds arrive at. `?slot8=old` keeps the Buzzsaw's synth barrage.
- *Its shake.* 0.03 a round in the first game's units, which at 25 a second holds the camera at 0.41 trauma: about 0.9 degrees of pitch and 1.1 of roll, re-rolled every 50 ms. The SMG's is 0.004. A kick of 0.0042 rad a round that settles at about a quarter of a degree of climb, a little FOV punch on each, and the viewmodel's own hammering on top (`viewmodels.md`). Shake is on the view only: rounds leave along the look.
- *Raufoss rounds.* The Piledriver's hold R (`altAmmo: { label, hold: 0.3 }`, owner 2026-11-16: R held 0.3 s loads them and back, with the Stakegun's click and callout, and a tap still reloads, as on the Gimlet; right click is ADS again; `PILEDRIVER · RAUFOSS`). A round effect in `raufoss.ts`, `Raufoss.fire(origin, dir, shot, tuning)`, so another gun can fire it: the Crucible will sell it for the Sabot. The round goes through nothing: it strikes the first body or wall and stops, the body taking 1.25 times the round (112). There it bursts as the Trommel's round does (`burst.ts`, 1.3 m, fragments of 22 to anyone else near, its own sound `raufoss_detonation`), then throws four pellets of 0.4 of the round (36) in a 0.09 rad cone, out to 30 m: out of the far face of the wall it struck, if that is 1.2 m or less (`wallExit`; the ground and a bunker stop them), or out of the man's back and on, the ray passing over him. So it shreds a man behind cover it never saw and the man behind the one it hit. *On armour* (2026-11-15, plan section 12): when the round is taken by a man's plate, helmet or shield (the ray's `StruckList.armoured`: the strike came back blocked or with an `armour` outcome), and he lives, it bursts just behind it, inside him: the four pellets are struck into his body where the round hit (`Raufoss.inside`, `combat.strike` with `pierces`, so the plate does not stop them and goes with them), a point-blank blast of 144 from the Piledriver and 960 from the Sabot, and nothing comes out of his back. Before, the pellets left from his front and passed over him, so a plated man took only the direct hit and the burst went off on the far side of him. Killed by the round itself, he is passed over as before. `altammo.test.ts`.
- *The Piledriver* is the row under it: `mode: 'auto'`, no spin. 90 damage every 0.12 s, pushing with 48 N·s. At `severMult` 5 a round is 450 on a corpse, over the 420 a dead waist lasts, so one round cuts a dead body in two and the next bursts a half; measured at 38, 48 and 85 N·s, what a round throws is the pieces it cut, as far at 38 as at 85, so 48 was chosen for the living: a Brute staggers on its second round, not on every one. It is a heavy round to everything that asks (60 or more): it carries on through a plate it breaks and knocks a body cold with a head hit it lives through. `kick` 0.016 and a real `climb`, a quarter of the Thresher's. 50 on the belt, 3 s to change it.

**Weapon mods** (`mods.ts`, weapons-update plan section 10). Bought and fitted at the Crucible's shop between waves
(`docs/notes/contracts.md`, The Crucible's shop), or from the lab's rows anywhere. `Weapons.mods` holds the ones bought,
`Weapons.fitted` the ones on; `grantMod(id)` and `fitMod(id, on)` (it refuses a mod not held). A mod is a patch over its gun's row:
`fitMod` swaps that slot's row for `moddedDef(gun, fitted)`, so every shot reads the patched row with no branch of its own, and
`Weapons.reset` takes every mod off with the run and then grants and fits the issued ones (`ISSUED`: the Gimlet's ACOG and
suppressor), so the shop lists them as held, to take off and put back. A mod's `slot` is `sight` (an optic) or `ammo` (a kind of
round): a gun takes one of each, so fitting one takes off the other of its slot (`fitMod`), and a suppressed AP Gimlet with its ACOG is
three mods on one gun. The viewmodel side is the gun's `ViewDef.mods` (`docs/notes/viewmodels.md`).

**The heavy guns' mods** (2026-11-16, the owner's). *The Trommel's 12 mm rechamber* (`trommel12`): three heavy barrels for
six, and the Piledriver's round at the Trommel's rate. The patch copies the Piledriver row's `damage` (90), `severMult`,
`force`, `headshotMult`, `penetration` (2.4 m), `bodyCost`, `gib`, `killStop` and `impactScale`, and takes the cannon round's
`burst` away; spin-up, rate (25 a second), cone, slow and magazine stay the Trommel's. Its barrage, drive and last report are
heard at 0.8 of their pitch (`WeaponDef.loopPitch`, read by `Weapons.updateSpin` and `ceaseFire`; since 2026-12-04 every dry
round and the wet last one, `weapons/trommelSound.ts`), a stand-in for a heavier loop. The Crucible's 3,000 after wave 12. *The Sabot's muzzle brake* (`sabotBrake`): a T brake on the barrel, so the next dart
comes a quarter sooner, `interval` 0.45 to 0.36 s; nothing else about the dart changes, and it stacks with the Raufoss rounds
(slots `muzzle` and `ammo`). The game has no recoil to tame, so the brake is paid in rate (owner). 900 after wave 4. Lab rows from
`MOD_ORDER`; `src/weapons/heavymods.test.ts` holds both.

| Mod | Gun | What it does |
|---|---|---|
| Suppressor | SMG | `interval` for 900 rounds a minute (800 + 100), `damage` 27.5 (25 x 1.1), `sounds` `smg_suppressed_shot`, `muzzle` `suppressed` (a small dim star, 0.08 m to the SMG's 0.2, a fifth of the light). The flash and tracers leave from the can's mouth, 14.6 cm further out |
| Red dot sight | Harrow | Nothing in the row: an optic on the dust cover and its dot as the ADS sight |
| ACOG (`harrowAcog`) | Harrow | `ads` zoom 0.69: the view 4x the hip's (90 to 28 degrees), twice the red dot's; the ACOG on the dust cover (viewmodels/models/optics.ts) |
| ACOG (`gimletAcog`) | Gimlet | The same. Issued fitted |
| Red dot sight (`gimletDot`) | Gimlet | `ads` zoom 0.4. Takes the ACOG's place |
| Suppressor (`gimletCan`) | Gimlet | `sounds` `gimlet_suppressed_shot`, `muzzle` `suppressed`; nothing else. Issued fitted |
| Grenade launcher (`gimletGl`) | Gimlet | `launcher: true`: hold R raises it. See "The Gimlet" |
| Raufoss rounds | Sabot | `raufoss: true`: every dart is `Raufoss.fire` with the Sabot's own round (600: 750 direct, four pellets of 240), as the Piledriver's held R loads. The Sabot's right click stays its scope. The HUD calls it `SABOT · RAUFOSS` |
| AP rounds (`smgAp`, `gimletAp`, `harrowAp`, `rivetAp`, `ultramagAp`, `judgeAp`) | SMG, Gimlet, Harrow, Rivet, Ultramag, Judge | `load: 'ap'`, `damage` x0.8, `penetration` +0.4 m (one more body), `tracer` `ap` (cold blue-white). On a plate (`armourHit`) it is worn by the whole round, as a heavy round wears it, and 0.75 of the round gets through, whatever the gun's class. The HUD calls it `· AP` |
| HP rounds (`smgHp` ... `judgeHp`) | The same six | `load: 'hp'`, `damage` x1.5, `penetration` 0 (it stays in the first body), `tracer` `hp` (short, dull red). A plate stops it whatever the gun's class and is worn by only 0.15 of the round, so the Harrow, Judge and Ultramag lose their plate-wrecking round. The HUD calls it `· HP` |

**+P rounds** (2026-11-16) share that ammo slot with AP/HP on every `AMMO_GUNS` weapon: SMG, Gimlet, Harrow, Rivet,
Ultramag, Judge, Autoraffica and Awl (`<gun>PlusP`). `AMMO.plusP.flesh = 1.2` multiplies every hit's damage, including
headshots and hits on plates, with ball's penetration and ordinary armour class/rules. A plate that stops ball still stops
+P; medium rounds still wreck a plate and light rounds wear it by half their damage. There is no AP/HP plate override,
shield bypass or flesh-specific bonus. Twenty percent is a general upgrade below HP's 50% flesh bonus, while AP still
trades 20% of flesh damage for plate passage and 0.4 m of extra penetration. The SMG suppressor's damage bonus stacks with +P.
Harrow +P is 72 damage (720 DPS), still plate-wrecking with 0.5 m penetration; ball is 60, AP 48 and HP 90.
Shop prices (all wave 0): SMG 350, Gimlet 450, Harrow 550, Rivet 250, Ultramag 650, Judge 550, Autoraffica 450, Awl 400;
each is 50 below its AP/HP version. The lab's generated rows grant, fit and remove each; HUD `· +P` keeps selector/smart
labels beside it. Its tracer is a thin warm-white streak; no model changes. Tests: `src/weapons/plusP.test.ts`.

**Flechettes, API rounds, and the Raufoss round's look** (2026-11-17). Numbers are `AMMO.flechette` and `AMMO.api` in `data.ts`.
- *Flechettes* (`shotgunFlechette`, `thresherFlechette`, `deuceFlechette`; mods.ts `FLECHETTE_GUNS`, ammo slot): 3.5 times the
  pellets (pump 6 to 21, Thresher 4 to 14, Deuce 8 to 28 a barrel) at 0.25 of a pellet each (6.5, 5.5, 7.5), in the gun's own
  cone, which is never touched, choke included. A blast is 0.875 of buckshot on a bare man. On a plate a dart is worn as a heavy
  round wears it and 0.9 of it gets through (`armourHit`), where buckshot's first pellet on each plate bounces and the second
  wrecks it: one pump shell into a Brute's front got 52 to 94 through as buckshot and 114 to 127 as darts in the range. A dart in flesh
  (not a boss or machine) leaves 0.25 of itself to bleed (`Enemy.darts`, drained by `drainDarts`: 1/2.5 of the pool a second,
  never under 1 hp a second), and opens its own dripping wound (`BloodField.onHit`: a blast is one spray, a wound a dart). The
  look: a thin cold needle of a tracer a dart (`flechette`), two white sparks off a plate it passes, smaller wall marks
  (`impactScale` 0.4), a steel needle standing in the wall for 1.6 s (`needles.ts`, one InstancedMesh of 192), and a hiss
  (`bullet_flyby` at 1.45 over the report). The Judge fires one slug, so it takes none. HUD `SHOTGUN · FLECHETTE`.
- *API rounds* (`harrowApi`; mods.ts `API_GUNS`, `incendiary()`): the gun's AP round (`rounds(gun, 'ap')`: 48, +0.4 m, 0.75 through
  a plate) with `load: 'api'` and a red tracer (`api`). A hit that reaches flesh sets the man alight 0.12 of the time for 4 s
  (`ignites`, `DamageModel.ignite`, the Kiln's burning: the flames on his chest, the burn ticks, the spread and the run). Orange
  sparks where it goes in. Another gun takes it by joining `API_GUNS` and `ModId`. HUD `HARROW · API`.
- *Raufoss* keeps every number (`TUNING.raufoss`); it now looks it: its own tracer (`raufoss`, fat, white-hot), and over the
  burst a white sparkle, embers, a shock ring and a lower `cannon_burst`; on a wall a second, bigger pop with debris and a
  scorch, on a man a red mist and a gout out of his back (`Raufoss.flare`). Renders: `tools/scripts/ammo-live.mjs`.
- Shop: pump flechettes 700 after wave 3, Thresher 900 after 4, Deuce 900 after 5, Harrow API 900 after 4 (Endless Humans halves
  the wave). Tests: `src/weapons/flechette.test.ts`.

**Extended magazines and the Gimlet's short barrel** (2026-11-16). Two more slots: `mag` and `barrel`, each one to a gun beside the
optic and the round. `smgMag` (SMG, 30 to 50 rounds, 300 after wave 1; it was 45 for 500 until 2026-11-17), `rivetMag` (Rivet, 15 to 22, 300 after wave 2) and
`piledriverBox` (Piledriver, a box of 100 where the belt box holds 50, 1,800 after wave 16) change `magSize` and nothing else: no
slower reload, as the owner asked for capacity only. `Weapons.fitMod` resizes the magazine (rounds over a smaller one go back to the
reserve). `gimletShort` (Gimlet, 800 after wave 3) is `interval` / 1.15: 800 to 920 a minute, the short carbine's faster cycle from a
gas port nearer the muzzle, and nothing else, so it stacks with the issued
can (the can screws onto the stub and the flash leaves its mouth) and with the launcher: the short barrel is cut to the launcher's
mouth, not past it, so the two still fit together. Its burst and semi modes use the same faster `interval`. Tests:
`src/weapons/extmods.test.ts`.

**The SMG's tape and stock** (2026-11-17), to kit out the cheap starter early. `smgTape` (200 from the start, `loader` slot): cloth
tape round the magazine with a pull tab, reload x0.7 as an `adjust` (1.0 to 0.7 s, the Gimlet's is 1.02), so it stacks with the
50-round `smgMag` (the tape sits above the long mag's sleeve, on either mag, and rides out and back in the reload). `smgStock` (350
after wave 1, no slot): a full stock in place of the wire one (`stockFull` hides `stockStd`), with `breath` on the row: the held-breath
zoom (adsZoom.ts) holds 5.6 s where it held 3.5 and cools 1.75 s where it cooled 2.5 (the Steady Hand hardware implant doubles any
breath, so 7 s on a plain gun and 11.2 s with this stock; `docs/notes/progression.md`); `Weapons` passes the row's `breath` to
`AdsZoom.update`. Endless Humans locks: 0 and 1. Tests: `src/weapons/smgmods.test.ts`, shots: `tools/scripts/smgmods-shots.mjs`.

**The shotgun and Judge mods** (2026-11-16, the owner's). Four more slots, one each to a gun: `barrel`, `loader`, `choke`, `hammer`,
`grip`. A mod whose numbers depend on another on the same gun has an `adjust(def)` (mods.ts) worked out after every fitted patch, so
the pairs stack in either order. *Quad barrels* (`deuceQuad`, 1,600 after wave 8): a second pair stacked on the first, `magSize` 4.
A left click is still one barrel (`muzzle`, `muzzle1`, then the upper `muzzle2`, `muzzle3`); `altBoth` fires every loaded barrel at
once, each with its share of the pellets, its own flash, its own shove and the owner's double blast again `echo` (22 ms) later, so
four are heard 0, 22, 44 and 66 ms apart. Each barrel past the first adds `kick` - 1 to the shot's strength and `push` to the shove;
the quad's row sets them to 1.4 and 3.5 m/s (the plain Deuce's 1.8 and 4.5: a heavier gun), so four together are 2.2 and 10.5 m/s, three 1.8 and 7.
*Speed loader* (`deuceLoader`, 600 after wave 6): two shells a hand. The break-open reload is `breakLoad(inserts)` in data.ts:
open and the empties out by 0.39 s, 0.24 s a hand in, 0.63 s to close from the last one, its cues at the same seconds. Plain: two
singles, 1.5 s, as before. Speed loader: one clip, 1.26 s. Quad: four singles, 1.98 s. Both: two clips, 1.5 s, the plain double's
time. *Choke* (`shotgunChoke`, 400 after wave 1): the pump's `spread` 0.05 to 0.03, so the six pellets hold together further out.
*Extended hammer* (`judgeHammer`, 500 after wave 2): the fan's `perBar` 0.4 to 0.28 s. *Comfort grip* (`judgeGrip`, 900 after wave 4):
the fan's `bars` 3 to 6, one a chamber; the crosshair's bar splits into as many segments as the fitted gun charges. Neither changes a
plain shot. Tests: `src/weapons/shotmods.test.ts`.

`src/weapons/mods.test.ts`.

*AP and HP rounds* (plan section 12). Every number is `AMMO` in `data.ts`; the load rides the shot (`ShotSpec.load`, filled from the row
in `fillShot`) to every body it strikes (`StrikeOptions.load`, `DamageInfo.load`), the Judge's fanned heads and ricochets too, and
`armourHit` in `src/enemies/damage.ts` reads it over the class. Bosses keep their soak and a Riot's shield stops both, as it stops ball.
Against a plate bigger than one round, a round from each (head x2 on a Trooper's 21 helmet in brackets):

| Gun | Ball: flesh / through a plate | AP: flesh / through / wear | HP: flesh / through / wear |
|---|---|---|---|
| SMG | 25 / 0, wear 12.5 | 20 / 15 / 20 | 37.5 / 0 / 5.6 |
| Gimlet | 40 / 0, wear 20 | 32 / 24 / 32 | 60 / 0 / 9 |
| Harrow | 60 / 0, plate wrecked | 48 / 36 / 48 (a helmeted head: 72) | 90 / 0 / 13.5 |
| Rivet | 30 / 0, wear 15 | 24 / 18 / 24 | 45 / 0 / 6.8 |
| Ultramag | 150 / 0, plate wrecked | 120 / 90 / 120 | 225 / 0 / 34 |
| Judge | 120 / 0, plate wrecked | 96 / 72 / 96 | 180 / 0 / 27 |

So against bare men HP is half again the gun; against plates it is a bad joke; AP pays a fifth on bare men and never spends a round
on a plate. Harrow AP passes 60 × 0.8 × 0.75 = 36 through a plate, not 45: the 20% flesh penalty applies before plate passage.
On the Harrow, whose ball already wrecks a plate, AP is the round that does not need a first shot to clear the way, kills
a helmeted man through his helmet, and goes through two men where ball goes through one. Shops: the Crucible and Endless Humans, HP
from the start and AP after wave 2 (`MOD_WARES`); a lab row each. `src/enemies/armour.test.ts`, `src/weapons/mods.test.ts`.

**Bursts.** `burst` in a row, `burst.ts` for the rule, `src/fx/recipes/cannon.ts` for the look. A 20 mm round goes off where it lands: a white core the size of a grapefruit with a few rays, a pop of fire about 20 cm across that is gone in a tenth of a second, sparks and a puff of dust, a short light for every other one, a scorch for one in three, and `cannon_burst` at the point. Fifteen particle records and two flash sprites, where the smallest explosion in the game, the Hellfire round's, is sixty and a 2 m fireball. Fragments reach `radius` (0.45 m) from the burst to a body's skin, taken as 0.25 m off the line from its feet to its head, and do `damage` (10) at the burst falling to half at the edge, as one quiet `bullet` strike with a push of 8 N·s; cover between the burst and the body stops them. The body the round itself struck gets the round and no fragments. Bodies have to be nearly touching for it to reach from one to the next: it is the look and the sound of an explosive round far more than it is splash, which is what was asked. `?burst=0` takes bursts out everywhere.

**The door gun** (`src/progression/callins/doorGunner.ts`, numbers in `heliData.ts`, `DOOR.gun`) is the one gun with both: `burst` and `penetrate` on the same spec. 30 rounds a second for 60 and 60 damage for 22, so a third more a second; 1.4 m of budget, which is a roof or an inner wall and the man under it; a burst half as big again as the one on foot, to be seen from the air. A penetrating round bursts on the first thing it strikes, wall or body, and again where it stops. `?doorgun=old` is the M134 as it was.

**Heavy guns slow the player** (`handling.ts`). `slow` in a row is ground speed while the gun fires, as a share of run speed: 0.5 for the Trommel, 0.72 for the Piledriver. The Trommel is also held to `TUNING.buzzsaw.moveSpeed`, 0.8, while its barrels turn with nothing leaving them. The cap eases in at `TUNING.handling.rise` from the first round and out at `fall` once `hold` has passed with none, so it comes on over about a tenth of a second and goes over a quarter. It is written to velocity, because progression rewrites `modifiers.speed` every frame, after weapons run. The player re-accelerates at 120 Hz between our once-a-frame clamps, so on the ground the clamp sits half a frame's regain below the target. It reads `MOVE.runSpeed` and `MOVE.groundAccel` directly, because a copy of those went stale when DESIGN section 13 retuned the ground.

What it leaves alone: a dash, a slide, a wall run, a climb, a vault and a slam, and any speed past 1.5 times a run (`TUNING.handling.leave`), which a pad, a blast or a slide hop put there. What a move leaves behind under that is carried, not cut: a dash ends at 13 m/s and a dash-jump at 18, and a hard clamp the frame after stopped the player dead where the move ended (the review measured 13 to 5.7 and 18 to 6.25 in one frame). Now speed a move left, or any speed over a run, bleeds down at `TUNING.handling.carry` (30 m/s a second) net of what the legs or a held key in the air give back, and the clamp takes over once it reaches the cap; `Handling.carrying` holds that from frame to frame. An ordinary jump is held to the cap as the ground is. The Buzzsaw only dragged gently in the air, and measured live that was no slowdown at all: the air gives speed back to a player under run speed faster than the drag took it, and a hop with the trigger held kept 12.5 m/s. `?slow=0` takes the whole thing out.

**`?slot8=old`** puts the BUZZSAW's row back (name, 50 rounds a second of 13, no bursts, its belt, its light shake, its spin times and its 0.62 while spun), its own model, its old wound, and takes the Piledriver off the key, even where the lab's arsenal hands every gun over (`families.ts` gives key 8 the Buzzsaw alone). The fire loop plays at the old 50 a second (its pitch reads the row's `interval`), and the Commander calls it the Buzzsaw again, with his recordings. The other sounds stay the new ones, and so do the handling rules above.

**Claymore (key 5).** Tap for three linked cuts. Hold to charge a directional heavy. Press R for a half-second one-handed twirl, even if the blade is already clean. R after impact queues the twirl until the swing ends. A new attack or guard takes priority. The twirl is cosmetic and leaves combo, charge and damage rules alone. Only the Claymore coat clears, 190 ms into the clip. Interrupting it earlier keeps the blood. See `melee/claymoreFlip.ts` and `melee/claymoreFlip.test.ts`.

**Bare hands** are always available outside PvP, even with an empty loadout. PvP keeps the katana on key 5. Press 5 to draw them and press again to cycle to an owned blade. Each key remembers the last weapon you held there. Fists cost no money or loadout slot and cannot be dropped.

- Every tap of left click throws a left jab. Each jab takes 0.18 s and can buffer the next tap during recovery.
- Hold left click for at least 0.12 s and release to punch. The direction at the press selects the punch. Neutral throws a right cross, A and D throw left and right hooks, W throws an overhand right and S throws an uppercut.
- Charged swings lean into the wind-up. Only the first collision per punch kicks the camera and widens the field of view for 140 ms (1° on a jab, 2.8° on a charged blow). Hooks kick in opposite directions, the overhand pitches down and the uppercut pitches up.
- A jab pauses for 12 ms on contact and a power punch for 24 ms. On a kill those pauses are 34 and 54 ms. A wall checks the fist and gives a lighter shake. Body hits, armour and walls have separate impact sounds, with a deeper hit for charged punches.
- Hold right click to cover frontal melee hits. The first 0.2 s can parry one hit and briefly daze the attacker. Left click from guard opens another parry window. Shots and blasts pass through.
- Blunt hits raise a puff of dust at the point of contact. The force of the hit sets its size. The same effect covers kicks, clubs and direct Frame blows.

**Key 5.** `melee/Melee.ts` runs the family. `equip(id)` selects the `MELEE` row and `PUNCHES` holds the five heavy punch definitions. Add `?melee=four` to include the four optional weapons. `melee/sweep.ts` determines what each swing touches.

- *The slab.* A swing's plane holds the eye, the crosshair's line and the direction the blade crosses the screen (`sweep`), so every swing passes through what the crosshair is on. Inside the plane the blade covers `arc` radians centred on the crosshair, out to `reach` meters; out of the plane it is `width` thick either side. A thrust is a cone of `arc` along the crosshair. A body is an upright capsule (its feet, its height, its row's `radius` times 0.85), and `reach` is measured from the eye to the body's surface. Where it is struck is the point of its axis nearest the plane, and of those the nearest the crosshair, so a cut lands where the player aims; a ray from the eye at that point finds the bone and region. A body whose surface is within `pointBlank` (about 0.5 m) and not behind the eye is struck by any swing.
- *Reaching down.* A body wholly under the slab (a Skitter at the feet, a man on the floor) is met by the same swing aimed lower, at the top of the body, by no more than `REACH_DOWN` (0.8 rad). Its reach does not grow, nothing behind or above is reached by it, and a swing at a standing man is the same with it or without it. Without it every flat swing of the five passed over a Skitter at a walking look. A body that is `downed` is `DOWNED_HEIGHT` (0.6 m) tall to a swing, not its standing height.
- *Cover.* A world ray from the eye to the near side of the body. Anything behind a wall is safe, however close.
- *The step.* A body past a swing's reach but inside reach plus `step` (0.6 to 0.8 m) pulls the player in at `stepSpeed`, arriving 0.3 m inside reach as the step's time runs out; the swing stays live for its whole length while it does. Held through a chain, each swing steps again: the katana held 1 s walked 1.9 m and cut three bodies at 1.5, 2.5 and 3.5 m. Nothing is pulled from further.
- *Impact.* `impact` is the share of a swing before its blow lands, for the wind-up of a slow one (the Prybar's overhead at 0.38, the Spade's edge at 0.4). Unset is the frame of the click. The model winds up over the same share: `Melee.beginSwing` hands it to the viewmodel (`swing(move, seconds, impact)`). Since 2026-12-05 the katana's blows land as its blade arrives (the owner's call; numbers in `SWORD.chain` and `KATANA`, tuned with its animation, `docs/proposals/katana-animation.md`). The camera's `kick` and `fov` punch come when the blow lands, not on the click; a row's `lean` is a kick on the click while it loads.
- *The katana's reach.* Each swing reaches 2.0, 2.1 and 2.2 m, and with its 0.8 m step 2.8 to 3.0 m to the front of a body. Its arcs are 115 to 143 degrees, its slab 0.5 m either side. Before this it was a 120 degree cone 5 m from the eye with anything within 1.7 m struck, behind included, and a lunge from 10 m on every swing: it cut at about 10 m standing still. `?blade=old` puts all of that back.
- *The katana's dash* (`KATANA.dash`), its own move: a swing while moving at 7 m/s or more along the crosshair (a run is 12.5) toward a body within 7 m and 22 degrees of it pulls at 30 m/s for up to 0.15 s, with a 5 degree FOV punch and `blade_dash`, and the swing stays live until it arrives. Standing still it never fires. Measured live: peak 30 m/s, the trooper cut on arrival; the same swing standing at 6.5 m moved the player 1 cm and touched nobody.
- *The katana's stab* (`KATANA.stab`, right click, since 2026-11-15): no charge. A thrust cone of 17 degrees straight down the crosshair out to 3.2 m from the eye, a meter past the longest slash, for 1.2 times the row's damage. It goes in and does not split: a kill comes off the blade whole and is thrown back (`fling` 70). It leaves the slashes' place in the chain alone, so slash, stab, slash is swings 1 and 2 with a stab between. From idle it never moves the player.
- *The lock* (`KATANA.lock`): a stab in a chain (inside `comboWindow` of the last attack) at a body whose front is past every slash (2.2 m) and within 6 m, inside 26 degrees of the crosshair and in sight, dashes at him at 28 m/s for up to 0.22 s, stopping 1.1 m from his front, and the stab is aimed at his middle wherever the crosshair has drifted (`aimAt`). `blade_dash`, a 4 degree FOV punch and speed lines. The cleave and the flurry lock the same way; the tornado never does.
- *Held right click* past the stab is the guard: the blade across the body, always an ordinary block while held. Tapping left click while holding right click (with the katana drawn) follows the priority rule: (1) immediate 0.25 s projectile lookahead parry first — if it parries at least one shot, parry and skip execution; (2) else if an Instinct target is highlighted, launch the Instinct homing execution immediately; (3) else snap the blade and keep the 0.2 s parry window open without dropping the guard (letting go of right click drops it; left click without the guard still swings normally; first click on a sheathed katana draws).
- *Click-in-guard parry* (`KATANA_PARRY` in `melee/data.ts`, `melee/parry.ts`, `Melee.ts`, `Combat.deflected`, `Projectiles.parryLookahead` / `spawnDeflectedExplosive`). Replaces the old right-click-timing parry (`SWORD.windup.parryWindow` 0.24 s along the crosshair); only active with the katana drawn:
  - **Window & lookahead**: tapping left click while guarding plays `viewmodel.deflect`, opens a `parryWindow` (`0.2` s, ×`ENERGY.parry` with the energy blade) during which every incoming shot reaching the guard is parried, and immediately sweeps enemy projectiles in flight that would reach the player within `parryLookahead` (`0.25` s) inside the guard cone with clear LOS. One click parries every shot arriving in that window at once.
  - **Anti-mash**: a click that parries nothing puts parry on `whiffCooldown` (`0.4` s — clicks during it play the snap animation without opening a window). A click that parries at least one shot has no cooldown.
  - **Return-to-shooter aimbot**: every parried shot flies straight back at the live `shooter` that fired it (carried on `ShotSpec.shooter` and `ProjectileSpec.shooter` across enemy fire paths; if dead or absent, falls back to the nearest live enemy in front within `fallbackRange` 40 m, else straight along the crosshair). Humanoid targets roll `parryHeadChance` (`0.25`) for a headshot (falling back between chest and head if one line is obstructed by world geometry). Returned bullets fire `Combat.fireRay` from the cut point (`team: 'player'`, `source: 'sword_parry'`, damage `max(incoming, 15)` × `SWORD.windup.parryDamage` (3), headshot ×2, heavy tracer). Returned explosives and tank shells fly back as live homing player projectiles (`homingTurnRate: 8 rad/s`, `gravity: 0` while homing, `source: 'sword_parry'`).
  - **Feel & sound**: hit-stop (`HIT_STOP.parry`), shake (`0.03`), chromatic flash (`0.25, 0.12`), 24 big sparks + `katana_deflect_parry`, and the owner-supplied `katana_perfect_parry` sound (random pitch in `[0.6, 1.6]`, `pitchJitter: 0`) fire once per successful click (not per bullet, never on a whiff).
- *Guard ricochets, explosives, and tank shells* (`KATANA_RICOCHET` in `melee/data.ts`, `melee/ricochet.ts`, `Combat.deflected`, `Projectiles.deflectExplosive`). Raising the guard without clicking (or after a parry window ends) is always an ordinary block:
  - **Bullets** roll `ricochetChance` (`0.5`): half are sliced in half and stop dead as before (sparks + `bulletHalves`), and half ricochet (`source: 'sword_ricochet'`, `Combat.fireRay` from the cut point with a heavy tracer and the `ricochet` sound, damage `max(incoming, 15)`). A ricochet rolls `ricochetAimChance` (`0.35`) to snap straight at an eligible live enemy within `aimRange` (40 m) in line of sight from the cut point (preferring enemies in front of the player); otherwise (or when no enemy qualifies) it flies in a random direction in the forward hemisphere away from the player (`minForwardDot: 0.1`), avoiding allies and teammates (`allyClearance: 1.25 m`).
  - **Explosive projectiles** (rockets, grenade-launcher rounds, thrown grenades — any `explosive` projectile) are always deflected on katana guard (never sliced), flying on as live `team: 'player'` projectiles (`selfDamage: 0`) using the same aimed-or-random roll on blocks (homing on the shooter on parry) and exploding where they land with player kill credit. Riot shield rules are untouched.
  - **Tank shells** (`tank_cannon`, carrying their live `shooter` from `GroundVehicle.fire`) are always deflected straight back at the tank that fired them (`tankReturnTurnRate: 4 rad/s`, `blastKind: 'shell'`, armor-piercing) and hit it.
  - **Co-op**: guest bullet ricochets and parries go through `fireRay` (`sword_ricochet` and `sword_parry` accepted as `'body'` in `authority.ts`) and sync the heavy tracer via `melee:fx` `'ricochet'` and the pitched `katana_perfect_parry` sound via `melee:fx` `'sound'`; host-side enemy explosives and tank shells deflected by a guarding guest are redirected authoritatively on the host using the guest's `guardUp` and `parry` (`DOING.parry = 128`) pose bits, broadcast as `round` events to all screens, and credited to that guest via `creditAs`.
- *What the game tells the katana's animation* (2026-12-05, K2 of the animation makeover). Once a swing, on the first body, plate, machine or wall it meets, `viewmodel.contact('flesh' | 'kill' | 'hard')`, so the blade drags (`ViewDef.drag`); a cleave that cuts nobody meets the floor. A flesh hit with a blade throws one more spray of blood from the struck point along the cut (`sweepDir`; on through for a thrust), not for the energy blade. **The blade hidden in a body** (`SINK` in `Melee.ts`): a stab, or the flurry's last, into a body hides 0.3 m of blade (0.45 m on a kill) through `viewmodel.setSink`, in over 30 ms, held, and out from 0.73 of the move (the flurry's 0.9) to its end; only when the crosshair's ray meets that body (`gore.raycastCharacter`), so a stab locked on to a man off to the side is never cut off in mid-air. The cleave's blade stands 0.12 m in the floor until 0.8 of its move. Measured on the Test Range with the plan's hit times: blood, hit marker, contact and kick on the frame the blow lands (100 ms after the press for swing 1 at 0.28, not 17); stab 0.30 m into a living trooper, 0.45 m on a kill, 0 for a lock-on stab 1 m to the side. The cut-off's wet band is 2 cm solid, gone by 6 cm (`kit/materials.ts`; 1.5 cm read as a few pixels). **The stab is a thrust through him** (owner, 2026-12-05; `melee/stabSink.ts`, `STAB_SINK`, the one place its numbers live, as shares of the 260 ms move so the stab clip can be matched to them): a stab that connects hides 0.6 m of the 0.86 m blade (0.7 m on a kill), going in over 0.08 of the move from the contact frame (fast, slowing), held to 0.73, ripped out by 0.9. At the pull-out (0.73): blood out of the wound back along the blade (`fx.bloodJet` 0.75, a kill 1.15, plus a `bloodHit`), the wet tear `exec_knife_rip` (0.55, a kill 0.75) at the wound, told to the teammates as a `sound` row heard there (since 2026-12-06 the tear, `katana_stab_rip`, plays right after the stab's chop at the contact instead: see *Its sounds*), and more blood on the blade (`viewmodel.spatter`, blade, 0.3 or 0.55). The energy blade goes in as deep and comes out dry and silent. The flurry's last stab and the cleave keep `SINK`. The wet band still reads at the cut with 0.6 m in. **The sink follows the hands, and a kill stays on the blade** (2026-12-05, branch `katana-stab-game`). The stab's sink and its pull-out run on the viewmodel's own progress through the move (`Anim.swingP`, read through `ViewmodelRig.a`), which a contact's drag holds back, not on the clock: the weapons run before the rig, so Melee steps the last value on by its last step (`nextShare`); with no rig playing the move (tests, stand-ins) it falls back to the clock. If the move ends before the hands reach the pull-out, the pull-out happens then. A stab that kills keeps the body on the blade (`StabHold` in `stabSink.ts`, numbers in `STAB_SINK.held`): every frame `gore.carry` drives the chest to where it was when first held, that far down the swinger's line and that far off it, at up to 14 m/s, the rest of the body taking 0.55 of the change, with 0.35 of its weight taken off so it hangs. At the pull-out it is thrown off toward the player (2.4 m/s flat) and down (0.6 m/s), the whole body with it. It is let go with nothing thrown when the player dies, puts the blade away or starts another move (`Melee.cancel`, `beginAttack`), when the chest is 0.9 m from its place (the player was thrown clear), when gore loses the body, and after 0.5 s whatever happens. A guest holds the body when the host's kill reaches it (`coop.world.whenKilled`), if the blade is still in. The energy blade's kill is vaporized: nothing to hold, the pull-out dry and silent as before. Measured on the Test Range (`KAT=stabkill tools/scripts/katana-range.mjs`, a trooper on 1 health): the hips stay at 0.96 m while the blade is in, then fall to the floor in 0.6 s and come 0.45 m toward the player; 0 errors. **The stab is 0.4 s** (2026-12-05, branch `katana-all`; was 0.26 s): at 0.26 s a killed body was on the blade only 0.12 s before the pull-out, too short to read. The tip still arrives 80 ms after the click (`impact` 0.2); `STAB_SINK` goes in over 0.12 (48 ms; 0.08 of the old move sank 0.67 m in one frame), holds to 0.825 and is out by 0.935, so a kill stays on the blade 0.25 s (measured on the range: 0.255 s from the kill to the pull-out, the chest steady at 3.29 m and 0.97 m high). `mult` went from 1.2 to 1.85 to keep the stab's damage per second. Held right click raises the guard after the stab, so 0.14 s later than before.
- *The guard's cut point* (`melee/deflect.ts`, `Combat.deflected`). A shot the katana's guard takes is cut in front of the eyes, not at the body: at the point of its path nearest a spot 0.6 m ahead of the eye and 0.1 m under it, kept within 0.25 m of that spot and inside the middle of the screen (`CUT`: 0.35 across, 0.35 up and 0.3 down per metre ahead; a shot at the chest otherwise sparked 77 % down the screen). There: the sparks (10 a block, 24 a parry), the end of the incoming tracer, the shot's two glowing halves (`fx.bulletHalves`, `fx/recipes/halves.ts`: 15 degrees either side of its line, 1.4 m in 90 ms, two pooled bolts, harmless — omitted when the bullet ricochets or an explosive is deflected), the parry or ricochet's start, and the viewmodel's snap cut (`viewmodel.deflect(x, y, z, parry)`, view space; `Melee.guard` no longer plays `block`). The parry's short freeze is as it was. The riot shield's block is untouched (it still sparks where the shot met it). Measured: seven shots cut at 48 to 51 % across, 65 % down, the tracer ending on the sparks to the millimetre.
- *Its sounds* are the katana's own since 2026-12-05 (`docs/notes/audio.md`, "The katana"): `katana_swing_light` for swings 1 and 2, `katana_swing_heavy` for 3 (its old clank on a miss, `SWORD.chain[2].extra`, is no longer played), placed to peak as the blow lands (`SOUND_PEAK`); on a body `katana_flesh_hit`, a kill `katana_slice_kill` (from gore as a body is cut in two), the energy blade `katana_energy_sear`; plates, hulls and walls `katana_hit_armor`, `_machine`, `_wall`; the guard `katana_guard_raise`, `katana_deflect_block`, `katana_deflect_parry`, and `katana_perfect_parry` (owner-supplied, mono 160 kbps, pitched randomly across `[0.6, 1.6]` once per successful parry click); `katana_draw` (the energy blade `katana_energy_ignite`, its swing `katana_energy_swing`, its hum `katana_energy_hum`); the dash `katana_dash` (the Furrow's bayonet keeps `blade_dash`). Limbs and heads the katana's edge takes play `katana_sever` and `katana_behead` in place of `limb_rip`. A teammate watching hears the same (`audio/severSound.ts`, shared by `audio/reactions.ts` and `net/world/hits.ts`), nothing for the energy blade's cauterized cut. The Flying Slash's first sound on a body is told to the teammates and heard where it struck, however far off. **A stab on a body** (owner, 2026-12-06: "play one of these sounds, and then immediately afterwards the pulling-the-sword-out-of-someone sound; we don't stick them anymore with the stab, but we want to represent that feeling with the retraction of the blade"): the stab and each of the flurry's six play `katana_stab_in_out` at the contact in place of `katana_flesh_hit`: one of the owner's five chops (`katana_stab_hit`, level 0.23, `katana_flesh_hit`'s), then `katana_stab_rip` at 0.55 starting 0.18 s later (`STAB_RIP_GAP` in `audio/catalog.ts`; the chops' main hit is over by 165 to 230 ms). A stab kill plays `katana_stab_in_out_kill` (chop 1.2, rip 0.75) in place of `katana_slice_kill`; a stab that beheads keeps gore's `katana_behead` and adds the rip alone (`katana_stab_out`). The pull-out (`STAB_SINK`, `pullFx`) is now silent, on every screen, so the rip is never heard twice. Teammates are told each flurry stab's first contact, not only the swing's first, so they hear every pair (`Melee.toldJab`). The stab kill still holds the body on the blade until the pull-out (`StabHold`, unchanged). **The flurry: six chops, one pull-out** (owner, 2026-12-06): its six pairs 0.12 s apart ran into one flat 0.9 s smear, each pull-out on the next chop. Stabs 1 to 5 now play `katana_flurry_hit` (the chop alone, cut 0.11 s in so each starts from near silence; `_kill` on a kill and into a held body), the last `katana_stab_in_out` (`_kill`): its chop, then the one pull-out 0.18 s later. A last stab that meets nothing while the blade was in him plays the pull-out alone (`katana_stab_out`). Teammates are told each one (`melee:fx` `sound`). Measured: `docs/notes/audio.md`, `katana_flurry_hit`.
- *The flurry holds him on the blade* (owner, 2026-12-06: "When in our regular stab you hold the body on the blade, can we do that for the flurry stabs?"; numbers in `FLURRY_SINK`, `melee/stabSink.ts`). Stabs 1 to 5 strike with no push (force 0.001: a strike's 0 is read as the type's default), so a man stays where the first stab met him and all six land at the same distance; before, each pushed him 0.2 to 0.3 m (1.8 m to 2.72 m over six on the range), and a man from 2.1 m was pushed out of the 3 m reach before the sixth. Each stab sinks the blade a short way in and out with the hands (0.2 m, 0.24 in a body; see `viewmodels.md`, the flurry). A stab that kills him starts the stab's `StabHold` for the rest of the move (up to 0.75 s, `FLURRY_SINK.cap`), the remaining stabs go into the held body (the kill's chop, a little blood at the wound, the sink), and at 0.9 of the move the last stab's pull-out (`Melee.flurryPull`) throws it off toward the player (2.4 m/s) and down (0.6 m/s) exactly as the stab kill's does, with the pull-out's blood jet, the gush and the bloodier blade. The flurry no longer has its own `fling` (it was 160, a radial throw away from the player on a kill on the last stab). A man still alive at the last stab is let go by it along the blade at 40 newton-seconds (`FLURRY_SINK.release`: about 0.8 m/s on a Trooper, 0.1 m). It went toward the player at first, but a hit's push is also the line its stab hole is bored along, and turned round it bored the hole out into the air in front of him. Measured on the Test Range (a trooper 1.6 m off, AI off): all six stabs land at 1.6 m, then he is let go 0.1 m; a trooper on normal health dies on stab 2 or 3 and is held through the rest. In co-op the hold goes over the stab's `melee:fx` `hold` (its `x` now the seconds it may last, 0 from an older build reads as the stab's 0.5, at most `FLURRY_SINK.cap`) and `pull` rows; a guest holds the body when the host's kill reaches it, if the flurry's blade is still in him. The flurry tells its hold at his chest along the line from the eye through it (a flurry stab can land off the crosshair, its wound then at the swing's edge, not on him), and every teammate's `StabHold` (the stab's too) looks for the body down that line and 0.35 and 0.7 m lower (`ADOPT_DROP`): a guest's hold arrives a round trip after the host's body began to fall. The flurry's hold, sink and pull-out work whether or not the crosshair meets him; only the drawn sink needs it. `tools/scripts/coop-fx-matrix.mjs` row `sword-flurry-hold` (slash, stab, stab at a husk on 215 health) proves the chops, the hold and the pull-out on every screen. Every flurry stab pokes its own hole in a different place on his trunk (2026-12-06, `FLURRY_SPREAD`; `docs/notes/gore.md`, the stab hole), the stabs into the held body too. Each thrust uses the same entry and withdrawal sprays as a single stab. Sword and Shiv thrusts draw a soft 88 ms ring and three fine lines converging on the entry point (`fx/recipes/misc.ts`, `thrust`). Each flurry jab has a smaller ring. The effect scales down up close and uses the same position and radius on every screen.
- *What the katana's cuts do to a body* (2026-12-06, branch `katana-cuts`; `docs/notes/gore.md`, "Katana cuts"). A killing cut
  across the neck beheads (6 cm under to 8 cm over the neck joint), one within 8 cm of a limb joint takes the limb off there,
  and only the rest is sliced. A stab into the trunk bores a 3 by 6 cm slot through him that bleeds from both ends. A hit that
  cuts nothing off leaves a gash along the blade's line, up to 45 cm. **Every contact shakes the camera a little**
  (`KATANA.hitShake`, `Melee.contactShake`): shake 0.004 on a hit (about 0.002 rad either way, a third of a pistol round's
  0.0062 rad kick), 0.008 on a kill, 0.02 on the cleave, and a jolt against the swing's way across the screen of 0.002, 0.0035
  and 0.006 rad; plates and machines too, never a wall (its own kick stays), a deflected round or a teammate's screen. The
  swing's own `shake` on its first contact is kept; there is no screen-shake setting to read. Measured: each of three bodies
  in one swing now gets its 0.149 trauma and its jolt, where the second and third got nothing.
- *A killing cut bursts the armour it goes through* (2026-12-06, branch `katana-armor-break`; `docs/notes/gore.md`, "Armour the
  cut goes through bursts"). Every plate or helmet the kill's slice plane crosses (`gore/armourCut.ts`) breaks with the plates'
  own break, always in shards, thrown along the blade; one it misses stays on. The blade meets only a plate its plane touches,
  so a neck cut goes in under the helmet and the head flies off with the helmet on (before, the helmet covered the neck and
  broke). All the katana's cutting kills (chain, cleave, tornado, flying slash); not the stabs, the flurry or the
  energy blade. Every screen in co-op (`plates` event).
- *Removed 2026-11-15*: the charged sweep on held right click (`SWORD.area`, `KATANA.area`) and the finisher slam on right click after swing 2 or 3 (`SWORD.finisher`, a radius 8 blast). The player's own ground slam is not the katana's and is untouched.

**The katana's combo moves.** Slashes (`s`, left click) and stabs (`t`, right click) make a chain; a move fires when the chain ends with its input, the longest first, and empties the chain (`combo.ts`, `readCombo`). Slashes alone and stabs alone never spell anything, so held fire and mashed stabs stay plain swings. Each move ends the slash chain, calls its name small under the crosshair (`HudSystem.callout`, `ui/hud/callout.ts`) with `katana_shing`, and hits as `sword_<move>`, so a kill feeds the last gun like any sword kill.

| Move | Input | What it does | Look |
|---|---|---|---|
| **CLEAVE** | slash, slash, stab | Overhead, straight down: 2.6 times the row, reach 2.8 m, a 97 degree upright slab, splits a body down the middle. Lands 0.18 s (`impact` 0.36) into a 0.5 s swing, with a 0.7° look-up `lean` (`[0.012, 0, 0]`) on the click; a switch waits for it (`committed`). Locks and dashes like a stab | Raised high on the right by 80 ms, slammed down into the floor at 180 ms (planted blade + white `finisher` crescent, floor slash decal, `fx.slam`, sparks, heavy stop and kick), then pulled straight back 0.12 m along its own line (400–500 ms) |
| **TORNADO** | slash, slash, slash, stab | Two full turns in 0.5 s (three front crossings at 60, 160 and 260 ms; blow lands at 60 ms, `impact` 0.12): everything within 2.7 m all round, whatever the look, cut across the waist, kills thrown outward. 1.5 times. Never steps or dashes | Flat blade carried round twice with rings of light under the eye, shock ring and dust at the feet, yaw and roll kick, stood up flat on the left (`RAISED`) by 380 ms |
| **FLYING SLASH** | stab, stab, slash | A flat cut in 0.42 s that gathers low right and launches a crescent of light at 0.168 s (`impact` 0.4, moved from 0.12 / 50 ms on 2026-12-05) down the crosshair at 34 m/s, out to 32 m: every body within 1.7 m of its line and its thickness is cut on its plane (1.6 times), and it bursts on the first wall (a `finisher` explosion of radius 3.5, 90 damage, no harm to the player) | Blade heats to full by 120 ms, snaps across at 168 ms and brakes held on the left while a blue crescent flies off (redrawn every 0.55 m) and bursts on the first wall |
| **FLURRY** | slash, stab, stab | Six alternating stabs in 0.55 s (`out` at 25, 92, 183, 275, 367 and 458 ms) down the crosshair to 3 m, each striking anew for 0.55 times. He is held on the blade (2026-12-06, `FLURRY_SINK`): stabs 1 to 5 push nothing, a body a stab kills is carried on the blade to the last stab's pull-out, which throws it off as the stab's does. Locks and dashes like a stab | Six rapid alternating left/right thrusts around the crosshair, rising `katana_stab`, final thrust pulled straight out with sink |

Numbers are `KATANA.moves`, `KATANA.wave` and `KATANA.flurryStabs` in `melee/data.ts`; inputs are `COMBOS` in `combo.ts`. `tools/scripts/katana-live.mjs` plays each move on the Test Range and freezes the world for stills (`tools/out/katana/`).

| | Shiv (`knife`) | Prybar (`crowbar`) | Spade (`shovel`) | Cosh (`baton`) |
|---|---|---|---|---|
| Damage, type | 32, a cut | 60, a blow | 60 a blow with the face; 96 a cut with the edge | 10, a blow |
| Swings | 2, 0.17 s and 0.18 s | 2, 0.4 s and 0.44 s | 2 flat, 0.58 s and 0.62 s | 3, 0.23, 0.23, 0.3 s |
| Right click | thrust, 2.4 times | overhead, 1.75 times, waits 0.24 s | the edge, overhead, waits 0.29 s | a jab |
| Reach, step | 1.6 m, 0.6 | 1.9 m, 0.7 | 2.3 m, 0.7, and 150 degrees wide | 1.8 m, 0.6 |
| Push (`force`) | 25 | 110, 190 overhead | 300 | 95, 120 on the third, 150 the jab |
| Draw | 0.08 s | 0.2 s | 0.3 s | 0.12 s |
| Its point | 3 times on a back turned (`bonus.behind`, cos 0.3) or anyone reeling, falling, down or getting up | breaks the limb it lands on; through plate for 1.5 times | the face throws what it kills; the edge takes a head at the neck | knocks people down and barely hurts them |

How each gets there, all through the data a hit carries and the systems that already read it; nothing in `src/gore` or the ragdoll, reaction and wound code changed:

- *Where a flat club swing lands.* A ray at the middle of a Trooper at a walking look (pitch -0.12) meets his neck, which is the head region: a Prybar or Spade blow there killed him (60 times `headshotMult` 1.5) and burst his head. So a club's flat swing (`type: 'melee'`, not a thrust) casts its ray at the side the blow comes from, 0.55 then 0.3 of the body's radius out (`SIDE_BLOW`), and at the middle only if both pass the body. Live, the same blows now land on the arm on that side. A deliberate blow at the head is still a head blow.
- *Blows are `type: 'melee'`* with `severMult` 0, so no limb pool is worn and nothing is cut. Butcher (`alwaysSever`) does not change that: a blade under Butcher takes everything, a club still takes nothing. `gore/wounds.ts` already strains the struck bone by a melee hit's full damage, and `WoundTuning.breakAt` is 60 for a man-sized limb: one Prybar blow on an arm or leg breaks it, and a broken arm or leg is what `DamageModel.updateMaim` reads. Measured live: a Prybar blow on a Trooper's arm took 37 and broke it.
- *Staggers and knockdowns* are `src/enemies/reactions.ts` reading the push: a blow's `force` over the body's mass plus its share of health. A Cosh blow to the head floors a body whatever its health (`HEAD_KNOCK_FORCE`, 15 N·s). Measured live on a Trooper, one Cosh blow a third of a second: 55, 45, 32, 22, 12, dead, down from the first blow to the last. A head counts as a head for clubs and the Spade (`heads`); for the katana and the Shiv a head is the chest, as a sword cut always was.
- *The Shiv's bonus* reads the real enemy's `stagger`, `downed`, `rising` and `fallIn`, and its `yaw`, through a structural cast; nothing on `EnemyInstance` changed. Live: one cut on a Gunner's front, 32; on its back, dead.
- *The Prybar on plate* is the shaped charge's rule (`StrikeOptions.charge`): on a body with a plate left the blow is 1.5 times and goes through the plates. A Riot's shield still stops it. Live: a Brute took 98 from the overhead and had its arm broken.
- *The Spade's face* throws a body it kills with `Physics.radialImpulse` from 0.8 m behind the body along the swing, radius 1.8, strength 120 (`fling`), which is how a blast throws one, and gore's own listener carries the ragdoll. A single impulse on one bone is capped at 6 m/s (`RagTuning.maxImpulseSpeed`), which would barely move a body. Live: a Trooper killed by the face lay 2.7 to 2.9 m from where it stood (three runs), against 1.0 to 1.2 with the bone impulse alone and 1.8 to 2.3 for the shotgun at 2 m. It also throws any corpse or knocked-down body within that 1.8 m.
- *The Spade's edge* is a cut (`type: 'slash'`, `severMult` 1.2). On a kill where it struck the head, it sets `slicePlaneNormal` across the neck, from the neck bone toward the head, so `gore.slice` takes the head off there, whichever way the swing went (`beheads`). Live: every edge test reported the kill as sliced at the head.
- *A club kills and leaves the head on.* The one hook outside the weapons: in `DamageModel.lethal` (`src/enemies/damage.ts`), a head kill typed `'melee'` ragdolls the body limp, as a light round's head kill on an outpost body does, instead of going to `gore.headshot`, which bursts a head at 40 damage or more. Only key 5's blows strike an enemy typed `'melee'` (enemies hit the player with it, never each other), so no other weapon's kill changes. The Spade's edge still takes a head, with its slice plane, which is tested before this.
- *Kills on key 5 feed the last gun*, count for the Commander's melee habit and for Adrenaline (`progression/index.ts`), as sword kills did.

**Lunge** (`?blade=old` only). A dash at 30 m/s for 0.16 s toward the target, renewed every frame and homing on it. A single shove is worth about a meter once ground friction has had it (`15^2 / (2 * stopDecel)`).

**Slices cost about 5 ms each.** A sweep slices 3 kills per frame and the rest ragdoll. A full Lance shot splits 3, one a frame of its sweep.

Measured over 80 s of the real game, with the bot holding the trigger on the SMG and only collecting what it runs over: reserve fell from 360 to 180 by wave 2, then 5 ammo pickups took it to the 720 cap, across 59 kills and 3 waves. It never went dry. The old wave-2 dry-out came from a 240 reserve running out before the first pickup, with a bot that does not chase drops, so the fix there was the bigger SMG reserve and the fallbacks, not more drops. One pickup is 180 SMG rounds and the economy now leans generous. If that turns out too loose, cut `PICKUP.ammo` in progression before touching the reserves.

**The weapon light** (`<gun>Light` in `mods.ts`, `LIGHT_GUNS`: SMG, Gimlet, Harrow, Awl, pump, Thresher, Deuce, Judge, Rivet,
Ultramag, Autoraffica; not the heavies or the Sabot). One mod a gun, as every mod is; it changes nothing in the row. 150 credits from
wave 0 in the Crucible and Endless Humans (Office and Kill House included: they sell from `MOD_WARES`). Always on while fitted and in
hand: there is no key. The beam is one `THREE.SpotLight` the viewmodel rig makes at boot and keeps in the world scene
(`rig.ts` `torch`, `updateLight`), at intensity 0 while no fitted light is held, because adding or taking away a light recompiles every
lit shader (measured: 2 to 4.8 s on the first frame after taking it out). It runs from the muzzle to the point 20 m down the line of
sight: 140 cd, 23-degree half-cone, penumbra 0.6, out to 30 m, falling off as 1/d (at 1/d^2, enough to light the server room burnt out
a desk 1.5 m away in the lit office). `materials/patch.ts` skips the BRDF where the spot is dark or out of its cone. No shadow: the engine
does not run three's shadow maps, so one would mean turning them on with a depth pass of its own. Cost, GPU-synced best-of-10 in the
Office server room at 1440x900 (`tools/scripts/light-live.mjs`): 16.46 ms with no spotlight, 16.47 dark, 15.3 on, all within noise.
The part is `models/light.ts` (`weaponLight`, glow `torch`): on the left rail of the long guns ahead of the off hand, under the Deuce's
barrels (inside `barrels`, so it breaks open with them), under the Judge's barrel and the Rivet's dust cover, and on the left of the
Ultramag's dust cover, since the laser has its rail. Stills: `tools/scripts/light-shots.mjs`, `tools/out/light/`. Co-op: a friend's
light is one of three spotlights made with the session (`friendTorches`, `src/net/remote.ts`), lit while their kit says the gun in
their hand has its light fitted.

## Tuning

| Want | Change |
|---|---|
| Weapon stats, sound, kick, shake | `WEAPONS` row. `kick` is camera radians, `shake` is first-game intensity, `recoil` is viewmodel only |
| Which gun takes limbs | `canSever` in its row, then `severMult` for how readily |
| What a gun goes through | `penetration` and `bodyCost` in its row. What things cost: `PENETRATION` |
| Reach | `falloff` in its row: `from`, `to`, `floor`. Unset is full damage at any range, which is every gun but the SMG (35 to 80 m, half) and the Rivet (25 to 55 m, half). `?reach=0` takes it out of every gun |
| A new family member | See "Adding a family member". Its key order is where its row sits in `WEAPONS` |
| The Quiver | `TUNING.quiver`: mark rate, cone, turn rate, weave, speeds, blast. Damage and salvo gap in its row |
| The Thresher's climb | `climb` in its row. `?climb=0` takes it out |
| Key 4 as it was | `?slot4=old`: the autocannon first and from the start, the Sabot with it, no autocannon in a cache |
| The Trommel's rate, round, shake, kick | Its row, `buzzsaw`. Spin-up, run-down and the rate's climb: `TUNING.buzzsaw` |
| A burst | `burst` in the row: `radius`, fragment `damage`, `scale`. Fragment push and the shake of one nearby: `TUNING.burst`. Its look: `src/fx/recipes/cannon.ts`. `?burst=0` takes it out |
| How much a heavy gun slows the player | `slow` in its row, and `TUNING.buzzsaw.moveSpeed` for barrels turning. How fast it comes on, and the speed it leaves alone: `TUNING.handling`. `?slow=0` takes it out |
| How often the Piledriver bursts a body | `gib` in its row, a chance a round |
| The door gun | `DOOR.gun` in `src/progression/callins/heliData.ts`. `?doorgun=old` is the M134 |
| Key 8 as it was | `?slot8=old` |
| What fires a gun | `mode` and `round` in its row |
| The Lance through walls | `TUNING.lance.penetration` (thickest wall), and `walls` on `rail` (how many; the old gun reads `TUNING.lance.walls`) |
| The Lance's charge | `TUNING.lance`: `tapTime`, `chargeTime`, `marks`; the charge-up's look and shake `inhale` |
| The rail shot (beam mode tap) | `TUNING.lance.rail`: `cost`, `damage` (a share of the row's), `pierce`, `walls`, `cleave`, `pierces`, `burst`, `burstDamage`, `weight`, `width`, `linger` |
| The sustained beam | `TUNING.lance.beam`: `cost`, `seconds`, `dps`, `tick`, `radius`, `burn`, `push`, `trauma`, `width`, `sheath`, `thick`, `thin` |
| The giant ball | `TUNING.lance.giant`: `cost`, `speed`, `size`, `life`, `blast`, `damage`, its blast's `scale`, `shake`, `playerPush` |
| Vaporized bodies | `VaporTuning` in `src/gore/index.ts`: `max`, `seconds`, `sag`, `rise`, `lift`, `drag`, `spin` |
| The plasma ball | `TUNING.lance.ball`: speed, damage, `force` (what floors a body), splash, size. Rate: `interval` in the row |
| The chain of bursts | `TUNING.lance.chain`: `first`, `gap`, `perFrame`. What a burst is: `EXPLOSIONS.plasmaBurst`, its look in `src/fx/recipes/explosions.ts`, what it does to a body in `BLAST.rings` |
| How many bodies a full beam strikes a frame | `TUNING.lance.sweep.perFrame`, and `cleave` for split kills a frame |
| The full shot's weight | The row's `kick`, `shake`, `fovPunch`, `recoil`; `HIT_STOP.lanceShot`, `lancePerExtraKill`, `lanceMax`; `TUNING.lance.fovPull`, `punchTime`, `push`, `recover` |
| The Lance as it was | `?lance=old` |
| The exit crater | `EXIT_CRATER` and `EXIT_FLASH_SCALE` in `Combat.ts`. Its look: `exitHole` in `src/render/materials/decalAtlas.glsl.ts` |
| Ammo pressure | `reserve`, `maxReserve` per weapon, `TUNING.ammo` |
| Rocket jump | `TUNING.rocket.playerPush`, `selfDamage`. `EXPLOSIONS.rocket.selfCap` |
| Key 5's swings and reach | `MELEE[id]` in `melee/data.ts`: `chain`, `heavy`, each swing's `reach`, `arc`, `width`, `impact`, `force`, `sever`, `fling`; `step`, `pointBlank`, `bonus`, `armour` per weapon. Damage, push and draw in the `WEAPONS` row |
| The katana's specials | `KATANA.dash`, `.stab`, `.lock`, `.moves`, `.wave`, `.flurryStabs`, and `KATANA_RICOCHET` (ricochet/explosive/tank-shell deflection) in `melee/data.ts`, the combo inputs `COMBOS` in `melee/combo.ts`; the guard `SWORD.windup`. Its swings' timing and damage are still `SWORD.chain`. `?blade=old` is the slashes' reach before this |
| Blast feel | `EXPLOSIONS[kind]`: `shake`, `shakeRange`, `edgeDamage`, `impulse`, `selfCap` |
| What a blast does to a body | `BLAST` and `OUTCOMES` in `src/enemies/blast.ts` |
| Armour against rockets and shells | `SHAPED_CHARGE` |
| Push on bodies | `force` in each `WEAPONS` row, `TUNING.shotgun.pointBlankForce`, `TUNING.blastForce`, `EXPLOSIONS[kind].impulse`. Bands are in `src/gore/forces.test.ts`, the measured table in `docs/notes/lab.md` |
| Impact | `HIT_STOP`. 30 ms reads as a punch, 100 ms as a stumble |

## Testing

```
nice npx vitest run src/weapons/families.test.ts --testTimeout=60000      # 16: the table, the keys, the wheel, ownership, per-member ammo, the dry-gun order
nice npx vitest run src/weapons/swarm.test.ts --testTimeout=60000        # 32: painting, stacking, release, turn, retarget, weave, the fuse, the Quiver's helix salvo, the Rocket's laser, the Thresher
nice npx vitest run src/weapons/penetration.test.ts --testTimeout=60000   # 48: budget, the per-wall rule, wall probe, hitscan, bursts, every gun, the Lance, projectiles at 30/60/144
nice npx vitest run src/weapons/heavy.test.ts --testTimeout=60000         # 33: key 8's table, the cannon's rate and bursts, fragments, the heavy machine gun through walls, the slowdown and its moves, the door gun
nice npx vitest run src/weapons/melee/sweep.test.ts --testTimeout=60000   # 24: reach, arc, slab, thrust, point blank, nothing behind, every swing of key 5 held to its reach, reaching down
nice npx vitest run src/weapons/melee/melee.test.ts --testTimeout=60000   # 26: the katana's reach, step, wall, dash, stab, lock, combo moves and guard on real Rapier; the four's damage, type, bonus (back, reeling, down), plate, chain, key 5, a Skitter at the feet, Butcher
nice npx vitest run src/weapons/melee/combo.test.ts --testTimeout=60000   # 4: the katana's combo inputs
nice npx vitest run src/weapons/altammo.test.ts --testTimeout=60000       # 8: the right click toggle, exploding bolts in a moving man and a wall, Raufoss through cover, through a man, and inside a plated man
nice npx vitest run src/weapons/autoraffica.test.ts --testTimeout=60000   # 13: the burst, smart aim: R hold and tap, full auto into the head in the circle, semi with none, sight, holding and handing on, track and rest
nice npx vitest run src/weapons/gimlet.test.ts --testTimeout=60000        # 13: the stats against the SMG and Harrow, reach, the ACOG's power, issued mods, one optic, R tapped and held, auto/burst/semi, the Harrow's auto/semi, the launcher and the rifle on auto
nice npx vitest run src/weapons/lance.test.ts --testTimeout=60000         # 52: the charge and the cell, the chain's pool, a tap, each stage, the sweep and its corpses, the bursts at 30/60/144, walls, armour, the FOV punch, what cancels it

node tools/shot.mjs --url "/?map=range" --script tools/scripts/gimlet-live.mjs --wait 500 --timeout 240 \
  --dpr 2 --w 1440 --h 900 --out tools/out/carbine/live.png   # the Gimlet: hip, the ACOG at a man 55 m down the range, the red dot, the
                                                             # launcher fitted, up and reloading, the Harrow's ACOG. GIMLET_ONLY=hip,acog,dot,launcher,harrow;
                                                             # GIMLET_ONLY=shop with --url "/?autostart=1": Procurement's two pages
node tools/shot.mjs --url "/?map=range" --script tools/scripts/families-live.mjs --wait 500 --timeout 280 \
  --dpr 2 --w 1440 --h 900 --out tools/out/fam/live.png      # real keys and real enemies on the range's piercing gallery.
                                                             # FAM_ONLY=keys,gallery,holes,tracer,shield,hellfire,lance,reach,exits,cost
node tools/shot.mjs --url "/?map=range" --script tools/scripts/melee-live.mjs --wait 500 --timeout 300 \
  --dpr 2 --w 1440 --h 900 --out tools/out/melee/live.png   # key 5 on a line at 1.5 to 8 m, the dash, the bonus, a break, the fling, the edge
                                                             # MELEE_ONLY=keys,reach,four,back,baton,crowbar,fling,edge,dash
node tools/shot.mjs --url "/?map=range" --script tools/scripts/swarm-live.mjs --wait 500 --timeout 300 \
  --dpr 2 --w 1440 --h 900 --out tools/out/swarm/live.png    # keys, a five-man arc painted and killed, a Juggernaut, a tank, a tap, the Thresher
                                                             # SWARM_ONLY=keys,paint,stack,heavy,tank,tap,thresher
LANCE_ONLY=chain,partial node tools/shot.mjs --url "/?map=range" --script tools/scripts/lance-live.mjs --wait 500 --timeout 285 \
  --dpr 2 --w 1440 --h 900 --out tools/out/lance/live.png --quiet   # LANCE_ONLY=tap,stages,chain,partial,twenty,walls,heavy: two or three
                                                             # steps a run. Results in tools/out/lance/live.json, stills beside it.
                                                             # The same with "/?map=range&lance=old" drives the old gun (old-*.jpg)
```

`/?sandbox=range&only=quiver` and `&only=thresher` run their checks at 30, 60 and 144 fps. `&only=lance` runs the Lance's (38), and `&only=lance&lance=old` the old gun's (8).

```
/?sandbox=range                 # stepped clock, stand-in enemies, every number exact at 30/60/144 fps
/?sandbox=range&only=sword      # tests whose name contains the text

RL_GROUP=guns node tools/shot.mjs --url "/?sandbox=range&live=1&load=husk,trooper,smg,pistol,brute,minigun" \
  --script tools/scripts/range-live.mjs --wait 1000 --timeout 220 --out tools/out/rl-guns.png
```

`range-live.mjs` is the real game with waves off: real map, real enemies, real gore. Groups are `guns`, `heavy`, `sword`, `perks`, `view`, `world`. `RL_ONLY=a,b` reruns named steps. Kills in these runs trigger real perks, so a later step can be running under Blood Thirst.

```
node tools/shot.mjs --url "/?map=range" --script tools/scripts/heavy-live.mjs --wait 500 --timeout 290 \
  --dpr 2 --w 1440 --h 900 --out tools/out/heavy/live.png    # key 8 in the real game. HEAVY_ONLY=view,rotary,hmg,gallery,slow,cost,door
HEAVY_ONLY=doorwalls node tools/shot.mjs --url "/?map=killhouse&autostart=1" --script tools/scripts/heavy-live.mjs ...   # the door gun, sight held on men behind cover
node tools/shot.mjs --url "/?map=range&slot8=old&doorgun=old" --script tools/scripts/heavy-switches.mjs ...              # what the switches leave
```

A still at dpr 2 takes ten to twenty seconds on a busy machine and the game runs on while it is taken, so `heavy-live.mjs` times everything in the page and takes its stills after. Run it a few steps at a time: the whole list does not fit one 290 s slot.

## Verified

**Key 5, after review** (`tools/out/melee-fix-live.mjs`, Test Range, AI off, no console errors). A Trooper 1.9 m out at a walking look: the Prybar's first swing hit his left arm, 60, arm broken, 24 left; the Spade's face the same arm, broken, on the floor; the Cosh the arm for 10. Aimed at the head (pitch 0.02) the Prybar and Spade kill with the head on (`headOff` false), as does a Prybar kill at 30 health. A Skitter 1.2 m out at a walking look: one swing of each of the five struck and killed it (it had been 0 for the four and only the katana's first swing). The Cosh floored a Trooper in four blows and threw it 3.7 m; walked up to 1.3 m, one Shiv cut at a walking look took 96 (three times) and killed it. The Spade's edge at the head: sliced at the head, two of two. `sweep.test.ts` 24 of 24, `melee.test.ts` 18 of 18, `/?sandbox=range&only=sword` 68 of 68, `&only=melee` 38 of 38.

**Key 5** (melee stream). `sweep.test.ts` 16 of 16, `melee.test.ts` 15 of 15, `families.test.ts` 18 of 18. `/?sandbox=range` 315 of 315, its sword and melee groups at 30, 60 and 144 fps; `&only=sword&blade=old` 59 of 59 on the old reach. `melee-live.mjs` on the Test Range, real keys and mouse, Troopers with AI off at 1.5, 2.5, 3.5, 5 and 8 m to their fronts, no console errors:

| Thing | Result |
|---|---|
| Keys | `5` five times from the sword: Shiv, Prybar, Spade, Cosh, Sword. The HUD strip reads `5 SWORD SHIV PRYBAR SPADE COSH` |
| Katana held 1 s, standing | 1.5, 2.5 and 3.5 m sliced, 5 and 8 m untouched; the player stepped 1.9 m over three swings |
| The four, each held 1.2 s | Shiv and Prybar killed the first three, 5 and 8 m untouched. Spade: one dead, two at 31 and 28 with a bone broken each. Cosh: one dead, two on the floor |
| Dash | Running in from 9.4 m and swinging at 6.9: 30 m/s, cut on arrival. Standing at 6.5: no pull, nothing struck |
| Shiv | One cut, a Gunner's front: 90 to 58. Its back: dead |
| Prybar | A Trooper's arm: 37 and broken. A Brute, overhead: 98, arm broken, through its plate |
| Spade | Face kill: hips 2.94, 2.74, 2.94 m from where it stood. Edge at head height: sliced at the head, three of three |
| Cosh | A Trooper, a blow every 0.38 s: 55, 45, 32, 22, 12, dead, on the floor from the first |

In the real game against real enemies, with `range-live.mjs`, zero console errors in every run. `/?sandbox=range` passes 202 of 202. Its SMG checks read the rate from the table now: they had been failing since the SMG went to 10 a second. Its dry-gun group checks the hand-over twice: to the Harrow, and with the Harrow dry too, to the shotgun, which is the semi-auto the re-armed press exists for.

Families and penetration, with `families-live.mjs` on the Test Range, real keys through pointer lock:

| Thing | Result |
|---|---|
| Keys | `1 1 1 2 1 4 4 6 6 Q 1` drew Harrow, SMG, Harrow, Shotgun, Harrow, Autocannon, Sabot, Judge, Rivet, Judge, Harrow |
| HUD | One cell per key, two pips on 1, 4 and 6, the held member's lit. Under the name: `1 SMG HARROW` |
| Sonar, then Sabot | Trooper drawn red through the 0.3 m wall. One shot killed all five in the gallery, behind 0.3, 0.6, 1.0 and 1.6 m of concrete and a steel sheet. Five Brutes the same |
| Harrow | Killed the Trooper behind the 0.3 m wall, nobody behind the 0.6 m one |
| SMG, Rivet | Nobody behind any wall |
| Autocannon | Shell burst on the first wall, nobody behind it hurt |
| A projectile with `penetrate: 5` | All five |
| Sabot at a Riot facing you, two Troopers behind him | All three dead: the Riot took the full 600. It took nothing before, and the two behind him died |
| Harrow at the same Riot | Blocked by the shield, as every round that is not armour-piercing |
| Hellfire Rounds from the real perk, a Trooper 8 m out | First burst 7.8 m out, on him, for the SMG, the Harrow and the Sabot. The Harrow and the Sabot went on and burst again where they stopped, 26 m out |
| Lance, full charge down the gallery | Bays behind the 0.3 and 0.6 m walls dead, the third wall stopped it. The gallery cannot tell its rule from a 1.6 m total; the tests can |
| Reach, one round each at 50 m (historical, before the 2026-11-16 Harrow tune) | SMG 21, Harrow 50 (now 60), Rivet 18 |
| Exits through the 0.3 m panel: three darts square on, at 32 and at 46 degrees, and one Harrow round | Four pale craters on the far face, round and whole at every angle, the Harrow's the smallest; from nearly edge on the 46 degree one lies flat. The near face has four dark pinholes. `tools/out/fam2/fix-exits-*.png` |
| `?families=0&pierce=0` | Keys stay on SMG, Autocannon, Judge. No gun goes through anything |

| Thing | Result |
|---|---|
| SMG | Live 18 rps through hit-stops and load, exact 20 at 30/60/144 fps in the range. Reload 1.08 s on the game clock, mag to 30 |
| Headshots | Yellow chips, `headshot` layer, 28 ms stop on a survivor, gore.headshot on a kill |
| Shotgun | Point-blank trooper: 2 limbs severed, then dead. Brute: armour blocked 4 pellets, dead in 5 shots |
| Judge | One headshot, 2 ricochets, 3 dead husks, all counted as headshots |
| Buzzsaw, before its rework into the Trommel | 49 rps once spun, nothing before 0.44 s, limbs come off a brute. Held 10.3 m/s against a 10.5 target live. See "Key 8, measured" for the gun as it is |
| Kiln | Trooper burning for 4 s, fire spread to the husk beside it, both died of it |
| Rocket | Trooper at 14 m gibbed. Jump plus rocket in open sky: 16.2 m peak, 13.5 HP. Reloads itself |
| Autocannon | FOV 90 to 30, look scale 0.268, scope overlay up, brute gibbed at 22 m with one shell, all restored on unscope |
| Lance | Full charge through a line: head kill and a body split in two, in one shot |
| Stakegun | Body kill: hanging 1.2 m off the floor, hips 0.16 m from the wall anchor 1.4 s later. Head kill pins. A severed forearm pins |
| Grenades | Thrown, 3 bounces, fuse, blast. Shot out of the air with the SMG. Hitting an active frontal enemy riot shield (`Projectiles.stepGrenade`) bounces off along the shield normal with sparks + `riot_shield_hit`/`grenade_bounce` and keeps its fuse running (never detonates on shield contact; bare bodies, flanks, and grenades bounced underneath still detonate/kill normally; synced identically on co-op host and guests) |
| Sword chain | 75, 94, 113 damage. Every kill through gore.slice, on planes that follow the swing: lengthwise, diagonal, flat |
| Sweep and finisher | 5 kills in one sweep, 3 slices then ragdolls. Finisher blast 0.20 s after the press, 120 ms stop |
| Lunge | Standing 8.5 m from a brute: 30 m/s peak, 6.2 m covered, swing connected |
| Guard | Trooper firing for 6 s: 6 deflects, 0 damage |
| Quick melee | Sliced a husk from the SMG, gun back in hand, reserve fed exactly 15 |
| Dry guns | SMG ran out, click, hand-over to the only loaded gun. Wave clear lifted reserves to the floor. The sword as last resort is range-tested only |
| Lens blood | Fired on a kill at 3.3 m |
| Blood Thirst | 12 pellets of 40, 12 tracers, mag untouched, one layer sound per pull |
| Hellfire | SMG rounds burst. Rocket killed a brute, trooper and husk 24 m apart with one blast id |
| Berserk | Left 71, right 71, 112 rps live, flash on both muzzles, mag untouched |
| Barrels | One SMG burst chained 9 barrels and killed 4 husks. A rocket chained 3. No doubled fireball or sound |
| Crane | Player rode 6.4 m of deck with 11 cm of drift. Own velocity stays 0 |
| Whole game | `/?autostart=1`, bot cycling all ten slots for 40 s: 2412 frames, no errors, p50 16.7 ms, p99 33.4 ms, max 183 ms under a load average near 40 |
| Whole game, after families and penetration | `/?autostart=1` with nobody at the keys: booted on the default map, ran until the waves killed the player, no console errors. A boot check, not a fight |

**Quiver, Thresher and key 4**, measured. Unit tests and the range sandbox (230 of 230) on a stepped clock; `swarm-live.mjs` in the real game on the Test Range with real keys:

| Thing | Result |
|---|---|
| Keys | `3 3 3 2 2 4 4` drew Rocket, Quiver, Rocket, Shotgun, Thresher, Sabot, Sabot (no autocannon yet). After `give('autocannon')`: `4 4` drew Autocannon, Sabot. A fresh run owns no autocannon |
| Paint | Five Troopers in an arc 20 to 28 m out: marks 0, 1, 3, 4, 4 at 0.12, 0.37, 0.62, 0.87, 1.12 s held; four different targets, four brackets, `LOCK 4/4`. All four marked died in every run after the fuse fix, the fifth was untouched |
| Rate | First mark 0.2 s after the press plus a frame at 30, 60 and 144 fps; missiles 0.1 s apart (one 30 fps frame of slack on the first gap) |
| One target | A Juggernaut alone: `JJJJ`, the bracket reads `x4`. 2600 to 2080 from one salvo. Four ROCKETs on the same Juggernaut: 260 |
| Tank | Painted on its hull four times; 1000 to dead from one salvo |
| Tap | Four dumb missiles, none aimed |
| Thresher | 10 shells in 2 s at 30, 60 and 144 fps; climb 0.106 to 0.112 rad over the 2 s; 20 shells then the drum reload. Live: a Trooper at 9 m dead with two limbs off |
| Hitch | Worst frame across a salvo, Test Range at dpr 2 on a machine at load average 11 to 15: 23 to 62 ms on later salvos, 46 to 131 ms on the first of a page. A ROCKET's first blast of a page measured 78 to 204 ms the same way. Not separable from the machine's load; no repeatable spike of the Quiver's own |

**The Lance**, measured. `lance.test.ts` (48, 52 after review) and the range sandbox (38 of 38, and the old gun's 8 of 8 with `&lance=old`) on a stepped clock; `lance-live.mjs` in the real game on the Test Range, the trigger through `input.simulate` so a tap is a tap at any frame rate, Troopers with their AI off, on a machine at load average 7 to 35. Stills in `tools/out/lance/`.

| Thing | Result |
|---|---|
| A tap | One ball at 80 m/s for 1 of the cell, no charge shown. On a Trooper at 14 m: from 70 to 7, a limb off and on the floor. In two earlier runs it died, once gibbed, which the burst can no longer do. The Trooper 1.5 m beside it: 70 to 47. The one 5 m off: untouched |
| Eight taps, 0.25 s apart | Eight balls. Seven in a run at about 20 fps, where the two frames a tap takes push one past the 0.14 s buffer |
| A Brute, two balls | Plates 322 to 244, health 260 to 251, on the floor |
| The charge, held still at four levels | Bar grey at 22%, cyan at 47% (`s1`) and 85% (`s1 s2`), white in its frame at full. FOV 90, then 89.7, 88.5, 84.9, 83. Look scale 1 to 0.885. Both back the moment it fires |
| Full beam down eight Troopers, three more beside the line | All eight dead by the beam, over three frames. Bursts gone off 0.07, 0.14, 0.24 and 0.38 s after the shot: 2, 4, 7, 8. Beside the line, three runs: 3 dead with 4 limbs off, one of them burned; 2 dead and 1 on the floor with 5 limbs off; 3 dead with 9 limbs off. Each burst left one 1.4 m scorch on the floor, which is hard to make out under the bodies on the range's pale concrete. The old gun: eight dead, nobody beside touched |
| First stage, same column | 2 of the line dead, 2 bursts, 1 bystander hurt, cell 12 to 10 |
| Second stage | 5 of the line dead, 5 bursts, 2 bystanders hurt, cell 12 to 10 |
| Piercing gallery, full beam | The bays behind the 0.3 and 0.6 m walls dead with a burst in each, the third wall stopped it |
| A Brute and a Riot, one full beam each | Dead. The Brute had 260 health behind 322 of plates |
| A Juggernaut, one full beam | 2600 to 2470, which is the 5% a boss allows a single hit, and its plates took the burst |

What twenty cost. Twenty Troopers in line from 8 to 29.5 m and seven beside them, one full beam, the second volley of a page, frame p50 17 ms before the shot. Worst frame, and the ray or rays that did the killing:

| | Old gun, `?lance=old` | The sweep |
|---|---|---|
| Worst frame | 192 ms, the frame of the shot | 86 ms, the third of seven |
| The rays | one, 142 ms | seven: 11, 6, 67, 9, 8, 15 and 6 ms |
| Frames over 50 ms in the 2.4 s after | 3 | 2 |
| Frame p50 and p95 over those 2.4 s | 20.6, 40.7 ms | 24.7, 39.1 ms |
| The bursts | none | 20 over 20 frames: 50.7 ms in all, 5.4 ms the worst, never 2 in a frame here |
| Dead | 20, nobody beside | 20, and 6 of the 7 beside |
| The first volley of the page | 490 ms | 318 ms: rays 43, 24, 176, 19, 21, 15, 14 |

Before the sweep the new gun killed all twenty in one ray like the old: 362 ms against the old gun's 357 in the same hour, at load average 30. So the cost was never the bursts. It is what a death costs in `enemies` and `gore`, about 6 to 15 ms each here, and the sweep spreads it.

After review, two things changed: the later rays of the sweep no longer strike corpses (they had been striking the beam's own kills of a frame before, two or three at 1000 damage a ray), and the slow third ray was profiled. Same setup, load average about 8 (`tools/out/railgun-final/`):

| | First volley of the page | Second volley |
|---|---|---|
| Worst frame | 67 ms | 40 ms |
| Frames over 50 ms in the 2.4 s after | 1 | 0 |
| Frame p50 and p95 | 16.7, 25.3 ms | 16.6, 19.5 ms |
| The rays | 11.7, 7.3, 40.7, 5.3, 3.1, 2.8, 1.7 ms | 3.7, 6.1, 29.8, 2.5, 1.7, 2.0, 1.2 ms |
| Corpse hits by the beam, per ray | 0 in every ray | 0 in every ray |
| The bursts | 20, 33.4 ms in all, 4.4 worst | 20, 21.1 ms in all, 2.5 worst |
| Dead | 20 of 20 | 20 of 20 |

A sampled profile of a third run (rays 4.9, 3.5, 26.1, 2.3, 2.0, 1.8, 1.6 ms) put half the time inside the Lance's rays in `gore` cutting a body in two (`slice`, `cutMesh`), and most of the rest in the deaths themselves: a head kill, ragdolls being made, Rapier colliders. The third ray is the one with a cut and a head kill in it. All of that is gore and enemy code this work must not change; the Lance's lever on it is how many kills it cuts (`cleave`, 3).

**Key 8, measured.** `heavy.test.ts` on a stepped clock (33 of 33, with the carry after a dash and the Commander's word), the range sandbox's three cannon checks at 30, 60 and 144 fps (9 of 9), and `heavy-live.mjs` in the real game at dpr 2 with real pointer lock, on a machine whose load average ran from 16 to 84 while it was measured. Stills in `tools/out/heavy/`.

| Thing | Result |
|---|---|
| HUD | "Trommel", `8 TROMMEL PILEDRIVER` under it, two pips on key 8, the new icons (`live-view-buzzsaw-rest.png`) |
| Trommel, rate | 25.6 and 24.6 a second once spun, live. Nothing leaves before 0.56 s, then exactly its rate at 30, 60 and 144 fps in the tests |
| Trommel, bursts | 122 rounds and 122 bursts in one run, 149 and 149 in another: one each. No `fx.explosion` at any point. On the lab's nine, with its files 0.65 m apart, 3 fragments landed in 149 rounds; at 0.9 m apart, none |
| Trommel, the piercing gallery | Two seconds down the lane: all five bays untouched, 45 bursts on the first wall |
| Piledriver, one round | Down a file of three Troopers 1.3 m apart: three hits, three kills, in both runs. In the second the round had rolled its `gib` and all three burst |
| Piledriver, held | 8.9 a second counted from the first round. The aim climbed 0.051 rad in two seconds |
| Piledriver, the gallery | 1.5 s: the bays behind the 0.3, 0.6 and 1.0 m walls dead, the two behind the 1.6 m wall untouched. The first rounds stop in the third wall, 0.9 m of budget short after two bodies; once those are down the next ones reach the third bay |
| Speed, by ground covered, W held | Free 12.5. Trommel with the barrels turning 10.3 to 10.4 against a 10.0 target, firing 6.65 to 6.7 against 6.25. Piledriver firing 9.4 against 9.0. Both back at 12.5 after. The half metre over is this machine's 25 to 30 fps; the sandbox holds the average within 0.6 at 30, 60 and 144 |
| A hop as the trigger goes down | 12.3 m/s at take-off, 10.5 half a second later, which is the barrels' cap at that moment. Before the cap held in the air: 12.5 |
| 24 bodies with their AI on, six seconds a gun | SMG 216 frames, p50 33 ms, p95 67, physics step p50 1.6, p95 6.1, worst 75. Trommel 188 frames, p50 33, p95 67, step 2.1, 6.6 and 13; 27.5 bursts a second, 5 kills, 7 limbs. Piledriver 190 frames, p95 83, step 2.8, 7.2 and 44; 7 kills, 2 bodies burst, 5 limbs. An earlier pass of the same on a busier machine: Trommel 150 frames, p50 50, step p95 13, with 7 kills and 12 limbs |
| One burst, CPU | 0.05 to 0.19 ms, 300 timed with 24 Troopers standing by; the slow ones are the first batches |
| The Trommel into a bare wall, five seconds | With bursts 246 and 239 frames, without 269; p50 16.7 ms and p95 33 in all three. About one frame in ten, on a machine at a load average of 80, before the burst's light was cut to every other one. Not measured again after |
| Door gun, Test Range, fourteen Troopers | 30 rounds a second, 1.07 bursts a round, 12 of 14 dead in under ten seconds. Frames p50 16.7, p95 50, worst 300; step p50 1.2, p95 4.7 |
| Door gun, Kill House, sight held on men behind cover, 14 s | 73 hits, 67 of them on a body the gun had no line of sight to; 8 kills, 6 of them blind. 667 bursts. Frames p50 33, p95 67, worst 250; step 2.9, 7.4, worst 23 |
| `?slot8=old&doorgun=old` | "Buzzsaw", no Piledriver with it, 50.2 a second, no bursts, 8.0 m/s while firing (its 0.62), belt `M134 7.62 1800` |
| `?burst=0&slow=0` | Trommel 24.6 a second, no bursts, 12.5 m/s while firing |
| A dash with the Trommel firing, W held (`tools/out/minigun-final.mjs`) | 5.67 m/s before; the dash at 26; after it 13 down to 5.67 in about a quarter of a second, no frame losing more than 0.51 m/s. A dash-jump: 17.5 in the air down to 6.25 in about 0.35 s, no frame losing more than 0.92. Before the fix one frame took 13 to 5.7 |
| `react-chaos.mjs`'s crowd on `?map=range`, 7 s each, after the light was cut to every other burst | Chaos alone (24 bodies, AI on, a rocket blast every 0.45 s): p50 16.6 ms, p95 19.2, worst 38.6; step p50 1.0, p95 1.9, worst 9.1. With the Trommel held into it: 22.9 bursts a second, p50 16.6, p95 19.3, worst 26.7; step 1.3, 2.0, 2.3. With 60 door-gun bursts a second (scale 1.5) on top: p50 16.7, p95 18.5, worst 25.9; step 1.6, 2.7, 5.3. No console errors. Load average about 6 |
| `?map=range&slot8=old`, the arsenal on | Three presses of 8 all draw the Buzzsaw; the Piledriver is owned (the arsenal) and never reached |
| Throws, `lab-throw.mjs`, Trooper, gibbing off | Trommel: a kill at 8 m leaves the hips 1.04 to 1.18 m from where he stood; 1.5 s on a corpse moves it 0.8 to 1.1 m. Piledriver: a kill drops him where he stood, 0.11 to 0.16 m; 1.5 s on a corpse throws its cut pieces 1.6 to 7.2 m (`docs/notes/lab.md`) |
| The burst, beside the smallest explosion | `tools/out/heavy/fx-burst.png`: 15 live records against `hellfireBullet`'s 60, a 20 cm pop against a 2 m fireball |

## Known limitations

- **Nobody has played key 5's new reach or the four new weapons.** Every number is a first guess and every result is a test, a script or a still. The katana's reach, its step and the dash's speed and trigger, and each new weapon's timing, push and damage are the feel questions. Held, the katana steps again on every swing, so a held chain walks forward through a line; whether that reads as pressing an attack or as being dragged is unjudged.
- **The four new models were checked as stills** on the viewmodel sandbox's stepped clock (rest, draw, six frames of each swing), not in motion. The Shiv's backhand ends with the blade behind the fist, and the Prybar's and Spade's overheads bring the hand large into the top of the view while they wind up. Triangle counts were not measured.
- **The Spade's edge taking a head** is confirmed by the kill event (sliced, at the head) in five of five live tries, not by a still that shows the head off; `char.severed` does not list the head after a slice, and the reviewer's still showed a body standing with a bleeding neck stump.
- **The Cosh throws a floored body about 3.7 m**, past the Shiv's 2.2 m. The Shiv's bonus on a downed body is paid (96, live) only after walking up to it.
- **The side a flat club swing lands on** was measured on Troopers holding rifles. On a body with its arms elsewhere the side rays can pass it and the middle ray is used, which at a walking look is the neck.
- **The fling throws everything within 1.8 m** of a point just behind the body: another corpse, a downed body, debris.
- **Melee kills do not slice on a cut from the Shiv** and a knife never takes a limb (`canSever: false`). That is a choice, not a limit of the system.

- **Nobody has played key 8, or heard it.** Every number in the two rows, the spin times, both slowdowns, the burst's size and the door gun's rate and round are first guesses, and every result is a test, a script or a still. How much shake is too much is the first thing to judge: `shake` in the Trommel's row.
- **A burst's fragments seldom land.** 0.45 m to the skin means bodies nearly touching. The lab's three ranks stand 0.65 m apart for it.
- **The Piledriver rolls `gib` a round, not a body.** A round that kills three in a file bursts all three or none.
- **Hellfire Rounds on the Trommel are a real blast a round**, 25 a second, in place of its burst. The Buzzsaw's were 50.
- **`?slot8=old` is the old gun on the new rules.** It keeps the new sounds (the fire loop at the old rate), the cap in the air and the moves the cap leaves alone; a slide was dragged before and is not now.
- **A held strafe in the air can hold carried speed up.** The carry brakes against what `airAccelSlow` gives back with a key held; a player strafing hard after a dash-jump gains more than that and keeps some of the jump until he lands.
- **Enemy rounds do not burst.** `ShotSpec.burst` is read on the player's side of `fireRay` only.
- **The Commander's lines about the Trommel are text only.** `WEAPON_WORDS` calls it the Trommel, and his eight recorded takes (`cmd.weapon.*~buzzsaw`) say "Buzzsaw", so `UNVOICED_WEAPONS` in `enemies/commander/lines.ts` keeps them from playing: the box prints the line and the page is timed by its length. New takes for "Trommel" would put his voice back (record them as `~buzzsaw` and empty the set). `?slot8=old` plays the old takes again.

- **Nobody has played the Lance.** Every number is a first guess: the 0.4 s a tap may last, the three stages and their timing, 1000 damage, what each costs the cell, the bursts' size and pace, the kick and the hit-stop. Whether it is fun is the owner's to say.
- **From the gun, a line of bursts is seen end on.** They go off one behind another down the crosshair, so the ripple reads as a growing flash with rings round it; the line shows from the side (`live-chain-side-*.jpg`) and from the gun only when the beam crosses a crowd at an angle. The 'rail' beam's own rings are large on screen for the first metres, as they were.
- **Twenty deaths still cost what they cost.** The worst frame of a twenty-man beam was 40 ms on a warm page and 67 ms on the first volley, at load average 8 (86 and 318 before corpse hits were taken out of the later rays, at a heavier load). It lands inside the hit-stop. The slow ray is a body cut in two and a head kill in the same frame: gore's cost, not the Lance's. Fewer cuts (`cleave`) is the only lever here.
- **A corpse lying in the line beyond the first three bodies is not struck.** Only the sweep's first ray strikes corpses. The old gun struck up to three anywhere in the line.
- **The beam's FOV punch speeds up the look for 0.2 s.** It is a zoom wider than the view, and the camera scales the look with the zoom: up to 13% faster in the frame of the shot.
- **A beam under Hellfire Rounds or a ricochet perk is one ray**, so it kills the whole line in one frame, as the old gun did.
- **One ball does not always kill a Trooper.** 60 leaves it 10, and the splash then rolls on the blast table's ring that maims, which spares about half. It is on the floor either way.
- **The beam's shove is not felt on the ground.** The feet cancel 2.5 m/s inside a frame: measured 0. It is there in the air.
- **A full beam is worth 5% of a boss**, like every single hit. See "The Lance".
- **A weaker beam stops on plates**, as any round that is not armour-piercing. Only the full one goes through them.
- **`?lance=old` is the old gun's rules and numbers, not all of its look.** The gun in the hands keeps the new capacitor clip. The rules, the row, the guide text, the plain charge bar and the sounds are the old ones.
- **The Lance's new sounds have been measured, not heard.** `lance_plasma`, `lance_stage`, `lance_thunder` and `plasma_burst` are in the audio report; the charge is the old loop bent in pitch.
- **The ball's wake was not caught in a still.** The ball was (`live-ball-flight.jpg`, at the target); its sparks and ring pulses are read from the code.

- **Nobody has played the Quiver or the Thresher, or the new key 4.** Every number is a first guess and every result above is a test, a script or a still. The Quiver's mark rate, cone, turn rate and weave, the Thresher's climb and its damage a second against the pump's are the feel questions.
- **The Quiver's cone is 9 degrees either side of the crosshair.** Targets wider apart than that need the crosshair swept across them while held. The lab's "Quiver" button stands its five inside it.
- **Spares on a man who dies early are mostly wasted.** Four on one Trooper: the first kills him, and the rest retarget if someone is ahead of them in reach, or fly on. That is the rule as written; whether it reads well is unjudged.
- **The reload loads from the front, a round at a time,** and the face of the block is far up the view, so in stills the pushes are small on screen. Its draw and fire poses were checked as stills, not in motion.
- **Blast smoke reads as square sprites** in the stills of a salvo against the Test Range's sky (`salvo-air.png`). The ROCKET's blast shows the same squares faintly; four overlapping make them obvious. It is fx's smoke column, not touched here.

- **Nobody has played the Deuce or the Ultramag** (2026-11-15). Their numbers are a first guess against the pump, the Judge and each other; the both-barrels shove and the Ultramag's stagger are the feel questions.
- **Nobody has played the three new guns.** Their numbers are a first guess from the tables: rate and damage against their siblings, kick and shake by ratio. The feel of the Harrow's kick, the Rivet's snap and the Sabot's weight is unjudged.
- **The SMG changed to give the Harrow its reach.** It was full damage at any range and now fades from 35 m to half at 80. The numbers are a guess nobody has played. `?reach=0` puts it back, and takes the Rivet's falloff with it.
- **The exit crater is the same pale grey on every wall.** It reads as broken concrete on concrete and as bare metal on steel, but it does not take the wall's own colour. Glass, grates, energy and lava get no crater. It was looked at on the range's panel wall only.
- **Key 4's two guns were redrawn (2026-11-14) and checked as stills only**: idle, four frames of a shot, the clip or the stack at every count and nine reload frames each on the stepped clock, and each at rest, firing and scoped in the real game (`tools/out/key4/`). Whether the autocannon's barrel slam reads in motion at 0.3 s a shot is unjudged. (Since 2026-12-03 it fires every 0.45 s with a heavier blow and judder; see `viewmodels.md`.) The autocannon's 3-round clip and half rate were the owner's call; its reserve was moved to whole clips by me.
- **A second spin or charge member shares the first one's `TUNING`.** Spin-up, charge time and their sounds are not in the row. A melee member has its own swings in `MELEE`. See "Adding a family member".
- **The Commander has words for the three new guns and no recordings.** His line about a favourite weapon prints and is silent for them.
- **A trimesh is a skin to the probe.** A round is charged one step, 0.15 m, for each face. Walls are boxes; the ring decks are the trimeshes.
- **Two walls closer than 0.15 m count as one.**
- **Penetration and ricochet.** A round that can go through a wall does, and only bounces off one it cannot. Hellfire rounds burst on each body they go through and where the round stops, not at each wall. A projectile's own blast goes off only where it stops; no gun fires a penetrating projectile that carries one.
- **A ward takes a dart for its owner and the dart goes on.** It costs the round twice a body. Only the Riot's shield was changed. This one is read from the code, not run.
- **Enemy rounds never penetrate.** `enemyRay` takes no budget, and an enemy-team projectile with one would go through walls but is not swept against bodies that way. Only the player's guns set one today.

- **Nobody has played this with hands.** Every result above is a script or a bot. Recoil, shake, stops and the sword's timing need a human pass.
- **Only the SMG has a viewmodel so far.** `viewmodels/models` builds `smg` and `smgLeft`, so every other weapon shows the SMG and fires from its muzzle. Flash and tracer alignment for the other nine is unverified, and so are reload, swing and draw animations.
- **Enemy flashes inside 3 m of the camera** still take fx's lift to the view scene, through the stale camera. They land up to a frame of motion off, on top of the viewmodel. Now that the player's gun does not need that rule, fx could drop it for anything but a `view` flash, once `view` keeps the world parts in world space.
- **Pickup weighting ignores dry guns when the sword is out.** `pickups.ts` reads `weapons.ammo()`, the weapon in hand, and the sword reports no reserve. So a player forced onto the blade gets no extra ammo drops. Sword kills feed the last gun regardless.
- **A heavy gun's slowdown lives on velocity.** A `moveScale` read by progression when it writes `modifiers.speed` would be cleaner, but that is not this system's file.
- **The crane does not pass its speed on.** Jump off a moving deck and you lose its 4 m/s. Riding drifted 11 cm over 6.4 m of travel.
- **The slash crescent is a stand-in for the cut**, tilted so it can be seen. See above.
- **Rockets hit twice on a direct hit**: the contact strike, then the blast. That is deliberate and only shows on targets that survive 100. Before the fuse was fixed, that meant nothing: see Rocket fuse.
- **`fx.chips` on a headshot and gore's own headshot stack both run**, so a head kill has chips, sound and stops from both systems. It reads well, but it is two owners for one moment.
- **A large red disc with a white cross** appears on a brute at 5 m in `rl-heavy-stake-limb.png`. It is not weapons code. `telegraph.glint` in `src/enemies/telegraph.ts` is the likely source, but I did not trace this one. It may be worth a size check at point-blank.

## The thermobaric rocket and the blast wave that travels (2026-12-02)

`rocketThermo` is one of the Rocket's five special ammo rounds (`ammo` slot: `rocketWp`, `rocketThermo`, `rocketTandem`, `rocketBunker`, `rocketTripwire` — one at a time, `src/weapons/mods.ts`).
Fitting any rocket ammo mod overrides plain HE completely (no hold-R toggle; `R` only reloads, HUD still shows the loaded `ammoMode` label such as `THERMOBARIC`). Under Hellfire it is a Hellfire rocket.

| | Rocket (HE) | Thermobaric |
|---|---|---|
| Damage at the centre, at the edge | 100, 50 | 90, 40.5 (`TUNING.rocketThermo.damage` 0.9, `edgeDamage` 0.45) |
| Blast radius | 8 m | 13 m |
| Fireball that bursts a body, ring that maims (`BLAST.rings`) | 2 m, 5.2 m | 1.8 m, 5.2 m: past that it only throws |
| Strength it throws with (`impulse` x radius) | 96 | 182 |
| Fastest it may throw a body | 10 m/s (a ragdoll), 16 (debris) | 17 and 27 (`wave.top` 1.7) |
| How far a body thrown from 6 to 10 m out ends up (Test Range, 10 troopers) | 1 to 2 m further | 9 to 14 m further, up to 4 m high |
| Rocket jump (`playerPush`) | 27 | 34. Self-damage is the rocket's: 14%, capped at 16 |
| When bodies are struck and thrown | on the frame it lands | as the wall reaches them at 343 m/s, about 38 ms to the edge |
| Sound | `rocket_explosion` | a crack and a thump (`autocannon_blast` 0.72, `tank_cannon`, `stomp_impact` 0.55), and a second thump unplaced when the wall passes the player |

**The wave (`src/weapons/pressure.ts`).** A kind of explosion with `EXPLOSIONS[kind].wave` (the thermobaric rocket, and the
planes' fuel-air bomb `thermobaric`) flashes and sounds on impact. Both skip near-blast hit-stop. The visible wall and the
wave that throws bodies share `THERMOBARIC_SPEED` and start one 60 Hz step out. `Combat.blast` hands it to `PressureWaves.start`; each frame the
front moves on by `speed`, every enemy it has reached is struck once with exactly what `Combat.blastEnemies` would have given
it (`Combat.blastOne`: falloff, cover, damage table, a guest's claim), and `Physics.radialBand` throws the ragdolls, limbs,
gibs, debris and chairs in the band the front crossed, with the falloff of a blast `flat` radii wide and the speed ceilings
raised by `top`. Loose things are thrown out to `reach` radii (1.45 for the rocket, 1.5 for the bomb). Each wave has a number
(`RadialBand.id`) and throws a body once: a body thrown by one band flies on into the next. Eight waves at once
(`MAX_WAVES`); with all busy a blast goes off at once as any other. The share of the shake that is light comes with the flash
(30%), the rest with the wall, with an FOV punch and a thump, when the player stands inside its reach.

The rocket in flight is its own body (`ProjectileVisuals`, `thermoRocket` and `thermoRocketBand`: a dark blunt canister, amber
bands, a standoff probe), told to other screens by `tb` on the `round` event. Tests: `src/weapons/thermobaric.test.ts`.
Proofs: `tools/scripts/blast-wave.mjs` (a contact sheet trigger for any blast into a crowd, and `WAVE_REPORT=1` for how far
bodies flew, how hard they landed and what a frame cost).

## Six new Rocket Launcher mods (2026-12-02)

Six mods added to `rocket` (`src/weapons/mods.ts`, `src/weapons/data.ts`, `src/contracts/shop/data.ts`). Same-slot mods exclude
each other; different slots stack (`barrel` + `mag` + `trigger` + `grip` + `ammo`). All six unlock before wave 10 in Endless
Humans (`lockWave('outpost', wave) < 10`) and sync in co-op (`src/weapons/watch.ts`, `src/net/world/remoteFire.ts`, `tools/scripts/coop-fx-matrix.mjs`).

| Mod | Slot | Price | Wave (Crucible / Outpost) | Key numbers |
|---|---|---|---|---|
| `rocketTandem` (Tandem Warhead) | `ammo` | 1,200 | 6 / 3 | Overrides plain HE. Precursor 35 dmg explosive AP (`precursorRadius` 4.5 m) shatters riot shields & strips all non-boss armour plates while preserving the 2x shaped-charge direct bonus (`forceCharge`); main charge 1.35x direct / 1.0x splash, 7.2 m radius, 1.35x vs bosses; direct hit destroys armoured ground vehicles (`tank` in `TANDEM_ARMOUR_KILL`) in one shot on any part (proximity fuse skips when a solid hull/wall is directly ahead). |
| `rocketAirburst` (Airburst Fuze) | `trigger` | 1,100 | 7 / 4 | Quick tap fires impact; hold fire >= 0.10 s dials range 6..80 m at 28 m/s (shown on HUD crosshair & optic LCD); release fires rocket bursting mid-air at dialled distance (9.5 m blast + 16 downward shrapnel rays, 48 dmg each, 14 m reach). |
| `rocketTwin` (Twin-Tube Rack) | `mag` | 1,350 | 8 / 4 | `magSize: 2`, `interval: 0.22 s`, `reloadTime: 2.35 s`; alternates barrels 0 and 1 (`muzzle` / `muzzle1`, or `muzzleLong` / `muzzleLong1`). |
| `rocketBunker` (Bunker Buster) | `ammo` | 1,300 | 7 / 4 | Overrides plain HE. Penetrates 1 wall/obstacle up to 2.8 m thick (`wallExit`), detonates 0.55 m past far face (`radius: 5.2 m`, 1.15x damage, 1.4x vs bosses). Ground planes and walls > 2.8 m explode on near face. |
| `rocketBooster` (Recoilless Booster) | `grip` | 1,000 | 5 / 3 | Plain Rocket Launcher nudges the shooter subtly backward (`TUNING.rocket.push: 2.2`, `groundPush: 0.72` -> 1.584 m/s along the floor grounded, 2.2 m/s along the aim airborne, via `shoveBack`). Fitting `rocketBooster` cancels that push completely (0 knockback) while keeping the counter-mass backblast sound & fiery backblast FX. |
| `rocketTripwire` (Tripwire Rockets) | `ammo` | 1,250 | 7 / 4 | Overrides plain HE. Sticks along struck wall normal, arms in 0.35 s, projects thin `'laser'` beam up to 14 m, detonates (8.5 m radius, 1.1x dmg + focused axial frag) when enemy crosses (`triggerRadius: 0.65 m`). Hard cap 6 planted (oldest disarms cleanly). |

Tests: `src/weapons/rocket-mods.test.ts`.

**Rocket Launcher mod pairings (verified):**

| Pairing | Behaviour |
|---|---|
| `rocketTube` + any ammo (`wp`, `thermo`, `tandem`, `bunker`, `tripwire`) | Long tube raises launch speed (40 -> 56 m/s), keeping each ammo's full warhead effect. |
| `rocketTwin` + any ammo | Fires two overridden special rounds per reload (0.22 s apart), alternating twin tubes. |
| `rocketBooster` + any ammo / `rocketTube` / `rocketTwin` / `rocketAirburst` | Zero shooter knockback on every shot; amplified backblast FX & audio preserved. |
| `rocketAirburst` + `rocketWp` / `rocketThermo` / `rocketTandem` | Quick tap fires standard impact round; held fire >= 0.10 s dials range (6..80 m) and bursts mid-air with the ammo's warhead + downward shrapnel (WP ignites floor below, Thermobaric sends out a 343 m/s pressure wave, Tandem strips armour in precursor radius). |
| `rocketAirburst` + `rocketBunker` / `rocketTripwire` | A quick tap fires the ammo's own round (it breaches, or sticks and arms its beam). Held fire dials the airburst as with HE, and that rocket bursts mid-air at the dialled range with the ammo's blast and the downward shrapnel: it never reaches a wall, so it neither breaches nor plants. |
| Laser guidance (RMB) + all mods | Wire-guides in-flight rockets toward laser dot (`rocketTripwire` steers into chosen walls; `rocketBunker` steers onto breach targets; `rocketAirburst` steers before bursting at dialled distance). |

## The siege rocket (2026-12-22)

`rocketSiege`, slot `mag` (it and the twin rack exclude each other), 1,900 credits, wave 9 in the Crucible, 5 in Endless
Humans. One oversize rocket for three plain ones. Numbers: `TUNING.rocketSiege`; the shot: `Weapons.fillSiege`; tests:
`src/weapons/siegeRocket.test.ts`.

| | Rocket | Siege rocket |
|---|---|---|
| Direct, blast, radius | 100, 100, 8 m | 500, 700, 18 m (40% at the edge) |
| Speed, turn rate | 40 m/s, 2.4 rad/s | 22 m/s, 1.8 rad/s (longer tube: 30.8 m/s, damage x1.3) |
| Ammo | 1 + 10, most 20 | 1 + 3, most 6: each is three plain ones |
| Reload | 1.5 s, breech | 3.3 s, from the front |
| Kick, rocket jump, self-damage | 2.2, 27, at most 16 | 9 (none with the booster), 38, at most 45 |

- **Ammo.** `WeaponDef.ammoUnit` (3): the slot is counted in siege rockets while it is fitted, and `Weapons.recount` converts
  when it goes on or off. The plain rockets that do not make a whole one wait in `Slot.odd` and come back. A dropped launcher's
  kit is counted in its own fit's rounds.
- **Warheads.** All five work, each at a siege size: thermobaric 23 m, tandem 14 m (its first charge strips plates out to 8 m),
  bunker buster 13 m and through 6 m of wall (the plain one: 2.8), tripwire 16 m, white phosphorus a cloud of twice the radius
  under the 18 m blast. An airburst throws 32 fragments of 80 out to 24 m.
- **Blast.** `ExplosionKind` `siege`, source `rocket_siege`: siege ordnance to buildings (it breaks reinforced concrete), a
  shaped charge on armour (`SHAPED_CHARGE.siege`: a direct hit doubles, the splash keeps 60%). `pushFall: 1` on its row: what it
  throws the player falls to nothing at the edge, where other blasts keep a third.
- **Seen and heard.** `size` 2.2 and its own body, bands and exhaust in `ProjectileVisuals`; a low motor loop that travels with
  it; recipe and `SHOCK_WALLS` row `siege`. In co-op the round carries `sg: 1`, and its blast is the shooter's `boom`.
- Films: `tools/scripts/siege-shots.mjs` (stills, reload, studio), `tools/scripts/siege-clip.mjs` (Test Range, with sound).

## Lance implosion leak fix, full mod combo matrix, and Beam × Plasma Ball special explosions (2026-12-02)

### Implosion / Arc / Sticky leak fix
- **Root cause:** `Weapons` reuses a single scratch `ProjectileSpec` (`this.projectile`). `Lance.fireBall()` wrote `p.lanceMod = 'implosion' | 'arc'` onto it; `Weapons.throwGrenade()` wrote directly into `this.projectile` without clearing optional weapon-mod flags, so any hand grenade (`G`) thrown after firing a Lance Implosion or Arc ball inherited `lanceMod` (both locally and over co-op `remoteFire.ts`).
- **Fix:** Added `clearProjectileSpec(p)` in `src/weapons/Weapons.ts` called by both `fillProjectile()` and `throwGrenade()`; added defense-in-depth in `Projectiles.spawn()` (`p.lanceMod = p.kind === 'plasma' && p.source === 'lance' ? (spec.lanceMod ?? null) : null`) and guarded wire `lm` send/decode in `src/net/world/remoteFire.ts`. Verified with 6 regression tests in `src/weapons/lanceMods.test.ts` covering hand grenades, RGL/MGL, satchels, rockets, howitzer shells, quiver rounds, enemy ordnance, and co-op watcher copies.

### Lance mod pairing matrix (all 32 legal pairings across 6 slots)

Slots: `optic` (`lanceScope`), `capacitor` (`lanceOvercharge` vs `lanceQuickCap`), `barrel` (`lancePrism`), `mag` (`lanceStorage`), `trigger` (`lanceRapid`), `ball` (`lanceSticky` vs `lanceArc` vs `lanceImplosion`). Same-slot mods exclude each other; every cross-slot pairing stacks with an explicit gameplay interaction:

| Pairing | Combined behavior |
|---|---|
| **Scope + Overcharge** | 4x ADS + Shift breath focus on both Stage-3 Overbeam (3.0 s, 5,200 dps) and Stage-3 Overgiant (1.85 m, 1,300 dmg); charge zoom never fights ADS FOV. |
| **Scope + Quick Cap** | Fast 0.8 s scoped charge for beams and giant balls; ADS FOV stays clean. |
| **Scope + Prism** | ADS focuses the 3-beam Prism fan from `±9°` (dip `0.04`) down to a tight `±3.5°` corridor (dip `0.015`), and tightens the 3-orb Prism Giant fan from `±7°` to `±3°`. |
| **Scope + Storage** | Bank a full or overcharged shot, ADS calmly to line up a lane or moving ball, and fire on click with zero zoom fight. |
| **Scope + Rapid** | Accurate scoped rapid plasma balls (`0.12 s` cadence) and `0.72x` post-shot recovery on scoped rail/beam/giant shots. |
| **Scope + Sticky** | Scoped placement of Sticky tap/giant balls onto distant walls, shields, or moving enemies; easy scoped follow-up beam into stuck orbs. |
| **Scope + Arc** | Scoped threading of Arc balls / Arc Giants down long corridors to zap squads in flight and trigger scoped Arc Lightning Storms. |
| **Scope + Implosion** | Scoped placement of Implosion balls / Implosion Giants and easy mid-air beam interception for Super-Singularities. |
| **Overcharge + Prism** | 3 orbital-class magenta-white Overbeams (`3.0 s`, `0.78x` combined widthScale each) OR 3 Overcharged Giant Orbs in a fan (`±7°` hip / `±3°` ADS). |
| **Overcharge + Storage** | Banks Stage-3 `overbeam` (Beam mode) or `overgiant` (Ball mode) for `6.0 s` (`OVERCHARGE · STORED`) without risking thermal vent; survives Beam/Ball mode swap so a solo player can bank an Overbeam, fire a Ball/Giant, swap back, and detonate it immediately. |
| **Overcharge + Rapid** | `0.12 s` ball cadence plus `0.72x` recovery after Overbeam (`0.40 s` vs `0.55 s`) and Overgiant (`0.58 s` vs `0.81 s`). |
| **Overcharge + Sticky** | Stage-3 Overgiant latches onto walls/enemies (`1.2 s` fuse, `1,495` dmg) and beam-combos into an Overcharged Sticky Cluster Shatter (10 sub-orbs). |
| **Overcharge + Arc** | Stage-3 Overgiant zaps up to 6 enemies within `10.4 m` for `88 dmg` every `0.10 s` in flight and beam-combos into a `3.2 s` Overcharged Arc Lightning Storm (10 targets). |
| **Overcharge + Implosion** | Stage-3 Overgiant opens a `15 m` pull / `13.2 m` pop violet-magenta vortex and beam-combos into an Overcharged Super-Singularity (`1.75 s` pull, `29.7 m` reach). |
| **Quick Cap + Prism** | Rapid `0.8 s` charge into 3-beam Prism fans or 3-orb Prism Giant volleys (rail loses 1 wall of penetration). |
| **Quick Cap + Storage** | Banks full-charge Beams or Giant Balls in just `0.8 s` for fast cross-mode solo combo loops. |
| **Quick Cap + Rapid** | Maximum tempo Lance: `0.12 s` balls, `0.8 s` full charges, and `0.72x` recovery on Rail, Beam, and Giant shots. |
| **Quick Cap + Sticky** | `0.8 s` Sticky Giant Balls that latch onto walls/enemies; easy to launch, swap mode (cooldown capped to `0.12 s`), and rail/beam-shatter before the `1.2 s` fuse pops. |
| **Quick Cap + Arc** | `0.8 s` Arc Giant Balls sweeping rooms with `8.5 m` lightning zaps and rapid Arc Lightning Storm setups. |
| **Quick Cap + Implosion** | `0.8 s` Implosion Giant Balls opening `12.5 m` vortices and fast Super-Singularity setups. |
| **Prism + Storage** | Banks a 3-beam Prism fan or 3-orb Prism Giant volley for `6.0 s`; fire a 3-orb volley then release a banked 3-beam fan to trigger up to 3 simultaneous combos. |
| **Prism + Rapid** | `0.12 s` rapid plasma ball sprays that a single 3-beam Prism sweep can detonate in multiples, plus `0.72x` Prism recovery. |
| **Prism + Sticky** | 3 Sticky Giant Orbs in a fan that all latch onto walls/enemies; shooting them with a Prism Beam triggers triple Sticky Cluster Shatter. |
| **Prism + Arc** | 3 Arc Giant Orbs blanketing a wide lane with overlapping `8.5 m` lightning zaps; beam-hitting them spawns multiple Arc Lightning Storms. |
| **Prism + Implosion** | 3 Implosion Giant Orbs opening 3 `12.5 m` vortices across a room; beam-hitting them opens multiple Super-Singularities. |
| **Storage + Rapid** | Bank a Beam, switch to Ball mode (bank preserved: `BALL · BEAM STORED`), spray rapid balls at `0.12 s`, switch back, and click once to blast the whole cluster. |
| **Storage + Sticky** | Bank a Beam, stick Sticky Balls onto walls/enemies, swap back, and click to trigger Sticky Cluster Shatter before the `1.0 s` fuse expires. |
| **Storage + Arc** | Bank a Beam, launch an Arc Ball or Arc Giant, swap back, and click to erupt an Arc Lightning Storm mid-flight. |
| **Storage + Implosion** | Bank a Beam, launch an Implosion Ball or Implosion Giant, swap back, and click to open a room-wide Super-Singularity in mid-air. |
| **Rapid + Sticky** | `0.12 s` rapid Sticky Ball carpet-bombing (`1.0 s` fuse, `3.4 m` / `115 dmg` each) + `0.72x` recovery on Sticky Giant & follow-up Rail/Beam combos. |
| **Rapid + Arc** | `0.12 s` rapid stream of lightning-arcing plasma balls zapping entire squads in flight + `0.72x` recovery. |
| **Rapid + Implosion** | `0.12 s` rapid Implosion Balls chaining multiple overlapping `9.0 m` gravity vortices + `0.72x` recovery. |

### Beam × Plasma Ball midair special explosions (`lance.ts`, `lanceNova.ts`, `lanceArcStorm.ts`, `lanceImplosion.ts`)

- **Why players previously missed combos (and the fixes):**
  1. Tap balls travel at `80 m/s` (`1.33 m/frame`) and previously used a `1.1 m` point-only check on `50 ms` beam ticks. Now `Projectiles.comboPlasma` and giant-ball checks sweep 3 points across `[prevPosition, position]` at `60 Hz` (every frame of sustained beams + every Rail ray) with a generous `2.2 m` catch radius (`+ hurtRadius` for beams; `+ size × 1.15` for Giant Balls).
  2. Stuck Sticky Balls had `resting = true` and were skipped; now both flying and latched Sticky Balls (and latched Sticky Giants) are valid combo targets.
  3. Switching modes (`Hold R`) now caps remaining post-shot cooldown to `0.12 s` (so Giant Ball's `0.7 s` recovery never eats the follow-up beam click) and preserves any banked Storage Cell shot.
  4. Fixed `RING_VERT` in `src/weapons/lanceNova.ts` (`position.xz` instead of `position.xy` on the XZ-rotated `CircleGeometry`) so the nova floor shockwave renders as a crisp expanding circle instead of parallel stripes, and added a tilted 3D equatorial corona ring.

- **Four distinct special explosion variants:**

| Ball payload | Combo explosion | ExplosionKind | Visual signature & mechanics |
|---|---|---|---|
| **Plain** | Plasma Supernova | `lanceCombo` | Cyan-teal-white core + dual expanding shells + equatorial corona + floor ring + 16–22 arcs (`16–26.4 m`, `1,400–2,800 dmg`). Overcharged adds magenta-white outer shockwave and core boost. |
| **Sticky** (`lanceSticky`) | Sticky Cluster Shatter | `lanceComboSticky` | Emerald-mint shatter nova (`0.85x` radius, `0.82x` initial dmg) that flings `6 / 8 / 10` (tap / giant / overcharged) sticky plasma sub-orbs radially outward (`noCombo: true` so beams never recursively chain them), latching onto walls/enemies and popping `0.55–0.85 s` later (`4.2 m`, `145 dmg` each). |
| **Arc** (`lanceArc`) | Arc Lightning Storm | `lanceComboArc` | Electric white-cyan shockburst (`0.78x` radius, `0.65x` initial dmg) + hovering plasma supercell (`ArcStormPool`, `2.2 / 2.7 / 3.2 s`, `18–29.7 m` radius) striking `6 / 8 / 10` enemies every `0.12 s` and chaining `2` secondary hops (`8.5 m`, `55%` dmg) plus ambient grounding bolts. |
| **Implosion** (`lanceImplosion`) | Super-Singularity | `lanceComboImplosion` | Room-wide violet-indigo gravity singularity (`ImplosionPool`, `1.35 / 1.55 / 1.75 s` pull, `18–29.7 m` reach at `21 m/s`, event-horizon crush ticks), collapsing into a massive violet-white nova (`1.15x` dmg, `240` outward impulse). |

- **7 scaling tiers** (`LANCE_MODS.combo.tiers`): `tapRail` (`1.0x r / 1.0x dmg`), `tapBeam` (`1.12x / 1.15x`), `giantRail` (`1.25x / 1.35x`), `giantBeam` (`1.35x / 1.5x`), `overSingle` (`1.40x / 1.6x`), `overGiant` (`1.52x / 1.8x`), `overBoth` (`1.65x / 2.0x`).
- **Co-op authority:** Host decides all combos and applies damage; `booms.ts` mirrors all 4 combo kinds (`lanceCombo`, `lanceComboSticky`, `lanceComboArc`, `lanceComboImplosion`) to guests, spawning cosmetic `ArcStormPool` / `ImplosionPool` instances with identical visuals and audio and zero duplicate damage. Sticky scatter sub-orbs mirror deterministically via `booms.ts` (`spawnLanceStickyScatter`) with zero extra projectile packets. No slow-mo is added in co-op. A guest tells a giant ball's combo from a tap ball's by the boom's radius (`comboFromGiant` in `lance.ts`: above 1.2 of the variant's combo radius), so it draws the host's sub-orb count, storm length and pull time. A teammate's Sticky Giant latches onto bodies on the other screens too (where it goes, never what it does), so the host's copy sits where the host's beams can still set it off, and its own fuse there is 1.2 s plus `LAND_WAIT` (0.6 s) so the shooter's `land` decides when it goes off.
- **Flash at close range (review, 2026-12-02):** the nova (`lanceNova.ts`) burns at full strength for its first 0.1 s whatever the distance, then, for a camera closer than 2.5 blast radii (full effect inside half a radius), dims within 0.15 s to 1.5% (core) and 16% (shells, corona, floor ring). The combo screen flash is `0.45 + 0.6 * close` for 0.42 s (was `+ 0.75 * close` for 0.58 s). Measured at 960x600 on the test range, the share of the screen near white past 50% now lasts 80 to 240 ms at 6 to 16 m for every variant (was up to 1.3 s, and about 1 s of a white dome for an overcharged combo at 16 m); from 40 m it is drawn as before.

Tests: `src/weapons/lance.test.ts`, `src/weapons/lanceMods.test.ts`.

## The Mattock: the giga pump shotgun (2026-12-02)

KS-23 inspired, id `mattock`, key 2 after the Billhook (`base: 'shotgun'`). The full record, with every number, measurement and
the owner's decisions, is `docs/proposals/mattock.md`. In short:

- **Row** (`WEAPONS.mattock`): 4 shells (20 reserve, 40 max), **the crowd-clearer** (2026-12-03): 40 pellets x 34 in its own 0.14
  cone (was 13 x 32 in 0.06; no other shotgun's spread was touched), at most 520 of a pull on any one body (`PULL_CAP`), impact
  0.7 a pellet. A blast drops 8 to 9 of a packed 28-husk crowd (the old 13 pellets 4, the pump 1.5); `docs/proposals/mattock.md`
  section 8 has the measurements and the cost. 0.95 s pump, falloff full to 14 m and 40% by 34 m, shell-by-shell reload (0.25 + 0.45 a shell + 0.2, or 0.6 to rack
  from empty: 2.65 s empty to full), draw 0.34 s, aim zoom 0.32 in 0.28 s, sever 3.0, kick 0.064, shake 0.095, FOV punch 5.6 plus a 13 Hz rumble (`RUMBLE`),
  recoil 1.8, brass `cannon` casing, its own `mattock` muzzle flash. 2000 credits, catalogue wave 8 (Endless Humans 4).
- **Distance fling** (`fling: true`; `src/weapons/mattock.ts` `FLING`, `src/weapons/mattockFire.ts`): every pellet traced first;
  push `42 x lerp(1, 15, f)`, `f` 1 to 3 m falling smoothly to 0 at 22 m; a spin of 3.8 x f (past the Hyper Mag's 2.4) once a body a pull, on a
  body 10% of the pull's pellets reach (`spinNeeds`: 4 of 40, so each man of a crowd is thrown), never under f 0.15. At most 12
  pellets of a pull go into bodies it has just killed (`FRESH_CORPSE_PELLETS`); the rest pass on to the men behind. The shared point-blank probe keeps tripling sever under 6 m. Point-blank waist tear 20%
  (`BLAST.pointBlankWaistBy`), point-blank burst-body 8% a killing pellet.
- **Momentum bleed** (`bleed: true`, `BLEED`): never a shove. Ground: forward speed over 45% of a run is taken, held under a cap
  easing back over 0.35 s (dash, slide, wall run, mantle, vault, slam untouched). Air: 30% of the speed along the aim. What was
  taken adds 0.1 spin (max +0.8) and 6% push (max x1.5) a m/s.
- **Mods** (`MATTOCK_*` in `mods.ts`): Slugs, Rubber bullets (blunt: `load: 'rubber'`), Flash shell
  (`load: 'flash'`), dragon's breath and flechettes (`DRAGON_GUNS`, `FLECHETTE_GUNS`), sawn-off and choked long barrels, extended
  tube (6), muzzle brake (kick and shake halved, side-port flash `mattockBrake`), **duckbill choke** or **Pound of Flesh choke** (below), greased pump (0.7 s), walnut stock (new `stock`
  slot), ribbed and slick forends (new `forend` slot), reflex sight, light, laser. `isBlunt` (`mattock.ts`) is the one test for
  the two blunt loads: no blood or wall blood (`Combat.strike`, `remoteHit`), no wound, bore or bleed (`Gore.wound`, corpse hits,
  `wounds.read`, `wearScaleOf`), the head kept on a kill (`damage.ts`), a dull `hit_punch` and a dust puff instead.
- **Duckbill choke** (`mattockDuckbill`, 2026-12-03, owner's request): the mouth pressed flat into a slot, so the pattern is an
  ellipse, `MATTOCK_DUCKBILL` 1.8x the cone across and 0.35x up and down (0.252 by 0.049 rad half-angles on the 0.14 cone; 0.36 by
  0.07 on the sawn-off). New generic field `WeaponDef.ellipse` (`{ x, y }`, multipliers on `spread`), drawn by
  `core/math.ts` `randomInSpread` about the aim's level right and up (screen horizontal); left out it is exactly `randomInCone`,
  same draws, so no other gun changes, and a flat draw takes as many numbers from the co-op seed as a round one. Used by
  `Weapons.shootGun`, the salvo and fan paths, `MattockFire.plan` and the watcher (`watch.ts` reads the shooter's modded row,
  so other screens draw the same flat fan; coop-fx-matrix case `mattock-duckbill`). Muzzle slot: the brake or the duckbill. The
  crosshair's true-cone brackets open by the ellipse (`HudState.spreadX/Y` from `Weapons.spreadShape`). Flash `mattockDuckbill`:
  a small star and seven tongues fanned flat across the shot (`MATTOCK_DUCKBILL_FLASH`). Shop 800 credits, catalogue wave 10
  (Endless Humans 5). Measured (`tools/scripts/mattock-crowd.mjs`, `CROWD_MODS=mattockDuckbill`, 8 blasts): a loose line of
  24 husks (12 across 1.3 m apart, 2 rows 1.2 m deep) at 8 m **4.9** kills a blast (round 3.3), at 10 m **6.0** (round 4.1);
  the packed 28 at 6 m 11.2 and at 10 m 13.2 (round 8.0, 9.1); one Trooper at 3 m still killed 5/5 and thrown 12.5 m. Other
  shapes tried on the line (8 m / 10 m): 1.6 x 0.5 4.4 / 5.0, 1.7 x 0.45 4.8 / 5.3, 2.0 x 0.4 5.1 / 6.1. What it gives up: the
  brake's halved kick, and height (a leaper in the air or a man on a ledge is in a band 0.1 rad tall).
- **Flechettes to the extreme** (2026-12-04, owner): `mattockFlechette` is the shared rule now, **140 darts of 8.5** (1,190 a
  blast) where it was pinned at 44 of 27. The pull's planner (`mattockFire.ts` `MAX`) plans 448 (140 under a pellet perk's
  triple), so no dart escapes the cap on one body; a teammate's screen takes up to `MAX_RAYS` 512 rounds a shot
  (`net/world/remoteFire.ts`, was 256: 140 darts doubled by Bloodthirst would have shown nothing). Cost on the packed 28-husk
  crowd (`tools/scripts/mattock-crowd.mjs`, run alone, median of 6): the trigger pull 37 to 41 ms at 6 m and 27 to 28 at 10 m
  where buckshot is 22 to 23 and 18 to 22; the slowest frame 58 to 62 ms and 46 to 50 against 45 and 38 to 40. 100 darts saves
  only about 3 ms: the cost goes with the bodies hit and killed (skin hit test, the enemy ray, wounds, ragdolls), not the
  dart count. A cap on instant blood collars a body a frame was tried and dropped (darts spread over many bodies, so it
  rarely fired). Kills on the packed crowd: 7.2 to 7.7 at 6 m, 8.2 to 9 at 10 m, as buckshot. Co-op matrix `mattock-flechette`:
  420 of 420 darts within 0.8 m of the shooter's on both watchers.
- **Slug gameplay** (2026-12-04, owner: "a giant cannonball"; its world impact is a separate recipe on branch `slug-impact`):
  `mattock.ts` `SLUG`. **Skewer:** through 4 men at full wound and into the 5th, keeping 0.88 of its damage past each
  (520, 458, 403, 354, 312; `WeaponDef.pierce` / `pierceKeep`, new, into `ShotSpec` and `Combat.playerRay`). **Never
  through cover** (`penetration` 0.5 to 0; `penetration.test.ts` has a 10 cm wall stop it). **Wound:** its own bite in
  `gore/wounds.ts` (`BITES.mattock`: 4 cm crater in, 10 cm out; it had the small default with no exit), a 17 cm hole you can
  see through on every skewered body (`gore/openings.ts` `BORE.slug` 0.085, the biggest bore, under the 0.09 the trunk rules'
  widest cavity already opens), and the biggest swell
  (`gore/cavitation.ts` `CAVITY.mattock` 1.5 to 2, 2.6 with the shotguns' boost against the Awl's 1.6), all read off each hit
  so every screen draws them. **Wave** (`mattockFire.ts` `slugWave`, along the path from the muzzle to where it stopped): the
  living within 1.6 m of its line knocked flat away from it (a stagger where the knockdown does not take), within 2.2 m
  staggered (0.7 s daze), after the wave's blast (see "Slug wave blast" below); a man in its line
  within 2.5 m past where it stopped is bowled over down it. Bosses are left out. Run alone or on the host only (a guest's
  knockdown does nothing): the host's watcher waves a guest's slug (`watch.ts`, `WATCHED.slugWaves`), and the knockdowns
  reach every screen as the host's. **Throw:** a slug kill throws the body whole (`Gore.fling`, `slugThrow`: 19 m/s up
  close, falling with the distance fling to half at range), in the death path so every screen plays it; force 40 to 75 a
  hit. **Push back:** 1.4 m/s against the aim, level, on the ground and in no move only (`MattockFire.push`). Measured
  (`tools/scripts/mattock-slug.mjs`, one run each): a file of six Troopers 0.9 m apart at 10 m and at 20 m, five killed, the
  sixth knocked flat, both men 0.8 m beside the file knocked flat, the man 1.2 m past the file bowled over; the shooter moved
  2.3 cm (1.1 at 20 m) in the second after; a man behind a wall untouched. Throw (`mattock-solo-throw.mjs`, `SOLO_MODS`, 5
  each): at 3 m 12.6 m (buckshot 10.1 mean, 12.8 a throw that lands), at 8 m 7.7 (buckshot 5.9), at 15 m about 1 (0.9). The
  packed 28-husk crowd (`mattock-crowd.mjs`, which now counts the living knocked flat): 2 killed and 4 knocked flat a slug at
  6 and 10 m (the rows stand staggered, so its line meets two); the trigger pull 4 to 6 ms, the slowest frame 22.5 to 27 ms
  (buckshot 45). Co-op matrix `mattock-slug` passes. Tuning: throw 10 m/s (5.7 m at 3 m), then 16, then 19. Every skewered body takes its own swell pulse (the probe counts
  `Character.cavitate`: one each on all five). Throw, second look: the range's middle lane stops a thrown body at 12.8 to
  12.9 m from 3 m out, buckshot's and the slug's alike, whatever the speed (the slug's peak went 16.8 to 19.9 m/s and its
  distance 12.6 to 12.8; more lift changed nothing), so that buckshot figure was the obstacle's too. In the open lane (x 37)
  a slug kill lands 15.0 m out every time; buckshot's bodies there go off a ledge (36 to 67 m at 37 to 60 m/s), so it has no
  clean figure. The throw's speed is the clear difference: 20 m/s against buckshot's 15.
- **Slug world impact** (2026-12-04): where a wall or the floor stops the slug, its own small artillery-style burst
  (`fx/recipes/slugImpact.ts`, built on branch `slug-impact`, `docs/notes/fx.md`) with the surface's sound, in place of the
  ordinary impact: `WeaponDef.impactFx: 'slug'` on the `mattockSlug` patch, copied into `ShotSpec.impactFx` (`shot.ts`),
  read in `Combat.playerRay` where the round stops on a wall. The exit on a wall's far side keeps the ordinary impact (the slug
  goes through none). Watchers re-run the same spec, so every screen draws it.
- **Slug wave blast** (2026-12-04, owner: "have the pressure wave do damage. All it does right now is disperse the crowd ...
  limbs fly off and they receive blast-type damage"): before the knockdowns, every living man beside the slug's path whom the
  path can see takes an explosive hit (`mattockFire.ts` `slugWave`, numbers in `mattock.ts` `SLUG_BLAST`). Damage by spatial
  distance from the path (`waveDamage`): 160 out to 1.0 m, falling to 90 at 1.6 m and 30 at 2.2 m, none past it or within the
  0.45 m the round itself skewers; plated bodies x0.6, bosses x0.5 (and no ring roll, as for any blast; `bossHit` as for any hit).
  It is rolled on a grenade's rings (enemies/blast.ts) as one blast a shot (`Combat.blastId`), so wounds, limbs, burns and throws
  are a grenade's: `slugReach` puts the path at the fireball's edge (nobody is gibbed), 1.6 m at the edge of the ring that maims
  and 2.2 m at the radius (the ring that throws: hurt and sometimes a limb, never killed by it). Pushed out from the line
  (`waveForce` 60 N s at the path to 22 at the edge, 0.45 up, 0.35 down the shot), so limbs and bodies fly away from it.
  **Never through cover:** a ray from the nearest point of the path (at the round's height there) to the man's middle, and then
  to his feet + 0.3 m, both blocked by the world spares him. Survivors are then knocked flat or staggered as before
  (`slugWave`). Struck through `Combat.waveStrike` (explosive, source `mattock`, the shooter's own hit: score, streaks and kill
  pay as any). **Co-op:** the blast runs on the shooter's own screen, as a grenade's does: alone, the host, or a guest, whose
  strikes reach the host as blast claims (`net/authority.ts` `claimClass('mattock', 'explosive')` is `blast`: no shot, no sight
  line); the host decides the limbs and kills and every screen shows them. The knockdowns stay the host's (its watcher waves a
  guest's slug).
  The wave checks the nearest height on each body, including for vertical shots. Cover also blocks knockdown, daze
  and bowling past the endpoint. See `weapons/slugBlast.test.ts` and `tools/scripts/slug-blast.mjs`.
- The slug adds a white-hot head, heat distortion, smoke and pressure rings to the drifting wake. See
  `fx/recipes/mattockSlug.ts` and `docs/notes/fx.md`.
- The Mattock's **pellet tracers** use one travelling ribbon per pellet in `fx/layers/vapor.ts`. The bright head sheds a curved,
  broken trail over 0.18 to 0.52 seconds. The endpoint and time seed the visual breakup without taking a draw from the spread
  generator. `TRACERS` in `fx/recipes/muzzle.ts` sets the heat, drift and tint for each load, including `mattockDragon`.
  The 512-slot pool fits the 420 darts from a triple flechette blast. The other shotguns keep their shared tracers.
- **Pound of Flesh choke** (`mattockPound`, 2026-12-04, owner: the duckbill's opposite, "a pound of flesh"): a muzzle device
  (excludes the brake and the duckbill), stacking with a barrel and a load. `MATTOCK_POUND`: the cone x0.12 (0.0168 rad; 0.012
  behind the long barrel, its `adjust` runs after the barrels' in `MOD_ORDER`), the falloff's start and end x1.5 and its floor
  at least 0.55 (plain 21 to 51 m, long 33 to 67.5 m), and `pullCap: Infinity`: no cap on a man. **Boss rule** (`mattock.ts`
  `pullCapOf`, `BOSS_PULL_CAP`): a boss takes at most 900 of one pull, what an instakill does to a boss (`bossHit`, the
  autocannon's `bossDamage`); without the choke every body keeps the 520 `PULL_CAP`. Crosshair: the true-cone brackets now read
  the fitted gun's cone (`Weapons.spreadAngle`; they read the bare row before, so the barrels never moved them either) and close
  right in. Flash `mattockPound`: a tight star, one long narrow jet and a white-hot core down the shot (`MATTOCK_POUND_FLASH`).
  Shop 900 credits, catalogue wave 10 (Endless Humans 5). Measured (`tools/scripts/mattock-beam.mjs`, one body on the range's
  open lane at x 37, AI off, damage summed at `applyDamage` on a 100,000-health copy, kills on the real one, 5 pulls):

  | one Trooper (70) | 10 m | 20 m | 30 m |
  |---|---|---|---|
  | round cone | 170 a pull, 5/5 killed | 62, 0/5 | 43, 1/5 |
  | Pound of Flesh | 1,340, 5/5 | 782, 5/5 | 560, 5/5 |
  | long + Pound + flechettes | 1,190, 5/5 | 1,119, 5/5 | 275, 5/5 |

  Juggernaut (2,600 at wave 1), 3 pulls each: round 666 / 376 / 114 a pull (4, 7, 23 pulls to kill); the choke 900 / 900 / 785
  (3, 3, 4); the owner's build 900 at all three (3). The trade-off, packed crowd of 28: the choke 2.2 kills at 6 m and 3.8 at
  10 m, the owner's build 2 and 2 (buckshot 7.5 and 8). Co-op matrix `mattock-pound` and `mattock-pound-build`: every pellet
  and dart within 0.8 m of the shooter's on both watchers. Not explained yet: at 30 m 89 of the build's 140 darts land on
  the Trooper but deliver 275 (8.5 each leaving the gun); at 20 m they deliver 1,119.
- **Daze** (`enemies.afflict(e, 'daze', s)`, new): a soldier's own concussion (`injuries.concussedUntil`, no orders), the daze sway
  and a stagger of up to 1.6 s; bosses and machines ignore it; a co-op guest's goes to the host as a `daze` status claim (5 s cap).
- **Sounds:** the owner's `mattock_shot`, `mattock_rack_back`, `mattock_rack_forward`, `mattock_shell_in`, each cued so its
  loudest moment lands on the forend's stop or the shell's seat (`pumpCues`, `emptyRackCues`, `shellReload.shellLead`, a new
  field: seconds a shell's sound starts before the shell seats).

Round 4 (louder shot, more shake, a bigger blast, 13 pellets, a harder fling) is in `docs/proposals/mattock.md` section 7; the
crowd-clearer (40 pellets, the cap, the corpse budget, the flechette and barrel numbers) in section 8.

Tests: `src/weapons/mattock.test.ts`. Probes: `tools/scripts/mattock-audio-peak.mjs` (each shotgun through the real mixer), `tools/scripts/mattock-live.mjs` (throws, bleed, rubber, flash on the range),
`tools/scripts/mattock-fling-trigger.mjs` (sheet trigger), `tools/scripts/mattock-vm.mjs` (viewmodel and shop shots),
`tools/scripts/mattock-crowd.mjs` (kills and cost of one blast into a packed crowd, any gun), `mattock-crowd-profile.mjs` (its CPU
profile under `fireRay`), `mattock-crowd-trigger.mjs` (sheet trigger: the crowd from the eyes or from above),
`mattock-solo-throw.mjs` (one man's throw, metres and peak speed), `mattock-beam.mjs` (one Trooper or the Juggernaut at 10, 20
and 30 m: damage a pull and kills, per build). `mattock-crowd.mjs` takes `CROWD_MODPATCH` (a mod's row patched in the page);
`mattock-crowd-trigger.mjs` takes `WALL_X`, `WALL_KIND` and `WALL_CAM=side` (one man down the open lane at x 37).

## The Tacker: full-auto machine pistol (2026-12-03)

Futuristic full-auto cyberpunk machine pistol, id `tacker`, key 6 (`base: "judge"`, joining Judge, Rivet, Ultramag, and Autoraffica).

- **Row** (`WEAPONS.tacker`): `mode: "auto"`, 30 rounds (180 reserve, 360 max), `interval: 0.048` (1,250 rpm vs SMG `0.075` = 800 rpm), `damage: 18`, `headshotMult: 2.75`, `falloff: { from: 18, to: 42, floor: 0.38 }` (375 DPS close / 142.5 DPS far vs SMG 333.3 close / 166.7 far), `reloadTime: 1.0` (`tacticalReload.scale: 0.78`), `drawTime: 0.12`, `recoil: 0.85`, `kick: 0.0052`, `shake: 0.005`, `fovPunch: 0.22`, `climb: { pitch: 0.0034, yaw: 0.0014 }`, `ads: { zoom: 0.34, time: 0.15 }`, `spread: 0` under every mod combination, `casing: "pistol"`, `tracer: "pistol"`, `muzzle: "pistol"`. 950 credits, Crucible wave 4.
- **Mods** (13 total, all bought in the shop):
  - `tackerMag` (`mag`, 450 cr, w4): 45-round extended magazine.
  - `tackerCan` (`muzzle`, 550 cr, w6): custom angular vented suppressor (`muzzle: "suppressed"`, `smg_suppressed_shot` at pitch 1.24, low acoustic range).
  - `tackerComp` (`muzzle`, 500 cr, w4): twin-chamber angular compensator (`kick * 0.65`, `recoil * 0.82`, `climb * 0.65`).
  - `tackerDot` (400 cr, w2): low-profile holographic reflex sight (no slot so it stays fitted with akimbo).
  - `tackerLam` (450 cr, w4): under-rail laser module (`ads.time * 0.7`; 30% faster ADS snap instead of raising fire rate further on a 1,250 rpm gun).
  - `tackerLight` (`LIGHT_GUNS`, 150 cr, w0): side-rail weapon light.
  - `tackerMagwell` (`MAGWELL_GUNS`, 350 cr, w4): flared magwell.
  - `tackerAp` / `tackerHp` / `tackerPlusP` (`AMMO_GUNS`, 400 / 400 / 350 cr, w4 / w2 / w0): AP, HP, and +P rounds.
  - `tackerNeedle` ("Shredder needles", `ammo` slot so it takes off AP / HP / +P, 550 cr, w6, so round 3 in Endless Humans): `load: 'needle'` (`AMMO.needle`). **+500 rpm**, 1,250 to 1,750 (`needleInterval`, in `adjust`, so it lands on whatever interval the gun has by then; akimbo fires the two guns in turn at twice it, 3,500 a minute). Each needle is 0.72 of ball (12.96 damage), `impactScale 1`, falloff 30 to 60 m, floor 0.4 (base 18 to 42 m, 0.38). Every needle is a dart (`isDart` in core/contracts.ts, shared with the shotguns' flechettes): it adds 45% of what it did to the body's bleed pool (`bleedShare`, the Tacker's `SHREDS.needleBleed`; drained over about 2.5 s), opens its own dripping wound, throws a smaller blood puff and leaves a steel needle standing in the wall. Plates: no AP rule; a plate stops it as it stops the Tacker's ball (light round) and wears by half of the lighter needle. No spread. Tracer `needle` (fx/recipes/muzzle.ts: white-hot steel, 0.0055 m wide, 1,900 m/s, 30 m long; the pistol tracer is warm, 0.011 wide, 480 m/s, 6 m). Report: the gun's own layers 6% higher with `bodkin_shot` at 0.42, pitch 1.35 under it; behind the suppressor `bullet_flyby` at 0.5, pitch 1.6 instead. HUD reads "NEEDLE".
    - DPS (direct, a bare body; needle / base Tacker / SMG): 5 m 378 / 375 / 333; 35 m 340 / 210 / 333; 50 m 227 / 142 / 278; 60 m 151 / 142 / 241; 80 m and on 151 / 142 / 167. The bleed adds a quarter on top, after the hits. Live range, 0.55 s burst into a brute at 5 m: needles 17 hits, 260 to 70 HP, 15 wounds, bleed pool 40 HP that took it to 52 HP over the next 1.5 s; ball 12 hits, 260 to 58 HP, no bleed.
- **Shreds and hoses (owner's playtest, 2026-12-03: "no decals or blood, virtually no pushback; a swarm of angry bees"):** every
  ammo, one gun or two.
  - *Why it looked like nothing:* no hit was ever dropped (every round reached `gore.wound`, the blood puff and the wall). But the
    gun was filed as a 9 mm "small arm" (`tacker: SMALL` in gore/wounds.ts `BITES`), which gives a 1.25 cm pinhole with no skin
    wear on the torso, adds **no** bloodiness to the body per hit and bleeds hard only under 35% health; its blood puff and spray are
    weighed by damage on a log scale from 12 to 240 (`hitWeight`), so an 18-damage round is a bare mist (0.14; the SMG's 0.25, a
    needle ~0); its wall marks were scaled down (`impactScale 0.85`), and a gun with no spread and little climb puts a whole burst in
    one 10 cm spot, so seventeen holes stacked into one pale smear; the living shove (`force / hp x 1.35`, 0.09 m/s a round on a
    trooper) decays by e every 0.14 s, so twenty small shoves a second never added up (0.27 m/s). In Endless Humans the chest plate
    and helmet also stop the first ~5 rounds with sparks only (a light round, unchanged).
  - *Skin and blood:* its own bite `SHRED` (entry 1.38 cm, ragged 0.95, shallow, stays in): over the small-arm line, so every round
    scuffs the skin round its hole (`wearScaleOf` trunk 0.18, head 0.35, limbs 0.65) and oozes as tier 2. `SHREDS.tacker` (gore/wounds.ts):
    a puff and spray floor of 0.36 (`hitPuff`), 0.035 bloodiness a round on both counts (gore's and the enemy's), and a bleed share of
    0.22 of every round (0.45 with the needles; flechettes 0.25) into the same pool the flechettes use (`bleedShare` in enemies/damage.ts,
    drained by `drainDarts`). `impactScale 1.5` (needles 1).
  - *Firehose* (weapons/hose.ts): `HOSE` keeps a level 0..1 for each body (keyed by its `CharacterInstance`, 32 fixed slots, no
    allocation): +0.2 a hit, falling by e every 0.25 s, so a steady spray fills it in about 0.35 s (sooner with the needles or akimbo)
    and a pause of 0.3 s takes it under a third. On the living a hit adds `0.42 x level` m/s along the shot on a 70 hp man (scaled by
    70 / hp, at least 0.35), and never takes the hose's push past 1.6 m/s (times the same scale); the reaction is chosen on 1 + 3 x level
    times the round's force (stumbles and staggers). A man who is down, and a corpse (gore `damageCorpse` `corpseForce`), takes 1 + 3.2 x
    level times the round's push, under the ragdoll's own shove cap. Not through a plate that stopped the round; not on a boss.
    Measured (live range, 1 s spray at 6 m): steady backward push on a trooper 0.27 to 1.51 m/s, a brute 0.07 to 0.5 m/s (the SMG
    0.87 and 0.23); a trooper killed early in a 1.5 s spray was pushed on from 7.0 to 9.9 m. Co-op: the host's push reaches guests in
    the snapshots; corpses are each screen's own (every screen re-runs the round into them).
  - *TTK* (live range, seeded, bot on the spine, foe held in place, median of 3; after = before inside 20 m, where it kills before the
    bleed matters): trooper 5 m Tacker 0.14 s / SMG 0.16 to 0.24 / Judge 0 (one shot); 15 m 0.05 / 0.16 / 0; 30 m 0.29 to 0.34 / 0.24 /
    0.43. Brute 5 m 1.10 / 1.28 / 1.73; 15 m 1.10 / 1.28 / 1.73; 30 m 2.6 / 1.3 / 1.7. Inside 20 m the Tacker already kills 10 to 15%
    faster than the SMG, so its numbers are unchanged.
  - `tackerShield` (`SHIELD_GUNS`, 1200 cr, w6): off-hand ballistic riot shield (excludes akimbo).
  - `tackerAkimbo` (`AKIMBO_GUNS`, 1500 cr, w8): dual-wield machine pistols via `leftOf` (excludes shield).
  - `tackerStock` ("Extending stock", `stock` slot, 650 cr, w6; excludes nothing): unlocks the Tacker's factory-fitted collapsed twin-rail stock (`kick * 0.6`, `recoil * 0.68`, `climb * 0.6`, `drawTime + 0.04`, `breath: { hold: ADS_ZOOM.hold * 1.6, cooldown: ADS_ZOOM.cooldown * 0.7 }`). Base gun carries the collapsed stock and is held one-handed (off hand out of view); with `tackerStock` the stock extends 21.8 cm on every gun: with the off hand free it is a two-handed rifle hold with the support hand on the handguard, with `tackerAkimbo` or `tackerShield` each gun stays one-handed with its stock extended.
- **Sounds:** reuses existing catalog ids only (no new audio files): `smg_shot` (pitch 1.28), `smg_suppressed_shot` (pitch 1.24), `reload_mag_out`, `reload_mag_in`, `gimlet_rack_bolt`.
- **Co-op & tests:** `tacker` and `tacker-suppressed` cases in `tools/scripts/coop-fx-matrix.mjs`; unit tests in `src/weapons/tackerMods.test.ts`.

## The SPRIG and its Auto Sear (2026-12-04)

A faithful copy of a plain polymer service pistol (the Glock 17; never named in player text), id `sprig`, key 6 after the Tacker
(`base: 'judge'`). Plan and every measurement: `docs/proposals/sprig.md`. The model and its clips are `viewmodels/models/sprig.ts`
(the model builder's; `docs/notes/viewmodels.md`).

- **Row** (`WEAPONS.sprig`): semi, 17 rounds (102 reserve, 204 max), `interval` 0.1, damage 34 (head x3), falloff 28 to 60 m
  (floor 0.5), reload 1.15 s (0.9 s with a round in), draw 0.14 s, `spread` 0, no `climb`, no `rumble`. Recoil 1, kick 0.007,
  shake 0.007, FOV punch 0.35. A Trooper (70) takes three body rounds or one to the head. Shop 700, Crucible wave 3 (Endless Humans 2).
  Sounds: the owner's own (`sprig_*`, `docs/notes/audio.md`, "The SPRIG's sounds"); the reload foley cued so each recording's moment
  lands on the clip's.
- **Mods** (13): `sprigMag` (33 rounds, reload 1.25 s), `sprigCan` (`sprig_suppressed_shot`), `sprigComp` (kick x0.65; with the
  sear its climb x0.65 and the cone's growth a round x0.8, cap unchanged), `sprigDot` (no slot), `sprigLam` (sights 30% sooner),
  AP / HP / +P (`AMMO_GUNS`), `sprigLight`, `sprigAkimbo` (34 / 66 rounds), `sprigShield`, `sprigMagwell`, and `sprigSear`. None
  but the sear changes the rate.
- **The Auto Sear** (`sprigSear`, `trigger` slot, 1,600, Crucible wave 8, Endless Humans 4): patches `mode: 'auto'`,
  `select: { hold: 0.3, modes: ['auto', 'semi'] }` and `sear: SPRIG.sear` (`src/weapons/sprig.ts`). The row's own numbers stay the
  semi gun's; `Weapons.ts` reads every full-auto change from `def.sear` when `searAuto(def)` (sear fitted, selector on auto):
  - rate `sear.interval` 0.05 (1,200 a minute; 2,400 akimbo) in `interval()`;
  - **the cone**: `bloom`, one half-angle for both akimbo guns. Round n leaves inside `searConeOf(bloom)` (`core/math.ts`
    `randomInConeExact`: off-axis angle `cone * sqrt(u)` and a roll, so no round ever leaves the circle; drawn from `note.seed` in
    solo and co-op, and `remoteFire.ts` and the `Watcher` draw it the same way; the shotguns keep `randomInSpread`), then `bloomShot` adds `perShot` (0.058/12): 0.006 rad at rest, 0.064 at full on the 13th round (0.6 s in). After 0.1 s
    without a round it closes at 0.25 rad/s, at rest 0.33 s after the last. Aimed x0.75 (akimbo's zoom does not count), in the air
    x1.25. `max` was 0.06 in the plan; the range (`tools/scripts/sprig-live.mjs`, scene `hits`) put it at 0.064 so a standing
    Trooper takes 85% of rounds at 5 m, 45% at 10 m and 19% at 20 m. **Balance the cone (`max`), never the damage.**
  - feel x `sear.feel` (recoil 1.6, kick 1.4, shake 1.3, FOV 1.5) and `sear.rumble` (perShot 0.12, decay 3, shake 0.8, kick 0.4,
    fov 0.6): the camera's peak offset a round 2.8 to 2.9 times the Tacker's held down. Real climb 0.0045 up and 0.003 to a side a
    round (0.145 to 0.149 rad over 33).
  - flash `sprigAuto` (`fx/recipes/muzzle.ts`: the Rivet's pop at 0.22 with three 0.6 petals, six sparks, light 9 / 10 m, wisp 0.04)
    at the hip; aimed (aim at least 0.5) the Rivet's `pistol` pop, so twenty a second never blind the sights; behind the can the
    `suppressed` flash.
  - report `sprig_shot_auto` (the shot's first 0.18 s) at volume 0.8, pitch jitter 0.06; with the can `sprig_suppressed_shot` at the
    same.
  - **hold R** 0.3 s switches; the notice under the crosshair is `AUTO: UNAUTHORISED` / `SEMI: AS ISSUED`. A tap reloads on release;
    a hold during a reload does nothing, even one begun before the auto reload started (dropped for the sear only; other `select`
    guns unchanged). Every draw starts in full auto with its cone at rest (`searRedraw`, called from `beginDraw` so a switch and
    the unholster after a call-in both count, and on the frame the player comes back alive), with the notice if it had been on
    semi. Nobody else's selector is touched.
  - getters `searCone` (the cone the next round uses, 0 unless full auto) and `searLevel` (0 to 1; the viewmodel's `Anim.frenzy`).
- **The circle** (`ui/hud/crosshair.ts`, `searRingPx`): a thin amber ring (1.5 px, 70%, a dark rim, no ticks) sized from the
  camera's real FOV each frame, outside the reticle so it stays up aimed. At 1440x900, hip: 2.7 px at rest, 28.8 at full; aimed
  3.5 and 37.6. Every round lands inside it (500 of 500 on the range).
- **PvP**: semi only (`PVP_WEAPON_STATS.sprig`: 24 damage, 600 rpm, x2.5 head, 17 rounds). The sear is never offered
  (`PVP_BANNED_MODS` in `pvp/loadout.ts`: `modsFor` leaves it out and `validateWeaponMods` drops it).
- Tests: `sprig.test.ts` (the row, the cone's maths, semi dead on, full auto's rate, cone, flash, sound, climb, selector, draw reset,
  ADS / air, akimbo, the seed, and the guard that no other gun or single-mod def has `sear` or a cone), `sprigMods.test.ts`,
  `sprigReload.test.ts`, `ui/hud/searRing.test.ts`, `net/authority.test.ts`, `weapons/watch.test.ts`, `net/world/remoteFire.test.ts`.

## Harrow 2.0 (2026-12-03)

Full Spine v2 makeover of the Harrow battle rifle (`src/weapons/viewmodels/models/harrow.ts`), four new mods, concussive unsuppressed short-barrel firing feel, and MP5-style HK-slap reload timing. Base Harrow stats and all existing mods are unchanged (60 dmg, 600 rpm, 24 rd, 1.35 s empty / 1.053 s tactical reload).

- **New mods (`mods.ts`, `contracts/shop/data.ts`, `weapons/watch.ts`):**
  - *Long barrel* (`harrowLong`, `barrel` slot, 950 cr, wave 5): 72 dmg (+20%, scaling ammo mods), 570 rpm, `armour: 'heavy'`, `tracer: 'scoutLong'`, Awl-style penetration bump (`+0.4 m` via `AWL_BARREL.penetration` unless HP; AP/API gain `armorPiercing: true`), `+0.03 s` ADS time.
  - *Suppressor* (`harrowCan`, `muzzle` slot, 600 cr, wave 4): `muzzle: 'suppressed'`, plays the owner's `harrow2_suppressed_shot` (2.6 dB under the bare shot since 2026-12-03, `docs/notes/audio.md`). Paired with `harrowShort` it threads onto the short barrel's muzzle (the short Navy forend stays, the owner's call 2026-12-03) and suppresses the short-barrel blast.
  - *SD barrel* (`harrowSd`, `barrel` slot, 1100 cr, wave 6, round 3 of Endless Humans through `lockWave`; added 2026-12-03): the short barrel with an integral suppressor, black ribbed shroud. Exactly what short barrel + suppressor give (690 rpm, `muzzle: 'suppressed'`, the suppressed shot, recoil ×1.12; `harrow2.test.ts` holds `moddedDef` deep-equal to the pair with every other Harrow mod), nothing stronger or weaker. It **shuts the muzzle slot** (`ModDef.excludes: ['muzzle']`): `modsClash` in `mods.ts` is the one rule `Weapons.fitMod`, the shop preview (`catalogue.ts` `previewMods` / `replacedMods`), starter loadouts (`contracts/starter.ts`) and PvP loadouts (`pvp/loadout.ts`) all use. Fitting the SD barrel takes off the barrel and any muzzle device (the shop's tiles mark both "comes off"); fitting the suppressor or brake over it takes the SD barrel off (back to the stock barrel). The shop card says why: "The SD barrel is its own suppressor and leaves no muzzle to attach a suppressor to. Procurement does not fit accessories to accessories." (`clashNote`), and the build chips read "Muzzle: none (SD barrel)". A list that still holds both (a saved starter list, an older peer): `moddedDef` and `dressModel`'s model ignore the shut-out muzzle (`modShutOut`), starter lists keep the later one, PvP lists keep the first.
  - *Folding stock* (`harrowStock`, `stock` slot, 400 cr, wave 3): Swedish AK5 unfolded steel skeleton stock — faster draw (`×0.82`) and ADS (`×0.85`) in exchange for slightly livelier kick (`×1.18`) and visual recoil (`×1.12`); `SLOT_ANGLES.stock` added in `catalogue.ts`.
  - *Polymer stock* (`harrowPoly`, `stock` slot, 350 cr, wave 2, round 1 of Endless Humans; added 2026-12-03): a black polymer fixed stock, the look only (`moddedDef` equals the bare Harrow). Same slot as the folding stock, so one replaces the other.
  - *Integrated sight* (`harrowIsight`, `sight` slot, 800 cr, wave 4, round 2 of Endless Humans; added 2026-12-03): a 3x sight built into the carry handle: a compact steel housing (the gun's own finish) at the handle's back looking through a round hole in the handle's front post (look: `docs/notes/viewmodels.md`). `ads` `HARROW_ISIGHT` = zoom 0.59, time 0.22 s (90 to 36.9 degrees: 3x, between the holo's 2x and the ACOG's 4x; 0.22 s against the ACOG's 0.24). The long barrel adds 0.03 s and the folding stock takes 15% off, as for every Harrow optic. Same slot as the red dot, holo and ACOG. It draws as the ACOG does: the camera zooms, the eyepiece frames the picture and the gun behind it is masked (`VmUniforms.uScope`), the rest of the screen stays in view. Reticle: `viewmodels/models/reticle.ts`. `src/weapons/harrowStockSight.test.ts` holds both mods.
  - *Flat Top* (`harrowFlatTop`, its own `handle` slot, **free**, wave 0; added 2026-12-27, the owner's idea): the carry handle off. The look only (`moddedDef` equals the bare Harrow). Every optic sits 33 mm lower, on a rail on the receiver, and no front post stands in front of it; with no optic a low pair of flip-up backup sights takes over. One press in the shop, no question asked; the tile and the card read "Free" (`modPrice` in `procurement.ts`). The integrated sight is part of the handle, so the two take each other off (`harrowIsight` has `excludes: ['handle']`; `clashNote` says why). Tests: `src/weapons/harrowFlatTop.test.ts`.
  - *9 mm conversion* and *5.56 conversion* (`harrow9mm` 600 cr, wave 3; `harrow556` 700 cr, wave 4; the `chamber` slot, "Calibre", so one or neither; added 2026-12-27). The owner's idea: attachments that turn the Harrow into other guns. Each makes a new row (`HARROW_9MM`, `HARROW_556` in `mods.ts`) that the other mods then build on (`ModDef.chambering`, `moddedDef`): AP, HP, +P, the barrels and the cans keep their share of the new round, not of the 60 the gun left the factory with. Neither has spread.

    | | Harrow | 5.56 | 9 mm |
    |---|---|---|---|
    | Damage, rate | 60, 600 | 42, 750 | 27, 800 |
    | Magazine, extended | 24, 40 | 30, 40 | 30, 40 |
    | Range | all of it | 75 to 160 m, to 0.8 | 40 to 90 m, to 0.5 |
    | Cover it goes through | 0.5 m | 0.15 m | none |
    | Kick | 0.0058 | 0.0036 | 0.0018 |

    Set a second time the same day, on the owner's word that both hit too hard: the 9 mm "slightly more damaging than an SMG" (27 to 25), the 5.56 "around the Gimlet, if not just a touch more" (42 to 40, at 750 a minute to 800). Limb damage and plates as those two guns.

    Reserve up to 360. The sounds are the game's own, a step lower: `smg_shot` and `gimlet_shot`, and their suppressed ones through a can. The long barrel adds a third to their range in place of the rifle's bite on plates. The 9 mm has no short-barrel blast. A hit still counts as the Harrow for the kill, but wounds, bursts heads and marks walls as the SMG's or the Gimlet's (`WeaponDef.chamber`; the tag `cal9mm` / `cal556` rides on `shieldMode`; `gore/calibre.ts` `woundSource`). PVP has a row for each (`PVP_CONVERSIONS`).
  - *Vented forend* (`harrowForend`, `forend` slot, 300 cr, wave 2; added 2026-12-27): a tall creased polymer handguard with a row of vents, a length each for the short, standard and long barrel, slimmer on the 9 mm. The look only. The cocking handle lies folded in an opening on its left and swings out for the empty reload. The SD barrel is its own handguard, so the two take each other off.
  - *Skeleton stock* (`harrowSkeleton`, `stock` slot, 350 cr, wave 2; added 2026-12-27): a black hollow hinged stock. The look only. It and the polymer stock bring their own end cap for the receiver.
  - Builds the owner had in mind: compact 9 mm = 9 mm + short barrel + black polymer + polymer stock + Flat Top (SD barrel for the silenced one); 5.56 carbine = 5.56 + vented forend + black polymer + skeleton stock, with the short barrel and Flat Top, or the long barrel and integrated sight. Tests: `src/weapons/harrowConversions.test.ts`.
  - *Tuned bolt* (`harrowBolt`, `trigger` slot, 900 cr, wave 6): +15% fire rate (690 rpm solo; 793.5 rpm with `harrowShort`; stacks with `harrowShort` + `harrowBrake` to ~833 rpm).
- **Concussive short barrel (`harrowShort` without `harrowCan`):** switches to `muzzle: 'carbineShort'` (`src/fx/recipes/muzzle.ts`: louder crack/rumble + stronger kick/shake/FOV punch) with zero aim spread or climb change. Fitting `harrowCan` overrides `muzzle` back to `'suppressed'`. 2026-12-03 (the owner: the blast hid the target): the blast now goes to the flanks, not over the sight line. Star 0.56 m to 0.26, two forward tongues of 0.6 m where there were four of 1.35, glow 2.9 to 2.5, life 1.45 to 1.2 frames' flash, wisp 0.18 to 0.07, sparks 12 to 10; the flank jets grew 0.42 to 0.46 m, the hollow ring 0.135 to 0.12 m; the light (14, 15 m), the sound and the camera kick are unchanged. Before/after burst sheets (short barrel, and with the tuned bolt) were checked at dpr 2, 1440x900.
- **Reload foley (`data.ts`):** empty reload (1.35 s) retimed to the MP5 lock-back / mag swap / HK slap (`harrow_mag_out` 0.25, `harrow_mag_in` 0.64, `harrow_rack_bolt` 0.81); tactical reload (1.053 s) stays a clean mag swap (`harrow_mag_out` 0.08, `harrow_mag_in` 0.60).
- **Tests & co-op:** `src/weapons/harrow2.test.ts`, `src/lab/mods.test.ts`, and co-op FX cases (`harrow-short`, `harrow-long`, `harrow-can`, `harrow-bolt`, and since 2026-12-03 `harrow-short-can`, `harrow-sd`, `harrow-switch-sd`) in `tools/scripts/coop-fx-matrix.mjs`.

## Enemy grenades sent back, and where a flash goes off (2026-12-04, updated 2026-12-07)

[G] grabs a live enemy grenade in reach and throws it (`throwBackGrenade`). A kick bats it at 38 m/s
(`Kick.ts`, 3.4 m reach), and a Frame punt counts as a kick. A melee swing bats it with `batGrenade`.
A flash caught by the katana's guard or parry keeps its original grenade and thrower. The guard sends
it along the player's aim, and a parry uses the sword's return targeting. A grenade shot in mid-air goes
off where it is.

`grenade:returned` reports `{ how, thrower, kind, pos }` once on the host or in solo play.
`how` is `throw`, `kick`, `slice` (a melee swing or katana guard or parry), or `shot`.
`thrower` is the enemy uid or null, `kind` is `frag` or `flash`, and `pos` is a fresh vector from the return.
The guest asks for the return with `projret` (or `projhit` for a shot). The old `player:punt` event still fires
on a kick.

`Projectiles.explode` emits `flashbang:bang` with `{ position, by, returned }` at the grenade's burst point.
Copy the reused position if keeping it. A returned flash gives a white world light and dazes enemies
in view of it. Players keep their vision and the flash deals zero blast damage. The guest's accepted
flash goes through the host as `gbang`. See "Flashbang" in `outpost.md` and "Projectiles" in `coop.md`.

`src/weapons/throwback.test.ts` tests the return through the kick, throw, guard and parry controls.
`tools/scripts/flash-eyes.mjs` has `kick,throw,katana` cases and can capture each burst with `FLASH_SHOTS=1`.
The flash over time uses `tools/scripts/flash-sheet.mjs` under `tools/sheet.mjs`.

## The Furrow: the heavy bolt rifle (2026-12-04)

Plan: `docs/proposals/furrow-rifle.md`. The player sees the name in two strings only, `WEAPONS.furrow.name` (`FURROW`,
`src/weapons/data.ts`) and `name` in `src/ui/data.ts`; the id stays `furrow` if it is renamed. Catalogue lines say "the rifle".

**The gun** (`furrow` in `WEAPONS`, its row right after `awl`, so key 4 steps Sabot, Awl, Furrow, Autocannon). An old wooden
service rifle over iron sights: 260 damage, x2 to the head (520), so a body shot kills a Trooper, Gunner, Riot or Burner at every
wave up to 10 (the Burner is 247.8 there) where the Awl wants the head. 1.2 m penetration (three men in line), `armour: 'heavy'`
(half gets past a plate; `src/enemies/armour.test.ts` knows it is the one AP/HP gun whose ball round is not stopped), push 95,
sever 2.6. Bolt 0.8 s (75 a minute; cues 0.085 open, 0.255 case out, 0.44 shut: the Awl's times 1.23), draw 0.30 s, irons
`ads` zoom 0.30 in 0.24 s, kick 0.024, shake 0.022, FOV punch 1.9, recoil 1.35, impact 1.5. Five rounds, 40 reserve (80 most).
**No spread, no falloff** on the plain gun. The bolt-hold while aimed works for it unchanged (`shouldHoldBolt` keys on
`cycleTime` plus `ads`). `CAVITY.furrow` 1.9, `BITES.furrow` entry 0.034, exit 0.085, limbExit 0.06, depth 0.15, ragged 0.9,
breaks 1.1. Destruction: with the Awl in the heavy-gun set (`src/world/destructionMaterials.ts`).

**The reload, two ways, picked by the game.** Empty with a full magazine (5) or more in reserve: **the strip**, the row's own
1.9 s `reloadTime` and `reloadFoley` (bolt open 0.05, `furrow_clip_seat` 0.39, `furrow_clip_strip` 0.5, bolt shut 0.79,
`furrow_clip_ping` 0.8). Anything else: **single rounds** through `shellReload` (0.4 s open, 0.36 s a round, 0.4 s shut, 0.3 s
`interrupt` when fire cuts it short): one round 1.16 s, two 1.52, three 1.88, four 2.24. Three optional `shellReload` fields
make it (`src/weapons/data.ts`): `clipWhenEmpty` (read in `Weapons.startReload`: empty, with `reserve >= magSize`, it skips
the shells and runs the timed reload; the `weapon:reload` event then says `shells: 0`, so a watcher plays `reloadFoley` too),
`startCues` (fractions of `start`: the bolt opened at 0.1 s) and `endCues` (fractions of `end`, only when the reload did not
begin empty: the bolt shut 0.18 s into the last 0.4 s; from empty `rackCues` shut it). `shellReloadPlan` adds both cue lists;
`src/weapons/watch.ts` reads the same plan. No other gun sets them, and `src/weapons/furrow.test.ts` holds every other
shell-loaded gun's plan (Billhook, Mattock, the pump) equal to the old function for every shell count, empty and not.
A single-round reload cut short by fire shuts the bolt on the shooter's screen (`interruptCues`, the bolt shut 0.12 s into the
0.3 s delay; the shotguns set none and stay silent there); one begun empty racks with `rackCues` as before. Known limit, shared
with every shell-loaded gun: other players hear the shells planned at the start, not the ones a cut-short reload seated.

**Mods** (`src/weapons/mods.ts`, constants `FURROW_SCOPE`, `FURROW_SAWN`, `FURROW_LONG`; MOD_ORDER sight, rounds, barrels, bayonet):

| Mod | Slot | Shop (wave; Endless Humans) | What it does |
|---|---|---|---|
| `furrowBayonet` Bayonet | `muzzle` | 600 (3; 2) | Hold R to switch between rifle and melee (`src/weapons/bayonetData.ts` `BAYONET` holds every number; the logic is `src/weapons/bayonet.ts`, "The bayonet" below) |
| `furrowScope` Trench scope | `sight` | 650 (4; 2) | `ads` zoom 0.59 (3x), 0.30 s. Not a full-screen scope (`scope` stays unset) |
| `furrowSawn` Cut-down | `barrel` | 700 (5; 3) | Draw 0.18 s, aim time x0.17/0.24 (0.17 s on irons), falloff full to 18 m and half from 45 m, penetration x0.5 (0.6 m), kick x1.6, shake x1.7, FOV punch x1.8, `carbineShort` flash. `excludes: ['muzzle']`: no bayonet |
| `furrowLong` Long barrel | `barrel` | 950 (6; 3) | Damage x1.15 on whatever the rounds left (299; AP 239.2, HP 448.5, +P 358.8), penetration +0.4 m (`AWL_BARREL`; HP stays 0), `scoutLong` wake, draw and aim +0.04 s. The bayonet's +0.16 m reach is `BAYONET.longReach` |
| `furrowAp` / `furrowHp` / `furrowPlusP` | `ammo` | 450 / 450 / 400 (3; 2) | The shared `rounds()`: AP 208 and 1.6 m, HP 390 and 0 m, +P 312 with ball rules. `furrow` is in `AMMO_GUNS` |

No suppressor, light or laser (`LIGHT_GUNS`, `LAM_GUNS` untouched). The Furrow's +P is the one +P not at wave 0: it waits for the
rifle (wave 3), like every Furrow mod; `src/weapons/plusP.test.ts` says so.

**Where it is.** Procurement 1,100 credits, wave 3 (Endless Humans: after wave 2). Its own weapon cache, last in `CACHE_ORDER`.
Outpost Defense: 1,100, primary, basic ammo, 120 a box. Not in PvP (no loadout or pickup row; `src/pvp/__tests__/balance.test.ts`
lists it in `NOT_IN_PVP`); only the append-only wire tables carry it (`WIRE_WEAPONS`, `WORDS`). Lab: the weapon and the seven
mods appear by themselves from `WEAPON_ORDER` and `MOD_ORDER`. HUD: its own hip crosshair (`RETICLES.furrow`, a dot in four long
thick ticks) and icon (`src/ui/icons.ts`).

**Sound and model.** The Furrow has its own shot, bolt, reload, draw and bayonet sounds in `src/audio/catalog.ts`.
The rifle and mod parts live in `src/weapons/viewmodels/models/furrow.ts`. The stance and attack clips live in `furrowBlade.ts`.

**Co-op.** `REMOTE_FX.furrow` rounds; `REMOTE_MODS` rows for all seven. Third person it is drawn as the long rifle
(`net/remote.ts propFor`: `sniperRifle`). Matrix cases `furrow`, `furrow-long`, `furrow-reload-strip`, `furrow-reload-rounds`,
`furrow-stab` and `furrow-charge` in `tools/scripts/coop-fx-matrix.mjs`; the bayonet's side is in `docs/notes/coop.md`
("Weapons on other screens", the Furrow's bayonet).

**Tests.** `src/weapons/furrow.test.ts`: the row, the mods' numbers and clashes, the shop lines and locks, `BAYONET`, both
reloads in a range (sounds and ammo), the Billhook/Mattock plan guard, and a body shot and the bolt's 0.8 s.

### Bayonet stance (2026-12-12)

With `furrowBayonet` fitted, hold reload (R, 0.30 s) to switch between the rifle and the blade. Tap R in rifle mode for the
usual reload. Holding R can interrupt a reload. F keeps its executions and kicks in both stances. A temporary holster or stim
cancels the action and keeps the stance. Changing weapons, removing the mod, taking a seat or dying clears it.
The blade works with an empty rifle. It suppresses ADS, shooting, reloading and dry swaps. Blade kills replenish reserve
through the same rule as sword kills. The HUD hides the round count and previews the next attack with the sword reticle.

`Weapons` owns the selector. `Bayonet` runs the moves in player time with tuning from `bayonetData.ts`.

- Press primary fire with neither strafe key held to stab. Forward, back and both strafe keys together also stab.
  Three taps chain a jab (150, 2.1 m), a quicker high jab (175, 2.2 m) and a piercing drive (340, 2.6 m).
  A downed target can take the downward finisher instead (1,000 to the head).
- Strafe left or right, including diagonally, to swing from that side. A cut breaks the stab chain and can hit
  three targets. A tap deals 130 per target. A heavy cut deals 208 to 320 with wider reach and keeps player movement free.
  The animation, trail, HUD arrow and hit direction all follow the same descending 14° path.
- Direction locks on the press. Recovery accepts taps in the last 0.18 s and counts the time spent holding a new press.
  Stabs and cuts scale with melee speed and the square root of fire rate. The chain resets after 0.46 s idle.
  The long barrel adds 0.16 m of reach.
- Hold primary fire for 0.12 s to start a heavy, then release. The ready sound and FOV pulse mark full power at 0.35 s.
  A heavy thrust launches the player for 0.22 s, from 14.4 to 24 m/s and 340 to 600 damage through armour.
  A visible standing target within 7 m and dot 0.9 gets a guided dash up to 28 m/s. It aims to stop 1.2 m short of their front.
  Jump or dash to break out. In the air, subsequent heavy thrusts use the piercing drive until landing or a wall run.
- Tap secondary fire to parry a frontal melee blow or incoming round. The catch lasts 0.15 s, with 0.36 s total recovery
  on a miss. A catch primes an instant heavy for 0.85 s. Direction still chooses charge or cut. Explosives pass through.

**Run through.** On a kill, a jab or drive holds the body until withdrawal with the sword's `StabHold`.
A charge carries a human-sized body at the chest, 0.22 m past the muzzle. The hands start back at 74% of the
0.48 s move. Then the body pins to a facing wall within 1.2 m or flies forward and down. A sharp turn that separates
the chest from the blade by over 1.5 m drops the body. A guest waits up to 0.25 s for confirmation, bounded by withdrawal.
A charge that ends early on a kill still completes its withdrawal before the next swing.

**A stab is not a shot.** Each stab and lunge emits `weapon:fired` (weapon `furrow`, a `swing` note) so co-op draws it and a
guest's claim has its shot. `bladeNotShot(f)` (a swing note from a non-melee weapon) keeps it from counting as a gunshot in:
the Outpost's noise (`onFired`), the chatter's `notice` and `quiet`, the villain's tracker and devices, `EnemyManager`'s
near-miss pressure, the Recoil Thrusters implant (the Cloak Weave still breaks, as for any swing), the Deadeye round, the run
report's shots (and `bladeHit` its hits), the co-op crowd count, PvP (which has no blade for a gun, so a stab sends
nothing there), an ally's flinch and CHECK FIRE, the crosshair's bloom, the Phase brain chip (no break, no ambush round spent)
and a mission's cue on the first shot (`campaign/watch.ts`, the Outpost's knock).

**Review.** `tools/scripts/furrow-stance.mjs` stages the selector, buffered chain, timed projectile catch, countercharge and
switch back in the range. `tools/scripts/furrow-bayonet.mjs` covers individual charge, carry and pin cases.

## The AUGER: the 20 mm anti-tank rifle (2026-12-04)

The plan and its measured numbers: `docs/proposals/auger.md`. Key 4 after the Awl (`sabot`, `awl`, `auger`, `autocannon`),
`base: 'sabot'` (hands over when dry), bought in the shop (2600, wave 8; Endless Humans wave 4) and at the tail of `CACHE_ORDER`.
Rules and numbers in `src/weapons/auger.ts` (pure), the code that runs them in `src/weapons/augerFire.ts`.

**Its role** (owner, 2026-12-31: "an in-between sniper and autocannon, so it needs to really do a lot of damage and maybe mini explosive ... the
auger is outclassed, so it needs to have its role"). The Sabot is the precise one and leaves a hole. The Auger is aimed like a sniper and
every shell goes in and then goes off. The autocannon is the cannon: 5 m of certain death, three rounds, a shell one can outrun.

- **The shell** (`HeSpec` in `auger.ts`, `WeaponDef.he`, `ShotSpec.he`, `Shells` in `augerFire.ts`, owned by `Combat`). One blast a round, at
  the first thing the round goes into: on the man, on the far side of a wall it gets through, on the face of one it does not. The solid part
  flies on as before. Issue: 3.2 m, 320 at the centre and half at the edge. It is an ordinary `Combat.explode` of kind `shell`, source
  `auger`, with `highExplosive` (the splash is not cut to a third on armour as a shaped charge's is) and no harm to the shooter. By the
  blast rings (`enemies/blast.ts`) the inner two thirds kills and the rest throws and wounds. Measured on the range: Troopers dead to 1.8 m,
  floored at 2.6; Heavy charge and Overdue wound to 4.6; the autocannon kills to 4.6. In PvP it is only drawn.
- **Against walls** it now counts as a cannon (`destructionMaterials.ts`): brick comes down in one or two, poured concrete does not.
- **The eleven parts of 2026-12-31** (numbers `AUGER_HE`, `AUGER_PARTS`; tests `augerShells.test.ts`): *Heavy charge* (`touch` fuze: stops where
  it lands, 4.8 m, 520), *Proximity fuze* (`near`: also abreast of the first man it passes within 2 m of with nothing between, 3.8 m, live from
  4 m out), *Thermite shells* (lights who is in the blast for 5 s, leaves a burning pool of the Kiln's), *Overdue shells* (`late`: 45 to the man
  and no throw, so he stays among his friends; 1.1 s later 4.8 m, 560, wherever his chest is, ticking faster as it runs down; at most
  12 wait at once), *Fuze director* (4x glass that lights and counts whoever the next blast would take, `FuzeDirector`), *Tank brake* (x0.8 between
  shots; `sweepMen` puts men within 5 m, in front and to the sides, on the floor), *Long barrel* (x1.35 damage, +0.8 m of wall, slower), *Cut-down
  barrel* (half the draw, the shove x2.6 so a shot at the floor is a 3.5 m leap, x0.8 damage), *Two-deck tray* (20, reload x1.3), *Motor drive* (full
  auto at x0.62), *Gun shield* (`WeaponDef.guard`, read by `Player.takeDamage` through `guardShare`: 60 % off bullets and blasts from within about
  57 degrees of the front while the gun is in hand, 8 % slower on foot).
- **The first five, changed with it**: Tungsten core has no charge and is the tank round (1000, 1600 on bosses and vehicles: a tank in 4 on the hull);
  Scab rounds burst on the face as well (3 m, 300).

- **Row** (`WEAPONS.auger`): semi, 0.7 s, 10 rounds, reload 2.6 s (1.87 with a round chambered), draw 0.4, a reflector sight (`ads`
  zoom 0.36, 0.36 s), no spread. 800 damage (head x2), `severMult` 8, force 300, budget 1.2 m of concrete with a body costing 0.5
  (two pass, the third stops it: 800 / 650 / 500), `armorPiercing` (the Sabot's plate rule), 1000 on bosses and vehicles (`AUGER_ON_ARMOUR` = 0.2 on tanks and attack helicopters, plus weak points; spall hits vehicles as `auger_spall` and bounces off armour).
  Muzzle `auger` (the harmonica brake's side jets, `AUGER_BRAKE_FLASH`, and a grey burst, `AUGER_BLAST`), tracer `auger`
  (bright amber dart with a faint double helix fading within 0.42 s), `cannon` case, kick 0.055, shake 0.07, FOV punch 4.6.
- **Fragments** (`ShotSpec.spall`, `Spall` in augerFire.ts, owned by `Combat`): at every body the round passes (from 0.35 m past
  where it went in, 8 in 0.30 rad to 5 m) and every wall it goes through (from 5 cm past the far face, 10 in 0.55 rad to 6 m), a
  cone of `pellet` rays of source `auger`, 30 at the mouth falling to 15 at the end of their range, force 20, head x1.5, tracer
  `augerSpall` (thin dull orange with a faint 0.18 s path). Noted during the ray, thrown by `Combat.fireRay` after it, one ray-stack
  slot down so the round's own result stands. A fragment stops in the first thing it meets, passes corpses, never strikes the body
  its cone came out of (a one-entry `StruckList`), never throws a cone. Caps: 3 cones a round, 60 fragment rays a frame for
  everyone (past it a cone is drawn but not traced, its directions still drawn so a seed stays in step). Directions from
  `ShotSpec.spallSeed` (co-op) or `Math.random`. Each exit draws hot-metal sparks (and blood out of a body). No blast, no fire.
- **The crack** (`augerWave`): living men (not bosses, not machines) within 1.2 m level of the path, not struck by it, stagger
  0.6 s. Never knocked flat, no damage. The shooter alone or the host.
- **The body**: a struck limb always comes off whole (a `damage.ts` rule for the AUGER's round only: where the joint rules would
  strip a limb hit mid-bone, it is cut at the struck segment); exit wound `BITES.auger` (0.03 in, 0.13 out), swell `CAVITY.auger`
  1.9, armour crater, no bore (the Tungsten core bores 5 cm). A kill by the round is thrown whole down the shot,
  `augerThrow(force) = clamp(force x 0.038, 6, 16)` m/s, lift 0.2 (0.038 not the plan's 0.04: the round's own push adds about
  1 m/s). Fragments never throw.
- **The world**: where the world stops the round, `fx.augerImpact` (the slug's burst at 1.6 with 22 steel sparks, a pale ring and a
  0.12 s light; its own caps, so it never thins a Mattock slug's), the surface's sound at pitch 0.75, `cannon_burst` (0.6, 0.6) and
  a shake to 10 m (`Combat.augerStop`). A wall it passes gets the ordinary entry impact at `impactScale` 2.6 and `exitWall`.
  Breakables: the Sabot's class (`HEAVY_MGS`). Heard by the soldiers as a heavy gun (`acoustics.ts`).
- **Feel**: shove 2.2 m/s back along the level aim on the ground, 3.5 along the aim in the air, none in a move or braced
  (`augerPush`); heavy steel bolt ka-chunk (`auger_action`) 0.17 s and ringing 20 mm brass shell ejection (`auger_shell_eject`) 0.25 s after each shot. Sounds: `docs/notes/audio.md`.
- **Mods** (shop, lab panel from `MOD_ORDER`, `augerMods.test.ts`): Telescopic sight `augerScope` (6x, a full picture: `scope`, `scopeFov`; `ui/hud/augerScope.ts`);
  Bipod spades `augerBipod` (`brace`: still on the ground under 1 m/s for 0.25 s braces it: 0.5 s between shots, kick and shake
  x0.5, punch x0.6, no shove; moving unbraces at once; the level goes to the model as its charge every frame and stays through a
  reload); Tungsten core `augerTungsten` (2.4 m, 0.4 a body, 1000 damage, 1600 on bosses, no charge, force 200, half the fragments, Sabot
  tracer, 5 cm bore); Scab rounds `augerScab` (through nothing; a wall up to 0.6 m that stops it bursts off its far face: 20 of 36
  in 0.6 rad to 8 m; no body cone; force 380, a gib in four); Geared crank `augerCrank` (2.0 s from empty, one stroke).
- **Co-op**: `docs/notes/coop.md`, "Weapons on other screens".
