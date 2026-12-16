# Where the strips meet the boot

![A pair of narrow strips slips through a planted toe in the first row, rolls around its sides in the second and travels farther as the toe lifts in the third](catch.webp)

Follow the **two long, pale-edged strips** across samples 50, 54, 65 and 76. The top row uses `?catch6=0`. Below it the same pieces roll around opposite sides of the planted boot. In the bottom row a prescribed ankle turn lifts the toe about a fixed heel. The dark scrap is a separate piece of clothing and can still pass through the boot.

## The second contact

The [original release](splinters.md) still takes the nine points, pose, spin and velocity of each strip from the broken connection. During flight each corner sweeps against the previous and current poses of nearby body parts and worn equipment. A toe rising under one end can turn the whole strip. The response includes motion around the joint, bounce and friction at the loaded corner. It acts only on the strip. The original socket stays open until the strip clears it.

The two close-ups use seven contacts at a measured shin site and the same release on sample 39. Times below count from the start of each 120 Hz run. The extra 0.34 radian ankle turn brought the contact point up to 0.80 m/s. Both strips kept the full 0.065 transfer allowance until their own first loaded floor contact and spent it once.

| Foot motion | First toe loads | First floor loads | Minimum toe gaps, mm |
| --- | --- | --- | --- |
| Planted, contact off | — | 57, 58 | −33.34, −38.03 |
| Planted | 48, 49 | 65, 72 | +1.76, +0.36 |
| Lifting, contact off | — | 57, 58 | −30.96, −39.83 |
| Lifting | 47, 48 | 72, 80 | +3.66, +3.07 |

The [capture script](../../../tools/scripts/gore6-catch.mjs) checks the corners against 276 posed foot triangles. It estimates the sign from the solid angle of the whole surface. Negative gaps indicate overlap. This check covers the front of the foot beyond 82 mm along its local axis, away from the open shin seam. It excludes shader displacement, cutouts and edges between sampled corners. A separate 180 Hz replay repeats the earlier radial impulse at sample 82. The first strip reached the floor at 78 and the other at 96.

## Cost and limits

- The game uses rig capsules, a sloped capsule fitted to the source boot and local boxes for recognised worn equipment. A neighbour uses the rig dimensions. These approximations can miss edges and narrow gaps. Moving plates and hands have isolated tests. The film focuses on the boot.
- Each awake strip checks its source and at most one visible nearby humanoid, sampling six entries of the existing live list per update. Each rig contributes at most 17 bones and eight gear candidates, examining only the first eight children of a bone. A missing equipment box is cached privately for ordinary position attributes of up to 512 vertices. Only four surfaces reach the 120 Hz solver.
- Characters receive no impulses or marks from the strip. Hidden, collapsed and severed regions drop out. Contact with an unseen neighbour or a discarded surface can be missed. A sleeping strip needs an existing disturbance to wake. There is no new query on the hit path, physics body or scene traversal.

## Replaying the comparison

The local folder `tools/out/gore6-1216/catch/` holds the four-second 1280 × 720 film, scripts, comparison report and paired traces. The first second runs at gameplay speed. In this take the falling target cleared the strip. The full 103-frame input pair matched in aim, player position, health, sites, five hit events, 17 wound handoffs, strip trajectory and 11,344 random calls with stacks. The two close-ups follow at half speed. The ten focused test files passed 114 tests, including the same ankle turn at 30, 60, 120 and 240 Hz.

Start a private Vite server, then run the following in the code checkout with an unused scratch path. Append `&catch6=0` to the URL for the control. Use `LIFT=.34` for the moving boot, or `LIVE=1 AUDIT=1 SITE=shin WEAR=0 HOLD=75 N=103` for the input replay.

```sh
CHECK=1 FIRST=18 FOV=27 YAW=.04 TURN=-.18 RISE=.115 node tools/shot.mjs \
  --port "$PORT" --url '/?map=range' --w 1280 --h 720 --dpr 1 --wait 0 --quiet \
  --script "$PWD/tools/scripts/gore6-catch.mjs" --out "$SCRATCH/run.png"
```
