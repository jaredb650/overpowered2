# Light ground kicks (`lightKick`, `lightSideL`, `lightSideR`): the animation build guide

For the builder (Gemini 4 Neon). Written by Fable, the planner, on 2026-12-07. This guide plus the code is all you get.
Build exactly what it says. Where it gives a number, use that number. Where it says "do not", do not.

Every pose, time and screen spot below was measured: the three moves were built once in a scratch copy from these exact
numbers, run through `metrics.ts` (all nine laws pass, section 8) and looked at as slow-motion sheets with
`tools/scripts/kick-sheet.mjs`. The scratch copy was thrown away; you build the real one.

Words used. View space: x right, y up, -z ahead, metres from the eye (`types.ts`). Screen spots are (across %, down %) of
1440x900 from the top left corner, worked out as `across = 50 + 50·x / (0.887·depth)`, `down = 50 − 50·y / (0.554·depth)`,
`depth = −z` (`metrics.ts`, `PIC_X`, `PIC_Y`). A spot over 100 % down is below the picture. Screen spots are for the
**ankle joint** and the **knee**; the boot reaches 0.1 to 0.25 m past the ankle. Times are milliseconds from the press.

---

## 0. Rules for this job

- **Branch.** Your own worktree, new branch `anim/light-kicks` from `origin/dev`:
  `git fetch origin && git checkout -B anim/light-kicks origin/dev`. This guide is on branch `plan/light-kicks-anim`
  (one commit on top of `origin/dev`); `git merge plan/light-kicks-anim` brings it in.
- **Port.** Your own Vite on **5284**: `OP2_NO_HMR=1 npx vite --port 5284 --strictPort`. Never 5173. Restart it after
  editing `src` and before any picture. Stop it when you finish (kill the process listening on 5284, nothing else).
- **Node 22:** `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`, then `npm ci`.
- **Pictures with our tools only:** `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port 5284`.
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
| `src/core/gameplay.ts` | three names added to `KickMove` (section 3.1) |
| `src/weapons/melee/kickData.ts` | two new blocks and seven new table rows (section 3) |
| `src/weapons/viewmodels/kicks/ground.ts` | new poses, two new functions, one cue function, three `DEFS` rows (sections 4 to 7) |
| `src/weapons/viewmodels/kicks/ground.test.ts` | new tests (section 8.2) |
| `docs/notes/weapons.md` or the note that lists the kicks (`grep -rn "roundhouse" docs/notes`) | a short paragraph on the three moves |

**Do not:**

- **Do not edit `thrustAnim`, `swingAnim`, `kneeAnim`, `legSweepAnim`, `tackleAnim`, `hopAnim`, `stompAnim`,
  `roundhouseCues`, `sweepCues`, or any existing entry of `POSES` or `DEFS`.** The heavy kicks (`kick`, `backKick`,
  `roundhouseL/R`), `groundKnee`, `legSweepL/R`, `slideTackle`, `hopOver` and `stomp` stay exactly as they are. The light
  kicks get their **own new functions**, even though they look like copies. Do not "share code" by adding parameters to
  the old functions. Section 8.3 checks this with `git diff`.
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
- It does not drive through him. The front kick snaps to full length and comes straight back. The side kick cuts
  diagonally down and is gone off the bottom of the picture.
- The camera barely moves, the field of view barely punches, and the sound is higher and quieter.

Three moves:

| Move | Keys (wired later, not by you) | Leg | Strikes with | One line |
|---|---|---|---|---|
| `lightKick` | none or W, tap F | right | sole | Front snap kick to the belly. Knee up low right, boot snaps out to low centre, straight back. |
| `lightSideL` | A, tap F | right, travelling right to left | instep | Low cut kick. Boot enters from the right edge at mid height, cuts down-left through low centre, leaves through the bottom left. |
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

### 2.2 `lightSideL/R` against `roundhouseL/R`

| | `roundhouse` | `lightSide` | What the player feels |
|---|---|---|---|
| Whole move | 340 ms | **250 ms** | |
| Chamber complete | 70 ms | **42 ms** | |
| Boot lands | 110 ms | **83 ms** | |
| Boot out of the picture | never: it sweeps to (15, 70) and hangs there until about 225 ms | **by 113 ms, through the bottom edge** | gone almost as it lands |
| Plane of the swing | level, tilted 8 deg down | **tilted 28 deg down toward the far side** | a downward cut, not a level sweep |
| Chamber: knee on screen | (82, 87) | (77, 94) | lower |
| Widest point: ankle | [0.50, −0.035, −0.82], screen (84, 54) | [0.46, −0.071, −0.70], screen (87, 59) | |
| Contact: ankle | [0.04, −0.10, −1.00], screen (52, 59) | **[0.04, −0.30, −0.96], screen (52, 78)** | hip and thigh height, not ribs |
| End of the follow-through: ankle | [−0.50, −0.176, −0.76], screen (13, 71), on screen | **[−0.34, −0.50, −0.62], screen (19, 123), below the picture** | |
| Visible sideways travel of the boot | 84 % to 13 % of the width: 71 % | **87 % to about 30 % where it crosses the bottom edge: 57 %** | tighter arc |
| Path, chamber to contact | 1.18 m | **1.10 m** | |
| Follow-through time | 115 ms | **70 ms** | |
| Camera yaw (sum) | 0.118 rad | **0.042 rad** | the view does not swing with the leg |
| Camera roll (sum) | 0.097 rad | **0.030 rad** | |
| Camera pitch (sum) | 0.052 rad | **0.018 rad** | |
| FOV punch (sum) | 8.8 deg | **3.6 deg** | |
| Shake on hit | 0.42 | **0.18** | |
| Swing sound `kick_swing` | volume 1, pitch 1.12 | **volume 0.7, pitch 1.38** | |
| Hit sound `kick_hit` | volume 1, pitch 1.00 | **volume 0.72, pitch 1.28** | |
| `LEG_REACH` row | 1.0 | **0.9** | |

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
  duration: 0.25,
  chamberEnd: 0.042,
  impactAt: 0.083,
  liveEnd: 0.133,
  cooldown: 0.04,
  shake: 0.18,
} as const;
```

| | `duration` | `chamberEnd` | `impactAt` | `liveEnd` | `impactAt − chamberEnd` (must be ≥ 0.03) |
|---|---|---|---|---|---|
| `LIGHT_KICK` | 0.225 | 0.038 | 0.074 | 0.125 | **0.036** |
| `LIGHT_SIDE` | 0.250 | 0.042 | 0.083 | 0.133 | **0.041** |
| `KICK` (for comparison, unchanged) | 0.32 | 0.05 | 0.09 | 0.17 | 0.04 |
| `ROUNDHOUSE` (unchanged) | 0.34 | 0.07 | 0.11 | 0.19 | 0.04 |

**Do not round these times** (not to 0.04, 0.075 or 0.08). `metrics.ts` samples at 240 steps a second and reads the
contact at the step nearest `impactAt`. With `impactAt` 0.080 that step falls 0.8 ms *before* the boot arrives and law 5
reads the hit load as 0.025 m (fails). With 0.074 and 0.083 the step falls just after. This was found the hard way.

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
`timesOf('lightSideL')` / `timesOf('lightSideR')` return `{ duration: 0.25, chamberEnd: 0.042, impactAt: 0.083, liveEnd: 0.133 }`.

About `LEG_REACH` 0.9. The table's 1.0 for the heavy kicks goes with an ankle 1.04 m (Sparta) and 1.00 m (roundhouse)
ahead of the eye at contact. The light kicks' ankles are 0.95 and 0.96 m ahead: nine tenths of the Sparta kick's, so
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
   * Light low side kick: one plane tilted 28 deg down toward the far side (y = -0.14 + 0.5377 (x - 0.32) + 0.0128 (z + 0.22)).
   * Written for L (right leg, +X -> -X): in from the right edge at mid height, down-left through low centre, out through the
   * bottom left. `ch`, `mid`, `imp`, `end` and `stow` all lie on that plane.
   */
  lightSide: {
    hipCh: [0.16, -0.34, -0.20],
    hipImp: [-0.10, -0.44, -0.12],
    hipEnd: [-0.16, -0.48, -0.06],
    ch: [0.32, -0.14, -0.22],
    mid: [0.46, -0.071, -0.70],
    imp: [0.04, -0.30, -0.96],
    end: [-0.34, -0.50, -0.62],
    stow: [-0.60, -0.63, -0.10],
    poleCh: [0.35, 0.15, -0.92],
    poleMid: [0.95, 0.02, -0.26],
    poleImp: [0.95, 0.15, 0.25],
    poleEnd: [-0.40, 0.80, -0.40],
  },
```

What each number is for, so you do not "tidy" one:

- `lightKick.chamber` y −0.54 and `out` y −0.32: together they keep the kick's line shallow enough that the ankle leads
  the knee by 0.19 m (law 4 needs 0.15). With the chamber at −0.57 and the target at −0.30 the lead measured 0.139: fail.
- `lightKick.out` y −0.32 at depth 0.95 is 61 % of the way from the middle to the bottom edge. Law 5 allows 70 %. Do not
  go lower.
- `lightSide.mid` [0.46, −0.071, −0.70]: it is nearer the chamber than the contact, so the second half of the whip is the
  longer half and the boot is still speeding up at contact (law 3 `speedUp` 1.34). With `mid` at z −0.80 the boot slowed
  into the hit (0.92: fail).
- `lightSide.hipImp` [−0.10, −0.44, −0.12]: puts the shin square to the boot's travel at contact so the instep faces the
  target (law 4 `face` 10 deg; with the hip at [0.06, −0.44, −0.12] it measured 28 deg: fail).
- `lightSide.stow` is on the swing's plane on purpose. Law 7 draws the plane through the boot's spot 120 ms after
  contact, which is during the stow. A stow point off the plane (the roundhouse's [−0.22, −0.90, 0.10]) tilts that
  plane and the whole swing reads 0.14 m off it (fail). The leg is far below the picture by then; nobody sees where it
  stows.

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

## 6. `lightSideL` and `lightSideR`: moment by moment

Written for `lightSideL` (right leg, moving from the player's right to the player's left). `lightSideR` is the same
with every x mirrored and the left leg (`s = −1`): its screen "across" values are `100 − across`.

Every pose is on one plane, tilted 28 degrees down toward the far side. The boot never leaves it by more than 1 mm
(law 7 allows 80).

| # | Pose | ms | Ankle (view space) | Ankle on screen | Knee on screen | What moves, and how | What it is for |
|---|---|---|---|---|---|---|---|
| 0 | **Rest** | 0 | [0.22, −0.90, 0.10] | off screen | off screen | Gun starts to dip (down by 16 ms). | |
| 1 | **Chamber** | 0 → 42 | to [0.32, −0.14, −0.22] | off the right edge (132, 107) | rises to the bottom right, **(77, 94)** | `easeOut3`: fast lift, slowing into place. Heel pulled in toward the hip (hip to ankle 0.26 m: tightly folded). | The tell: a knee low right, as for the roundhouse but 28 ms sooner. |
| 2 | **Hold** | 42 → 54 | same | same | (77, 94) | Still, 12 ms. | Law 2's beat. Not a held charge. |
| 3 | **Whip out** | 54 → 70 | curve through [0.46, −0.071, −0.70] | 62 ms: (108, 67); 70 ms: **(87, 59)** | swings out past the right edge | Position on the curve = `lin^1.4`. The boot comes in over the **right edge at mid height** as the leg unfolds. | The boot appears high and wide on the strike side. |
| 4 | **Cut** | 70 → 80.5 | on to [0.04, −0.30, −0.96] | 76 ms: (70, 66); 80.5 ms: **(52, 78)** | comes in under the boot, (55, 110) at contact: below the picture | Still speeding up (51 m/s at contact). The leg reaches full length exactly at contact. The toe points along the shin, leaned 8 % toward the travel, so the instep leads. | The strike: instep and shin into his hip and thigh, travelling **down and across**, at low centre. |
| 5a | **Contact, hit** | 83 → 105 | gives back 0.04 of the curve (about 0.058 m) | holds about (54, 77) | below | Back on a quarter sine over 22 ms, staying on the curve. | The load: the shin bites and stops. |
| 5b | **Cut through, hit** | 105 → 150 | on down the curve to [−0.34, −0.50, −0.62] | 110 ms: (43, 86); 125 ms: (26, 109) | below | `easeOut3` from where it stopped to the end of the curve. | It goes through him and down, late. |
| 5c | **Cut through, miss** | 83 → 150 | same curve, no stop | 90 ms: (42, 87); 100 ms: (33, 97); 110 ms: **(27, 107): out of the picture** | below | `easeOut3` over 70 ms: no slowing at the contact point, no give. | A miss sails through and is gone 30 ms after where the hit would have been. |
| 6 | **Stow** | 150 → 250 | to [−0.60, −0.63, −0.10] | off screen the whole time | off screen | `smooth` blend, on the same plane. Gun starts back up at 170 ms, fully up at 250. | Nothing to see: the leg is already out. |

Must not happen: the boot travelling level (that is the roundhouse); the boot still in the picture after 113 ms on a
miss; the camera swinging with the leg; any pause at the chamber beyond the 12 ms; the knee crossing the middle of the
screen.

`f.aim` shifts the whole arc up or down, blended in over the whip (`aimY · w`), exactly as the roundhouse does.

Law 3's `extendTime` reads 29 ms for this move and law 5's `impactError` reads 0.000 s. The contact inside the function
is at `impactAt − 0.0025` (80.5 ms), as in the roundhouse: keep that offset.

### 6.1 The function and its cues

Add both after `swingAnim` (do not change `swingAnim`). `swingPoint`, `placeHipAtDist`, `hitClock`, `dipAt`, `easeOut3`
and `smooth` are the helpers already in the file: use them, do not copy or change them.

```ts
/**
 * Light low side kick (`lightSideL/R`): the roundhouse's shape on a plane tilted 28 deg down, with a 70 ms follow-through
 * that leaves through the bottom of the picture. `dir = -1` kicks right-to-left with the right leg; `+1` mirrors X.
 */
const LS = { hold: 0.012, exp: 1.4, follow: 0.07, loadArc: 0.038, loadFor: 0.022 };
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
      const e = smooth((t - followEnd) / Math.max(0.04, dur - followEnd));
      _a.set(mix(P.end[0]!, P.stow[0]!, e) * s, mix(P.end[1]! + aimY, P.stow[1]!, e), mix(P.end[2]!, P.stow[2]!, e));
      _h.set(mix(P.hipEnd[0]!, R.hip[0]!, e) * s, mix(P.hipEnd[1]!, R.hip[1]!, e), mix(P.hipEnd[2]!, R.hip[2]!, e));
      _pole.set(mix(P.poleEnd[0]!, R.pole[0]!, e) * s, mix(P.poleEnd[1]!, R.pole[1]!, e), mix(P.poleEnd[2]!, R.pole[2]!, e));
      _toe.set(-0.2 * s, 0.55, -0.80);
    }
    if (velSet) {
      kneeOf(_h, _a, _pole, _knee);
      _d.subVectors(_a, _knee).normalize();
      _toe.copy(_d).addScaledVector(_vel, 0.08).normalize();
    }
    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = dipAt(t, 0.016, Math.min(dur - 0.07, 0.17), dur);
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
| | 52 ms (chamber + 10) | pitch −0.008, yaw +0.024, roll −0.026 | +1.4 deg over 80 ms | none | the view leans a little with the cut |
| | hit | pitch +0.010, yaw +0.012 | +2.2 deg over 100 ms | `kick_hit` vol 0.72, pitch 1.28; shake 0.18 | |
| `lightSideR` | | the same with yaw and roll signs flipped | | | |

No `miss` cue, no `camTurn`, no `camY`, no `camJitter` on any of the three. There is no new sound file: both ids are in
the catalog. The side kick's swing is pitched above the front kick's (1.38 against 1.32) so the two are told apart by ear.

---

## 8. Checks and pass marks

### 8.1 The nine laws (cost: 1 s; proves every law for all three moves)

```sh
npx vitest run src/weapons/viewmodels/kicks/laws.test.ts
KICK_LAWS_PRINT=lightKick,lightSideL,lightSideR npx vitest run src/weapons/viewmodels/kicks/laws.test.ts --silent=false
```

Pass: `lightKick obeys the nine laws`, `lightSideL …` and `lightSideR …` are real tests (not `todo`) and pass, and the
printed block for each ends `breaks 0:`. Your numbers must match these (the scratch build's) to the third decimal;
if one differs, you typed a number wrong. Find it before doing anything else.

| Law | Metric | Pass mark | `lightKick` | `lightSideL` / `R` |
|---|---|---|---|---|
| 1 | `fold` | ≤ 0.55 m | 0.313 | 0.257 |
| 1 | `kneeRise` | ≥ 0.25 m | 0.526 | 0.346 |
| 1 | `kneeSeen` | true | true | true |
| 2 | `hold` | 0.012 to 0.05 s | 0.017 | 0.017 |
| 3 | `extendTime` | 0.02 to 0.05 s | 0.029 | 0.029 |
| 3 | `extendPath` | ≥ 0.55 (thrust), ≥ 0.9 (swing) | 0.615 | 1.100 |
| 3 | `peakSpeed` | ≥ 14 m/s | 32.9 | 50.6 |
| 3 | `speedUp` | > 1 | 1.18 | 1.34 |
| 4 | `lead` | ≥ 0.15 m | 0.194 | 0.206 |
| 4 | `face` | ≤ 20 deg | 7.0 | 10.1 |
| 5 | `impactError` | within 0.017 s | 0.001 | 0.000 |
| 5 | `loadHit` | 0.04 to 0.09 m | 0.046 | 0.058 |
| 5 | `loadMiss` | ≤ 0.005 m | 0.000 | 0.000 |
| 5 | `impactOnScreen` | true | true | true |
| 6 | `recoil` (thrust) / `follow` (swing) | true / ≥ 0.30 m | true | 1.358 |
| 6 | `exitBelow`, `exitSpeed` | true, < 4 m/s | true, 2.78 | true, 0.73 |
| 6 | `maxJump` | < 0.30 m | 0.185 | 0.257 |
| 7 | `offLine` (thrust) / `offPlane` (swing) | ≤ 0.06 / ≤ 0.08 m | 0.000 | 0.001 |
| 8 | `gunClear` | ≥ 0.9 | 1.000 | 1.000 |
| 8 | `camPitch` / `camYaw` / `camRoll` / `fovSum` | ≤ 0.08 / 0.18 / 0.20 / 9 | 0.030 / 0.006 / 0.022 / 3.6 | 0.018 / 0.042 / 0.030 / 3.6 |
| 9 | thigh / shin / ankle clearance | ≥ 0.20 / 0.20 / 0.26 m | 0.34 / 0.35 / 0.67 | 0.39 / 0.41 / 0.41 |

`maxJump` 0.257 on the side kick is the tightest mark (limit 0.30). It is the boot's fastest step during the whip. Do
not shorten the whip or raise its power above 1.4.

### 8.2 New tests in `ground.test.ts` (cost: 1 s)

`npx vitest run src/weapons/viewmodels/kicks/ground.test.ts`. Add, without changing an existing test's meaning:

1. Add `'lightKick', 'lightSideL', 'lightSideR'` to `REWORKED` (this runs the DONE check and the nine-law check on them).
2. Add `['lightSideL', 'lightSideR']` to the `it.each` mirror test's list: mirror images to 1 mm, legs, knees, toes, dip
   and cues.
3. A new test, "the light kicks are lighter than the heavy ones", using the file's `sample` and `measure`:
   - `timesOf('lightKick').duration ≤ timesOf('kick').duration − 0.09`, and the same for `lightSideL` against `roundhouseL`.
   - `timesOf('lightKick').impactAt < timesOf('kick').impactAt`, and the same for the side pair.
   - At each move's own `impactAt` on a miss: `lightKick`'s right ankle y ≤ the Sparta kick's − 0.18 and its z ≥ the
     Sparta kick's + 0.06 (lower and shorter); `lightSideL`'s right ankle y ≤ `roundhouseL`'s − 0.15.
   - Over a whole miss of `lightKick` (49 samples), the right ankle's z is never below −0.955 (no carry past the target).
   - On a miss, `lightSideL`'s right ankle is below the picture (`ankle.y < −0.554 · (−ankle.z)`) at `impactAt + 0.035`
     and at every sample after it, while `roundhouseL`'s is still in the picture at its own `impactAt + 0.035`.
   - `measure('lightKick')`'s `camPitch`, `camRoll` and `fovSum` are each ≤ 0.45 × `measure('kick')`'s; and
     `measure('lightSideL')`'s `camYaw`, `camRoll` and `fovSum` are each ≤ 0.45 × `measure('roundhouseL')`'s.
   - `measure('lightKick').extendPath < measure('kick').extendPath − 0.15`.
4. Add `lightKick` and `lightSideL` to the `f.aim` test: with `aim` 0.2 at `impactAt` on a miss, the striking ankle is
   0.2 m higher (3 decimals).

### 8.3 The heavy kicks are untouched (cost: 5 s)

```sh
git diff origin/dev -- src/weapons/viewmodels/kicks/ground.ts | grep '^-' | grep -v '^---'
git diff origin/dev --stat -- src/weapons/viewmodels/kicks src/weapons/melee src/core/gameplay.ts
KICK_LAWS_PRINT=kick,roundhouseL npx vitest run src/weapons/viewmodels/kicks/laws.test.ts --silent=false
```

Pass: the first command prints exactly three removed lines (the `import` line, the `| 'hopOver' | 'stomp';` line and the
`…'legSweepR', 'hopOver',` line of `GROUND_DONE`), nothing else. The second lists only `gameplay.ts`, `kickData.ts`,
`ground.ts` and `ground.test.ts`. The third prints, unchanged from `origin/dev`: `kick` `extendPath: 0.815`,
`peakSpeed: 33.255`, `loadHit: 0.054`, `camPitch: 0.078`; `roundhouseL` `extendPath: 1.183`, `peakSpeed: 51.080`,
`follow: 0.850`, `camYaw: 0.118`.

### 8.4 Build and suite (cost: `tsc` 3 s, suite 30 s)

`npx tsc --noEmit` clean, then `npx vitest run --testTimeout=60000`: no failure.

### 8.5 Motion sheets and what to look for (cost: about 2 min each, 3 at a time)

The viewmodel test page plays any `KickMove` with its camera cues through `tools/scripts/kick-sheet.mjs`. At
`KICK_SLOW=4` the times under the tiles are four times the real ones (the guide's 74 ms is the sheet's 296 ms).

```sh
O=tools/out/review/light-kicks-anim
sheet() { # move, hit(1|0), name
  KICK=$1 KICK_SLOW=4 KICK_HIT=$2 node tools/sheet.mjs --port 5284 \
    --url "/?sandbox=viewmodels&weapon=smg&engine=1" --script tools/scripts/kick-sheet.mjs \
    --frames 64 --every 16 --pick 24 --w 1440 --h 900 --out $O/$3.png
}
sheet lightKick 1 lightKick-hit;   sheet lightKick 0 lightKick-miss
sheet lightSideL 1 lightSideL-hit; sheet lightSideL 0 lightSideL-miss
sheet lightSideR 1 lightSideR-hit
sheet kick 1 ref-kick-hit;         sheet roundhouseL 1 ref-roundhouseL-hit
```

Open each sheet and check, tile by tile (sheet time = real time × 4):

| Sheet | Tile at about | Must show |
|---|---|---|
| `lightKick-hit` | 130 to 225 ms | gun gone; a knee in the bottom right corner, nothing at the centre |
| | 300 to 430 ms | a boot at low centre, about (52, 80), sole and toe toward the target, shin running down to the bottom edge right of centre; **no knee in the picture** |
| | 480 to 660 ms | boot gone from the centre; knee back in the bottom right corner |
| | 750 ms on | no leg; gun rising, fully back by 900 |
| `lightKick-miss` | 300 to 450 ms | the boot at the **same spot in every tile** (it holds still; it does not creep forward) |
| `lightSideL-hit` | 130 to 215 ms | gun gone; knee low right |
| | 250 ms | a boot at the **right edge, mid height** |
| | 305 to 400 ms | boot at low centre about (52 to 55, 77), held there |
| | 430 to 480 ms | boot low left, leaving through the bottom |
| | 530 ms on | no boot in the picture (a sliver of shin at the bottom left corner until about 700 is fine) |
| `lightSideL-miss` | 330 ms / 450 ms | boot at low centre at 330; **gone below the bottom edge by 450** |
| `lightSideR-hit` | all | `lightSideL-hit` mirrored left to right |
| `ref-kick-hit`, `ref-roundhouseL-hit` | all | for comparison only: the Sparta boot lands higher (about 59 % down) with the knee in view; the roundhouse boot crosses level and stays in the picture to the far left |

Then the videos for the owner (cost: about 2 min each). Real speed and a 4× slow copy of each light move, hit:

```sh
vid() { # move, name, slow
  KICK=$1 KICK_HIT=1 node tools/sheet.mjs --port 5284 --url "/?sandbox=viewmodels&weapon=smg&engine=1" \
    --script tools/scripts/kick-sheet.mjs --frames 40 --every 16 --pick 12 --w 1440 --h 900 \
    --video $O/$2.mp4 --slow $3 --out $O/$2.png
}
vid lightKick lightKick 1;   vid lightKick lightKick-slow4 4
vid lightSideL lightSideL 1; vid lightSideL lightSideL-slow4 4
vid lightSideR lightSideR 1
vid kick ref-kick 1;         vid roundhouseL ref-roundhouseL 1
```

These clips are silent. The sound cues are checked only by the catalog test in `ground.test.ts`; nobody can hear them
until the mechanics job wires the key. Say so in your report.

---

## 9. Finish line

All of these, in this order. Costs are next to each.

| # | Check | Cost | Proves |
|---|---|---|---|
| 1 | `npx tsc --noEmit` clean | 3 s | the new names are in every table |
| 2 | 8.1: three moves `breaks 0:`, numbers match the table | 1 s | the nine laws |
| 3 | 8.2: `ground.test.ts` passes with the new tests | 1 s | mirror, aim, "lighter than heavy" |
| 4 | 8.3: only three removed lines; heavy numbers unchanged | 5 s | the heavy kicks are untouched |
| 5 | Whole suite passes | 30 s | nothing else broke |
| 6 | 8.5: seven sheets, each row of the table ticked in `PROGRESS.md` | about 6 min | it looks as specified |
| 7 | 8.5: seven videos in the review folder | about 6 min | the owner can judge the feel |
| 8 | Vite on 5284 stopped; no frame dumps left | 5 s | clean machine |

No co-op run, no `solo-parity`, no in-game check (nothing in the game plays these moves yet).

Report back: branch, commit, the three printed metric blocks, the sheet and video paths, the ticked table, and anything
that did not match this guide.
