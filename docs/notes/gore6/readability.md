# Close light on moving characters

The fitted starter light washed out the chest before the first hit and again around 320 ms into the [long burst](crowdcost.md). Its intensity stayed at 140 as the body turned through the beam. At 2.36 m, muting that light alone during drawing dropped near-white coverage around the entries from 10.36% to 0.23%. The flash, spray and room lights were still running.

![Same inputs before above and after below. The central Trooper keeps blue cloth, the Gunner keeps brown sleeves and the Husk keeps red muscle.](readability.webp)

The columns show a Trooper at 1.53 m after 50 ms, another at 2.36 m on the first frame, the Gunner after 100 ms, the Husk after 67 ms and the long burst after 700 ms. These are player-camera crops without the HUD.

The [spotlight calculation](../../../src/render/materials/patch.ts) keeps the colour and slope of the incoming beam through a peak channel of 10, then smoothly approaches 13. The surface still determines the reflection. [Clothing and skin](../../../src/characters/material.ts) respond the same way before and after contact so the first hit cannot dim the entire actor. [Openings](../../../src/characters/anatomy/interior.ts) share the curve. There is no timer, outline or exposure adjustment.

Only narrow, linear-falloff beams qualify. The effect fades as the light source moves from 1.5 to 2 m away from the camera. In [co-op](sync.md) a teammate's matching lamp also qualifies when close to the lit surface. Distant body materials, the Elite's existing lamp ceiling, the wide Headlamp, the Sump helmet lamp and world materials keep their own lighting. Reduced bloom can affect neighbouring pixels.

## Matched inputs

The [range replay](../../../tools/scripts/gore6-readability.mjs) uses normal health, stationary targets and 60 Hz fire input. Distances are starting positions. Each sample covers five projected entry radii, capped at 8.5% of canvas height with a four-pixel minimum. Overlaps count once. White requires all RGB channels at least 230. Red requires R ≥ 45, R > 1.45G and R > 1.25B. Passing effects can cross the sample.

| Scene | White on first draws | White in first 100 ms | Red in first 100 ms |
| --- | ---: | ---: | ---: |
| Trooper 1.53 m | 11.50% → 1.15% | 11.82% → 0.29% | 0.27% → 15.64% |
| Trooper 2.36 m | 11.20% → 1.12% | 10.36% → 0.27% | 0.80% → 15.49% |
| Trooper 3.80 m | 8.90% → 1.50% | 7.38% → 0.41% | 5.72% → 12.33% |
| 2.36 m, 530 × 332, every third draw | 7.67% → 1.31% | 8.41% → 0.88% | 2.34% → 19.34% |
| Gunner 2.36 m | 0.77% → 0.68% | 0.75% → 0.24% | 22.47% → 41.55% |
| Husk 2.36 m | 3.75% → 0.28% | 3.25% → 0.07% | 36.84% → 60.04% |

For the twelve-hit replay starting at 0.85 m with extra health, the same 100 ms windows from tick 19 onward went from 7.53% to 0.65% white. Removing the lamp, dimming it to 1, fitting only the wide Headlamp or moving out to 15.6 m kept white coverage unchanged. The wide beam still washed out 10.87%. Ten pixels in an empty 1280 × 800 room shifted by one RGB level.

All twelve pairs matched hits, health, random draws, camera, sampled HUD strokes, particle and draw counts. A four-triangle difference late in the long burst also appeared between two baseline runs. On an RTX 4090, 120 alternating GPU measurements per shader at a fixed pose gave medians of 1.23 → 1.29 ms at 2.36 m and 1.69 → 1.78 ms late in the long burst. Four separate full replays with blocking pixel reads measured 5.9 / 12.8 → 7.0 / 15.5 ms median / p95. Run medians varied from 5.0 to 8.9 ms on the shared machine.

## Replay

Use a private Vite server on `$PORT`. For the long burst omit `VIS_STOCK` and set `VIS_N=64 VIS_HOLD=54 VIS_DISTANCE=0.85 VIS_PITCH=-0.415`.

```bash
mkdir -p tools/out/.scratch
out=$(mktemp -d tools/out/.scratch/readability-XXXXXXXX)
for pass in off on mute; do
  query='&readability6=0'
  if [ "$pass" = on ]; then query=''; fi
  lamp=''
  if [ "$pass" = mute ]; then lamp=mute; fi
  READ_LAMP="$lamp" VIS_N=16 VIS_HOLD=12 VIS_STOCK=1 VIS_TARGETS=3 VIS_DISTANCE=2.36 \
    VIS_PITCH=-0.13 VIS_HUD=1 VIS_PROBE=1 node tools/shot.mjs --port "$PORT" \
    --url "/?map=range$query" --w 1280 --h 800 --dpr 1 --wait 500 --quiet \
    --script tools/scripts/gore6-readability.mjs --out "$out/$pass/last.png"
done
node tools/scripts/gore6-readability.mjs "$out/"
READ_LAMP=mute node tools/scripts/gore6-readability.mjs "$out/"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/render src/characters/anatomy/{materialResponse,impact,heat}.test.ts src/characters/kit.test.ts src/fx/{clarity,contactVisibility}.test.ts
npx tsc --noEmit
```
