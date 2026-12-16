# First-person contact and shedding

A close hit now loads the forearms in sequence. On the next abrupt change of motion, wet beads stretch free of the recesses where they collected. Follow the leading edge of the raised glove in the contact clip, then the upper seam in the jump clip. Set `firstPerson4=0` for the earlier presentation. The shared `gore4=0` switch also disables it.

![Earlier gear above, new gear below. A bead collects, pulls into a thread and breaks free as the player jumps.](firstPerson.webp)

The rows show the same input sequence at ticks 34, 40 and 45. Three contacts occurred at ticks 0, 5 and 10. The player jumped at 39 and started reloading at 72. The earlier coat stays visible in both rows. The new raised material can leave it.

## Motion

Gore 3 already supplied the blade drag clock, projectile return flight, directional drops, three layers per coat, drying, wear, wash and a separate coat for each glove and held model. The new response reads the established contact and player clock. A hard stop loads the leading elbow over 22 ms and a yielding contact over 38 ms. The other arm follows 16 ms later. A smaller reversal settles by 204 ms per arm. A close spray reaches the forward hand first and produces a lighter reaction. Two overlapping loads are bounded together.

The existing arm solver applies this load to the bend while fixing the original wrist frame and forearm length. The input, animation clocks, camera, model root, hand sockets and sights stay under their original owners. The extra bend yields to reloads, scene hands, Iaido, a sunk contact body, aiming and hands leaving their grips. Ordinary melee and its miss use the same preparation and finish. Only the contact adds the check. At speed this reads most clearly as the two sleeves parting briefly under the grip.

| Range check | Observed result |
|---|---|
| Three close contacts, 83 steps | Peak left and right elbow differences of 17.48 and 13.29 mm. In a matched repeat, both wrists, the model root, camera, action clocks, damage and end-of-frame random states agreed exactly. |
| Ordinary melee, 30 captured frames from step 21 | Contact at step 28. Right elbow moved 18.37 mm relative to the control on that frame and peaked at 40.06 mm at 37.5 ms of player contact time. Left peaked at 19.55 mm. Both grips, camera and action times matched. The existing hit stop stretches this motion in screen time. |
| Misses and scripted draw | Neither miss created a coat or a raised drop. The scripted draw retained the earlier surface coat with zero extra geometry. |
| Held aim and age | Both aimed runs had zero extra instances through 80 samples above the aim cutoff. Adding 60 seconds to the coat clock before jumping retained a 0.663 field threshold and left zero raised drops. |

Independent starts can differ slightly. Two repeated aiming controls with the feature disabled differed by up to 0.0234 degrees of camera rotation, as did the two enabled repeats. Matching the pre-contact random sequence gave identical camera tracks across settings. One later random draw varied between disabled runs in the existing ragdoll audio path. The gear uses its own sequence for selections and isolates the synchronous Three.js UUID constructors. The test suite checks that creation and repeated deposits consume no gameplay random draws.

## Deposits and limits

The material shader uses baked vertex occlusion and the bevel tag to fill existing drop fields further in recesses. It reuses the same texture reads, direction, wetness, sight mask, heat and wash. The raised drops are a separate approximation. Each eligible return samples up to 480 vertices on each of three surfaces. Candidates come from the primary rigid mesh and the rigid hand areas of the skinned gloves. The selection excludes the sight mask, cloth, high heat tags, moving fingers and deeply occluded vertices. Occlusion approximates a seam and can miss small details. The samples do not trace fluid flow or test every overlying part for visibility.

At most 20 active drops share one instanced mesh allocated on the first eligible deposit. A drop and its tapering neck use at most two instances. Relative to recent travel, a change in the posed anchor's velocity can overcome retention after 105 ms. Motion at a constant velocity cannot keep generating drops. The threshold rises with drying. Each departure spends one drop, the bridge pinches off within 56 ms and the drop expires within 320 ms. The short flight uses gravity in view space. It makes no world queries, floor marks or network events. Hidden poses and equipment changes reset tracking. A rinse, a clean run or a weapon-specific wipe clears the associated material. The original coat supplies the lasting record.

## Reproduction

The local handoff in `tools/out/gore4-1213/firstPerson/` contains `contact-load.mp4`, `return-and-shed.mp4`, `encounters.json` and `tests.log`. The silent comparisons show crops of actual gameplay at normal and quarter speed. The harness simulates player input in the range against a stationary Trooper with extra health. Each 16 ms Studio tick advances one 60 Hz game step, including hit stop. These development captures do not measure hardware frame rate.

Run from a checkout with Animation Studio, using the feature checkout as `GAME`, a private game port as `PORT`, and a fresh folder under `tools/out` as `OUT`.

```sh
mkdir -p "$OUT"
GEAR_TRACE="$OUT/return.jsonl" npm run anim -- sheet --port "$PORT" --url '/?map=range&firstPerson4=1' --script "$GAME/tools/scripts/gore4-firstPerson.mjs" --frames 83 --every 16 --out "$OUT/return"
GEAR_TRACE="$OUT/load.jsonl" GEAR_MODEL=greatsword GEAR_SKIP=21 npm run anim -- sheet --port "$PORT" --url '/?map=range&firstPerson4=1' --script "$GAME/tools/scripts/gore4-firstPerson.mjs" --frames 30 --every 16 --out "$OUT/load"
```

Repeat in a new folder with `firstPerson4=0`. For individual controls, use `GEAR_MISS=1`, `GEAR_AIM=1`, `GEAR_AGE=60` or `GEAR_MODEL=sword`. To collect only the trace plus the final two frames, use `GEAR_SKIP=81` with `--frames 2`.

The focused typecheck passed. These checks in the feature checkout passed 483 tests with one existing todo.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/weapons/viewmodels src/weapons/melee/impact.test.ts src/weapons/melee/claymoreFlip.test.ts
```
