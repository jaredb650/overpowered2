# Gore 3 playtest log

## 0. Original build

Restore point `3e82c73b50ffd35f79d9eae9c57fe6b264460312` is the published dev source at the start. Every checkpoint is a separate commit on `feat/gore3-1212`. Rebuild any checkpoint in a clean checkout with the locked dependencies. Keep the owner's working copy and deployment separate.

The comparison uses the range with the Outpost contract, a Trooper at five metres with triple health, three hits toward his left shoulder, seed 7. Frames 0, 1, 2, 4, 7, 12, 18 and 24 at 60 Hz. Each hit dealt 25, the Trooper was down but alive at the end. The first run had missing UI fonts on the isolated server. The crops show the character. Fixed stepping measures poses, never use the reported FPS as hardware performance.

![Original burst](before.webp)

Reproduce with a private port and a fresh output folder.

```sh
HIT_FRAMES=0,1,2,4,7,12,18,24 HIT=smg:trooper:chest:5:oL:x3:hp3 node tools/shot.mjs --port 57391 --url '/?map=range&contract=outpost' --w 1440 --h 900 --wait 500 --timeout 300 --script tools/scripts/hit-seq.mjs --out tools/out/gore3-pass/range.png
```

Keep the existing damage decisions, co-op packets, scene scripts, frame hooks, and handoff to a single physics owner. Compare execution contact and release on the same scene and state. Reject changes that mask the target or interfere with control. Measure frame times separately on real hardware.
