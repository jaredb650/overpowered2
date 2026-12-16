# Catching a ledge

A stumbling character can raise a free hand over a counter, take weight on it, slide along the top and recover. The existing wall reflex runs after footing is lost. This response runs earlier, while the living character still has a physical standing drive. Both owner-steered movement and ordinary recoverable stumbles use it. Compare with `?balance4=0` or disable the pass with `?gore4=0`.

![Four Test Range takes showing the previous response, recovery, removal of the support and interruption by a second hit](ledge.webp)

## What the game measured

The Test Range fixture puts a 1.08 m box beside a Trooper and starts the same 1.65 m/s stumble in each take. It calls the real knockdown and ownership paths directly, without damage rolls. The three enabled takes share the initial swing and first loaded contact. The fixture waits for the hand to take weight before removing the box or applying the second impact. Each trace covers 180 game ticks at 16 ms per tick.

| Take | First loaded contact | Wrist spring released | Outcome |
| --- | ---: | ---: | --- |
| Recovery | 336 ms | 560 ms | Handed back standing at 1,568 ms |
| Box removed | 336 ms | 400 ms | Handed back standing at 1,312 ms |
| Second impact | 336 ms | 400 ms | Lost footing at 656 ms on the same ragdoll |

The first reach hit the side of the counter. Lifting the wrist before extending the elbow cleared the lip. Limiting downward target speed let the spring finish the catch with less joint separation. A flat palm left a visible gap because the hand collider is merged into the forearm at takeover. The hand now follows that capsule's angle during contact. In the steered 60 Hz test the distal hand hit shape stayed within 17 mm of the top during the hold. This measures a skin approximation. The physical hand can remain in contact after the spring releases.

## Boundaries

One attempt per stagger probes forward and beside each usable arm, at most four search passes in 230 ms. A clear line from the shoulder and a reachable, nearly level fixed world collider are required. The same top is checked each active frame. An upward contact impulse from Rapier starts the dip through the shoulder and hips. The response uses existing arm IK, the bounded limb spring and the current body. There are no new bodies, collider changes, random draws or adjustments to the standing budget. Physical contact can change subsequent poses.

The controller skips scripted postures, authored moves, machines, missing or weak arms, the primary grip, shields and incompatible actions. A support hand can release a secondary grip. It needs the standard separate hand capsule and the ordinary standing drive. Moving props, other characters, straight knockdowns, the alternate balancer and bodies outside the physical simulation retain their existing paths. A hand can miss or slide off a short edge.

## Reproduction

The private handoff in `tools/out/gore4-1213/balance/` contains the synchronized `ledge.mp4`, the Animation Studio trigger `ledge.mjs`, the clocked `check.mjs` probe and `recover.json`, `loss.json` and `impact.json`. Run the studio from a checkout with the animation tools against a private game port. Set `LEDGE_MODE` to `recover`, `loss` or `impact` and use a fresh output directory each time. Add `&balance4=0` to the recovery URL for the previous response.

```sh
LEDGE_MODE=recover npm run anim -- sheet --port 57641 --url '/?map=range' --script tools/out/gore4-1213/balance/ledge.mjs --frames 24 --every 48 --video --out tools/out/gore4-1213/balance/sample
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/{handSupport,led,stand,muscles,alwayson,knockdown,strength,ragdoll,balancer}.test.ts src/characters/animation/{braced,flinch}.test.ts
```

The 11 suites passed 264 tests. The focused coverage includes both arms, multiple heights, 30/60/120 Hz, a short lip, collider removal, a second hit, scripted takeover and disabled controls.
