# Reusing surface intersections in a crowd

After the [typed-array pass](performance.md), finding the triangles and fitting the roots still accounted for 683 of 1,803 CPU samples inside `Character.wound` in a nine-body replay. The [surface builder](../../../src/characters/anatomy/tears.ts) now retains the last intersections for each of the six fitted round openings. On the same scene, that work accounted for 194 of 1,397 samples. The separate profiling passes used Chromium's sampling profiler at a requested 100 μs interval.

The cache belongs to one body's damage memory. An opening must have the same centre, direction, radius and region, the same visible bones, and the same skin buffers and revisions. Each ray also checks its exact position and reach. A changed fold or bridge does a fresh search. The builder keeps triangle order and double precision, including the barycentric coordinates used to blend the current colours and bone weights. Every edit computes the combined outline, cloth, moving fibres, normals and heat offsets again. Nothing waits for another tick.

The cache keeps at most 48 rays and 256 nearby triangle offsets per opening. Larger searches use the original path for the excess. The six sets of arrays take at most 31,488 bytes per body, excluding object overhead. Clearing or replacing the damage memory drops its cache. Ordinary colours use a shared 256-entry table for the same byte-to-linear conversion.

## Range measurements

The [paired replay](../../../tools/scripts/gore6-crowdcost.mjs) swaps only `tears.ts` from `010b533b9` against the current version in one running game. It uses the [same setup](../../../tools/scripts/gore6-performance.mjs) as the allocation study. Nine stationary Troopers each receive a direct contact every six ticks at 60 Hz. The twelve-point grid repeats three times. Near forces full detail on all nine, with the six-body motion cap unchanged. Mixed forces three at each level. Four rounds alternate scene and version order, yielding 144 impact frames per version per scene.

Values are median / 95th percentile milliseconds in Linux Chromium 158 on an RTX 4090 at 1280 × 800, quality 2, fixed resolution. Use the paired baseline here because the previous study ran under different conditions.

| Scene | Nine wound calls before | After | Whole impact frame before | After |
| --- | ---: | ---: | ---: | ---: |
| Near | 7.6 / 11.9 | 5.1 / 8.9 | 12.6 / 21.1 | 9.9 / 17.9 |
| Mixed | 3.1 / 4.6 | 2.3 / 3.5 | 6.8 / 9.9 | 5.7 / 8.0 |

The wound interval includes catch-up simulation. The whole frame includes ranking, motion, draw submission and a blocking pixel read. The near median inside the render call was 1.9 ms for both versions. The GPU elapsed query medians were 3.35 and 3.62 ms. These intervals overlap.

In the last 24 contacts per body the near wound median fell from 8.8 to 6.0 ms. Pooling the near hit with its next two draws gave 432 frames per version, with the 95th percentile falling from 18.3 to 15.2 ms. Of the 144 near impact frames, 40 exceeded 16.7 ms before and 17 after. A new opening still needs its own fit. The first fitted mesh in each round took 2.3–2.4 ms before and 2.3–3.4 ms after across all nine calls. This stress test omits AI, airborne spray, scoring and networking. MacBook Air performance remains unmeasured.

## Equivalence

Two untimed 216-frame pairs compared every live index and mesh attribute plus every body's upload on every frame. All 2,304 mesh samples and 3,888 uploads matched byte for byte. The timed pairs also agreed on the random draw count and state, active motion count, first body's slot count, draws and triangles throughout. The last near frame had 716,816 triangles in 280 draws.

A separate fixed-clock input replay used three stationary Troopers with raised health. The first hit and surface mark arrived on the input tick in both versions. All 68 frames matched across camera, projected marks, health, particles, lights and draw counts. Both runs recorded 12 hits, 15 marks, 5,117 random draws and a 916-triangle patch on the first body. This pass checks timing in game ticks and excludes wall-clock measurements.

## Reproduce

Use a private Vite server for this checkout on port 58471 and keep Git object `010b533b9` available. The timing pass writes `summary.json` and `timings.json`. The input replay writes `input.json` and both traces.

```bash
mkdir -p tools/out/.scratch
out=$(mktemp -d tools/out/.scratch/gore6-crowdcost-XXXXXXXX)
function runCrowdCost {
  node tools/shot.mjs --port 58471 --url '/?map=range' --w 1280 --h 800 --dpr 1 \
    --wait 500 --timeout 360 --quiet --script tools/scripts/gore6-crowdcost.mjs \
    --out "$out/$1/end.png"
}
runCrowdCost timing
VIS_N=64 VIS_STATS=1 VIS_TARGETS=3 VIS_ITEM=smg VIS_HOLD=54 \
  VIS_DISTANCE=0.85 VIS_PITCH=-0.415 runCrowdCost input
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/anatomy \
  src/characters/surfaceWounds.test.ts src/gore/wounds.test.ts src/gore/cavitation.test.ts
npx tsc --noEmit
```
