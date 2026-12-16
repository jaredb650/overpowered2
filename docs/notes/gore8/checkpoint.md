# Gore 8 • Damage through the body

Gore 8 builds on the [public Gore 7 release](https://github.com/jaredb650/overpowered2/commit/7fd1258bbcf99e0e9a4fb0d1f949204b512ef696). The changes are on `feat/gore8-1216`. Reload that build with `?gore8=0` to compare the same contact with [Gore 7](../gore7/checkpoint.md). The public site still runs Gore 7.

The easiest place to see the change is behind the ribs. Watch what happens when the same opening grows through hits three, four and five. Material first gives way at the rim. A deeper contact exposes the inside wall of the fitted organ. The missing region stays in place during movement.

![A fifth contact in the same pose, with Gore 7 on the left and Gore 8 on the right](interior.webp)

## What moves

[Pressure](../../../src/characters/anatomy/mountedPressure.ts) now travels both ways between the torso grid and the flexible tissue mounted to it. Six [signed-volume constraints](../../../src/characters/anatomy/tetra.ts) per grid cell give the interior up to 432 tetrahedra. The solve works in a common frame as the torso bends. It skips inactive cells, releases scored attachments and stops transmitting pressure through a separated edge. This reaction stays within the tissue simulation. Combat impulses and the skeleton keep their original inputs.

The [solid rim](../../../src/characters/anatomy/solidShell.ts) follows the actual skin triangles around a developed opening. It has two radial bands across 20 sectors, up to 120 points and 240 tetrahedra. The generator draws exterior faces and cut walls. It removes unsupported islands and refines the visible boundary once. Missing sectors stay missing on subsequent hits. The two masks fit in the existing 64 bytes per remembered site. The loader also accepts earlier snapshots.

![Adjacent contacts break through one another's edges](layered.webp)

The [local solver](../../../src/characters/anatomy/solidMotion.ts) shares the existing fibre clock with steps of at most 1/120 second. It applies two passes over edge and volume constraints and can exchange load with six nearby strands. Stretched material can keep a crease. Matching material points keep their motion through a refit or a live transfer. A sleeping pose preserves its shape without replaying the old impulse.

A [blade crossing](../../../src/characters/anatomy/solidDamage.ts) checks both depth bands against the finite sweep on the same bone. The comparison below starts with an existing opening. A contact that misses it, crosses the far side or stops short of the deeper layer leaves that material in place.

![A blade intersecting an existing opening](cross.webp)

## What survives separation

Both lungs, the heart, the liver and the stomach use their fitted [membranes](../../../src/characters/anatomy/organVolume.ts). Four inward levels and a shared centre divide each shape into tetrahedra. [Marching tetrahedra](../../../src/characters/anatomy/organCut.ts) joins the cut wall to the membrane using shared crossing vertices. Overlapping channels remove the union of the affected material. The enclosed volume supplies the loss fraction. In the five-contact Range sample the right lung lost about 1.2%, 5.4% and 6.9% of its initial volume at the last three contacts.

The live replacement uses the existing skinned patch. The shared organ hides only when the replacement is visible. A [near slice](../../../src/characters/anatomy/sliceOrgans.ts) takes the retained cut geometry into the normal plane clipper, with original skinning and culling. Missing organs and those scheduled to spill are excluded. A distant slice keeps the cheaper shared interior.

![A loose lung retains its depression and exposed edge as the piece rotates](spill.webp)

A loose piece uses a different instanced mesh. It inherits a [directional depression](../../../src/gore/organInertia.ts) and [wet cut surface](../../../src/gore/membrane.ts) from the lost volume and its weighted centre. Several openings on one organ become a single combined mark on that piece. This is an approximation of the mounted surface. It keeps the existing physics body, motion, support planes and pool. Delayed cuts keep numeric injury values without holding a character reference. Reusing the slot clears the mark.

## Scope

The solid solve is local to developed near openings. Single punctures and distant actors retain cheaper effects. The fitted organ volumes are cut and moved using the existing torso field. They do not each run a whole independent soft-body simulation. Skin and coatings still use authored surfaces. Very small contacts can fall between samples. Unsupported material leaves the local solve and the usual debris systems handle the aftermath. Character pooling, wound history and near-detail budgets still bound persistence.

## Reproducing the comparison

Start a private Vite session in this checkout with an available port. The sample below uses 58146. Keep the owner's port free.

```bash
OP2_NO_HMR=1 npm run dev -- --host 127.0.0.1 --port 58146 --strictPort
```

From another terminal in the same checkout, capture the matched Range view. The script name follows the [previous comparison](../gore7/checkpoint.md). The Gore 8 probes are opt-in.

```bash
dest="tools/out/.scratch/gore8-check-$(date +%s)"
mkdir -p "$dest"/{off,on}
for side in off on
do
  url='/?map=range&noLamp=1'
  if [ "$side" = off ]
  then
    url="$url&gore8=0"
  fi
  SOLID=1 MOTION=1 FILM=1 HZ=120 N=5 FAMILY=2 R=.024 TAIL=40 START=18 \
    node tools/shot.mjs --port 58146 --url "$url" --w 1024 --h 576 --dpr 1 \
    --wait 0 --timeout 220 --quiet --script tools/scripts/gore7-seams.mjs \
    --out "$dest/$side/end.png" > "$dest/$side/log.json"
done
```

Use a fresh destination for each take. For the flyout, add `EJECT=1 TRACK=1 STEPS=18 DIST=.65 YAW=.11` and set `TAIL=95 START=82`. For the crossing blade use `SLICE=1 FAMILY=1 N=3 R=.017`. Stop the server and follow the project's scratch policy afterward.

| Reload option | Effect |
| --- | --- |
| `gore8=0` | Return to Gore 7 |
| `pressure8=0` | Use the previous one-way mounted motion |
| `solid8=0` | Disable the local solid rim, including the extended surface refit |
| `organs8=0` | Disable fitted organ removal and its handoffs |
| `gore7=0` | Disable both Gore 7 and Gore 8 for the older comparison |

## What was checked

The comparison uses the December 16 public base `7fd1258bb`. The first-person burst uses a high-health target for repeated contacts. The material and execution recordings precede the last startup optimization. The production check on `db32e00cf` repeated the five measured contacts on every preset with the same resulting damage, lost volumes and retained slice index counts.

| Check | Result |
| --- | --- |
| Production Range | Three player-input hits per preset. The separate five-contact test on the same skin triangle produced 0, 450, 418, 210 and 110 solid vertices on each preset. Both older settings produced zero. No WebGL errors or lost contexts. |
| Sustained fire, multiple targets, pellet contacts and Low | 204 paired samples matched on health, contact record, marks, camera, random stream and draw counts. The largest visible increase was 3,540 triangles. |
| Held surface close-ups | 614 paired steps matched in camera, contact data and random draws. The ejected piece matched in position and rotation. The retained opening added one draw after separation in this sample. |
| Executions | Ten paired 60 Hz local runs, 1,778 compared frames. All tracked camera, hand, pose, damage, event and movement timings matched. All ten returned control on the next simulation tick. |
| Pool reuse | Twelve rounds of repeated contacts per page. Each round ended with 286 geometries in the renderer. An injury never survived the next reset. |

The execution set covers `katanaSkewer`, `katanaCuts`, `katanaBisect`, `katanaYSplit`, `claymoreReaper`, `claymoreSaltire`, `claymoreFours`, `furrowSwitchback`, `furrowRam` and `furrowTwist`. The sandbox selected the variant. The recorder waited for the melee prompt and used game input. Two pre-existing body overlap warnings appeared on both sides, on frame 99 of Ram and frame 103 of Twist. Both followed death with the head 6.38 or 7.96 cm above the floor, inside the world probe's 8 cm radius. No player overlap occurred. Other scenes, crowd interactions and online co-op were outside this sweep.

On the optimized revision the full suite passed 11,469 tests, with 11 skips and one todo. The public release checks also passed all 89 asset and startup tests and all 283 demo tests. A previous six-worker run on the shared machine exceeded two timing limits. The prepared split took 15.62 ms against 12 ms and squad AI averaged 0.344 ms against 0.3 ms. Both files passed together on a single worker and then in the four-worker full suite. The limits and game code were unchanged. This leaves some timing variability under load.

## Browser cost

The machine ran Chromium through ANGLE on an RTX 4090 at 1152 × 648. Timings include a one-pixel GPU readback unless marked CPU. They describe short local samples and cannot predict frame rates on an M1 MacBook Air.

| Replayed input, 192 frames per setting | Gore 7 median / p95 | Gore 8 median / p95 | Median draws |
| --- | --- | --- | --- |
| High | 5.95 / 11.2 ms | 5.9 / 12.3 ms | 274 on both |
| Low | 4.9 / 9.6 ms | 4.4 / 8.4 ms | 183 on both |

The input table was measured before the final optimization. On High the slowest individual frames reached 49.4 ms and 43.8 ms respectively. An ordinary burst spends many frames outside the new path. A separate close test repeatedly developed the same opening to isolate that work.

The final pass builds reusable volumes for the first-wave husk and trooper during existing contact preparation. It skips intact columns during clipping when the core survives. In eight alternating production runs the median **sum of CPU work over the first five contacts** fell from 19.65 to 16.60 ms. With 200 warmed contacts per revision the median / p95 went from 0.70 / 1.20 to 0.60 / 1.10 ms for the direct wound call. Including the next render and GPU readback the same comparison was 2.80 / 4.40 to 2.70 / 3.90 ms. This measures the optimization within Gore 8. The cheaper Gore 7 renderer does less work on repeated close hits.
