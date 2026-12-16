# Follow one sweep through the outfit

The first frame carries a thin score along the measured line. It parts from one end and the folds unroll behind it. In the close view below the bottom left end has opened while the material at the shoulder is still holding.

![A single Range attack. Frames at contact, 18 ms, 35 ms and 68 ms run left to right across the two rows.](traverse.webp)

[Watch the local clip](../../../tools/out/gore6-1216/tissue/traverse/through.mp4). This 85-frame silent cut starts in first person and switches to the close camera on the same contact. The normal game frame runs at 120 Hz, including its own brief slowdown. The clip plays at 60 fps. The Trooper has normal health and AI decisions off. The [input script](../../../tools/scripts/gore6-traverse.mjs) lines up the initial view and presses fire. It does not create any wounds, alter health, steer the actor after starting or set a pose.

## What drives it

- The game sends the measured half line and direction for a new, close, ordinary slash. A returning sweep can open more material without temporarily closing a previous cut. Scripted attacks retain their existing timing.
- The [fitted grid](../../../src/characters/anatomy/volumeField.ts) receives compression and drag at once. The opening force then reaches each point in one to six fixed steps. It passes through the same [strain and failure rules](strain.md) as other loads. A second force can add to or cancel a pending one and can bring its release forward. Hidden sections stop carrying it. Active saves keep independent copies.
- The surface, the exposed muscle and the fitted lining move together. A single bit of the existing blade imprint enables this. The fractional part of the lining's material code identifies the owning slot without adding attributes. The direction, length and initial time already reside in the skeleton texture. The moving front takes up to 39 ms and each cross section takes another 28 ms to reach full width. The more distant and lowest quality materials still show the completed cut right away.
- No extra draws or new wound slots. The four pending values per grid point allocate only when needed, up to 2,240 bytes on a torso. The original hit, collision, dismemberment and animation clocks are unchanged.

## Matched player input

| Range setup | Frames | Hit frame | Tagged lining vertices | Shared random calls on each side |
| --- | ---: | ---: | ---: | ---: |
| Player view, 1.55 m | 114 | 28 | 820 | 542 |
| Player view and second camera, 1.10 m | 88 | 26 | 757 | 493 |

Each pair matched the contact coordinates, health from 70 to 43, enemy position, player eye and look, view rotation, field of view, render counts, triangle counts, frame clocks, wound totals and all shared random calls in order. In the close take the opening impulse was fully delivered after 43.3 ms of game time. The hit broke three individual links and did not cut an entire cell. The first contact frame differed from the instantaneous version by more than 32 RGB levels in 297 player-view pixels and 32,257 close-view pixels. The preceding frame had zero pixels over that threshold. The moving hand, blade and spray can hide the opening in first person.

Run `tools/shot.mjs` against a private server on `/?map=range&noLamp=1` with `--wait 0 --w 1280 --h 720 --dpr 1` and the input script. Set `HZ=120 N=114 START=14 END=33 FILM=1 AUDIT=1` for the first row. For the second use `DIST=1.1 HZ=120 N=88 START=12 END=28 Y=1.413 MACRO=1 BOTH=1 ANGLE=0.57 FAR=0.50 RISE=0.18 FOV=38 FILM=1 AUDIT=1`. Repeat with `&traverse6=0` for instant release. Local traces, the pixel counts and the film are in `tools/out/gore6-1216/tissue/traverse/`. An independent pose-only probe is available with `TRAVEL=1` on the [strain script](../../../tools/scripts/gore6-strain.mjs).
