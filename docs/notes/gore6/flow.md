# Pools that follow the surface

The same ten drops land on two adjoining panels in the range. The earlier reservoirs are on the left. On the right, the liquid fills the channel behind the low rail, crosses the joint and hangs over the front edge. The second row catches a piece of moving plywood squeezing a thin track through the pool. Three drips reach the lower shelf by 2.88 seconds.

![Earlier pools at left and surface flow at right, before and during the passage of the plywood.](flow.webp)

These are paired in-game crops at 2.240 and 2.816 seconds. The Animation Studio trigger adds lit boxes and matching Rapier colliders, hides the HUD and viewmodel, and admits ten measured flights 39 mm above the surface. It credits the starting inventory once per accepted flight. At 2.47 seconds it throws one piece through the game's debris system. The recorded camera and debris paths matched across both takes. The game supplies every mark, pickup and landing.

| Over 4.096 seconds | Earlier | Surface flow |
| --- | ---: | ---: |
| Issued | 6.92000 | 6.92000 |
| Still pooled | 4.81000 | 4.68732 |
| Removed by contact | 2.11000 | 2.16000 |
| Wall residue | 0 | 0.07268 |
| Lost | 0 | 0 |
| Transfers across the joint | 0 | 11 |
| Drips to the shelf | 0 | 3 |

The transfers and drips move the same material. Adding them to the inventory would count it twice. The largest absolute balance error was below 3.6e-15. The plywood displaced 164 wet cell samples over its passage.

## What moves

This extends the [measured liquid](liquid.md) that reaches a cuboid's upper face. The older pour, splash and death-pool systems keep their own shapes and lifetime rules. The solver never adds an entry to the persistent slip map. It runs locally without changing player forces, game events or network messages.

- Each cell owns part of a dose. The depth difference between neighbours and the projection of gravity onto the support drive the flow. Dry cells resist entry more than wet channels. A fixed variation across the tile gives the rim places to catch. A second arrival can dislodge it, and tipping the support wakes a quiet field.
- A thin Rapier overlap above the face finds obstacles. The simulation transforms samples into the local space of up to eight boxes. They close channels, and a moving box pushes liquid out to a free edge. A sealed pocket can retain liquid until the obstruction moves.
- Only a wet band at a real lip can drain. A short probe beyond it looks for an adjoining face up to 28 mm lower. A neighbour gets a separate dose that moves with its support. The shader borrows colour across the joint while the panels touch. At an open edge the existing wall runs and swept flights carry the material away. An occupied receiver or full queue can refuse a handoff without taking any liquid.
- [Wet contact](transfer.md) tests the actual cells. A clean boot squeezes a strip in the recorded walking direction and lifts up to 0.48 units from a detailed pool. A separate take used two ordinary sheet launches on the range floor and one simulated forward input with the camera pitched down. One plant registered at about 2.32 seconds, leaving 4.11255 pooled and 0.48 picked up out of 5.21088 issued. Residue and spray accounted for the rest. The walker received four wet steps.

## Bounds and controls

Up to eight of the twenty reservoirs use 35 × 35 tiles with a guard cell and a 16 mm pitch. Admission requires 0.105 units, a suitable cuboid top and a camera within seven metres. Small, distant and excess arrivals keep the earlier ellipse. The field runs at 60 Hz for 88 steps per fresh deposit, at most nine steps per update. Contact, motion and draining can wake it again. At most two overlap surveys share the six support checks per update. The paired run peaked at five checks and the walking take at six.

The existing decal draw reads coverage and depth from a 58,800-byte RG8 texture. It also retains sixteen recently dried outlines before older shapes return to a procedural approximation. The sampled decal program used 16 texture samplers on a WebGL context with 32 fragment units. Normal and thermal colour grades completed without reported GL errors. Quality levels 0 and 1 made no field surveys. Capture and resolution starvation suppress the extra surface work.

This is a local approximation. A very fast mover can pass between surveys. Irregular meshes and obstacles beyond the box budget can be missed. In the recorded version, a seam deposit needed another arrival before it could feed a second outlet. [Spillways](spillways.md) now carry one dose across successive panels and over a lip. A dried shape or a thin wiped trace may remain visible after pickup is exhausted.

The usual `liquid6=0`, earlier liquid switches and `liquidSheets=0` disable the measured path. `poolFlow=0` disables this extension and the older pool connections. `wetTransfer=0` or `transfer4=0` suppresses pickup. `transfer6=0` retains the single-use impression. The trigger's `flowReference=1` changes the runtime pool switch after decal construction, keeping the earlier shader connections and the same tracked supply for the paired comparison.

## Verification

The existing range stress test on an RTX 4090 at 1280 × 800, quality 3, reached twenty live reservoirs. Over its 240-frame burst, median and 95th-percentile liquid sync times were 0.2 and 0.3 ms, versus 0.1 and 0.2 ms with `poolFlow=0`. These are CPU timings for that run. The full switch also changes the older shader path.

The separate range input replay matched the four hit frames, regions and health values and the first 3,258 random calls through held input. One active take matched all 4,152 control calls including their sites and order. Two others finished at 4,147, first differing at frame 50 around an existing body smear. Those two runs already differed in the incoming sheet at frame zero, before any reservoir existed (0.80919 versus 0.82522 units). These traces show matching input and variable later effects. The scoped tests separately verify startup random-call parity and zero additional game draws during flow and displacement.

Use a fresh output directory and a private server. Run the Animation Studio command from a checkout containing the CLI, passing the absolute path to this branch's trigger if needed. Append `&flowReference=1`, `&flowWalk=1`, `&flowThermal=1` or `&flowQuality=1` to the scene URL for the other takes.

```sh
out=tools/out/.scratch/flow-check
mkdir -p "$out"
scene='/?map=range&contract=outpost&autostart=1&dev=1'
OP2_FLOW_LOG="$out/flow.jsonl" npm run anim -- sheet --port 58446 --url "$scene" \
  --script tools/scripts/gore6-flow.mjs --frames 129 --every 32 --wait 2500 --out "$out/run" --video

npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx \
  src/render/{Decals,BloodMap,poolFlow,decalSheet}.test.ts \
  src/gore/{wetContact,wetPairs,wetWorld,tracks,blood,pour}.test.ts src/vehicles/drive/wetTread.test.ts
```
