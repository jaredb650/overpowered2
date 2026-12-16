# A torn piece of the outfit

The thread or plate over an opening can stay attached to one side. A second contact can free that side while the other one is still swinging. Each fragment can land on a different surface and leave one small mark.

![The lifted fabric, each separate release and the path to the ground](fabric.webp)

## How it works

A nearby cut or enlarged opening queues one fit for the next game frame. The fitter clips the character’s outfit triangles in their original coordinates. Each corner keeps its own triangle’s UV, material and color. The backing, irregular free edge and a short lip attach to the same moving mesh. The fragments use their own source material, including a stain over the original atlas. A missing surface, unrelated joint, back face or near-empty fit produces no fragment.

The two leaves have four roots and 20 moving points. Links between the two release from the tip toward the body. The grip responds to surviving tension, repeated contacts and passing waves. The motion follows the current bone at 120 Hz and inherits its velocity on release. Ownership follows the actual body branch through separation. Per-leaf contacts support a moving receiver and release when the receiver goes away. The damp side can leave an impression at its first significant landing. The two marks share a fixed amount that shrinks with local drying and burning.

The original damage logic decides what opens. This effect has no hit shape, collision impulse back onto characters, gameplay random draw or extra body. It skips scripted execution contacts. Set `fabric6=0` to disable the strips. The existing skin, layer, distance, and graphics controls still apply.

## Verification

The local film `tools/out/gore6-1216/tissue/fabric.mp4` starts with actual Range input at 60 Hz. The following two shots use the [fixed pose](../../../tools/scripts/gore6-fabric.mjs), with the arms lowered and three direct surface contacts. The second camera follows the first loose side. These close views play the 120 Hz simulation at half speed. They expose the fold, both releases and the first landing.

The opening at step 8 fitted on step 9. The fitted source had 90 clipped corners and covered the whole requested patch. The leaves came off separately at steps 48 and 86, spent 0.065 each on steps 120 and 158 and stayed above the floor. The first fit took 2.6 ms in both local Chromium captures. This covers the CPU call only and does not measure frame time or shader compilation.

With `AUDIT=1`, the [input probe](../../../tools/scripts/gore6-head.mjs) records every random caller and counts work inside the fabric methods separately. Both paired 63-frame runs matched hit point, health, active regions and wound counts throughout. The forearm pair matched all 2,212 random calls. In the leg pair the fabric followed the detached piece, and the first 2,746 calls matched. The first difference was a pour splash versus a pool deposit. Final counts were 3,356 and 3,339. Every fabric method consumed zero gameplay random calls in all four captures. This does not establish deterministic replays for the rest of the game.

Tests exercise both material types from 20 through 120 Hz, partial interruption, a board above the floor, sleep, reuse, support motion, wet transfer, a travelling wave, mesh disposal, gates and the original UVs. The wider run passed 1,490 tests.

## Limits

One new fit per frame and at most four meshes on the highest setting, two on medium and one on the next setting. Lowest quality and a starved renderer suppress the detail. The nearest side uses a local tangent guard, floor probes and [up to four nearby body or gear contacts](hem.md). Crowded overlaps and thin vertical obstacles can still clip. The original wound and material loss stay with the body. The loose meshes are short-lived, local detail and are not saved as separate persistent objects.
