# A fold under load

Watch the strip nearest the elbow. It carries the pull, recoils onto the sleeve after the first contact, then comes free when the other side takes a hit. In the middle view both attachments follow the new skinned edges through the split. On the right, the fold and the older narrow strips ride over a tilted shelf.

![Earlier setting above and current below. Each column shows the same frame of the elbow, split or rising shelf.](separation.webp)

## What moves

[PartingFilm](../../../src/gore/partingFilm.ts) admits close, ordinary separations at its existing join. The [fold](../../../src/gore/stumps/separationFold.ts) starts on two actual fibres of each fitted end or on vertices of both fresh cap groups. Each cap keeps its vertex indices through the rigid to skinned handoff. A fragment keeps its own local seats until that fragment slot is reused.

Each of two lobes has a short collar at either end and a longer shared middle. Four independent stitches join the collars to the middle. Extension, repeated pulls, a sudden catch or a later resolved contact near an attached end can overcome a stitch. The next stitch takes more load. The middle keeps its velocity and wrinkles when one end gives. It can then drape, slide or fall away. The two collars stay with their own pieces. The [surface](../../../src/gore/stumps/separationSurface.ts) rounds each span without interpolating across torn stitches. All movement is visual. No force goes back into the bodies. No joint, action, camera or execution timing changes.

[Contacts](../../../src/gore/stumps/separationContact.ts) use nearby world and prop shapes, relative surface motion and a thin panel sweep. A released fold can also deflect on the nearest ragdoll capsule. Only world and prop contacts can take a print. The first uses 56% of the available film. A second must land far enough away in the receiver's frame and consumes the remainder. Each hands 68% of its debit to the existing transfer field. A short local plane approximates irregular terrain. The bounded probes can miss crowded corners, very thin details or a fast mover that crosses the entire query between samples.

At most three folds share one draw. Each adds 1,056 triangles. The 26 simulated points use up to 12 substeps per frame. Settled pieces stop uploading and recheck support at 90 ms intervals. Start within 6 m at quality 2 or higher. Camera distance, missing owners and detail pressure retire work. In a separate desktop browser run the complete parting append took 0.20 ms median and 0.40 ms at the 95th percentile over 103 moving-shelf samples. This includes the older strips and excludes GPU time.

## Matched Range takes

The [trigger](../../../tools/scripts/gore6-separation.mjs) uses the game’s Range and a Trooper. Close views rerender after the normal game frame and restore its camera. Separate Animation Studio samples show the player view with the lamp off. The shelf is a scripted kinematic test prop and that take uses the game's existing held-part path. The other two use the ordinary settled ragdoll and split paths.

The local handoff in `separation/` contains the silent `separation.mp4`, matching `comparison.mp4` with the earlier setting on the left, three clean clips, `player.webp`, and the per-frame traces. Each clip uses every 60 Hz sample once at 30 fps for half-speed playback. Frames below start at zero within each clip.

| Clip | Frames in film | Observation |
| --- | --- | --- |
| `two-hit.mp4` | 0–119 | The cut starts on 8. Two corpse raycasts resolve to different owners on 45 and 75. The fold goes from four stitches to two to none. One middle point travels 24.25 cm from 74 to 98 and shifts less than 0.02 mm from 95 to 119. With no later hits the fold still joins both owners on 119. |
| `partial-split.mp4` | 120–197 | Both rigid caps on 8 become weighted skins on 9. The upper stitches release separately on 16 and 17. The remaining end follows the lower half down. |
| `moving-shelf.mp4` | 198–341 | Contact lasts from 40 through 83. Two local prints land on 40 and 82. On 64 one middle point is 10.91 cm higher than in the identical held motion without a shelf. The loose side releases on 79 and 80, compared with 99 and 103 in open air. |

All 342 matched frames agree exactly on sampled world time, camera position and rotation, global random draw count and the measured owners' transforms or joint positions. Parting append consumed zero game random draws. One independent reference load consumed extra random draws before the split. Its rerun matched from the initial frame. Run `node source/check.mjs` in the local handoff to recheck the saved pairs, untouched body and no-shelf controls.

To reproduce one side on your private server, give the capture a fresh scratch destination. Use `&emergent6=0` for its comparison. Switch to `TAKE=split N=78` or `TAKE=lift N=144 FORCE=2.5` for the other two scenes. `TAKE=rest` omits both later hits. `TAKE=pull` omits the moving support.

```sh
TAKE=twice N=120 WRITE=1 FORCE=4.2 IMPACT=45 node tools/shot.mjs \
  --port 58448 --url '/?map=range' --w 1280 --h 720 --dpr 2 --wait 610 --timeout 360 \
  --script tools/scripts/gore6-separation.mjs --out tools/out/.scratch/local-separation/two-hit/end.png
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/stumps src/gore/partingFilm.test.ts
```

The existing parting, wet string, torn surface and under-skin settings still apply. Either `emergent6=0` or `tissue6=0` removes this addition. Fitted ends require torn stumps. Cut caps require `cutting6`. The contact solver honors `support6`, capsule deflection honors `contact6`, and imprints require `transfer6`, `liquid6` and wet transfer.
