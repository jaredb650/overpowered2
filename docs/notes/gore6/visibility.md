# Keeping rapid hits readable

Follow the end of the bright tracer in the two left columns. In the lower row the mark stays on the moving surface while the spray travels past it. The middle columns show the arm coming through six overlapping hits and the chest turning away behind a second burst. The last column is from the seventh hit in a longer burst.

![Player-camera crops with the previous response above and the new one below. The middle of the moving spray opens earlier.](visibility.webp)

The crops use the same range inputs and ordinary camera at 60 Hz. From left to right they show the first SMG frame, a low-preset forearm hit, a six-hit forearm burst after 50 ms, a mixed chest and head burst after 67 ms, and the longer SMG burst at step 28. The low crop is scaled to match the others. The canvas crops omit the HUD.

## What changes

The [contact tracker](../../../src/fx/contactVisibility.ts) keeps up to three points in the local space of the struck bones. Hits on the same small patch in one tick share a point. A different limb or a second actor can recoil independently. Projection happens after the camera and scene have moved, in the current render viewport. The response fades with distance from 4 to 8 m and releases by 192 ms on the blood clock.

The [airborne lobes](../../../src/fx/recipes/blood.ts) fan to alternating sides. The [sheet shader](../../../src/fx/layers/blood.ts) tears the trailing edge along each lobe's flight direction. Overlapping sheets use their own folds to break up the edge. The projected points also temper the bright end of a tracer, the overlapping part of the first-person flash and its wisp. Ordinary world smoke still blocks the view. Particle widths, lifetimes, counts, real liquid paths, landings and wound sizes stay the same.

Only a body confirmation fired on the same tick as a close, central hit uses a wider gap. Each white stroke moves out by six SVG units. Stroke length, colour, time, aim reticle, armour, head and kill indicators are unchanged. In the stock-health SMG replay, the white strokes and their outlines crossed 11.1% of sampled mark pixels before and 3.8% after. This estimate uses the actual SVG transforms and stroke bounds. The aim reticle itself can still cover a small mark.

## Matched frames

For each replay, a third run hides transient FX materials while keeping the lighting, body motion and marks. The table counts pixels within 24 levels of that reference in **every** 8-bit RGB channel. The sample is the union of projected, precise entry discs from the current frame through 150 ms after each hit, with a minimum sample radius of two pixels. Larger marks therefore contribute more pixels. The first frame column includes the previously placed marks still in that window when a new hit first appears.

| Range replay | Hits | First frame before → after | Through 150 ms before → after |
| --- | ---: | ---: | ---: |
| Close SMG | 3 | 31.8% → 86.6% | 60.4% → 90.7% |
| Low preset, moving forearm | 3 | 21.1% → 86.9% | 69.3% → 97.0% |
| Six hits on the forearm | 6 | 0.2% → 25.4% | 9.4% → 55.4% |
| Chest and head, three actors in view | 6 | 0.0% → 1.8% | 4.1% → 34.3% |
| Stock health, three actors in view | 3 | 21.7% → 78.8% | 51.0% → 86.7% |
| Low preset, 596 × 372 viewport, every third draw | 3 | 63.6% → 99.2% | 77.9% → 99.5% |
| Two stock actors hit in one tick | 5 | 0.0% → 1.9% | 0.4% → 24.8% |
| Eleven-hit burst, three actors in view | 11 | 26.1% → 74.7% | 42.8% → 81.9% |

This measures interference from transient effects. Skin deformation, a passing arm or an occluded mark can make the projected sample differ from the visible opening. The two heaviest overlapping releases still cast substantial glare on frame one. Across the whole 150 ms window, the two-actor mean absolute difference fell from 89.6 to 25.7 RGB levels. The close forearm plume gets thinner as its sides separate.

Hit records, projected marks, health, camera poses, particle counts, random draws, render calls and triangle counts matched in every before and after pair. Animation Studio also matched the eye, rotation and both arms on all 24 paired HUD frames. The controls `contact6=0`, `compression=0`, gore level 0 and a target beyond 8 m all retained the original confirmation gap and produced no active points.

## Cost and replay

Four alternating pairs per preset used the eleven-hit replay with a one-pixel GPU readback after each draw, without image capture. On Chromium with an RTX 4090, 240 frames per configuration gave median / 95th percentile times of 6.3 / 13.4 ms with `contact6=0` and 6.1 / 13.7 ms enabled at 1440 × 900. At 960 × 600 they were 3.9 / 8.8 ms and 3.9 / 9.1 ms. This timing switch includes the [earlier contact changes](contact.md). Shared-machine variation exceeded the median differences. The low preset ran on the same GPU.

Use a private server for the [range trigger](../../../tools/scripts/gore6-visibility.mjs). The three passes below isolate the new response while keeping the earlier contact changes on. `VIS_STOCK=1` uses ordinary health. The default raises health for repeatable bursts.

```sh
out=tools/out/.scratch/visibility-$(date +%s)
for pass in off on ref; do
  extra=''
  if [ "$pass" = off ]; then extra=VIS_OFF=1; fi
  if [ "$pass" = ref ]; then extra=VIS_HIDE=fx; fi
  env VIS_N=20 VIS_PROBE=1 $extra node tools/shot.mjs --port 58447 --url '/?map=range' \
    --w 1440 --h 900 --dpr 2 --script tools/scripts/gore6-visibility.mjs \
    --out "$out/smg_$pass/last.png" --wait 500 --quiet
done
node tools/scripts/gore6-visibility.mjs "$out/smg_"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx src/ui/hud src/gore/{damageFamily,blood,wounds,goreAudit,visorChips}.test.ts
npm run typecheck
```
