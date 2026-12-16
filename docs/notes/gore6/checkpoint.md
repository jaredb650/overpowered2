# OP2 continuity, December 16

Watch a loose piece of clothing after it lifts away from a character. Another hit can open a second seam in the moving piece. The new halves carry the original stitches, heat and weight. They turn away from each other and land separately. Their wet prints divide what the original piece still carried. The original opening stays on the wearer.

![An opening catches light, darkens along the lining and survives two crossings](wicking.webp)

The [previous checkpoint](../gore5/checkpoint.md) already had examples of all eleven goals. The advance here is how long a change can survive across different systems. The detailed effects share positions, motion, wear and finite amounts of liquid where the systems meet. Their coverage depends on material, distance, object type and available frame time. Universal destruction and transfer at a sustained 60 Hz remain open.

## What changed in play

| Goal | Result in this build | Limits in this build |
| --- | --- | --- |
| 1. Destructible layers | [Cut banks](cuts.md) split the local tissue grid. [Permanent set](plastic.md), [strain](strain.md), [lining](wicking.md), [rigid notches](kerf.md), [bone splinters](splinters.md), [face parts](cranium.md) and [loaded organs](organs.md) respond to later motion. [Lifted clothing](fabric.md) and [panels](perimeters.md) use original triangles. [Another hit](recut.md) can divide a moving piece. | Each fitted patch stays local to one bone. A second split needs a free high-detail slot and follows the patch subdivisions. It can happen once. Arbitrary cuts through every material and overlapping joint are still out of reach. |
| 2. The first 100 ms | [Immediate contact](contact.md), [progressive opening](traverse.md), [overlapping spray](clarity.md), [close lighting](readability.md) and [co-op lighting](sync.md) keep the response visible. Contact state is present on the first tick of the recorded Range input. | A state change on the first tick can still miss a display refresh. The first fresh encounter is the main remaining hitch in the input test. |
| 3. Liquid with weight | [A stretched film opens holes](liquid.md). A [moving sleeve](curtain.md) can catch its tip before breakup. [Wet tiles](flow.md) exchange liquid across [multiple joints](spillways.md). A [tipping pool](reservoir.md) draws a [neck over its edge](rim.md) before release. | The measured volume covers selected visible flows. Fine spray and mist are cosmetic. The detailed pool solver needs supported faces. It has finite tile, flight, crossing and lifetime limits. |
| 4. Resistance and balance | An interrupted [corrective stride](balance.md), [loaded hand on a moving cart](support.md) and [an impact through a pile](pile.md) continue into the next pose. A landing presses [both bodies](bearing.md), with [sustained weight](weight.md) and recovery. | Authored locomotion and supported poses remain responsible for recovery. Only nearby contacts receive the detailed pressure solve. There is no general full-body planner for every piece of furniture. |
| 5. Travelling force | [Five connected grids](joints.md) exchange pressure with the moving edges. A [second arm reaction](bilateral.md) can start before the first settles. [Separation](separation.md) preserves the existing motion across the handoff. | This is a 356-node deformation model on a rig. The surface, bone and internal bodies still have distinct solvers. |
| 6. Distinct materials and events | [Heat, energy and vehicle contact](identity.md) leave different persistent changes. [Heat on a torn surface](heat.md) changes the next release. A loose chip in the [finish](finish.md) lifts away from the panel and exposes a steel rim. | Material profiles drive the response. The detailed interactions vary by family and supported mesh. Heat on a fallen piece cannot light the environment. |
| 7. Environmental transfer | [Doors, wheels and debris](transfer.md) pick up finite marks. [Wheel spray](sling.md), [sliding bodies](drag.md), [carried drops](carried.md) and [squeezed strands](squeeze.md) connect the motion to the next surface. | Very fast crossings can miss. Only selected contacts are checked per frame. A narrow hole in a concave floor can fall between the stroke probes. |
| 8. First person | [Liquid](firstPerson.md) travels across joined glove and equipment triangles and can escape back to the world. [Hard fragments](deflect.md) can glance off the moving hands in view. | The nearest returns get the detailed tests. After a glancing contact, the GPU animates the chip along a predicted path. |
| 9. Audio | [Impact and landing layers](sound.md) use wear, wetness and contact. [Reflections](echo.md) respond to actual surfaces. [Foley variation](foley.md) uses separate random draws where it used to perturb simulation. | The voice limit still applies. Reflections are a small set of local paths. The demonstration film mixes in synchronized game samples on silent diagnostic takes. |
| 10. Corpse continuity | [Dormant bodies](aging.md) regain their pose, stains, folded edges and age as the player returns. A moving board can wake one. [Older slits](history.md) and [older round openings](punctures.md) survive turnover in the 32 live slots. | A shared budget can keep ten old slits and four old round openings together, or up to 64 old round openings from 96 wear records when no slits compete for space. Small details can retire. Distant bodies sleep and eventual eviction still exists. |
| 11. Unusual combinations | A [loose plate](emergent.md) can catch on the wearer, release and hit someone else. A [fold can catch a boot](hem.md). A [splinter](catch.md) can roll around a moving toe. Weight, heat or a second contact can interrupt several of these sequences. | Each effect runs within an explicit budget. Many of the clearest close-ups use staged starting conditions. These tests show which outcomes can occur. Encounter frequency is unmeasured. |

## How the systems meet

The same contact is located in the current pose, stored in material coordinates and restored through the joint transforms. The two scales of deformation run at 120 Hz. In a [controlled impulse](joints.md), peak displacement occurred at 17 ms at the contact, 42 ms at the near shoulder, 75 ms at the next arm row and 83 ms at the other shoulder. The [elastic pass](elastic.md) keeps the result while reusing joint transforms within a step.

A [three-surface spill](spillways.md) transferred the original 1.53 units through 28 seam exchanges and 13 flights. In the [drawer take](rim.md), 19 drops moved 1.67980 units onto the lower shelf. The tipped face retained 0.33839. Every booked drop had one landing. A separate [slide](drag.md) turned 55 degrees and left no wake through 43 unsupported steps.

After 18,000 simulated ticks, a [return to an old body](aging.md) restored all 27,037 occupied stain locations and 99.81% of their coverage in the test. Reopening the dry site and striking it again while fresh produced two different responses.

## Protection for existing scenes

The [execution sweep](finishers.md) across 53 scenes, with three repeated at both 30 and 120 Hz, produced 59 matched pairs. It checked 10,078 samples on each setting. The kill, player position, aim, input locks and release tick matched. [Aerial landings](continuity.md) received a separate seven-second campaign check. The camera's closest approach to the fallen actor improved from 2.3 cm to 62.3 cm in that scene.

At `096228855`, the latest material changes went through another 1,246 samples on each setting at 60 Hz. The set covered the three katana sequences, Reaper, Saltire, Ram and Twist. The results again matched on the kill, active poses, player position and returning control one tick after the lock. The maximum difference in camera shake was 1.50° in these seven replays. The earlier sweep also found small changes in wrist and victim motion. Some sleeve and body overlap warnings persisted with both settings. Separate Low replays check the [equipment](gearwarm.md#low-on-the-december-16-checkpoint) and [droplet](cold.md#returning-droplets-on-low) timing changes.

The [network replay](cooperative.md) also checked a second impact on a rolling character. The [Office co-op run](sync.md) reduced white glare over the targeted area, but effects arriving over a network can still differ in their timing. The [campaign runs](play.md) and [Bank Run correction](continuity.md) exercise specific approaches and casts.

## Timing on the test machine

The table measures a production bundle in Chromium with an RTX 4090 on Linux. Each timing row combines three launches using a 1152 × 648 viewport with dynamic resolution disabled. The simulation stepped at 60 Hz. Measurements include an intentionally blocking one-pixel read after drawing. The game used the Range with an invulnerable player and stationary targets. Use these measurements to compare work between builds on this machine. They don't predict display rate, battery life or MacBook Air performance.

* In **Range**, simulated fire input produced three contacts on ticks 0, 7 and 13 in each launch. Samples cover 216 ticks after 24 lead-in ticks. The table counts only the nine contact frames.
* In **Crowd**, a test directly applied a contact to all nine nearby characters every six ticks. That amounts to 324 contacts per launch. The detailed solver stayed within six live characters. This is a deliberate stress test.
* The development baseline was `a9097eb55`. Ultra ran at 1152 × 648. Low ran at 768 × 432. The column showing long frames counts contact frames over 16.7 ms.

| Preset and scenario | Build | Contact median | Contact p95 | Long frames |
| --- | --- | ---: | ---: | ---: |
| Ultra, Range | Baseline | 22.9 ms | 31.8 ms | 6 / 9 |
| Ultra, Range | `096228855` | 16.2 ms | 31.6 ms | 3 / 9 |
| Ultra, Crowd | Baseline | 21.4 ms | 32.7 ms | 74 / 108 |
| Ultra, Crowd | `096228855` | 13.0 ms | 19.6 ms | 16 / 108 |
| Low, Range | Baseline | 21.7 ms | 31.9 ms | 6 / 9 |
| Low, Range | `096228855` | 24.5 ms | 29.3 ms | 6 / 9 |
| Low, Crowd | Baseline | 20.75 ms | 32.1 ms | 73 / 108 |
| Low, Crowd | `096228855` | 14.95 ms | 22.5 ms | 44 / 108 |

Across **all** Ultra Crowd frames the median rose from 5.55 to 6.40 ms, while p95 fell from 25.5 to 15.2 ms. The added detail has a cost between contacts. With `gore6=0` the Ultra Crowd contact median was 12.3 ms and p95 was 18.0 ms. Common optimizations also benefit that setting. Compare actual commits for an earlier build.

First contact still exceeded the 60 Hz budget. On Ultra the first three trials took 30.3, 31.4 and 31.6 ms. The following two contacts took 11.8–12.7 and 15.9–16.2 ms. A frame with an immediate response can still take too long to present.

## Low after the two shader changes

[Wet plate preparation](gearwarm.md#low-on-the-december-16-checkpoint) took a large startup cost out of open-ended executions. In the live Low pair, the split contact fell from 304.1 to 40.4 ms and head removal from 178.0 to 20.2 ms. The split still took 36.5 ms of game updates. In a separate fixed-clock pair a blocking read before input cost 192.4 ms. Both results matter to a player who starts immediately.

On the Range, the remaining pause came when a first-person [return droplet](cold.md#returning-droplets-on-low) appeared on the third contact. These are three fresh launches of `1c87ec6ec` per setting, with the regular driver cache and the same Range protocol as above. The only change is `warm6`.

| Low at 768 × 432 | First hit | Second hit | Third hit | Draw submission on third hit |
| --- | ---: | ---: | ---: | ---: |
| `warm6=0` | 28.3, 29.0, 32.7 | 11.0, 11.5, 15.4 | 24.1, 24.4, 27.3 | 10.1, 10.5, 11.5 |
| Default | 31.2, 29.1, 28.9 | 13.2, 11.3, 11.7 | 17.6, 15.8, 15.5 | 2.1, 2.6, 2.1 |

The third hit improved in every pair. Four of nine contact frames still exceeded 16.7 ms. Health, contact ticks and occupied slots matched. Background activity in these timing runs could change random draw counts, triangle counts and cosmetic effects. The separate frozen colour check waits for pending characters and validates identical starts.

In six individual launches per setting, the Low Crowd result moved the other way. Contact median was 14.1 ms with the change and 12.1 ms without. There were 57 versus 25 long frames out of 216. GPU clock samples in the second group ranged from a median of 345 MHz to 2,520 MHz between launches. The median wait on the blocking read differed by almost 2 ms in the overall sample.

A separate test ran two copies of the production game in one isolated browser, using its existing fallback for browsers without Web Locks. The recorder alternated the two simulations each tick, reversing which game started first on the next launch. Health, slot counts, active characters and contact ticks matched throughout. At the higher clock both sides had 1.5–1.6 ms median waits. At the lower clocks both had 7.35–7.5 ms waits.

| Matched Low Crowd runs | Default contact median | With `warm6=0` |
| --- | ---: | ---: |
| First pair, median 2,520 MHz | 11.00 ms | 11.75 ms |
| Second pair, 285 MHz | 17.95 ms | 17.85 ms |
| Third pair, 270 MHz | 17.75 ms | 18.15 ms |
| Fourth pair, 2,520 MHz | 12.30 ms | 11.95 ms |

The matched runs had 65 versus 66 long contact frames out of 144, with median time through submission of 10.50 and 10.55 ms. The two-copy test adds overhead. It gives no clear evidence that moving this shader link changes steady crowd cost. The measurable gain was at first use of the droplets.

## Coverage and rollback

The [original public checkpoint](../gore5/checkpoint.md) is `27a495083`. This development branch started from `14494cf99`, which combines the prior development checkpoint `1abca0da6` with the public diagnostics in `4f9889a0a`. The December 16 code through `1c87ec6ec` is on `feat/gore6-1216`. The public branch was left at `4f9889a0a`.

Use `?gore6=0` or append `&gore6=0` to a scene URL for the preceding effects with common fixes in place. Individual [flags](../../../src/core/gore6.ts) isolate one subsystem. For instance, `recut6=0` keeps an already lifted piece whole, `rim6=0` removes the neck under the lip, and `warm6=0` and `gearWarm6=0` leave the corresponding programs to first use. Use the historical revisions for exact source rollback.

The production demo build and its asset checks passed. The default and `gore6=0` settings each registered three contacts in the Range smoke test with no GL errors or lost contexts. The complete suite passed 11,390 tests across 863 files, with 11 skips and one outstanding test marked to do. The demo configuration passed 283 additional checks in seven files. The [Low Range colour replay](cold.md#returning-droplets-on-low) matched all 74 frames and 449 sound requests.

## What is still open

1. **A first encounter on real hardware.** Check the first close contact, the first split, a prolonged crowd fight and the return to its aftermath on a MacBook Air. A Linux run at the same resolution cannot establish the cost on Apple hardware.
2. **Continuity under heavy reuse.** Very old openings compete for texture space. A curved patch can part a second time under load, but that particular piece cannot keep dividing. An arbitrary cut across multiple bones would require new topology and collision support.
3. **Transfer between more objects.** Close sheets, some moving supports and selected contacts exchange bounded amounts. A thin or fast contact can still miss. The detailed flow is local, and some background spray has no simulated volume.
4. **Crowd recovery and network play.** Examine repeated interruptions in moving crowds and long two-player sessions at real network delays. The controlled host and guest examples do not establish full-match stability or frequency of rare combinations.

The handoff includes the 108-second after-only film, a shot list, rerunnable capture scripts and the measured traces. The clips include controlled close-ups, slowed moments and unmodified player views. They illustrate individual development checkpoints. The last two Low changes affect timing and are covered by their separate comparisons.
