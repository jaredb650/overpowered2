# What falls away when a cut closes

The third intersecting cut can free the material in the middle. The original stitching, finish and colour travel with the piece. It folds around two remaining attachments and can take another hit before both let go. The opening stays in the character’s saved surface, including on a detached limb.

![Three crossing blade paths, the lifted chest panel, its backing and its landing](islands.webp)

The cases pictured here are controlled in-game close-ups. The local film `tools/out/gore6-1216/tissue/islands/close.mp4` starts with normal-health Gimlet input and a closer replay of the last contact. The existing torso breakup is the dominant effect in those frames. The last two shots show the panel and its landing on a held pose. The film has game effects edited to the footage.

## Support and movement

[The perimeter check](../../../src/characters/anatomy/islandTopology.ts) tests the three finite paths, sheet normals, surviving width and backing. It also finds small webs between nearby round openings when enough material is lost at all three edges. It rejects a consumed centre, distant endpoints, other bones and the reverse side. Eight local sites are eligible. The tear fitter and the release each consume their own copy of the contact.

The next step clips original triangles into six sectors. A poor fit, missing surface or pooled character never opens a hole. Each accepted opening and the travelling mesh share the same three corners. The two vectors defining the perimeter fit in an ordinary three-texel opening using an octahedral direction packed in the tag. The CPU far representation and the shader use the same shape. A shallow opening can keep the existing inner mesh. Deep work, fire and other openings still request the full interior.

The [moving piece](../../../src/gore/islandMotion.ts) has 14 points, two skins, 49 links and 18 cells that resist changes in signed volume. It runs at 120 Hz, retaining velocity as each attachment lets go. Translating the whole piece through the shared part of a floor correction avoids crushing a narrow web in a single step. Both faces, the exposed wall and its middle layer use one draw. The landing shares the outfit field’s support budget and can spend a finite wet mark. Travelling waves remember which pieces they have reached.

## Checks

- [Player input](../../../tools/scripts/gore6-perimeter.mjs) with `ITEM=gimlet FRONT=1 N=85 INTERVAL=18 SIZE=.028 STOCK=1` aimed at three moving points. The game resolved the spread, hit geometry and damage. The Trooper started with 70 health and took two living hits and a third during the fall. The 6.78 mm inradius web appeared one step later. With and without `islands6=0`, all 91 frames agreed on health, camera position, shot count, wound count and the gameplay random counter. Both finished at 4,193 draws. No character or field random seed is changed by the feature.
- The [controlled film](../../../tools/scripts/gore6-island.mjs) uses `TILT=-0.20 ORBIT=1 ALL=1 N=135` followed by `TILT=0.38 TRACK=1 KICK=1 ALL=1 N=165`. On both, the final sweep landed at step 65 and 104 clipped vertices appeared at step 66. The last root let go at 73 and 70 respectively. The second run interrupts with a blast. The lowest individual cell retained 74.6% of its rest volume. A smaller web from three round contacts retained at least 57.5% on landing.
- In a diagnostic pass, removing an unnecessary full interior refit cut the first release from 9.5 to 2.4 ms on the local desktop. The two full recording passes measured 4.2 and 4.0 ms for the entire update including earlier strips. These are CPU samples on a shared machine. The initial cut, scene draw and shader compilation have separate costs.
- The character, gore and execution suites passed 2,740 tests with one skip. Tests cover restored surfaces, opposite faces, the 24 reserved slots, interrupted grips, wet transfer, a moving owner, low detail, instance reuse, volume and 20–120 Hz playback.

## Bounds

The free piece is local to a fitted area on one bone. A cut running off an edge, unsupported surface or crease crossing multiple bones can keep its regular incision without spawning a piece. The [perimeter extension](perimeters.md) supports closed convex faces of up to six strokes. Worn webs use the three-sided approximation. Surfaces already consumed by another effect may be visually hidden. Rooted cuts follow the character. Free pieces have no gameplay collider, expire after eight seconds and use a downward support probe. Only the hole persists after a distance change, storage or wake. Low quality keeps the original cuts. Medium admits one piece and high admits two. Up to three lifted openings share the body's existing capacity and yield to scripted cuts. `islands6=0` disables the feature independently of the smaller outfit strips.
