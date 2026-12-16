# A landing can sound different without changing the next game draw

The [two-arm stagger](bilateral.md) leaves both troopers at 11.5 HP. Their bodies come down differently. The earlier pose produces a soft bump at tick 109 and a chest knock at 118. The independent arms give one bump at 113. Both produce a loose sound at 115. All five late sounds still start in the browser.

Previously each bump advanced the shared random generator three times. The controller varied the pitch, then the mixer picked a recording and added its own pitch variation. A slower armored turn could also spend a draw to choose cloth or loose gear. The two takes reached the next camera shake with different random values even though the camera had no trauma.

## Which choices changed

* [Gore](../../../src/gore/index.ts) uses a private sequence for the cloth or gear choice below the existing 4.2 rad/s cutoff. The chance of gear stays at 55%.
* [Ragdoll audio](../../../src/audio/ragdollAudio.ts) draws its pitch, break and drag choices separately from the mixer. A missing recording cannot change the next accent. Impact thresholds, volumes, wet layers, material routing, loop motion and voice limits keep their existing rules.
* Both one-shots and scrape loops request the [mixer’s private variation](../../../src/audio/AudioEngine.ts) for recording choice and pitch jitter. The request follows the sound into its synth fallback. A restart rewinds these sequences and clears the previous take only on packs whose last take came from the private generator. Explicit picks and ordinary shared picks retain their history.

## Browser check

The Test Range replay runs 120 ticks at 60 Hz with seed 33. Each pair lists the earlier pose first. The first pass starts during loading. A second pass gives the sound bank enough idle time to decode all samples and render all synths before the take.

| Bank | Shared draws before | Shared draws after | Final generator state after | Foley requests | Voices started before and after |
| --- | --- | --- | --- | --- | --- |
| Loading | 905 / 901 | 869 / 869 | 708409038 | 12 / 11 | 10 / 9 |
| Loaded | 921 / 917 | 883 / 883 | 1253038476 | 12 / 11 | 11 / 10 |

In each pair every shared caller, tick and generator state now agrees through tick 119. Camera position, orientation, field of view and player look match on all 120 ticks. Repeats matched the requests, chosen recordings, playback rates and start decisions. With `foley6=0` the first difference returns at tick 109 in both pairs.

The mixer kept its one-rattle limit at tick 84. At tick 73 in the loading runs neither the rattle nor its fallback was ready. These are measurements of Web Audio starts. The frozen simulation clock does not control the audio device.

The two poses still produce different physical contacts. The fallen controller positions first differ at tick 71, reaching 11.30 mm apart. The same pose varied by up to 0.39 mm between loading runs, including a replay with the original sound choices. Health, strength, down state, velocity, aim, phase, foot plants and stagger matched across poses. The loading and loaded pairs still differ by 14 shared draws from hit sounds, a grunt and decal sounds. This check covers one single-player fall.

## Replay

Use [the browser probe](../../../tools/scripts/gore6-foley.mjs) with a private server and a fresh scratch directory. Repeat with `&bilateral6=0` to select the earlier pose and append `&foley6=0` to either URL to restore shared sound choices. Set `FOLEY_BANK=fresh` to start during loading.

```sh
studio=${OP2_STUDIO:-$PWD}
out=$(mktemp -d "$studio/tools/out/.scratch/foley-XXXXXXXX")
FOLEY_BANK=loaded node tools/shot.mjs --port 58468 --url '/?map=range' \
  --wait 0 --timeout 240 --quiet --script tools/scripts/gore6-foley.mjs \
  --out "$out/pose.png" > "$out/pose.json"
```

The private handoff in `tools/out/gore6-1216/foley/` includes the browser recordings, test logs and a standalone check. Run `node verify.mjs` in that directory to recalculate the results.
