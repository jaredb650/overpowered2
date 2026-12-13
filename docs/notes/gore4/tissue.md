# A deformable patch under a contact

The nearest detailed body can carry two live patches. Each patch has two rings with eight spokes each, two centres and 24 tetrahedra. Rest positions follow the pose. The tip of the load moves first. Elastic links, inertia and constraints on signed volume pull the rim and backing along. Each disk can lose individual spokes. The connected faces stop holding pressure where they part. The fitted wall pulls back on those spokes, and the same breaks widen the skin cut and the opening through muscle independently.

A contact tests strain after applying a prescribed displacement to the rest shape of the remaining links. It accounts for the incoming tangent, how far the contact is off centre, existing wear and stable local variation. Using that trial state for failure keeps the result independent of render frequency. Successive loads during the same motion retain velocity. The 16 connectivity bits live with each original mark, including older hidden marks. Both snapshot and severed copies keep them. A transient velocity field expires instead of becoming part of the baked pose.

At close range, Verlet integration runs at 120 Hz for 390 ms with a ceiling of eight catch-up steps. The viewer's middle and distant levels retain the failure test without the moving volume. The two active patches fit after the persistent records in the same 32 × 32 skeletal texture. No additional draw or gameplay collider. An independent pair of surfaces can be in motion at once, and a third new contact replaces the older response.

A small frontal contact in the test moved the centre about 9 mm and the outer ring about 2 mm on its first frame. The ring continued inward as the centre returned. Reversing the direction of a repeated load changed the failed spokes. Checks cover 30 and 120 Hz playback, a mid-motion second load, distances, the older snapshot format, revisiting a saved and a detached copy, and 64 simultaneous contacts. Run the focused test in [tissueField.test.ts](../../../src/characters/anatomy/tissueField.test.ts).

This is a local game effect. It leaves the distant skeleton, actual collisions, authored separation paths, hit outcomes and multiplayer messages alone. It does not remesh the whole body or solve arbitrary cuts between volumes. Head sections have a separate fitted response. Region fallback marks with no measured surface have no local volume. Use `tissue4=0` for the earlier layered surfaces or `gore4=0` for the base comparison.

The surface shader can show an individual broken connection on the very first contact. The fitted wall still forms when contacts overlap. This keeps the first split from allocating a Three.js mesh inside a group of simultaneous impacts. Each mesh consumes random draws for its ID, which used to change where later contacts landed in the same frame.

## A sleeve under repeated load

![Close view of the same sleeve at one, two, three, four and five contacts](sleeve.webp)

The first contact was made in the range. For the remaining four, the fixture reapplied the measured contact to the same point on a posed character with increased health. These are material studies. The private comparison films use unchanged health and live inputs.

Two 3 × 5 strips appeared after the second contact on this sleeve. Each has three fitted roots. The weave moves with the material. The free grid responds to inertia and gravity with stretch, bend and shear constraints against the local attachment plane. Individual strips shrink on deeper failure. The fifth contact in this sequence left no intact backing to support either one. At a heated end the fibres curl, darken and recede. The hard chest panel in the separate test did not produce cloth.

The sleeve crosses an elbow. A nearby triangle can be mostly attached to the forearm, so a short distance in the rest pose can become a long streak when the arm bends. The skin cut, underlying aperture and fitted rim now account for changing joint weights. They still stretch with the limb. This is a local bind-space correction and a small cloth grid. There is no full garment collision mesh. A released strip disappears into the opening and does not become a separate object on the floor.

Use `garment4=0` to leave only the earlier frayed edges. The [garment check](../../../src/characters/anatomy/strata.test.ts) measures stationary roots, link limits, release and hard-panel exclusion. The [bent sleeve check](../../../src/characters/anatomy/tears.test.ts) measures the attachment boundary and clears it on reuse.

## Reading the six-contact film

On the private Films page choose **One patch, six contacts**. The upper image is the sleeve at the same game tick as the 18 points below. Each diagram shows one layer, with depth motion enlarged. A short orange stub has lost its connection to the centre. The percentages show material still present at that location. They are unrelated to player or enemy HP.

This take uses build ae16bca2c, raised health, a live first contact and five fixed samples of its surface point and direction. Each sample is 21 ticks after the preceding one. The film holds each of 127 game frames for four output frames at 30 fps. The initial material trial sets the breaks, then the moving points relax under the surviving constraints. Counts depend on where and how the first load lands.

| Contact | Outer links parted | Deep links parted | Skin left | Muscle left | Bone integrity |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 0 | 61% | 100% | 100% |
| 2 | 4 | 0 | 0% | 84% | 100% |
| 3 | 4 | 2 | 0% | 31% | 100% |
| 4 | 4 | 5 | 0% | 0% | 88% |
| 5 | 5 | 5 | 0% | 0% | 59% |
| 6 | 6 | 6 | 0% | 0% | 31% |

**Try in the lab** opens Fabric. Space produces the first contact. Each subsequent Space reapplies the recorded surface sample. Press F to inspect the same process on the chest. The lab shows the count of parted links. The two diagrams are a recording overlay and carry no game runtime cost.
