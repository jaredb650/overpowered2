# Motion at the torn edge

The earlier fitted mesh already had a pleated wall, folded skin, muscle bands, thin bridges and cloth. All the free tissue tips shared a spring. With `tissue4` enabled, [each strip](../../../src/characters/anatomy/fibreMotion.ts) now follows a short chain of sections. The roots keep their fitted bone weights. The sides and normals turn with the bend, including the threads attached to a fold. The cloth still uses its own grid.

The outer and deep bits of the site's damage record determine which sectors can open. A surviving bridge holds both ends. When it parts, each half inherits the displacement and velocity of the corresponding half of the bridge. A new break at a neighbouring site can pull on just one fold. Deeper loss shortens the remaining material, then removes it. The fitted wall stays around the open core.

## Measured motion

The [flat-surface test](../../../src/characters/anatomy/strata.test.ts) applies two contacts to the same site. The table tracks one free vertex on each of three folds in the actual mesh. Values are millimetres from each vertex's fitted rest position, sampled at 60 Hz. The first visible update includes the existing nominal 1/60-second starting step. Negative vertical displacement is down.

| Time from first update | Left fold X | Right fold X | Left fold Y | Middle fold Y | Right fold Y |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0 ms | −4.6 | 7.1 | −1.6 | −5.8 | 0.7 |
| 17 ms | −4.3 | 7.3 | −4.9 | −6.3 | −2.2 |
| 33 ms | −3.4 | 7.0 | −9.4 | −8.2 | −6.4 |
| 67 ms | 0.7 | 4.3 | −18.4 | −9.9 | −16.9 |
| 100 ms | 5.8 | −3.5 | −16.9 | −9.8 | −19.6 |

With `tissue4=0`, the two outer tips had the same initial X displacement. The new tips separated by 11.8 mm, then swung back under gravity. A first pass let a short section stretch by 84% during a fast turn. A final pass from root to tip limited that extension to 9% in the 120-frame tumble. Common samples of the stationary contact at 30, 60 and 120 Hz agreed within 0.03 mm.

## Persistence and cost

The solver matches the actual damage cell and the strip's place in the original pattern. Rebuilding the mesh between draws keeps the bend immediately. Another contact can enlarge the opening while it is moving. A detached or restored copy starts with the same damage and fresh velocities. Motion responds to changes in both the translation and rotation of the supporting bone. A gap of 120 ms or a jump over 60 cm clears inherited motion. A quiet strip stops integrating after 1.15 seconds and wakes on movement or another load.

The existing six close openings share one skinned draw. Per opening the upper bound for these strips is 20 rim folds, four inner folds, 18 band ends and six fascia ends. The chains have at most 220 sections in total per opening. Each update takes at most eight substeps of up to 1/120 second. The solver reuses surviving sections, keeps a rest copy of the normals and positions, and adds no mesh attributes, gameplay random draws or collisions. Middle and distant detail skip the chains.

The constraints model a centreline with stiff cross-sections. Wide edges can intersect on tight bends and the chains do not collide with nearby objects. These measurements cover CPU mesh data on a posed bone. They do not measure GPU time or camera visibility. The tests also check same-tick refits, an interrupted opening, a newly severed support, an adopted copy, sleep and wake, and the disabled comparison.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/anatomy/strata.test.ts src/characters/anatomy/tears.test.ts
```
