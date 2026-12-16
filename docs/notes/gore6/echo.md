# Hearing the wall across the platform

[Listen to six matched pairs](../../../tools/out/gore6-1216/echo/listen.wav) in stereo. Each pair plays the [previous mix](sound.md) first. The first landing is almost hard left. With the change, the right wall answers it. The loudness of each excerpt was matched with one fixed gain and an 8 ms fade at each end. [Levels and arrival times](../../../tools/out/gore6-1216/echo/levels.json) include the unadjusted levels.

| Earlier | New | Listen for |
| ---: | ---: | --- |
| 0 s | 1 s | The right wall on the [platform](../../../tools/out/gore6-1216/echo/views-platform.png) |
| 2 s | 4 s | A longer ring [under the stairs](../../../tools/out/gore6-1216/echo/views-bridge.png), then less room on the [roof](../../../tools/out/gore6-1216/echo/views-roof.png) |
| 6 s | 8 s | The same take in a gap and behind a [ticket gate](../../../tools/out/gore6-1216/echo/views-gate.png) |
| 10 s | 13.5 s | Falling pieces and overlapping landings, a pause, then one clear landing |
| 17 s | 18.5 s | Four close contacts in the [game](../../../tools/out/gore6-1216/echo/play-after.png) |
| 20 s | 22.5 s | Two isolated hits, with a loose piece just before the second |

Clean 48 kHz stereo from Chromium's final mixer is available for [the 10-second Transit sequence](../../../tools/out/gore6-1216/echo/transit-after.wav) and [five seconds of player input](../../../tools/out/gore6-1216/echo/play-after.wav). The full Transit take includes an extra landing at 1.13 s during a head turn. Both recordings use 0.8 master, full effects and silent music.

## Local response

The mixer taps the positional voice after its distance gain and before its panner. Each of up to two short returns plays from the actual point on the wall or ceiling, so turning the camera also moves the return in stereo. Its delay follows the extra path length at 343 m/s, independent of playback pitch. Four shared equal-power panners and delay lines feed the usual effects bus. The impact keeps its existing source, pitch bend, priority and lifetime.

Four probes reach 12 m from the event. The listener looks toward the image of the source mirrored across each candidate plane. The contact and listener must both see the same surface at the computed bounce point. A separate direct ray checks for cover. A solid screen rolls off the close layer above 900 Hz and lowers its gain. Glass and grates let more through. The returns take the same filtered attack. The 2D confirmation and unrelated material layers keep their normal sound.

A survey needs at most 13 rays. A nearby event can reuse it within 0.55 m of both endpoints for 180 ms. Elsewhere it takes at least 80 ms to survey again. The first strike after a 320 ms break can take a fresh survey immediately if a different site just used one. A missed survey leaves that event with no early return or cover edit. Reflections stay at the measured point for their short lifetime. Moving geometry can therefore leave a brief stale reflection. Equal-power stereo cannot distinguish front from back.

A run, a cluster of pieces or a crowded voice pool shortens the attack sent to the walls and reduces the diffuse room send. The four game hits took the first return's gain from 0.283 through 0.183 and 0.124 to 0.090. The next two isolated hits reached 0.313 and 0.309. A loose piece one frame before the second hit used to leave that hit without a wall. The reserved survey found a 6.52 ms return.

Use `?echo6=0` for the preceding mix. The sound and gore switches, Low gore, impact, landing, execution, pause, priority speech and voice pressure gates still apply. The change adds no source starts, game RNG draws, timers or network messages.

## Measurements

The controlled [Transit trace](../../../tools/out/gore6-1216/echo/transit-measures.json) holds the automatic frame loop and ambient bed. It uses the actual Crucible map, its colliders, the game's landing event, simulated falling pieces and the same Transit room preset throughout. For the first 108 ms of the platform landing the right channel went from −39.58 to −27.92 dBFS RMS. The left went from −11.69 to −11.57. Correlating the first differences of the channels over 105 ms found a right-channel arrival 344 samples later, 7.17 ms against a 7.13 ms prediction. Peak correlation magnitude in the first 20 ms grew from 0.05 to 0.66. The roof had no valid early return. Behind the ticket gate the attack fell 5.00 dB against the open take, compared with 0.10 dB before.

The [player trace](../../../tools/out/gore6-1216/echo/play-measures.json) steps the game at 60 Hz with drawing skipped and automatic waves held. Input on a stationary high-health Trooper produced the same six damage results, points, bones and game frames. The [load trace](../../../tools/out/gore6-1216/echo/load-measures.json) runs seven cycles of falling pieces and overlapping landings with a turning listener. It leaves the recording worklet out to measure the ordinary audio graph.

| Run | Starts | Peak voices | Voice reuses, earlier → new | Random draws | Integrated level, earlier → new |
| --- | ---: | ---: | ---: | ---: | ---: |
| Transit, 10 s | 109 | 25 | 65 → 65 | 1,066 | −14.7 → −14.8 LUFS |
| Player, 5 s | 174 | 21 | 13 → 12 | 7,431 | −13.8 → −13.8 LUFS |
| Load, 14 s | 700 | 25 | 460 → 460 | 7,173 | Unrecorded |

Every pair matched starts, order, frames, takes, pitch, per-frame draws and music duck. Only the final ambient sound in the load test differed in start gain, by 0.0000022. Voice reuses count steals at existing caps and can vary with audio-clock timing. In both player runs the latest simulation tick missed its target on the audio clock by 73 ms. The matching frames establish game timing only. The recorded takes had no missing or repeated non-silent blocks. Maximum true peak was −0.3 dBFS. Mute checks returned silence and half effects gain gave a 6.02 dB drop. Forced speech, pressure and governor checks left the original sample and attached no return.

The load pass counted 498 impact events, 124 sample edits and 366 rays with the change, up from 144 rays. The editor alone took 17.1 ms total over 14 seconds, up from 15.3 ms. Both had zero dropped starts, governor steps or reported underruns and a minimum clock rate of 0.999 after rounding. An earlier simultaneous capture reported an underrun on the baseline and was excluded from the matched comparisons. These are local Chromium checks. Live co-op and other browsers were not exercised.

## Repeat locally

Use [the capture script](../../../tools/scripts/gore6-echo.mjs) against a running private Vite server in the code checkout. Inspect the errors in each shot log. The [saved log](../../../tools/out/gore6-1216/echo/capture-log.json) includes all four passes and the full sound bank check.

```sh
mkdir -p tools/out/.scratch
export PORT=58464 OUT="$(mktemp -d tools/out/.scratch/local-echo6-XXXXXX)"
for TAKE in transit play load views
do
  TAKE="$TAKE" node tools/shot.mjs --port "$PORT" \
    --url "http://127.0.0.1:$PORT/echo.html" --wait 0 --timeout 320 \
    --script tools/scripts/gore6-echo.mjs --out "$OUT/$TAKE.png"
done
node --input-type=module -e "import {reel} from './tools/scripts/gore6-echo.mjs'; reel()"
node tools/shot.mjs --port "$PORT" --url "http://127.0.0.1:$PORT/?sandbox=audio&mode=idle" \
  --script tools/scripts/audio-report.mjs --wait 500 --out "$OUT/catalog.png"
OP2_AUDIO_REPORT="$OUT/audio-report.json" npx vitest run --no-fs-module-cache --maxWorkers=3 \
  src/audio src/weapons/strikefeedback.test.ts src/render/Decals.test.ts src/gore/goreSounds.test.ts \
  src/gore/execSeverSounds.test.ts src/gore/sliceSound.test.ts src/gore/goreAudit.test.ts
npx tsc --noEmit
```
