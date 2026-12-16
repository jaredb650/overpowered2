# Active recovery audit · Gore 12

The reference is the integrated game at `91e195b6e`. The question was which existing reactions fail to stay in contact with their own body or the room. A clean run of the 20 relevant files passed 352 tests before changes.

## What players already have

| Situation | Runtime owner and existing behavior | Specific gap to address |
| --- | --- | --- |
| Alive, aiming and moving | [AlwaysOn](../../../src/enemies/alwaysOn.ts) normally admits eight nearby visible bodies within 15 m, subject to the physical bodies setting and load. [MuscleState](../../../src/gore/muscles.ts) follows live animation, while AI keeps steering and aiming. The experimental [DynamicBalancer](../../../src/gore/balancer.ts) requires an explicit switch. | Keep the existing controller, the crowd filters, the AI's gameplay decisions and the host's authority. |
| Stagger | [Stand](../../../src/gore/stand.ts) spends strength on hits and footfalls. Footing, [recovery steps](../../../src/characters/animation/recoveryStep.ts) and [countersteps](../../../src/characters/animation/counterstep.ts) already anticipate momentum, probe the landing and handle a second impact. | The default balance calculation uses the midpoint of the ankles, even when one is swinging. Let a planted, loaded leg carry more of a correction. |
| Catching a ledge | [HandSupport](../../../src/gore/handSupport.ts) already checks an actual face, measures the hand's impulse and can transfer to a second surface. | Preserve that contact path. During a free fall the separate reflex decides when an elbow yields using tip height relative to a shared floor. Distinguish two hands hitting different surfaces, a real miss and a loaded arm. |
| Knocked down | [Reflex](../../../src/gore/reflex.ts) has fall, lying, struggle and gather phases. It covers the face, protects wounds, tries to rise, gives out, retries and reacts to interruption. [Get-up clips](../../../src/characters/animation/getUp.ts) finish prone, supine or crawl recovery. | Existing push assistance reads effort, strength, height and posture. Measure the load under the limbs and let it affect the push and the choice of side. Keep the missing-limb, death and interrupted paths. |
| Ragdoll and rest | [Rag](../../../src/gore/rag.ts) already provides rigid parts, limits, muscles, some self-collision, other bodies, sleep and wake. | Arm against torso or head and two-joint pairs can pass for the whole fall. Starting close can suppress contact forever. The neck belongs to the chest, and the shoulder pivot overlaps the chest by construction. Adjacent joints need more selective contact than enabling every collider. Check both the rendered pose and physical reaction. |
| Intestine loops | [Ropes](../../../src/gore/rope.ts) already have tight spawn coils, payout, swinging, draping and tearing. The surface and motion layers supply the current look. | Inspect the post-release curve and provide curling room for slack material while preserving texture, contact and stretching. |

## Reproduction

Run from a checkout with the [survey](../../../tools/scripts/recovery.probe.ts) on an unchanged runtime. Set `RECOVERY_LOG` to an unused absolute path under the task folder, then run `npx vitest run --no-fs-module-cache tools/scripts/recovery.probe.test.ts`. Each rate uses the actual animator, physics and gore update in 32 standard cases, with eight headings for each of four situations. Six deliberate stress cases run separately.

The survey measures how far the collision-radius capsules on the driven bones intersect in millimetres. The shirt joins the shoulder at the pivot. Even the distal two thirds of that sleeve can intersect the broad combat capsule in a natural pose. The forearm, hand and head results below avoid this ambiguity. The numbers describe a test fixture, not the rate of visible problems in a mission.

| Baseline | Active samples | Forearm into core over 35 mm | Hand into core over 35 mm | Head into core over 35 mm |
| --- | ---: | ---: | ---: | ---: |
| 30 Hz | 1,950 | 589 | 376 | 21 |
| 60 Hz | 3,937 | 1,163 | 708 | 26 |
| 120 Hz | 8,368 | 2,313 | 1,463 | 0 |

In the 16 living falls at 60 Hz, 927 frames asked for more than 50 N of rise assistance. A hand registered upward world impulse on 523 of those frames. A hand, forearm, shin or foot did so on 922. Leg-supported rising is legitimate. Use the distribution and history of support instead of refusing to rise whenever a hand lifts.

Keep existing camera, execution and get-up timing contracts, sleep limits, severance and co-op controls. Changes to fragmentation, materials and liquid transport are outside this pass.
