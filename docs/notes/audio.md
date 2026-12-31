# Audio notes

Owned files: `src/audio/**`, `src/sandbox/audio.ts`, `public/audio/sfx/**`, `public/audio/ost/**`, `tools/music/**`, `docs/CREDITS.md`. The ids below are stable. `src/audio/audio.test.ts` fails if this list
falls behind the catalogue, or if any call site in `src/` uses an id that does not resolve.

## Surplus (Desert Raid)

`src/audio/desertAmbience.ts` does for the desert map what the Sump's does: the zone the listener stands in picks the reverb and two
loops, and a small sound happens somewhere near every 7 to 16 seconds. All synthesis, in `src/audio/synth/recipes/desertAir.ts`; other
maps skip these buffers. Speech lowers the loops to 65 % and holds the small sounds.

- Stereo air: `dune_open`, `dune_town`, `dune_hollow` (sewer, cave), `dune_hull` (inside the plane).
- The second layer: `dune_cloth`, `dune_windpump`, `dune_drain`.
- Small sounds, two renders each: `dune_gust`, `dune_tin`, `dune_creak`, `dune_chime`, `dune_sandfall`, `dune_drip`, `dune_hullgroan`.

## The Sump environment

On the four Sump maps, the listener's room sets the reverb and two independent loops replace the normal zone ambience.
A section supplies the room across gaps in the map. The sound lab renders all the recipes. Other maps skip these buffers.
All the environment sounds come from local Web Audio synthesis in `src/audio/synth/recipes/sumpAir.ts`.

- Stereo air uses `pit_wind`, `pit_works`, `pit_depth`, `pit_column` and `pit_carrier`.
- The second layer uses `pit_cable`, `pit_conveyor`, `pit_fluid`, `pit_draft`, `pit_furnace`, `pit_ballast` and `pit_pump`.
- Occasional sounds at fixed points in the room use `pit_knocks`, `pit_strain`, `pit_fall`, `pit_seep`, `pit_rail`, `pit_vent`, `pit_murmur` and `pit_buckle`. Each has two renders.

Dialogue lowers both loops and defers incidental sounds. The Tallow breakers slow the ballast. The last lamp cuts power,
then air returns under the dark rail. The Kettle loses its pump with the intakes, admits a draft through the open lid
and falls away during the visor override. Wind from the Rim returns for extraction.

## The Sump enemies

The Sump and Crucible share 66 positional cues in `public/audio/sfx/sump`. Each has three mono edits layered from a library of 29 ElevenLabs v2 recordings. The bank matches measured loudness and avoids immediate repeats. Calls and reactions share two slots. Attack warnings have six separate slots at priority 7. The Misprint has four slots for its moves. Its death briefly ducks the score so the split can be heard.

Each creature checks for a hunting or sight call every 7 to 14 seconds. The director spaces these calls at least 3.25 seconds apart across the group. Creatures stay quiet during windups, while pinned to a wall, during pain reactions and within five metres of a visible target. Attacks have their own timing. For example, the Butcher pulls the chain twice during the windup and releases it only if the attack completes. Shielding several allies gives one Howler pulse at the caster. A sustained shield makes no new pulse.

| Enemy | Calls, reactions and moves |
|---|---|
| Slag Hound | `sump_hound_hunt`, `sump_hound_sight`, `sump_hound_hurt`, `sump_hound_die`, `sump_hound_maul`, `sump_hound_leap`, `sump_hound_push`, `sump_hound_bite` |
| Bile Spitter | `sump_spitter_hunt`, `sump_spitter_sight`, `sump_spitter_hurt`, `sump_spitter_die`, `sump_spitter_swipe`, `sump_spitter_fill`, `sump_spitter_spit` |
| Hook Butcher | `sump_butcher_hunt`, `sump_butcher_sight`, `sump_butcher_hurt`, `sump_butcher_die`, `sump_butcher_cleave`, `sump_butcher_blade`, `sump_butcher_hook`, `sump_butcher_drag`, `sump_butcher_step` |
| Vat Bloater | `sump_bloater_hunt`, `sump_bloater_sight`, `sump_bloater_hurt`, `sump_bloater_die`, `sump_bloater_slam`, `sump_bloater_thump`, `sump_bloater_step` |
| Haywire Clone | `sump_clone_hunt`, `sump_clone_sight`, `sump_clone_hurt`, `sump_clone_die`, `sump_clone_dodge`, `sump_clone_lock` |
| Static Howler | `sump_howler_hunt`, `sump_howler_sight`, `sump_howler_hurt`, `sump_howler_die`, `sump_howler_claw`, `sump_howler_rake`, `sump_howler_ward` |
| Pipe Lurker | `sump_lurker_hunt`, `sump_lurker_sight`, `sump_lurker_hurt`, `sump_lurker_die`, `sump_lurker_slash`, `sump_lurker_rake`, `sump_lurker_cling`, `sump_lurker_leap`, `sump_lurker_drop` |
| The Misprint | `sump_misprint_wake`, `sump_misprint_sweep`, `sump_misprint_double`, `sump_misprint_grab`, `sump_misprint_sling`, `sump_misprint_fly`, `sump_misprint_flare`, `sump_misprint_feed`, `sump_misprint_repair`, `sump_misprint_hurt`, `sump_misprint_die`, `sump_misprint_split`, `sump_misprint_slam` |

## Bullet flight in slow motion

[BulletFlight](../../src/weapons/bulletAudio.ts) plays a descending `bullet_flyby` 45 ms behind a local bullet or pellet shot of at least 3 m below 75% world speed. A 140 ms gap on the real clock groups pellets and limits automatic fire. Incoming near misses keep the closest position and use a bounded pitch for `bullet_whizz`. At quarter speed the outgoing round plays at 0.615 pitch before jitter, the pellet volley at 0.715 and the near miss at 0.65. Hit-stop alone leaves normal sound intact. The solo replay uses separate cues for launch, the angle change and contact.

## How to call it

The Awl scout fires the owner's own recordings, `awl_shot` bare, `awl_suppressed_shot` with `awlCan`, and `awl50_suppressed_shot`
when `awl50` and `awlCan` are fitted together (see "The Awl's shots" below). Its bolt still borrows existing samples: `reload_bolt` at 0.082 and 0.575 s for lift/lock, `pump_rack_back` at
0.205 s for extraction/ejection, `pump_rack_forward` at 0.445 s for chambering (the 0.65 s bolt of 2026-11-16). These are stand-ins to replace with separate
bolt lift/pull/push/lock recordings. Magazine reload uses the existing `reload_mag_out`, `reload_mag_in`, `reload_bolt`; the
scope uses `autocannon_zoom`, the draw `weapon_draw`.

```ts
ctx.audio.play('smg_fire');                                      // 2D (the player's own sounds)
ctx.audio.play('impact_metal', { position: hitPoint });          // 3D, distance filter and reverb are automatic
ctx.audio.play('vox_pain', { position, pitch: 1.2, pitchJitter: 0.1, volume: 0.8 });
ctx.audio.playOneOf(['vox_grunt', 'vox_pain'], { position });
const h = ctx.audio.startLoop('minigun_fire_loop', { volume: 0.9 });  // h.setVolume / setPitch / setPosition / stop()
h.stop(0.15);                                                    // fade seconds; safe to call twice
ctx.audio.duck(0.7, 2);                                          // manual music duck, rarely needed
```

Rules that matter when choosing an id:

- Omit `position` only for sounds that belong to the player's own body or to the UI. Everything else is 3D.
- Unknown ids log once and do nothing. They never throw. Every call is safe before unlock and before anything has loaded.
- The same id twice on one frame collapses to one voice (pellet impacts allow a few). Call freely; do not throttle.
- Ids with variants (see "x4") pick a variant themselves, avoiding the last one used. Do not number them.
- Volume is already balanced per id. Pass `volume` only to scale for gameplay reasons. 1 is the catalogue level.
- `impact_${surface}` exists for every `SurfaceKind`, `pickup_${kind}` for every `PickupKind`, `powerup_${id}` for
  every `PowerupId`, `perk_${id}` for every `PerkId`, so these can be built from strings.

## Handled automatically (do not play these yourself)

Audio reads `ctx.player`, `ctx.time`, `ctx.world` and listens to events, so nobody else has to:

- Music: `run:start` to easy, `wave:start` with wave >= 10 to hard, `game:state` menu and gameover to menu, pause to pause. Which
  track plays, and where the tracks come from, is under "Music". How the game's own tracks are made is under "Original soundtrack".
- Zone reverb and ambience beds, slow-mo pitch and filter (follows `ctx.time.slowmo`), low-health filter and heartbeat.
- Speed wind, slide loop, wall-run scrape, slam fall whistle: these follow the player's state each frame.
- The slide's `slide_ground` one-shot (`player/feedback.ts`) is tracked: it fades over 0.07 s once the feet have been off the floor for 0.07 s (a jump, dash or edge; bumps and stairs are tolerated), comes back if the same slide lands again, and stops when the slide ends and on death, reset and menu. The skid `slide_stop` and the `hand_plant` at 0.1 s sound only with the feet down. Test: `player/slideSound.test.ts`.
- Ducking: big ids carry their own duck. Calling `duck()` is only for moments with no big sound.
- When a run ends, every loop in the world fades out, whoever started it. The owner's handle goes dead, which is safe.
- `src/audio/reactions.ts` plays what follows from an event and has no other owner:

| Event | Sound |
|---|---|
| `fx:casing` | `casing_drop_pistol`, `casing_drop_rifle`, `casing_drop_shotgun`, `casing_drop_cannon`. Four ElevenLabs takes each in `sfx/casings`, one contact per bounce. Volume follows strength. Quiet bounces thin out under 50 ms apart |
| `enemy:hit` from the player | `hit_marker`, `hit_marker_head`, or by the hit's armour outcome `armour_stopped`, `armour_through`, or a piece broken off: `armour_broken` for a helmet (a broken piece on a `head` hit, since only helmets cover the head), `plate_destroyed` for any other plate (all 2D). A broken piece is heard even on a kill and inside the marker gap. Skips fire ticks. `hit_marker_armor` is kept but no longer played |
| `enemy:hit` from a round of the player's own guns (`bullet`, `pellet`) on a body | `hit_punch` at the hit and `hit_confirm` in 2D, weighted by the round and played at the end of the frame. A machine gets a quieter, lower `hit_punch` and no confirm, and a kill has `hit_marker_kill` in place of the confirm. See "Body hits" |
| `enemy:wounded` from the player | The worst zone named on the frame, 2D, in place of that hit's `hit_confirm`: `wound_minor` (thigh, hand, arm, shoulder) or `wound_crippling` (femoral, gut, lung, spine, pelvis, carotid). Nothing if he died of it, since the kill is the sound. Femoral and carotid also spray (`blood_spray` at the wound) |
| `enemy:pained` (the damage model's `react`, every screen) for a living human soldier a hit hurt (a round, pellet, blade, blow or blast that got through his plate) | One pain grunt in his own chatter voice from his body at the end of the frame (`pain_<kind>_<voice>`: grunt, oof, yelp, or cut if the hit cut his line), once per man per 0.55 s, the nearest 3 at a time, level with the player's own SMG to 15 m; see "Soldier pain grunts". Replaces the owner's `vox_hit_human` takes and, before them, the synth `vox_pain` bark |
| `enemy:condition` to mortal or downed | `vox_dying_human` from the body at the end of the frame, once per man, and never for one hit in the lung or the throat (no voice left). The comms `dying` line is text only, so the two do not double |
| `enemy:killed` from the player | `hit_marker_kill`, and `kill_body` (2D) when a round from the player's gun killed and it was neither a headshot nor a gib |
| `enemy:severed` on flesh | `limb_rip` at the cut over the synth `limb_sever` whoever cut it plays, then the stump's `blood_spray`. `bone_snap`, `flesh_tear` and `blood_spill` were layered here before and made mud; `flesh_tear` is kept in the catalogue but no longer played |
| `enemy:killed` | `blood_splatter` and `gib_rain` (the pieces coming down, 0.15 s later) on a gib, `head_pop` and `vox_gurgle` on a head kill |
| `gore:impact` | See "Landings" below |
| Burning men: on fire, or burnt and out of the fight | Screams and sobs, nearest 3 (`burn_scream`, `burn_moan`, `burn_death`, `burn_sob`); see "Burning". With `?burnaudio=0` (or `?fire=0`), `flame_burn_loop` on the nearest 4 burning enemies in 50 m, following the body, as before |
| `combo:changed` to 0 from 3 or more | `combo_break` |
| `player:damaged` | `armor_hit`, `armor_break` when it runs out |
| `player:healed`, small steps | `heal_tick` |
| `game:state` | `ui_open` and `ui_close` around pause, `game_over` |
| Every 14 to 32 s, 22 to 45 m away | `metal_groan` in the Core, Foundry and Transit, `steam_burst`, `fire_douse` x3, `water_burst` x3 in the Refinery |

## The katana

The katana's own sounds (2026-12-05, Pass 1 + Pass 2 swings + Pass 3 moments), generated via ElevenLabs Sound Generation
(`docs/proposals/katana-sound.md`): `public/audio/sfx/katana/<id>_<n>.mp3`, mono 44.1 kHz 160 kbit/s, nothing cut from the start.
Pass 2's weighty swings (`katana_swing_light`, `katana_swing_heavy`, `katana_stab`, `katana_cleave`, `katana_tornado`,
`katana_wave`, `katana_dash`, `katana_energy_swing`, `katana_energy_hum`) and low air-displacement layer (`katana_whoosh_low`)
are kept untouched. Pass 3 replaced every katana moment (hits, kills, slice-in-two, severs, beheads, deflects, parries,
armor/machine/wall/cleave impacts, draw, guard raise, stab pull-out `katana_stab_rip`, energy sear/ignite, combo shing, and
execution cues) with self-contained layered mixes carrying their own chest thump, concrete/steel weight, and wet tails,
dropping the Pass-2 `katana_body_thump` and `katana_steel_mass` stacks so low-end weight is never doubled. The beheading is the
owner's own sound since 2026-12-06 ("none of the beheadings feel like a beheading"): `katana_behead_owner_2.mp3` (`beheadKatana.mp3`, their second pick the same day), one take. The stab is the owner's own three takes since 2026-12-06 (`katana_stab_owner_1..3.mp3`), played alone. Every underlying pack
is matched by the bank at load, so its `level` is how loud it lands on the game's meter (`mixLoud` in the audio report,
`analyze.ts` `loudness`); `katana_whoosh_low` keeps its explicit `volumeOverride` so `loudness()`'s 90 Hz high-pass does not
over-boost it into the limiter. Kills (`0.28`) and slice-in-two (`0.31`) sit above plain flesh hits (`0.23`), and parries
(`0.27`) sit above quick guard blocks (`0.20`). A pack of one or two takes repeats them to three. The Shiv, Prybar, Spade and
Cosh keep the `sword_*` sounds they borrow; `blade_dash` stays the Furrow bayonet's.

How a blow is layered: the swing's whoosh in the swinger's head (primary air cut + `katana_whoosh_low` air displacement), started
early enough that its loudest moment (`SOUND_PEAK` in `Melee.ts`, measured from the takes) falls on the frame the blow lands (the
row's `impact`); then, at the body, one self-contained contact sound: `katana_flesh_hit` on a non-fatal hit, `katana_slice_kill`
on a plain kill, `katana_slice_half` when a body is cut in two (`gore/index.ts`), `katana_stab_in_out` on a stab (the stab and
the flurry's last: the owner's chop `katana_stab_hit`, then the pull-out `katana_stab_rip` 0.18 s after it starts),
`katana_flurry_hit` (`_kill`) on each of the flurry's stabs 1 to 5 (the chop alone, cut 0.11 s in),
`katana_stab_in_out_kill` on a stab kill, `katana_stab_out` (the rip alone) after a stab that beheads, or `katana_energy_sear`
for the energy blade; a limb or a head the edge takes plays
`katana_sever` or `katana_behead` in place of `limb_rip` (`audio/reactions.ts`); a slicing kill whose cut goes across the neck
plays `katana_behead` in place of `katana_slice_half` (`gore/index.ts` `cutsHeadOff`). The katana never strikes the head region
(`heads: false`), so its beheadings are always that kind of cut: in practice the flat third swing aimed at the neck; swings 1
and 2 cut on a steep plane and split a body lengthwise. The fizzy `flesh_slice` and swing 3's clank on a
miss (`SWORD.chain[2].extra`, no longer played) are gone.

| Id | Kind / Takes | Level | When |
|---|---|---|---|
| `katana_whoosh_low` | 3 takes (Pass 2) | 0.075 (vol 0.25) | Low-end air-displacement whoomp layer stacked under katana swings, stab, dash, and combo moves |
| `katana_swing_light` | stack (`katana_swing_light_air` 4 takes + `katana_whoosh_low` 0.65 @ 1.08) | 0.092 | Swings 1 (pitch 1.02) and 2 (0.97) |
| `katana_swing_heavy` | stack (`katana_swing_heavy_air` 3 takes + `katana_whoosh_low` 1.15 @ 0.86) | 0.125 | Swing 3, the heaviest flat cut |
| `katana_stab` | stack of `katana_stab_air` alone: the owner's 3 takes (`katana_stab_owner_1..3.mp3`, 2026-12-06, 0.24 to 0.39 s, nothing trimmed); no `katana_whoosh_low` under it since then, so the owner's take is what is heard | 0.115 | The stab; each of the flurry's six, pitched 1.00 to 1.30. 0.115, not the old 0.08: without the whoosh the owner's takes measured 2.3 dB under the old stab at 0.08. At 0.115 they measure -24.1 to -26.2 LUFS (max momentary, one stab, solo, no room bed) against the old stab's -23.6 and a light swing's -22.0; the shortest take (0.24 s) reads lowest on a 400 ms meter. Peaks -6 to -7.5 dBFS against the old stab's -12.1: the owner's takes are sharper |
| `katana_cleave` | stack (`katana_cleave_air` 1 take `katana_cleave_swing_1` + `katana_whoosh_low` 1.20 @ 0.80) | 0.115 | The cleave's overhead swing |
| `katana_cleave_land` | 2 takes (Pass 3) | 0.29 | The cleave splitting the concrete floor, in 3D |
| `katana_tornado` | stack (`katana_tornado_air` 1 take + `katana_whoosh_low` 1.05 @ 0.88) | 0.125 | The tornado's turn |
| `katana_wave` | stack (`katana_wave_air` 1 take + `katana_whoosh_low` 1.05 @ 0.90) | 0.115 | The flying slash leaving the blade |
| `katana_shing` | 1 take (Pass 3) | 0.09 | The ringing steel accent under a combo move's name, under the move's own swing |
| `katana_dash` | stack (`katana_dash_air` 1 take + `katana_whoosh_low` 1.00 @ 0.92) | 0.095 | The dash out of a run, Instinct homing lunge, and a chained stab's lock |
| `katana_dash_slash` | 1 take, the owner's own (`katana_dash_slash_1.mp3`, `ninja_dash_raw.mp3`, 2026-12-07, 1.05 s, mono 44.1 kHz 160 kbit/s, +4.5 dB to peak 0.754 / meter loudness 0.2089, `trimFor` 1.436, start untouched, `keepStart: true`), pitch jitter 0.04 | 0.19 | Triggering the sheathed katana Dash Slash (replaces `katana_dash` for Dash Slash only; routed in co-op via `melee:fx` `sound`) |
| `katana_boost_slash` | 1 take, the owner's own (`katana_boost_slash_1.mp3`, `supersonic_speed_blast__3_.mp3`, 2026-12-10, 2.53 s, mono 44.1 kHz 160 kbit/s, 95 ms leading dead silence trimmed, trailing silence faded at 2.50 s, peak -2.9 dBFS, mean -18.8 dB, `keepStart: true`), pitch jitter 0.03 | 0.36 | Triggering the Jump-Jet Boost Slash from the sheath (replaces `katana_dash_slash` when Jump Jet is equipped; routed in co-op via `melee:fx` `sound`) |
| `katana_heavy_charge` | 3 takes | 0.13 | Gloves gripping/tightening on the katana hilt upon entering directional Heavy Load Stance (`Melee.startLoad`) |
| `katana_heavy_ready` | 3 takes | 0.16 | Crisp steel-glint indicator fired once when directional Heavy Load reaches 100% charge (`loadCharge >= 1`) |
| `katana_heavy_release_charged` | 3 takes | 0.16 | Explosive razor air-whip layered ON TOP of the existing swing sound (`katana_swing_heavy` / `katana_stab`) when releasing a fully charged heavy (`charge >= 0.85`) |
| `katana_flesh_hit` | 4 takes (Pass 3) | 0.23 | The blade biting a body that lives (~0.60 s) |
| `katana_slice_kill` | 3 takes (Pass 3) | 0.28 | A plain katana kill (stab, flurry, non-slicing kill) |
| `katana_slice_half` | 3 takes (Pass 3) | 0.31 | A katana cutting a body in two (`gore/index.ts`, with sub-boom; a katana execution plays its own from its scene, and gore then adds no blade sound) |
| `katana_slash_light_hit` | 4 takes | 0.18 | Layered landed-slash texture accent played ON TOP of existing flesh/kill/slice sounds on light slashes (never replaces them; skipped on stabs and energy-blade vaporize) |
| `katana_slash_heavy_hit` | 4 takes | 0.26 | Layered landed-slash texture accent played ON TOP of existing flesh/kill/slice sounds on uncharged heavy slashes, draw slashes, tornado, and flying slash waves (never replaces them) |
| `katana_slash_charged_hit` | 4 takes | 0.30 | Layered landed-slash texture accent played ON TOP of existing flesh/kill/slice sounds on charged heavy slashes (`charge >= 0.65`), cleave, and Dash Slash (never replaces them) |
| `katana_slice_spray` | 1 take, the owner's own (`katana_slice_spray_1.mp3`, 2026-12-06, 2.01 s, mono 44.1 kHz 96 kbit/s, dead silence trimmed), pitch jitter 0.07 | 0.30 | Pressurized arterial blood spray hiss fired once per held sliced body right before the pieces slide apart (`gore/sliced.ts` Beat 2); skipped on machines, energy-blade vaporize, and sooted corpses |
| `katana_sever` | 3 takes (Pass 3) | 0.27 | A limb taken by the katana's edge |
| `katana_behead` | 1 take, the owner's own (`katana_behead_owner_2.mp3`, `beheadKatana.mp3`, 2026-12-06, 2.06 s with about 0.12 s before it starts, nothing trimmed), pitch jitter 0.04 | 0.41 | A head taken by the katana's edge: a slicing kill whose cut goes across the neck (`gore/index.ts` `cutsHeadOff`: head on one side, base of the neck and hips on the other, the cut within 60 degrees of square to the neck), heard in place of `katana_slice_half`; also a head severed outright (`severSound.ts`). Levelled to where the owner's first pick sat (that file at 0.45: -12.1 LUFS in game beside a kill's -12.0): at 0.41 this one measures -12.1 to -12.3 LUFS (max momentary, solo, no room bed), 2.5 LU over `katana_slice_half` (-14.6) |
| `katana_stab_rip` | 2 takes (Pass 3) | 0.36 | The blade pulled back out of a body, heard right after the stab's chop (the stacks below), at 0.55 on a hit and 0.75 on a kill. Until 2026-12-06 it played at the pull-out (`melee/stabSink.ts`, 0.33 s into the stab); it no longer does |
| `katana_stab_hit` | 5 takes, the owner's own (`katana_stab_hit_owner_1..5.mp3`: `heavy_beefy_chop_through_flesh` 1 to 4 and `chop_flesh` 1, 2026-12-06; 0.27, 0.30, 0.44, 0.62 and 0.51 s; main hit peaks at 70, 100, 125, 185 and 110 ms and falls under a quarter of its peak by 180, 165, 215, 230 and 175 ms; nothing trimmed), no-repeat pick | 0.23 | A katana stab landing in a body, `katana_flesh_hit`'s level: the bank matches each pack to its level on the game's meter, so the chop lands where a slash's bite does |
| `katana_stab_in_out` | stack (`katana_stab_hit` 1.0, then `katana_stab_rip` 0.55 delayed `STAB_RIP_GAP` = 0.18 s) | - | A katana stab on a body that lives (the stab, and since 2026-12-06 the flurry's last only: stabs 1 to 5 are `katana_flurry_hit`; owner, 2026-12-06: "we don't stick them anymore, but we want to represent that feeling with the retraction of the blade"). 0.18 s: past the main hit of four of the five takes, inside the owner's "immediately afterwards". One id, so teammates hear the same pair (`melee:fx` `sound`, each flurry stab's first contact). Measured in the game (Test Range, `KAT=stabhit tools/scripts/katana-clip.mjs`, max momentary with the room bed): a stab -10.8 and -11.5 LUFS against a slash's swing and bite -10.7, a stab kill -9.8, the flurry's six -9.5. The audio report puts `katana_stab_hit` at 0.23, `katana_flesh_hit`'s, and the rip as played (0.36 x 0.55) 1.3 dB under the chop. In the flurry (six pairs in 0.62 s) the 4th to 6th rips stole the oldest rip voices (`maxVoices` 4), until the flurry got its own chops (`katana_flurry_hit`) |
| `katana_stab_in_out_kill` | stack (`katana_stab_hit` 1.2, then `katana_stab_rip` 0.75 delayed 0.18 s) | - | A stab that kills: the chop 1.2 louder (a kill's 0.28 over a hit's 0.23), the rip as loud as the kill's pull-out was |
| `katana_stab_out` | stack (`katana_stab_rip` 0.75 delayed 0.18 s) | - | A stab that beheads (a stab to the head: gore plays `katana_behead` as it parts), the pull-out after it; and the flurry's one pull-out when its last stab meets nothing but the blade was in him |
| `katana_flurry_hit` | stack (`katana_stab_hit` 1.0, cut at `FLURRY_CHOP` = 0.11 s with the engine's 20 ms fade) | - | Each of the flurry's stabs 1 to 5 (owner, 2026-12-06): the owner's chop alone, no pull-out; the last stab is `katana_stab_in_out`, whole, so the flurry is six chops and one pull-out. Before, six chop-and-rip pairs 0.12 s apart measured as one flat 0.9 s smear. The cut: the five takes ring 0.27 to 0.62 s and peak 50 to 180 ms in, and whole each chop after the first rose only 3 to 10 dB over the one before (three runs); the next stab lands 0.115 to 0.135 s later in the game (the hit-stop between), so cut at 0.11 each starts from near silence. The start is untouched. Measured (Test Range, a trooper 1.6 m off, `KAT_NOBED=1`, the flurry's contact sounds alone, 5 ms slices, three runs): each chop after the first rises 16 to 46 dB over the 20 ms around its start; in the full mix (the per-stab `katana_stab` whoosh too) 7.7 to 27 dB. All six chops and the rip start (no voice stolen) |
| `katana_flurry_hit_kill` | stack (`katana_stab_hit` 1.2, cut at 0.11 s) | - | The flurry's stab that kills, and each stab into the body held on the blade after it (1.2 as `katana_stab_in_out_kill`'s chop) |
| `katana_energy_sear` | 2 takes (Pass 3) | 0.25 | The energy blade on a body, hit or kill (sci-fi sear with chest thump) |
| `katana_hit_armor` | 3 takes (Pass 3) | 0.24 | The blade on an armour plate (hard impact + ring + mass) |
| `katana_hit_machine` | 3 takes (Pass 3) | 0.21 | The blade on a drone's or a skitter's heavy metal hull |
| `katana_hit_wall` | 3 takes (Pass 3) | 0.28 | The blade into concrete/stone within reach, played at 1 (was 0.16 at 0.7, measured 2.6 LU under its own swing; now about 5 LU over it). The other blades' wall sounds keep 0.7 |
| `katana_guard_raise` | 2 takes (Pass 3) | 0.08 | The guard coming up (leather grip + faint steel ring; teammates hear it from the guard flag) |
| `katana_deflect_block` | 4 takes (Pass 3) | 0.20 | A shot cut by the guard (tight ping + short ring, ≤ 0.55 s) |
| `katana_deflect_parry` | 2 takes (Pass 3) | 0.27 | A shot parried (bigger resonant ping + longer ring, stays underneath `katana_perfect_parry`) |
| `katana_perfect_parry` | 1 take, the owner's own (`katana_perfect_parry.mp3`, `perfectParry.wav`, 2026-12-06, 3.26 s, mono 44.1 kHz 160 kbit/s, +5.0 dB to peak 0.853 / meter loudness 0.268, `trimFor` 1.12, nothing trimmed, `keepStart: true`) | 0.34 | Played once per successful katana parry click (not per bullet, not on a whiff) with wide random pitch 0.6 to 1.6 (`KATANA_PARRY.pitchMin..pitchMax`), +2.0 dB over `katana_deflect_parry` (0.27) on the game's meter |
| `katana_draw` | 2 takes (Pass 3) | 0.14 | The katana drawn (`WEAPONS.sword.drawSound`) |
| `katana_energy_ignite` | 1 take (Pass 3) | 0.16 | The energy blade drawn (the `swordEnergy` mod's `drawSound`) |
| `katana_energy_swing` | 2 takes (Pass 1) | 0.09 | Each swing of the energy blade, the steel's whoosh at 0.3 volume and pitch 0.85 under it |
| `katana_energy_hum` | loop (Pass 1) | 0.15 | The energy blade's hum while it is out (`ENERGY.hum`, played at 0.1, pitch 1, 1.12 in a swing): the take's last 150 ms crossfaded into its head, 1.75 s, loudness 0.137 |
| `katana_exec_draw_quiet` | 2 takes (Pass 3) | 0.12 | Not played yet: for the katana executions, a slow quiet draw |
| `katana_exec_stab_twist` | 2 takes (Pass 3) | 0.24 | The twist in a body: the katana scenes' stab-and-twist (`katanaStab`) and gut-and-rip (`katanaSkewer`) |
| `katana_exec_blood_shake` | 2 takes (Pass 3) | 0.14 | The blood flicked off the blade: every katana scene's blood shake (`katanaShake.ts`, `katanaStab`) |
| `katana_sheath` | 2 takes (Pass 3) | 0.13 | Not played yet: the blade sheathed (an execution's end, or a holster) |

Measured in the game (2026-12-05, `tools/scripts/katana-clip.mjs` through `tools/clip.mjs`, each layer alone with `KAT_SOLO`, the
reactor bed off with `KAT_NOBED`; loudest 50 ms, full band): a hit lands 6 to 13 dB over its own swing (flesh hit +8, cut in two
+12 to +13, stab kill and pull-out +17, sever with flesh hits +6, armour +5 to +7, machine +7, wall +5 since its raise), and 13 to
30 dB over it between 1 and 4 kHz, where the cut's bite is. The swing's weight sits in 80 to 1000 Hz (`katana_whoosh_low`). A
12-trooper crowd (the mix at 29 of 40 voices) thinned no katana hit; three bodies cut on one frame play two `katana_slice_half`
(`perFrame` 2) by design. Clips made right after the range opens, or with `tools/clip.mjs`'s own click (a swing, when the katana
is out), are not the game: wait for `bank.stats.loadMs` and pass `--no-click`, as `katana-clip.mjs` does.

Other players hear a teammate's katana: the swing's sound from them (`FireNote.swing`), the first contact of each swing from
them (`melee:fx` `sound`; each of the flurry's stabs is its own first contact, so its five `katana_flurry_hit` chops and the last
stab's `katana_stab_in_out` pair are heard there too), the stab pull-out's blood (`melee:fx` `pull`, silent since 2026-12-06: its tear came with the chop), a deflect's sound at the cut point with its
sparks and halves (`melee:fx` `deflect`), the guard's raise when their guard flag comes up (`DOING.guard`), and the energy
blade's swing and hum (`weapons/watch.ts`).

## Claymore greatsword sounds (`public/audio/sfx/claymore/`)

The twelve mono 44.1 kHz MP3 cues include nine generated with ElevenLabs Sound Generation v2, two owner-supplied replacements (`claymore_flesh_hit`, `claymore_chop_bisect`) and a wet slide mixed from existing recordings. They are levelled by each file's measured loudness (`analyze.ts` `loudness`) so swings carry heavier low-end air displacement than the katana and instant chop-apart bisections (`claymore_chop_bisect`) land right beside `katana_behead`.

| Id | File (measured loudness / dur) | Level | Role |
|---|---|---|---|
| `claymore_draw` | `claymore/claymore_draw.mp3` (0.2038 / 0.371 s) | 0.17 | Heavy steel draw (`WEAPONS.greatsword.drawSound`) |
| `claymore_swing_light` | `claymore/claymore_swing_light.mp3` (0.4650 / 0.500 s) | 0.16 | Light wide two-handed chop air whoosh |
| `claymore_blood_slide` | `claymore/claymore_blood_slide.mp3` (0.3125 / 0.325 s) | 0.17 | The R twirl sheds blood at 190 ms. A rising wet sweep made from `blood_squish_short`, `blood_spill_2`, `blood_splatter_1` and `blood_spill_1` trails off in droplets. Volume follows the amount on the blade. A clean blade plays only the quiet swish. |
| `claymore_swing_heavy` | `claymore/claymore_swing_heavy.mp3` (0.2906 / 0.640 s) | 0.22 | Charged directional heavy chop, cleave, whirlwind, and uppercut sweep |
| `claymore_thrust` | `claymore/claymore_thrust.mp3` (0.4246 / 0.328 s) | 0.17 | Heavy two-handed thrust and flurry lunge |
| `claymore_flesh_hit` | `claymore/claymore_flesh_hit.mp3` (0.3682 / 0.938 s) | 0.30 | Owner-supplied heavy chop impact on flesh (`heavy_sword_chop_impact_on_flesh__3_`, swoosh trimmed off attack) for non-bisecting hits and thrusts |
| `claymore_chop_bisect` | `claymore/claymore_chop_bisect.mp3` (0.2696 / 1.808 s) | 0.40 | Owner-supplied heavy chop through flesh (`heavy_sword_chop_through_flesh__4_`, swoosh trimmed off attack) for instant chop-apart bisection / decapitation / amputation |
| `claymore_cleave_land` | `claymore/claymore_cleave_land.mp3` (0.3669 / 0.462 s) | 0.34 | Overhead cleave slamming iron into concrete |
| `claymore_hit_armor` | `claymore/claymore_hit_armor.mp3` (0.3577 / 0.550 s) | 0.30 | Heavy iron bash on armor plate or machine hull |
| `claymore_hit_wall` | `claymore/claymore_hit_wall.mp3` (0.2167 / 0.325 s) | 0.31 | Broad iron blade gouging stone or concrete |
| `claymore_guard_raise` | `claymore/claymore_guard_raise.mp3` (0.2407 / 0.326 s) | 0.12 | Two-handed broadside guard hoist |
| `claymore_parry` | `claymore/claymore_parry.mp3` (0.1577 / 0.481 s) | 0.30 | Heavy authoritative steel deflect and parry clang |

## Layered ids

One call, all layers start on the same audio frame.

| Id | Layers |
|---|---|
| `headshot` | `enemy_headshot` + `enemy_headshot2` + `enemy_headshot3`, at the original 0.75 / 0.5625 / 0.75 ratio. See "Headshot" below |
| `autocannon_shot` | `autocannon_fire` cut at 500 ms + `autocannon_fire2` in full, as in the first game. `autocannon_fire.mp3` was trimmed on 2026-12-25 from 3.624 s to 0.815 s (faded from 0.635 s): the first game's recording held a second shot at 0.82 s, heard wherever the whole file played (the Frame's 40 mm most of all) |
| `hellfire_rocket_blast` | `rocket_explosion` + `hellfirerocket_explode` |
| `sword_contact` | `sword_flesh`. The katana's flesh hit until 2026-12-05 (now `katana_flesh_hit`); kept for anything still naming it |
| `machine_hit` | `machine_clang` cut at 220 ms, before its ring. A living drone or skitter struck |
| `perk_berserk` | `perk_berserk1` + `perk_berserk2` + `perk_berserk3` all at once, 0.4 / 0.6 / 0.4 as in the first game |
| `thresher_fire` | `shotgun_fire` at pitch 0.86, cut at 420 ms, volume 0.9 + `thresher_punch`. The drum shotgun: the pump's voice, lower and short enough for five a second |
| `quiver_fire` | `rocket_fire` at pitch 1.3, cut at 450 ms, volume 0.7 + `quiver_tube`. Shared missile effect for vehicles, frames and secondary bursts |
| `blade_dash` | `sword_sweep` at pitch 1.35, cut at 300 ms. The Furrow's bayonet charge (the katana's dash was this until 2026-12-05; it has `katana_dash` now) |
| `knife_swing` | `sword_swing` at pitch 1.5, cut at 160 ms, volume 0.55. The Shiv's cut and thrust, played lower for the thrust |
| `club_swing` | `sword_swing` at pitch 0.7, cut at 300 ms. The Prybar and the Cosh, the Cosh played at 1.1 to 1.3 |
| `spade_swing` | `sword_sweep` at pitch 0.62, cut at 500 ms. The Spade, face and edge |
| `knife_flesh` | `sword_flesh` at pitch 1.4, cut at 280 ms + `hit_punch` at 1.3, half volume |
| `fist_swing` | Four short synthesized sleeve rushes. Plays at release, higher and faster on taps. A miss ends here. |
| `fist_crack` | Five synthesized variations combine a dry snap, slap and low thump. Critical priority 8, outside the gore and bullet impact limits. Guard uses it alone, pitched up for a parry. |
| `fist_hit` | Quick punches combine `fist_crack` with 160 ms of the rotating `hit_punch` recordings. |
| `fist_heavy` | Power punches combine a lower `fist_crack` with 270 ms of `kick_impact`. |
| `fist_plate` | Armour and machines add a short, low `impact_armor` clang to the crack. |
| `fist_wall` | Hard scenery adds `impact_concrete` under the crack. The striker hears the stacks centred and teammates hear them at the contact point. |
| `club_hit` | `hit_punch` at 0.82 + `impact_metal` at 0.62, cut at 180 ms, a third volume. The bar on a body |
| `club_plate` | `metal_clang` at 0.9, cut at 300 ms + `hit_punch` at 0.7. The bar on armour |
| `spade_flat` | `hit_punch` at 0.66 + `metal_clang` at 0.72, cut at 420 ms. The face of the spade on anything |
| `spade_wall` | `metal_clang` at 0.8, cut at 500 ms + `impact_concrete` at 0.8 |
| `baton_hit` | `hit_punch` at 1.12 + `wet_slap` at 0.85, a third volume |
| `kick_hit` | Owner sample `kick_impact.mp3` (`kick_to_the_chest_impact_punch__2_.mp3`, loudness 0.3061, level 0.52). Sparta kick chest impact |
| `knee_first_hit` | Owner sample `knee_first_hit.mp3` (`firstHit.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 3.637 s, peak -1.69 dBFS, loudness 0.4622, level 0.90 on `reward`, `exempt: true`, `keepStart: true`). Played 2D on flying-knee contact as world + player time snap to 0.01x (also aliased as `knee_land` for positional co-op playback via `kickBurst` `y=1`). See "Flying knee beat" |
| `knee_slowmo_undo` | Owner sample `knee_slowmo_undo.mp3` (`slowmoUndo.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 4.421 s, peak -1.64 dBFS, loudness 0.3093, level 0.90 on `reward`, `exempt: true`, `keepStart: true`). Sweep-in starts at `1.5 - UNDO_TRANSIENT_S` (~1.149 s); hard attack onset measured at sample 15483 (`UNDO_TRANSIENT_S = 15483 / 44100 = 0.351088 s`), where slow-mo snaps back to 1.0x. See "Flying knee beat" |
| `ninja_teleport` | Owner sample `ninja_teleport.mp3` (2026-12-07; trimmed 0.66 s from the original with a 5 ms fade-in, mono 44.1 kHz 160 kbit/s, 2.38 s, peak -12.3 dBFS, hit at 0.10 s, loudness 0.0877, level 0.85 on `reward`, `exempt: true`, `keepStart: true`). Played 2D on the Katana Knee Flurry blink (F press), levelled right beside `knee_first_hit` (0.90) without exceeding the hits. See "Flying knee beat" |
| `stomp_hit` | Stack anchored by rotating 4-take group `stomp_impact` (`stomp_impact_1`, `stomp_impact_2`, `stomp_impact_3`, `stomp_impact_4`: owner recordings 2026-12-10, 44.1 kHz stereo 192 kbit/s MP3, loudnesses 0.4921 / 0.4296 / 0.4173 / 0.4732, level 0.56, vol 1.0) + `stomp_sub` (vol 1.0, 0 ms) + `stomp_crunch` (vol 0.76, +10 ms) + `stomp_splat` (vol 0.75, +20 ms). Head stomp execution on a grounded opponent |
| `stomp_crunch` | 2-take pack `exec/stomp_crunch_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.540/0.580 s, loud48 0.2340/0.2127, RMS 0.1086/0.0673, level 0.42, fallback `bone_crack`). Hollow skull & polycarbonate helmet shatter on concrete |
| `stomp_sub` | 2-take pack `exec/stomp_sub_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.420/0.530 s, 97–99% energy < 120 Hz, loud48 0.0952/0.0954, RMS 0.1341/0.2017, vol 0.52 -> net 1.30, fallback `body_thud`). Heavy combat boot heel sub-bass slam on concrete |
| `stomp_splat` | 2-take pack `exec/stomp_splat_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.460/0.470 s, loud48 0.2370/0.3068, RMS 0.0846/0.1400, level 0.40, fallback `head_pop`). Pressurized wet gore burst on concrete |
| `stomp_snap` | 2-take pack `exec/stomp_snap_1..2.mp3` (the pass-1 `exec_neck_snap` takes, ElevenLabs v2, 2026-12-05; 0.392/0.470 s, centroid 2497/4656 Hz, loud48 0.1106/0.2579, RMS 0.0448/0.0928, level 0.16, fallback `bone_crack`). Bright cervical double snap layered on the head stomp's impact by `stomp.ts` (not in `stomp_hit`, so the Sparta kick stays as it was), under the crunch |
| `exec_knife_stab` | 2-take pack `exec/exec_knife_stab_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.490/0.560 s, loud48 0.3167/0.3444, RMS 0.1504/0.1877, level 0.48, fallback `limb_sever`). Close-up execution knife plunge through flesh, cartilage, and bone (`knife.ts`, `floorKnife.ts`) |
| `exec_knife_twist` | 2-take pack `exec/exec_knife_twist_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.414/0.378 s, loud48 0.3393/0.3367, RMS 0.1210/0.1344, level 0.34, fallback `gib_squelch`). Buried steel blade grinding and wrenching against bone/cartilage (`knife.ts`, `floorKnife.ts`) |
| `exec_knife_rip` | 2-take pack `exec/exec_knife_rip_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.510/0.360 s, loud48 0.3857/0.3671, RMS 0.1627/0.1190, level 0.46, fallback `limb_sever`). Fast wet blade extraction with steel zip and pressurized arterial burst (`knife.ts`, `floorKnife.ts`) |
| `exec_corkscrew_crack` | Owner's `neck_crack__1_.mp3` stored unchanged as `exec/exec_corkscrew_crack.wav` (0.353 s, loud48 0.0493, level 0.26). Starts on Corkscrew's roll with no pitch jitter. The shot cuts all four dry roll layers. |
| `exec_elite_dent` | `exec/exec_elite_dent.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, boot denting the helmet |
| `exec_elite_split` | `exec/exec_elite_split.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, shell splitting and fasteners breaking |
| `exec_elite_buckle` | `exec/exec_elite_buckle.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, backplate folding |
| `exec_elite_wreck` | `exec/exec_elite_wreck.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, chest armour collapsing against the ground |
| `exec_elite_clasp` | `exec/exec_elite_clasp.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, grip closing on plate |
| `exec_elite_haul` | `exec/exec_elite_haul.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, plates dragging under load |
| `exec_elite_shift` | `exec/exec_elite_shift.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, plates shifting against one another |
| `exec_elite_strain` | `exec/exec_elite_strain.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, metal straining under tension |
| `exec_elite_splat` | `exec/exec_elite_splat.mp3` (OpenAI Sound and game foley, mono 160 kbps). Grounded Elite executions, boot driving pulp across the floor |
| `exec_elite_grind` | `exec/exec_elite_grind.mp3` (OpenAI Sound through gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the boot twisted out |
| `exec_elite_drag` | `exec/exec_elite_drag.mp3` (OpenAI Sound through gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: a man in plate hauled round |
| `exec_elite_tear` | `exec/exec_elite_tear.mp3` (OpenAI Sound through gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the neck coming apart, its give at 1.775 s |
| `exec_elite_drop` | `exec/exec_elite_drop.mp3` (OpenAI Sound through gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the thrown head landing |
| `exec_elite_smash_1` | `exec/exec_elite_smash_1.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: first head smash, body thump |
| `exec_elite_smash_2` | `exec/exec_elite_smash_2.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: second head smash, jaw crack |
| `exec_elite_smash_3` | `exec/exec_elite_smash_3.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: third head smash and the catch |
| `exec_elite_skull` | `exec/exec_elite_skull.mp3` (OpenAI Sound layers and the game's own foley, 2026-12-28; mono 160 kbps). The grounded Elites' executions: a bare skull giving way on concrete, the smash's third blow |
| `exec_elite_smash_4` | `exec/exec_elite_smash_4.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the skull going, in the smash, the press and the slam |
| `exec_elite_stomp_1` | `exec/exec_elite_stomp_1.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: first stomp and the grip on the head |
| `exec_elite_stomp_2` | `exec/exec_elite_stomp_2.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: second boot strike, bone and flesh |
| `exec_elite_chest` | `exec/exec_elite_chest.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: boot driving into ribs |
| `exec_elite_winded` | `exec/exec_elite_winded.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the air knocked out of him |
| `exec_elite_stretch` | `exec/exec_elite_stretch.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: an arm or a neck drawn tight, 1.7 s |
| `exec_elite_spine` | `exec/exec_elite_spine.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the spine letting go |
| `exec_elite_effort` | `exec/exec_elite_effort.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the player hauling |
| `exec_elite_crush` | `exec/exec_elite_crush.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the slow crush, builds for 1.9 s |
| `exec_elite_ground` | `exec/exec_elite_ground.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: the slam |
| `exec_elite_whoosh` | `exec/exec_elite_whoosh.mp3` (OpenAI Sound layers and the game's own foley, mixed by gpt-6.3-astra, 2026-12-27; mono 160 kbps). The grounded Elites' executions: a heavy body swung |
| `exec_neck_snap` | 2-take pack `exec/exec_neck_snap_1..2.mp3` (ElevenLabs v2 pass 2, 2026-12-05; 0.560/0.560 s, centroid 499/949 Hz, loud48 0.1764/0.1450, RMS 0.1078/0.0529, vol 1.05 -> net 1.90, fallback `bone_crack`). Deep muffled-through-flesh 180-degree cervical spine break (`headRip.ts`) |
| `exec_head_strain` | Sample `exec/exec_head_strain_1.mp3` (ElevenLabs v2, 2026-12-05; 0.397 s, loud48 0.2471, RMS 0.1166, level 0.28, fallback `gib_squelch`). Tense wet fibrous tendon & ligament stretch right before separation (`headRip.ts`) |
| `exec_head_pop` | 2-take pack `exec/exec_head_pop_1..2.mp3` (ElevenLabs v2 pass 2, 2026-12-05; 0.400/0.500 s, centroid 1625/1786 Hz, loud48 0.1875/0.2395, RMS 0.0760/0.1142, level 0.40, fallback `head_pop`). Heavy wet organic suction pop & joint disconnect thump on decapitation (`headRip.ts`) |
| `exec_head_rip` | 2-take pack `exec/exec_head_rip_1..2.mp3` (ElevenLabs v2, 2026-12-05; 0.680/0.900 s, loud48 0.4581/0.4163, RMS 0.1389/0.1087, level 0.52, fallback `limb_sever`). Brutal wet flesh/tendon rupture, suction pop, and arterial gush (`headRip.ts`) |
| `exec_bleed_gush` | 2-take pack `exec/exec_bleed_gush_1..2.mp3` (ElevenLabs v2 pass 2, 2026-12-05; 1.180/1.220 s, centroid 4714/3762 Hz, loud48 0.3295/0.3590, RMS 0.0601/0.0823, level 0.42, fallback `blood_spurt`). Heavy pressurized wet arterial blood spurt, gush, and drip tail (`knife.ts`, `floorKnife.ts`, `headRip.ts`) |
| `exec_skull_puncture` | 2-take pack `exec/exec_skull_puncture_1..2.mp3` (ElevenLabs v2 pass 2, 2026-12-05; 0.620/0.520 s, centroid 1469/2674 Hz, loud48 0.1575/0.1803, RMS 0.0642/0.0628, level 0.40, fallback `bone_crack`). Hard hollow bone/watermelon-rind puncture into wet pulp (`floorKnife.ts`) |
| `exec_stab_grunt` | 3-take pack `exec/exec_stab_grunt_1..3.mp3` (ElevenLabs v2 pass 2, 2026-12-05; 0.530/0.510/0.480 s, centroid 1135/1015/884 Hz, loud48 0.3057/0.3709/0.3521, RMS 0.1832/0.2339/0.1544, level 0.44, fallback `vox_choke`). Short guttural male pain grunts & choked gasps on blade impact (`knife.ts`, `floorKnife.ts`) |
| `exec_chop_break` | 2-take pack `exec/exec_chop_break_1..2.mp3` (ElevenLabs Sound Generation, 2026-12-05, `tools/audio/bone-spear-sfx.py`: five candidates, two kept; 0.836/0.287 s, mean -18.1/-18.3 dBFS, peak -1.4/0.0, level 0.46, fallback `bone_crack`). A karate chop into an upper arm: a low heavy body thud with a break in it; take 2 is the short crack (cut at 0.26 s, before a second blow in the take). The start of each take is untouched. Played with `bone_crack` and `hit_punch` under it (`boneSpear.ts`, the first chop); since 2026-12-06 at 0.25 (`bone_crack` 0.2, `hit_punch` 0.3) under the owner's `exec_spear_chop1_impact` and `exec_spear_upper_break` |
| `exec_elbow_snap` | 2-take pack `exec/exec_elbow_snap_1..2.mp3` (ElevenLabs Sound Generation, 2026-12-05, same script; 0.705/0.522 s, mean -17.7/-19.7 dBFS, peak 0.0/0.0, level 0.46, fallback `bone_crack`). An elbow broken backwards: a crunchy double crack and wet gristle (`boneSpear.ts`, the second chop); since 2026-12-06 at 0.6 (`bone_crack` 0.45, `hit_punch` 0.5) under the owner's `exec_spear_elbow_break` |
| `exec_skull_through` | 2-take pack `exec/exec_skull_through_1..2.mp3` (ElevenLabs Sound Generation, 2026-12-05, same script; 1.228/1.228 s, mean -15.4/-20.9 dBFS, peak 0.0/0.0, level 0.54, ducks the mix 0.2 for 0.26 s, fallback `head_pop`). A heavy wet punch through a skull: a hollow crunch with a low thud, then wet pulp. Played with `exec_skull_puncture`, `blood_spray_short` and `exec_bleed_gush` (`boneSpear.ts`, the ram); since 2026-12-06 at 0.55 (`exec_skull_puncture` 0.45, `blood_spray_short` 0.5, `exec_bleed_gush` 0.6) under the owner's `exec_spear_ram_impact` and `exec_spear_face_burst` |
| `exec_spear_grab` | Owner sample `exec/exec_spear_grab.mp3` (`grabWrist.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.600 s, loudness 0.0188, level 0.11 (lifted 15 dB, vol 5.85)). The left hand shuts on his wrist: cued 0.05 s early so its snap lands on the grab (0.22 s) (`boneSpear.ts`) |
| `exec_spear_pull` | Owner sample `exec/exec_spear_pull.mp3` (`pullARM.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.751 s, loudness 0.2117, level 0.20). The pull that turns him side-on: its hardest tug, 0.26 s in, lands as the pull ends (0.42 s) (`boneSpear.ts`) |
| `exec_spear_chop1_woosh` | Owner sample `exec/exec_spear_chop1_woosh.mp3` (`handchop1` woosh.wav, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.127 s, loudness 0.0462, level 0.24). Chop 1 coming down from overhead: starts 0.07 s before the hit and is spent by it (`boneSpear.ts`) |
| `exec_spear_chop1_impact` | Owner sample `exec/exec_spear_chop1_impact.mp3` (`chop1ImpactLayer.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.198 s, loudness 0.0871, level 0.24). Chop 1 landing (0.65 s), with `exec_spear_upper_break` (`boneSpear.ts`) |
| `exec_spear_upper_break` | Owner sample `exec/exec_spear_upper_break.mp3` (`upperArmBreak.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.994 s, loudness 0.0849, level 0.55, the loudest layer of the chop: the owner asked for it boosted). The upper arm breaking under chop 1 (0.65 s) (`boneSpear.ts`) |
| `exec_spear_upper_scream` | Owner sample `exec/exec_spear_upper_scream.mp3` (`upperArmScream.mp3` (`ScreamupperArmBreak.mp3` is the same file, byte for byte), 2026-12-06; mono 44.1 kHz 160 kbit/s, 1.000 s, loudness 0.3262, level 0.40). His scream after chop 1 (0.68 s), over the pulled-back `vox_scream` (`boneSpear.ts`) |
| `exec_spear_chop2_woosh` | Owner sample `exec/exec_spear_chop2_woosh.mp3` (`chop2Woosh.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.490 s, loudness 0.1194, level 0.22). Chop 2 coming down: cued 0.1 s before the hit, its loudest part just before it (`boneSpear.ts`) |
| `exec_spear_elbow_break` | Owner sample `exec/exec_spear_elbow_break.mp3` (`elbowBreak.wav`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 1.394 s, loudness 0.0658, level 0.40). The elbow breaking the wrong way: cued 0.03 s early so its crack lands on chop 2 (1.24 s) (`boneSpear.ts`) |
| `exec_spear_elbow_scream` | Owner sample `exec/exec_spear_elbow_scream.mp3` (`elbowBreakScream.mp3` (3 s; faded out at 0.55-0.64 s so it stops as the ram goes through his face; the start untouched), 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.660 s, loudness 0.1161, level 0.36). His scream after chop 2 (1.27 s) (`boneSpear.ts`) |
| `exec_spear_face_woosh` | Owner sample `exec/exec_spear_face_woosh.mp3` (`wooshBeforeFaceStab.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 0.522 s, loudness 0.0777, level 0.26). The load and the ram: starts on the load (1.60 s), loudest 1.68-1.80 s, spent just after the ram (`boneSpear.ts`) |
| `exec_spear_ram_impact` | Owner sample `exec/exec_spear_ram_impact.mp3` (`armSpearedThruHeadImpactLayer.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 3.000 s, loudness 0.2042, level 0.42 (ducks the mix 0.2 for 0.26 s)). The arm through his face (the ram, 1.79 s), with `exec_spear_face_burst` (`boneSpear.ts`) |
| `exec_spear_face_burst` | Owner sample `exec/exec_spear_face_burst.mp3` (`faceExplosionLayer.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 2.116 s, loudness 0.4294, level 0.40). His face bursting at the ram (1.79 s) (`boneSpear.ts`) |
| `exec_spear_gurgle` | Owner sample `exec/exec_spear_gurgle.mp3` (`bloodyGurgle.mp3`, 2026-12-06; mono 44.1 kHz 160 kbit/s, 2.299 s, loudness 0.2830, level 0.26). The gurgle as he falls (1.89 s) (`boneSpear.ts`) |
| `exec_takedown_grunt` | 2-take pack `exec/exec_takedown_grunt_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 0.840/0.880 s, centroid 1263/850 Hz, loud48 0.3047/0.3047, RMS 0.1350/0.1170, level 0.42, fallback `vox_choke`). Male grunt/scream violently muffled behind a hand clamped over his mouth (behind-the-back knife takedowns) |
| `exec_takedown_gasp` | 2-take pack `exec/exec_takedown_gasp_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 0.640/0.640 s, centroid 857/489 Hz, loud48 0.2566/0.2566, RMS 0.0976/0.1091, level 0.38, fallback `vox_choke`). Sharp muffled startled male gasp cut short as head is yanked back from behind |
| `exec_takedown_slit` | 2-take pack `exec/exec_takedown_slit_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 0.800/0.800 s, centroid 4406/6346 Hz, loud48 0.2859/0.2858, RMS 0.0802/0.0707, level 0.46, fallback `limb_sever`). Close-up wet throat slash across skin and cartilage with arterial slice |
| `exec_takedown_stab` | 2-take pack `exec/exec_takedown_stab_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 0.800/0.800 s, centroid 2061/427 Hz, loud48 0.2709/0.2674, RMS 0.0618/0.1419, level 0.48, fallback `limb_sever`). Heavy downward combat knife plunge into shoulder muscle with wet flesh impact and dull collarbone tick |
| `exec_takedown_pull` | 2-take pack `exec/exec_takedown_pull_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 0.800/0.800 s, centroid 5523/4793 Hz, loud48 0.2720/0.2665, RMS 0.0588/0.0839, level 0.42, fallback `gib_squelch`). Wet suction squelch and slick blade extraction out of deep flesh |
| `exec_takedown_gurgle` | 2-take pack `exec/exec_takedown_gurgle_1..2.mp3` (ElevenLabs v2, 2026-12-05, starts untouched; 1.080/1.080 s, centroid 1132/1134 Hz, loud48 0.2858/0.2854, RMS 0.1038/0.1338, level 0.38, fallback `vox_choke`). Wet dying male throat gurgle and congested bubbling exhale |
| `katana_cleave_land` | Stand-in. `sword_slam` at 1.1 + `impact_concrete` at 0.7. The cleave going into the floor |
| `katana_tap` | Execution stand-in (2026-12-05). `gear_rustle` at 1.6, cut at 130 ms, 0.92 + `sword_deflect` at 1.05, cut at 84 ms, 0.124. The edge laid on the back of a neck: a tick and cloth, about 0.08 s heard |
| `katana_thumb` | Execution stand-in. `sword_deflect` at 1.35, cut at 81 ms, 0.5. The guard thumbed 2 cm out of the sheath: one small click |
| `katana_clang` | Execution stand-in. `impact_metal` 0.43 + `sword_hit1` at 1.15, 0.43. Was the disarm's flat of the blade on a rifle (now `katana_deflect_block`); no scene plays it |
| `katana_flick` | Execution stand-in. `sword_swing` at 1.8, cut at 216 ms (0.12 s heard), 0.7 + `blood_splatter` 100 ms later, 0.2. Was the blood shake (now `katana_exec_blood_shake`); no scene plays it |
| `katana_click` | Execution stand-in, until a real recording. `sword_deflect` at 1.65, cut at 83 ms, 0.32 + `gear_rustle` at 2, cut at 100 ms, 0.6. The guard meeting the sheath's mouth |
| `katana_throat` | Execution stand-in. `blood_spray_long` 0.28 + `blood_spray_jet` 0.28 + `exec_bleed_gush` 0.17 + `vox_choke` at 0.9, 120 ms later, 0.28. A cut throat: a wet rush and a choke, 2.5 s |
| `katana_energy_off` | Execution stand-in. `lance_plasma` at 0.6, cut at 72 ms (0.12 s heard), 0.2. The energy blade snapping off |
| `katana_behead_layers` | The beheading v3's built layers, now under the owner's `katana_behead` (owner, 2026-12-06: stack both, the owner's file the louder layer). `sword_flesh` at 0.74 pitch (a heavy wet chop), `exec_neck_snap` 12 ms later (the neck's crunch), `exec_head_pop` at 35 ms (the head coming off), `exec_bleed_gush` at 80 ms, `blood_spray_jet` at 170 ms (the blood from the neck), at v3's balance (2.6, 2.4, 2.2, 1.8, 1.6) times `BEHEAD_LAYER_SCALE` 0.25 (catalog.ts): 0.65, 0.6, 0.55, 0.45, 0.4. Measured as the bank plays them (lead silence cut, pack loudness matched by `trimFor`, loudest 50 ms on the game's meter): at v3's own levels the layers were 7.0 dB over the owner's file (1.007 against 0.450) and peaked 7.6 dB over it; at 0.25 they read 0.252, 5.0 dB under it |
| `katana_behead_full` | The katana beheading's kill (`scenes/katanaBehead.ts` `BEHEAD_SOUND`): the owner's `katana_behead` at its own level with `katana_behead_layers`' five layers under it, on one frame. Together 0.471 on the meter (+0.4 dB on the owner's file alone), peak 0.6 dB over the owner's file alone: one hit, the owner's on top |
| `katana_split_full` | The big killing blow of the katana executions that cut a man in two (owner, 2026-12-06: "a big dismemberment type sound, kind of like the beheading"): the rising split (`katanaRise`, on the kill frame, in place of its `katana_slice_half`), the spin cut (`katanaSpin`, on the kill frame, in place of its `katana_slice_half`) and the quiet draw (`katanaDraw`, a new cue on the kill frame as he splits, 0.02 s after the click home). Steel only. The owner's `katana_behead` at 1.5 as the weight, `katana_slice_half` at 1.1, `sword_flesh` at 0.74 pitch and 0.9 (the beheading's heavy wet chop) and `exec_bleed_gush` 80 ms later at 0.65: 3.5 dB over the beheading's own balance, because the kill frame's other sounds (his dying cry, the kill marker, gore's spill) already ride the limiter and at the beheading's level the split lifted its moment only 1.3 to 3 dB over the old slice-in-two. Measured on the executions test page (`tools/scripts/exec-bigsounds-clip.mjs`, ambience off, loudest 100 ms in the 250 ms from the kill, three takes each, power mean): the rising split -9.4 dBFS, +3.1 dB over a take with no kill sound; the spin cut -9.4, +3.9; the quiet draw -9.6, +3.0 (the beheading itself: -10.3, +4.9). In every take the kill moment is the loudest 100 ms of the scene; peaks -0.5 to -0.9 dBFS, so more level only works the limiter harder |
| `katana_twist_full` | The stab-and-twist's twist (`katanaStab`, in place of its `katana_exec_stab_twist`), steel only, same request: `katana_exec_stab_twist` at 2.4, `katana_sever` at 1.6 (the edge taking flesh), `exec_neck_snap` 30 ms later at 1.2 (a deep crack of ribs) and the owner's `katana_behead` at 1.05 as the weight. To give it room the plunge's `katana_slice_kill` 80 ms before it is pulled back to 0.5 and the spray 40 ms after it (`flesh_slosh` 0.5, `blood_spray_short` 0.6). Measured as `katana_split_full`: -7.6 dBFS, +4.3 dB over a take with no twist sound, the loudest moment of the scene |
| `katana_meteor_chop` | The quiet draw's first slice through him (`scenes/katanaDraw.ts` `CHOP_SOUND`, on the hit frame at 0.45 s, steel only): a heavy, deep impact chop stacked from `katana_sever` (1.2), `sword_flesh` at 0.74 pitch (0.75, the beheading's heavy wet chop), `kick_impact` at 0.78 pitch cut at 320 ms (0.85), `stomp_sub` (1.55, deep low-end thump) and `impact_metal` at 0.55 pitch cut at 220 ms (0.65). Measured on the executions test page (ambience off, loudest 100 ms): -12.13 dBFS in `[0.45, 0.55]` (+6.34 dB over no chop) and -8.89 dBFS in `[0.45, 0.70]` (+9.58 dB over no chop) |
| `lance_giant` | Stand-in. `lance_thunder` at 0.7 + `lance_plasma` at 0.45 + `railgun_fire` at 0.55, half volume. The Lance's giant ball leaving |
| `lance_nova` | Stand-in. `hellfirerocket_explode` + `lance_thunder` at 0.6 + `plasma_burst` at 0.55, in 3D. The giant ball's plasma blast |
| `furrow_shot` | Owner sample `guns/furrow_shot.mp3` (`furrowShot.wav`, 2026-12-04; right channel -> mono 44.1 kHz 160 kbit/s, trimmed at 2.35 s with 0.25 s fade-out, loudness 0.277, level 0.42 on `gun`, send 0.28). Heavy bolt-action rifle report; `furrowSawn` plays it at pitch 1.07, volume 1.2 |
| `furrow_bolt_open` | Sample `guns/furrow_bolt_open.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.345 s, loudness 0.222, level 0.13 on `foley`). Bolt unlock and pull back |
| `furrow_bolt_close` | Sample `guns/furrow_bolt_close.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.323 s, loudness 0.2335, level 0.13 on `foley`). Bolt forward push and lock down |
| `furrow_clip_seat` | Sample `guns/furrow_clip_seat.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.140 s, loudness 0.1827, level 0.125 on `foley`). Stripper clip seated in receiver guide (0.39 of strip reload) |
| `furrow_clip_strip` | Sample `guns/furrow_clip_strip.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.439 s, loudness 0.2007, level 0.13 on `foley`). Five brass rounds thumbed down off the stripper clip (0.50) |
| `furrow_clip_ping` | Sample `guns/furrow_clip_ping.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.292 s, loudness 0.1145, level 0.105 on `foley`). Empty stamped-steel stripper clip flicking free as the bolt shuts (0.80) |
| `furrow_round_in` | Sample `guns/furrow_round_in.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.094 s, loudness 0.1582, level 0.12 on `foley`, `pitchJitter` 0.05). Single brass cartridge pressed into the open action |
| `furrow_draw` | Sample `guns/furrow_draw.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.405 s, loudness 0.2148, level 0.125 on `foley`). Heavy walnut rifle raised and settled to the shoulder |
| `furrow_bayonet_ready` | Sample `guns/furrow_bayonet_ready.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.127 s, loudness 0.1809, level 0.12 on `foley`). Rifle stock grip shift and bayonet charge-armed latch click |
| `furrow_bayonet_stab` | Sample `guns/furrow_bayonet_stab.mp3` (ElevenLabs Sound Generation, 2026-12-04; 0.330 s, loudness 0.226, level 0.16 on `player`). Heavy steel bayonet thrust and lunge air cut |

`ctx.audio.layer([{ id, volume, pitch, offset, delay, duration }, ...], options)` builds your own stack.
A layer must be one sound (a sample or synth): `layer()` skips a stack, group or distance id, so `katana_shing` is written out as
`sword_deflect` inside the katana execution stacks. `duration` and `offset` are in the recording's own time, so a layer at pitch 1.6
cut at 0.24 s is heard for 0.15 s.

**The katana execution stand-ins** (`katana_tap` to `katana_energy_off`, 2026-12-05) are levelled so each one's peak sits within
2 dB of `katana_stab`'s (-13.15 dBFS before the mixer; that was the generated stab before 2026-12-06, and the owner's stab that replaced it peaks a few dB higher), on every take of every pack in it: rendered offline from the game's own
loaded buffers and `levelOf` gains, as `Voice.begin` plays them (the audio report does not render stacks). Measured peaks against
`katana_stab`, loudest take / quietest take: tap -0.2/-1.5, thumb +0.1/-1.1, clang -0.2/-0.3, flick -0.6/-0.6, sheath -0.3/-0.3,
click -0.5/-1.2, throat -0.2/-2.0, energy off -0.4/-1.3 dB. `katana_sheath` and `katana_click` are stand-ins the owner agreed to
until real recordings come; the rest may be replaced too (docs/proposals/katana-executions.md, section 12).

**Headshot.** The first game started `enemy_headshot3` at `currentTime = 1.0` to skip its leading silence. Here the load-time
trim does that for every caller, so no one passes `offset`, and passing one would skip the sound itself. Measured from the file
and from the live buffer in the real game: the silence ends at 0.80 s, not 1.0 s, and 0.80 s is what is cut. The 1.0 s skip also cut
the attack, which starts at 0.81 s and peaks at 0.71 by 0.85 s, entering at 0.46 instead. So the layer now hits harder than the
first game's, and the part the first game played lands 0.2 s later. Set `offset: 0.2` in a `layer` to hear the original. The three
samples have `perFrame: 1` because Combat plays `headshot` and gore plays the three layers on the same frame, and without it one
kill stacks twice.

## Landings

`gore:impact` is `{ position, strength, kind }`, declared in `src/gore/impacts.ts`. `ragdollAudio.ts` (through `reactions.ts`) turns it
into sound; the table is the plain floor case, and "Loose ragdoll sound system" at the end has the surfaces, layers and levels:

| Kind | Sound | Above strength 0.55, also |
|---|---|---|
| `body` | `body_fall_metal` on metal, grate or armor, otherwise `body_fall_concrete` | `flesh_slosh`. Above 0.7, three in ten also get `body_drag` |
| `limb` | `limb_thud` | `gore_splat` |
| `head` | `head_thud` | `wet_squelch` |
| `organ` | Wet pieces play `gib_pat` below 0.25 and `gib_flop` above it. Bones and charred pieces get a dry `ragdoll_bump`. | |

Loose organs and viscera play one positional `gib_slosh` per spill through `gore:rustle` (within 18 m, 0.25 s between spills).
Kicking a wet piece starts a quieter, quicker slosh. Wet pieces can sound on a bounce from 1.2 m/s lost. Dry ones need 3.5 m/s.
Pieces over the physics body cap also sound when they reach the floor. The three wet cues share five voices in the `giblets`
family. The last available chunk impact is reserved for a substantial wet landing.

A `body`, `limb` or `head` contact under strength 0.25 is a ragdoll rolling or sliding rather than landing, and gets a short
knock, `ragdoll_bump` (seven takes), in place of a quiet body fall: many small knocks as it settles are what give a ragdoll
weight. They have their own budget, 6 a second with a burst of 3, so they never spend a landing's, and none past 55 m; gore's per-body
`cooldown` (0.25 s for a body) already spaces one body's. Gore reports nothing under `min` (0.9 m/s lost per kg for a
body), so a slow slide is mostly silent today: see the follow-up in `docs/proposals/gore-sounds.md`.

Under gore's tempo dial (`?raggrav=`, `docs/notes/gore.md` Forces) a body falls slower and lands slower, so gore reports a body's, a limb's
and a sliced half's landing as it would have been at full gravity: `strength` and which landings are heard do not change with the dial.
Chunks keep world gravity and report as they land. `ImpactTuning` itself is untouched.

Volume runs 0.35 to 1 with strength, and pitch falls as strength rises. Only a `body` asks what it landed on, with one ray. A pile of bodies is capped
four ways: gore allows 6 body, limb and head events a frame (and 4 organ chunks apart), `ragdollAudio.ts` hears 10 landings a second with a
burst of 6 (plus 4 a second, burst 3, kept for hard body slams) and nothing past 100 m, the `ragdollLand` family holds 8 voices, and thinning
takes the rest when the mix is crowded. Since 2026-12-02 a gib's chunks have their own budget (6 a second, burst 3, nothing past 55 m): on
the shared one a gib's thirty pieces spent it all and the bodies landing after them were silent.

## Body hits

A player's round on a living body is three layers, all starting on the frame of the hit:

| Layer | Who plays it | What it is | Where |
|---|---|---|---|
| `bullet_body` (`machine_hit` on a drone or skitter) | `Combat.strike` | The material: the owner's wet hit, or a plate clank | 3D, near 12 m, far 110 m (`machine_clang`: 14 m, 150 m) |
| `hit_punch` | `reactions.ts`, from `enemy:hit` | The weight: the `limb_thud` recordings pitched up, a 120-400 Hz punch with a 5 ms attack | 3D, near 16 m, far 160 m |
| `hit_confirm` | `reactions.ts`, from `enemy:hit` | The confirmation: `wet_slap`'s 1-4 kHz crunch. Flesh only, and not on a kill | 2D |

Only `bullet` and `pellet` rounds from the player's own guns (`WEAPONS`) get the second and third, and those are strikes Combat plays aloud.
The AA sentry and call-ins keep Combat's layer alone, so they never spend the gap a trigger pull needs. `reactions.ts` holds the frame's hit and
plays it from `update`, which runs after Weapons and Combat, so every pellet of a trigger pull has landed by then. A headshot is left to
`headshot`: it drops a body hit held on its frame, whichever pellet came first, and holds off body hits for one gap after. Combat's wet layer
still plays for a body pellet on that frame, as it always has. A blocked round is `impact_armor` alone. On a kill `hit_marker_kill` is the 2D
confirmation, as it already stood in for `hit_marker`, and the punch keeps the killing round's weight. A sever keeps its own layers on top.

**The dead.** Corpses and loose limbs (`gore/index.ts`) are struck on the same frames as the living, often by the same pellets, so they have
ids of their own and cannot take a living hit's start on the frame or its voices. Flesh gets `corpse_body` on every round, which is the old
`bullet_body` (`flesh` family, near 5 m, far 55 m, 0.52 since 2026-11-16, was 0.42) at the old 0.4, or 0.3 on a limb. Under it, `corpse_punch` (the `limb_thud`
recordings, `flesh` family, priority 3, 2 voices, 0.48, was 0.38) at 0.5 and pitch 1.3, or 0.4 and 1.5 on a limb, only for the player's guns. A wreck gets
`metal_clang` cut at 220 ms under the world's voices, from any source. The punch and the clank are spaced `CORPSE_KNOCK_GAP`, 70 ms, so a
rotary cannon's sweep over a pile of bodies is a beat like it is on the living.

**Weight.** `hitWeight` in `reactions.ts` reads the round's damage and push: 0 is 12 damage (the Buzzsaw's round, before it became the Trommel), 1 is 240 (a full Lance, a
stake), on a log scale. A pellet counts as four, because a shotgun blast is one hit to the ear and only its first pellet is played. Push
counts double, so a point-blank shotgun lands as one of the heaviest things in the game. Damage powerups make every round heavier.
`bodyHitLevels` turns the weight into levels. Heavier is louder and lower, and a lower punch is a longer one.

| Round | Weight | `hit_punch` volume, pitch | `hit_confirm` volume, pitch | Gap |
|---|---|---|---|---|
| A light round, 13 pushing with 6 (the old Buzzsaw; nothing fires it now) | 0.03 | 0.64, 1.54 | 0.56, 1.11 | 113 ms, about 9 a second of 50 |
| Trommel, 32 pushing with 34 | 0.58 | 0.96, 1.26 | 0.81, 0.99 | 70 ms, about 14 a second of its 25 |
| Piledriver, 90 pushing with 48 | 0.69 | 1.02, 1.20 | 0.86, 0.97 | 70 ms, every round of its 8 |
| SMG, 25 | 0.25 | 0.76, 1.43 | 0.66, 1.07 | 70 ms, every round |
| Shotgun, 20 a pellet | 0.63 | 0.99, 1.23 | 0.84, 0.98 | 70 ms, one hit a blast |
| Judge, 120 | 0.77 | 1.07, 1.17 | 0.90, 0.95 | 70 ms |
| Stakegun, 140 and push 110 | 0.97 | 1.18, 1.06 | 0.99, 0.91 | 70 ms |
| Full Lance, point-blank shotgun, autocannon shell | 1 | 1.20, 1.05 | 1.00, 0.90 | 70 ms |

A machine's `hit_punch` is 0.6 of that and 0.85 of the pitch, under the clank. Catalogue levels: `bullet_body` 0.54, `hit_punch` 0.54,
`hit_confirm` 0.15, `machine_clang` 0.6. See "Louder hits" below for what they were.

**Louder hits (2026-11-16).** The owner: "sometimes I don't hear bullets hitting dudes". Every sound played where a round lands on a man
went up; the 2D `hit_confirm` stays as it was. `src/audio/audio.test.ts` asserts the new levels.

| Id | What | Before | After |
|---|---|---|---|
| `bullet_body` | Wet hit on the living | 0.38, near 8 m | 0.54, near 12 m (+3.1 dB, full level 4 m further out) |
| `hit_punch` | The round's weight on the living | 0.38, near 12 m | 0.54, near 16 m (+3.1 dB) |
| `machine_clang` | A drone or skitter struck | 0.42, near 10 m | 0.6, near 14 m (+3.1 dB) |
| `impact_armor` | A round a plate turned | 0.5, near 5 m, far 80 m, in the `impact` family | 0.7, near 9 m, far 110 m, no family (+2.9 dB; wall impacts can no longer thin it) |
| `corpse_body` | Wet hit on the dead | 0.42 | 0.52 (+1.9 dB) |
| `corpse_punch` | Weight on the dead | 0.38 | 0.48 (+2 dB) |
| `hit_confirm` | 2D confirmation | 0.15 | 0.15, unchanged |

All layers of a living hit together, against the SMG shot, as in the table below and from the same report measurements (dB):

| | 3 m | 10 m | 20 m | 30 m | 40 m | 60 m |
|---|---|---|---|---|---|---|
| SMG, before | +0.5 | -0.5 | -4.9 | -7.2 | -8.5 | -9.7 |
| SMG, after | +3.4 | +3.4 | +0.2 | -3.0 | -5.2 | -7.9 |
| Shotgun, after | +4.5 | +4.5 | +1.7 | -1.4 | -3.4 | -5.9 |
| Judge, after | +4.7 | +4.7 | +2.0 | -1.1 | -3.1 | -5.5 |
| Stakegun, after | +5.3 | +5.3 | +2.7 | -0.4 | -2.4 | -4.7 |

A hit now stands over its own gun up close, which is what was asked; it used to sit under it. What it gives up: the `headshot` stack
(+3.7 dB) is still over an SMG hit at 3 m (+3.4) but under a shotgun, Judge or stake hit there. They never sound together, since a headshot
drops the body hit on its frame, but the margin that made a headshot stand out is gone for heavy guns up close. The point-blank peak
before the limiter rises about 3 dB with it (0.72 at worst before), so a point-blank shotgun hit will now pull the limiter by 1 to 2 dB for
a moment. Both are for the owner's ears.

**Why hits were quiet.** Measured from the files with `analyze.ts`, mixed as the engine mixes them:

- Distance. `bullet_body` had `flesh`'s curve, near 5 m and far 55 m: 0.50 of point blank at 10 m, 0.23 at 20 m, 0.125 at 30 m, 0.064 at
  40 m, nothing past 55 m. Most fights are 10 to 40 m away.
- Level. Played at 0.8, and a mono 3D voice in front plays 3 dB down, so even point blank was 2.8 dB under the SMG shot. At 30 m it was
  20.9 dB under.
- Band. 64 to 75% of its energy is under 120 Hz, which laptop speakers barely play and where the SMG puts 62% of its own. Only 6 to 18% is
  in 120-400 Hz, which is the band the SMG leaves open (7%).
- Attack. 42 to 65 ms to reach 90% of peak, while the gun's 15 ms attack starts on the same frame. Its onset was inside the shot.
- Variants. Loudness 0.17 to 0.40 across the six, 7 dB apart under one level.
- Voices. It was in the `flesh` family with 15 landing packs, 6 voices between them. In a crowded mix a landing in the previous 90 ms
  thinned a hit as a repeat, and hits past about 35 m fell under the floor. Gunfire was not stealing them: it plays from the 2D pool,
  and only narrows the 3D budget by the few voices it holds.
- Machines got the flesh sample.

**After.** Perceived loudness (`loudness` in `analyze.ts`) against the SMG shot, all layers mixed, a 3D voice in front at -3 dB. No reverb or air
filter. dB:

| | 3 m | 10 m | 20 m | 30 m | 40 m | 60 m |
|---|---|---|---|---|---|---|
| Before, any round | -2.8 | -8.9 | -15.7 | -20.9 | -26.8 | silent |
| A light round, weight 0.03 (the old Buzzsaw) | -1.2 | -2.4 | -6.8 | -9.1 | -10.2 | -11.3 |
| SMG | -0.5 | -1.5 | -5.5 | -7.8 | -8.9 | -9.9 |
| Shotgun | +0.7 | +0.1 | -3.7 | -5.8 | -6.9 | -7.9 |
| Judge | +1.1 | +0.6 | -3.2 | -5.3 | -6.4 | -7.3 |
| Stakegun | +1.7 | +1.2 | -2.5 | -4.5 | -5.5 | -6.4 |

Every hit stays under its own gun: the shotgun shot is +4.3 dB and the Judge's +7.6 dB on this scale. `hit_confirm` alone is -10.6 dB for the
SMG and -7.0 dB for a stake, and the `headshot` stack is +3.7 dB, so a headshot still stands over any body hit. In the first 80 ms, where shot
and hit start together, an SMG hit at 30 m sat 18 to 26 dB under the shot in every band. It now sits 4.8 dB under in 120-400 Hz and 5.3 dB
under in 1-4 kHz, which is audible over it.

**Voices.** The three packs and `machine_clang` have no family, so landings cannot thin them or take their voices, and each allows one
start a frame: six pellets make one wet layer, one punch and one confirm, not six transients. A second wet layer on the blast's frame added
only level: at 4 m with music on it took the limiter to 1 to 3 dB of reduction on most blasts. Offline, a point-blank blast's pre-limiter
peak with one wet layer is back to what it was before body hits had layers (0.72 at worst over 400 blasts, against 0.84 before and 0.99 with
two). `reactions.ts` plays a living hit at most once a gap. Priorities: `bullet_body` and `machine_clang` 5, `hit_punch` 6, `hit_confirm` 7,
over landings and the dead (3 and 4) and under blasts and the headshot (8 and up). None is critical. `hit_confirm` plays from the 2D pool and
starts at 0.09 or more, over the full-mix floor of 0.04, so nothing thins it. Sustained SMG fire into bodies costs about 3 more voices than
before (`bullet_body` dropped from 4 voices to 3, its tail past 300 ms is under -30 dB).

`machine_clang` is `metal_clang`'s build under its own id. Doors, shutters, snares, a vehicle's ram and a wreck being shot play
`metal_clang` itself, which keeps the `impact` mix it always had (0.46, near 5 m, far 80 m, family `impact`).

**Kills and headshots.** Louder body hits leave less room over them. On the report's numbers, an SMG kill at 10 m (its punch, wet and
`hit_marker_kill`) is about 2 dB over a plain hit, where it was about 4 dB, and the in-game run measured a kill 1.5 dB over a hit against 6 dB
before, and a headshot 2.8 dB over against 7.7 (one to four events each). Taking the confirm off a kill clears `hit_marker_kill`'s 2D slot
but does not buy back level. Getting the old margin back would take a quieter hit or a louder kill marker, which then crowds the headshot.
That is a call for the owner's ears.

**How it was measured.** The MP3s were decoded with `afconvert` to 48 kHz float, cut by the bank's own silence trim, pitched by linear
resampling, matched with `trimFor`, mixed at the levels above and read with `analyze.ts`. The numbers for the untouched files agree with
`tools/out/audio-report.json` to 1% (`smg_fire` 0.439 against 0.444, `bullet_body` 1 0.398 against 0.397). `src/audio/audio.test.ts` repeats the
level sums from the report's measurements of the same recordings.

## Original samples

Id is the file name without extension. Aliases in brackets are the first game's keys, so its code reads across.

- **Weapons:** `smg_fire` (shoot), `smg_reload` (reload), `shotgun_fire` (shotgun), `rocket_fire` (rocket),
  `autocannon_fire`, `autocannon_fire2`, `autocannon_zoom`, `sword_swing` (swordSwing), `sword_hit1` (swordHit1),
  `sword_hit2` (swordHit2), `sword_slam` (swordSlam)
- **Perk shot layers:** `bloodthirsty_shot` (bloodthirstyShot), `berserk_shot` (berserkShot), `hellfire_shot` (hellfireShot)
- **Explosions:** `rocket_explosion` (rocketExplosion), `hellfirebullet_explode` (hellfireBulletExplode),
  `hellfirerocket_explode` (hellfireRocketExplode), `30mmshell_explode`, `enemy_explode` (enemyExplode)
- **Bullets:** `bullet_hit1`, `bullet_hit2`, `bulltet_hit3` (bullet_hit3), `bullet_hit4`, `bullet_whizz`,
  `30mmShell_flyBy` (30mmshell_flyby)
- **Enemies:** `enemy_hit` (enemyHit, playerHit), `enemy_grunt` (enemyGrunt), `enemy_die` (enemyDie),
  `enemy_deathgrunt` (enemyDeathGrunt), `enemy_headshot`, `enemy_headshot2`, `enemy_headshot3`, `enemy_shoot` (enemyShoot)
- **Call-ins:** `walkietalkie_fire` (walkieTalkieFire), `airstrike_activate` (airstrikeActivate), `warthog_flyby`
- **Perks:** `perk_bloodthirsty`, `perk_hellfire`, `perk_berserk1`, `perk_berserk2`, `perk_berserk3`, `perk_adrenaline`,
  `perk_slowmo`, `perk_airstrike` (camelCase keys also work, e.g. perkSlowmo)
- **Player:** `player_footstep1`, `player_footstep2`, `player_footstep3`, `player_jump`, `player_land`, `slide_ground`
- **UI:** `menu_select`
- **Unnamed in the first game:** `222`, `3333`, `asdf`, `frfff`

Random-pick groups: `bullet_hit` (the four samples), `sword_hit`, `player_footstep`, `sniper_crack`.

**Sniper near misses** (the owner's own generated recordings, `bullet_snap` and `bullet_crack`). An enemy sniper's round
(the Sniper and the outpost marksman) that passes within 3 m of the player without hitting plays `sniper_crack`, one of the two,
never the same twice running, in place of `bullet_whizz`: `ShotSpec.whizz` names the sound, and Combat's enemy ray measures the
closest distance from the round's path to the player's body, feet to eye. A direct hit plays neither. Trimmed to the transient
(0.098 s and 0.289 s of lead-in), mono, 44.1 kHz, peaks to -1 dB, 160 kbps, and set by loudness to land at 0.15, about 9 dB over
the whizz, with little reverb.

**The armour update** (`sfx/armour`, the owner's own generated recordings, keyed by name):
- 2D confirmations on the reward mix: `armour_stopped`, `armour_through`, `armour_broken` (a helmet broken off, the signature,
  like a headshot), `plate_destroyed` (any other plate broken off, and a vehicle weak point hit; three takes at random, never the
  same twice running), `headshot_crack` (a headshot that
  did not kill), `headshot_puff` (over `headshot` on a head kill), `vehicle_weak_point` (a vehicle weak point found)
- In the world: `armour_crunch` (a shaped charge strips every plate), `sabot_on_vehicle`, `sabot_shield_pierce`
- Levels (2026-11-13, raised once by ear the same day): every file trimmed of lead-in silence, mono, peaks to -1 dB, then
  set by how loud it lands (`shot()`) on a ladder by how much it means: `armour_stopped` 0.12 (three takes at random),
  `armour_through` 0.17, `plate_destroyed` 0.17 (three takes), `headshot_crack` 0.17, `headshot_puff` 0.18, `armour_broken` 0.2, `vehicle_weak_point` 0.26 (all
  2D, over the hit markers' 0.066 to 0.114), then in the world `sabot_shield_pierce` 0.24, `sabot_on_vehicle` 0.26 and
  `armour_crunch` 0.36, heard to 120 m. The crunch plays whenever a direct rocket or shell tears armour off a body
- Guns: `sabot_shot` (replaces `sabot_fire` on the Sabot), `autocannon_blast` (replaces `autocannon_shot` on the autocannon).
  Their files moved to `sfx/guns` on 2026-11-14 with the owner's newer recordings (see the gun sound update); since 2026-12-03 the autocannon fires
  `autocannon_boom` and `autocannon_blast` is left to the thermobaric rocket (see "The autocannon's new shot")

**The wound and gore update** (`sfx/gore2`, the owner's own generated recordings; plan and wiring in
`docs/proposals/gore-sounds.md`). Every file trimmed of lead-in silence, mono, 44.1 kHz, peaks to -1 dB; the long 2D ones cut
to 0.9 s or less with a fade. Multi-take ids are matched at load like a pack (`takes()` in the catalog), so the level is where
the mean take lands:
- 2D on the reward mix: `wound_minor` 0.16 (three takes), `wound_crippling` 0.21 (four), `kill_body` 0.19 (one, over
  `hit_marker_kill`, the body shot's partner to `headshot_puff`)
- Voices, from the body, on the voice mix (heard 6 to 70 m like the other voices): `vox_dying_human` 0.22 (four takes cut
  through a radio: band-passed 300 Hz to 3.2 kHz, compressed and soft-clipped) and `vox_dying_zombie` 0.22 (three, dry).
  Each enemy's `voice.die` names one: the men every squad is made of (trooper, gunner, rocketeer, sniper, riot, brute,
  warden) are human, the swarm's own (husk, stalker, leaper, bomber, burner, juggernaut) zombie; drones, skitters and
  the titan keep their machine and boss sounds. `vox_death`, the synth they all used, is their fallback
- World: `limb_rip` 0.2 (two takes, the first again as a third), `gib_rain` 0.16, `blood_spray` 0.12 (two takes, cut to
  2.5 s, one start every 1.2 s at most), `gore_splat` 0.14 (three), `ragdoll_bump` 0.13 (seven, heard to 55 m, `ragdollKnock` family; 0.075 to 35 m before 2026-12-02)
- Wet steps: for 6 s after a body is gibbed, the player's steps within 3.5 m of where it happened add `wet_squelch`
  (`src/player/feedback.ts`)

**Bullet camera impacts** (2026-12-21). `src/player/bulletSound.ts` plays a single dry recording at contact.
`cam_wound` covers ordinary hits at level 0.30 and `cam_fracture` covers headshots and severed limbs at 0.33.
Each pack shuffles six takes independently, avoiding a repeat across refills. A cancelled approach or intact plate
leaves both packs alone. A breached plate leads the recording by up to 45 ms. Air cues follow the measured exit.
Playback stays within 4% of the recorded pitch on the replay clock. The previous half-speed slosh and repeated
stomp snap are gone. Run `python3 tools/audio/bullet_camera.py` to rebuild the twelve mixes from the existing
impact and execution recordings. The script uses NumPy, SciPy and ffmpeg.

**Positional body-gore & blood update** (`sfx/gore3`, 2026-11-22, the owner's own recordings; deduplicated, mixed down to mono
at 44.1 kHz / 160 kbps MP3, level-matched). Every id plays in **3D from the body/wound itself**, never globally in 2D:
- Flesh bullet impacts (living enemies, corpses, loose limbs, and sliced torso pieces): `flesh_bullet_impact` (7 active takes — takes 1 & 5 disabled, level 0.22,
  near 10 m, far 95 m, outside the `flesh` family so corpses stay crisp under fire) and `flesh_bullet_hard` (heavy rounds/pellets,
  level 0.28, near 14 m, far 120 m)
- Torso blowout, limb burst & total gib: `torso_gib` (3 takes, level 0.42, near 16 m, far 160 m, priority 8) — loud ribcage/flesh
  crunch played from the body on total `gib()`, `blowOut()`, and `burstLimb()`, joined by `head_burst` (5 takes, level 0.34,
  near 14 m, far 130 m, priority 7) and `skull_fragments` (level 0.22, near 10 m, far 90 m) on head bursts, partial head blowouts,
  violent limb severs, loose limb gibs, and total body gibs
- Bleeding, arterial sprays, splashes & squishes from the body: `blood_spritz` (wound hit spritz, `blood_spritz_1` only — `blood_spritz_2` disabled), `blood_dribble` (6 takes, intimate
  3D trickling from actively bleeding wounds & fresh corpses within 18 m), `blood_spray_jet` (4 takes, level 0.085, primary severed
  stump and arterial jet spray), `blood_spray_long` (rare sustained arterial jet, lowered to level 0.06 at measured loudness 0.199
  and gated on a 12 s cooldown so `blood_spray_jet` and `blood_spray_short` carry most stumps), `blood_spray_short` (heavy wound
  opening, blowout fan, arterial stump pulse, partial head burst), `blood_splash` (pools, drips, blowouts, gibs, evisceration spill),
  and `blood_squish` (evisceration/intestines spilling out, organ bursts, wet corpse/organ hits)

**The gun sound update** (`sfx/guns`, the owner's own generated recordings). Every player gun now fires a recording.
Each is set by how loud it lands, not by its file's level: `shot()` in the catalog divides its place on one ladder by the
file's measured loudness. The ladder runs about 6 dB from the bottom to the top: `smg_shot` (SMG) and `pistol_shot`
(Rivet) at the old SMG's level, `harrow_shot` (Harrow), `auto_shotgun_shot` (Thresher), `hmg_shot` (Piledriver),
`pump_shotgun_shot` (shotgun) at the old shotgun's level, `revolver_shot` (Judge), `sabot_shot`, and `autocannon_blast`
on top. The pump shotgun racks between shots with `pump_rack_back` and `pump_rack_forward`, the two strokes cut out of
the first game's `shotgun_fire`, played by `cycleFoley` at 0.14 s and 0.26 s after the shot to land on the viewmodel's
pump. The files were trimmed of dead air, mixed to mono and peak-normalised to -1 dB. On 2026-11-14 the Sabot (until 2026-12-31, below) and the
autocannon took the owner's newer recordings (the second is `guns/autocannon_blast.mp3`), same ids, same
places on the ladder (0.246 and 0.285), remeasured. On 2026-11-16 the owner had the Sabot's shot raised to the loudest of the small arms: 0.27 on the ladder (loudness 0.219; the report measures it at 0.27): over the Deuce's 0.25 and the Judge's 0.24, level with the rocket's blast (0.271), under the tank, vehicle and nuke blasts (0.3) and the autocannon's 0.43. Its muzzle-brake mod keeps the same shot. The ids they replace on the guns
(`smg_fire`, `shotgun_fire`, `thresher_fire`, `harrow_fire`, `rivet_fire`, `revolver_fire`, `piledriver_fire`) stay in
the catalog.

**Launcher reports and Quiver loading** (2026-12-18). Run `python3 tools/audio/launcher_sounds.py` to rebuild the ten mono
samples from the game's recordings and synthesized pressure, motor and metal resonance. The Rocket uses `mule_launch`,
the Quiver uses the short `quiver_launch` per missile, and `sam_launch` has a delayed second stage and a falling whistle.
Each launch takes one voice before attachments. The shared `rocket_fire` recording stays available for other weapons.

The four-tube Quiver opens with `quiver_release`. Each `quiver_guide` slide precedes a separate stop, in order
`quiver_seat_1`, `quiver_seat_2`, `quiver_seat_3` and `quiver_seat_4`. The six-tube pod cycles through the same stops.
`QUIVER_PUSH` drives both the contacts and the model. The arming lever finishes with `quiver_latch`.

**Rocket, Autocannon, Judge and Kiln reloads** (2026-12-12). These are ElevenLabs Sound Generation takes layered, pitched and
trimmed per action, encoded as mono 44.1 kHz MP3 at 160 kbit/s in `sfx/guns/`. Each action follows reload progress so speed
boosts move the cues with the hands. The catalog sets the gain from the loudest 50 ms of each finished file.

- The Rocket plays `rocket_open`, `rocket_slide` and `rocket_lock`. The twin rack plays the slide twice before the latch closes.
- The Autocannon plays `autocannon_out`, `autocannon_seat` and `autocannon_rack`. The last clip has two impacts 0.15 s apart.
- The Judge plays `judge_open`, `judge_brass`, `judge_load`, `judge_shut` and `judge_cock`. The loose brass sits below the closing snap.
- The Kiln plays `kiln_vent`, `kiln_tank` and `kiln_valve`. The air release trails the valve turn and fades under the next movement.

**Recorded weapon reload foley** (2026-11-23, `reloadSounds.zip` + Awl/Billhook/Gimlet/Deuce recordings, owner's recordings; all mixed to mono at 44.1 kHz, trimmed of dead air with short fade-out, peak-normalised under -1 dB, and encoded at 160 kbit/s in `sfx/guns/`, levelled on the `foley` mix at ~0.125–0.13 to match synth reload foley): `shotgun_shell_in` (0.115, used for shell-by-shell loading on the pump shotgun and Billhook, while the pump shotgun's empty-reload rack reuses `pump_rack_back` and `pump_rack_forward`), `billhook_bolt_release` (0.13, Billhook bolt operation / release), `gimlet_mag_out`, `gimlet_mag_in`, `gimlet_rack_bolt`, `gimlet_bolt_release` (0.13, Gimlet bolt-release paddle drop on empty reload), `harrow_mag_out`, `harrow_mag_in`, `harrow_rack_bolt` (Harrow reload), `awl_mag_out`, `awl_mag_in`, `awl_bolt_open`, `awl_bolt_close` (Awl reload and bolt cycle), and `deuce_open`, `deuce_shell_in`, `deuce_close` (Deuce break-open, shell insertion, and close).

**Ultramag reload foley** (2026-12-01, the owner's five recordings, four WAV inside `.mp3` names and one `.wav`; each averaged to mono at 44.1 kHz, the lead-in cut to the first sound (0 to 11.5 ms), cosine-faded at the end, peaks to -1 dB, 160 kbit/s in `sfx/guns/`), all on the `foley` mix with the reload foley above: `ultramag_mag_release` (magazine release button, 0.246 s, loudness 0.254, level 0.125), `ultramag_mag_out` (magazine pulled, 0.409 s, 0.207, 0.125), `ultramag_mag_insert` (magazine going in, 0.215 s, 0.181, 0.125), `ultramag_mag_in` (magazine clicking home, 0.250 s, 0.225, 0.125) and `ultramag_slide_drop` (slide dropping off the slide stop, 0.212 s, 0.435, 0.13, like the other bolt releases). They replace the synth `reload_mag_out` / `reload_mag_in` / `reload_bolt` on the Ultramag (`WEAPONS.ultramag.reloadFoley` in `src/weapons/data.ts`), timed to its clip (`viewmodels/models/ultramag.ts`): from empty (1.3 s) release 0.02, out 0.05 (the mag starts down at 0.05), insert 0.34, click-in 0.45 (its loud part, 50 to 90 ms in, lands on the seat at 0.505), slide drop 0.80 (its click on the slide stop, its slam as the slide runs home by 0.91). A tactical reload (round chambered, scale 0.78) plays release 0.025, out 0.06, insert 0.43, click-in 0.57 (seat at 0.64) and no slide drop. Akimbo and the riot shield play the same cues over their own reload time; other players hear the full list through the Watcher like every gun's reload foley. Test: `src/weapons/ultramagReload.test.ts`.

**Harrow 2.0's sounds** (2026-12-03, the owner's seven files, 44.1 kHz stereo MP3; each averaged to mono, the lead-in cut to 1 ms before
the first sound (50 to 77 ms), a cosine fade at the end, peaks to -1.2 dB, 160 kbit/s in `sfx/guns/`). `harrow2_shot` (`harrow2Shot.mp3`,
1.46 s, loudness 0.327, -19.7 LUFS) replaces `harrow_shot` on the Harrow at the old one's 0.33 on the `gun` ladder (`send` 0.2); the short
barrel's concussive shot is the same id at pitch 1.09, volume 1.15. `harrow2_suppressed_shot` (`harrow2SuppressedShot.mp3`, 0.97 s, loudness
0.373, -18.2 LUFS: the owner's file was clipped hotter than the bare one, +0.8 against +0.4 dBFS) replaces the borrowed `awl50_suppressed_shot`
on the suppressor (`harrowCan`, on any barrel) and the SD barrel (`harrowSd`) at 0.245 (`send` 0.08; 0.195 until 2026-12-03, when the owner
found it too quiet and it went up 2.0 dB): 2.6 dB under the bare shot on the loudest-50 ms meter and 2.2 LU integrated (-21.8 against -19.6
LUFS as played; peaks -4.9 and -1.4 dBFS before the mix). The other cans sit 2.4 dB (pump) to 3.9 dB (Ultramag) under their bare shots on the same ladder (SMG 3.4, Gimlet 3.7, Awl 3.6, .50 Awl 3.2). The reload, all on `foley`:
`harrow2_bolt_open` (cocking handle pulled back, 0.18 s, loudness 0.248, 0.125), `harrow2_bolt_lock` (flicked up into the notch, 0.27 s,
0.175, 0.125), `harrow2_mag_out` (0.57 s, 0.242, 0.125), `harrow2_mag_in` (0.34 s, 0.209, 0.125) and `harrow2_bolt_slap` (handle slapped
down, bolt home, 0.55 s, 0.228, 0.13 like the bolt releases). Cues (`WEAPONS.harrow` in `weapons/data.ts`, fractions of the reload) put each
file's loudest part on its motion in `viewmodels/models/harrow.ts`: from empty (1.35 s) open 0.066 (its slam 100 ms in lands as the handle
hits the back at 0.14), lock 0.136 (60 ms in, into the notch at 0.18), mag out 0.224 (its release click 35 ms in on the mag starting down
at 0.25), mag in 0.586 (70 ms in, on the seat at 0.638), slap 0.774 (60 ms in, on the slap at 0.818). Tactical (scale 0.78, 1.053 s):
mag out 0.047 (click on 0.08), mag in 0.529 (seat at 0.595). Other players hear the same cues scaled to the shooter's reload
(`watch.ts`). `harrow_shot`, `harrow_mag_out`, `harrow_mag_in` and `harrow_rack_bolt` stay in the catalog; the Shear still reloads with the
last three. Test: `src/weapons/harrow2.test.ts`.

**Harrow 2.0's shots, replaced** (2026-12-03, the owner's `harrowBeefierShot.mp3` and `harrowBeefierSuppressed.mp3`, "slight changes to the
harrow sound": 1.52 s and 1.02 s, 44.1 kHz stereo 320 kbit/s MP3, peaks -4.4 dBFS). Each averaged to mono, the lead-in cut to 1 ms before the
first sound (52.9 and 50.4 ms of it), +3.3 dB to a -1.2 dBFS mono peak, a 0.2 s cosine fade at the end, 160 kbit/s mono in `sfx/guns/`
(1.46 s and 0.97 s, -1.6 and -1.8 dBFS after encoding). The game's meter reads `harrow2_shot` at 0.233 (old file 0.327) and
`harrow2_suppressed_shot` at 0.271 (old 0.373): the new takes are fuller and less spiky, so their loudest 50 ms is lower for the same peak.
The catalog `loudness` is now each file's measurement with the ladder levels left at 0.33 and 0.245, so on the game's meter both play exactly
where they did (the can still 2.6 dB under the bare shot, both far over the reload foley at 0.125). Because the body is fuller, the same
level is louder on longer meters as played: bare -12.0 against -14.4 LUFS on the loudest 400 ms and -15.4 against -19.6 integrated,
suppressed -15.6 against -17.9 and -19.6 against -21.9. The short barrel's concussive shot (same id at pitch 1.09, volume 1.15) changes with
it. Not yet heard in game.

**The Tacker's own shots** (2026-12-03, the owner's `tackerShot.mp3` and `tackerSuppressed.mp3`, 0.91 s 44.1 kHz stereo 320 kbit/s MP3;
each averaged to mono, the lead-in cut to 1 ms before the first sound (51.9 and 50.8 ms of it), a 60 ms cosine fade at the end, peaks to
-1.2 dBFS, 160 kbit/s mono in `sfx/guns/`, 0.863 s each). They replace the borrowed `smg_shot` at pitch 1.28 and `smg_suppressed_shot` at
1.24 and play at the owner's pitch (the `gun` mix's 2.5% jitter only). `tacker_shot` (loudness 0.248, -22.0 LUFS in the file) sits at 0.26
on the `gun` ladder, where the old pitched SMG shot at volume 0.92 landed, so one round is as loud as before. `tacker_suppressed_shot`
(loudness 0.227, -21.2 LUFS in the file) sits at the SMG can's 0.19 with its `send` 0.08: 2.7 dB under the bare shot on the loudest-50 ms
meter, 1.1 LU integrated as played (-22.7 against -21.6 LUFS; the owner's suppressed take has a longer, fuller body). The suppressor
(`tackerCan`) takes it; the shredder needles (`tackerNeedle`) keep their layers over the new shot: the shot 6% higher with `bodkin_shot`
under it, and behind the can the suppressed shot 6% higher with the `bullet_flyby` hiss.
Rapid fire is the SMG's rule, kept: four voices of an id, the next shot retriggers the oldest with a 4 ms fade, one start a frame. Each
round rings 192 ms at 1,250 rpm, 137 ms with the needles (1,750), 96 ms akimbo (2,500) and 69 ms akimbo with needles (3,500). Mixed offline
the engine's way (`trimFor`, the voice rule, the ladder gains), a 1,250 rpm stream peaks 4.3 dB over one round (akimbo 4.8) and reads
0.37 on the loudness meter, against 0.33 for the old Tacker's stream and 0.48 for the Shear's at 1,800; its peak is 2.9 dB under the old
Tacker stream's and 3.8 dB under one SMG round's, so it asks no more of the limiter than before. One start a frame stays (`perFrame` 1):
at 30 fps the akimbo needles land two rounds in a frame, and two would start two identical copies on one sample (+6 dB, the stream at
0.86); one drops the second and the stream stays at 0.38. Other players hear both through the Watcher, which builds the shooter's gun
from its fitted mods (`watch.ts`; `tools/scripts/coop-fx-matrix.mjs` cases `tacker`, `tacker-suppressed`, `tacker-needle`).

**The Tacker's shots, replaced** (2026-12-04, the owner's `tackerShotNew.mp3` and `tackerSuppressedNew.mp3`). Both 1.04 s 44.1 kHz
stereo 320 kbit/s MP3s (left and right 0.99 alike), about 10 dB quieter than the first takes (peaks -11.0 and -13.2 dBFS, -32.0 and
-31.3 LUFS), silent for the first 50 ms. Rendered the first takes' way: averaged to mono, the lead-in cut to 1 ms before the first
sound (49.3 and 49.7 ms cut), a 60 ms cosine fade at the end, +9.9 and +12.8 dB to a -1.2 dBFS peak, 160 kbit/s mono, 0.99 s each.
The audio report measures them at 0.228 (bare, -25.5 LUFS in the file) and 0.238 (suppressed, -22.8 LUFS) on the loudest-50 ms
meter, against the old files' 0.248 and 0.227, so the rows' loudness went from 0.2481 to 0.2276 and from 0.2267 to 0.2384 with the
ladder levels (0.26, 0.19) left alone: one round lands exactly where it did, still 2.7 dB under bare through the can, and 6.3 dB and
3.6 dB over the Tacker's reload foley (`reload_mag_out`/`_in` 0.126, `gimlet_rack_bolt` 0.125 as played). Mixed offline the engine's
way (1,250 rpm, four voices, 4 ms retrigger fade) as played: the bare stream reads -9.1 LUFS against -9.0 before (loudest 50 ms 0.31
against 0.34), the suppressed stream -10.8 against -11.7 (0.24 against 0.26), with stream peaks 0.15 and 1.35 dB lower. A lone round
let ring to the end reads lower integrated (bare -24.4 against -21.6 LUFS, suppressed -24.8 against -22.8): the new takes' tails die
away faster; the crack itself is matched. Not yet heard in game.

**The Tacker's magazine** (2026-12-04, the owner's `tackerRemoveMag.mp3` and `tackerInsertMag.mp3`). Both 44.1 kHz stereo 320 kbit/s
MP3s (0.39 and 0.29 s, left and right 0.99 and 0.98 alike), silent for the first 52 and 54 ms, 13 dB apart as delivered: the remove
quiet (peak -9.5 dBFS, loudest 50 ms 0.054 averaged to mono), the insert loud (peak -2.2 dBFS, 0.240). Each averaged to mono, the
lead-in cut to 1 ms before the first sound, peaks to -1.2 dBFS (+8.4 and +1.1 dB), a cosine fade at the end (30 and 12 ms; the insert
recording stops 10 ms after its clunk), 160 kbit/s mono in `sfx/guns/`. The insert is then cut in two at 190 ms, at the quiet gap
before the clunk: `tacker_mag_insert` (the mag sliding into the grip, 0.190 s, a 5 ms fade-out; first knock 52 ms in) and
`tacker_mag_in` (the seat clunk, 0.044 s, a 1 ms fade-in; the clunk 5 ms in), so each lands on its own moment of the clip at any
reload speed (akimbo doubles it, the magwell and fire-rate boosts shorten it). They replace the synth `reload_mag_out` /
`reload_mag_in` on the Tacker only (`WEAPONS.tacker.reloadFoley`); the charging handle stays `gimlet_rack_bolt`. On the `foley`
mix, levelled to what they replace as played (the audio report: loudest 50 ms x the row's gain): `reload_mag_out` and
`reload_mag_in` played at 0.126, so `tacker_mag_out` is level 0.126 at loudness 0.1355 and `tacker_mag_in` 0.126 at 0.2597; the
slide-in keeps the gain it shares with the clunk in the recording (level 0.096 at 0.198). As delivered that is the quiet remove
raised 7.4 dB and the loud insert lowered 5.6 dB. The shot (0.26) stays 6.3 dB over them, and they sit level with the charging
handle (`gimlet_rack_bolt` 0.125 as played). Cues on the clip (`viewmodels/models/tacker.ts`, 1.0 s): from empty out 0.05 (the mag
starts down at 0.05), insert 0.288 (its first knock as the mag enters the grip at 0.34), clunk 0.475 (on the seat at 0.48),
charging handle 0.76; tactical (0.78 s) out 0.06, insert 0.353 (enters at 0.42), clunk 0.594 (seats at 0.60), no charging handle.
Akimbo and the riot shield play the same cues over their own reload time; other players hear them through the Watcher, which plays
`reloadFoley` / `tacticalReload.foley` of the shooter's modded gun like every gun's (`watch.ts`). Test:
`src/weapons/tackerReload.test.ts`.

**The SPRIG's sounds** (2026-12-11). Mono 44.1 kHz, 160 kbit/s in `sfx/guns/`.
- `sprig_shot` (0.41 s) layers the original blast at 1.135× speed with the owner's Ultramag recording at 1.44×
  starting 36 ms in. Two short synthesized tones reinforce the attack. A slice of `sprig_slide_rack` at 1.09×
  adds a metallic accent about 50 ms in. Peak 0.747 at 48 kHz, meter 0.3293.
- `sprig_shot_auto` uses the same attack, with a cosine fade from 120 to 180 ms. Meter 0.3293.
  The Auto Sear plays it at volume 0.8 with pitch jitter 0.06.
- `sprig_suppressed_shot`: 0.60 s, a 100 ms fade, +4.1 dB. Meter 0.3641. The suppressor's (`sprigCan`), in both modes.
- `sprig_mag_out`: 0.207 s, a 15 ms fade, +14.1 dB: the release click (15 ms in), a second click (32 ms), the magazine leaving
  (81 ms) and its loudest scrape (172 ms). Meter 0.1065.
- `sprig_mag_insert` and `sprig_mag_in`: the mag-in recording is a click, 22 ms of digital silence, then the slide in and the seat;
  cut in two at the gap at one gain (+23.0 dB): `sprig_mag_insert` the click (0.041 s, loudest 20 ms in: the magazine meeting the
  well), `sprig_mag_in` the slide and the seat (0.173 s from 114 ms of the file, a 1 ms fade-in; the seat 157 ms in, where the
  recording ends, so only a 4 ms fade). Meters 0.1342 and 0.1644.
- `sprig_slide_rack`: 0.45 s, an 80 ms fade, +11.6 dB. Inside it: the hand's grab 27 ms, **the pull starts 84 ms**, the slide at the
  rear stop 111 ms, let go 113 ms, running forward from 127 ms, **the slam home 154 ms** (loudest 168 ms). Meter 0.2725.

The mix targets are 0.405 for semi, 0.34 for auto, 0.14 suppressed and 0.125 for reloads (0.13 rack).
Both unsuppressed samples sustain the body of the shot with up to 2.9 dB of extra gain from 37 to 95 ms.
Room sends are 0.19 for semi and 0.145 for auto to keep the reverb tail level. Suppressed stays at 0.08.
The 180 ms auto cut limits overlap to four voices at 20 rounds per second.

Single shots through the core room with no pitch jitter, measured in stereo dBFS RMS after the limiter.

| Shot | First 40 ms | 40–150 ms | First 400 ms | 400–800 ms |
|---|---|---|---|---|
| SPRIG | -8.0 | -16.2 | -16.2 | -30.4 |
| Rivet | -13.6 | -14.6 | -17.9 | -31.1 |

The reload as heard sits where the Ultramag's did (loudest 46 ms: mag out -20.2 against -18.7, the rack -18.4 against the slide
drop's -18.3, the seat -18.3 against -18.8).

Cues on the reload (`WEAPONS.sprig.reloadFoley`, fractions of 1.15 s, each placing its own moment on the clip's): `sprig_mag_out`
0.017 (the release click on the thumb's press at 0.03), `sprig_mag_in` 0.3635 (the seat at 0.50), `sprig_mag_insert` 0.3826 (the click
as the magazine meets the well at 0.40), `sprig_slide_rack` 0.667 (the pull at 0.74, the slam home at 0.80). The rack's pull to slam is
70 ms in the recording and 69 ms on the clip, so both land. Tactical (`tacticalReload`, 0.78 of the time): out 0.0183 (release
0.035), in 0.455 (seat 0.63), insert 0.4777 (meets the well 0.50), no rack. No release-button sound of its own: the mag-out
recording starts with the click. Test: `src/weapons/sprigReload.test.ts`.

**The Deuce's newer shot** (2026-11-17): `dbshotgun_shot` took the owner's `newDBShotgunSound.mp3` (2 s of 16-bit 40 kHz stereo WAV inside
an `.mp3` name), same id and file: mixed to mono at 44.1 kHz, the first 15 ms cut (a low scrap ahead of the blast, which now starts
within 5 ms) under a 2 ms fade-in, faded out from 0.85 s and cut at 1.2 s, peaks at -1 dB, 160 kbit/s. Loudness 0.342 (the old file's
0.234), at 0.24 on the ladder: over the pump's 0.234 and the Thresher's 0.204, and the two-barrel pair (the same 22 ms echo at 0.95
pitch, unchanged) peaks no hotter than the old shot's pair did. The paragraph below is the first shot's history.

**The new guns' shots** (2026-11-15, the owner's own recordings, weapons-update plan section 8). `dbshotgun_shot` is one
barrel of the Deuce, the double-barrel on key 2, at 0.25 on the ladder (just over the pump's 0.234; loudness 0.234). Right
click fires both barrels: `Weapons` plays it once and again 22 ms later at 0.95 pitch, so it is two triggers pulled together
and not one louder shot; `perFrame` 2 lets the second through. `ultramag_shot` is the Ultramag on key 6. Both were WAV inside
an `.mp3` name: mixed to mono, resampled to 44.1 kHz, the first 39 and 67 ms of dead air cut, faded out by 0.9 s and encoded at
160 kbit/s as the other gun files. On 2026-11-16 the Ultramag took the owner's newer shot (`NEWULTRAMAG.mp3`, 2 s of 16-bit 40 kHz
stereo WAV inside an `.mp3` name), same id and file: mixed to mono at 44.1 kHz, the first 24 ms cut (a faint scrap and a pre-click
ahead of the blast, which now starts within 2 ms) under a 2 ms fade-in, faded out from 0.7 s and cut at 1.1 s, peaks at -1 dB,
160 kbit/s. `gunHeavy` at 0.39 on the ladder (loudness 0.34; lifted with the rest of the non-autocannon gun ladder to punch beside `autocannon_blast`'s 0.43): the hardest-hitting pistol, over the Rivet's 0.27 and the
Autoraffica's 0.18, under the shotguns (the Thresher's 0.37, the pump's 0.41, the Deuce's 0.41). The owner's
`silencedAutoMag.mp3` became `ultramag_suppressed_shot`, its shot with the suppressor mod (2026-11-16): 1 s of 16-bit 40 kHz
stereo WAV inside an `.mp3` name, mixed to mono at 44.1 kHz, the first 97 ms of silence cut under a 1 ms fade-in, faded out from
0.55 s and cut at 0.8 s, peaks at -1 dB, 160 kbit/s. On the `gun` mix at 0.25 on the ladder (loudness 0.198), about 3.9 dB under
the bare shot with `send` 0.08, as the other cans. With the Hyper Mag Rebarrel (`ultramagHyper`), the Ultra Mag fires `ultramag_hyper_shot`
(`guns/ultramag_hyper_shot.mp3`; on 2026-12-02 it took the owner's improved shot, `hyperMag_shotImproved.mp3`, a real 320 kbit/s
44.1 kHz stereo MP3 of 2.85 s, replacing the first one made from `ultra_heavy_magnum_50_cal_shot__4_.mp3` (2.84 s, loudness 0.2995):
mixed to mono, the first 50 ms of silence cut under a 1 ms fade-in so the blast starts within 5 ms, the tail kept to 2.8 s with a
fade-out from 2.4 s, peaks at -1 dB, 160 kbit/s; 2.75 s long, measured loudness 0.3695): `gunHeavy` at 0.46 on the ladder (`send` 0.36, `duck` [0.28, 0.4]),
standing alongside `awl50_shot` (0.45) and `howitzer_shot` (0.48). `rivet_suppressed_shot` reuses the suppressed 9 mm pistol recording (`guns/autoraffica_shot.mp3`) at 0.19 on the `gun` mix with `send` 0.08 for the Rivet's suppressor mod (`rivetCan`). The Deuce's break-open
reload uses `revolver_open`, `reload_shell_in` twice and `revolver_close`; the Ultramag's is the magazine foley.

**The Stakegun's and the Raufoss round's** (2026-11-15, the owner's own recordings, weapons-update plan section 4; all four
were WAV inside an `.mp3` name, mixed to mono at 44.1 kHz and encoded at 160 kbit/s as the gun files). `stakegun_shot`
replaces the synthesized `stake_fire` (kept in the catalog): 0.24 on the ladder, the `gun` mix it had (loudness 0.191).
`stakegun_string` is the string drawn back, on the foley mix at the pump's level (0.054; loudness 0.072): its 0.30 to 0.89 s,
the creak building to the latch, sped to 1.25 with its pitch kept (0.47 s), so cued 0.04 s after a shot its click lands on
the ram coming home at 0.46 s, and at 0.6 of a reload on the lever's rack. `stake_beep` is an exploding bolt's countdown,
one beep a cue (0.15 s of tone, lifted 24 dB), 3D on `enemyFx` at 0.08 (loudness 0.373), four voices, played four times,
quickening, each 0.06 higher. `raufoss_detonation` is a Raufoss round bursting, `blastSmall` at 0.1 (loudness 0.133), its
first 0.75 s faded out; at the Piledriver's eight a second it is held to three voices and one start a frame.

**The suppressed SMG** (2026-11-15, the owner's `suppressor (1).mp3`, weapons-update plan section 10). `smg_suppressed_shot` is the
SMG's shot while the Crucible shop's suppressor is fitted (`weapons/mods.ts` patches the SMG's `sounds`). It was a 1 s stereo WAV at
40 kHz inside an `.mp3` name, with no lead-in to cut (the report starts on the first sample): mixed to mono at 44.1 kHz, peaks to
-1 dB, faded out from 0.6 s and cut at 0.9 s, 160 kbit/s. On the `gun` mix at 0.11 on the ladder (loudness 0.17), about 2 dB under the
bare SMG's 0.143, with less of it in the reverb (`send` 0.08 for the mix's 0.15).

**The Gimlet's shots** (2026-11-15, the owner's `m4Shot.mp3` and `suppressedM4Shot.mp3`, weapons-update plan section 11).
`gimlet_shot` is the carbine bare, `gimlet_suppressed_shot` through its can (the `gimletCan` mod, fitted as it is issued; the
SMG's suppressor keeps `smg_suppressed_shot`). Both were 1 s stereo WAV at 40 kHz inside an `.mp3` name: mixed to mono at
44.1 kHz, the lead-in cut (97 and 11 ms), faded out from 0.6 s and cut at 0.9 s, 160 kbit/s. `gimlet_shot` is on the `gun` mix
at 0.155 on the ladder (loudness 0.206 for the first file; remeasured 2026-12-03 below), between the SMG's 0.143 and the Harrow's 0.165; `gimlet_suppressed_shot` at 0.115
(loudness 0.118), about 2 dB under the bare SMG with `send` 0.08, as the suppressed SMG. `launcher_thump` was its original under-barrel
launcher's shot (the owner's `glShot.mp3`, a real 192 kbit/s stereo MP3): mixed to mono, the first 49 ms of lead-in cut, faded out
from 0.5 s and cut at 0.7 s, peaks under -1 dB, 160 kbit/s. On the `gun` mix at 0.19 on the ladder (loudness 0.27), over the bare
Gimlet's 0.155 and under the shotguns' 0.2 to 0.25: one heavy round where the rifle is many light ones.

**Gimlet M203** (2026-12-18). Four ElevenLabs samples in `sfx/guns`, mono 44.1 kHz at 160 kbit/s.
`m203_launch` plays on the gun mix (0.36). The reload opens the tube with `m203_open` (0.13), slides the round in
with `m203_seat` (0.10) and pulls the barrel home with `m203_lock` (0.135). All three use the foley mix.
The insertion has a soft slide and one muted stop 221 ms into the sample, aligned with the end of the hand push.

**The Flail's sounds** (2026-12-18). The draw uses `weapon_draw_heavy` and the shot uses the owner's `flail_shot`
(`flailShot.mp3` on 2026-11-27, replaced by `flail2Sound.wav` on 2026-12-03). The reload uses seven ElevenLabs
samples for the cover, belt and box, plus two charging cues layered from the owner's recordings.
**Piledriver reload.** Both boxes use three seconds and the same sample cues on the local and co-op clocks.
`piledriver_cover_open` releases the latch. The glove gathers the old links with `piledriver_belt_out` only if rounds remain.
`piledriver_box_out`, `piledriver_box_lift` and `piledriver_box_in` follow the swap. The belt settles with
`piledriver_belt_in` and the lid locks with `piledriver_cover_close`. The rear and front stops in
`piledriver_charge_back` and `piledriver_charge_forward` land 130 and 120 ms into the recordings.
`piledriverReload` leads those contacts by that much at base speed. All nine are mono 44.1 kHz samples in the foley mix.
The HMG report and heavy draw are unchanged.


`flail_cover_open` releases the latch. Only a partial reload plays `flail_belt_out` as the left hand gathers the loose links.
`flail_box_out`, `flail_box_lift` and `flail_box_in` follow the box swap. The links in `flail_belt_in` settle on the tray
just before `flail_cover_close`. The two recordings line up separately for the pull and release, at their original pitch.
`flail_charge_back` starts at 79.8% and hits the rear stop 129 ms later. `flail_charge_forward` starts at 85.6%
and hits home 121 ms later. The return plays at 0.302 on the foley mix, about 2.4 dB above the pull at 0.228.
Both reloads take 2.8 s with the standard box and 3.1 s with the large box. The local player and co-op observers
use the same cue fractions from `flailReload` in `weapons/data.ts`.

**The autocannon's new shot** (2026-12-03, the owner's `autocannonNewShot.wav`). `autocannon_boom` (`guns/autocannon_boom.mp3`)
replaces `autocannon_blast` on the autocannon (`WEAPONS.autocannon.sounds`); other players hear it from the same row through the
Watcher. `autocannon_blast` stays in the catalog for the thermobaric rocket's crack (pitch 0.72). The source was a 4.01 s 44.1 kHz
stereo 16-bit WAV, clipped flat at 0 dBFS for its first 0.7 s, with 4 ms of lead-in. Made: the 4 ms cut, the two channels averaged
to mono (the mono sum peaks at -3 dB, as they are partly out of phase), +2 dB to peak at -1 dB, a cosine fade-out from 2.2 s and
cut at 3.0 s (the tail is down at -27 dB there), 160 kbit/s. The audio report (the game's own decode and `analyze.ts` `loudness`)
measures its loudest 50 ms at 0.568 (the old `autocannon_blast` at 0.260, as its row says), so the row is loudness 0.568 at the same
0.43 on the `gun` ladder (`send` 0.22): its loudest moment lands as loud as the old shot's. It is a long blast where the old one was a
sharp crack, so integrated it is louder: -9.8 LUFS against -22.1 in the files, about 5.5 LU over the old shot as played. The report
also finds it clipped (1,845 samples at full scale: the owner's file is clipped flat for its first 0.7 s) and an attack of 61 ms. The gun mix's four voices hold it at the 0.45 s refire.

**The Gimlet's bare shot, replaced** (2026-12-03, the owner's `gimletNewShot.wav`, a bare unsuppressed recording). A 0.93 s 44.1 kHz
stereo WAV that starts on the first sample (no lead-in to cut) and is already down at -45 dB by 0.7 s, so the tail is kept whole: mixed
to mono, +3.5 dB (mono peak -2.6 dB, as the old file's -2.5), a 0.15 s fade-out from 0.78 s over the last of the room noise, 160 kbit/s,
0.929 s long. Its measured loudness is 0.164 against the old file's 0.206 (its two channels partly cancel in the mono sum), so the catalog
row's loudness went from 0.206 to 0.164 with its ladder level left alone, so the played level is the same, and
`gimlet_suppressed_shot` is unchanged here (loudness 0.118; changed in its own entry below).

**The Gimlet's suppressed shot, replaced** (2026-12-03, the owner's `gimletSuppressedNew.mp3`). Really a 320 kbit/s stereo MP3, 0.94 s, silent
for the first 50 ms: mixed to mono at 44.1 kHz, the first 40 ms cut (10 ms of lead-in kept), +5.2 dB (mono peak -3.3 dB, as the old
file's -3.4), a 0.15 s fade-out from 0.7 s over the last of the room noise, 160 kbit/s, 0.90 s long. Its measured loudness is 0.204
against the old file's 0.118 (the new recording is much louder in the 50 ms window), so the catalog row's loudness went from 0.118 to
0.204 with its ladder level left alone, so the played level is unchanged: on the ladder it sits 0.32 against 0.21 under the bare shot, about 3.7 dB.

**The Awl's shots** (2026-11-16, the owner's `scoutShot.mp3` and `scoutSuppressedShot.mp3`). `awl_shot` replaces the stand-in
`harrow_shot` at pitch 0.88, `awl_suppressed_shot` (the `awlCan` mod) the stand-in `gimlet_suppressed_shot` at 0.8; both play at
pitch 1. `scoutShot` was a 1 s stereo WAV at 40 kHz inside an `.mp3` name, `scoutSuppressedShot` a real 192 kbit/s stereo MP3 that
starts on the report: mixed to mono at 44.1 kHz, the bare one's 97 ms of lead-in cut, faded out from 0.6 s and cut at 0.9 s, peaks
to -1 dB, 160 kbit/s. `awl_shot` is on the `gun` mix at 0.21 on the ladder (loudness 0.24), a sniper's crack over the Harrow's
0.165 and under the Sabot's 0.246, with more of the room (`send` 0.26); `awl_suppressed_shot` at 0.155 (loudness 0.461), about
2.6 dB under, as the Gimlet's can is, with `send` 0.08. On 2026-11-23 the suppressed .50 Cal Awl (`awl50` + `awlCan`) moved to
`awl50silence.mp3` (`guns/awl50_suppressed_shot.mp3`, 40 kHz stereo WAV mixed to mono 44.1 kHz 160 kbps MP3, 138 ms lead-in cut,
faded out 1.05–1.312 s, measured loudness 0.18), on the `gun` mix (0.21 then, 0.31 later, 0.18 since the 2026-12-03 take below; `send` 0.1) — fuller than `awl_suppressed_shot` while
clearly quieter than unsuppressed `awl50_shot`. On 2026-11-23 unsuppressed `awl50_shot` also moved to the owner's own recording
(`50_cal_shot__3_.mp3`, `guns/awl50_shot.mp3`, 40 kHz stereo WAV mixed to mono 44.1 kHz 160 kbps MP3, faded out 1.55–1.88 s,
measured loudness 0.314), on `gunHeavy` at 0.45 (`send` 0.36, `duck` [0.22, 0.35]).
On 2026-12-03 `awl50_shot` moved to the owner's re-recorded shot (`awl50NewShot.mp3`, a real 320 kbit/s 44.1 kHz stereo MP3 of
4.02 s, clipped at +0.2 dBFS, -11.1 LUFS): averaged to mono at 44.1 kHz, 48 ms of lead-in cut (the first sound is at 50 ms) with a 1 ms
fade-in, faded out 2.0–2.6 s (the tail is near -33 dB there), 160 kbit/s, 2.64 s long. Levelled by -11.2 dB to the old take's
integrated loudness: -22.3 LUFS before and after (peak -2.1 dBFS old, -8.4 dBFS new). The new take is squashed and rings longer, so at
equal LUFS its loudest 400 ms reads about 2.3 LU under the old one's (-17.7 against -15.4 LUFS momentary) and its loudest 50 ms
(`loudness` in `analyze.ts`) 0.135 against 0.314. The catalog keeps 0.45 on the ladder over the old file's 0.314 on purpose, so the
shot plays at exactly the old integrated level; dividing by 0.135 would play it about 7 dB hotter. Not yet heard in game.
On 2026-12-03 `awl50_suppressed_shot` also moved to the owner's re-recorded take (`awl50SuppressedNewShot.mp3`, a real 320 kbit/s
44.1 kHz stereo MP3 of 4.02 s, clipped at +0.4 dBFS, -17.8 LUFS), processed the same way: averaged to mono at 44.1 kHz, 48 ms of
lead-in cut (first sound at 50 ms) with a 1 ms fade-in, faded out 2.0–2.6 s, 160 kbit/s, 2.64 s long. Levelled by -5.6 dB to the old
take's -24.3 LUFS (peak -2.0 dBFS old, -2.9 dBFS new; loudest 50 ms 0.180 both; loudest 400 ms -17.7 LUFS momentary against the old
take's -19.6). At the old level 0.31 it would have played louder than the new bare shot on the punch meters (loudest 400 ms 2.1 LU
over it), so its ladder level drops from 0.31 to 0.18 (`gun` mix, `send` 0.1 kept). As played it now sits under bare `awl50_shot`
by 2.6 LU on the loudest 400 ms (-17.7 against -15.1 LUFS, the old pair's gap), 5.1 LU integrated (-24.3 against -19.2) and 0.6 dB
on the loudest 50 ms (0.18 against 0.193; the bare take is squashed, so that meter reads it low). Not yet heard in game.
**Correction (2026-12-03, after the owner's playtest: both new .50 shots "super quiet", the bolt louder than them).** The two
entries above were wrong. The game sets a shot's level by `level / loudness` against the loudest-50 ms meter (`loudness` in
`analyze.ts`), not by LUFS: turning the files down 11.2 and 5.6 dB to the old takes' LUFS while keeping the old divisors (0.314, 0.18)
played bare `awl50_shot` at 0.155 effective (mix volume x level / loudness x the file's own meter), 3.7 dB under the plain `awl_shot`
(0.235), and the suppressed one at 0.111. Both are now rendered again from the owner's originals at full level: the same 48 ms
lead-in cut, 1 ms fade-in and 2.0–2.6 s fade-out, mono 44.1 kHz 160 kbit/s, 2.64 s, the same -4.3 dB on both so the clipped tops
come down to a -1.5 dBFS peak with no clipping (bare -15.4 LUFS, suppressed -23.0 LUFS in the file). Each catalog `loudness` is now
the file's real measurement: `awl50_shot` 0.299 at 0.47 on the `gunHeavy` ladder (over the Ultramag hyper shot's 0.46 and the
Sabot's 0.44, under the howitzer's 0.48), `awl50_suppressed_shot` 0.209 at 0.40 on the `gun` ladder. Effective level as played:

| Sound | Mix (volume) | Level | Loudness (catalog) | File meter | Effective | vs bare .50 |
|---|---|---|---|---|---|---|
| `awl50_shot` | gunHeavy 0.8 | 0.47 | 0.299 | 0.299 | 0.376 | 0 dB |
| `awl50_suppressed_shot` | gun 0.62 | 0.40 | 0.209 | 0.209 | 0.248 | -3.6 dB |
| `sabot_shot` (the one before 2026-12-31) | gunHeavy 0.8 | 0.44 | 0.219 | 0.219 | 0.352 | -0.6 dB |
| `ultramag_hyper_shot` | gunHeavy 0.8 | 0.46 | 0.3695 | 0.3695 | 0.368 | -0.2 dB |
| `howitzer_shot` | gunHeavy 0.8 | 0.48 | 0.378 | 0.507 | 0.515 | +2.7 dB |
| `awl_shot` | gun 0.62 | 0.38 | 0.24 | 0.239 | 0.235 | -4.1 dB |
| `awl_suppressed_shot` | gun 0.62 | 0.25 | 0.461 | 0.459 | 0.154 | -7.7 dB |
| `awl_bolt_open` / `_close`, `awl_mag_out` / `_in` | foley 0.42 | 0.125 | 0.288 / 0.263 / 0.237 / 0.195 | same | 0.052 | -17.1 dB |

(The howitzer's file measures 0.507 against its catalog 0.378, so it plays 2.6 dB over its ladder place; left as it was.) In the
browser (Crucible, own Vite, music and the ambience bed off, the real Awl fired three times per fit, a tap after the limiter and
clipper, loudest 50 ms RMS heard): `awl50` -6.5 dB, `awl50` + `awlCan` -8.8 dB (-4.7 and -7.8 before the limiter: 3.1 dB apart),
plain Awl -11.8 dB, `awlCan` -13.7 dB, the bolt cues alone -21.4 to -22.3 dB, a whole reload's loudest 50 ms -19.9 to -20.5 dB.
The bare .50 lifts the limiter (+2.9 dBFS into it; the heard peak is -0.8).

**High end and "a touch louder" (2026-12-03, owner: "are you EQing my sounds? the Awl has less high end than I designed").**
Nothing EQs a player's own shot. It plays on a 2D voice (no position, so no distance low-pass), into `sfxIn`, then the shared
low-health low-pass (wide open at 20 kHz unless health is low), the room reverb send, the master limiter (threshold -4 dB, ratio 20,
1 ms attack) and the soft clipper. Measured in the browser (band energy of one shot, each tap against its own 0–1 kHz band, dry
voices against what is heard), the whole chain moves no band above 1 kHz by more than 1.2 dB, for all four Awl shots; the room
return is darker but sits 5–15 dB under the dry shot. What the chain does do is level: the limiter took 7.4–8 dB off the bare .50
at 0.47 (2.9 dB off the plain Awl, 4.1 dB off the suppressed .50), so its crack is held down with everything else for that moment.
Our render did cost top end: band energy against the owner's two originals (each band relative to 0–1 kHz, same cut and fades)

| File | 1–4k | 4–8k | 8–12k | 12–16k | 16–18k | 18–22k |
|---|---|---|---|---|---|---|
| bare .50, mono 160 kbit/s (as shipped) | -0.1 | -0.1 | -0.3 | -0.3 | -1.4 | -1.4 |
| suppressed .50, mono 160 kbit/s (as shipped) | -1.8 | -2.4 | -3.0 | -2.1 | -2.1 | -1.4 |
| either, stereo 320 kbit/s (now) | 0.0 | 0.0 | 0.0 | 0.1 | 0.2 | 0.3 |

The suppressed take is wide (left/right correlation 0.86 against 0.99 for the bare one), so the mono mix cancelled 2–3 dB of its
highs. Both .50 files are now stereo 44.1 kHz 320 kbit/s MP3s (a 2D voice plays stereo as it is; other players hear them through a
3D voice, which folds them to mono as it does every sound), same 48 ms lead-in cut, 1 ms fade-in, 2.0–2.6 s fade-out, 2.64 s, -1.4 dB
so each channel peaks at -1.1 / -1.0 dBFS with nothing clipped. Measured loudness (loudest channel): bare 0.314, suppressed 0.271.
Levels: `awl50_shot` 0.56 on `gunHeavy` (effective 0.448 on the meter, +1.5 dB on the 0.376 before), `awl50_suppressed_shot` 0.6 on
`gun`. The suppressed level was set by ear-side measurement, not the meter: in stereo its highs no longer cancel, and the meter's
presence lift reads 0.271 against 0.209 for the mono file of about the same body, so 0.48 (the meter's +1.5 dB) played it about
0.5 dB quieter than before. Browser probe, one analyser per output channel, three shots each, live build (80bfdac4) against this:

| Fit | Into the limiter, loudest 50 ms / 400 ms | Heard (after limiter and clipper), 50 ms / 400 ms |
|---|---|---|
| `awl50` | -3.5 / -5.5 dB, peak +5.3 -> -2.2 / -4.2 dB, peak +6.8 | -6.2 / -8.0 -> -6.1 / -7.9 dB |
| `awl50` + `awlCan` | -7.8 / -11.2 dB, peak +1.6 -> -5.9 / -9.3 dB, peak +3.7 | -8.8 / -11.3 -> -9.1 / -10.9 dB |
| plain Awl (unchanged) | -11.4 / -16.7 dB | -11.9 / -15.8 dB |
| `awlCan` (unchanged) | -15.4 / -22.1 dB | -13.9 / -20.3 dB |
| Awl bolt open / close alone | | -22.2 / -21.4 dB (50 ms) |

So the bare .50 is at the ceiling: the master limiter (threshold -4 dB, ratio 20) already took 7.4–8 dB off it and now takes
8.6–8.8 dB, and the +1.3 dB into it comes out as +0.1 dB. The suppressed one is the same: +1.9 dB in, -0.3 / +0.4 dB out. Making
either one sound louder needs more headroom in the master limiter (every sound) or a denser file (compressing or EQing the
owner's recording, the owner's call); level alone cannot do it.
The plain Awl's `awl_shot.mp3` (2026-11-16) has a brick-wall cut at about 16.5 kHz from that day's 160 kbit/s mono encode (16–17 kHz
-34 dB, 17–18 kHz -93 dB of the whole); `awl_suppressed_shot.mp3` cuts at about 18.5 kHz. The owner's originals (`scoutShot.mp3`,
`scoutSuppressedShot.mp3`) are not on this machine, so those two are unchanged until they are supplied again.

**The brighter bare .50, and both back to mono (2026-12-03, later).** The owner sent a brighter take of the bare shot
(`Awl50MoreHi.mp3`, 320 kbit/s 44.1 kHz stereo MP3, 3.97 s, +0.6 dBFS, -11.2 LUFS, left/right correlation 0.97; "maybe it needs more
highs to sound loud") and then asked for the usual small files ("we don't want to bloat the game with large sfx"), so the stereo
320 kbit/s files above are gone. Both .50 shots are now mono 44.1 kHz 160 kbit/s MP3s, 53,334 bytes each (the stereo ones were
106,623): same 48 ms lead-in cut (this take's first sound is also at 49 ms), 1 ms fade-in, 2.0–2.6 s fade-out, 2.64 s, no EQ or
compression, peaks -1.0 (bare) and -1.1 dBFS (suppressed), nothing clipped. Each is the original's right channel, not a mid mix.
Share of the energy above 4 / 8 / 12 / 16 kHz (against 0–1 kHz) against the owner's stereo original:

| Downmix | bare: >4k / >8k / >12k / >16k | suppressed: >4k / >8k / >12k / >16k |
|---|---|---|
| mid (L+R)/2 | -0.5 / -0.8 / -1.1 / -1.1 dB | -2.5 / -2.7 / -2.1 / -1.9 dB |
| left only | -0.1 / -0.2 / 0.0 / -0.5 dB | -0.2 / -0.1 / -0.3 / -0.5 dB |
| right only (used), as encoded | +0.1 / +0.2 / 0.0 / +0.6 dB | +0.2 / +0.1 / +0.3 / +0.7 dB |

(LAME's own 160 kbit/s mono low-pass did not cut these: setting its cut-off to 20 kHz changed nothing.) Against the previous bare
file the new one has +3.4 dB more of its energy above 4 kHz, +5.7 dB above 8 kHz, +7.6 dB above 12 kHz. Measured loudness: bare
0.351, suppressed 0.275. Levels set in the browser (one analyser per channel after the limiter and clipper, plain and K-weighted
as LUFS weighs, three shots each, loudest 50 ms / 400 ms), live build (9d75fd22, stereo) against this:

| Fit | Into the limiter, 50 ms | Heard, 50 / 400 ms | Heard K-weighted, 50 / 400 ms |
|---|---|---|---|
| `awl50`, live (0.56) | -2.0 dB | -6.1 / -7.7 dB | -5.7 / -7.1 dB |
| `awl50`, brighter take at 0.56 | -4.8 dB | -7.7 / -8.9 dB | |
| `awl50`, brighter take at 0.75 (used) | -2.4 dB | -7.4 / -8.3 dB | -6.2 / -7.3 dB |
| `awl50`, brighter take at 0.9 | -1.0 dB | -7.2 / -8.2 dB | |
| `awl50` + `awlCan`, live / now (0.6) | -5.8 / -5.9 dB | -9.2 / -9.2, -10.8 / -10.9 dB | -8.3 / -8.3, -10.1 / -10.2 dB |
| plain Awl / `awlCan` (unchanged) | -11.4 / -15.4 dB | -12.0 / -13.6 dB (50 ms) | -10.5 / -12.1 dB (50 ms) |
| Awl bolt open / close alone | | | -16.9 to -18.9 dB (50 ms) |

The bright take reads higher on the game's meter for the same body, so at the old 0.56 it played 1.6 dB quieter; 0.75 brings it
back to the ceiling. There it sits 0.2–0.5 dB under the previous take K-weighted (1.3 dB under on plain 50 ms power): a peakier,
brighter shot carries less power under the same limiter ceiling, and 0.9 adds 1.4 dB into the limiter for 0.2 dB out. The
suppressed .50 is unchanged as heard, 2.1–2.8 dB under the bare one K-weighted; both stay 4–5 dB over the plain Awl and 10–12 dB
over its bolt.

**The Autoraffica's shot** (2026-11-16, the owner's `newAutoRafficaShot.mp3`, weapons-update plan section 14; the older
`autoRafficaShotSuppressed.mp3` is not used). `autoraffica_shot` is every round of the machine pistol, which is always suppressed. It
was a 1 s stereo WAV at 40 kHz inside an `.mp3` name with no lead-in to cut (a click from the first sample, the report at 45 to
90 ms): mixed to mono at 44.1 kHz, faded out from 0.4 s and cut at 0.6 s (the tail is under -50 dB by then), peaks to -1 dB,
160 kbit/s. On the `gun` mix at 0.1 on the ladder (loudness 0.243), under the suppressed SMG's 0.11 and the bare pistol's 0.138,
since a pull is three of it in a tenth of a second; `send` 0.08 as the other suppressed shots.

**The Milkor MGL's shot** (2026-11-22, `guns/mgl_shot.mp3`): `mgl_shot` replaces the synthesized 40 mm thoomp with the owner's
own recording (trimmed of leading silence, 44.1 kHz stereo MP3 at 192 kbps, 1.97 s, measured loudness 0.342), on `gunHeavy` at
0.22 on the ladder (`send` 0.22, `maxVoices` 4) — fuller than the Gimlet's under-barrel `launcher_thump` (0.19).

**Handheld howitzer mechanics** (ElevenLabs Sound Effects v2, `sfx/guns/`). The extractor and quick door cycle
(`howitzer_eject`) follow the existing shot by 52 ms. On reload, `howitzer_open` marks the hatch opening,
`howitzer_insert` seats the canister and `howitzer_pivot` follows the breech swinging back into line.
The hydraulic push (`howitzer_ram`) plays while the hatch is still open. The latch closes with `howitzer_lock`.

**The Howitzer's shot** (2026-11-22, `guns/howitzer_shot.mp3`): `howitzer_shot` is the 105 mm artillery report shared by the Mech's
105 mm siege cannon, the AC-130's 105 mm gun (`g105` and `wp`), and the shoulder-fired Howitzer. 44.1 kHz stereo MP3, 2.0 s, measured
loudness 0.378, on `gunHeavy` at 0.48 on the ladder (`send` 0.32, `near` 20 m, `far` 260 m, `pitchJitter` 0.03).

**The Sabot's set** (2026-12-31, fourth round): made from ChatGPT's Sound tool takes, no outside recordings. The owner turned down two before it: the first "too deep", "thumpy" (49 % under 100 Hz), the second still "bad" (a one-millisecond peak, 16 dB down by the fifth: a click); "it needs to be punchy ... but still snipery". `sabot_shot` is the owner's pick of four, D, "biggest echo": one whole rifle shot high-passed at 80 Hz, bent toward the Awl's and the Furrow's balance, with a 10 ms snap on its front; it holds for 200 ms and rolls off outdoors over half a second. `guns/sabot_shot_1.mp3` is D itself, `_2` and `_3` the same a fifth of a semitone lower and higher, in turn. 0.46 on the `gunHeavy` ladder. `sabot_quiet` is the suppressor, a pressurised thump with a snap, built toward the Gimlet's; `sabot_coil` the accelerator's rising electric zip, 140 ms, laid over the crack. `sabot_action` (three takes, `WeaponDef.action`) is the bolt under every shot: back at 55 ms, home at 130, the marks of `boltBack`. Its necked brass lands at 0.4 of a rifle's (`NECKED_LOUD`, `reactions.ts`). `sabot_settle` the gun coming to rest. The reload and the rest are the first round's: `sabot_gate_open`, `sabot_clip_out`, `sabot_clip_in`, `sabot_gate_close`, `sabot_bolt_back`, `sabot_bolt_forward`, `sabot_bolt_lock` (under the last dart, `WeaponDef.lastSound`), `sabot_reader` (the wall reader finding a man) and `sabot_petal` (the petals coming down, `fx:casing` kind `petal`).

**The Bodkin's shot** (`bodkin_dart_shot`, `guns/bodkin_dart_shot.mp3`, 2026-12-28): made from Astra's Sound recordings, no outside
audio, layered as the Shear's was and tuned for three rounds 50 ms apart: a close front, a punch 27 ms in, a bass drop from about 188 to
70 Hz in 140 ms (shorter than the Gimlet's, so a burst keeps three beats), gas, a dry whip of air for the dart, a little outdoors, and a
crack on top that puts 9.9 % of the first 40 ms above 2 kHz (the Gimlet has 10.1 %). Version "A" of three, up a semitone; heard blind as
bursts and at the full 1,200 a minute, it had the clearest beats of the six and tired the ear least. 80 to 230 ms sits 5.1 dB under the
first 80 ms (the shot it replaces: 9). Mono 48 kHz, 160 kbit/s, 0.78 s, starts 1.5 ms in, measured loudness 0.2158, at the old shot's 0.36
on the `gun` mix (`send` 0.2), so the gun is as loud among the others as before.

**The Bodkin's first shot** (`bodkin_shot`, 2026-11-27, `guns/bodkin_shot.mp3`) stays in the catalogue for one user: the crack under the
Tacker's shredder needles. A locally generated Stable Audio 3 Medium multiband hybrid with a light Earshot `hall` tail, 44.1 kHz mono MP3
at 160 kbit/s, 1.050 s, peak at -1.18 dB (0 clipped), measured loudness 0.310, 0.36 on the `gun` mix (`send` 0.2).

**The Pump Shotgun's suppressed shot** (2026-11-23, `guns/pump_shotgun_suppressed_shot.mp3`, the owner's `suppressorPump.mp3`):
`pump_shotgun_suppressed_shot` plays when `shotgunCan` is fitted on the pump shotgun (full barrel, choke, or sawn-off). Source was a
2 s stereo WAV at 40 kHz inside an `.mp3` name: averaged to mono at 44.1 kHz, 0 ms lead-in, faded out from 0.80 s to 1.05 s,
peak at -2.0 dB (0 clipped), 160 kbit/s, measured loudness 0.259, on the `gun` mix at 0.25 on the ladder (`send` 0.1).

**The Billhook's shot** (2026-11-23, `guns/billhook_shot.mp3`, the owner's `billhookShot.mp3`): `billhook_shot` replaces the
borrowed pitched `pump_shotgun_shot` on the semi-auto SPAS-12. Source was a 2 s stereo WAV at 40 kHz inside an `.mp3` name:
averaged to mono at 44.1 kHz, 104 ms lead-in cut, scaled -2.85 dB to avoid MP3 overshoot, faded out from 1.15 s to 1.45 s,
peak at -0.3 dB (0 clipped), 160 kbit/s, measured loudness 0.376, on the `gun` mix at 0.234 on the ladder (`send` 0.2).

**The Mattock's four** (2026-12-02, the owner's KS-23 recordings, copied from the attachments; `docs/proposals/mattock.md`
section 5 and 7): `mattock_shot` (round 4, the owner's `ks23ImprovedShot.wav`: a real 44.1 kHz stereo WAV, 1.51 s, peaking at 0 dB;
averaged to mono, 4 ms lead-in cut, faded 1.146 to 1.416 s over its hard cut at 1.43 s, then a tanh soft-clip with 8 dB of drive
and back to a -1.3 dB peak so its noise-like body (crest 7.6 dB) is as dense as the pump's (4.1 dB) and is not ducked by the master
limiter; measured loudness 0.476, on the `gunHeavy` mix at 0.42 (it was 0.72, "almost too loud": the crunch carries it), `send` 0.3,
`duck` 0.3/0.45; heard over 400 ms through the real mixer at -7.5 dB against the pump's -7.7 to -7.9 and the Hyper Mag's -8.6,
with the brake's crack layer (0.26) -8.0, `tools/scripts/mattock-audio-peak.mjs`), `mattock_rack_back` (`ks23OpenBreech.wav`: the forend hauled back, 0.334 s, loudest
76 ms in, loudness 0.243, `foley` at 0.097, a fifth over the pump's rack as heard), `mattock_rack_forward` (`ks23CloseBreech.mp3`,
a WAV inside: the forend slammed home, 12 ms lead-in cut, cut to 0.45 s from 0.87 with a fade from 0.30 s, loudest 81 ms in,
loudness 0.249, `foley` at 0.094) and `mattock_shell_in` (`ks23InsertShell.wav`: a shell thumbed into the tube, 30 ms lead-in cut,
cut to 0.30 s from 0.76 with a fade from 0.22 s, loudest 119 ms in, loudness 0.177, `foley` at 0.125 against the pump shell's
0.115, `pitchJitter` 0.04). All 160 kbit/s MP3 in `sfx/guns/`, peaks about -2 dB. Each is cued early (`weapons/mattock.ts` `SOUND_PEAK`, from the audio report's
in-engine measures) so it lands on the model: the open-breech rattle (0.12 s from 10 ms in) covers the forend's pull and ends on its
stop, the slam (65 ms in) on the stop home, the clunk (108 ms in) on the shell seating: rack back 0.32 s and forward 0.55 s after a
shot (greased pump 0.209 and 0.387), on an empty reload 0.167 and 0.633 of the 0.6 s rack, a shell 0.11 s before it seats
(`shellReload.shellLead`). Replacing one: overwrite its file in `public/audio/sfx/guns/` and re-measure its `loud` and
its `SOUND_PEAK`.

**The Gaff's shot** (2026-11-23, `guns/gaff_shot.mp3`, the owner's `gaffShot.mp3`): `gaff_shot` replaces the borrowed pitched
`stakegun_shot` on the Gaff harpoon cannon. Source was a 2 s stereo WAV at 40 kHz inside an `.mp3` name: averaged to mono at
44.1 kHz, 141 ms lead-in cut, scaled -2.4 dB to avoid MP3 overshoot, faded out from 1.45 s to 1.709 s, peak at -0.5 dB (0 clipped),
160 kbit/s, measured loudness 0.375, on `gunHeavy` at 0.25 on the ladder (`send` 0.26).

**The Shear's shot** (`shear_shot`, `guns/shear_shot.mp3`, replaced 2026-12-27, the owner's pick; "being one up a semitone sounds perfect"): made
from Astra's Sound recordings, no outside audio. Five layers (a dry crack, a punch about 40 ms in, a bass drop from roughly 180 to
60 Hz under it, a rush of air, a short outdoor reflection: "B Strike"), then a second crack on top because he wanted more snap in the
high end: a hard dry tick (high-passed at 1.5 kHz, gone in about 10 ms) and a bright splinter (2.6 kHz, about 17 ms). That takes the
share of the first 40 ms above 2 kHz from 4 % to 10 %, the Gimlet's. Then up one semitone, pitch and speed together (0.90 to 0.85 s).
Mono 48 kHz, 160 kbit/s, peak -1.7 dB, measured loudness 0.2242, at the old shot's place on the ladder: 0.325 on the `gun` mix, between
the Gimlet's 0.32 and the Harrow's 0.33 (`send` 0.2, `perFrame` 2 so the 1,800 a minute pair never collides on a slow frame). It starts
0.7 ms into the file; the owner's `ShearShot.wav` it replaces (2026-11-27) started at 4.3 ms. The suppressor still plays the Gimlet's
suppressed shot at pitch 1.08.

**The Shear's action** (2026-12-27; the owner: "mechanical cycling sounds ... cachuk cachuk ... very subtle, blended into the gunshot
almost"): `shear_action`, three takes (`guns/shear_action_1..3.mp3`, never the same twice running), Astra's "Counterweight" design: the
sliding barrel's mass meets its buffer at 49 ms and is home at 88 ms. Each take starts on the shot's first sample (`keepStart`: the lead
is timing) and sits 12 dB under the shot's first 100 ms: 0.1035 on the ladder (heard in game by Astra: at 15 dB under it was lost in held fire, at
9 it sounded stuck on top). `shear_settle` (0.0305, 8 dB under that) is the parts
coming to rest 0.13 s after the last round. Both come from `WeaponDef.action` (weapons/data.ts, played by `actionSound` in Weapons.ts):
one stroke for the opening hyperburst, on its last round (twice sounded busy), then one a round; pitched up to 1.3 for the faster fits;
the same under the suppressor. A co-op friend hears the strokes from the gun's place, to 25 m, and not the settle. Another gun gets an
action by its own `action` row.

**The Bodkin OICW 20 mm launcher's shot** (2026-11-27, `guns/bodkin_oicw_shot.mp3`, the owner's `bodkinGrenadeLaunc.mp3`):
`bodkin_oicw_shot` replaces the borrowed pitched `launcher_thump` on `OICW_LAUNCHER`. Source was a 2.00 s stereo 40 kHz WAV inside
an `.mp3` name: averaged to mono at 44.1 kHz, faded out 1.35–1.65 s, peak at -1.29 dB (0 clipped), 160 kbit/s, measured loudness
0.2789, on the `gun` mix at 0.20 on the ladder (`send` 0.22) — just above Gimlet's 40 mm `launcher_thump` (then 0.19) and under
`mgl_shot` (then 0.22). Raised to 0.37 on 2026-12-02 with every other gun shot, still between them (0.35 and 0.38).

**The AUGER's shot `auger_shot`, bolt action `auger_action`, and brass shell `auger_shell_eject`** (2026-12-05, owner's approved
Preview 3 ElevenLabs Sound Generation combo in `public/audio/sfx/guns/`; replaced the 2026-12-04 `auger_shot.mp3` and the
`harrow2_bolt_lock` clank). All three are curated mono 44.1 kHz 160 kbit/s MP3s:
- `auger_shot` (`guns/auger_shot.mp3`, updated 2026-12-11, dur 2.65 s, peak 0.8798, loudness 0.4196). The owner’s full Awl .50
  take plays at 73% speed (about 5.45 semitones down). The ElevenLabs crack and steel layers play at 69% and 76% speed.
  The December 10 take at 78% speed adds a short thump and filtered outdoor reflections.
  A high-passed layer of the full-speed Awl .50 and steel impact fades out by 76 ms. The level preserves the body gain.
  Catalog: `gunHeavy`, level 0.87 over loudness 0.4196, `send` 0.26,
  `duck` [0.28, 0.4], `pitchJitter` 0.02 on the weapon row.
- `auger_action` (`guns/auger_action.mp3`, dur 0.352 s, loudness 0.3244): heavy industrial steel bolt ka-chunk played 0.17 s after
  each shot (`AUGER.clank`, pitch 1). Catalog: `foley`, level 0.25 over loudness 0.3244 (`priority` 6, `near` 6, `far` 50, `send`
  0.12, `pitchJitter` 0.03) — sits ~5.5 dB under the shot so the bolt slams clearly over the boom tail.
- `auger_shell_eject` (`guns/auger_shell_eject.mp3`, dur 1.200 s, loudness 0.2872): ringing 20 mm hollow brass shell ejection played
  0.25 s after each shot (`AUGER.shellEject`, pitch 1). Catalog: `foley`, level 0.175 over loudness 0.2872 (`priority` 5, `near` 5,
  `far` 40, `send` 0.14, `pitchJitter` 0.04) — sits ~8.0 dB under the shot so the brass ring sails cleanly over the tail.

Historical measurements before the December 11 remix (`tools/scripts/mattock-audio-peak.mjs`, loudest 400 ms / 46 ms, master 1.0): `auger_shot` -9.2 /
-8.1 dB (limiter takes 4.7 dB, clean with no pumping), `auger_action` -21.4 / -13.0 dB (0 dB limiting), `auger_shell_eject` -20.3 /
-15.1 dB (0 dB limiting); alongside `howitzer_shot` -8.9 / -4.8 dB (4.6 dB limiting), `autocannon_boom` -5.7 / -3.9 dB (1.1 dB
limiting), and `sabot_shot` -16.5 / -9.5 dB (6.9 dB limiting). In the live range A/B recording (master 0.8), the AUGER combo lands
within ~1.2 dB of `autocannon_boom` on hearing-weighted `analyze.ts` loudness (-9.9 vs -8.7 dB) with a matching peak (-0.7 vs
-1.0 dB). Reload: `harrow2_mag_out`, `harrow2_mag_in`, three `fire_select` clicks for the crank (one with the geared crank),
`harrow2_bolt_slap`. Draw `weapon_draw_heavy`. Where the world or a target stops its round (2026-12-10, owner-approved ElevenLabs
Sound Generation small-explosion packs, 3 takes per surface in `public/audio/sfx/auger/`, `blastSmall` at 0.38 over 0.3 load-matched
loudness, `near` 12 m, `far` 220 m, `send` 0.24, `pitchJitter` 0.05): `auger_impact_concrete`, `auger_impact_metal` (also `grate`),
`auger_impact_armor` (also `energy`, armour plates, and machines), `auger_impact_dirt`, `auger_impact_flesh`, and `auger_impact_glass`.
Other players hear the full combo from the shooter's muzzle (`Watcher` plays `def.sounds` plus `auger_action` at 0.17 s and
`auger_shell_eject` at 0.25 s).

## Sample packs

Recordings from free libraries and the owner’s own sounds. Sources, authors and licences for every file are in `docs/CREDITS.md`. One id holds all its variants, and pitch
jitter sits on top. Each pack names a synthesized fallback, played if its files are missing or have not landed yet. Levels are matched
to the synth gore at load.

| Id | Variants | Fallback |
|---|---|---|
| `body_fall_concrete` | 5 | `body_thud` |
| `body_fall_metal` | 5 | `body_thud` |
| `limb_thud` | 5 | `gib_land` |
| `head_thud` | 4 | `body_thud` |
| `wet_slap` | 5 | `gib_land` |
| `organ_splat` | 5 | `gib_squelch` |
| `gib_flop` | 4 | `gib_land` |
| `gib_pat` | 3 | `gib_land` |
| `gib_slosh` | 3 | `gib_squelch` |
| `flesh_slosh` | 4 | `gib_squelch` |
| `wet_squelch` | 4 | `gib_squelch` |
| `bone_snap` | 4 | `bone_crack` |
| `flesh_tear` | 4 | `limb_sever` |
| `blood_drip` | 4 | `blood_spurt` |
| `blood_splatter` | 4 | `blood_splat` |
| `body_drag` | 3 | `body_scrape` |
| `bullet_body` | 6 | `blood_splat` |
| `hit_punch` | 5, the `limb_thud` recordings | `body_thud` |
| `hit_confirm` | 4, `wet_slap` 1 to 4 | `gib_land` |
| `corpse_body` | 6, the `bullet_body` recordings | `blood_splat` |
| `corpse_punch` | 5, the `limb_thud` recordings | `body_thud` |
| `sword_flesh` | 3 | `limb_sever` |
| `blood_spill` | 3 | `blood_spurt` |

## Enemy gunfire

The listener's distance from the muzzle selects the sound on each machine. Ordinary small arms
crossfade from 22 to 50 m. Their close reports play at full strength through 19 m. Distant takes
have a softer attack and scattered outdoor reflections, with a shorter tail on automatic weapons.
The mixer adds directional panning, air filtering and the local room. Fast bursts play immediately
so later rounds cannot steal delayed voices before they start. Rockets and sniper shots keep
speed-of-sound delay beyond 40 m on both sides of their blend.

| Gameplay cue | Close | Distant | Blend | Fade ends |
| --- | --- | --- | --- | --- |
| `enemy_pistol` | `enemy_pistol_close` | `enemy_pistol_far` | 22–50 m | 420 m |
| `enemy_smg` | `enemy_smg_close` | `enemy_smg_far` | 22–50 m | 420 m |
| `enemy_rifle` | `enemy_rifle_close` | `enemy_rifle_far` | 22–50 m | 420 m |
| `enemy_shoot` | `enemy_shoot_close` | `enemy_rifle_far` | 22–50 m | 420 m |
| `enemy_shotgun` | `enemy_shotgun_close` | `enemy_shotgun_far` | 22–50 m | 420 m |
| `elite_flail_shot` | `elite_flail_shot_close` | `elite_flail_shot_far` | 26–60 m | 500 m |
| `mounted_gun` | `mounted_gun_close` | `elite_flail_shot_far` | 26–60 m | 500 m |
| `gunship_gun` | `gunship_gun_close` | `elite_flail_shot_far` | 26–60 m | 500 m |
| `bastion_rotary` | `bastion_rotary_close` | `elite_flail_shot_far` | 26–60 m | 500 m |
| `enemy_rocket_fire` | `enemy_rocket_fire_close` | `enemy_rocket_fire_far` | 26–60 m | 500 m |
| `sniper_fire` | `sniper_fire_close` | `sniper_fire_far` | 32–72 m | 600 m |

Outpost rifles and carbines use the rifle pack. The Outpost belt-fed gun plays one Flail report per
round at the muzzle. The rotary gun keeps its continuous `enemy_minigun_loop` through the burst.
Run `python3 tools/audio/enemy_fire.py` with NumPy and ffmpeg to rebuild the 24 mono takes.

## Movement and combat recordings

The 47 cues in `src/audio/action.ts` play ElevenLabs samples from `public/audio/sfx/action/`.
They inherit spatial settings, priorities and voice limits from the recipes below. The bank matches the
numbered takes at load. For a single take, divide its target level by its measured 50 ms loudness.

Pressing C in the air plays one of three `slam_start` rushes. The velocity-controlled `slam_fall_loop`
adds wind until contact. The floor hit picks one of three `slam_impact` takes. A jump off that impact
plays `slam_bounce`. The airborne cues have no pitched oscillator even during loading. Air assassinations
keep their separate dive. The concrete footstep trio, ordinary jump, landing, tracked slide recording
and weapon-specific gun recordings are unchanged.

Dash and wall runs use the original synthesized sounds, including the wall kick, hand contact and wall
footsteps. Ground steps and the slide jump keep the recordings.

Each sample has a procedural fallback for loading and failed downloads. The following names refer to
the fallback entries. Strip the final `_synth` for the corresponding gameplay cue.

- **Fast fall and launch** — `slam_start_synth`, `slam_fall_loop_synth`, `slam_impact_synth`, `slam_bounce_synth`, `double_jump_synth`, `jump_pad_synth`, `land_hard_synth`, `speed_wind_loop_synth`
- **Slides** — `slide_start_synth`, `slide_loop_synth`, `slide_stop_synth`, `slide_jump_synth`
- **Body and surfaces** — `mantle_synth`, `vault_over_synth`, `gear_rustle_synth`, `hand_plant_synth`, `boot_scuff_synth`, `footstep_metal_synth`, `footstep_grate_synth`, `footstep_dirt_synth`, `footstep_glass_synth`
- **Incoming fire** — `enemy_smg_synth`, `enemy_pistol_synth`, `enemy_shotgun_synth`, `enemy_rocket_fire_synth`, `sniper_fire_synth`, `ricochet_synth`, `revolver_ricochet_synth`, `bullet_flyby_synth`
- **Hit feedback** — `hit_marker_synth`, `hit_marker_head_synth`, `hit_marker_kill_synth`, `hit_marker_armor_synth`, `player_hurt_synth`, `player_hurt_heavy_synth`
- **Weapon handling** — `weapon_draw_synth`, `weapon_draw_heavy_synth`, `weapon_holster_synth`, `weapon_dry_synth`, `fire_select_synth`, `reload_mag_out_synth`, `reload_mag_in_synth`, `reload_bolt_synth`, `reload_shell_in_synth`, `revolver_cock_synth`, `grenade_pin_synth`, `grenade_throw_synth`

## Synthesized catalogue

Rendered at load. x4 means four rendered variants behind one id. For cues listed above, these are the
recipe names and variant counts for fallback playback. The game uses the recordings once decoded.

### Weapons

- **Gimlet** (the carbine on key 1, 2026-11-15): the recorded `fire_select` (R held: the selector to bursts at 1.12 and back to auto at 0.92, the launcher's grip taken at 0.8 and let go at 1, a detent click and a small clack, foley). The launcher's reload is `revolver_open`, `reload_shell_in` and `revolver_close`; its grenade goes off as a hand grenade, `grenade_explode`
- **Autoraffica** (the machine pistol on key 6, 2026-11-15, weapons-update plan section 14): its shot is the owner's `autoraffica_shot`
  (see Sample packs, the Autoraffica's shot), three a pull 50 ms apart; the can is part of the gun, so there is no bare shot. Stand-ins
  from what is already here, to swap for real ones: hold R plays `fire_select` at 1.3 to switch the smart aim on and 0.92 off; each
  head the smart aim locks plays the Judge's `judge_fan_lock` at 1.7 and 0.45 volume. The reload is the magazine foley
- **Judge:** `revolver_fire` x3, `revolver_cock`, `revolver_open`, `revolver_load`, `revolver_close`, `revolver_ricochet` (the head-to-head ricochet, unheard since the ricochet went off). Synthesized stand-ins for the fanning (right click), to swap for real ones: `judge_fan_tick` (a bar charged, 0.14 higher each bar, on the reward mix), `judge_fan_lock` (a head locked: a small clink and a ping, 0.18 higher for each further lock on the same man), `judge_fan_tension` (the loop under the hold: a trembling tone, a step higher each bar, cut on the first shot); each fanned shot is the Judge's own `revolver_shot`
- **Harrow, Rivet, Sabot:** `harrow_fire` x3 (rifle: crack, chest thump, a tail), `rivet_fire` x3 (pistol: all crack and slide), `sabot_fire` x2 (the cannon with a tearing dart and no shell at the far end)
- **The satchel's IED** (2026-12-31): its phone, synthesized: `phone_flip` (the lid), `phone_antenna` (drawn out, three clicks rising), `phone_key` (a dialled key, three at different pitches) and `phone_ring` (a cheap eight-note tune from the thing on the ground, in the world on every screen). The other charges' blasts are layers of sounds that were here
- **Thresher:** `thresher_punch` x3 (the layer under `thresher_fire`: a chest punch and the bolt slamming home 50 ms on), `drum_out`, `drum_in` (a steel drum with shells rattling in it)
- **Rocket:** `rocket_laser` (right click switching the laser sight: a small hard click, played at 1.15 on and 0.85 off, on the reward mix). A synthesized stand-in, to swap for a real one
- **Quiver:** `quiver_tube` x3 (the layer under `quiver_fire`: a pop and a short tearing hiss), `quiver_load` x2 (legacy round insert), and the seeker, all on the reward mix so they cut through a fight: `quiver_arm` (the trigger goes down), `quiver_lock` (one per mark, played at a pitch that rises 0.16 a mark), `quiver_full` (every mark laid), `quiver_cancel` (right click let go of the marks)
- **Lance:** `lance_plasma` x3 (a tap: the plasma ball leaving, a falling chirp over a soft thump), `railgun_charge_loop` (the charge: started at 0.42 of its pitch and bent up to 1 with the charge itself, so it is the rising tone and then the hum held at full), `lance_stage` (one tick as the charge reaches each stage, played 0.26 higher each time, on the reward mix), `railgun_ready` (the last stage), `railgun_fire` (the beam; a weaker stage plays it higher and quieter), `lance_thunder` x2 (the clap over a full beam: a crack, then two seconds of rolling thunder), `railgun_beam` (fading beam hum, one-shot), `railgun_fizzle` (holding R to switch mode let a charge go), `plasma_burst` x3 (a ball landing, or one link of the chain a beam leaves at every body it struck: a snap, a low thump and a sizzle, 3D, six voices, two starts a frame), `lance_combo` x2 (beam hitting a plasma ball in flight: an electromagnetic collapse snap into a massive plasma nova detonation with rolling electrical crackle), `lance_vent` (Overcharge Capacitor thermal runaway vent hiss and lockout relay), `lance_arc` x3 (Arc Ball lightning zap into nearby enemies, 3D, six voices), `lance_implode_pull` (Implosion Ball rising gravity vacuum suction, 3D), `lance_implode_pop` (Implosion Ball collapse snap and outward plasma pop, 3D). `railgun_charge` (one-shot rise, 1.6 s) is the old gun's, heard only with `?lance=old`. Synthesized stand-ins for the beam and the giant ball, to swap for real ones: `lance_beam_loop` (the sustained beam: a searing roar, an energy whine and crackle, its level following the beam), `lance_giant_loop` (the giant ball in flight, 3D: a slow throb and a crackle), `lance_vaporize` x2 (a body vaporizing: a hiss swelling and climbing as it burns away, 3D, four voices), `lance_mode` (holding R to switch beam and ball: a clack and a two-note chirp, lower into ball mode); `lance_giant` and `lance_nova` are stacks, above. `railgun_fizzle` now plays when holding R lets a charge go on its way to the other mode
- **Rotary guns (the AI door gun, the emplacements, the Frame's arms, TIAMAT, the Commander's suit, the rival Frame; and `?slot8=old`'s Buzzsaw):** `minigun_fire_loop` (25 rounds a second, each a crack, a report and a blow falling from 150 Hz to 55; its pitch follows the gun's rate, so it winds up into the roar), `minigun_fire` x3 (the last round and its roll-off, played as the barrage stops). The Trommel itself plays the owner's rounds since 2026-12-04 (`trommel_shot`, `trommel_shot_last`; see "The Trommel" below). The spin is the owner's recordings for every rotary gun now; these three are their synth fallback while the files load: `minigun_spinup_synth` (the drive taking up the load, 0.9 s), `minigun_spin_loop_synth` (barrels turning, written at full speed), `minigun_spindown_synth` (1.1 s of run-down from full spin and the cluster stopping)
- **Cannon bursts:** `cannon_burst` x4 (a 20 mm round going off where it lands: a dry crack and a knock, 0.1 s, in 3D at the burst, up to 5 voices)
- **Piledriver (the heavy machine gun on key 8):** `piledriver_fire` x3 (a crack over a 56 Hz blow that takes 0.2 s to go, the bolt running home after it), `piledriver_charge` (legacy synthesized charge, superseded by the recorded reload above)
- **Kiln:** `flame_ignite`, `flame_hose_loop` (the napalm hose: a pressurised hiss, a low roar and the fuel sputtering; synthesized stand-in), `flame_splash` (a glob landing: a wet slap and a sizzle, 3D, 3 voices, at most one per 0.13 s; stand-in), `flame_stop`, `flame_burn_loop` (a burning body, 3D). `flame_loop`, the old puff stream's, is kept but no longer played
- **Stakegun:** `stake_fire` (replaced by the owner's `stakegun_shot`), `stake_reload`, `stake_hit_wall`, `stake_hit_flesh`, `stake_twang`
- **Grenades:** `grenade_pin`, `grenade_throw`, `grenade_bounce` x3 (kept for the Commander's mortar tell and Overtime strike cues), `grenade_explode_synth` x2 (synthesized fallback for `grenade_explode`). `grenade_explode` is a distance-blended entry (`kind: 'distance'`) crossfading between the owner's close and far recordings: `grenade_explode_close` (`grenade_explode_close.mp3`, 44.1 kHz stereo MP3 at 192 kbit/s, 3.0 s, measured loudness 0.2581, `blast` level 0.34, near 16 m / far 340 m, fallback `grenade_explode_synth`) inside 18 m, an equal-power crossfade across 18–45 m, and `grenade_explode_far` (`grenade_explode_far.mp3`, 44.1 kHz mono MP3 at 160 kbit/s, 3.0 s, measured loudness 0.1020, `blast` level 0.32, near 28 m / far 340 m, fallback `grenade_explode_synth`) from 45 m out. Thrown grenade/flashbang surface and riot-shield bounces play `grenade_clink` (`kind: 'group'`, random pick between owner-supplied `grenade_clink_1` and `grenade_clink_2`, both mono 44.1 kHz 160 kbit/s MP3s at ~-1 dBFS peak with `keepStart: true`, fallback `grenade_bounce`, `enemyFx` level 0.24, priority 6, maxVoices 3, perFrame 1, family `grenadeClink` / familyMax 4, near 7 m / far 50 m, send 0.14, HRTF on, explicit uniform random pitch 0.8–1.25 per bounce, audible volume floor 0.35–1.0, 0.06 s minimum per-grenade gap): `grenade_clink_1` (`grenade_clink_1.mp3`, 0.900 s, no start trim, measured loudness 0.3357 at 48 kHz) and `grenade_clink_2` (`grenade_clink_2.mp3`, 0.780 s, 0.120 s dead-air lead cut, measured loudness 0.1211 at 48 kHz) are loudness-matched to the same 0.24 target so both takes land equally loud. Player grenade/flashbang punts and deflections (kick, melee/bayonet bat, katana guard deflect, Distraint Frame punts — not grab-and-throw or shoot-down) play `grenade_punt` on top of their old impact sound, which still plays as before (`kick_hit` for the kick and the bayonet, `metal_clang` for the melee bat and the Frame backhand) (`grenade_punt.mp3`, owner-supplied mono 44.1 kHz 160 kbit/s MP3, 2.785 s, 0.115 s dead-air lead cut, ~-1 dBFS peak, `keepStart: true`, measured loudness 0.3828 at 48 kHz, `impact` level 0.44, priority 8, maxVoices 3, perFrame 1, near 10 m / far 90 m, send 0.16, HRTF on, pitchJitter 0.04, fallback `metal_clang`)
- **Reload foley:** `reload_mag_out`, `reload_mag_in`, `reload_bolt`, `reload_shell_in` x3, `reload_pump`, `reload_rocket`, `reload_cell`
- **Handling:** `weapon_dry`, `weapon_draw`, `weapon_draw_heavy`, `weapon_draw_blade`, `weapon_holster`
- **Casing fallbacks** while samples load or if unavailable — `casing_brass` x4 (pistol and rifle), `casing_shotgun` x3, `casing_heavy` x3
- **Sword extras:** `sword_block` (raise guard), `sword_deflect` x3 (bullet blocked), `sword_windup` (heavy charge), `sword_sweep` (RMB area sweep)
- **Metalstorm, MGL, AWL-50:** `metalstorm_shot` x3 (single stacked-barrel discharge), `metalstorm_volley` x2 (salvo burst), `mgl_stick` x3 (sticky round attach), `mgl_detonate` (remote detonator click); `mgl_shot`, `awl50_shot`, and `awl50_suppressed_shot` now play the owner-supplied recordings above

### Impacts and destruction

- **Bullet strikes on cover** use four ElevenLabs Sound Generation takes per cell from `public/audio/sfx/impacts/`. Each file starts at contact. The bank matches the four takes by their mean loudness, then varies playback pitch by up to 4%. The generic surface sounds cover loading or a failed download. The first hit plays at full level through 12 m, fading out at 120 m. The delay from the strike to the listener is capped at 85 ms. The `bulletImpact` family has eight voices, with one hit per frame per material for buckshot and two for other loads. A penetrating round keeps the quieter generic sound on exit. The AUGER retains its recorded 20 mm impacts.

  | Surface | Pistol and SMG | Rifle and magnum | Heavy and slug | Buckshot |
  | --- | --- | --- | --- | --- |
  | Concrete | `impact_light_concrete` | `impact_rifle_concrete` | `impact_heavy_concrete` | `impact_buck_concrete` |
  | Metal | `impact_light_metal` | `impact_rifle_metal` | `impact_heavy_metal` | `impact_buck_metal` |
  | Grate | `impact_light_grate` | `impact_rifle_grate` | `impact_heavy_grate` | `impact_buck_grate` |
  | Glass | `impact_light_glass` | `impact_rifle_glass` | `impact_heavy_glass` | `impact_buck_glass` |
  | Wood | `impact_light_wood` | `impact_rifle_wood` | `impact_heavy_wood` | `impact_buck_wood` |
  | Dirt | `impact_light_dirt` | `impact_rifle_dirt` | `impact_heavy_dirt` | `impact_buck_dirt` |
  | Armor | `impact_light_armor` | `impact_rifle_armor` | `impact_heavy_armor` | `impact_buck_armor` |

- **Surfaces:** `impact_concrete`, `impact_metal`, `impact_grate`, `impact_dirt`, `impact_glass`, `impact_flesh`, `impact_armor`, `impact_energy`, `impact_lava`, all x4
- **Decal contacts.** `render/Decals.ts` calls `render/decalSound.ts` at placement. Final widths under 8 cm use
  `impact_decal_drop_small` (7 takes), 8 to under 14 cm use `impact_decal_drop_medium` (7), and 14 cm up use
  `impact_decal_drop_large` (6). Mist and wall runs use small, pools and broad splashes use large. All three packs
  play at level 0.014 with ±2% pitch jitter, independent of slow motion. The engine avoids immediate repeats per size.
  `impact_decal_drop_synth` covers loading. Smears and prints use `impact_decal_wet`. Stone holes, exits and cracks
  use `impact_decal_pop`, metal uses `impact_decal_ping`, glass uses `impact_decal_glass`, cuts and dirt craters use
  `impact_decal_scrape`, and hot residue uses `impact_decal_char`. Each plays in world space, including marks on moving
  armor. Both families allow eight voices. Wet cues get three starts per frame each and hard cues get six. Pool growth, unchanged
  crater refreshes, atlas maintenance and the sandbox sheet preview stay silent.
- **Ricochet:** `ricochet` x4, `bullet_flyby` x3 (near miss, complements `bullet_whizz`)
- **Explosions:** `explosion_barrel` x2, `explosion_tank`, `explosion_small` x3, `explosion_distant` x2, `explosion_debris` x3
- **Debris:** `glass_break` x3, `metal_clang` x4 (doors, shutters, snares, rams, a wreck being shot), `machine_clang` x4 (the same plate
  for a living machine being shot, through `machine_hit`), `concrete_crumble` x3
- **Building destruction samples (`sfx/destruction`, 2026-11-27):** shared `destruction` voice family (`perFrame: 1`, `maxVoices: 4`, `familyMax: 6`) so heavy ordnance breaking multiple structural cells stays clean. `concrete_destroyed` (4 takes, `blastSmall` level 0.42, near 20 m / far 300 m, fallback `concrete_crumble` — masonry, poured concrete, and reinforced bunker breaks & collapses), `wood_destroyed` (3 takes, `blastSmall` level 0.36, near 16 m / far 220 m, fallback `concrete_crumble` — timber frames, shacks, and wooden watchtowers breaking or collapsing), `wood_crunch` (measured loudness 0.1612, `impact` level 0.26, near 12 m / far 140 m — wood splintering/damage hits, drywall breaks, and timber structural strain), `sheet_metal_destroyed` (3 takes, `blastSmall` level 0.36, near 16 m / far 220 m, fallback `metal_clang` — corrugated roofs, shipping containers, light sheet-metal walls & stall/shack roofs), `metal_plate_destroyed` (group over `metal_plate_destroyed1` & `metal_plate_destroyed2`, `blastSmall` level 0.40, near 20 m / far 280 m, fallback `metal_clang` — heavy steel beams, armored industrial frames, blast gates, and tier-2+ metal collapses)

### Bodies

`limb_sever` x4, `bone_crack` x4, `gib_squelch` x4, `blood_splat` x4, `flesh_slice` x3, `head_pop` x3, `body_thud` x4,
`gib_land` x4, `blood_spurt` x3, `body_scrape`, `frozen_shatter` x3, `freeze_crackle`, `char_sizzle` x2

### Player

- **Movement:** `dash` x3, `double_jump`, `wall_kick`, `kick_swing` x3, `kick_impact` x3, `stomp_impact` x3, `wallrun_start`, `wallrun_loop`, `wallrun_slip` x2, `slide_jump` x3, `slide_start`, `slide_loop`, `slide_stop`, `slam_start`, `slam_fall_loop`, `slam_impact` x2, `slam_bounce`, `mantle`, `jump_pad`, `land_hard`, `speed_wind_loop`
- **Hands and boots on a move, all quiet:** `hand_plant` x3 (ledge, cover, wall, the floor in a slam and a tenth of a second into a slide), `boot_scuff` x3 (top of a climb, far side of a vault, walking off an edge), `vault_over` (the body passing over cover), `gear_rustle` x3 (double jump tuck, hard landing). Played from `src/player/feedback.ts` through `body()`, which is silent under `?moveanim=0`: they are the sounds of the first-person body and go with it. `vault_over` stays, because the vault has its own switch
- **Footsteps:** `footstep_concrete`, `footstep_metal`, `footstep_grate`, `footstep_dirt`, `footstep_glass`, `footstep_flesh` (wet), all x4. `footstep_armor`, `footstep_energy` and `footstep_lava` alias to the nearest of these, so every `SurfaceKind` works
- **Health:** `player_hurt` x4, `player_hurt_heavy` x2, `player_death`, `armor_hit` x3, `armor_break`, `shield_hit` x3, `heal_tick`, `stim_click`, `stim_hiss`, `low_health_warn`, `heartbeat`, `heartbeat_loop`

### Enemies

- **Voices (formant synthesis, use `pitch` for size):** `vox_grunt` x4, `vox_pain` x4, `vox_scream` x4, `vox_death` x4, `vox_alert` x4, `vox_gurgle` x3, `vox_husk_growl` x4, `vox_husk_snarl` x3, `vox_brute_grunt` x3, `vox_stalker_hiss` x3, `vox_leaper_shriek` x3, `vox_bomber_cackle` x2, `vox_burner_breath` x2, `vox_warden_chant` x2, `vox_juggernaut_roar` x2, `vox_radio` x4 (trooper chatter), `vox_choke` x2 (headless or gut-shot)
- **Guns:** `enemy_pistol` x3, `enemy_smg` x3, `enemy_shotgun` x2, `enemy_minigun_loop`, `enemy_rocket_fire`, `sniper_charge`, `sniper_fire`, `sniper_laser_loop`
- **The regular troops' subtypes** (`enemies/outpost/variants`, `docs/notes/troop-variants.md`), each an existing recording on the enemy gun mix, nothing new shipped: `enemy_heavy_rifle` (near `enemy_heavy_rifle_close`, the Harrow's shot, 0.33), `enemy_slug` (`enemy_slug_close`, the Mattock's, 0.36), `enemy_double_barrel` and `enemy_drum_gun` (`enemy_double_barrel_close` 0.38, `enemy_drum_gun_close` 0.30, the Billhook's), all with the distant pack past 24 to 60 m; `enemy_launcher` (every tube, the grenade launcher's thump, 0.34, pitched up for a flash and down for smoke) and `enemy_cannon` (the Cannon Brute and the cannon-armed Ultra Heavy, the tank gun, 0.36)
- **After a flashbang:** `ear_ring`
- **Melee:** `enemy_swing` x3, `enemy_lunge` x2, `enemy_blade` x3
- **Specials:** `riot_shield_hit` x3, `riot_shield_break`, `warden_shield_up`, `warden_shield_loop`, `warden_buff`, `bomber_beep`, `bomber_tank_hiss_loop`, `burner_flame_loop`, `enemy_spawn`, `armor_plate_off` x3, `leaper_pounce`, `leaper_cling`
- **Machines:** `drone_rotor_loop`, `drone_gun` x3, `drone_alert`, `drone_crash`, `skitter_legs_loop`, `skitter_step` x4, `skitter_chirp` x3, `skitter_explode` x2
- The Jackal engine, Warthog engine and sustained Warthog burst use mono WAV loops mixed from ElevenLabs and the game synth. While samples load, the same controls drive `jackal_engine_loop_synth`, `warthog_engine_loop_synth` and `warthog_burst_loop_synth`.
- The Warthog uses `warthog_attack`, `warthog_burst_loop` and `warthog_runout` in the pilot seat. AI and called-in passes play `warthog_pass`. The Warthog and Jackal use `warthog_engine_loop` and `jackal_engine_loop`.
- Vehicle motion adds `veh_roll_loop` or `veh_airflow_loop` for the rider, with `veh_landing`, `veh_brake`, `veh_overrun` and `veh_boost_release` on transitions.
- **Helicopter menu** uses `menu_cabin_loop`, a stereo effects loop with the open door to the left, the transmission to the right and blade pulses down the middle. Loading prepares it with the first effects. The splash arms it after the cabin appears, and it fades away when the cabin leaves the screen.
- **Vehicles (`synth/recipes/vehicles.ts`):** `truck_engine_loop`, `tank_engine_loop`, `tank_tracks_loop`, `tank_turret_loop`, `tank_turret_stop`, `tank_lay`, `tank_cannon` x2, `track_snap`, `mounted_gun` x3, `gunship_gun` x3, `gunship_rotor_loop`, `gunship_turbine_loop`, `heli_rotor_loop`, `heli_turbine_loop`, `ac130_prop_loop`, `mortar_whistle` x3, `mortar_tube` x2, `lights_out`, `gunship_stricken`, `vehicle_horn`, `vehicle_fuel_leak`, `vehicle_explode` x2, `wreck_land` x2, `moto_engine_loop`, `quad_engine_loop`, `hover_engine_loop`, `jet_engine_loop`, `jet_turbine_whine_loop`, `jet_afterburner_loop`, `veh_drift_loop`, `veh_boost_whoosh` x2, `veh_afterburner_ignite` x2, `veh_vtol_shift`, `veh_gear_shift` x2, `veh_flare_pop` x2, `veh_crash_heavy` x2, `veh_board`, `veh_seat_click`, `bomb_release` x2, `bomb_whistle_loop`
- **Vehicle combat & damage samples (`sfx/vehicles`, 2026-11-24):** `veh_hit_light` (10 takes, bullets / minor damage / minor bumps, `playerHurt` level 0.30), `veh_hit_heavy` (3 takes, explosions / missiles / heavy damage / big crashes, `playerHurt` level 0.42), `veh_destroyed` (4 takes, total vehicle destruction — player vehicle blown up or enemy vehicle destroyed, `blast` level 0.45, near 32 m / far 520 m, fallback `vehicle_explode`), `aircraft_missile_fire` (44.1 kHz mono MP3, measured loudness 0.2493, `gunHeavy` level 0.27 — aircraft homing missile rail ignition & whoosh), `tank_cannon` (owner's `tank_cannon__4_.mp3`, 44.1 kHz mono MP3, measured loudness 0.2807, `blast` level 0.44, near 22 m / far 420 m — overrides the synth recipe)
- **The prisoner drone (`synth/recipes/vehicles.ts`, played by `enemies/outpost/airlift.ts`):** synthesized stand-ins, to swap for real ones: `liftdrone_rotor_loop` (four small props at a high buzz and a motor whine, 3D with Doppler, so it bends as it dives past), `liftdrone_snatch` x2 (the line snapping taut on the snatch: a whip crack, a twang and a clank), `cuff_click` x2 (cuffs closing, once a wrist; the hook taking him plays it at 0.7)
- **Juggernaut:** `juggernaut_step` x3, `juggernaut_charge`, `juggernaut_slam`, `juggernaut_armor_break`
- **Titan:** `titan_step` x3, `titan_roar` x2, `titan_stomp`, `titan_limb_break`, `titan_fall`, `titan_charge`, `titan_beam_loop`

### Perks, call-ins, powerups

- **Perk stingers:** `perk_bloodthirst` (= `perk_bloodthirsty`), `perk_chainStorm`, `perk_butcher`, `perk_skyfall`, `perk_chainReaction`, `perk_overdrive`, `perk_warthog`, `perk_end`
- **Call-ins:** `callin_ready`, `callin_target_loop`, `callin_confirm`, `callin_cancel`, `callin_denied`, `aa_lock`, `aa_launch`, `missile_incoming` x3, `orbital_charge`, `orbital_beam_loop`, `orbital_strike`, `orbital_focus`, `orbital_blast`, `blacksun_open`, `blacksun_loop`, `blacksun_implode`, `nuke_siren`, `nuke_incoming`, `nuke_blast`, `nuke_tail`, `siren_loop`
- **Chain Storm:** `lightning_arc` x4, `lightning_strike` x3, `electric_buzz_loop`
- **Powerups:** `powerup_quad`, `powerup_haste`, `powerup_vampire`, `powerup_ricochet`, `powerup_shock`, `powerup_ghost`, `powerup_magnet`, `powerup_regen`, `powerup_frostNova`, `powerup_timeWarp`, `powerup_end`, `powerup_spawn`, `powerup_idle_loop`, `vampire_drain`, `magnet_pull`, `frost_nova_blast`, `time_warp_in`, `time_warp_out`
- **Pickups:** `pickup_health`, `pickup_ammo`, `pickup_armor`, `pickup_megaHealth`, `pickup_heavyArmor`, `pickup_weaponCache`, `pickup_grenade`, `pickup_generic` (the first game's 400/800/1200 Hz steps). `pickup_quad` and the other powerup kinds alias to `powerup_*`
- **Weapon cache:** `cache_incoming`, `cache_land`, `cache_open`, `weapon_unlock`

### Progress and UI

- **Waves:** `wave_start`, `wave_start_hard`, `wave_clear`, `wave_tick`, `boss_alarm`, `boss_intro`, `boss_death`
- **Score:** `combo_tick` (pass `pitch` for rising combos), `combo_tier`, `combo_break`, `multikill`, `style_bonus`, `score_tick`, `highscore`, `game_over`
- **Sonar & Thermal chips:** `sonar_ping`, `thermal_activate` (owner's `thermalActivate.mp3`, 44.1 kHz mono MP3, measured loudness 0.1682, `reward` level 0.22 — played when toggling the Thermal visor on/off)
- **Elite Troops (3D, `enemies/outpost/elite`):** `elite_minigun_spinup`, `elite_minigun_spin_loop`, `elite_minigun_spindown` (the owner's three minigun spin recordings, `guns/minigun_spin*.mp3`, on the 3D loop mix, gain 1.15, near 10 m, far 130 m: the Heavy Gunner's warning; the same files and fallbacks as the player's 2D `minigun_spin*`), `elite_flail_shot` (the owner's `flail_shot` file on the enemy gun mix, level 0.36 through 22 m with the distant pack above). The minigun's roar is `enemy_minigun_loop`.
- **Flail LMG:** `flail_shot` (owner's `flail2Sound.wav`, 2026-12-03: stereo WAV averaged to mono, 0.1 ms lead-in cut, 30 ms fade at the end, 0.98 s, peaks -1.5 dB, 44.1 kHz 160 kbit/s MP3; measured loudness 0.400, `gun` level 0.34. The old `flailShot.mp3` measured 0.266, not the 0.385 the catalog had, so it played at 0.34 × 0.266 / 0.385 = 0.235; the owner found that too quiet, so the new one plays at the full 0.34, +3.2 dB)
- **Hit markers:** `hit_marker`, `hit_marker_head`, `hit_marker_kill`, `hit_marker_armor`
- **UI (ui bus, never slowed):** `ui_hover`, `ui_click`, `ui_back`, `ui_tick`, `ui_toggle`, `ui_slider`, `ui_error`, `ui_open`, `ui_close`, `ui_type`, `ui_confirm`
- **The Sandbox (`proving_ground`):** `proving_teleport` (sci-fi transit whoosh/chime on teleport fade), `proving_terminal_open` (tactical terminal PA click/chime on opening a kiosk or pad menu), `proving_range_clear` (short range-clear buzzer on clearing Shooting Range targets), `proving_air_raid` (distant air-raid siren pulse when Bombing Range air defences go Live)

### World

`jump_pad_idle_loop`, `barrel_hiss_loop`, `fire_roar_loop`, `fire_crackle` x3, `crusher_slam`, `crusher_rise`, `electric_floor_loop`, `electric_zap` x3, `lava_loop`, `lava_burn`, `steam_burst`, `elite_extinguisher` x2 (an Elite carrier's fire extinguisher, `docs/notes/elite-survival.md`), `metal_groan` x3, `alarm_klaxon`, `amb_core`, `amb_foundry`, `amb_refinery`, `amb_scrapyard`, `amb_transit`, `amb_ring`. The `amb_*` beds run themselves.

Office doors play `door_open` on release, `door_hinge` as they move and `door_close` when the catch actually seats.
After a breach, a hard rebound plays `door_stop` scaled by speed. The impact is a hollow `door_hit`, a broken catch
(`door_latch`), a boot and frame crack (`door_kick`) or a full `door_split`. Hits, splits and `door_land` each rotate
through three takes. Only the strongest falling board in a frame gets a landing sound, with at least 110 ms between
landings. These sounds share a six-voice limit.

Those are the timber pairs. Steel doors, lift doors and hatches play the same nine under `steel_`: `steel_door_open`, `steel_door_close`,
`steel_door_hinge`, `steel_door_stop`, `steel_door_kick`, `steel_door_latch`, `steel_door_hit`, `steel_door_split`, `steel_door_land`, stacks of
the wooden takes with `metal_clang`, `impact_metal` and `sheet_metal_destroyed`. Toughened glass plays them under `tempered_`:
`tempered_door_open`, `tempered_door_close`, `tempered_door_hinge`, `tempered_door_stop`, `tempered_door_kick`, `tempered_door_latch`,
`tempered_door_hit` (it crazes), `tempered_door_split` (the pane goes). A lift's doors slide on `lift_open` and `lift_close`, and caution
tape parts with `tape_snap`.

The Office plaza fountain plays `fountain_loop` at the basin and `fountain_step` (three splash variations) as you wade through it.

### Stealth (`synth/recipes/stealth.ts`)

- **Awareness & lockdown:** `stealth_suspicious` (subtle low metallic tension sting), `stealth_alert` (sharp brassy discovery sting), `stealth_lockdown` (two-tone industrial estate klaxon alarm burst)
- **Close quarters & estate security:** `stealth_takedown` x3 (tight muffled blade/cloth impact; alias `knife_hit`), `breaker_flip` x2 (heavy electrical switch clunk and power-down hum), `camera_beep` (sharp electronic surveillance chirp), `shutter_slam` (heavy ferro-steel blast shutter drop and lock thud), `bunker_overload` (rising hydraulic capacitor whine and pressure surge burst)

## Music

The Outpost uses a separate [private campaign score](../../tools/music/README.md). The briefing picks a track from the
`outpost` shuffle. It continues into insertion, and checkpoints through the War Room use the same playlist.
The rooftop switches to the looping `commander` cue. The closing film returns to the `outpost` shuffle. The campaign shuffle never feeds other missions or wave modes.

The regular lists are `menu`, `easy` (a run's early waves) and `hard` (from wave 10). Each is built at load from two manifests of the same
shape, `{ "menu": [{ "file", "title" }], "easy": [...], "hard": [...] }`:

| Manifest | What it lists | In the repo | On the public site |
|---|---|---|---|
| `public/audio/ost/manifest.json` | The game's own soundtrack, `public/audio/ost/<list>/<slug>.mp3` | Yes, with the files | Empty playlist, no tracks |
| `public/audio/music/manifest.json` | The owner's placeholder songs, which are commercial releases | The manifest only. `.gitignore` ignores everything else under `public/audio/music` | Empty playlist, no tracks |

The public site streams the campaign score when `VITE_MUSIC_BASE_URL` is configured. The Pages workflow sets
`OP2_DEMO_BUILD=1`. In this mode `tools/build/assets.ts` skips both folders when copying assets and writes empty
playlists to the output. Local source files stay intact. An ordinary local build keeps both playlists.

Rules that must stay true:

- Nothing under `public/audio/music` except its manifest is ever committed. `src/audio/music.test.ts` asks git.
- A track of the game's own lives in `public/audio/ost` and is put in that manifest by the renderer (`tools/music/render.ts`), never
  by hand into the placeholder manifest.
- Either manifest may be missing, empty or broken, and the other still plays.

**Order** (`playlist.ts`). The game's tracks and the placeholders take turns, each from its own shuffle bag, starting with one of the
game's. The same track never plays twice running unless it is the only one there is. At load the player asks the server for one
song of the placeholder manifest (a `HEAD` request, `sampleFile` in `playlist.ts`). If it is not there, or the answer is an HTML
page, the placeholders are left out for the session: that is a clone, which has the manifest and none of the songs, and it plays
the game's own tracks with no failed requests. A single file that will not load on a machine that has the rest is dropped for the
session after one attempt. A list with nothing in it borrows another (`FALLBACK`: easy from hard then menu, hard from easy then menu, menu from easy then
hard), and two states that share a list keep the track that is playing. A missing Commander track falls back to the Outpost playlist. With no campaign tracks the level stays silent.

**Flags.** `?music=ost` plays only the game's own tracks and never asks for the placeholder manifest. `?music=local` plays only the placeholders.

**Track name.** When a track really starts to sound, audio emits `music:track` `{ state, title, file, original }` (declared in
`music.ts`). The HUD shows the name top centre for 7 s, over the menu and in a run (`ui/hud/nowplaying.ts`): `OST` for the game's own,
`LOCAL` for a placeholder.

**Tracks.** Both menu tracks are rendered by `tools/music` from the song files named here. Numbers are ffmpeg's `ebur128` on the MP3.

| List | Title | File | Song file | Tempo, key | Length | Loudness, range, true peak |
|---|---|---|---|---|---|---|
| menu | Blue Hour Briefing | `audio/ost/menu/blue-hour-briefing.mp3` | `tools/music/songs/blue-hour-briefing.ts` | 172 BPM, F minor | 3:01, 3.37 MB | -8.4 LUFS, 7.9 LU, +1.7 dBFS |
| menu | Clerical Violence | `audio/ost/menu/clerical-violence.mp3` | `tools/music/songs/clerical-violence.ts` | 184 BPM, A minor | 3:10, 3.17 MB | -8.0 LUFS, 7.1 LU, +1.8 dBFS |

The menu placeholder they sit beside measures -7.9 LUFS, 7.1 LU, +1.9 dBFS.

## API

`createAudio(ctx)` returns an `AudioEngine`, which implements `AudioSystem` in `src/core/contracts.ts`: `play`, `playOneOf`, `layer`,
`startLoop`, `duck`, `music`, `setVolumes`, `setListener`, `unlock`, `has`. `LoopHandle` has `alive`, `setVolume`, `setPitch`,
`setPosition`, `stop`, and every method is safe after the voice is gone. `startLoop` returns a dead handle if the id has not rendered
yet, so anything started in the first seconds of a boot should retry on `!handle.alive`.

For tests and sandboxes only: `opened` and `ready` promises, `stats()`, `buffersOf(id)`, `levelOf(id)`, `leadTrim`, `setRoom(id)`,
`mixerForTests`, `musicForTests`.

For the F4 overlay: `window.__op2.audio` is `stats()`, and `window.__op2.stats().audio` is one line:

```
running clock 1.00 under 0% | voices 31/40 step 0 hrtf 1 loops 3 | thinned 212 refused 4 | duck 0.12 limit -3.8 dB
```

Read from left to right: the context's state, audio seconds per wall second, share of audio lost to underruns, voices in use against the budget,
the load step, then what the mix gave up. `debug.ts` shows only the fields it names, so the overlay needs one line added there by its owner:
`` `audio    ${stats.audio ?? '-'}` ``.

## Budget

`budget.ts` holds the rules. A healthy fight sits under 60% of the budget and none of this happens.

| When | What gives way, in order |
|---|---|
| Mix over 60% of the budget | Non-critical sounds below a rising level floor (`thinnedQuiet`), then repeats within a family (`thinnedRepeat`) |
| Budget spent | The weakest voice is cut for a stronger sound, or the weaker sound is refused (`droppedBudget`) |
| A family or id at its cap | Its weakest or oldest voice is retriggered, or the sound is refused (`droppedFamily`) |
| The render thread falling behind | The load governor drops from 40 voices to 28, then 18, and takes HRTF away. Voices past the budget fade out, one a frame. Six clean measurements, 12 s, give one step back |

**Critical** sounds skip every row above. They are the player's guns and gun loops, hit markers and other reward blips, headshot layers and `head_pop`, stingers,
the player's own hurt, and UI. A critical sound is never refused and never thinned, and only another critical sound can take its voice.

Priorities are in `MIX` in `mix.ts`, with the bands written out there.

## How it loads

The effects bank starts when the audio device opens, alongside map construction. The loading screen waits up to
four more seconds for effects after the first hidden draw. Music and dialogue have their own loaders. The browser
can still require a user gesture to start playback.

1. The constructor calls `enumerateDevices()` to start the browser's audio service without blocking. It creates
   the context when that answers or after six seconds. Until then the engine remembers volumes, music and unlock.
2. Built games fetch `audio/sfx/packs.json` and content-hashed packs made by `tools/build/soundPacks.ts`.
   Packs download one at a time, starting with movement, starting weapons and melee, then the `sump_` creatures
   on the four Sump maps (`sampleDefs(true)`), which have a pack of their own. Packs with waiting decoders get priority after that. Each decoder gets a fresh copy of the original encoded bytes. The index gets two
   attempts of five seconds each. Each pack gets one retry on a transient failure, including a timeout.
   Each attempt allows 15 seconds without headers or stream progress and up to two minutes overall.
   If two consecutive packs time out on their last attempt, the four decoders switch to individual files
   for the remaining queue. A pack 404 triggers one uncached index refresh per bank. Waiting decoders
   look up the new pack and byte range by filename. Completed hashes need no second download.
   Dev games, missing cues, bad byte ranges and unavailable packs use individual files.
3. During loading, `SoundBank` yields between short batches of reverb setup, decoding and recipe work.
   `sampleDefs` orders the samples and `renderRank` orders the synth variants. The load wait covers both.
4. After a timeout, unfinished jobs use idle time. An unavailable effect can play its fallback or be skipped.
   `want` prioritizes the requested cue and related samples. Check `stats().missed` for skipped voices.

## Tuning knobs

| Want | Change |
|---|---|
| Balance between kinds of sound | `MIX` in `mix.ts`, then `over` on a recipe or the third argument of `sample()` |
| Voice budget, what counts as overload | `VOICE_BUDGETS`, `CLOCK_FLOOR`, `UNDERRUN_CEILING`, `CALM_WINDOWS` in `budget.ts` |
| How early and how hard a crowded mix thins | `THIN_FROM`, `FULL_FLOOR`, `FULL_REPEAT_GAP` in `budget.ts` |
| Pool sizes, HRTF | `VOICES_3D`, `VOICES_2D`, `VOICES_UI`, `HRTF_VOICES`, `HRTF_RANGE` in `AudioEngine.ts` |
| What must never drop | `critical` on a class in `mix.ts`, or in `over` on one sound |
| How many landings are heard | `LANDING_RATE`, `LANDING_BURST`, `LANDING_RANGE` in `reactions.ts`, `flesh` in `mix.ts` |
| Limiter, music level | `limiter` settings and `Mixer.setVolumes` in `mixer.ts`. Music reaches unity at 100%. Each duck expires independently. |
| Slow-mo filter, duck speed | `Mixer.update` |
| Room size | `ROOMS` in `reverb.ts`. `t60` is low, mid, high. `MAX_IMPULSE` is the longest tail |
| Distance | `attenuation`, `airCutoff`, `wetness` in `voices.ts`. Per sound: `near`, `far`, `send` |
| When health starts to sound bad | `HEALTH_DULL_START`, `HEALTH_DULL_FULL` in `foley.ts` |
| Crossfades | `FADE_INTO`, `TRACK_FADE` in `music.ts` |
| Which track comes next, what an empty list borrows | `Playlist`, `FALLBACK` in `playlist.ts` |
| How long the track name shows | `SHOWN` in `ui/hud/nowplaying.ts` |
| A track's loudness, ceiling, master EQ | `master` in its song file under `tools/music/songs`, then render it again |
| Largest MP3 a track may be | `MAX_BYTES`, `MAX_KBPS` in `tools/music/render.ts` |
| Load speed against load cost | `RENDER_THREADS`, `DECODE_THREADS`, `*_PATIENCE_MS` in `bank.ts`. Order: `sampleDefs` and `RENDER_TIERS` in `catalog.ts` |
| Casing density, hit marker spacing | `CASING_GAP`, `MARKER_GAP` in `reactions.ts` |
| How heavy each round lands, body hit levels and spacing | `hitWeight`, `bodyHitLevels`, `HIT_GAP` in `reactions.ts`. Voices: `BODY_HIT` and the three packs in `catalog.ts`, `machine_clang`'s `over` |
| Rounds into the dead | `corpseSound` and `CORPSE_KNOCK_GAP` in `gore/index.ts`. Voices: `corpse_body` and `corpse_punch` in `catalog.ts` |

## Testing

```
npx vitest run src/audio
node tools/shot.mjs --url "/?sandbox=audio&mode=idle" --script tools/scripts/audio-report.mjs --wait 500   # writes tools/out/audio-report.json
node tools/shot.mjs --url "/?sandbox=audio&mode=idle" --script tools/scripts/audio-sheets.mjs --wait 200 --w 1248 --h 672
node tools/shot.mjs --url "/?sandbox=audio" --wait 30000                                                     # every id in order, then polyphony load
AS_LABEL=x node tools/shot.mjs --url "/?autostart=1" --script tools/scripts/audio-stress.mjs --wait 1000 --timeout 178   # the real game under fire, writes tools/out/audio-stress-x.json
node tools/shot.mjs --url "/" --script tools/scripts/music-live.mjs --out tools/out/music/live.png --dpr 2 --w 1440 --h 900 --wait 1000 --timeout 170 --quiet   # the soundtrack: both manifests, the public build's one, the order, the track name
npx vitest run src/audio/music.test.ts          # playlist rules, and that the placeholder songs cannot be committed
npx vitest run tools/music/engine/engine.test.ts   # the offline renderer
node tools/shot.mjs --url "/?sandbox=audio&mode=idle" --script tools/scripts/audio-cost.mjs --wait 500 --timeout 175     # what each piece of the graph costs
```

**The soak is the test that matters.** The sandbox can only show that the rules work. Only the real game, with a moving player, shows what the
render thread pays. Read `underrunShare` and `clockRate`, not voices. Do not tap the graph with an AudioWorklet to measure it: that moves rendering to a worklet
thread and read as 99% capacity on an idle game. `tools/shot.mjs` runs Chrome with `--mute-audio`, so output goes to a fake device. Underruns are real there,
but nobody can hear them.

The tests read `tools/out/audio-report.json` for the level and envelope of every real render, and skip that part if the file is missing.
Run the report after changing a recipe. For a layered sound where a later note masks its first attack,
`Synth.accentAttack(gain)` emphasizes the first 5 ms and returns to unity by 7 ms before normalization.

## What was failing, and how it was found

The owner said the audio gave up in a big fight. It did, and the cause was none of the usual suspects.

**Cause.** Chrome renders a context's whole graph on one thread. Each frame, `update()` wrote `setTargetAtTime` to every moving 3D voice's filter, gain and
send, and `.value` to the panner and listener positions. All of those params were a-rate, the default. One automation event on an a-rate param puts Chrome on
its sample-accurate path: the biquad recomputes its coefficients for each of 128 samples and the panner its azimuth for each. A moving listener does that
to every panner at once. Measured offline, 48 moving voices cost 0.57 of real time, 0.88 with stereo sources, against 0.05 for the same voices standing still and 0.09
moving at k-rate.

**How it degraded.** Past about 35 voices with a moving player, on a machine with anything else to do, the thread needed more than a buffer's length for each buffer, so every callback came in late.
`ac.playbackStats` counts that as an underrun, about 170 a second, and a real device plays it as crackle. The audio clock then ran slow, down to 0.38 of real
time. Sounds lasted longer in real time while the game kept asking at the same rate, so voices rose to 70 and the thread fell further behind. That is the giving up.
It cleared when the shooting stopped or the machine freed up, so it came and went with the fight.

**Why the old numbers looked clean.** The sandbox's voices stood still with a still listener, so nothing was ever automated and the expensive path was never reached.
It also counted voices and level, which stay fine. It never read underruns or the clock.

**Ruled out, with logs.** Allocator starvation: 20 refusals in 130 s, and no must-play id was ever refused. Limiter or duck stuck low: both recover to 0 in a pause.
NaN at the output: 0 reads. Output going silent: 0 of 148 reads while firing. Loop leaks: 2 to 7 loops, stable. Voice leaks: voices fall to 1 in a pause. Context suspended
or interrupted: it stayed running. The 4x clipper: 0.1% of real time, so it stays. Node growth: `AudioBufferSource` nodes pile up to a few thousand and go at each
garbage collection, which is how they are meant to work.

**The fix.** Every param a frame writes is now k-rate, including the listener's. 3D voices fold to mono at their first node, with level compensated. HRTF lives on 3 fixed voices rather than being
switched per play, which rebuilt the panner under the render thread's lock. Distance is rewritten at 15 Hz per voice and only past a 3% change. Pools went from 48+32+10 to 32+18+6, under a budget of 40.
Impulses stop at 4 s. See "Budget" for what happens when the mix is full anyway.

## Measured

All in real Chrome at the harness's low priority, on the M1, in the real game unless it says otherwise.

Before and after, from `tools/scripts/audio-stress.mjs`, bot firing the SMG and Buzzsaw with perks, up to 48 enemies. Other agents shared the machine in every run, and it was busier for the
after runs: load average 29 to 40, against 13 to 27. The after runs also had music playing, and this before run did not.

| Firing, no CDP | Before | After |
|---|---|---|
| Seconds with over 3% underrun | 50 of 73 | 1 of 27, and 1 more on resuming from hidden |
| Underrun events in the run | 8748 | 261 and 631, in two runs |
| Slowest audio clock | 0.38 | 0.97, and 0.74 for one second on resume |
| Voices, mean and peak | 45, 69 | 31, 38 |
| Must-play sounds refused or thinned | 0 | 0 |
| Limiter, mean and worst | -6.5, -11.6 dB | -4.8, -10.5 dB |

With CDP on and music playing, render capacity fell from a mean of 0.82 and peak of 0.998 to 0.75 and 0.90. That run kept only 12 samples, because CDP's stream of node events delays
`page.evaluate`. An idle game reads 0.10 and a bare oscillator 0.004. Capacity in a real fight reads far higher here than the offline cost says, because this machine is shared and
nice 19. Read it as relative. The soak's "smg" phase is deliberately past anything a player reaches: 200 to 300 sound starts a second.

Pause, then a hidden tab, then back: voices drop to a few in a pause, the limiter and duck return to 0, the context goes to `suspended` and back to `running`, and sound continues. Requests made during the forced
hidden phase count as `notRunning`, and a really hidden tab does not ask.

A soak cannot run past 3 minutes here. Nothing in the logs grows with time, but an hour-long session has not been run.

| What | Result |
|---|---|
| First `AudioContext`, cold | 1020 to 1465 ms blocking. After the warm-up, 5 ms |
| Audio's blocking setup in a real boot | 14 to 17 ms, down from about 1400 ms |
| Sounds ready when the run starts | 279 of 279 synth ids, 68 of 68 sample ids |
| Main-thread load work | 1.3 to 1.5 s, nearly all in idle gaps. 48 to 139 ms of it was forced during the boot. Longest job 45 to 91 ms |
| Plays lost to a sound not being ready | 0 |
| Warnings past Nyquist | 0, from 18 recipes that asked for 22 to 58 kHz |
| Per frame in a fight | `update` 0.12 ms average, 1.7 ms worst. `play` 0.18 ms average |
| Buffers in memory | 121 MB, 553 s of audio |
| Unknown ids in a fight | 0. Static scan of `src/`: 0 |
| Casings, 18 s fight | 139 to 192 bounces became 76 to 86 sounds |
| Slow-mo at 0.25 | `rocket_fire` rate 0.25, `perk_slowmo` rate 1, `amb_core` rate 0.25, music low-pass 420 Hz, all back to 1 and 20 kHz afterwards |
| Duck on `hellfire_rocket_blast` | Music gain 0.45 at 250 ms |
| Low health at 19 of 100 | Low-pass 1520 Hz, `heartbeat_loop` rate 1.39, limiter untouched by it |
| Music | Menu on splash click, easy on Play, hard at wave 10 (0.10 / 0.90 crossfade 0.6 s in), menu on quit and on game over. Pause holds the track at 51.40 s and resumes from there |
| Soundtrack, this machine (`music-live.mjs`) | Nothing plays before the first click. After it a track of the game's own starts, 2.5 s of audio in 2.5 s, peak 0.64 to 0.80 at the deck in its first seconds. Menu list of 3 (2 of the game's): nine tracks in a row alternate game, placeholder, with no repeat. Easy 13 and hard 11, all placeholders, play as before |
| Soundtrack, placeholder manifest emptied as the public build does | Menu list is the 2 game tracks, which alternate. Easy and hard are empty and borrow them. No placeholder file is requested. Zero console errors |
| `?music=ost` | Lists hold only the game's tracks. The placeholder manifest is not requested |
| Track name | `OST Clerical Violence` top centre over the menu, opacity 1 two seconds in. In a run (`?autostart=1`) the `LOCAL` chip shows top centre at opacity 1, clear of the wave counter and the minimap |
| A clone: placeholder manifest, no songs (`tools/out/ost-fix/live.mjs`, every placeholder MP3 answered with Vite's HTML page) | One `HEAD` request for one song, then menu 2 of the game's tracks, easy and hard 0. Menu to easy to hard to menu keeps the playing track with 0 ms of silence. No failed loads, no warnings |
| Rooms | Each of the six zones sets its room and bed. T60 measures 3.7 / 6.7 / 1.7 / 0.8 / 2.7 / 1.0 s for core, foundry, refinery, scrapyard, transit, ring |
| Beds from real player state | `wallrun_loop` 0.36 on a real wall run. `slide_loop` 0.28. `speed_wind_loop` 0.50 at 42 m/s. `slam_fall_loop` 0.37 at -57 m/s. All stop with the state |
| Output in the soak | Peak 0.97 after the limiter and clipper. No NaN, no silent read while firing |
| Sample packs | 56 files, 0.38 MB. No clipped sample. First sound within 3 ms of the start. Lengths 0.13 to 1.2 s. Mix level 0.06 to 0.18, against 0.10 to 0.22 for the synth gore around them |
| `enemy_headshot3` | 0.799 s cut from the live buffer in the real game. Peak 0.71 kept |

## Original soundtrack: writing a track

Owned files: `tools/music/**`, `public/audio/ost/**`. A track is a TypeScript file that describes the song: patterns, notes,
automation. `tools/music/render.ts` runs it through an offline synth and sequencer in plain Node and writes the audio. Every sound
is synthesized. There are no samples, no network, and no dependencies beyond `tsx`, with `ffmpeg` and `lame` for files.

```
nice npx tsx tools/music/render.ts <slug>                  # whole song: MP3 into public/audio/ost/<list>/, its manifest line,
                                                           # WAV, report (.json) and spectrogram (.png) in tools/out/music
nice npx tsx tools/music/render.ts <slug> --draft          # whole song, nothing written under public/
nice npx tsx tools/music/render.ts <slug> --bars 24:40     # only those bars (end exclusive): seconds, for working on a part
nice npx tsx tools/music/render.ts <slug> --solo sub,pad   # only those tracks. Add --pic for a spectrogram of a part
nice npx tsx tools/music/analyze.ts <file> [--bpm n] [--pic]   # the same measurements for any audio file
# Flags may come before or after the slug.
nice npx vitest run tools/music/engine/engine.test.ts --testTimeout=60000
```

`tools/music/songs/<slug>.ts` default-exports `() => Song`. A slug starting with `_` never ships (`_selftest` is one of everything
the engine makes). Start from `blue-hour-briefing.ts`, which is the plainer of the two.

### Rules that must stay true

- **Same file, same bytes.** Nothing reads the clock or `Math.random`. Random choices come from `song.rng(label)` or a `seed`.
- **Positions on the timeline are beats, lengths given to instruments are seconds.** `song.bar(b, beat)` is a position in beats
  (bars count from 0), `song.s(beats)` is seconds. Notes inside a `line` are seconds from the start of that line.
- **Clips that are synthesized per note are added as functions**, `track.add(beat, () => tone(...))`, so they are made only when
  the track is mixed. A song never holds more than a few full-length buffers. Give a `key` when the same clip repeats (a drum hit,
  an arp note) and it is rendered once per track. Pre-rendered one-shots (`const K = kick()`) are added directly.
- **Effects work in place on stereo buffers.** An effect on a track is `(buf, ctx) => void`. Anything that follows the song uses the
  factories on `Song` (`duck`, `filter`, `vol`, `gate`), which line up with the bars even in a partial render.
- **The low end is one mono voice at a time.** One sub track, ducked by the kick, and everything else high-passed above it. The
  master makes everything under 120 Hz mono.
- **The master lands on `master.target` LUFS by itself.** Do not chase loudness with track faders. Read the limiter line of the
  report: a mean over about 1.5 dB or a maximum over about 4 dB means the mix is being crushed and needs balancing, not more push.
- **No samples, no downloads, no melodies from existing songs.** Reference tracks are measured, never copied.
- **Do not hand-edit `public/audio/ost/manifest.json`.** The renderer owns each song's line.

### The shape of a song file

```ts
import { Song, midi, line, chordOf, kick, snare, hits, breakKit, breakLoop, chop, reverb, type Patch } from '../engine';

const PAD: Patch = { osc: [{ wave: 'saw', voices: 7, detune: 17, spread: 0.9 }], amp: { a: 0.4, d: 1, s: 0.85, r: 1 },
  filter: { type: 'lp', cutoff: 2400, q: 0.6 }, hp: 250, gain: 0.16 };

export default function build(): Song {
  const song = new Song({ title: 'My Track', slug: 'my-track', list: 'easy', bpm: 150, bars: 112, key: 'A minor', master: { target: -7 } });
  const { s, bar } = song;
  song.section('intro', 0, 16);                               // named in the report, with its own level and band balance
  const hall = song.bus('hall', b => reverb(b, { decay: 3 }), -4);

  const drums = song.track('drums', { gain: -2 });            // a group: other tracks play into it
  const K = kick({ freq: 50, drive: 3 });
  const one = song.track('kick', { out: drums, gain: -3 });
  const kicks: number[] = [];
  for (let b = 16; b < 48; b++) for (const { step, level } of hits('x...x...x...x...')) {
    one.add(bar(b, step / 4), K, { gain: level });
    kicks.push(bar(b, step / 4));
  }
  const pad = song.track('pad', { gain: -6 }).send(hall, -8).fx(song.duck(kicks, { depth: 0.5, release: 0.2 }));
  for (let b = 0; b < 48; b += 4) pad.add(bar(b), () => chordOf(PAD, ['A3', 'C4', 'E4', 'G4'].map(midi), s(16)));
  return song;
}
```

### Timeline (`engine/song.ts`)

| | |
|---|---|
| `new Song({ title, slug, list, bpm, bars, key?, tail?, seed?, master? })` | `list` is `menu`, `easy` or `hard` and decides the folder and manifest list. `tail` is seconds of ring-out after the last bar, 2 by default |
| `song.bar(b, beat?)`, `song.s(beats)`, `song.rng(label)` | Beats at the start of bar `b`. Seconds. A seeded random stream (`next`, `bi`, `range`, `int`, `pick`, `chance`) |
| `song.track(name, { gain, pan, out, mute })` | `gain` is the fader in dB. `out` is another track to play into (a group), which then runs its own effects over the sum |
| `track.add(beat, clip, { gain, pan, key })` | `clip` is a buffer or a function returning one. `gain` is linear |
| `track.fx(...effects)` | Inserts, in order, before the fader |
| `track.send(bus, dB)` or `track.send(bus, lane)` | After the fader. A lane is linear gain |
| `song.bus(name, effect or [effects], dB)` | A send return into the master. Use reverbs and delays at their default `mix: 1` here |
| `song.lane([[beat, value, curve?], ...])` | Automation. `curve` says how the value arrives at that point: `lin` (default), `exp` (for Hz), `ease`, `hold`. `lane.at(beat)` reads it, for per-note values |
| `song.duck(beats, { depth, attack, hold, release, curve })` | Sidechain pump from a list of beats (the kicks). `depth` 0..1 |
| `song.filter(mode, hzOrLane, q, poles?)`, `song.vol(lane)`, `song.gate(pattern, stepBeats, { floor, duty, mix })` | A swept filter, level automation, a rhythmic gate locked to the grid |
| `song.section(name, fromBar, toBar)` | For the report only |
| `song.master` | `target` (LUFS), `ceiling` (dB, -1), `hp` (26), `monoBelow` (120), `eq` (bands), `glue` (a compressor or null), `clipKnee` (dB under the ceiling where the clipper starts, 0 for off), `width`, `limiter` |

The master chain is: mono lows, high-pass, EQ, glue compressor, gain to reach the target, soft clipper at twice the sample rate,
look-ahead limiter. The gain is found by trial, so the result is within 0.1 LU of `target`.

### Pitched sounds (`engine/synth.ts`)

A `Patch` is oscillators into a filter into an amp envelope. `line(patch, notes, opts)` plays a list of notes as one continuous
voice, `tone(patch, note, seconds, vel)` is one note, and `chordOf(patch, notes, seconds, vel, { strum })` stacks several. The same
three exist for FM as `fmLine`, `fmTone` and `chordOf` with an `FmPatch`.

| Patch field | |
|---|---|
| `osc: [{ wave, level, semi, cents, voices, detune, spread, pw, pwm, reset }]` | `wave`: `saw`, `square`, `pulse`, `tri`, `sine`, `noise`, band-limited. `voices` with `detune` (cents) and `spread` (0..1 stereo) is unison: 7 voices is a supersaw. `reset` starts every note at phase 0, for basses and acid |
| `amp: { a, d, s, r }` | Seconds, and sustain 0..1 |
| `filter: { type, cutoff, q, env, shape, key, lfo, drive, vel }` | `type`: `lp`, `hp`, `bp`, `notch` (state variable, 12 dB) or `ladder` (24 dB, saturating, `q` 0..1 is resonance). `env` is octaves of sweep by `shape`, an envelope of its own. `key` is key tracking, `lfo: { rate, depth }` is in octaves |
| `hp` | A fixed high-pass after the filter. Use it on everything that is not the bass |
| `pitchEnv: { semi, time }` | Starts off pitch and returns: a negative `semi` swoops up into the note, as a hoover does |
| `vibrato: { rate, cents, delay }`, `glide`, `glideAll` | `glide` is the seconds a slide takes |
| `drive`, `shape` | Saturation before the amp envelope: `tanh`, `soft`, `hard`, `fold`, `asym`, `diode` |
| `gain`, `velAmp`, `accent` | `accent` is the extra level and filter envelope of an accented note |

A note is `{ t, dur, note, vel?, slide?, accent? }`. `slide: true` ties into the note from the one before: no retrigger, and the
pitch glides by `glide`. The earlier note must end within 60 ms of it. That is how acid lines, sub slides and legato leads are
written. `opts.mod` takes `pitch(t)` (semitones), `cutoff(t)` (a multiplier) and `amp(t)` for anything else, such as a riser.

`FmPatch.ops` is a list of modulator-into-carrier pairs: `{ ratio, carrier, index, decay, sustain, fb, level, cents, pan }`.
`index` is the depth at the start of the note and falls to `sustain` of itself over `decay`. A pair at ratio 1 with a short, quiet
pair at ratio 11 to 14 is an electric piano. Ratio 3.5 with a fast decay is a bell. Feedback (`fb`) towards 1 turns it into a bass.

Starting points, all in the two song files: sub (`SUB`), reese and mid bass (`REESE`, `MID`), supersaw pad and strings (`PAD`,
`STRINGS`), soft lead (`LEAD`), rave stab (`STAB`), hoover (`HOOVER`), acid (`ACID`, in `clerical-violence.ts` and `_selftest.ts`),
plucked arp (`PLUCK`), electric piano and bell (`KEYS`, `PIANO`, `BELL`). `midi('F#1')`, `chord('A3', 'm9')`, `degree(root, scale, n)`,
`CHORDS` and `SCALES` are in `engine/core.ts`.

### Drums and one-shots (`engine/drums.ts`)

Each returns a buffer peaking at 1, so render once and place many times.

| | |
|---|---|
| `kick({ freq, punch, sweep, punch2, sweep2, hold, decay, click, drive, shape, lp, hp })` | `freq` is the resting pitch, `punch` the Hz above it at the first sample and `sweep` how fast that falls. `drive` 1 to 2 is clean, 4 to 6 is a hard techno kick, 10 and up with `shape: 'hard'` squares it into a hardcore kick: lengthen `hold` and `decay` for its tail |
| `kickRumble(kickBuffer, { dur, decay, lp, drive })` | The low rumble that follows a techno kick. Place it a sixteenth after each kick and duck it |
| `snare`, `clap`, `rim`, `hat` (`decay` 0.04 closed, 0.3 open), `ride`, `crash` (stereo), `tom`, `shaker`, `perc` | See the option types |
| `noiseSweep({ dur, from, to, levelFrom, levelTo, curve, tremFrom, tremTo })` | Risers and downlifters, stereo |
| `impact()`, `subDrop()` | The boom on a drop, and a sine falling through the lows |
| `reversed(buf)`, `repitch(buf, semitones)`, `dulled(buf, lpHz)` | A reversed crash ending on the drop, a snare roll that rises, a ghost note |

`hits('x...x.o.')` turns a pattern into `{ step, level }`. `X` is 1, `x` 0.8, `o` 0.5, `1`-`9` ninths, `.` a rest. Spaces and `|`
are ignored. `euclid(hits, steps, rotate)` makes an evenly spread pattern.

### Breaks (`engine/breaks.ts`)

`breakKit({ seed, kick, snare, hatDecay, hatMetal })` is an acoustic-sounding kit. `breakLoop(kit, spec)` plays one or two bars on
it, uneven as a drummer is (`swing`, `human`, `loose`), then glues it with a room, a compressor (`squash`), saturation (`drive`) and
optionally an old sampler's `crush`. The loop has no seam. `spec.bpm` is the tempo the drummer plays at: chopped at a faster song
tempo it comes out higher, as a sampled break does (136 into 184 is five semitones up).

`chop(loop, pattern, { bpm, step, slice, pitch })` resequences it. One token per `step` beats (0.5 by default, 0.25 for sixteenths),
and slice numbers count in the same unit from the start of the loop:

```
4      slice 4            _      hold the last slice      -      rest
4r     reversed           4x3    three hits in the step   4h     half the step, then a gap
4p-5   five semitones down       4x4u7   a four-hit roll rising seven semitones       4x4d12  falling
4g60   at 60% level
```

`parseChop(pattern)` gives the steps as objects, for editing by code: `clerical-violence.ts` rolls dice over them (`mutate`) while
keeping the backbeats in place. Layer a clean kick and snare over the break for weight, and high-pass the break at about 110 Hz.

### Effects (`engine/fx.ts`)

`eq(buf, bands)`, `filt(buf, mode, hzOrCurve, q, poles)`, `drive(buf, { amount, shape, lp, hpPre, mix, bias })`, `crush`,
`chorus(buf, { rate, depth, delay, mix, voices, feedback })` (a flanger with a short `delay` and `feedback`), `delay(buf, { time,
feedback, lp, hp, pingpong })`, `reverb(buf, { decay, size, damp, lowCut, predelay, hp })` (`size` 0.5 a room, 1 a plate, 1.8 a hall),
`compress(buf, { threshold, ratio, attack, release, knee, makeup, mix, key })`, `widen`, `monoBelow`, `autopan`, `softClip`, `limit`,
`fades`. `duckCurve` and `gateCurve` are what `song.duck` and `song.gate` are made of.

### Measuring

Nothing here can listen, so every pass ends in numbers and a picture. The render prints, and saves in `tools/out/music/<slug>.json`:

- **Each track**: clips, peak and RMS after its fader, CPU seconds. The quickest way to see that a part is 10 dB too quiet.
- **Master**: loudness, short-term maximum, range, peak, crest, how many dB it was pushed, what the glue and the limiter took. This
  crest is the WAV's. Encoding adds 2 to 3 dB of peak, so it reads 2.5 to 3 dB lower than the same track as an MP3.
- **Stereo**: correlation (1 is mono), side level, what is lost in mono.
- **Bands**: the share of the energy in seven bands, for the whole song and for each section.
- **4-bar RMS**: the arrangement as a row of numbers. A drop should stand 3 to 6 dB over the intro.
- **The MP3**, measured again by ffmpeg, which is the number that is matched against the list, and decoded for its sample peak and
  crest. Compare that crest, not the master's, with `analyze.ts` on a reference, which reads MP3s.

`tools/out/music/<slug>.png` is the spectrogram: open it. The meter agrees with ffmpeg's `ebur128` to 0.1 LU (`engine/meter.ts`).

What the placeholders measure (`analyze.ts` on their MP3s, so the crest is an MP3's), which is what "matches the list" means:

| List | Tracks | Loudness, LUFS | Range, LU | Crest, dB | Tempo, BPM | Length | Bands: sub, bass, low mid, mid, high mid, high, air |
|---|---|---|---|---|---|---|---|
| menu | 1 | -7.9 | 7.1 | 11.5 | about 174 (the estimator said 167) | 6:17 | -9.6, -3.6, -7.2, -8.8, -12.9, -13.4, -15.7 |
| easy | 13 | median -5.5, from -12.0 to -3.2 | 2.3 | 8.0 | 146 to 160 | 5:26 to 7:08 | -7.9, -2.6, -10.2, -13.1, -11.8, -15.1, -20.8 |
| hard | 11 | median -8.8, from -17.6 to -6.7 | 5.1 | 10.8 | 170 to 180 for most | 5:57 to 9:38 | -6.6, -3.6, -9.3, -10.3, -12.2, -15.3, -19.4 |

The two menu tracks against the menu reference, all three measured the same way, by `analyze.ts` on the MP3:

| | Blue Hour Briefing | Clerical Violence | Placeholder |
|---|---|---|---|
| Loudness, range | -8.4 LUFS, 7.9 LU | -8.0 LUFS, 7.1 LU | -7.9 LUFS, 7.1 LU |
| True peak, sample peak | +1.7, +1.2 dBFS | +1.8, +1.4 dBFS | +1.9, +1.2 dBFS |
| Crest | 12.2 dB | 12.0 dB | 11.5 dB |
| Stereo correlation, side, mono loss | 0.76, -8.6 dB, 0.57 dB | 0.73, -8.1 dB, 0.62 dB | 0.72, -7.8 dB, 0.66 dB |
| Bands | -10.0, -3.9, -6.8, -8.1, -12.7, -12.7, -16.0 | -9.3, -5.2, -5.8, -7.5, -12.0, -12.6, -16.1 | -9.6, -3.6, -7.2, -8.8, -12.9, -13.4, -15.7 |
| Limiter (from the render report) | 2.5 dB at most, 0.7 dB mean | 2.2 dB at most, 0.6 dB mean | |

How the two were made, as a starting balance (RMS of each track while it plays, after its fader): drums group -17, sub -16 to -18,
mid bass -22, pad -24 to -26, keys or stabs -22 to -24, lead -23, bell and arp -29 to -31, with the reverb return peaking near -12.
The first pass of both had the drums and sub right and everything else 6 to 8 dB too quiet, which read as a dark, narrow, drum-only
mix: mid band -12.5 where the reference has -8.8, and correlation 0.95. Blue Hour Briefing took five passes and Clerical Violence
four: balance, tone (pad cutoffs, low-mid clean-up, a tighter kick sweep, the stabs and lead brought back 1.5 dB), the half-bar gap
before the second drop and stereo width, then the master (an easier glue compressor, which raised the range from 6.4 to 8.4 LU).
A review pass then fixed wrong notes (below) and the width: pads widened to 1.7 and the master to 1.2 and 1.1 (`master.width`,
which acts above the 120 Hz mono split), which took the correlation from 0.85 and 0.81 to 0.76 and 0.73.

### Things that will catch you

- **lame turns the level down by itself**: to 0.95 at 160 kbps and under, 0.97 at 192, multiplied with any `--scale` given. The
  renderer measures the MP3 against the WAV and encodes again with the scale that cancels it. Without that every track comes out
  0.45 LU quieter than its master.
- **MP3 peaks overshoot a limited master by 2 to 3 dB.** A ceiling of -1.4 dBFS gave +1.7 and +1.8 dBFS true peak in the file, the
  same as the placeholder. The music slider defaults to 0.7. The master limiter and clipper handle peaks after the mix.
- **Bitrate follows length**, to stay under 3.4 MB: 144 kbps at 3:01, 136 at 3:10. Past about 3:20 it drops under 128.
- **A line written for a minor chord plays wrong notes under a major one.** Both songs pick bass and acid notes as the chord's root
  plus an interval. Clerical Violence first did that with minor pentatonic steps under F and G as well, so its acid played Ab, Bb and
  Eb against a pad holding A and E. Its `inKey` and the two pentatonic sets now follow the chord, and Blue Hour Briefing's bass
  approach pulls a step back into F minor. Nothing measures this: replay the note choice of any generated line and count the notes
  outside the key (a soloed `--bars` render and a pitch-class spectrum confirm it).
- **A slide needs the note before it to reach it.** A gap of more than 60 ms retriggers instead.
- **`chordOf` and unison patches are stereo, most other things are mono** until an effect widens them. Pan mono clips with `add`'s `pan`.
- **Send amounts are after the fader.** Turning a track down turns its reverb down too.
- **A partial render masters what it is given.** Levels in a `--bars` or `--solo` render are not the levels in the song. Use them for
  the picture and the band balance, and read loudness from a full render.
- **The key estimate in `analyze.ts` is a guess** (it called F minor C minor). The tempo estimate is good to about 1 BPM on music with
  drums and has only been checked against a click and these renders.

### Speed

On the M1 with other work running: 181 s of audio in 16 to 21 s of CPU (Blue Hour Briefing, 20 tracks, 5,000 clips), 190 s in 19 to
25 s (Clerical Violence). A four-bar part renders in under a second. Supersaw pads are the most expensive thing (4 to 7 s a song),
then the master's trial passes. Memory stays near 500 MB.

## Known limitations

- **Nobody has heard any of this.** Every result above is a number. The mix and the character of each sound need ears. The packs most of all: none of them was chosen by listening.
- **That goes double for the soundtrack.** Both menu tracks were composed and mixed by measurement: loudness, band balance, stereo width and
  arrangement match the placeholder, and the spectrograms were read. Whether the tunes are good, the breaks feel right and the snares are
  pleasant is for the owner's ears. Every sound is a recipe in the song file, so anything disliked can be changed and rendered again in 20 s.
- **The public site has no run music of its own yet.** Only the menu list has game tracks, so on the public site a run borrows them. The
  early-wave and late-wave tracks are separate work.
- **The placeholder manifest is still tracked**, with the names of the owner's songs in it and none of the audio. The Pages build empties it.
  A build made any other way from a clone asks for one of the songs at load, finds it missing, and plays only the game's own tracks.
- **The renderer's reverb is one eight-line network with no modulation**, good for sends and not much else, and there is no time-stretch: a
  break slice played slower is also lower.
- **Key 8's sounds were balanced by measurement and have not been heard.** The door gun shares the Trommel’s spin and recorded shots in the occupied seat. The first version of the spin sounds measured a centroid of 104 to 127 Hz with up to 87% of its energy under 120 Hz, a rumble a laptop cannot play, and was rebuilt: the report now reads `minigun_spin_loop` 264 Hz with 20% sub, `minigun_spinup` rising from 136 to 497, `minigun_spindown` falling from 344 to 118, `minigun_fire_loop` 548 Hz with 45% sub against the SMG shot's 621, `piledriver_fire` 450 Hz with 67% sub and 0.65 s long, `cannon_burst` 1.1 to 1.25 kHz and 0.2 s. Whether that is deep and violent, and whether a loop turned from 0.45 to 1 reads as a spin-up, is for ears. The fire loop is cut at 25 rounds a second and turned to the gun's rate, so the door gun's 30 play it a fifth sharp and `?slot8=old` plays it an octave up. (Since 2026-12-04 the spin is the owner's recordings and those three synth spins are `_synth` fallbacks; the Trommel plays his rounds, not the fire loop: "The Trommel" below.)
- **The louder hits of 2026-11-16 were set by measurement, not heard**, on the report re-rendered that day. The owner should play a wave.
- **The body hits were tuned by measurement, in Node, with no browser run.** The pitch and level choices need the owner's ears, the Buzzsaw's
  beat of 9 most of all. `tools/out/audio-report.json` predates them: it has no line for `machine_clang`, so the "covers every synthesized
  id" check in `audio.test.ts` fails until the report is run again, and none for `hit_punch`, `hit_confirm`, `corpse_body` and
  `corpse_punch`. No existing render changed: `metal_clang` is back to its old mix, and `machine_clang` is its build under a new id.
- **`tools/shot.mjs` has no real audio device.** It runs Chrome with `--mute-audio`, so underruns are counted against a fake output. Whether the owner's crackle is gone can only be heard on the owner's machine.
- **Only Chrome was run.** The owner's browser is not known. Safari and Firefox have no `playbackStats`, so the governor reads the clock there, which is coarser.
- **`body_drag` is a slowed slug crawl,** because no free recording of a real drag turned up. Gore has no drag event, so it plays after three in ten hard landings.
- **`blood_drip` is rarely heard in a heavy fight.** It is quiet, so thinning takes it. That is by design.
- **CC BY 3.0 sounds need credit wherever the game ships.** `public/audio/sfx/gore/CREDITS.txt` goes out with the files, but a line in the game's own credits is better.
- **`[requestfailed] ... .mp3 net::ERR_ABORTED` appears in `tools/shot.mjs` reports** when a track that is still streaming is replaced (21 of them in one `music-live.mjs` run, which skips through 30 tracks). The
  harness counts it as an error. It is not a console error and the crossfade is unaffected.
- **Music needs a gesture.** With `?autostart=1` and no click, a normal browser stays silent until the first click or key. The harness
  allows autoplay, so the context reports `running` there before any gesture.
- **Ids no one plays yet:** `jump_pad_idle_loop`, `electric_floor_loop`, `lava_loop`, `barrel_hiss_loop` and `alarm_klaxon` need the world to
  start them, because `WorldObjects` exposes no positions. `warden_shield_loop`, `warden_buff`, `skitter_step`, `concrete_crumble`,
  `glass_break`, `bullet_flyby`, `shield_hit`, `sword_block`, `weapon_holster`, `minigun_fire`, `lightning_strike`,
  `electric_buzz_loop` and `powerup_idle_loop` wait for their owners.
- **Gore scales the headshot twice.** It passes 0.75 / 0.5625 / 0.75 on top of catalogue levels that already hold that ratio, so whenever
  gore's call lands first the layers are about 2.5 dB down and their ratio is off. `audio.play('headshot', { position })` is the right call.
- **A loop asked for in the first seconds can fail.** `startLoop` returns a dead handle until the id has rendered. In measured boots
  everything had rendered first, but a slow machine could reach this. Foley and beds retry. One-shot callers do not need to.
- **Not run:** Firefox's listener fallback and the `setTimeout` path for browsers without `requestIdleCallback`. `enumerateDevices` needs a
  secure context, so plain `http://` on a LAN address takes the blocking path. `localhost` and https are fine.
- **Thresholds in `foley.ts` date from a 17 m/s run speed.** `runSpeed` is 12.5 now. Wind still starts at 13 m/s, so running stays quiet
  and earned speed gets the wind, which suits the retune, but it has not been judged by ear.

## Burning (gore overhaul 2, stages 3d and 3e)

The owner's recordings of fire and of burning men, and the rule that a burnt man never talks normally again. All of it is behind
`?burnaudio=0` (`DevFlags.burnAudio`, default on): off, the game is as before them (synth `fire_roar_loop` over world fires,
`flame_burn_loop` on the nearest 4 burning men, and burning men talking as any other).

**Files.** `public/audio/sfx/burn/`, 25 MP3s at 44.1 kHz, 160 kbit/s, from his WAV-inside-`.mp3` files (40 kHz stereo; copies in
`tools/out/gore2/burn-sounds-src/` and `burn-voices-src/`). Every file had its lead-in cut (0.09 to 0.47 s) and peaks set to -1 dB.
Loops are stereo, cut from the steady part of each take (the takes fade out at their ends, which a loop would pulse with) and
crossfaded into themselves over 0.8 s (equal power), so they repeat without a seam; the MP3s decode to their exact length. Voices
are mono with a 60 ms fade at the end. The takes of one id are levelled alike (loops by their sustained loudness, the median of
400 ms windows; voices by the bank's own measure, the loudest 50 ms), so the bank's one trim for an id fits every take.

| Id | His file(s) | Length | Measured | Level | Near / far | Where |
|---|---|---|---|---|---|---|
| `wp_sizzle_loop` (3 takes) | `thermite_sizzling_1`, `_2`, `_4` | 5.1, 6.2, 3.9 s | loudest 0.054 mean, sustained 0.030 | 0.055 sustained | 6 / 60 m | Every white phosphorus cloud (the rocket's, the AC-130's shells, the Frame mortar's patches) and men burning with it |
| `napalm_burning_loop` | `napalm_burning_1` | 3.9 s | 0.191, 0.051 | 0.065 | 5 / 60 m | Burning ground that is mostly napalm, and napalm-coated men |
| `fire_burning_loop` | `fire_burning_3` | 3.1 s | 0.134, 0.032 | 0.06 | 5 / 55 m | Ordinary burning ground, burning shacks and stalls, burning building nodes, men alight from ordinary fire |
| `flesh_burning_loop` (2 takes, the first listed twice) | `burning_flesh_3`, `_4` | 2.6, 2.5 s | 0.102, 0.058 | 0.035 | 3 / 30 m | Every body alight or smouldering, living or dead, and burning limbs |
| `burn_scream` (3) | `screaming_on_fire_1`-`3` | 6.4 to 6.8 s | 0.271 | 0.35 | 20 / 90 m | A man on fire |
| `burn_moan` (4) | `sad_screams_moaning_1`-`4` | 2.8 s | 0.279 | 0.32 | 20 / 90 m | A man on fire |
| `burn_death` (3) | `screaming_gurgling_dying_2`-`4` | 4.4 to 4.8 s | 0.265 | 0.38 | 20 / 90 m | On fire, rarer; every take once he has burnt through and is going down; his death while screaming or sobbing |
| `burn_sob` (8) | `sobbing_dying_1`, `1b`, `2`, `3`, `3b`, `4`, `gurgling_dying_1`, `3` | 3.7 to 4.8 s | 0.252 | 0.3 (was 0.14) | 10 / 60 m (was 4 / 45) | Burnt, fire out, and out of the fight (a burn survivor, docs/notes/gore.md "The slow burn") |

"Level" is where the id lands by the measure named (the loudest 50 ms for voices, `vox_dying_human` being 0.22; sustained for loops).

**Burn voice levels.** Up to three burn voices can overlap. Screams, moans and dying cries are about 3 dB quieter
than the previous mix. A single scream now sits about 0.75 dB above nearby speech and within 2 dB of it out to 25 m.
The reference is the median loudest 50 ms of 135 garrison lines (0.238), multiplied by `VOICE_GAIN` (1.35), giving
`CHATTER_LEVEL` of 0.321. Survivor sobs stay at 0.3. See `src/audio/burnVoices.test.ts`.

Volumes are worked out from these in `catalog.ts` (`burnLoop`, `burnVoice`), including the bank's `trimFor` cap of 2.5 for the
quiet loops. Loops sit on `loop3d` at priority 4, voices on `voice` at priority 5 in a family of their own (`burnVoice`, 4).

**Fire sounds (3e): `src/audio/fireBeds.ts`.** Whatever burns calls `ctx.audio.fireBed(kind, key, position, level)` every frame
it burns: `WpCloud.update` (weapons/wp.ts), `Phosphorus.update` (progression/callins/ac130.ts), the mortar's patches
(frame/shoulders/mortar.ts), `FireSim.reportBeds` (world/fire.ts, one source per light cluster of burning cells, napalm when napalm
is over half its weight), burning shacks (world/structures.ts) and building nodes (world/destruction.ts), and gore's fire on bodies
(`FireField.sound` in gore/fire.ts: alight, the loop of what it burns with at 0.55 and the flesh at 1, both times its size;
smouldering, the flesh with its glow). The beds keep the nearest few of each kind: white phosphorus 2, napalm 2, ordinary fire 2,
flesh 3, at most 9 loops however big the strike. A source ranks by level over distance, one already sounding ranks 1.5 times
higher, two sources of a kind closer than 4 m (wp), 3.5 m (napalm, fire) or 1.2 m (flesh) are one sound (a man burning in a
cloud is heard as the cloud), and a source not reported for 0.3 s of world time fades out over 0.8 s (a pause stops the clock, so
it does not put fires out). Loops fade in over 0.6 s and follow their source. They replace the synth `fire_roar_loop` over world
fires and `flame_burn_loop` on burning men; `fire_crackle` on catching, `char_sizzle` as a man catches and `flame_ignite` as a
cloud bursts stay, being one-shots.

What a body burns with (`EnemyInstance.burnKind`): napalm when anything sticky or direct set him alight (`afflict` with a burn
mode: napalm, the Kiln, napalm cells), white phosphorus when he is inside a cloud or patch (the source marks him, on every
screen, the drawn clouds of a co-op guest included), ordinary otherwise. A corpse, a cut limb and a piece of a burst body keep it.

**The burnt mark and the mute rule (3d): `src/enemies/burnt.ts`.** A human (`HUMAN_VOICES`: trooper, gunner, brute, rocketeer,
sniper, riot, warden, clone_haywire; never zombies, machines or bosses) says none of his own lines while he is on fire, and never
again once he is burnt: `burnCooked` at 0.5 or more (half burnt through; ordinary fire takes about 1.25 s on a man of normal build,
direct fire 0.5 s). The gates: `Comms.say` and `Comms.relay` (enemies/outpost/comms.ts: radio, callouts, reloads, taunts, his
own pain and dying lines, prisoners' answers), `say` and `shout` (enemies/attacks.ts: barks, attack calls, pain cries, the death
cry, the scream on a lost limb; a choke from a throat wound still sounds), the commander's ambush radio blip, and audio's
`vox_dying_human` on going mortal or down. The physical answers to a call still happen (a medic still comes to a downed man). Other
men still talk about him. His own words between the screams are the four burn concepts (`BURN_LINES_HOOK`), below, "Words".

**Screams and sobs (3d): `src/audio/burnVoices.ts`** (driven by `reactions.ts`). On fire: `burn_scream` half the time,
`burn_moan` 35%, `burn_death` 15%, take after take with 0.1 to 0.7 s of breath; once he has burnt through and is collapsing, only
`burn_death`. Burnt, fire out, and down, crawling or made mortal by his wounds: `burn_sob`, with 1.5 to 4.5 s between takes. A
man who dies screaming or sobbing dies on a `burn_death` take, unless his head or body went to pieces. Burnt and still fighting:
nothing at all. The nearest 3 men in 55 m are heard; a voice keeps its man until its take ends (a death included); a man never gets
the same take twice in a row (`variant` on `LoopOptions` picks the take); a freed voice goes to the next nearest. The voices follow
their man.

**Words (3d, 2026-12-02): the burn lines.** The owner's approved script (`docs/proposals/burn-lines-script.md`): 36 lines, each in
both soldier voices, 72 clips in `public/audio/chatter/` made with Breeze TTS 2 (`docs/notes/voices.md`, "Burn lines"), rows of the
chatter table with the criterion `burnt: true` and a `hold` (seconds the take lasts). Four concepts (`enemies/burnt.ts`
`BURN_CONCEPTS`): `burnFire` on fire, `burnWP` on fire with white phosphorus (`burnKind === 'wp'`), `burnDown` burnt and out of the
fight, `burnLast` as he dies. `audio/burnVoices.ts` decides when, as one of his takes: on fire a take is words with chance 0.3
(`FIRE_WORDS_CHANCE`), never right after words and only `FIRE_WORDS_GAP` = 6 s after his last line ended, which makes about 1 take
in 5; burnt and down a sob is words with chance 0.35, 10 s apart (`DOWN_WORDS_GAP`), about 1 sob in 4; at his death his last words
instead of the dying take with chance 0.5 (`LAST_WORDS_CHANCE`), unless his head or body went to pieces. It asks the host's comms
(`burnSpeech`, `Comms.burnLine` in enemies/outpost/comms.ts), which picks the row (`chatter/burnRows.ts`): never the line he said
last, never a sentence inside its `SAME_*_TEXT_GAP` window (15 s shouted, 45 s on the radio), a radio-call row (9, 10, 18, 29 to
32, 34) only when the net is free (`RADIO_MIN_GAP`, and it then holds the net), "Alpha... Alpha, I'm..." only from an Alpha man.
The line is said at once or not at all, outside his squad's turn (a man on fire does not wait to be heard), from his body in his
own voice; no take (voices off) means he screams instead. A dead man's last words use his name, voice and squad kept at his death
for 3 s. Death or a big hit cuts a line in the air, even past the text's reading speed. The chatter voices (ui/hud/voices.ts) ask
`burnVoiceGate` before playing a burn line: the man's slot among the nearest 3 is held, his scream stopped, for the row's `hold`;
with all three held by nearer men the line is words on the feed only. So words and screams share `BURN_VOICE_CAP`: never a fourth.
A burnt man still says none of his normal lines. `?burnaudio=0` turns the words off with the rest.

**Co-op.** Nothing new goes on the wire. Every screen hears the fires it draws (world fire, clouds and burning are synced already)
and runs the voices from its own copies (burning and `downed` are synced). The chatter mute is the host's, which decides every
line. A guest's copy has no `burnCooked`, so it marks a man burnt after 1.25 s on fire it has seen (`BURNT_SECONDS`); it only
decides whether that guest hears him sob. A man set alight on the host by a teammate's napalm sounds ordinary on a guest's screen
unless he is in a napalm fire or a cloud there (`burnKind` is not sent). The burn lines are the host's: they reach a guest as any
chatter row (net/world/chatter.ts, the row and voice ids it already sends), and the guest's gate gives them one of its own nearest
three voices or leaves them as words. A guest's dying man waits 0.4 s (`GUEST_LAST_WORDS_WAIT`) for the host's last words before
his dying take.

**Proof (2026-12-02, at the commit that added them).** `tools/scripts/burn-audio.mjs` records the game's master output to a file
and prints, every quarter second, its level, each fire loop heard (kind, metres, level at the ear) and each burning man's voice,
and logs every line an enemy says with his state; music off. `tools/scripts/coop-burn-audio.mjs` (`coop-all.mjs --only burn-audio`)
checks a guest hears it all.
- Napalm on 4 men 14 m off (Kill House): 2 napalm and 3 flesh loops (5 at most), 3 screaming voices at most, dying takes as they
  went down, the flesh loops on their corpses fading over the next 10 s. Master -15.4 dB rms over the first 4 s and -14.2 over the
  next 4 (limiter peaks near -1 dB); with `?burnaudio=0` the same scene measured -15.6 and -14.4. Lines said by burning or burnt
  men: 0 of 7 (with `?burnaudio=0`: 6 of 12, and 23 barks and cries from their bodies).
- A white phosphorus cloud over 4 men: the cloud's sizzle at 14 m, a man who ran out of it burning with his own sizzle at 18 m,
  the loop fading over the cloud's last 2.5 s and gone at 12 s; 0 lines by burning men.
- A shack set alight (Defense map): the ordinary fire loop at 12 m while it burned (about 4.5 s), then nothing.
- Co-op (2 players, loopback): host and guest both hear the screams (1 to 3 at once), take after take, a dying take, the flesh
  loops and the fire round them: 11 of 11 checks.

**Tests:** `src/audio/fireBeds.test.ts` (caps, merging, a loop stopping with its fire and not in a pause, following, a nearer fire
taking a far one's place), `src/audio/burnVoices.test.ts` (scream against sob, the dying takes, the cap of 3, no take twice in a
row, silence for zombies, machines, bosses and a burnt man still fighting), `src/enemies/burnt.test.ts` (the mark, and that a
burnt man's `Comms.say`, `relay`, `say` and `shout` put out nothing while his mates still speak).

**Proof of the words (2026-12-02).** `tools/scripts/burn-lines.mjs` (Kill House, the waves left running for fresh men, the player
unhurt) logs every take, every line and every burn voice heard, ten times a second:
- Napalm as in play, 3 rounds of 6 men (they burn through and die in a few seconds): 15 takes, 7 lines while burning, 4 last words.
- 3 men held burning with napalm for 60 s: 28 screams, 6 lines (about 1 in 6); white phosphorus for 40 s: 17 screams, 7 `burnWP`
  lines; burnt, fire out and down for 80 s: 30 sobs, 9 `burnDown` lines (about 1 in 4).
- 8 burning men shot dead: 4 last words, 3 dying takes, 1 never heard.
- Never two lines running for a man; the shortest gap from a line's end to his next was 7.4 s on fire, 12.3 s down. At most 3 burn
  voices at any sample (takes playing plus burn clips playing); 42 burn lines in all, 10 of them radio calls; normal lines by
  burning or burnt men: 0.
- Co-op: `coop-all.mjs --only burn-lines` (new, `tools/scripts/coop-burn-lines.mjs`; Endless Humans, 2 players, loopback): three
  soldiers kept burning 40 s, then shot through the chest with the host's dice set for last words: the host said 10 burn lines (7 on
  fire, 3 last words), the guest got all 10 as the same row in the same voice from the same man and gave all 10 a voice, at most 3
  burn voices on either screen: 7 of 7 checks. A guest drops a man's copy the moment it hears of his kill, so last words found no
  body: `Replicas.keepBody`/`body` keep the last 16 killed (net/world/replicas.ts, hits.ts) and the chatter path looks there
  for burn rows only. The rest of the gore lane passes (precise-hits, gore-shots, gore-limbs, gore-burn-torso, burn-audio,
  burn-posture, wp-burn, led); gore-bytes fails on a buzzsaw hit's size, as it does at the branch start.

**Tests of the words:** `src/audio/burnVoices.test.ts` (the shares over long runs with the owner's take lengths, never two lines
running, the gaps, white phosphorus, last words about 1 in 2 with no dying take under them, the cap with six burning men and a
fourth line refused, a guest's wait for the host's last words, `?burnaudio=0`), `src/enemies/outpost/chatter/burnLines.test.ts` (the
36 rows and 72 clips, the row picker, never his last line, the repeat windows, radio spacing, a dead man's last words, the cut, a
guest, no take, `?burnaudio=0`), `src/ui/hud/voices.test.ts` (the chatter voices ask the gate), and the existing tier tests skip the
burn rows.

## Squad comms voices

The enemy soldiers' spoken lines live in `public/audio/chatter/`. Its `manifest.json` lists one MP3 per row, blank values and voice
using the pattern `<row id>[~<values>].t2.mp3`. When that take is available it replaces the fallback scream or attack bark.
Five pooled `<audio>` elements in `src/ui/hud/voices.ts` fetch each clip on demand. Radio uses a 300 Hz to 3.2 kHz band and a soft
clip. Shouts pan and fall off with distance out to 65 m. A critical warning lowers other voices to 38%. The level is under
Settings > Audio > Enemy voices, with master and effects applied.

Damage and death stop the speaker's element immediately, including a pending start or a paused line. Scripted interruptions
use a 30 ms fade. The same damage events cancel the speaker's queued calls. See “A hit cuts a talking man” in `chatter.md`.

**Four soldier voices (squad chatter 2, 2026-12-02).** A man is dealt one of four voices for life, and each voice is one personality:
`t2` Veteran, `t3` Stickler, `t4` Rookie, `t5` Wiseguy (`src/enemies/outpost/chatter/personalities.json`: personality, suffix and Breeze
voice id). `t4` and `t5` (Breeze `trooper3` and `trooper4`) were designed from text prompts, not cloned from a sample. Every shared row
has a clip in all four voices; a clip is `<row id>[~<values>].<suffix>.mp3`, mono 24 kHz 32 kbit/s, about -18 LUFS like the rest of the
chatter (screamed burn rows -16, quiet ones -20), and is made, checked by speech-to-text and listed in `manifest.json` by
`tools/voice/chatter-breeze.py`. How the voices were chosen and measured, and the generator's commands: `docs/notes/voices.md`, "Squad
chatter 2". A clip that never passed the take check is not shipped, so that voice shows the row's text and nothing else.

**Elite Troops (2026-12-08).** Four more voices for the Overtime faction, `el1` to `el4` (`VOICES` indices 16 to 19): 518 clips
(488, and 30 of the specialists'), 5.81 MiB, `ch.elite.<key>.<voice>.<n>.<voice>.mp3`, mono 24 kHz 32 kbit/s, -18 LUFS (screams -16), with a helmet filter baked in.
They play like any chatter row; the adaptation calls and "the Advisors are dead" are radio rows, heard across the map. Made by
`tools/voice/elite-voice.py` (`docs/notes/voices.md`, "Elite Troops"). No catalogue ids changed, so the audio report is as it was.

## Soldier groans on head stuns and seizures

Each voice has three tight, wordless groans with a clenched onset and quick release. The Veteran, Stickler, Rookie and Wiseguy use `agonal_t2`, `agonal_t3`, `agonal_t4` and
`agonal_t5`. The Elite Preacher, Assault, Heavy and Advisor use `agonal_el1`, `agonal_el2`, `agonal_el3` and `agonal_el4`.
The local damage model sends `enemy:deathVoice` before recycling the enemy on each screen. Audio saves his voice against the
character, so a later convulsion still sounds like him. A living soldier keeps his current voice.

When a head hit stuns a living soldier, `enemy:pained` carries `result.headStun`. A stagger or KO without a seizure plays one
groan after 60 ms. Another pellet in the same burst cannot add a second groan or a pain grunt. A fatal follow-up stops it.

When a posture takes over, `gore:seize` cues the groan once, 140 ms into a head lock or 650 ms into a spine or shock seizure.
A fall that skips the initial lock waits for the first convulsion on the ground. A seizing headshot keeps the impact and
replaces the generic gurgle and choke. Other fatal seizures replace the ordinary dying sample. Living stuns play at 80%.
The voice follows the body and fades on release. A missing head, a burning body and a plain limp death get no groan.
Two voices can play at once across all eight packs, at level 0.21 to 7 m and fading to silence at 36 m.
See `src/audio/seizeVoices.ts` and “Soldier groans” in `voices.md`.

## Soldier pain grunts (chatter 2, 2026-12-02; in each man's own voice since 2026-12-05)

**Now (2026-12-05): each soldier grunts in his own chatter voice.** Sixteen packs, `pain_<kind>_<voice>` for the four kinds and the four
ground soldier voices (`t2` Veteran, `t3` Stickler, `t4` Rookie, `t5` Wiseguy): `pain_grunt_t2`, `pain_grunt_t3`, `pain_grunt_t4`,
`pain_grunt_t5`, `pain_oof_t2`, `pain_oof_t3`, `pain_oof_t4`, `pain_oof_t5`, `pain_yelp_t2`, `pain_yelp_t3`, `pain_yelp_t4`,
`pain_yelp_t5`, `pain_cut_t2`, `pain_cut_t3`, `pain_cut_t4`, `pain_cut_t5`. Five takes each (`PAIN_TAKES`), 80 files in
`sfx/pain/pain_<kind>_<voice>_<n>.mp3`, made with Breeze TTS 2 in the saved voices `trooper1` to `trooper4` (how: `voices.md`, "Pain
grunts"). 0.21 to 0.72 s long (grunt 0.36 to 0.67, oof 0.31 to 0.61, yelp 0.35 to 0.72, cut 0.21 to 0.37), mono 24 kHz 32 kbps like the
chatter, 324 KB in all. Levelled by the game's own meter (`loudness` in `analyze.ts`; the mean in dB of the loudest 50 ms and the
loudest 250 ms, the measure the owner's takes below were levelled by) to the owner's takes: -15.0 dB on that measure (the 80 takes -15.4
to -14.7, the owner's seven -15.0), peaks -2.1 to -7.6 dBFS.

| Kind | When | Catalogue level (`PAIN_LEVEL`; 0.19 to 0.21 before 2026-12-05) |
|---|---|---|
| `grunt` | A light round, pellet or blade (3 in 4 of them) | 0.30 |
| `oof` | A blast, a blow or a crush, and 1 in 4 light rounds (`LIGHT_OOF`), so a man does not make one sound only; a mute man's yelp | 0.30 |
| `yelp` | A big hit: 30% of his health or more in one hit (`BIG_HIT`, as comms.ts), or a lost limb (not for a mute man: an `oof`) | 0.34 |
| `cut` | The hit cut his line mid-word (`comms:cut` in the same moment): a cry that stops short, as his clip stops | 0.32 |

**Catalogue.** `painPack` in `catalog.ts`: voice mix, 3 voices a pack, family `hitGrunt` (4, shared with `vox_hit_human`), priority 6
(`PAIN_PRIORITY`, the big voices' band, over impacts 4, gore 5 and enemy guns 5), heard at full to 15 m (`PAIN_NEAR`) and gone at 80 m
(`PAIN_FAR`), pitch jitter 3%, fallback the synth `vox_pain` if the files fail to load. Played at volume 1 (`GRUNT_VOLUME`). The bank
levels each pack by its mean, so the level column is what the ear gets at full, on the same ladder as the guns (the player's SMG shot
0.28, the Harrow 0.33).

**Heard in a fight (fixed 2026-12-05, "I can't hear it").** Measured in Endless Humans with the AI on, the player firing the Harrow and
the SMG at living troopers from 5 to 30 m (`tools/scripts/pain-grunts-fight.mjs`: every hit followed from the player's `enemy:hit` to
`enemy:pained`, the grunt asked for, the voice the engine started and its level at the ear on the bank's loudness scale). Before:
101 painful hits gave 8 grunts. Of 43 non-lethal hits that got through a plate, 8 (19%) started a grunt and 3 (7%) one within 10 dB of
the player's shot; counted per moment (a man's first such hit after 0.9 s), 2 of 18. Three causes, in order of size:
1. **Every chest hit is a lung** (`enemies/wounds/zones.ts`: region `chest` is zone `lung`), and a lung wound is mute, so a man went
   silent for good at his first centre-mass hit, the hit itself included (the wound is marked before the grunt is chosen). Now a mute
   man (lung or throat) still grunts; he only loses the shout (a yelp is an `oof`) and his speech stays gone.
2. **Too quiet.** Level 0.19 to 0.21, played at 0.7, full only to 6 m and gone at 60 m: 11 dB under the SMG shot at 10 m, 17 dB at
   20 m, 21 dB at 30 m. Now 0.30 to 0.34 at volume 1, full to 15 m, gone at 80 m: measured 0 to +1 dB against the shot to 10 m, -1 to
   -3 dB at 20 m, -5 to -6 dB at 30 m.
3. **A wound line held a man silent.** The grunt's "dying line due" test read `voiced`, which also holds men who have only said a
   wound line (gut, artery, a lost limb) and are still fighting. It now reads `fallen` in `reactions.ts`: men gone mortal or down
   (cleared if he is revived).
The gap went from 0.9 to 0.55 s (`GRUNT_GAP`): at 0.9 a rifle tapped twice a second got every other round. After: of 56 non-lethal
hits, 25 (45%) started a grunt and every one of those was within 10 dB of the shot; per moment 17 of 20. What is left: rounds within
0.55 s of the same man's last grunt (25; a 10-round-a-second gun is meant to give about two grunts a second, not ten) and men really
mortal, whose dying line is theirs (4). The engine refused none (no family, budget or thinning drop of a grunt in either run). The
cap (3 at once, nearest kept) and range (55 m) are as they were.

**What changed in the firing (`src/audio/hitGrunts.ts`).** Hits are gathered during the frame and played at its end (`flush`, from
`reactions.ts` `update`, before the dying lines), so a cut of the same moment, which on the host comes after the hit's event, is known
and the man gets the `cut` kind instead of a second grunt. Several hits on one man in one frame (a shotgun's pellets) are one grunt, of
the biggest kind. His pack is his chatter voice (`soldierOf(e).voice`, 0 to 3); a man with no chatter voice (or a voice past the four)
gets one by his uid (`uid % 4`), so every human still sounds like someone. The four voices no longer get a pitch tilt (the takes are
already his); his kind's pitch is applied at half strength (`KIND_PITCH_SHARE`, a brute 0.85 instead of 0.7), since a whole 0.7 turns a real
voice into a slowed-down tape. The cap is still 3 going at once, but when full a nearer man takes the farthest one's slot (the engine's
family cap of 4 lets the far one's take finish or steals it), so the nearest are heard. A man gone mortal or down (this frame or before)
gets no grunt: his dying line is his (a mute man has none, so he still grunts). Gap 0.55 s (0.9 before 2026-12-05; 0.35 s for a cut),
range 55 m, volume 1 (0.7 before); the "no grunt" rules below hold except the throat or lung wound, which since 2026-12-05 only takes
the shout.

**The owner's takes (2026-12-02), now unused but kept in the catalogue.** One voice for every man, so they no longer match a man's
speech; `vox_hit_human` stays listed and on disk, and pointing `painId` back at it brings them back. What follows is how they were made
and how the grunt fired before 2026-12-05.


The owner's seven pain grunts, `vox_hit_human` (`sfx/gore2/vox_hit_human_1` to `_7`): `male_shout_pain` 1, 3 and 4, `grunt_pain` 2, 3 and 4,
`grunt_from_hit` 4. His WAV-inside-`.mp3` files (stereo, 40 to 44.1 kHz; copies in `tools/out/gore2/hit-grunts-src/`, the script is
`tools/audio/hit-grunts.py`). Several were 3 s of mostly silence: the lead-in (about 12 ms of it kept) and the tail are cut, the end
fades over 50 ms, mono, 44.1 kHz, MP3 at 160 kbps, 0.56 to 1.18 s long. The owner said their volumes were very different: by the bank's measure
(`loudness`, the loudest 50 ms) the raw takes were 0.034 to 0.439, 22 dB apart, and all of them are now 0.183 to 0.229 (the shorts a
little over the shouts, because each is levelled by the mean in dB of its loudest 50 ms and its loudest 250 ms, which stops a hard bark
from reading 6 dB under a held shout; the loudest 250 ms is 0.138 to 0.174). Peaks -1.9 to -7.2 dBFS. The bank levels a pack by its mean, so
the catalogue's level, 0.20, is where the take lands next to `vox_dying_human` (0.22), and the game plays it at volume 0.7 like the
dying line.

| Take | His file | Raw loudest 50 ms | Now | Length |
|---|---|---|---|---|
| 1 | `male_shout_pain` 1 | 0.084 | 0.198 | 0.83 s |
| 2 | `male_shout_pain` 3 | 0.048 | 0.201 | 0.81 s |
| 3 | `male_shout_pain` 4 | 0.297 | 0.183 | 0.69 s |
| 4 | `grunt_pain` 2 | 0.034 | 0.224 | 0.74 s |
| 5 | `grunt_pain` 3 | 0.039 | 0.230 | 1.13 s |
| 6 | `grunt_pain` 4 | 0.132 | 0.198 | 0.56 s |
| 7 | `grunt_from_hit` 4 | 0.439 | 0.224 | 1.12 s |

**Catalogue.** `takes('vox_hit_human', 7, 'voice', 0.2, 'vox_pain', ...)`: voice mix, 4 voices, family `hitGrunt` (4), heard to 6 m at full
and gone at 60 m, pitch jitter 4%, fallback the synth `vox_pain`. The engine picks a take at random and never the last one again.

**When it plays (`src/audio/hitGrunts.ts`, driven by `reactions.ts`).** On `enemy:pained` (new, local, never sent: `enemies/damage.ts` `react` emits it for a `burnHuman` body on every screen) for a human soldier (`burnHuman`: trooper, gunner,
brute, rocketeer, sniper, riot, warden, clone_haywire; not zombies, machines or bosses) when the hit hurt him (`painfulHit`,
`src/enemies/hitVoice.ts`: bullet, pellet, blade, blow, crush or blast, not blocked by a plate, not fire, shock or a tick of
`burn`, `bleed`, `hazard`, `trample`), and he lives. Nothing for: a dead man, the hit that kills him (his death is `vox_dying_human`), a
guest's guess that it kills (`killSoon`, `sure`, `doomed`), a man on fire or burnt (the burn voices own him), a man with a throat or lung
wound (`injuries.mute` on the host, the `enemy:wounded` zone on any screen that saw it), and a hit his plate stopped (the plate
rings: `armour_stopped`; no grunt, no cut). One grunt per man per 0.9 s (a machine gun is one grunt, not a grunt a round), 3 going at
once, none from beyond 55 m. His kind's own pitch (`voice.pitch`: a brute is lower) times his chatter voice's tilt (`t2` 0.97,
`t3` 1.03; other men a random 3% either way), so the squad's men do not sound alike.

**What it replaced.** The synth `vox_pain` bark human soldiers made through `cryOut` and the knockdown cry in `enemies/damage.ts`
(`say(e, w, e.def.voice.pain)`): skipped now for `burnHuman` kinds, so a hit never plays two pain sounds. Zombies, bosses and machines
keep it; prisoners' and allies' own are as before.

**Shot while talking.** A man hit while he is saying a line (chatter, radio or a conversation) has it cut mid-word at once by the same
test (`enemies/outpost/comms.ts`, `comms:cut`; chatter.md, "A hit cuts a talking man"), and the grunt comes as it stops. A cut on the
same moment as a hit gets the shorter 0.35 s gap, so a man who has just grunted and then says "I'm hit!" is still cut and still cries out.

**Co-op.** Nothing new on the wire. A guest showing a hit the host decided emits no `enemy:hit` (`damage.ts` `emitHit` skips told hits), so the
grunt is driven by `enemy:pained`, which `react` emits on every screen for the host's hits, a guest's own guess and a hit shown from the host's
findings. Each screen plays the grunt and cuts speech locally. The host's `chatcut` still tells guests where to cut the text.
Guests can miss the zone of another player's throat or lung hit and may still hear a grunt from a mute soldier.

## Kick kills (the owner's sounds, 2026-12-06)

Kicks cut nothing and open no wounds, so a man kicked dead looked like a man knocked down, and the owner chased bodies to
finish men already dead. A kick kill now has two sounds of the owner's own, and the red kill hit marker
(`weapons/melee/kickKill.ts`):

| Id | File | Who hears it | When |
|---|---|---|---|
| `kick_kill` | `kick_kill.mp3` (owner's `kickKill.mp3`) | The kicker only, flat (no position), on the `reward` mix | A kick of theirs kills a man: every kick move, the stomp, the hop's plant, and a body their kick threw that kills a man by bowling him over or splatting him (`KickFlight`). Laid over the kick's own `kick_hit`, never in its place. Never sent to anyone |
| `kick_kill_grunt` | `kick_kill_grunt_1.mp3`, `kick_kill_grunt_2.mp3` (owner's `kickKill Grunt.mp3`, `kickKill Grunt2.mp3`), one at random | Everyone, from the dying man's head (positional, the pain grunts' ranges and family) | A kick kills a man with a human voice: the damage model plays it where it would play his dying line (`vox_dying_human`) and instead of it, on every screen, from the kill itself. Not for a man whose head went (the stomp's burst, a gib), one burning, a husk or a machine |

The files: WAV inside `.mp3`, mixed down to mono at 44.1 kHz, 160 kbit/s. Nothing was trimmed: the start and lead-in are as
the owner made them (the confirm's first sound is 10 ms in, each grunt's 0.1 s in). Gain only, set by the game's own meter
(`analyze.ts` `loudness`, the loudest 50 ms), peaks under -1.5 dBFS (the confirm and the first grunt reached that cap first).
Levels (`catalog.ts` `KICK_KILL_LEVEL`, `KICK_KILL_LOUD`) are against the kick's foley as the game plays it: `kick_impact`
reads 0.71 on that meter at play volume 1. The confirm sits at 0.85, about 1.5 dB over the impact it lands on, so it is heard
through it; the grunt at 0.40, over a pain yelp (0.23) and under the impact's crack, which it follows by its own lead-in.
Fallbacks if a file fails to load: `hit_marker_kill` for the confirm, `vox_pain` for the grunt. Tests: `kick.test.ts` and
`kickFlight.test.ts` (the confirm on a kill and not on a hit), `enemies/kicks.test.ts` (the grunt from the head in place of the
dying line), `ui/hud/hitMarker.test.ts` (the kill marker is red).

## Flying knee beat (the owner's sounds, 2026-12-06)

When a flying knee lands (kill or not) in single player, `weapons/melee/kneeBeat.ts` snaps both world time and `playerDt` to
0.01x immediately on contact (replacing flying-knee hit-stop), plays `knee_first_hit` in 2D (`exempt: true`, never slowed or
pitch-shifted), and blasts the `kneeBoom` shockwave + exposure pulse on real time. At `1.5 - UNDO_TRANSIENT_S` (~1.149 s), it
starts `knee_slowmo_undo` in 2D via `audio.playTracked` and releases slow-mo right on the hard attack onset
(`UNDO_TRANSIENT_S = 15483 / 44100 = 0.351088 s`) timed from `AudioContext.currentTime`. Both files (`firstHit.wav`,
`slowmoUndo.wav`) are mono 44.1 kHz 160 kbit/s MP3s with starts untouched (`keepStart: true` skips load-time silence trim),
file peaks -1.69 / -1.64 dBFS (no clipping), levelled by `analyze.ts` `loudness` (`0.4622` / `0.3093`) to 0.90 on `reward`
(sitting on top of `kick_kill`'s 0.85). `knee_land` aliases `knee_first_hit`, so remote co-op players hear `knee_first_hit`
positionally via `kickBurst` (`y = 1`); in co-op there is no slow-mo from the knee. On a Katana Knee Flurry blink (F press during the hold), `weapons/melee/kneeFlurry.ts` plays `ninja_teleport` (`ninja_teleport.mp3`, owner-supplied 2026-12-07; trimmed 0.66 s from the original with a 5 ms fade-in, mono 44.1 kHz 160 kbit/s, 2.38 s, peak -12.3 dBFS, hit at 0.10 s, `keepStart: true`) in 2D (`exempt: true`), levelled by `analyze.ts` `loudness` (`0.0877`) to `0.85` on `reward` so it sits right beside `knee_first_hit` (`0.90`) without exceeding the hits.

## The Trommel (the owner's minigun recordings, 2026-12-04)

The owner's five minigun files (44.1 kHz stereo 320 kbit/s MP3, about 51 ms of encoder padding at the head), cut as the offline demo
he approved (timing, trims, fades, gains). `tools/audio/trommel_sounds.py` makes the shipped files from his. Each file is mixed to mono (L+R halved; the
channels correlate 0.97 on the shots, 0.8 on the spin, which loses 1 to 2 dB above 4 kHz), cut at its onset (the first sample over 3%
of the peak, 51 to 54 ms in), and encoded by ffmpeg's LAME at 160 kbit/s, which writes the gapless header: Chromium and ffmpeg decode
every one to its exact length. All in `public/audio/sfx/guns/`.

| Id | File | Cut | Length | Peak / loudness (decoded at 44.1 kHz; peaks at the game's 48 kHz in the text) | Played |
|---|---|---|---|---|---|
| `trommel_shot` | dry shot, one round | half-cosine fade from 90 to 130 ms after the onset, cut at 130 ms (the owner's short-tail choice: "ripping cloth") | 0.130 s | -1.35 dB / 0.312 | `gun`, 0.26 on the ladder, `send` 0.2, 9 voices oldest out, 8 a frame, no catalog jitter |
| `trommel_shot_last` | wet shot, the last round and its tail | 60 ms fade at the end | 2.09 s | -1.40 dB / 0.312 | `gun`, the dry round's gain (0.26 / 0.3121), `send` 0.12, 2 voices |
| `minigun_spinup` | spin-up | as made: full pitch at about 0.85 to 0.9 s | 0.965 s | -2.28 dB / 0.243 | `loop2d`, `SPIN_GAIN` 0.439 |
| `minigun_spin_loop` | spin loop | its last 60 ms crossfaded (equal power) into its head, so the seam is clean whatever the trim | 1.899 s | -1.50 dB / 0.247 | `loop2d`, 0.439, a loop |
| `minigun_spindown` | spin-down | 40 ms fade at the end (it ends on a step) | 1.462 s | -2.31 dB / 0.234 | `loop2d`, 0.439 |

**Levels.** The shots are at full level in their files and set by their own measured loudness, like every gun. One dry round is 0.26
on the ladder, the Tacker's place: a barrage measures 0.39 at 25 rounds a second (3.6 dB over one round, offline with the jitter; 5.1 dB
at 40 a second, 8.3 at 66), level with the Piledriver's single shot (0.39), over the Flail's (0.34) and the old synth barrage (0.345),
and 6.4 dB over reload foley (0.125) for a single round, 10 dB for the barrage. The wet round plays at the dry one's gain, as recorded
(both files took the same normalising gain). The three spin files were normalised together (one gain, the loop's peak to -1 dB), so
they keep their recorded balance, and play on one gain, `SPIN_GAIN` in `catalog.ts` (0.439): the spin-up's peak 7 dB under one
dry round's, as the game decodes them at 48 kHz (peaks 0.755 and 0.893: 0.744 played, so 0.332). It was 10 dB under (0.311) until 2026-12-04, when the owner asked for "a touch louder" (+3 dB, all rotary guns). First set as in the approved demo (the owner:
the spin was "way louder than the shots"). Every rotary gun plays them at its own pitch and volume as before; against the synth they
replace, the spin is about 4.5 dB quieter (spin-up 0.076 against 0.126 played loudness, loop 0.077 against 0.15).

**One round a round.** `weapons/trommelSound.ts`. Each round the Trommel fires plays `trommel_shot` at its true time: the gun runs one
frame behind (`lag`, the longest recent frame, let go of 1% a frame), and a round due `d` seconds into the frame plays `lag - d` from
now on the audio clock (`PlayOptions.delay`), so two or three rounds in one frame keep the gun's spacing. Each round's pitch is the
row's `loopPitch` (0.8 with the 12 mm rechamber) times 1 ± 3%, its level ± 1.5 dB. On release (`ceaseFire`), on an empty belt or a
reload, `trommel_shot_last` plays in the slot of the round that would have come next. Nothing plays a fire loop for it; the rate,
spin-up and its mods are read from the gun as it runs (`interval`, `modifiers.fireRate`, `TUNING.buzzsaw`), so a mod that changes
them needs nothing here. `?slot8=old` keeps the Buzzsaw's synth barrage. Co-op: a friend's rounds arrive in clumps; `RoundPacer`
plays each from their muzzle at the rate they arrive at (the spacing of the last 0.5 s of arrivals, the row's interval until there are
four), held about 60 ms ahead so a late packet still finds its slot, at the watcher's `REPORT` (0.65); their word that the barrage
stopped, or a second without a round, plays the wet round after their last.

Packmule’s occupied seat also uses `TrommelRounds`. Each actual shot schedules its own recording, and releasing the
trigger plays the tail once. The AI and co-op copies keep a positional `minigun_fire_loop` and retry if the loop was
still loading when the burst started.

**The run-down.** `audio/minigun.ts`. Callers start `minigun_spindown` at `spindownOffset(spin)` = (1 - spin) x `SPINDOWN_RUNDOWN`,
at most `SPINDOWN_LATEST`. The file's drive harmonic (371 Hz at full speed in the loop) is 347 Hz at its start, 252 at 0.5 s, half
speed (185 Hz) at 0.92 s and 131 at 1.4 s, so `SPINDOWN_RUNDOWN` is 1.83 (a gun let go at half spin starts at the half-speed point),
and the latest start is 1.1 s, where it turns at 0.43 of full, about the loop's floor (0.45). The Trommel, the door gun, the
emplacements and the Frame's Rotary and Vulcan arms use it; the rival Frame and the Commander play it from the start, as before.
`AudioEngine.startLoop` now falls back to a sample's `fallback` until the file lands, so the spin loop is the synth for the first
moments of a page and never silent.

**Tests.** `src/weapons/trommelSound.test.ts`: every round fired is one dry round, spaced exactly the gun's interval at 25 and 66 a
second at 30, 60, 144 and 240 fps; the wet round in the next slot; pitch times `loopPitch`; the spin files and their fallbacks; the
run-down offset; the pacer on clumped and steady arrivals. Browser: `tools/scripts/trommel-sounds.mjs`.

## TIAMAT custom sound effects

Owner-provided 3D sound effects for TIAMAT (`src/allies/tiamat/`):
- `tiamat_bootup` (`public/audio/sfx/tiamat_bootup.mp3`, loudness 0.3444, level 0.42): deployment boot-up sequence.
- `tiamat_footstep` (`public/audio/sfx/tiamat_footstep.mp3`, loudness 0.7828, level 0.32): heavy stride footsteps and stance plants.
- `tiamat_grab` (`public/audio/sfx/tiamat_grab.mp3`, loudness 0.3838, level 0.34): siege-claw grab snatch.
- `tiamat_melee` (`public/audio/sfx/tiamat_melee.mp3`, loudness 0.5184, level 0.44): horizontal 30 mm minigun melee swipe and meatbowling impact.
- `tiamat_throw` (`public/audio/sfx/tiamat_throw.mp3`, loudness 0.1519, level 0.38): meatbowling throw launch.

## Loose ragdoll sound system

HL2/GMod-style loose ragdoll audio (`src/audio/ragdollAudio.ts`, driven by `src/gore/rag.ts`, `src/gore/impacts.ts`, and `src/gore/index.ts`). Uses gravity-compensated vector `Δv` impact detection (catching wall slams, deflections, and secondary limb hits alongside floor drops), spatial stutter suppression, corpse-pile flesh detection, relative joint-spin foley (`gore:rustle`), and a 3-slot 3D continuous scrape loop pool fed by `ctx.gore.slidingRagdolls()`.

74 mono samples in `public/audio/sfx/ragdoll/` across 20 catalogue ids (62 generated, 12 the owner's):

- **Continuous scrape loops (3-slot pool within 25 m, volume/pitch modulated by slide speed):**
  - `ragdoll_scrape_concrete_loop` (2 takes): cloth/body sliding over concrete, asphalt, or tile.
  - `ragdoll_scrape_metal_loop` (2 takes): body sliding over metal, grates, or armor plating.
  - `ragdoll_scrape_dirt_loop`: body sliding over dirt or rubble.
  - `ragdoll_scrape_wet_loop`: fast bloody flesh skid across hard floors.
  - `mech_ragdoll_scrape_loop`: machine ragdoll (skitter, drone, titan) metal chassis skid.
- **Surface- and velocity-tiered impacts:**
  - `ragdoll_impact_soft` (5 takes): gentle body slump / slow roll (`strength` 0.25–0.45) on concrete/metal.
  - `ragdoll_impact_hard` (4 takes): heavy wall/floor slam punch layered at `strength` 0.72 to 0.85.
  - `ragdoll_slam_heavy` (5 takes, the owner's recordings, 2026-12-02): a body flung into the floor or a wall, layered in place of
    `ragdoll_impact_hard` on a `body` landing at `strength >= 0.85` (about 10 m/s going in: TIAMAT's smack and throw, blasts), at 0.95 of
    the landing's volume. Level 0.42, near 12 m / far 140 m, priority 6, 3 voices, one start a frame, in its own family
    `ragdollHeavy` (4 voices, with `ragdoll_bone_break`) so the ordinary landings of the same pile cannot thin it away.
  - `ragdoll_bone_break` (7 takes, the owner's recordings): a bone popping or cracking on top of half the heavy slams
    (`BONE_BREAK_CHANCE` 0.5), and on 30% of limb or head landings at `strength >= 0.92`. Its own budget, 2 a second with a burst of 2,
    so a pile of flung bodies crunches a few times, not every time. Level 0.30, near 8 m / far 95 m, priority 5, 2 voices. Never on a
    machine. Files and how they were cut: `docs/CREDITS.md`, "Owner's high-velocity ragdoll impacts".
  - `ragdoll_impact_dirt` (4 takes): body or limb landing on dirt/gravel.
  - `ragdoll_impact_flesh` (4 takes): corpse-on-corpse pile thud.
  - `ragdoll_impact_glass` (3 takes): body, limb, or head hitting glass.
  - `limb_thud_metal` (4 takes): limb slapping metal, grate, or armor.
  - `head_thud_metal` (3 takes): head striking metal, grate, or armor.
- **Loose movement foley (within 18 m, separate token bucket):**
  - `ragdoll_rustle` (5 takes): cloth/uniform rustle on limb whips and woken corpses.
  - `ragdoll_gear_rattle` (5 takes): tactical harness/buckle/pouch rattle on armored corpses.
  - `ragdoll_armor_thud` (4 takes): rigid armor/helmet impact layer on armored corpses.
  - `ragdoll_joint_crack` (4 takes): high-spin joint-limit snap on loose ragdolls.
- **Machine ragdolls:**
  - `mech_ragdoll_impact` (5 takes): metallic chassis slam for downed skitters, drones, and titans.
  - `mech_ragdoll_bump` (5 takes): settling chassis knocks and secondary rattle tails.

### Levels and ranges (2026-12-02)

The owner heard almost none of it: bodies TIAMAT smacked or threw flew and hit the ground in silence. A probe
(TIAMAT's melee sweep on six troopers on the Test Range, the player 20 to 45 m from where they landed) found three causes.
The landings were quiet (`body_fall_concrete` 0.15 on the gun ladder) and short (`flesh` mix, far 55 m: 0.02 of full level at
50 m, where flung bodies come down); a gib's chunks spent the landing budget, so of 35 hard body contacts 22 reached a sound;
and in the shared `flesh` family the gore of the same kill thinned and dropped them. Now:

| Id | Level (was) | Near / far m (was) | Priority |
|---|---|---|---|
| `body_fall_concrete`, `body_fall_metal` | 0.27 (0.15; `pack` volume 0.9, was 0.5) | 12 / 140 (5 / 55) | 5 |
| `ragdoll_impact_hard` (layer at strength 0.72 to 0.85) | 0.34 (0.22) | 12 / 140 (6 / 58) | 5 |
| `ragdoll_slam_heavy` (layer at 0.85 and up, new) | 0.42 | 12 / 140 | 6 |
| `ragdoll_bone_break` (half the heavy slams, new) | 0.30 | 8 / 95 | 5 |
| `limb_thud` | 0.21 (0.11; volume 0.7, was 0.36) | 8 / 95 (5 / 55) | 4 |
| `head_thud` | 0.24 (0.13; volume 0.8, was 0.42) | 8 / 95 (5 / 55) | 4 |
| `ragdoll_impact_soft` | 0.22 (0.12) | 6 / 75 (4 / 40) | 3 |
| `ragdoll_impact_dirt` | 0.30 (0.15) | 10 / 115 (5 / 50) | 4 |
| `ragdoll_impact_flesh` | 0.28 (0.15) | 10 / 115 (5 / 48) | 4 |
| `ragdoll_impact_glass` | 0.32 (0.18) | 10 / 115 (6 / 55) | 4 |
| `limb_thud_metal` | 0.26 (0.14) | 8 / 95 (5 / 45) | 4 |
| `head_thud_metal` | 0.30 (0.16) | 8 / 95 (5 / 50) | 4 |
| `ragdoll_armor_thud` | 0.24 (0.15) | 8 / 95 (5 / 48) | 3 |
| `mech_ragdoll_impact` | 0.36 (0.20) | 12 / 140 (6 / 60) | 5 |
| `ragdoll_bump` | 0.13 (0.075) | 5 / 55 (3 / 35) | 2 |
| `mech_ragdoll_bump` | 0.18 (0.11) | 5 / 55 (4 / 38) | 2 |

All the landings are in their own family, `ragdollLand` (8 voices; the heavy slam and bone break in `ragdollHeavy`, 4), and the knocks in `ragdollKnock` (4), so gunfire and gore
neither thin them nor take their voices (`RAGDOLL_LAND`, `RAGDOLL_SLAM`, `RAGDOLL_KNOCK` in `catalog.ts`). A hard body landing at
50 m now plays at 0.22 of its full level (was 0.02). `head_thud` is also the melee's sound on a head, which is louder with it.
The foley (rustle, rattle, joint crack) and the scrape loops are unchanged.

Same probe, before and after (three runs of the sweep with the player 20 m off, two at 45 m, three throws): landing sounds asked
for per sweep 22 then 43, voices started 12 to 14 then 23 to 26, hard slams heard 2 or 3 then 5 to 8, knocks started 5 of 21
then 20 of 21. A throw lands one body, mostly limb first: 12 landing voices before, 13 after (the budget was not its problem),
each about three and a half times louder at the player. With the owner's heavy slam and bone break added (same probe): each sweep plays the heavy
slam 5 to 7 times and a bone break 3 to 5 times; each throw 2 or 3 slams and 1 to 3 breaks. TIAMAT's flung bodies go through gore's ordinary ragdoll path (the kill hands
the launch velocity to `EnemyDamage.deathVelocity`), so nothing in TIAMAT needed changing.

## Parkour sounds

Dedicated first-person foley and seamless friction loops for the parkour expansion (`public/audio/sfx/parkour/`, 2026-12-10,
generated via ElevenLabs Sound Generation under the owner's account, mono 44.1 kHz 160 kbit/s MP3). One-shots are levelled
against existing player foley by `level / loud` (`analyze.ts` `loudness()`) in the footsteps-to-landing range (well under
gunfire), loops are levelled by sustained 400 ms RMS beside `wallrun_loop` and `slide_loop`, and the air-assassination finishers
sit loud beside `katana_behead` and `exec_knife_stab`. Body-layer cues respect `?moveanim=0` (`MovementFeedback.body`); both
seamless loops stop on move end, death, `game:state` to `menu` or `gameover`, and `reset()`.

| Id | Variants / Kind | Mix / Level | When |
|---|---|---|---|
| `parkour_wall_climb` | Rotating group (`parkour_wall_climb_1`, `parkour_wall_climb_2`, `parkour_wall_climb_3`) | `foley` / 0.125 (0.100 via `body`) | Each of the 3 hand/boot slaps during a wall climb (`climbing`, ascending pitch per pull) |
| `parkour_wall_cling_loop` | Seamless loop (`wall_cling_loop.mp3`) | `loop2d` / 0.090 sustained | Continuous gloves/boots concrete drag during wall cling slide (`clinging`, vol & pitch follow speed) |
| `parkour_ledge_grab` | Sample (`ledge_grab.mp3`) | `foley` / 0.150 (0.120 via `body`) | Both gloved hands catching a concrete lip (`hanging` starts; replaces `hand_plant`) |
| `parkour_ledge_shimmy` | Rotating group (`parkour_ledge_shimmy_1`, `parkour_ledge_shimmy_2`, `parkour_ledge_shimmy_3`) | `foley` / 0.105 (0.084 via `body`) | Hand-over-hand shimmy steps every 0.55 m along a ledge (replaces `boot_scuff`) |
| `parkour_ledge_peek` | Sample (`ledge_peek.mp3`) | `foley` / 0.075 (0.060 via `body`) | Quiet cloth/shoulder shift peeking up over a lip (pitch 1.06) and ducking back down (pitch 0.86) |
| `parkour_ledge_release` | Sample (`ledge_release.mp3`) | `foley` / 0.095 (0.076 via `body`) | Gloves letting go of a ledge on a plain drop (not on leap, mantle, dash, or dive) |
| `parkour_ledge_leap` | Sample (`ledge_leap.mp3`) | `player` / 0.140 | Athletic push-off leaping from a ledge: dyne up (1.06), sideways (1.00), kick out (0.94; replaces `wall_kick` + `boot_scuff`) |
| `parkour_pipe_grab` | Sample (`pipe_grab.mp3`) | `foley` / 0.135 (0.108 via `body`) | Dry non-ringing two-hand grab around a pipe or column (`pipeClimbing` starts; replaces `hand_plant`) |
| `parkour_pipe_climb` | Rotating group (`parkour_pipe_climb_1`, `parkour_pipe_climb_2`, `parkour_pipe_climb_3`) | `foley` / 0.115 (0.092 via `body`) | Hand-over-hand pulls climbing a column every 0.55 m, and quieter grip shifts while orbiting (replaces `boot_scuff`) |
| `parkour_pipe_slide_loop` | Seamless loop (`pipe_slide_loop.mp3`) | `loop2d` / 0.100 sustained | Continuous friction loop sliding down a pipe (S at 4.5 m/s to Crouch fireman's slide at 11.5 m/s; replaces single `gear_rustle`) |
| `parkour_pipe_slide_stop` | Sample (`pipe_slide_stop.mp3`) | `player` / 0.130 | Gloves clamping to brake or boots planting at the bottom of a pipe slide |
| `parkour_pipe_kickoff` | Sample (`pipe_kickoff.mp3`) | `player` / 0.140 | Boot kick-off jumping away from a pipe or column (replaces `wall_kick` + `boot_scuff`) |
| `parkour_springboard` | Sample (`springboard.mp3`) | `player` / 0.165 | Combat boot driving hard off an enemy's shoulders (`player:jumped { spring: true }`; replaces `player_jump` + `boot_scuff`) |
| `parkour_drop_dive` | Sample (`drop_dive.mp3`) | `player` / 0.150 | Heavy cloth snap and air rush tipping into an air-assassination dive (replaces `slam_start` + `gear_rustle`) |
| `parkour_drop_blade` | Sample (`drop_blade.mp3`, 3D) | `gore` / 0.42 | Violent downward blade plunge air-assassination finisher (replaces `sword_hit2` + `wet_squelch` + `land_hard` + `hand_plant`) |
| `parkour_drop_slam` | Sample (`drop_slam.mp3`, 3D) | `blastSmall` / 0.46 | Heavy grab-and-slam air-assassination finisher (replaces `slam_impact` + `land_hard` + `hand_plant`) |

### The Outpost’s Bastion exosuit

The suit uses positional audio on the roof and in the War Room. Each foot plant has a short double contact
and a valve release (`bastion_step`). The canopy and shield lock with `bastion_latch`. The rising motor in
`bastion_drive` warns of a charge or stomp. On contact, `bastion_crash` layers a heavy foot plant with
recorded metal deformation and machine impacts. The rotary uses the spatial spin recordings and one
`bastion_rotary` per muzzle flash, pitched down from the dry Trommel round. The canopy releases before
`bastion_eject` and the vehicle blast follows once the pilot is clear.

### Frame audio

Run `python3 tools/audio/frame_sounds.py` with NumPy, SciPy and ffmpeg to rebuild the 44 mono mixes in
`public/audio/sfx/frame`. The sixteen ElevenLabs sources are in `tools/audio/frame`. No API key or network
is needed to rebuild. The four motors use crossfaded 22.05 kHz PCM loops. The one-shots are 44.1 kHz
MP3s with their internal timing preserved. Single takes use the measured loudness in `src/audio/frame.ts`.
The bank matches multi-take packs on decode. The footstep combines initial ground contact, linkage
movement after 42–78 ms and a short valve release. Repeated plants rotate through five takes.

- The first-person window starts with `frame_monitor`. Main power starts `frame_spool` and sight alignment finishes with `frame_ready` and `frame_link`.
- Boarding and controls use `frame_boot`, `frame_eject`, `frame_latch` and `frame_lock`.
- The occupied chassis runs `frame_core_loop` under `frame_servo_loop` and alternating `frame_step` plants. `frame_boost` lights the jets, `frame_thrust_loop` follows horizontal speed and climb, and `frame_coast` winds down on release.
- A powered descent uses `frame_dive` and `frame_stomp`. An ordinary landing uses `frame_land`. Vehicle hulls fold with `frame_crush`, armor rings with `frame_armor`, remote strikes use `frame_punch` and pressure releases with `frame_vent`.
- The pilot hears one foreground impact on contact. `frame_roundhouse` marks the boost kick, `frame_knuckle` the lighter blows, `frame_breaker` the hammer and heavy hull hits, and `frame_shear` the sword. Their attacks play at full speed through hit stop and have dedicated voice limits separate from machinery.
- The sword uses `frame_blade` for the moving edge. Holding builds the arc level of `frame_blade_loop` until `frame_ready`. The two releases use `frame_cleave` and `frame_impale`. Later contacts along a single wave use positional `frame_slice` takes.

When testing in a shared checkout, set `OP2_AUDIO_REPORT` to your own fresh `audio-report.json` from `tools/scripts/audio-report.mjs`. The script writes it alongside the screenshot selected by `--out`.
