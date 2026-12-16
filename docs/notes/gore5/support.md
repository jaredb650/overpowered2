# Catching a wall

A stumbling character can put a free hand against a wall while still on their feet. The elbow folds under load, the hand slides down and along the surface, and the shoulder pushes away before the hand comes back. The [ledge catch](../gore4/balance.md) still works. Use `?support5=0` to compare the earlier response or `?balance4=0` to disable both catches and [crowd reactions](../gore4/crowd.md).

## What holds the hand

Each usable arm checks for a ledge first. The extra wall check casts one ray from the shoulder into the direction of travel, biased toward that arm. It requires a nearly vertical, fixed world face closing at least 0.47 m/s on a human-sized rig. The existing four search passes in 230 ms allow at most eight extra rays per stagger. A parallel wall, a sensor, a moving prop or a wall behind the back cannot start the brace.

Finding a face starts the reach. Loading it requires an impulse between that face and the hand capsule near the intended contact. A brush at hip height or a forearm collision alone cannot start the dip. The hand shares the forearm's physical body. A little extra room during a head-on swing keeps the end of that capsule from driving the elbow through its joint.

The hand skids along the plane as weight shifts. One ray checks the same face each active sample. The hand can unload for 75 ms through a step, but the surface must still be present. Only measured resistance advances the push. Rapier supplies the reaction. For an unsteered stumble, the same impulse divided by body mass can slow the animation target's motion into the wall. Steering, health, the standing budget and random draws are unchanged.

After a successful push the wrist spring draws the hand back from its actual position as it fades. Without this withdrawal the glove could remain against a rough wall until handoff. Losing the face, an unusable arm, a new impact or a scripted takeover cuts the spring immediately. The existing collapse inherits the body's motion. The controller skips occupied primary hands, incompatible poses, guest-led copies and the alternate balancer. A fast crossing can still miss the search window.

## Test Range

The fixture starts the same unsteered 1.65 m/s diagonal stumble beside a 2.2 m panel. It calls the existing knockdown path directly with a 0.85 standing budget. In two takes it removes the panel or applies a second impact once the hand takes weight. The clock advances in 16 ms steps.

| Take | First loaded contact | Spring off | Outcome |
| --- | ---: | ---: | --- |
| Earlier response | — | — | Handed back standing at 1,248 ms |
| Recovery | 224 ms | 656 ms | Handed back standing at 1,264 ms |
| Panel removed | 224 ms | 304 ms | Handed back standing at 1,344 ms |
| Second impact | 224 ms | 304 ms | Lost footing on the same body at 560 ms |

In the recovery the hand started withdrawing at 496 ms. During the hold, its distal hit shape moved 87 mm along the wall and dropped 67 mm from its peak. It stayed within 23 mm of the surface. These measurements approximate the skin. They do not measure individual fingers, encounter frequency or machine performance.

The private handoff in `tools/out/gore-publish-1215/support/` contains the synchronized `wall.mp4`, selected samples in `trace.json`, the Animation Studio trigger `wall.mjs` and the full probe `check.mjs`. Run the studio against the game on a private port. Set `WALL_MODE` to `recover`, `loss` or `impact`. Set `WALL_SIDE=1` for another angle. Use a fresh output folder for each capture.

```sh
WALL_MODE=recover npm run anim -- sheet --port 58419 --url '/?map=range' --script tools/scripts/gore5-wall.mjs --frames 20 --every 64 --out tools/out/gore-publish-1215/support/replay
LOG=1 npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/handSupport.test.ts --silent=false
```
