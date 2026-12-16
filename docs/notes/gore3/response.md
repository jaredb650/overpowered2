# Gore 3 · Contact, balance and aftermath

This pass continues the [private test](night.md) on `feat/gore3-1212`. The previous playable release is `b34bf8664`. On the new release, `gore3Next=0` turns off this group of effects. The existing `gore3=0` switch turns off the whole family. Each change also has its own comparison switch. Reload after changing the URL.

## 1. A hit carries into the stance

A centreline hit used to pass zero turn to a standing actor. A moving actor also presents a different part of the chest to the same point in world space. Where a precise surface contact exists, the animator now reads which side of the skin was marked. The existing physics impulse stays in charge. The animation target turns the shoulder and leaves the gaze behind it, then shifts the weight at the hips. Sweeps carry more turn. Body checks borrow more weight from the legs. Plate stops are short and stiff. Repeated impacts add to velocity with a limit, including several on one frame. Use `contactWave=0` to compare.

With `catchBalance` enabled, a strong chest contact on a stationary upright body can now unplant one foot after 56 ms. It loads the sole for a moment, then steps home. Walking, a stagger, lost footing, a scripted pose or another action has priority. A known gap or large height change rejects the step. The body keeps both feet for a low fold. The contact adds no damage, stun, forced root movement or new physics body.

The top row uses the previous response and the bottom row the revision. A single hit on a 70 HP Trooper left 45 HP in both runs. These are 60 Hz game captures at 17, 50, 100, 167, 233 and 467 ms after first contact. They use a fixed oblique camera. In this pair the struck shoulder moved back 62 and 117 mm respectively over the first nine ticks. The left ankle lifted 93 mm in the revision. The other foot stayed down.

![Shoulder, grip, weight transfer and catch](balance.webp)

This second comparison removes damage rolls and spray via the Animation Studio trigger. Samples are 48, 144, 240, 336 and 480 ms. A first version over-rotated the torso and moved an arm in front of the second hit. Using the signed skin location and reducing the twist kept all three test burst contacts on the chest. Different poses can still change where later contacts land.

![Visible weight transfer without spray](catch.webp)

The new physical-body test checks that this extra step spends no second balance cost. The first version allowed a back step even when folding over a low hit. That version also exposed a later self-contact failure in a shared physics world. The final chest-only step passed all 240 selected animation, damage and physics tests without changing existing assertions. Type checking passed. All 20,155 sampled poses over 103 execution variants matched. The existing three reach warnings remain. The comparison script now picks up the entire list of Gore 3 switches automatically.

Run the studio from a checkout with the animation tools, targeting the private game port. Capture once with `&contactWave=0&catchBalance=0` added to the URL and once without, using a fresh output path each time.

```sh
npm run anim -- sheet --port 57561 --url '/?map=range' --script tools/scripts/gore3-reaction.mjs --frames 16 --every 48 --out tools/out/gore3-motion/after
npx tsx tools/scripts/gore3-arms.ts
```

## 2. From the last step to the ground

Ordinary upright collapses can now turn around the marked side, give way at a damaged leg, or carry on in the direction the body was already moving. A low strike pulls the torso forward over a sinking knee. A higher one leaves the head behind the shoulder and opens the far arm. The drive steers the existing step and sweeps its target past nearby walls while it has weight. It adds no impulse, extra body or random roll. A living stumble continues on the same physical joints. The alternate balancer, machines, scripted poses, immediate ragdolls and authored executions keep their existing paths. Use `directionalFalls=0` to isolate the difference.

Top row off, bottom row on. The same range Trooper started at 21 HP to isolate one low contact, with a fixed idle phase, camera and simulation rate. These frames show one tick before, then 133, 333, 567, 717 and 883 ms after. At 567 ms the head is 96 cm and 70 cm above the floor respectively. This measures this particular fall, with a shared starting point and the same duration. Six paired takes covered both shoulders, centre, low, rear and leg. First contacts landed within 0.4 mm in the same region on each pair.

![Earlier fold and the committed side of the fall](fold.webp)

The separate [fabric](materials.md), [pool](pools.md) and [sound](sound.md) notes cover the other response checkpoints.

## 3. Secondary splashes

The first landing already has a scheduled time, a normal, the incoming velocity and a mark size. At that instant, a close, heavy drop now throws up a crown. Longer fingers alternate with beads. A glancing landing carries the crown along the floor. A wall impact pushes it away from the wall, retaining the original floor as a clipping plane. These secondary arcs are visual. They share the blood instance buffer and light response, spend no extra raycasts, never schedule another stain and skip tagged execution bursts. The result is a local approximation. A bead cannot discover a second nearby wall.

![Prior and new landing at 0, 33, 100 and 150 milliseconds](splashback.webp)

Top row off, bottom row on. The range test directly emitted five known strands using the normal renderer, landing queue and decals. Both passes returned identical trajectories, five primary marks at frames 9, 36, 56, 80 and 82, and the same random state at the end of each landing tick. A second trial with a slanting velocity checks forward carry. Use `splashback=0` to compare.

At most three groups can fire together, with at most eight instances each. The budget replenishes by 16 groups per simulation second. Low quality and a starved dynamic resolution controller use a single three-drop group, at most seven refills per simulation second. Fine specks, grazing arrivals, old events after a pause, distant impacts and bursts already tagged by a scene keep the original stain only.

## 4. A vehicle leaves the scene changed

The rearmost tires on a driven or coasting ground vehicle sample wet ground independently. On tracked chassis the samples sit near each track's trailing end. While wet, the contact displaces the pool. After the tire rolls out, it transfers a diminishing load along the measured wheel path for at most 2.55 m or two seconds. Each mark checks the road beneath that wheel. Losing support, jumping or teleporting clears the load. The streaks use existing blood decals, with no extra sound per stripe. They do not seed more wet ground or affect traction, vehicle physics or network messages. Dry road costs no additional rays. Distant, hovering and flying vehicles are excluded. Use `tireTransfer=0` to compare.

![The same Jackal crossing with and without wet transfer](wheels.webp)

Top row off, bottom row on. Two overlapping pools on the right and one farther ahead on the left. A coasting Jackal followed exactly the same path and grounded state for 115 ticks in both runs. There were ten wake updates and thirteen fading marks in the second run. The range deliberately places pools along the path for this check. This is an approximation from the rear contact patches. It does not simulate suspension or rotating tread blocks.

## 5. Attached armor moves on its own

The permanent dent and the settled bend keep their old transforms. For up to 280 ms at close range, the renderer adds a brief damped tilt and compression about the plate centre. The location and normal of each contact determine the lever. Worn gear moves less. The plate, its surface marks and its shadow use that pose for the draw. A cleanup block restores the gameplay transform even if a draw throws. A detached, hidden or reset plate loses the motion, and the twelve slots cannot accumulate indefinitely. This pass skips scripted NPCs and execution sources. Use `plateMotion=0` to compare.

![Brute armor in the same five-hit range test](rock.webp)

The edge movement is intentionally smaller than the actor reaction. Off above, on below. The stock 260 HP Brute test stopped four contacts and broke one plate, leaving 260 HP. With the idle phase and per-tick random inputs fixed, all five hit records matched exactly across both runs. A point sampled in plate space moved up to 25.4 mm during a draw. A separate one-contact run measured 4.8 mm there. Changing the random input can also change the underlying stumble, including on the old build.

## 6. A bead can outlive the hand motion

When a wet hand pulls away, the short thread still shrinks back into the two contact points. Its centre can now break free into a world drop, follow gravity after the hand returns to its grip and leave a small spot. On other nearby wounds, a sudden change in velocity can throw off a drop in the old direction of travel. One active surface point per body is tracked. Small wounds can shed once, large ones twice. Steady movement, changing bones, teleporting or reusing a body does not trigger a release. Use `shedDrops=0` to compare.

![One detached bead, followed with the same camera in both passes](bead.webp)

Top row off, bottom row on. The camera follows the recorded release point and velocity in both shots. This is a magnified high-health range fixture. Release was at tick 105 and the quiet mark landed at tick 137. In the ordinary 70 HP test a bead left at tick 150 and landed at 181. These are small details that are easiest to see in slow motion.

These drops use up to two of the existing six drip slots per frame, or one with graphics pressure. A declined release keeps the old short-lived thread effect. There is one nav or ray query under the projected endpoint, so falling around a ledge or corner remains approximate. Only the main bead makes a mark. The supporting satellite and secondary splashes never create more drops. Seeded variations avoid extra gameplay random draws.

## 7. Combined private release

The game in the private player is `11e7f2c26`. The previous release is `b34bf8664`. The [pool tests](pools.md), [fabric tests](materials.md) and [landing audio](sound.md) ran alongside the six changes above. The ten builds remain available at their pinned addresses. The gallery is separate from the game and only the private demo host serves it.

![Private film index with the new comparison selected](response-films.webp)

In the private gallery, open **Contact and aftermath** for a short phone edit, **All 12 comparisons** for the full tests or **Crucible in real time** for regular health, damage, game sound and automated player input. In the range, Space starts the take, C changes cameras and I holds the action for inspection. While held, drag to orbit, use the arrows to change contacts or press the period key to advance a frame. The Burst and Sleeve presets give the actor extra health.

The split comparisons keep the new pass below. Read the label at upper left. **Gore 3 off** uses the master switch in this build. **Previous** disables this round with `gore3Next=0`. Some panels isolate a single effect. The plate test uses the entire previous response in its upper frame. The fabric study replays two measured points after a real contact. The splash and tire tests place the liquid deliberately. Every cut uses game frames, with the clock relative to contact. The camera can magnify the replay.

A moving pose matters for follow-up hits. In the raised-health side test, the first two strikes hit the arm. With the new motion the third registered on the chest instead of the arm. The damage tables stayed the same. This is a reason to test the response during normal play before a wider rollout.

### Checks on the combined build

- Type checking, the production demo build and 10,345 tests passed. Six tests were skipped and one was marked todo.
- The execution pose comparison covered 53 scenes, 103 variants and 20,155 samples. It found no changes. Existing reach warnings remain in the front floor views of `floorKnife` and `whipSnap` and the rear view of `takedownBrute`.
- The two live execution checks kept kill timing and the jump at the physics handoff. The standing pistol case measured 0.70 s and 0.50 cm. The floor case measured 0.48 s and 1.53 cm. Peak speed after the floor handoff varied between runs, including with the same settings.
- The production co-op harness passed 341 checks over loopback and 341 with 120 ms of simulated delay, 40 ms jitter and 5% loss. Three browser pages simulated play. The harness skips most drawing and suspends sound.
- All eight range presets passed the hold, step and resume checks. All 21 gallery entries started and sought near the end. The three new films also played from start to finish on the private host with no frames dropped in the local browser.

### Rendering budget

At 1280 × 800, one grouped sleeve tear added one draw with 302 triangles at the closest detail. It disappeared at the two lower levels, returned after snapshot restoration, moved with a detached sleeve and cleared when the character returned to the pool. Repeatedly forcing 100 refits in a row measured a 0.4 ms median, 0.6 ms at the 90th percentile and a 9.2 ms outlier. Normal rendering only refits on a change.

A separate stress test put eight close characters in view with 16 pools. It stamped one surface contact per frame for 40 frames and then held five on each actor. Eight visible tears added eight draws and 2,304 triangles. We ran the same scene with the new pass off, on, on and off, waiting for the GPU after each frame. The median while stamping was 3.2 ms off and 3.5 ms on across 80 frames per setting. During the next 320 measured frames per setting it was 3.0 ms off and 2.8 ms on. The gap changed direction, so a speedup would be a poor conclusion. This was a controlled range test on an RTX 4090. A sustained MacBook Air run and a real remote co-op session are still open.
