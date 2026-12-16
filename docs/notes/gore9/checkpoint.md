# Gore 9 · A second chance to stay up

Gameplay revision `23a47f1d2`, based on the [Gore 8 checkpoint](../gore8/checkpoint.md). The left image in each pair uses `?gore9=0`. On the right the character carries the load through another step. The player, damage and execution clocks keep their existing owners.

![Two chest contacts and the trailing foot](stance.webp)

After a [standing catch](../../../src/characters/animation/counterstep.ts), a later impact can load the trailing leg. Its boot waits until both soles are down. A short push across the hips and counterturn of the shoulders carry the body onto the second step. A packet of simultaneous contacts has no such second step. Scripts, movement, unsupported ground and changes to the pose can cancel the transfer.

![The grounded foot and the interrupted swing](walk.webp)

[Walking](../../../src/characters/animation/footing.ts) gets the direction of the predicted centre of mass relative to the feet, in addition to the old left-to-right share. The physical body still owns its momentum. While an already affected foot swings, the [landing check](../../../src/characters/animation/recoveryStep.ts) reads actual collision surfaces under the toe, heel and ankle. A turn, another hit or the final check can change the destination. The replacement arc starts at the current position and velocity. Ordinary navigation and the footfall schedule stay in place.

![A support hand crosses a gap onto a lower table](bridge.webp)

When a [hand](../../../src/gore/handSupport.ts) slips off a top under load it can reach another one. The arm clears the edge and has to register a fresh collision on the new surface. This takes at most one extra crossing. It cannot stick to a sensor or pull itself through another solid.

## Measured in the Range

Four paired takes at 16 ms per tick gave 640 matching samples of health, actor position and stagger plus identical hit and death ticks. The largest ankle differences in the standing, walking and first-person takes were respectively 307, 136 and 115 mm. The largest measured joint gap in those three was 3 mm. In the side fall the body inherited different momentum. Health and the end of the alive state still matched. A subsequent wet sound varied the random stream at frame 69 after death at frame 52 in the 1280 × 720 capture. The lower-resolution audit matched through the entire take.

The table comparison uses two physical fixtures and a controlled initial stumble. The first hold began at 352 ms. At 496 ms the earlier hand lost its support. The new hand reached across and held again from 672 to 896 ms. Its peak joint gap over the take was 11.3 mm. Separate Rapier tests cover both sides, rotated fixtures, 30/60/120 Hz, a blocked path and interruption in flight. TypeScript and 107 focused tests passed.

The hand and staged walk examples show what can happen in the right conditions. The first-person sequence uses player input. These runs do not establish how frequently a catch occurs in a mission. Detailed steps use the existing near-actor limits, with up to four planning checks per affected swing. A late obstacle can still arrive after the final check. Dedicated reload, locomotion, falling and execution paths keep priority.

## Replay

Start the development build on an unused private local port. Use [the balance trigger](../../../tools/scripts/gore6-balance.mjs) with `BALANCE_TAKE=stand` and `BALANCE_SIDE=1` or use `walk`, `play` or `fall`. For the gap use [the support trigger](../../../tools/scripts/gore6-support.mjs) with `SUPPORT_SCENE=bridge SUPPORT_CLEAN=1`. Run either with `node tools/shot.mjs --port PORT --url '/?map=range&noLamp=1' --w 1280 --h 720 --dpr 1 --wait 0 --script SCRIPT --out FRESH_PATH/end.png`. Repeat with `&gore9=0`. The individual switches are `step9=0` and `brace9=0`.
