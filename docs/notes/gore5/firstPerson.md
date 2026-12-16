# Close returns on first-person gear

Follow the red fleck beside the cyan readout. It flattens on contact, slides along the side and bunches at the end of the streak. When the player jumps, the leading piece lifts off and the streak stays. The support glove catches a shorter one. Use `firstPerson5=0` or `gore5=0` for the [earlier beads](../gore4/firstPerson.md).

A local close return within 3.1 m can spend one bead per surface on a larger piece. The existing spray direction, player clock and wash apply. The final approach takes at least 50 ms. Its velocity along the face sets the drag direction. The piece compresses, rebounds and slows over 82–142 ms. The existing shake-off checks use the gear's motion at the fixed contact point, so sliding by itself cannot eject anything. The remaining film dries with the wet layer. The underlying coat, camera, hand poses, inputs and action timing are unchanged.

When building each rigid model surface and glove, the rig saves up to 64 broad triangle indices in 256 bytes. It checks every corner against the heat, sight, fabric and finger exclusions. The selected path stays inside one triangle. During play those triangles use up to 192 of the existing 480 vertex samples per surface. The approach, film and loose piece share the existing 20 slots and 40 instances in one draw. Selection uses the gear's private random stream.

This is a local view effect. It estimates exposure from the face orientation and baked occlusion. Other parts can cover a contact. A short return can fall between frames. The loose piece ends in view space without a world collision, secondary deposit or network event. The earlier first-person switch, close spatter, return spray and viewmodel blood settings still apply.

## Range check

Three hits at steps 0, 5 and 10 produced two returns under the existing cooldown. The jump began at 39 and reload at 72. The 83 samples matched exactly across both settings for both wrists and elbows, held model position, camera position and rotation, aim, action clocks, hits, health, coat and end-of-step random state.

| Return | First model / glove contact | Fitted model / glove path | Shake-off |
| --- | --- | --- | --- |
| Step 0 | 3 / 4 | 23.5 / 5.4 mm | Step 10 |
| Step 10 | 13 / 15 | 30.1 / 5.4 mm | Step 39 |

Peak use was 14 instances. Four streaks remained at step 82. The miss, 80 aimed samples, scripted draw and 47 samples after aging the layer by 60 seconds all had zero raised instances. Unit tests also cover rinsing, a rotated surface, interrupted approaches, 7 and 120 Hz sampling and saturation of all 40 instances.

Run Animation Studio from its checkout with the feature checkout as `GAME`, a private game port as `PORT` and a fresh output folder as `OUT`. Each 16 ms studio tick advances one 60 Hz game step. The trigger aligns the lab start before the input sequence. Unaligned starts can shift a target AI random draw by one step.

```sh
mkdir -p "$OUT"
for f in 0 1; do
  GEAR_TRACE="$OUT/$f.jsonl" npm run anim -- sheet --port "$PORT" --url "/?map=range&firstPerson5=$f" --script "$GAME/tools/scripts/gore5-firstPerson.mjs" --frames 83 --every 16 --out "$OUT/$f"
done
```

Compare all trace fields except `count` and `slots`. The extra `.skids` file records fitted paths, release state and instance positions. For controls use `GEAR_AIM=1`, `GEAR_MISS=1`, `GEAR_MODEL=sword` or `GEAR_AGE=60` with separate names. For a short capture use `GEAR_SKIP=81` with `--frames 2`. Local evidence in `tools/out/gore-publish-1215/firstPerson/` includes normal and quarter-speed comparison, full gameplay, a 1440 × 900 DPR 2 contact sheet crop, traces and `encounters.json`. These checks do not measure hardware performance.
