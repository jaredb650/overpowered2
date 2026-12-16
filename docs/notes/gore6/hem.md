# Where the loose edge lands

Watch the dark fold cross the toe. The other half stays pinned. The top row has `hem6=0`. The middle row repeats the same motion with contact enabled. In the bottom row the heel stays planted while the toe lifts. Columns show steps 53, 61, 68 and 77.

![The loose edge passes through the boot in the first row, slips down the side in the second and rides the rising toe in the third](hem.webp)

## How it moves

The [two halves of the outfit](fabric.md) share four nearby surfaces from the [rigid strip solver](catch.md). The selector uses the closer of the two cloth centres, so the free half can still meet a hand far from its pinned half. The original bone keeps its existing tangent guard while either side is attached. After both halves leave and clear the bone, they can hit it again. The contact history resets when ownership moves to a severed branch.

Each free point sweeps between successive poses of a capsule or worn plate at 120 Hz. The first pass through the fabric links finds the deepest contact at each point and limits friction by the load. The remaining passes keep that point outside the surface while its neighbours fold. A turning toe can lift one edge faster than the other. Sliding off the edge frees the material immediately. The character receives no force or mark. The original floor contact still decides when the loose side can leave a damp print.

The free halves use their own measured backing depth, up to 10 mm, with up to 3 mm more for the arc under a straight cell. The boot gets a little wider toward the sides to match its measured sole. Applying the full depth at a pinned edge made one test flap hover and changed which side broke free. The pinned side now uses just its lining thickness.

## In-game checks

The [Range capture](../../../tools/scripts/gore6-hem.mjs) compares the default with `&hem6=0` on the same game build. All three close-ups use a held pose and direct contacts through the wound planner. Each pair matched camera, ankle pose, contact count, health, material and release step. The loose half came off at step 49. The turning shot adds a 0.28 radian ankle rotation. Each loose side spent its own print allowance once on the floor.

| Case | Minimum gap with contact off | Minimum gap with contact on | First floor step off → on |
| --- | ---: | ---: | ---: |
| Soft fabric, planted | −37.50 mm | +1.51 mm | 61 → 75 |
| Soft fabric, lifting | −39.60 mm | +1.72 mm | 61 → 82 |
| Stiffer panel, planted | −15.71 mm | +0.96 mm | 68 → 74 |

The probe measures detached outer and lining vertices against 276 posed foot triangles. A negative gap means overlap, estimated from solid angle. Only the toe beyond 82 mm along its local axis is checked to avoid the open shin seam. The test excludes pixel cutouts, shader displacement and spaces between sampled vertices.

A separate 103-frame player input replay at 60 Hz matched all five hits, 17 wound handoffs, health, grip states, release frames and 11,344 random calls with stacks. On the falling character the largest change in a soft cloth centre was 295 mm in flight and 152 mm at rest. The paired Animation Studio sheets matched all 20 camera samples. The five-second local film `tools/out/gore6-1216/hem/hem.mp4` starts at gameplay speed and plays the close-ups at half speed.

## Cost and limits

A warm Chromium comparison on the planted rig measured median motion time of 8.59 µs off and 12.50 µs on per awake patch at 60 Hz. The median paired increase was 3.91 µs over 26 alternating batches of 640 updates per mode. This CPU test excludes fitting, rendering, floor queries and mesh writes.

The selector reads up to six live enemies per update, considers the source and one nearby humanoid, and uses the strip solver's existing bone and gear limits. A free piece resting only on a posed surface stays active so it can fall when the surface moves. Sleeping patches skip selection. The existing quality and fabric controls still apply. Fitted shapes can miss tight corners, deeply embedded starts and candidates outside the four closest surfaces. General wall contact is outside this pass. Hands and moving plates have isolated tests. The measured close-ups focus on the boot.
