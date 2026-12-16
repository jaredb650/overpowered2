# Catching the next stride

Watch the line in the floor between the trooper's boots. The left knee gives under the body's weight. The hips move across and down, the opposite boot lands wide, and the wounded leg trails on its way forward. The first buckle is the impact. The smaller one a step later is the cost of putting weight back on the same leg.

![Matched Test Range frames at 736 and 1,472 ms. Earlier gait on the left, weight transfer on the right.](balance.webp)

## What carries through a hit

The [earlier balance response](../gore4/balance.md) already catches a standing body. A travelling foot can now redirect its current swing. The animation keeps the original phase, landing time, forward movement and turn. A separate offset stays fixed in the world while the boot is planted and releases at the next lift. A late correction shortens with the time available. A missing floor sample or a height difference over 35 mm rejects the wider destination. The floor check happens when choosing a landing. A sharp turn, a moving surface or a change in terrain later in the swing can still put the final sole elsewhere.

The damage model refreshes both leg losses on a surviving, unblocked round. The normal limp is signed, so identical damage on both sides can give zero limp. The catch retains both values. It reads existing strength, fractures and visible wear, including the separate foot pools on jointed rigs and campaign strength from injuries. The existing impact chain supplies a fast local pulse at the knee and delayed pressure from above. A leg in the air holds more of that pulse until the ground can push back. A second hit leaves the first transfer in motion.

During single support only the planted leg takes the load. With both feet down the physical body projects its predicted centre of mass along the line between its ankles. The animated fallback shares the load equally in double support. The knees flex first, then the pelvis sinks, rolls and turns away. The shoulders counterturn before gaze and hand placement. The ordinary grip, wound hold and action clocks stay in control. Existing physical bodies keep their current pose and momentum into the fall. For an animated takeover the velocity probe now includes the transfer and restores both swing offsets afterward.

## In the game

The Test Range trigger steers a normal 70 HP trooper at a requested 1.45 m/s with free AI decisions off. Two contacts on the left thigh and one on the opposite upper arm use the game's damage entry point at fixed times and corresponding points on the moving bones. The side take starts the impacts eight ticks sooner and adds a lethal fourth hit while the right boot is still swinging. A separate player take uses the ordinary simulated fire input, viewmodel and raycasts. It produced two flinches and a stagger, leaving 11.25 HP.

| Matched walk, current relative to `support6=0` | Measurement |
| --- | ---: |
| Greatest extra hip drop at 704 ms | 99 mm |
| Greatest extra shift toward the right leg at 720 ms | 97 mm |
| Wider right landing at 752 ms | 116 mm |
| Right ankle travel over the next 64 ms | 2.6 mm |
| Shorter left landing at 1,216 ms | 127 mm |
| Extra dip when that leg takes weight again | 50 mm |
| Largest difference in head orientation | 5.3° |
| Largest physical joint gap in the enabled walk | 1.8 mm |

Health, reaction choices, strength, stagger, steering position and velocity, plant flags and phase matched throughout all 160 walk ticks. The control and enabled subjects were in the same state at each take's start. In the side take, the first frame after takeover was at 720 ms. The hips travelled 20.7 mm during that 16 ms tick on the original physical body and 23.4 mm with `alwayson=0` on a newly seeded body. The other interruption at 848 ms tested both soles down. The maximum joint separation over the four enabled fall probes was 33.9 mm. Animation targets and hit shape definitions keep their existing ownership. The posed shapes follow the moving bones, so a later ray can meet a different surface.

The transfer makes zero random draws. The walk audit traces the game's shared generator. Calls matched through all three hits. At tick 44 the earlier pose caused an existing pour decal to arrive first. Subsequent effects and audio can consume different random values. The walk totals were 1,319 and 1,325. These controlled starts measure the response to matched contacts. They do not establish identical outcomes for later unfixed encounters.

## Limits and checks

* Admission uses the local screen's full-detail view within 25 m. Up to eight moving bodies can carry a live transfer at once, for 1.55 s after the last accepted hit. A boot already planted can retain its offset to the next lift. Each eligible swing can add one navigation height read. The solver reuses the existing ankle and mass calculation.
* A boss, a gameplay impulse on a footfall, a scripted role, an execution, an active hand plant or an alternative balancer keeps its own motion. Hidden bodies, air time, plan changes and explicit poses clear the transfer. A reload or an attack starting during a step lets the last bend ease out. The guest sees its locally counted wear while the host retains health, cuts and death.
* `support6=0` disables this pass with the other [support work](support.md). The earlier balance, support, propagation, flinch, catch, clutch, strength and standing controls still apply. Disabling wear leaves the existing strength rules in charge of lasting leg loss.
* The scoped run passed 543 tests in 36 suites and TypeScript checking. The new tests cover 30, 60 and 120 Hz loading, reversed and delayed impacts, a damaged foot, equal injuries, two rigs turning and stopping, grip and gaze, missing ground, action ownership, the cap, guest prediction and Rapier takeover. The in-game captures are single-player.

In six local Chromium trials, 12 Range troopers moved in two rows. Each received one leg hit after a 45-frame baseline. Across the following 90 frames the control made 48 navigation reads and the enabled runs made 64. All eight transfers ended during the next 30 frames. The values below are medians across three runs per setting, at 1280 × 720, quality 3 on an RTX 4090. Frame timing includes rendering and a one-pixel readback. The animator timer includes all 12 subjects. Variation was also present in the baseline, so the differences include measurement noise.

| Loaded frames | Earlier | Current |
| --- | ---: | ---: |
| Median frame | 4.8 ms | 5.0 ms |
| Frame p95 | 6.6 ms | 7.8 ms |
| Mean animation CPU per frame | 0.203 ms | 0.240 ms |
| Mean physics per frame | 0.461 ms | 0.519 ms |
| Median draw calls | 297 | 297 |

## Replay

The private handoff in `tools/out/gore6-1216/balance/` contains `balance.mp4` at half speed, the full-speed `balance-clean.mp4` and the input take `balance-player.mp4`. It also includes the individual 16 ms samples and random call sites in `trace.json.gz`, summaries in `measurements.json` and `timing.json`, test logs and reproduction scripts. Run `node measure.mjs .` from that folder to recheck the saved traces.

For a new capture, serve the game on a private port and set `OP2_STUDIO` to the checkout with Animation Studio if needed. Run from the game checkout. Append `&support6=0` to both URLs for the earlier response. For the side take set `BALANCE_FIRST=8 BALANCE_TAKE=fall BALANCE_SIDE=1` and use 75 frames. For the input take use `BALANCE_TAKE=play` and 66 frames. `BALANCE_PROFILE=1` runs the timing trial with the probe command.

```sh
studio=${OP2_STUDIO:-$PWD}
script=$PWD/tools/scripts/gore6-balance.mjs
out=$(mktemp -d "$studio/tools/out/.scratch/stride-XXXXXXXX")
(
  cd "$studio" || exit 1
  npm run anim -- list
  npm run anim -- sheet --port 58445 --url '/?map=range' \
    --script "$script" --frames 55 --every 32 --video --out "$out/walk"
)
BALANCE_AUDIT=1 node tools/shot.mjs --port 58445 --url '/?map=range' --wait 0 \
  --timeout 240 --quiet --script "$script" --out "$out/walk.png" > "$out/walk.json"
```
