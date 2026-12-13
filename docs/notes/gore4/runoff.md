# From a sheet to the floor

When a [sheet tip](liquid.md) lands on an upright wall, a bead can work its way down the face. The trail narrows behind it. At the bottom, the bead gathers for 120–210 ms. A projecting step catches it. A free edge can release it as a single falling drop. The thin stain that remains uses a quiet, seeded wipe in the existing decal ring.

A landing on the ground can supply a small [contact impression](transfer.md). A clean boot can lift it once for one or two steps. A hand can also lift ink from it. Neither a floor mark nor its transferred trail enters the primary pool, tire or splash map. The final drop goes directly to the decal ring and cannot start another run.

## What counts as support

The sheet's original probe supplies the actual contact point, normal and collider. A moved, disabled or removed collider cancels the pending mark. A run needs a stationary, upright cuboid with at least 25 mm of side clearance and 50 mm of vertical travel. The bottom comes from the box. A ray down the outer face locates the first obstruction, including a sill above that bottom.

To detach, the bead needs a clear lip, a nearly level support between 35 mm and 2.8 m below it and a clear path to that same surface at release. A short probe just below the edge rejects stacked panels. Without a confirmed landing, the trace ends on the wall. Movement of either support cancels a pending run. After detachment the particle follows its analytic path, and moving or removing the landing surface cancels its floor mark. New obstacles arriving during free fall can still be missed. Settled stains and impressions retain world coordinates, as other static decals do.

## Cost and controls

- Only sheet marks at least 0.10 m across the decal quad and within 7 m of the camera qualify. Low quality and starved rendering skip new runoff. Ordinary drops, wounds, transferred prints and captured scene effects never initiate a run.
- Four runs can be active. Each uses ten spare pairs in the existing lit hose geometry and yields to airborne sheets. The six shared support probes per frame include up to two initial runoff probes. An edge release uses one remaining probe. With none available it leaves only the wall trace.
- Direct sheet marks can register at most one floor impression per 120 ms. A run adds at most one falling instance and one terminal impression. The pickup radius is 26% of the decal quad size. Landings delayed by more than 240 ms skip the pickup. The effects use the blood clock, deterministic seeds and local presentation state.
- `liquid4=0`, `liquidSheets=0` or `gore4=0` disables sheets and runoff. `transfer4=0` or `wetTransfer=0` keeps the visuals and skips the impression.

## Checks

The Rapier fixture puts a seeded mark 1 m high on a panel ending at 0.6 m. A 100 ms arrival reaches the edge at 724 ms and releases at 889 ms. Contact with the floor is at 1,192 ms. The tests inspect the moving mesh, settled decal endpoints, particle record and boot pickup. The 7 Hz and 120 Hz passes produced identical particle records. A stacked panel, a missing floor, an intervening obstacle and a displaced floor all prevented a spurious pickup.

The stress case launches sheets over 32 frames and checks geometry and support counts for 180 frames. All 46 tests in these five suites passed. This is simulation and buffer evidence. It does not measure screen visibility.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/fx/{runoff,liquid,stains,splashback}.test.ts src/render/Decals.test.ts
```
