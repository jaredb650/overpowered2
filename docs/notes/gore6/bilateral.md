# A second hit while the first hand is still moving

Follow the elbow on the trooper’s left. It tucks in, the chest turns and the wrist gives. A second contact lands on the other arm 100 ms later. The first wrist keeps moving while the other shoulder folds. By the second row the grip has rocked back the other way.

![Matched Test Range views at 100 and 250 ms after the first contact. Earlier motion on the left and independent arm motion on the right.](bilateral.webp)

## Where the movement comes from

The [shared response](../gore4/propagation.md) still limits how much the whole body can give. Each side now keeps its own compression and velocity before those limits apply. A glancing blow can shift weight to the other leg while the struck knee buckles. Opposite forces on opposite shoulders can turn the ribs even when the forces cancel at the chest.

The contacted elbow folds under the shoulder, then swings out to resist the arriving weight. The other arm first feels the load through the trunk. A free hand can trail. When both hands hold the same object, the difference between the two wrists rocks the grip about the resisting hand before the arm IK solves. Equal bends leave the shared dip alone. A plant, a wound hold, a missing arm, a reload or a scripted pose keeps its existing priority. The animation leaves muscle weakness and [support](balance.md) in charge of how much the physical body can hold.

## What changed in the Test Range

The subject starts at 70 HP, moving toward a point at a requested 1.45 m/s with free AI decisions off. The controlled takes call the game’s damage entry point at fixed times, sampling the same fraction along each moving upper arm. Both light contacts together leave 62.5 HP. A separate player take sends simulated fire input through the ordinary viewmodel and raycasts.

With one left-arm hit at 60 Hz, shoulder pressure peaks at 33 ms, the ribs at 67 ms and the load travelling down the trunk at 100 ms. The left elbow and wrist peak at 83 and 133 ms. The right elbow, wrist and palm follow at 150, 183 and 233 ms. These times describe animation pressure. The distances below measure the actual simulated wrist bones against the same take with `bilateral6=0`.

| Opposite hits 100 ms apart | Peak wrist pressure times, left / right | Largest wrist displacement, left / right | Largest remaining difference from 600 ms onward |
| --- | ---: | ---: | ---: |
| 30 Hz | 133 / 233 ms | 22.0 / 39.4 mm | 0.31 mm |
| 60 Hz | 133 / 217 ms | 20.6 / 39.0 mm | 0.19 mm |
| 120 Hz | 125 / 217 ms | 20.4 / 39.0 mm | 0.13 mm |

At the first 60 Hz sample after the reversal, the second shoulder is already at 0.99 pressure. Its wrist is at 0.11 while the first wrist is still at 0.57. When both contacts land together, the wrists peak together at 133 ms. At 60 Hz the elbows move up to 14 and 33 mm from their earlier paths with no change in the shared grip’s target orientation.

The six reversal and simultaneous runs cover 840 matched ticks. The sampled shared pressure, health, strength, movement, aim, phase, foot plants, stagger and random draw counts agree. Both IK targets stay within 1 mm while held. That check measures the animation solve before physical follow-through. In the earlier 160-tick balance walk, the right and left landing goals differ by 0.25 and 0.008 mm respectively.

## Where the comparison ends

* Player input reached the left thigh, left upper arm and chest. Both runs gave two flinches and a stagger, leaving 7.5 HP and 986 random draws. Moving bones can put a later contact at a different point in the world.
* The heavy pair leaves 11.5 HP. The second hit starts a stagger at tick 26. Both bodies fall at tick 71, when the controller positions begin to differ. The added animation uses no randomness or gameplay impulses.
* Captures are single-player. The scoped run passed 1,411 tests in 78 suites, with one optional scene test skipped. TypeScript passed. Coverage includes simultaneous hits, reversals, velocity probes, interrupted gestures, missing limbs, foot loading, executions and co-op damage.

### The heavy fall and the shared random stream

The first recording of each caller and generator state reproduced both two-second traces exactly. A repeat matched all calls and states. In that repeat the enabled body’s path varied by up to 7.5 mm after tick 99. The first 889 calls match through tick 108. The physical contacts already differ by then. For example, the earlier fall emits a secondary head contact at tick 100 without an additional draw.

| Tick at 60 Hz | What changed |
| --- | --- |
| 109 | Both bodies can make another sound. The [whole-body impulse per unit mass](../../../src/gore/index.ts) is 0.30074 m/s earlier and 0.28986 m/s enabled. Only the earlier abdomen contact reaches the [0.30 m/s threshold](../../../src/gore/impacts.ts). It uses three draws for bump pitch, sample selection and pitch variation. |
| 112–113 | The camera samples shake on tick 112. The enabled abdomen contact reaches 0.33215 m/s at tick 113. Its three audio draws bring the totals back together. |
| 115 | Peak relative joint speeds of 3.94 and 4.55 rad/s both produce a gear sound. Below 4.2 the earlier run spends one extra draw choosing gear or cloth. |
| 116–118 | The camera samples shake again. At tick 118 only the earlier chest contact is past the 120 ms sound cooldown, consuming three more draws. |

The [impact sounds](../../../src/audio/ragdollAudio.ts) and [camera shake](../../../src/player/CameraRig.ts) account for every remaining draw through tick 119. Camera trauma was zero. Camera orientation and player look matched throughout. The final counts were 905 earlier and 901 enabled. Any later consumer of the shared stream, including gameplay, could receive a different value. This pass leaves the sound and random systems unchanged.

## Replay

Use `?map=range&bilateral6=0` for the earlier motion. The global `gore6=0`, earlier propagation and flinch controls still apply. The moving step correction has its own `support6` control.

The private handoff in `tools/out/gore6-1216/bilateral/` includes the full-speed `bilateral-clean.mp4`, half-speed comparison `bilateral.mp4`, input take `bilateral-player.mp4`, raw probe data in `trace.json.gz` and reproduction scripts. Run `node measure.mjs .` there to recheck the traces and `node audit.mjs` to check the sound events and call sites in `audit.json.gz`. Use `BILATERAL_TAKE=stagger BILATERAL_AUDIT=1` on both probe runs to record the random stream.

For a single new comparison, serve the game on a private port and run from the game checkout. Set `OP2_STUDIO` to the checkout containing Animation Studio if needed. Repeat with `&bilateral6=0` on the URL. The trigger also accepts `single`, `pair`, `hold`, `stagger` and `play` as takes.

```sh
studio=${OP2_STUDIO:-$PWD}
script=$PWD/tools/scripts/gore6-bilateral.mjs
out=$(mktemp -d "$studio/tools/out/.scratch/bilateral-XXXXXXXX")
(
  cd "$studio" || exit 1
  npm run anim -- list
  BILATERAL_TAKE=reverse BILATERAL_ANGLE=0.30 BILATERAL_CLOSE=1 \
    npm run anim -- sheet --port 58465 --url '/?map=range' \
      --script "$script" --frames 84 --every 16 --out "$out/reverse"
)
BILATERAL_TAKE=reverse BILATERAL_HZ=60 node tools/shot.mjs --port 58465 \
  --url '/?map=range' --wait 0 --timeout 240 --quiet --script "$script" \
  --out "$out/probe.png" > "$out/probe.json"
```
