# Gore 7 • Tension and recoil

The clearest difference appears just after the third contact. Strands stretch across the opening. One edge gives way, then the rest recoils. The surface behind the ribs continues moving after the outer layer stops.

![Matched frame from the same opening with the older response on the left and the new fibres under load on the right](tension.webp)

This checkpoint extends [Gore 6](../gore6/checkpoint.md) on the December 16 game at `5fabcb378`. The tested gameplay revision is `5dc0f10f5` on `feat/gore7-1216`. To compare in the same build, reload with `?gore7=0`, or append `&gore7=0` to an existing query.

## What moves

- **Tearing across a strip.** [FibreSeam](../../../src/characters/anatomy/fibreSeam.ts) joins matching banks of an opening. It uses tension, relative motion, remaining support and drying to govern release across three or five points. Pulling either side affects the other. At most five joins are active per fitted opening. A refit carries partial tears first and spends only the remaining slots on fresh joins.
- **A shared strip between openings.** A second contact can load the strip from its other side. [The material coordinates](../../../src/characters/anatomy/fibreGrain.ts) follow both pieces as they part. The colour, grooves and wet crest move with the mesh.
- **A travelling cut.** The existing sweep supplies the arrival time for each tie. Ordinary blade input can leave some ties intact behind the leading edge. Authored finishers retain their timing. Only a live transfer carries an unfinished tear. Restoring a dormant body does not replay the release.

![One strip separating between adjacent openings](bridge.webp)

![The same sword input in both builds, with the surviving ties visible across the cut](blade.webp)

## What happens behind the opening

[Mounted motion](../../../src/characters/anatomy/mountedMotion.ts) follows the already simulated torso with a second, damped displacement. Repeated contact redirects each tether while preserving momentum. The lungs, heart, liver, stomach and gut have different amounts of travel. The glossy surface follows the slope. Bones and hard surfaces keep the original displacement. A severed or hidden row loses support. Old saves can resume at the pose they recorded.

The 140 nodes use 3,360 bytes of reusable state on a detailed body that activates the torso. The render copy stores relative travel in positive 24-bit values in the existing texture. Negative cut-plane references and missing nodes take precedence. No new draw, texture, vertex buffer or global simulation clock is needed for this motion. It follows the existing near-body budget.

[Surface detail](../../../src/characters/anatomy/organSurface.ts) uses the fitted centre of each soft organ to carry tapered branches around its moving face. Relief and gloss fade at the tips. The pattern fades out with distance. [Recess lighting](../../../src/characters/anatomy/interior.ts) tests the view through the measured opening and offsets excess darkening from screen-space ambient occlusion. Overlapping openings use the brightest single contribution. Low and passes with ambient occlusion disabled retain the earlier lighting.

![A late frame after the same three heavy contacts. The folds, branching surface and reflected light are visible behind the ribs](interior.webp)

## Verification

The left side of each comparison uses the same code with the new response disabled. The macro views hold the Range actor still and apply contacts to measured surface points. The sword close-up is a second camera on the player input replay. Slow motion displays the recorded samples directly.

| Check | Result |
| --- | --- |
| Six pairs of player replays | 364 samples matched after excluding timing and the new private motion data. The checks include health, camera, random stream, draw counts, contacts and marks. |
| Repeated, adjacent, heavy and oblique surface tests | 323 matched steps, identical poses, layouts, contact records, random-call counts and rendered geometry counts. The heavy sample reached 10.85 mm of relative travel at the most displaced grid node. |
| Sword | Same 88 input frames, 493 random draws and one contact on frame 26. Four initial ties on the new side. |
| Production build | Three confirmed hits per run on Low, Medium, High, Ultra and the disabled control. The new motion appeared on all four presets. No context loss or WebGL errors. |
| Recess light | Switching occlusion off on the same material gave pixel-identical images with this light enabled and disabled on every preset. Low also matched with the default passes. |
| Full suite | 11,433 passed, 11 skipped, one todo. TypeScript, packaging and asset checks passed. |

### Performance

Local Chromium used ANGLE on an RTX 4090 at 1152 × 648. Each cell below summarizes two fresh sessions with 96 measured gameplay steps each. The input replay waits for one pixel of GPU readback per frame. Timings include that wait. Sessions alternated in the order old, new, new, old.

| Preset | Median ms, old → new | p95 ms, old → new | Median draws, old → new |
| --- | --- | --- | --- |
| High | 6.4 → 5.7 | 14.0 → 11.6 | 274 → 274 |
| Low | 4.1 → 3.9 | 7.7 → 8.3 | 184 → 184 |

The samples are too short to claim a speedup. The first contact still took 32.6–35.7 ms on the new side. Advancing the hidden sample two extra steps during startup failed to reduce the first-contact median in eight fresh launches, so the experiment was dropped. Mac frame time remains unmeasured.

## Reproduce and isolate

Run the captures from this revision with a private development port. The output paths below assume a fresh local batch. Use the [Range trigger](../../../tools/scripts/gore7-seams.mjs) to hold a surface, [the input trigger](../../../tools/scripts/gore7-input.mjs) to observe player hits, and [the lighting check](../../../tools/scripts/gore7-aperture.mjs) to switch passes without rebuilding the material.

```bash
npm run dev -- --host 127.0.0.1 --port 58136 --strictPort
```

In a second shell, choose a fresh destination for each comparison.

```bash
dest="tools/out/.scratch/gore7-check-$(date +%s)"
mkdir -p "$dest"/{off,on}
for side in off on
do
  query='/?map=range&noLamp=1'
  if [ "$side" = off ]
  then
    query="$query&gore7=0"
  fi
  FILM=1 HZ=120 N=3 FAMILY=2 MOTION=1 R=.024 TAIL=32 START=22 \
    node tools/shot.mjs --port 58136 --url "$query" --w 1024 --h 576 --dpr 1 \
    --wait 0 --timeout 220 --quiet --script tools/scripts/gore7-seams.mjs \
    --out "$dest/$side/end.png" > "$dest/$side/log.json"
done
```

Use `N=2 GAP=.035 R=.016 FAMILY=1` for the adjacent case. Stop the private server when done and follow the project cleanup instructions.

| Switch | What it disables |
| --- | --- |
| `seams7=0` | All new bonds, including travelling ties |
| `ties7=0` | Only the travelling blade ties |
| `grain7=0` | Grain and wet relief on the strips |
| `mounted7=0` | Relative displacement inside the torso |
| `vessels7=0` | New soft-organ surface pattern |
| `aperture7=0` | Compensation for excess occlusion |

## Limits

The underlying body still uses a fitted grid and authored interior geometry. The extra motion is one-way, with no force returned to the skeleton. The visible branches are surface detail. They carry no fluid. Loose organs use the existing separate simulation after release. Tiny punctures, distant actors and cuts without paired edges may show little difference. This pass leaves combat balance, camera control, execution scripts and the published build alone.
