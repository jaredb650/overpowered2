# Flying knee: the switch-knee pose sheet

For the animator who rebuilds `flyingKnee` in `src/weapons/viewmodels/kicks/air.ts`. It replaces table 7.11 of
`docs/proposals/kick-parkour.md`. Read sections 5 and 6 of that plan first (the nine laws, view space, the leg).

Every number here was measured on 2026-12-05 by driving the real leg solve (`kicks/solve.ts` `kneeOf` / `hipOf`, the same
maths `legs.ts` places the meshes with) and `metrics.ts` `measure('flyingKnee')` with a scratch blend between the key
poses. That scratch code is not in the repo: you build the animation. A contact sheet of the six key poses was rendered
through `tools/shot.mjs` and handed over with this sheet (review media, not kept in the repo).

**Screen spots** are written `(across %, down %)` of the 1440x900 picture: 0 % is the left or top edge. The legs are drawn
by the weapon camera (58 degrees tall, 16:10), so for a view-space point `[x, y, z]` with depth `d = -z`:
`across = 50 + 50·x / (0.887·d)`, `down = 50 - 50·y / (0.554·d)`. Over 100 % down is under the picture. Camera cues move
the world, not the legs: the leg spots below do not change with the camera.

## 1. What the owner asked for

A **switch knee**. The old one "just looks like a rising thigh, people might even misread it as a kick".

1. The **left (lead) knee comes up first**.
2. The knees **switch** in a quick flutter: the left leg drops away with its lower leg pointing forward and down, and the
   **right knee** drives up **higher** than the left one went. The right knee strikes.
3. The **right shin is tilted outward**: not folded straight under the thigh, but angled out to the right of it, so the
   side and back of the shin (the calf) face the player and the leg is plainly folded.
4. Fast: chamber, then the knee is thrown.
5. Camera: a 5 to 6 degree dip on the wind-up with a slight drop, about 8 degrees up on the drive. **After the hit
   (owner, 2026-12-05, replaces the upward follow): a heavy impact.** The knee stops dead, a hard short shake and FOV
   punch, a small pitch forward into the hit. No tilt up after him: the man is now blasted straight back, away from the
   camera (the throw is another agent's job).

Times are the move's own and do not change (`timesOf('flyingKnee')`): length 0.38 s, `chamberEnd` 0.04, `impactAt` 0.08,
`liveEnd` 0.26.

## 2. Two things to settle before building

### 2.1 Law 1 is read on the wrong leg for this move (needs a 6-line change outside `air.ts`)

`metrics.ts` measures law 1 (`kneeRise` 0.25 m or more, `kneeSeen` at `chamberEnd`) on the **striking** leg. In a switch
knee the chamber the player sees is the **lead (left) knee**; the right knee is still under the picture at 0.04 s and must
be, or both knees are up together and it reads as the dive kick's tuck. Measured with the poses below: every law passes
except those two lines (`1 kneeRise -0.030 < 0.25`, `1 kneeSeen`). No other law is touched.

The fix is the main agent's to make (shared files, not the animator's):

- `kicks/types.ts`, in `LawSpec`: `readonly chamberLeg?: 'L' | 'R';` ("law 1 is read on this leg when the chamber the
  player sees is not the striking leg's; default `leg`").
- `kicks/metrics.ts`, law 1: read `kneeRise` and `kneeSeen` from `missRun.pts[(law.chamberLeg ?? law.leg) === 'L' ? 0 : 1]`.
- `air.ts`: the knee's law becomes `{ kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45, chamberLeg: 'L' }`.

With that, the left knee gives `kneeRise` 0.43 m and `kneeSeen` true. **Do not** make law 1 pass by raising the right knee
early. Until the change lands, `flyingKnee` shows exactly those two failures and nothing else.

### 2.2 What "the knee is at `reachOf('flyingKnee')`" can mean

`reachOf('flyingKnee')` is 0.55 m, from the game's hip point `[0, -0.70, 0]`. A knee 0.55 m from that point is never in the
picture (at best it sits 43 % of a half-screen under the bottom edge), because first-person legs are drawn higher than the
body is. So the check is the **flat** reach: `hypot(knee.x, knee.z)` at `impactAt` is 0.55 m, within 0.03. That is where
the game's contact segment ends when it is level. The strike knee below is at 0.550 flat (0.825 from the hip point, for
the record). The knee on branch `kick/anim-air` is at 0.80 flat: 0.25 m past the reach.

## 3. Key poses

Each leg is keyed by its **knee point**, a **hip hint**, the **shin's direction** (knee to ankle) and the **toe
direction**. Build each frame as the old knee does:

```
thigh = normalize(knee - hipHint);  hip = knee - 0.44·thigh;  ankle = knee + 0.43·shin
pole  = knee - (hip + ankle) / 2;   setLeg(leg, hip, ankle, pole, toe)
```

Between poses blend the knee point and hip hint in a straight line, and the shin and toe as directions (blend, then
normalise). "Solved" columns are what the leg solve returns: use them to check your build, not to key it.

### 3.1 Right leg (strikes)

The strike's line: `LINE = normalize([-0.11, 0.70, -0.70]) = [-0.110, 0.703, -0.703]`. The knee travels 0.66 m along it.

| Pose | Knee (key) | Hip hint | Shin | Toe | Solved hip · ankle | On screen |
|---|---|---|---|---|---|---|
| `R.rest` | `[0.063, -0.519, -0.186]` | `[0.17, -0.50, 0.14]` | `[0.02, -0.92, 0.38]` | `[0, -0.35, -0.94]` | | far under the picture |
| `R.cock` | `[0.073, -0.549, -0.086]` (= strike - 0.66·LINE) | `[0.17, -0.50, 0.14]` | `[0.03, -0.80, 0.60]` | `[0, -0.60, -0.80]` | hip `[0.243, -0.463, 0.310]` · ankle `[0.086, -0.893, 0.172]` | far under the picture (knee 625 % down) |
| `R.strike` | `[0.000, -0.085, -0.550]` (+ aim on y, 3.4) | `[0.085, -0.39, -0.21]` | `[0.78, -0.60, 0.16]` | `[0.42, -0.86, -0.28]` | hip `[0.080, -0.374, -0.228]` · ankle `[0.336, -0.344, -0.481]` | knee **(50 %, 64 %)**, ankle (89 %, 115 %): off the bottom right |
| `R.loaded` | strike - 0.055·LINE = `[0.006, -0.124, -0.511]` | blend of the two hints, as the knee | as strike | as strike | hip `[0.092, -0.400, -0.180]` · ankle `[0.342, -0.382, -0.442]` | knee (51 %, 72 %), ankle (94 %, 128 %) |
| `R.gone` | `[0.14, -0.72, -0.02]` | `[0.17, -0.50, 0.14]` | `[0.02, -0.95, 0.30]` | `[0, -0.35, -0.94]` | | far under the picture |

`R.strike` measured: thigh direction `[-0.183, 0.656, -0.732]` (41 degrees above level, 5 degrees off `LINE`); the shin is
**46 degrees out** from the thigh's upright plane (to the right); the knee is folded to 49 degrees between thigh and
shin; the ankle is 0.069 m **behind** the knee (nearer the eye); the calf's face points at the camera (0.73, where 1 is
square on) with the outer side showing too (0.61); 71 % of the shin's length is in the picture; on screen the shin runs
down and right at 51 degrees from straight down, 38 degrees off the thigh's line. The thigh enters from the bottom edge at
about 55 % across and stands nearly upright to the knee; the shin leaves the knee to the right. The two make a tent with
the knee pad at its top, on the crosshair's line.

### 3.2 Left leg (lead)

| Pose | Knee (key) | Hip hint | Shin | Toe | Solved hip · ankle | On screen |
|---|---|---|---|---|---|---|
| `L.rest` | `[-0.17, -0.60, -0.16]` | `[-0.15, -0.46, 0.14]` | `[-0.02, -0.95, 0.30]` | `[0, -0.35, -0.94]` | | under the picture |
| `L.up` | `[-0.13, -0.17, -0.50]` | `[-0.15, -0.42, -0.10]` | `[-0.03, -0.88, 0.47]` | `[0, -0.80, -0.60]` | hip `[-0.149, -0.403, -0.127]` · ankle `[-0.143, -0.549, -0.298]` | knee **(35 %, 81 %)**; ankle (23 %, 217 %): out of sight |
| `L.low` | `[-0.22, -0.27, -0.50]` | `[-0.17, -0.48, -0.08]` | `[0.04, -0.64, -0.77]` | `[0.03, -0.25, -0.97]` | hip `[-0.173, -0.466, -0.109]` · ankle `[-0.203, -0.545, -0.830]` | knee (25 %, 99 %): on the bottom edge; ankle (36 %, 109 %) |
| `L.gone` | `[-0.24, -0.56, -0.36]` | `[-0.17, -0.52, 0.10]` | `[0.03, -0.80, -0.60]` | `[0.03, -0.35, -0.94]` | | knee (12 %, 190 %) |

`L.up` measured: shin tilt 0 degrees (folded **straight** under, the opposite of the right leg), fold 30 degrees.
`L.low`: the lower leg points forward and down (50 degrees below level), fold 115 degrees: the leg is opening. With the
shin pointing away, its front is up, so the grey knee pad shows at the bottom left as the leg drops. That is the read
the owner asked for.

## 4. The timeline

All times in ms from the press; "hit+n" is n ms after the hit (`f.hitT`). The hit comes at 80 or later (the knee homes),
so everything after the strike is timed from the hit.

| Time | Name | Left leg | Right leg | Camera (world) | Gun `dip` |
|---|---|---|---|---|---|
| 0 | start | `L.rest` | `R.rest` | cue A plays: pitch jumps to **-5.7 deg**, the view starts to drop | 0 |
| 0 to 32 | lead knee rises | `L.rest` to `L.up`, fast first (progress = `1 - (1 - u)^2`), knee and shin together. The knee crosses the bottom edge at about 20 ms | `R.rest` to `R.cock` by 30, same curve (0.10 m, nothing seen) | pitch easing back: -5.1 at 16, -3.7 at 33; drop -3.0 cm at 16, **-3.8 cm** at 33 | 0 to 1 by 20 (smoothstep): 0.90 at 16 |
| 32 to 46 | **1 LEAD KNEE UP** (hold 14 ms) | still at `L.up`: knee (35 %, 81 %) | still at `R.cock` from 30 to 48 (law 2's hold: 21 ms) | -3.1 deg at 40; drop -3.5 cm | 1 |
| 46 to 78 | **2 SWITCH** (32 ms) | `L.up` to `L.low`, smoothstep; the shin swings from folded-under to forward-and-down on the same curve. Knee: (33 %, 85 %) at 56, (28 %, 93 %) at 66, (26 %, 98 %) at 74 | from 48: the knee goes from `R.cock` to `R.strike` in one **straight line** along `LINE`, slow then fast (progress = `u^1.85`, u from 48 to 78). The shin turns out to its tilted direction by 66 (smoothstep over the first 60 % of the drive), so the tilt is complete **before** the knee is seen. The knee crosses the bottom edge at **73**: (52 %, 89 %) at 74 | cue B at 48: pitch jumps to **+8.0 deg** (7.9 at 66, 7.2 at 74); the view starts to rise (back level at about 72); FOV +3.0 fading | 1 |
| 78 | **3 STRIKE** | `L.low`: knee on the bottom edge (25 %, 99 %), lower leg forward and down | `R.strike`: knee **(50 %, 64 %)**, shin 46 degrees out. Full reach 2 ms before `impactAt` | +6.7 deg at 79 | 1 |
| 78 to the hit (or 260) | **3b FLIGHT** | `L.low` to `L.gone` by 130, fast first (`u(2 - u)`); knee (19 %, 141 %) at 95. From 130 the left leg is not drawn (`visible = false`) | `R.strike`, **rock still**: no shudder, no sag, no rise | easing level; rise +5.0 cm at 130, gone by 350 | 1 |
| hit to hit+28 | impact | as above (runs on the press clock, hit or no hit) | the knee is driven back 0.055 m along `LINE` to `R.loaded` (smoothstep): it **stops dead** | cue C on the hit: pitch **-2.9 deg** (6.7 to 3.6 at a hit on 80: a nod into him), FOV **+5.5** for 0.12 s, shake 0.9 | 1 |
| hit+28 to hit+85 | **4 HOLD** (57 ms) | gone | still at `R.loaded`: knee (51 %, 72 %). Under 1 mm of movement | pitch back to level by hit+50 | 1 |
| hit+85 to hit+135 | **5 DROP** | | back down `LINE` from `R.loaded` to `R.cock` (smoothstep). The knee leaves the bottom edge at about hit+100. The shin folds back under (to `R.cock`'s) over the first 80 % | level | 1 |
| hit+135 to hit+215 | away | | `R.cock` to `R.gone` (smoothstep), all under the picture | | 1 until hit+160, then to 0 by hit+260 (smoothstep) |
| no hit by 260 | miss | | 260 to 323: back down `LINE` to `R.cock` (smoothstep), shin folding under with it; 323 to 365: to `R.gone`. No load, no overshoot | no cue | 1 until 290, then to 0 by 380 |

### 4.1 The cues, exactly

```ts
flyingKnee: def(kneeAnim, [
  // A: the wind-up. The view dips and drops.
  { at: 0, sound: ['kick_swing', 1.05, 1.08, 0.04], cam: [-0.100, 0, 0], camY: [-0.04, 0.10] },
  // B: the drive, as the hold ends. The view tips up with the knee and rises.
  { at: 0.048, cam: [0.180, 0, 0.020], fov: [3.0, 0.14], camY: [0.05, 0.30] },
  // C: the hit. A nod into him, a hard short punch and shake. Nothing after it.
  { at: 'hit', cam: [-0.050, 0, 0], fov: [5.5, 0.12], shake: 0.9 },
], { kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45, chamberLeg: 'L' }),
```

- `chamberLeg` is 2.1's change: leave it out until that lands (`tsc` refuses it before).
- **No `afterHit` cue.** The fields stay in the engine; this move does not use them any more.
- Why B is 0.180 and not 0.140: a camera cue is a kick on a spring that is already swinging back from A. At 48 ms the
  spring is still at -2.5 degrees, so +10.3 degrees of cue gives the owner's **+8.0 degrees** on screen. Measured: lowest
  -5.7 degrees (at 0), highest +8.2 (at 57 ms).
- Sums (law 8): pitch 0.100 + 0.180 + 0.050 = **0.330 rad** (cap 0.45), yaw 0, roll 0.020 (cap 0.20), FOV 8.5 (cap 9).
- Exact: the three moments (0, the hold's end, the hit), the signs, no cue after the hit. Start values, tune inside the
  three passes and keep the sums: the sizes, the shake (the boost kick's is 0.75; this one is to be the hardest), the
  two `camY` (the wind-up drop is the owner's; the rise on the drive is mine, drop it if it softens the hit).
- The hit sounds are played by the strike code, not by a cue. Leave them.

### 4.2 Speeds, so nothing pops

Right knee on the drive: 0.66 m in 30 ms, top speed 32 m/s (0.18 m between two 240 Hz steps; law 6 allows under 0.30).
Left knee on the rise: 0.55 m in 32 ms. Both `rest` poses are close under the picture on purpose: a knee that starts
from a hanging leg (0.95 m under the eye) has to move 1 m in 30 ms and pops (0.40 m a step).

### 4.3 A late hit

With the hit at 80 the leg has all the time it needs. With a later hit there is less: `R = 0.365 - hit time` (s). When
`R` is under 0.26, multiply every after-hit time **past the 28 ms load** by `s = (R - 0.028) / 0.232` (the load stays 28
ms). A hit at 260: `s` = 0.33, the hold ends at hit+47, the knee is back at `R.cock` by hit+64 (top speed 54 m/s, still no
pop), the gun rises from hit+72. I did not run this case in the harness; check 12 below does.

### 4.4 A high or low target (`f.aim`)

Add `clamp(f.aim × 0.6, -0.10, +0.12)` to the y of `R.strike` (and so to `LINE`'s end). Nothing else moves.

## 5. Checks, each with its number

All are sums over the animation (the 240-steps-a-second run `metrics.ts` uses): put them in `air.test.ts`. Cost: under 1
second together. "Measured" is the scratch build of this sheet.

| # | Check | Passes when | Measured | Catches |
|---|---|---|---|---|
| 1 | Right knee's highest spot on screen vs the left knee's highest | right is higher by **12 % of the screen height** or more | 16.7 % (63.9 % vs 80.7 % down) | "a rising thigh": no second, higher knee |
| 2 | Left knee peaks first, in the lower left | its peak is between 30 and 46 ms, at (35 %, 81 %) within 3 % | 32 to 46 ms, (35 %, 81 %) | both knees up together (the dive kick's tuck) |
| 3 | The switch: left knee leaving its peak to right knee at full reach | **36 ms** or less | 32 ms (46 to 78) | a slow, floaty change of legs |
| 4 | Right knee not seen before the switch | not in the picture before 70 ms | enters at 73 ms | the right knee creeping up early |
| 5 | Right shin's outward tilt from the thigh's upright plane, strike to the end of the hold | **40 to 52 degrees**, to the right | 46 | a shin folded straight under (the old knee) or flung flat (a roundhouse) |
| 6 | The calf shows | at the strike: the shin's back faces the camera 0.6 or more (dot of the back's normal with the line to the eye); 60 % or more of the shin in the picture; on screen 30 degrees or more between the thigh's and the shin's lines | 0.73; 71 %; 38 degrees | the shin hidden behind the thigh |
| 7 | Left shin stays straight | its tilt is within 10 degrees of 0 for the whole move | 8 at most | both shins splayed: no contrast |
| 8 | Reach | `hypot(knee.x, knee.z)` of the right knee at `impactAt` is 0.55 within 0.03 (`reachOf('flyingKnee')`, section 2.2) | 0.550 | the knee stopping short of him or buried in him |
| 9 | Not a kick | while the right knee is in the picture its ankle is 0.04 m or more **behind** it (`ankle.z - knee.z >= 0.04`); the right knee's fold at the strike is 60 degrees or less; **no ankle of either leg is ever in the picture** | 0.069 m; 49 degrees; 0 steps | the foot swinging ahead of the knee: a front kick |
| 10 | Dead stop | the right knee moves under 1 mm from 80 ms to the hit, and from hit+28 to hit+85 | 0 | drift, shudder, a knee that keeps rising after the hit |
| 11 | Camera | pitch sum 0.45 rad or less; the hit cue's pitch is negative; no cue has `afterHit`; yaw sum 0; roll sum 0.02 or less; FOV sum 9 or less | 0.330; -0.050; none; 0; 0.020; 8.5 | the old upward follow coming back; going over the knee's cap |
| 12 | Late hit (4.3) | with the hit at 260: at the last step no knee or ankle in the picture, `dip` 0.05 or less, biggest step under 0.30 m | not run | the leg vanishing in mid-air when the move ends |
| 13 | The nine laws (`laws.test.ts`, `flyingKnee` in `DONE`) | no failure, with 2.1's change. Without it: exactly the two law 1 lines | hold 0.021 s, extendTime 0.033 s, extendPath 0.66 m, peakSpeed 32 m/s, speedUp 1.43, lead 0.35 m, face 5.2 degrees, impactError -0.001 s, load 0.055 m on a hit and 0 on a miss, impactOnScreen, recoil, offLine 0.000 m, gunClear 1.0, clearances thigh 0.42 / shin 0.45 / ankle 0.64 m | everything else |

Then the pictures, with our tools only (the job's own port, `OP2_NO_HMR=1`; restart Vite after an edit):

| View | Cost | Proves |
|---|---|---|
| Six stills of the key poses in section 4 (1, 2 at 74 ms, 3, 3b, 4 at hit+50, 5 at hit+112), 1440x900, as one contact sheet beside the one handed over | 1 to 2 min | each pose is where this sheet says |
| V1 slow strip (plan 8.3, `KICK=flyingKnee KICK_SLOW=8`: the switch is 2 frames at real speed) | 2 min | the order: left up, switch, right higher, stop, drop |
| V2 real time hit, V3 real time miss (plan 8.3) | 1 min each | it reads at speed; the miss has no load |
| V4 in the game and the two videos (plan 8.3), final pass only, **after the new backward throw is merged** | 2 + 4 min | the knee meets him and he leaves straight back |

`tsc` (3 s) and the whole suite (30 s) before the report. At most 3 refine passes.

## 6. Reads wrong, avoid

- **One leg only.** No left knee first: it is the old knee.
- **Both knees up together.** The right knee must be under the picture until 70 ms. Two knees side by side is the dive
  kick's chamber.
- **The right knee no higher than the left.** The second knee is the big one: 12 % of the screen higher or more.
- **The right shin straight under the thigh**, hidden: "a rising thigh". Or the tilt arriving while the knee is in view:
  that is a wobble. It is turned out before the knee is seen and stays turned out until the drop.
- **The shin out past 52 degrees**, or level: a roundhouse.
- **A boot in the picture**, or any foot ahead of its knee on the right leg: a kick.
- **The left leg stabbing forward.** Its lower leg points forward and down while the knee **falls**; it is under the
  picture 15 ms after the strike and not drawn from 130.
- **A knee that floats.** The drive is 30 ms, slow then fast, on one straight line toward the middle of the picture, not
  across it.
- **Anything moving in the flight or the hold.** Rock still, then the 28 ms knock-back, then rock still.
- **The view tipping up after the hit**, or any camera cue after it. The hit is a nod down and a punch, over in 0.12 s.
- **The knee rising again after the hit**, or staying up past hit+135.
- **The gun in view** while a leg is in the middle of the picture, or rolled or twisted by the move.
- **A far, small knee.** Flat reach is 0.55 m: the thigh is about a fifth of the screen wide. Not 0.8 m out.

## 7. The dive kick goes back to its old animation

Owner: the dive kick is to be as it was before the animation job. That is the P0 copy, commit `526b3e60d`, file
`src/weapons/viewmodels/kicks/air.ts`. Branch `kick-parkour` (head `c6cfdffdb`) still has it byte for byte: the only
change to that file since P0 is the knee's `camPitch`. Restore exactly these four pieces
(`git show 526b3e60d:src/weapons/viewmodels/kicks/air.ts`):

| Lines at `526b3e60d` | What |
|---|---|
| 21 to 35 | `POSES.diveKick` (hips, `start`, `chamber`, `thrust`, `stow` for L and R, `toeStart`, `toeThrust`) |
| 84 to 121 | `diveAnim` (driven by `f.u`, with the 95 Hz flutter and `dipOf(u, 0.66)`) |
| 269 to 270 | the `hitCue(fov, shake)` helper |
| 285 to 288 | the entry: `diveKick: def(diveAnim, [{ at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], cam: [-0.055, 0, 0.025], fov: [6.2, 0.18] }, hitCue(6.8, DIVE_KICK.shake)], { kind: 'thrust', leg: 'R', face: 'sole' })` |

It needs `along`, `clamp01`, `lerp3`, `dipOf` and `setLeg` from `./solve` (unchanged since P0) and the scratch vectors
`_a`, `_h`, `_toe`, `_pole`.

What goes with it:

- **Take `diveKick` out of `DONE`.** The old animation breaks 15 law lines (measured: fold 0.857, extendTime 0.279,
  lead -0.428, pop 0.611 and others). It is kept by the owner's choice, like the stomp. `air.test.ts`'s "all seven air
  moves DONE" becomes six.
- Remove the new dive code that nothing else uses (`DIVE_SPEC`, `DIVE_TIMES`, the new `POSES.diveKick`, `TOE.sole` if
  only the dive used it). `airFootReach('diveKick')` still works: `POSES.diveKick.thrustR` exists in the old block.
- Not restored: the old times. `kickData.ts` keeps K1's (length 0.44, hit from 0.08). The old animation runs on `f.u`, so
  it plays 5 % slower than it did at 0.42 s, and the boots are out at 62 ms, before the hit can land. That is fine.
