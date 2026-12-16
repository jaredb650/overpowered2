# A second cut through a moving patch

Follow the centre seam and the blue mark to its right. The top row has `recut6=0`. The bottom row shows the same contact with parting enabled. The right side hangs on for another three steps while the other side pulls clear. The original opening stays put.

![Two matched Range takes at steps 69, 71, 73 and 75. The whole patch falls in the top row. The two portions turn apart in the bottom row.](recut.webp)

## How the second contact works

The [contact test](../../../src/gore/islandRecut.ts) projects the moving surface into the short path of an existing character hit. The owner, generation and bone must match. A miss leaves the patch alone. A crossing needs two finite rim intersections on opposite sides of the hub. A concentrated impact can also part the sheet along its local shear. Both need enough load and depth across the tilted surface. Heat weakens the backing. A broad push or a short stroke can still shift the whole patch.

The best aligned pair of spokes divides the [six wedges](islands.md) into two connected groups. Each gets at least two wedges and 12% of the fitted area. The original clipped triangles keep their atlas coordinates, colour, finish and stitches. A fresh bevel and dark lining follow the actual subdivisions of the new edge. The shared hub and cut spokes now have independent positions and velocities. The [solver](../../../src/gore/islandMotion.ts) keeps all 18 volume cells, the existing substep clock and any uncut fastenings. It removes the links across the parting line.

Each portion carries its own [heat](heat.md), pending scorch, release time and wave history. The two landing probes share the existing field budget. Both print area and the remaining wet allowance divide in proportion to the original fitted triangles.

## Range checks

The [capture](../../../tools/scripts/gore6-recut.mjs) uses controlled contacts on a held Trooper. Each perimeter closes at step 65 and lifts at 66. The table gives local step numbers. The 60 fps film starts at game speed, then shows the sleeve at one third speed and the crossing at half speed.

| Take | Parting | Original vertices | Release steps | Floor steps | Lowest cell volume vs rest |
|---|---:|---:|---:|---:|---:|
| Four sides, concentrated impact | 68 | 132 → 72 + 60 | 69, 68 | 94, 95 | 79.4% |
| Five sides, heated sleeve | 73 | 152 → 76 + 76 | 92, 73 | 181, 167 | 82.1% |
| Six sides, crossing stroke | 70 | 169 → 80 + 89 | 73, 70 | 127, 125 | 76.4% |

The sleeve shot ends at step 101. A longer run matched its first 102 motion samples and continued through landing. The arc faded after step 157. The sleeve spent 0.100 of its 0.110 wet allowance. Each plate spent 0.065 across both portions.

* The Animation Studio pair matched all 16 camera samples. With the feature off the six-sided patch stayed whole and released at 70. Both settings matched health, wound count, opening count and random counters for 171 steps. A 108 mm offset miss matched the moving patch in a run with no second contact for all 171 steps.
* A separate [player input replay](../../../tools/scripts/gore6-perimeter.mjs) lifted a small web during a fall. Both modes produced identical 91-frame traces, including 3,716 random draws. This checks ordinary play. The three filmed partings use the controlled contacts above.
* Warm Chromium timings on a local desktop measured 20.83 µs for the whole piece and 25.00 µs for both portions per 60 Hz update including mesh writes. Median contact, division and construction of the two meshes took 81.25 µs. These are 26 alternating pairs of 16 copies, 24 updates each, after ten warmup pairs. Rendering, scene changes and support queries are excluded.

## Limits and reproduction

Parting needs the spare high-detail slot, a patch radius of at least 9 mm and 25 ms since lift. Only one further division is possible. A stroke follows existing spokes and can kink at the hub. Loose material has no gameplay collider, so a contact still needs to reach the original character or its matching severed branch. The effects use the original distance, expiry and execution exclusions.

Run `tools/shot.mjs` on a private port with `--url '/?map=range' --script tools/scripts/gore6-recut.mjs --wait 0 --w 1920 --h 1080`, a fresh output path and `FILM=1`. Use one row per take.

| Take | Environment |
|---|---|
| Pressure | `HZ=60 SIDES=4 TILT=-.31 RADIUS=.0115 FACING=-1.28 YAW=.57 TURN=-1.15 UP=.10 WHEN=68 N=116 DIST=.405 LOAD=1` |
| Sleeve | `SIDES=5 BONE=5 Y=1.25 X=.29 Z=.09 SKIN=.045 RADIUS=.008 SCALE=.58 DIST=.273 YAW=.72 TURN=-.66 HZ=180 N=102 WHEN=73 HOT=1 ANGLE=.1 UP=.018` |
| Crossing | `YAW=-.28 TURN=.52 SIDES=6 FACING=1.3 N=171` |

Use `N=293` for the extended sleeve trace. For the crossing, add `MISS=1` or `OMIT=1` for the two miss checks. Use `BENCH=1` alone with the crossing settings for timing. The paired image uses `LOCK=1 FIRST=64` and 16 Animation Studio frames at 16 ms intervals.
