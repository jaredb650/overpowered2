# Spatial damage memory

The old surface pass estimated wear from the 32 marks currently drawn. Recycling could make a site pristine again. With `anatomy4` enabled, each touched body stores up to 96 bind-space cells independently of those marks. Each cell remembers the first contact, its inward normal, bone, region, aperture, remaining cloth, skin, muscle and hard layer, and fracture progress. A narrow same-face search rejects nearby parallel sheets, opposite faces and unrelated regions. The centre stays fixed as contacts move. The original contact size and depth determine erosion, so enlarging an opening does not compound the next input.

A measured return to that opening can enlarge and deepen the fresh mark. Its shader slot carries the remaining material and tear stage. Recycling favours a developed opening over duplicate traces. A hidden cell can resume at its previous depth. When all 96 cells are occupied the shallowest hidden cell goes first. The search runs on contact, with no simulation tick or random draws. Snapshots add 64 bytes per cell, at most 6,144 bytes of packed data. Live JavaScript object overhead is additional.

## Evidence

The private Test Range check used skin rays on a posed Trooper. It replayed measured contacts through `Character.wound`, translated and rotated the body, switched to far detail and added another 36 measured contacts. A neighbouring point and the opposite face started independent openings. The resulting 39 cells occupied a 2,496-byte damage snapshot with 32 active marks. The restored cells matched every field. The developed opening moved from slot 3 to 0 and retained tear stage 3.

| Contact at the original site | Skin left | Muscle left | Hard layer left | Fracture |
| --- | ---: | ---: | ---: | ---: |
| First | 0.613 | 1 | 1 | 0 |
| Second | 0 | 0.843 | 1 | 0 |
| Fourth, including after restore | 0 | 0 | 0.877 | 0 |
| Fifth, copied onto the loose part | 0 | 0 | 0.593 | 0 |
| Sixth on the loose part | 0 | 0 | 0.309 | 0.314 |
| First after pool reset | 0.613 | 1 | 1 | 0 |

The hidden source remained at five contacts while the detached part changed. Restoring the cut body, reattaching its original chain and applying the sixth contact produced the same state independently. The browser reported no errors. The replay isolates state transfer from combat rolls. The handoff contains `tools/out/gore4-1213/anatomy/continuity.mjs` and `state.json`. Run through `tools/shot.mjs` on a private Test Range URL without an output image.

## Limits and controls

These layers are a presentation model. They do not change hit points, gameplay fractures, timing or promotion. Capsule estimates keep separate history and their existing merge behaviour. Elongated and cranial marks keep their authored shapes. Paint, dents and scorch alone remove no material. Only eligible torn openings receive the extra fitted material. A distant bake still uses the existing coarse surface representation. Detached copies inherit the whole book and their own mesh determines what can be seen. The disabled comparison uses `?anatomy4=0` or the master `?gore4=0`.

The following five suites passed 42 tests, including disabled behaviour, independent copies, over-capacity reuse and a return after the original slot had disappeared.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/anatomy/damageMemory.test.ts src/characters/anatomy/wounds.test.ts src/characters/surfaceWounds.test.ts src/characters/anatomy/tears.test.ts src/gore/surface.test.ts
```

## What lies beneath the opening

![Top row previous, bottom row new, at one, two, three, four, six and eight contacts](layers.webp)

In [the repeatable range test](../../../tools/scripts/gore4-strata.mjs), the first contact comes from gameplay. The fixture raises health and replays a measured surface point for the later contacts. Run with `?map=range&gore3=1&gore4=0` and again with `gore4=1` at 1200 × 900. The previous opening darkened and reached a similar outline on the last three frames. In the new one, narrow bundles give way and reveal the existing rib mesh. It stays intact until the hard layer breaks. Observe the shortening rib on the last two frames. The sleeve case uses game input throughout.

The skinned edge, inner flaps, connective strands and muscle bands use the same near draw. A small spring per opening carries the free ends along when the body changes velocity. Repeated hits reset the impulse but retain the previous displacement. A new opening on the other side has independent motion. Teleports and long gaps drop the inherited velocity. The highest detail fits six openings. At the next level the material loss still cuts an irregular path through the interior using spare texels in the same bone texture. Distant bodies keep their existing cheaper treatment.

This is spatial material loss on a skinned mesh. The skeleton and organ meshes are cut visually where the opening intersects them. These cuts do not change joint constraints, calculate organ function or add physical collision surfaces. The strips use shared inertia and can intersect clothing on tight bends. Existing scripted cuts, burns and large openings take precedence. A purely cosmetic crater no longer erases the bone early inside a developing tear. Gameplay damage remains with the existing damage model.

## Continuity on a moving target

![The same opening after the third, fourth, sixth and eighth contacts](lining.webp)

These are four crops from the follow camera. One 70 HP Trooper falls at contact three. Physics and body effects advance five simulated minutes before contact four. An intact bundle has two fixed ends and a mobile centre. With further damage it frays into two loose ends, then disappears. A corrugated wall recedes around the opening while its core stays open. Both use the existing skinned mesh and material. The bridges are small spring-driven strips, with no separate physics bodies. Their fracture follows the site's remaining strength. The brighter marks at left are new sites reached as the body turned.

A test of forcing the highest-detail interior whenever muscle was depleted took the same character from 35,460 to 97,587 indices with little change inside the opening. The previous distance and detail selector remains in use.
