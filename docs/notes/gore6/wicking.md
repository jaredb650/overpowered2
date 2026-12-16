# Light and liquid on an open edge

The long bright line on a fresh slash used to survive the blood underneath it, especially under the character light. Most of the interior went black at the same time.

![First contact on an actual swing and an orbit through a return and two crossings](wicking.webp)

The outside and the fitted lining now follow the [same opening front](../../../src/characters/anatomy/identitySurface.ts). The score still arrives immediately. The banks open over the original 75 ms window, and wet colour follows the path of the contact over roughly half a second. A return keeps the existing stain. Local loss from the stored layers controls the amount available at that station.

* The [outside](../../../src/characters/material.ts) uses the blood map at its existing sample. The finish darkens along the grain, spreads further on fabric and breaks into flecks over chipped metal. Heat suppresses that wet finish. Drying takes the shine back out.
* The [inner wall](../../../src/characters/anatomy/interior.ts) carries the stain down the original fitted lining. Opening width and depth decide how much diffuse fill reaches the base, using the strongest opening at a crossing. The cavity keeps its relief and the hard layer shows through.
* This is a material response on the existing geometry. It reuses the current reads, the tissue state and the contact clock. It adds shader arithmetic at near cuts. It has no independent liquid volume or fluid transport. The far path is unchanged.

## Verification

Use the Range with and without `wicking6=0`, at identical resolution. `cutting6=0` or `gore6=0` also disables the effect.

1. The [input replay](../../../tools/scripts/gore6-traverse.mjs) used `DIST=1.1 HZ=120 N=88 START=12 END=28 Y=1.413 MACRO=1 BOTH=1 ANGLE=0.57 FAR=0.50 RISE=0.18 FOV=38 FILM=1 AUDIT=1`, 1280 × 720 and `?map=range&noLamp=1`. The blade made contact at step 26. Health went from 70 to 43. The two complete input logs, including contact geometry, draw totals and 493 random draws, matched byte for byte.
2. The [held pose](../../../tools/scripts/gore6-wicking.mjs) used 1152 × 648 and 120 steps at 60 Hz. It retraces the first cut, crosses it and supplies liquid at two contacts. Use `?map=range` for the light and `?map=range&noLamp=1` for ambient. The age test compresses the dry fraction to steps 80–104. Each pair matched on every step including layer wear, stored coverage, freshness, triangle and draw counts. The pristine ambient images matched exactly. The two pristine lamp images differed by at most 3 out of 255 per channel.
3. To isolate pale edges, count pixels with all channels above 110 and channel spread below 92 among pixels that changed by more than 18 in any byte. With the light at step 80 the count fell from 14,538 to 8,339. The ambient run at that step fell from 2,481 to 630. On the moving input close-up at step 48 it fell from 328 to 194. This is a local image check, sensitive to camera, lamp and exposure.
4. The after clip cuts from first person to the same swing at half speed, then to a controlled camera move with an extra crossing (`WICK_ALL=1 WICK_MODE=orbit`). All 208 frames decode. The 508 character, surface, slide and reservoir tests passed.

The capture logs, script and final clip live in `tools/out/gore6-1216/wicking` and `tools/out/gore6-1216/source/wicking-{proof.py,film.sh}` in the main checkout.
