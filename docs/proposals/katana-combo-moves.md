# Katana combo moves: cleave, tornado, flying slash, flurry

Plan only. Nothing here is built. Section 7 is the brief to send to Neon; sections 1 to 6 are the poses it builds from.

The three cuts and the stab on branch `katana-swings-3` (551fd2313) are approved and are not touched. This plan rebuilds
the four combo finishers to match them.

Screen positions are (across %, down %) of a 1440 by 900 view: (0, 0) top left, (50, 50) the crosshair. "Hilt" is the
middle of the hilt, between the two hands. "Guard" is the round guard where the blade starts. Times are milliseconds from
the start of the move at normal speed; the share of the move is in brackets. The energy blade divides every time by 1.4,
so everything is authored as shares.

Every pose below was tried with the cut solver on the test page (stills, not full motion). Numbers marked "measured" are
from those stills or from today's build.

## 0. Three things to decide before sending Neon

1. **Flying slash: the crescent leaves at 168 ms, not 50 ms.** One number, `impact` 0.12 to 0.40, in the `wave` row of
   `KATANA.moves` (`src/weapons/melee/data.ts`). Why: a still moment cannot fit in 50 ms (3 frames, and the blade starts
   from a stab pointing forward). The sound already wants it: `katana_wave_1` is quiet for 140 ms, first peaks at 180 ms
   and is loudest at 260 to 280 ms (measured), so today the crescent leaves 130 ms before the sound's first peak. At 168 ms
   it leaves 12 ms before it. The move stays 420 ms long, so damage per second does not change; a body in reach is cut
   118 ms later than today. All 1,464 weapon tests pass with the number changed (tried, then put back).
   **If the answer is no:** build the wave from section 3 with every time before the release squeezed into 50 ms. The
   release pose and the hold after it still work; the still before it is lost.
2. **Tornado goes round twice (three passes across the screen), not once (two passes).** Animation only; the game's one
   blow at 60 ms does not move. Why: it cuts the empty-screen gap from 85 to 100 ms once, down to 51 ms twice; the swing
   still hurts bodies until 385 ms, and today the blade has stopped by 284 ms; and three fast level streaks read as a
   tornado. **If no:** drop the third pass and start the stop at 160 ms; everything else stands.
3. **Cleave: a small look up as the blade rises.** One number, `lean: [0.012, 0, 0]` (0.7 degrees up at the click) on the
   `cleave` row. The existing 4.3 degree drop on the blow is not changed. **If no:** leave it out; nothing depends on it.

## 1. What the code allows (read before judging a pose)

- **A clip places the sword only.** The rig solves the arms. The shoulders are fixed points low and wide
  (`SHOULDER_R`, `SHOULDER_L` in `rig.ts`), so an arm always comes in from a bottom corner. Nobody can pose an elbow.
  What a pose controls is where the hilt is, and from that how much sleeve shows. Sleeve rules are given per pose.
- **Both hands stay on the hilt in all four moves.** The rig has no hook to let one hand go.
- **The sword is drawn on top of the world.** It cannot really touch the floor or a body. "In the floor" means the blade
  points at the place on screen where the game puts the sparks, and the game hides its last 12 cm.
- **Game times are fixed** (`Melee.ts` is not touched): cleave blow at 180 ms, tornado blow at 60 ms, flurry blows at
  0, 92, 183, 275, 367, 458 ms, wave launch at its `impact` share.
- **Single player freezes the picture on each blow** (hit-stop: 80 to 130 ms on a cleave, 22 to 60 ms on a flurry stab).
  So the pose on the blow frame is the picture the player sees longest. Co-op has no freeze.

## 2. CLEAVE (slash, slash, stab)

500 ms. One blow at 180 ms (0.36): 2.6 times damage, straight down through a man and into the floor 2.2 m ahead, sparks
and a crack there, camera drops 4.3 degrees, view pulls in. The game hides 12 cm of the tip from 180 ms, and brings it
back at a steady rate from 400 to 500 ms. All unchanged.

**What the player should read:** the blade goes up and out of the top of the screen and the view clears for a moment;
then it comes down the middle of the screen through the crosshair in three frames and sticks in the floor at the bottom
centre, where the sparks are; it stays stuck, shudders, and is pulled out.

**Today (measured):** hands rise to the top centre (52, 13), 0.5 m from the eye: two forearms fill 60 % of the screen. The
plane of the cut passes through the eye, so the falling blade is a needle seen from its back. Planted, the blade shows
17 % of the screen height: guard (50, 76), tip (46, 60). It holds that for 320 ms.

**The cut.** A vertical plane 0.54 m to the right of the eye that crosses the line of sight 1.2 m ahead, so it is seen
24 degrees from its left side and the blade shows its flat:

```ts
const CLEAVE_CUT = cutThrough({ side: 90, off: 0.54, aim: 1.2, pivot: [0, 0],
  hilt: [[0.56, 0.07], [0.6, -0.14], [0.6, -0.155]], blade: [97, -27, -28], whip: 1 });
// times, in ms of 500:
cleave: swing(CLEAVE_CUT, 500, { cock: 80, load: 128, hit: 180, stop: 190, settle: 205, set: 500 },
  { skip: false, ease: 2.4, creep: 2 * DEG, over: 0.5 * DEG }),
```

| Time | Pose | Hilt | Guard | Tip | Blade and edge | Arms |
|---|---|---|---|---|---|---|
| 0 | Start | After two slashes the sword is at swing 3's wind-up: hilt (91, 76), blade level, off the right edge. From rest: hilt (76, 93), tip (53, 3). | | | | |
| 0 to 80 (0 to 0.16) | Lift | One move from the start to HIGH, fast first and settling (`outCubic`). The hands rise 38 % of the screen height. No keys in between. | | | The blade tips up and back as the hands rise. | |
| 80 (0.16) | **HIGH** | (84, 38) | (86, 17) | Off the top edge. The blade leaves the screen at about (87, 0). | 83 degrees above level, leaning 7 degrees back over the head. 17 % of the screen height of steel shows. Edge faces forward into the scene (0.91). We see the left flat and the back. | Right sleeve along the right edge. Left sleeve from the bottom edge near the middle up to the hands, as in swing 1's wind-up. No more than that (see checks). |
| 80 to 128 (0.16 to 0.256) | Still | Creeps 2 degrees further back. Under 1 degree a frame. Hands rise 1 cm. The middle of the screen is empty: the player sees the target. The blade heats (existing `heat`). | | | | |
| 128 to 180 | Fall | The hands drive down and forward; the wrists throw the blade over. Slow at first, fastest as it lands (`ease` 2.4). | | | Only a turn about the plane's normal: the blade cannot roll or leave the plane. | |
| 144 | | (83, 40) | (83, 20) | Above the top edge | Upright (90 degrees). | |
| 160 | | (81, 49) | (76, 34) | Above the top edge; crosses it at about (62, 0) | 58 degrees above level, pointing up and to the left over the crosshair. 39 % of the height shows. | |
| 176 | | (80, 67) | (71, 66) | (46, 62) | Level, pointing left. The tip has just passed the crosshair's height at 47 % across. | |
| 180 (0.36) | **PLANTED** (the blow) | (80, 73) | (72, 77) | (47, 89) | 27 degrees below level, heading 24 degrees left of straight ahead. 376 px long: 42 % of the screen height (today 17 %). Edge down (0.89). We see the left flat (0.46). | Both gloves at the lower right. No sleeve above 60 % down. |
| 180 to 280 | Shudder | The existing shudder: 1.4 cm, dying away. Keep. | | | | |
| 280 to 400 | Stuck | Still. Under 0.5 degrees a frame. | | | | |
| 400 to 500 (0.8 to 1) | Pull-out | The hilt is drawn straight back along the blade's own line, 0.12 m at a steady rate, to (92, 67). Guard (81, 73), tip (49, 88). | | | No turn at all. The game brings the hidden 12 cm back at the same rate, so the wet ring on the blade stays at one place on the screen. | |
| 500 to 660 | Recover | The rig's own return to rest. Not changed. | | | | |

- **Hand travel:** up 38 % of the height in the lift, down 35 % in the fall (318 px). The tip travels the whole height of
  the screen, down its middle.
- **Camera:** on the blow, as now: 2.9 degrees down plus 1.4 from the floor hit, roll 0.2, view pulled in by 3. New
  (decision 3): 0.7 degrees up at the click.
- **Lines up with the game:** PLANTED is shown exactly on the frame of the blow (the clip's `bite` already does this).
  The sparks, the crack and `katana_cleave_land` fire on that frame. On the Test Range the floor sparks show at the bottom
  centre of the screen, where the tip is (seen in the "before" recording).
- **Must not move:** no roll about the blade's length anywhere. No turn in the pull-out.
- **Keep:** the times of the blow, the shudder, the heat, the smear from 128 to 190 ms, `skip: false`.
- **Fix:** the two forearms, the needle, the stub.

## 3. TORNADO (slash, slash, slash, stab)

500 ms. One blow at 60 ms (0.12): everything within 2.7 m all round, level, cut at the waist, bodies thrown. The swing
goes on hurting anything that walks in until 385 ms. Camera: 0.6 degrees left and 0.5 roll at the click; 3.4 degrees left,
2 degrees roll and the view widened by 4 on the blow. All unchanged.

**What the player should read:** three level streaks from right to left, a third of a second, then the spin is braked and
the blade stands up on the left, held.

**Today (measured):** two passes, at 60 and 212 ms. Between them the screen is empty for 85 to 100 ms (5 frames). After
the second pass the hands stop at the left edge, hilt (7, 71), and the blade is a stub to (4, 53) for 216 ms.

**The turn.** The same flat cut as swing 3 (`CUT3`), carried round. Today's code carries it one turn; this is two. The
lever's angle through time (same table form as `SPIN_TURN`):

```ts
const SPIN_TURN = [
  [0, -45, 1], [20, -44], [34, -43, 1],          // wound up at the right, as today
  [60, 0], [84, 40],                              // pass 1: the blow at 60 ms
  [137, 322], [160, 360], [184, 400],             // round the back; pass 2 crosses the front at 160 ms
  [237, 682], [260, 720],                         // round the back; pass 3 crosses the front at 260 ms
  [274, 729], [308, 727, 1], [500, 727, 1],       // the hands brake: 2 degrees too far and back
];
```

- Between two crossings the sword is carried exactly as today (`leverPose` with the wrists as at contact, arms drawn in
  behind the back). After the **last** crossing (260 ms) the blade is let go and whips through, over 260 to 308 ms, as it
  does today after the second.
- Speed in front of the player is today's (1.66 degrees of lever a millisecond) on passes 1 and 2, and 1.3 into pass 3,
  which is already being braked. Behind the back it is 5.3.
- Where the sword is on screen (measured): the hilt comes in at the right edge when the lever is 38 degrees short of a
  crossing, and the tip leaves the left edge 45 degrees after it. So the screen is empty from 86 to 137 ms and from 186 to
  237 ms: 51 ms, 3 frames, twice.

| Time | Pose | Hilt | Guard | Tip | Blade and edge |
|---|---|---|---|---|---|
| 0 | Start | After three slashes the sword is at swing 1's wind-up: hilt (91, 40), blade back over the right shoulder. | | | |
| 0 to 20 | Drop in | To the flat cut's wind-up at the right edge, hilt (97, 77). Fast first. | | | Level. |
| 20 to 34 | Still | One frame. There is no room for more: the blow is at 60 ms. | | | |
| 60 (0.12) | **PASS 1** (the blow) | (22, 68) | (31, 66) | (71, 54) | Swing 3's contact picture: level (10 degrees on screen), 586 px, 10 % of the height under the crosshair, edge into the scene 0.82. |
| 86 to 137 | Behind | Nothing on screen. | | | |
| 160 (0.32) | **PASS 2** | (22, 68) | (31, 66) | (71, 54) | The same picture. `katana_tornado_1` is loudest from 120 to 160 ms. |
| 186 to 237 | Behind | Nothing on screen. | | | |
| 260 (0.52) | **PASS 3** | (22, 68) | (31, 66) | (71, 54) | The same picture. From here the blade is let go. |
| 260 to 308 | Whip through | To (9, 71) | (8, 67) | (5, 53) | Swing 3's follow-through. The hands brake hard. |
| 308 to 380 (0.616 to 0.76) | Stand up | The hands come back in from the left edge, 350 px, while the tip lifts. Fast first (`outCubic`). Half way: hilt about (20, 78), tip about (8, 20). | | | **One turn only, about the edge's own direction:** the tip rises, the flat turns to face the eye. No turn about the blade's length. |
| 380 (0.76) | **RAISED** | (32, 84) | (30, 67) | Off the top edge. The blade leaves the screen at about (20, 0). | 68 degrees above level, leaning out to the left. 615 px of steel: 68 % of the screen height. Flat toward the eye (0.73). Edge faces left, away from the middle of the screen. |
| 380 to 420 | Settle | 3 degrees too far and back. | | | |
| 420 to 500 | Held | Still. Under 0.5 degrees a frame. | | | |
| 500 to 660 | Recover | The rig's own return to rest. | | | |

RAISED as a pose (position in metres, then Euler X, Y, Z): `[-0.185, -0.219, -0.58, 1.328, 0.307, -2.208]`. It is the
cut's end pose with the hilt moved to (32, 84), 0.58 m ahead, and the blade turned 62 degrees up about its edge's direction.

- **Arms:** in RAISED both gloves sit under the guard at the bottom left of the middle; the right sleeve crosses the
  bottom of the screen below 85 % down. That is fine.
- **Smear:** on from 34 to 96, 137 to 196 and 237 to 308 ms. Off behind the back, in the stand-up and the hold.
- **Must not move:** the three passes stay in swing 3's plane, level. No roll in the stand-up.
- **Keep:** the first 84 ms exactly as today (the blow's picture and time), the heat, the camera, hits on the click when
  `a.impact` is 0.
- **Fix:** the empty screen, the stub, the blade stopping 100 ms before the swing stops hurting.

## 4. FLYING SLASH (stab, stab, slash)

420 ms. On its blow the game cuts anything within 2.2 m with a flat cut from the right, and throws a crescent of light
that starts 1.2 m ahead and 0.15 m under the line of sight, flies 34 m a second for 32 m, cuts every body it crosses and
bursts on a wall. The crescent is not drawn for its first 2 m (59 ms). Camera on the blow: 0.7 degrees down, 2 left,
1.1 roll, view widened by 2.5. Blow today at 50 ms; proposed 168 ms (decision 1).

**What the player should read:** the blade is laid back to the right and held, glowing brighter. One flat cut. As the
blade crosses under the crosshair the glow leaves it as a crescent, and the blade **stops there**, long across the
screen, while the crescent flies away down the middle. The cut leaves the blade; the blade stays behind.

**Today (measured):** from a stab, the blade is on the cut in 24 ms and lands at 50 ms. No still frame. After the cut the
blade is a stub at the left edge, hilt (9, 71) to tip (5, 52), for 280 ms.

**The cut.** Swing 3's plane and swing 3's contact picture, with its own wind-up and its own end:

```ts
const WAVE_CUT = cutThrough({ side: 0, off: 0.24, aim: 1.65, pivot: PIVOT,
  hilt: [[0.56, 0.18], [0.7, -0.35], [0.69, -0.39]], blade: [78, 56, 42], whip: 1 });
// times, in ms of 420:
wave: swing(WAVE_CUT, 420, { cock: 40, load: 120, hit: 168, stop: 200, settle: 230, set: 420 },
  { skip: false, creep: 2 * DEG, over: 1 * DEG }),
```

The end angle is 42, not swing 3's -40: the blade is braked 14 degrees after the blow and never whips through.

| Time | Pose | Hilt | Guard | Tip | Blade and edge |
|---|---|---|---|---|---|
| 0 | Start | After two stabs: hilt about (71, 86), blade pointing at the crosshair. | | | |
| 0 to 40 (0 to 0.095) | Lay back | One quick move to GATHER, fast first. Short on purpose: 2 to 3 frames, so it is not watched as a turn of the wrists. | | | |
| 40 (0.095) | **GATHER** | (68, 76) | (78, 74) | Off the right edge; the blade leaves the screen at about (100, 71) | Level (2 degrees), pointing right and a little forward. 305 px of steel shows: 21 % of the width. Edge forward into the scene (0.97). Thin, as the flat cut always is: we see its back and a quarter of its flat. |
| 40 to 120 (0.095 to 0.286) | Still, 80 ms | Creeps 2 degrees further back, under 0.5 degrees a frame. **The blade heats from 0 at the click to full at 120 ms.** This is the move's first still moment. | | | |
| 120 to 168 | Cut | The hands sweep right to left, speeding up into the blow (as swing 3: angle left falls as 1 - u squared). 136 ms: hilt (62, 73). 152 ms: hilt (47, 68), tip (97, 57). | | | In the plane, edge first. |
| 168 (0.40) | **RELEASE** (the blow) | (22, 68) | (31, 66) | (71, 54) | Swing 3's contact picture: 586 px, level, 10 % of the height under the crosshair, edge into the scene 0.82. Blade's middle at 30 m/s or more. |
| 168 | The crescent | It is born at (50, 61) on the screen (1.2 m ahead, 0.15 m down). The blade crosses 50 % across at 60 % down on this frame: the crescent starts on the blade. It shows from 227 ms, 3.2 m out, and shrinks away up the middle. | | | Heat falls from full to 0.2 between 168 and 250 ms: the glow leaves with the crescent. |
| 168 to 200 | Brake | To (18, 69): 4 % of the width | (27, 65) | (61, 52) | The blade swings on 14 degrees and stops 42 degrees short of pointing at the target. 499 px long. |
| 200 to 230 | Settle | 1 degree too far and back, with a 1 cm shudder that dies in 80 ms. | | | |
| 230 to 420 (0.55 to 1) | **HELD**, 190 ms | (18, 69) | (27, 65) | (61, 52) | Still, under 0.5 degrees a frame. The blade lies across the lower left of the screen; the middle is clear and the crescent is seen flying off. Second still moment. |
| 420 to 580 | Recover | The rig's own return to rest. | | | |

- **Hand travel:** (68, 76) to (18, 69): 50 % of the width. Less than swing 3's 86 % on purpose: wound up at swing 3's
  91 % the blade is off screen and the still moment shows only gloves.
- **Arms:** as swing 3. Nothing new.
- **Must not move:** the blade stays within 5 degrees of level from GATHER to HELD. No whip-through, no roll. The hands
  do not carry on to the left edge.
- **Keep:** swing 3's plane and contact picture; the heat idea; the smear on the cut (120 to 200 ms).
- **Fix:** no still moment; the stub after the cut.

## 5. FLURRY (slash, stab, stab)

550 ms. Six stabs, each 0.55 times damage, reach 3 m. The game lands them at 0, 92, 183, 275, 367 and 458 ms; the last
throws the body off the blade. On the last stab the game hides 30 cm of the tip in a body it hit (45 cm in one it killed)
from 458 ms and brings it back from 495 to 550 ms. All unchanged.

**What the player should read:** six different stabs, alternating from the right and from the left. The point stays
near the crosshair; the hands jump from one bottom corner to the other and punch in. The sixth goes in to straight arms
and is held.

**Today (measured):** all six run on almost one line. The hilt moves between (60, 66) and (72, 85); the tip stays inside
(48 to 53, 47 to 53). The picture is two near-identical poses swapping, with large gloves in the bottom right.

**The six lines.** Each stab is a thrust (`thrustPose`): the blade lies on the line from its hilt to its aim, edge down,
and the hilt only moves along that line. "Out" is the hilt at full reach, where the tip is on the aim. "Back" is the
hilt drawn back along the same line. View space, metres (x right, y up, -z ahead).

| Stab | Out by | Hilt at "out" | Aim | Drawn back | "Back" on screen: hilt, guard, tip | "Out" on screen: hilt, guard, tip |
|---|---|---|---|---|---|---|
| 1 right | 25 ms | (0.166, -0.127, -0.520) | (0.052, -0.049, -1.47) | none: from wherever the blade is | | (68, 72), (64, 67), (52, 53) |
| 2 left | 92 ms | (-0.166, -0.127, -0.520) | (-0.078, 0.033, -1.47) | 0.22 m | (15, 98), (26, 82), (46, 50) | (32, 72), (36, 66), (47, 48) |
| 3 right, from under | 183 ms | (0.080, -0.183, -0.500) | (0.078, 0.049, -1.47) | 0.22 m | hilt below the screen, (61, 98), (54, 50) | (59, 83), (57, 73), (53, 47) |
| 4 left, from under | 275 ms | (-0.080, -0.183, -0.500) | (-0.052, -0.049, -1.47) | 0.22 m | hilt below the screen, (38, 95), (47, 56) | (41, 83), (43, 75), (48, 53) |
| 5 right | 367 ms | (0.166, -0.127, -0.520) | (0.026, 0.065, -1.47) | 0.22 m | (86, 100), (75, 82), (53, 48) | (68, 72), (63, 65), (51, 46) |
| 6 the last | 458 ms | the stab's own: `STAB_HILT` | `STAB_AIM` (the crosshair) | 0.25 m | (79, 98), (68, 80), (51, 52) | (62, 69), (59, 64), (50, 50) |

The six points land at (52, 53), (47, 48), (53, 47), (48, 53), (51, 46) and (50, 50): each different, all within 5 % of
the crosshair. Drawn back, the blade shows 355 to 440 px long; out, 180 to 250 px. That pumping, and the flip from one
side to the other, is what makes each stab read.

**One stab through time** (stabs 2 to 6; T is the time in the "out by" column):

| Time | What |
|---|---|
| T - 30 to T | Thrust: from "back" to "out" along the line, speeding up (`u` squared). 2 frames. The hilt crosses 320 px of screen or more. |
| T | "Out": the game's blow lands on this frame. |
| T to T + 14 | Stuck out: one frame, still. |
| T + 14 to T + 62 | Across and back: one move from this "out" to the next line's "back" (position in a straight line, direction by `slerpPose`, slow-fast-slow). The hands cross the bottom of the screen. |

Stab 1 goes from wherever the sword is to its "out" in 25 ms (fast first), is stuck out until 39 ms, and is at stab 2's
"back" by 62 ms.

**The last stab:**

| Time | What |
|---|---|
| 428 to 458 | Thrust down the stab's own line to the crosshair. |
| 458 (0.83) | "Out": the blow. The body is thrown. |
| 458 to 490 | Drives on 0.15 m to straight arms: hilt (58, 63), guard (56, 59), 0.65 m ahead. Fast first. |
| 490 to 550 and into the recovery | Held, with the existing 6 mm shudder. **If the blade is in a body** (`a.sink` above 0): from the moment `a.sink` starts to fall, the hilt comes back along the line by the same metres the blade has come out (its deepest `a.sink` minus `a.sink` now), so the steel that shows is pulled out by the hands and does not grow back on its own. At the air it stays out. |
| after | The existing return to rest (held for the first 55 % of the recovery, then back). |

- **Arms:** on the two left lines the right forearm crosses the bottom of the screen and the sleeves cross each other
  below 80 % down, for about 60 ms each. Accepted. Nothing of the arms above 60 % down. No line has its hilt higher than
  69 % down at "out": lines from shoulder height were tried and hide the blade behind the gloves.
- **Camera:** as now (a small kick per stab from the game).
- **Smear:** the faint streak (0.38) on each thrust only.
- **Must not move:** the edge stays straight down on every line (that is what `thrustPose` gives). No roll.
- **Known and accepted:** the game lands stab 1 on the click, so its blade arrives about 25 ms after its blow. Stabs 2
  to 6 are on time.
- **Keep:** six stabs, their times, the last one held, the shudder.
- **Fix:** everything else.

## 6. How the four differ

| Move | Wind-up | The blow | Ends as |
|---|---|---|---|
| Cleave | Blade up and off the top, screen clear, held 48 ms | Down the middle of the screen in 3 frames | Stuck in the floor at the bottom, hands low right |
| Tornado | None to speak of: it flows out of swing 3 | Three level streaks, right to left | Blade standing up on the left, flat to the eye |
| Flying slash | Blade laid out to the right, heating, held 80 ms | One level cut that stops under the crosshair | Blade held across the lower left while the crescent flies |
| Flurry | None | Six stabs from alternating sides | Straight arms, point on the crosshair |

## 7. Brief for Neon (ready to send)

**For:** Gemini 4 Neon, `thinking_level: high`. One job builds all four: they share `swordClip.ts`.
Job name `katana-combo`, port 5296, branch `katana-combo`.

```
SETUP
- You are in your own git worktree. First: git fetch origin && git reset --hard origin/dev
  Then: git merge --no-edit katana-swings-3      (the approved cuts and the cut solver)
  Then: git merge --no-edit katana-combo-plan    (this plan: docs/proposals/katana-combo-moves.md)
  Then: git checkout -b katana-combo
- Node 22: export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22    then: npm ci
- Read CLAUDE.md fully ("Animating with Neon: spell out every pose" above all), then
  docs/proposals/katana-combo-moves.md (all of it), the "Sword" part of docs/notes/viewmodels.md,
  src/weapons/viewmodels/models/swordCut.ts and swordClip.ts.
- Your own Vite, hot reload off: OP2_NO_HMR=1 npx vite --port 5296 --strictPort
  Never touch port 5173. Restart your Vite after you edit src and before every picture (it serves old code otherwise).
  Stop it when you finish: kill the process that listens on 5296, nothing else.

HARD RULES
- Build exactly the poses, times and numbers in sections 2 to 5. Do not add a pose, a flourish or a curve that is not
  written there. Where a number cannot be met, keep the nearest you measured and say so; do not invent a replacement.
- Touch only the files listed under "Files you may touch". If you need a change elsewhere, write it in your report.
- Do not change CUT1, CUT2, CUT3, PIVOT, LET_GO, STAB, or the light1, light2, light3 rows of SWINGS. Those are approved.
- Commit on branch katana-combo, only your files (git add <file> <file>; never git add -A or git add .).
  Never push. Never commit to dev.
- Pictures and videos only with our tools: tools/shot.mjs, tools/sheet.mjs, tools/diff.mjs. Never your own browser.
  Always pass --port 5296.
- No slow motion, no hit-stop, no time scaling in your work.
- No twirls: the sword never turns about its own length. The edge leads every cut. The only turns that are not about a
  cutting plane's normal are the ones named in the plan (the tornado's stand-up; moves into a wind-up; the return to rest).
- Both hands stay on the hilt in every frame. Do not move the grip sockets.
- No real-world brand names. Original content only.

PROGRESS FILE
- tools/out/katana-combo/PROGRESS.md. Write to it as you go, in plain running notes: what you are doing right now, what
  you just measured, what is next. The main agent reads it to answer "what is the status?".

AT MOST 3 REFINE PASSES
- A pass = build, take the fixed views, measure against the finish line, fix.
- After pass 3, stop. Keep the best version. List what is still wrong under "STILL WRONG" in your report.

STUCK RULE
- The same error 3 times, or 20 minutes on one thing with no progress: stop, write "STUCK: <why>" in PROGRESS.md, and
  finish with a report.

REPORT (short, plain words)
- Branch and commit hash, what changed with numbers, the finish-line tables with a measured value on every line,
  test results, paths of the sheets and videos, anything not done or not checked.
```

### Files you may touch

- `src/weapons/viewmodels/models/swordClip.ts`: the four moves.
- `src/weapons/viewmodels/models/swordCut.ts`: only to add a helper you need. `cutThrough`, `cutPose`, `leverPose` and
  `thrustPose` must give the same results as now for the same inputs.
- `src/weapons/viewmodels/models/swordCut.test.ts`: the new tests below; the wave's share in `MOVES`.
- `src/weapons/viewmodels/models/swordSmear.ts`: do not edit. Use `setSteelSmear` only.
- `src/weapons/melee/data.ts`: **two numbers only**, in `KATANA.moves`: `wave` `impact: 0.12` becomes `0.4`; `cleave`
  gains `lean: [0.012, 0, 0]`. (The main agent strikes either line here if the owner said no.)
- `tools/scripts/katana-sheets.mjs`, `tools/scripts/katana-range.mjs`, `tools/scripts/katana-measure.mjs`: the scenes in
  the appendix, the wave's share, and prints you need for the checks.
- `docs/notes/viewmodels.md` (the "Sword" part) and the key 5 part of `docs/notes/weapons.md`: what you built, with the
  numbers. Search both for the wave's old hit time and correct it.

Not yours: `swordGuard.ts`, `sword.ts`, `rig.ts`, `Melee.ts`, `stabSink.ts`, anything in `src/audio/`, any other number in
`data.ts`.

### What to build

1. **Cleave:** replace `CLEAVE_CUT` and the `cleave` row of `SWINGS` with section 2's. Add the pull-out: from share 0.8
   to 1.0 the hilt moves back along the blade's own direction by 0.12 m, at a steady rate, with no turn. Keep the shudder.
2. **Tornado:** replace `SPIN_TURN` with section 3's. Make `spinPose` carry the lever round for any crossing before the
   last one (the rule it has today for angles under 360) and let the blade go only after the last crossing (720 degrees,
   260 ms). Set `SPIN_SECOND` to 260 and `SPIN_STOP` to 308 and rename them to say "last". Then the stand-up: from 308 to
   380 ms `slerpPose` from the cut's end pose to RAISED (`outCubic`); 380 to 420 ms 3 degrees past RAISED about the same
   axis and back; held to the end. Smear windows as section 3. Add `raised` to `KATANA_POSES.spin`.
3. **Flying slash:** add `WAVE_CUT` and replace the `wave` row of `SWINGS` with section 4's. Point `KATANA_POSES.wave` and
   `KATANA_CUTS.wave` at `WAVE_CUT`. The follow-through uses the same code as the cuts (`swingPose`): with the end angle at
   42 it brakes instead of whipping through. Heat: 0 at the click, rising evenly to 1 at 120 ms, 1 until the blow, then
   falling evenly to 0.2 by 250 ms and to 0 by the end. Add the 1 cm shudder from 200 to 280 ms (the cleave's shudder code,
   0.01 in place of 0.014).
4. **Flurry:** replace `FLURRY_AIMS` and `FLURRY` with section 5's table of six lines and the times in section 5. Write the
   times as shares of the move (ms / 550).
5. **Tests** in `swordCut.test.ts`, on the clip itself, as the existing ones are written:
   - cleave: hilt and tip at HIGH and PLANTED within 2 % of the table; the blade from guard to tip at PLANTED is over
     38 % of the screen height; blade in its plane within 0.01 degrees and roll under 1 degree from 128 to 190 ms; in the
     pull-out the blade's direction does not change (under 0.1 degrees) and the hilt moves 0.12 m.
   - tornado: the lever is at 0, 360 and 720 degrees at 60, 160 and 260 ms (within 1 frame); RAISED is reached by 380 ms;
     the turn from the cut's end to RAISED is about the edge's direction (the axis of the rotation between the two poses is
     within 5 degrees of the end pose's edge).
   - flying slash: GATHER, RELEASE and HELD within 2 % of the table; the blade turns under 0.5 degrees a frame from 60 to
     120 ms and from 240 to 420 ms; its tilt on screen stays under 15 degrees from 40 to 420 ms; the blade never passes
     30 degrees off the line to the target (it does not whip through).
   - flurry: each stab's tip is within 1 % of its table point at its "out" time; the hilt is right of the middle for
     stabs 1, 3, 5 and left for 2 and 4 at "out"; from the frame after each "out" to the next "out" the hilt travels over
     250 px on screen.
6. **Notes.**

### Fixed views (take all of them every pass, into `tools/out/katana-combo/pass<N>/`)

All at 1440 by 900. Sheets at dpr 2, one frame every 16 ms. A test-page sheet takes about 20 s; an in-game sheet or video
about 1.5 min.

- **A. Test page, each move after the moves that lead to it** (scenes in the appendix), with `KAT_LOG=1`:
  `combo-cleave` (frames 70), `combo-spin` (frames 96), `combo-wave` (frames 80), `combo-flurry` (frames 80).
  Then `node tools/scripts/katana-measure.mjs <sheet>.json --frames` for the positions frame by frame.
- **B. Test page, each move from rest:** `cleave`, `spin`, `wave`, `flurry` (frames 48), to compare with the "before"
  sheets in `/home/jared/jared/overpowered2/tools/out/review/katana-combo/before/` (`testpage-*.png`). If you cannot open
  that folder, take your own "before" set from commit 551fd2313 with the same commands before you change anything.
- **C. One still for each blow** (`--keep` on view A, then the frame at the blow's time): cleave PLANTED at 180 ms;
  tornado passes at 60, 160, 260 ms; wave RELEASE at 168 ms; flurry's six "out" frames. Put the eleven on one image.
  Add HIGH, RAISED, GATHER and HELD as stills beside them (`KAT=poses`, or the kept frames).
- **D. In the game** on the Test Range (scenes in the appendix): `KAT=cleave`, `tornado`, `wave`, `flurry`,
  `--frames 130 --every 16 --pick 40 --cols 8`, dpr 1.
- **E. Energy blade:** `KAT_ENERGY=1` on `combo-spin` only, to see the beam and the blue trail still work (20 s).
- **Videos for the owner, last pass only,** from view D, each at normal speed and four times slower:
  `--video tools/out/review/katana-combo/after/<move>.mp4 --frames 150 --every 16 --pick 12 --w 1440 --h 900`, and again
  with `--slow 4` as `<move>-slow4.mp4`. Eight files, about 12 min in all. Write them in your worktree; if you can also
  copy them to `/home/jared/jared/overpowered2/tools/out/review/katana-combo/after/`, do; if not, say so in the report.

The sword missing for a single frame on a test-page sheet is the capture, not the game (`docs/notes/viewmodels.md`): take
that sheet again, alone.

### Finish line

Shared checks:

| Check | Target | Cost |
|---|---|---|
| `npx tsc --noEmit` | clean | 3 s |
| `npx vitest run --testTimeout=60000` | all pass, with the new tests | 30 s |
| The three approved cuts and the stab | take the `chain` (frames 72) and `stab` (frames 36) sheets before you change anything, and again at the end: each pair differs by under 0.5 % of pixels (`tools/diff.mjs --max 0.5`; sheets use the frozen clock, so two takes of the same code match) | 4 sheets and 2 diffs, 2 min. Proves the approved work was not touched. |
| Roll | no turn about the blade's length over 1 degree inside any cut or thrust | from the tests |
| Hands | both on the hilt in every frame; no stretched arm, no missing hand | views A and C |
| In the game | all four moves play with no console errors | view D, 6 min |

Not run, on purpose: bot runs, `solo-parity`, the co-op suite. This is one weapon's animation and two numbers; the viewmodel
is not seen by other players.

Cleave:

| Check | Target |
|---|---|
| HIGH at 80 ms | hilt (84, 38) and guard (86, 17), each within 3 % |
| Sleeves at HIGH | the left sleeve leaves through the bottom edge; no open end of a sleeve on screen; no sleeve inside the box 30 to 70 % across, 0 to 60 % down. If the first try fails, lower HIGH by 2 % at a time, to (83, 46) at most, and say which you kept. |
| Still | under 1 degree a frame from 96 to 128 ms |
| PLANTED on the blow frame | hilt (80, 73), tip (47, 89), each within 2 %; blade 360 px or more from guard to tip; flat showing |
| Fall | hands travel 30 % of the screen height or more from 128 to 180 ms; the tip crosses the crosshair's height between 44 and 52 % across |
| Stuck | under 0.5 degrees a frame from 290 to 400 ms |
| Pull-out, in the game (view D), where the game hides the tip in the floor | the wet ring on the blade stays within 2 % of one screen point from 400 to 500 ms |

Tornado:

| Check | Target |
|---|---|
| Crossings | the blade in the PASS picture (guard (31, 66), tip (71, 54), within 3 %) at 60, 160 and 260 ms, each within 16 ms |
| Empty screen | no more than 4 frames in a row with no part of the sword on screen (today 5 to 6), and only twice |
| RAISED | by 380 ms: hilt (32, 84), guard (30, 67), within 3 %; steel on screen 550 px or more; flat to the eye |
| Held | under 0.5 degrees a frame from 420 to 500 ms |
| Ends on time | the move ends at 500 ms with and without `KAT_CONTACT=kill` |

Flying slash:

| Check | Target |
|---|---|
| GATHER by 40 ms | hilt (68, 76), guard (78, 74), within 3 %; 280 px or more of steel on screen |
| Still | under 0.5 degrees a frame from 60 to 120 ms; heat at full by 120 ms (the blade visibly brighter at 112 ms than at 48 ms) |
| RELEASE on the blow frame, 168 ms | guard (31, 66), tip (71, 54), within 2 %; blade's middle at 30 m/s or more on the frame before |
| HELD | by 230 ms: guard (27, 65), tip (61, 52), within 3 %; 450 px or more; under 0.5 degrees a frame to 420 ms |
| In the game | the first drawn crescent appears above the held blade, within 10 % of the screen's middle across; the blade never reaches the left edge |

Flurry:

| Check | Target |
|---|---|
| Times | stab 1 "out" by 32 ms; stabs 2 to 6 "out" at 92, 183, 275, 367, 458 ms, each within 16 ms |
| Sides | hilt at "out": right of 50 % for stabs 1, 3, 5, 6; left for 2 and 4 |
| Points | the six tips at the table's points within 2 %; all within 6 % of the crosshair |
| Travel | each thrust (stabs 2 to 6) moves the hilt 300 px or more on screen in its last 30 ms |
| Last stab | hilt at (58, 63) within 3 % by 490 ms. In the game (view D), where the game hides the tip in the body: the steel that shows does not grow while the hands stand still |
| Arms | nothing of an arm above 60 % down in any frame |

### Appendix: the scenes

**Test page** (`tools/scripts/katana-sheets.mjs`). In `MOVES` change `wave: [0.42, 50 / 420]` to `wave: [0.42, 0.4]`.
In `schedule()` add, beside the `chain` case:

```js
} else if (KAT === 'combo-cleave') { move(0.1, 'light1'); move(0.35, 'light2'); move(0.65, 'cleave');
} else if (KAT === 'combo-spin') { move(0.1, 'light1'); move(0.35, 'light2'); move(0.65, 'light3'); move(1.0, 'spin');
} else if (KAT === 'combo-wave') { move(0.1, 'stab'); move(0.36, 'stab'); move(0.62, 'wave');
} else if (KAT === 'combo-flurry') { move(0.1, 'light1'); move(0.35, 'stab'); move(0.61, 'flurry');
```

```sh
KAT=combo-cleave KAT_LOG=1 node tools/sheet.mjs --port 5296 --url "/?sandbox=viewmodels&weapon=sword" \
  --script tools/scripts/katana-sheets.mjs --frames 70 --every 16 --cols 10 --w 1440 --h 900 --dpr 2 --keep \
  --out tools/out/katana-combo/pass1/combo-cleave.png > tools/out/katana-combo/pass1/combo-cleave.json
node tools/scripts/katana-measure.mjs tools/out/katana-combo/pass1/combo-cleave.json --frames
```

**In the game** (`tools/scripts/katana-range.mjs`). Counting frames does not work for combos: a hit freezes the game
clock, so the clicks drift. Each input waits for the move before it to be under way. This was run on 551fd2313 and fires
all four moves. Add the bodies beside the `stab` case:

```js
} else if (KAT === 'cleave') {
  lab.spawner.place('trooper', at(2.3, 0), 'off');
  lab.spawner.place('trooper', at(2.5, 0.9), 'off');
  lab.spawner.place('trooper', at(3.4, -0.2), 'off');
} else if (KAT === 'tornado') {
  for (const [a, s] of [[2.3, 0], [2.4, 1.1], [2.4, -1.1], [0.2, 2.3], [0.2, -2.3], [-2.2, 0.4], [3.4, 0.2]]) lab.spawner.place('trooper', at(a, s), 'off');
} else if (KAT === 'wave') {
  lab.spawner.place('trooper', at(2.6, 0), 'off');
  for (const [a, s] of [[6, 0.5], [6.5, -0.7], [10, 0.2], [14, -0.4]]) lab.spawner.place('trooper', at(a, s), 'off');
} else if (KAT === 'flurry') {
  lab.spawner.place('trooper', at(2.3, 0), 'off');
  lab.spawner.place('trooper', at(3.3, 0.1), 'off');
}
```

And the inputs, in the last `page.evaluate`, before the frame-counted `plan`:

```js
// Combo scenes: [the move that must be under way (null: start), the button, which start of that move (for stab, stab)].
const steps = {
  cleave: [[null, 'fire'], ['light1', 'fire'], ['light2', 'aim']],
  tornado: [[null, 'fire'], ['light1', 'fire'], ['light2', 'fire'], ['light3', 'aim']],
  wave: [[null, 'aim'], ['stab', 'aim', 1], ['stab', 'fire', 2]],
  flurry: [[null, 'fire'], ['light1', 'aim'], ['stab', 'aim', 1]],
}[KAT];
if (steps) {
  const a = ctx.viewmodel.a;
  let i = 0, held = null, since = 0, wait = 6, starts = 0, last = null, lastP = 0;
  const tick = () => {
    // A second stab is a new start of the same move: count starts by name.
    if (a.swing && (a.swing !== last || a.swingP < lastP - 0.2)) starts = a.swing === last ? starts + 1 : 1;
    last = a.swing; lastP = a.swingP;
    if (held && ctx.time.elapsed - since > 0.04) { input.simulate(held, false); held = null; }
    if (!held && i < steps.length) {
      const [need, button, nth] = steps[i];
      const ok = need === null ? --wait <= 0 : a.swing === need && a.swingP > 0.35 && a.swingP < 0.95 && (!nth || starts >= nth);
      if (ok) { input.simulate(button, true); held = button; since = ctx.time.elapsed; i++; }
    }
    if (i < steps.length || held) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return;
}
```

```sh
KAT=cleave node tools/sheet.mjs --port 5296 --url "/?map=range" --script tools/scripts/katana-range.mjs \
  --frames 130 --every 16 --pick 40 --cols 8 --w 1440 --h 900 --out tools/out/katana-combo/pass1/game-cleave.png
```

A pose can be looked at before it is in a move: `KAT=poses KAT_POSES=<file.json>` on `katana-sheets.mjs` shows a list of
poses (`[x, y, z, eulerX, eulerY, eulerZ]`) as stills, one every 48 ms. Put a copy of the rest pose first in the list:
the first still is sometimes taken before the pose is applied.

## 8. "Before" recordings

In the main checkout, `tools/out/review/katana-combo/before/`: `testpage-cleave.png`, `testpage-spin.png`,
`testpage-wave.png`, `testpage-flurry.png` (test page, from rest, every 16 ms, dpr 2) and, from the Test Range,
`game-<move>.png`, `game-<move>.mp4` and `game-<move>-slow4.mp4` for `cleave`, `tornado`, `wave` and `flurry`. Taken on
551fd2313. Delete the folder once the owner has approved or rejected the rebuilt moves.
