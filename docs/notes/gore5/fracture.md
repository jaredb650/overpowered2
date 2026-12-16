# Fractures at a measured opening

The sixth contact in the Trooper thigh replay leaves two jagged ends joined by a narrow strip. The seventh removes that strip, seals each cut face around a recessed core and opens a view through the shaft. The same sequence across a rib reveals the organ underneath. The timing follows the opening's remaining hard material and fracture progress. Different contacts can reach those states earlier or later.

## Where the faces come from

The near patch intersects the current interior's rigid bone triangles with the eight sides of the opening in bind space. The interior shader removes the corresponding column. A closed chain of intersections supplies the perimeter of a new cut face. Two ends can share a strip only if their original triangles connect. This matters on shins and forearms where separate shafts follow the same rig bone. The thinner end limits the strip's width. The ends shorten as the fracture advances.

These triangles use the existing torn-surface mesh, material and skeleton. Each section follows its source bone with full weight. A second opening can cut across it. Detaching or restoring a part rebuilds the section from the existing damage cells. Switching interior detail refits the roots to the newly selected mesh. None of this changes the shared anatomy asset, snapshots, gameplay fracture state, joint motion or timing.

## Reproduce

Run [the range fixture](../../../tools/scripts/gore5-fracture.mjs) with `tools/shot.mjs` at 800 × 600 and `--shots 0`, using a private Test Range URL and separate output directories for `?map=range&fracture5=0` and `?map=range&fracture5=1`. It holds the pose and camera still at each site and replays measured surface contacts through `Character.wound`. It records the fifth through eighth contacts and counts connected components from the patch indices. Use `?gore5=0` to turn off the full pass.

| Site | Contact | Fracture | End faces | Connected pieces | Added vertices | Added triangles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Thigh | 5 | 0 | 0 | 0 | 0 | 0 |
| Thigh | 6 | 0.314 | 2 | 1 | 89 | 150 |
| Thigh | 7 | 0.946 | 2 | 2 | 80 | 130 |
| Rib | 6 | 0.314 | 3 | 2 | 81 | 135 |
| Rib | 7 | 0.946 | 3 | 3 | 63 | 100 |

The measured view used the 35,460-index interior. The two final frames with both openings present drew 168 calls each. The new version added 230 triangles in total. The 97,587-index hero interior at the same thigh sample used 131 additional vertices and 220 triangles at contact six, then 122 vertices and 200 triangles at seven. The fracture does not force the hero interior.

## Cost and limits

Fitting happens on wound edits and interior detail changes. It reuses the bind-space triangle cache. Each of the six existing close-up patches can test up to 512 candidate bone triangles, retain 112 intersection segments and fit six ends. Empty sites add no geometry. A partial contour, a blended joint or an opening beyond the near budget can retain only the shader cut. A head wound keeps its separate authored treatment. The new ends have no collision or independent physics.

A local Linux Node probe on the Trooper thigh, shin and rib at both interior levels measured median section generation times of 13–60 microseconds per opening after warmup. The first uncached call, including spatial bounds and runtime warmup, took 4.3 ms. The probe counted emitted vertices and faces. It excludes the rest of the patch build, buffer uploads and drawing. Mac hardware performance remains unverified.

The [geometry tests](../../../src/characters/anatomy/strata.test.ts) check rigid roots, connectivity, depth limits, pose changes, snapshots and random draws. The [Trooper tests](../../../src/characters/anatomy/boneSections.test.ts) cover both detail levels, the two shafts of a detached leg, independent damage after adoption and pool reset.
