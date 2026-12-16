# Before the jaw comes loose

On a walking Trooper, the lower teeth are still coming back together when the next contact breaks several crowns. The arch opens again, carrying the gaps with it. A later break leaves one branch supporting the jaw. When that support goes, a single loose piece takes the remaining teeth.

![Paired Range crops. The left column has the new motion disabled. The right column shows the first opening, another opening after tooth loss and a separate landing.](cranium.webp)

The [local film](../../../tools/out/gore6-1216/cranium/cranium.mp4) has three close views at 1280 × 720 and 60 fps. The first follows a patrolling Trooper through five measured surface contacts. The middle shot follows a normal-health enemy hit through player input, recorded at 120 Hz and shown at half speed. The last follows a separate wounded body onto the floor at normal speed. Only the middle shot applies gameplay damage. The other two use the Range, the posed mesh and the wound planner to control placement. The close camera is an additional render after the gameplay step.

## Motion and ownership

[Facial trauma](../../../src/gore/facialTrauma.ts) reads both surfaces of the current wound while they are still available. [The motion solver](../../../src/gore/seatedFace.ts) measures the distance to the fitted lower arch and to each socket independently in head space. A small follow-up can change the velocity of a part already moving. A push from below can stop the arch. Once loaded, surviving parts also respond to changes in velocity at the moving chin, including a stop against the floor. This measures the motion of the head and can respond to a turn or animation as well as a collision.

The closed arch can open up to 0.26 radians. An existing tongue opening uses its fitted 0.32 radian pose and smaller excursions. Each seated eye turns about its own centre. The existing missing-part bits hand control to the hanging jaw, eye strands and free pieces. Those objects keep their existing collision, launch and aim rules. Detached heads, corpse bakes and pooled actors carry no frozen rotation. A restored face remembers which areas can still respond.

The [interior shader](../../../src/characters/anatomy/interior.ts) recovers the joint from the displacement already fitted to each jaw vertex. Crown shortening and muscle pull travel with the lower arch. Each eye uses its existing inward vector. Three spare ten-bit fields above the [14-bit dental masks](../../../src/characters/anatomy/teeth.ts) hold the rotations. The shader needs no additional texture space, varying, draw or geometry. Only existing nearby face owners can run the solver, within 8 m and the existing 16-face limit. It rests after 0.9 seconds without a new load. Low quality, resolution pressure, hidden geometry, authored executions and the underlying wound controls suppress motion. Use `cranium6=0` to compare.

## Paired Range checks

| Take | Samples | Peak opening | Random calls | Observation |
| --- | ---: | ---: | ---: | --- |
| First person | 80 | 8.52° | 1,523 | Normal health fell from 70 to 0 |
| Moving, two hits | 46 | 2.77° | 1,796 | One eye left its socket at frame 9 while the other still moved |
| Moving, one hit | 46 | 6.65° | 881 | Part of the mask remained and the enemy survived at 20 health |
| Patrol | 116 | 14.91° | 3,800 | One branch at frame 80, one release at frame 99 |
| Player close view | 54 | 8.74° | 1,402 | Input at frame 18, peak at 32 |
| Drop | 58 | 6.82° | 1,481 | Peak at 21 with both original wound records retained |
| Tongue opening | 100 | 24.36° | 2,015 | Settled to the existing 18.33° opening at frame 78 |

The [fixture](../../../tools/scripts/gore6-cranium.mjs) starts both pages on a frozen clock, then steps each pair synchronously. Across 500 sample pairs the recorded bone matrices, camera transforms, health, hit records, wound counts, missing parts, tooth masks, release parameters, draw and triangle counts matched. All 12,898 shared random calls per side matched in count and call site. The independent Animation Studio sheets matched on camera and both arms across 14 samples, including an enabled repeat. The captures check these encounters. They do not measure live performance or co-op.

The comparison above uses frames 33 and 64 of the patrol and 22 of the drop. At patrol frame 64 the two full frames differed by more than 24 levels in at least one RGB channel at 21,169 pixels. Clearing only the rotation fields and drawing again at the same instant changed 21,194 pixels. Restoring them left 36 above threshold. Spray, recoil and the size of the face limit visibility in first person. At 1.35 m, frame 15 changed 147 pixels in the 1280 × 720 player view. The moving two-hit burst changed at most nine pixels in the sampled first-person frames. In the tongue case the gum wall covers much of the lower arch. The rotation is measured at the joint.

## Repeat

Use separate scratch directories for each take and comparison. The local [proof folder](../../../tools/out/gore6-1216/cranium/) includes the input settings in each compressed trace and the per-take checks. `INPUT=1` uses player input. `FP=1` keeps the player camera. `FILM=1` saves every frame. `PAIR` also redraws selected frames with the rotations cleared and restored.

```sh
INPUT=1 FP=1 DIST=1.35 N=80 VIEWS=8,9,12,15,16,19,24 AUDIT=1 LOSSLESS=1 \
  node tools/shot.mjs --port "$PORT" --url '/?map=range&noLamp=1&cranium6=1' \
  --w 1280 --h 720 --dpr 1 --wait 650 --timeout 420 --quiet \
  --script tools/scripts/gore6-cranium.mjs --out "$OUT/live/end.png"
PATROL=1 PX=-3.75 DIST=1.05 WARM=168 ANGLE=-.33 TURN=.68 FOV=25 N=116 \
  TAPS='[[29,0.002,0.037,"harrow"],[36,0.027,-0.009,"rivet"],[59,-0.025,-0.006,"rivet"],[80,-0.034,-0.017,"awl"],[99,0.038,-0.019,"awl"]]' \
  AUDIT=1 FILM=1 LOSSLESS=1 PAIR=24,33,44,54,64,84,103 \
  node tools/shot.mjs --port "$PORT" --url '/?map=range&noLamp=1&cranium6=1' \
  --w 1280 --h 720 --dpr 1 --wait 650 --timeout 420 --quiet \
  --script tools/scripts/gore6-cranium.mjs --out "$OUT/patrol/end.png"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/characters src/gore/facialTrauma.test.ts \
  src/gore/cranialMotion.test.ts src/gore/sliceInsides.test.ts
```
