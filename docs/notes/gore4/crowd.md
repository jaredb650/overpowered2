# A stumble through a crowd

A character that loses balance can run into a neighbour. The neighbour gives at the shoulder, shifts weight over the feet and may run into one more person while recovering. That second response requires a new contact on a later physics step. The existing standing drive can recover, lose its footing, release a hand support or give way to a stronger impact. Compare with `?balance4=0` or `?gore4=0`.

## Where the impulse comes from

Ordinary owner-steered characters still pass each other. They already have physical capsules but their collision groups exclude one another. During a stumble, the game checks for overlap of the actual chest, upper arm, hip and head capsules. Relative velocity at the contact and the direction the trunk is moving distinguish a collision from passing, separating or resting together. The strongest contact in a pair supplies a bounded impulse from closing speed and reduced mass. The two bodies take opposite pushes through the existing whole-body and local impulse paths. The local share is capped by the mass of the part that met resistance.

A falling body already collides with an upright one in Rapier. That path uses the measured normal impulse and checks the approach or downward load. The receiver braces without receiving another physical push. Both paths use the current joints, standing budget and animation springs. The calculation charges zero health cost. Changes in balance and pose can affect subsequent play.

There is no delayed collision event. For 190 ms a receiver can carry up to 72% of the incoming impulse into another actual contact, scaled by the alignment of the two directions. Each participant otherwise has 380 ms to settle. A scripted takeover cancels the transfer. The game keeps a weak record per reacting physical body, reuses query scratch and limits work to 60 capsule-pair queries per stepped frame. It skips frames longer than 60 ms.

## What the focused check measured

The 60 Hz fixture uses the game physics, Gore update and Trooper animator. It supplies steering directly, starting a 3.2 m/s stumble into two stationary characters. The second and third chest capsules start 28.4 mm apart. On tick 7 the first two characters brace. On tick 9 the second and third brace, with 13.8 mm of chest overlap. The middle chest reaches 63 mm forward versus 12 mm with the switch off. Its largest joint gap is 1.1 mm or less. Its standing strength falls to 0.44 and returns to 0.999 by two seconds on the same body.

In a separate take, a further impact three steps after the first contact brings the receiver down on that same body. A straight fall triggers one brace on the neighbour. Ordinary traffic, stationary overlap, a miss, a scripted target and a host-controlled guest copy cause no response. A scripted takeover between the two contacts prevents the second transfer.

```sh
LOG=1 npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/crowd.test.ts --silent=false
```

All three focused tests passed. The fixture does not measure encounter frequency, camera readability, device performance or live network play. The response only runs on compatible physical humanoids. It excludes keyed, pinned and prone actors, incompatible actions, the alternate balancer, guest-led copies and settled bodies. A fast crossing can miss a discrete sample. Close pairs can exhaust the query allowance. Steering still belongs to the existing owner, so sustained motion can carry two upright characters through each other after the impulse.
