# Continuity checkpoint · 96f70d5f7

The clearest change since the pinned build is that the result of the second contact now depends on the first edge’s movement. Two neighbouring openings can share tension. A supported strip spans the gap, loses a layer, recoils and continues to move with the body. A subsequent cut can interrupt a previous one.

![Controlled timing comparison showing the two layers](bridge.webp)

Both samples use the same two recorded surface positions. Changing the delay changes which layer survives. This is a controlled material replay. The [blade comparison](incisions.md) uses live range input.

## Original goals and remaining work

The original game already had accurate contacts, layered bodies, severing, spilling organs, action poses, physics, wall and floor marks, and audio. The table describes the changes on the feature branch in addition to that foundation.

| Goal | What is playable | What remains |
| --- | --- | --- |
| Destructible layers | [Damage at 96 locations](anatomy.md), 32 visible mark slots, [two moving volumes](tissue.md), [shared tension](coupling.md), [loose folds](rims.md), [blade cuts](incisions.md) and [independent facial strips](facial-motion.md). | Continuous volumetric material throughout the character, arbitrary cut paths, truly fractured bone geometry and self-collision. Far surfaces and retired marks retain less detail. |
| First 100 ms | [Contact compression and rebound](contact.md), progressive release along cuts and immediate response to interruptions. | Make the sequence read in dense spray and at lower frame rates. Some of its shortest stages can fall between frames. |
| Liquid mass | [Sheets, ropes and breakup](liquid.md), [wet bridges](parting.md) and [ledge runoff](runoff.md). | Fully coupled liquid volumes, flow through arbitrary crevices and complete conservation between the airborne effects and pools. |
| Fighting for balance | [Braces at ledges](balance.md) and [secondary stumbles](crowd.md) continue into collapse. | Broader use of furniture and walls, recovery from more interrupted poses and robust piles of interacting characters. |
| Travelling force | [Successive local and joint responses](propagation.md) drive separate folds and newly [separated ends](separation.md). | Two active patches share motion. Propagation through the rest of the body uses authored responses and joints. |
| Distinct impact families | [Nine visual treatments](identity.md), changing armour and [revised fragments](fragments.md). | Equal depth of destruction and audio for every family. Fire, vehicle and energy interactions still have fewer combinations. |
| Transfer to surroundings | [Footwear, gloves, gear, other bodies and panels](exchange.md) exchange limited wetness. | General transfer across arbitrary props, vehicle surfaces, doors and moving scenery. |
| First-person feedback | [Forearm resistance and residue](firstPerson.md) react to contacts and movement while preserving controls. | More debris contact and close-range effects. The pass leaves scripted timing and aim alone. |
| Audio | [Layered contact, burst mixing, wet footsteps and landings](sound.md). | More material-specific decay and room responses. Existing samples, rooms and voice caps still apply. |
| Interactable corpses | [Drying and reopening](aging.md), restored damage, [strand motion](organ-motion.md) and [soft organ inertia](inertia.md) persist during play. | Full preservation of live motion after a distant bake, collision at every tip and indefinite persistence. Pools recycle old effects. |
| Rare combinations | [Hanging plates](emergent.md), interrupted catches, fatigue and staged separation emerge from preceding contacts. | A wider set of coupled events involving scenery, bodies and fluids. |

## Scope of the checkpoint

The large events in the film can already happen in OP2. Watch the material left between the two pieces, the timing of its release and what the separated ends do next. The paired sword frames compare the same input and hit results. The earliest spray can still obscure the contact. The smaller strips can clip themselves or the floor, and one organ shadow still follows the original matrix.

Use the release switch `gore4=0` for the prior pass, `tissue4=0` for the earlier local response, `parting4=0` for separations or `viscera4=0` for loose surfaces. These flags select groups of features. The earlier Mac package, private player and [historical test figures](README.md) cover the previously pinned game.

## Verification at 96f70d5f7

- TypeScript and the production build passed. Vite still warns about bundle size.
- The full suite passed 10,569 tests in 797 files. Six tests were skipped and one remains a todo.
- The execution comparison found no changes over 20,155 samples, 53 scenes and 103 variants. Existing warnings remain for floorKnife, whipSnap and takedownBrute.
- Six matched live sword scenes produced identical hit records with and without the last incision pass. Five acquired fitted edges. The other contact produced no eligible opening. Browser checks recorded both measured surface replays and ordinary range encounters.
- The final build has no new Mac hardware benchmark or multiplayer stress run. The private Mac network route is still unverified. No public deployment was made.
