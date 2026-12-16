# Continuity

**Current game checkpoint** [96f70d5f7](checkpoint.md) adds connected tissue, fitted blade cuts, independent facial strips, limb connections and loose organ motion. Earlier captures below refer to the older pinned build.

## What has to survive the next contact

Start at private release 11e7f2c26 and source a6bab97a4. The test is a continuous sequence from first impact, through successive strikes on a moving actor and collapse, to a later disturbance of the same body. Reuse the game's anatomy, animation and physics ownership. Track visible state across that sequence, including what happened on the floor. A still image of an isolated effect cannot establish continuity.

## Acceptance checks

1. **Anatomy**. Spatial damage must persist independently of small mark recycling. Revisit an opening to remove material from progressively deeper layers. Keep results through body transfer, part removal, snapshot and reuse. Check an adjacent intact area and the opposite side.
2. **Contact timing**. Local compression and material tension should precede release even on a fast event. Measure 0, 17, 33, 67 and 100 ms and compare at normal speed. Gameplay contact stays immediate.
3. **Liquid**. Follow the breakup of one sheet into strands and falling drops. Secondary interaction must affect the same liquid and leave a trace. Limit counts, queries and life.
4. **Balance**. Add a physically situated support or collision response beyond the old wall reach. Show a recovery and an interrupted recovery, including loss of support. Preserve the execution owner.
5. **Propagation**. Show differences in timing from the contact through linked body regions into trailing material. Test two overlapping impulses and avoid pose resets.
6. **Damage identity**. Distinguish rapid, heavy, spread, blunt, edged, blast, heat, energy and vehicle events in persistent material state and adjacent effects. Use real game paths. Document exceptions.
7. **Environment**. Carry wetness from an existing mark across more than one surface. Preserve spatial locality, drying and finite transfer. Check for self-replenishment and off-plane misses.
8. **First person**. Show timed resistance and secondary shedding or debris on the player's gear. Keep camera control, aim, input and scripted action timing unchanged.
9. **Sound**. Compose isolated and repeated events with material, weight, timing and quieter aftermath. Verify actual audio output and voice pressure.
10. **Bodies over time**. Preserve damage after sleep, wake and later movement. Test fresh and aged responses, including simulated five minutes. State resource limits.
11. **Emergent events**. Make at least one extraordinary interaction depend on several preceding conditions, interruptible and reproducible without a special death script. Include ordinary negative controls.

## Integration

Use close, middle and distant detail. Defer background cost before dropping a first contact. Preserve previous builds and opt out with gore4=0. Record what is new, what was already present and what is still approximate for each part. Verify production graphics, real gameplay, execution comparisons, co-op, memory and private playback. Make no performance claim about unmeasured hardware.

## Playtest results

The earlier private player and first offline Mac package remain pinned at `ae16bca2c`. The twelve chapters compare that build to `11e7f2c26`. The separate Original Look film runs the previous build with the earlier overhaul switched off. The private player keeps all 40 films and the live director. The Mac package includes the game and director with no video library.

**Start with [Fabric](tissue.md).** One contact comes from live input. Space then reuses the measured point so movement cannot take the next contact somewhere else. F changes the sample to the chest. [Live scenes](director.md) use unmodified 70 HP Troopers. B moves between the two sets. R resets. C changes camera. Use I to hold the result, then drag to turn and scroll to zoom. Use the normal game for uncontrolled encounters.

### What changed across the eleven goals

| Area | The new behavior | Remaining limit |
| --- | --- | --- |
| [Body layers](anatomy.md) | Wear persists at 96 sites beyond the 32 visible mark slots. [Older scars](archive.md) follow the pose. [Local volumes](tissue.md) open along broken links. Cloth hangs from surviving roots, the [head](cranial.md) responds to previous wear and [exposed strands](organ-motion.md) flatten on contact. | Up to two active patches per detailed body. The initial load determines which links break. Motion then settles against the surviving constraints. Large cuts, organs and bone sections still use the game's fitted parts. |
| [First frames](contact.md) | The surface folds in and the material around it lifts before release. Repeated events retain pressure. | Some brief events fall between displayed frames. Contact and damage happen immediately. |
| [Liquid](liquid.md) | Connected world-space strips split on stretch or a second impulse. [Wet bridges](parting.md) trail moving cut surfaces. [Runoff](runoff.md) can collect at a ledge and fall. | The solver tracks strips and droplets with finite lifetimes. Runoff requires supported wall shapes. |
| [Balance](balance.md) | A hand can accept and lose weight on a ledge. A [shoulder collision](crowd.md) can stagger a second and third character. | The standing drive still owns recovery. Fast crossings can miss a probe. Scripted scenes retain control. |
| [Force propagation](propagation.md) | Local responses overlap and reach shoulders, wrists and attached material at different times. | The pose distributes impulses through selected joints. It does not solve internal waves throughout the body. |
| [Damage identity](identity.md) | Nine impact families leave distinct surface changes. [Armour](plates.md) keeps scratches and fractures. | Existing combat selects the outcome. The live comparison includes a subset of the nine families. |
| [Transfer](transfer.md) | Hands, boots, moving panels, [other bodies, loose limbs and gear](exchange.md) can carry a finite amount of wet material onward. | Nearby supported pairs share a query budget. Arbitrary scenery and vehicles do not all exchange wetness. |
| [First person](firstPerson.md) | Forearms load on contact, with droplets that shake free during motion. | Aim, input, camera ownership, scripted timing and movement continue through the original paths. |
| [Audio](sound.md) | Contact layers make room for one another in a burst, then leave a smaller landing sound. Wet steps follow movement. | Existing samples, room model and voice limits remain in force. |
| [Resting bodies](aging.md) | Old areas keep drying across rest and movement. New wetness stays local on a reopened body. | Recent fresh areas and stored bodies are pooled. There is no indefinite persistence across map resets. |
| [Rare outcomes](emergent.md) | A weakened plate can hang, catch another impulse, slip away, land wet and slide. | This needs a compatible damaged plate and a surviving attachment. A scripted action, a clean separation or shattering can preclude it. |

### Checks on the pinned game

- The two live builds matched on hit tick, region, game damage and kill outcome for all twelve filmed scenes. The two forearm cases left the character alive. The three spill cases produced moving strands. The five-minute control tracked one body for 474 captured ticks, with three contacts before and five after the simulated wait.
- The execution comparison covered 20,155 pose samples, 53 scenes and 103 variants. It found no new differences. The standing and grounded playback controls matched on kill timing and handoff. Three earlier warnings remain in floorKnife, whipSnap and takedownBrute.
- The suite passed 10,517 tests with six skipped and one todo. The three-client co-op checks passed 341 assertions on each run, with ordinary transport and with simulated 120 ms lag, 40 ms jitter and five percent loss. The network test uses sparse rendering and suspended audio.
- Across 12 rounds of eight actors, damaging and clearing them consistently returned the renderer to 264 geometries, 175 textures and 200 programs. These counts cover renderer resources only.
- Four counterbalanced 1280 × 800 Chromium runs on an RTX 4090 used eight actors, 16 pools and 40 contacts per run. A single-pixel read waited for the GPU on each tick. During the contact phase, median time was 3.4 ms with the new pass disabled and 4.2 ms enabled. The 95th percentiles were 4.3 and 5.3 ms. Once settled, the medians were 2.8 and 3.2 ms. This is a controlled range workload on the host. MacBook Air frame time remains unmeasured.

Use [the detail notes](detail.md) for the active limits. The pinned release keeps the old simulation owners and bounds the new work near contacts. The later [shared tension pass](coupling.md) addresses how two distinct sites share load while one is still moving.
