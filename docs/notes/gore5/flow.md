# Liquid crossing a sill

In the range test a single [sheet](../gore4/liquid.md) put three tips on a wall. The old [runoff](../gore4/runoff.md) stopped at the sloped sill. Now the heads turn down the slope, hang at its edge, fall and flatten on the lower deck. In a second replay two close arrivals joined into one wider head.

## What carries across

A supported sheet tip can feed a film directly, or reach it by running down a wall. The moving head owns the mark from contact until it settles. A glancing drop keeps some of its sideways speed. Projected gravity and drag turn and slow the run. The solution uses blood time, including the instant it reaches an edge between frames.

Volume is estimated from the cube of the incoming drop width. The wake takes a share as the head travels. When another arrival overlaps the same head on the same collider, the remaining volumes weight the new centre and velocity. A merge can widen the head, up to a limit. It never restarts the original 1.8 s surface lifetime.

A low ray checks the run for curbs. At a lip the next support can take the remaining liquid directly across a flush seam. A free edge can instead release one seeded particle onto a nearly level surface 35 mm to 2.8 m below. The landing is checked again before a final 260 ms spread on a box. Only a settled level spot can supply a [secondary impression](../gore4/transfer.md), subject to the existing 120 ms cooldown. The film never feeds a primary pool, splash map, new sheet or wound.

## Bounds and limits

- Six reusable surface slots share the original six support probes per frame and the existing hose mesh with airborne sheets and four wall runs. Each draws 16 vertex pairs, plus five while hanging over a checked lip. Airborne sheets keep priority. The effect adds no draw call, gameplay random draws or network state.
- Starts require a sheet mark at least 10 cm across its decal quad, within 7 m. Low quality, starved rendering, scene capture or a camera beyond 8 m retires active flow. Missing probes can shorten the effect. Late arrivals over 240 ms old skip the handoff.
- The solver uses the top of a cuboid with an upward normal component of at least 0.6. It follows translation and yaw while wet. An active patch on a moved panel leaves no permanent world mark there. Removal, disabling, resizing or tilting the support cancels the patch. In-flight predictions still require a stationary receiver. Settled marks retain world coordinates. A new obstruction can interrupt a predicted landing even though the flying particle continues to its original endpoint.
- Each surface segment uses one direction and at most 50 cm of travel. A film gets one seam crossing or fall after the wall. It can miss side contacts, small crevices and obstacles entering during motion. The airborne sheet still uses its original shared floor and forward plane. This local model does not conserve every particle in the wider impact spray.
- Use `liquid5=0` or `gore5=0` for the earlier runoff. `liquid4=0`, `liquidSheets=0` or `gore4=0` disables the source sheets. `transfer4=0` or `wetTransfer=0` keeps the visual and disables pickup.

## Checks

The Animation Studio comparison used the same camera, quality 2, frozen seed, 32 samples every 64 ms and three temporary box colliders in the range. The trigger hid the viewmodel, added matching lit panels and called the game's sheet launch directly. The second replay started at three fixed wall contacts. These are isolated renderer and Rapier checks. No frame-rate benchmark was taken.

| Case | Wall contacts | Runs on sill | Merges | Drops to deck | Settled below | Pickup impressions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Same sheet, liquid5=0 | 3 | 0 | 0 | 0 | 0 | 0 |
| Same sheet, liquid5=1 | 3 | 3 | 0 | 3 | 3 | 2 |
| Close wall arrivals | 3 | 2 | 1 | 2 | 2 | 1 |

The three sheet tips reached the sill at 576, 752 and 816 ms. Spills appeared at 1,136, 1,296 and 1,360 ms. The final patch retired at 1,840 ms. The paired video includes the same samples at one-third speed. The saved local evidence is under `tools/out/gore-publish-1215/flow/` in the studio checkout. Use `flow.mjs` as the Animation Studio sheet trigger on `/?map=range&contract=outpost&autostart=1&dev=1` with a private game port and 2,500 ms wait. Set `OP2_FLOW=sheet` for the real launch. The default replays the close arrivals.

The Rapier tests compare spill records at 7 and 120 Hz. They also cover clipping, a flush transition, a curb, translation and yaw, a disappearing floor, interrupted flight, repeated merging, quality culling, capture isolation, transfer switches and sustained sheet load.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/fx/{runoff,liquid,stains,splashback,layers/blood,layers/hose}.test.ts src/render/{Decals,decalSheet}.test.ts
```
