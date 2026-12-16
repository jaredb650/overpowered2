# One spill across three moving plates

One drop lands on a hinged work surface. It crosses two joints, reaches the exposed edge and falls onto a sliding tray. The left crop shows the [earlier solver](flow.md) at 2.72 seconds. The right shows the new path at the same instant.

![The earlier pool stops on the middle plate. On the right, a drop falls from the third plate into a spreading patch on the tray.](spillways.webp)

The [range trigger](../../../tools/scripts/gore6-spillways.mjs) adds three adjoining Rapier boxes and a lower tray, with matching visible surfaces. It moves them before physics steps, hides the viewmodel and HUD, and releases one measured flight 44 mm above the first plate. The two narrow plates are each 80 mm wide. The hinge turns 0.31 radians. The tray moves 310 mm into place and another 85 mm while carrying liquid. The game supplies every transfer, drop and mark.

| Support | First wet, current | Earlier amount at 5.12 s | Current amount at 5.12 s |
| --- | ---: | ---: | ---: |
| First plate | 240 ms | 0.11487 | 0.14030 |
| Middle plate | 384 ms | 1.41513 | 0.11332 |
| Lip | 528 ms | 0 | 0.15483 |
| Tray | 1,184 ms | 0 | 1.12155 |
| Total | | 1.53000 | 1.53000 |

The 28 transfers across the joints and 13 falling drops move the original 1.53 units. The largest absolute balance error was below 1.6e-15 across 320 steps. Nothing was lost, sprayed, lifted or left in flight. The control loads only the four earlier liquid modules from `965aef584` in the browser. The paired captures matched on camera, hinge angle and tray travel.

## What changed

- Each [wet field](../../../src/fx/poolBed.ts) tracks the fullest point on each of its four edges. The inlet pauses briefly so another edge can feed. An obstructed edge backs off while the others stay available. A transfer needs a fresh check beyond the actual lip. A rejected handoff leaves the sender's cells untouched.
- A continuous joint can feed every 160 ms. A free drop takes 320 ms to gather. Up to seven cells across and three deep contribute. On surveyed, aligned panels the receiver preserves that width. A bank stops the spread at the checked landing. An angled surface retains a thin wet film behind the receding edge. The middle plate can borrow colour from both neighbours while the surfaces meet.
- Each [reservoir](../../../src/fx/liquidPools.ts) keeps up to five prior support identities, even when the source moves or its field retires. It cannot feed a prior support. Mixtures inherit the higher hop count and combine their lists. If the list would overflow, the pool stops draining. Travelling films and flights keep their existing five-transition limit when settling. A free spill from a reservoir uses the final hop, so that catch can still spread and supply [wet contact](transfer.md) without starting another circuit.
- A moving plate needs a new obstacle survey before it can spend liquid. If an upright wall tips during a run, the head can detach into a swept flight in its new pose. A full flight queue leaves that dose on the wall until a slot opens or its original deadline expires. Contact, pickup and the drawn pool share one dose. In the 7, 60 and 120 Hz tests a boot on the moved tray took exactly 0.48 units. A boot on the old footprint took none.

The original limits still apply, including eight detailed fields, 20 pools, 16 flights, six support checks per frame, and at most two surveys within those checks. The area and admission rules in [surface flow](flow.md) still matter. A wide panel can exceed the reach of the receiving tile. Narrow, distant or excess deposits can remain small ellipses. The most recent inlet and outlet supply the colour stencil. A fast obstacle can move between surveys. The exact arrival count and timing can vary with the frame rate.

`liquid6=0`, the earlier liquid controls and `liquidSheets=0` disable the measured path. `poolFlow=0` disables detailed fields. No new gameplay, network, random number, texture or drawing system is involved.

## Checks

The moving fixture used at most five checks per frame, with no shared random draws inside liquid sync and no WebGL errors. Three 308-frame runs after warm-up at 60 Hz measured mean liquid sync times of 0.046 ms earlier and 0.074 ms now. The 95th percentiles were 0.1 and 0.2 ms. The separate [range load test](liquid.md) reached 20 pools on both paths, with median and 95th-percentile sync times of 0.2 and 0.4 ms for both. Its peak of eight counted probes includes two launch checks. These are local Chromium CPU readings at 1280 × 800 on an RTX 4090, quality 3. Small differences are sensitive to timing noise.

The [fixed starting pose replay](streams.md) with seed 33 matched all 188 samples, five shots, four hits and 1,721 shared random calls in order. A separate ordinary range replay matched all four hits and the first 3,049 calls. That pair already differed in supplied volume at frame zero, before a pool existed. The first differing call at frame 54 involved ragdoll audio. Those two runs finished at 3,340 and 3,348 calls. Neither used a seam.

The [Rapier tests](../../../src/fx/spillways.test.ts) also cover a third joint with a sideways panel, both edge stencils at once, a raised bank, a separated plate, an upstream support moving around to the far end, a spent hop budget, slot reuse, full pools, full flights and disabled controls.

## Reproduce

Use a private dev server. Set `OP2_STUDIO` to a checkout with Animation Studio when needed. Set `SPILL_BEFORE=1` and use a new output folder for the earlier take.

```sh
studio=${OP2_STUDIO:-$PWD}
script=$PWD/tools/scripts/gore6-spillways.mjs
out=$(mktemp -d "$studio/tools/out/.scratch/spillways-XXXXXXXX")
scene='/?map=range&contract=outpost&autostart=1&dev=1'
port=58454
(
  cd "$studio" || exit 1
  npm run anim -- list
  SPILL_LOG="$out/sequence.jsonl" npm run anim -- sheet --port "$port" --url "$scene" \
    --script "$script" --frames 33 --every 160 --wait 2500 --out "$out/sequence"
  SPILL_LOG="$out/film.jsonl" OP2_ANIM_TRIGGER="$script" node tools/sheet.mjs \
    --port "$port" --url "$scene" --script tools/anim/probe.mjs --frames 321 --every 16 \
    --wait 2500 --keep --pick 16 --cols 4 --out "$out/film.png" > "$out/film.json"
)
ffmpeg -loglevel error -framerate 125/2 -i "$out/film-frames/f-%04d.png" \
  -an -vf fps=60 -c:v libx264 -pix_fmt yuv420p -crf 15 -movflags +faststart "$out/spillways.mp4"
SPILL_COST=1 node tools/shot.mjs --port "$port" --url "$scene" --script "$script" \
  --w 1280 --h 800 --dpr 1 --wait 0 --timeout 360 --quiet --out "$out/cost.png" > "$out/cost.json"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx src/render/{Decals,poolFlow,BloodMap,decalSheet}.test.ts \
  src/gore/{wetContact,wetPairs,wetWorld,streams,tracks,blood,pour}.test.ts src/vehicles/drive/wetTread.test.ts
```

For the load test use the shot command with `OP2_FLUID=profile` in place of `SPILL_COST=1`. For the input checks use `/?map=range` with `SPILL_REPLAY=1 STREAM_SEED=33` or `OP2_FLUID=play OP2_FLUID_TRACE=1`. Give each run separate filenames.
