# OP2 continuity checkpoint

The public version includes the [filmed build](../gore4/checkpoint.md) and the existing campaign updates. The development branch adds connected regional deformation, material wear, wall catches, transfer, contact timing, heat, first-person returns and sound. The most important difference in development is easy to miss in a still. Where a contact used to move two small areas, motion can now propagate across four openings and through previously undamaged material. The next contact starts with the motion and wear that remain.

The eleven goals all have playable examples. My estimate is roughly 60–65% of the intended result in development. That is a judgment about the depth of the effects, not time remaining or a measured completion score. The central open problem is continuity across **different** physical systems. The arm, cloth, fluid, bones and nearby objects still use different representations. Several combinations work in specific cases only.

![Two renders at the same simulation time. The seam below contact moves with the surrounding material on the right.](pressure.webp)

## What works and what is left

| Original goal | On the public site | Added in development | Main remaining gap |
| --- | --- | --- | --- |
| 1. Destructible layers | Wear at 96 sites, 32 visible records, fitted openings, cuts, loose edges and responsive internals | [Four connected sites](network.md), [fracture geometry](fracture.md), [strip contact](strips.md), [shrinking edges](heat.md) | Arbitrary cuts through a continuous solid. More cloth, bone and organ collisions. |
| 2. First 100 ms | Local compression, rebound, delayed opening | [Preserved compression at slower render rates](contact.md) and less obstruction at the rim | Consistently legible contact during simultaneous effects, including on low-end graphics. |
| 3. Liquid weight | Sheets, ropes, breakup, mist, runoff and pools | [Merging patches](flow.md) can cross a sill, follow some moving surfaces and spill onto a lower level | Shared volume from launch to final pool, more than one seam, arbitrary crevices and moving receivers. |
| 4. Fighting for balance | Ledge catches, interrupted recovery, secondary stumbles | [Loaded wall braces](support.md) with slip, push-off and interruption. Slower ledge descent. | Sideways furniture catches, moving supports and stable multi-body piles. |
| 5. Travelling force | Two local volumes, delayed joint motion, folds and detached ends | [Regional pressure and shear](volume.md) through the torso and limbs, plus [retained motion on separation](handoff.md) | Two moving regions at once. Joints still carry movement between separate grids. |
| 6. Distinct impact families | Nine visual treatments with different residues and loose pieces | Directional shear, family-dependent material load, heat contraction and audible material wear | Comparable depth for energy, vehicle and sustained heat effects across all materials. |
| 7. Environment | Wet transfer involving hands, feet, bodies, kit and panels | Floor pickup from new flows, supported moving patches, ledge spills | A general contact model for props, moving doors, wheels, debris and rotating equipment. |
| 8. First person | Forearm resistance, spatter and persistent residue | [Contact, sliding, streaks and shake-off](firstPerson.md) on held gear and gloves | Pieces travel on one triangle. They can be occluded and cannot continue into the world. |
| 9. Impact sound | Contact layers, bursts, wet footsteps and landings | [Wear-dependent sound](sound.md), fracture release and room response within existing voice limits | More varied rooms, close debris impacts and believable transitions during dense action. |
| 10. Corpse continuity | Drying, reopening, stored damage, loose strands and organ inertia | Short-lived velocity handoff at cuts and rapid detail changes. Cooling preserves the shrunken edge. | Far bodies are baked. Small movements expire. No permanent physical simulation for every body. |
| 11. Rare combinations | Interrupted catches, hanging plates, progressive failure and staged separation | Pressure through a partly torn surface, damage through heating, interrupted wall plants and runoff from one support to another | More interactions between crowd physics, moving scenery, debris, wetness and previously damaged bodies. |

## Next work in priority order

1. Connect the regional grids across intact joints and exchange force with the detailed rim solve. Validate a single incident through twisting, falling, separation, another hit and a return from the far batch. Keep the existing execution handoff.
2. Use a common surface contact history for liquid, props and bodies. Start with a moving door or panel that carries a wet print, pushes a resting body and transfers a finite amount to the floor. Track pickup and loss so the exchange cannot create fluid.
3. Make weight-bearing body contact and recovery robust on furniture and moving supports. Let another actor interrupt the result. Keep the first response cheap when many contacts occur together.
4. Add more ways for loose material, heat, aging, sound and first-person residue to interact. Reserve spectacular combinations for the right preceding conditions. Review natural game footage across the nine families, including close-range, vehicle and area damage.
5. Gate any next release on MacBook Air profiling, crowded play, co-op and matched executions. No real Mac or multiplayer load measurement was available for this checkpoint.

## Test and rollback

- [Public game](https://overpowered2.com/) and [public game with the previous presentation](https://overpowered2.com/?gore4=0). The switch compares presentation groups within the current game. It does not load a historical executable.
- Public release `27a495083` is preserved at `feat/gore-publish-1215`. [The Pages release](https://github.com/jaredb650/overpowered2/actions/runs/49694009564) kept the latest map work at publication. The prior game is at `rollback/pre-gore4-1215` (`6fdf25d7b`). The subsequent [telemetry deployment](https://github.com/jaredb650/overpowered2/actions/runs/49701331735) descends from that release. It still serves the public tissue code.
- Development is at `feat/gore5-1215`, code `eb250fb5a`. Use `?gore5=0` there for the public response. To isolate a single change use `bulk5=0`, `tissue5=0`, `fracture5=0`, `contact5=0`, `liquid5=0`, `support5=0`, `firstPerson5=0`, `heat5=0` or `sound5=0`. These comparisons require the development build.
- The production release passed 10,660 tests. The development version passed 10,740. Both have 11 skips and one todo. Both passed 266 demo tests, TypeScript and the production build. A large-chunk warning remains. The execution comparison returned no changes in 20,155 samples across 53 scenes and 103 variants. Earlier arm warnings remain for floorKnife, whipSnap and takedownBrute.
- A short player input produced three hits, eight marks and 44 active tissue frames in both builds. A longer sequence matched all eight hit times, regions, amounts and remaining health. The target had increased health to keep the recording comparable. The held-pose close-up uses measured surface contacts with spray and scoring omitted. These controls isolate the response. They do not show how often these events occur.
- The 39-second comparison in the local evidence folder covers player input, same-pose regional motion, fitted fracture stages, wall support, runoff, heat and first-person residue. The individual feature notes include triggers and limits.

## Cost

The captured development build `dc6e05b71` preceded the ledge timing correction. The test uses stationary characters with no ledge. Chromium on an RTX 4090 rendered the range at 1280 × 800. Each run used eight characters, 16 pools and 40 direct surface contacts. Six characters were admitted simultaneously. A pixel read waited for the GPU each frame. Three runs per version rotated test order. There were 120 contact frames and 480 settled frames per version.

| Build | Contact median | Contact 95th | Settled median | Settled 95th |
| --- | ---: | ---: | ---: | ---: |
| Public checkpoint | 4.70 ms | 6.10 ms | 3.20 ms | 3.90 ms |
| Development without the regional grid | 4.70 ms | 5.60 ms | 3.10 ms | 3.80 ms |
| Development | 4.35 ms | 5.60 ms | 3.10 ms | 3.80 ms |

All three configurations ended the contact run at 276 draws. These differences overlap normal run variation. No speed improvement is established. This scene omits AI combat, dense scenery, dynamic lighting changes and network traffic.

## Selected controlled captures

![Progressive fracture using the fitted contour](fracture.webp)

![Same initial conditions with previous response, brace, missing support and interruption](wall.webp)

![One crossing from a wall over a sill](flow.webp)

![Heat on the same damaged surface](heat.webp)
