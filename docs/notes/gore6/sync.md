# A teammate’s light in the Office

The host is looking over a teammate’s shoulder. The teammate’s fitted lamp sits 2.91 m from the host’s eye and 1.89 m from the trooper’s chest. The original [close light correction](readability.md) used only the first distance. Muting just that lamp on the same pose brought the near-white share of the chest sample from 29.36% to zero.

![The top row shows the original beam and the bottom row shows the correction. Each pair shares the same pose. The teammate is visible on the left in the third pair.](sync.webp)

The [character shader](../../../src/render/materials/patch.ts) now applies the existing response to a close fitted beam on either screen. It takes full effect within 3 m of the lit surface and fades away by 5 m. The original eye-distance response still applies if stronger. Only the co-op light layout enables this extra check. The local torch, two wide lamps and three teammate slots give six spots. If that layout changes, revisit the shader guard and the [loopback test](../../../tools/scripts/gore6-sync.mjs). The wide Headlamp and the Sump helmet lamp still have separate responses. The sign behind the trooper still blooms.

| Same pose, 1280 × 720 | Original | Current |
| --- | ---: | ---: |
| Before contact | 29.80% | 2.61% |
| Thirteen frames after contact | 26.47% | 12.15% |
| Teammate on the left | 15.39% | 5.84% |
| Teammate on the right | 20.74% | 2.93% |
| Aimed away | 0% | 0% |
| Lamp 5.45 m from the contact | 2.77% | 2.77% |
| Lamp 1.23 m from the eye | 1.69% | 1.69% |

Each sample counts pixels with all three channels at least 230 in a 48 px radius around the chest, then the moving forearm mark. The host fired once. Both screens showed 55 HP and recorded the mark within 0.24 mm of each other in local coordinates. The sample can include the background. Fewer white pixels do not guarantee the mark is visible through a passing prop or effect.

The control hides a spare, dark light for a redraw at zero elapsed time. The five remaining spots include the teammate’s active 140 candela beam. The test restores the spare and draws again. Repeats differed by up to one white pixel in this run. With `sync6=0`, controls and six-spot draws differed by at most three white pixels. Draw calls and triangle totals matched within each pose. No packet, ownership or simulation code changed.

## Replay

Use a private loopback Vite server on `$PORT`. The [co-op kit](../../../tools/scripts/coop-kit.mjs) runs independent browser pages at live speed. Diagnostic redraws and optional lossless images stall the page, so these runs do not measure frame rate.

```sh
mkdir -p tools/out/.scratch
out=$(mktemp -d tools/out/.scratch/sync-XXXXXXXX)
for pass in on off; do
  disabled=''
  if [ "$pass" = off ]; then disabled=1; fi
  COOP_NET=loop SYNC_OFF="$disabled" SYNC_SAVE=1 node tools/shot.mjs --port "$PORT" \
    --url '/?net=loop' --script tools/scripts/gore6-sync.mjs \
    --out "$out/$pass/host.png" --timeout 320 --quiet
done
npx vitest run --no-fs-module-cache --maxWorkers=3 src/render src/contracts/headlamp.test.ts \
  src/net/world src/net/lobby.test.ts src/net/batch.test.ts src/net/loopback.test.ts src/enemies/damage.coop.test.ts
npm run typecheck
```

The private handoff in `tools/out/gore6-1216/sync/` includes both lighting runs, the [roll, delayed joint hit, late join and door checks](cooperative.md), and a guest-led Outpost segment with 115 ms lag and 20 ms jitter. In the rolling replay each screen received four wounds and agreed on health. The first leg impact produced one local site on the host and two on the guest. This left five and six sites respectively. The light correction does not synchronize secondary marks.
