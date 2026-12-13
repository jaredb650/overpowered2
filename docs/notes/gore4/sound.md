# 9. The space after a hit

Use `?sound4=0` for the old mix. The masters `?gore4=0`, `?gore3Next=0` and `?gore3=0` also disable this pass. Audio works off the existing events and clock. It changes no damage, hit timing, camera, input, remote confirmation, music bus or dialogue processing.

## What changed

Combat already plays wet recordings from the point of contact. Reactions already stages an immediate marker, a positional punch, a centred confirmation, and the original burst, pellet and wound rules. The previous landing pass chose a floor, carried wet weight through a skid, and budgeted the scrape loops.

- Within 24 m, the local player's accepted body contact now selects an edit of those existing sounds. The engine recognises the matching same-frame position after it selects the recording. The seven wet takes peak 17–179 ms in after silence trimming. Six skip part of the lead with a 3 ms fade in. A partial pack falls back to a longer cut from its beginning. The marker remains immediate. A hard fitting gets a short early punch and much less wet sound. A spread hit puts the weight and confirmation later.
- Successive hits on one actor shorten the material, punch and confirmation. Very fast rounds that already fall inside the punch gap still get the short material edit. A hit outside 24 m uses the previous mix.
- Under 11 m, a surviving heavy hit, spread, fitting or run of three can leave a single quiet 3D release. The existing drip or rattle follows the actor’s centre, keeping its original offset even while it sounds. It does not track rotation of the struck bone. A new contact replaces the pending one. A wound cue, kill, loss of the actor, reuse, teleport, pause, reset, execution or substantial nearby fall can cancel it. Real landing and gear events lack an actor ID, so cancellation uses 2.5 m proximity. A neighbouring fall can mask this detail.
- For 1.6 seconds after a close contact, a cluster of wet decal sounds within 4 m gets one small or medium drop every 52–77 ms and one large splash every 75 ms. The first of each gets through. The filter runs after the regular take and jitter draws. It does not change placement or group footprints. This is a local budget, so nearby drops from a second source can share it.
- The existing pair of close armoured landing sounds now separates the floor, the loaded plate and the loose gear. The delay depends on contact strength and the pitch on mass. There is still one rattle. The scrape controller and its surface probes are unchanged.

One pending point, one tracked voice, one global start per 420 ms at most. No extra sound files, synthesis, timers, raycasts or render imports. No new random draws. The release chooses a take by actor ID and local sequence with zero pitch jitter. It yields at 60% of the voice budget, on a load-governor step, or during priority dialogue. A sustained wound recording already playing within 1.5 m also takes precedence. The main contact layers use the same starts and take selection as before. Machines, blocked contacts, blunt loads, energy, headshots and authored executions keep their existing hit paths. No wet follow-up is inferred from heat, melee, slash, blast or vehicle events.

## Listen

The links are local to the handoff. Both clips play the old mix first. Each is stereo at 48 kHz with the default 0.8 master, full effects and music muted. The WAV files preserve the tapped output. The smaller AAC copies have the same 1.5 dB of encoding headroom on both halves.

- [Test Range](../../../tools/out/gore4-1213/sound/range-comparison.m4a) · [WAV](../../../tools/out/gore4-1213/sound/range-comparison.wav) · [events and measurements](../../../tools/out/gore4-1213/sound/range-measures.json). Switches at 5 s. Real player fire input, one stationary Trooper with raised health, first a burst then two isolated hits. Both runs landed four SMG and two Judge contacts on the same regions with the same damage. The game stepped at 60 Hz with drawing skipped, per-frame seeds matched, progression off and the audio clock running. This includes the game’s ambient sound, room, voice, decal and weapon layers. There were 14 in-place material edits. One quiet release followed the burst, then the actual sustained wound recording took precedence.
- [Controlled comparison](../../../tools/out/gore4-1213/sound/comparison.m4a) · [WAV](../../../tools/out/gore4-1213/sound/comparison.wav) · [events and measurements](../../../tools/out/gore4-1213/sound/measures.json). Switches at 9 s. Within each half listen for the heavy contact moving right at 0.21 s, the moving eight-hit run on the left at 1.61 s, the gear at 3.12 s and the armoured concrete landing at 4.22 s. The gun joins at 5.51 s and a distant control follows at 7.71 s. Real Combat, bank, Reactions and mixer with prescribed damage outcomes and no ambience or room. The landing is an event fixture. It uses four starts in both passes.

## What the tap measured

An AudioWorklet reads the final clipper output in FIFO order. Chromium occasionally repeats a timestamp for a 128-sample block. The JSON records those timestamps separately. There were no delivery gaps or repeated non-silent sample blocks. Levels below are measured before WAV quantisation. The peak counts include active 2D and 3D voices sampled each frame. A steal includes reusing an old voice at the sound's own cap. Profiling these clips says nothing about throughput on other hardware.

| Pass | Starts | Peak voices | Steals | Refused | RMS dBFS | Peak dBFS | Random draws |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Range before | 338 | 24 | 198 | 0 | −14.44 | −0.43 | 8,314 |
| Range after | 160 | 20 | 7 | 0 | −14.55 | −0.37 | 8,314 |
| Controlled before | 119 | 19 | 44 | 0 | −18.50 | −0.39 | 184 |
| Controlled after | 124 | 15 | 6 | 0 | −19.86 | −0.46 | 184 |

The range grouped 179 repeat drops. Six remaining steals were large drops and one was a confirmation. Maximum sampled limiter reduction went from 7.62 to 7.08 dB. The controlled mix gained five quiet starts across nine seconds. Four remaining steals were the SMG shot and two the confirmation. Maximum sampled limiter reduction stayed at 9.25 dB. The 32 m control stayed at −25.41 dBFS RMS.

In the controlled heavy contact, the first 85 ms measured −12.71 then −13.34 dBFS RMS. At 245–299 ms the old recordings still measured −18.72. The new edit left −66.21 in that window. One 3D release followed at −36.69 over 305–480 ms, 7.56 dB stronger on the right. In the gear window the left channel led by 6.70 dB. These levels describe a particular seed and listening position. Take lengths and the room change the audible space.

## Reproduce

Use a running private Vite server in this checkout. The script uses a fresh browser context for each half. Pick a fresh scratch path for each reproduction. The harness writes before and after WAVs, the joined WAV and JSON in each case.

```sh
export PORT=57641
export OUT=tools/out/.scratch/sound-proof-$(date +%s)
mkdir -p "$OUT"
for RANGE in 0 1
do
  RANGE=$RANGE node tools/shot.mjs --port "$PORT" \
    --url "http://127.0.0.1:$PORT/contact-audio.html" --wait 0 --timeout 360 \
    --script tools/scripts/gore4-sound.mjs --out "$OUT/$RANGE.png"
done
npx vitest run --no-fs-module-cache --maxWorkers=2 src/audio/contactSound.test.ts \
  src/audio/audio.test.ts src/audio/bank.test.ts src/audio/mixer.test.ts \
  src/weapons/strikefeedback.test.ts src/render/Decals.test.ts
```

All 115 targeted tests and the scoped TypeScript check passed. The tests include stale ownership, pressure, scene takeover and remote-hit controls. The browser run was local single-player.

## Carrying a sound out of the pool

A planted foot already prints, disturbs a pool or lifts film from another walker's tread. That same decision now cues the player's wet step. The ordinary surface recording stays. The added voice starts on contact in a pool. On dry ground the boot lifts with a short delay, higher pitch and less volume as less film remains. A moving slide sounds once on entry. The nearby gib cue takes priority on footfalls. Water, walls, rest and an active execution suppress the additional step. This requires both the sound and transfer switches.

A Test Range walk with a placed pool sounded at ticks 26, 45, 65, 84 and 104. Volume multipliers fell from 0.68 to 0.21 as the player slowed and left four prints. Moving the pool 2.8 m sideways or setting `sound4=0` silenced the five added voices. The latter kept the same positions, print count and surface step choices. Instrumenting buffer selection and start showed zero additional random draws per wet step. A three-draw difference between two whole recordings came from the existing camera shake, before the first plant. This test measured starts on the real audio engine. The six-contact clip above covers combat only.
