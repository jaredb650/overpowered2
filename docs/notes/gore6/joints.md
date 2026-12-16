# A contact travels through an intact joint

A material impulse can now leave its wound, cross the shoulder and move the sleeve of the same character. Pressure also travels back from an arm or leg into the torso. A returning load moves the detailed edge while it is still open. The previous development pass simulated up to two regions independently.

![Trooper chest contact on the left. On the right, pixels affected by moving the adjoining arm at 108 ms, shown in grayscale at six times their actual brightness difference.](shoulder.webp)

## What moves

A fitted link interpolates the torso displacement and velocity under each of nine points at the root of a limb. Each link rotates the reaction between the current bone frames, with equal and opposite momentum in the two frames. The link acts on motion relative to the rig. Turning a stationary character cannot feed energy into it. Five points on the deeper disk of each moving opening exchange load with the underlying volume. Broken spokes stop carrying that load.

The solver uses the same 120 Hz clock for both scales. It advances to a new contact before changing the strength, position or visibility of the previous sites. The first contact admits five grids of 356 nodes in total. Only moving regions run the volume solve or write their upload. The bone texture stays the same size. A separated part can now carry pressure without a wound site of its own, even if the cut happens before the next draw. Repair reconnects an absent row at rest and retains its wear.

## Measured in the range

The first of six contacts in [the test scene](../../../tools/scripts/gore6-material.mjs) is a single heavy surface contact on a Trooper in a held pose. It uses a measured surface sample, with no weapon, scoring, spray or body animation. The values below are peak simulated node offsets before the shader attenuates motion on hard surfaces. The first event registered exactly one site.

| Location | Maximum | Time of peak |
| --- | ---: | ---: |
| Contact row | 11.12 mm | 17 ms |
| Near shoulder | 2.07 mm | 42 ms |
| Next arm row | 0.90 mm | 75 ms |
| Other shoulder | 0.27 mm | 83 ms |

At 108 ms, omitting only the adjoining arm movement changed 9,578 pixels by more than 10 levels in at least one 8-bit channel at 1152 × 648. Restoring the arm changed zero pixels above that threshold from the original. The first frame of contact has some redraw noise, so the image uses the later frame. The saved comparison movie plays the previous checkpoint on the left and the connected version on the right at one eighth speed. That movie includes a stronger initial load for broad impacts. The still isolates only the motion of the arm.

Run the script with MATERIAL_PAIR=1 to collect lossless controls, or MATERIAL_ALL=1 for the movie frames. Use ?map=range&tissue6=0 for the previous response. The focused tests check the reaction in a twisted pose, a broken attachment, no extra wound, a cut between draws, repair, retirement, a short bake, and replay at 30, 60 and 120 Hz. The character and cavitation suites passed 333 tests.

This is a short material response around a moving rig. It decays after 320 ms. Other systems handle full-body movement, loose material and longer-lived damage. The held-pose recording cannot establish their quality during play.
