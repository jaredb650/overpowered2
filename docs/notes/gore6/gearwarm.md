# First contact with armour

The [first impact audit](cold.md) left a long frame when a plate first got wet. On the split, the second contact took 319 ms. On head removal the first hit took 192 ms. The new switch is `gearWarm6=0`. Add it when reproducing the earlier audit. The global Gore 6 switch disables this preparation too.

## What caused the pause

[GearBlood.warm](../../../src/gore/gearBlood.ts) runs for a campaign's known cast. Open-ended modes compiled the clean finish at load and discovered the wet shaders during the first draw. The world draws a batch with no instance colour. The close depth pass draws the original plate. Both use the same lighting by default, but instancing changes the shader.

The [renderer](../../../src/render/Renderer.ts) now submits those two links together behind the required compile batch in open-ended modes. It uses the real wet finish, the existing placeholder texture and temporary geometry. The stand-in stays outside both scenes and takes no slot. Three visits each material in a list when compiling. Sharing three basic materials across the existing mesh types frees up six temporary objects, keeping the random calls for Three's UUIDs unchanged. The [tests](../../../src/render/cold.test.ts) check the full set of required permutations and the random calls on both sides of the first await.

The split also introduced three [materials](../../../src/gore/ysplit.ts) in succession. The throat uses a double-sided clear coat with vertex colour, the helmet interior uses back faces and the strands use a plain front-facing clear coat. The renderer reuses the stand-in to submit all three on the first eligible occluder preparation with the sword out. A sword user can therefore hold three extra programs even if a different scene follows. Other weapons never trigger this group. An experiment waiting for the split's start event left a 75 ms live frame interval during the approach and a 104 ms frame with synchronous readback.

These submissions use the HDR world target, camera and actual lights, with no draw, polling loop or awaited completion. They require parallel shader compilation, contact preparation and a preset above Low. The renderer skips them under severe load and checks the preset and load again at sword focus. Campaign preparation stays unchanged. A fast approach or a busy driver can still reach a draw before the link finishes.

## Fresh browsers

Each side ran in a fresh Chromium process with a separate empty NVIDIA shader cache, ANGLE on an RTX 4090, a 1280 × 720 viewport and fixed resolution. Only `gearWarm6` changed. Each cell gives milliseconds with the switch off → default. Live runs measured frame work through submission. The second pair reversed run order. The last column used 60 Hz simulation and a synchronous one-pixel read.

| Quality 3 contact | Live | Of which render | Live repeat | Fixed with read |
| --- | ---: | ---: | ---: | ---: |
| `katanaYSplit`, third mark | 304.6 → 52.5 | 268.9 → 8.3 | 313.7 → 39.5 | 351.3 → 42.9 |
| `headRip` | 233.4 → 22.4 | 213.6 → 4.4 | 184.1 → 20.1 | 183.0 → 27.2 |
| Range SMG, 1.53 m | 32.8 → 30.0 | 6.1 → 7.7 | — | 34.6 → 35.1 |

The split's later draws also improved. Fixed frames 67 and 69 took 48.7 → 7.8 and 105.2 → 5.0 ms. At quality 1 the third mark took 336.5 → 55.1 ms with readback. At quality 0 all five split programs and both head removal programs still linked in their original passes on the same fixed frames. Low retains the cold hitch.

All targeted keys matched exactly. At quality 3 both sides linked 230 programs in the split and finished with 211 resident, and linked 225 on head removal and finished with 206. In the repeated live pair both scenes finished at 126 geometries and 239 textures on both sides. Earlier pairs varied by up to three geometries. The fixed split started and ended with one more geometry on the default setting. The third mark still took 35–44 ms of game updates in the default live runs. The longest active frame intervals in the repeated live runs were 314.5 → 40.4 ms and 186.7 → 39.6 ms. Both settings also showed long intervals before input, including 96.5 → 116.0 ms before the repeated split.

The range did not use either plate shader during the test. Its resident program count rose from 204 to 206. Both sides finished at 273 geometries and 261 textures. All 138 fixed draws matched for calls, triangles and wound counts. The time from the last common link before the two plate submissions to playing was 2.300 → 2.237 seconds live and 1.549 → 1.563 seconds on the fixed clock. These observations on a shared desktop cannot resolve a small startup cost.

## Replay checks

Separate 60 Hz runs compared the full RGBA buffers and the [execution recorder's](../../../tools/scripts/gore6-executions.mjs) gameplay samples. At quality 3 the split, held halves, partial separation and range tap matched on the first pair. In all, 1,160 of 1,214 images matched on that pass. Seven early `headRip` frames showed different drips at the actor's feet. In `whipSnap` the number of random calls first differed two frames after unlock and 46 later images changed. One `claymoreMillwheel` frame also differed. At quality 0 the first pass matched 305 of 393 images despite the identical shader path.

Repeating the flagged pairs gave matching frames and gameplay samples across all 1,214 and 393 draws. Same-setting comparisons also showed the seven early head frames, the 46 after the whip, a 65-frame variation in the millwheel, and 81 split frames on Low. These runs establish that the recorder can vary even with the switch unchanged. The timing traces also vary in triangle counts, so they are separate from the sound-aligned colour checks. The local handoff under `tools/out/gore6-1216/gearwarm/` retains both first and repeated traces, hashes and the comparison counts in `evidence.json`.

## Reproduce

Use a private development server. Set `PORT` and a new absolute scratch path in `OUT`. The cache variables isolate each Linux NVIDIA process. The [timing recorder](../../../tools/scripts/gore6-cold.mjs) and [pair check](../../../tools/scripts/gore6-gearwarm.mjs) preserve first-use keys and timings.

```bash
query='sandbox=executions&warm=0&exec=katanaYSplit&weapon=sword'
for side in off on
do
  extra=''
  if [ "$side" = off ]
  then
    extra='&gearWarm6=0'
  fi
  dir="$OUT/$side"
  mkdir -p "$dir"
  __GL_SHADER_DISK_CACHE=1 __GL_SHADER_DISK_CACHE_PATH="$dir" \
    node tools/shot.mjs --port "$PORT" --url "/?$query$extra" \
    --w 1280 --h 720 --dpr 1 --wait 0 --quiet --timeout 300 \
    --script tools/scripts/gore6-cold.mjs --out "$dir/end.png"
done
node tools/scripts/gore6-gearwarm.mjs "$OUT/off" "$OUT/on"
```

Use `sandbox=executions&warm=0&exec=headRip` or `map=range` for the other cases. Set `COLD_FIXED=1 COLD_SYNC=1` for fixed steps and readback, and `COLD_Q=0` for Low. For a separate colour and gameplay comparison substitute the [lossless recorder](../../../tools/scripts/gore6-cold-audit.mjs) with `EX_INPUT=1` and use the same pair check. Set `FB_DO=stab` for the range replay. A single differing RGBA hash fails the check.
