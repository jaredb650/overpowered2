# Following the last strip through a break

![A joined shell, its release, the turn, and a landing on the Range floor](splinters.webp)

The [earlier rigid sections](../gore5/fracture.md) can leave a thin strip between two jagged ends. If another hit breaks the connection, the **same nine points** leave in their current pose. Each pair of joined ends has its own strip, even when two shafts follow one shin bone.

## Why the moving test matters

A burst against an untouched 70 HP Trooper exposed a problem that was invisible in fixed front views. The character turned during the fall. A smaller exit through the original opening replaced the developed lining, reducing the radius from 35.6 to 18 mm and the depth from 76.1 to 35 mm. That hid the fracture. The game now keeps the larger opening in charge of the exposed layers, spends the new contact there, and draws the smaller exit at its measured location. This also means later nearby contacts can share the original site. In this run three did, ending with 15 distinct sites across the body instead of 16.

The [Range input script](../../../tools/scripts/gore6-splinters.mjs) starts with an ordinary Trooper, disables AI decisions and continually aims at the moving joint. The hit code, fall, physics, health and input path run normally. The first four live hits end at 51.25, 32.5, 17.5 and 0 HP. A measured exit exposes a connecting strip on frame 34, the next crossing releases it on 38, and the first loaded corner reaches the floor on 47. The mark spends its entire 0.065 allowance once.

Two runs with the clock fixed before startup matched across 103 frames on player position, yaw, pitch, health, the four live hits, 17 primary contacts and 9,789 shared random calls with stacks. Without fixing startup, late cosmetic calls also varied between runs of the same control. The local folder `tools/out/gore6-1216/tissue/splinters/` includes those traces. The clean four-second `strips.mp4` opens on the moving test. The next two shots deliberately hold the target pose for the 34 mm detail and a two-piece release. The latter receives a separate radial impulse. One frame is shown per sample at 60 fps, from 60, 144 and 180 Hz respectively.

## Limits

- The release needs a measured connection on the previous fitted surface, a new hit on the same cell, and failure of the original grip. A new LOD, restored pose, missing part or stale shader slot alone cannot release it. A single contact that goes straight through every layer leaves no prior strip to follow.
- Each loose piece uses the original outfit material, a closed mesh of 224 triangles and a 120 Hz rigid solve. It can be disturbed by another nearby surface hit or swept blast. A stamp follows the receiver. Moving supports can carry the piece. It shares the existing two or four vertical support probes with the other loose material. [Posed limbs and worn plates](catch.md) can also carry or redirect the piece. A thin vertical object can still pass through it.
- Release is limited to 4.8 m, with up to two pieces at quality 2 or four at quality 3. Each leaves after 7.5 seconds, beyond 9.6 m or under render pressure. There is no additional gameplay body, damage roll or collision feedback onto the character. Scripted execution contacts skip this release. Use `?splinters6=0` to compare.
- The character, gore and execution run passed 2,819 tests with one optional report skipped. Regressions cover closed edges, the original points, the separated branch, the exit after slot recycling, 30/60/120 Hz landings and one impulse per passing wave.

For the input check, run in the code checkout with an idle private Vite port. Use a new empty scratch path each time. Append `&splinters6=0` inside the quoted URL for the reference.

```sh
LIVE=1 WEAR=0 HOLD=75 N=103 FIX_CLOCK=1 AUDIT=1 node tools/shot.mjs \
  --port "$PORT" --url '/?map=range' --w 960 --h 540 --dpr 1 --wait 0 --quiet \
  --script "$PWD/tools/scripts/gore6-splinters.mjs" --out "$SCRATCH/run.png"
```
