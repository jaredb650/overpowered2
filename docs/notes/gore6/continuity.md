# Bank Run after the landing

The corrected [atrium fall](atrium.md) still keeps the head down. The [foley change](foley.md) removes the 8.05 damage discrepancy at frame 194. Extending the same mission inputs from four seconds to seven exposed two later sources of variation in enemy fire.

## Where the runs separated

Each row compares the standing handoff with the corrected fall. The [capture script](../../../tools/scripts/gore6-continuity.mjs) removes only the landing catch-up call in the served control. It checks shared random values and callers, inputs, camera, live enemies and shots from matching starts. All other switches kept their defaults.

| Pair | First difference in shared draws | Consequence |
| --- | --- | --- |
| `foley6=0`, with or without `continuity6=0` | Standing rustle at 52 | Shake differs at 54, shot direction at 90. Only the corrected run takes the hit at 194. Health at 239 is 87.70 versus 81.27. |
| `continuity6=0` | Corrected forearm hits the floor at 231 after 21,130 matching draws | 99 extra draws. The next burst starts at 322 versus 320. |
| Floor change alone, intermediate build | One more visible drop from opponent 8 at 241 | Three draws shift later aim. |
| Defaults, two independent pairs | All 23,847 calls match through 419 | All 11 shots match in time, origin and direction. Health matches at 87.70 at 239 and 100 at 419. |

Hard floor marks and spray now use a local sequence separate from placement jitter. Their sounds use local mixer variation. The 5.57 m/s contact at 231 still made seven marks and started three voices. Each visible drop from a cut edge uses its existing phase for appearance. The two falls produced 83 and 82 drops. The [tests](../../../src/gore/continuity.test.ts) cover wet pickup, cooldown, placement, spray, reset and overflow. Either `continuity6=0` or `streams6=0` disables both changes.

## What still differs

Slide at 17, execution at 26, death at 50, redraw at 77, release at 87 and swings at 101, 145 and 175 all hold. The closest head, chest or hips to the eye moves from 2.3 to 62.3 cm. Opponent 8 takes 91.575 to the arm at 154 and 27 to the abdomen at 186. Contact positions match within each pair. Switching foley moves the second contact about 7.5 mm. Isolating shared effects also changes subsequent rolls across versions.

A separate matched start had 6,271 draws before frame −9 instead of 6,664. Opponent 8 died at 154. Only the corrected fall put opponent 6's right forearm in reach of the swing at 175. That real corpse hit changes draws at 175. Live enemy state first differs at 226. All seven shots and player damage still match. This remains a physical difference.

## Replay

Use a private server and fresh scratch directory. Default `PLAY=atrium` covers 240 frames. For 420 set `PLAY` to the absolute path of `tools/out/gore6-1216/continuity/source/campaign.json` in the local handoff, or save the `cfg` object from a decompressed `trace.json.gz` with `count` set to 420 and use that file. The checker rejects different warmups or leads.

```sh
for side in stand floor; do
  dir="$OUT/$side"
  mkdir -p "$dir"
  PLAY="${PLAY:-atrium}" CONTINUITY_FALL="$side" node tools/shot.mjs --port "$PORT" \
    --url "/?contract=bank_run&autostart=1&dev=1&beat=rooftop&music=ost${flags}" \
    --w 1280 --h 720 --dpr 1 --wait 0 --timeout 300 --quiet \
    --script tools/scripts/gore6-continuity.mjs --out "$dir/end.png" > "$dir/log.json"
done
node tools/scripts/gore6-continuity.mjs "$OUT/stand" "$OUT/floor"
```
