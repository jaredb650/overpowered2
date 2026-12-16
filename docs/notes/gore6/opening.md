# First contact on the Range

The first visible hit still misses a 60 Hz frame. With [skin preparation](skinperf.md) already in place, two more pieces of work can happen once while loading.

* [CharacterLibrary](../../../src/characters/CharacterLibrary.ts) fits the existing wound shader sample to the spare's skin. One precise query from the front of its chest exercises the posed triangle search. The existing mark takes the measured point, bone and surface, or keeps its old placement if the query misses. The spare drops its pose cache and retires the sample's motion before the first draw. The existing release path clears the mark and returns the same actors to their pools. No combat event, effect or sound is requested.
* [FxCore](../../../src/fx/core.ts) binds the depth target before the light bake compiles smoke, shimmer and shock walls. The normal program inspection now sees the soft-depth variants that the first draw needs. A late depth target still waits for ordinary preparation or frame sync. The regular sync also handles replacement and resize. On quality levels above Low, with depth available and no severe load, the same 512 × 512 puff atlas and its mip levels upload early. This makes about 1.33 MiB of texture data resident earlier.

Use `opening6=0` to restore both earlier paths. `warmContacts=0`, `gore6=0` and `gore5=0` also disable the change. The skin query only runs at boot with precise hits enabled.

## Local timings

The [Range probe](../../../tools/scripts/gore6-opening.mjs) used real input on the first contact. Each column has eight fresh Chromium launches, rotating the order within each round. The original is `d35e359ae`. The other two columns use that same source with just the changes above, disabled or enabled. Both local builds used the production Vite minifier, the same project assets and empty background music listings. The browser ran on Linux with an RTX 4090 at 1152 × 648, DPR 1, quality 3, normal background work and the regular driver cache.

| Median milliseconds | Original | Disabled | Enabled |
| --- | ---: | ---: | ---: |
| Input through start of rendering | 20.00 | 21.70 | 18.50 |
| Drawing through submission | 9.25 | 10.50 | 5.75 |
| Entire frame through submission | 29.60 | 33.10 | 24.35 |
| Entire frame including readback | 33.80 | 37.30 | 29.95 |
| Following frame including readback | 8.40 | 9.10 | 7.95 |
| Navigation until playing observed | 3500 | 3522 | 3585 |

The probe steps gameplay at 60 Hz and reads one pixel after every frame to wait for the GPU. Driver waits can overlap CPU work. Each row has its own median. The original first frames ranged from 31.6 to 41.0 ms and the new ones from 28.1 to 33.7 ms. These samples cover one scene on one shared machine.

Four separate instrumented launches per build measured 39.05 and 49.15 ms for the whole character preparation call. The new skin query itself took 9.25 ms and consumed zero random numbers. Both versions of the full call consumed 1,257 each time. The renderer held 206 programs before input on the original build and 203 with early depth. Texture counts went from 169 and 170 respectively to 171 on both builds.

Across three additional profiles per build, the original needed one first-frame `SOFT_DEPTH` program inspection each time (2.00 ms median). The new build needed none. The first character query went from 1.90 to 1.20 ms. The two mark additions together went from 1.80 to 0.70 ms. These are nested measurements. In a separate check with a fresh NVIDIA shader cache for each launch, the two original first frames took 31.0 and 28.8 ms including readback. The new ones took 28.5 and 26.0 ms. This small sample checks direction only.

## Verification

All 24 ordinary timing runs agreed on every step's hits, health, mark count, motion age, draw calls, level of detail and random state. Triangle counts varied with the live clock starting six frames after impact, including across repeat runs of the same build.

A separate frozen replay waits for the Lab's optional cast to finish decoding. In an earlier check both builds had drawn 70,997 random numbers at the transition to play, but those background loads could finish on opposite sides of the replay setup. The probe keeps one seeded function throughout, including for services that retain a reference to it. It resets that stream before placing the target and again at the start of the 74-frame trace.

With loading settled, the original and new builds matched all 74 full-frame RGBA hashes, every recorded state including triangles and all 449 sound requests at both quality 3 and Low. The Low drawing buffer was 768 × 432. The disabled build also matched at quality 3. Each audio record compares the step, clip ID, position, volume and pitch. Output audio samples were outside the check. The local handoff in `tools/out/gore6-1216/opening/` records the series in `evidence.json`, startup snapshots in `startup.json` and individual traces in compressed JSON.

## Reproduce

Use a private server with the minified build. Set `PORT` to its local port and `OUT` to a fresh scratch directory for each launch. Add `&opening6=0` to the URL for the control. Set `OPENING_PROFILE=1` for separate call timings. Use `OPENING_PIXELS=1` for a frozen replay and add `QUALITY=0` for Low. The replay clock cannot measure speed.

```bash
node tools/shot.mjs --port "$PORT" --url "http://127.0.0.1:$PORT/?map=range" \
  --w 1152 --h 648 --dpr 1 --wait 0 --quiet --timeout 420 \
  --script tools/scripts/gore6-opening.mjs --out "$OUT/end.png"

npx vitest run --no-fs-module-cache --maxWorkers=2 src/fx \
  src/characters/{opening,insideCap,surfaceWounds}.test.ts \
  src/gore/{surface,wounds}.test.ts src/render/cold.test.ts
npm run typecheck
```
