# Gore 11 · The same wound after separation

Gameplay revision `184017a63` builds on [Gore 10](../gore10/checkpoint.md). In either pair reload with `?gore11=0` for the left side. The camera tracks the same piece in both takes.

![A directional depression on the left and a fitted channel on the right](spill.webp)

The earlier loose piece knew how much was missing and in which direction. Now an injured lung, heart, stomach or liver can carry an actual [section](../../../src/characters/anatomy/organMaterial.ts). It keeps the fitted channels, the thickness of their walls and a reference to the unmodified source volume. The section is captured on demand and survives delayed release and character reuse. Its surface is normalized to fit the loose body. Position, rotation and the two outer contact planes remain under their previous owners.

![The cut wall going into compression on landing](land.webp)

Each [fitted view](../../../src/gore/organDetail.ts) replaces one instance of the shared draw. A local [constraint solver](../../../src/gore/organFlex.ts) tracks edges and clipped tetrahedra around the opening. It reacts to deceleration, rotation, gravity, contact and external impulses. The moving lining is anchored to surviving material. Its normal and the depth of the exposed layer drive the highlights. Aging and heat stay on the common material.

![The original channel, a new rim and then a joined cavity](again.webp)

A close follow-up [tests the posed triangles](../../../src/gore/organReopen.ts) including the GPU bend and contact planes. A ray can pass through missing material. For moderate contacts a hit point maps back to the original material coordinates. The new opening is subtracted from the previous field. Existing points on surviving edges inherit their motion. The next view reuses the same render buffers.

## Range measurements

- The 1280 × 720 comparison uses five controlled contacts and a scripted release at tick 90. All 228 ticks per side matched in shared random draw count, skin state and contact history. Loose position, rotation and original loss matched for all 138 ticks after ejection. There were two extra draws per frame after separation in this scene. The tracked section had 654 vertices, 1,304 triangles and 993 active volume constraints.
- A separate close take tested the same settled piece at ticks 286, 347 and 417. The measured missing volume rose from 6.88% to 12.82% to 18.37%. The last contact destroyed the piece. An earlier extended fall stopped solving at tick 282 and stayed asleep through 535. All 405 focused tests and TypeScript passed.
- Run the [Range trigger](../../../tools/scripts/gore7-seams.mjs) with `EJECT=1 TRACK=1 STEPS=18 DIST=.65 YAW=.11 N=5 TAIL=156 START=82 FAMILY=2 R=.024 HZ=120 SOLID=1 MOTION=1`. For repeat contacts also set `REOPEN=286,347,417 AIM=-.012,.021,0 LIFT=.295 TAIL=385 START=247 DIST=.45`. Studio uses `SHEET=1`. For independent checks use `flex11=0` or `reopen11=0`.

## Limits

The near view allows four fitted pieces on High and two on the next setting. It can revert to the earlier directional depression under frame pressure or at a distance. The saved section remains with its owner. Each section allows 3,072 vertices and solves up to 2,400 volume constraints. A large opening samples the volume constraints across its wall while retaining every surface edge. After two additional openings, or on a severe, cooked, unsupported or coarse piece, the existing terminal response takes over. This is a local deforming wall around a rigid carrier. Freely cut fragments with independent interiors and unrestricted lifetime remain outside this checkpoint.
