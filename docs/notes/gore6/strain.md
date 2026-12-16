# A scored section can finish opening as it moves

A single diagonal pass leaves four partially cut cells on the fitted Trooper. In the Range pose, motion pulls the last supporting edges of two cells apart. Watch the upper part of the right bank lift away from the exposed backing. The other two stay joined. The wound count stays at one.

![Matched Range crops at contact, 17 and 33 ms. The top row fixes connectivity at contact. The lower row lets strained edges give way.](strain.webp)

The [local film](../../../tools/out/gore6-1216/tissue/strain/strain.mp4) shows a single stroke and a camera move in half time. This is a controlled surface test with the arms clear. The fitted body, pose, solver and render are the game's.

## What changed

A [finite cut](cuts.md) can leave one pending plane per pressure cell if every crossing it needs is already damaged. A stronger score replaces a weaker one. Only a fully separated face changes the interpolation used to move the visible surface. The new face also interrupts connecting spokes and load paths at that same 120 Hz step. This can happen between two render frames.

[Strain](../../../src/characters/anatomy/strain.ts) measures how far the two ends of a weakened connection actually moved apart during a capped step. Relative shear counts less than extension. Pure compression, a common translation, a held offset and relaxing motion spend no material. A rotated joint is measured in a common frame. A round puncture can weaken pressure and shear without inventing a cut plane. When an edge finally tears, part of the separation becomes [permanent](plastic.md). That transfer preserves the displayed position. Sleeping grids take no additional steps.

One shared buffer holds the preceding stepped positions. Another accumulates the changes in rest shape so the order of the links cannot alter their loads. Unfinished planes use up to 288 bytes per torso, 80 per limb and 72 per head. No new texture or draw is needed. This is destruction on a fitted grid. The model does not remesh every individual fibre. A sharp score can finish on the first step. A weak or distant hit may never finish it.

## Measurements

| Time since stroke | Exhausted connections | Separated cells | Still scored |
| --- | ---: | ---: | ---: |
| Contact | 5 | 0 | 4 |
| 8.3 ms | 7 | 1 | 3 |
| 16.7 ms | 9 | 2 | 2 |
| 33.3 ms | 9 | 2 | 2 |

The setting `strain6=0` held at five and zero. The Range pair used 165 draws after contact in both cases. The maximum difference between corresponding grid points was 2.59 mm at 50 ms. Across the whole 1280 × 720 frame, 33,819 pixels differed by more than 32 levels in a colour channel at 33.3 ms. Zero crossed that threshold on the first contact frame. Lower thresholds include lighting variation.

The [unit fixture](../../../src/characters/anatomy/strain.test.ts) uses the same model without animated joint rotation. It finishes all four sections by 33.3 ms. It gives identical saved cut data at 30, 60 and 120 Hz, including after resuming an independent mid-motion save. A sweep of 1,600 combinations in that fixture yielded 222 cases with at least one delayed division after the first stroke and 169 after the return. These are controlled combinations of position, direction, width and depth. They do not estimate the frequency in gameplay.

Run [the capture](../../../tools/scripts/gore6-strain.mjs) on a private Vite port with `?map=range&noLamp=1`, 1280 × 720, DPR 1 and `VIEWS=4,5,6,7,9,14,22,40,71`. Add `&strain6=0` to repeat with the change disabled. For the film use `FILM=1 N=96 STROKE=10 ANGLE=0.68 TURN=-0.94 RISE=0.025 FOV=38` and 60 fps. The earlier tissue, bulk, fracture and cutting switches remain authoritative.
