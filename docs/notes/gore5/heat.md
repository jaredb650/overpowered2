# Fire on a torn edge

Fire used to clear almost every fitted strip together, then narrow the opening as the body darkened. Now the opening keeps its torn outline. The wet edge dulls, the thin ends curl back toward their own attachments and the ember line retreats along the remaining folds. Fine threads disappear before the deeper strands. The inset wall stays until the existing fire or stripping rules remove its support.

## How it follows the body

The fitted mesh records the displacement from a free vertex to its root in bind space. A span with both ends attached pulls toward the chord between them, leaving both ends in place. Each half of a broken span uses its own surviving root. The vertex shader takes up to 58% of that distance and bends the end along its normal. Plate lips stay rigid. The skin shader uses the original hole, contact pattern and split edges to place the dull crust and ember flecks.

The burn amount, ignition location and local fire openings drive contraction and loss. The ember signal and world clock drive the glow. Cooling leaves the same shortened material in place. Relighting at the same burn level brings back its light. Restore rebuilds the offsets from the saved contacts. A new opening can still remove those contacts or cut through them. No separate timer or saved heat history is added.

The fitted patch reuses the interior shader's `aIn` input. When the patch has supported spans or hems, it costs three signed bytes per vertex at fit time, including before ignition. Each component saturates at 127 mm. Other patches keep the existing attribute alias. The effect adds no draw calls or per-frame mesh allocations and leaves the gameplay random stream and network data unchanged. Contraction is a visual displacement and does not feed the pose, spring solver, hit tests or the body's burn schedule.

Use `heat5=0` or `gore5=0` for the earlier fire treatment. This pass also respects the existing fire, burn appearance, under-skin, layered surface, anatomy and identity switches. With `tissue4=0` the surface can still char, but there are no fitted contraction offsets. Far bodies keep their existing approximation. Separate equipment can obscure a tear. Archived marks and vaporization retain their earlier paths.

## Range checks

The local evidence lives under `tools/out/gore-publish-1215/heat/` in the studio checkout. Four scripted contacts left two sites, 858 fitted triangles and 2,157 offset bytes. Both sites retained their recorded damage through the held-pose sweep. No browser or WebGL errors were reported.

- `layers.mp4` pairs the old and new treatments with a fixed pose, the game's fire update and surrounding particles hidden. Both first frames were byte-identical. At 3.84 s the larger opening and contracting edges remain visible on the right. The player's view in `range.mp4` uses ordinary game updates and shows how flame sprites and motion obscure finer changes.
- `cooling.webp` holds burn at 0.4 and sets ember to 1, 0.28, 0 and 1. The cold snapshot restored both sites and matched every offset byte. At the same clock value, relighting reproduced the hot frame within the comparison threshold.
- `trace.json` records the Studio captures and a separate 800 × 560 readback. At burn 0.29, zeroing the offsets with the new finish still active changed 31,976 pixels. A repeat render changed 47. The threshold was a difference above five in any RGB channel. The unburned comparison changed zero pixels. These are controlled appearance checks. No frame-rate benchmark was taken.

Run from the studio checkout with `GAME` pointing to the game checkout, `PORT` to its private loopback server and `OUT` to fresh scratch. Studio advances a 60 Hz simulation step per 16 ms tick.

```sh
script="$GAME/tools/scripts/gore5-heat.mjs"
for f in 0 1; do
  npm run anim -- sheet --port "$PORT" --url "/?map=range&heatStudy=1&heat5=$f" --wait 2500 --script "$script" --frames 76 --every 80 --video --out "$OUT/near-$f"
done
npm run anim -- sheet --port "$PORT" --url '/?map=range&heatMotion=1&heat5=1' --wait 2500 --script "$script" --frames 60 --every 96 --video --out "$OUT/player"
node tools/shot.mjs --port "$PORT" --url "http://127.0.0.1:$PORT/?map=range&heat5=1&heatProof=1" --w 800 --h 560 --dpr 1 --wait 30 --timeout 340 --script "$script" --out "$OUT/proof/end.png" --quiet
```

From the game checkout, the focused checks cover fitted attachments, offset packing, flags, fire, damage memory and aging.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/anatomy/{heat,tears,impact,strata,boneSections,open}.test.ts src/characters/surfaceWounds.test.ts src/gore/{fire,burnlook,burnBody,aging,armourMarks}.test.ts src/core/gore5.test.ts
npm run typecheck
```
