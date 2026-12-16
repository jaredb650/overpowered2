# Contact before a liquid sheet breaks

One normal player input in the Range sends a still-connected tip onto the adjacent Trooper's upper arm on tick 15. At 60 Hz it reaches the floor on tick 43. With `curtain6=0`, the arm stays clear and a loose drop reaches the hip on tick 28. Both runs keep the receiver at 70 health with zero wounds. All 100 samples match for character positions, camera and the sequence of 901 shared random calls and their call sites.

![Matched frames of a sleeve catch, the stretched tip on a thigh, then a trail moving with the leg](curtain.webp)

Left is `curtain6=0`. Right is enabled. Each row uses the same pose and camera. The first row is tick 20 of the isolated sleeve run. The next two show ticks 22 and 54 of the moving leg.

The 4.5 second local film at `tools/out/gore6-1216/curtain/curtain.mp4` opens in the player's view at 60 Hz. The side view repeats that input at 120 Hz. The last two shots release one measured sheet alongside a patrol. These close views play at 60 frames per second, half speed after setup. The higher rate changes which tips reach the moving pose.

## Following one tip

The [sheet](../../../src/fx/liquid.ts) checks the tip's last segment against a visible posed triangle. Two scenery checks cover that short step and the approach from the source. The tip flattens along the cloth and follows the struck joint for up to 75 ms. The adjoining film tears early. Other tips and the root keep their own motion and load. Pressure can shorten the hold.

On the moving leg at 120 Hz, the first catch follows the joint for nine samples over 36 cm. Of its 0.49312 units, 0.10849 stays in the print, 0.13807 goes to wet contact and 0.24656 starts down the outfit. The [walker](../../../src/gore/surfaceBlood.ts) crosses 14 triangles, leaves on tick 88 and returns 0.20280 to the floor on 125. A second tip catches on 26. At 60 Hz one tip catches, crosses 11 triangles and lands on 51. A thin wall rejected all three proposed sheet contacts in a separate run. A loose drop caught later.

## Limits and checks

Quality 3 allows two of the three precise character checks and two of six scenery probes per frame for attached tips. Quality 2 shares one precise check and accepts a tip only with an empty flight bank. New catches stop at lower detail, under render starvation, during executions or across gaps over 62.5 ms. The current pose can miss fast crossings. The source exclusion can skip overlapping neighbours. The short pin uses one joint after contact. Rigid kit cannot take this pin.

Run the [Range fixture](../../../tools/scripts/gore6-curtain.mjs) with `tools/shot.mjs`, DPR 1, 1600 × 900 and wait 0. Use `INPUT=1 N=100 AUDIT=1` for the player or `HZ=120 N=144 AUDIT=1` for the leg. Compare fresh pages with and without `&curtain6=0`. The [tests](../../../src/fx/curtain.test.ts) also cover reuse, pressure and exhausted budgets.

In six real-clock 720p Linux runs, one launch every six ticks gave 440 pressure redirects per run. Median liquid update p95 was 0.50 ms both ways over three 300-frame samples per setting. Full frame p95 including GPU readback was 4.00 ms off and 4.20 ms on. Peak inventory error stayed below 1.2e-13. These shared-machine figures exclude co-op and other hardware.
