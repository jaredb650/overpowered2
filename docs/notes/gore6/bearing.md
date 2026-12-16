# The body underneath

The top row shows a fall. The second row follows the same contact across the older opening on the lower body. The third shows a lighter landing that leaves the lower body at rest. The last row follows a sliding shoulder.

![A falling Trooper compresses the jacket beneath him. The material dips, pulls to one side and springs back.](bearing.webp)

The [first landing pass](landing.md) reads the point on the falling body. The solver also gives the point and force on the surface underneath. The [contact reader](../../../src/gore/landing.ts) now preserves that second point through the end of posing. The directions of the press and the sideways load reverse on the second surface. The receiving part's mass and dryness govern how far it yields.

A palm and forearm can share a rigid body. The game now records which actual capsule represents each bone and transfers that identity to the fixed copy when the figure comes to rest. Cutting, replacing a shape and waking remove the old references. The same lookup keeps [transfer](transfer.md) on the right side of a cut. There is no search by nearest visible character.

An early replay missed a heavy chest contact. The first four neighbouring shapes all overlapped its bounding box. Only the fifth carried the load. A crowded patch can now spend up to 12 of the existing 40 manifold reads per tick. Up to ten nearby patches and three accepted presses share that budget. Direct landings have priority. The same region cannot take a second press for 55 ms. A character with no openings still supplies a load to the one underneath.

## Matched Range falls

The [capture](../../../tools/scripts/gore6-bearing.mjs) stages an opening, settles its initial motion and releases a second character at 120 Hz. Rapier supplies the contacts. The camera is positioned for inspection. The local film at `tools/out/gore6-1216/bearing/bearing.mp4` plays at half speed and repeats some frames for closer viewing. Append `&bearing6=0` to keep only the earlier single-sided read. Earlier tissue and landing switches still apply.

| Lower torso | First press, tick | Peak grid movement within take, previous / current | First moving tick for the lower skeleton | Most manifold reads in a tick |
| --- | ---: | ---: | ---: | ---: |
| Hard landing, wide and close | 14 | 0.03 / 11.43 mm | 9 | 39 |
| Light landing | 11 | 0 / 3.97 mm | Stayed still | 14 |
| Sliding landing | 14 | 0.17 / 12.16 mm | 10 | 24 |

All 236 paired samples agreed on world bone matrices, rest and simulation states, number of openings, detail, tick time and shared random count. All preceding pixels agreed. In the hard landing's first changed frame, 145 full-frame pixels in the wide view and 17,163 in the close view differed by over 20 levels in at least one channel. These counts describe visibility at these camera positions. The displacement numbers are peak motion inside the whole torso grid.

The existing heap manager can wake the lower skeleton before actual contact. The first press leaves sleep, health and fluid unchanged. A later [support pass](weight.md) follows the load while the two surfaces stay together. Use `weight6=0` to replay this checkpoint in isolation. A fixed capsule can receive a press only while its detailed host is present. Hidden surfaces, distant batches, a disabled or starved renderer and exhausted budgets can suppress the effect. Self-collisions do not qualify.

The local handoff includes the four pairs as compressed traces, `pairs.sh`, `measure.py`, `encode.py` and the complete pixel counts. Focused checks include a palm sharing a forearm body, movement after a cut and a new contact on an old support, a contact behind eight unloaded pairs, the 40-read cap and reversing two direct landings. Run `npx vitest run --no-fs-module-cache src/gore/landing.test.ts`.
