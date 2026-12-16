# First impact

The long pause on the first cut in [the execution sweep](executions.md) came from first use of the character shaders during first-person depth rendering. The [repeated impact benchmark](performance.md) measures a separate cost in wound construction.

## What changed

The [renderer](../../../src/render/Renderer.ts) draws the world, then the victim's depth, then the hands during a close overlap. Three.js uses the number of lights of each type when it selects a shader program. The victim camera used to see zero lights, even though the world had drawn the same wounded skin a moment earlier. Including the existing light layer used by decals lets the two draws share the program. The depth pass still admits only the collected opaque meshes. It writes no colour and keeps the same displacement, cutouts, polygon offsets, projection and depth fix. The same mask applies to its background compile.

A close hit on the range also drew two new materials on the first-person rig. The renderer now submits the instanced drops and vertex-coloured film to the driver after the required compile batch. It reuses the existing pinned materials and temporary meshes with the rig's lights. There is no draw, texture allocation, new scene child or wait for those two links. Their programs can now be resident before the first hit. This work runs once on drivers with parallel shader compilation, outside the starved state. The [later Low check](#returning-droplets-on-low) covers the reduced set of one program. It respects the contact preparation and first-person effect switches.

Use `occlusion6=0` to restore the unlit depth pass and `warm6=0` to leave the two links for the first hit. Both also follow the global Gore 6 comparison. The execution sandbox's `warm=0` skips its background casualty, which is independent of both switches.

## Fresh browsers

Each measurement used a fresh Chromium process with a separate empty NVIDIA shader cache on the shared Linux desktop, ANGLE on an RTX 4090, 1280 × 720, quality 3, fixed resolution. Before means both switches off. After uses the defaults. Each cell is an individual observation in milliseconds, measured from the start of the game frame through the render submission. Live runs used the normal browser frame clock without a pixel read. The last column repeats the comparison with 60 Hz game steps and a synchronous one-pixel read, reversing the run order.

| First impact | Live before | Live after | Of which render, before → after | Fixed step including read, before → after |
| --- | ---: | ---: | ---: | ---: |
| `katanaYSplit` first two marks | 1973.4 | 19.4 | 1964.3 → 10.7 | 3055.0 → 30.6 |
| `headRip` | 1505.4 | 191.8 | 1488.1 → 172.0 | 1482.2 → 255.3 |
| Range SMG chest hit at 1.53 m | 138.3 | 32.5 | 99.7 → 7.6 | 105.9 → 40.7 |

The original live split spent 1.2 ms inside the wound call and 1,093 and 853 ms in two blocking `getProgramInfoLog` calls on the depth pass. The program keys identify the wounded character and the interior. Neither linked again in that pass after the change. The fixed-step pair ended with 219 → 211 resident programs and the same 126 geometries and 239 textures. The live execution traces show no resource responses at impact. The range continued fetching audio during play. The WebGL timer spans stalls in the command stream, so its times overlap the waits on the main thread. Adding them would count part of the same delay twice.

Other first uses remain visible. The new live split still took 319 ms at a later contact, with 118 and 52 ms linking two gear variants and 101 ms linking a physical material. The new live head removal still spent 108 and 54 ms linking the two gear variants. These figures include a cold driver and are sensitive to machine load. They do not establish a frame rate on another GPU.

## Range and loading

The default range run began with 204 resident programs instead of 202. Both settings had 223 link submissions in all and 204 resident programs at the end. The original live run stalled on `vm-wet-residue` on the hit and on `vm-wet-film` one frame later. The corresponding draws on the default settings needed no new programs. With fixed steps, all 138 draws agreed on draw calls, triangles and wound counts. The final WebGL counters matched at 273 geometries and 261 textures. Live pages can differ. One default run had 29 more geometries already uploaded before the test and 28 more at the end.

Two further live pairs, reversing order and omitting the detailed GL timers, gave 136.5 → 29.5 and 109.2 → 29.1 ms on the first hit. Frame times in the 35 draws just before input and the 43 starting five frames afterwards varied on this machine. Combining those 156 ordinary frames per setting gave a median and 95th percentile of 3.3 and 6.1 ms before, 3.0 and 5.8 ms after. Both pairs finished with matching geometry, texture and program counters.

Those range pairs reached play at 12.61 → 15.12 and 10.96 → 11.86 seconds. Most of that variation was already present before the first extra link. Two further pairs changed only `warm6` and reversed the order again. The startup keys at zero-based link indices 195 and 196 exactly matched both first-use keys from the other setting. No other startup key changed.

| Only `warm6` varies | From navigation to playing | From common link 194 to playing | First hit | Next draw |
| --- | ---: | ---: | ---: | ---: |
| Off first, then on | 11.535 → 11.378 s | 2.370 → 2.368 s | 104.3 → 48.5 ms | 58.0 → 8.1 ms |
| On first, values shown off → on | 11.113 → 11.113 s | 2.312 → 2.310 s | 103.8 → 29.1 ms | 45.6 → 6.2 ms |

There is no reliable estimate of a small load-time change on this desktop. In this earlier run at quality 0 both settings still linked one program on a close hit, which took 100.5 and 103.4 ms with fixed steps. Both held 198 programs before and 199 after the hit, with the same 273 geometries and 256 textures at the end.

## Frame checks

The separate visual replay seeds the run before the sandbox places its actor and again before the live input. A fixed clock keeps asynchronous loading outside the comparison. In early passes the idle drips at the actor's feet sometimes differed on the first frame. In `whipSnap`, one extra random call at frame 58 affected the later shake and loose pieces. For the final recorder the clock stays at the first game tick while audio finishes loading. The live timing script never waits for the sound bank.

The replay used the [execution recorder](../../../tools/scripts/gore6-executions.mjs) to compare 1,134 draws across `katanaYSplit`, `headRip`, `katanaBisect`, `whipSnap`, `katanaFace` and `claymoreMillwheel`. Event records, controls, clocks, random counts, camera, wrists, body matrices, held pieces, damage fields, recorded effects and recovery matched. That includes 59 draws with both halves held in `katanaBisect`. A range tap exercised the other projection for 22 of 80 draws. Its gameplay samples and all its colour buffers matched.

The frame check hashes the full RGBA buffer before image compression. At quality 3, 1,140 of 1,214 paired images matched byte for byte on the first sound-aligned pass. Seven early frames of `headRip` changed when repeating the default setting alone. The first `claymoreMillwheel` comparison differed on 65 frames, starting at frame zero with drips on the floor. Repeating the original setting alone also changed those 65 frames. On repeat both scenes matched across settings.

Repeating all three flagged pairs left two differences across the 1,214 images. In `katanaYSplit`, each involved one pixel and repeated at the same position and time. Frame 84 differed at (656, 701) by at most 10 levels per channel. Frame 167 differed at (538, 423) by at most 24, 36 frames after unlock. The coordinates use a top-left origin. Turning off only one switch at a time gave the default image in both cases. At quality 0 the 393 images and gameplay samples from the split and head removal matched.

The local handoff is under `tools/out/gore6-1216/cold/`. `rollup.json` covers the timing runs, `pin-results.log` the isolated program keys and `pixels.log` the two pixel measurements. In `overlap.webp` the original depth pass is on the left. The rows show the first split marks, head removal, held halves, held leg, partial separation and range tap.

## Returning droplets on Low

The player can still get discrete drops on their hands on Low. The [surface walker](../../../src/weapons/viewmodels/gearResidue.ts) skips the connecting film on that preset. The renderer now starts the instanced drop program on Low and leaves the film out. The material and mesh already exist during loading. All overload and driver checks still apply.

The [plate change](gearwarm.md#low-on-the-december-16-checkpoint) made a large difference during the two executions, but a separate sequence of three hits could still stop on the last one. In three runs its draw submission alone took 10.3–13.2 ms. The first close-range SMG return on a fresh shader cache exposed one late link.

| Low Range, one fresh cache per side | Whole contact frame | Render submission | Game update |
| --- | ---: | ---: | ---: |
| Live | 103.3 → 25.7 ms | 81.5 → 4.6 ms | 21.8 → 21.1 ms |
| Fixed, blocking read | 96.8 → 27.1 ms | 75.0 → 4.6 ms | 19.3 → 19.4 ms |

The times compare `warm6=0` with the default. The fixed run tested the disabled side first. The live pair reversed that order. The viewport was 1280 × 720, rendering at 854 × 480 on the same Linux desktop. In both pairs the same program key moved from the contact frame to the loading set. The default started with 198 resident programs instead of 197. Both sides ended with the same 198. Navigation to play varied by more than a second between the four runs. These samples don't resolve startup overhead.

For these pairs use the [plate test procedure](gearwarm.md#reproduce) with `query='map=range'`, `COLD_Q=0` and `extra='&warm6=0'` for the disabled side. Keep occlusion enabled on both. The [pair check](../../../tools/scripts/gore6-gearwarm.mjs) verifies a single key on Low and both keys above Low.

The first two Range overlap pairs disagreed on every frame. The starting height of the chest differed by up to 5 mm before input, even between two runs of the same setting. The [replay recorder](../../../tools/scripts/gore6-cold-audit.mjs) now waits for the optional cast to finish loading before resetting its seed. This wait only affects the Range colour check. Both orders then matched all 80 full-frame hashes, the pose tracks, health and overlap state.

A separate [three-contact replay](opening.md) from the production build at 768 × 432 matched all 74 full-frame hashes, 449 sound requests and 5,959 draws from the random stream. The player and character traces, triangle counts and draw counts matched. The earlier side began with 200 resident programs and the default with 201. They finished with 201 programs, 288 geometries and 254 textures each.

## Reproduce

Point `PORT` at a private development server and set `OUT` to a fresh scratch folder. The [timing script](../../../tools/scripts/gore6-cold.mjs) writes `cold.json` with frame intervals, CPU times, timer queries when available, program keys, memory counters and resource responses. On the NVIDIA OpenGL driver, the per-run cache directories below isolate disk caches without clearing shared files. Omit the two driver variables on other systems. Use a new absolute output path on each run.

```bash
for scene in split head smg
do
  case "$scene" in
    split) query='sandbox=executions&warm=0&exec=katanaYSplit&weapon=sword' ;;
    head) query='sandbox=executions&warm=0&exec=headRip' ;;
    smg) query='map=range' ;;
  esac
  for side in pre full
  do
    extra=''
    if [ "$side" = pre ]
    then
      extra='&occlusion6=0&warm6=0'
    fi
    dir="$OUT/$scene-$side"
    mkdir -p "$dir"
    __GL_SHADER_DISK_CACHE=1 __GL_SHADER_DISK_CACHE_PATH="$dir" \
      node tools/shot.mjs --port "$PORT" --url "/?$query$extra" \
      --w 1280 --h 720 --dpr 1 --wait 0 --quiet --timeout 300 \
      --script tools/scripts/gore6-cold.mjs --out "$dir/end.png"
  done
done
```

Set `COLD_FIXED=1 COLD_SYNC=1` for the second clock and readback, `COLD_DETAIL=0` for a run without GL call or GPU timings, and `COLD_Q=0` for low quality. The range gives the player time to switch to the SMG. The execution sandbox stages the actor before the live melee input. The load observation uses the playing state on the range and the sandbox API appearing on execution pages. The following visual comparison is separate from all timing runs.

```bash
audit=tools/scripts/gore6-cold-audit.mjs
for side in pre full
do
  extra=''
  if [ "$side" = pre ]
  then
    extra='&occlusion6=0&warm6=0'
  fi
  mkdir -p "$OUT/visual-$side"
  COLD_PNG=84,167 EX_INPUT=1 EX_PICKS=34,67,82,108 node tools/shot.mjs --port "$PORT" \
    --url "/?sandbox=executions&warm=0&exec=katanaYSplit&weapon=sword$extra" \
    --w 1280 --h 720 --dpr 1 --wait 0 --quiet --timeout 300 \
    --script "$audit" --out "$OUT/visual-$side/end.png"
done
node "$audit" "$OUT/visual-pre" "$OUT/visual-full"
```

The image check is strict. It prints the differing frame indices and exits nonzero on any difference, including the two isolated pixels above. `COLD_PNG` saves the specified frames losslessly so the comparison also counts differing pixels. For the other projection, use `FB_DO=stab` and `/?map=range$extra` with the same two-sided [frame check](../../../tools/scripts/gore6-cold-audit.mjs). It calls the existing [range input script](../../../tools/scripts/furrow-bayonet.mjs) and records the first frame of the mask as `overlap.png`.
