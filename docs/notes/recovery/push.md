# Checkpoint 4 · Getting off the ground

[Reflex](../../../src/gore/reflex.ts) already drives a ragdoll toward the early key of a prone or supine get-up. The existing animation finishes the movement. It can be interrupted, fail, retry or give way to the crawl path after loss of support limbs. This pass changes the push itself.

- The last 160 ms of rest and the push sample the palms, forearms, shins and boots. The core, upper arms and thighs are fallback supports. An external ragdoll can take weight. A wall, a sensor or a limb on the same body cannot.
- The healthier leg and available arm help select the existing mirrored clip. The trailing arm stays engaged longer in both clips. A busy right hand leaves that work to the left. Light but definite contact is expected as the muscles take over. The knees fold in sequence and the assist moves toward the bearing shoulder before centering again. The original 55% limit on assisted body weight still applies.
- If the surface disappears between the sample and the next physics step, the lift checks its collider again. With no supporting impulse, assistance stops and the handoff waits. After 95 ms unloaded the posture blends back toward a fall. The same body can land and retry.
- A turn all the way onto the opposite face while low for 90 ms can change the target once during an attempt. No rigid body is reset. When a push fails, the elbow can slip outward so the shoulders come down.
- The crowd check for a rising body includes the separate abdomen surface welded to the hips and uses the impulses from fast contacts that Rapier resolves within the step. It adds no second physical shove. Standing and network-controlled actors keep their existing filters.

## Verification

At 30, 60 and 120 Hz, all 48 standard living falls completed the physical push and handed over partway through the clip. The [floor withdrawal tests](../../../src/gore/physicalRecovery.test.ts) remove a real floor with a second floor 1.15 m lower. At all three rates the lift hook registered zero impulses during the ensuing 190 ms, followed by a fresh push and a handoff on the lower floor. The same tests also check a weak left or right arm and a busy hand. Existing checks for crowd interruption, collapse, low strength, death, handoff and the force ceiling still pass.

Reproduce the side view with [the Range fixture](../../../tools/scripts/recovery-range.mjs) using `TAKE=rise HEADING=0 SHELF=0,1.15,0.8,1.40,3.55 HEIGHT=1.15 HURT=0.1 FOLLOW=0.45 FOCUS=body EYE=3.18,0.82,0.84 FOV=45 N=312 SKIP=1 DROP=119 FROM=97 W=1280 H=720`. Compare `?riseLoad=0` with the default. The earlier path continues its first push in the air and eventually falls back to a full clip. The new path cancels the push on frame 119, regains the fall pose on 124, rests from 152, pushes again on 174 and hands over at 232. This controlled test hides the prop for visibility. The animator still knows about its grip.
