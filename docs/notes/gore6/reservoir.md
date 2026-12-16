# A pool on a moving shelf

The drawer travels 64 cm. The pool goes with it. As the drawer tips, the near edge darkens and drops run off onto the steel shelf below. A thin film stays on the raised end.

![A trooper settles across the bench, the drawer slides out, liquid spills over the lip and collects below](reservoir.webp)

The [Range fixture](../../../tools/scripts/gore6-reservoir.mjs) adds two benches, a tipping drawer and a lower shelf for this view. It sets the trooper's starting pose and velocity, moves the drawer collider and mesh together and follows the action with a camera. The ragdoll settles under physics. The game chooses the contact, starts the pool at 272 ms and handles the flow.

## Where the liquid goes

[PourField](../../../src/gore/pour.ts) used to leave a growing pool and its wet contact at the original world point. It still uses that 24–29 second spread on broad, stable ground. When the target radius plus 6% reaches an edge, or the box can move or break, the existing floor hit gives [LiquidPools](../../../src/fx/liquidPools.ts) one dose. The [world lookup](../../../src/world/objects.ts) also recognizes moving and breakable scenery with no parent rigid body.

The dose uses the final wet supply for that radius, up to four units. The amount is available immediately. A boot, an outgoing drop and a neighbouring surface all draw from it. Drips from the same body landing on that face count toward the original dose, including drips already airborne. An upgrade, a spent pool or a recycled decal cannot start another dose for that death. Moving marks stay out of permanent floor tiles.

The [flight](../../../src/fx/liquidFlight.ts) starts at a checked wet lip. If the support disappears, the remaining liquid can leave once from a wet point with the last measured surface velocity. A terminal landing can ride another moving shelf. The receiving pool cannot start another drain.

## Checks and limits

The enabled recording issued 2.01819 units. Nineteen drops carried 1.67980 to the lower shelf and 0.33839 stayed on the drawer. No liquid was lost. The largest balance error was below 3 × 10⁻¹⁵. The run peaked at three simultaneous flights and six liquid probes per update. The control with `reservoir6=0` left one fixed pool. All 314 paired samples matched for the ragdoll centre and drawer motion, and the 32 paired camera samples matched. The hidden player's idle wrists varied by up to 0.043 mm between runs, including two enabled takes. Neither admission nor liquid sync drew from the shared random generator in this scene.

- Only upward box tops qualify. Other geometry, quality 0, a starved renderer, stain capture and disabled streams, liquid or pool flow retain the old path. Disabling wet transfer suppresses pickup on the moving mark.
- Quality 2 or higher within 7 m can use one of eight detailed fields. The cheaper ellipse rides the face without simulating flow across its rim. These pools last up to eight seconds after the last deposit.
- At most two deaths enter per liquid tick. A full bank of 20 pools can merge a new dose on the same face or decline it once. When all 16 flights are busy, a removed support loses the remainder. Tiny or distant remnants retire as residue.
- [Tests](../../../src/fx/reservoir.test.ts) include a real gantry, a destructible slab, rotation, boot pickup, removal at 7, 60 and 120 Hz, ring reuse, capacity limits and unchanged growth on broad ground.

## Replay

Serve this checkout on an unused private port. Set `OP2_STUDIO` to the checkout containing Animation Studio. For the control, add `&reservoir6=0` to the URL and use fresh output paths.

```sh
studio=${OP2_STUDIO:-$PWD}
mkdir -p "$studio/tools/out/.scratch"
out=$(mktemp -d "$studio/tools/out/.scratch/reservoir-replay-XXXXXXXX")
export OP2_ANIM_TRIGGER="$PWD/tools/scripts/gore6-reservoir.mjs"
export RESERVOIR_LOG="$out/trace.jsonl"
(
  cd "$studio" || exit 1
  npm run anim -- list
  node tools/sheet.mjs --port 58478 --url '/?map=range&contract=outpost&autostart=1&dev=1' \
    --script tools/anim/probe.mjs --frames 311 --every 16 --w 1600 --h 900 --dpr 1 \
    --wait 2500 --keep --pick 20 --cols 5 --timeout 370 --out "$out/shelf.png"
)
npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx/reservoir.test.ts
```

The local handoff in `tools/out/gore6-1216/reservoir/` includes the enabled clip at 1600 × 900 and 60 fps, the measured trace, the control trace and a summary. The clip samples the original 16 ms sequence at playback speed.
