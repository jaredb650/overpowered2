# Bank Run aerial landing

The victim now stays down when physics takes over. The top row shows the original [campaign run](play.md). The bottom row shows the same descent after the fix. Both rows show frames 49, 50, 55 and 62 at 60 Hz, counting from zero.

![The red interior of the body obscures the top row at impact. The lower row keeps the floor, body and hands visible.](atrium.webp)

## What blocked the view

The enemy visibility check uses standing chest height. As the player looked down past that point, the animator switched to half rate and deferred one tick on frame 49. The landing cue posed the victim on the floor. Before recording that pose for physics, `measureAnimVelocity` ran the deferred standing animation. The existing velocity reset left the upright pose in place.

The [landing cue](../../../src/enemies/outpost/executions/scenes/airTakedown.ts) now runs the pending tick just before applying the impact pose. The velocity probe then has no pending work. Ordinary falls and deaths still use the same probe.

| Measurement in the matched run | Original | Fixed |
| --- | ---: | ---: |
| Head height on frame 49 | 23.4 cm | 23.4 cm |
| Head height on frame 50 | 152.8 cm | 19.5 cm |
| Closest of the head, chest and hips to the eye on frames 49–87 | 2.3 cm | 62.3 cm |
| Camera height on frame 50 | 78.5 cm | 78.5 cm |

In a separate reproduction, a ray through the middle of the image met the inside of the right thigh on frames 51–58. In the fixed run it met the outside of the chest at 50–84 cm throughout frames 50–65. The displaced armour and sparks still cross the view briefly.

## Control and consequences

The player presses slide on frame 17. The execution starts at 26, kills opponent 6 at 50, restores the weapon at 77 and releases control at 87. The first swing misses at 101. Opponent 8 takes 91.575 damage to the left arm at 154 and a fatal 27 to the abdomen at 186. These events and contact points match. Mouse deltas, aim, player position, camera position, field of view and clocks agree across all 249 samples including the nine lead frames.

The corrected fall changes subsequent physical contacts and sounds. The first difference in shared random draws occurs at 52, when only the original body triggers a rustle. Camera shake samples differ from 54. Enemy fire also varies. In the fixed take an incoming shot deals 8.05 damage at 194. Final health is 81.27 versus 87.70 in the original run. The fix does not edit the camera, random generator or input sequence. See [shared randomness](streams.md).

## Further checks

One 60 Hz setup for each of the [53 executions](executions.md) produced one death and returned control. Eight used reduced animation detail during the action. Only `airTakedown` showed a measurable bone displacement when applying a pending tick at death. `floorKnife` also had a pending tick, with displacement rounding to zero across all 17 bones at millimetre precision. Scenes that replace the body can recycle the original skeleton.

Six paired aerial runs covered a rear approach at 30, 60 and 120 Hz, a front approach and oblique approaches against a brute and gunner at 60 Hz. The largest movement of a watched bone at handoff fell from 141–165 cm to 4–10.5 cm across these setups. All pairs matched on events, pre-impact victim and wrist positions, player movement and release timing. The [physics test](../../../src/enemies/outpost/executions/scenes/airTakedown.fall.test.ts) covers full rate and the two reduced rates. It checks the head immediately after transfer and the chest for the next second.

## Replay

The local handoff in `tools/out/gore6-1216/atrium/` contains the uncut four-second `after.mp4`, the original stereo effects in `fx/after.wav` and measurements in `data/matched.json`. The comparison uses `../play/atrium.mp4`. The additional `before.mp4` reproduced the obstruction on a separate launch with different enemy activity during warmup.

Set `PORT` to a private game server and `TAKE_DIR` to a fresh scratch folder. Run this from the game checkout. The [campaign capture notes](play.md) include the encoding command. Live AI can vary across launches.

```sh
mkdir -p "$TAKE_DIR"
PLAY=atrium node tools/shot.mjs --port "$PORT" \
  --url '/?contract=bank_run&autostart=1&dev=1&beat=rooftop&music=ost' \
  --w 1280 --h 720 --wait 0 --timeout 180 --quiet \
  --script tools/scripts/gore6-play.mjs --out "$TAKE_DIR/end.png" > "$TAKE_DIR/log.json"
```
