# Glare at overlapping contacts

Look between the two visors in the first column, then at the light on the arm in the third. The lower row keeps the bright tips of the flash farther out, leaving room to see the marks as the spray separates.

![Player camera crops with the earlier response above and the wider flash below. Two nearby actors, a chest burst, a forearm burst and the pair again on low.](clarity.webp)

The first three pairs show the first impact frame. The last shows the stock pair 50 ms later at 960 × 600, scaled to match. All use the ordinary range camera at 60 Hz. The canvas crops omit the HUD.

## Where the glare came from

In the [earlier replay](visibility.md), five hits across two stock actors left 1.9% of the sampled pixels close to the unobscured reference on the first frame. Diagnostic runs isolated one layer at a time. Hiding the airborne blood layer raised that to 3.3%. Hiding the first-person flash raised it to 33.0%. Hiding both flash layers, lines and streaks together reached 56.4%. By 150 ms the flash was gone, but the smoke layer still accounted for most of the difference. Every layer stays on in the comparison above.

The [contact tracker](../../../src/fx/contactVisibility.ts) recognises consecutive strikes less than 0.6 m apart on the same blood tick. The three existing bone-local points still follow the moving surfaces. A merged patch can trigger the response too. It fades with distance from 4 to 8 m and releases by 192 ms. An isolated hit keeps the earlier response.

The [flash](../../../src/fx/layers/flashes.ts) spreads across the line of sight without moving its root. Its hottest overlapping rays have a softer peak and a narrow bright edge. The close sparks and first-person wisp use the same projected points. The line ends and [airborne sheets](../../../src/fx/layers/blood.ts) retain the world-depth check. A fast side lobe can lead by up to 15 ms of sideways travel as its folded edge rolls up. No new pass, texture or per-hit shader variant is needed. World smoke and solid geometry still occlude the view.

## Matched frames

The [replay script](../../../tools/scripts/gore6-clarity.mjs) compares the previous response (`clarity6=0`) with the default. A separate reference hides transient FX materials and keeps the scene lighting and marks. Each percentage counts projected entry pixels within 24 levels of the reference in every 8-bit RGB channel. The [original sampling rules](visibility.md#matched-frames) weight larger marks more heavily. The reduced viewport draws every third tick, so its first sample is 33 ms after impact.

| Range replay | First draw before → after | Through 150 ms before → after |
| --- | ---: | ---: |
| Two stock actors, 1440 × 900 | 1.9% → 65.9% | 24.8% → 82.5% |
| Same pair, low preset | 47.8% → 71.4% | 65.1% → 80.8% |
| Same pair, low preset at 596 × 372 | 50.0% → 82.1% | 57.7% → 87.2% |
| Six hits, chest and head | 1.8% → 44.6% | 34.3% → 58.7% |
| Six hits, forearm | 25.4% → 66.6% | 55.4% → 81.5% |
| Chest and head, gore 2 and puff scale 7 | 4.5% → 63.1% | 40.3% → 68.0% |
| Eleven successive hits | 77.1% → 77.1% | 83.2% → 83.2% |

For the stock pair at 1440 × 900 the mean absolute difference fell from 25.65 to 7.82 RGB levels. In the central 468 × 468 crop, bright amber coverage retained 97.3% of its earlier area over the ten frames. The share of that light outside a radius of 90 pixels rose from 49% to 76%. Red coverage retained 97.8%. These colour masks estimate screen coverage only. A passing arm, deformation or the red kill indicator can still hide a mark. At 150 ms the returning wisp brings the stock pair down to 46.1% for that frame.

## Checks and cost

All eleven comparisons matched hit records, health, projected marks, cameras, sampled body and head indicators, clocks, puff records, live blood particles, random draws, draw calls and triangle counts. Five successive-fire controls kept their original first-draw and window scores. Animation Studio matched eye and rotation on all 44 HUD frames. Wrist position differed by up to 0.006 mm before input, also seen on same-setting repeats. With `contact6=0`, `compression=0`, gore level 0 or the target beyond 8 m, there were no active points.

Four pairs per preset alternated the order of the two settings. Each measured 35 draws from impact with a one-pixel GPU readback and no image capture. Program counts agreed on every draw, including the low preset's rise from 198 to 199. The high preset stayed at 204. On the same RTX 4090, median / 95th percentile times were 4.80 / 8.81 ms before and 5.25 / 9.84 ms after at 1440 × 900, and 3.80 / 7.01 ms before and 3.55 / 6.82 ms after at 960 × 600. First-use stalls remain in both runs. These shared-machine timings include the game step and readback.

With a private server running on the selected port, use a fresh output folder. Append scene names such as `twin twinlow twindrs` to capture a subset.

```sh
mkdir -p tools/out/.scratch
out=$(mktemp -d tools/out/.scratch/clarity-XXXXXXXX)
node tools/scripts/gore6-clarity.mjs --port 58456 "$out" > "$out/measurements.json"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx src/ui/hud src/gore/{damageFamily,blood,wounds,goreAudit,visorChips}.test.ts
npm run typecheck
```
