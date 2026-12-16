# Contact through a moving sheet

The Trooper's detached visor used the bone-coloured machine debris. It now comes off as thin curved chips with bright broken edges, a dark backing and a coating picked from the character. The direction and size depend on the strike in the visor's frame. The lower mask leaves darker, heavier fragments. Both use the same instance pool as before.

At close range the narrow strands leave immediately. The primary web spreads from the rim while a secondary crown opens behind it at about 22 ms. Each connecting patch now estimates how much its ends have stretched apart, down to the local area at seven points between its base and lip. Stretched interiors open before the rolled edges. The extrema come from a quadratic bound on each patch under shared drag and gravity. If another impact redirects an edge the old tears stay with the patch. This estimate includes the moving endpoints. It omits small visual ripples. The far layer keeps time-driven breakup.

![Two Rivet rows followed by two Harrow rows. In each pair the first is the earlier setting and the second enables the new contact and liquid.](contact.webp)

The [input fixture](../../../tools/scripts/gore6-head.mjs) places an ordinary stationary enemy with normal health, sends one frame of fire, then renders the result from a second camera. Range health, hit region, wound count, blood clock and peak head displacement matched in each of the 48 samples per pair. The three pairs are the Trooper with Rivet or Harrow and the Husk with Gimlet. All have an extra close-up render after the game frame. The hardware readout during capture includes encoding and is unsuitable for frame-rate comparisons.

The local handoff contains `contact/visor.mp4`, `contact/range.webp` and the six corresponding JSON traces. The clip plays at one third speed, earlier settings on the left. Use the private server and add `&contact6=0&liquid6=0` to compare. For the other two pairs change the initial environment to `ITEM=harrow DX=-0.031` or `ITEM=gimlet DX=0.05 ACTOR=husk`.

```sh
MACRO=1 N=42 node tools/shot.mjs --port 58431 --url '/?map=range' \
  --w 1152 --h 648 --dpr 1 --wait 500 --timeout 420 --quiet \
  --script tools/scripts/gore6-head.mjs --out tools/out/.scratch/local-contact/end.png
npx vitest run --no-fs-module-cache --maxWorkers=3 src/fx src/gore/visorChips.test.ts
```
