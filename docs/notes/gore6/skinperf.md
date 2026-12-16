# First contact after the face changes

On the Test Range the Trooper fell on step 13. On step 20 a query hit the exposed face behind the mask. The visor came off too, and a second query missed the new surface. Each change used to sort the same 12,954 triangles again. Both queries still finish on step 20.

## What now gets rebuilt

The [character library](../../../src/characters/CharacterLibrary.ts) identifies the capped sibling when it prepares a level of detail. The [surface query](../../../src/gore/surface.ts) can reuse a prepared triangle order, rest boxes and weights when a new surface keeps the same joints, weights and index. An appended index must match the entire original prefix. Preparation still runs at the usual time. No extra meshes are created.

A moved corner or an appended triangle invalidates its entire group of triangles led by one bone. The builder puts that group back in original index order before splitting it, so even equal distances resolve the same way. The first fit affected five triangles led by the chest as well as the head. It rebuilt 4,738 triangles. The second fit changed only the head and rebuilt 442. Unchanged body groups also survive the switch to a capped mesh. The full grouping pass remains available with `skinperf6=0`, `gore6=0` or a missing or incompatible reference.

The new lookup holds a weak reference per index. It cannot keep a discarded model or its groups alive. The final typed arrays have the same sizes. A temporary byte per vertex records movement on a changed fit. The separate temporary four-byte order per triangle is gone. Posed vertices, precise tests, mesh drawing, damage and random draws are unchanged.

## Measurements

Medians in milliseconds across six fresh launches per column in rotating order. The local minified builds differ in the two preparation files. The original uses those files from `ca2a0bf8d`. The other two use the current files, with reuse disabled or enabled. Linux Chromium ran the Range at 1152 × 648, DPR 1, quality 3 on an RTX 4090. These runs suppressed idle callbacks so the first contacts arrived ahead of background preparation.

| CPU calls or frame | Original | Reuse disabled | Current |
| --- | ---: | ---: | ---: |
| Two character queries on step 20 | 11.25 | 10.95 | 5.70 |
| Step 20 including draw and readback | 20.85 | 20.75 | 15.40 |
| First query with cap index | 3.55 | 3.95 | 2.25 |
| Repeat with the same cap index | 0.20 | 0.35 | 0.25 |

The first row times both precise character queries together. The frame includes a one-pixel GPU readback. A separate query after the sequence swaps in the ordinary 17,150-triangle cap index and restores the mesh immediately afterwards. It measures the first query on that index, without drawing or creating a new wound. With idle work enabled, three further runs per build measured 11.6 and 5.5 ms for the pair of face queries. These local samples measure one event.

## Checks

The [index audit](../../../tools/scripts/gore6-skinperf.mjs) compared all 57 baked character files including the militia. Across 171 plain levels of detail, 171 capped and 738 fitted variants, all 72,823,904 bytes of triangle order, bounds and weights matched the original build. The byte count sums comparisons, including shared arrays. Actual memory use depends on the loaded cast and the variants in use.

The 18 cold timing runs agreed on all character queries, hit steps, health, marks and level of detail. Random counts varied across launches even with one setting. A separate pair froze the loading clock before the first playable frame. All 74 full-frame RGBA hashes, hit records and per-frame random call counts matched between the original and current builds. The clock in this pair cannot measure performance. TypeScript and the 122 focused tests passed.

```sh
node --import tsx tools/scripts/gore6-skinperf.mjs ca2a0bf8d
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/{surface,raycast,ragdoll,sliceInsides,wounds}.test.ts src/characters/insideCap.test.ts
npx tsc --noEmit
```

The local handoff under `tools/out/gore6-1216/skinperf/` contains `probe.mjs`, `evidence.json` and `takes.json.gz`. Set `OP2_HANDOFF` to the absolute handoff root ending in `gore6-1216`, `PORT` to a private local server and `OUT` to a fresh scratch directory. Add `&skinperf6=0` for the comparison. Omit `NO_IDLE` for ordinary background work, or set `PIXELS=1` for the separate colour check.

```sh
NO_IDLE=1 node tools/shot.mjs --port "$PORT" --url "http://127.0.0.1:$PORT/?map=range" \
  --w 1152 --h 648 --dpr 1 --wait 0 --quiet --timeout 220 \
  --script "$OP2_HANDOFF/skinperf/probe.mjs" --out "$OUT/end.png"
```
