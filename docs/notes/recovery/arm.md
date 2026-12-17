# Checkpoint 9 · One-arm recovery

The [public checkpoint](sections.md) shipped at `a954afeb7`. These changes follow it on `feat/adaptive-recovery-1216`. They extend the same [Reflex](../../../src/gore/reflex.ts) and [get-up clips](../../../src/characters/animation/getUp.ts). The AI still decides who can try to stand.

## Where a physical push is possible

The previous push needed two whole arms and two working legs. A single missing arm sent an otherwise mobile character straight to the beginning of the clip. A human with two working legs and one usable arm now looks for support on the remaining side. An occupied right hand cannot act as the only post. A broken upper arm or elbow, or strength below 0.35, prevents that arm from carrying the rise. Losing the hand weakens support, but an intact forearm may still take weight. The usual crawl and full clip remain available.

1. The character can settle off a high knee before starting. It turns the high shoulder toward the floor. A wrist target moves with the trunk and feeds equal and opposite impulses into the forearm and chest. No hand is welded to the floor.
2. The effort starts after the surviving palm or forearm takes load, or a contact on the upper arm lies close to the point of the elbow. A shoulder resting on the ground is insufficient. The existing [load reader](../../../src/gore/supportLoad.ts) excludes the actor's own shapes and sensors.
3. The push takes an extra 0.14 s to build. Weight shifts over the post and the opposite knee draws underneath. The rise tracks the lowest point of a folding support, so a high initial pose cannot inflate progress. The existing vertical helper is still present. It is capped at 52.8% of body weight on this path. The handoff occurs at 16% of the prone clip or 26% of the supine clip once posture holds. The authored clip completes the stand.
4. When the only arm is trapped under a prone body, one full effort with little progress can fail. The existing ground roll helps free the elbow. The same body then retries from its new orientation. A real loss of floor, a second blow, a blocked handoff, a new injury and death can still interrupt this.
5. A joint fracture or removal invalidates the lift immediately, even during handoff. A fatal interruption releases the high arm and leg gain and caps the remaining arm drive before the next substep.

## Two-arm corrections

A backward topple now anticipates up to 100 ms of descent, bounded by a fifth of the character's height. The measured motion and original direction must both point backward. This advances the reach only. Pressure still controls the elbow bend. A supported sit-up damps the last part of the rise to reduce overshoot. When a prone push fails on a tilted chest, the low elbow sweeps forward to clear the ribs.

## Reproduce

Run `npx vitest run --no-fs-module-cache src/gore/{physicalRecovery,ragdoll,knockdown,fracture}.test.ts`. The [physical tests](../../../src/gore/physicalRecovery.test.ts) exercise both surviving sides, forward and backward falls at 30, 60 and 120 Hz, missing or occupied arms, fractures, severance, interrupted handoff, death, and a solid panel introduced after the push begins. The panel test removes the obstruction only after the first attempt has failed. The same body must recover on the second attempt.

For a direct comparison use the [Range fixture](../../../tools/scripts/recovery-range.mjs) at 60 Hz with `TAKE=rise HURT=.08 UNARMED=1 FOCUS=body N=367 SKIP=1`. The recordings below use the public build at `a954afeb7` and the follow-up at `a8d5609fd`. Frame numbers start at zero.

| Condition | Extra settings | Public handoff | Follow-up |
| --- | --- | --- | --- |
| Left arm supports the rise | `HEADING=0 LOST=armR` | 114, full clip | Push 99–167, handoff 181 |
| Right arm supports the rise | `HEADING=4 LOST=armL` | 67, full clip | Push 52–108, handoff 122 |
| Panel interrupts the first attempt | `HEADING=0 LOST=armR ROOF=106,164,0.36` | — | First attempt 99–174, second attempt 206–259 on the back, handoff 273 |

The feature branch supports `?singleArm=0` for isolating the one-arm push. The other landing and interruption fixes stay on. A blocked push can still exhaust its allotted time and use the full authored clip. These controlled Range scenes disarm the actor so either arm is eligible. Actual grip, injury and available space determine which behavior a mission uses.
