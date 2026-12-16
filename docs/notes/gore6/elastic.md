# Pressure across a bent joint

The [fixed step](../../../src/characters/anatomy/volumeField.ts) spends much of its time on the pressure that moves neighbouring material. Every cell in the same horizontal slice has the same two bones. The solver now finds their relative rotation once per slice. At a joint it transports the first four gradients into the other frame, then handles the rest directly. Inside a bone the direct loop handles all eight. Packed offsets are read as integers and ordinary shear exchanges all three components together. The step stays at 120 Hz. There is no new per-body storage.

The [paired browser check](../../../tools/scripts/gore6-elastic.mjs) brings just the old solve function from `ca2a0bf8d` into the current module. Trooper and Husk each supply six real grids. A seeded fixture alternates poses, uncoupled steps, weakened anchors, missing material, partial edges, pressure cuts and delayed motion. At every step it compares displacement, velocity, pending loads, plastic offsets, changes to the cuts and both result flags. After the timing runs it compares all final displacements and velocities again.

All 768 paired steps and 926,072 component comparisons agreed on each of three fresh Chromium launches. The anatomy and body contact test run passed 276 tests.

## Solver time

Milliseconds for **2,880 grid steps per batch**, measured in Linux Chromium. Each row covers 72 pairs with alternating order across the three launches. Values are median / 95th percentile. Both implementations receive the same repeated disturbance. These measurements exclude rendering and game logic.

| Input | Previous | Current |
| --- | ---: | ---: |
| Every corner present | 15.10 / 15.95 | 13.60 / 14.50 |
| Partial loss of corners | 11.80 / 12.25 | 10.60 / 10.99 |

Run against a local Vite instance on a private port with the reference revision in local history.

```sh
out=$(mktemp -d tools/out/.scratch/gore6-elastic-XXXXXXXX)
node tools/shot.mjs --port 58431 --url '/?map=range' --w 1152 --h 648 --dpr 1 \
  --wait 0 --timeout 120 --quiet --script tools/scripts/gore6-elastic.mjs --out "$out/end.png"
```
