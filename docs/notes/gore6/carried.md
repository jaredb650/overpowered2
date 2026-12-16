# From one character to another

A single Harrow input in the Range sends a bead across the gap between two Troopers. It hits the side of the nearer Trooper's head on tick 25, follows 12 triangles, leaves the surface on 48 and reaches the floor on 74. The receiving Trooper ends with 70 health and zero wound sites.

![The input, a close view of the catch, a second moving character and a run down the back of the outfit](carried.webp)

The local film in `tools/out/gore6-1216/carried/carried.mp4` is five seconds long. The first 22 frames are the actual player view. The next 140 replay the same shot from the side at half speed. The last two cuts isolate a patrol and a stationary back. The latter cuts each release three measured drops from known positions to show the subsequent motion. Their paths, marks and departures use the same runtime code. The second camera in the replay renders only after each full game frame. Both exports of the shot have the same contact coordinates, health, root positions, 2,240 recorded random calls and stacks through all 107 input frames. Disabling `carried6` matched the inputs, health, random calls and root positions too.

## One load

The [world sweep](../../../src/fx/liquidFlight.ts) checks the scene first. [A short capsule pass](../../../src/gore/airContact.ts) rejects distant poses. A precise triangle query ends at the first world obstruction. A skin hit supplies its bind coordinate even where two joints share a vertex. Gear within reach can receive a streak using the existing worn surface map.

The [surface walker](../../../src/gore/surfaceBlood.ts) borrows the original flight. Part of the load stays at the contact. Up to 28 percent can wet that particular side of the joint, without overwriting an earlier charge. The rest follows the outfit. Its rounded head uses seven pairs in the existing lit ribbon buffer. It thins as the streak grows. On departure the same slot, seed, remaining dose and original expiry continue in flight. The velocity comes from measuring one material point through two poses. The change of triangle does not push the drop.

The three controlled jacket drops used 0.96 units in all. They left 0.1988 available for contact, 0.286734 in residue and 0.474466 in pools. No additional wound or emitter opened. In the patrol a drop left the moving surface after seven triangles. A solid box before a separate set of three caught all three and required zero exact character queries. Adding that box changed the receiver's root by up to 0.133 mm. In all eight recordings the sum across all owners and sinks stayed within 1e-8 of the issued amount on every frame.

## Limits and replay

Only tracked droplets participate. Fine spray, a still-connected film and unrelated particle systems cost no searches. The service considers up to eight visible live actors per segment. It ignores the column containing the original release, which can exclude an overlapping neighbour. At quality 3 it permits three precise queries per frame and three loaded walkers total. Quality 2 permits one of each. Lower detail, a starved renderer, disabled precise hits, disabled wet transfer or disabled body flow suppress new catches. The physical shot and collision bodies are unchanged. Crowds can exhaust the budget, fast movements can cross between poses and projecting kit can sit too far outside the outfit to accept a print. Each parcel can visit one actor before its next flight to scenery. The world still owns the final hit and any later flow.

Use [the Range fixture](../../../tools/scripts/gore6-carried.mjs) at 1280 × 720, DPR 1, wait 0, with `FIX_CLOCK=1 LIVE=1 RX=-1.05 RZ=7.01 N=107 AUDIT=1`. Run `?map=range` and `?map=range&carried6=0` in separate fresh pages. The retained handoff contains the full options in every trace, a standalone `measure.py`, the assembled film and the frame selection script. The fixed browser clock gives zero timings by construction. Use a separate real-clock run for timings.
