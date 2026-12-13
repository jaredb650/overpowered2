# Material caught between two fitted ends

The game already mounted a torn surface on each side of a lost limb. [Wet threads](parting.md) drew between moving points for up to 390 ms. On a nearby ordinary limb separation, [three new bands](../../../src/gore/stumps/separation.ts) span the two fitted surfaces. Watch the broad strip narrow and part first, then the slimmer strips. Afterward, the ends recoil, hang and swing again when either owner moves.

## What drives the motion

[PartingFilm](../../../src/gore/partingFilm.ts) finds the two mounted meshes by the joint they belong to. Each band anchors to a fibre vertex on each mesh. A turn can stretch one edge before the joint centres move apart. The existing tear variant and fitted size determine the available stretch. The shader reads its grain from undeformed coordinates as the cross section narrows.

Two chains share a tip until their combined extension and accumulated wear exceed the band's limit. Only further extension under load adds wear. On release the two halves keep their velocities and recover their shorter lengths under the game's gravity. Each half then takes its orientation from its own moving end. If a part breaks up again, the matching fragment takes the anchor in world space, including before the first draw. Recycling it drops its end. The other side can keep moving.

The material has no authority over poses, impulses, contact times or network events. All points are local presentation state. A private generator supplies Three.js IDs on the first visible draw. The solver draws no gameplay randomness.

## What the tests measured

The [gameplay test](../../../src/gore/stumps/limbWiring.test.ts) uses a Trooper rig on the test dummy, the regular sever path, a real Rapier world and the normal gore update. These are mesh samples from one 60 Hz run. The number of open seams depends on how the two ends move.

| Elapsed | Open seams | What the geometry showed |
| --- | ---: | --- |
| 0 ms | 0 | Both fitted meshes mounted. No additional draw yet. |
| 17 ms | 1 | Two bands still connect the owners. |
| 33 ms | 2 | The longest band still connects them. |
| 50 ms | 3 | Three pairs of separate ends. |
| 67 and 100 ms | 3 | The ends follow the moving pieces independently. |
| 533 ms | 3 | Both sides still carry material after the liquid threads retire. |

The [controlled geometry tests](../../../src/gore/stumps/separation.test.ts) held a fitted elbow at 15.7 cm offset for a second with no tear. Six cycles back to 8.3 cm and out to the same offset failed one band. At 18 cm the shredded variant lost one band and the pulled variant retained all three at 30, 60 and 120 Hz. The tests also check same-tick transfers, repeated renders, switching owners, removal, sleep and wake, ledge support, quality fallback and global RNG parity.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/stumps/separation.test.ts src/gore/stumps/limbWiring.test.ts src/gore/stumps/limbs.test.ts src/gore/partingFilm.test.ts src/gore/pour.test.ts src/gore/spurt.test.ts
LOG=1 npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/stumps/limbWiring.test.ts --silent=false
```

## Limits

- Four simultaneous pairs share one mesh named `stump:separation`, up to 960 vertices and 1,536 triangles. Each pair uses 30 points and at most 12 substeps per update. After 1.6 seconds of stillness the solver and geometry uploads sleep until movement. A new contact can reclaim an older pair, preferring already separated material.
- New pairs require full detail within six metres. Separated ends retire individually beyond seven metres or when their owner disappears. A closed pair expires unseen after 390 ms. Low quality or render starvation retires the additional geometry. A sweep removes and disposes the batch.
- All moving remnants together share at most one 25 cm downward world query per game tick. Each end approximates support with a small patch. Movement invalidates its cache. Very fast crossings, sharp changes of slope, moving surfaces and contact with other characters can still clip. A single fast separation can pass more than one limit in one displayed frame.
- The existing eligibility rules skip executions, flurry cuts, seared cuts, machines and unfitted parts. Blade splits and organ links keep their existing wet threads. `parting4=0` disables both these bands and the earlier wet bridges. The new bands also follow the liquid and master switches.
