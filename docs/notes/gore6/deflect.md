# Chips striking first-person gear

Follow the grey chip. In the first pair it rises past the red shoulder and tumbles over the gap beside the helmet. In the second, it skims off the support glove and travels left across the floor seam.

![Two paired Range sequences. The upper row in each pair has deflection disabled. Below it the chip arcs up over the shoulder or skips left from the glove.](deflect.webp)

Each upper row uses `deflect6=0`. Below it the same impact plays with the default settings. These are crops at steps 1, 2 and 6 for the panel and 2, 3 and 6 for the glove, at 60 Hz. The flash can hide the instant of contact. It is easiest to see the change as the chip comes out of the light.

## What moved

The existing impact effect threw these four plates. One seeded Range take produced both a panel and a glove contact. The other two each produced one. Step 0 is the first trigger press. The last column is horizontal travel from the contact to the first floor bounce, calculated from the recorded GPU inputs. The landing can be outside the picture.

| Take | Surface | Contact step | Surface travel in that frame | Triangles tested | Modelled travel |
| --- | --- | ---: | ---: | ---: | ---: |
| Rise | Panel | 1 | 8.5 mm | 896 | 2.01 m |
| Skip | Glove | 1 | 7.2 mm | 288 | 1.22 m |
| Burst | Panel | 1 | 7.6 mm | 1,248 | 1.39 m |
| Burst | Glove | 7 | 5.8 mm | 1,440 | 0.72 m |

The [liquid pass](firstPerson.md) already records cover for the posed model and the rigid parts of both gloves. During the world effect update, the two camera projections map those surfaces to the same screen pixels. The chip sweeps against the moving triangles between two consecutive poses. The first contact measures the motion of that particular point, including rotation. The chip loses more speed against the glove than against a hard panel.

One edit to the existing GPU record selects an outgoing velocity and the time of the turn. The shader continues from there using the same accelerated opening, spin, colour, size, lifetime and floor response. The chip keeps its draw slot until normal GPU buffer compaction or expiry. There is no extra particle, force, sound or game event.

## Limits

- At most 96 new plates, shards, cubes or gems per frame enter the initial check. Only incoming pieces within 3.1 m qualify. Up to 24 are watched for their first 480 ms. The first displayed sample establishes the path. The system never rewinds to invent contact before it.
- Up to 12 visible rigid surfaces share eight sweeps and 4,096 triangle tests per frame. At most two contacts per frame and eight active replies are possible. The query uses a sphere for the chip and straight segments between samples. In the four contacts above, the largest difference from the shader arc at contact was 1.7 mm.
- A wall between eye and contact, an offscreen point, a stale pose, a swap, a hitch over 60 ms or an incomplete search cancels that contact. Flexible fingers, hidden geometry, scripted hands, aiming and remote-owned bursts are excluded. A watched record moved by compaction before contact can miss the effect. A resolved chip keeps its reply through compaction. The original floor plane is still the only world collision after departure.
- `deflect6=0` disables only this effect. The first-person controls, `gore6=0`, `vmblood=0`, `closeSpatter=0` and `returnSpray=0` still apply. Lowest quality and resolution starvation skip new contacts.

## Replay and checks

The trigger places a stationary Brute with stock armour and uses normal fire and look input. It fixes the random seed for repeatability. The seeds were selected for visible natural contacts. The trigger never spawns a chip or sets its velocity. Use a private server and a fresh output directory for each capture.

```sh
script="$PWD/tools/scripts/gore6-deflect.mjs"
LOOK=1 npm run anim -- sheet --port "$PORT" --url '/?map=range' \
  --frames 45 --every 16 --script "$script" --out "$OUT/studio"

capture_deflection() {
  local name=$1 seed=$2 distance=$3 hold=$4 suffix=${5:-}
  N=94 LOOK=1 STACKS=1 WRITE=1 SEED="$seed" DISTANCE="$distance" HOLD="$hold" \
    node tools/shot.mjs --port "$PORT" --url "/?map=range$suffix" --w 1280 --h 720 --dpr 1 \
    --wait 450 --timeout 250 --script "$script" --out "$OUT/$name/end.png" > "$OUT/$name.log"
}
capture_deflection rise 3889056253 1.57 2
capture_deflection skip 1045768776 1.72 2
capture_deflection burst 1190534463 1.55 7
capture_deflection burst-off 1190534463 1.55 7 '&deflect6=0'
```

Repeat each take with the suffix `&deflect6=0` for comparison. The close-ups use 1440 × 900 at device pixel ratio 2, with a 1920 × 1200 game canvas. Saved frame 18 is step 0. The local film in `tools/out/gore6-1216/deflect/deflect.mp4` shows each take at speed followed by a closer replay at one sixth speed. No frames were interpolated.

All three pairs matched across 94 samples for player, target, camera, held model, glove, aim, action clock, hits and shots. They also matched the sequence of 207, 207 and 348 random draws by site and step. The contact code drew none. The shorter high-resolution pairs matched too. The aimed, `firstPerson6=0`, `vmblood=0` and `gore6=0` runs each produced two shots and zero contacts over 52 samples. WebGL reported no errors.

Local Chromium measured 0.065 ms median and 0.0675 ms p95 for the first panel sweep in the burst. This repeats one query on a posed model with eight warmup batches and 40 timed batches of 40 calls. Run with `PROFILE=1` to sample it. Full-frame GPU cost, live co-op and MacBook Air performance remain unmeasured. The local `data/verify.mjs` checks the paired traces and rebuilds `metrics.json`.
