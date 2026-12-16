# A second contact after the fall

A hand touches first. Another 33 ms later the chest hits. The two regions load independently and send motion along their remaining material connections. The opening was already there before the fall. No second damage event is needed.

![Three close views of a Trooper meeting the floor, an upright post and a beam](landing.webp)

The local [clean film](../../../tools/out/gore6-1216/tissue/landing/contacts.mp4) uses three controlled Range falls. The hand and chest meet the floor in the opening shot. The upright post stops the chest from the right. The rail catches the edge of the opening. The last shot returns to the floor as the body rolls. These are slow views of 120 Hz simulation, including a few held frames to make the initial contact readable.

## Contact

[The reader](../../../src/gore/landing.ts) considers the two parts with the largest candidate impulses after a physics step. A direct push, standing motor or unsupported movement cannot supply the contact on its own. A solver load must agree with the local change in velocity. The reader uses the actual child collider to tell a hand from its forearm. It can press on another dry body as well as the world. The contact point belongs to the character's side of the pair.

A predictive stop on the post carried a substantial load with an 11.9 mm gap at the start of the step. The shoulder finished against the post. The pressure reader therefore checks final separation along the normal, within 8 mm. Wet transfer retains its own admission rules.

[The footprint](../../../src/characters/anatomy/volumeContact.ts) projects normal compression and lateral drag into the moving material frame. It checks divided cells and applies only to rows on the contacting bone. Existing pressure, shear and joint links carry the rest. The maximum displacement is 18 mm at normal scale. Age reduces the incoming load by up to 55 percent. A direct hit keeps priority over an older site moving from a fall.

The same path can run on separated parts with an existing opening. It never adds a wound or changes the actual rigid body. An intact, hidden, distant, fully sealed, burned-through or low-detail body can skip the response. The reader stops outside 8 m, at low quality and under resolution pressure. It checks at most ten colliders and accepts at most three loads per update. Only the strongest qualifying contact per chain enters on a step. A 55 ms cooldown applies per region. Fast motion can skip over an unobserved substep. These are local soft contacts against a rigid-body pose. They do not solve whole-body nonpenetration.

## Verification

In each paired run only `landing6=0` changed. The [Range fixture](../../../tools/scripts/gore6-landing.mjs) starts with one existing wound, waits 610 ms, then moves the actual rigid bodies. It never calls the pressure function to manufacture a landing.

| Scene | Rate | Paired samples | Peak torso grid displacement | Loads |
| --- | --- | --- | --- | --- |
| Floor | 120 Hz | 100 | 11.471 mm | 7 |
| Floor | 60 Hz | 55 | 11.548 mm | 5 |
| Floor | 30 Hz | 28 | 9.613 mm | 3 |
| Rail | 120 Hz | 58 | 10.629 mm | 6 |
| Post | 120 Hz | 68 | 7.683 mm | 4 |

All 309 pairs matched on pose matrices, chest target, physical impulse, wound count and shared random draw count. The controls had zero residual grid motion at these times. Grid movement measures simulated nodes, not visible indentation of every vertex. The rail contact changed 10,806 pixels by more than 32 levels in at least one RGB channel on its first frame at 1152 by 648. The preceding three frames each had zero pixels over that threshold. The rigid pose was identical. The views are controlled and do not measure live performance on a Mac.

The [physics tests](../../../src/gore/landing.test.ts) exercise predictive loading, dry contact, air motion and quality gates. The [volume tests](../../../src/characters/anatomy/volumeField.test.ts) check five-minute wake, near and far side timing, a rotated chest, lossless region restore, hidden and split chains, repeated contact, ordinary wear and retirement. The [detail test](../../../src/characters/insideCap.test.ts) puts a newer, nearer landing in competition with a direct hit for the final slot.

Reproduce on a private Vite server with `tools/shot.mjs` and the script above on `/?map=range`. The floor uses `LIFT=2.3 TILT=-2.45 N=100 EX=1.56 EY=.43 EZ=.36 FOV=30 LOOK=.31 ROLL=.017 PITCH=.02 HEIGHT=.91 SLIDE=.13`. Set `ALL=1 LOSSLESS=1` for a PNG per frame. The local proof folder includes the compressed traces and the exact input settings. The camera, pose, initial velocity and test obstacles are staged.
