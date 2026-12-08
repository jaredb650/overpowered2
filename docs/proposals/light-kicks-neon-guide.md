# Light ground kicks (`lightKick`, `lightSideL`, `lightSideR`): the animation build guide

For the builder (Gemini 4 Neon). Written by Fable, the planner, on 2026-12-07. This guide plus the code is all you get.
Build exactly what it says. Where it gives a number, use that number. Where it says "do not", do not.

**This is version 2 (2026-12-07, evening).** Version 1 is already built on branch `anim/light-kicks`. The owner watched
it and approved `lightKick` and rejected both side kicks. **Your job now is section 0.0: rebuild `lightSideL` and
`lightSideR` only.** Everything about `lightKick` in this guide is unchanged and is kept only as the record: do not
touch `lightKick`.

Every pose, time and screen spot below was measured: the three moves were built once in a scratch copy from these exact
numbers, run through `metrics.ts` (all nine laws pass, section 8) and looked at as slow-motion sheets with
`tools/scripts/kick-sheet.mjs`. The scratch copy was thrown away; you build the real one.

Words used. View space: x right, y up, -z ahead, metres from the eye (`types.ts`). Screen spots are (across %, down %) of
1440x900 from the top left corner, worked out as `across = 50 + 50·x / (0.887·depth)`, `down = 50 − 50·y / (0.554·depth)`,
`depth = −z` (`metrics.ts`, `PIC_X`, `PIC_Y`). A spot over 100 % down is below the picture. Screen spots are for the
**ankle joint** and the **knee**; the boot reaches 0.1 to 0.25 m past the ankle. Times are milliseconds from the press.

---

## 0. Rules for this job

### 0.0 Version 2: what the owner said, what was wrong, what you change

What the owner said about version 1 at real speed:

- "Front kick looks ok." `lightKick` is approved. **Do not change one character of `lightKickAnim`, `POSES.lightKick`,
  `LK`, `LIGHT_KICK` or the `lightKick` row of `DEFS`.**
- `lightSideR`: "a kick coming down from the top right corner, that's obviously ridiculous, it's a physiologically
  impossible kick." The owner could not tell what the move was and took the foot for a hand.
- `lightSideL`: "same problem, it looks like it's coming from where your shoulder should be."

What was wrong in version 1 (my plan's fault, not the build's):

1. The swing plane was tilted 28 degrees **down**. The boot came in at shoulder height (`mid` y -0.071, 59 % down the
   screen) and chopped down like an axe. No real low kick starts at the shoulder.
2. The boot left through the bottom edge 30 ms after contact, so at real speed the player saw a sole poke in from an
   upper corner and then a dark stub at the bottom. Never a leg crossing the screen.

Version 2 is a **low round kick, level, coming up from the floor side**: think of a fast shin kick to the outside of
the thigh and hip. In one line: the boot comes **up into the picture through the bottom corner on the kicking side**,
whips across to low centre at hip height, carries on **level** to the far side, hangs there for about 30 ms, then drops
straight down out of the picture.

| | version 1 (rejected) | version 2 (build this) |
|---|---|---|
| Chamber ankle `ch` | [0.32, -0.14, -0.22] (heel above the hip) | **[0.40, -0.32, -0.20]** (heel at hip height, wide) |
| Entry point `mid` | [0.46, -0.071, -0.70], screen (87, 59): shoulder height | **[0.50, -0.297, -0.77], screen (87, 85): bottom corner** |
| Contact `imp` | [0.04, -0.30, -0.96], screen (52, 78) | **[0.04, -0.25, -0.96], screen (52, 74)** |
| End of follow-through `end` | [-0.34, -0.50, -0.62], screen (19, 123): below the picture | **[-0.42, -0.225, -0.74], screen (18, 77): in the picture** |
| Plane of the swing | 28 deg down toward the far side | **5.5 deg, rising: 4.5 deg up along the boot's travel** |
| Highest the ankle ever is | y -0.071 | **y -0.225** |
| The knee during the whip | | **never above y -0.31; it dips under the shin, out of the picture** |
| Boot in the picture after contact | 30 ms | **about 135 ms** (to 221 ms on a hit) |
| `duration` / `impactAt` / `liveEnd` | 0.250 / 0.083 / 0.133 | **0.265 / 0.087 / 0.137** |
| Whip (hold end to contact) | 26.5 ms | **30.5 ms** |
| Follow-through `LS.follow` | 70 ms | **85 ms** |
| `LS.exp` | 1.4 | **1.35** |
| Gun comes back | from 170 ms | **from 215 ms** (after the leg has dropped) |
| Camera, FOV, shake, sounds | | **unchanged** (`lightSideCues` stays as it is) |

The exact edits, all of them (sections 3.2, 4.2, 6.1 and 8.2 hold the full text):

1. `kickData.ts`, `LIGHT_SIDE`: `duration: 0.265`, `impactAt: 0.087`, `liveEnd: 0.137`. Nothing else in that file.
2. `ground.ts`, `POSES.lightSide`: replace the whole entry and its comment with section 4.2's (one new key, `hipStow`).
3. `ground.ts`, `LS`: `exp: 1.35`, `follow: 0.085`.
4. `ground.ts`, `lightSwingAnim`: replace the last branch (the stow, `else { ... }`) and the `out.dip` line with
   section 6.1's. Update the function's comment. Every other line of the function stays.
5. `ground.test.ts`: the three test edits of section 8.2 (v2).
6. The note that lists the kicks: say the side kicks are low, level and rising.

That is the whole job. `git diff anim/light-kicks -- src/weapons/viewmodels/kicks/ground.ts` must show changes only
inside `POSES.lightSide`, the `LS` line and `lightSwingAnim` (section 8.3).

- **Branch.** Keep working on the existing branch `anim/light-kicks` (your version 1 build is its last commit). Do
  **not** reset it to `origin/dev`. This guide is on branch `plan/light-kicks-anim-v2`, one commit on top of
  `anim/light-kicks`: in your worktree, `git checkout anim/light-kicks && git merge plan/light-kicks-anim-v2` (a
  fast-forward) brings it in. Commit your work on `anim/light-kicks`.
- **Port.** Your own Vite on **5286**: `OP2_NO_HMR=1 npx vite --port 5286 --strictPort`. Never 5173, 5283 or 5285.
  Restart it after editing `src` and before any picture. Stop it when you finish (kill the process listening on 5286,
  nothing else).
- **`TMPDIR=/tmp` in front of every `tools/sheet.mjs` and `tools/shot.mjs` command.** Without it the browser's socket
  path is too long and the browser does not start.
- **Node 22:** `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`, then `npm ci`.
- **Pictures with our tools only:** `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port 5286`.
  Never your own browser.
- **No co-op runs, no parity run:** never `coop-all.mjs`, `coop-fx-matrix`, `solo-parity`. This job changes no game rule.
- **No push.** Commit on `anim/light-kicks` only. Never `git add -A`, `git add .`, `git commit -a`, `git stash`. One plain
  sentence per commit, trailer `Co-Authored-By: Gemini 4 Neon <noreply@google.com>`.
- **At most 3 refine passes** after the first full build. A pass is: run the finish line (section 9), fix what failed, run
  it again. After the third, stop, keep the best version and list what is still wrong.
- **Stuck rule.** The same error 3 times, or 20 minutes on one thing without progress: stop, write `STUCK: <why>` at the
  top of the progress file, and finish with a report.
- **Progress file:** `tools/out/light-kicks-anim/PROGRESS.md`. Plain running notes of what you are doing right now,
  updated as you go.
- **Review media:** `tools/out/review/light-kicks-anim/` (section 9 lists the files).
- **Do not change this plan.** If a number here cannot be met, keep the plan's pose and say so in the report with the
  measured value. Do not redesign a kick.

### 0.1 What you may touch, and what you may not

You may edit only these files:

| File | What changes |
|---|---|
| `src/core/gameplay.ts` | (version 1, done) three names added to `KickMove`. **Version 2: no change** |
| `src/weapons/melee/kickData.ts` | version 2: three numbers of `LIGHT_SIDE` (section 3.2) |
| `src/weapons/viewmodels/kicks/ground.ts` | version 2: `POSES.lightSide`, `LS`, the stow branch and dip line of `lightSwingAnim` (sections 4.2, 6.1) |
| `src/weapons/viewmodels/kicks/ground.test.ts` | version 2: three edits to the light side kick's tests (section 8.2) |
| `docs/notes/weapons.md` or the note that lists the kicks (`grep -rn "roundhouse" docs/notes`) | a short paragraph on the three moves |

**Do not:**

- **Do not edit `thrustAnim`, `swingAnim`, `kneeAnim`, `legSweepAnim`, `tackleAnim`, `hopAnim`, `stompAnim`,
  `roundhouseCues`, `sweepCues`, or any existing entry of `POSES` or `DEFS`.** The heavy kicks (`kick`, `backKick`,
  `roundhouseL/R`), `groundKnee`, `legSweepL/R`, `slideTackle`, `hopOver` and `stomp` stay exactly as they are. The light
  kicks get their **own new functions**, even though they look like copies. Do not "share code" by adding parameters to
  the old functions. Section 8.3 checks this with `git diff`.
- **Version 2: do not touch `lightKickAnim`, `POSES.lightKick`, `LK`, `LIGHT_KICK`, `lightSideCues` or any `DEFS` row.**
  The front kick is approved; the side kicks keep their camera, FOV, shake and sounds.
- **Do not touch `air.ts`, `parkour.ts`, `metrics.ts`, `solve.ts`, `types.ts`, `laws.test.ts`, `legs.ts`.**
- **Do not touch `src/weapons/melee/Kick.ts`.** Which key plays a light kick (Tap F), its damage, its stagger and its hit
  sound in the game are another job. Nothing in the game plays these three moves when you are done; they play on the
  viewmodel test page and in the tests. That is the finish line.
- **No hold-and-release.** A light kick has no charge pose and no "held chamber waiting for a release". The chamber hold
  is the fixed 12 ms of law 2, nothing more.
- **No new law limits.** Do not add a `slow` block or a `camPitch`/`camYaw` cap to the light kicks' law specs. They pass
  the standard marks.
- **No leg roll, no twist of the boot about the shin, no change of the camera rig.**

---

## 1. What these kicks are for

The light ground kick is the shooter's jab. Tap F with an enemy in front of you: a fast, short kick that staggers him
and leaves him standing right there, in blade range. It must read, at a glance, as **lighter, quicker and
shorter-commitment** than the Sparta kick and the roundhouse:

- It is over sooner (about 30 % shorter).
- It lands lower on the screen (belly and hip, not chest).
- It does not drive through him. The front kick snaps to full length and comes straight back. The side kick is a low,
  level whip at hip height that comes up from the floor side, crosses the bottom third of the screen and drops away.
- The camera barely moves, the field of view barely punches, and the sound is higher and quieter.

Three moves:

| Move | Keys (wired later, not by you) | Leg | Strikes with | One line |
|---|---|---|---|---|
| `lightKick` | none or W, tap F | right | sole | Front snap kick to the belly. Knee up low right, boot snaps out to low centre, straight back. |
| `lightSideL` | A, tap F | right, travelling right to left | instep | Low round kick. Boot comes up through the bottom right corner, whips level across low centre at hip height, ends low left, drops out. **Never above 70 % down the screen.** |
| `lightSideR` | D, tap F | left, travelling left to right | instep | The exact mirror of `lightSideL`. |

The leg convention is the roundhouse's (`roundhouseL` = right leg moving +X to −X, `law.leg: 'R'`).

---

## 2. Visual contrast table: jab against haymaker

Heavy numbers are measured on `origin/dev`. Light numbers are measured on the scratch build of this guide.

### 2.1 `lightKick` against the Sparta `kick`

| | Sparta `kick` | `lightKick` | What the player feels |
|---|---|---|---|
| Whole move | 320 ms | **225 ms** | over a third sooner |
| Chamber complete | 50 ms | **38 ms** | |
| Boot lands | 90 ms | **74 ms** | |
| Leg back at the chamber | 220 ms | **174 ms** | |
| Chamber: knee on screen | (77, 73) | **(82, 81)** | lower, tighter to the corner |
| Chamber: ankle | [0.10, −0.52, −0.40] | [0.10, −0.54, −0.38] | lower and closer in |
| Contact: ankle | [0.02, −0.10, −1.04], screen (51, 59) | **[0.03, −0.32, −0.95], screen (52, 80)** | lands a fifth of the screen lower: belly, not chest |
| Contact: knee | on screen (56, 75) | **below the picture (58, 107)** | only shin and boot show: a shorter leg in the picture |
| Path, chamber to contact | 0.77 m | **0.615 m** | 20 % shorter |
| Forward reach of the ankle | 1.04 m, carries to 1.08 on a miss | **0.95 m, stops dead on a miss** | snap, no drive-through |
| Peak boot speed | 33 m/s | 33 m/s | as fast, over less distance |
| After a hit | pushed back 0.06 m, re-straightens, holds, returns | **pushed back 0.05 m, settles to 0.02 m short, returns** | bounces off him, does not shove |
| Camera pitch (sum of cues) | 0.078 rad | **0.030 rad** | |
| Camera roll (sum) | 0.070 rad | **0.022 rad** | |
| Camera yaw (sum) | 0.016 rad | **0.006 rad** | |
| FOV punch (sum) | 8.4 deg | **3.6 deg** | |
| Shake on hit | 0.36 | **0.16** | |
| Swing sound `kick_swing` | volume 1, pitch 1.00 | **volume 0.7, pitch 1.32** | higher, shorter whip |
| Hit sound `kick_hit` | volume 1, pitch 1.00 | **volume 0.72, pitch 1.25** | a slap, not a thud |
| `LEG_REACH` row | 1.0 | **0.9** | |

### 2.2 `lightSideL/R` against `roundhouseL/R` (version 2)

| | `roundhouse` | `lightSide` v2 | What the player feels |
|---|---|---|---|
| Whole move | 340 ms | **265 ms** | |
| Chamber complete | 70 ms | **42 ms** | |
| Boot lands | 110 ms | **87 ms** | |
| Plane of the swing | tilted 8 deg down toward the far side | **tilted 5.5 deg up toward the far side** | level, a touch rising: a kick off the floor, not a chop |
| Chamber: knee on screen | (82, 87) | (76, 95) | lower |
| Where the boot enters the picture | right edge at eye height, (84, 54) | **bottom right corner, (90, 87) at 71 ms** | from the leg's side, not the shoulder's |
| Contact: ankle | [0.04, -0.10, -1.00], screen (52, 59) | **[0.04, -0.25, -0.96], screen (52, 74)** | hip and thigh height, not ribs |
| End of the follow-through: ankle | [-0.50, -0.176, -0.76], screen (13, 71) | **[-0.42, -0.225, -0.74], screen (18, 77)** | shorter reach, lower |
| Boot hangs at the end | until about 225 ms (115 ms after contact) | **until about 195 ms, gone by 225 ms** | |
| Path, chamber to contact | 1.18 m | **1.13 m** | |
| Whip time | 25.5 ms | 30.5 ms | |
| Follow-through time | 115 ms | **85 ms** | |
| Camera yaw (sum) | 0.118 rad | **0.042 rad** | the view does not swing with the leg |
| Camera roll (sum) | 0.097 rad | **0.030 rad** | |
| Camera pitch (sum) | 0.052 rad | **0.018 rad** | |
| FOV punch (sum) | 8.8 deg | **3.6 deg** | |
| Shake on hit | 0.42 | **0.18** | |
| Swing sound `kick_swing` | volume 1, pitch 1.12 | **volume 0.7, pitch 1.38** | |
| Hit sound `kick_hit` | volume 1, pitch 1.00 | **volume 0.72, pitch 1.28** | |
| `LEG_REACH` row | 1.0 | **0.9** | |

The side kick now crosses as much of the screen's width as the roundhouse does (that is what makes it readable at real
speed). It is told apart by being 15 % of the screen lower, 75 ms shorter, and by the small camera and the higher sound.

Honest limits. Law 3 asks every swing for a 0.9 m path and every thrust for 0.55 m, and law 1 asks for the knee in the
picture at the chamber. So the light kicks cannot be made much shorter in metres or start from a hidden chamber. The
"light" read comes from time, height, the short follow-through, the camera and the sound. Do not try to shrink the
paths further: the laws will fail.

---

## 3. `gameplay.ts` and `kickData.ts`

### 3.1 `src/core/gameplay.ts`

Add to the `KickMove` union, right after `'kick'`:

```ts
  | 'lightKick'
  | 'lightSideL'
  | 'lightSideR'
```

### 3.2 `src/weapons/melee/kickData.ts`: two new blocks

Put them right above `export const LEG_SWEEP`. These carry **only** what the animation needs. Damage, force, reach from
the eye, stagger and hit-stop are the mechanics job's: do not invent them.

```ts
/**
 * Light front snap kick (Tap F; the jab). Animation numbers only: its damage, stagger and reach are set by the job that
 * wires the key. Times sit so that the measuring grid (240 steps a second) lands just after `impactAt`.
 */
export const LIGHT_KICK = {
  duration: 0.225,
  chamberEnd: 0.038,
  impactAt: 0.074,
  liveEnd: 0.125,
  cooldown: 0.04,
  shake: 0.16,
} as const;

/** Light low side kick (A or D + Tap F), `lightSideL` and `lightSideR`. Animation numbers only, as `LIGHT_KICK`. */
export const LIGHT_SIDE = {
  duration: 0.265,
  chamberEnd: 0.042,
  impactAt: 0.087,
  liveEnd: 0.137,
  cooldown: 0.04,
  shake: 0.18,
} as const;
```

| | `duration` | `chamberEnd` | `impactAt` | `liveEnd` | `impactAt − chamberEnd` (must be ≥ 0.03) |
|---|---|---|---|---|---|
| `LIGHT_KICK` | 0.225 | 0.038 | 0.074 | 0.125 | **0.036** |
| `LIGHT_SIDE` (version 2) | 0.265 | 0.042 | 0.087 | 0.137 | **0.045** |
| `KICK` (for comparison, unchanged) | 0.32 | 0.05 | 0.09 | 0.17 | 0.04 |
| `ROUNDHOUSE` (unchanged) | 0.34 | 0.07 | 0.11 | 0.19 | 0.04 |

**Do not round these times** (not to 0.04, 0.075 or 0.08). `metrics.ts` samples at 240 steps a second and reads the
contact at the step nearest `impactAt`. With `impactAt` 0.080 that step falls 0.8 ms *before* the boot arrives and law 5
reads the hit load as 0.025 m (fails). With 0.074 and 0.087 the step falls just after (0.087 s is step 21 at 0.0875 s).
This was found the hard way.

### 3.3 `kickData.ts`: seven table rows

`tsc` refuses the build until each `Record<KickMove, …>` has the new names.

```ts
// KICK_SOURCE_OF  (placeholders until the mechanics job: nothing plays these moves yet)
  lightKick: 'kick',
  lightSideL: 'roundhouse',
  lightSideR: 'roundhouse',

// TIMES
  lightKick: times(LIGHT_KICK.duration, LIGHT_KICK.chamberEnd, LIGHT_KICK.impactAt, LIGHT_KICK.liveEnd),
  lightSideL: times(LIGHT_SIDE.duration, LIGHT_SIDE.chamberEnd, LIGHT_SIDE.impactAt, LIGHT_SIDE.liveEnd),
  lightSideR: times(LIGHT_SIDE.duration, LIGHT_SIDE.chamberEnd, LIGHT_SIDE.impactAt, LIGHT_SIDE.liveEnd),

// LEG_REACH
  lightKick: 0.9,
  lightSideL: 0.9,
  lightSideR: 0.9,
```

`timesOf('lightKick')` then returns `{ duration: 0.225, chamberEnd: 0.038, impactAt: 0.074, liveEnd: 0.125 }` and
`timesOf('lightSideL')` / `timesOf('lightSideR')` return `{ duration: 0.265, chamberEnd: 0.042, impactAt: 0.087, liveEnd: 0.137 }`.

About `LEG_REACH` 0.9. The table's 1.0 for the heavy kicks goes with an ankle 1.04 m (Sparta) and 1.00 m (roundhouse)
ahead of the eye at contact. The light kicks' ankles are 0.95 and 0.96 m ahead (unchanged in version 2): nine tenths of the Sparta kick's, so
0.9. Ground kicks are not struck by the leg contact rule (`LEG_CONTACT_MOVES`), and you do not add the light kicks to
that list. Inside `ground.ts` the name `LEG_REACH` is a different thing: the leg's full length from `solve.ts` (0.857 m).
Do not mix them up, and do not import the `kickData` one into `ground.ts`.

After 3.1 to 3.3 the only `tsc` error left is `kicks/index.ts`: "missing lightKick, lightSideL, lightSideR". Section 7
fixes it. No other file needs a row (checked: `Kick.ts`'s switches all have a `default`).

---

## 4. `ground.ts`: the small edits and the poses

### 4.1 Three one-line edits to existing lines (the only ones allowed)

```ts
import { KICK, LEG_SWEEP, LIGHT_KICK, LIGHT_SIDE, ROUNDHOUSE, SLIDE_TACKLE, STOMP, timesOf } from '../../melee/kickData';

export type GroundMove =
  | 'kick' | 'groundKnee' | 'backKick' | 'roundhouseL' | 'roundhouseR' | 'slideTackle' | 'legSweepL' | 'legSweepR'
  | 'hopOver' | 'stomp' | 'lightKick' | 'lightSideL' | 'lightSideR';

const GROUND_DONE: readonly KickMove[] = [
  'groundKnee', 'kick', 'backKick', 'roundhouseL', 'roundhouseR', 'slideTackle', 'legSweepL', 'legSweepR', 'hopOver',
  'lightKick', 'lightSideL', 'lightSideR',
];
```

Adding the three names to `GROUND_DONE` is what makes `laws.test.ts` hold them to the nine laws. Do not edit
`laws.test.ts`.

### 4.2 New entries in `POSES`

Add these two entries to `POSES`, after `legSweep` and before `hop`. Do not change any other entry.

```ts
  /**
   * Light front snap kick (the jab): right knee to the low right corner, sole snaps out along one line to belly height at
   * low centre, stops dead, straight back. Lower target and 20 % shorter line than the Sparta kick.
   */
  lightKick: {
    hipCh: [0.14, -0.46, -0.08],
    hipOut: [0.12, -0.54, 0.12],
    chamber: [0.10, -0.54, -0.38],
    out: [0.03, -0.32, -0.95],
    poleCh: [0.04, 0.44, -0.90],
    poleOut: [0.18, 1.0, 0.18],
    toeUp: [0, 0.70, -0.70],
    toeSole: [0, 0.88, 0.47],
  },
  /**
   * Light low side kick (v2): a low round kick on one plane tilted 5.5 deg, rising 4.5 deg along the boot's travel
   * (y = -0.25 - 0.0802 (x - 0.04) - 0.0541 (z + 0.96)). Written for L (right leg, +X -> -X): up through the bottom right
   * corner, level across low centre at hip height, to low left, then straight down. `ch`, `mid`, `imp` and `end` lie on
   * that plane; the ankle is never above y = -0.225 and the knee passes UNDER the shin in the whip (`poleMid` y -0.5).
   */
  lightSide: {
    hipCh: [0.13, -0.33, -0.20],
    hipImp: [-0.14, -0.42, -0.12],
    hipEnd: [-0.16, -0.48, -0.06],
    hipStow: [-0.14, -0.62, 0.04],
    ch: [0.40, -0.32, -0.20],
    mid: [0.50, -0.297, -0.77],
    imp: [0.04, -0.25, -0.96],
    end: [-0.42, -0.225, -0.74],
    stow: [-0.36, -0.92, -0.45],
    poleCh: [0.30, 0.05, -0.90],
    poleMid: [0.80, -0.50, -0.60],
    poleImp: [0.90, 0.20, 0.40],
    poleEnd: [-0.40, 0.80, -0.40],
  },
```

What each number is for, so you do not "tidy" one:

- `lightKick.chamber` y −0.54 and `out` y −0.32: together they keep the kick's line shallow enough that the ankle leads
  the knee by 0.19 m (law 4 needs 0.15). With the chamber at −0.57 and the target at −0.30 the lead measured 0.139: fail.
- `lightKick.out` y −0.32 at depth 0.95 is 61 % of the way from the middle to the bottom edge. Law 5 allows 70 %. Do not
  go lower.
- `lightSide.ch` [0.40, −0.32, −0.20]: the heel is at hip height and wide of the hip (hip to ankle 0.27 m), so the leg
  starts **low**. Version 1's heel was at y −0.14, above the hip, and that is where the "from the shoulder" look began.
- `lightSide.mid` [0.50, −0.297, −0.77]: the point where the boot enters the picture, bottom right corner, screen
  (87, 85). Its y is the plane's y at that x and z; do not round it to −0.30.
- `lightSide.imp` y −0.25: hip and upper thigh, 74 % down the screen. The roundhouse lands at 59 %, the leg sweep on the
  floor at about 85 %.
- `lightSide.end` [−0.42, −0.225, −0.74]: **in the picture**, screen (18, 77). The boot must be seen arriving there.
- `lightSide.poleMid` y −0.50: this sends the knee **under** the shin as the leg opens (the knee drops to y −0.68, below
  the picture, for about 15 ms). With a `poleMid` whose y is zero or positive the knee swings **over** instead, up to eye
  height at screen (69, 48): the same "limb from the shoulder" mistake with the knee. It also keeps law 6's `maxJump` at
  0.233 (limit 0.30). Do not change any pole.
- `lightSide.hipImp` [−0.14, −0.42, −0.12]: puts the shin square to the boot's travel at contact so the instep faces the
  target (law 4 `face` 2.7 deg).
- `lightSide.stow` [−0.36, −0.92, −0.45] and `hipStow`: the leg drops **straight down** from where it ended, staying
  0.45 m ahead of the eye. Version 1 and the first v2 try pulled the foot back toward the camera and it filled the corner
  of the picture, over the returning gun. The stow's slow start (section 6.1) keeps the boot on the swing's plane for
  law 7, which measures 120 ms after contact.

---

## 5. `lightKick`: moment by moment

One line, chamber to target. Nothing leaves that line between 38 ms and 174 ms (law 7 measured 0.000 m off it).

| # | Pose | ms | Ankle (view space) | Ankle on screen | Knee on screen | What moves, and how | What it is for |
|---|---|---|---|---|---|---|---|
| 0 | **Rest** | 0 | [0.22, −0.90, 0.10] | off screen | off screen | Leg hidden below and behind the eye. Gun starts to dip. | |
| 1 | **Chamber** | 0 → 38 | to [0.10, −0.54, −0.38] | below the picture (65, 178) | rises into the low right corner, **(82, 81)** at 38 | Knee comes up fast and slows into place (`easeOut3`): 80 % of the lift is done by 16 ms. Hip, pole and toe blend with it. Gun fully down by 20 ms. | The tell. The player sees a knee appear low right. Lower and further into the corner than the Sparta kick's (77, 73). |
| 2 | **Hold** | 38 → 50 | [0.10, −0.54, −0.38] | (65, 178) | (82, 81) | Nothing moves for 12 ms. | Law 2's beat. This is a fixed beat, not a held charge. |
| 3 | **Snap** | 50 → 74 | along the straight line to [0.03, −0.32, −0.95] | 62 ms: (58, 124); 70 ms: (53, 92); 74 ms: **(52, 80)** | drops out of the picture: 62 ms (83, 107), 74 ms (58, 107) | Distance along the line = `reach · lin^1.6` (`lin` 0 to 1 over the 24 ms): slow start, fastest at the end, 33 m/s at contact. The toe turns from "toes forward" to "sole forward" in the first half. | The strike. Sole first, into his belly, at low centre. The boot comes up into the picture from the bottom edge. |
| 4a | **Contact, hit** | 74 → 96 | pushed back 0.05 m along the line | (52, 81) → (52, 83) | below | Back 0.05 m on a quarter sine over 22 ms. | The load: the leg gives against a body. |
| 4b | **Settle, hit** | 96 → 112 | forward to 0.02 m short of full | (52, 82) | below | Eases forward 0.03 m over 16 ms (`smooth`). It does **not** re-straighten to full length and does **not** push past it. | A bounce off him. The Sparta kick re-straightens and holds; this one does not, and that is the difference. |
| 4c | **Contact, miss** | 74 → 114 | [0.03, −0.32, −0.95], dead still | (52, 80) | below | Stops exactly at full length and holds 40 ms. No carry past the target, no give. | A snap kick that found nothing: the leg locks out and hangs a beat. Law 5: no load on a miss. |
| 5 | **Recoil** | 112 (hit) or 114 (miss) → 174 | straight back down the same line to the chamber | 125 ms: (55, 105); 153 ms: (64, 168) | back into the low right corner, (84, 82) at 153 | `easeOut3`: fastest at the start. Back within 0.15 m of the chamber inside law 6's 140 ms after contact. | Clean retraction: out and back on one line, no circling. |
| 6 | **Drop** | 174 → 225 | to rest [0.22, −0.90, 0.10] | off screen | sinks out through the bottom by about 200 ms | `smooth` blend of ankle, hip, pole and toe to rest. Gun comes back up over the same 51 ms. | Leg gone, gun back, 95 ms sooner than the Sparta kick. |

Must not happen: the knee swinging sideways; the boot rising above 75 % down the screen; any carry past full length on
a miss; any pause at the chamber on the way back; the gun returning before 174 ms.

`f.aim` (the target's height): added to the target's y only (`out.y + f.aim`), exactly as the Sparta kick does.

### 5.1 The function

Add it after `thrustAnim` (do not change `thrustAnim`). This is the verified shape; type it as given.

```ts
/**
 * Light front snap kick (`lightKick`): chamber -> 12 ms hold -> accelerating line -> on a hit a 0.05 m give and a settle
 * 0.02 m short (no re-straighten, no shove); on a miss a dead stop at full length for 40 ms -> straight recoil -> drop.
 */
const LK = { hold: 0.012, exp: 1.6, recoil: 0.10, loadBack: 0.05, loadFor: 0.022, settle: 0.02, settleBy: 0.038, missOver: 0, missFor: 0.04 };
const lightKickAnim: KickAnim = (f, out) => {
  const P = POSES.lightKick;
  const R = POSES.rest;
  const T = timesOf('lightKick');
  const ch = T.chamberEnd;
  const holdEnd = ch + LK.hold;
  const imp = T.impactAt;
  const dur = f.duration;
  const t = f.t;
  const hT = hitClock(f, imp);
  out.L.visible = false;
  _ch.set(P.chamber[0]!, P.chamber[1]!, P.chamber[2]!);
  _out.set(P.out[0]!, P.out[1]! + f.aim, P.out[2]!);
  _dir.subVectors(_out, _ch);
  const reach = _dir.length();
  _dir.divideScalar(reach);
  const recoilEnd = imp + LK.recoil;
  if (t < ch) {
    const e = easeOut3(t / ch);
    lerp3(R.ankle, P.chamber, e, _a);
    lerp3(R.hip, P.hipCh, e, _h);
    lerp3(R.pole, P.poleCh, e, _pole);
    lerp3(R.toe, P.toeUp, e, _toe);
  } else if (t < holdEnd) {
    _a.copy(_ch);
    _h.set(P.hipCh[0]!, P.hipCh[1]!, P.hipCh[2]!);
    _pole.set(P.poleCh[0]!, P.poleCh[1]!, P.poleCh[2]!);
    _toe.set(P.toeUp[0]!, P.toeUp[1]!, P.toeUp[2]!);
  } else if (t < imp) {
    const lin = (t - holdEnd) / (imp - holdEnd);
    const s = Math.pow(lin, LK.exp);
    _a.copy(_ch).addScaledVector(_dir, reach * s);
    lerp3(P.hipCh, P.hipOut, lin, _h);
    lerp3(P.poleCh, P.poleOut, smooth(lin * 2), _pole);
    lerp3(P.toeUp, P.toeSole, clamp01(lin / 0.5), _toe);
  } else if (t < recoilEnd) {
    let alongLine = reach;
    if (hT >= 0) {
      if (hT < LK.loadFor) alongLine = reach - LK.loadBack * Math.sin((hT / LK.loadFor) * Math.PI * 0.5);
      else if (hT < LK.settleBy) alongLine = mix(reach - LK.loadBack, reach - LK.settle, smooth((hT - LK.loadFor) / (LK.settleBy - LK.loadFor)));
      else alongLine = mix(reach - LK.settle, 0, easeOut3((hT - LK.settleBy) / (LK.recoil - LK.settleBy)));
    } else {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const dt = t - imp;
      const maxOver = reach + LK.missOver;
      if (dt < LK.missFor) alongLine = Math.min(maxOver, reach * Math.pow(lin, LK.exp));
      else alongLine = mix(maxOver, 0, easeOut3((dt - LK.missFor) / (LK.recoil - LK.missFor)));
    }
    const frac = clamp01(alongLine / reach);
    _a.copy(_ch).addScaledVector(_dir, alongLine);
    lerp3(P.hipCh, P.hipOut, frac, _h);
    lerp3(P.poleCh, P.poleOut, frac, _pole);
    lerp3(P.toeUp, P.toeSole, frac, _toe);
  } else {
    const e = smooth((t - recoilEnd) / Math.max(0.04, dur - recoilEnd));
    lerp3(P.chamber, R.ankle, e, _a);
    lerp3(P.hipCh, R.hip, e, _h);
    lerp3(P.poleCh, R.pole, e, _pole);
    lerp3(P.toeUp, R.toe, e, _toe);
  }
  setLeg(out.R, _h, _a, _pole, _toe);
  out.dip = dipAt(t, 0.02, recoilEnd, dur);
};
```

---

## 6. `lightSideL` and `lightSideR`: moment by moment (version 2)

Written for `lightSideL` (right leg, moving from the player's right to the player's left). `lightSideR` is the same
with every x mirrored and the left leg (`s = −1`): its screen "across" values are `100 − across`.

What it is, in plain words: a low round kick. The knee lifts low on the kicking side. The shin whips out and around
**at hip height**, coming up into the picture through the bottom corner on the kicking side. The instep lands at low
centre. The leg carries on level to the other side, hangs a moment, and drops straight down. **At no time is any part of
the leg in the top two thirds of the screen** except the toe of the boot at contact (the boot stands about 0.2 m above
the ankle; its top reaches about 62 % down).

Every pose from the chamber to the end of the follow-through is on one plane, tilted 5.5 degrees: it **rises** 4.5
degrees along the boot's travel. The boot leaves it by at most 0.049 m, and only as the stow begins (law 7 allows 0.08).

| # | Pose | ms | Ankle (view space) | Ankle on screen | Knee on screen | What moves, and how | What it is for |
|---|---|---|---|---|---|---|---|
| 0 | **Rest** | 0 | [0.22, −0.90, 0.10] | off screen | off screen | Gun starts to dip (down by 16 ms). | |
| 1 | **Chamber** | 0 → 42 | to [0.40, −0.32, −0.20] | off the right edge, below (163, 194) | rises into the bottom right, **(76, 95)** | `easeOut3`: fast lift, slowing into place. Heel at hip height, wide of the hip (hip to ankle 0.27 m). | The tell: a knee low right. Nothing above 90 % down the screen. |
| 2 | **Hold** | 42 → 54 | same | same | (76, 95) | Still, 12 ms. | Law 2's beat. Not a held charge. |
| 3 | **Whip out** | 54 → 71 | curve out to the widest point [0.53, −0.31, −0.59] at 67 ms, then [0.52, −0.30, −0.73] at 71 | 58 ms: (133, 144); 63: (113, 114); 67: (100, 97); 71: **(90, 87)** | drops under the shin and out of the picture: (68, 135) at 63, (86, 171) at 67 | Position on the curve = `lin^1.35`. The shin opens outward at hip height. The boot comes **up through the bottom right corner**. | The boot appears low on the strike side, where a leg is. |
| 4 | **Whip across** | 71 → 84.5 | on to [0.04, −0.25, −0.96] | 75 ms: (80, 81); 79: (70, 77); 83: (57, 74); 84.5: **(52, 74)** | comes back in under the boot: (89, 112) at 79, (53, 103) at contact: below the picture | Still speeding up (43 m/s at contact). The path climbs 13 % of the screen's height while it crosses 38 % of its width. The leg reaches full length exactly at contact. The toe points along the shin, leaned 8 % toward the travel, so the instep leads. | The strike: instep and shin into his hip and thigh, travelling **across and slightly up**, at low centre. |
| 5a | **Contact, hit** | 87 → 109 | gives back 0.038 of the curve (0.053 m) | (52, 74) → (56, 74) | below | Back on a quarter sine over 22 ms, staying on the curve. | The load: the shin bites and stops. The boot stands still at low centre for a frame or two. |
| 5b | **Carry across, hit** | 109 → 169.5 | level along the curve to [−0.42, −0.225, −0.74] | 113 ms: (48, 73); 121: (37, 72); 133: (28, 73); 150: (21, 75); 167: **(18, 77)** | below, sliding off the bottom left | `easeOut3` from where it stopped: most of the distance in the first 30 ms, then slowing into the end. | The player sees the shin and boot cross the lower left of the screen, level. |
| 5c | **Carry across, miss** | 87 → 169.5 | same curve, no stop | 92 ms: (46, 73); 100: (37, 73); 113: (28, 74); 129: (22, 76); 150: (18, 77) | below | `easeOut3` over 82.5 ms: no slowing at the contact point, no give. | A miss sails through level and arrives at the far side about 20 ms sooner. |
| 6 | **Hang** | 169.5 → about 195 | [−0.42, −0.225, −0.74], moving under 2 cm | (18, 77) to (18, 79) | off the left edge | The stow has begun but its eased start (`smooth(lin²)`) moves almost nothing yet. | Reads as the end of the kick: the leg is seen, still, low left. |
| 7 | **Drop** | about 195 → 265 | straight down to [−0.36, −0.92, −0.45] | 208 ms: (17, 85); 217: (17, 93); 221: (16, 98); 225: out through the bottom | off screen | Down, not toward the camera: z only goes from −0.74 to −0.45. Boot keeps the angle it had. Gun starts back up at 215 ms, fully up at 265. | Leg gone, then gun back. The leg and the gun never share the corner. |

Must not happen:

- Any part of the leg in the **top half** of the screen at any time. The ankle is never above y −0.225; the knee is never
  above y −0.15. (Tests in 8.2 hold both.)
- The boot entering from the side edge at mid height, or from a top corner. It enters through the **bottom corner**.
- The boot travelling **downward** across the screen during the whip or the carry. It climbs to contact, then stays
  within 4 % of the screen's height.
- The boot gone from the picture before 200 ms.
- The foot coming back toward the camera in the drop (it grows and covers the corner).
- The knee swinging up over the shin during the whip.
- The camera swinging with the leg; any pause at the chamber beyond the 12 ms.

`f.aim` shifts the whole arc up or down, blended in over the whip (`aimY · w`), exactly as the roundhouse does.

Law 3's `extendTime` reads 33 ms for this move and law 5's `impactError` reads 0.001 s. The contact inside the function
is at `impactAt − 0.0025` (84.5 ms), as in the roundhouse: keep that offset.

### 6.1 The function and its cues

Version 2 changes four things in this block against what is on `anim/light-kicks`: the comment, the `LS` line, the last
branch (the stow) and the `out.dip` line. `lightSideCues` is unchanged. The whole function is printed so you can compare
line by line; `const R = POSES.rest` is still used by the chamber.

Both sit after `swingAnim` (do not change `swingAnim`). `swingPoint`, `placeHipAtDist`, `hitClock`, `dipAt`, `easeOut3`
and `smooth` are the helpers already in the file: use them, do not copy or change them.

```ts
/**
 * Light low side kick (`lightSideL/R`, v2): a low round kick on a plane rising 4.5 deg along its travel. Up through the
 * bottom corner on the kicking side, level across low centre at hip height, an 85 ms carry to the far side where it stays
 * in the picture, then straight down. `dir = -1` kicks right-to-left with the right leg; `+1` mirrors X.
 */
const LS = { hold: 0.012, exp: 1.35, follow: 0.085, loadArc: 0.038, loadFor: 0.022 };
function lightSwingAnim(move: 'lightSideL' | 'lightSideR', dir: 1 | -1): KickAnim {
  const P = POSES.lightSide;
  const R = POSES.rest;
  const s = -dir;
  const evalArc = (arcU: number, aimY: number, out: THREE.Vector3): THREE.Vector3 => {
    if (arcU <= 1) return swingPoint(P.ch, P.mid, P.imp, arcU, s, aimY, out);
    const f = clamp01(arcU - 1);
    const tx = 3 * P.imp[0]! - 4 * P.mid[0]! + P.ch[0]!;
    const ty = 3 * P.imp[1]! - 4 * P.mid[1]! + P.ch[1]!;
    const tz = 3 * P.imp[2]! - 4 * P.mid[2]! + P.ch[2]!;
    const cx = P.imp[0]! + tx * 0.25;
    const cy = P.imp[1]! + ty * 0.25;
    const cz = P.imp[2]! + tz * 0.25;
    const u = 1 - f;
    return out.set(
      (u * u * P.imp[0]! + 2 * u * f * cx + f * f * P.end[0]!) * s,
      (u * u * P.imp[1]! + 2 * u * f * cy + f * f * P.end[1]!) + aimY,
      u * u * P.imp[2]! + 2 * u * f * cz + f * f * P.end[2]!,
    );
  };
  return (f: KickFrame, out: KickOut): void => {
    const T = timesOf(move);
    const ch = T.chamberEnd;
    const holdEnd = ch + LS.hold;
    const imp = T.impactAt - 0.0025;
    const followEnd = imp + LS.follow;
    const dur = f.duration;
    const t = f.t;
    const hT = hitClock(f, imp);
    const aimY = f.aim;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;
    const chFold = Math.hypot(P.ch[0]! - P.hipCh[0]!, P.ch[1]! - P.hipCh[1]!, P.ch[2]! - P.hipCh[2]!);
    let velSet = false;
    if (t < ch) {
      const e = easeOut3(t / ch);
      lerp3(R.ankle, P.ch, e, _a); _a.x *= s;
      lerp3(R.hip, P.hipCh, e, _h); _h.x *= s;
      lerp3(R.pole, P.poleCh, e, _pole); _pole.x *= s;
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < holdEnd) {
      _a.set(P.ch[0]! * s, P.ch[1]!, P.ch[2]!);
      _h.set(P.hipCh[0]! * s, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]! * s, P.poleCh[1]!, P.poleCh[2]!);
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < imp) {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const w = Math.pow(lin, LS.exp);
      evalArc(w, aimY * w, _a);
      evalArc(Math.max(0, w - 0.02), aimY * Math.max(0, w - 0.02), _prev);
      evalArc(Math.min(1.02, w + 0.02), aimY * Math.min(1, w + 0.02), _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      lerp3(P.hipCh, P.hipImp, smooth(lin), _h); _h.x *= s;
      const wantDist = mix(chFold, LEG_REACH, Math.pow(lin, 1.10));
      placeHipAtDist(_h, _a, wantDist, _h);
      along(P.poleCh, P.poleMid, P.poleImp, smooth(lin), _pole); _pole.x *= s;
    } else if (t < followEnd) {
      const missFrom = Math.max(imp, T.impactAt);
      const missArc = (at: number): number =>
        1 + easeOut3(Math.max(0, at - missFrom) / Math.max(0.04, followEnd - missFrom));
      let arcU: number;
      if (hT >= 0) {
        const hitAt = t - hT;
        const from = missArc(hitAt) - LS.loadArc;
        if (hT < LS.loadFor) {
          const back = Math.sin((hT / LS.loadFor) * Math.PI * 0.5);
          arcU = from + LS.loadArc * (1 - back);
        } else {
          const k = clamp01((hT - LS.loadFor) / Math.max(0.02, followEnd - hitAt - LS.loadFor));
          arcU = mix(from, 2.0, easeOut3(k));
        }
      } else {
        arcU = missArc(t);
      }
      evalArc(arcU, aimY, _a);
      evalArc(Math.max(0, arcU - 0.02), aimY, _prev);
      evalArc(Math.min(2, arcU + 0.02), aimY, _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      const ft = clamp01(arcU - 1);
      lerp3(P.hipImp, P.hipEnd, ft, _h); _h.x *= s;
      lerp3(P.poleImp, P.poleEnd, ft, _pole); _pole.x *= s;
    } else {
      // v2 stow: a slow start (the boot hangs on the plane), then straight down. Hip to `hipStow`, pole held, boot angle kept.
      const lin = clamp01((t - followEnd) / Math.max(0.04, dur - followEnd));
      const e = smooth(lin * lin);
      _a.set(mix(P.end[0]!, P.stow[0]!, e) * s, mix(P.end[1]! + aimY, P.stow[1]!, e), mix(P.end[2]!, P.stow[2]!, e));
      _h.set(mix(P.hipEnd[0]!, P.hipStow[0]!, e) * s, mix(P.hipEnd[1]!, P.hipStow[1]!, e), mix(P.hipEnd[2]!, P.hipStow[2]!, e));
      _pole.set(P.poleEnd[0]! * s, P.poleEnd[1]!, P.poleEnd[2]!);
      _vel.set(-0.8 * s, 0, 0.6);
      velSet = true;
    }
    if (velSet) {
      kneeOf(_h, _a, _pole, _knee);
      _d.subVectors(_a, _knee).normalize();
      _toe.copy(_d).addScaledVector(_vel, 0.08).normalize();
    }
    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = dipAt(t, 0.016, dur - 0.05, dur);
  };
}

const lightSideCues = (dir: 1 | -1): Cue[] => {
  const s = -dir;
  const ch = timesOf('lightSideL').chamberEnd;
  return [
    { at: 0, sound: ['kick_swing', 0.7, 1.38, 0.05], cam: [0, -s * 0.006, s * 0.004] },
    { at: ch + 0.01, cam: [-0.008, s * 0.024, -s * 0.026], fov: [1.4, 0.08] },
    { at: 'hit', cam: [0.010, s * 0.012, 0], fov: [2.2, 0.10], shake: LIGHT_SIDE.shake, sound: ['kick_hit', 0.72, 1.28] },
  ];
};
```

---

## 7. Camera, FOV, shake and sound: the `DEFS` rows

Law 8 needs one camera cue before `chamberEnd`, one at it (up to 20 ms after) and a `hit` cue. `cam` is
`[pitch, yaw, roll]` in radians, `fov` is `[degrees, seconds]`, `sound` is `[id, volume, pitch, pitchJitter]`.

Add these three rows to `DEFS` (after `kick`, before `backKick`). `lightSideCues` is in section 6.1.

```ts
  lightKick: def(lightKickAnim, [
    { at: 0, sound: ['kick_swing', 0.7, 1.32, 0.05], cam: [0.004, 0, -0.004] },
    { at: timesOf('lightKick').chamberEnd + 0.01, cam: [-0.010, 0.006, -0.008], fov: [1.4, 0.08] },
    { at: 'hit', cam: [0.016, 0, 0.010], fov: [2.2, 0.10], shake: LIGHT_KICK.shake, sound: ['kick_hit', 0.72, 1.25] },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  lightSideL: def(lightSwingAnim('lightSideL', -1), lightSideCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  lightSideR: def(lightSwingAnim('lightSideR', 1), lightSideCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),
```

What each cue is, in order:

| Move | When | Camera | FOV | Sound | Read |
|---|---|---|---|---|---|
| `lightKick` | 0 ms (press) | pitch +0.004 (a hair up), roll −0.004 | none | `kick_swing` vol 0.7, pitch 1.32 | a flick, barely there |
| | 48 ms (chamber + 10) | pitch −0.010, yaw +0.006, roll −0.008 | +1.4 deg over 80 ms | none | a small dip as the leg fires |
| | hit | pitch +0.016, roll +0.010 | +2.2 deg over 100 ms | `kick_hit` vol 0.72, pitch 1.25; shake 0.16 | a tap, a third of the Sparta kick's jolt |
| `lightSideL` | 0 ms | yaw −0.006, roll +0.004 | none | `kick_swing` vol 0.7, pitch 1.38 | |
| | 52 ms (chamber + 10) | pitch −0.008, yaw +0.024, roll −0.026 | +1.4 deg over 80 ms | none | the view leans a little with the kick |
| | hit | pitch +0.010, yaw +0.012 | +2.2 deg over 100 ms | `kick_hit` vol 0.72, pitch 1.28; shake 0.18 | |
| `lightSideR` | | the same with yaw and roll signs flipped | | | |

Version 2 changes no cue. No `miss` cue, no `camTurn`, no `camY`, no `camJitter` on any of the three. There is no new sound file: both ids are in
the catalog. The side kick's swing is pitched above the front kick's (1.38 against 1.32) so the two are told apart by ear.

---

## 8. Checks and pass marks

### 8.1 The nine laws (cost: 1 s; proves every law for all three moves)

```sh
npx vitest run src/weapons/viewmodels/kicks/laws.test.ts
KICK_LAWS_PRINT=lightKick,lightSideL,lightSideR npx vitest run src/weapons/viewmodels/kicks/laws.test.ts --silent=false
```

Pass: `lightKick obeys the nine laws`, `lightSideL …` and `lightSideR …` are real tests (not `todo`) and pass, and the
printed block for each ends `breaks 0:`. Your numbers must match these (the version 2 scratch build's) to the third
decimal; if one differs, you typed a number wrong. Find it before doing anything else. The `lightKick` column must be
exactly what it was: if any of its numbers moved, you touched the front kick. Undo it.

| Law | Metric | Pass mark | `lightKick` (unchanged) | `lightSideL` / `R` (version 2) |
|---|---|---|---|---|
| 1 | `fold` | ≤ 0.55 m | 0.313 | 0.270 |
| 1 | `kneeRise` | ≥ 0.25 m | 0.526 | 0.342 |
| 1 | `kneeSeen` | true | true | true |
| 2 | `hold` | 0.012 to 0.05 s | 0.017 | 0.017 |
| 3 | `extendTime` | 0.02 to 0.05 s | 0.029 | 0.033 |
| 3 | `extendPath` | ≥ 0.55 (thrust), ≥ 0.9 (swing) | 0.615 | 1.133 |
| 3 | `peakSpeed` | ≥ 14 m/s | 32.9 | 43.0 |
| 3 | `speedUp` | > 1 | 1.18 | 1.14 |
| 4 | `lead` | ≥ 0.15 m | 0.194 | 0.247 |
| 4 | `face` | ≤ 20 deg | 7.0 | 2.7 |
| 5 | `impactError` | within 0.017 s | 0.001 | 0.001 |
| 5 | `loadHit` | 0.04 to 0.09 m | 0.046 | 0.053 |
| 5 | `loadMiss` | ≤ 0.005 m | 0.000 | 0.000 |
| 5 | `impactOnScreen` | true | true | true |
| 6 | `recoil` (thrust) / `follow` (swing) | true / ≥ 0.30 m | true | 0.764 |
| 6 | `exitBelow`, `exitSpeed` | true, < 4 m/s | true, 2.78 | true, 1.40 |
| 6 | `maxJump` | < 0.30 m | 0.185 | 0.233 |
| 7 | `offLine` (thrust) / `offPlane` (swing) | ≤ 0.06 / ≤ 0.08 m | 0.000 | 0.049 |
| 8 | `gunClear` | ≥ 0.9 | 1.000 | 1.000 |
| 8 | `camPitch` / `camYaw` / `camRoll` / `fovSum` | ≤ 0.08 / 0.18 / 0.20 / 9 | 0.030 / 0.006 / 0.022 / 3.6 | 0.018 / 0.042 / 0.030 / 3.6 |
| 9 | thigh / shin / ankle clearance | ≥ 0.20 / 0.20 / 0.26 m | 0.34 / 0.35 / 0.67 | 0.40 / 0.49 / 0.55 |

`maxJump` 0.233 on the side kick is the tightest mark (limit 0.30). It is the knee's fastest step as it passes under the
shin in the whip. Do not shorten the whip, change a pole or change `LS.exp`.

### 8.2 Tests in `ground.test.ts` (cost: 1 s)

`npx vitest run src/weapons/viewmodels/kicks/ground.test.ts`. Version 1's tests are in the file. Three of its
expectations describe the rejected kick and must change; everything else in the file stays, `lightKick`'s lines included.
All three edits are inside `it('the light kicks are lighter than the heavy ones', …)`:

1. `expect(lsT.duration).toBeLessThanOrEqual(rhT.duration - 0.09);` becomes `… - 0.07` (265 ms against 340).
2. `expect(lsImp.R.ankle.y).toBeLessThanOrEqual(rhImp.R.ankle.y - 0.15);` becomes `… - 0.12` (−0.25 against −0.10).
3. Delete the block that says the boot is below the picture from `impactAt + 0.035` on (from
   `const lsAfterStart = lsT.impactAt + 0.035;` to the closing `}` of its `for` loop: 6 lines). Keep the `rhAfter` lines
   after it. In its place put exactly this (it passes on the scratch build):

```ts
    // v2: the light side kick is low and level. Never near the shoulder, never an axe chop.
    const knee = new THREE.Vector3();
    for (const hitT of [-1, 0] as const) {
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * lsT.duration;
        const out = sample('lightSideL', t, hitT < 0 ? -1 : Math.max(-1, t - lsT.impactAt));
        expect(out.R.ankle.y).toBeLessThanOrEqual(-0.20);
        kneeOf(out.R.hip, out.R.ankle, out.R.pole, knee);
        expect(knee.y).toBeLessThanOrEqual(-0.15);
        if (t >= lsT.chamberEnd && t <= lsT.impactAt + 0.08) {
          expect(out.R.ankle.y).toBeGreaterThanOrEqual(-0.33);
          expect(out.R.ankle.y).toBeLessThanOrEqual(-0.21);
        }
      }
    }
    const down = (p: THREE.Vector3): number => 50 - (50 * p.y) / (0.554 * -p.z);
    const across = (p: THREE.Vector3): number => 50 + (50 * p.x) / (0.887 * -p.z);
    for (const after of [0, 0.02, 0.04, 0.06, 0.08, 0.10]) {
      const a = sample('lightSideL', lsT.impactAt + after, -1).R.ankle;
      expect(down(a)).toBeGreaterThanOrEqual(68);
      expect(down(a)).toBeLessThanOrEqual(82);
      expect(across(a)).toBeGreaterThanOrEqual(10);
      expect(across(a)).toBeLessThanOrEqual(56);
    }
    expect(across(sample('lightSideL', lsT.impactAt + 0.06, -1).R.ankle)).toBeLessThan(30);
    const lsLast = sample('lightSideL', lsT.duration, -1).R.ankle;
    expect(lsLast.y).toBeLessThan(-0.554 * (-lsLast.z));
```

   What it holds: over the whole move, hit and miss, the ankle is never above y −0.20 and the knee never above y −0.15
   (nothing near the shoulder); from the chamber to 80 ms after contact the ankle stays in the band y −0.33 to −0.21
   (level, no chop); for 100 ms after contact on a miss the ankle is in the picture between 68 % and 82 % down (seen
   crossing, low); it has crossed to the far side 60 ms after contact; and it is below the picture at the end.
   `THREE` and `kneeOf` are already imported in the file.

The mirror test (`['lightSideL', 'lightSideR']`) and the `f.aim` test stay as they are and still pass.

### 8.3 The heavy kicks and the front kick are untouched (cost: 5 s)

```sh
git diff plan/light-kicks-anim-v2 --stat -- src
git diff plan/light-kicks-anim-v2 -- src/weapons/viewmodels/kicks/ground.ts | grep '^[-+]' | grep -v '^---\|^+++' | grep -i 'lightKick\|LK\b'
git diff origin/dev -- src/weapons/viewmodels/kicks/ground.ts | grep '^-' | grep -v '^---'
KICK_LAWS_PRINT=kick,roundhouseL,lightKick npx vitest run src/weapons/viewmodels/kicks/laws.test.ts --silent=false
```

Pass: the first lists only `kickData.ts`, `ground.ts`, `ground.test.ts` (3 lines changed in `kickData.ts`). The second
prints nothing: no changed line mentions the front kick. The third prints exactly three removed lines, as in version 1
(the `import` line, the `| 'hopOver' | 'stomp';` line and the `…'legSweepR', 'hopOver',` line of `GROUND_DONE`). The
fourth prints, unchanged: `kick` `extendPath: 0.815`, `peakSpeed: 33.255`, `loadHit: 0.054`, `camPitch: 0.078`;
`roundhouseL` `extendPath: 1.183`, `peakSpeed: 51.080`, `follow: 0.850`, `camYaw: 0.118`; `lightKick`
`extendPath: 0.615`, `peakSpeed: 32.859`, `loadHit: 0.046`, `maxJump: 0.185`.

### 8.4 Build and suite (cost: `tsc` 3 s, suite 30 s)

`npx tsc --noEmit` clean, then `npx vitest run --testTimeout=60000`: no failure.

### 8.5 Motion sheets and what to look for (cost: about 1 min each, 3 at a time)

The viewmodel test page plays any `KickMove` with its camera cues through `tools/scripts/kick-sheet.mjs`. At
`KICK_SLOW=4` the times under the tiles are four times the real ones. Restart your Vite first.

Version 2 needs **both speeds of both side kicks**: the owner judges at real speed, and version 1 failed there.

```sh
O=tools/out/review/light-kicks-anim
sheet() { # move, slow, hit(1|0), frames, name
  TMPDIR=/tmp KICK=$1 KICK_SLOW=$2 KICK_HIT=$3 node tools/sheet.mjs --port 5286 \
    --url "/?sandbox=viewmodels&weapon=smg&engine=1" --script tools/scripts/kick-sheet.mjs \
    --frames $4 --every 16 --pick 24 --w 1440 --h 900 --out $O/$5.png
}
sheet lightSideL 1 1 24 v2-lightSideL-1x;    sheet lightSideR 1 1 24 v2-lightSideR-1x
sheet lightSideL 4 1 72 v2-lightSideL-slow4; sheet lightSideR 4 1 72 v2-lightSideR-slow4
sheet lightSideL 1 0 24 v2-lightSideL-miss-1x
sheet lightKick 1 1 24 v2-lightKick-1x       # proof the front kick is as it was
```

Open each sheet and check, tile by tile. These rows are what the scratch build showed; yours must match.

**Real speed (`-1x`, one tile every 16 ms), `lightSideL`:**

| Tile | Must show |
|---|---|
| +0, +16 | the gun, dipping |
| +32, +48, +64 | gun down in the bottom right corner (only its sight shows); **no leg anywhere**; the top two thirds empty |
| +80 | a boot and shin at low centre, about (52, 74), boot pointing left, shin running down-right to the bottom edge |
| +96, +112 | the boot still at low centre (the hit's stop), then starting left |
| +128 | boot and shin at lower left, about (33, 72), level with where it hit |
| +144, +160, +176 | boot low left, about (20, 76), shin running off the left edge. Same height in each tile |
| +192, +208 | the same boot sinking toward the bottom left corner |
| +224 | no leg. Gun still down |
| +240 on | gun rising, fully back by +272 |

**Real speed, `lightSideR`:** the same tiles mirrored left to right. The leg comes up at low centre from the bottom
**left**, crosses to the lower **right** and hangs at about (80, 76), **above** the dipped gun's sight in the bottom right
corner. The boot and the gun's sight never overlap into one dark shape: the sight is at about (88, 93), the boot's lower
edge at about 85 % down. The gun does not start up until the leg has sunk (+224).

**Quarter speed (`-slow4`, tile times are 4× real):**

| Tile at about | Must show |
|---|---|
| 96 to 240 ms | gun down; knee as a dark shape in the bottom corner on the kicking side; nothing else |
| 304 ms | the boot and shin **coming up from the bottom corner on the kicking side**, boot at about (62, 78) for L, low |
| 352 to 400 ms | boot at low centre, held |
| 448 to 544 ms | boot crossing level to the far side |
| 592 to 780 ms | boot at the far side, low, hardly moving, shin off the side edge |
| 832 ms | boot sinking into the bottom corner |
| 896 ms on | no leg; gun rising |

**Fail on sight, either speed, either side:** any leg, knee or boot in the top half of a tile; a boot entering from a
side edge at mid height or from a top corner; a boot moving downward across the tiles between contact and the hang; a big
dark shape close to the camera in the corner during the drop.

Then the videos for the owner (cost: about 2 min each). Real speed and a 4× slow copy of each side kick, hit:

```sh
vid() { # move, name, slow
  TMPDIR=/tmp KICK=$1 KICK_HIT=1 node tools/sheet.mjs --port 5286 --url "/?sandbox=viewmodels&weapon=smg&engine=1" \
    --script tools/scripts/kick-sheet.mjs --frames 40 --every 16 --pick 12 --w 1440 --h 900 \
    --video $O/$2.mp4 --slow $3 --out $O/$2.png
}
vid lightSideL v2-lightSideL 1; vid lightSideL v2-lightSideL-slow4 4
vid lightSideR v2-lightSideR 1; vid lightSideR v2-lightSideR-slow4 4
```

Delete version 1's `lightSideL*` and `lightSideR*` files from the review folder so the owner cannot open an old one.

These clips are silent. The sound cues are checked only by the catalog test in `ground.test.ts`; nobody can hear them
until the mechanics job wires the key. Say so in your report.

---

## 9. Finish line (version 2)

All of these, in this order. Costs are next to each.

| # | Check | Cost | Proves |
|---|---|---|---|
| 1 | `npx tsc --noEmit` clean | 3 s | nothing mistyped |
| 2 | 8.1: three moves `breaks 0:`, the side kicks' numbers match the v2 column, `lightKick`'s are unchanged | 1 s | the nine laws |
| 3 | 8.2: `ground.test.ts` passes with the three test edits | 1 s | low, level, seen crossing, mirror, aim |
| 4 | 8.3: only the side kick changed | 5 s | the front kick and the heavy kicks are untouched |
| 5 | Whole suite passes (`npx vitest run --testTimeout=60000`) | 30 s | nothing else broke |
| 6 | 8.5: six sheets, each row of the tables ticked in `PROGRESS.md`, and the "fail on sight" list checked on all four side-kick sheets | about 4 min | it looks as specified at real speed and slowed, both sides |
| 7 | 8.5: four videos in the review folder, version 1's side-kick files deleted | about 8 min | the owner can judge the feel |
| 8 | Vite on 5286 stopped; no frame dumps left | 5 s | clean machine |

No co-op run, no `solo-parity`, no in-game check (nothing in the game plays these moves yet).

Report back: branch, commit, the two printed side-kick metric blocks and `lightKick`'s (to show it did not move), the
sheet and video paths, the ticked tables, and anything that did not match this guide.
