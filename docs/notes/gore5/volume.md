# Pressure through unmarked material

A contact now moves material beyond the detailed wound patches. The torso and four limbs share five fitted shapes per humanoid archetype. Each slopes through the bind pose, using the measured trunk outline and radii already used by the interior. A hit presses the nearest eight nodes of the affected region. Sliding contact adds tangential shear. Surviving edges exchange force. Deforming a cell produces pressure across all eight corners according to the first variation of its volume. The animated core pulls the grid back into place. A worn area transmits less, including wear stored before a patch went to sleep.

The renderer samples displacement and its slope at each surface vertex before skinning. Skin, fitted tears and backing share the motion. The normal correction comes from the same eight reads. The four local [surface patches](network.md) still handle the millimetre-scale splits and rim response. The grids move the surrounding material underneath those offsets.

## Cost and limits

- A torso has 140 nodes and 72 hexahedra. Each limb has 54 nodes and 20 hexahedra. Only two regions run on a body at once. They step at 120 Hz while selected by the close detail pass. A third region takes the oldest slot. A region sleeps at 320 ms. Support and both motion samples stay with the appropriate rig rows through [separation or a short bake](handoff.md). The largest two-region snapshot adds 6,208 bytes of arrays. Sleeping bodies save no regional motion.
- The five shapes reserve 392 additional texels within each existing 32 × 32 bone texture. The largest shipped skeleton still fits. No extra texture, mesh, draw or streamed vertex attribute is used. Region arrays are allocated on first use, retained across reuse and never exceed 11,392 bytes of typed arrays per instance. Disabled, hidden or unsupported surfaces skip the solve. The shader exits on the empty surface prefix of an idle actor.
- This is a small-displacement approximation over fitted sections, with separate regions and rig-driven joints. The head, hands and feet have no dedicated grid. There is no arbitrary cutting through a solid mesh. Material loss reduces coupling. An entirely separated row breaks it. The volume and detailed patches take the same contact and combine their offsets, with a 30 mm combined limit before the existing broader cavity. They do not share an iterative constraint solve or change health, aim, hit detection or the surrounding physics.
- Use `bulk5=0` to isolate the regional grid. The switches `tissue5=0`, `gore5=0`, `tissue4=0` and the existing detail gates also disable it.

## Reproduce

Run `tools/scripts/gore5-sheet.mjs` in the range via `tools/shot.mjs`. Set `SHEET_SIDE=1` for an oblique close-up of a measured contact followed by an overlapping group and a return to the first opening. Set `SHEET_ALL=1` to capture all 180 frames. The pose, camera and light are held so the shirt seam is visible. The trigger calls the character surface response directly and bypasses the usual spray, camera and score events.

The first strike in this replay drove the near row about 3.24 mm at contact and 6.34 mm after two steps. The opposite face stayed still for the first two steps, began moving on step three and reached 0.39 mm by step nine. These are peak grid node displacements before vertex interpolation, plating and edge falloff. The first 75 ms are much easier to see in slow motion.

The unit checks include all baked skeleton headers, pressure gradients, opposite-face delay, shear direction, overload, weaker old sites, interrupted motion, pooled reuse, culling, pose snapshots and a live Trooper lower-leg separation. Repeated contacts give identical uploaded state at common samples at 30, 60 and 120 Hz.
