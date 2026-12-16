# From neck to fingertips

Each of the 44 fleshy humanoid models uses six moving grids. The neck and skull get four measured sections, 48 nodes and 18 pressure cells. The 12 nodes at the base connect to the upper trunk. The ends of the arms and legs now follow the hand and foot pivots and their own measured widths. All 17 major bones participate. A head contact can load these grids without mounting a torso patch on the face. Local damage to the hard layer lowers its resistance.

When the elbow, knee or wrist is bent, each crossing spring compares the two endpoints in the same axes. The pressure solve rotates the four gradients on one side into the frame of the others, then returns the reaction to the pose. A detached hand or head keeps its own displacement and velocity. A missing row has zero support and cannot pull through the gap. The hand and foot ends are one ring each. Fingers, teeth and toes do not have separate pressure cells. The original rig still owns the pose. Existing face and helmet systems own their visible geometry.

## What the renderer gets

The largest parsed skeleton, Misprint, needs 54 matrices after the extremity caps are appended. The raw header alone understates this cost. Its nonhumanoid rig uses its existing exterior. The texture budget applies to all rigs. The 32 × 32 texture holds 216 matrix texels and up to 808 other texels. The six regions use 426 of these. Road contact now occupies the last two, leaving no spare texels on this model with all features enabled. A head node uses 12 bits each for sideways and forward displacement and the original float for height. The shader gets each dividing plane at full precision. The simulation, save and transfer paths use full floats.

The node test round-trips each coordinate and each plane and checks the bytes immediately after the allocation. The rotated wrist fixture compares world-space motion with a straight wrist to nine decimal places. The independent asset pass loads each model using the same parser as the game.

## Range input

These early captures precede the contact visibility adjustments. One input, normal health, disabled enemy AI. The macro camera moves only for an additional render after the gameplay frame. The peaks below are node motion in millimetres. Projected motion of skin or equipment can be smaller. The sparse case renders one frame in three with 60 simulation updates per second.

| Character | Item | Draws/s | Peak | Largest compression error |
| --- | --- | ---: | ---: | ---: |
| Trooper | Rivet | 60 | 2.615 | 0.0108 |
| Trooper | Harrow, offset | 60 | 6.622 | 0.0106 |
| Husk | Gimlet | 60 | 3.258 | 0.0105 |
| Trooper | Harrow | 20 | 3.031 | 0.0105 |

On the protected Brute the helmet absorbed the contact with zero underlying displacement. Misprint loaded on demand with 54 matrices. At the time of these captures the two road contact texels were still free. No WebGL error was reported. The traces are saved in the handoff under `tissue/head-*.json`.

```sh
./node_modules/.bin/tsx tools/scripts/gore6-extents.ts
npx vitest run --no-fs-module-cache --maxWorkers=3 src/characters
ACTOR=trooper ITEM=harrow DX=-0.031 MACRO=1 N=52 node tools/shot.mjs \
  --port 58431 --url '/?map=range' --w 1152 --h 648 --dpr 1 --wait 500 --timeout 420 \
  --quiet --script tools/scripts/gore6-head.mjs --out tools/out/.scratch/local-head/end.png
```
