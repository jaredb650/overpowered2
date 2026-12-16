# Wet treads in motion

The raised tread block carries a wet patch up the back of the tire. Two parts peel off on the way up. Watch the lower left pair at the same instant after the quad passes. The upper image uses `sling6=0`. The lower one shows what the tires still have to print. On the right, a concrete barrier catches two of the drops.

![A quad throws wet film from its tires. Two matched road views show thinner tracks. Two wet marks on the barrier feed separate runs.](sling.webp)

## From road to wheel and back

[Wet transfer](transfer.md) already measures the pickup at a supported tire and retains 86%. A fresh pickup of at least 0.13 glove loads can shed at 4.2 m/s rim speed or above. The first edge releases up to 21% of that retained pickup and the second up to 28%. Intervening marks thin the available film. Only an accepted flight spends ink. Later prints shrink in width, length and strength as the tire empties.

The twelve blocks alternate across the tire. The launch point follows the actual width, stagger and raised radius of the painted block, including lean and steering. The wheel can cross both angles in one frame. Its tangent points back and up relative to the hub, with a small outward component along the axle. The drop inherits hub travel. Faster rotation strips the drop earlier. The vehicle clock determines release and the [liquid clock](liquid.md) controls the remaining flight.

A swept world hit chooses the destination. The same trajectory shapes the long wet tongue and the smaller lobes behind its tip. A glancing hit with room on a vertical box face leaves 18% in a mark attached to that face. The balance feeds [runoff](flow.md). Road hits can feed the ordinary small pools. An unsupported fall leaves no mark. The sweep uses world geometry and does not test characters. Tracks keep their continuous smear. Only the trailing motorcycle wheel throws clear.

A conventional road stain enters the liquid inventory when its ink first flies. A measured reservoir already accounted for the pickup. Its return reduces `picked` by the accepted amount. A reset invalidates the old reservoir even if the new map has a full pool.

## Checks in the Range

At 60 Hz, two normal-speed passes used the same quad, two pools and 17 m/s initial speed. Each of 120 frames matched in position, wheel spin, pickup and random call count. All 90 random call sites matched in sequence. Both passes collected 2.496 glove loads through 21 pickups.

| Measurement | Sling off | Sling on |
| --- | ---: | ---: |
| Released and landed | 0 | 8 |
| Ink released | 0 | 0.705128 |
| Ink paid for road impressions | 2.093327 | 1.401284 |
| Remaining on tires | 0.053233 | 0.040148 |
| Paired tread marks | 24 | 20 |
| First block footprint relative to control | 100% | 68.82% |

The accepted liquid finished as 0.646919 in pools and 0.058209 in residue. Both the pickup balance and the liquid balance stayed within 3 × 10⁻¹⁵ across the captures. The slower 0.35× pass uses smaller simulation steps. It released 0.703004. With the barrier, six drops reached the road and two reached the wall. Some ink was still moving at the cut.

The Jackal landed eight drops and the motorcycle landed two. The six-wheel Bastion reached eight simultaneous flights, landed nine in total and kept three refused portions on its tires. The shared limit includes pending gear drops. Level 1 allows two. Level 0, a starved renderer, captured stains and releases beyond seven metres skip this work. The same road checks, six liquid probes and hose geometry budget apply. No detailed pool fields were allocated in these runs.

The player-view comparison added at most two draw calls. The 95th percentile of the instrumented tire update and liquid sync combined was 0.3 ms with sling and 0.1 ms without on this Linux RTX 4090 machine. The sample includes capture instrumentation. Mac hardware and a networked pair were not measured here.

## Repeat

Use a private Vite port and fresh output paths. The script stages genuine pools and a moving vehicle. For the clean view it hides the HUD and viewmodel, adds a fill light and pans from the wheels to the receiving surface. Use `&slingPlayer=1` and `SLING_TRACE=1` for the player camera and random call traces. Append `&sling6=0` for the control. Disabling `transfer6`, `liquid6`, tire transfer, wet transfer, shed drops or liquid sheets also prevents release.

```sh
npm run anim -- sheet --port 58463 --url '/?map=range' \
  --script tools/scripts/gore6-sling.mjs --frames 32 --every 32 --wait 1500 \
  --out tools/out/sling-capture/studio

frames=tools/out/.scratch/sling-capture-road
mkdir -p "$frames" tools/out/sling-capture
SLING_FILM=1 SLING_N=246 SLING_SCALE=.35 node tools/shot.mjs \
  --port 58463 --url '/?map=range' --wait 0 --script tools/scripts/gore6-sling.mjs \
  --w 1280 --h 720 --dpr 1 --quiet --timeout 300 --out "$frames/end.png"
ffmpeg -framerate 60 -i "$frames/%03d.webp" -an -c:v libx264 -crf 14 \
  -pix_fmt yuv420p -movflags +faststart tools/out/sling-capture/sling.mp4

npx vitest run --no-fs-module-cache --maxWorkers=3 src/vehicles/drive/sling.test.ts
```

For the barrier set `SLING_N=274` and append `&slingWall=1`. For real time use `SLING_N=120 SLING_SCALE=1`. Use `&slingRig=jackal`, `&slingRig=bastion` or `&slingRig=moto` for the other vehicles. Each run writes `sling.json` alongside the frames with wheel dimensions, launches, landings, prints, balances and probe counts. Keep that record with the capture.
