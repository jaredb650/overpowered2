# Liquid from a torn sheet to a moving surface

One launch hits a wall above a sloping sill made of two touching pieces. The lower tray starts to the left, slides under the falling drops and moves again with liquid on it. A pressure pulse at 2.97 seconds lifts part of two pools back into flight. The paired frame is about 2.1 seconds into the sequence.

![The earlier runs end at the lower lip. On the right, trails cross the seam and wet spots ride the tray.](liquid.webp)

The Animation Studio trigger adds four lit Rapier boxes to the range, hides the viewmodel and HUD, calls the game's sheet launch once, moves the tray and supplies the pulse. All contacts, marks, spills and merges come from the game. The left uses `liquid6=0` and the right uses the default. The original [single sill](../gore5/flow.md) could already carry a head over a seam. Here the second edge opens onto a moving receiver.

| Event in the paired capture | Earlier | Current |
| --- | ---: | ---: |
| Wall runs | 3 | 4 |
| Seam crossings | 3 | 5 |
| Drops over the lower lip | 0 | 5 |
| Reservoirs carried | 0 | 4 |
| Later splashes | 0 | 2 |
| Reservoir merges | 0 | 2 |

## Where the material goes

The game measures a bead in the same units used for wet pickup. Its starting amount scales with the cube of its width. Each measured sheet pays once for its tips and thicker roots. Stretch thins the strands and gathers liquid at their ends. Released drops follow drag and gravity, with their heads and tails drawn from the same arc. A swept segment checks the first world hit, including a receiver that moved in after launch. A nearby impulse can bend a moving drop or run once.

On a wall the incoming velocity gives the run a sideways skid. On a box top gravity and drag guide the head. A glancing hit can turn it along a curb. Meeting heads combine their remaining amounts and momentum. Motion deposits a wake, so a long run carries less to its next landing. Narrow supports limit the footprint. A pool grows toward incoming material, follows its support, and can shrink after pickup or splash. The [contact system](transfer.md) and the visible spot share one remaining amount. A second report can move the spot without refilling it.

`ctx.fx.core.liquid.balance()` reads the live owners and the cumulative sinks since reset. In the paired capture 2.530724 units became 1.013883 in seven reservoirs, 1.389895 in residue and 0.126946 in fine spray. None was lost or picked up. At 3.904 seconds the sheet, air, wall and travelling films were empty. The largest imbalance in the recorded transitions was below 1e-15. Actual boot pickup is covered separately in the Rapier tests.

## Scope and cost

- Full tracking starts on sheets within five metres. The leading drops of existing streams, heavy drops and spray fans can also enter at a verified landing within seven metres. Their original impact handles sound and the first stain. Up to 56% continues as mobile liquid. These GPU particles keep their original flight. Mist, older death pools and the rest of the spray remain independent.
- The limits are 16 flights with four places reserved for spills, 16 pending secondary marks, four wall runs, six travelling films and 20 reservoirs. Each frame shares six support queries plus up to two source checks per launch. Close launches are limited to two per frame. All drawing reuses the existing hose and decal batches.
- Runs use upright box walls and supported box tops with upward normal of at least 0.6. The solver follows a maximum of five transitions with a 3.6 second travel window from release. A new deposit renews a pool for eight seconds. Only two pools can splash per pulse. Removed supports, stale arrivals and overload can end motion early. The stress case below intentionally reaches capacity and records both untracked spray and lost material.
- Lowest quality, resolution starvation and recorded stain playback skip new tracked sheets. `gore6=0` restores the preceding pass. Earlier liquid controls still apply. `transfer4=0` or `wetTransfer=0` disables pickup. `transfer6=0` uses the earlier impression path with the same finite dose.

In the range load test eight stationary troopers stood behind two controlled effects every six ticks. The game advanced at 60 Hz with a one-pixel WebGL read after each rendered frame. Each run had 60 warm frames, 240 busy frames and 240 frames with no new sources. Each cell is the median of three runs per setting. Frame times include rendering and readback. The CPU column times only `LiquidSheets.sync` and excludes source and stain queue work.

| Phase | Frame median (ms) | Frame p95 (ms) | Mean liquid CPU (ms) | Median draw calls |
| --- | ---: | ---: | ---: | ---: |
| Busy, earlier | 3.8 | 5.7 | 0.050 | 262 |
| Busy, current | 4.1 | 6.3 | 0.087 | 262 |
| Following, earlier | 3.5 | 5.0 | 0.011 | 258 |
| Following, current | 3.6 | 5.9 | 0.020 | 258 |

The busy runs peaked at 12 flights, six films, 20 reservoirs and eight counted probes in a frame. Maximum imbalance stayed below 2e-13. WebGL reported no errors. These are noisy local Chromium timings on a Linux RTX 4090 at 1280 × 800, quality 3. MacBook Air and co-op performance remain unmeasured.

## Player input and checks

A separate plain range replay holds the SMG input for 48 frames and watches the aftermath through frame 194. It uses the real combat and damage paths, one stationary test trooper with extra health, a fixed aim point and a 60 Hz clock. The script gives the audio bank idle time to finish loading before counting random calls. Both settings recorded the same four hits at frames 0, 5, 10 and 14, with matching regions and health. On the current path four sheets released 48 drops. Eight tracked drops changed direction, 11 secondary marks reached supports, 14 reservoirs formed and one pickup removed 0.32256 of 5.022835 units. None was lost. Maximum imbalance was below 9e-16.

Both traced comparisons matched the first 3,265 random calls through the held input, including call sites and order. In the first pair all 4,083 calls matched across 203 frames including the eight-frame lead-in. In the repeat the first difference came at frame 58 from a separate pour splash. The two runs finished at 4,082 and 4,083 calls. Untraced runs also varied with audio timing. These checks establish a matched input sequence in the recorded pairs. They do not establish deterministic replays across machines or sound configurations.

The Rapier tests cover a flush seam and two free spills at 7 and 120 Hz, moving receivers, a clamped ledge, angled curbs, simultaneous flows, pressure behind an obstruction, boot pickup, queue eviction, stale decal handles and resets. To reproduce, use a private dev server on 58436, a fresh output folder and the following commands. Append `&liquid6=0` to each URL for the comparison. Use `OP2_FLUID=profile` with the first URL and the shot command for the load test.

```sh
out=tools/out/.scratch/liquid-check
mkdir -p "$out"
scene='/?map=range&contract=outpost&autostart=1&dev=1'
OP2_FLUID_LOG="$out/runoff.jsonl" npm run anim -- sheet --port 58436 --url "$scene" \
  --script tools/scripts/gore6-fluid.mjs --frames 136 --every 32 --wait 2500 --out "$out/sheet"

OP2_FLUID=play OP2_FLUID_TRACE=1 node tools/shot.mjs --port 58436 --url '/?map=range' \
  --w 1280 --h 800 --dpr 1 --wait 0 --timeout 360 --quiet \
  --script tools/scripts/gore6-fluid.mjs --out "$out/play.png" > "$out/play.json"

npx vitest run --no-fs-module-cache --maxWorkers=2 src/fx \
  src/render/{Decals,poolFlow,decalSheet}.test.ts src/gore/{wetContact,wetWorld,wetPairs,tracks,blood}.test.ts
```
