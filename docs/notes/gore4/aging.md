# Five minutes later

![The same body after a second contact. In the earlier version on the left the old marks below the vest brighten too. On the right fresh colour stays at the reopened site.](aging.webp)

The existing material already darkened a resting body in six steps. Baking stopped that clock. A later hit reset the entire skin, and moving the body could start another death pool. The new clock starts on first rest and survives subsequent holds, throws, sleep and restoration. The physics timer still restarts on wake. A body at four of the six drying steps stops supplying broad smears, landing splashes and new death pools. A dry glove can still pick up fresh material from elsewhere.

New damage can still open the old surface. On skin that has started to dry, up to four recent openings retain their own facing, region, centre, radius and expiry time. The film spreads along the weave for 0.85 s, then recedes from the edges as it dries between 8 and 34 s. A repeat refreshes only a nearby site on the same side. The latest disturbance can also release two drops in eight seconds from the moving point on its bone. A detached bone stops that source. The existing local wound and drop systems still contribute their own traces.

## Range check

The fixture drops a Trooper onto the Test Range, places three precise contacts through the corpse damage path and waits for sleep. It explicitly requests a bake, then advances 18,000 physics and gore ticks at 60 Hz. The same fixed chain stays in the batch for 300 s. A ray restores the character. A second ray finds the first opening on its shifted surface. The original contacts went from one each to two, one and one. Damage memory at the first site rose from 0.995 to 1.990. The hit woke the body at once and the global skin dryness stayed at 1.

At 900 ms the same pose was rendered with the four local clocks present and then cleared. Counts below use the 1,000 × 720 framebuffer, a projected 9 cm radius around contact and at least five levels of change in one RGB channel. The unaltered repeat measures variation between draws. The whole-body comparison changes the global dry value at that same pose.

| Draw or control | Inside | Outside |
| --- | ---: | ---: |
| Local film | 10,145 | 23 |
| Unaltered repeat | 224 | 25 |
| Whole-body refresh | 14,905 | 15,855 |
| Local film with identity disabled | 10,152 | 28 |
| Passive wake without another hit | 5 | 20 |
| One second baked, still fresh | 32 | 22 |
| Drying disabled | 38 | 36 |
| Earlier behavior with aging disabled | 28 | 18 |

The first bake changed 1,389 colour bytes and 839 roughness bytes on the model. A second bake while the local sheen was active preserved all 144 bytes of its film record and all three contact counts. The body moved 32 cm after a throw and the new moving source released one drop. No such release came from the passive control. Landing events reported dry on the old body and wet on the fresh control. Once settled again, the openings remained and the temporary film expired.

The private handoff in `tools/out/gore4-1213/aging/` includes `return.mp4`, the two stills, matched diagnostic draws and six traces. The split-screen clip holds both sides near for the first 100 s, then baked for 200 s so the legacy body also starts the return dry. It uses two 47-frame Studio takes at 32 ms intervals, with a short still at either end. The separate diagnostic run spends all five minutes baked. Both use a fixed overhead camera, a seeded test pose and the game's existing renderer. They omit the HUD and viewmodel. The comparison measures skin changes. The ordinary impact spray and floor shading can also differ. These are isolated simulation checks, unsuitable for estimating gameplay frame rates.

## Limits and reproduction

- The existing 32 × 32 bone texture gains nine used texels. Only snapshots with an active film need its 144-byte copy. The ordinary snapshot prefix is unchanged. Close and middle detail sample the clocks on dry wounded skin. A fifth distinct site replaces the oldest film. The underlying damage book is independent. The circular mask approximates elongated cuts, folds and closely spaced layers.
- A baked body still has coarse geometry. Its vertex stains change colour and roughness as they dry. The close sheen returns on restoration if still active. No individual blood atlas layer is retained by the batch. The spare normal byte records stain coverage. Vertex counts cost two bytes per slot, 464 bytes across 160 whole and 72 limb slots. Up to three whole slots are checked per update and four baked limbs can change per half second. No additional texture or draw is required.
- The moving source stores two vectors and four numbers on a disturbed body. It uses the existing shared drop allowance of two per frame inside 9 m, or one inside 5 m at low quality or under load. A slow movement, a teleport or a distant observer can miss a release. There is no new gameplay event, network state or pose input.
- Use `aging4=0` for the previous treatment, `dryflesh=0` to suppress drying or `gore4=0` for the master control. The tests passed 155 cases in 11 suites. The six range traces and both Studio captures reported no browser errors.

Run from the feature checkout with the private range already running. Set `STUDIO` to the checkout containing the animation tools and use a fresh output path per take. The control URLs add `aging4=0`, `young=1`, `passive=1`, `identity4=0` or `dryflesh=0`.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/{aging,cavitation,fire,damageFamily,mess,castOff,surfaceBlood,wetContact,corpseArmor}.test.ts src/characters/{surfaceWounds,anatomy/strata}.test.ts
node "$STUDIO/tools/shot.mjs" --port 57641 --url '/?map=range&aging4=1' --wait 0 --w 1000 --h 720 \
  --script tools/scripts/gore4-aging.mjs --out "$OUT/trace/end.png"
npm --prefix "$STUDIO" run anim -- sheet --port 57641 --url '/?map=range&motion=1&aging4=1' \
  --script "$PWD/tools/scripts/gore4-aging.mjs" --frames 47 --every 32 --video --out "$OUT/film"
```
