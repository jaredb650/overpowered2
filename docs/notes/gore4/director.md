# Inspect one contact or a whole fall

Use the private playtest host with `/?map=range&take=layers&gore3=1&inspect=1&cam=detail`. It loads this study only on range URLs with a take. The release bundle contains none of its code.

![Layers at the first and fourth sample, then Continue on the second and fifth input](director.webp)

* **9 · Layers** raises health. Space sends one game input. Once a precise surface point is available, up to eight more presses call the character's wound renderer there. Those samples isolate material changes. They cost no HP, add no new combat events, and say nothing about the accuracy of a full burst. The private camera follows the first contact. Older versions without a layer readout show Surface.
* **0 · Continue** retains normal health. Space sends one live input each time. The study directs the next one at the tracked point in its new pose. Movement, spread, recoil and obstructions can all move or prevent a contact. The label after death reports a mark only when the subject's damage revision actually changed. Older builds without that counter simply label the follow-up. Press R to replace the subject, or continue up to twelve presses before automatic reset.
* **C** changes view, **S** toggles quarter speed and **I** holds the action just after the next hit. While held, drag to orbit, scroll to zoom, press **.** to advance one tick, or use the arrows to inspect recorded live contacts. Resume with I or Escape. The old eight studies still work.
* **Previous** selects the saved build from immediately before this project (`11e7f2c26`). **First** selects the earliest pinned build. **All off** sets `gore3=0` on the latest release. The navigation keeps the study, camera and speed. Latest clears experimental switches.

During the initial local study, 9 surface samples left HP unchanged after the first action. Continue produced three live contacts and three subsequent changes to the fallen body's damage revision. Reset restored standard health. The test checked automatic pause, released input, desktop, tablet and 390px layout. This image records an intermediate development build. Later checkpoints can change the response.

## Follow the loose plate

![The same buckled surface hanging by one corner, coming free and landing on the range floor](panel.webp)

With **4 · Armour** and inspection enabled, press Space. A spent panel can shatter, come loose immediately or hang on the actor. If the receipt says **Hanging**, Space sends one more live input before the camera holds again. I resumes motion. R clears the subject. The new camera follows a caught panel through the fall and a landing. Use the arrows to return to any of the recorded body contacts. No shatter roll is changed, and the range does not place a spill for you.

## Films

Open `/films#continuity` for the short comparison with the previous release. `#classic` uses the preserved build with Gore 3 switched off for its upper view. Each has eight jump points. `#arena4` is a match with game audio. `#tether4`, `#age4` and `#mix4` show the panel follow-up, five-minute test and combat mix. The studies identify fixed fixtures or raised health. The range links open corresponding inputs where possible. The archive keeps its earlier takes and URLs.

### One body, five minutes

Open `/films#onebody` for a follow camera and the first-person camera on the same simulation tick. The [two-camera range capture](../../../tools/scripts/gore4-passage.mjs) records all eight inputs and checks the receiver's epoch, surface history, sleep, dryness and subsequent wake. It uses ordinary health with fixed idle, controlled aim and seeded events. The pause advances body physics and gore by 18,000 ticks. It skips the rest of the level and most of the transient effects during that gap. The visible action plays at half speed.
