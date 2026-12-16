# Gore 12 · A second impact on the same surface

Gameplay revision `f3dd06467` follows [Gore 11](../gore11/checkpoint.md). The [Gore 9](../gore9/checkpoint.md) and [Gore 10](../gore10/checkpoint.md) notes cover balance and liquid transport. The new contacts here join those systems to the loose material, room and mixer.

## One continuous encounter

![Two cameras on opposite sides of one loose lung, at the same time](angles.webp)

The [Range recording](../../../tools/scripts/gore12-release.mjs) used a stock 70 HP Trooper, normal game input with scripted aim and a fixed clock. The first two hits at ticks 0 and 7 reduced health to 10 and then zero. Both loose pieces in the filmed take started intact. The camera followed one of them. Its first and second follow-ups at ticks 129 and 162 removed 3.06% and 5.88% of the original fitted volume cumulatively. The third at tick 198 broke it apart. With `fresh12=0` it burst on tick 129. The still shows both sides at tick 183. A second camera hides the viewmodel and its light just for that render. The logged rigid poses, health, timing and cut sizes agreed with the first-person recording.

[The surface query](../../../src/gore/organReopen.ts) now tests the posed triangles of a supported intact piece. The first hit fits a volume from the existing surface, including its colour. The exact crossing can be reused for the same contact on the same pose and slot generation. Movement or another query invalidates it. A new cut uses the [same tetrahedra](../../../src/characters/anatomy/organCut.ts) for drawing and solving. Surviving edges retain their previous motion. The old reconstruction path still handles mounted tissue that later separates. Automated checks compare cell indices across both paths.

The first fitted opening needs an available view within six metres on the two higher presets. There are four views at the top setting and two on the next. After two further cuts, or for severe impacts, badly damaged, cooked or unsupported pieces, the existing breakup takes over. This is local deformation around a rigid carrier. It does not produce arbitrary independently simulated fragments.

![The same player view with the old close light and the adjusted response](light.webp)

Near the reticle a [tight beam](../../../src/render/materials/patch.ts) can bleach a small wet piece and the floor behind it. Loose surfaces now share the close character response. A soft local limit on bright direct light follows one central wet piece within 3.5 m. It leaves the rest of the room and the player's viewmodel alone. This inexpensive proximity test does not trace occlusion. In the 1280 × 720 recording, pixels with all channels at least 230 in the central 72 × 72 fell from 25.70% to 0.34% over frames 113–128. For 134–160 the change was 24.43% to 4.94%. These are image measurements for one encounter.

## When something lands

![The same body landing with the earlier floor response at left and the advancing crest at right](body.webp)

A landing on a [wet support](../../../src/fx/liquidPools.ts) can load a patch of liquid already there. A broad primary stain gives up a finite amount once. Marks from a glove or boot cannot start an endless new supply. The shape of nearby limbs and the direction of travel push the [moving rim](../../../src/fx/poolWake.ts) away from the contact. The rim can shed up to three measured droplets. A failed launch leaves that amount in the pool. This path is limited to eligible close impacts within seven metres on sufficiently level box supports.

![A released piece spreading a wave across the measured pool](piece.webp)

The [mixer](../../../src/audio/wetLanding.ts) changes gain, pitch and timing with displaced amount, approach and slide. The quieter return needs an actual landing. Rapid arrivals suppress competing tails. In the six paired captures the two wet scenes produced the initial contact, a deeper layer and a later return. The dry edge produced none of those sounds. Across 840 paired ticks the transforms, clock and gameplay random draw counts matched. Peak absolute error in the finite liquid ledger was below 3.2 × 10⁻¹⁵. Decorative mist and spray are outside that accounting.

## Keeping previous actions intact

![Three execution checks covering the partial split, stab and follow-through](executions.webp)

Surface flow and incidental sound selection no longer advance shared randomness during normal play. The original choreography retains its stream while it owns the arms. In the falling comparison, both variants now had the same 880 random calls at the same sites. A sustained audio sequence also keeps a single-take sound out of its opening.

Ten execution pairs compared `gore8=0` with the new defaults at 60 Hz. All 1,778 compared frames matched on measured camera, pose, wrists, damage and action timing. All ten accepted movement on the tick after unlock. Cosmetic random counters can differ after the action. The post-death floor probe fired on both sides at frame 99 of Ram and 103 of Twist. Head heights were 63.77 and 79.61 mm inside an 80 mm probe. There were no player overlaps. Online timing and unsampled executions remain unverified.

## Simulation cost

[The nearest moving walls](../../../src/gore/chunks.ts) get the full solve up to a shared target of 2,600 cells. Other active walls update on every frame at reduced substep cost, with extra correction under sudden load. Sleep costs no cells. The first eligible view prepares its buffers during loading without spawning a body or leaving a visible piece.

On a Linux desktop running Chromium through ANGLE on an RTX 4090, four moving 2,400-cell walls at 60 Hz took 3.5 ms median before budgeting and 1.8 ms after. The 95th percentile moved from 3.8 to 2.0 ms. One moving 993-cell wall remained at 0.3 ms. Two cost 0.7 ms versus 0.6 ms. The sampled wall positions differed by at most 0.94 mm RMS and 5.23 mm peak. These isolate [the solver](../../../tools/scripts/gore12-flex-cost.mjs). They do not predict frame rates on a Mac.

## Final standalone checks

Four new Chromium sessions per build replayed the 1280 × 720 encounter on the top preset. Against the earlier Gore 12 revision `e9f2be429`, the first loose-piece response fell from 9.80 to 5.85 ms median and the second from 7.35 to 4.15 ms. The corresponding complete frames including a GPU readback went from 21.60 to 15.20 ms and 15.60 to 12.30 ms. The first opening still reached 16.8 ms on one run. One partial cut prepared on the loading screen costs about 10 ms on this desktop.

The final 896 gameplay frames measured 5.2 ms median and 7.5 ms at the 95th percentile. The first frame of combat after loading still cost 31.15 ms median. A separate instrumented pair showed a similar first-contact cost with `gore8=0`. Those are local timings for one scene. Independent page loads have minor differences in cosmetic random draw timing. The four final replays matched the reference on recorded motion, health, draw counts, opening sizes and solver step counts.

The standalone production build passed the four quality settings and both rollback checks in the Range. A separate stock encounter reproduced the hit sequence. Its released pieces and sampled volume loss differ slightly from the development recording. TypeScript and 11,546 tests passed with 11 skipped and one todo. The separate 89 asset and startup checks and 283 demo checks passed.

## Replaying the checks

Use a private local development port and a fresh output folder for every capture. Start the [stock encounter](../../../tools/scripts/gore12-release.mjs) with the command below. Set `TRACK=1 FROM=107 DIST=-0.12 LIFT=0.27 SIDE=0.24` for the detail view, or `DIST=-0.19 LIFT=0.19 SIDE=-0.125` for the opposite angle. Set `FILM=1 UNTIL=224` to retain frames.

```bash
node tools/shot.mjs --port PORT --url '/?map=range' --w 1280 --h 720 --dpr 1 --wait 0 --script tools/scripts/gore12-release.mjs --out FRESH_PATH/end.png
```

For [landing checks](../../../tools/scripts/gore12-wake.mjs) use `TWELVE=piece`, `body` or `edge`, with `TICKS=140 RATE=0.41666666667`. Use `MIX=1` for the separate in-game sound pass. To compare versions append `&gore12=0`. The [individual controls](../../../src/core/gore12.ts) are `fresh12`, `light12`, `wake12`, `splash12`, `foley12`, `runoff12`, `warm12` and `budget12`. Set a control to zero and reload to turn it off.
