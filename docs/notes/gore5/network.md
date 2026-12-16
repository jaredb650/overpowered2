# Load moving across a group of wounds

The paired solver from the public build resumed the nearest edge on each contact. A third site could evict the first one even when all three were still moving. This pass keeps four moving sites per character. It reuses the same signed volumes, constraints and break masks.

The new strike reserves its shortest connected paths first. Distance, region, skin orientation, surface depth and the local bone all matter. An intervening opening blocks a shortcut across it. Each layer has its own broken sectors. Half of a broken strip cannot pull its other end through empty space. Contact can split the direct neighbour. Later substeps transmit motion without awarding more hits, increasing wear or tearing the next opening for free.

Four sites give up to 72 nodes and 96 tetrahedra on an active body. They sleep after 390 ms. The vertex shader reads a packed prefix of the existing bone texture and stops at its first empty element. At overlapping sites the moving parts have more influence than the stationary ones. Retiring a character clears its uploaded offsets. A later strike during the settling window can catch the motion up without replaying the hit.

## Reproduce

Run `tools/scripts/gore5-sheet.mjs` through `tools/shot.mjs` on the range. Use `?map=range&tissue5=0` for the paired version. Set `SHEET_ALL=1` to save every frame. The driver uses four measured Trooper surface samples with a fixed pose and camera. It bypasses aim, score, sound and spray so the moving edge stays visible.

After the fourth contact both releases drew 176 calls and 120,108 triangles in that view. The public release had two moving centres and the development version had four. After allowing the four sites to settle, striking the left one again produced the following centre displacements in the local inward direction. These are simulated millimetres before the shader applies clothing and falloff.

| Elapsed | First | Second | Third | Fourth |
| --- | ---: | ---: | ---: | ---: |
| 0 ms | 10.501 | 0.625 | 0 | 0 |
| 8.3 ms | 9.153 | 1.324 | 0.085 | 0 |
| 16.7 ms | 6.547 | 1.741 | 0.241 | 0.011 |
| 25 ms | 4.099 | 1.791 | 0.397 | 0.042 |

The last motion is subtle. The larger visible differences are where several moving sites overlap and where a returning hit meets an edge still in motion. The solver remains local. There is no continuous tetrahedral mesh through the entire character. Pose changes, joint reactions and persistent damage continue to use their existing representations.
