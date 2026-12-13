# Pull between separating surfaces

![Same four frames of a Claymore split, original spill above and the wet film below](parting.webp)

In the bottom row, watch the material between the two moving cut faces on either side of the exposed spine. The shot above disables just this film with `parting4=0`. The comparison uses the same two-handed cut through an ordinary Trooper on the range. The outcome, cut geometry, loose pieces and organ spill already existed.

The [new film](../../../src/gore/partingFilm.ts) starts at both faces' actual poses. Each point is stored relative to the surface carrying it. The wet bridges bow under gravity, lag behind their ends, neck down, then snap successively according to extension and age. The remaining tips recoil. The centre of the last thread can drop into the existing landing system. A release uses the shared cast-off budget and reads no gameplay randomness. There is no impulse back into the solver.

The same transfer works from a cavity to a tumbling organ, from a stump to a detached limb and from the limb onto its matching fragment. The latter matters even within a single frame. In both sword takes the same attack that detached a forearm broke it into smaller parts before the first draw. The final take kept the anchors on the fragment, drawing at most 27 points for the arm and shedding one bead. The two Claymore splits each drew five threads across the parting surfaces and retained brief attachments to three organs. A rigid face can hand its end to a live bone when the pieces become ragdolls. A reused piece invalidates its old attachments even if it returns during the same tick.

This is a near-camera approximation. Four simultaneous links share spare space in the existing liquid draw. A full link has two to five threads through six metres. One thread survives to twelve metres with headroom and to six metres if quality falls. The entire effect retires within 390 ms. It skips dry and seared pieces, machines and staged blade executions. Cleanly destroyed parts with no replacement surface lose their attachment. The centre and radii approximate the cut surface, so a very oblique edge may hide a thread. Small glints and individual drops can vanish in bright spray.

The focused tests cover attachment continuity, same-tick recycling, no-motion controls, missing owners, redraws, distance and limits. The [original blade renderer](../../../src/gore/sliced.ts) still owns the split and the release timing.

## The exposed material

![Spill close-ups at the same two ticks before and after the surface pass](membrane.webp)

The lower pair shows the [new surface](../../../src/gore/membrane.ts). Fold and vessel coordinates travel with the tumbling organ or the flexible strand. Uneven contractions, smoother bends and a persistent local frame replace the old regular pinches. The strands still run on the eleven original physics points. The section has nine sides instead of seven, adding 80 triangles per drawn slot in one batch. Fine detail fades as it gets smaller on screen. Loose organs keep the existing burn and drying shader. A strand now dries on the same clock and retains its original birth time when it drops from a body. The new look can be disabled with `viscera4=0`.
