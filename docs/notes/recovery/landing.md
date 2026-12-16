# Checkpoint 3 · One arm on a step

A conscious fall can see a tread under one shoulder while the body is still over the lower floor. During a fast descent the existing floor scan gets at most two short extra downward rays per scan for 0.85 s. A high tread invites a reach that expires in 160 ms. No joint attaches the body to the terrain.

For the human chain the signal to bend the elbow is upward impulse on the palm or forearm, measured separately on each arm. A hard landing brings the bend forward. Walls, sensors, the other hand and a hovering hand do not produce support. The wall catch in Stand, its handoff between supports and the incapacitated fall paths retain their own behavior. The reach across the chest also allows the farther wrist to pass slightly higher when both hands protect one spot.

In the [32-case survey](../../../tools/scripts/recovery.probe.ts) the 16 living cases at each rate supplied these counts. An arm counts once, on the first frame of its voluntary bend. The comparison disables only the new arm response on top of [foot pressure](footing.md).

| Rate | Arms touching the ground, before / after | Bends starting under measurable load, before | Bends starting under measurable load, after |
| --- | ---: | ---: | ---: |
| 30 Hz | 22 / 22 | 11 of 21 | 21 of 21 |
| 60 Hz | 24 / 23 | 3 of 23 | 23 of 23 |
| 120 Hz | 28 / 28 | 3 of 23 | 28 of 28 |

The [block test](../../../src/gore/physicalRecovery.test.ts) also checks the solver independently of the controller. In the 60 Hz Range take the left hand targets the step at 0.25 s, the left arm yields at 0.317 s and the right at 0.433 s on the floor. With height alone the left arm never receives the bend command on the step, even though the elbow flexes passively. All 48 standard living cases finished the recovery. TypeScript and 445 focused tests passed.

Reproduce with the [Range fixture](../../../tools/scripts/recovery-range.mjs), `TAKE=fall HEADING=0 SHELF=0.43,0.40,1.0,0.48,0.58 N=78 SKIP=1 FROM=5 FOV=51 FOLLOW=0.53 EYE=1.4,0.78,0.62`. Compare `?armLoad=0` with the default.
