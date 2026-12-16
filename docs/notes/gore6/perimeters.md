# Closing an irregular cut

The final stroke frees a section of the original surface. Its seams and patches of paint move with the backing. Follow the diagonal stitching on the last piece through its landing.

![Four, five and six cuts on the same jacket. Each row shows an incomplete path, the last attachments giving way and the result.](perimeters.webp)

These are controlled close-ups on a fixed pose in the Range. The [camera script](../../../tools/scripts/gore6-island.mjs) feeds finite strokes to the game. The final take adds a blast five steps after the last cut. The local film at `tools/out/gore6-1216/tissue/perimeters/phone.mp4` uses those renders at reduced speed, with OP2 effects edited to the motion.

## A single surface

[The perimeter search](../../../src/characters/anatomy/islandRim.ts) finds neighbouring intersections on the fresh stroke. It turns at the next real crossing on each line and accepts a closed convex face with four to six distinct sides. Width at each segment moves the inner edges towards the surviving material. Crossings on the extensions of the strokes, pinched sides, unsupported material, a deep opening at the centre and the opposing face of the same body cannot qualify. There are at most 28 pair tests and 12 walks over the eight recent lines. The existing three-sided cut and worn-web checks stay in place.

The [fitter](../../../src/gore/islandSurface.ts) clips the visible outfit triangles to six sectors of unequal area around the centre. It requires enough original surface under each sector. Each material corner retains UVs, ambient occlusion, colour and roughness. Each sector shares its rim with its neighbours. The [motion](../../../src/gore/islandMotion.ts) uses 18 tetrahedral cells between the two surface layers. A later hit can interrupt it. The opening only commits after a successful fit.

[The saved outline](../../../src/characters/anatomy/islandShape.ts) uses four 24-bit words for six pairs of 8-bit positions in a chart scaled to the patch. A packed direction fixes the chart orientation. It takes the same three texels and one opening slot as a triangle. The far mesh and the near shaders read the same shape. The nonmoving boundary is quantized to a fraction of a millimetre on the demonstrated pieces. The moving mesh uses the unrounded positions.

## Recorded checks

| Finite strokes | Fitted vertices | Last root free at tick | Minimum cell volume relative to rest | Fit frame CPU |
|---|---:|---:|---:|---:|
| Four | 128 | 73 | 95.5% | 2.4 ms |
| Five | 157 | 73 | 82.7% | 2.6 ms |
| Six and a blast | 142 | 70 | 73.5% | 2.7 ms |

Each final cut landed on tick 65, with one released patch on tick 66. No game random draws came from this field. The CPU figures are individual field update samples on a shared desktop. They exclude drawing and the initial surface strike. Playback includes poses and contacts sampled at 120 Hz. The camera follows the last piece down to an ordinary floor receiver. With `loops6=0` the six cuts remained, with no released panel or extra opening.

Use `SIDES=4 TILT=-0.26 ORBIT=1 N=124`, `SIDES=5 TILT=0.12 ORBIT=1 N=145` or `SIDES=6 TILT=0.47 TRACK=1 KICK=1 N=185` with the [three-sided setup](islands.md). The same query controls apply. Geometry tests cover reversed directions, alternate orders, 36 orientations, UV continuity, withdrawal of a support and recovery from a blast.

The solver still needs a local sheet carried by one bone. Concavities, very thin clips, large missing areas and paths through multiple independent pieces can keep the normal cut response. The geometry stays cosmetic and shares the existing quality and lifetime limits. A moving piece has two short-lived attachment points. It cannot be lifted twice from the same opening.
