# When pools meet

Three spills spread on the range floor. The first pair meets on the right. A wet boot presses the middle of the pool, a small wave follows the toe and the next two steps leave prints. These player-camera crops show 960, 1,680 and 2,640 ms. The top row uses `poolFlow=0`, the bottom row uses `poolFlow=1`. The trigger supplies the floor contacts without drawing an actor over them.

![Three spills before and after joining, during the step and after the wave settles](pools.webp)

Growing pour and death pools look for a wet neighbour on the same plane when placed or resized. Both edges extend toward contact. Their raised lips flatten where they meet, and the floor map keeps the joined outline after the decals retire. The check considers 40 recent pools and each can extend in two directions. It approximates contact from the mean elliptical edges. A narrow wall between coplanar patches can still interrupt a join visually. It uses the existing scene depth and casts no extra rays.

The four most recent wet contacts can disturb the surface. Sliding produces a broader front every 25 cm. At most one wave per pool lasts up to 620 ms. Existing pickup, prints, smears and drying keep their own clocks. A visual join adds no pickup area. The effect adds no decal slots, passes or textures. It adds work to the decal shaders, which has yet to be measured on the MacBook Air.

## Repeat the comparison

Serve the feature checkout on a private port. Run from a checkout with Animation Studio, setting `FEATURE` to the feature checkout. Use a fresh output directory for each comparison.

```sh
for mode in 0 1; do
  npm run anim -- sheet --port 57563 --url "/?map=range&gore3=1&poolFlow=$mode" \
    --script "$FEATURE/tools/scripts/gore3-pools.mjs" --frames 12 --every 240 \
    --out "tools/out/pool-comparison/pass-$mode"
done
```

Append `&hud=1` to keep the player light, viewmodel and HUD. Append `&step=1` to raise the far right spill by 14 cm. The raised spill stayed separate. All four range captures finished without browser errors. Type checking and 87 tests on decals, the floor map, blood, pours and tracks passed.
