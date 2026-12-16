# A loose piece presses liquid out

A hard landing squeezes one small charge from a wet organ. In the top row the moving support pulls away, the middle thins and the tips recoil separately. Below, the liquid reaches a moving lip and falls to a second surface.

![A wet bridge stretches and parts on a dropping tray, then a moving edge spills onto a second surface](squeeze.webp)

## Range checks

The [trigger](../../../tools/scripts/gore6-squeeze.mjs) releases one liver on a moving box. In `lift` the top drops 19.5 cm. In `tray` it slides 26 cm past a lower box. The game solves the impact, rebound, attachment, flow and next landing. The third start, `split`, uses an ordinary waist separation on a Range trooper and lets both halves fall freely.

| Start | Measured in game time from release |
| --- | --- |
| Lift | The piece pressed at 192 ms. Of 0.5577 units, 0.1171 stayed between the surfaces. The neck broke at 352 ms and both ends cleared by 400 ms. |
| Tray | The pressure point lay 14 cm inside the edge. Flow moved with the tray by 208 ms and left the lip at 624 ms. By 1,600 ms the lower surface held a pool. Of 0.5577 units, 0.3754 pooled and 0.1823 stayed on surfaces. |
| Split | The stomach pressed at 352 ms and the liver at 384 ms, releasing 0.5146 and 0.6263 units in different directions. The legs briefly cover the contact. Look for the streak beyond the loose fold. |

With `squeeze6=0` there were no presses. Loose piece poses, spring values and game random call counts matched at all 471 paired samples. The maximum liquid balance error was below 3 × 10⁻¹⁶ units. These controlled views used up to two additional draw calls.

## Contact and limits

[OrganSqueeze](../../../src/gore/organSqueeze.ts) reads the impulse-weighted contact points on both bodies. Normal velocity change and impulse per mass limit the outflow. Slip against the moving surface and the footprint offset steer it. Each piece has one charge, diminishing after two seconds and dry by eight. A qualifying hit spends the opportunity even if all slots are full.

[OrganFilm](../../../src/gore/organFilm.ts) can also displace up to 0.24 units from a measured pool at the same spot on the same box. Only a successful [surface flow](liquid.md) debits the donor. The held 21% follows both surfaces for at most 210 ms and then becomes non-transferable residue. With wet strings off, the whole dose goes to flow. Existing pickup and drying apply to the next pool.

- Only upward box tops within 7 m at quality 2 or above qualify. Starved frames skip new work. A fast contact can end between samples. The moving pin follows a rounded fit to the piece and its squash. No forces are added.
- Each update allows three contact searches, six pair reads and two of the six existing liquid probes at intake. Two bridges use twelve spare vertex pairs each. Intake stops at four live flows.
- The [tests](../../../src/gore/organSqueeze.test.ts) cover 30, 60 and 120 Hz, reversed travel, corner strikes, a donor pool, a single boot pickup, drying, sleep, saturation and reuse. All 363 tests in 35 related suites passed with a clean typecheck.

## Replay

Use a private server. Choose `lift`, `tray` or `split`. Append `&squeeze6=0` for the control and `&close` for the second split view.

```sh
studio=${OP2_STUDIO:-$PWD}
mkdir -p "$studio/tools/out/.scratch"
out=$(mktemp -d "$studio/tools/out/.scratch/squeeze-replay-XXXXXXXX")
script=$PWD/tools/scripts/gore6-squeeze.mjs
(
  cd "$studio" || exit 1
  npm run anim -- list
  npm run anim -- sheet --port 58474 --url '/?map=range&press=lift' \
    --script "$script" --frames 48 --every 16 --out "$out/lift"
)
node tools/shot.mjs --port 58474 --url '/?map=range&press=tray' \
  --script "$script" --quiet --w 1280 --h 720 --dpr 1 --wait 0 \
  --out "$out/tray.png" > "$out/trace.json"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/organSqueeze.test.ts
```

The private handoff under `tools/out/gore6-1216/squeeze/` includes `squeeze.mp4`, `paired.mp4` with the control at left, `trace.json.gz`, `measurements.json` and `checks.log`. The separate paired `split.mp4` follows the free fall from two angles. The close film uses 16 ms spacing played at 30 fps. Its two takes start on capture frames 5 and 4, counting from zero.
