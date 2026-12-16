# A trail under a sliding body

The left column uses `drag6=0`. The right column uses the default settings. Each row shows the same Range pose at the same tick.

![Paired views of a turn, a miss over another body, a hop followed by a landing, and a forearm release](drag.webp)

The earlier slide used the speed of the fastest part to choose a length and cast down from the torso. In the turn above it put down a 3.2 m straight mark at tick five, before the body changed direction. It could do the same while a clean body was still in the air.

## Reading the ground

[DragContact](../../../src/gore/dragContact.ts) follows one loaded capsule. The skin has to slip against a stable World surface. When a flat capsule bears weight at alternating ends, its centre can stand in for the loaded tip only if the skin there also reaches the same face. A new bone, support, sharp bend, skipped physics sample or lost pressure breaks the stroke. A small overlap behind the last mark joins the wet centre through a turn.

Each mark fits inside the measured travel. The same collider has to support its centre and four corners. This keeps a walkway above the body and the floor below a ledge out of the stroke. A narrow hole between samples in a single concave mesh can still escape that check. Movable or destructible supports keep their existing local impressions. A new broad trail needs wet clothing or skin, and stops when that film sets or the existing smear allowance runs out. The [pickup strip](../../../src/gore/blood.ts) follows the inclined face and excludes the maker from secondary transfer.

The regular pass shares at most 12 searches, 24 manifold reads and three mark attempts per frame across all sliding bodies. Each attempt can use two decals. Low quality halves the contact budget and allows one decal. The pass skips the lowest quality, starved frames and bodies beyond 18 m. A crowded scene, a short contact or an edge can leave a gap. Any of `drag6=0`, `transfer6=0` and `transfer4=0` restores the earlier body smear. The older width calculation uses shared random draws with `streams6=0`, so that switch also restores the earlier smear. Its 38-tick comparison matched all 243 draws with and without `drag6=0`.

## Replay and checks

The [slide trigger](../../../tools/scripts/gore6-drag.mjs) starts a wet trooper moving and applies a sideways shove over ticks 13–34. Rapier drives the pose. A second take launches the sliding body at tick 24. The [pile trigger](../../../tools/scripts/gore6-bearing.mjs) supplied the withdrawal and hook in rows two and four. Ticks start at zero and run at 120 Hz.

| Take | Paired ticks | Result |
| --- | ---: | --- |
| Turn | 114 | 14 marks turning 55.2° before the film ran out |
| Clear the shoulder | 85 | No stripe beneath the airborne body |
| Hop | 114 | Six marks before lift, no contact at ticks 24–66, separate mark at 88 |
| Hook | 105 | Same wake at tick 83, no projected stripe |

All 418 paired ticks matched in bone transforms, elapsed time, contact samples and shared random draws. All 21 marks on the turn and hop carried a positive load and allowed pickup by another actor. Repeating the turn on a clean body and with the broad film set produced no drag marks.

Use a private game server, a free port and a fresh output directory. Append `&drag6=0` for the control. The local handoff includes the full settings in `drag/pairs.sh`, compressed traces, `analyse.py` and `encode.py`.

```sh
DIAG=1 EVERY=3 node tools/shot.mjs --port 58477 --url '/?map=range' \
  --script tools/scripts/gore6-drag.mjs --w 1280 --h 720 --dpr 1 --out tools/out/drag-capture/end.png

npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/dragContact.test.ts src/gore/blood.test.ts src/gore/wetContact.test.ts
```
