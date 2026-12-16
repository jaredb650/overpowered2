# Live campaign footage

Five uncut player views at 1280 × 720 and 60 frames per second. The suggested cuts below run 14.23 seconds. Frame numbers are zero-based, with the out point excluded. The rows of the contact sheet follow the table.

| Take | Contract and beat | Cut | Pictured frames | Action |
| --- | --- | --- | --- | --- |
| docks | foreclosure / stacks | [0,153) | 20, 47, 74, 121 | The player closes on a group. Two opponents fall at 41 and a third at 52. The camera looks back across the deck as a survivor fires at 148. |
| tower | desert_raid / high_terraces | [0,240) | 29, 49, 102, 158 | Contacts at 30, 45 and 94 lead into a turn across the catwalk. Incoming fire at 150–162 draws a response at 176 and 189. The fourth opponent survives. |
| yard | campaign / wreck | [0,190) | 10, 85, 125, 171 | A rush across the wet apron, return fire at 85, several visible hits from 96 and a fall at 121. Start at 58 for a tighter cut. |
| atrium | bank_run / rooftop | [75,240) | 91, 154, 187, 224 | Control returns after the drop at 87. The first swing misses. An arm reacts at 154, then another contact at 186 sends the opponent down. |
| warren | desert_raid / the_warren | [0,106) | 16, 37, 70, 95 | Incoming fire at 3, 15 and 20, a close exchange at 68 and a shove at 85. The bright green pickup is part of the mission. |

![Five rows of consecutive game moments in the order above](play.webp)

## How the takes were made

The game starts each mission and assembles its squads. The capture script chooses a seed, initial player location and view, equipment and field of view. It drives the normal player actions and eases integer mouse inputs toward a moving character or a point in the scene. It records the actual controls. The game resolves all contacts, reactions, shifts of control and damage. Enemies remain active throughout. In the atrium the game takes over opponent 6 during the aerial execution on frames 26–49.

The game advances at one 1/60 s input tick per output frame with its own time scaling and hit pauses. Only every fifteenth tick draws during early warmup. The final lead and all recorded frames render fully. The film uses the WebGL canvas before the separate DOM HUD. Audio uses the game's Web Audio effects mix rendered offline in stereo at 48 kHz, without streamed music and radio. Each frame has 800 stereo sample pairs. The mix clock can differ by up to 64 samples, or 1.34 ms, at a frame boundary. The engine reported one missed voice per run including startup. Real-time performance was not measured.

In the original atrium take, frames 50–65 show a large surface blocking the camera. At 50, the victim's head rises 1.29 m in one tick while the camera lowers 0.056 m. The [aerial landing fix](atrium.md) keeps the impact pose through the handoff to death physics. The uncut original is preserved. The edited film uses the corrected take.

## Repeat a take

Start the game on a private port and set PORT. Give TAKE_DIR a fresh scratch path. Use the matching contract, beat and PLAY name from the table. PLAY also accepts an external profile JSON path. A new run can vary with loading and live AI.

```sh
mkdir -p "$TAKE_DIR"
PLAY=docks node tools/shot.mjs --port "$PORT" --script tools/scripts/gore6-play.mjs \
  --url '/?contract=foreclosure&autostart=1&dev=1&beat=stacks&music=ost' \
  --w 1280 --h 720 --wait 0 --timeout 180 --quiet --out "$TAKE_DIR/end.png" > "$TAKE_DIR/log.json"
ffmpeg -framerate 60 -i "$TAKE_DIR/%04d.jpg" -ar 48000 -ac 2 -f s16le -i "$TAKE_DIR/fx.s16le" \
  -vf 'scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p' \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:v libx264 -crf 12 \
  -c:a aac -b:a 320k -movflags +faststart "$TAKE_DIR/film.mp4"
```

The compressed trace includes the simulation and mix clocks, frame index, mouse movement, camera, nearby skeleton landmarks, character health and marks, plus event cues. Event history includes offscreen and allied activity. Use the event source and position to identify foreground contacts. The film and trace share the same frame index. The trace also retains the negative lead frames.
