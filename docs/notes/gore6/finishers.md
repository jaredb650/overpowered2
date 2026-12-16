# Execution recheck after the landing and sound changes

The [execution recorder](executions.md) ran one setup per registered scene at 60 Hz with `gore6=0` and the default settings. The three rows below also ran at 30 and 120 Hz. All 59 pairs produced one death per take and matched on events and damage. Player position, aim, action clocks, input locks and weapon state agreed over 10,078 draws per setting. Movement began on the first free simulation tick. At 120 Hz the interpolated image showed the strafe one tick later on both settings.

| Check | 30 Hz | 60 Hz | 120 Hz |
| --- | ---: | ---: | ---: |
| Aerial, highest head position from impact to release | 14.6 cm | 15.5 cm | 15.7 cm |
| Partial split, anchor gap on transfer → next draw | 56.72 → 0.13 mm | 38.63 → 0.45 mm | 23.47 → 0.11 mm |
| Kneeling Switchback, frames adding marks | 19, 34, 40 | 38, 69, 81 | 76, 138, 163 |

The partial split stayed attached through recovery. Both 60 Hz takes had another 11.65 mm gap at frame 111. The first-person and side views showed the aerial target staying down. An amber flash briefly tinted the default view at impact.

Both sandbox settings include the [aerial correction](atrium.md). A separate seven-second [Bank Run pair](continuity.md) removed only that correction in the served control. At frame 50 the head was 152.8 cm high in the control and 19.5 cm with the correction. Minimum distance from the eye to the head, chest or hips through release improved from 2.3 to 62.3 cm. All 23,847 shared random calls, 11 incoming shot paths, subsequent damage and player health matched.

## Differences and scope

The capture server started from `229b0471e` with the co-op light and heap changes in progress. These measurements predate the final pool delay isolation. Both sides loaded the same source, with only the specified switch changed.

The seeded stand-in arm checker gave identical rows across 10,643 samples per setting. It omits physics and some scene hooks. In the game the camera path matched after removing shake. Before death the largest wrist difference was 5.29 mm. Only `boneSpear` showed live victim movement between settings, up to 3.42 mm. Its two authored contacts and grip agreed to within 0.001 mm. Shake differed in 40 of 53 scenes at 60 Hz, by up to 2.91°.

The earlier sleeve and body overlap warnings persisted on both sides. Only the control also flagged `furrowReap` at frame 125, after death with the head 8.6 cm above the floor. No player overlap registered. The `spearHand` takes both had nine active loose parts at release on frame 156. Active counts differed from 185 as pieces settled. [Freezing](../../../src/gore/rag.ts) clears the physics list and leaves the pose in place.

In `grenade` the left leg stayed together by default and split in the control. Both had the same nine loose rigid parts and five trunk pieces. The first change in shared draws was a rustle on frame 59. Restoring `foley6=0&streams6=0` matched the first 5,348 calls, including all subdivision rolls, and restored the original grouping. A later rope decal changed the call sequence again. The delayed fatal event remained at 135 after control returned at 77.

## Replay

The local handoff in `tools/out/gore6-1216/finishers/` includes `contacts.webp`, the paired traces under `data/`, the campaign pair and the extra grouping diagnostic. To regenerate, use the [capture loop](executions.md#reproduce) with a separate output folder per rate. Use `airTakedown`, `katanaFace` and `furrowSwitchback` for the two extra rates. Set `DATA` to the folder containing `30/`, `60/` and `120/`. The [checker](../../../tools/scripts/gore6-finishers.mjs) also takes an optional scene ID.

```sh
node --import tsx tools/scripts/gore6-finishers.mjs "$DATA"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/enemies/outpost/executions
```
