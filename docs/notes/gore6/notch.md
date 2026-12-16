# When a cut turns inward

The blue wedge inside the V stays on the jacket. The two arms of the L come away together, still carrying their stitches. A second impact catches the L before its last attachment lets go.

![Four, five and six finite cuts in the Range. Each row follows the last stroke, release and the resulting opening or falling piece.](notch.webp)

## Finding the material that remains

The [perimeter search](../../../src/characters/anatomy/islandRim.ts) still checks at most 28 pairs of recent strokes and follows at most 12 paths. It can turn inward where the other branch of a finite stroke ends without another crossing. It gives the [original convex faces](perimeters.md) priority.

An inward corner can put the average of the corners outside the material. Instead, the search finds a hub from which the whole remaining outline is visible. It tries up to 20 triples of offset lines and keeps the point with the most clearance. A valid hub needs 8 mm on every side. Reversed edges, a second winding around the hub and outlines more than 122 mm from the hub fail the fit.

The [surface fitter](../../../src/gore/islandSurface.ts) clips the original jacket triangles, retaining their texture coordinates, finish and shading. A narrow arm can lose its tip while most of its area still passes the coverage test, so every tip needs original material. A [previous hole](../../../src/characters/anatomy/islandTopology.ts) centered on an arm also blocks release. A hole in the notch can remain separate. The [14 moving points](../../../src/gore/islandMotion.ts) still support 18 volume cells. Summing the six sector normals keeps an L facing out even if three alternating corners wind backwards.

The [saved opening](../../../src/characters/anatomy/islandShape.ts) still uses one slot and three texels. The unused fraction of the shape code selects the concave distance test. The near shader and the far mesh measure the nearest point on six finite segments and use crossings of a horizontal ray to decide which side is inside. Ordinary openings skip this calculation.

## Recorded checks

These are controlled close-ups on a held Trooper in the Range. The [capture script](../../../tools/scripts/gore6-island.mjs) sends contacts to the character and its material field. It leaves the usual fabric effects enabled. The local silent film at `tools/out/gore6-1216/notch/notch.mp4` plays 120 Hz samples at 60 fps. The final stroke lands at step 65 of each take and the opening appears at step 66.

| Shape | Input order | Clipped vertices | Last attachment free | Lowest cell volume relative to rest | Fit update |
|---|---|---:|---:|---:|---:|
| Dart | Forward | 108 | 73 | 83.6% | 2.6 ms |
| V | Reversed strokes | 172 | 73 | 93.0% | 2.9 ms |
| L | Reversed strokes and creation order | 186 | 70 | 88.2% | 2.8 ms |

The L touches the floor at step 117. Timings are single CPU samples of the field update on a shared machine, excluding the original strike and rendering. Each field used zero game random draws. With `notch6=0`, all five V strokes remained and no panel lifted. All 118 random counters agreed. The convex comparison produced 98 identical frames with both clocks aligned.

The WebGL2 check reads the shipped shader on a 128 × 128 grid at five depths per saved opening. All 245,760 samples agreed with the CPU on which side of the edge they occupied. The largest difference was 0.000031 mm. [Geometry tests](../../../src/characters/anatomy/islandRim.test.ts) also cover a three-point star, every closing side, both creation orders and 36 sheet orientations.

Run `tools/shot.mjs` on a private port with `--url '/?map=range' --script tools/scripts/gore6-island.mjs --wait 0 --w 1280 --h 720` and a fresh output path. Set `GPU=1 ALL=1` and one row of options.

| Take | Options |
|---|---|
| Dart | `NOTCH=dart ORBIT=1 N=107 TILT=1.57 RADIUS=.009 WIND=1` |
| V | `NOTCH=v TRACK=1 N=118 TILT=.045 RADIUS=.0105 WIND=-1` |
| L | `NOTCH=l REVERSE=1 WIND=-1 TRACK=1 KICK=1 N=180` |
| Convex comparison | `SIDES=6 N=98 SYNC=1` with and without `&notch6=0` |

This extension shares the [existing limits](islands.md) for quality, attachment, lifetime and storage. Paths that need multiple hubs or span different bones retain the ordinary cuts. A crossed path cannot lift as one panel. A smaller closed face at a crossing can still qualify independently.
