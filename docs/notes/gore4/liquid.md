# A sheet, its strands and the second contact

The existing impact puff already had an irregular camera-facing web, mist and streaks. The new surface lives in world space. Adjacent pairs of moving endpoints hold a perforating film. As its thin patches open, bent filaments stay attached to their own tips. Each tip hands its position and velocity at the exact pinch time to the existing dragged blood particles. At close range every other trailing end releases a smaller drop. All this uses the blood clock, the lit hose mesh, the blood instance ring and the original stain queue. A smaller entry web and exit splash leave space to see the tear. Gameplay contact remains immediate.

A subsequent primary impact, kick burst or explosion tests the current spans. One impulse per finger changes its velocity and brings the break forward. A grazing hit can take one pending mark from an untouched strand. Equal drop counts and seeded quiet decals keep this finite. No new calls to gameplay randomness. No new network data. [Supported landings and runoff](runoff.md) can now leave a small, spendable impression. These never refill the pool or splash map.

## Limits

- Use `liquid4=0`, `liquidSheets=0` or `gore4=0` for the previous path. The feature starts on primary blood puffs of scale at least 0.9 and half-size at least 0.12 m. Captured impacts, small pellet satellites and dedicated scripted flurry effects retain their existing behavior.
- Under 5 m, eight fingers, seven connecting patches, twelve drops and at most three marks. Through 12 m, four fingers, four drops and one mark. Low or starved rendering uses that smaller version only through 6 m. Beyond those distances or at capacity, the original puff remains.
- Six simultaneous sheets, with background launches limited to two active slots. Up to two launches, three pressure checks and ten world queries per frame. Those queries cover a shared floor and one forward plane per launch, then at most six support checks shared with runoff. The floor usually comes from navigation. A failed support check leaves no mark.
- Each airborne sheet uses at most 180 triangles. Natural breaks finish by 264 ms. Its original released particles live at most another 999 ms. A wall run can continue after these retire. These are local approximations. The shared plane can miss side obstacles, a burst can reach through unprobed geometry, and already detached particles continue independently. The contact test uses a chord through each curved strand.

## Evidence

The range probe emitted one fixed puff, then either nothing, a kick five metres away or a nearby crosswise kick at 80 ms. The values below count submitted patches, connected fingers and released particles. Holes can make a submitted patch invisible before retirement.

| Blood time | Uninterrupted | Nearby kick |
| --- | --- | --- |
| 80 ms | 7 / 8 / 0 | 7 / 8 / 0 |
| 144 ms | 2 / 8 / 0 | 0 / 4 / 6 |
| 160 ms | 0 / 8 / 0 | 0 / 0 / 12 |
| 256 ms | 0 / 0 / 12 | 0 / 0 / 12 |

The distant miss reproduced all three positions and landing times exactly. The nearby kick moved the same three seeded marks by +0.802, +1.161 and +1.456 m along X. Their observed times changed from 480, 576 and 816 ms to 464, 592 and 832 ms. This controlled pass stepped the FX clock by 16 ms and used the range collision queries and decal renderer.

A separate run held simulated fire on the range with a stationary-spawn, high-health Trooper at a fixed 60 Hz game step. Eight SMG hit events yielded four moving sheets, 24 redirected fingers, 48 released drops, 12 booked marks and zero remaining sheets. Hit counts vary with the game rolls. The paired Animation Studio comparison uses a seeded isolated puff with the viewmodel hidden, at normal and quarter speed. The first full-detail pass had straight radial lines. Varying the folds and opening necks earlier made the strands separate in the 96–160 ms interval.

Run the checks from the game checkout.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/fx/liquid.test.ts src/fx/layers/blood.test.ts src/fx/layers/hose.test.ts src/fx/splashback.test.ts src/fx/stains.test.ts src/fx/recipes/kickBurst.test.ts
```

All 40 checks passed, including trajectory handoff, 7 Hz versus 120 Hz marks, local misses, a single grazing strand, capture isolation, retained hose geometry and saturation. The local handoff in `tools/out/gore4-1213/liquid/` contains `liquid.mp4`, `range.json`, `probe.mjs` and `sheet.mjs`. Use the range URL `/?map=range&contract=outpost&dev=1&autostart=1` with the probe through `tools/shot.mjs`. In Animation Studio, use the sheet trigger with 30 frames every 32 ms, 2500 ms wait, and a private game port. Set `OP2_PRESS=1` to repeat the nearby kick.

## Visibility through the first frames

![Previous release above, new liquid below. Three rapid contacts at ticks 1, 3 and 19 and a broad event at ticks 5 and 12](readability.webp)

The later integration pass uses a quieter film on light rapid contacts. A weak join can separate immediately, exposing the original mark through the spray. Individual ropes have narrower waists, the sheet tears earlier, and a less reflective core holds its colour over white cloth. Broad events retain all their initial joins. The mist around one large rupture spreads on either side of its real sheet, freeing the centre sooner. When no sheet is available, the existing fallback keeps its original coverage. The controlled raised-health bursts in these captures reached the same three chest locations by region, on the same frames and with the same recorded damage on the saved build and development build. Contact positions can differ as the actor moves. Use the video to see motion and the photographs to inspect visibility.
