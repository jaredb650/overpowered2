# Credits

Third-party sound in OVERPOWERED 2, and the game's own music. Everything not listed here is the owner's own (the first game's
samples in `public/audio/sfx`) or is synthesized at load from `src/audio/synth`.

## Crater textures (AI-generated)

The 34 explosion crater and scorch pictures in `public/assets/fx/craters.webp` and `craters-low.webp` were generated with
ChatGPT's built-in image tool (on the owner's ChatGPT subscription, 2026-12-02), the first AI-made texture in the game, with
the owner's approval. Prompts asked for original top-down blast marks on concrete, dirt and steel, and soot splashes on
walls: no text, logos or existing artwork. 39 pictures were generated: 34 kept, 5 regenerated (a white halo round the mark,
or a mark too close to the frame's edge). They were cleaned, cropped, scaled and packed by `tools/craters/pack.py`; the
sources stay out of git. `docs/notes/fx.md`, "Craters".

## The Office's billboard poster (AI-generated)

The AUNTIE poster on the hoarding over the Office's lane, `src/world/map/office/signs/auntie.webp`: the picture was generated with
ChatGPT image generation (owner's choice, 2026-12-25), an original design with no people and no real brand. Its lettering is set in
Jost (SIL Open Font Licence 1.1); only the picture ships, not the font. Every other sign on the Office map is drawn by the game.

## The Sump creature sounds

The 198 mono takes in `public/audio/sfx/sump` use 29 source recordings generated with ElevenLabs Sound
Generation v2 on the owner's account (2026-12-21). Each cue has three edits layered from different sections
of the recordings. Sources include obstructed breathing, predator growls, chain, wire and an industrial press.

- `hound_hunt_1.mp3`, `hound_hunt_2.mp3`, `hound_hunt_3.mp3`,
  `hound_sight_1.mp3`, `hound_sight_2.mp3`, `hound_sight_3.mp3`,
  `hound_hurt_1.mp3`, `hound_hurt_2.mp3`, `hound_hurt_3.mp3`,
  `hound_die_1.mp3`, `hound_die_2.mp3`, `hound_die_3.mp3`,
  `hound_maul_1.mp3`, `hound_maul_2.mp3`, `hound_maul_3.mp3`,
  `hound_push_1.mp3`, `hound_push_2.mp3`, `hound_push_3.mp3`,
  `hound_leap_1.mp3`, `hound_leap_2.mp3`, `hound_leap_3.mp3`,
  `hound_bite_1.mp3`, `hound_bite_2.mp3`, `hound_bite_3.mp3`.
- `spitter_hunt_1.mp3`, `spitter_hunt_2.mp3`, `spitter_hunt_3.mp3`,
  `spitter_sight_1.mp3`, `spitter_sight_2.mp3`, `spitter_sight_3.mp3`,
  `spitter_hurt_1.mp3`, `spitter_hurt_2.mp3`, `spitter_hurt_3.mp3`,
  `spitter_die_1.mp3`, `spitter_die_2.mp3`, `spitter_die_3.mp3`,
  `spitter_swipe_1.mp3`, `spitter_swipe_2.mp3`, `spitter_swipe_3.mp3`,
  `spitter_fill_1.mp3`, `spitter_fill_2.mp3`, `spitter_fill_3.mp3`,
  `spitter_spit_1.mp3`, `spitter_spit_2.mp3`, `spitter_spit_3.mp3`.
- `butcher_hunt_1.mp3`, `butcher_hunt_2.mp3`, `butcher_hunt_3.mp3`,
  `butcher_sight_1.mp3`, `butcher_sight_2.mp3`, `butcher_sight_3.mp3`,
  `butcher_hurt_1.mp3`, `butcher_hurt_2.mp3`, `butcher_hurt_3.mp3`,
  `butcher_die_1.mp3`, `butcher_die_2.mp3`, `butcher_die_3.mp3`,
  `butcher_blade_1.mp3`, `butcher_blade_2.mp3`, `butcher_blade_3.mp3`,
  `butcher_cleave_1.mp3`, `butcher_cleave_2.mp3`, `butcher_cleave_3.mp3`,
  `butcher_hook_1.mp3`, `butcher_hook_2.mp3`, `butcher_hook_3.mp3`,
  `butcher_drag_1.mp3`, `butcher_drag_2.mp3`, `butcher_drag_3.mp3`,
  `butcher_step_1.mp3`, `butcher_step_2.mp3`, `butcher_step_3.mp3`.
- `bloater_hunt_1.mp3`, `bloater_hunt_2.mp3`, `bloater_hunt_3.mp3`,
  `bloater_sight_1.mp3`, `bloater_sight_2.mp3`, `bloater_sight_3.mp3`,
  `bloater_hurt_1.mp3`, `bloater_hurt_2.mp3`, `bloater_hurt_3.mp3`,
  `bloater_die_1.mp3`, `bloater_die_2.mp3`, `bloater_die_3.mp3`,
  `bloater_slam_1.mp3`, `bloater_slam_2.mp3`, `bloater_slam_3.mp3`,
  `bloater_thump_1.mp3`, `bloater_thump_2.mp3`, `bloater_thump_3.mp3`,
  `bloater_step_1.mp3`, `bloater_step_2.mp3`, `bloater_step_3.mp3`.
- `clone_hunt_1.mp3`, `clone_hunt_2.mp3`, `clone_hunt_3.mp3`,
  `clone_sight_1.mp3`, `clone_sight_2.mp3`, `clone_sight_3.mp3`,
  `clone_hurt_1.mp3`, `clone_hurt_2.mp3`, `clone_hurt_3.mp3`,
  `clone_die_1.mp3`, `clone_die_2.mp3`, `clone_die_3.mp3`,
  `clone_dodge_1.mp3`, `clone_dodge_2.mp3`, `clone_dodge_3.mp3`,
  `clone_lock_1.mp3`, `clone_lock_2.mp3`, `clone_lock_3.mp3`.
- `howler_hunt_1.mp3`, `howler_hunt_2.mp3`, `howler_hunt_3.mp3`,
  `howler_sight_1.mp3`, `howler_sight_2.mp3`, `howler_sight_3.mp3`,
  `howler_hurt_1.mp3`, `howler_hurt_2.mp3`, `howler_hurt_3.mp3`,
  `howler_die_1.mp3`, `howler_die_2.mp3`, `howler_die_3.mp3`,
  `howler_rake_1.mp3`, `howler_rake_2.mp3`, `howler_rake_3.mp3`,
  `howler_claw_1.mp3`, `howler_claw_2.mp3`, `howler_claw_3.mp3`,
  `howler_ward_1.mp3`, `howler_ward_2.mp3`, `howler_ward_3.mp3`.
- `lurker_hunt_1.mp3`, `lurker_hunt_2.mp3`, `lurker_hunt_3.mp3`,
  `lurker_sight_1.mp3`, `lurker_sight_2.mp3`, `lurker_sight_3.mp3`,
  `lurker_hurt_1.mp3`, `lurker_hurt_2.mp3`, `lurker_hurt_3.mp3`,
  `lurker_die_1.mp3`, `lurker_die_2.mp3`, `lurker_die_3.mp3`,
  `lurker_rake_1.mp3`, `lurker_rake_2.mp3`, `lurker_rake_3.mp3`,
  `lurker_slash_1.mp3`, `lurker_slash_2.mp3`, `lurker_slash_3.mp3`,
  `lurker_cling_1.mp3`, `lurker_cling_2.mp3`, `lurker_cling_3.mp3`,
  `lurker_drop_1.mp3`, `lurker_drop_2.mp3`, `lurker_drop_3.mp3`,
  `lurker_leap_1.mp3`, `lurker_leap_2.mp3`, `lurker_leap_3.mp3`.
- `misprint_wake_1.mp3`, `misprint_wake_2.mp3`, `misprint_wake_3.mp3`,
  `misprint_sweep_1.mp3`, `misprint_sweep_2.mp3`, `misprint_sweep_3.mp3`,
  `misprint_double_1.mp3`, `misprint_double_2.mp3`, `misprint_double_3.mp3`,
  `misprint_grab_1.mp3`, `misprint_grab_2.mp3`, `misprint_grab_3.mp3`,
  `misprint_sling_1.mp3`, `misprint_sling_2.mp3`, `misprint_sling_3.mp3`,
  `misprint_fly_1.mp3`, `misprint_fly_2.mp3`, `misprint_fly_3.mp3`,
  `misprint_flare_1.mp3`, `misprint_flare_2.mp3`, `misprint_flare_3.mp3`,
  `misprint_feed_1.mp3`, `misprint_feed_2.mp3`, `misprint_feed_3.mp3`,
  `misprint_repair_1.mp3`, `misprint_repair_2.mp3`, `misprint_repair_3.mp3`,
  `misprint_hurt_1.mp3`, `misprint_hurt_2.mp3`, `misprint_hurt_3.mp3`,
  `misprint_die_1.mp3`, `misprint_die_2.mp3`, `misprint_die_3.mp3`,
  `misprint_split_1.mp3`, `misprint_split_2.mp3`, `misprint_split_3.mp3`,
  `misprint_slam_1.mp3`, `misprint_slam_2.mp3`, `misprint_slam_3.mp3`.

## Movement and combat foley

Generated with ElevenLabs Sound Generation on the owner's account on 2026-12-19. The 79 files in
`public/audio/sfx/action/` are trimmed, filtered and layered mixes. The one-shots are mono MP3s at 160 kbit/s.
The three loops are crossfaded 16-bit PCM WAVs. All files use 44.1 kHz.

- **Fast fall and launch** — `slam_start_1.mp3`, `slam_start_2.mp3`, `slam_start_3.mp3`, `slam_fall_loop.wav`, `slam_impact_1.mp3`, `slam_impact_2.mp3`, `slam_impact_3.mp3`, `slam_bounce.mp3`, `double_jump.mp3`, `jump_pad.mp3`, `land_hard.mp3`, `speed_wind_loop.wav`
- **Slides** — `slide_start.mp3`, `slide_loop.wav`, `slide_stop.mp3`, `slide_jump.mp3`
- **Body and surfaces** — `mantle.mp3`, `vault_over.mp3`, `gear_rustle_1.mp3`, `gear_rustle_2.mp3`, `gear_rustle_3.mp3`, `hand_plant_1.mp3`, `hand_plant_2.mp3`, `hand_plant_3.mp3`, `boot_scuff_1.mp3`, `boot_scuff_2.mp3`, `boot_scuff_3.mp3`, `footstep_metal_1.mp3`, `footstep_metal_2.mp3`, `footstep_metal_3.mp3`, `footstep_metal_4.mp3`, `footstep_grate_1.mp3`, `footstep_grate_2.mp3`, `footstep_grate_3.mp3`, `footstep_grate_4.mp3`, `footstep_dirt_1.mp3`, `footstep_dirt_2.mp3`, `footstep_dirt_3.mp3`, `footstep_dirt_4.mp3`, `footstep_glass_1.mp3`, `footstep_glass_2.mp3`, `footstep_glass_3.mp3`, `footstep_glass_4.mp3`
- **Incoming fire** — `enemy_smg_1.mp3`, `enemy_smg_2.mp3`, `enemy_smg_3.mp3`, `enemy_pistol_1.mp3`, `enemy_pistol_2.mp3`, `enemy_pistol_3.mp3`, `enemy_shotgun_1.mp3`, `enemy_shotgun_2.mp3`, `enemy_shotgun_3.mp3`, `enemy_rocket_fire.mp3`, `sniper_fire.mp3`, `ricochet_1.mp3`, `ricochet_2.mp3`, `ricochet_3.mp3`, `revolver_ricochet.mp3`, `bullet_flyby_1.mp3`, `bullet_flyby_2.mp3`, `bullet_flyby_3.mp3`
- **Hit feedback** — `hit_marker.mp3`, `hit_marker_head.mp3`, `hit_marker_kill.mp3`, `hit_marker_armor.mp3`, `player_hurt.mp3`, `player_hurt_heavy.mp3`
- **Weapon handling** — `weapon_draw.mp3`, `weapon_draw_heavy.mp3`, `weapon_holster.mp3`, `weapon_dry.mp3`, `fire_select.mp3`, `reload_mag_out.mp3`, `reload_mag_in.mp3`, `reload_bolt.mp3`, `reload_shell_in.mp3`, `revolver_cock.mp3`, `grenade_pin.mp3`, `grenade_throw.mp3`

## Enemy gunfire

The 24 mono takes in `public/audio/sfx/gunfire/` use the movement and combat recordings above
and the owner's Harrow and Flail shots. `tools/audio/enemy_fire.py` mixes the rifle and adds
outdoor reflections to the distant takes.

- `elite_flail_shot_far_1.mp3`, `elite_flail_shot_far_2.mp3`, `elite_flail_shot_far_3.mp3`
- `enemy_pistol_far_1.mp3`, `enemy_pistol_far_2.mp3`, `enemy_pistol_far_3.mp3`
- `enemy_rifle_close_1.mp3`, `enemy_rifle_close_2.mp3`, `enemy_rifle_close_3.mp3`
- `enemy_rifle_far_1.mp3`, `enemy_rifle_far_2.mp3`, `enemy_rifle_far_3.mp3`
- `enemy_rocket_fire_far_1.mp3`, `enemy_rocket_fire_far_2.mp3`, `enemy_rocket_fire_far_3.mp3`
- `enemy_shotgun_far_1.mp3`, `enemy_shotgun_far_2.mp3`, `enemy_shotgun_far_3.mp3`
- `enemy_smg_far_1.mp3`, `enemy_smg_far_2.mp3`, `enemy_smg_far_3.mp3`
- `sniper_fire_far_1.mp3`, `sniper_fire_far_2.mp3`, `sniper_fire_far_3.mp3`

## Original music

Written for this game. Each track is composed as code and rendered by the project's own offline synthesizer (`tools/music`). Every
sound in them is synthesized: no samples, no recordings, no third-party material, and no melody taken from an existing song.
`nice npx tsx tools/music/render.ts <slug>` rebuilds a track from its song file, to the same bytes.

| Track | File | Song file | Where it plays |
|---|---|---|---|
| Blue Hour Briefing | `public/audio/ost/menu/blue-hour-briefing.mp3` | `tools/music/songs/blue-hour-briefing.ts` | Menu |
| Clerical Violence | `public/audio/ost/menu/clerical-violence.mp3` | `tools/music/songs/clerical-violence.ts` | Menu |

The owner's placeholder songs under `public/audio/music` are commercial releases kept on the owner's machine only. They are ignored
by git, are not on the public site, and are not part of the game's soundtrack. They were measured (tempo, loudness, spectrum) as a
reference for the mix. Nothing was copied from them.

`public/audio/sfx/gore/CREDITS.txt` is a copy of the attributions, so they ship with the files.

The sounds in `public/audio/sfx/armour` were generated by the owner with an AI sound tool and are the owner's own. They
were trimmed and mixed down to mono for the game. Nothing in them is third-party material. The same holds for the gun shots in
`public/audio/sfx/guns`, among them `autocannon_blast.mp3` (the autocannon), the owner's newer recording that replaced the armour
update's cannon shot. The Sabot's whole set was generated on 2026-12-30 with ChatGPT's Sound tool on the owner's account and layered for
the game: `sabot_shot_1.mp3`, `sabot_shot_2.mp3`, `sabot_shot_3.mp3`, `sabot_quiet.mp3`, `sabot_coil.mp3`,
`sabot_action_1.mp3`, `sabot_action_2.mp3`, `sabot_action_3.mp3`, `sabot_settle.mp3`, `sabot_gate_open.mp3`,
`sabot_clip_out.mp3`, `sabot_clip_in.mp3`, `sabot_gate_close.mp3`, `sabot_bolt_back.mp3`, `sabot_bolt_forward.mp3`, `sabot_bolt_lock.mp3`,
`sabot_reader.mp3` and `sabot_petal.mp3`. `autocannon_boom.mp3` (the autocannon's shot since 2026-12-03) is the owner's own recording too
(`autocannonNewShot.wav`), trimmed, mixed down to mono and faded out. `armour_stopped` plays one of three takes at random: `armour_stopped_1.mp3`,
`armour_stopped_2.mp3` and `armour_stopped_3.mp3`, the owner's own as well. `plate_destroyed` plays one of three takes the
same way: `plate_destroyed_1.mp3`, `plate_destroyed_2.mp3` and `plate_destroyed_3.mp3`, also the owner's own AI-generated sounds.
`bullet_snap.mp3` and `bullet_crack.mp3` in `public/audio/sfx` (an enemy sniper's near miss) are the owner's own AI-generated sounds as well.
`dbshotgun_shot.mp3` (the Deuce, the double-barrel) and `ultramag_shot.mp3` (the Ultramag) in `public/audio/sfx/guns` are the owner's own
AI-generated sounds too, trimmed and mixed down to mono. The Ultramag's is the owner's newer shot (`NEWULTRAMAG.mp3`), trimmed,
mixed down to mono and faded out. The Deuce's is the owner's newer shot too (`newDBShotgunSound.mp3`, 2026-11-17), trimmed, mixed
down to mono and faded out.
`ultramag_suppressed_shot.mp3` (the Ultramag through its suppressor) in `public/audio/sfx/guns` is the owner's own sound too
(`silencedAutoMag.mp3`), trimmed, mixed down to mono and faded out.
`ultramag_hyper_shot.mp3` (the Ultramag with the Hyper Mag Rebarrel) in `public/audio/sfx/guns` is the owner's own sound too
(`hyperMag_shotImproved.mp3`, 2026-12-02, replacing their earlier `ultra_heavy_magnum_50_cal_shot__4_.mp3`), trimmed, mixed down to
mono and faded out.
`stakegun_shot.mp3`, `stakegun_string.mp3` and `stake_beep.mp3` (the Stakegun, its string and an exploding bolt's beep) and
`raufoss_detonation.mp3` (a Raufoss round bursting) in `public/audio/sfx/guns` are the owner's own AI-generated sounds as well,
trimmed and mixed down to mono.
`smg_suppressed_shot.mp3` (the SMG with the Crucible shop's suppressor) in `public/audio/sfx/guns` is the owner's own AI-generated
sound too (`suppressor (1).mp3`), mixed down to mono and faded out.
`gimlet_shot.mp3` and `gimlet_suppressed_shot.mp3` (the Gimlet carbine, bare and suppressed) in `public/audio/sfx/guns` are the
owner's own AI-generated sounds as well (`m4Shot.mp3` and `suppressedM4Shot.mp3`), trimmed, mixed down to mono and faded out. `gimlet_shot.mp3` was replaced on 2026-12-03 by the owner's own `gimletNewShot.wav` (mixed down to mono, faded out); `gimlet_suppressed_shot.mp3` was replaced on 2026-12-03 by the owner's own `gimletSuppressedNew.mp3` (mixed down to mono, trimmed, faded out).
The Gimlet M203 sounds `m203_launch.mp3`, `m203_open.mp3`, `m203_seat.mp3` and `m203_lock.mp3` in
`public/audio/sfx/guns` were generated with ElevenLabs Sound Generation on the owner's account (2026-12-18).

`launcher_thump.mp3` (the original Gimlet launcher sound) in `public/audio/sfx/guns` is the owner's own sound too
(`glShot.mp3`), trimmed, mixed down to mono and faded out.
`awl_shot.mp3` and `awl_suppressed_shot.mp3` (the Awl scout rifle, bare and suppressed) in `public/audio/sfx/guns` are the
owner's own sounds as well (`scoutShot.mp3` and `scoutSuppressedShot.mp3`), trimmed, mixed down to mono and faded out.
`flail_shot.mp3` (the Flail LMG, `flail2Sound.wav`, 2026-12-03, replacing `flailShot.mp3` of 2026-11-27) in `public/audio/sfx/guns`, `thermal_activate.mp3` (the Thermal brain chip toggle, `thermalActivate.mp3`, 2026-11-27) in `public/audio/sfx`, and `tank_cannon.mp3` (the tank main gun, `tank_cannon__4_.mp3`, 2026-11-27) in `public/audio/sfx/vehicles` are the owner's own sounds as well, trimmed, normalized, mixed down to mono, and encoded to 44.1 kHz MP3.
`mattock_shot.mp3`, `mattock_rack_back.mp3`, `mattock_rack_forward.mp3` and `mattock_shell_in.mp3` (the Mattock's shot, pump strokes and
shell insert; the owner's `ks23OpenBreech.wav`, `ks23CloseBreech.mp3`, `ks23InsertShell.wav` and `ks23ImprovedShot.wav`, 2026-12-02)
in `public/audio/sfx/guns` are owner-supplied sounds, trimmed, mixed down to mono, faded and encoded to 44.1 kHz MP3 (the shot also
soft-clipped a little to sit as loud as the owner asked through the master limiter).
The Flail's cover, belt and box sounds in `public/audio/sfx/guns` were generated with ElevenLabs Sound Generation v2
on 2026-12-18. The owner supplied `racking_big_gun__1_.mp3` and `beefy_crunchy_racking_a_machine_gun__3_.mp3` for
`flail_charge_back` and `flail_charge_forward`. Both recordings were split and layered at their original pitch.
All nine cues were encoded as mono 44.1 kHz MP3 at 160 kbit/s.

The casing impacts in `public/audio/sfx/casings` were generated on 2026-12-12 with ElevenLabs Sound Generation v2 under the
owner’s account. Individual contacts were isolated, layered, level-matched and encoded as mono 44.1 kHz 160 kbit/s MP3s.
The nine Piledriver reload cues in `public/audio/sfx/guns/piledriver_*.mp3` layer existing Flail, autocannon,
Judge, rocket launcher, Harrow, pump shotgun and Mattock recordings from this project. The owner's Flail
charging recordings keep their original pitch. The mix uses slower mechanical layers underneath and separate
brass rattles. The cues are mono 44.1 kHz MP3 at 160 kbit/s.


- `casing_drop_pistol_1.mp3`, `casing_drop_pistol_2.mp3`, `casing_drop_pistol_3.mp3`, `casing_drop_pistol_4.mp3`
- `casing_drop_rifle_1.mp3`, `casing_drop_rifle_2.mp3`, `casing_drop_rifle_3.mp3`, `casing_drop_rifle_4.mp3`
- `casing_drop_shotgun_1.mp3`, `casing_drop_shotgun_2.mp3`, `casing_drop_shotgun_3.mp3`, `casing_drop_shotgun_4.mp3`
- `casing_drop_cannon_1.mp3`, `casing_drop_cannon_2.mp3`, `casing_drop_cannon_3.mp3`, `casing_drop_cannon_4.mp3`

The Office door effects in `public/audio/sfx/office` were generated on 2026-12-11 via ElevenLabs Sound Generation under the
owner’s account, layered with short wood resonances, level-matched and encoded to mono 44.1 kHz 160 kbit/s MP3. The files are
`door_open.mp3`, `door_close.mp3`, `door_hinge.mp3`, `door_stop.mp3`, `door_kick.mp3`, `door_latch.mp3`,
`door_hit_1.mp3`, `door_hit_2.mp3`, `door_hit_3.mp3`, `door_split_1.mp3`, `door_split_2.mp3`, `door_split_3.mp3`,
`door_land_1.mp3`, `door_land_2.mp3` and `door_land_3.mp3`.

The 2026-12-10 source for `auger_shot.mp3`, `auger_action.mp3`, and `auger_shell_eject.mp3` (the AUGER 20 mm anti-tank rifle's shot,
bolt ka-chunk, and ringing 20 mm brass shell ejection, 2026-12-05) in `public/audio/sfx/guns`, and
`auger_impact_{concrete,metal,armor,dirt,flesh,glass}_{1,2,3}.mp3` (the AUGER's 20 mm small-explosion surface impact packs,
2026-12-10) in `public/audio/sfx/auger` were generated via ElevenLabs Sound Generation under the owner's account, curated and
encoded to mono 44.1 kHz 160 kbit/s MP3. The December 11 AUGER shot remix combines that source with the owner’s
Awl .50 recording and two new ElevenLabs Sound Generation layers (dry crack and steel impact).
`awl50_shot.mp3` (the .50 Cal Awl conversion, `Awl50MoreHi.mp3`, 2026-12-03, replacing `awl50NewShot.mp3` of the same day and `50_cal_shot__3_.mp3` of 2026-11-23), `awl50_suppressed_shot.mp3` (the .50 Cal Awl conversion through its suppressor, `awl50SuppressedNewShot.mp3`, 2026-12-03, replacing `awl50silence.mp3` of 2026-11-23), `pump_shotgun_suppressed_shot.mp3` (the Breacher pump shotgun through its suppressor, `suppressorPump.mp3`, 2026-11-23), `billhook_shot.mp3` (the Billhook SPAS-12, `billhookShot.mp3`, 2026-11-23), `gaff_shot.mp3` (the Gaff harpoon cannon, `gaffShot.mp3`, 2026-11-23), `billhook_bolt_release.mp3` (`billHookBoltRelease.mp3`, 2026-11-23), `gimlet_bolt_release.mp3` (`gimletBoltRelease.mp3`, 2026-11-23), `deuce_open.mp3` (`deuceOpen.mp3`, 2026-11-23), `deuce_shell_in.mp3` (`deuceInsertShell.mp3`, 2026-11-23), `deuce_close.mp3` (`deuceClose.mp3`, 2026-11-23), and `mgl_shot.mp3` (the Milkor MGL 40 mm
revolving grenade launcher) in `public/audio/sfx/guns` are the owner's own sounds too, trimmed and encoded to 44.1 kHz MP3.
`autoraffica_shot.mp3` (the Autoraffica machine pistol, always suppressed) in `public/audio/sfx/guns` is the owner's own sound too
(`newAutoRafficaShot.mp3`), mixed down to mono, faded out and cut short.
`ultramag_mag_release.mp3`, `ultramag_mag_out.mp3`, `ultramag_mag_insert.mp3`, `ultramag_mag_in.mp3` and `ultramag_slide_drop.mp3` (the Ultramag's
reload: magazine release button, magazine out, magazine going in, magazine clicking home, slide drop; 2026-12-01) in
`public/audio/sfx/guns` are the owner's own recordings too, trimmed, mixed down to mono, normalised and encoded to 44.1 kHz MP3.
`harrow2_shot.mp3`, `harrow2_suppressed_shot.mp3`, `harrow2_bolt_open.mp3`, `harrow2_bolt_lock.mp3`, `harrow2_mag_out.mp3`,
`harrow2_mag_in.mp3` and `harrow2_bolt_slap.mp3` (Harrow 2.0: its shot, its shot through the suppressor, and its reload: cocking handle
pulled back, flicked up into the notch, magazine out, magazine in, handle slapped down; 2026-12-03, the owner's `harrow2Shot.mp3`,
`harrow2SuppressedShot.mp3`, `harrow2OpenBolt.mp3`, `harrow2CockingNotchLockOpen.mp3`, `harrow2RemoveMag.mp3`, `harrow2InsertMag.mp3`,
`harrow2HKSlap.mp3`) in `public/audio/sfx/guns` are the owner's own sounds too, trimmed, mixed down to mono, normalised and encoded to
44.1 kHz MP3. `harrow2_shot.mp3` and `harrow2_suppressed_shot.mp3` were replaced on 2026-12-03 by the owner's own `harrowBeefierShot.mp3` and
`harrowBeefierSuppressed.mp3` (trimmed, mixed down to mono, normalised, faded out).
`tacker_shot.mp3` and `tacker_suppressed_shot.mp3` (the Tacker's shot, bare and through its suppressor; 2026-12-03, the owner's
`tackerShot.mp3` and `tackerSuppressed.mp3`) in `public/audio/sfx/guns` are the owner's own sounds too, trimmed, mixed down to mono,
normalised and encoded to 44.1 kHz MP3. Both were replaced on 2026-12-04 by the owner's own `tackerShotNew.mp3` and
`tackerSuppressedNew.mp3` (trimmed, mixed down to mono, normalised, faded out).
`tacker_mag_out.mp3`, `tacker_mag_insert.mp3` and `tacker_mag_in.mp3` (the Tacker's magazine coming out, sliding in and seating;
2026-12-04) in `public/audio/sfx/guns` are the owner's own `tackerRemoveMag.mp3` and `tackerInsertMag.mp3`, trimmed, mixed down to
mono, normalised and faded out; the insert is cut in two before its seat clunk.
`sprig_shot.mp3` and `sprig_shot_auto.mp3` (the SPRIG's unsuppressed shot and its 0.18 s full-auto cut; remixed 2026-12-11) in
`public/audio/sfx/guns` are a layered composite built from ElevenLabs v2 sound-generation layers produced
under the owner's account (close-mic CQB blast, crack transient, steel slide snap, low-end chest punch) plus a slide-slam slice
from the owner's `glockRackingSlide.mp3`, a pitched layer from the owner's `ultramag_shot.mp3` and two synthesized transients,
mastered mono and encoded at 44.1 kHz 160 kbit/s.
`sprig_suppressed_shot.mp3`, `sprig_mag_out.mp3`, `sprig_mag_insert.mp3`, `sprig_mag_in.mp3` and `sprig_slide_rack.mp3` (through
its suppressor, the magazine out, meeting the well, sliding in and seating, and the slide racked; 2026-12-04) in
`public/audio/sfx/guns` are the owner's own `glockSuppressed.mp3`, `glockMagOut.mp3`, `glockMagIn.mp3` and `glockRackingSlide.mp3`,
trimmed, normalised and faded out; the mag-in is cut in two at its gap.
The Trommel's and every rotary gun's sounds (2026-12-04) in `public/audio/sfx/guns` are the owner's own recordings too, the owner's minigun
set: `trommel_shot.mp3` (one dry round, its tail faded out from 90 to 130 ms), `trommel_shot_last.mp3` (the last round and its
tail), `minigun_spinup.mp3`, `minigun_spin_loop.mp3` (crossfaded into itself) and `minigun_spindown.mp3`, trimmed, mixed down to
mono, normalised and encoded to 44.1 kHz MP3 at 160 kbit/s.

The Claymore greatsword sound set (2026-12-10) in `public/audio/sfx/claymore`: `claymore_flesh_hit.mp3` and `claymore_chop_bisect.mp3`
are the owner's own supplied files, trimmed, mixed down to mono, and encoded to 44.1 kHz MP3 at 192 kbit/s; the remaining nine cues
(`claymore_draw.mp3`, `claymore_swing_light.mp3`, `claymore_swing_heavy.mp3`, `claymore_thrust.mp3`, `claymore_cleave_land.mp3`,
`claymore_hit_armor.mp3`, `claymore_hit_wall.mp3`, `claymore_guard_raise.mp3`, `claymore_parry.mp3`) were generated via ElevenLabs
Sound Generation v2 under the owner's account, curated by audition, mixed down to mono, and encoded to 44.1 kHz MP3 at 160 kbit/s.

`grenade_clink_1.mp3`, `grenade_clink_2.mp3` and `grenade_punt.mp3` (grenade surface/shield bounce clinks and player grenade/flashbang
punt and deflect impact; 2026-12-10, the owner's `metal_ball_bounce_off_cocnrete__2_.mp3`, `metal_ball_bounce_off_cocnrete__3_.mp3`
and `grenadePuntedOrDeflectedEtc.mp3`) in `public/audio/sfx` are owner-supplied sounds, folded to mono, normalised to ~-1 dBFS peak
with only pure dead-air lead/tail silence removed, and encoded to 44.1 kHz MP3 at 160 kbit/s. Nothing in them is third-party material.

The parkour foley sound set (2026-12-10) in `public/audio/sfx/parkour` (`wall_climb_1.mp3`, `wall_climb_2.mp3`, `wall_climb_3.mp3`,
`wall_cling_loop.mp3`, `ledge_grab.mp3`, `ledge_shimmy_1.mp3`, `ledge_shimmy_2.mp3`, `ledge_shimmy_3.mp3`, `ledge_peek.mp3`,
`ledge_release.mp3`, `ledge_leap.mp3`, `pipe_grab.mp3`, `pipe_climb_1.mp3`, `pipe_climb_2.mp3`, `pipe_climb_3.mp3`,
`pipe_slide_loop.mp3`, `pipe_slide_stop.mp3`, `pipe_kickoff.mp3`, `springboard.mp3`, `drop_dive.mp3`, `drop_blade.mp3`,
`drop_slam.mp3`) was generated via ElevenLabs Sound Generation under the owner's account, curated by Earshot scoring and direct
audition, trimmed (or equal-power crossfaded into seamless 1.8 s loops for `wall_cling_loop.mp3` and `pipe_slide_loop.mp3`), folded
to mono, peak-normalized, and encoded to 44.1 kHz MP3 at 160 kbit/s. Nothing in them is third-party material.

The sounds in `public/audio/sfx/gore2` are the owner's own AI-generated sounds too, trimmed and mixed down to mono for the game
(the human death lines also cut through a radio filter). Nothing in them is third-party material: `wound_minor_1.mp3`,
`wound_minor_2.mp3`, `wound_minor_3.mp3`, `wound_crippling_1.mp3`, `wound_crippling_2.mp3`, `wound_crippling_3.mp3`,
`wound_crippling_4.mp3`, `kill_body.mp3`, `vox_dying_human_1.mp3`, `vox_dying_human_2.mp3`, `vox_dying_human_3.mp3`,
`vox_dying_human_4.mp3`, `vox_dying_zombie_1.mp3`, `vox_dying_zombie_2.mp3`, `vox_dying_zombie_3.mp3`, `limb_rip_1.mp3`,
`limb_rip_2.mp3`, `blood_spray_1.mp3`, `blood_spray_2.mp3`, `gib_rain.mp3`, `gore_splat_1.mp3`, `gore_splat_2.mp3`,
`gore_splat_3.mp3`, `ragdoll_bump_1.mp3`, `ragdoll_bump_2.mp3`,
`ragdoll_bump_3.mp3`, `ragdoll_bump_4.mp3`, `ragdoll_bump_5.mp3`, `ragdoll_bump_6.mp3`, `ragdoll_bump_7.mp3`.

`vox_hit_human_1.mp3`, `vox_hit_human_2.mp3`, `vox_hit_human_3.mp3`, `vox_hit_human_4.mp3`, `vox_hit_human_5.mp3`, `vox_hit_human_6.mp3` and `vox_hit_human_7.mp3` in the same folder (2026-12-02) are the owner's pain grunts for the human soldiers, WAV files
inside `.mp3` names (40 to 44.1 kHz stereo), copied and not moved: `male_shout_pain` 1, 3 and 4, `grunt_pain` 2, 3 and 4 and
`grunt_from_hit` 4. Lead-in and tail silence cut, mixed down to mono, levelled alike (`tools/audio/hit-grunts.py`) and encoded to 44.1 kHz
MP3 at 160 kbps. Nothing in them is third-party material.

The 20 user-supplied takes in `dropletSounds.zip` are trimmed to the impact, filtered below 110 Hz, level matched
and encoded at their original pitch as mono 44.1 kHz MP3 at 160 kbps in `public/audio/sfx/gore3`.
Small 5–7 are the original concrete take and takes 3 and 4. Medium 5–7 are the “(1)” files and large 5–6 are the “copy” files.

- `drop_small_1.mp3`, `drop_small_2.mp3`, `drop_small_3.mp3`, `drop_small_4.mp3`, `drop_small_5.mp3`, `drop_small_6.mp3`, `drop_small_7.mp3`
- `drop_medium_1.mp3`, `drop_medium_2.mp3`, `drop_medium_3.mp3`, `drop_medium_4.mp3`, `drop_medium_5.mp3`, `drop_medium_6.mp3`, `drop_medium_7.mp3`
- `drop_large_1.mp3`, `drop_large_2.mp3`, `drop_large_3.mp3`, `drop_large_4.mp3`, `drop_large_5.mp3`, `drop_large_6.mp3`

The sounds in `public/audio/sfx/gore3` are the owner's own positional gore, blood, and flesh-impact sounds (2026-11-22), deduplicated,
mixed down to mono, level-matched, and encoded to 44.1 kHz MP3 at 160 kbps. Nothing in them is third-party material:
`bullet_impact_1.mp3`, `bullet_impact_2.mp3`, `bullet_impact_3.mp3`, `bullet_impact_4.mp3`, `bullet_impact_5.mp3`,
`bullet_impact_6.mp3`, `bullet_impact_7.mp3`, `bullet_impact_8.mp3`, `bullet_impact_9.mp3`, `bullet_impact_hard.mp3`,
`torso_gib_1.mp3`, `torso_gib_2.mp3`, `torso_gib_3.mp3`, `head_burst_1.mp3`, `head_burst_2.mp3`, `head_burst_3.mp3`,
`head_burst_4.mp3`, `head_burst_5.mp3`, `skull_fragments.mp3`, `blood_spritz_1.mp3`, `blood_spritz_2.mp3`,
`blood_dribble_1.mp3`, `blood_dribble_2.mp3`, `blood_dribble_3.mp3`, `blood_dribble_4.mp3`, `blood_dribble_5.mp3`,
`blood_dribble_6.mp3`, `blood_spray_1.mp3`, `blood_spray_2.mp3`, `blood_spray_3.mp3`, `blood_spray_4.mp3`,
`blood_spray_long.mp3`, `blood_spray_short.mp3`, `blood_splash_short.mp3`, `blood_squish_short.mp3`.

`tools/audio/giblets.py` layers excerpts from those recordings with synthesized thumps and bubbles to make ten loose-piece
sounds in `public/audio/sfx/gore` (mono, 44.1 kHz, 160 kbps). These are `gib_flop_1.mp3`, `gib_flop_2.mp3`, `gib_flop_3.mp3`,
`gib_flop_4.mp3`, `gib_pat_1.mp3`, `gib_pat_2.mp3`, `gib_pat_3.mp3`, `gib_slosh_1.mp3`, `gib_slosh_2.mp3` and `gib_slosh_3.mp3`.

The twelve bullet camera mixes in `public/audio/sfx/bulletcam` use cuts of the game's existing `gore3` and
`exec` recordings credited here. `tools/audio/bullet_camera.py` lists every source and cut, filters and layers
them, changes the playback rate through each cut and encodes the results as mono 44.1 kHz MP3 at 192 kbps.

- `cam_wound_1.mp3`, `cam_wound_2.mp3`, `cam_wound_3.mp3`, `cam_wound_4.mp3`, `cam_wound_5.mp3`, `cam_wound_6.mp3`
- `cam_fracture_1.mp3`, `cam_fracture_2.mp3`, `cam_fracture_3.mp3`, `cam_fracture_4.mp3`, `cam_fracture_5.mp3`, `cam_fracture_6.mp3`

## Squad comms voices

`public/audio/chatter/` holds the enemy soldiers' spoken lines: every row of `src/enemies/outpost/chatter/lines.json`, with its blanks
filled for the names, callsigns, clock and compass the game uses, in two voices. They were generated by the owner on his own ElevenLabs
account with Eleven v3, in voices he made there ("Trooper 2" and "Trooper 3"), from the game's own written lines. No third-party
recording or voice is in them. `tools/scripts/chatter-voices.mjs` made them and cut them down for the web (mono MP3, 24 kHz, 32 kbps,
silence trimmed, -18 LUFS); `manifest.json` lists them.

**Burn lines** (gore overhaul 2, 2026-12-02): `public/audio/chatter/ch.garrison.burn*.{t2,t3}.mp3`, 72 clips, the burning soldiers'
words from the owner's approved script (`docs/proposals/burn-lines-script.md`), generated locally with Breeze TTS 2 in the saved
voices `trooper1` and `trooper2`, which were cloned from the owner's own trooper chatter (above). Written for the game; no
third-party recording. Level -16 LUFS screamed, -20 LUFS quiet, mono MP3 24 kHz 32 kbps (`docs/notes/voices.md`, "Burn lines").

**Elite Troops** (2026-12-08): `public/audio/chatter/ch.elite.*.{el1,el2,el3,el4}.mp3`, 488 clips, the Overtime faction's lines,
written for the game and generated locally with Breeze TTS 2 (weights licensed for research / non-commercial use) in the voices
`elite_preacher`, `elite_assault`, `elite_heavy` and `elite_advisor`, each designed from a text prompt: no sample of any person.
A helmet filter, -18 LUFS (screams -16), mono MP3 24 kHz 32 kbps (`docs/notes/voices.md`, "Elite Troops").

**Soldier groans** (2026-12-12) — 24 original wordless takes in `public/audio/sfx/pain/agonal_*.mp3`, generated locally
with Breeze TTS 2 from the four saved trooper voices and four Elite voices above. Elite takes use their chatter helmet filters.

- `agonal_t2_1.mp3`, `agonal_t2_2.mp3`, `agonal_t2_3.mp3`
- `agonal_t3_1.mp3`, `agonal_t3_2.mp3`, `agonal_t3_3.mp3`
- `agonal_t4_1.mp3`, `agonal_t4_2.mp3`, `agonal_t4_3.mp3`
- `agonal_t5_1.mp3`, `agonal_t5_2.mp3`, `agonal_t5_3.mp3`
- `agonal_el1_1.mp3`, `agonal_el1_2.mp3`, `agonal_el1_3.mp3`
- `agonal_el2_1.mp3`, `agonal_el2_2.mp3`, `agonal_el2_3.mp3`
- `agonal_el3_1.mp3`, `agonal_el3_2.mp3`, `agonal_el3_3.mp3`
- `agonal_el4_1.mp3`, `agonal_el4_2.mp3`, `agonal_el4_3.mp3`

**Soldier pain grunts** (2026-12-05): `public/audio/sfx/pain/`, 80 clips, short wordless pain sounds (grunt, oof, yelp, cut-off cry) in
the four soldier chatter voices, generated locally with Breeze TTS 2 in the saved voices `trooper1` to `trooper4` (above), from
interjection texts such as "Ugh!" and "Agh!". No third-party recording. Levelled by the game's own loudness meter, mono MP3 24 kHz 32 kbps
(`docs/notes/voices.md`, "Pain grunts"). Files: `pain_grunt_t2_1.mp3`, `pain_grunt_t2_2.mp3`, `pain_grunt_t2_3.mp3`, `pain_grunt_t2_4.mp3`, `pain_grunt_t2_5.mp3`, `pain_grunt_t3_1.mp3`, `pain_grunt_t3_2.mp3`, `pain_grunt_t3_3.mp3`, `pain_grunt_t3_4.mp3`, `pain_grunt_t3_5.mp3`, `pain_grunt_t4_1.mp3`, `pain_grunt_t4_2.mp3`, `pain_grunt_t4_3.mp3`, `pain_grunt_t4_4.mp3`, `pain_grunt_t4_5.mp3`, `pain_grunt_t5_1.mp3`, `pain_grunt_t5_2.mp3`, `pain_grunt_t5_3.mp3`, `pain_grunt_t5_4.mp3`, `pain_grunt_t5_5.mp3`, `pain_oof_t2_1.mp3`, `pain_oof_t2_2.mp3`, `pain_oof_t2_3.mp3`, `pain_oof_t2_4.mp3`, `pain_oof_t2_5.mp3`, `pain_oof_t3_1.mp3`, `pain_oof_t3_2.mp3`, `pain_oof_t3_3.mp3`, `pain_oof_t3_4.mp3`, `pain_oof_t3_5.mp3`, `pain_oof_t4_1.mp3`, `pain_oof_t4_2.mp3`, `pain_oof_t4_3.mp3`, `pain_oof_t4_4.mp3`, `pain_oof_t4_5.mp3`, `pain_oof_t5_1.mp3`, `pain_oof_t5_2.mp3`, `pain_oof_t5_3.mp3`, `pain_oof_t5_4.mp3`, `pain_oof_t5_5.mp3`, `pain_yelp_t2_1.mp3`, `pain_yelp_t2_2.mp3`, `pain_yelp_t2_3.mp3`, `pain_yelp_t2_4.mp3`, `pain_yelp_t2_5.mp3`, `pain_yelp_t3_1.mp3`, `pain_yelp_t3_2.mp3`, `pain_yelp_t3_3.mp3`, `pain_yelp_t3_4.mp3`, `pain_yelp_t3_5.mp3`, `pain_yelp_t4_1.mp3`, `pain_yelp_t4_2.mp3`, `pain_yelp_t4_3.mp3`, `pain_yelp_t4_4.mp3`, `pain_yelp_t4_5.mp3`, `pain_yelp_t5_1.mp3`, `pain_yelp_t5_2.mp3`, `pain_yelp_t5_3.mp3`, `pain_yelp_t5_4.mp3`, `pain_yelp_t5_5.mp3`, `pain_cut_t2_1.mp3`, `pain_cut_t2_2.mp3`, `pain_cut_t2_3.mp3`, `pain_cut_t2_4.mp3`, `pain_cut_t2_5.mp3`, `pain_cut_t3_1.mp3`, `pain_cut_t3_2.mp3`, `pain_cut_t3_3.mp3`, `pain_cut_t3_4.mp3`, `pain_cut_t3_5.mp3`, `pain_cut_t4_1.mp3`, `pain_cut_t4_2.mp3`, `pain_cut_t4_3.mp3`, `pain_cut_t4_4.mp3`, `pain_cut_t4_5.mp3`, `pain_cut_t5_1.mp3`, `pain_cut_t5_2.mp3`, `pain_cut_t5_3.mp3`, `pain_cut_t5_4.mp3`, `pain_cut_t5_5.mp3`.

## Licences

| Source | Licence | Terms | Read at |
|---|---|---|---|
| Kenney, Impact Sounds | CC0 1.0 | None. Credit given anyway | https://kenney.nl/assets/impact-sounds |
| SoundBible, marked Public Domain | Public domain, as stated by the site | None | The page of each sound, linked below |
| SoundBible, marked Attribution 3.0 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | **Credit the author wherever the game is distributed, and say the sound was changed** | The page of each sound, linked below |

SoundBible's own statement on commercial use, from https://soundbible.com/about.php: its free sounds can be used commercially
"if they are under the Creative Commons Attribution, or Public Domain License". Only those two licences were downloaded. Each page was
read first, and the script refused any other value. These are the uploaders' claims as the site records them. Nobody here can check who
really recorded each one.

Kenney's page was read directly. Its server answered a plain scripted request with 403, so the files came from a third party's CC0 port of the same pack:
`Boyquotes/kenney-impact-sounds-for-godot` at commit `999dd1684873f8b020a3aa5b26e713da21688924`
(https://github.com/Boyquotes/kenney-impact-sounds-for-godot, `addons/kenney impact sounds/`).

## How the files were changed

All of them. Each is cut from its source, resampled to change its pitch, in some cases layered with others as listed, high-passed, faded out,
levelled against the other variants of its id, trimmed to its transient, folded to mono and encoded at 44.1 kHz, 112 kbps MP3. The game then matches loudness at load.

## Files

All in `public/audio/sfx/gore/`.

| File | Made from | Author | Licence |
|---|---|---|---|
| `body_fall_concrete_1.mp3` | impact_soft_heavy_000.ogg + impact_punch_heavy_001.ogg + footstep_concrete_000.ogg | Kenney | CC0 1.0 |
| `body_fall_concrete_2.mp3` | impact_soft_heavy_001.ogg + impact_punch_heavy_002.ogg + footstep_concrete_001.ogg | Kenney | CC0 1.0 |
| `body_fall_concrete_3.mp3` | impact_soft_heavy_002.ogg + impact_punch_heavy_003.ogg + footstep_concrete_002.ogg | Kenney | CC0 1.0 |
| `body_fall_concrete_4.mp3` | impact_soft_heavy_003.ogg + impact_punch_heavy_004.ogg + footstep_concrete_003.ogg | Kenney | CC0 1.0 |
| `body_fall_concrete_5.mp3` | impact_soft_heavy_004.ogg + impact_punch_heavy_000.ogg + footstep_concrete_004.ogg | Kenney | CC0 1.0 |
| `body_fall_metal_1.mp3` | impact_soft_heavy_002.ogg + impact_plate_heavy_000.ogg + impact_metal_heavy_001.ogg | Kenney | CC0 1.0 |
| `body_fall_metal_2.mp3` | impact_soft_heavy_003.ogg + impact_plate_heavy_001.ogg + impact_metal_heavy_002.ogg | Kenney | CC0 1.0 |
| `body_fall_metal_3.mp3` | impact_soft_heavy_004.ogg + impact_plate_heavy_002.ogg + impact_metal_heavy_003.ogg | Kenney | CC0 1.0 |
| `body_fall_metal_4.mp3` | impact_soft_heavy_000.ogg + impact_plate_heavy_003.ogg + impact_metal_heavy_004.ogg | Kenney | CC0 1.0 |
| `body_fall_metal_5.mp3` | impact_soft_heavy_001.ogg + impact_plate_heavy_004.ogg + impact_metal_heavy_000.ogg | Kenney | CC0 1.0 |
| `limb_thud_1.mp3` | impact_soft_medium_000.ogg + impact_punch_medium_002.ogg | Kenney | CC0 1.0 |
| `limb_thud_2.mp3` | impact_soft_medium_001.ogg + impact_punch_medium_003.ogg | Kenney | CC0 1.0 |
| `limb_thud_3.mp3` | impact_soft_medium_002.ogg + impact_punch_medium_004.ogg | Kenney | CC0 1.0 |
| `limb_thud_4.mp3` | impact_soft_medium_003.ogg + impact_punch_medium_000.ogg | Kenney | CC0 1.0 |
| `limb_thud_5.mp3` | impact_soft_medium_004.ogg + impact_punch_medium_001.ogg | Kenney | CC0 1.0 |
| `head_thud_1.mp3` | impact_punch_heavy_002.ogg + impact_wood_heavy_000.ogg | Kenney | CC0 1.0 |
| `head_thud_2.mp3` | impact_punch_heavy_003.ogg + impact_wood_heavy_001.ogg | Kenney | CC0 1.0 |
| `head_thud_3.mp3` | impact_punch_heavy_004.ogg + impact_wood_heavy_002.ogg | Kenney | CC0 1.0 |
| `head_thud_4.mp3` | impact_punch_heavy_000.ogg + impact_wood_heavy_003.ogg | Kenney | CC0 1.0 |
| `wet_slap_1.mp3` | [1948-Slap](https://soundbible.com/1948-Slap.html) | SoundMaster13 | Public Domain |
| `wet_slap_2.mp3` | [2047-Banana-Slap](https://soundbible.com/2047-Banana-Slap.html) | AngryFlash | Public Domain |
| `wet_slap_3.mp3` | [1948-Slap](https://soundbible.com/1948-Slap.html) + [1733-Spit-Splat](https://soundbible.com/1733-Spit-Splat.html) | SoundMaster13, Mike Koenig | Public Domain, CC BY 3.0 |
| `wet_slap_4.mp3` | [2047-Banana-Slap](https://soundbible.com/2047-Banana-Slap.html) + impact_soft_medium_001.ogg | AngryFlash, Kenney | Public Domain, CC0 1.0 |
| `wet_slap_5.mp3` | [1079-Bir-Poop-Splat](https://soundbible.com/1079-Bir-Poop-Splat.html) | Mike Koenig | CC BY 3.0 |
| `organ_splat_1.mp3` | [1081-Splat-And-Squirt](https://soundbible.com/1081-Splat-And-Squirt.html) + impact_soft_medium_002.ogg | Mike Koenig, Kenney | CC BY 3.0, CC0 1.0 |
| `organ_splat_2.mp3` | [1097-Slime-Splash](https://soundbible.com/1097-Slime-Splash.html) + impact_soft_medium_003.ogg | Mike Koenig, Kenney | CC BY 3.0, CC0 1.0 |
| `organ_splat_3.mp3` | [1728-Spit-Splat-2](https://soundbible.com/1728-Spit-Splat-2.html) + impact_soft_medium_000.ogg | Mike Koenig, Kenney | CC BY 3.0, CC0 1.0 |
| `organ_splat_4.mp3` | [1079-Bir-Poop-Splat](https://soundbible.com/1079-Bir-Poop-Splat.html) + impact_soft_medium_004.ogg | Mike Koenig, Kenney | CC BY 3.0, CC0 1.0 |
| `organ_splat_5.mp3` | [1081-Splat-And-Squirt](https://soundbible.com/1081-Splat-And-Squirt.html) + [1733-Spit-Splat](https://soundbible.com/1733-Spit-Splat.html) | Mike Koenig | CC BY 3.0 |
| `flesh_slosh_1.mp3` | [1084-Slime](https://soundbible.com/1084-Slime.html) | Mike Koenig | CC BY 3.0 |
| `flesh_slosh_2.mp3` | [1084-Slime](https://soundbible.com/1084-Slime.html) | Mike Koenig | CC BY 3.0 |
| `flesh_slosh_3.mp3` | [1083-Slug-Crawling](https://soundbible.com/1083-Slug-Crawling.html) | Mike Koenig | CC BY 3.0 |
| `flesh_slosh_4.mp3` | [1083-Slug-Crawling](https://soundbible.com/1083-Slug-Crawling.html) | Mike Koenig | CC BY 3.0 |
| `wet_squelch_1.mp3` | [1097-Slime-Splash](https://soundbible.com/1097-Slime-Splash.html) | Mike Koenig | CC BY 3.0 |
| `wet_squelch_2.mp3` | [1055-Vampire-Bite](https://soundbible.com/1055-Vampire-Bite.html) | Mike Koenig | CC BY 3.0 |
| `wet_squelch_3.mp3` | [1081-Splat-And-Squirt](https://soundbible.com/1081-Splat-And-Squirt.html) | Mike Koenig | CC BY 3.0 |
| `wet_squelch_4.mp3` | [1084-Slime](https://soundbible.com/1084-Slime.html) | Mike Koenig | CC BY 3.0 |
| `bone_snap_1.mp3` | [1953-Neck-Snap](https://soundbible.com/1953-Neck-Snap.html) | Vladimir | Public Domain |
| `bone_snap_2.mp3` | [1953-Neck-Snap](https://soundbible.com/1953-Neck-Snap.html) | Vladimir | Public Domain |
| `bone_snap_3.mp3` | [1953-Neck-Snap](https://soundbible.com/1953-Neck-Snap.html) + [1394-Dragon-Bite](https://soundbible.com/1394-Dragon-Bite.html) | Vladimir, GregoryWeir | Public Domain |
| `bone_snap_4.mp3` | [1304-Taking-A-Bite](https://soundbible.com/1304-Taking-A-Bite.html) + [1953-Neck-Snap](https://soundbible.com/1953-Neck-Snap.html) | Mike Koenig, Vladimir | CC BY 3.0, Public Domain |
| `flesh_tear_1.mp3` | [1513-Chopping-Off-Limb](https://soundbible.com/1513-Chopping-Off-Limb.html) | Mike Koenig | CC BY 3.0 |
| `flesh_tear_2.mp3` | [1008-Decapitation](https://soundbible.com/1008-Decapitation.html) | Mike Koenig | CC BY 3.0 |
| `flesh_tear_3.mp3` | [1006-Decapitation-Head-Fall-Off](https://soundbible.com/1006-Decapitation-Head-Fall-Off.html) | Mike Koenig | CC BY 3.0 |
| `flesh_tear_4.mp3` | [1513-Chopping-Off-Limb](https://soundbible.com/1513-Chopping-Off-Limb.html) + [1055-Vampire-Bite](https://soundbible.com/1055-Vampire-Bite.html) | Mike Koenig | CC BY 3.0 |
| `blood_drip_1.mp3` | [1139-Water-Drop-Low](https://soundbible.com/1139-Water-Drop-Low.html) | Mike Koenig | CC BY 3.0 |
| `blood_drip_2.mp3` | [1232-Water-Drop-Sound-High](https://soundbible.com/1232-Water-Drop-Sound-High.html) | Mike Koenig | CC BY 3.0 |
| `blood_drip_3.mp3` | [1126-Water-Drop](https://soundbible.com/1126-Water-Drop.html) | Mike Koenig | CC BY 3.0 |
| `blood_drip_4.mp3` | [1139-Water-Drop-Low](https://soundbible.com/1139-Water-Drop-Low.html) | Mike Koenig | CC BY 3.0 |
| `blood_splatter_1.mp3` | [1733-Spit-Splat](https://soundbible.com/1733-Spit-Splat.html) | Mike Koenig | CC BY 3.0 |
| `blood_splatter_2.mp3` | [1460-Water-Splash](https://soundbible.com/1460-Water-Splash.html) | Mike Koenig | CC BY 3.0 |
| `blood_splatter_3.mp3` | [2100-Splash-Rock-In-Lake](https://soundbible.com/2100-Splash-Rock-In-Lake.html) | Ploor | Public Domain |
| `blood_splatter_4.mp3` | [1728-Spit-Splat-2](https://soundbible.com/1728-Spit-Splat-2.html) | Mike Koenig | CC BY 3.0 |
| `body_drag_1.mp3` | [1083-Slug-Crawling](https://soundbible.com/1083-Slug-Crawling.html) | Mike Koenig | CC BY 3.0 |
| `body_drag_2.mp3` | [1083-Slug-Crawling](https://soundbible.com/1083-Slug-Crawling.html) | Mike Koenig | CC BY 3.0 |
| `body_drag_3.mp3` | [1084-Slime](https://soundbible.com/1084-Slime.html) | Mike Koenig | CC BY 3.0 |

## Considered and not used

| Source | Why not |
|---|---|
| OpenGameArt | Its robots.txt disallows `Claude-Code` and other AI agents by name, and it refused the fetch tool. Not downloaded, though several CC0 packs there look right, such as "Deep Bone Crack/Break SFX" and "Squishing and Squashing". A person can fetch those by hand |
| Freesound | Downloads need a login, so it was skipped as instructed. The public preview files were not used either |
| Sonniss GDC bundles | The licence allows use in games with no credit, but forbids redistributing the raw sounds, and loose files served from `public/` come close. The bundles are also 7 GB or more, with no way to take one file |
| itch.io packs ("The Designer's Choice - GORE", "Free Gore Foley Sound Pack", FilmCow volumes) | Not paid, and may well suit. But itch.io's robots.txt disallows the download paths, so they need a person to fetch them and read each licence |
| Kenney, direct | The site answered a plain scripted request with 403, and no way round that was tried. The port above carries the same CC0 pack |
| Wikimedia Commons | Searched slowly through its API. Nearly every hit for these words is a spoken pronunciation, so nothing was taken |
| Better gunshots, explosions, ricochets | Nobody here can hear whether one clearly beats what exists, so none were added. The first game's samples are untouched |

## Jackal and Warthog audio

`jackal_engine_loop.wav`, `warthog_engine_loop.wav` and `warthog_burst_loop.wav` in `public/audio/sfx/vehicles`
combine five ElevenLabs Sound Generation takes with the game's own synthesizer. The mixes use pitch adjustment,
filtering, level matching and crossfaded loop points. Exported as 48 kHz mono PCM on 2026-12-16.

## Owner-supplied sounds

Approved and supplied by the owner from their own library. On 2026-11-07 the owner approved publishing them with the game, on its public site and in its public repo. The source and licence are still not recorded here.

| File | Source file | Author | Licence |
|---|---|---|---|
| `bullet_body_1.mp3` | Object_Break_Into_Body_02 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `bullet_body_2.mp3` | Projectile_Hit_On_Body_01 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `bullet_body_3.mp3` | Projectile_Hit_On_Body_02 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `bullet_body_4.mp3` | Projectile_Hit_On_Body_03 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `bullet_body_5.mp3` | Projectile_Hit_On_Body_04 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `bullet_body_6.mp3` | Projectile_Hit_On_Body_05 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sword_flesh_1.mp3` | Knife_Stab_With_Flesh_03 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sword_flesh_2.mp3` | Knife_Stab_With_Flesh_04 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sword_flesh_3.mp3` | Knife_Stab_With_Flesh_05 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `blood_spill_1.mp3` | Organ_Broken_01 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `blood_spill_2.mp3` | Organ_Broken_02 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `blood_spill_3.mp3` | Organ_Broken_03 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_1.mp3` | bullet_striking_metal_plate__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_2.mp3` | bullet_striking_metal_plate__3_ (2).mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_3.mp3` | metal_plate_hard_hit__1_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_4.mp3` | metal_plate_hard_hit__1_ (1).mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_5.mp3` | metal_plate_hard_hit__2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_6.mp3` | metal_plate_hard_hit__2_ (1).mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_7.mp3` | metal_plate_hard_hit__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_8.mp3` | metal_plate_hard_hit__3_ (1).mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_9.mp3` | metal_plate_hard_hit__4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_light_10.mp3` | metal_plate_hard_hit__4_ (1).mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_heavy_1.mp3` | metal_plate_crunching_from_explosion__1_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_heavy_2.mp3` | metal_plate_crunching_from_explosion__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_hit_heavy_3.mp3` | metal_plate_crunching_from_explosion__4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `aircraft_missile_fire.mp3` | aircraftFireMissile.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_destroyed_1.mp3` | crunchu_hard_vehicle_destroyed_massive_d_____1_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_destroyed_2.mp3` | crunchu_hard_vehicle_destroyed_massive_d_____2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_destroyed_3.mp3` | crunchu_hard_vehicle_destroyed_massive_d_____4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `veh_destroyed_4.mp3` | vehicle_destroyed_massive_destruction_ex_____2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `concrete_destroyed_1.mp3` | concrete_building_destroyed__1_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `concrete_destroyed_2.mp3` | concrete_building_destroyed__2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `concrete_destroyed_3.mp3` | concrete_building_destroyed__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `concrete_destroyed_4.mp3` | concrete_building_destroyed__4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `wood_destroyed_1.mp3` | wooden_building_destroyed__2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `wood_destroyed_2.mp3` | wooden_building_destroyed__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `wood_destroyed_3.mp3` | wooden_building_destroyed__4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `wood_crunch.mp3` | wood_crunch.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sheet_metal_destroyed_1.mp3` | sheet_metal_destroyed__2_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sheet_metal_destroyed_2.mp3` | sheet_metal_destroyed__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `sheet_metal_destroyed_3.mp3` | sheet_metal_destroyed__4_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `metal_plate_destroyed_1.mp3` | metal_plate_destroyed__1_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `metal_plate_destroyed_2.mp3` | metal_plate_destroyed__3_.mp3 | Supplied by the owner | Not recorded; publishing approved by the owner |
| `kick_kill.mp3` | kickKill.mp3 (2026-12-06), mixed down to mono, levelled, start kept | The owner's own | The owner's own sound |
| `kick_kill_grunt_1.mp3`, `kick_kill_grunt_2.mp3` | kickKill Grunt.mp3, kickKill Grunt2.mp3 (2026-12-06), mixed down to mono, levelled, start kept | The owner's own | The owner's own sound |
| `knee_first_hit.mp3` | firstHit.wav (2026-12-06), mixed down to mono 44.1 kHz 160 kbit/s, levelled below clipping, start kept | The owner's own | The owner's own sound |
| `knee_slowmo_undo.mp3` | slowmoUndo.wav (2026-12-06), mixed down to mono 44.1 kHz 160 kbit/s, levelled below clipping, start kept | The owner's own | The owner's own sound |
| `ninja_teleport.mp3` | ninja_teleport.mp3 (2026-12-07), owner-supplied mono 44.1 kHz 160 kbit/s MP3 (2.38 s), trimmed 0.66 s from the original with a 5 ms fade-in so the hit lands at 0.10 s (`keepStart: true`), levelled by the game's loudness meter (`KNEE_BEAT_LEVEL.blink = 0.85`) | The owner's own | The owner's own sound |

## The Shear's shot (AI-generated)

`shear_shot.mp3`, `shear_action_1.mp3`, `shear_action_2.mp3`, `shear_action_3.mp3` and `shear_settle.mp3` in `public/audio/sfx/guns` (2026-12-27) are layered from recordings generated with OpenAI Sound through the owner's
ChatGPT plan. The shot, chosen by the owner, replaces his own `ShearShot.wav`. No third-party audio is in them.

## The Bodkin's shot (AI-generated)

`bodkin_dart_shot.mp3` in `public/audio/sfx/guns` (2026-12-28) is layered from recordings generated with OpenAI Sound through the owner's
ChatGPT plan. No third-party audio is in it.

## Burn sounds (owner-supplied, 2026-12-02)

Fire loops and the voices of burning men for gore overhaul 2 (stages 3d and 3e), supplied by the owner from their own library as
WAV inside `.mp3` files (40 kHz stereo). Copied, not moved; the copies are in `tools/out/gore2/burn-sounds-src/` and
`burn-voices-src/`. In `public/audio/sfx/burn/`: lead-in cut, loops cut to their steady part and crossfaded into themselves,
voices mixed to mono, takes of one id levelled alike, peaks at -1 dB, 160 kbit/s (docs/notes/audio.md, "Burning"). Source and
licence not recorded. They went on the public site with the 2026-12-02 push of every open thread, on the owner's
"push them all together"; the owner has not approved them by name, as was done for the table above.

| File | Source file | Author | Licence |
|---|---|---|---|
| `wp_sizzle_loop_1.mp3` | thermite_sizzling_1.mp3 | Supplied by the owner | Not recorded |
| `wp_sizzle_loop_2.mp3` | thermite_sizzling_2.mp3 | Supplied by the owner | Not recorded |
| `wp_sizzle_loop_3.mp3` | thermite_sizzling_4.mp3 | Supplied by the owner | Not recorded |
| `napalm_burning_loop.mp3` | napalm_burning_1.mp3 | Supplied by the owner | Not recorded |
| `fire_burning_loop.mp3` | fire_burning_3.mp3 | Supplied by the owner | Not recorded |
| `flesh_burning_loop_1.mp3` | burning_flesh_3.mp3 | Supplied by the owner | Not recorded |
| `flesh_burning_loop_2.mp3` | burning_flesh_4.mp3 | Supplied by the owner | Not recorded |
| `burn_scream_1.mp3` | screaming_on_fire_1.mp3 | Supplied by the owner | Not recorded |
| `burn_scream_2.mp3` | screaming_on_fire_2.mp3 | Supplied by the owner | Not recorded |
| `burn_scream_3.mp3` | screaming_on_fire_3.mp3 | Supplied by the owner | Not recorded |
| `burn_moan_1.mp3` | sad_screams_moaning_1.mp3 | Supplied by the owner | Not recorded |
| `burn_moan_2.mp3` | sad_screams_moaning_2.mp3 | Supplied by the owner | Not recorded |
| `burn_moan_3.mp3` | sad_screams_moaning_3.mp3 | Supplied by the owner | Not recorded |
| `burn_moan_4.mp3` | sad_screams_moaning_4.mp3 | Supplied by the owner | Not recorded |
| `burn_death_1.mp3` | screaming_gurgling_dying_2.mp3 | Supplied by the owner | Not recorded |
| `burn_death_2.mp3` | screaming_gurgling_dying_3.mp3 | Supplied by the owner | Not recorded |
| `burn_death_3.mp3` | screaming_gurgling_dying_4.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_1.mp3` | sobbing_dying_1.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_2.mp3` | sobbing_dying_1b.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_3.mp3` | sobbing_dying_2.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_4.mp3` | sobbing_dying_3.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_5.mp3` | sobbing_dying_3b.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_6.mp3` | sobbing_dying_4.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_7.mp3` | gurgling_dying_1.mp3 | Supplied by the owner | Not recorded |
| `burn_sob_8.mp3` | gurgling_dying_3.mp3 | Supplied by the owner | Not recorded |

## Locally generated loose-ragdoll pack

Generated locally with `moss-soundeffect-v2` (mastered, loop-crossfaded, and vetted via `earshot`) for the HL2/GMod-style loose ragdoll sound system (`public/audio/sfx/ragdoll/`).

| File | Category | Generator | Licence |
|---|---|---|---|
| `ragdoll_scrape_concrete_loop_1.mp3` | `ragdoll_scrape_concrete_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_scrape_concrete_loop_2.mp3` | `ragdoll_scrape_concrete_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_scrape_metal_loop_1.mp3` | `ragdoll_scrape_metal_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_scrape_metal_loop_2.mp3` | `ragdoll_scrape_metal_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_scrape_dirt_loop.mp3` | `ragdoll_scrape_dirt_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_scrape_wet_loop.mp3` | `ragdoll_scrape_wet_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_scrape_loop.mp3` | `mech_ragdoll_scrape_loop` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_soft_1.mp3` | `ragdoll_impact_soft` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_soft_2.mp3` | `ragdoll_impact_soft` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_soft_3.mp3` | `ragdoll_impact_soft` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_soft_4.mp3` | `ragdoll_impact_soft` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_soft_5.mp3` | `ragdoll_impact_soft` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_hard_1.mp3` | `ragdoll_impact_hard` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_hard_2.mp3` | `ragdoll_impact_hard` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_hard_3.mp3` | `ragdoll_impact_hard` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_hard_4.mp3` | `ragdoll_impact_hard` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_dirt_1.mp3` | `ragdoll_impact_dirt` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_dirt_2.mp3` | `ragdoll_impact_dirt` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_dirt_3.mp3` | `ragdoll_impact_dirt` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_dirt_4.mp3` | `ragdoll_impact_dirt` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_flesh_1.mp3` | `ragdoll_impact_flesh` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_flesh_2.mp3` | `ragdoll_impact_flesh` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_flesh_3.mp3` | `ragdoll_impact_flesh` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_flesh_4.mp3` | `ragdoll_impact_flesh` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_glass_1.mp3` | `ragdoll_impact_glass` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_glass_2.mp3` | `ragdoll_impact_glass` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_impact_glass_3.mp3` | `ragdoll_impact_glass` | Local (`moss-soundeffect-v2`) | Project original |
| `limb_thud_metal_1.mp3` | `limb_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `limb_thud_metal_2.mp3` | `limb_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `limb_thud_metal_3.mp3` | `limb_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `limb_thud_metal_4.mp3` | `limb_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `head_thud_metal_1.mp3` | `head_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `head_thud_metal_2.mp3` | `head_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `head_thud_metal_3.mp3` | `head_thud_metal` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_rustle_1.mp3` | `ragdoll_rustle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_rustle_2.mp3` | `ragdoll_rustle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_rustle_3.mp3` | `ragdoll_rustle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_rustle_4.mp3` | `ragdoll_rustle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_rustle_5.mp3` | `ragdoll_rustle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_gear_rattle_1.mp3` | `ragdoll_gear_rattle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_gear_rattle_2.mp3` | `ragdoll_gear_rattle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_gear_rattle_3.mp3` | `ragdoll_gear_rattle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_gear_rattle_4.mp3` | `ragdoll_gear_rattle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_gear_rattle_5.mp3` | `ragdoll_gear_rattle` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_armor_thud_1.mp3` | `ragdoll_armor_thud` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_armor_thud_2.mp3` | `ragdoll_armor_thud` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_armor_thud_3.mp3` | `ragdoll_armor_thud` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_armor_thud_4.mp3` | `ragdoll_armor_thud` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_joint_crack_1.mp3` | `ragdoll_joint_crack` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_joint_crack_2.mp3` | `ragdoll_joint_crack` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_joint_crack_3.mp3` | `ragdoll_joint_crack` | Local (`moss-soundeffect-v2`) | Project original |
| `ragdoll_joint_crack_4.mp3` | `ragdoll_joint_crack` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_impact_1.mp3` | `mech_ragdoll_impact` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_impact_2.mp3` | `mech_ragdoll_impact` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_impact_3.mp3` | `mech_ragdoll_impact` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_impact_4.mp3` | `mech_ragdoll_impact` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_impact_5.mp3` | `mech_ragdoll_impact` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_bump_1.mp3` | `mech_ragdoll_bump` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_bump_2.mp3` | `mech_ragdoll_bump` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_bump_3.mp3` | `mech_ragdoll_bump` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_bump_4.mp3` | `mech_ragdoll_bump` | Local (`moss-soundeffect-v2`) | Project original |
| `mech_ragdoll_bump_5.mp3` | `mech_ragdoll_bump` | Local (`moss-soundeffect-v2`) | Project original |

## Owner's high-velocity ragdoll impacts

Supplied by the owner on 2026-12-02 for a body flung into the floor or a wall (`ragdoll_slam_heavy`, `ragdoll_bone_break`,
`public/audio/sfx/ragdoll/`). Each was 16-bit PCM WAV inside an `.mp3` name (40 kHz stereo, 44.1 kHz for two); mixed to mono at 44.1 kHz,
the silent lead-in cut under a 2 ms fade-in, cut 80 ms after the tail falls 40 dB under its peak with a fade-out, levelled to loudness
0.205 (peaks under -1 dB), 160 kbit/s.

| File | Owner's recording | Source | Licence |
|---|---|---|---|
| `ragdoll_slam_heavy_1.mp3` | crunchy_beefy_body_slamming_into_floor (1) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_slam_heavy_2.mp3` | crunchy_beefy_body_slamming_into_floor (3) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_slam_heavy_3.mp3` | crunchy_beefy_body_slamming_into_floor (4) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_slam_heavy_4.mp3` | punch_hard (3) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_slam_heavy_5.mp3` | punch_hard (4) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_1.mp3` | punch_hard_bone_popping (1) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_2.mp3` | punch_hard_bone_popping (2) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_3.mp3` | punch_hard_bone_popping (3) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_4.mp3` | punch_hard_bone_popping (4) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_5.mp3` | bones_crackling (1) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_6.mp3` | bonecracking_punch_through_clothes (2) | Supplied by the owner | Not recorded; publishing approved by the owner |
| `ragdoll_bone_break_7.mp3` | bonecracking_punch_through_clothes (4) | Supplied by the owner | Not recorded; publishing approved by the owner |

## Furrow rifle audio

`furrow_shot.mp3` was supplied by the owner on 2026-12-04 (`furrowShot.wav`; 44.1 kHz 16-bit stereo WAV, right channel taken to
mono to preserve highs without stereo-sum cancellation, trimmed at 2.35 s with a 0.25 s tail fade-out, 160 kbit/s MP3).

The nine handling, reload, and bayonet foley files (`furrow_bolt_open.mp3`, `furrow_bolt_close.mp3`, `furrow_clip_seat.mp3`,
`furrow_clip_strip.mp3`, `furrow_clip_ping.mp3`, `furrow_round_in.mp3`, `furrow_draw.mp3`, `furrow_bayonet_ready.mp3`,
`furrow_bayonet_stab.mp3`) were generated on 2026-12-04 via the owner's ElevenLabs Sound Generation API account, trimmed of dead
air, peak-normalised, mixed to mono, and encoded at 44.1 kHz 160 kbit/s MP3 in `public/audio/sfx/guns/`.

| File | Source | Licence |
|---|---|---|
| `furrow_shot.mp3` | Owner's `furrowShot.wav` | Publishing approved by the owner |
| `furrow_bolt_open.mp3`, `furrow_bolt_close.mp3`, `furrow_clip_seat.mp3`, `furrow_clip_strip.mp3`, `furrow_clip_ping.mp3`, `furrow_round_in.mp3`, `furrow_draw.mp3`, `furrow_bayonet_ready.mp3`, `furrow_bayonet_stab.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |

## Execution audio

The owner supplied `neck_crack__1_.mp3` for Corkscrew on 2026-12-12. The file contains stereo 44.1 kHz 16-bit PCM
WAV audio, preserved byte for byte in `public/audio/sfx/exec/exec_corkscrew_crack.wav`.

The twenty-eight close-up execution foley files in `public/audio/sfx/exec/` (`exec_knife_stab_1.mp3`, `exec_knife_stab_2.mp3`,
`exec_knife_twist_1.mp3`, `exec_knife_twist_2.mp3`, `exec_knife_rip_1.mp3`, `exec_knife_rip_2.mp3`, `stomp_crunch_1.mp3`,
`stomp_crunch_2.mp3`, `stomp_sub_1.mp3`, `stomp_sub_2.mp3`, `stomp_splat_1.mp3`, `stomp_splat_2.mp3`, `exec_neck_snap_1.mp3`,
`exec_neck_snap_2.mp3`, `exec_head_strain_1.mp3`, `exec_head_pop_1.mp3`, `exec_head_pop_2.mp3`, `exec_head_rip_1.mp3`,
`exec_head_rip_2.mp3`, `exec_bleed_gush_1.mp3`, `exec_bleed_gush_2.mp3`, `exec_skull_puncture_1.mp3`,
`exec_skull_puncture_2.mp3`, `exec_stab_grunt_1.mp3`, `exec_stab_grunt_2.mp3`, `exec_stab_grunt_3.mp3`, `stomp_snap_1.mp3`, `stomp_snap_2.mp3`) were generated on
2026-12-05 via the owner's ElevenLabs Sound Generation v2 API account, onset-trimmed (`<= 8 ms`), tail-faded, peak-normalised,
mixed to mono, and encoded at 44.1 kHz 160 kbit/s MP3. Twelve additional behind-the-back knife takedown files
(`exec_takedown_grunt_1..2.mp3`, `exec_takedown_gasp_1..2.mp3`, `exec_takedown_slit_1..2.mp3`, `exec_takedown_stab_1..2.mp3`,
`exec_takedown_pull_1..2.mp3`, `exec_takedown_gurgle_1..2.mp3`) were generated the same day via the owner's ElevenLabs Sound
Generation v2 account, levelled to match the existing pack with original starts preserved untouched, 20 ms tail fade-out, mixed
to mono, and encoded at 44.1 kHz 160 kbit/s MP3.

| File | Source | Licence |
|---|---|---|
| `exec_knife_stab_1.mp3`, `exec_knife_stab_2.mp3`, `exec_knife_twist_1.mp3`, `exec_knife_twist_2.mp3`, `exec_knife_rip_1.mp3`, `exec_knife_rip_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `stomp_crunch_1.mp3`, `stomp_crunch_2.mp3`, `stomp_sub_1.mp3`, `stomp_sub_2.mp3`, `stomp_splat_1.mp3`, `stomp_splat_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `stomp_snap_1.mp3`, `stomp_snap_2.mp3` (the pass-1 takes of `exec_neck_snap_1.mp3`, `exec_neck_snap_2.mp3`, reused byte for byte) | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `exec_elite_grind.mp3`, `exec_elite_drag.mp3`, `exec_elite_tear.mp3`, `exec_elite_drop.mp3` (grounded Elite executions, 2026-12-27) | OpenAI Sound, the owner's ChatGPT plan | Generated for this game; no third-party recording |
| `exec_elite_dent.mp3`, `exec_elite_split.mp3`, `exec_elite_buckle.mp3`, `exec_elite_wreck.mp3`, `exec_elite_clasp.mp3`, `exec_elite_haul.mp3`, `exec_elite_shift.mp3`, `exec_elite_strain.mp3`, `exec_elite_splat.mp3` (grounded Elite armour and boot, 2026-12-27) | OpenAI Sound and game foley already credited here | Generated for this game |
| `exec_elite_smash_1.mp3`, `exec_elite_smash_2.mp3`, `exec_elite_smash_3.mp3`, `exec_elite_smash_4.mp3`, `exec_elite_skull.mp3`, `exec_elite_stomp_1.mp3`, `exec_elite_stomp_2.mp3`, `exec_elite_chest.mp3`, `exec_elite_winded.mp3`, `exec_elite_stretch.mp3`, `exec_elite_spine.mp3`, `exec_elite_effort.mp3`, `exec_elite_crush.mp3`, `exec_elite_ground.mp3`, `exec_elite_whoosh.mp3` (third pass, 2026-12-27) | OpenAI Sound, the owner's ChatGPT plan, mixed with foley already credited here | Generated for this game |
| `exec_neck_snap_1.mp3`, `exec_neck_snap_2.mp3`, `exec_head_strain_1.mp3`, `exec_head_pop_1.mp3`, `exec_head_pop_2.mp3`, `exec_head_rip_1.mp3`, `exec_head_rip_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `exec_bleed_gush_1.mp3`, `exec_bleed_gush_2.mp3`, `exec_skull_puncture_1.mp3`, `exec_skull_puncture_2.mp3`, `exec_stab_grunt_1.mp3`, `exec_stab_grunt_2.mp3`, `exec_stab_grunt_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `exec_chop_break_1.mp3`, `exec_chop_break_2.mp3`, `exec_elbow_snap_1.mp3`, `exec_elbow_snap_2.mp3`, `exec_skull_through_1.mp3`, `exec_skull_through_2.mp3` (the bone spear execution, 2026-12-05) | Owner's ElevenLabs Sound Generation account | Generated for the game by the build agent with the owner's approval (`tools/audio/bone-spear-sfx.py` holds the prompts); no third-party recording |

### Bone spear execution layers (owner, 2026-12-06)

Supplied by the owner on 2026-12-06, made by the owner in Ableton, for the bone spear execution (`boneSpear.ts`). Mono 44.1 kHz
160 kbit/s, the start of every file untouched; levelled by the game's loudness meter. Layered over the ElevenLabs
`exec_chop_break`, `exec_elbow_snap` and `exec_skull_through` and the game's own sounds.

| File | Owner's recording | Source | Licence |
|---|---|---|---|
| `exec_spear_grab.mp3` | grabWrist.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_pull.mp3` | pullARM.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_chop1_woosh.mp3` | handchop1 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_chop1_impact.mp3` | chop1ImpactLayer.wav | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_upper_break.mp3` | upperArmBreak.wav | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_upper_scream.mp3` | upperArmScream.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_chop2_woosh.mp3` | chop2Woosh.wav | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_elbow_break.mp3` | elbowBreak.wav | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_elbow_scream.mp3` | elbowBreakScream.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_face_woosh.mp3` | wooshBeforeFaceStab.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_ram_impact.mp3` | armSpearedThruHeadImpactLayer.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_face_burst.mp3` | faceExplosionLayer.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_spear_gurgle.mp3` | bloodyGurgle.mp3 | Made and supplied by the owner | The owner's own; publishing approved by the owner |
| `exec_takedown_grunt_1.mp3`, `exec_takedown_grunt_2.mp3`, `exec_takedown_gasp_1.mp3`, `exec_takedown_gasp_2.mp3`, `exec_takedown_slit_1.mp3`, `exec_takedown_slit_2.mp3` | Owner's ElevenLabs Sound Generation v2 account (2026-12-05; starts preserved untouched, 20 ms tail fade, levelled mono 44.1 kHz 160 kbit/s MP3) | Generated by the owner; no third-party recording |
| `exec_takedown_stab_1.mp3`, `exec_takedown_stab_2.mp3`, `exec_takedown_pull_1.mp3`, `exec_takedown_pull_2.mp3`, `exec_takedown_gurgle_1.mp3`, `exec_takedown_gurgle_2.mp3` | Owner's ElevenLabs Sound Generation v2 account (2026-12-05; starts preserved untouched, 20 ms tail fade, levelled mono 44.1 kHz 160 kbit/s MP3) | Generated by the owner; no third-party recording |

## Katana audio

The 99 katana sound files in `public/audio/sfx/katana/` were generated via the owner's ElevenLabs Sound
Generation account (Pass 1/2 swings + Pass 3 reference-styled layered moment overhaul, `docs/proposals/katana-sound.md`, plus owner-supplied sounds and directional heavy-charge cues): mono
44.1 kHz 160 kbit/s MP3, nothing cut from the start, level-matched within multi-take packs. `katana_energy_hum.mp3` is the hum
take with its last 150 ms crossfaded into its head, so it loops. No third-party reference recordings are shipped.

| File | Source | Licence |
|---|---|---|
| `katana_behead_owner_2.mp3` | The owner's own sound (`beheadKatana.mp3`), supplied 2026-12-06 for every katana beheading (replaced their earlier pick, `katana_behead_owner.mp3`, the same day); mixed to mono, 4 dB lower so the mono mix does not peak over full scale, encoded at 44.1 kHz 160 kbit/s, nothing trimmed, filtered or faded | The owner's own |
| `katana_boost_slash_1.mp3` | The owner's own sound (`supersonic_speed_blast__3_.mp3`), supplied 2026-12-10 for the sheathed katana Jump-Jet Boost Slash; mixed to mono, 95 ms dead leading silence trimmed, trailing silence faded at 2.50 s, encoded at 44.1 kHz 160 kbit/s | The owner's own |
| `katana_cleave_land_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_cleave_land_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_cleave_swing_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_dash_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_dash_slash_1.mp3` | The owner's own sound (`ninja_dash_raw.mp3`), supplied 2026-12-07 for the sheathed katana dash slash; mixed to mono, +4.5 dB, encoded at 44.1 kHz 160 kbit/s, start untouched | The owner's own |
| `katana_deflect_block_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_deflect_block_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_deflect_block_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_deflect_block_4.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_deflect_parry_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_deflect_parry_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_draw_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_draw_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_energy_hum.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_energy_ignite_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_energy_sear_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_energy_sear_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_energy_swing_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_energy_swing_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_exec_blood_shake_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_exec_blood_shake_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_exec_draw_quiet_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_exec_draw_quiet_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_exec_stab_twist_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_exec_stab_twist_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_flesh_hit_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_flesh_hit_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_flesh_hit_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_flesh_hit_4.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_guard_raise_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_guard_raise_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_heavy_charge_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_charge_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_charge_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_ready_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_ready_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_ready_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_release_charged_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_release_charged_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_heavy_release_charged_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_hit_armor_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_armor_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_armor_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_machine_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_machine_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_machine_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_wall_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_wall_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_hit_wall_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_perfect_parry.mp3` | The owner's own sound (`perfectParry.wav`, 3.26 s), supplied 2026-12-06 for the katana's click-in-guard parry; mixed to mono, +5.0 dB gain, encoded at 44.1 kHz 160 kbit/s, nothing trimmed or filtered | The owner's own |
| `katana_sever_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_sever_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_sever_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_sheath_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_sheath_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_shing_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slash_charged_hit_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_charged_hit_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_charged_hit_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_charged_hit_4.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_heavy_hit_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_heavy_hit_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_heavy_hit_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_heavy_hit_4.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_light_hit_1.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_light_hit_2.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_light_hit_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slash_light_hit_4.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `katana_slice_half_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slice_half_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slice_half_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slice_kill_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slice_kill_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_slice_kill_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_stab_owner_1.mp3`, `katana_stab_owner_2.mp3`, `katana_stab_owner_3.mp3` | The owner's own sounds (`stab1.mp3` to `stab3.mp3`), supplied 2026-12-06 for the katana's stab (replaced the generated `katana_stab_1..3`); mixed to mono and encoded at 44.1 kHz 160 kbit/s, nothing trimmed, filtered or faded | The owner's own |
| `katana_stab_hit_owner_1.mp3`, `katana_stab_hit_owner_2.mp3`, `katana_stab_hit_owner_3.mp3`, `katana_stab_hit_owner_4.mp3`, `katana_stab_hit_owner_5.mp3` | The owner's own sounds (`heavy_beefy_chop_through_flesh` 1 to 4 and `chop_flesh` 1, WAV inside `.mp3`), supplied 2026-12-06 for a katana stab landing in a body (`katana_stab_hit`); mixed to mono and encoded at 44.1 kHz 160 kbit/s, nothing trimmed, filtered or faded | The owner's own |
| `katana_slice_spray_1.mp3` | The owner's own sound (`blood_spray_hiss__3_.mp3`), supplied 2026-12-06 for pre-separation arterial blood spray hiss; mixed to mono 44.1 kHz 96 kbit/s MP3 with leading/trailing dead silence trimmed | The owner's own |
| `katana_stab_rip_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_stab_rip_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 3) | Generated by the owner; no third-party recording |
| `katana_swing_heavy_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_heavy_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_heavy_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_light_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_light_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_light_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_swing_light_4.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_tornado_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_wave_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_whoosh_low_1.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_whoosh_low_2.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |
| `katana_whoosh_low_3.mp3` | Owner's ElevenLabs Sound Generation account (Pass 2) | Generated by the owner; no third-party recording |

## Bullet strikes on cover (`public/audio/sfx/impacts`)

Generated with ElevenLabs Sound Generation under the owner's account on 2026-12-19.
The 28 packs each contain four takes, edited for attack, tone and level and encoded as mono 44.1 kHz MP3 at 160 kbit/s.

- `impact_light_concrete_1.mp3`, `impact_light_concrete_2.mp3`, `impact_light_concrete_3.mp3`, `impact_light_concrete_4.mp3`
- `impact_light_metal_1.mp3`, `impact_light_metal_2.mp3`, `impact_light_metal_3.mp3`, `impact_light_metal_4.mp3`
- `impact_light_grate_1.mp3`, `impact_light_grate_2.mp3`, `impact_light_grate_3.mp3`, `impact_light_grate_4.mp3`
- `impact_light_glass_1.mp3`, `impact_light_glass_2.mp3`, `impact_light_glass_3.mp3`, `impact_light_glass_4.mp3`
- `impact_light_wood_1.mp3`, `impact_light_wood_2.mp3`, `impact_light_wood_3.mp3`, `impact_light_wood_4.mp3`
- `impact_light_dirt_1.mp3`, `impact_light_dirt_2.mp3`, `impact_light_dirt_3.mp3`, `impact_light_dirt_4.mp3`
- `impact_light_armor_1.mp3`, `impact_light_armor_2.mp3`, `impact_light_armor_3.mp3`, `impact_light_armor_4.mp3`
- `impact_rifle_concrete_1.mp3`, `impact_rifle_concrete_2.mp3`, `impact_rifle_concrete_3.mp3`, `impact_rifle_concrete_4.mp3`
- `impact_rifle_metal_1.mp3`, `impact_rifle_metal_2.mp3`, `impact_rifle_metal_3.mp3`, `impact_rifle_metal_4.mp3`
- `impact_rifle_grate_1.mp3`, `impact_rifle_grate_2.mp3`, `impact_rifle_grate_3.mp3`, `impact_rifle_grate_4.mp3`
- `impact_rifle_glass_1.mp3`, `impact_rifle_glass_2.mp3`, `impact_rifle_glass_3.mp3`, `impact_rifle_glass_4.mp3`
- `impact_rifle_wood_1.mp3`, `impact_rifle_wood_2.mp3`, `impact_rifle_wood_3.mp3`, `impact_rifle_wood_4.mp3`
- `impact_rifle_dirt_1.mp3`, `impact_rifle_dirt_2.mp3`, `impact_rifle_dirt_3.mp3`, `impact_rifle_dirt_4.mp3`
- `impact_rifle_armor_1.mp3`, `impact_rifle_armor_2.mp3`, `impact_rifle_armor_3.mp3`, `impact_rifle_armor_4.mp3`
- `impact_heavy_concrete_1.mp3`, `impact_heavy_concrete_2.mp3`, `impact_heavy_concrete_3.mp3`, `impact_heavy_concrete_4.mp3`
- `impact_heavy_metal_1.mp3`, `impact_heavy_metal_2.mp3`, `impact_heavy_metal_3.mp3`, `impact_heavy_metal_4.mp3`
- `impact_heavy_grate_1.mp3`, `impact_heavy_grate_2.mp3`, `impact_heavy_grate_3.mp3`, `impact_heavy_grate_4.mp3`
- `impact_heavy_glass_1.mp3`, `impact_heavy_glass_2.mp3`, `impact_heavy_glass_3.mp3`, `impact_heavy_glass_4.mp3`
- `impact_heavy_wood_1.mp3`, `impact_heavy_wood_2.mp3`, `impact_heavy_wood_3.mp3`, `impact_heavy_wood_4.mp3`
- `impact_heavy_dirt_1.mp3`, `impact_heavy_dirt_2.mp3`, `impact_heavy_dirt_3.mp3`, `impact_heavy_dirt_4.mp3`
- `impact_heavy_armor_1.mp3`, `impact_heavy_armor_2.mp3`, `impact_heavy_armor_3.mp3`, `impact_heavy_armor_4.mp3`
- `impact_buck_concrete_1.mp3`, `impact_buck_concrete_2.mp3`, `impact_buck_concrete_3.mp3`, `impact_buck_concrete_4.mp3`
- `impact_buck_metal_1.mp3`, `impact_buck_metal_2.mp3`, `impact_buck_metal_3.mp3`, `impact_buck_metal_4.mp3`
- `impact_buck_grate_1.mp3`, `impact_buck_grate_2.mp3`, `impact_buck_grate_3.mp3`, `impact_buck_grate_4.mp3`
- `impact_buck_glass_1.mp3`, `impact_buck_glass_2.mp3`, `impact_buck_glass_3.mp3`, `impact_buck_glass_4.mp3`
- `impact_buck_wood_1.mp3`, `impact_buck_wood_2.mp3`, `impact_buck_wood_3.mp3`, `impact_buck_wood_4.mp3`
- `impact_buck_dirt_1.mp3`, `impact_buck_dirt_2.mp3`, `impact_buck_dirt_3.mp3`, `impact_buck_dirt_4.mp3`
- `impact_buck_armor_1.mp3`, `impact_buck_armor_2.mp3`, `impact_buck_armor_3.mp3`, `impact_buck_armor_4.mp3`

## AUGER 20 mm surface impact sounds (`public/audio/sfx/auger`)

Generated via ElevenLabs Sound Generation under the owner's account (2026-12-10), mixed to mono 44.1 kHz 160 kbit/s MP3:

| File | Source | Licence |
|---|---|---|
| `auger_impact_concrete_1.mp3`, `auger_impact_concrete_2.mp3`, `auger_impact_concrete_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `auger_impact_metal_1.mp3`, `auger_impact_metal_2.mp3`, `auger_impact_metal_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `auger_impact_armor_1.mp3`, `auger_impact_armor_2.mp3`, `auger_impact_armor_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `auger_impact_dirt_1.mp3`, `auger_impact_dirt_2.mp3`, `auger_impact_dirt_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `auger_impact_flesh_1.mp3`, `auger_impact_flesh_2.mp3`, `auger_impact_flesh_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |
| `auger_impact_glass_1.mp3`, `auger_impact_glass_2.mp3`, `auger_impact_glass_3.mp3` | Owner's ElevenLabs Sound Generation account | Generated by the owner; no third-party recording |

### Frame sound effects

The owner’s ElevenLabs Sound Generation account supplied sixteen Frame sound effects.
The source takes are `arc.mp3`, `blade.mp3`, `hydraulics.mp3`, `idle.mp3`, `plate.mp3`, `ram.mp3`,
`turbine.mp3`, `valve.mp3`, `roundhouse.mp3`, `knuckle.mp3`, `breaker.mp3`, `shear.mp3`,
`monitor.mp3`, `raster.mp3`, `spool.mp3` and `link.mp3` in `tools/audio/frame`.
The offline mix script `tools/audio/frame_sounds.py`
combines these with existing OP2 vehicle, industrial, office, impact, weapon, burn, katana and TIAMAT
effects. It lists every contributing source by file. The shipped files in `public/audio/sfx/frame` are

- `monitor.mp3`, `spool.mp3`, `link.mp3`
- `armor_1.mp3`, `armor_2.mp3`, `armor_3.mp3`, `blade_1.mp3`, `blade_2.mp3`
- `blade_3.mp3`, `blade_loop.wav`, `boost.mp3`, `boot.mp3`, `cleave.mp3`
- `coast.mp3`, `core_loop.wav`, `crush.mp3`, `dive.mp3`, `eject.mp3`
- `impale.mp3`, `land_1.mp3`, `land_2.mp3`, `land_3.mp3`, `latch.mp3`
- `lock.mp3`, `punch_1.mp3`, `punch_2.mp3`, `punch_3.mp3`, `ready.mp3`
- `servo_loop.wav`, `slice_1.mp3`, `slice_2.mp3`, `slice_3.mp3`, `step_1.mp3`
- `step_2.mp3`, `step_3.mp3`, `step_4.mp3`, `step_5.mp3`, `stomp.mp3`
- `thrust_loop.wav`, `vent.mp3`
- `roundhouse.mp3`, `knuckle.mp3`, `breaker.mp3`, `shear.mp3`

## The Commander's second version (2026-12-27)

His lines in `public/audio/voice` (every `cmd.*` clip, the orders and last words on 2026-12-30, and his side of `intercept.*`) were generated with
ElevenLabs text to speech on the owner's account, in the owner's own saved voice. His men's replies and the `radio.marker.*` and
`radio.jammer.*` calls in `public/audio/chatter` were generated locally with Breeze TTS 2.
