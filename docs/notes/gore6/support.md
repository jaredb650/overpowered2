# Taking weight and losing balance

The same trooper can land a hand on a moving trolley, take a second body on the shoulder and lose footing before the hand comes back. A fallen body can also interrupt a neighbour who has already started pushing up from the floor. Once a heap has stopped simulating, moving or removing the surface under it can set it down again.

![Earlier support on the left and loaded contact on the right, in the Range and the Office](support.webp)

The private handoff in `tools/out/gore6-1216/support/` includes a 15.36 s side-by-side Studio comparison in `support.mp4`, four paired stills in `support.webp`, 16 ms replay probes in `trace.json` and six performance runs in `timing.json`. The left view uses `support6=0`. The right uses the default. Both retain the [earlier wall catch](../gore5/support.md), [shoulder response](../gore4/crowd.md) and [wet transfer](transfer.md). The comparison plays at half speed, with short holds at each cut.

## What changed in play

| Controlled game probe | Earlier response | Current response |
| --- | --- | --- |
| Moving trolley, player view | No hand plant. Returned standing at 1,248 ms | Loaded at 336 ms. Released at 560 ms. Returned standing at 1,536 ms |
| A second trooper arrives during the plant | Stayed up and returned at 2,032 ms | Contact at 512 ms. Spring off at 528 ms. Lost footing on the same body at 672 ms |
| Pair at the head of six steps | Both fell. Hip heights after 2.336 s were 0.89 m and 0.92 m | Both fell farther. Hip heights were 0.56 m and 0.34 m |
| Office doors opening onto a sleeper | The doors opened and the body stayed in place | Woke once, moved 1.74 m out and 0.41 m sideways, settled at 1,824 ms |

The trolley caught 6.39 N·s through the palm. The rendered hand's distal hit shape stayed within 21 mm of the moving top during the loaded interval. Pulling the trolley sideways instead let the hand slide off the edge at 480 ms. The character stayed up. With the incoming body, the strongest participating trunk contacts accumulated 79.26 N·s. Only the new path records this total. A zero in the comparison means it was unmeasured.

The Range trigger places ordinary troopers with AI disabled, calls the game's knockdown entry point and supplies the initial velocities. The trolley top, shelf, legs and wheels have kinematic collision shapes. The stair flight is a set of six fixed boxes. The trolley moves throughout the catch. Both bodies in the interruption are already in flight or stumbling at the first frame. The stair variant gives each glove one initial wet dose. Its replay recorded two body exchanges and six deposits. Marks depend on surface contact and can have gaps between steps. The script does not paint the trail.

The Office uses the actual pair of 1.105 m leaves. The trigger drops a limp trooper from rest, waits for it to settle, adds one pool and requests the normal door interaction. The wet system is on in both takes. The enabled replay peaked at 4.40 m/s with at most 3.5 mm between joint anchors. The separate run with the viewmodel visible reached 4.40 m/s and 6.1 mm. The table reports repeated game probes with the same fixtures as the video. Initial poses and timing can differ slightly across browser runs. These scenes measure controlled starts, with no claim about encounter frequency or multiplayer timing.

## How the support responds

* Two extra probes per free arm search beside the elbow, including narrow rails and desk tops as low as 0.70 m on a human rig. The arm still needs a reachable path and actual palm pressure. While the hand is planted, the contact follows translation and rotation of that face. Slip is relative to its motion. An edge, a disappearing surface, rapid motion, a new blow or a lost arm can end the spring immediately. Dynamic loose props cannot anchor the wrist. Motion above 1.55 m/s at the palm or 2.6 rad/s releases it.
* A shoulder collision has one onset. For up to 245 ms the same pair can keep taking load at the original contact or roll it onto the chest or hips. Solved pairs use the strongest measured normal impulse in each step. Continued load spends only the increment along the standing yield curve and bends the loaded knee. Free-standing actors retain their ordinary steering. Two walkers whose colliders are filtered can oppose continued closing with small equal and opposite pushes capped by their lighter mass. Their movement cannot keep adding pressure indefinitely.
* A new hit still has its own onset. A person struggling up can be knocked back down by the incoming weight. An explicit order to rise takes priority over incidental contact. The existing led-copy flag, authored animation ownership, alternative balancer and seizure checks still apply. No network role, input or damage rule enters the support calculation.
* At rest the hips and spine record their strongest upward support. The game revisits up to six sleeping chains per tick. The existing heap logic wakes dependants as the base moves away. A directly posed door tests its advancing face before physics so it cannot step through a sleeping limb on the next frame. A brief follow-up on the same leaf respects the chain's tangential speed as the normal turns. Crossing a missing piece of a broken door supplies no push.
* The crowd retains its limit of 60 shape or manifold checks per frame. Continued pressure spends at most 17 of them. A door sweep shares up to 48 capsule checks across leaves and the existing two wakes per frame with all other causes. A hard load can request one extra internal contact iteration on the connected Rapier island for 620 ms. The request expires, cannot stack and leaves global solver settings unchanged. A crowded pile may need several ticks to respond. Bodies already reduced to scenery without resting capsules cannot be swept.

## Local cost and checks

Twelve Range troopers start in six pairs. After 60 warm frames and 60 standing frames the rear six come forward at 4.8 m/s from 0.60 m up. The test clocks the next 60 frames and then another 60. Each value is the median of three runs per setting in Chromium at 1280 × 720, quality 3, on Linux with an RTX 4090. Frame time includes rendering and one pixel of WebGL readback. Physics includes the complete world step. Crowd CPU measures just the contact pass.

| First second of contact | Earlier | Current |
| --- | ---: | ---: |
| Median frame, ms | 4.50 | 5.15 |
| Frame p95, ms | 6.00 | 7.60 |
| Mean physics, ms | 0.830 | 1.018 |
| Mean crowd CPU, ms | 0.057 | 0.067 |
| Peak checks per frame | 60 | 60 |
| Median draw calls | 263 | 263 |

Two recipients were still standing after the first second in each control. All six fell with sustained load. The median standing frame before contact also differed across runs, 3.40 ms versus 4.55 ms. The frame figures include that noise and the extra motion of the falling bodies. No WebGL error was reported. These measurements cover this local load only.

The 46 hand, crowd and resting support tests passed under nine seeds, including actual push-up interruption, ordinary walkers, missed contacts, explicit recovery, both hands, lifts, hinges, a removed tabletop beneath four bodies, missing wood and both Office leaves at 30, 60 and 120 Hz. At those rates the 6 m/s falling partner brought down the same receiver in all 27 trials and the control stayed standing. The worst joint separation in those trials stayed under 34 mm. A broader run covering 19 suites passed all 366 tests.

## Replay

Start the game on a private Vite server. If the game checkout lacks `tools/anim/`, set `OP2_STUDIO` to the absolute path of the checkout containing Animation Studio. The commands below run from the game checkout and capture the player view.

For the second and third scenes set `SUPPORT_SIDE=1` with `SUPPORT_SCENE=intercept` or `SUPPORT_SCENE=stairs`. Add `SUPPORT_WET=1` on the stairs. The Office uses `SUPPORT_SCENE=door SUPPORT_CLEAN=1` and `/?contract=crucible&map=office&autostart=1&dev=1`. Append `&support6=0` to the URL for the control. The Office and stair captures use 54 frames, the interruption uses 52. For the probe command, `SUPPORT_SCENE=slip` pulls the trolley away. `SUPPORT_PROFILE=1` runs the load test on the Range instead.

```sh
studio=${OP2_STUDIO:-$PWD}
mkdir -p "$studio/tools/out/.scratch"
out=$(mktemp -d "$studio/tools/out/.scratch/support-replay-XXXXXXXX")
script=$PWD/tools/scripts/gore6-support.mjs
(
  cd "$studio" || exit 1
  npm run anim -- list
  SUPPORT_SCENE=desk npm run anim -- sheet --port 58438 --url '/?map=range' \
    --script "$script" --frames 48 --every 32 --video --out "$out/view"
)
SUPPORT_SCENE=desk node tools/shot.mjs --port 58438 --url '/?map=range' \
  --w 1280 --h 720 --dpr 1 --wait 0 --timeout 240 --script "$script" \
  --quiet --out "$out/probe.png" > "$out/probe.json"
npx vitest run --no-fs-module-cache --maxWorkers=2 \
  src/gore/{handSupport,crowd,restSupport,stand,mess,ragdoll,ragdollAudit,ragdollFixes,led,alwayson,knockdown,strength,muscles,balancer,budget.coop,contact}.test.ts \
  src/enemies/{physical,contact,knockFlat}.test.ts
```
