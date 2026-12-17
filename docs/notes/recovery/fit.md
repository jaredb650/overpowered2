# Checkpoint 6 · Shoulder clearance, palms and load release

The first [contact pass](contact.md) stopped the clearest intersections through the middle of the body. Watching the shoulders in profile showed that the narrow capsule left room for a sleeve to slip inside the corners of the vest.

- The vest now has a rounded, massless Rapier box fitted below the shoulder pivots. Forearms and palms can meet both the vest corners and the original chest. Sleeves slide over the vest using its lower friction. The [rig](../../../src/characters/rig.ts) now describes a short centered contact pad for each glove in addition to the existing longer hit target. Body mass, hit targets and the original crowd groups remain. The [joint test](../../../src/gore/alwayson.test.ts) measures the new rounded shape against every opposing collider. The original capsule calculation and limits are unchanged.
- A twisted trunk brings the opposite wrist farther across. A supported sit-up steadies the spine as the actor comes upright. A failed push lets the arms slip out to the side, loses leverage in 90 ms, then finishes folding. Death releases the push gain immediately.
- A body can be carried on a thigh or the heel of a hand with neither chest nor pelvis touching the platform. At rest the remaining portion of the eight-contact check looks for limb support in that case. This fixes a body staying behind when the lift descends.
- The Office can move a solid door more than the width of a limb on a long frame. The wake check still sees one complete sweep. While the door is carrying a body, the physics hooks now see the intermediate hinge positions when a frame already has multiple substeps. The last step restores the exact authored transform. Whole panels use a centered collider and damaged ones can pivot at the origin. No additional simulation step is requested.

## Evidence

607 tests across 33 files passed. [New cases](../../../src/gore/selfContact.test.ts) include an elevated body held by one palm and a hinge swing with both collider origins. The existing double-door, moving lift, interrupted push, heap, broken joint, limb-loss, low-gravity and bracing checks keep their previous limits.

The same [survey](../../../tools/scripts/recovery.probe.ts) as the [baseline](audit.md) produced the following results in ordinary falls. Each penetration column counts frames over 35 mm in the original driven-bone capsule test. Normal overlap at the shoulder socket is excluded.

| Rate | Active frames before / now | Forearm | Hand | Head | Physical get-ups |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 Hz | 1,950 / 2,006 | 589 / 0 | 376 / 0 | 21 / 0 | 16 / 16 |
| 60 Hz | 3,937 / 3,994 | 1,163 / 0 | 708 / 1 | 26 / 0 | 16 / 16 |
| 120 Hz | 8,368 / 8,139 | 2,313 / 0 | 1,463 / 0 | 0 / 0 | 16 / 16 |

One fast tumble still has a hand overlap at 60 Hz. Two forearm samples exceed the limit in the separate 120 Hz forced-entry cases. Limbs, cloth and props can still clip at the edges of contact shapes.

A second check uses the Trooper mesh captured by [the Range fixture](../../../tools/scripts/recovery-range.mjs) with `MESH=1`, plus the survey with `RECOVERY_SURFACE=1`. The estimate fills between front and rear chest triangles in a 4 mm grid, limiting the extent of projecting gear. It measures rigid vertices in chest space, excluding the top 80 mm of each sleeve and vertices with less than 97% weight on the tested bone. The number of sleeve samples with at least one tested vertex over 30 mm inside the estimated vest went from 1,929 to 17 at 60 Hz, counting left and right separately. This is an approximate visual cross-check for one model. A true intersection between arbitrary animated meshes is more expensive and outside this pass.

The saved comparison uses the same release as the first contact pass. Reproduce the side fall with `TAKE=fall HEADING=2 N=110 FROM=5 SKIP=1 EYE=-0.58,1.14,-0.94 FOV=48 FOCUS=chest FOLLOW=0.44 DETAIL=1 W=1280 H=720`. Compare the standard settings to `?recovery=0` on the Range.
