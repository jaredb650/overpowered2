# Gore 3 playtest notes

This continues the [first pass](README.md) on `feat/gore3-1212`. The starting point `3f6144878` contains that pass and the opt-in graphics controls from `84b9e52ee`. The private build keeps its own release history. The public site is unchanged. Use `?map=range&gore3=1` for the current treatment and `?map=range&gore3=0` to disable the whole feature family.

## 1. Make a single contact read

`layeredWounds=0` disables the new opening and lighting. Precise punctures break the outer layer back by up to 5.5 mm within the part's limit. The shader uses a flag in the existing packed wound record. It shades a compressed edge, a recessed centre and small material-dependent tears there. The closest edge is resolved once per fragment. There is no new texture lookup or draw pass. A separate blood-film response keeps the brightest light from turning the stain pink.

The first row shows the previous playtest. The second shows this revision. Left to right, a single SMG hit on a normal Trooper, a cluster on a high-health target, and a side angle on another high-health target. The scripted inputs match. Poses vary between runs. The single recorded opening grew from 12.5 to 17.8 mm in radius. The cluster ends at 17.8, 22.3 and 24.2 mm.

![Tight crops from the moving close camera](contacts.webp)

These are 1-to-1 crops of the regular first-person camera at 1440 × 900. A raised arm can briefly obscure the opening.

![Original and revised player view](distance.webp)

With the player light hidden, the Gunner, Sniper and Trooper show different surfaces.

![Unlit comparison](unlit.webp)

Type checking and 1,257 tests in the character and gore suites passed. The six captures recorded matching hit counts, frames, regions, damage, blocks and kills. They are separate simulations. The largest position difference in the three pictured cases was 5.71 mm in world space. The close lethal case diverged by 212 mm as the target moved. The liquid can still form large discs and a rectangular run in these early frames.

## 2. Weight and separation in the spray

`fluidDrops=0` restores the previous flight rendering. The head follows the same drag curve and keeps its original landing. The new shader narrows large drops, pulls out the faster ones, separates the satellites along the projected motion and retires each strand as it lands. The liquid sheet tears into longer fingers. Mist from large overlapping events clears more quickly.

The close camera follows the first contact in a lethal burst at 250 and 433 ms. The original large oval beads are in the upper row.

![Old and revised drop silhouettes](drops.webp)

The heavy spread triggered a primary cloud, three smaller clouds and a blowout together. Below are first-person crops at 50, 167, 250 and 433 ms. This pair isolates the second tuning pass on the cloud, after reducing bead size. Inputs are seeded, but the pose and the spray vary.

![Mist and visibility during a heavy hit](curtain.webp)

All 101 FX tests passed. The new A/B check compares the landing, draw record data and random call count for a representative burst. The range captures compiled the shader in a real game with no browser errors.

## 3. Gravity and contact with cloth

`rivulets=0` selects the earlier trail painter and pouring streams. A moving drop now lays a variable-width line between texel centres. Revisiting a slow section preserves a soft fringe. The walker still chooses its route on the posed triangles, splits at UV seams and sheds drops at a lip. Wet film uses the same shading on the live character and the rigid fragments. The suspended column thins under gravity and the separated drops fall in elapsed seconds. There are no extra emitters, rays or atlas layers.

A controlled view from behind the target with `clutch=0` shows one contact above and a burst below at 350, 1,100 and 1,767 ms. These are high-health fixtures. The atlas still has only 256 pixels on a side, so separate runs can blend on small UV islands. On the side view a sleeve can visibly stretch around a fully bent elbow.

![Separate paths forming on the back of the vest](runoff.webp)

Type checking and 60 targeted tests passed, including coverage on repeated, stationary and boundary samples. This revision also fixes an optional field access in the drop test from `2c60cc3cd`.

## 4. Stopped on a plate

`plateWear=0` restores the earlier response to the lamp and metal marks. The plate finish now rolls off strong direct light. The existing decal renders the original flakes around a darker dent with a raised metal crescent. A tighter projection depth reduces paint spilling over an edge. No changes to the contact, the plate's health, the deformation model or the break roll.

The Brute's sleeve under the same inputs with this feature disabled above, enabled below. These are crops from a camera tracking the marked mesh. From left to right, an edge contact, direct light, and the player light hidden. Each one was stopped. Part of a mark on the lip can be lost at the edge. In the separate five-hit burst the chest plate came off and shattered. Its marks are retired with it.

![Warm light and shadow on the outer plate](steel.webp)

42 targeted armour, decal and corpse checks passed. The WebGL capture recorded no browser errors.

## 5. Shoulder, hands and recovery

`followThrough=0` disables the new reaction. The instrumented range Trooper used `braceImpact` on a standing physics body. Its ordinary flinch spring stayed at zero. A fast and a slower damped spring now move the body's recovery targets. The shoulders turn, the hands drop together and the head tucks into a protective curl. The reach goes around the vest from below and comes back to the existing contact. Scripted poses clear both springs. This does not add a physics impulse or move the hold timer.

Top row before and bottom row after a single hit. These close-camera frames follow the actual combat contact at 133, 200, 267, 350 and 533 ms. The hand clears the opening for longer, then covers it. The simulation recorded identical initial contact coordinates. On the three-hit runs, the subsequent world positions differed by up to 18.3 mm as the actor moved. The hit counts, regions, frames and damage matched on the three tested inputs. Animated bodies are targets, so this cannot guarantee identical follow-up contacts everywhere.

![Single-hit reaction and reach](reach.webp)

The separate Animation Studio trigger drives animation targets without combat or spray. This oblique view shows 48, 144, 240, 384 and 576 ms. Lowering the shared grip target kept the two hands together on the way down. Type checking and 135 targeted tests passed. The new checks compare 30 and 120 Hz, a volley, wrist movement and the braced scene pose.

![Recovery in Animation Studio](recover.webp)

Run this in a checkout with Animation Studio, with the feature build on a private port. Change the output directory for each pass. Skip `REACTION_SIDE` for a front view. Set `REACTION_LED=0` to see the ordinary flinch path.

```sh
REACTION_SIDE=1 npm run anim -- sheet --port 57413 --url '/?map=range&gore3=1' --script tools/scripts/gore3-reaction.mjs --frames 19 --every 48 --out tools/out/gore3-reactions/oblique
```

## 6. Leave a print

`handTransfer=0` disables the new palm alignment and the ordinary contact prints. On a front torso hold the wrist now approaches behind the palm, and the glove turns in to press the vest. The top row is the earlier wrist target, the bottom row is the new one. This model has fixed curled fingers. The grip can still hide the opening while the actor is holding it.

![Wrist and glove during the hold](grip.webp)

A close, living actor may transfer up to two prints per reach to the nearest glove surface. The mark uses the same wetness layer and drying model as other stains. It needs actual coverage of the glove within the print radius. A distant hand stays clean. Dedicated held-wound emitters already have their own contact path.

The camera follows the same glove from underneath before contact, on release and back at the grip. The measured palm error was below 3.2 cm in the rig test. The range capture went from zero sampled wet triangle centres on the glove to nine and then fifteen, and retained all fifteen through release. This is a close detail. The player across the range mostly sees the back of the glove.

![Surface transfer on the palm](palm.webp)

Type checking and 40 focused tests passed, including a miss, the print limit, release and scripted poses.

## 7. Return spray

`returnSpray=0` restores the first close-spatter pass. The original amount fell below much of the drop field. On the 1.32 m setup the surviving hit registered 0.09 on the coat but showed almost nothing in the capture. It now registers 0.39. These are field thresholds, not percentages of the surface covered. The same close-range eligibility, volley gate, exclusions, sight masks, wear, wash and layer limits still apply.

A close hit sends a brief wave of drops over the receiver, support hand and then trigger hand. The strongest spray reaches the forward surfaces. Successive hits in the same burst fill the same pattern. The drops stay in place as recoil changes the projection or an older layer changes slots. They have a small highlight on the upper rim, suppressed on cloth. This uses the original two field samples. The hit and marker are immediate.

Top row before, bottom row after. Left to right, one surviving hit at 1.32 m, six on a high-health test character at 1.63 m and a lethal burst on an ordinary Trooper at 1.84 m. Each run starts with clean gear. The first-person camera shows the game at 1440 × 900, cropped around the hands. The last column includes the ordinary kill effect.

![First-person gear at three exposure levels](return.webp)

Type checking and 882 viewmodel and melee tests passed with one existing to-do. The new tests cover accumulation mid-flight, stability after layer reordering and clearing during flight. The five recorded cases, including a pellet spread, ran without browser errors.

## 8. Separate the sound of the contact

`impactLayers=0` disables the timing change. In 5 ms RMS windows, the range SMG sample peaked at 10 ms and all five thuds peaked at 5–10 ms. The longer body samples have much later peaks. The first two layers competed for the same instant. Now the shot, hit marker and Combat's initial material sound keep their original timing. A flesh thud starts 14 ms later at 90% of the previous pitch, followed by the wet confirmation at 26 ms for survivors. There are no extra voices or timers. Machines, blocked contacts and head hits keep their existing paths. The two blunt loads have a dry sound in Combat and no longer get the extra wet confirmation or new gear spatter.

Two full-speed Web Audio captures of the same range input each recorded one arm hit, three chest hits and one kill. The original ran at 59.7 captured frames per second and peaked at −0.4 dB. The revision ran at 59.8 and peaked at −0.5 dB. These are independent real-time takes on Linux with music off. Sample choices and frame timing can vary. The recordings and unit checks verify the signal and scheduling. Perceived balance on laptop speakers still needs a listening pass.

Type checking and 152 audio and viewmodel tests passed. The checks include one confirmation for a group of pellets, successive hits, pause, kill, blunt loads and machine hits.

## 9. Regression checks on 6e3b540d8

The 120 Hz comparison of 53 execution scenes produced identical reports at 20,155 samples in 103 variants per pass. The existing reach warnings cover prone floorKnife, prone whipSnap and rear takedownBrute. Both frozen-clock runs of the standing pistol scene recorded a single kill at 0.70 s, 0.482 cm handoff, zero player damage and no wall penetration. The roll metric differed by 0.006. This pair of views comes from Animation Studio against the production demo on a private local port.

![Standing pistol from the player and side cameras](stand.webp)

Three local pages in a Crucible lobby passed all 341 co-op checks, including both shooters and the spectator. No page or request errors. These are local event checks with sparse rendering and suspended audio. The real-time audio runs above are separate.

For the 20-enemy range sweep, the production page lacks the test harness's TypeScript import. The test wrapper supplied just the harness data from the matching checkout. The game ran unmodified. Across 151 physics steps the median was 0.8 ms either way. The 90th percentile rose from 1.3 to 1.4 ms and the maximum from 2.1 to 2.3 ms. Peak body counts were 11 and 10. These times do not cover drawing or full frames.

## 10. First contact

`warmContacts=0` leaves first-wave preparation on the old schedule. The GPU-synchronised production probe initially measured 27.4 ms off and 27.7 ms on for the first hit call. Subsequent calls took 1.3–1.8 ms. The CPU profile showed substantial time building the near skin index, inner surfaces and blood map adjacency. The first wave can start before the idle queue reaches those models.

During boot, prepare only the intact near geometry and shared anatomy of the Husk and Trooper. Other levels of detail and capped meshes keep their existing idle jobs. Campaign cast plans are unchanged. The caches are reused and there is no extra body or artificial hit. A development run with the new switch off measured 27.9 ms for the first hit. Two with it on measured 9.9 and 13.4 ms. The two characters took about 65–69 ms of work during loading in those runs, some of which already happened there for shader preparation. Overall startup was noisy. These Linux results cannot predict Mac frame time. Type checking and 65 anatomy, ray and boot tests passed.

## 11. Keep moving contacts readable at distance

`distanceMarks=0` disables the pixel-footprint filter inside `layeredWounds`. It broadens the damp fibres by at most 16 mm and fades fine highlights as they become smaller than a pixel. The edge used for the cut, discard and contact data is unchanged. No extra textures, draws or sampler calls.

The same impact and same pose are rendered twice with the material switch disabled and enabled. These are 2× crops from the 1440 × 900 player view. The three pairs show 3.85 m on a chest, then 7 m and 12 m on the forearm that crossed the player's line of sight. The forearm swings away at the end of the sequence. The four samples are 117, 167, 217 and 267 ms after the event. At 12 m this is still a small mark, and a covering arm or a turn away can hide it.

![Player camera with the filter off then on, near to far](pixels.webp)

In a 9×9 pixel patch around the projected forearm contact at 7 m, mean grey level fell by 18 of 255 across the four poses. At 12 m it fell by 5. A second pass at 1024 × 640 measured 11 and 2 respectively. These are estimates from JPEGs. Type checking, 64 focused tests and both WebGL runs passed.

On the preceding production build `1686ba64c`, two new pages measured 9.4 and 9.5 ms for the first hit with the loading change enabled. A third, with only that change disabled, measured 26.9 ms. No new programs linked during the hit. These are synchronous call timings, and the rest of that frame still has work to do.

## 12. A wet glove pulls away

`wetStrings=0` turns off this detail. It requires an ordinary wet handprint inside 6.5 m. The glove and the wound are sampled in their respective moving bone frames. Surface tension is approximated by a curved strip thinning with separation, a pinch, two unequal recoils and a short falling bead. The position of the bead after separation is ballistic. It fades without a collision test or a new stain. This is a small close-up effect, often hidden by the forearm from the player's view.

The frames show the end of a hold, the two ends moving apart, the break and return. The first thin strand lasted four frames on the 60 Hz test. These frames use a tracking camera.

![The contact, release and break](lift.webp)

Up to four contacts can use the spare portion of the existing stream budget, after the normal streams and drops. The fixed buffer size stays the same. The material can draw a finer neck than a normal stream. No new render pass or independent update loop. Only a releasing hand can show it. A scene, cut, death or detached body clears the reference. Type checking and 79 focused tests passed, including cancellation and a saturated buffer.

## 13. Play it side by side

The private host includes an [optional comparison page](../../../tools/gore3/range.js) on `/lab`. Its [server](../../../tools/gore3/playtest.mjs) loads the director for range pages with the `take` parameter only. The same production build serves ordinary sessions without the director. The asset folders, audio, entry point and two lab resources are the only content routes. The bind address and one permitted client address are supplied on launch. This has no effect on the Pages workflow.

Use **1–6** for one hit, a burst, a close kill, armour, runoff and a 12 m target. **Space** fires or resets and replays. **C** switches to a close view of the first contact, **S** changes between real time and quarter speed, and **R** resets without firing. The contact camera replaces the normal draw for that frame. It hides the viewmodel and restores the player camera before simulation resumes. The readout reports the last contact and count. The burst target has extra health. Replays use fresh input and may land differently. Switching tabs between Latest, First pass and Gore 3 off retains the preset, speed and camera. Free play leaves the director.

![The private controls in player and contact views](lab.webp)

The game at `caf9fea73` passed type checking and 10,296 tests, with six skipped and one marked todo. The 20,155 sample execution reports matched again and all 341 co-op checks passed. In Chromium, the private page recorded one, three, three, five, one and one round in the six presets. The third setup ended in a kill and the fourth stopped all five contacts. Blurring mid-burst released the trigger. Reset, replay and keyboard navigation worked without mouse capture. HTTP checks verified all six pinned builds, range requests, rejected requests and that ordinary game pages still matched the original files. Results here are on the Linux host.

## 14. The layer under the sleeve

The side camera revealed two bright, round discs. The simplified inner model could protrude through the sleeve, and a narrow hole received the same fill as a much larger opening. `recessLight=0` restores that path. The revised shader limits the inner edge at the measured surface, lets it widen with depth, and attenuates the light according to the opening. Its core follows the existing fine grain. The separate shading for large openings still contributes light to exposed areas.

Left and right are two draws of the same posed scene with the switch off and on. The rows show the sleeve with the player light, the sleeve in shadow and a close group of chest hits. All were captured 383 ms after the first contact. This applies to precise punctures. The entry location, outer silhouette, plate, head channel, gashes and sizes in the gameplay record are unchanged.

![Interior comparison on the same frames](recess.webp)

Six WebGL cases with two draws per sample reported no browser errors. Type checking and 63 focused tests passed. The [private lab walkthrough](#13-play-it-side-by-side) was recorded on the previous build. The release comparison videos document this correction.

## 15. Review the release

The live game is `63fbce3df`. The private host adds [a film index](../../../tools/gore3/films.html) on `/films`. The video itself loads on selection or play. The ten split videos use fixed steps at 60 Hz, exported at 30 fps with real-time and quarter-speed passes and no soundtrack. Seven pair a centre crop of the player view with another draw of the same scene. Three pair the first pass with this build. Those are separate takes. Four other videos are real-time 60 fps exports with game audio. The walkthrough predates the last lighting adjustment. The two-camera clips mark the target health where raised. The normal first-person run uses stock health.

![The comparison player with the first build on the left and the release on the right](films.webp)

Use **7** for the side view of the sleeve and **8** for the wider spread. These two fixtures have extra health. Picking a preset places a new target. Input and hit events are still the game's. In Chromium the three modes each registered 1, 3, 3, 5, 1, 1, 3 and 1 firing events, with six contacts on the last. A separate round trip through the three versions retained the burst, camera and speed and returned to ordinary free play. All 14 films played and sought to the last quarter second. The player and thumbnails fit at widths of 390, 840, 1140 and 1280 px.

Type checking and all 341 co-op checks passed. The 53 execution scenes, 103 variants and 20,155 samples again matched. With simultaneous capture and co-op testing the existing 12 ms precut assertion took 13.92 ms. That file passed three times in isolation. One suite retry was interrupted. A full run on six workers with no capture jobs passed 10,296 tests with six skipped and one todo in 124.77 seconds. No timing limit or test was relaxed. No change to the public deployment.

## 16. Let drops settle

The overhead view after a close encounter exposed rows of very similar, solid red ovals. The smallest spines disappeared in the first mip level. The common short oval now has an uneven front and a denser heel baked into the same atlas cell. This uses the same sheet as the map of older stains. Each live drop flattens over 95 ms. Its existing seed controls the leading edge. The fine variation fades out at distance and before the 100-second transfer to the map. The lighting uses the existing thickness, grain and normal. Growing pools, boot prints, smears and plate marks keep their own treatments. Use `wetLandings=0` to compare the previous version after reloading.

The same 18 inputs were presented to the range twice. Top is the previous rendering and bottom is the revision. The rows are small, medium and glancing contacts. The input transforms, layer and mirror bits, sizes, cell choices and next random state matched. The controlled capture also covers first contact, 45 ms, 210 ms, 22 and 96 seconds, a low view and a pair of distant views. The test grid is artificial. A separate close encounter was used for the natural spread.

![The same 18 droplet contacts on a range tile](landing.webp)

Type checking and 58 tests on the sheet, decal rings, floor map and pouring passed. The new check compares placement, data, upload ranges and random state with the setting on and off. Both game tests and the grid ran without WebGL errors. There are no extra decal instances, buffers or textures. The added fragment arithmetic still needs to be judged on the Mac.

## 17. Check the production demo

The new default is `a419fa6a0`. The [private player](../../../tools/gore3/films.html) has 16 clips. The floor comparison uses 18 matching inputs at one sixth speed and then in real time. The Crucible recording shows part of wave one from the normal player camera with game audio. A test controller shortened the first break, supplied the SMG and controlled the player. Health and damage used the game defaults. The source recorded 26 firing events, 17 contacts and 15 kills. The 8.18-second cut comes from a 1440 × 900 recording at 60 fps with a peak of −0.4 dB. The link alongside this film starts the regular Crucible demo with its own loadout.

![Player camera in wave one on the production build](crucible.webp)

All 16 films played and sought to the last quarter second through the live private address. All 120 route assertions passed with eight pinned builds. The live range presets registered 1, 3, 3, 5, 1, 1, 3 and 6 contacts. The demo front page and the ordinary Crucible link had no test controls.

Type checking and 10,297 tests passed in the final game revision, with six skipped and one todo. The execution pose reports again matched for all 53 scenes, 103 variants and 20,155 samples. The same three reach warnings remain. In a separate floorKnife pair on `63fbce3df`, both variants recorded one kill at 0.48 s, zero player damage and no wall penetration. The handoff jump measured 1.53 and 1.71 cm, a difference of 1.8 mm. The live co-op harness passed all 341 checks across nine cases and 167 checks across four cases with 120 ms simulated delay, 40 ms jitter and 5% loss. These are local pages with sparse rendering and audio suspended.

For the floor change I alternated the live shader on the same new atlas at 1440 × 900, using a stationary view and a one-pixel GPU readback after each draw. Each pass sampled 80 draws per mode after warmup. The three pairs of median draw times with 64 drops were 1.3 → 1.3, 1.5 → 1.4 and 1.4 → 1.6 ms. With 960 they were 1.5 → 1.8, 1.6 → 1.5 and 1.3 → 1.4 ms. No WebGL errors. These Linux desktop measurements cover one fixed view. The MacBook Air remains unmeasured.

## 18. Hold the shot

The private [range director](../../../tools/gore3/range.js) now supports **I** or `inspect=1`. Fire a preset to hold the target about 125 ms of world time after the last contact. A later press of **I** can also hold the current pose. **←** and **→** cycle through the recorded contacts. Drag over the picture to orbit, scroll to change distance, **.** to step, **C** for the player view, **I** or **Esc** to resume and **Space** to replay. Inspection stays selected between presets until cancelled.

![Holding the first of three contacts in the private range](inspect.webp)

The camera follows each impact relative to its recorded bone. Bending, the underlying surface deformation and detached pieces can shift the mark from the centre of the frame. Overlapping entries can share an opening. There is no painted locator. This uses the range's pause function, so the world holds while UI, audio and player effects can continue. Ordinary game pages do not load the director.

On `a419fa6a0`, its off mode and `3f6144878`, all eight tests held with the trigger released and no pointer lock. The contact counts were 1, 3, 3, 5, 1, 1, 3 and 6. Each left arrow wrapped to the last contact without advancing world time. Each step advanced about 16.6 ms on the test machine. The controls fit all six tested widths from 340 to 1280 px. The full nine-case co-op run on the local production host also passed all 341 checks with 120 ms delay, 40 ms jitter and 5% loss. The initial page was the local gallery to avoid aborting a duplicate game boot during lobby navigation.

## 19. Close the gap inside a turning sleeve

The new inspection view exposed a light grey surface inside three small punctures on a raised arm. Rendering the uniform, interior and back faces in different diagnostic colours showed the uniform through the gap. The interior highlight could also form a bright circular ring. The first attempt to suppress it lost too much separation between the openings.

The skin now carries the cut wall further into narrow limb punctures. The near side shades the core, the far side catches light as it turns, and the existing grain varies the little portions of the interior showing through. This surface treatment tapers out between 23 and 35 mm radius. It keeps the existing edge and stops a small opening from seeing straight through a sleeve. The trunk, head, cuts, craters, exit marks and stump caps keep their old handling. The mark data, contacts and simulation are unchanged. Use `punctureLining=0` to disable this pass on both materials.

Both rows are the same held three-contact pose, viewed from three angles. Above is the previous treatment and below is the revised one. Only the two shader switches changed within each pair.

![The original and revised centres on the same pose at three angles](lining.webp)

The 1440 × 900 and 1024 × 640 inspections ran without browser errors. The change adds arithmetic on the character with no new render passes, textures or buffers. Type checking and 1,269 character and gore tests passed, including coverage of the material switches. The execution reports matched across 20,155 samples again.

## 20. Final private playtest

The private demo is pinned to `b34bf8664`. Eight earlier builds remain playable. In **Hold the burst**, the first-person shot becomes a close look at three contacts on a raised-health sleeve. The test driver used the inspection controls. The recording averaged 59.5 drawn frames per second over 10.6 seconds and peaked at −0.5 dB. **Inside the sleeve** renders both treatments from the same fixed simulation and then orbits a held pose. It recorded three right-arm contacts at steps 24, 29 and 34. World time and the wound list stayed fixed from step 65 through step 232.

![The private 18-film player showing the inspection recording](inspect-film.webp)

The isolated full suite on six workers passed 10,300 tests with six skipped and one todo in 108.24 seconds. All 18 films played and sought near the end through the private address. The host passed 130 route checks. All eight presets held and stepped on this build. Switching to the first pass, disabling Gore 3, returning to Latest and leaving for free play preserved the selected setup until exit. Switching pages immediately cancelled nine audio preloads. Each fetched successfully afterwards, and the round trip after waiting for the downloads finished without errors.

For the final sleeve change, early draw times fell sharply as the GPU warmed up. I repeated the test with 216 warmup draws for each view in a fresh tab. Four runs alternated the starting setting. Each sampled 192 draws per setting with a one-pixel readback on the same held pose. At 1440 × 900 the four pairs of median times in the player view were 1.3 → 1.4, 1.4 → 1.4, 1.3 → 1.4 and 1.3 → 1.3 ms. In the contact view they were 1.3 → 1.4, 1.6 → 1.6, 1.3 → 1.3 and 1.4 → 1.4 ms. The 90th percentile varied in both directions. No WebGL errors. This measures a single effect on a Linux desktop with an RTX 4090. Full gameplay on the MacBook Air is still unmeasured.

Both final co-op runs on the production demo passed the same 341 checks across nine cases. Three local tabs ran as the host, a second player and an observer. The second run simulated 120 ms delay, 40 ms jitter and 5% loss. Mean confirmation time rose from 25 to 376 ms. The guest still saw the immediate local hit in the firing frame. These checks use sparse drawing and suspended audio. They cover event agreement under simulated conditions.
