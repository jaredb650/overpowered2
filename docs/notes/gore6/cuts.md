# Cuts through the material grid

![Shipped Trooper, third pass. The left is the previous development build. The right includes the cut grid and the new layered walls.](cut-control.webp)

A finite blade sweep can weaken and break the actual links in a fitted body volume. A later impact loads the remaining material. This is independent of the 32 visible mark slots and the 96-site wear cache. The new behavior is enabled in the development build. Use `cutting6=0` to isolate it or `gore6=0` for the previous checkpoint.

The solver tests the cut plane against sloping cell edges. Depth, distance along the stroke, remaining skin and muscle affect failure. A shallow pass can leave enough material to transmit load. A return can complete the same cut. A deep channel or repeated puncture can also weaken nearby edges. Enabled edges share shear. Each pressure cell loses strength as its edges fail. A fully divided cell drops the common pressure constraint. Broken spokes in overlapping detailed patches and interrupted surface strips stop those paths from reconnecting the opening.

A divided cell stores which nodes lie on each bank, plus its dividing plane. The vertex shader samples the bank under the vertex. The deformation, its slope, the load from a subsequent contact and attachments use the same side. One spare component per node carries this to the renderer. No texture growth, extra shader loop over marks or new draw per cut is needed. The existing fitted tear mesh adds a thin chipped bevel and individual layers of flexible material. Deeper bundles lag behind the first movement, lose support independently and expose the existing hard layer. Repeated overlapping slots prefer the latest fitted edge.

![One pass, a third pass, a later nearby surface impact and a crossing sweep, in reading order.](cut-stages.webp)

## Evidence

[The range scene](../../../tools/scripts/gore6-incision.mjs) holds a Trooper with arms lowered to expose the front of the plate. It uses game wound calls with blade dimensions in the ordinary range. It does not run hit detection or an execution. The first pass intersected 10 links and disconnected 3. A reverse pass increased that to 4. The third disconnected 7 and separated two pressure cells. The crossing cut raised the affected total to 21.

The saved 246-frame movie plays at quarter speed, previous on the left. With `INCISION_PAIR=1`, the script also renders the same simulation with just the two banks interpolated back together. At frame 98 the change affected 75,007 pixels by more than 10 levels in at least one channel. The repeat with the real banks restored changed 147 pixels from the first draw. Redraws are noisy around thin highlights. This isolates the change to the interpolation, separate from the two-build comparison.

The block tests cut across all 20 edges and 12 pressure constraints between two sections. A new contact just above or below the division produces zero movement on the far side. A shorter stroke leaves a path around its end. Two overlapping strokes close it. A regression test fills both mark caches, bakes the body and restores it before the next contact. The character, wound, division and cavity suites passed 391 tests.

## Intersecting cuts

Each new plane stays if it separates a pair of corners that could still move together. A cell can divide at most seven times, leaving eight independent corners. Returning on an existing line costs no additional storage. Loading, interpolation, cross-joint attachments and surface bridges all honor the saved divisions. A pocket that no longer contains any corner carries no load.

A single division still uses the existing component. Further divisions point to one or two spare texels at the end of the character's own texture. This leaves the texture size and the other material channels unchanged. A regular 17-bone rig has space for 148 four-plane records. When the spare area fills, the renderer uses the first division for the remaining cells. The physical simulation retains all divisions.

The three-way block test visits all eight sections in three cut orders. Once the first movement settles, loading one corner leaves the other seven still. The tests also check the full seven-plane packing, fewer spare texels, copying, reload and release. 355 character and tissue tests passed.

Use `INCISION_CROSS=1 INCISION_PAIR=1` for the 246-step renderer check. It deliberately overlaps 14 strokes at one site. In the same pose at step 193, rendering only the last plane per divided cell changed 67,486 pixels by at least 10 levels in one color channel. Restoring the full divisions changed 507 from the first draw. This measures the effect of different interpolation, including changes to reflections. It does not measure a physical gap in pixels.

## Bounds

The render mesh still requires a fitted opening to show a separate edge and still has a two-stroke detail limit. Thin features below cell spacing may weaken a few links without separating a whole cell. This pass does not detach an arbitrary chunk of a character's skinned mesh or change the rules for a gameplay severance.
