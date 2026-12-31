# Effects (`src/fx`)

`createFx(ctx)` from `src/fx/index.ts`. Everything visible that is not a mesh or a decal goes through it.

One exception: the main menu's cigar smoke (`src/ui/backdrop/smoke.ts`) is its own 160 points. The menu's background is drawn in place of
the world (`Renderer.backdrop`), and these layers live in the world scene and read its depth, fog and clock, so they cannot be seen there.

## How it works

**Particles live on the GPU.** Emission writes one spawn record into a ring buffer and uploads just that range. The vertex shader works out where the particle is from (record, time), so a particle costs CPU exactly once, when it is born. Slow-mo, hit-stop and pause come from `ctx.time.elapsed` with no extra code.

| Class | Draw calls | Cap | What it is |
|---|---|---|---|
| `chips` | 6, one per shape | 15,500 | Opaque faceted chips. Exact ballistics with up to 4 floor bounces |
| `glass` | 1 | 1,024 | Transparent triangles and quads cut from the pane at impact |
| `blood` | 1 | 2,048 | Lit strands, directional droplet cones (`mist`), billowing oxblood aerosol (`puff`) and torn liquid webs (`splash`). See Blood below |
| `streaks` | 1 | 5,000 | Sparks, debris streaks, embers. Screen-aligned slivers along the velocity |
| `smoke` | 1 | 2,000 | Smoke, dust, mist, fire. Premultiplied, so fire and smoke share a draw call |
| `puffs` | 1 | 1,500 | Soft exhaust, cooling trails and small smoke puffs using the shared turbulence atlas |

These rings hold 27,072 particles within the 30k budget. Each ring overwrites its oldest records first. Idle rings hide their mesh and cost zero draw calls.

### Breaking windows

`recipes/glass.ts` projects the world-space impact onto the pane and cuts wedges from there to the frame. The cuts get wider with distance. The entry side determines which way most pieces fly. A break without contact data starts at the centre. On a full break collision and navigation open immediately, while `layers/glass.ts` releases the outer pieces over the next few frames on the world clock. The faces share a floor height and only simulate floor contact. Office props also throw a few physical shards through `Debris`.

A fresh pane can lose a patch to a direct small-arms hit under 55 damage. The hit must meet the usual break threshold and leave at least 12 cm between the cut and the frame. `world/glassPane.ts` uses the same outline for the visible edge, the Rapier mesh and both stages of flying glass. Shots through the gap pass through. The next hit strong enough to break the remaining glass clears the pane. The nav block stays until then.

The fine spray and delayed chips at floor contact share 44 chips per pane and 240 per frame. Try `/?sandbox=fx&effect=glass-pane&dist=3.4` or `/?sandbox=fx&effect=glass-skylight&dist=4&look=2.6`.

Short-lived shapes have their own small rings: `flashes`, `muzzle`, `muzzleView`, `trailRings`, `waves`, `shock`, `lines` (tracers, bolts and beams), `vapor` (the torn air behind a fast round, 96 records), `arcs`, `slashes`, `shimmer`, `lens`, `walls` (the travelling walls of blast waves, below).

Heavy blood globs with real geometry are a ring of their own (`layers/globs.ts`, 224): `docs/notes/gore14.md`.

The one layer that is not a ring: `hose` (`layers/hose.ts`), the Kiln's napalm stream, a camera-facing ribbon rebuilt on the CPU through the glob chain (Catmull-Rom, 3 points a glob, 222 at most) each frame it is in the air. One draw call while napalm is in flight, none otherwise; a drawn hose holds through pause and hit-stop. A narrow white-hot rope at the nozzle widening to 0.64 m, torn and red as it ages, its texture riding on the glob serial so the liquid is seen to move. `recipes/napalm.ts` wraps it in the smoke ring's torn fire (none in the first 2 m, so the screen in front of the gun stays clear), peels black smoke off it and drops burning streaks from it; a patch is fire sprites over its area, a glow, black smoke, on a wall drops running off it, and a pooled light now and then. Past 12 patches each one burns thinner, so a floor of them costs what twelve do.

## What is kept from the first game, on purpose

- Spawn at full size and full colour. `core.birth` pre-rolls one frame, so frame one is an open burst and not a dot.
- Chips are opaque, leave by shrinking, and a burst's life is fixed, so it ends on one frame.
- 4-segment gems, unrotated cubes. Exact counts and colours per explosion, in the table at the top of `recipes/explosions.ts`.
- A fireball has three layers from one origin. The core burns out first and the outer lobes break apart last.
- Gravity -20, life ladder 0.07 / 0.25 / 1 / 1-2 s, wireframe shock sphere at about 75% of blast radius.
- Trail beats in `emitters.ts` run on `realDt`, so SLOWMO packs them 4x denser and rings coil.

## Things that differ, and why

- **HDR is mostly not on the chip body.** This is a deliberate step back from the brief's "HDR values above 1". Khronos Neutral mixes toward white as peak rises, and after sRGB a 10% mix turns red to salmon. So flat colours sit at 1.15 and land on screen as the original hex, and only the facet facing the eye rises, to about 1.4. At 1.95 big close chips went visibly salmon. Fire has a yellow-white core band, and flashes and cores go far higher. `palette.ts` explains this. Do not raise chip gains.
- **Chips draw in the transparent pass** (with depth writes), after the smoke and fog. Fire does not write depth, so this is what keeps chips visible on top of the fireball. They lose MSAA.
- **Velocity dome** rejects the corners of the original's box. With big Hellfire chips the raw box is a visible rectangle.
- **Blast warp** (`uEject`): chip flight time runs ahead for the first few frames, so chips leave the origin faster than they travel later. Closed-form, so bounces still work.
- **Explosion debris** moves at 1.45 times the base speed before reach scaling. The chip size multipliers are 0.92 for standard bursts, 0.15 for Hellfire's larger gems and 0.24 for the nuke. The smaller fragments leave gaps for the flash and sparks.
- **Smoke erodes** from the outline inward. Combustion smoke also thins over the last fifth of its life.

## Fire and explosions

`gpu/atlas.ts` packs two smoke sprites above a continuous 512 × 256 flow field. In `layers/smoke.ts`, two samples move through that field at different speeds. The first distorts the second, so a flame can roll and split even when its source stands still. Particle age comes from the same world clock as motion. Fire, smoke and glow still fit in one draw.

- `Fire` stretches expanding lobes along their travel and cools the folds to soot. A standard burst lasts 0.28 s, with the hottest layer gone in 0.135 s. `Backlit` catches the flash in the smoke behind it. `Soot` draws drifting smoke and dust without the flash.
- `Energy` keeps each recipe's colours for plasma, Lance combos, enemy fire, acid and finishers. Check the lingering particles as well as the opening flash when adding a palette.
- `Flame` holds the base near the burning surface while the tip rises. `Jet` follows the projected flow direction. The Kiln's continuous ribbon uses its own moving texture in `layers/hose.ts`.
- `gpu/combustion.ts` supplies the heat ramp and the 3D noise used on the large meshes in `recipes/megaBlastWave.ts` and `campaign/crossfire/citadelInferno.ts`. The noise follows the mesh in object space as the camera moves around it.

## Blood (the owner's taste overrides the first game here)

Faceted chips stay for explosions. The 20 yellow headshot chips and their flash were removed on 2026-11-13, from Combat and from `headBurst`: a head kill is a small red mist (`bloodMist`) and the 2D `headshot_puff`. Blood left that language: on the night map, a chunky opaque red chip at 1.08 reads as confetti and glows.

- **A record is a strand.** The vertex shader walks a ribbon back along the drop's own path, head at `age`, tail `trail` seconds behind, so one instance is a curved arc that gravity bends. Detail comes from the shader and the stains, not from count.
- **Small blood spurts overhaul (2026-12-06, `layers/blood.ts`, `recipes/blood.ts`, `palette.ts`).** Ordinary hits (`bloodHit`, `drops`, `bloodDrip`) use darker venous blood (`BLOOD.venous = { r: 0.052, g: 0.0011, b: 0.0018 }`, `BLOOD_TONE = { venous: 0.06, wound: 0.22, arterial: 1 }`) while `BLOOD.arterial` and arterial jets (`bloodJet`, headshots, limb/torso blowouts, gibs) stay brighter arterial red. Each `bloodHit` emits 8 strands + 1 mist (9 records, unchanged): 1–2 fat slow drops (`half` 21–27 mm, nearly black-red, land close), 1–2 medium strands (8.5–13.5 mm), and 5 fine specks (1.7–2.4 mm, 62.5% of strands, width ratio ≥ 8.75, short 7–15 ms trails) that whip further out on a cheap fine shader path (`half <= FINE_HALF_MAX = 0.0045`, skipping wobble, dome normal roll, and wet glint). Per-strand tone (`strandTone` + `fract(seed * 17.31)` jitter) skews fat drops darker and fine specks a touch brighter, with optical-depth edge transmission on fat drops. With zero new attributes or varyings (`vLook.w` carries `bFatness` on strands), each medium/fat strand picks one of four shapes from `fract(aF.w) * 4.0` (`strandShape`): `round` (no tail), `teardrop` (short tail), `beaded` (2–4 decaying surface-tension beads), or `satellite` (leading drop plus smaller trailing droplet). Fat drops squash and stretch ±11–15% in flight on an age/seed sine. `FRAG_LIMIT` caps only the body colour (`vec3(0.45, 0.08, 0.08)`), then adds a tight post-cap specular glint (`bGlint`, `s128 + s64`, capped at `vec3(0.64, 0.48, 0.50)`) so lit fat drops catch a tiny pale pinkish-white highlight (`G, B >= 0.25`) without bloom blowout. Tests in `src/fx/layers/blood.test.ts`; 30 hits/s GPU-synced cost at 1440x900 dpr 2: 241 draw calls (unchanged), emit 0.030 ms vs 0.057 ms before, render+GPU 7.13 ms avg / 8.9 ms p95 vs 7.92 ms avg / 14.6 ms p95 before.
- **Lit by the scene.** `layers/blood.ts` is a patched `MeshStandardMaterial`, so it gets the light volume, moon shadow, dynamic lights and fog. Red under this map's cyan light would be black, so strands and blood decals take their brightness from the light and keep their own hue (`uLift`, and `opTint` in `Decals.ts`). Blood still goes dark in the dark and lights up in a flash. Body output is capped under 0.5 because the bloom's soft knee starts at 0.55; only the pinpoint wet glint on lit fat drops is added after the cap.
- **Heavy, not floaty.** Linear drag, closed form, gravity -14. Fine strands stall and drop, fat drops carry. `bloodJet` is one push of the heart in a single call: pulses with later birth times, each weaker, then two fat drops. `intensity` is pressure, not count, because gore fires three `bloodJet(.., 2)` on every gib.
- **Tight, not a burst.** Speed varies along the axis, about 5:1 against sideways jitter. Every other strand breaks off as a stretched drop, or a burst reads as a fan of needles.
- **Landing is exact.** `BloodLayer.add` solves when a strand reaches the floor or the wall ahead (one `floorAt` and one `wallAlong` ray per burst) and `StainQueue` books a `decals.splat` for that moment, with the real velocity. What you see land is what leaves the mark. The head sticks and the rest of the strand runs into it.
- **Its own clock.** `core.bloodNow` is world time without hit-stop. See Measured.
- **Mist** is a mode of the same layer: a short puff of fine grain, thinning over 0.2-0.5 s, gone inside 0.7 m of the camera, and growing with distance so a hit still reads at 15 m where the strands fall under a pixel.
- **Decals.** `decals.splat(position, normal, size, velocity, how?)` is added by module augmentation in `render/Decals.ts`. Length over width is one over the sine of the impact angle, capped at 4.5, and the shape is chosen by how the drop arrived (`chooseSplat`, `render/decalSheet.ts`): round and clean if it fell, scalloped or crowned with spines if it hit hard, an oval with its tail along the travel if it glanced, a whole burst or fan if it is a splash. Blood is drawn from fields the sheet stores (outline, thickness, haze), not from pictures: `docs/notes/render.md`, "The decal sheet". Thin blood dries in seconds and a pool's middle in a minute and a half. `StainQueue.book(at, landing, size, how?)` passes `how` on. The old emissive floor is gone: blood must not glow.
- Gore's `meat`, `viscera`, `bone`, `skull` and `brain` are real bodies, so `gibBurst` and `headBurst` no longer throw FX giblets or chunks.

### The impact puff (updated 2026-11-23)

(Since the gore update's fit pass a body burnt past the soot line gives no puff, spray or strand: gore knocks ash out
of it instead, `Gore.ashPuff`: a few embers and a wisp of smoke, from the effects already here. `docs/notes/gore.md`,
"Fire on bodies".)

Originally added (2026-11-18) so every hit had immediate frame-1 blood feedback; overhauled in 2026-11-23 to replace
the bright flat-banded "poof" with multi-layered realistic blood & mist across four GPU primitives in the single
`BloodLayer` draw call (ring cap raised from 1,200 to 2,048):

- **`BloodLayer.splash`** (`aC.z = -2`, `vStrand.z = -3`): crisp gnarled dark-crimson liquid tendrils (power-8 ridged
  domain-warped fBM via pure multiplies, zero `pow()`) with wide open air gaps that pinch via surface tension and
  shatter into 3-scale detached droplets by mid-life.
- **`BloodLayer.puff`** (`aC.z = -1`, `vStrand.z = -2`): velvety billowing dark-oxblood aerosol mist driven by 2-stage
  domain-warped 3-octave rotated fBM with directional self-shadowing fold relief (`PUFF_LOOK = { rim: 0.94, edge: 1.14,
  core: 0.36, floor: 0.42 }`) and soft feathered dissolution, capped well under bloom (`vec3(0.27, 0.075, 0.08)`).
- **`BloodLayer.mist`** (`aC.z = 0`, `vStrand.z = -1`): directional splatter cone of discrete varied-size cellular
  teardrop droplets widening along the exit axis over a faint base wake.
- **Kinetic streaks** (`burstStreaks`, `recipes/blood.ts`): fast thin ballistic blood needles launched outward on
  frames 0-3 and braked midair by high drag.
- **Trauma classes** (`bloodPuff(position, dir, weight, scale?, kind?)`): scales from light rounds (`bullet`: 1 splash,
  1 puff, 5 streaks, 1 exit cone) through heavy rounds (adds exit splash + puff + cone), `shotgun`, `headshot`,
  torso `blowout` (4 splashes, 8 billowing puffs, 4 exit cones, 16 needles), up to a gigantic `gib` detonation (8 torn
  liquid webs, 18 low-per-puff-opacity billowing mist plumes expanding to ~5-6 m and hanging 1.6-3.0 s, 6 splatter
  cones, 28 needles). Fired on whole-body gibs (`gibBurst`), torso blowouts (`Gore.blowOut`), and gibbed severed top-half
  torsos (`Gore.burstLimb`).
- **Budget:** at most 12 standard bullet/shotgun/headshot bursts a frame (`PUFF.perFrame`); `blowout` and `gib` bypass
  the per-frame cap so major detonations never drop.
- **Captures:** `tools/scripts/blood-puff-shots.mjs` pulls a real trigger once on a standing Trooper; gallery presets
  `bloodPuff`, `bloodPuffHeavy`, `bloodPuffShotgun`, `bloodPuffHeadshot`, `bloodPuffBlowout`, `gibBurst`.

### Sprays, drips, runs and pools (2026-11-16)

The owner asked for Overgrowth's blood: drips, spills, sprays on the walls. It is all strands and decals already in place; nothing adds
geometry or a draw call.

- **Exit spray** (`bloodSpray(position, dir, weight, radial?)`, `recipes/blood.ts`). What leaves the far side of a body with the round and
  paints what is behind it. `weight` is the body-hit sounds' `hitWeight` (0..1), so a round sounds and sprays as heavy as it is. Under
  `SPRAY_HEAVY` (0.45; the SMG and Rivet) it is two mist puffs, a fat strand and two or three fine ones: a mark a hand across. Over it
  (pellets as a blast, the Judge, the Trommel, a stake) a fan of up to ten strands that widens with weight, and a splash: the fat strand's
  stain is `sprayMark(weight)` (0.25 to 1.35 m of quad; from 0.34 m it is drawn as a splash, a burst or a fan of its own), stretched along the shot by the angle it lands at. A
  blast (`radial`) is `SPRAY_RADIAL` (6) fans in a dome leaning along the blast, one wall ray each. Every mark is a booked stain, so it lands
  where and when its strand does, and the spray is seen to cross to the wall. Gore fires it (`BloodField.onHit`); see `docs/notes/gore.md`.
- **Drips** (`bloodDrip(position, velocity?, size?)`). One short bead with a 3.5 cm trail, falling at gravity with light drag, and a spot of
  `0.75 x` a strand's stain where it lands: a round drop of 3 to 6 cm. One floor ray. Gore drips wounds, the dead and flying meat through it, inside its
  own budget.
- **Runs** (`decals.run(position, normal, size)`, `render/Decals.ts`). Blood running down a wall from a stain: one decal, a long thin quad
  hung from the stain (0.18 to 1.4 m long, 1.4 to 8 cm wide), drawn in the shader (flag 2 in `aDecal.z`). Its front creeps down over one
  to two seconds and slows, stopping at 55 to 100% of the quad, with a bead at its head; it wanders, thins and dries like any blood decal.
  `splat` feeds runs by itself from any wall stain (normal within `RUN_WALL` of flat) of `RUN_FROM` (0.16 m) and up, surely from
  `RUN_SURE` (0.6), up to three for a big splash. A drop's spot never runs. The depth test keeps a run off a ledge or a floor below.
- **Pools** spread slowly: the shader grows them most of the way over four seconds (it was one) and keeps creeping, and gore lays three
  stages per corpse, not five.
- **Queued stains are directional.** `BloodField`'s ray queue (the wall behind a kill, a blast's splatter) goes through `splat` with the
  ray as the velocity, so those stains stretch along their flight and can run, like FX's.

| Strands and puffs per effect | Before | After |
|---|---|---|
| `bloodHit` | 28 | 9 |
| `bloodJet` at intensity 1 | 35 | 13 |
| `bloodJet` at intensity 0.5 | 18 | 10 |
| `bloodMist` | 8 | 3 |
| `stumpSpray`, per beat | 10-20 | 3-5 |
| `stumpSpray`, dribble | 16 per second | 6 per second |
| `bloodTrail` | 2-3 every 0.03-0.09 s | 1 every 0.05-0.13 s |
| `headBurst`, blood only, plus 20 yellow chips | 58 | 19 |
| `gibBurst` | 197-201 | 23 |
| Full gib as gore fires it, with its three jets | 407-411 | 62 |
| `lensBlood` | 10-36 drops | 4-16 drops |

## API

The contract is in `src/core/contracts.ts`. Additions on top of the original interface:

```ts
fx.chips(pos, color, count, hellfire?)       // the original createExplosion
fx.glassBreak?(center, rotation, half, impact?, region?)
fx.beam(from, to, 'rail'|'lance'|'laser'|'sniper'|'heal', width?, seconds?)
fx.arc(from, to, color?, seconds?, width?)
fx.slash(center, normal, startDir, arc, radius, 'light'|'heavy'|'sweep'|'finisher')
fx.flame(pos, dir, intensity?)               // call every frame while firing
fx.hose?(chain, count)                       // the Kiln's napalm stream, from weapons/Flames, every frame it is in the air
fx.napalm?(pos, normal, radius, heat)        // one frame of a burning napalm patch
fx.flameLick?(pos, size, heat?)              // one lick of flame on a burning body; gore's fire paces it (gore/fire.ts)
fx.smokeWisp?(pos, size, strength?)          // a thread of smoke off something smouldering
fx.fireGlow?(pos, radius, strength?)         // the additive glow a fire throws on the floor under it
fx.fireSpit?(pos, floor?)                    // a spark spat out of a burning body
fx.phosSpeck?(pos, size, heat, life)         // white phosphorus: one white-hot dot at a speck stuck to a body (gore/phosphorus.ts)
fx.phosSpit?(pos, out, count, floor?)        // white phosphorus: a spit of short white sparks out of the skin, bouncing on `floor`
fx.phosSmoke?(pos, size)                     // white phosphorus: a puff of thick white smoke rolling up off a speck
fx.napalmSplash?(pos, normal)                // a glob landing
fx.frostShatter(pos, dir, scale?)
fx.embers(pos, count, spread?)
fx.dust(pos, normal, scale?)
fx.slam(pos, impact)
fx.dashStreaks(pos, dir)
fx.jumpPad(pos, normal, color?)
fx.pickupSparkle(pos, color?)
fx.spawnIn(pos, color?, height?)
fx.wallSparks(pos, normal, along)
fx.lensBlood(amount)                         // also fires itself on gibs and head bursts within 3 m
fx.bloodSpray?(pos, dir, weight, radial?)    // a hit's exit spray onto what is behind; see Sprays, drips, runs and pools
fx.bloodDrip?(pos, velocity?, size?)         // one drop that lands as a small spot
fx.bloodPuff?(pos, dir, weight?, scale?)     // the impact puff of a round on flesh; see The impact puff
fx.heatShimmer(pos, radius, seconds)
fx.burst?.(pos, normal, scale?)              // a 20 mm round going off: see below. Optional on the contract
fx.kneeTrail?(target)                        // flying-knee condensation trail, sonic rings and smoke wisps; see below
fx.kneeTrailStop?(target)                    // stops new emission on wall splat; already-drawn trail fades naturally
fx.muzzleFlash(pos, dir, kind, options?)
```

Also added: `ExplosionKind 'finisher'`, `ExplosionOptions.normal`, `BeamKind`, `SlashKind`, `EmitterPreset` (adds `shellTrail`, `hellfireTrail`, `airstrikeTrail`, `burning`), and the `fx:casing` event.

`createFx` returns the concrete class, which also has `stats()` for the debug overlay. It scans the rings, so do not call it per frame in a hot path.

### Using it

```ts
ctx.fx.explosion(point, { radius: 8, kind: 'rocket', normal: hit.normal });
ctx.fx.impact(hit.point, hit.normal, hit.surface);     // adds the bullet decal itself
ctx.fx.tracer(muzzle, hit.point, 'bullet');
const trail = ctx.fx.attachEmitter(rocket, 'rocketTrail');
trail.stop();
```

- `ring(pos, dir, color, size)`: `size` is the final **diameter in meters**. Anything up to about 2 m is the original's shell pulse, an accelerating octagon that pops in 0.1 s. Bigger is a round shock front on a slower clock. `dir` need not be normalised.
- `muzzleFlash` lifts nearby flashes into the view scene within 3 m. Pass `{world: true}` for other actors or `true` for a point already in view coordinates. Use `source` for a live muzzle socket and `pattern` for the fitted brake or rotary variant. The viewmodel’s flame tracks recoil until it fades. The released smoke stays in world space.
- `stumpSpray` sprays along `offset` when one is given, otherwise along the target's local +Y.
- `fireTrail` on something barely moving burns like `burning`.
- An emitter stops itself when a parented target loses its parent.
- `fx.impact` adds a `bullet` decal. `fx.explosion` adds a `scorch` decal. Blood decals come from two places: `src/gore/blood.ts` for wounds and pools, and the stain queue here for drops FX can see land.
- `fx.burst(position, normal, scale)` is a small cannon round going off on a surface, made to be called tens of times a second: a soft amber pulse for three frames, three lobes of fire about 20 cm across that are gone in a tenth of a second, seven sparks off the face, two puffs of dust and three dark chips. Sixteen particle records; a light for every other call and a scorch for one in three. It is not an explosion: no smoke column, shock sphere, shimmer or post effect. Beside it on a contact sheet the smallest explosion, `hellfireBullet` at 2 m, is sixty records and a fireball ten times as wide (`tools/out/heavy/fx-burst.png`). `scale` 1.5 is the door gun's. Callers: `src/weapons/burst.ts` only. Gallery entries `burst`, `burst-wall`, `burst-door`, `burst-stream`.
- `fx.smoke` draws turbulent billows. Puffs up to 1.2 m use the trail budget and larger ones use the impact budget.
- `src/player/feedback.ts` calls `dust`, `dashStreaks` (with the eye position), `slam` and `wallSparks`. The jump-pad burst needs no call: FX listens for `world:pad`.
- `fx:casing` fires on each casing bounce. Its payload object is reused. Audio plays a single contact from the matching pack in `public/audio/sfx/casings`.

Camera shake and hit-stop are not done here. Callers own those. Explosions do fire `post.chromatic` and `post.radialBlur`, scaled by distance.

## Bullet camera and slow motion

[ShotVisual](../../src/player/shotVisual.ts) batches the shot and [vapor strips](../../src/player/bulletVisual.ts) by projectile type. The strips use ordinary alpha blending, follow the flight axis and advance on replay time. The close-up hides first-person lines, hot wakes and rings for the draw. The composite smears the periphery toward the moving vanishing point. Below 75% world speed [ordinary ballistic rays](../../src/fx/recipes/muzzle.ts) use the world vapor layer with zero heat and 150 ms of world-time linger. Normal-speed tracers and specialized energy effects retain their own recipes.

## Tuning

| Where | What |
|---|---|
| `recipes/blood.ts` `gibTrail`, `layers/hose.ts` `BLOOD_HOSE` | What a flying piece of a body trails (gore's `trail.ts` decides when): `gibTrail` is one fat strand (half width 3.4 cm at size 1) that keeps 0.32 of the piece's speed and stains one time in three; the blood rope takes 640 chain points (256 before), the spurts' and the pieces' ribbons together |
| `palette.ts` | All colours and gains. `BLOOD` is albedo, `BLOOD_TONE` where a burst sits between venous and arterial |
| `recipes/blood.ts` | Strand counts, speed, width, trail, drag per effect. `emitters.ts` for stumps and trails |
| `recipes/blood.ts` `PUFF`, `layers/blood.ts` `PUFF_LOOK`, `PUFF_FAR_*`, `PUFF_MIN_PX`; `gore/blood.ts` `BloodTuning.puff*` | The impact puff: size by weight, life, drift, the cap a frame; its three bands and light floor; growth with distance; a blast's puffs on one body |
| `layers/blood.ts` | `uLift` (how bright blood reads), `uMinPx` (thinnest strand before it pales), the 0.5 cap |
| `stains.ts` `STAIN_SCALE` | Stain size against strand width |
| `recipes/blood.ts` `SPRAY_HEAVY`, `sprayMark`, `SPRAY_RADIAL`, `DRIP_HALF`, `DRIP_STAIN` | Where a spray turns from mist to splash, its biggest mark, a blast's fans; a drip's width and spot |
| `render/Decals.ts` `RUN_FROM`, `RUN_SURE`, `RUN_WALL`, the run branch of `FRAG_MAIN` | Which wall stains run and how many; how a run grows, thins and beads. Pool growth is the line above it |
| `recipes/explosions.ts` `RECIPES` | Counts, reach, shock, smoke, light per kind. `plasmaBurst` is the Lance's (`docs/notes/weapons.md`, "The Lance"): a white-blue star, a short plasma fireball at half the radius, a shock sphere, a floor ring and a scorch, 20 chips and 12 sparks, 53 particles in all against a shell's 115, because a full beam sets one off at every body it struck, a few hundredths of a second apart. `/?sandbox=fx&effect=plasmaBurst` |
| `recipes/impacts.ts` `SURFACES`, the `*_DUST` rows, `PER_FRAME_*`, `CROWD_*` | Per-surface dust (tones, knots, size, speed, lift, haze), chips, grit, sparks, pop; the per-frame and same-spot budgets. See "Fast rounds and bullet impacts" |
| `recipes/supersonic.ts` `SUPERSONIC`, `layers/vapor.ts` | The fast rifle round (`scout`, `scoutLong`): bolt speed, length, width; nose; wake linger, width, wander, alpha, heat; refraction |
| `recipes/muzzle.ts` `MUZZLES`, `BRAKES`, `TRACERS` | Ignition size, life, light, gas jets and tracer profiles. `layers/flashes.ts` uses the turbulence atlas to break up the flame as it cools. Ports light in sequence, heavy blasts get a delayed second pulse and the rotary fan changes phase with shot time. |
| `recipes/viewFlashes.ts`, `recipes/muzzleSmoke.ts` | The view scene tracks live flash records by shot tag. Up to 12 cooling tips emit at 60 Hz with interpolated positions. Heat extends a trail to two seconds. World sources beyond 25 m skip the fine trail and position-only shots leave a shorter curl. |
| `recipes/heatSlug.ts`, `layers/shimmer.ts` | The Hyper Mag Rebarrel's Heat Slug (`heatSlug`, `heatSlugComp`, `heatGhost`, `HEAT_SLUG`). A short white-hot orange-rimmed slug (`lines`, 6 m at 700 m/s, 1.4 cm wide — a third the length of `heavy` and twice as fast) with a tiny 1.3 m ember glow for the shooter's eye and a slight tracer riding with it (`HEAT_SLUG.streak`, added after the owner's playtest: warm 0xffb060 at rim gain 1.4, core 2.5, 0.8 cm wide, 12 m tail at the slug's 700 m/s, 0.9 px floor; against `heavy`'s gain 3, core 6, 3.2 cm, 18 m at 340 m/s, 1.5 px, so a quarter the width, about half the brightness, and a 30 m shot's streak lives 0.06 s to heavy's 0.14 s; one extra record in the `lines` ring, cap 512, per piece of the shot; starts on the muzzle line with the compensator; none with the suppressor), followed by a wavy heat-refraction wake tube (0.095 m half-width, 0.36 s linger fading muzzle-forward), faint pressure-ring hoops every 2.5 m (up to 12 a shot, 0.24 m, 0.18 s), and a quick 0.36 m impact shimmer thump (0.13 s) that never hides the target or gore. `heatSlugComp` opens the wake as a V from the compensator's top vents (`HYPER_FLASH.jet`) closing into one line at 2.8 m; `heatGhost` (with the suppressor) drops the slug glow and the streak and leaves only the air wake. Co-op watchers rerun the shot through `Combat.fireRay`, so they draw the same streak. Uses `ShimmerLayer.wake` (`SHIMMER_KIND` 2–4, fixed `WAKE_CAP` 256 ring, capped at `SHOT_RECORDS` 16 per shot), sharing the shimmer material and frame grab without competing with explosion shimmer slots. Tests: `src/fx/recipes/heatSlug.test.ts` |
| `recipes/dart.ts` | The Sabot's dart since 2026-12-31 (`dart`, `dartFast` with the accelerator, `dartPyro`): three discarded petals (`chips` shape `petal`, cap 90, one booked clatter), a needle at 1,300 m/s (3,000 fast), a wandering thread of heat in cold vapour, bent air and small bent hoops. Pieces past a wall or a turn start when the dart gets there, and a seeking dart's later legs throw no petals (`CHAIN`) |
| `recipes/sabot.ts` | The heavy darts' wake (the Sabot's own until 2026-12-31; the Bodkin's and the AUGER's tungsten rounds now), on the `sabot` tracer, and the enemy Sniper's, on `snipe` (the Awl's `scout` and the long barrels' `scoutLong` used it too until 2026-12-02; they are `supersonic.ts` now) (his laser's crimson, rose vapor; his muzzle flash is `snipe` too). A little dart, so a fine trail, all laid in the frame it fires: a white needle muzzle to impact (`lines`, 1.6 cm, 0.16 s) in a 3 cm glow (0.25 s); a hair-thin vapor thread (`lines`, 1.2 cm, no pixel floor) that narrows away over 0.9 s; and a sparse string of tiny lit wisps (7 to 14 cm, spaced 0.6 m plus 5 cm per meter from the eye, at most 40 a segment) that hang 0.6 to 1.2 s and barely spread; a small air puff (a 22 cm `waves` ring and two wisps) where each segment stops. `wakeMuzzle`, from `muzzleFlash`: one small crisp shock ring (30 cm, 0.12 s; from the player's own gun 22 cm, 2 m out, so it stays off the sight). Within 15 m of the eye the wisps are smaller and clear in about 0.4 s. `VaporBudget` caps live wisps at 240 across all wakes (a five-dart dump is about 200). No new layers: on a frame where smoke, lines and waves are already alive it costs no draw calls; on an idle frame it wakes three. `wake-sabot` and `wake-snipe` in the gallery; `tools/scripts/sabot-trail.mjs` shoots it in the live range |
| `recipes/fire.ts` | Fire on a body, a piece at a time: `flameLick` (torn fire, yellow only in a strong fire, 10% throw soot off the top), `smokeWisp` (narrow and tall, so a thread and not a cloud), `fireGlow`, `fireSpit`. Counts and pacing are gore's (`FireTuning`) |
| `recipes/phosphorus.ts` | White phosphorus on a body (gore overhaul 2, stage 3c): `phosSpeck` (an additive white heart at 9x, at least 5 cm, and half the time a blue-white halo; smoke ring, `Glow`), `phosSpit` (white streaks, 0.25 to 0.7 s, 11 m/s² down, bounce 0.45; streak ring), `phosSmoke` (dense white billows, alpha 0.42 to 0.62, growing 4 to 6.5 times, buoyant; smoke ring, `Lit`). No new layers. Counts, pacing and caps are gore's (`PhosTuning`, docs/notes/gore.md "White phosphorus") |
| `recipes/cannon.ts` | The burst of a small cannon round: `CORE` (the white disc, 7.5 cm), the lobes' sizes and lives, sparks, dust, and how often it lights the room (`LIGHT_EVERY`) or leaves a scorch (`SCORCH_EVERY`) |
| `recipes/misc.ts` `BEAMS`, `SLASHES` | Beam and slash looks |
| `layers/chips.ts` | `uGlint`, `uGlintGain` (hot facet), `uFacet` (per-facet shading), `uEject` (blast warp), `uMinPx` (pixel floor at range) |
| `layers/chips.ts` `CAPS` and the other constructors | Budget. Keep the sum at or under 30k |
| `layers/shared.ts` | Fog on FX: `uFogDensity`, `uFogAmount`, `uFogColor` |

## Testing

`tools/scripts/blood-shots.mjs` writes frame sequences of blood from the real game on a fixed 1/60 clock, one contact sheet per spot and distance, with `wall` and `floor` rows for stains. `tools/scripts/blood-bench.mjs` records a per-frame timeline around each event, with GPU sync, ablations, CPU profile and trace modes. Both headers have the commands.

`/?sandbox=fx&effect=<name>` repeats one effect, `&cycle=1` walks the whole gallery, `&list=1` logs the names. `&sheet=1` steps the clock by hand and shows frames 1, 3, 6, 15, 40, 90 as a contact sheet; `&effects=a,b,c` gives one row per effect, `&frames=` picks frames, `&dist=`, `&h=`, `&look=`, `&yaw=` place the camera. In the page, `__fx.fire(name)`, `__fx.step(n)` and `__fx.capture(effects, frames)` do the same by hand.

## Measured

`__fx.bench`, quality 1, 1280x720, on the shared 8 GB M1 with the harness capped at 60 Hz. Treat these as relative.

| | Idle | 3 Hellfires + 20 stump emitters |
|---|---|---|
| `fx.update` CPU per frame | 0.02 ms | 0.08 ms |
| `render.render()` CPU per frame | 0.62 ms | 1.66 ms |
| Frame time | 16.6 ms | 17.4 ms |
| Peak particles | 0 | 2,347 |
| Draw calls | 45 | 47 |

Emitting all of it on one frame cost 4.2 ms. GPU time was not measured directly: frame time above is capped by the harness, so it can hide GPU headroom or a small overrun. Overdraw from a fireball filling the screen is the case to watch at default quality.

Cap behaviour, from a browser run: 12,000 chips in one call clamps to 9,000 live, then drains to 0. 90 Hellfires on one frame leaves 18,500 live with no errors. Pause freezes particles. All 92 gallery entries fire clean.

## Measured: blood and dropped frames

`tools/scripts/blood-bench.mjs` in the real game at `--dpr 2 --w 1440 --h 900`, which `MAX_PIXELS` caps to 1920x1200 at quality 2. Other agents held the load average at 20 to 50 and the browser runs at nice 19, so these are upper bounds, and runs disagree by more than most of the differences. Dynamic resolution is off under automation, so none of this includes it.

| Suspect | What the timeline showed | Verdict |
|---|---|---|
| GPU with no blood at all | 20-24 ms a frame on the quietest run, GPU-synced. Frame interval 33 ms or worse before any event | No headroom at 60 Hz. Anything extra misses a frame |
| First draw of a program | three's `getProgramInfoLog` blocks on a full GPU queue drain, even for a program linked at load: 320 ms on the first hit, 70-130 ms later ones. Each new kind of blood finds new programs, so it keeps happening for the first minutes | Real. Fixed for everything compiled at load |
| Programs not compiled at load | `ChunkField.ensure()` builds its materials on the first gib or headshot: 2-3 links in the frame, 190-650 ms | Real, gore's |
| Hit-stop | World clock at 3-5% for 28-50 ms on headshots, severs and heavy kills. That is 2-3 frames at 60 Hz, on exactly the frames a spurt starts | Looks identical to dropped frames. Blood now flies through it. The world still stops |
| Gore on the event frame | Sever 3-7 ms, gib 6-13 ms in gore. The physics step spikes to 10-20 ms on a frame or two and sits 1-5 ms higher for a while after a gib. 230-630 rays over the next 40 frames | Real, gore's |
| Emission and uploads | 0.2-1.3 ms an event before, 0.1-2.2 after, under heavier load. About 50 KB uploaded | Not the cause |
| Overdraw, decals, lens | At 1.2 m the GPU frame rose 0-2 ms. Hiding smoke, chips, decals, or all of it, changed nothing beyond noise | Not the cause |
| GC | 94 scavenges in 50 s, 458 ms in all, longest 19 ms. Up to 25 ms in the half second after a sever, 0 after most events | Minor |

| Same scenario, 1.5 m | Before | After |
|---|---|---|
| First bullet hit: render on that frame | 203 ms | 10 ms |
| First bullet hit: worst frame interval | 217 ms | 100 ms |
| FX and decal programs first used in play | 3 or more | 0 |
| Programs still first used in play | | 2 at the first husk (characters), 2 at the first headshot (gore) |
| The same, 2026-11-19 (`tools/scripts/solo-perf.mjs`, a run started from the splash) | | 0 at the first enemy since `CharacterLibrary.warmWounds` also draws an unhurt and a far body; still first used in play: one small program at the first spawn and the heat shimmer's |
| Steady interval around any blood event | 33-67 ms | 33-67 ms, no measurable change |
| Particles in a full gib | 407-411 | 62 |

`FxCore.warm` asks about every program the renderer has on the first frame after load, then draws each empty layer once, so the stall lands on the menu.

**For gore:** call `ChunkField.ensure()` at init and do the same for `sliced.ts`, so the chunk programs exist before `bakeLightVolume`. Send stains through `decals.splat(point, normal, size, velocity)`: on droplets in `updateDroplets`, and in the queue with `q.dx`, `q.dy`, `q.dz` as the direction. `atan2(vx, vz)` is only right on floors, and the queue's rotation is random.

## Known limitations

- **Floor only.** Particles collide with one floor height sampled at the burst origin. They pass through walls, where depth hides them, and a chip that flies off a ledge stops in mid-air at the origin's floor height, or sinks into a ramp that rises away from the origin.
- **Smoke is not depth sorted.** Spawn order is the sort order. Overlapping puffs from different bursts can layer wrongly, which is hard to see with thin smoke.
- **Close fireballs can fill the view.** The near fade cuts out quads as the camera enters them. Check close blasts from the player camera as well as from outside the radius.
- **Chips have no MSAA**, because they draw in the transparent pass.
- **Not visually verified:** the shock-front distortion on its own (it runs inside explosions, heat shimmer was checked), `muzzle-flame`, and dash streaks from a first-person view. The sandbox camera is 9 m away, and the streaks are built around the eye.
- **`sparkTrail` is subtle** past about 10 m.
- **Shock visibility depends on the view angle.** The wireframe is brightest around the rim and faint across the centre. Tune the recipe opacity in `shockSphere` and the rim falloff in `layers/shock.ts`.
- **Close world flashes** need `world: true` to preserve depth when a shooter is within 3 m of the camera.
- **A strand can stop in mid-air** when the wall ahead of a jet is narrower than the jet, because the landing test uses that wall's plane. The stain then fails the decal depth test and nothing is left behind. Rare, and it was never worth a second ray.
- **Blood in near-total darkness is hard to see,** on purpose. So is everything else there.
- **Gore's queued stains are directional now** (2026-11-16). Pools and smears still use `decals.add`, as they should.
- **A decal shows only where the render mesh lies on the collider.** Decals test depth against the plane the ray found, within 3 cm. Where
  the collider is not where the mesh is (an invisible blocker: the spot `transit_hall` has one along its east side), sprays, runs and
  bullet holes alike draw nothing.
- **Runs do not follow a wall round a corner or over a lip,** and a run on a wall that ends above the floor stops at the edge.
- **Not verified on the owner's screen.** Everything here ran headless on a loaded machine with dynamic resolution off. Blood flying through hit-stop is correct by construction but has not been judged in motion.

## Blast waves and the 105 (2026-12-02)

**The wall (`layers/shockwall.ts`, `core.walls`).** A blast that is mostly air is seen to send a wall of it out: a thin shell
of squeezed air that leaves the centre at a set speed, drawn after the condensation shock of a big blast filmed from afar (made
thin and faint on 2026-12-02; it was a milky glass dome with a glowing rim). One instance a wave, 24 at most. Its size is a
function of time in the vertex shader on the world clock, so nothing touches it after `walls.add` and it keeps step with the
gameplay wave that throws bodies (`src/weapons/pressure.ts`, same speed). For the standard wall, the
fragment shader offsets its own `FrameGrab` of the frame (taken only while a wall is alive) toward the shell's limb, up to
0.034 of the screen, with a small ripple from the same noise, and a 4 % colour split. Over that lies a faint white haze only
where the eye looks along the shell (from 1 - |N.V| = 0.5 to the limb, squared; 0.06 to 0.52 by patches of noise), a hairline
at the very edge (0.955 to 0.997; 0.16 to 0.40), and a low haze where it meets the ground (0.14), all clamped to 0.5 alpha and
never brighter than white (no bloom off it). Face on there is no fill. The haze falls off as (1 - age)^1.5 (a third of it by
halfway out), the bending as (1 - age)^1.3; the fireball's warmth only tints the first moments, at most 0.6 x (1 - age)^3.
`recipes/explosions.ts` `shockWall` books low rings of dust whose birth is the moment the wall gets to them: very soft
(edge 0.55), 0.11 alpha at the first ring down to a third of it at the last, sizes varied 0.6 to 1.25, lifted by half their
size so the floor cuts no flat bottom on them. There is no line along the floor and no second, trailing shell any more. Which
blasts have one is `SHOCK_WALLS`:

| Kind | Speed | Drawn to | Throws bodies as it passes |
|---|---|---|---|
| `siege` (the siege rocket) | 105 m/s | 1.7 radii | no, drawn only |
| `thermoRocket` (the Rocket's thermobaric round) | 343 m/s | 1.75 radii plus fading condensation | yes: `EXPLOSIONS.thermoRocket.wave`, same speed (a test holds the two together) |
| `thermobaric` (the planes' fuel-air bomb, and every other caller of that recipe) | 343 m/s | 1.9 radii plus fading condensation | yes where the blast goes through `Combat.explode` |
| `howitzer` (every 105 mm shell) | 120 m/s | 1.5 radii, at half strength | no: drawn only, the 105's damage and throw are of the frame it lands |
| `kneeBoom` (`KNEE_BOOM`, flying knee and spinning back kick) | ease-out (`addEaseOut`, 0 → 2.25 m radius / 4.5 m across in 0.12 s, fades out by 0.25 s) | 2.25 m radius, refraction 1.2, warmth 0.2, crisp thin cold-white rim | Visual only. The flying knee adds 2 dust rings within 1.2 m of the floor. The back kick skips floor dust and the `kickBurst` smoke. |

**Thermobaric blasts** (2026-12-25). The rocket, full-size Quiver heads and aircraft bomb use `fuelAirFire` in
`recipes/explosions.ts`. A 60 ms white flash lights the impact. The outer fire reaches most of its width within two
frames at 60 Hz. High drag stops its outward motion within 0.1 s. The lobes then roll and cool in place. Their
outer edge depends on blast radius, independent of particle density and weapon scale.

For the rocket, ground flames last 1.1 to 1.9 s and smoke rises for about 1.9 to 3.1 s. The bomb's flames and
smoke last 35% longer. `blastDetail` limits secondary particles during overlapping blasts.

The wall and gameplay wave both start one 60 Hz step out and travel at `THERMOBARIC_SPEED`. A bright, torn ridge
of condensation stays visible through the flash, then breaks up over 85 ms at the outer edge. Dust lifts as the front
reaches it and drifts at 5 m/s for the rocket or 7 m/s for the bomb. The SAM uses less radial blur to keep the edge clear.

Micro and Nano heads below `waveFrom` keep shell damage. Each missile draws its own small `thermoPulse` on impact,
including on co-op copies. Its visual front starts just 4 ms out so a 13 ms Nano wave still shows its expansion.
The performance figures below predate this change.

**The 105 as artillery (`howitzer`).** It was a rolling orange fireball with lingering flames. It is a shell landing now: the
white core flash, a fireball 0.3 of the radius that is gone in a fifth of a second, few hot chips, then the ground thrown up
(`fountain`): 44 puffs in a column that climbs about a blast radius and a crown that leans out of its top, 110 chunks and 110
bits of grit on long arcs, a haze left standing (the puffs wispy, not round, since 2026-12-02: each its own size, 0.55 to 1.35
times, the big ones thinner, three tones of the floor's colour and a soft frayed edge, 0.42 to 0.62 where it was 0.22), a wide ring of dust along the floor and the fast front above. The floor it
struck picks the colour (`FxCore.surfaceAt`, one ray): earth browns on `dirt`, grey dust and stone chips on anything else. In
the air there is no fountain. The AC-130's 105 (`Ac130.hit105`) drew a scaled `hellfire` blast with a heat shimmer and now
draws this recipe, so every 105 looks the same: the Howitzer in hand, the mech's arm, TIAMAT's, the batteries', the gunship's.
Its damage, radius and sound are untouched.

Cost, headless at 1440x900 dpr 2 on the dev machine, 90 frames from the blast: four thermobaric rockets at once into 12
troopers 17.4 ms a frame on average, 23 at the 95th percentile, 79 the worst (four plain rockets: 17.5, 22, 99: the worst frame
is the gore's, not the effect's). One fuel-air bomb 17.3 / 23 / 66 (before: 17.6 / 22 / 120). Three 105s at once 17.2 / 20 / 86
(before: 17.3 / 21 / 84).
The thin wall (2026-12-02), same scene, three runs each, old and new build in turn: four thermobaric rockets 17.2 to 17.4 ms
average, 20 to 22 at the 95th percentile, 71 to 84 worst (old: 17.2 to 17.4, 21 to 21.5, 81 to 87).


## The heavy missile (2026-12-25)

The Frame's Guided Heavy Missile has its own blast, the biggest there is short of the nuke. `megaBlast(..., { heavy: true })`
keeps every number of the old one (kill radius, damage, wave, push) and swaps the look, the shake and the sound. The other two
callers, the Quiver's SAM and the desert campaign, do not pass `heavy` and look as they did.

What was wrong with the old one: the first frame was a dot; the lights (240 cd) lit nothing past 20 m; the fire was one closed
mesh that hid its own smoke and embers, turned tan and was gone in 3.8 s; and the colour split of the arriving wave smeared the
screen while the fire was at full size.

- **The fire (`layers/fireVolume.ts`, `core.fire`)** is ray-marched in a box, four at most. The shape is a distance field, a
  ball with a heave on its shoulder climbing off a column nearly as wide (a tower, so it never reads as a mushroom), pushed in
  and out by a tiling 48-cube noise texture that rises through it. Folds stay hot after the faces have sooted over. A ray jumps
  through empty air and stops a few metres into the smoke; 20, 28, 40 or 52 steps by quality preset. It writes depth where it
  is thick, and draws just before the smoke layer, so particles behind it are hidden and those in front are not. It lasts 10 s
  and wears through from the ground up. `fireShape(t)` is the whole timeline.
- **Built ahead of time.** `fx.primeHeavyBlast()` makes the texture and links the program. The missile's shoulder calls it when
  the Frame is built, and other screens when the missile is launched, so no blast pays for it. No Frame, no cost.
- **What flies out of it (`recipes/heavyBlast.ts`)** is all booked on the frame of the blast: the white flash and rays, a
  `sonic` pressure wall at the 85 m/s of the real push, eight dust rings each born as the wall gets there, a low rolling surge,
  24 jets of earth (brown on `dirt`, grey elsewhere), 110 stones, nine burning pieces on smoke trails, sparks, embers for 7 s,
  ground fires for 5 s and haze to 11 s. Its smoke has a ring of its own (`core.heavySmoke`, 2000): in the shared one the
  crates and stalls its wave breaks pushed the blast out after a second. One books at most `HEAVY.smokeCap` (800), three
  quarters of that on Medium, half on Low, and less again while another one burns. High in the air it digs nothing and lifts no dust.
- **Light:** 26,000 cd white for 0.4 s, 19,000 cd orange for 2.7 s and an ember glow for 6 s. It takes that much to light a
  facade 60 m off.
- **Flash:** an exposure pulse of a quarter of a second that falls off to nothing at 190 m. "Reduce screen flashes" removes it
  and the rays and halves the white disc.
- **Shake** comes with the wave: trauma 0.66 at 70 m up to 1 at the centre, down to 0.08 at 180 m. The colour split and radial
  blur are 0.3 of the old ones.
- **Sound** is layered from the catalogue: `hellfirerocket_explode` and `howitzer_shot` for the crack, `explosion_distant` at
  half pitch for the bottom, then `concrete_crumble` and `explosion_debris` out to 3 s. The engine delays the placed ones by
  distance; the two that are not placed carry the delay themselves.
- **In flight** (`heavyTrail`) it leaves a rope of smoke that stands for about three seconds and throws 75 cd of orange light.

**Cost** (Mac, High preset, 1440x900 at dpr 2, the Office street at night, whole frame finished on the GPU, two runs each in
turn): 7.2 ms median over the first second against 7.5 for the old look on an empty street, 11.2 against 10.3 with 40 troopers in
it; the worst frame of any run was 15.5 ms against 21.8. That is inside the spread between runs.

`tools/scripts/heavy-missile.mjs` takes the motion sheets and videos (cockpit, chase, side, in flight).
`tools/scripts/coop-heavy-missile.mjs` proves a teammate's missile and blast.

## A falling storey (2026-12-27)

`fx.collapse(at, weight, way, air)` (`recipes/collapse.ts`) is the dust of one storey of the Office's tower as it lands: 16 puffs that roll out low from under
it, 14 that stand up over it, 5 that hang for up to 11 s, going on the way it fell. `air` leaves the front out, for the storey crushed half way up.
It is booked in `core.heavySmoke`, the missile's own ring. In the shared one the panes, chips and paper of the same landing pushed it out within a second, and a
fifty-metre tower came down with no dust at all. Nine storeys book about 350 of the ring's 2000. The colours are near grey: brown glowed at night.

## Craters (2026-12-02)

Every blast leaves a mark sized to it, on the surface it struck, drawn from a texture atlas of pictures generated with
ChatGPT's image tool (the first AI-made texture in the game, with the owner's approval; `docs/CREDITS.md`). Proposal and
what came of it: `docs/proposals/explosion-craters.md`.

**Where it happens.** `fx/recipes/craters.ts` → `blastMark(ctx, position, radius, kind, normal?)`, called once by the
`explosion` recipe (so by every `Combat.explode`, every `fx.explosion`, and on every co-op screen from the explosions it
already draws: `net/world/booms.ts`, cosmetic blasts) and by the nuke recipe. A blast that struck a wall or ceiling (a
`normal` with y under 0.7) is marked on that face, found again with one ray from half a metre off it; anything else on the
ground under it, one ray down as far as 0.75 of its radius (nothing in open air). A blast off the ground marks it less: a
tier down from a third of the way up, and up to 45 % narrower. Blasts under 3 m radius (a hellfire round) and acid keep the
old small `scorch` decal; so does a renderer without craters. The old extra marks laid beside the recipe's are gone: the
floor char `Combat.blast` stamped (`ScorchMap`, still fed by fire), the barrel's and breakable's scorch and char, the AC-130's
105 crack and bomb scorch, the airstrike finale's scorch, the nuke's centre scorch and crack, the Commander's mortar and
boss mortar scorches; `megaBlast` and the Defense shells call `blastMark` themselves (a second mark on the same spot
refreshes the first, so a landing that also explodes leaves one).

**Tiers** (`craterTier`, `craterWidth`; mark width, the quad is 1.3 times it since the pictures' soot fades over their
outer part):

| Tier | Mark | Drawn for | Who |
|---|---|---|---|
| grenade | 2.2 m | radius under 6.5 m | frags (4), launched grenades (5.5), small enemy and Commander blasts |
| rocket | 4 m | under 11 m | rockets (8), satchels (10.5), barrels (7), thermobaric rockets (always: wide burn, 1.4 times wider, no bowl) |
| shell | 7 m | under 18 m, or any `howitzer` | every 105 (shoulder 13.5, AC-130 12, mech, TIAMAT, batteries), fuel tanks (13), plasma at most this |
| bomb | 12 m | under 40 m, or any `thermobaric` | airstrike finale (20), AC-130 bomb (28), fuel-air bombs, `megaBlast` (30) |
| huge | 36 m | 40 m and up, or `nuke` | the nuke |

Width grows with the radius inside a tier (square root, 0.75 to 1.3 times), then a random 0.9 to 1.1.

**Picture set** (`craterSet`): on a floor the surface kind picks `dirt`, `metal` (also `grate`, `armor`) or `concrete`
(everything else); on a wall or ceiling a soot splash (`wall`, four pictures for every tier), or the metal set on metal.
Two pictures per tier per floor set, a random one, turned at random and mirrored at random.

**The pool** (`render/craters.ts`, `CraterPool`, pure and tested): the decal buffer's `crater` ring (128 slots, second
from the bottom: over the char tiles, under old blood, burns, stains and holes). The cap is the quality preset's `craters`:
32 / 64 / 96 / 128 on Low / Medium / High / Ultra. An eighth of it (at least 2) is kept for marks fading out: once the rest
is full each new mark starts the oldest fading over 3 s, and its slot is free when it is gone. If every slot is still
fading, a grenade or rocket mark is skipped; a shell, bomb or nuke takes the slot that has faded furthest. A mark landing
within a third of a mark's width of one already on the same face (normals within 25 degrees, 0.6 m off its plane at most)
refreshes it: it is the newest again, its embers relight, and it grows to the bigger tier and width of the two. No slot is
allocated after load; the ring is sent to the GPU whole (at most 128 x 80 bytes) only on a frame a mark was laid or a fade
ended.

**Drawing** (`decalShader.glsl.ts`, kind 6): the same one instanced draw as every decal, the same depth test against the
floor (a crater is cut at ledges and corners like any decal; it is allowed a step of 1.2 % of its width, so a 36 m mark
lies over ground that is not quite flat). The picture's colour is brought down to sit in the world (20 % toward grey,
times 0.7). Close up, parallax occlusion mapping traces the view ray into a bowl shaped by the picture's brightness
and coverage at 64 texels per picture. Up to eight steps plus interpolation move the colour, fine normals and coals
together, leaving the outer cracks and soot fixed. The slope tilts the normals inward and strong direct light rolls
off to keep the rubble visible. The trace fades out as the mark gets small on screen. Geometry and collision stay flat.

`CRATER_DEPTH` in `render/craters.ts` sets the depth as a fraction of quad width, stored in the fractional part of
`aDecal.z`. Dirt digs deepest, then concrete, then metal. Wall soot, plasma and fuel-air rocket burns stay flat.
A repeat strike can dig into a scorch, and a burn over a crater preserves its depth ratio. Shell, bomb and nuke marks (and
thermobaric and hellfire ones at 0.8) glow for 2.2 s: scattered coals in the dark soot near the middle, yellow-orange
cooling to dull red.

**The atlas** (`tools/craters/pack.py`, Python with Pillow and numpy; sources in `tools/out/craters/src`, not in git):
34 pictures (5 tiers x 3 floor sets x 2, and 4 wall splashes) in a grid of 256 px cells, 8 x 6: nuke marks 512 px, grenade
marks 128, the rest 256. Each is cleaned (a light halo round a mark is darkened to soot), cropped square round the mark,
scaled with premultiplied alpha and its colour bled out under the clear part, so mips do not fringe. Files:
`public/assets/fx/craters.webp` 2048 x 1536, 975 KB, High and Ultra; `craters-low.webp` 1024 x 768, 302 KB, Low and Medium.
One is downloaded, by the saved quality, decoded off the main thread (`ImageBitmapLoader`) and uploaded with mips before
the first blast (`Renderer.loadCraterAtlas`); video memory 16 MB with mips, 4 MB on Low and Medium. Until it arrives a
mark is not seen. `src/render/craterAtlas.ts` is written by the script. Contact sheet: `tools/craters/pack.py` writes
`tools/out/craters/contact.png`.

**Proof:** `tools/scripts/craters-proof.mjs` (scenes `rocket`, `wall`, `metal`, `shell`, `bomb`, `field`, `perf`); tests in
`src/render/craters.test.ts` (tier mapping, widths, glow, sets, atlas layout, cap per quality, fade order, skip and steal,
refresh, limit change, the buffer writes and no allocation).


## Fast rounds and bullet impacts (2026-12-02)

The owner did not like the "perfect line" tracers of the long barrels, and found bullet dust cartoony next to the 105.

**Piledriver.** The `piledriver` and `piledriverRaufoss` tracers use the Awl's moving bolt and nose.
They travel at 890 m/s with 0.23 s of widening vapour and 0.135 s of air distortion per point.
The Raufoss belt has a wider amber streak. The standard belt continues the wake past penetrated walls.
The `piledriver` muzzle pattern uses the recoiling crown and the same three paired port positions as the model.
The central ignition is 12% larger than the shared HMG flash. Smoke and sparks drift free.

**The fast rifle round (`recipes/supersonic.ts`).** `scout` (the Awl's ball) and `scoutLong` (every long barrel: `gimletLong`,
`shearLong`, `awlBarrel`) were the Sabot's wake made thinner: a needle, a sheath and a vapour thread, three ruled lines laid muzzle
to impact in one frame and held up to 0.9 s, plus a dotted string of smoke wisps. They are now:

| Piece | `scoutLong` | `scout` |
|---|---|---|
| Bolt (`LineLayer.bolt`): light in a rounded head, falling off down the tail as y² (0.35 + 0.65 y), new brightness every 60 Hz step (0.7 to 1.25) | 1200 m/s, 14 m, 1.2 cm, warm white 0xfff0d8 gain 2.6, core 7 | 950 m/s, 10 m, 0.9 cm, gain 1.8, core 4 |
| Nose: the same bolt, short and wide, riding on the tip | 0.9 m, 3 cm, core 9 | 0.7 m, 2 cm, core 5 |
| Torn wake (`VaporLayer`, one record) | each point hangs 0.55 s, 1.6 cm fresh, wanders 11 cm, alpha 0.45 | 0.38 s, 1.1 cm, 7 cm, alpha 0.3 |
| Refraction (`ShimmerLayer.tube`, the Heat Slug's) | 5 cm, 0.3 s, strength 0.6 | none |

A 50 m shot is crossed in 2.5 frames (3.2 for `scout`); the bolt starts with no pre-roll so frame one shows it part way out.
The wake is a strip of 40 pieces uncovered behind the bolt; each point of it is as old as the time since the bolt passed. For
the first ~0.03 s a point gives off warm light (`heat`, added with no cover: the hot streak chasing the head); then it is cold
grey vapour (0xd6e0ea) that grows about threefold in width, drifts off the line in two slow waves and rises 9 cm a second,
torn into pieces by two scales of noise against a threshold that rises with age, and gone muzzle-first. It tapers over its first
3 m and last 0.8 m, is straight within 6 m of the gun (seen end on from the sight a wander is a corkscrew round the crosshair),
and is gone within a metre of the eye. A shot that goes on past a wall is one shot: its later pieces start when the bolt gets
there. Records a shot: two `lines`, one `vapor`, one shimmer tube for the long barrel. Through `fx.tracer`, so every co-op
screen draws it (`coop-fx-matrix.mjs` case `gimlet-long`). Tests: `recipes/supersonic.test.ts`, `weapons/awl.test.ts`.

**Bullet impacts (`recipes/impacts.ts`).** The old hit was two round grey puffs (hard edge 0.14) and a dome of 8 to 14 chips
10 cm across with a six-point star. It is now the 105's `fountain` at a bullet's size: the same three tones of the surface's
colour (stone greys; the 105's earth browns on dirt), wisps of varied size (0.6 to 1.35 times, the bigger the thinner), soft
frayed edges (0.42 to 0.65), staggered births and the same lit smoke. A round of `impactScale` 1:

| Piece | Concrete | Dirt | Metal |
|---|---|---|---|
| Puff of the hit: one dense pale knot open on frame one, gone in 0.22 to 0.32 s | yes | yes | yes, pale grey |
| Jet: knots thrown out along the normal at 7 m/s (dirt 8), braked hard (drag 7), 0.42 m (dirt 0.5) final size, 0.65 to 1.15 s, born 10 ms apart | 5 | 6, falls back | 1 |
| Crown: thinner puffs rolling out along the face, 1.5 times the size, 1.1 to 1.5 times the life | 2 | 3 | 0 |
| Haze: one faint veil (alpha 0.085) 2.8 times the size, 1.8 to 2.4 s, drifting up | 1 | 1 | 0 |
| Grit: tiny fast gems in a tight cone (5 to 13 m/s, 0.8 to 1.8 cm) | 8 | 10 | 0 |
| Chips of the surface: 1.8 to 4.5 cm on lower arcs, bounce | 4 shards | 6 clods (1.4 times bigger) | 2 plates |
| Sparks | 3 short dull ones | 0 | 16: 60 % white-hot fast (19 m/s, 0.18 s), the rest amber, slower, falling (0.55 s) |
| Pop | 0.1 m four-point glint, 30 ms | none | 0.16 m |

Glass gets two faint pale knots and its shards; grate sparks only; armour sparks and the pale wisp; energy and lava as before.
`impactScale` scales it: knots `round(n x (0.55 + 0.45 s))`, crown `0.6 + 0.4 s`, sizes and speeds `sqrt(s)`, grit `s^0.8`,
chips `s^0.7`; capped at 9 knots, 5 crown, 18 grit, 10 chips. So a pistol (0.6) is 4 small knots, a rifle (1.15) 5, the Sabot
(2.2) 8 at 1.5 times the size.

The fitted round sets the mark size (`weapons/roundImpact.ts`). A pellet tops out at scale 0.36,
a service pistol at 0.55, and heavy rounds start at 1.8. The chipped part of the concrete mark spans
roughly 36% of its 16 cm quad at scale 1. Its diameter scales linearly, giving about 3 cm for a Sprig
and 11 cm for an Awl with the .50 conversion. Only concrete gets the wider pale exit crater. Steel
dents on a stop and shows a puncture on both faces when pierced. Timber sheds splinters while
destructible doors keep their own fracture system. Glass cracks grow with the square root of scale.

The Office wall colliders extend 6 cm past the paint to cover the trim. `world/wallFinish.ts` projects bullet
impacts along the shot onto each visible face while penetration still uses the full collider. Drywall throws
pale chips and leaves a parallax hole with a 55% wider exit. Exterior panels use the metal finish.

Nearby hits share a 0.9 m dust budget for 0.6 s. Only hits inside 5.5 cm widen the mark, up to 20%.
Each overlap adds up to 3 mm of offset along the surface at normal scale, capped at 15 mm. Each world keeps its
own impact history and clears it on reset. Soil uses a separate `bulletDirt` divot.


Budgets (`impactPlan`, pure and tested): the fifth impact in one frame and on (a shotgun's pellets, a door gun) is half the knots,
no crown, no haze, half the chips; the thirteenth and on is chips and sparks only. Each impact also counts the others within
0.9 m in the last 0.6 s (`CROWD_*`, 24 fixed slots): with any there is no new haze, with three or more no crown, and all its dust
is thinned by 1 / (1 + 0.3 n), so a magazine into one spot keeps a living puff there and never a wall. 30 rounds at 13 a second
into one spot hold under 110 smoke sprites (of 2,000). Blood (`flesh`) is untouched. Tests: `recipes/impacts.test.ts`.

**Proof.** Gallery entries in `/?sandbox=fx`: `wake-scout`, `wake-scoutLong` (side on), `fp-scout`, `fp-scoutLong` (from the eye,
use `dist=3&yaw=180`), `gimletLong-stream`, `scales-<surface>` (pistol, rifle and .50 side by side), `auto-<surface>` (two
seconds of full auto into one spot), `howitzer`. `tools/scripts/fx-impacts-live.mjs` fires the Gimlet with its long barrel down
the live range, first person, and times a full-auto magazine. Cost, `__fx.bench` at 1440x900 dpr 2 on the dev machine, old build
then new: two seconds of full auto into concrete, fx update 0.69 / 0.23 ms a frame, peak 174 / 215 particles; into dirt 0.08 /
0.05 ms, 194 / 282; a second of the Gimlet long barrel 0.07 / 0.07 ms, 214 / 8 particles (the old wake's wisps were particles,
the new one is one record a shot). Frame time 16.7 ms in every case (vsync-bound); the live range's full-auto magazine 16.6 ms
average, 16.8 worst, either build.



## Finishes, dust in the air, paper and water (2026-12-25)

**A round is answered by what it hits, not only by its collider.** `Objects.finishAt(collider, point)` looks at the thing hit, then the
wall's facing, then the floor, and gives one of the finishes in `FINISH` (`src/weapons/data.ts`): stone, plaster, drywall, wood, carpet, sheet,
electronics, paper, upholstery, car. Each has its row in `recipes/impacts.ts` and `slugImpact.ts` and a sound made from the surface sounds
already there, pitched and levelled. No new sound files. Damage and penetration still use the plain surface (`under()`).

| Finish | Particles | Sound |
|---|---|---|
| Stone | pale jet, angular chips, a few sparks | concrete, +12 % pitch |
| Plaster | wide soft dust, crumbs | concrete, -14 % |
| Carpet | short tufts, no spark | dirt, -20 % |
| Sheet metal | sparks, paint flakes, little dust | metal, -20 % |
| Electronics | blue-white sparks, plastic | metal, +45 %, and a zap |
| Paper | torn scraps | dirt, +50 % |
| Upholstery | stuffing that floats | dirt, -34 % |
| Car | long sparks and paint | metal, -34 % |

**Haze** (`recipes/air.ts`, `fx.haze`): broken plaster leaves a thin veil that hangs 6.5 s. 3, 6, 10 or 14 in the world by graphics
level, 2 within 1.7 m, alpha 0.065: three veils deep still let four fifths of a man through. **Water** (`fx.water`): the jet or rain of a holed
pipe, 230 to 270 drops a second, at most 26 a frame. **Paper** (`layers/paper.ts`, `recipes/paper.ts`): sheets and cushion tufts that flutter,
rock and settle in one instanced draw; the oldest goes first.

## The hard kick's impact burst (2026-12-06)

`recipes/kickBurst.ts`, `fx.kickBurst(point, dir, speed)`: a really hard kick landing on a man (which kicks:
`weapons/melee/kickBurst.ts`; docs/notes/weapons.md, "Kick kills and the hard-kick burst"). All cold grey and white, no blood:
a pale pop at the contact (0.2 s), 9 knots of dust blown on along the throw in a narrow cone and braked hard (9 m/s, 0.55 s), a
ring of air square to the throw on the `waves` ring (radius 0.75 m at 18 m/s, eased out in 0.12 s, band 0.14, alpha 0.55), and
8 bits of grit on along the throw falling to the floor. Sized by the throw speed: `speed / 18` clamped 0.7 to 1.5, on the dust,
the ring's radius and the grit's count and speed. At most 20 records a burst (`KICK_BURST_RECORDS`), 4 bursts a frame and 8
alive (`KICK_BURST_PER_FRAME`, `KICK_BURST_CAP`, a burst lives 0.8 s); past either it draws nothing. Nothing allocated per call.
Tests: `recipes/kickBurst.test.ts`.

## The flying-knee flight trail (2026-12-06)

`recipes/kneeTrail.ts`, `fx.kneeTrail(target)` / `fx.kneeTrailStop(target)` (plus `fx.kneeTrailStats?.()` for probes):
a supersonic body tracer following a trooper launched at **150 m/s** by a flying knee (lethal or non-lethal;
`enemies/damage.ts`, `enemies/kickKills.ts`, `weapons/melee/kickFlight.ts`). Reuses the long-barrel rifle round look from
`recipes/supersonic.ts` (`SUPERSONIC.scoutLong`: bright bolt + torn air wake + `ShimmerLayer.tube` air bending) scaled up
for a ~0.3–0.5 m human body at 150 m/s instead of a flat ribbon, with subtle shock rings and tiny grey smoke wisps.
Pooled at 8 simultaneous slots (`KNEE_TRAIL.slots`), zero per-frame allocations:

1. **Body-riding bolt + hot nose (`core.lines.bolt`, `SUPERSONIC.scoutLong.bolt` & `nose`):** drawn every frame directly ON
   his pelvis/torso, sampling backward along his recorded curved path (`192` points/slot ring buffer, curves included). Bolt
   half-width `0.16 m` (~`0.32 m` across, tapering down a speed-scaled tail up to `18 m`), hot nose half-width `0.23 m`
   (~`0.46 m` across, up to `2.8 m`), flickering frame to frame with a 1 ms hold epsilon (`BOLT_FRAME_EPS = 1e-3`, via
   optional `life` parameter on `LineLayer.bolt`) so it stays frozen on pause and never stacks across consecutive frames.
2. **Torn air wake (`core.vapor.add`, `VaporLayer` with `VAPOR_CAP = 256`):** chained curved chords flushed every `1.5 m`
   (`segmentStep`) or `0.05 s` (`segmentMaxDt`) and on impact/stop. Passes continuous arc length in `aH.w` (`sOffset = segS + 0.001`)
   so `VaporLayer` feathers only at the launch origin and uses broader spatial wave frequency (`0.42x`) on chained body wakes
   (unchained rifle wakes with `sOffset = 0` are bit-for-bit unchanged). Fresh half-width `0.18 m` (`~0.36 m` across)
   blooming ~3x into frayed cold grey-blue wisps over `vaporLinger = 0.72 s` (`vaporWander = 0.13`, `vaporAlpha = 0.50`,
   scaled warm chase `VAPOR_HEAT = hot(0xffe8c8, 0.55)`).
3. **Air-bending shimmer (`core.shimmer.tube`):** refracting wake sleeve along the same curved chords (`shimmerRadius = 0.24 m`,
   `shimmerLinger = 0.38 s`, `shimmerStrength = 0.20`, open flag `0` on chord 0 then `1`), scaled inversely with radius so
   displacement (`r * strength ≈ 0.048 m`) bends the scene like `scoutLong` without distorting the bolt into a sawtooth.
4. **Shock rings (`core.waves` + `core.shimmer.hoop`):** thin Gaussian translucent sonic pulses (`layers/rings.ts` soft-sonic
   mode via negative `aS.w`) perpendicular to flight while speed > 30 m/s (`ringMinSpeed`), spaced by
   `kneeRingSpacing(speed) = max(3.5, speed * 0.11)` (~16.5 m apart at 150 m/s so the max 5 rings spread across ~73 m / ~0.5 s).
   Expands from 0.4 m to 1.6 m diameter in 0.20 s with peak opacity 0.28 (`≤ 0.35`), cold `hot(0xc6dcf0, 0.50)`, paired with
   `shimmer.hoop`.
5. **Smoke trail (`core.smoke`, `Lit`):** tiny cold grey wisps (`hot(0x7c8b9c, 0.42)`, `0.11–0.15 m` → `0.19–0.25 m` across)
   shed every 0.34 m (~3/m, `smokeMaxPerFrame = 10` so density holds at 150 m/s), drifting and fading over `0.90–1.15 s` at
   peak opacity 0.22 (`≤ 0.25`).

**Rules & co-op:** waits while `ctx.time.scale <= 0.05` (the 1% slow-mo hold) so nothing emits before release; in co-op
(no hold) emission begins on contact. Tracks `char.pelvis` / `char.torso` on world time (`ctx.time.dt`) and switches to the
severed torso (`gore:limb` with chest mask) if waist-split mid-flight. Stops emitting when smoothed speed drops under 10 m/s
(`stopSpeed`), on first hard impact (`kneeTrailStop`), or after 1.5 s (`maxFlight`), whichever first; already-emitted torn
wake, shimmer, rings, and smoke fade naturally on the GPU. Co-op guests drive the same pool locally from existing `hit`/`kill`
(`source === 'flyingKnee'`) and `ksplat`/`wallSplat` events with no new network messages.

**First-decal black-frame fix (`src/render/Renderer.ts` `resize()`):** `decalTarget` aliases `sceneTarget.texture` and
`hdrColorOnly` aliases `hdrTarget.texture`. Pre-initializing both in `resize()` via `initRenderTarget(...)` prevents Three.js
r187 from lazily allocating `decalTarget` (`texImage2D(..., null)`) on the frame the first wall-splat decal appears, which
previously wiped the rendered world colour buffer to black for 1–2 frames right as the 1% slow-mo released (`wall.mp4`
global minimum `signalstats` YAVG improved from **32.44** pre-fix to **81.55** post-fix with zero black frames).

**Measured (1440×900 dpr 2, 60 fps clips at 150 m/s):** launch speed **151.7 m/s**, distance flown **323–385 m** on Proving
Ground runway; visible wake length **50.25 m** at 0.3 s after release (3 rings, 147 smoke wisps; peak **98.74 m** at 0.65 s,
60 bolts / 60 vapor chords / 60 shimmer tubes, all 5 rings, 429 wisps before ground impact at 1.0 s; **60.0 fps**,
`longestGapMs: 16.7 ms`, flight median **16.6 ms** vs pre-kick **16.6 ms**); 4 m wall scene stops cleanly at 0.02 s on wall
splat with zero tunnelling and zero black frames (59.8 fps).
Tests: `src/fx/recipes/kneeTrail.test.ts` and `src/weapons/melee/knee150.test.ts`.

## The Mattock slug's tracer (2026-12-04)

The Mattock slug uses the shared curved pellet trail with a thicker orange wake that fades over 0.52 s.
`mattockSlugTracer` in `fx/recipes/mattockSlug.ts` adds the following effects at the slug's 380 m/s.
- `head`: white-hot (0xfff4e2, gain 5.5), 0.075 m wide, 1.8 m long, core 14, at least 3 px: the nose you follow.
- `wake`: a 0.22 m tube of bent air (shimmer layer `tube`), uncovered by the round, each point hanging 0.52 s, strength 0.1 (subtle heat haze around the straight path, not a jagged zigzag).
- `hoops`: a 0.44 m hoop of bent air every 3 m as it passes (at most 8, none within 1 m of the end), 0.22 s each, strength 0.35.
- `smoke`: a cold-grey trail (0x8e98a3, alpha 0.22), a puff every 1.2 m or evenly spread over long shots from 1.2 m out (at most 18), born as the round passes, 0.14 to 0.6 m, gone in about 0.6 s, drifting down the shot.
- `rings`: up to three warm pressure rings (trail-ring layer, 0xffc07a, alpha 0.25, 0.8 m, 0.28 s) across the path at 3.5, 9 and 15 m.
Warm for what the player does, grey smoke for the world. Everything is written once into the fixed rings (lines, vapour, shimmer, smoke,
trail rings); nothing is allocated. Co-op: watchers re-run the shooter's ray, so the same tracer and `slugImpact` burst are drawn on
every screen (co-op matrix `mattock-slug` checks `mattockSlug` tracer, `slugImpact`, and `slugWaves`). Test: `weapons/mattock.test.ts` (tracers).

## The Mattock slug's world impact (2026-12-04)

The slug stopped by a wall, cover or the floor is its own small artillery-style burst (owner: "a micro artillery hit that kicks
up a lot of dirt"), not the bullet impact at a bigger scale: `fx/recipes/slugImpact.ts`, `slugImpact(core, point, normal,
surface, scale = 1)`, in game code `ctx.fx.slugImpact(point, normal, surface)`. Built from the 105's `fountain` brought down to
one round: a dense pop at the hole, a jet of 12 to 13 dust knots thrown 17 to 18 m/s straight out of the face (about 1 m each,
three tones, braked hard), a spray of 40 to 44 grit specks up and out, 10 to 12 real chunks on high arcs that land and bounce, a
faint ring of 16 dust puffs rolling out along the face, two haze veils left hanging, and a 0.34 m bullet hole (on concrete a
0.8 m `crack` round it; no crater, which is for blasts of 3 m and up). Per surface (`SLUG_LOOKS`): dirt throws brown earth that
falls back, concrete grey grit and a paler dust that hangs, metal, grate and armour a cold white spark spray and a thin soot
wisp, glass a frost of shards; flesh goes to the blood hit, energy and lava to the ordinary impact at 2.2. No fire, no warm
colour. Caps (`SLUG_CAPS`, tested): 34 smoke, 64 chips, 24 sparks, 2 decals for one hit; past 3 slug hits in one frame each
further one is the ordinary impact at 2.2, and a spot struck again within 1.2 m and 0.8 s drops its ring, haze and crack.
Everything goes into the fixed rings; nothing is allocated. Co-op: watchers re-run the shooter's ray (`mattockSlug` is a `round`
look in `weapons/watch.ts`), so a call made where that ray stops on the world is drawn on every screen with nothing sent. Gallery:
`/?sandbox=fx&effect=slug-concrete` (also `slugwall-*`, with `heavy-*`, `buck-*` and `grenade-floor` beside it to compare).
Test: `fx/recipes/slugImpact.test.ts`.

## The bullet camera's own set

`src/fx/film.ts` (`fx.film`, built the first time a round is followed through a wall) holds a second set of the chip, smoke, streak, flash and glass layers whose `uTime` is the replay's film time (`filmClock`: near full speed as a burst opens, then 0.3). Its core is the real `FxCore` with those layers, a birth time booked ahead, and a world that ignores marks, so the ordinary recipes (`impact`, `glassBreak`) draw into it unchanged. The bullet director adds its group to the scene only for the borrowed draw. `beginWallCapture`, `endWallCapture` and `dropWallCapture` tag and remove what the live shot threw off the wall. See `player.md`, "Bullet camera".
