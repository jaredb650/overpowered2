# When a drop lands between inputs

Changing a pose can send the same drop to the floor one frame earlier. The decal then takes a few random numbers before the next camera shake or reaction. A close replay can have the same contacts and damage, yet a different shake or fall. The [walking comparison](balance.md) first showed that at tick 44.

## What moved

- Pour marks now take their own draws for cell, turn, flip, edge variation, wall runs and pool appearance. The existing generator for lip motion and drop trajectories stays separate. Pool joining, replacement, ripples and the sound of the first deposit still run.
- The small crown thrown up at contact has its own generator, including tone and shader variation. A strand landing from the existing stain queue also uses a private source for its mark. The booking, flight, contact callbacks and seeded beads keep their original paths.
- Boot wipes, slides, queued drags and the trail from a moving wound use local surface variation. Body and crawling-piece widths have a separate source because a width can affect wet pickup. An intervening boot wipe must leave that width alone.
- Only the corresponding cues use local take selection and pitch. The mixer keeps its no-repeat rule, sample fallback, culling, pitch range and voice limits. The same decals still make sounds. The streams reset with their owners and never replace the game generator.

Use `streams6=0` for the previous draw order. `gore6=0` and `gore5=0` also disable the change. A single feature switch such as `support6=0` leaves these streams enabled on both sides of a comparison. The new default frees shared numbers for later use. Comparing the default directly to the old build can still change the later shake or fall.

## Range input

The [probe](../../../tools/scripts/gore6-streams.mjs) starts with a stationary 70 HP trooper. It waits for the audio bank, fixes the incoming idle phase, seed and tick counter on the pooled animator before the first pose, and runs 188 steps at 60 Hz. A fixed game seed alone left differences in the initial pose on some loads. Only the test harness controls the clock and traces shared randomness.

The first press is at step 0. The next starts at 84. One side runs extra cosmetic work between them in separate wet fields, sharing the real renderer, physics world, effects and mixer. It adds nine small marks, five crowns, one pool, a boot wipe, a body smear and a drag. It requests 14 sounds. The separate fields keep the extra ink out of real contact queries.

| Seed | Shared draws with and without extra work | Previous draws without → with | Previous draws inside extra work | Previous peak shift of head |
| --- | --- | --- | --- | --- |
| 33 | 1,721 both | 2,378 → 2,551 | 171 | 332 mm |
| 73 | 1,736 both | 2,381 → 2,548 | 171 | 175 mm |
| 543 | 1,750 both | 2,267 → 2,429 | 178 | 149 mm |

All three current pairs matched every recorded shared call site in order, the cumulative state each step, five shots, four hit points and damage results, health, camera orientation, player and target positions, velocity, stagger, hips, head and both feet. The extra work itself took zero shared draws. With `streams6=0`, the first extra draw was at step 12. Camera orientation first changed at 84, by up to 0.136° across these takes. The head paths separated at 94. The hit results and final health matched even in those earlier pairs.

For seed 33 the hit sequence ended at 45, 26.25, 1.25 and 0 HP. The same take at 1440 × 900 and device pixel ratio 2 matched the 1280 × 800 run throughout. With no extra work, switching between the old and new streams changed the post-hit head path by up to 349 mm across the three seeds. These comparisons establish independence from the added marks within a setting. They do not establish identical replays across versions.

For the disabled control the browser served the eight affected runtime modules from `c37f587d9` in memory, plus the two original smear calls in the current gore update. Other changes stayed in place. On seed 33, `gore6=0` matched that control on all 188 samples, shots, hits, landing counts and 2,378 shared draws. Refactoring moved source locations, so this check compares call counts and the order of first-seen site indices as well as state.

## Earlier reports

The [walk audit](../../../tools/scripts/gore6-balance.mjs) compares support on and off for 160 steps. With `streams6=0` the first mismatch was the pour mark at tick 44, with totals of 1,325 and 1,319. Isolating pour and slide work exposed a queued strand landing at 53 versus 54. After that change the next difference was a walking trail at 104 versus 103. With all three paths covered, both takes had the same 947 draws at the same sites on the same steps. Health, stagger, strength, response, steering, velocity, phase and foot planting matched. The intended weight shift and the later contact points on the moving skeleton still differed.

The [fabric input](fabric.md) is a useful limit. Two fresh pairs on the leg matched the contact, health, wound counts and active regions for 63 frames. Each ran 3,008 shared draws with zero inside the fabric methods. In one pair nine calls changed order between chunk motion and impact audio after the first 2,891 matched. The repeat pair matched throughout. The same nine differences appeared across two repeats with fabric enabled. A fresh pair with the earlier streams matched all 3,362 draws. This run did not reproduce the older fabric divergence.

Immediate damage effects, other untagged audio and physical reactions can still touch the game generator. Ordinary cast patterns keep their original draws. A real additional collision, a different wet contact or a saturated effect or voice budget can still change later work. Network replication and execution scheduling are unchanged.

## Cost and evidence

There are no additional passes, slots, rays or voices. A local Chromium CPU trial alternated the two settings over 48 warmed batches of 4,096 groups per setting. A crown, a directional mark, a wipe and a drag together took a median 1.42 µs with local draws and 1.34 µs with the earlier draws. The trial excludes GPU submission and audio playback. It does not measure full frame time.

The local handoff in `tools/out/gore6-1216/streams/` includes the normal input take `streams.mp4` at 60 fps without audio or added marks, the final frame `range.png`, `trace.json.gz`, `measurements.json`, and the timing and test records. Run `node measure.mjs` there to check the saved traces. The [targeted tests](../../../src/gore/streams.test.ts) include moving sources, recycled pools, frame boundaries, seeded vertex records, wall marks, mirrored cells, take rotation, missing-sample fallback and contact width after a wipe. The scoped run passed 715 tests. Five optional audio checks skipped because their separate render report was absent. TypeScript passed.

## Reproduce

Serve the game on a private port. Run from the game checkout, with `OP2_STUDIO` pointing to the checkout that provides Animation Studio if needed. The probes write only to the selected scratch folder.

```sh
studio=${OP2_STUDIO:-$PWD}
out=$(mktemp -d "$studio/tools/out/.scratch/streams-XXXXXXXX")
script=$PWD/tools/scripts/gore6-streams.mjs
port=58451
for seed in 33 73 543; do
  for mode in active prior; do
    for load in 0 1; do
      name="$seed-$mode-$load"
      query="/?map=range&streamLoad=$load"
      if [ "$mode" = prior ]; then query="$query&streams6=0"; fi
      STREAM_SEED=$seed node tools/shot.mjs --port "$port" --url "$query" \
        --w 1280 --h 800 --dpr 1 --wait 0 --timeout 360 --quiet \
        --script "$script" --out "$out/$name.png" > "$out/$name.json"
    done
  done
done
(
  cd "$studio" || exit 1
  npm run anim -- list
  npm run anim -- sheet --port "$port" --url '/?map=range' --script "$script" \
    --frames 188 --every 16 --video --out "$out/sequence"
)
ffmpeg -loglevel error -framerate 60 -i "$out/sequence/sheet-frames/f-%04d.png" \
  -an -c:v libx264 -pix_fmt yuv420p -crf 15 -movflags +faststart "$out/streams.mp4"
```

For the walk, use the [balance command](balance.md) with `BALANCE_AUDIT=1`. For the leg pair, run [the input probe](../../../tools/scripts/gore6-head.mjs) with `AUDIT=1 BONE=11 N=57 ITEM=awl`, a 960 × 600 viewport, DPR 1 and `--wait 2500`. Give each take a separate folder for the frames.
