# Executions through recovery

All 53 registered scenes returned control on the same frame with `gore6=0` and with the default effects. The player moved right on the next draw in every 60 Hz pair. No execution, camera or animation code changed for this check.

![Four game sequences, each read from left to right. The first shows the partial separation, the second the kneeling Switchback, the third a body carried through a turn and the fourth the two halves released.](executions.webp)

These are frames from the current side of the comparison. Each full take has 12 frames before the input and at least 48 after release. The first frame is zero. The model return column is the first frame the normal weapon reports itself unholstered.

| Scene | Frames pictured | First fatal event | Model returns | Unlock | First movement |
| --- | --- | ---: | ---: | ---: | ---: |
| Sword, `katanaFace` | 40, 73, 101 | 93 | 123 | 132 | 133 |
| Kneeling bayonet, `furrowSwitchback` | 38, 74, 99 | 86 | 129 | 138 | 139 |
| Rear floor, `whipSnap` | 63, 81, 113 | 75 | 135 | 147 | 148 |
| Sword, `katanaBisect` | 45, 100, 119 | 41 | 141 | 150 | 151 |

In the first row, the partial separation stays attached. The joint follows a world anchor from frame 68 and the body from 93. On both settings, the anchor gap went from 38.63 mm at the transfer to 0.45 mm one frame later. A second peak reached 11.65 mm at 111. At unlock the gap was 0.15 mm before and 0.10 mm now. The last sample on the current side measured 0.14 mm.

Switchback left one, two and three marks at frames 38, 69 and 81. In the third row, three loose parts appeared at 75 and a fourth joined them when the hand released at 120. In the last row two halves followed the pose from 41 through 99. Both released at 100. For these two body replacements the original actor returns to the pool. The check follows the pieces themselves, since the old skeleton's position can jump several metres when recycled.

## What matched

The 53 pairs cover one setup per scene, with 8,758 draws on each side and 5,266 during the actions. The sandbox staged the target and selected the variant. For 52 scenes the recorder waited for the game's F offer and tapped melee. The airborne case used the sandbox's slide input during a fall. Every run included an immediate strafe after release and at least 0.8 seconds of recovery. The player moved 537–583 mm right in eight frames and remained free. Delayed deaths in `grenade` and `katanaDisarm` were followed past unlock.

- Every pair matched the event order, frame and recorded damage fields. Each produced one death, no abort and no player damage. Health, marked hit counts, detached regions, held pieces, joint ownership and the number of loose parts matched at every draw. No execution added a separation fold.
- Player position, aim, camera position, both fields of view, shake strength, action clocks, input locks, model selection and magazine count matched. Removing the recorded jitter from the camera orientation left less than 0.000001° difference.
- The recorder compared 17 victim bone matrices and both 19-bone arms each frame. All live victim matrices matched exactly in 52 scenes. Changing the [random streams](streams.md) changes individual shake samples in 28 scenes, by at most 2.435°. The largest live wrist displacement was 5.29 mm. Giving only the camera the same noise sequence on both sides made the four pictured camera and wrist traces identical.
- In `boneSpear`, the live skeleton differed by up to 3.42 mm and matched exactly with equal shake. The grip and both authored contacts agreed to within 0.001 mm. The left hand follows the falling body for another nine frames. With equal shake it moved up to 116.4 mm from the old path during that follow. Setting `streams6=0` restored matching wrists, camera and body throughout this case.
- The settled result varies. Seven body tracks diverged after the fatal event. The largest bone separation between the two runs was 1.32 m in `boneSpear`. Four split-piece tracks and two loose-part tracks also changed. Repeating the same inputs can still give a different fall.

A second pass after the surface and cut history edits rechecked 15 pairs including all four rows. The event sequences, matched controls and recovery held. The four rows also passed at 30 and 120 Hz. At 120 Hz a second instrumented run confirmed that the simulation advanced on the first free tick. Both settings displayed the interpolated position on the second tick, 16.7 ms after unlock.

## Existing observations

The same warnings appeared on both sides. In `takedownBack` the sleeve end enters the view at 47. The generic left palm distance to the collar anchor in `takedownBrute` peaks at 30.40 cm at 66. The world overlap probe also counts the floor. Its first positive samples in `claymoreReaper`, `faceDent`, `furrowRam` and `furrowTwist` all came after death with the head 6.6–8.6 cm from the ground. No player overlap was recorded.

## Timing and playback

The main comparison skipped the sandbox's background warmup casualty to keep the shot clean. Local Chromium frame time includes one synchronous pixel readback and excludes capture encoding. Median and p95 across the active draws were 4.5 and 12.9 ms before, 4.6 and 12.5 ms now. First-use stalls reached 1.63 and 3.23 seconds on the shared machine. With the normal warmup enabled, eight 720p pairs gave 4.5 and 9.2 ms before, 4.6 and 10.2 ms now over 982 active draws per setting. Reversing the order of the two settings brought a warmed `headRip` peak from 1.08 s to 94 ms. Repeating the cold `katanaYSplit` take brought the earlier 3.23 s peak to 106 ms. The fixed-step film preserves game timing through these stalls. Live frame rates on other hardware and co-op remain unmeasured.

The local handoff under `tools/out/gore6-1216/executions/` has the four full clips and a silent 1920 × 1080, 60 fps sequence. Cuts in `executions.mp4` are at 0.00, 2.20, 4.50 and 7.00 seconds. It ends at 9.60 seconds. The paired traces and summary are under `data/`. The scoped execution, viewmodel and gore tests passed 1,090 checks across 62 files. The conditional arm report was skipped in test mode.

## Reproduce

Start a private game server and set `PORT` and `OUT` to its port and a fresh scratch directory. From the game checkout the following Bash loop runs the full set. Filter the list to a single ID for a quick check. Use `EX_WRITE=1` for every JPEG or `EX_PICKS=39,68,93,132` for individual frames. `EX_FIX_SHAKE=1` is the separate diagnostic that keeps the camera noise equal while still consuming the ordinary game rolls.

```bash
audit=tools/scripts/gore6-executions.mjs
node "$audit" --list | while read -r id query input width height
do
  for side in off on
  do
    toggle=
    if [ "$side" = off ]
    then
      toggle='&gore6=0'
    fi
    dir="$OUT/$id-$side"
    mkdir -p "$dir"
    EX_INPUT="$input" EX_HZ=60 node tools/shot.mjs \
      --url "/?sandbox=executions&warm=0&$query$toggle" \
      --port "$PORT" --w "$width" --h "$height" --dpr 1 --wait 0 --quiet \
      --timeout 300 --script "$audit" --out "$dir/end.png" > "$dir/result.json"
  done
  node "$audit" "$OUT/$id-off/trace.json.gz" "$OUT/$id-on/trace.json.gz" > "$OUT/$id.json"
done
```

Each 16 ms browser step advances one game tick at the chosen rate. Seed 723 is reset after settling. The first idle squad update is aligned across page loads. The check covers local single-player execution selection and handoff in a controlled scene. The sweep leaves other enemy states, crowd interactions and random variant selection untested.
