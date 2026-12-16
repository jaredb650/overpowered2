# Cutting through the rigid layer

![The first pass, the return, the widened notch and a crossing cut](kerf.webp)

The bright piece at the centre of this opening is part of the Trooper's built-in rib cage. An edge now removes a wedge along the stroke where the actual surface, length, depth and accumulated wear allow it. A shallow pass has a floor. A return can open it the rest of the way. The lining includes the cut through each intersecting shaft. Crossing strokes can remove parts of earlier faces. The outfit folds by up to 9 mm at the strongest crease so repeating a stroke cannot pull a panel through the backing.

[The cut solver](../../../src/characters/anatomy/kerf.ts) traces each of ten wedge planes through the rigid triangles owned by the impacted bone. It orders the segments into closed contours, triangulates each loop and clips the triangles by all remaining faces. The generated triangles share the existing surface detail draw. The skin and soft interior have their own [material response](cuts.md). The rigid wedge follows the bone's transform. It does not cut through several joints from a single contact or make two new independently simulated limbs.

## Continuity and limits

* The first rings of the ribs, sternum and clavicles are now closed at both detail levels. The other end already tapered to zero. This adds 94 triangles on the detailed humanoid and 48 on the lighter one. No new vertices or texture space.
* At most two lines receive fitted geometry on a close body. Per line the solver accepts up to 4,096 source triangles, 288 segments on any plane and 480 new triangles. A missed surface, an ambiguous open contour or an exhausted limit leaves the original hard layer. An active slot only enables the fragment cut after a successful fit. Soft wear and divided material cells survive a failed fit.
* An interior detail change fits the new source geometry. A severed piece can carry the material records of its parent, but only cuts on that branch can contribute rigid detail. The most detailed moving edges are disabled at distance. Retiring an old line can retire its visible lining. Existing authored cuts and the outcomes of combat are unchanged.
* The geometric tests measure area and orientation on closed boxes with shallow, full, oblique and reverse passes and separated islands. The Trooper tests check three angles, a reverse pass, two levels, snapshot restoration, a pool reset and separate owners on a leg. A separate sweep of five angles, five depths and both detail levels on the centre of this model found a section on all 50 passes.

## Repeating the comparison

Use the [controlled Range shot](../../../tools/scripts/gore6-incision.mjs) with a Vite build. The fixture uses game wound calls at a held pose. The camera moves in the video. For the measurement it stays still. The test retains all the other tissue, light and damage. A diagnostic draw hides the new faces, another restores the uncut hard surface, then a final one restores everything. Temporal rendering leaves a small background difference between successive draws at a fixed clock.

At 1152 × 648 in the fixed view at step 112, the uncut control changed 3,760 pixels by more than 3 levels on at least one 8-bit channel. Hiding the lining alone changed 422. Repeating the full render changed 59. The comparable vertical test showed more frame noise. Use the geometry tests for exact coverage.

```sh
INCISION_RIGID=1 INCISION_PAIR=1 node tools/shot.mjs --port "$PORT" --url '/?map=range' \
  --script tools/scripts/gore6-incision.mjs --w 1152 --h 648 --dpr 1 --out "$OUT/end.png"
```

Set `INCISION_ANGLE=1.45` for a cut through the clavicle end. To capture the orbit, omit `INCISION_PAIR` and add `INCISION_ALL=1 INCISION_ORBIT=1`. The 246 frames are at 120 Hz. The local evidence video plays them at 30 Hz. The off switch is `cutting6=0`.
