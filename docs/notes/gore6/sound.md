# Close contact and the sound of a landing

[Listen to the 15-second comparison](../../../tools/out/gore6-1216/sound/listen.wav). Each pair plays the [previous mix](../gore5/sound.md) first. The most obvious change is the timing of loose pieces hitting the floor. The clip has 8 ms fades at the joins and no gain adjustment.

| Earlier | New | Listen for |
| ---: | ---: | --- |
| 0.00 s | 0.80 s | First contact on the right in a low room |
| 1.60 s | 2.40 s | A shorter, harder knock at the same spot |
| 3.20 s | 4.10 s | A fitting coming loose on the left outdoors |
| 5.00 s | 6.20 s | Rapid contacts moving across the room, then one release |
| 7.40 s | 9.40 s | A dry bounce, wet ground, two pieces and a heavy landing on moving metal |
| 11.40 s | 13.20 s | Two spaced contacts in the full Test Range mix |

## What changes

Within 11 m the first few milliseconds carry a snap and a short tear, followed by a lower, bending thud. The exact site on the character matters. A worn opening loses the initial tear. Exposed hard material gives a sharper knock that fades as the layer fractures. Scorched material loses much of its wet sound and can leave a dry rustle. A broken fitting answers a little later than a solid one. Faster repeats alternate emphasis between the knock and the softer layer, even after the burst counter fills. The last moving release waits longer in slow motion.

A close, isolated heavy or broad hit gives the attack 110 ms of space. Only new incidental drops, light bumps, rustles and a few loose-piece sounds within 3.25 m start quieter. The reduction falls away with distance and time. It cannot restart for 380 ms. Speech, confirmations, ongoing sounds, music and the master gain have no new automation.

The first admitted fragment and body per frame within 18 m can pick up the material under them. Dusty ground softens the sound, a dry fragment skips, and an actual pool adds a slap. A moving metal support stretches the loose rattle according to its rigid body's speed at contact. The sound stays at the collision. An explicit material with no collider or an animated prop without physical velocity gets no motion accent.

The nearest hard walls and ceiling can contribute two short, filtered returns before the existing room tail. In the first Transit contact the extra paths gave 8.27 and 11.94 ms delays. The open fixture had neither. Four rays reach up to 12 m, at most once per 120 ms, with 320 ms reuse within 2.25 m. This approximation shares the impact's pan and playback speed. It cannot place echoes behind the listener or test the return path for obstructions.

Use `?sound6=0` for the previous mix. The global comparison, earlier sound switches, Low gore, impact and landing options, execution and pause gates still apply. The new layers reuse loaded recordings and the same positional voice. Their takes come from that voice's existing selection. They introduce no timers, network messages, additional voices or game RNG. Priority speech, a load governor step or ≥80% voice occupancy bypass the sample edit. An existing pressure check can also discard a pending release.

## Local checks

The full comparisons below are unedited 48 kHz stereo from Chromium's final mixer output with master at 0.8, full effects and silent music. Each row compares the old and new halves. Starts, peak voices and random draws agreed across the two takes in each row.

| Capture and trace | Switch | Starts / peak voices | Draws | RMS dBFS | Peak dBFS |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Transit](../../../tools/out/gore6-1216/sound/transit-comparison.wav) · [trace](../../../tools/out/gore6-1216/sound/transit-measures.json) | 9 s | 94 / 12 | 320 | −20.86 → −21.34 | −0.92 → −0.90 |
| [Scrapyard](../../../tools/out/gore6-1216/sound/scrapyard-comparison.wav) · [trace](../../../tools/out/gore6-1216/sound/scrapyard-measures.json) | 9 s | 94 / 12 | 320 | −20.97 → −21.65 | −0.91 → −0.87 |
| [Test Range](../../../tools/out/gore6-1216/sound/range-comparison.wav) · [trace](../../../tools/out/gore6-1216/sound/range-measures.json) | 5 s | 159 / 20 | 8,388 | −14.48 → −14.43 | −0.44 → −0.43 |

Transit and Scrapyard are controlled fixtures with matching room presets, a low metal roof and walls in Transit and open ground in Scrapyard. They use the game's surface book and Combat with prescribed damage and armour results. Four pieces fall through the normal chunk simulation onto concrete, pooled ground and a 3.85 m/s kinematic deck. An armoured landing event, a 0.48× contact and a 32 m control follow. In Transit the first 100 ms rose from −14.43 to −14.13 dBFS RMS. The first 40 ms of a dry bounce rose from −43.98 to −28.75 on concrete and from −39.68 to −25.09 on the moving deck. The 32 m control measured −24.42 in both.

The Range runs player input on a stationary, high-health Trooper at 60 Hz with drawing skipped. All six hits matched in location, damage and layer history. All runs matched the selected takes, their order, per-frame draw counts and music duck. Each fixture reused one confirmation at its cap. The Range reused one confirmation and 13 large drops in both halves. No starts were dropped at the voice caps. Under separate concurrent test load the governor reached an 18-voice budget and four quiet releases fell away, with all 320 draws preserved. That run is excluded from the matched recordings.

The [true peak check](../../../tools/out/gore6-1216/sound/levels.txt) topped out at −0.4 dBFS. The existing limiter reduced peaks by up to 7.35 dB. Scrapyard had occasional audio-clock timestamp slips in both halves. The worklet received continuous blocks with no repeated non-silent blocks. Post-capture tests gave silence on master or effects mute and a 6.02 dB drop at half effects gain. Forced speech, pressure and load checks kept the original sample. These are local Chromium measurements. Live multiplayer and other browsers were not exercised.

Timing the 140 ms edit alone in Transit gave 0.038 ms median and 0.044 ms p95 with cached room data, or 0.044 and 0.069 ms forcing four rays. These are per-edit averages from 32 batches of 16 after warmup. The first live edit took 1.8 ms in that fixture and 0.8 ms in the Range. Each used 3D slot lazily holds one 360 ms mono buffer. At 48 kHz, all 32 slots and two work arrays total about 2.24 MiB of sample storage.

## Reproduce

Run the [capture script](../../../tools/scripts/gore6-sound.mjs) against a private Vite server on the port below. Use a unique empty scratch folder and check each shot's errors and measurements before combining. The script rejects governor steps during nominal comparisons.

```sh
mkdir -p tools/out/.scratch
export PORT=58440 OUT="$(mktemp -d tools/out/.scratch/local-sound6-XXXXXX)"
for SCENE in transit scrapyard range
do
  SCENE="$SCENE" node tools/shot.mjs --port "$PORT" \
    --url "http://127.0.0.1:$PORT/contact-audio.html" --wait 0 --timeout 300 \
    --script tools/scripts/gore6-sound.mjs --out "$OUT/$SCENE.png"
done
node --input-type=module -e "import {reel} from './tools/scripts/gore6-sound.mjs';reel()"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/audio src/weapons/strikefeedback.test.ts \
  src/render/Decals.test.ts src/gore/goreSounds.test.ts src/gore/execSeverSounds.test.ts \
  src/gore/sliceSound.test.ts src/gore/goreAudit.test.ts
npx tsc --noEmit
```
