# Bullet Cam for Overpowered 2

**Bullet Cam in solo play.** A confirmed finishing shot gets a close tracking shot and a cut to the real impact. Hold fire to continue a burst as the body reacts. Release to stop. A fresh trigger press during flight goes straight to the reaction and hands the input to the weapon. Jump, dash or reload returns to first person immediately. Switch **Bullet camera** off in Controls and view. Reduced motion defaults it off.

## What Max Payne 3 does

**It tells you the room is clear.** Rockstar describes an automatic final-kill camera. Bullet Time is a resource the player spends during a fight. Last Man Standing is a chance to recover from a fatal hit. Bullet Cam is the punctuation after the player wins. This distinction matters in an FPS. Taking the view away carries an implicit promise that the player has time to look. [Rockstar's PC manual, Gunplay](https://media.rockstargames.com/rockstargames-newsite/img/manuals/en_us/MP3_PC_Manual_M01.pdf#page=6) · [Wired's review of the released game](https://www.wired.com/2012/05/max-payne-3-review/)

**The player still has something to do.** The PC manual assigns extra slowdown to holding left Ctrl and additional shots to left click. In a DiGRA study, researchers matched recorded play to input. Among four examples in Table 1, two players stopped adding shots after the tutorial, one kept engaging and one tapered off. That's a small illustration of different tastes. Make the short version satisfying on its own and let players stretch it deliberately. [Manual](https://media.rockstargames.com/rockstargames-newsite/img/manuals/en_us/MP3_PC_Manual_M01.pdf#page=6) · [DiGRA study, pp. 9–12](https://dl.digra.org/index.php/dl/article/download/696/696/693#page=9)

**The camera changes subjects.** These are samples from Rockstar's edited promotional footage. The timecodes refer to the [Steam trailer versions](https://store.steampowered.com/app/204100/Max_Payne_3/). They show useful choices of angle and timing. They don't establish the duration of a normal kill cam.

| Footage | What I could see | What to try here |
| --- | --- | --- |
| [Visual Effects and Cinematics, 1:33.2–1:33.6](https://www.youtube.com/watch?v=69iDdW4lGCA&t=93s) | The view jumps from over the shoulder to a close angle looking back at the flash. The projectile immediately occupies a large part of the frame. | Keep a few frames of the player's own shot so they recognize it before leaving first person. |
| [Same shot, 1:33.8–1:35.2](https://www.youtube.com/watch?v=69iDdW4lGCA&t=94s) | The shooter recedes and slides across the background. The round stays near center as the room streaks past. The edit cuts away before impact. | Let foreground size and passing scenery sell speed. Face forward in OP2 so the destination stays visible. A reverse angle would need a convincing external player model. |
| [Targeting and Weapons, 1:48–1:52](https://www.youtube.com/watch?v=9FTvPSnkV5A&t=108s) | The framing shifts to the enemy. The weapon comes loose and the arms keep moving after the first jolt. | Stop matching the projectile's speed before contact. Give the reaction space. |
| [Same video, 3:12–3:18](https://www.youtube.com/watch?v=9FTvPSnkV5A&t=192s) | A low angle holds on a figure turning in the air. Bright pulses punctuate the movement. | Keep the silhouette against a clean background. Respect reduced flashes. |

**What the developer evidence supports.** Rockstar described distinct projectile models, including groups of pellets, and tuning physical character behavior specifically for close scrutiny in slow motion. That helps explain why the reaction can carry the second half of the shot. It doesn't establish how Rockstar predicts lethality, handles occlusion, buffers animation or chooses camera paths. I found no published algorithm for those decisions. [Rockstar interview in GamesRadar](https://www.gamesradar.com/rockstar-interview-shines-new-light-guns-max-payne-3/2/) · [Rob Nelson on the close-ups](https://www.shacknews.com/article/71240/max-payne-3-dev-talks-euphoria-engine-tweaks) · [NaturalMotion on the physics and animation layers](https://www.techradar.com/news/gaming/the-technology-of-max-payne-3-1082751)

## Play the prototype

Open `/?sandbox=bulletcam` on the game server. **Space** stages another take. Hold **left Ctrl** to stretch the action to about twice its length. **Enter** finishes the shot once and returns immediately. The page hides the HUD and fixes the player's view. Browser audio may need a click before replay.

| Add to the URL | What to compare |
| --- | --- |
| `&manual` | Wait for Space before the first take. |
| `&baseline` | Stay in first person and resolve the shot immediately. |
| `&left&dist=22&take=plate` | Opposite angle, longer approach and an armor impact. Distance is clamped to 6–26 m on this map. |
| `&take=front` | Face the player. The arm can cross the intended line and take the hit. |

The [camera path](../../src/player/bulletCam.ts) is independent of rendering and damage. The [sandbox](../../src/sandbox/bulletcam.ts) uses OP2's room, soldier, viewmodel, combat, effects, sound and physics. It stages a single ray with explicit demo parameters. The default uses a powerful hit to show the collapse. The other takes can leave the soldier standing. This page doesn't consume an actual magazine or decide whether a wave has ended.

### Timing to try

These are OP2 values. At 16 m the whole sequence lasts about **1.14 seconds** at normal playback.

| Beat | Duration | Direction |
| --- | ---: | --- |
| Launch | 55 ms | Show the real first-person flash. Keep the report at normal pitch. |
| Chase | 260–550 ms | Add 13 ms per meter to 180 ms and clamp. Narrow vertical FOV from 45° to 40°. Keep the horizon level, smear the edges, and let the target grow. |
| Approach | 140 ms | Cut with 0.92 m left. The round crosses the frame. Clear the speed effect so the impact is sharp. |
| Reaction | 560 ms | Hide the round at contact. Let the world advance at 36% and widen to 49°. Return directly to the original view. |

In the first-person baseline, the soldier was small enough that the first joint to move was hard to read. The side view separated the approaching round from the body. Adding the flash before the cut connected the shot to the player's hands. The first version clipped the start of the approach on narrow displays. Leading the side camera closer to the incoming round fixed the 4:3 projection tests. The heavy take also shows a limit of close-ups. Debris can cover the pose. Adjust the camera or shorten the hold before adding more effects.

## Live game design

**Confirm the ending.** The [director](../../src/player/bulletDirector.ts) checks the lethal hit against the wave clear on the same update or the next. [Waves](../../src/enemies/waves.ts) check pending spawns before declaring a clear. Physical projectiles can arrive after that check. In a solo campaign the last enemy counts, as does an identified [mission squad clear](../../src/campaign/host.ts) with no other living enemy within 18 meters. Another kill in the meantime invalidates the candidate. Co-op, PvP, seats, cutscenes, machines, bosses, shots under five meters, steep or obstructed camera paths, and wave breaks that remove bodies stay in first person.

**Record the load.** The [weapon](../../src/weapons/Weapons.ts) brackets the actual volley. Copy the lethal point before combat recycles it. Capture the other pellet directions on both sides of the lethal pellet. [Visuals](../../src/player/shotVisual.ts) use the fitted ammunition, including single needles, flechette fans, buckshot and slug conversions. The close-up compresses spread and staggers the neighboring projectiles to keep the silhouettes readable. The Gaff, stakes and shells supply their launch position and final direction on a direct kill, even if the player has since switched weapons. A quadratic arc matches those endpoints and the terminal slope. Curved paths are a visual approximation. Splash damage, delayed damage and bank shots do not get a fabricated straight flight.

**Cut on contact.** Combat resolves once on its original tick, including the sound, score and damage. For 400–690 ms of real time, hold the resulting scene and track beside the projectile, keeping the already-hit enemy beyond the edge of the shot. Test both sides for clearance. Cut to the actual reaction and run player and world clocks at up to 44% for 560 ms. Automatic fire uses normal cadence, ammo, recoil and hit detection. The director never requests another shot. The demo above can show a longer approach because its one stationary actor can wait for the ray.

**Return control.** Only the draw borrows the game lens. Restore the camera, viewmodel visibility and tracer layer even when drawing throws. Pause, death, damage and run changes release the director's own time request and restore the HUD. The flight and reaction run for a fixed duration regardless of firing. Longer player-controlled slow motion remains a demo experiment.
