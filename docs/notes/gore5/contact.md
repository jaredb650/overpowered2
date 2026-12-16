# Keeping the first two poses visible

The public build uses an absolute-time envelope. A simulation that steps past 43 ms between contact and its next draw misses the inward fold. A second draw at 100 ms misses the crest.

The development pass tracks the last drawn age of each local pulse. When the first sample falls between 27 and 60 ms, it uses the 17 ms pose. A sparse step across the 67 ms crest can sample the crest until 115 ms. The 132 ms handoff and 500 ms lifetime are unchanged. Pause, reuse, heads and scripted pulses have separate regression cases. Timing is still approximate at very low frame rates. A body first visible after 60 ms will not replay its fold.

The nearby entry film lifts from an arc on the rim. The little streaks still arrive immediately. The mist follows the lifted edge and the procedural splash thins along its own folds at the centre. A close fan has the same number of parcels as before. The release fades over distance. The game consumes the same random draws and issues no additional player input, camera or damage events.

## Game trace

The range driver uses normal player input with a fixed simulation step. It skips rendering on the hit frame and draws every third step afterwards. One recorded Harrow hit on the same Trooper reported 60 on both runs, the same region, two marks and the same ending health. The first three rendered samples below come from the real character's uploaded pulse channel. The signed values are inputs to the capped skin deformation in millimetres. Individual vertices move less.

| Draw | Public | Development |
| --- | ---: | ---: |
| 50 ms | +29.882 | −45.212 |
| 100 ms | +110.568 | +145.353 |
| 150 ms | +27.941 | +27.941 |
| 200 ms | −13.570 | −13.570 |

Run `tools/scripts/gore5-contact.mjs` with `tools/shot.mjs` on the range. The default is the sparse sequence above. `DELAY=0 CONTACT_PLAY=1` captures a full-speed burst. Set `BUNDLE=1` for a compiled build at this texture layout. Use `contact5=0` to isolate the earlier response. The cadence is imposed for the test and does not measure device performance.
