# Katana combat animations: the build guide

For the builder (Gemini 4 Neon). Written by Fable, the planner, on 2026-12-07. This guide plus the code is all you get.
Build exactly what it says. Where it gives a number, use that number. Where it says "do not", do not.

What you build: the first-person katana animations for a new control scheme, on the viewmodel test page only.

| Input (wired later, by another job) | Move ids | Where |
|---|---|---|
| `S` + tap LMB, three in a chain | `stab1`, `stab2`, `stab3` | `swordClip.ts` |
| Hold LMB (load), release (strike), five directions | `load` + `heavyUp`, `heavyOverhead`, `heavyLeft`, `heavyRight`, `heavyThrust` | `swordClip.ts` |
| Quick tap RMB outside Instinct: parry that connects | the existing `Rig.deflect(..., true)` | `swordGuard.ts` |
| Quick tap RMB that meets nothing | `parryWhiff` | `swordGuard.ts` |

You do **not** wire inputs, damage, sounds or camera. `Melee.ts`, `melee/data.ts`, `melee/parry.ts` and `melee/combo.ts`
stay untouched. After your job the game plays exactly as before; the new moves exist in the rig and are proven on
`/?sandbox=viewmodels&weapon=sword`.

**How the numbers here were made.** Every pose below was worked out with the game's own cut solver
(`swordCut.ts`: `cutThrough`, `cutPose`, `thrustPose`) and projected through the viewmodel camera. They were **not
rendered**: nobody has yet seen the arms in these poses. So the first thing you do (section 5, pass 0) is take stills of
the key poses and look at the arms. Screen spots are (across %, down %) of 1440x900 from the top left corner.

**The camera.** The world camera is 80 degrees, but the sword and the arms are drawn by the viewmodel camera, which is
**58 degrees tall** (`tools/scripts/katana-measure.mjs` uses `tan(29 deg)`). Every screen spot in this guide is through
the 58 degree camera, the same as the notes in `swordClip.ts` and `swordGuard.ts`. View space: x right, y up, -z ahead,
metres, the eye at the origin. A pose is `[x, y, z, eulerX, eulerY, eulerZ]` of the middle of the hilt. The guard is
0.112 m up the blade from there, the tip 0.98 m.

For reference, `REST` is hilt (76, 93), guard (71, 72), tip (53, 3).

---

## 0. Rules for this job

- **Branch.** Your own worktree, new branch `katana-combat-anim` from `origin/dev`:
  `git fetch origin dev && git checkout -B katana-combat-anim origin/dev`. This guide is on branch
  `plan/katana-combat-anim`; read it with `git show plan/katana-combat-anim:docs/proposals/katana-combat-neon-guide.md`.
- **Port.** Your own Vite on **5283**: `OP2_NO_HMR=1 npx vite --port 5283 --strictPort`. Never 5173. Restart it after
  editing `src` and before any picture (it serves stale code otherwise). Stop it when you finish.
- **Node 22:** `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`, then `npm ci`.
- **Pictures with our tools only:** `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port 5283`.
  Never your own browser.
- **No co-op runs:** never `coop-all.mjs`, `coop-fx-matrix.mjs`, `solo-parity.mjs`. This is a single-player viewmodel job.
- **No slow motion, no hit-stop, no clock changes.** `ctx.time` only; no `performance.now()`, no `setTimeout`, no
  `Math.random` in a clip. No allocation per frame (scratch arrays at module level, as the two files already do).
- **No push.** Commit on `katana-combat-anim` only. Never `git add -A`, `git add .`, `git commit -a`, `git stash`. One
  plain sentence per commit, trailer `Co-Authored-By: Gemini 4 Neon <noreply@google.com>`.
- **At most 3 refine passes** after the first full build. A pass is: run the finish line (section 5), fix what failed,
  run it again. After the third, stop, keep the best version and list what is still wrong.
- **Stuck rule.** The same error 3 times, or 20 minutes on one thing without progress: stop, write `STUCK: <why>` at the
  top of the progress file, and finish with a report.
- **Progress file:** `tools/out/katana-combat-anim/PROGRESS.md`. Plain running notes of what you are doing right now,
  updated as you go.
- **Review media:** `tools/out/review/katana-combat-anim/` (the list is in section 5.4).
- **Files you may touch:** `src/core/gameplay.ts` (types only), `src/weapons/viewmodels/def.ts`,
  `src/weapons/viewmodels/rig.ts` (only the lines section 3 names), `src/weapons/viewmodels/models/swordClip.ts`,
  `swordGuard.ts`, a new `swordHeavy.test.ts` beside them, `tools/scripts/katana-sheets.mjs`,
  `tools/scripts/katana-measure.mjs`, `docs/notes/viewmodels.md`. Nothing else. `swordCut.ts` needs no change.
- **Do not change this plan.** If a number cannot be met, apply the tuning rule in section 5.5, and if that is not
  enough keep the plan's pose and report the measured value. Do not redesign a move.

---

## 1. What the owner likes, what the owner hates

**Likes, and this is the quality bar:** the light slash chain (`CUT1`, `CUT2`, `CUT3` in `swordClip.ts`) and the
guard, block and deflect (`swordGuard.ts`). In both, the two arms travel across the screen with the blade. Measured on
today's code: in `CUT3` the guard crosses 76 % of the screen diagonal, the hands travel 0.92 m, and from the wind-up to
the blow the tip travels only 1.2 times as far as the guard. The blade is carried in already set; the hands do the work.

**Hates:** `CLEAVE_CUT` (`cleave`). The hands move 0.19 m while the blade turns 125 degrees: the tip travels 5.7 times
as far as the guard. That is a wrist twist, and it reads as weak. **Do not copy anything from `CLEAVE_CUT`. Do not
edit it either; it stays as it is.**

**The reference for the overhead strike** is the chop in `src/enemies/outpost/executions/scenes/katanaBehead.ts`
(`CHOP`, `chopKey`, `chopShares`): the arms swing about the shoulders from above the head to belt height, the hands
travel at least 0.7 m, the blade stays nearly in line with the arms, and the wrists add under 30 % of the blade's turn,
with a small snap at the end.

### Principles (all moves)

1. **The hands drive.** A cut is a `cutThrough` arc: the hilt rides an arc about a pivot, the blade lies in the cutting
   plane. Nothing is keyed as Euler angles by hand. A thrust is a `thrustPose` on a fixed line.
2. **The edge leads the travel.** `cutPose` guarantees it inside a cut. The edge turns over only in a "set" between two
   moves or on the way into a load, never during a strike.
3. **One arc from load to finish.** A held load is a point on the same arc the strike uses. Releasing finishes the
   wind-up (the hands go further back along the arc, usually out of the frame) and then cuts. No pose pops.
4. **Slow, fast, dead stop.** Wind-up eases out to stillness, the strike accelerates into the blow (fastest at
   contact), the follow-through brakes hard, then a dead-still hold before recovery.
5. **Both hands are on the hilt on every frame** (`gripR`, `gripL`, as the def has them). You never move a hand off.

### Do-not list

- No wrist-twist strike: no move where the tip travels more than the limits in section 5.2 allow against the guard.
- No roll about the blade's own length inside a strike or a thrust (limit 2 degrees).
- No flat leading (limit 3 degrees out of the cutting plane).
- No hand, forearm, elbow or shoulder cap covering the crosshair (the middle 8 % of the screen) at a held load, and no
  arm geometry cut open by the near plane on any on-screen frame.
- No changes to `CUT1`, `CUT2`, `CUT3`, `WAVE_CUT`, `CLEAVE_CUT`, `STAB`, `FLURRY_LINES`, `SPIN_TURN`, `COCK`,
  `GUARD_POSITIONS`, `PARRY` or any existing timing. The old `stab` and `cleave` moves keep working: the game still
  calls them.
- No adjectives turned into motion of your own. If a pose is not written here, it is not in the move.

---

## 2. The eight moves at a glance

| Move | Length ms | Blow at ms | `impact` share | Built from |
|---|---|---|---|---|
| `stab1` | 220 | 60 | 0.273 | thrust line `T1` |
| `stab2` | 240 | 64 | 0.267 | thrust line `T2` |
| `stab3` | 300 | 84 | 0.280 | thrust line `T3` |
| `load` (held) | open | - | - | a point on the heavy's own arc or line |
| `heavyUp` | 520 | 135 | 0.260 | `HEAVY_UP` cut |
| `heavyOverhead` | 600 | 160 | 0.267 | `HEAVY_OVERHEAD` cut |
| `heavyLeft` | 560 | 150 | 0.268 | `HEAVY_LEFT` cut |
| `heavyRight` | 560 | 150 | 0.268 | `HEAVY_RIGHT` cut |
| `heavyThrust` | 620 | 150 | 0.242 | thrust line `TH` |
| `parryWhiff` | 220 | - | 0 | `CHECK` pose |

All times in this guide are milliseconds at the lengths above. As with the existing moves, store them as shares of
the move and let `nominal()` move the blow to `a.impact`.

---

## 3. Engine hooks (small, exact)

### 3.1 Types (`src/core/gameplay.ts`)

```ts
export type SwordMove = 'light1' | 'light2' | 'light3' | 'windup' | 'block' | 'heavy' | 'stab' | 'cleave' | 'spin' | 'wave' | 'flurry'
  | 'stab1' | 'stab2' | 'stab3'
  | 'load' | 'heavyUp' | 'heavyOverhead' | 'heavyLeft' | 'heavyRight' | 'heavyThrust'
  | 'parryWhiff';

/** Which heavy a held left click is loading. */
export type SwordLoad = 'up' | 'overhead' | 'left' | 'right' | 'thrust';
```

In the `ViewmodelRig` interface add, optional like its neighbours:
`load?(dir: SwordLoad | null): void;`

### 3.2 `Anim` (`def.ts`)

One new field: `load: SwordLoad | null = null;` ("the heavy being loaded while `swing === 'load'`"). Nothing else.
The time held is `a.swingP` (see below), and the charge level is the existing `a.charge`.

### 3.3 `Rig` (`rig.ts`)

- New method:
  ```ts
  /** Holds the katana in the load stance of a heavy (`dir`), or lets go of it (`null`: back to rest). */
  load(dir: SwordLoad | null): void
  ```
  With a direction: `a.swing = 'load'`, `a.load = dir`, `a.swingSeconds = 1`, `a.swingP = 0`, `a.impact = 0`,
  `a.contact = -1`, `this.swingClock = 0`, `this.swingLag = 0`, `this.dragLeft = 0`. Because `swingSeconds` is 1,
  **`a.swingP` is the seconds held**. Calling it again with a different direction restarts the clock (the clip then
  eases from wherever the sword is to the new stance). Calling it again with the same direction does nothing.
  With `null`: if `a.swing === 'load'`, set `a.swing = null`; always `a.load = null`.
- `swing()`: set `a.load = null` when any move starts.
- A `load` is held like `windup`: in `update`, the line that ends a move
  (`if (a.swing !== 'windup' && this.swingClock >= 1 + ...) a.swing = null`) must also skip `'load'`; `contact()`
  must ignore `'load'` as it ignores `'windup'`.
- `reset`/`equip` paths that set `a.swing = null` also set `a.load = null`.

How the game will use it (for your scenes; you do not wire it): `rig.load('right')` when the hold starts, optional
`rig.setCharge(0..1)` as the charge fills, then `rig.swing('heavyRight', 0.56, 0.268)` on release, or `rig.load(null)`
to cancel. A release with no load first must also work (the clip winds up from wherever the sword is).

### 3.4 The clip (`swordClip.ts`)

- New branches in `clip()` for the ten ids. Export what the proof scripts need: add the four heavy cuts to
  `KATANA_CUTS` and their swings to `SWINGS`/`KATANA_BEATS`; export `THRUSTS` (the four thrust specs of section 4) and
  `LOAD` (`{ share, creep }` per direction, section 4.2); add `stab1..3`, `heavy*` and `load*` to `KATANA_POSES`.
- **Rest after a cancelled load.** Today the last `else` does `set(cur, REST)`, which would pop. Change it: when the
  move becomes `null`, `from` already holds the last pose (the existing `from.set(cur)` on a move change); count
  seconds since then at module level and write `slerpPose(cur, from, REST, inOut(clamp(since / 0.16)))`. For every
  existing move the sword is already at `REST` by then, so nothing changes for them (section 5.2 checks it).
- `Swing` gets two options: `rest: true` (the set carries the sword to `REST` instead of to a next cut) and nothing
  else. The heavies use `skip: false`.

### 3.5 The guard (`swordGuard.ts`)

- In `blockOverlay`, the line that cancels a deflect (`if (a.swing !== 'windup' && !newDeflect && !legacyBlock)`)
  kills a parry from rest one frame after it starts. Replace the test with "an attack is playing":
  `a.swing !== null && a.swing !== 'windup' && a.swing !== 'parryWhiff'`.
- `parryWhiff` is drawn by a new exported function `whiffClip(a, cur, from, rest)` here, called from `clip()` as
  `guardClip` is.
- Export a small helper for a glint running along the blade (the raise already does it inline with `emitGlint` at
  0.50, 0.73 and 0.95 of the blade): `bladeGlintRun(a, pose, stage)`. The load and the whiff use it.

Nothing in `sword.ts` changes.

---

## 4. The moves, pose by pose

Words: "guard" is the tsuba (where the right hand is), "hilt" the middle of the grip (the pose's position). The left
hand is on the pommel end, 0.15 m behind the right along the hilt. "Off-screen" means outside 0..100.

### 4.1 The three light stabs

All three are built like the existing stab (`stabAlong`, `stabPose`), from one spec each. Make the existing functions
take a spec instead of the constants `STAB`, `STAB_HILT`, `STAB_AIM` (the old `stab` passes its own, unchanged):

```ts
interface Thrust {
  hilt: Vec3;   // where the hilt is when the tip arrives
  aim: Vec3;    // the point the tip arrives at; the blade always points at it
  back: number; // metres drawn back along the line before the lunge
  cock: number; load: number; hit: number; in: number; hold: number; out: number; // shares of the move
  air: number; bury: number; full: number; rip: number;  // metres, as STAB's
  wrench: readonly [number, number] | null; lever: readonly [number, number];
  next: 'stab2' | 'stab3' | 'rest' | null;  // where the set carries the sword after `out`
}
```

The hilt only ever moves along its line (hilt to aim), except in the set. The blade always points at `aim`, edge
straight down (`thrustPose`), so there is no roll. In a body the hands follow the steel through `a.sink` exactly as
`stabAlong` does today (in with the buried length up to `bury` at `full` metres, out with it).

| | `T1` (`stab1`) | `T2` (`stab2`) | `T3` (`stab3`) |
|---|---|---|---|
| `hilt` | `[0.15, -0.10, -0.50]` | `[-0.16, -0.05, -0.52]` | `[0.05, -0.17, -0.52]` |
| `aim` | `[0, 0, -1.47]` | `[0, 0, -1.49]` | `[0, 0, -1.49]` |
| `back` m | 0.26 | 0.24 | 0.34 |
| pulled back by (ms) | 22 | 26 | 30 |
| still until (ms) | 34 | 38 | 50 |
| tip arrives (ms) | 60 | 64 | 84 |
| driven in by (ms) | 86 | 92 | 120 |
| held until (ms) | 120 | 128 | 190 |
| drawn out by (ms) | 160 | 170 | 236 |
| set until (ms) | 220, to `T2` pulled back | 240, to `T3` pulled back | 300, to `REST` |
| `air` / `bury` / `full` / `rip` m | 0.10 / 0.18 / 0.35 / 0.22 | 0.10 / 0.18 / 0.35 / 0.22 | 0.14 / 0.26 / 0.50 / 0.32 |
| wrench | none | none | 140 to 175 ms, lever `[0.012, -0.018]` |

Screen spots (hilt / guard / tip):

| Key pose | `stab1`: low right | `stab2`: shoulder height, across from the left | `stab3`: centre, from below |
|---|---|---|---|
| PULLED BACK | (94, 97) / (77, 79) / (52, 52) | (10, 70) / (24, 63) / (48, 51) | off the bottom / off the bottom / (51, 55) |
| TIP ARRIVES | (67, 68) / (62, 63) / (50, 50) | (33, 59) / (37, 56) / (50, 50) | (55, 79) / (54, 72) / (50, 50) |
| DRIVEN, at the air | (63, 64) / (59, 60) / (49, 49) | (37, 57) / (40, 55) / (51, 50) | (54, 70) / (53, 65) / (50, 49) |
| DRIVEN, buried | (60, 61) / (58, 58) | (39, 55) / (42, 54) | (53, 65) / (52, 61) |
| DRAWN OUT | (68, 70) / (63, 64) | (30, 60) / (36, 57) | (56, 85) / (55, 75) |

What each one is, moment by moment:

**`stab1`, 220 ms: the jab.** From `REST` (or anywhere).
1. 0 to 22 ms, PULL BACK: the hilt goes to the bottom right corner, 0.26 m back along the line, out-cubic. The blade
   drops from standing up to level and points at the crosshair by 22 ms: this is the one place the blade turns, and it
   is a set. The right fist is at the bottom right edge; the left hand and both forearms are off-screen.
2. 22 to 34 ms, STILL: nothing moves (12 ms, one frame at 60 fps: the snap needs a visible start).
3. 34 to 60 ms, LUNGE: straight up the line, distance left falling as `1 - u^2` (fastest on arrival). The hands come up
   and in from the bottom right to (67, 68); the arms extend; the tip stays within 3 % of the crosshair the whole way.
4. 60 to 86 ms, DRIVE: 0.10 m further at the air, up to 0.18 m in a body, decelerating (`1 - (1-u)^2`).
5. 86 to 120 ms, STICK: dead still but for the existing 8 mm decaying shudder (halve it: 4 mm).
6. 120 to 160 ms, DRAW OUT: back along the line to 0.04 m short of where the tip arrived, smoothstep.
7. 160 to 220 ms, SET: slerp (`inOut`) to `T2`'s pulled-back pose: the hands cross the screen low, right to left, the
   blade swinging to point at the crosshair from the left. If no `stab2` follows, the rig's recover carries it to `REST`.
   What the player reads: a light, fast poke, the lightest of the three.

**`stab2`, 240 ms: the cross thrust.** Starts in or near `T2` pulled back (hilt at the left edge, (10, 70)).
1. 0 to 26 ms, PULL BACK: finish arriving at the pulled-back pose (out-cubic from wherever the sword is). Both fists
   are at the left edge at chest height, the right arm across the body, the blade level, pointing right and in at the
   crosshair.
2. 26 to 38 ms, STILL.
3. 38 to 64 ms, LUNGE along `T2`: the hands travel from the left edge to (33, 59), knuckles just under eye height, the
   blade nearly level across the left half of the screen with its tip on the crosshair.
4. 64 to 92 DRIVE, 92 to 128 STICK, 128 to 170 DRAW OUT (as `stab1`, its own numbers).
5. 170 to 240 ms, SET: to `T3` pulled back: the hands drop down and to the centre and leave the bottom edge; the blade
   stays pointing at the crosshair, now rising to it from below.
   What the player reads: the second beat comes from the other side and higher. It must never look like `stab1` again.

**`stab3`, 300 ms: the finisher.** Starts in or near `T3` pulled back (hands under the bottom edge, only the blade
showing, rising from the bottom centre to the crosshair).
1. 0 to 30 ms PULL BACK, 30 to 50 ms STILL (20 ms: a longer breath than the first two, so it reads as loaded).
2. 50 to 84 ms, LUNGE along `T3`: both fists rise into view at the bottom centre and drive to (55, 79); the blade runs
   from just under the crosshair's right to the crosshair, edge down.
3. 84 to 120 DRIVE (0.14 m at the air, 0.26 m buried: the deepest of the three), 120 to 190 STICK with the 8 mm
   shudder, and in a body a small wrench from 140 to 175 ms (the hilt levered 1.2 cm right and 1.8 cm down about the
   wound, as the old stab's wrench works).
4. 190 to 236 ms DRAW OUT (rip 0.32 m), 236 to 300 ms SET to `REST` (`inOut`).
   What the player reads: two hands, dead centre, firmer and deeper. The chain ends here; a fourth tap is `stab1` again,
   which starts from wherever the sword is.

With `a.impact` 0 (blow on the click) all three drop the pull-back and lunge from the current pose, as `stab` does.
Smear `0.35` from the start of the lunge to the end of the drive. No blade heat.

### 4.2 The load stances (move `load`)

One clip for all five. `T` is `a.swingP` (seconds held).

- **Entry, T 0 to 0.16 s:** slerp from where the sword was (`from`) to the HOLD pose, out-cubic. This is a set: the
  edge may turn here.
- **Tension, T 0.16 to 0.9 s:** the stance creeps further into the wind-up: for a cut, the lever angle goes from
  `cut.from * share` to `cut.from * (share + creep)` with out-quad; for the thrust, the hilt creeps 0.03 m back along
  its line. After 0.9 s it stays there.
- **Tremor, fading in from T 0.5 to 1.1 s and then constant:** for a cut, add to the lever angle
  `0.25 deg * sin(2 pi 9 T) + 0.12 deg * sin(2 pi 14.3 T)`; for the thrust, move the hilt by
  `0.0015 m * sin(2 pi 9 T)` in x and `0.0012 m * cos(2 pi 11 T)` in y while the blade keeps pointing at `aim` (the tip
  stays locked on the crosshair). Before 0.5 s the stance is alive only through the creep.
- **Charge:** `a.bladeHeat` target is `0.25 * a.charge`. On the frame `a.charge` first reaches 1 during a load, run one
  glint from 0.3 to 0.95 of the blade over 80 ms (`bladeGlintRun`).
- No smear. Both hands on the hilt throughout.

`LOAD` values and the HOLD pictures (hilt / guard / tip):

| Direction | Cut or line | `share` | `creep` | HOLD at entry | HOLD after the creep | Edge faces | What shows |
|---|---|---|---|---|---|---|---|
| `up` | `HEAVY_UP` | 0.60 | 0.08 | (61, 81) / (58, 83) / (48, 90) | (62, 88) / (59, 89) / (48, 91) | up | fists low, right of centre; blade low and level, pointing ahead under the crosshair, back of the blade to the floor |
| `overhead` | `HEAVY_OVERHEAD` | 0.42 | 0.08 | (73, 21) / (68, 13) / off the top | (78, 9) / (71, 0) / off the top | forward and down | fists high on the right, the right one near the top edge; forearms rising up the right third; blade leaving the top edge, going up and forward |
| `left` | `HEAVY_LEFT` | 0.62 | 0.08 | (29, 70) / (22, 68) / off the left | (21, 72) / (14, 70) / off the left | forward and right | fists left, lower third; blade level, leaving the left edge; right arm across the body |
| `right` | `HEAVY_RIGHT` | 0.62 | 0.08 | (71, 70) / (78, 68) / off the right | (79, 72) / (86, 70) / off the right | forward and left | mirror of `left` |
| `thrust` | `TH` at 0 m | - | 0.03 m | (77, 93) / (68, 79) / (50, 50) | about (79, 96) / (69, 81) / (50, 50) | down | fists bottom right, braced back; blade a long line from them to the crosshair, tip dead centre |

HOLD poses at entry, for the pass 0 stills (these are `cutPose(cut, cut.from * share)` and `thrustPose`; compute them,
do not paste them):

- `up` `[0.128, -0.218, -0.637, -0.476, 0.183, -3.048]`
- `overhead` `[0.189, 0.149, -0.461, 0.751, 0.174, -0.160]`
- `right` `[0.249, -0.145, -0.652, 0.144, -1.124, -1.571]`
- `left` `[-0.249, -0.145, -0.652, 0.144, 1.124, 1.571]`
- `thrust` `[0.170, -0.170, -0.360, 0.174, 0.172, -0.030]`

A cancelled load (`rig.load(null)`) eases to `REST` in 160 ms (section 3.4).

### 4.3 The four heavy cuts

All four are `cutThrough` arcs played by the existing `sampleSwing`/`swingPose`, with `skip: false`, `rest: true` and
these additions:

- **Wind-up on the arc.** When the move starts from a `load` of its own direction, the wind-up (0 to `cock`) is not a
  slerp: drive the lever angle from the angle the load was showing to `cut.from` with `inOut`, through `cutPose`, so the
  hands ride the arc back (and out of the frame). Keep a module-level "angle the load last showed" for this. When it
  starts from anything else, the existing slerp to `cutPose(cut, cut.from)` is used.
- From `cock` to `load` (the last 15 ms before the strike) the sword is still, as in the light cuts (use
  `creepBack: true` with `creep` 1 degree: the last breath goes back, never forward).
- Smear `0.85` from the start of the strike to the end of the follow-through. Blade heat 0.5 through the strike,
  falling on its own after.

```ts
const HEAVY_RIGHT = cutThrough({ side: 0, off: 0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.42, 0.50], [0.72, -0.33], [0.62, -0.47]], blade: [72, 52, -52], whip: 1 });
const HEAVY_LEFT = cutThrough({ side: 180, off: -0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.42, 0.50], [0.72, -0.33], [0.62, -0.47]], blade: [72, 52, -52], whip: 1 });
const HEAVY_UP = cutThrough({ side: 270, off: -0.26, aim: 1.25, pivot: [-0.3, 0.5],
  hilt: [[0.44, 0.40], [0.68, -0.06], [0.60, -0.26]], blade: [18, 40, -46], whip: 1 });
const HEAVY_OVERHEAD = cutThrough({ side: 90, off: 0.30, aim: 1.25, pivot: [-0.04, -0.26],
  hilt: [[0.064, 0.229], [0.64, -0.14], [0.60, -0.26]], blade: [84, 12, -14], whip: 1 });
```

Times (ms) and swing options:

| | `heavyRight` / `heavyLeft` (560) | `heavyUp` (520) | `heavyOverhead` (600) |
|---|---|---|---|
| wound up by (`cock`) | 55 | 45 | 65 |
| strike starts (`load`) | 70 | 60 | 80 |
| blow (`hit`) | 150 | 135 | 160 |
| follow-through's far end (`stop`) | 215 | 195 | 182 |
| back from the overshoot (`settle`) | 255 | 230 | 205 |
| dead-still hold until (`set`) | 340 | 300 | 330 |
| back at `REST` | 560 | 520 | 600 |
| `ease` (strike) | 2.2 | 2.2 | 2.0 |
| `over` (overshoot) | 3 deg | 3 deg | 1 deg |

Key pictures (hilt / guard / tip). COIL is the full wind-up (`cut.from`), CONTACT is angle 0, END is `cut.to`.

| Pose | `heavyRight` | `heavyLeft` | `heavyUp` | `heavyOverhead` |
|---|---|---|---|---|
| COIL | all off the right edge, hilt (118, 89) | all off the left edge, hilt (-18, 89) | hilt off the bottom (72, 134); tip (49, 97) | everything above and behind the eye, out of view |
| EARLY STRIKE (30 % of the angle left; 15 % for overhead) | (47, 66) / (54, 64) / (85, 54) | (53, 66) / (46, 64) / (15, 54) | (59, 59) / (57, 65) / (48, 87) | (65, 54) / (61, 47) / (48, 28) |
| CONTACT | (24, 67) / (33, 65) / (69, 53) | (76, 67) / (67, 65) / (31, 53) | (60, 42) / (58, 51) / (49, 87) | (64, 70) / (60, 64) / (47, 46) |
| END | (7, 72) / (4, 69) / off the left | (93, 72) / (96, 69) / off the right | (63, 10) / (60, 4) / off the top | (65, 90) / (61, 88) / (48, 80) |

**`heavyRight` (D + hold): the right-to-left cleave.** A level plane a hand's width under the eye, the bigger brother
of `CUT3`.
1. 0 to 55 ms, COIL: from the hold (fists at (71..79, 70)) the hands go right and back along the arc and leave the right
   edge; the blade lays back to 72 degrees off the line to the target. The elbows fold in to the right side.
2. 55 to 70 ms: still (off-screen; the picture is empty of steel for one frame, which is the anticipation).
3. 70 to 150 ms, STRIKE: the hands sweep right to left across the lower middle of the screen at 65 to 70 % down, the
   arms extending (reach 0.96 to 1.17 m from the pivot); the blade trails the hands, lying 72 falling to 52 degrees off
   the line to the target, edge forward and left, into the target. It turns only 20 degrees in the whole strike.
   Slowest at the start, fastest at the blow.
4. 150 ms, CONTACT: guard at (33, 65), tip at (69, 53): the blade lies across the crosshair, passing just under it.
5. 150 to 215 ms, FOLLOW-THROUGH: the hands brake and reach the left edge (7, 72); the wrists let go and the blade
   whips through to 52 degrees past the line, tip off the left edge. Overshoot 3 degrees, back by 255 ms.
6. 255 to 340 ms: dead still, the arms thrown across the body to the left.
7. 340 to 560 ms: one slerp (`inOut`) to `REST`.
   What the player reads: the whole screen is cut in half, right to left.

**`heavyLeft` (A + hold): the left-to-right cleave.** The exact mirror: every x negated (`side: 180`, `off: -0.24`).
The right hand is still the top hand, so in the coil the right arm lies across the body and in the follow-through both
arms open out to the right. Nothing else differs. This is the game's first flat left-to-right katana cut.

**`heavyUp` (hold, no direction): the rising cut.** An upright plane 0.26 m right of the eye, crossing the line of
sight 1.25 m out, seen 12 degrees from its left.
1. 0 to 45 ms, COIL: the fists (at (61..62, 81..88)) dip down and back out of the bottom edge; the blade stays low,
   pointing ahead, edge up, its tip sinking to the bottom edge at (49, 97).
2. 45 to 60 ms: still.
3. 60 to 135 ms, STRIKE: the hands drive up and forward, from under the frame up the right of centre to (60, 42); the
   arms straighten (reach 0.75 to 1.13 m); the blade hangs below the hands, 18 rising to 40 degrees below the line to
   the target, edge up, and is dragged up after them: a tall line just right of the crosshair.
4. 135 ms, CONTACT: guard at (58, 51), level with the crosshair and 8 % to its right; tip at (49, 87).
5. 135 to 195 ms, FOLLOW-THROUGH: the hands carry on to the top edge (63, 10) and brake; the blade whips up through
   the crosshair to 46 degrees above the line, tip out of the top of the screen. The tip must cross the crosshair's
   height inside 35 ms of the blow.
6. 230 to 300 ms: dead still, arms high. 300 to 520 ms: one slerp to `REST`.
   What the player reads: a rip from the floor to the sky through the middle of the target.

**`heavyOverhead` (W + hold): the overhead cleave.** Modelled on `katanaBehead.ts`. An upright plane 0.30 m right of
the eye, seen 13 degrees from its left. The pivot is the player's shoulders (0.04 m behind and 0.26 m under the eye,
`SHOULDER` in the scene). This one is **not** a trailing-blade cut: the blade stays within 6 degrees of the line of the
arms from the top to the blow, so it turns because the arms swing.
1. 0 to 65 ms, RAISE TO THE TOP: from the hold (fists at (73..78, 9..21), arms 44 degrees above level) the hands go up
   and back to the TOP: arms 78 degrees above level, bent (shoulder to hands 0.50 m), hands above the brow and out of
   the top of the screen, the blade standing nearly upright behind them (6 degrees back of the arms). `inOut`.
2. 65 to 80 ms: still. Nothing of the sword is on screen; only the forearms may show at the top right.
3. 80 to 160 ms, CHOP: the arms swing down about the shoulders through 68 degrees and lengthen from 0.50 to 0.69 m. The
   hands come in from the top edge, pass (65, 54) and reach chest height; the blade comes down with them like one long
   lever, a tall line just right of centre sweeping down the screen, edge down. Wrists firm: the blade's angle to the
   arms changes 4 degrees in the whole chop.
4. 160 ms, CONTACT: hilt (64, 70), guard (60, 64), tip (47, 46): the tip is at the crosshair.
5. 160 to 182 ms, STOP: the arms go on 10 degrees to belt height (65, 90) and the wrists snap the last 16 degrees: the
   blade ends pointing forward and down, tip at (48, 80). Overshoot 1 degree only: this stop is dead.
6. 182 to 300 ms: the stop's shudder, as the cleave's (`exp(-18 t)`, 1.4 cm, dying out by 300 ms).
7. 300 to 330 ms: dead still. 330 to 600 ms: one slerp to `REST`.
   Measured on these keys: hands travel 0.73 m straight (0.91 m along the arc), the arms turn 78 degrees, the wrists add
   20 % of the blade's 98 degree turn. What the player reads: both arms bring the sword down like an axe.

### 4.4 `heavyThrust` (S + hold): the long thrust

```ts
const TH: Thrust = { hilt: [0.17, -0.17, -0.36], aim: [0, 0, -1.325], /* the HOLD itself is 0 m along the line */ ... };
```

Here distances along the line are measured from the HOLD (0 m), positive toward the target. The line is
`[-0.1709, 0.1709, -0.9703]`.

| Key pose | ms | Metres along the line | hilt / guard / tip |
|---|---|---|---|
| HOLD | before 0 | 0 (creeping to -0.03) | (77, 93) / (68, 79) / (50, 50) |
| SINK BACK | 0 to 60, out-cubic | -0.10 | off the bottom right / (75, 91) / (51, 51) |
| STILL | 60 to 75 | -0.10 | the same |
| LUNGE, tip arrives | 75 to 150, `1 - u^2` left | +0.22 | (63, 71) / (59, 65) / (49, 48) |
| DRIVEN, at the air | 150 to 205 | +0.34 | (59, 65) / (57, 60) / (48, 47) |
| DRIVEN, buried (`a.sink` at 0.7 m or more) | 150 to 205 | +0.52 | (55, 58) / (54, 56) |
| HOLD IN, with the wrench | 205 to 400; wrench 250 to 330 | the same | hilt levered 3.5 cm right, 5 cm down about the wound |
| RIPPED OUT | 400 to 480, smoothstep | +0.04 | (73, 87) / (66, 76) / (50, 50) |
| to `REST` | 480 to 620, `inOut` | - | `REST` |

1. The sink back is the load's last breath: the fists drop out of the bottom right corner, the blade stays on the
   crosshair.
2. The lunge is the longest thrust in the game: the hands come from under the frame up to the centre, the arms thrown
   straight (hilt 0.57 m ahead of the eye on arrival, 0.86 m buried).
3. In a body the hands follow the steel as in `stabAlong` (`bury` 0.30 m at `full` 0.7 m, on top of the 0.22). The
   8 mm shudder at the stop is 12 mm here.
4. The wrench is the old stab's, bigger: the hilt is levered about the point where the visible steel ends, so the blade
   turns in him and never about its own length.
5. The rip out is fast (80 ms) and ends short of the hold.
   What the player reads: braced, aimed, and then the whole body goes through the point.

Smear `0.5` from the lunge's start to the drive's end. Blade heat 0.5 through the lunge.

### 4.5 The quick parry that connects (no new move)

The game will call `rig.swing('parryWhiff', 0.22)` on the tap and, if a shot is parried inside the window,
`rig.deflect(x, y, z, true)`. So a parry that connects starts as a whiff and is taken over by the existing overlay.

1. **Frame 0 of the deflect: the snap.** `triggerDeflect` already does it: the sword jumps in one frame from wherever it
   is (`REST`, or part way to `CHECK`) to the parry pose: hilt `(-0.34, -0.36, -0.98)`, blade aimed into the crosshair:
   hilt (30, 83), guard (34, 77), tip (51, 49). The 150 degree gold arc (`PARRY_FAN_TAIL`, `_MID`, `_EDGE`) is drawn from
   the previous hilt to it, and the star glint at the cut point. Do not change any of it.
2. **0 to 120 ms: the hold**, dead still with the 40 Hz ring (existing).
3. **120 to 280 ms: the return** (existing `inOut` blend to whatever the clip shows underneath). Underneath, the whiff
   has ended and the sword is at `REST`, so the return goes to `REST`. With the fix in section 3.5 this now plays to
   its end from rest; before the fix it was cut off after one frame.
4. **A second shot parried while the first reaction is still playing** (`deflectActive && deflectParry`): the hilt is
   already at the parry pose, so a second gold arc would have no travel. For that case only, take the block path
   (`pickGuardPosition` among the seven guards, one-frame snap, 90 ms hold, 135 ms return) but draw its fan with
   `PARRY_FAN_EDGE` and the star glint at the cut point. The return still goes to `REST`.
5. From the Instinct guard (`a.swing === 'windup'`, `a.charge > 0`) nothing changes at all.

Check: from `REST` the guard travels (71, 72) to (34, 77): 37 % of the screen's width in one frame.

### 4.6 `parryWhiff`, 220 ms

```ts
const CHECK: Pose = [0.10, -0.42, -1.05, 1.66, 0.43, -1.02];
```

`CHECK` is the HOME guard's angle (`COCK`), nearer and lower: hilt about (55, 86), guard about (53, 78), tip about
(32, 8). The blade stands across the centre leaning left, its flat to the eye, covering the crosshair's left.

| ms | What happens |
|---|---|
| 0 to 50 | `REST` to `CHECK`, out-cubic, position linear and angle slerped (`mixPose`). The guard travels (71, 72) to (53, 78), the tip (53, 3) to (32, 8); the hilt moves 0.62 m forward. On the first frame, one white fan from the `REST` blade to the `CHECK` blade (`BLOCK_FAN` at `bright: 0.5`). |
| 50 | One glint at 0.5 of the blade, then at 0.95 by 66 ms (`bladeGlintRun`). |
| 50 to 110 | Dead still at `CHECK`. No ring, no breath: nothing was hit. |
| 110 to 220 | `CHECK` to `REST`, `inOut`. |

Started from any pose other than `REST` it eases from that pose (`from`). It never sets `a.charge`, never calls
`guardClip`, and leaves `holding` false, so it cannot be mistaken for the Instinct guard: no 140 ms raise, no
overshoot, no breath, back at rest 220 ms after the tap.

---

## 5. Checks and the finish line

### 5.1 Pass 0, before building any move (about 4 minutes)

Write the HOLD, COIL, CONTACT and END poses of every move (from your own `cutPose`/`thrustPose` calls) to a JSON file
and take stills with the existing `KAT=poses` scene:

```sh
KAT=poses KAT_POSES=tools/out/katana-combat-anim/poses.json node tools/sheet.mjs --port 5283 \
  --url "/?sandbox=viewmodels&weapon=sword" --script tools/scripts/katana-sheets.mjs \
  --frames <count> --every 48 --w 1440 --h 900 --dpr 2 --out tools/out/katana-combat-anim/poses.png
```

Look at every still for: an arm cut open by the near plane, an elbow or shoulder cap in the picture's middle, a wrist
bent past 75 degrees, a hand off the hilt, the crosshair covered at a HOLD. Fix with the tuning rule (5.5) before
building on a pose.

### 5.2 Measured checks

Extend `katana-measure.mjs` (it already reads `[kat] pose` lines and `KATANA_BEATS`/`KATANA_CUTS`/`STAB`) to print
these, and put the pure-maths ones in `swordHeavy.test.ts` as well. Screen diagonal is 1698 px.

| Check | Applies to | Pass |
|---|---|---|
| Guard travel on screen, wind-up to END, share of the diagonal | `heavyLeft`, `heavyRight` | 85 % or more (today's `CUT3`: 76 %) |
| | `heavyUp` | 55 % or more |
| Hand path, COIL to END, metres | four cuts | `heavyLeft`/`Right` 0.95 or more; `heavyUp` 0.70 or more; `heavyOverhead` 0.70 or more in a straight line (`handTravelM`) |
| Tip path over guard path, COIL to CONTACT | `heavyLeft`, `heavyRight`, `heavyUp` | 1.6 or less (`CUT3` 1.18; `CLEAVE_CUT` 5.66 fails) |
| | `heavyOverhead` | 2.6 or less |
| Wrist share, as `chopShares` in `katanaBehead.ts`: sum of the wrist angle's changes over the blade's turn, TOP to END | `heavyOverhead` | under 30 % (planned 20 %) |
| Blade to arm line, TOP to CONTACT | `heavyOverhead` | within 8 degrees |
| Flat leading (travel out of the blade's own plane), strike | all four cuts | 3 degrees or less |
| Roll about the blade's length, strike or lunge | all eight attacks | 2 degrees or less |
| Blade within its cutting plane | all four cuts | 1 degree or less |
| Crosshair to the guard-to-tip line at CONTACT, px | four cuts | `heavyLeft`/`Right` 100 or less (`CUT3`: about 90); `heavyOverhead` 60 or less; `heavyUp` 130 or less, and its tip crosses the crosshair's height within 35 ms after |
| Tip to crosshair, from STILL to tip arrival | three stabs, `heavyThrust` | 27 px or less |
| Tip to crosshair while driven and held (no wrench) | the same | 45 px or less |
| Tip to crosshair during a `thrust` load, tremor on | `load` thrust | 9 px or less |
| Guard distance between the arrivals of `stab1` and `stab2`, and `stab2` and `stab3` | stab chain | 250 px or more each |
| Speed of the hilt: peak in the last 20 ms before the blow | all eight attacks | the move's fastest frame is one of the last two before the blow |
| Dead-still holds: hilt movement between `settle` and `set` | four cuts | under 1 mm a frame |
| Load: hilt travel after T = 0.2 s, without the tremor | five loads | 3 to 12 cm in all (the creep), then none |
| Load to strike: largest one-frame jump of the hilt at release | five heavies | no more than the frame after it (no pop) |
| Cancel: `rig.load(null)` | five loads | at `REST` within 170 ms, no pop |
| On-screen hilt depth | every frame of every move | the hilt is never nearer than 0.22 m to the eye while inside the picture |
| Both hands on the hilt: distance from each hand's grip socket (`gripR`, `gripL`) to its solved palm | every frame | 1 cm or less |
| Wrist bend (as `src/enemies/outpost/executions/armCheck.test.ts` measures it) | every frame | 75 degrees or less; list frames over 60 |
| Parry from rest: frames the reaction plays | 4.5 | 280 ms, not one frame |
| Whiff: back at `REST` | 4.6 | by 220 ms; `getActiveGuardId()` stays `home`, `holding` false |
| Old moves unchanged: `light1..3`, `stab`, `cleave`, `spin`, `wave`, `flurry`, `guard`, `stream` sheets against `origin/dev` with `tools/diff.mjs` | regression | 0 changed pixels with `steady-shot` (or explain each) |

### 5.3 Costs

| Check | Cost | What it proves here |
|---|---|---|
| `npx tsc --noEmit` | 3 s | the new ids are handled everywhere |
| `npx vitest run src/weapons/viewmodels/models/` | 10 s | the pose maths of section 5.2 |
| Whole suite, `npx vitest run --testTimeout=60000` | 30 s | nothing else broke (run once at the end of each pass) |
| One sheet | about 2 min | one move's frames and its `[kat]` numbers |
| All 16 sheets below | about 30 min a pass, 3 at a time | the finish line; this is the job's product, so it is worth it |
| One video | about 2 min | what the owner watches; make them once, after the last pass |

Not run, on purpose: `coop-all.mjs`, `solo-parity.mjs`, any every-mode bot. Nothing here changes what they guard.

### 5.4 Scenes, commands and review media

Add to `katana-sheets.mjs`: a `load` schedule entry (`r.load(dir)`), the new moves in `MOVES` with the lengths and
impact shares of section 2, and these scenes:

| `KAT=` | Schedule (seconds) | `--frames` |
|---|---|---|
| `stabs` | `stab1` 0.10, `stab2` 0.32, `stab3` 0.56, then `stab1` 0.90, `stab2` 1.12 (the loop) | 100 |
| `stab1`, `stab2`, `stab3` | one from rest at 0.10, fake contact at the blow; also with `KAT_BURY=hit` | 36 |
| `heavyUp`, `heavyOverhead`, `heavyLeft`, `heavyRight`, `heavyThrust` | `load` 0.10, `charge` 1 at 0.80, release 1.30 with a fake contact at the blow | 130 |
| `heavy-quick` | `load right` 0.10, release 0.18 (entry not finished) | 60 |
| `heavy-switch` | `load right` 0.10, `load left` 0.50, `load overhead` 0.90, release `heavyOverhead` 1.30 | 130 |
| `heavy-cancel` | `load up` 0.10, `load null` 0.70 | 70 |
| `heavy-noload` | `heavyRight` from rest at 0.10 with no load | 50 |
| `parry-hit` | `parryWhiff` 0.10, `deflect(0.02, 0.05, -0.6, true)` 0.15, a second 0.27 | 50 |
| `parry-whiff` | `parryWhiff` 0.10 | 30 |

One sheet, with its numbers:

```sh
KAT=heavyOverhead KAT_LOG=1 node tools/sheet.mjs --port 5283 --url "/?sandbox=viewmodels&weapon=sword" \
  --script tools/scripts/katana-sheets.mjs --frames 130 --every 16 --w 1440 --h 900 --dpr 2 \
  --out tools/out/katana-combat-anim/heavyOverhead.png > tools/out/katana-combat-anim/heavyOverhead.json
node tools/scripts/katana-measure.mjs tools/out/katana-combat-anim/heavyOverhead.json --frames
```

Look at every sheet yourself before you report; a number can pass on a picture that is wrong.

Review media, made once at the end, in `tools/out/review/katana-combat-anim/`:

- `stabs.mp4` and `stabs-slow.mp4` (`--slow 4`), one pair for each of the five heavies (`heavyUp.mp4` ...),
  `parry.mp4` (`parry-hit` then `parry-whiff`), each with
  `--video <path> --frames 150 --every 16 --pick 12 --w 1440 --h 900`.
- `sheet-<scene>.png` for every scene above.
- `numbers.md`: the table of section 5.2 with your measured value beside each pass mark.

### 5.5 The tuning rule

The poses were projected, not seen. If a still or a check shows a real fault (an arm through the camera, a wrist past
75 degrees, the crosshair covered at a hold, a check missed by a little), you may, in this order:

1. Move a `hilt` key by up to 0.04 m in each of its two numbers, or a thrust's `hilt` by up to 0.04 m a coordinate.
2. Change a `blade` angle by up to 8 degrees, or a `share` by up to 0.08.
3. Move `off` by up to 0.06 m.

Never: move a pivot to hide a wrist-driven cut, swap a cut for hand-keyed Euler poses, shorten the hand travel below
the checks, or change the grip sockets. Write every changed number, with its reason and before and after stills, in
`PROGRESS.md` and in the report. If the fault is still there after these, keep the plan's pose and report it.

---

## 6. For the wiring job later (not yours)

Suggested `MeleeSwing` feel values, in the units of `melee/data.ts` (`kick` and `lean` are pitch, yaw, roll in radians;
negative pitch is down, as the cleave's row has it). You do not add them; they are here so the plan is in one place.

| Move | `shake` | `hitStop` / `killStop` | `lean` (during the load) | `kick` (at the blow) | `fov` |
|---|---|---|---|---|---|
| `stab1` | 0.008 | 0.025 / 0.05 | `[0.002, -0.003, 0]` | `[-0.006, 0.003, 0]` | -1 |
| `stab2` | 0.008 | 0.025 / 0.05 | `[0.002, 0.003, 0]` | `[-0.006, -0.003, 0]` | -1 |
| `stab3` | 0.014 | 0.045 / 0.08 | `[0.0035, 0, 0]` | `[-0.0105, 0, 0]` | -2 |
| `heavyUp` | 0.05 | 0.07 / 0.12 | `[-0.012, 0, 0]` | `[0.04, 0, -0.004]` | -3 |
| `heavyOverhead` | 0.06 | 0.08 / 0.13 | `[0.012, 0, 0]` | `[-0.05, 0, 0.004]` | -3 |
| `heavyRight` | 0.05 | 0.07 / 0.12 | yaw toward the coil, 0.012: take the sign from `light3` | yaw with the cut, 0.04 | -3 |
| `heavyLeft` | 0.05 | 0.07 / 0.12 | `heavyRight` mirrored | mirrored | -3 |
| `heavyThrust` | 0.03 | 0.07 / 0.12 | `[0.005, -0.006, 0]` | `[-0.018, 0.007, 0]` | -4 |

Also for that job: `melee/stabSink.ts` must drive `a.sink` for `stab1..3` and `heavyThrust` with the shares in
section 4 (in from the blow, held, out by the "drawn out" time), co-op needs the new moves on other screens, and the
five loads need a sound.

---

## 7. What to hand back

1. The branch `katana-combat-anim` and its last commit.
2. `numbers.md` with every row of section 5.2, passed or not, with the measured value.
3. Every number you changed under the tuning rule, with the reason.
4. The review media of section 5.4, by absolute path.
5. A plain list of anything not done or not checked. Do not call a move done if any of its rows failed.
