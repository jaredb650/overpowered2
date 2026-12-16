# Cost of repeated impacts in a crowd

The biggest avoidable allocation in a nine-character stress test was the temporary mesh built when nearby marks tore open together. The [wound builder](../../../src/characters/anatomy/tears.ts) now reuses typed arrays across the crowd. It copies only the used ranges into each finished mesh. Working positions keep double precision until the loose threads and heat offsets are complete. Normals accumulate from the final rounded positions in the same triangle order as Three.js.

A round opening can reuse its attachment records after its last strip has been written. Scars and blade cuts own theirs across later edits. The four strongest bone weights keep their original order on ties. These changes leave the [incision search and reuse](cuts.md), simulation clocks, motion limits, shader inputs and draw count in place.

## Measurements

The [range replay](../../../tools/scripts/gore6-performance.mjs) swaps just the wound builder from `47a3250bc` against the new one inside one loaded game. Nine Troopers in a held pose each receive a direct surface contact every six 60 Hz ticks. A twelve-point grid repeats three times, enough to recycle wound slots. A run lasts 216 frames. The test forces mesh levels at the same camera positions. Mixed puts three actors at each level. The near solver admits at most six moving bodies.

Four rounds alternated which implementation went first and rotated the level order. Each row has 144 impact frames per implementation. Values are median / 95th percentile milliseconds on Linux Chromium 158, RTX 4090, 1280 × 800, quality 2, with dynamic resolution disabled.

| Character detail | Nine wound calls before | After | Whole impact frame before | After |
| --- | ---: | ---: | ---: | ---: |
| Near | 11.6 / 23.2 | 8.2 / 17.7 | 15.8 / 29.9 | 12.4 / 26.1 |
| Mixed | 4.9 / 10.8 | 3.6 / 6.6 | 8.2 / 16.6 | 7.2 / 11.9 |
| Middle | 0.8 / 1.3 | 0.7 / 1.3 | 3.4 / 5.3 | 3.3 / 5.0 |
| Far | 0.7 / 1.2 | 0.8 / 1.4 | 2.9 / 4.4 | 2.9 / 5.4 |

The wound columns report wall time spent on the CPU in `Character.wound`, including any catch-up simulation. Across the last 24 impacts per body, when the surface already carries damage, its near median fell from 16.5 to 10.0 ms. A separate test rebuilt one 3,840-triangle patch in 48 alternating batches of four after warmup. The median per build fell from 1.60 to 0.925 ms, excluding the character update and rendering.

The whole frame includes ranking, visible motion, rendering and a blocking pixel read. On near hits the median wall time inside `render` was 2.7 ms in both runs. WebGL elapsed queries around rendering measured 2.84 and 2.92 ms on the GPU clock. These intervals overlap. The evidence supports a CPU gain on near hits. Middle and far skip the fitted mesh, and their timings varied with host load.

Pooling the near impact frames with the next two draws gave 432 frame times per version. Their 95th percentile fell from 24.2 to 18.0 ms. The next two draws alone had medians of 4.3 and 4.2 ms. Of the 144 near impact frames, 64 exceeded 16.7 ms before and 36 after. A crowded burst can still miss a frame. This scripted stress test omits combat AI, scoring, airborne spray and networking. It does not establish a MacBook Air frame rate.

## Allocation and fidelity

Two separate Chromium heap sampling passes per version included objects reclaimed during the run. Mean sampled V8 allocations per 216 frames fell from 730 to 124 MB near and 257 to 55 MB mixed. The near mesh construction stack alone fell from 644 to 48 MB. These estimates exclude GPU storage and may omit external array buffers. The figures are cumulative. The shared working arrays remain allocated at the largest size reached.

The replay compared 396 live mesh samples and 1,332 bone uploads byte for byte across the four scenes. The index, position, normal, colour, material, heat and skinning arrays matched. All 3,456 timed frame pairs agreed on random draws and state, visible motion count, wound count on the first actor, draws and triangles. The final near frame drew 716,816 triangles in 280 calls with both implementations.

## Game input

A second test uses the [range input replay](../../../tools/scripts/gore6-visibility.mjs) with three stationary Troopers at raised health. Each run starts from a fresh page. The test freezes the loading clock, waits for the sound bank, fixes the initial idle phase on pooled characters and then advances the game at 60 Hz. The frozen clock rules out frame timing measurements in this pass.

| Replay | Frames including four before input | Hits | Marks | Random draws | Triangles in last fitted patch |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single input | 49 | 6 | 9 | 3,717 | 0 |
| Held input | 68 | 12 | 15 | 5,198 | 462 |

Hits, marks, puffs, camera, lights, health, wound slots, particle count, random sequence state, draws and triangle counts matched across both replays. Projected mark centres and radii matched exactly. The second replay exercises the changed mesh path through ordinary input. Neither trace tests execution choreography.

## Reproduce

Use a private Vite server for this checkout on port 58453 and keep Git object `47a3250bc` available. The first pass needs Chromium for heap sampling and uses WebGL elapsed queries where supported. It writes `timings.json` and `summary.json`. The input passes write `input.json` plus a trace for each version.

```bash
mkdir -p tools/out/.scratch
out=$(mktemp -d tools/out/.scratch/gore6-performance-XXXXXXXX)
function runGorePerformance {
  node tools/shot.mjs --port 58453 --url '/?map=range' --w 1280 --h 800 --dpr 1 \
    --wait 500 --timeout 360 --quiet --script tools/scripts/gore6-performance.mjs \
    --out "$out/$1/end.png"
}
runGorePerformance timing
VIS_N=45 VIS_STATS=1 VIS_TARGETS=3 VIS_ITEM=shotgun VIS_HOLD=2 \
  VIS_DISTANCE=1.05 VIS_PITCH=-0.29 runGorePerformance input
VIS_N=64 VIS_STATS=1 VIS_TARGETS=3 VIS_ITEM=smg VIS_HOLD=54 \
  VIS_DISTANCE=0.85 VIS_PITCH=-0.415 runGorePerformance burst
npx vitest run --no-fs-module-cache --maxWorkers=3 src/characters src/gore/{wounds,cavitation}.test.ts
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/stabExecutions.test.ts src/enemies/outpost/executions/
npx tsc --noEmit
```
