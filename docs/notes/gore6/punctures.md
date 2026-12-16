# Reopening an older hit

![A camera crossing the same marked chest. Three more contacts progressively open the recessed left patch.](punctures.webp)

All four marks in the first picture have survived another 32 surface hits, a switch to low detail, a pool reset and a restore. The left one has lost its original live slot. The next three contacts there use the same wear record, expose deeper layers and move the newly torn edges. The rest keep their old positions.

## What changes

After the 32 live slots fill, the skin, backing, interior and distant body can still draw up to 64 previously measured round openings from the 96 wear records. The close model fits a narrow open tube to ten points on the original skin. Its outside and inside use different interpolated bone weights. A missing root breaks the wall instead of spanning an unsupported gap. The tube shares the existing torn-surface draw. A second hit replaces it with the ordinary live response.

A [packed site](../../../src/characters/anatomy/punctureHistory.ts) needs two exact 24-bit integers, with position in 1.5 mm steps, an octahedral direction, radius in millimetres and reach in 8 mm steps. The [shared header](../../../src/characters/anatomy/cutHistory.ts) keeps the bounds and region offsets. Only a saturated book goes down this path. Detached pieces rebuild their own subset. Saves keep the authoritative wear data once.

## Limits

The ordinary 45-matrix rig has 36 texels free. Two hold the header and at least two remain for intersecting pressure planes. Each [old incision](history.md) takes three. With ten of them, four older round sites still fit. When space runs low, larger openings win and other supported sites retain their surface scars. A new distinct contact can displace an invisible site once the 96-site wear memory fills. Unmeasured, ambiguous, off-body and mixed-region sites do not get fitted sockets. Compacted or oversized rigs cannot borrow this space. Older openings approximate the original edge and direction. Live strands, recoil, the exact lobe pattern and family response are retired. A far batch uses coarser vertex samples.

## Range check

[The capture](../../../tools/scripts/gore6-punctures.mjs) holds the pose and samples the outermost bind triangles on both sides, then calls character wound handling. The 36 contacts are controlled inputs. One front hit stayed live, three front hits and one rear hit retired. The four sockets used 120 skinned vertices. At 1152 × 648 the old and new cases both issued 181 draws. Triangle counts were 115,328 and 115,378. The same counts returned after the restore. The camera pass adds three more hits. It is a material demonstration without enemy AI or collision targeting.

Run with the private Vite port and a disposable output directory. For the earlier flat-scar control, change `punctures6=1` to `punctures6=0`. Omit `FILM=1` for the single return and fixed views.

```sh
FILM=1 node tools/shot.mjs --port "$PORT" --url '/?map=range&noLamp=1&punctures6=1' \
  --w 1280 --h 720 --dpr 1 --quiet --timeout 420 \
  --script tools/scripts/gore6-punctures.mjs --out "$OUT/end.png"
npx vitest run --no-fs-module-cache src/characters/anatomy/{tears,cutHistory,punctureHistory}.test.ts
```
