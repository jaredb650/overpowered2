# First-person contact and runoff

Watch the support glove just below the cyan display. A return flattens, rolls over the knuckle and stretches into a streak. The leading drop leaves. A smaller ridge pulls back for 55 ms and stays on the glove as the hands move.

![Close views of the burst at steps 4, 9 and 32. The upper row shows the earlier beads. The lower row shows two longer streaks across the glove and side panel.](firstPerson.webp)

The rows use the same range inputs at 60 Hz. The upper row sets `firstPerson6=0` for the [one-face version](../gore5/firstPerson.md). The lower row uses the default. These are crops from a 1440 × 900 capture at device pixel ratio 2.

## What happened in play

The range trigger sets up a stationary trooper with extra health. Fire, jump, reload and the optional look down use ordinary input. The SMG hit at steps 0, 5 and 10. The shotgun hit six times at step 0. The greatsword struck once at step 28. The look down starts after both shotgun drops have left.

| Return | Catch | Distance travelled on surface | Faces reached | Release | Floor contact |
| --- | ---: | ---: | ---: | ---: | ---: |
| SMG side panel | 3 | 33.1 mm | 1 | 10 | 40 |
| SMG support glove | 4 | 26.1 mm | 7 | 10 | Local flight |
| SMG second panel | 13 | 35.4 mm | 10 | 39 | 97 |
| Shotgun side | 3 | 44.8 mm | 8 | 10 | 46 |
| Shotgun support glove | 4 | 25.2 mm | 8 | 10 | 41 |
| Greatsword support glove | 36 | 31.5 mm | 2 | 42 | 100 |

The earlier glove fit was 5.4 mm. The new SMG glove path fits 33.0 mm across nine faces. Motion interrupts it after six crossings, including a change of slope. The other drop at step 10 uses the last available probe, so the glove drop finishes in view space. The jump at 39 casts off the second panel drop.

In the shotgun pair, follow the two **small round marks right of the floor seam** beneath the larger splashes. Their measured doses were 0.08872 and 0.05016. Both reached the existing [world liquid system](liquid.md). The largest accounting error across the three full play traces was below 4e-15. The SMG and greatsword landings were below the frame. WebGL reported no errors.

## Motion and limits

- Each local return within 3.1 m can use one of the existing pockets per surface. The pose check tests the line of approach and the view to the catch and most of the way down the streak. If the centre of the fan is obstructed, one nearby approach can still reach the face. A rigid part moving over the path later can hide it.
- Edges join by position and opposite winding, including split normals. The path turns across up to ten faces. Gaps, ambiguous edges, steep turns, sight and heat exclusions, fabric and flexible fingers stop the search. Each fold shares a cross section. The leading mass rolls over the bevel while the ridge follows the surface. Gravity is sampled at the catch. A heavy drop can spill at an exposed lip or leave earlier under acceleration.
- A measured close return retimes the forearm check to the catch. The support side presses for 26 ms, holds through 43 ms, then settles by 204 ms. The second arm follows 16 ms later. Only the elbow bend changes. The paired SMG trace measured up to 18.2 and 14.0 mm of elbow displacement. Both wrists, held model position, camera, aim, action clocks, damage and base coat matched at all 111 samples.
- The world receives at most two starts per frame. The handoff waits for the current camera and projects the departure into the same pixel. A world query keeps it on the near side of close walls. A clearance under 75 mm discards the dose. The shared limits remain six probes and 16 flights, with two places held back for other spills. When the handoff is unavailable the earlier local flight remains.
- Swapping resets motion tracking and the forearm response. Existing marks stay with their owner. Washing, drying and resetting clear the wet layer. A miss, 80 aimed samples, the scripted sword draw, disabled viewmodel blood and 56 samples after aging by 60 seconds all showed zero raised instances. The close spatter, return spray, earlier first-person and global controls still apply. Lowest quality and resolution starvation skip new connected paths. Disabling shed drops or liquid tracking prevents world handoff.

The broad search keeps 64 candidates within the 480 primary vertex samples per surface. Up to ten candidates get additional edge and cover tests. A baked adjacency entry costs two or four bytes per index. Cover bounds take 24 bytes per 32 triangles. The rig keeps 20 pockets and 40 instances. One extra draw carries the wet ridges, at most 2,960 triangles. The three play traces peaked at 11 instances and 352 ridge triangles.

In local Chromium the isolated three-surface SMG contact took 0.213 ms median and 0.250 ms p95, up from 0.038 and 0.050 ms. Posing took 0.0065 and 0.0095 ms. The shotgun contact took 0.188 and 0.250 ms. These are CPU timings on a posed rig, with 20 warmups and 60 timed batches of eight contacts or 200 updates. Full-frame GPU cost, co-op and MacBook Air performance remain unmeasured.

## Reproduction

Run from the Animation Studio checkout. Set `GAME` to the game checkout, `PORT` to its private port and `OUT` to a fresh task folder. Each 16 ms capture tick advances one 60 Hz game step.

```sh
mkdir -p "$OUT"
script="$GAME/tools/scripts/gore6-firstperson.mjs"
for f in 0 1; do
  GEAR_STACKS=1 GEAR_TRACE="$OUT/smg-$f.jsonl" npm run anim -- sheet --port "$PORT" \
    --url "/?map=range&firstPerson6=$f" --script "$script" --frames 111 --every 16 --out "$OUT/smg-$f"
done
GEAR_MODEL=shotgun GEAR_LOOK=1 GEAR_TRACE="$OUT/shot.jsonl" npm run anim -- sheet --port "$PORT" \
  --url '/?map=range' --script "$script" --frames 93 --every 16 --out "$OUT/shot"
GEAR_MODEL=greatsword GEAR_TRACE="$OUT/arc.jsonl" npm run anim -- sheet --port "$PORT" \
  --url '/?map=range' --script "$script" --frames 118 --every 16 --out "$OUT/arc"
GEAR_PROFILE=1 node tools/shot.mjs --port "$PORT" --url '/?map=range' --script "$script" \
  --wait 500 --quiet --out "$OUT/profile.png" > "$OUT/profile.json"
```

The adjacent `.jsonl.paths` records knots, actual travel, release requests, world starts and hits by seed. Its `film` field counts drawn indices. Set `GEAR_STACKS=1` to record random calls after the first trigger step. The SMG pair matched 924 calls by step, value and site. A separate 82-step shotgun pair using `GEAR_STEPS=80` with two frames matched 2,377. The 58-frame high-resolution floor pair differed at one step when an audio and a pour call changed order, then converged. This timing variation also occurred across repeats with the feature off. No recorded calls came from the new gear logic.

Tests cover split normals, folds, blocked seams, occlusion, slot reuse, wall clearance, projection and liquid accounting. The same fixed path produced identical travel, index counts and sampled ridge positions at 7, 30, 60 and 120 Hz. Moving catches can release on different sampled frames. Local evidence under `tools/out/gore6-1216/firstperson/` includes `first-person.mp4`, `landing.webp`, `metrics.json`, traces and timing logs.
