# Hearing the same place twice

On a precise body contact, audio looks up the point in the character’s existing damage cells. It uses the same bone, region, facing and surface checks as the wound book. A first contact keeps its attack. Returning to an opening softens the central confirmation and lowers the positional thud. As the last fifth of soft cover gives way, that thud gets shorter and higher. The knock recedes as the hard layer splits. A plate that breaks lets more of the body sound through and leaves a later, lower rattle.

The [previous mix](../gore4/sound.md) already reserved one moving release. Close contacts with that detail pending send less of the initial hit to the room. An isolated opening trades its drip for a short wet squeeze with the current room’s reflections. A rapid run keeps one short, dry release after the final contact. A nearby sustained wound, fall, interruption or pressure on the voice pool can still cancel it. No new recordings, voices, timers or random draws are required.

Use `?sound5=0` to switch back. Missing measurements keep the standard body tone. The existing 24 m edit and 11 m release limits apply. The release follows translation of the actor’s centre, so a turning limb can move away from it. A close group of impacts can still share the same release budget.

## Listen

Both local stereo captures play the earlier mix first. They tap Chromium’s final output at 48 kHz with the default master, full effects and music muted.

- [Transit comparison](../../../tools/out/gore-publish-1215/sound/transit-comparison.wav) · [measurements](../../../tools/out/gore-publish-1215/sound/transit-measures.json). Switches at 10 seconds. Five spaced contacts on the right wear through one site. Listen for the short knock on the third. Two plate outcomes follow on the left, then eight fast contacts and a distant control. This controlled fixture uses the real surface book, Combat and mixer with prescribed damage and plate outcomes.
- [Test Range](../../../tools/out/gore-publish-1215/sound/range-comparison.wav) · [measurements](../../../tools/out/gore-publish-1215/sound/range-measures.json). Switches at 5 seconds. Player input on one high-health Trooper produces a burst and two isolated contacts. The final one reopens a site. The existing sustained wound sound takes priority over a second release.

In Transit, the first 85 ms of a fresh contact measured −13.32 then −13.34 dBFS RMS. The gap at 262–300 ms fell from −29.88 to −43.57. Over 325–570 ms the right channel led by 4.58 dB, up from 0.17. Both halves had 96 starts, 12 peak voices, one confirmation steal and 137 random draws. The 32 m control measured −24.28 dBFS in both. One 128-sample timestamp repeated in the new capture. FIFO delivery showed no gaps or repeated non-silent blocks.

The Range [capture script](../../../tools/out/gore-publish-1215/sound/gore5-sound.mjs) holds the automatic game loop before its first step. It feeds input at 60 Hz with drawing skipped, seeds each frame and lets the audio clock run. Both runs matched all six contact points, damage and layer histories, 159 starts in the same order with the same takes, 20 peak voices and 8,388 random draws. Of those, 719 came from voice starts. Both mixes reused 13 large drop voices and one confirmation at their caps. These figures cover one local recording.

To reproduce, run the script through `tools/shot.mjs` with a private Vite server. Set `PORT` to its port, `OUT` to fresh scratch storage and `RANGE` to 0 for Transit or 1 for the Range. Use the absolute URL `http://127.0.0.1:$PORT/contact-audio.html`, `--wait 0`, `--timeout 240` and an `--out` path inside the same scratch folder.
