# Motion across a strand

[The membrane pass](parting.md) put folds and vessels on a bending strand. The new [section motion](../../../src/gore/organMotion.ts) changes its silhouette. A pull narrows it. On landing it spreads sideways, with the underside planted. A passing boot compresses the nearest supported fold and the next fold follows. A second press adds momentum to the same wave.

## Timing on the mesh

A straight, sleeping strand rests on a flat support. One full press lands at its centre. The table gives the fitted vertical diameters in millimetres, measured from the nine vertices of each ring in the shared position buffer. The next full fold is 11.5 cm along the strand.

| Fold | 0 ms | 17 ms | 33 ms | 67 ms | 100 ms | 167 ms |
|---|---:|---:|---:|---:|---:|---:|
| Pressed | 67.65 | 56.91 | 52.60 | 59.32 | 68.21 | 67.92 |
| Next | 62.64 | 62.41 | 60.92 | 56.28 | 57.27 | 65.41 |

The centre had already begun to rebound at the neighbouring fold's lowest sample. Both rings gave identical samples at 33 ms intervals through 167 ms at 30, 60 and 120 Hz. The step uses the strand's game time, capped at 1/30 second, with up to four spring substeps.

## What carries through

- [RopeField](../../../src/gore/rope.ts) reads predicted lengths before the six constraint iterations. Measuring during the first iteration counted the preceding link's correction twice. In a loop held at 1.75 m across, the largest error in midpoint polygon area times link length fell from 16.6% to 2.51% against the relaxed loop. This approximates volume under sustained load. Fast pulls use a limited, smoothed strain.
- An area-preserving ellipse follows the existing transported frame. Projecting world up into the section keeps the bottom down as the strand rolls. A vertical strand oscillates along its material axis. Normals use the inverse transpose of the same deformation. Floor support comes from the solved points and cached heights. A wall contact contributes an impulse.
- [Boot plants](../../../src/gore/tracks.ts) work even on a dry tread. A plant must be within 5.5 cm of the cached surface height and the point within 1.2 cm of its supported height. [Local wound contacts](../../../src/gore/index.ts) use the nearest location on each existing centre line and share the impulse between its two samples. At unit scale the reaches are 15 cm for a plant and 7.5 cm for a world contact.
- A sleeping strand can ripple without waking its physics. Once the wave settles, its extra mesh uploads stop. Reanchoring and release keep the pulse, frame and original wet time in `aFold.w`. Newly released ends taper over 140 ms. A fresh allocation resets all four arrays and the release state.

## Cost and limits

The 14 existing slots each add ten link strains and eleven values each for support, displacement and velocity. Typed array payload totals 2,408 bytes. The mesh still has 21 rings of nine vertices per slot. A contact checks at most 14 strands, rejecting distant ones before examining the points or links. The response adds no rays, colliders, random draws, mesh attributes or draw calls. The original Verlet positions, constraints, owner transitions, support checks and lifetimes remain authoritative.

This is a local approximation. The strand has no new collision volume. Tight bends can cross, world contacts can reach through a thin gap and the floor uses height samples. The wall impulse does not track a persistent wall normal. The checks below use CPU mesh data with a flat support fixture. They cover an interrupted press, dry plants, loss of support, the first landing frame, a five-minute clock jump, transfer, release, pool eviction and matching physics with `viscera4=0`. They do not measure hardware frame rate or player-camera visibility. The master `gore4=0` also disables this response.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/organMotion.test.ts
```
