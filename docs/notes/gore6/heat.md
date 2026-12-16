# Heat after a tear

An opened sleeve keeps the heat where it was touched. The thin end contracts and rolls up, one fastening can give way, and the other can keep following the arm. A second shock can free a scorched plate that held through the first one. The plate keeps its dimensions. Each falling piece takes its own glow, permanent stain and remaining moisture with it.

![A rigid panel through two shocks, then a sleeve from first cut through cooling on the floor](heat.webp)

## Following the material

The fitted [outfit strips](fabric.md) read the burn front at their two fastenings in the character's original coordinates. They also read the same local holes and specks that open the skin. A hit with heat or energy tests the current positions of the folded rows. The owner, its generation and bone have to match. When a branch separates, the fit follows that branch. Once the fastening gives way, heat from the old attachment stops.

Ten samples share the strip's existing 120 Hz clock. Each carries a brief flash, a slower ember and permanent damage. That damage reduces the grip left after previous impacts. Long threads shorten under heat. The diagonal links follow the new length and the original width so a landed corner stays put. Up to eight tapered tips per side follow the clipped perimeter in the same draw. Atlas corners retain their UVs, normals and two material bits. A [lifted section](islands.md) uses seven samples shared across its sectors. Heat shortens the lives of its two attachments while the backing still resists collapse.

A fully dried side leaves no wet mark. Its damp neighbour can still spend its share at landing. On medium or higher quality, a supported piece within 41 mm of the floor can pick up heat from an active world fire. This reuses the support plane, with at most one fire lookup across the whole field per update and a 0.2 second interval per side. The piece never writes heat back to the world.

## What to inspect

The local film `tools/out/gore6-1216/heat/heat.mp4` plays two [Range takes](../../../tools/scripts/gore6-heat.mjs) at half speed. The camera holds on a posed Trooper with a controlled cut at tick 8 and a fit at 9. The game handles the fire and shock contacts. The close sleeve shot drives the body's burn, ember and opening values on a fixed ramp to isolate the material response.

* The rigid panel has 90 clipped corners. It takes shocks at ticks 49 and 115. One side releases at 145, the last electrical glow ends at 182 and the other side stays attached. In the fixed camera pair with heat disabled, the contacts remove both sides at 49 and 115. All 15 intercepted random calls match.
* The sleeve starts at film frame 207. Its 119 clipped corners move with the cloth. After fire at tick 49 the two sides release at 61 and 122. The camera follows the last one down. Both are dark by tick 293.
* A separate floor probe places a game fire cell under the settled cloth at tick 242 and extinguishes it at 335. Eight grid reads warm both pieces. The last glow ends at tick 459. The tracked corner stays within 0.15 mm of its final position from tick 300 onward. The probe advances the material field with the world held still.

The paired live run uses a moving actor, the full game update at 60 Hz, a controlled opening and a real burn status. With `heat6=0` both sides leave at tick 49. Enabled, they release at 50 and 51. Across 161 frames, health, actor root, camera, burn, wound counts, all 1,224 recorded random call stacks and 1,229 advances of the seeded generator match. The generator also counts calls through references held before the audit. Material hit and update methods consume zero draws. Loading character textures during capture can shift the seed. The paired probes wait for those loads before reseeding. Their fixed-pose sleeve release is four ticks earlier than the second release in the film.

## Cost and limits

Three paired local Chromium runs per configuration measured CPU time in the material hit and update calls. The table pools 591 samples per row from ticks 50 through 246. Each actor had one sleeve. The four-actor probe heated all four on the same tick.

| Fitted sleeves | Heat | Mean ms per step | 95th percentile ms | Mean first fire tick ms |
| --- | --- | ---: | ---: | ---: |
| 1 | Off | 0.046 | 0.1 | 0.33 |
| 1 | On | 0.099 | 0.2 | 0.73 |
| 4 | Off | 0.103 | 0.3 | 0.60 |
| 4 | On | 0.262 | 0.5 | 1.40 |

The timer resolved 0.1 ms. Initial fitting took up to 3.9 ms. These figures exclude rendering, shader compilation and the rest of the game. M1 Air performance remains unmeasured. All six pairs matched their seeded counters.

Thermal history is allocated on first exposure inside the existing limits of four strips and two lifted sections. It adds no body, hit shape, material draw or network message. Loose pieces last only as long as their local field entries. The sampler approximates the fire front at a few points. A direct contact still needs a valid surface event on the matching bone. There is no separate target for a flying piece. Execution contacts follow the existing exclusion. `heat6=0`, `identity6=0` and the previous fire and layer opt-outs retain the original treatment. Fabric, lifted sections and wet transfer retain their respective switches.

For a local check, use `tools/scripts/gore6-heat.mjs` with the Range on a private port. The sleeve shot uses `bone=5&x=0.29&y=1.25&z=0.09&skin=0.045&fov=15&up=0.133&yaw=1.04&orbit=-0.48&offset=-0.036&track=1`. Use `heatTake=arc&again=115&second=-0.032&fov=14&up=0.217&yaw=-0.96&orbit=1.32` for the panel. Add `bake=302` to export individual ticks and a JSON log, `floor=1&bake=498` for the floor, or `heatTake=live&audit=1&bake=161` for the game loop. Timing used `tools/shot.mjs` with the sleeve settings, `fixed=1&profile=1&bake=332&stride=20` and optionally `stress=1`.
