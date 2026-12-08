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
(`swordCut.ts`: `cutThrough`, `cutPose`, `thrustPose`) and projected through the viewmodel camera. Screen spots are
(across %, down %) of 1440x900 from the top left corner. In v1 the poses were only projected. **The v2 parts were built
as scratch code, rendered on the viewmodel page and looked at, arms and all, before this was written.**

### v2 revision (2026-12-07): what changed and what must not

The owner played v1 (branch `anim/katana-combat`, commit `160b410c8`). The verdicts:

| Move | Owner | v2 |
|---|---|---|
| `heavyLeft` | "PERFECT" | **Do not touch `HEAVY_LEFT`, its swing, or its load.** |
| `heavyRight` | Its video was broken (snapped to `REST` at frame 26); the move is the exact mirror of `heavyLeft` | **Do not touch `HEAVY_RIGHT`.** Re-capture its video only. |
| `stab1`, `stab2`, `stab3`, the quick parry, `parryWhiff` | No complaint | **Do not touch.** |
| `heavyOverhead` + its load | "Terrible": performed from the side. Wants it brought to the centre and cut straight down, like the beheading | **Rebuilt, dead centre.** Sections 4.2 and 4.3. |
| `heavyUp` + its load | "Totally broken": fists with no blade in the load, everything gone in the coil, hollow sleeve ends at the finish, and a broken video | **Rebuilt.** Sections 4.2 and 4.3. |
| `heavyThrust` + its load | "Great", but pull back 3 times as far and thrust much farther, to full extension | **Same picture, 2.1 times the stroke.** Sections 4.2 and 4.4. |

Everything in this guide that is not about those three moves is unchanged from v1 and already built. Sections marked
**(v2)** replace their v1 text. Numbers in them are measured on the rendered prototype, not planned.

Three facts about the arm rig that v1 did not know, found by rendering. They shape all three moves; do not fight them:

1. **Sleeve ends.** The arms are 0.56 m long and hang from shoulders far under the view (`SHOULDER_R`, `SHOULDER_L` in
   `rig.ts`). A hand further than that drags its shoulder toward it, and the sleeve's hollow cut end comes on screen when
   the hands are **high and far**. Seen in the renders: with the hilt on the centre line, an end shows at 0.13 m above
   the eye and 0.56 m ahead, and at 0.27 m above and 0.40 m ahead; none shows at 0.20 m above and 0.46 m ahead, or at
   0.07 m above and 0.60 m ahead. v1's `heavyUp` finished 0.36 m above the eye, at (63, 10), and showed both. Every v2
   key was rendered with no sleeve end in view.
2. **Hands above the top of the screen mean giant arms.** To get there the forearms must cross the picture a hand's
   width from the camera; the near plane cuts them open (red insides). v1's overhead coil went up and behind the eye and
   filled six frames with sleeve. In v2 the hands never leave the top of the screen.
3. **In an upright cutting plane the right forearm comes in from the right.** The right hand's own line is the plane's
   normal, and the arm solver follows the hand. Turning the blade about its length to fix it was tried at a dozen angles:
   every one either hides the hands behind the gauntlets or fills the right half of the screen with the back of the arm.
   The clean one is the plain in-plane hold used below. Do not add roll.

**The camera.** The world camera is 80 degrees, but the sword and the arms are drawn by the viewmodel camera, which is
**58 degrees tall** (`tools/scripts/katana-measure.mjs` uses `tan(29 deg)`). Every screen spot in this guide is through
the 58 degree camera, the same as the notes in `swordClip.ts` and `swordGuard.ts`. View space: x right, y up, -z ahead,
metres, the eye at the origin. A pose is `[x, y, z, eulerX, eulerY, eulerZ]` of the middle of the hilt. The guard is
0.112 m up the blade from there, the tip 0.98 m.

For reference, `REST` is hilt (76, 93), guard (71, 72), tip (53, 3).

---

## 0. Rules for this job

- **Branch (v2).** Keep working on **`anim/katana-combat`** (your v1 build, `160b410c8`). First bring this guide in:
  `git checkout anim/katana-combat && git merge --no-edit plan/katana-combat-anim-v2`. The merge changes only this file.
  Then build the v2 parts on `anim/katana-combat`.
- **Port (v2).** Your own Vite on **5288**: `OP2_NO_HMR=1 npx vite --port 5288 --strictPort`. Never 5173. Restart it
  after editing `src` and before any picture (it serves stale code otherwise). Stop it when you finish. Every command in
  this guide uses `--port 5288`. Pass `TMPDIR=/tmp` in front of every `tools/sheet.mjs` and
  `tools/shot.mjs` command.
- **What v2 touches:** in `swordClip.ts` only `HEAVY_UP`, `HEAVY_OVERHEAD`, `LOAD.up`, `LOAD.overhead`, `LOAD.thrust`,
  `TH`, the `Thrust` type, `thrustSpec`, `STAB_SPEC` (one new field), `stabPose`, and the two `thrustPose` calls for the
  thrust load and its release; the thresholds in `swordHeavy.test.ts` that section 5.2 marks (v2); the matching lines of
  `katana-measure.mjs`; `docs/notes/viewmodels.md`. **`git diff 160b410c8 -- src/weapons/viewmodels/models/swordClip.ts`
  must show no line of `HEAVY_LEFT`, `HEAVY_RIGHT`, `T1`, `T2`, `T3`, their swings, or `swordGuard.ts` changed.**
- **Node 22:** `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`, then `npm ci`.
- **Pictures with our tools only:** `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port 5288`.
  Never your own browser.
- **No co-op runs:** never `coop-all.mjs`, `coop-fx-matrix.mjs`, `solo-parity.mjs`. This is a single-player viewmodel job.
- **No slow motion, no hit-stop, no clock changes.** `ctx.time` only; no `performance.now()`, no `setTimeout`, no
  `Math.random` in a clip. No allocation per frame (scratch arrays at module level, as the two files already do).
- **No push.** Commit on `anim/katana-combat` only. Never `git add -A`, `git add .`, `git commit -a`, `git stash`. One
  plain sentence per commit, trailer `Co-Authored-By: Gemini 4 Neon <noreply@google.com>`.
- **At most 3 refine passes** after the first full build. A pass is: run the finish line (section 5), fix what failed,
  run it again. After the third, stop, keep the best version and list what is still wrong.
- **Stuck rule.** The same error 3 times, or 20 minutes on one thing without progress: stop, write `STUCK: <why>` at the
  top of the progress file, and finish with a report.
- **Progress file:** `tools/out/katana-combat-anim/PROGRESS.md` (start a "v2" heading in it). Plain running notes of what you are doing right now,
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

**The reference for the overhead strike** (see the v2 text in section 4.3 for what is kept from it and what cannot be) is the chop in `src/enemies/outpost/executions/scenes/katanaBehead.ts`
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

### 3.6 (v2) A thrust whose hilt slides off its own line

`Thrust` gets one field, `slide: Vec3 | null` ("the way the hilt travels, when it is not down the blade's own line: the
blade keeps its direction and slides"). `thrustSpec` takes an optional `slide` and stores `p.slide ?? null`; `STAB_SPEC`
gets `slide: null`. `T1`, `T2`, `T3` pass nothing. In `stabPose`, **before** the existing code and leaving the existing
code exactly as it is (the three stabs must not change by one bit):

```ts
  const L = S.line;
  if (S.slide) {
    // The hilt slides along `slide`; the blade keeps the direction `line` (so with `slide` down the line of sight and
    // `aim` on it, the tip never leaves the crosshair, however far the hilt is drawn back or driven on).
    const M = S.slide;
    const x = S.hilt[0] + M[0] * s;
    const y = S.hilt[1] + M[1] * s;
    const z = S.hilt[2] + M[2] * s;
    if (wrench > 0) {
      const e = 0.98 - sink;
      thrustPose(out, x + S.lever[0] * wrench, y + S.lever[1] * wrench, z, x + L[0] * e, y + L[1] * e, z + L[2] * e);
      return;
    }
    thrustPose(out, x, y, z, x + L[0], y + L[1], z + L[2]);
    return;
  }
```

The two other places that pose `TH` by hand (the thrust load after its entry, and the release's ride back from a held
load, both in `clip()`) change the same way: the hilt is `S.hilt + M * s` with `M = S.slide ?? L`, plus the tremor, and
the blade points at that **untremored** hilt `+ L * 0.98`:

```ts
        const M = TH.slide ?? L;
        const hx = TH.hilt[0] + M[0] * s, hy = TH.hilt[1] + M[1] * s, hz = TH.hilt[2] + M[2] * s;
        thrustPose(cur, hx + tx, hy + ty, hz, hx + L[0] * 0.98, hy + L[1] * 0.98, hz + L[2] * 0.98);
```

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
  `cut.from * share` to `cut.from * (share + creep)` with out-quad; for the thrust, the hilt creeps `LOAD.thrust.creep`
  metres back along its slide (**v2: 0.26 m**, was 0.03). After 0.9 s it stays there.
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
| `up` **(v2)** | `HEAVY_UP` | 0.55 | 0.10 | (66, 80) / (59, 78) / (35, 73) | (69, 86) / (61, 84) / (35, 75) | up | both fists low, right of centre, in the picture; **the blade plainly in view**: a blue line a quarter of the screen long running left from the fists across the lower third, nearly level, edge up |
| `overhead` **(v2)** | `HEAVY_OVERHEAD` | 0.83 | 0.07 | (50, 24) / (50, 8) / off the top | (50, 19) / (50, 1) / off the top | forward | **dead centre.** The hilt stands upright at the top centre with both fists on it, right above left, the guard just under the top edge and the blade going straight up out of the picture; the left fist ends at 45 % down, clear of the crosshair; left forearm from the bottom left corner, right forearm along the top right |
| `left` | `HEAVY_LEFT` | 0.62 | 0.08 | (29, 70) / (22, 68) / off the left | (21, 72) / (14, 70) / off the left | forward and right | fists left, lower third; blade level, leaving the left edge; right arm across the body |
| `right` | `HEAVY_RIGHT` | 0.62 | 0.08 | (71, 70) / (78, 68) / off the right | (79, 72) / (86, 70) / off the right | forward and left | mirror of `left` |
| `thrust` **(v2)** | `TH` at 0 m | - | 0.26 m | (77, 93) / (68, 79) / (50, 50): v1's own hold | hands gone off the bottom right (hilt 0.10 m ahead of the eye); the blade alone, from the bottom edge at 81 % across to the crosshair | down | first the v1 picture (fists bottom right, blade to the crosshair); then the fists draw back out of the corner over 0.7 s and only the long levelled blade is left, its tip never leaving the crosshair |

HOLD poses at entry, for the pass 0 stills (these are `cutPose(cut, cut.from * share)` and `thrustPose`; compute them,
do not paste them):

- `up` **(v2)** `[0.159, -0.185, -0.556, -0.203, 0.567, -3.031]`
- `overhead` **(v2)** `[0.000, 0.142, -0.496, 1.258, 0.000, 0.000]`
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
// v2 (was: off -0.30, aim 1.25, hilt [[0.44, 0.40], [0.68, -0.06], [0.56, -0.22]], blade [18, 40, -54] as built)
const HEAVY_UP = cutThrough({ side: 270, off: -0.52, aim: 0.80, pivot: [-0.3, 0.5],
  hilt: [[0.43, 0.31], [0.74, 0.07], [0.72, -0.07]], blade: [8, 12, -58], whip: 1 });
// v2 (was: off 0.36, hilt [[0.024, 0.269], [0.64, -0.14], [0.60, -0.26]], blade [84, 12, -14] as built)
const HEAVY_OVERHEAD = cutThrough({ side: 90, off: 0, aim: 1.25, pivot: [-0.04, -0.26],
  hilt: [[0.46, 0.20], [0.60, -0.16], [0.50, -0.28]], blade: [84, 14, 0], whip: 1 });
```

`HEAVY_LEFT` and `HEAVY_RIGHT` above are as built and stay. **The times and swing options in the next table do not
change for any of the four.** The `heavyOverhead` stop shudder in `clip()` stays as built.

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
| COIL | all off the right edge, hilt (118, 89) | all off the left edge, hilt (-18, 89) | **(v2)** hilt off the bottom right (95, 128), guard (78, 115); the blade still in view, from the bottom edge at 58 % across to its tip at (38, 84) | **(v2)** hilt (50, 11), guard just off the top; both fists still in view at the top centre |
| EARLY STRIKE (30 % of the angle left; 15 % for overhead) | (47, 66) / (54, 64) / (85, 54) | (53, 66) / (46, 64) / (15, 54) | **(v2)** (62, 68) / (55, 69) / (34, 70) | **(v2)** (50, 66) / (50, 57) / (50, 32) |
| CONTACT | (24, 67) / (33, 65) / (69, 53) | (76, 67) / (67, 65) / (31, 53) | **(v2)** (61, 60) / (55, 62) / (34, 67) | **(v2)** (50, 74) / (50, 67) / (50, 46) |
| END | (7, 72) / (4, 69) / off the left | (93, 72) / (96, 69) / off the right | **(v2)** (62, 40) / (58, 27) / off the top at 42 % across | **(v2)** (50, 101) / (50, 91) / (50, 67) |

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

**`heavyUp` (hold, no direction): the rising cut (v2).** An upright plane that starts 0.52 m right of the eye and
crosses the line of sight 0.80 m out: it is seen 33 degrees from its left (v1: 12 degrees, which is why the blade was a
dot behind the fists). The hands stay right of centre and never go above 40 % down; the blade does the reaching.
Poses: HOLD at entry `[0.159, -0.185, -0.556, -0.203, 0.567, -3.031]`, COIL `[0.286, -0.310, -0.361, -0.166, 0.570,
-3.051]`, CONTACT `[0.117, -0.070, -0.620, -0.248, 0.562, -3.007]`, END `[0.128, 0.070, -0.604, 1.088, 0.293, 2.638]`.
1. HOLD (the load): both fists low and right of centre at (66, 80), creeping to (69, 86). The blade runs from them
   forward and to the left, 9 degrees under level, its tip at (35, 73): on screen a blue line from 59 % across to 35 %
   across, in the lower third. Its edge faces up. The right gauntlet's plate faces the eye. This is the picture the
   owner asked for: a katana held low, about to rip upward.
2. 0 to 45 ms, COIL: the fists dip down and back along the arc and leave the bottom right corner. **The blade does not
   leave:** it stays pointing forward and left, sinks 10 % of the screen, and is still there from the bottom edge up to
   its tip at (38, 84). The screen is never empty of steel.
3. 45 to 60 ms: still.
4. 60 to 135 ms, STRIKE: the hands come back up into the corner and drive up and forward along one line, from (95, 128)
   through (62, 68) to (61, 60); the arms straighten (pivot to hilt 0.75 to 1.13 m). The blade is carried as it is:
   it turns 4 degrees in the whole strike (8 to 12 degrees under the plane's line), lying level across the lower left,
   edge up. The hands do all of it.
5. 135 ms, CONTACT: hilt (61, 60), guard (55, 62), tip (34, 67): the blade lies just under the crosshair, 116 px below
   it.
6. 135 to 195 ms, FOLLOW-THROUGH: the hands go on up to (62, 40) and brake; the wrists let go and the blade whips up
   through the crosshair's height (inside 18 ms of the blow) to 58 degrees above the plane's line: it ends standing up
   and leaning left, from the guard at (58, 27) out of the top of the screen at 42 % across. The smear draws the fan.
7. 230 to 300 ms: dead still. The picture: both fists at the middle right, forearms rising from the bottom centre and
   bottom right, blade tall above them. **No sleeve end is in the picture** (the hilt is 0.07 m above the eye here; v1
   had it 0.36 m above). 300 to 520 ms: one slerp to `REST`.
   What the player reads: the sword is seen low, it dips, and the whole thing rips from the floor to the sky.

**`heavyOverhead` (W + hold): the overhead cleave (v2).** The plane is the player's own centre plane: `off: 0`. Every
pose of the load and the strike has `x = 0.000`: hilt, guard and tip are at exactly 50 % across on every frame. It is
modelled on `katanaBehead.ts`: the same pivot (`SHOULDER`, 0.04 m behind and 0.26 m under the eye), the arms swinging
down the centre, the blade seen from its back as a thin bright line down the middle of the screen, the hands ending at
the belt. One thing differs from the beheading and must: there the hands start above and behind the eye, out of sight
(arm 100 degrees up), which in this rig is six frames of giant cut-open sleeve (fact 2 above). Here **the top of the
chop is the highest place the hands can be and still be seen**: the hilt 11 % down, just under the top edge.
Poses: HOLD at entry `[0, 0.142, -0.496, 1.258, 0, 0]`, TOP `[0, 0.200, -0.460, 1.466, 0, 0]`, CONTACT
`[0, -0.160, -0.600, 0.244, 0, 0]`, END `[0, -0.280, -0.500, 0, 0, 0]`.
1. HOLD (the load): the sword stands upright in the top centre. Hilt (50, 24) creeping up to (50, 19), guard (50, 8) to
   (50, 1), the blade 70 to 75 degrees above level going straight up out of the top. Right fist above left on the hilt;
   the left fist's lower edge is at 45 % down, so the crosshair is clear. Arms 37 to 39 degrees above level. The left
   forearm comes up from the bottom left corner to the hilt; the right forearm lies along the top right and its upper
   arm is a dark band down the right edge (the outer 12 % of the screen: fact 3; leave it).
2. 0 to 65 ms, LIFT: the hands rise the last 8 % of the screen to the TOP: hilt (50, 11), arms 43 degrees above level,
   the blade tipping back from 75 to 84 degrees (nearly upright). `inOut`, on the arc.
3. 65 to 80 ms: still. Both fists are in view at the top centre.
4. 80 to 160 ms, CHOP: **straight down the centre line.** The arms swing down about the shoulders through 34 degrees
   and the wrists bring the blade over from upright to 14 degrees above level. Hilt (50, 11), then (50, 46) with half
   the angle left, (50, 66) with 15 % left, then (50, 74). The blade is a thin vertical line above the hands the whole
   way, its tip coming down the centre from above the screen: at (50, 32) with 15 % left.
5. 160 ms, CONTACT: hilt (50, 74), guard (50, 67), tip (50, 46): the blade lies on the crosshair (0 px off it).
6. 160 to 182 ms, STOP: the arms go on 11 degrees to belt height and draw in (0.65 to 0.54 m); the blade comes level.
   Hilt at the bottom edge (50, 101), guard (50, 91), tip (50, 67): both fists half in view at the bottom centre with
   the blade running from them straight up the screen. Overshoot 1 degree: this stop is dead.
7. 182 to 300 ms: the stop's shudder, as built. 300 to 330 ms: dead still. 330 to 600 ms: one slerp to `REST`.
   Measured on the build: the guard travels the whole height of the screen (100.8 % of 900 px), the hands 0.48 m in a
   straight line (0.56 m along the arc), the arms turn 45 degrees and the blade 84. The v1 targets of 0.70 m and a
   wrist share under 30 % belong to a swing that starts behind the head; they cannot be met with the hands in view, so
   v2 replaces them (section 5.2). What the player reads: the sword goes up in the middle and comes down the middle.

### 4.4 `heavyThrust` (S + hold): the long thrust (v2)

The owner: "heavy thrust is great however, he needs to bring the sword back 3x as far and thrust needs to be a long
full extension". So the picture stays and the stroke grows. v1 drew back 0.13 m from the hold and drove to 0.34 m past
it: 0.47 m in all, the hilt never further than 0.69 m ahead of the eye. v2 draws back 0.45 m and drives to 0.54 m:
**0.99 m at the air, 1.09 m buried, the hilt 0.90 m ahead of the eye at the air and 1.00 m buried.**

A stroke that long cannot ride v1's line: the blade pointed at one fixed point, so the further the hilt went from the
hold the further the tip drifted off the crosshair (57 px at the new full extension). So in v2 the hilt slides straight
along the line of sight and the blade keeps one direction (section 3.6). The tip is then on the crosshair on every
frame of the load, the pull-back, the lunge and the hold, and the blade does not turn at all.

```ts
// v2 (was: arrive 0.22, back 0.10, bury 0.30, rip 0.48, no slide)
const TH = thrustSpec(620, {
  hilt: [0.17, -0.17, -0.36], aim: [0, 0, -1.325], slide: [0, 0, -1], arrive: 0.42, back: 0.45,
  cock: 60, load: 75, hit: 150, in: 205, hold: 400, out: 480,
  air: 0.12, bury: 0.22, full: 0.70, rip: 0.60, shudder: 0.012,
  wrench: [250, 330], lever: [0.035, -0.050], next: 'rest',
});
// LOAD.thrust = { share: 0, creep: 0.26 }   (was 0.03)
```

Distances are metres the hilt has slid from the HOLD (0 m), positive toward the target. The hilt is always at
`(0.17, -0.17, -0.36 - s)`; the blade always points along `(-0.1709, 0.1709, -0.9703)`. Times are unchanged from v1.

| Key pose | ms | Slide, m | Hilt ahead of the eye, m | hilt / guard / tip |
|---|---|---|---|---|
| HOLD at entry (0.16 s into the load) | - | 0 | 0.36 | (77, 93) / (68, 79) / (50, 50): v1's hold, unchanged |
| HOLD, drawn back (0.9 s into the load) | - | -0.26 | 0.10 | hands off the bottom right; blade from the bottom edge at 81 % across to (50, 50) |
| SINK BACK | 0 to 60, `inOut` | -0.45 | 0.09 **behind** the eye | the same picture, the blade a little shorter |
| STILL | 60 to 75 | -0.45 | | the same |
| LUNGE, tip arrives | 75 to 150, `1 - u^2` left | +0.42 | 0.78 | (62, 70) / (60, 65) / (50, 50) |
| DRIVEN, at the air | 150 to 205 | +0.54 | 0.90 | (61, 67) / (58, 63) / (50, 50) |
| DRIVEN, buried (`a.sink` at 0.7 m or more) | 150 to 205 | +0.64 | 1.00 | (60, 65) / (58, 62) |
| HOLD IN, with the wrench | 205 to 400; wrench 250 to 330 | the same | | hilt levered 3.5 cm right, 5 cm down about the wound |
| RIPPED OUT | 400 to 480, smoothstep | +0.04 | 0.40 | (74, 88) / (67, 77) / (50, 50) |
| to `REST` | 480 to 620, `inOut` | - | | `REST` |

1. The load: 0.16 s to v1's hold (fists bottom right, blade to the crosshair). Then the fists draw straight back
   0.26 m over the next 0.74 s (out-quad) and leave the bottom right corner at about 0.5 s; from there only the
   levelled blade shows, a long line from the bottom edge to the crosshair. The glint on full charge runs along it.
   The tremor (0.0015 m and 0.0012 m on the hilt) moves the tip 2.6 px at most.
2. Release: the hilt sinks back the last 0.19 m (off screen; the blade shortens a little), is still for 15 ms, then
   comes 0.87 m in 75 ms: the fists enter from the bottom right corner at about 100 ms and reach (62, 70).
3. The drive carries it to full extension: both arms thrown straight, the fists small at (61, 67), the blade short
   and end-on from them to the crosshair. It holds there, dead still, for 195 ms. **No sleeve end shows**, at the air
   or buried (looked at with `KAT_BURY=kill`). Do not raise `arrive + bury` above 0.64: that is as far as
   was rendered clean, and the arms are already 1.17 m from the shoulders there.
4. The wrench, the shudder (12 mm) and the rip (80 ms, ending 0.04 m ahead of the hold) are v1's, on the new distances.
   What the player reads: the sword is drawn right back out of sight, and then goes a full arm's length through the
   crosshair.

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
KAT=poses KAT_POSES=tools/out/katana-combat-anim/poses.json node tools/sheet.mjs --port 5288 \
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
| | `heavyUp` **(v2)** | 45 % or more (measured 49.3 %), and the guard rises 80 % of the screen's height or more (measured 87.5 %) |
| Guard travel down the screen, TOP to END, share of the height **(v2, new)** | `heavyOverhead` | 95 % or more (measured 100.8 %) |
| Centred **(v2, new)**: the largest `abs(x)` of the hilt, the guard and the tip, every frame of the load and of the move up to `set` | `heavyOverhead` | 0.001 m or less (measured 0.000) |
| Hand path, COIL to END, metres | four cuts | `heavyLeft`/`Right` 0.95 or more; **(v2)** `heavyUp` 0.50 or more (measured 0.554); `heavyOverhead` 0.45 or more in a straight line (measured 0.482) |
| Tip path over guard path, COIL to CONTACT | `heavyLeft`, `heavyRight`, `heavyUp` | 1.6 or less (`CUT3` 1.18; `CLEAVE_CUT` 5.66 fails; v2 `heavyUp` measured 0.89) |
| | `heavyOverhead` **(v2)** | 3.2 or less (measured 3.02) |
| Wrist share, as `chopShares` in `katanaBehead.ts`: sum of the wrist angle's changes over the blade's turn, TOP to END | `heavyOverhead` **(v2)** | under 50 % (measured 46.7 %), and the arms turn 40 degrees or more (measured 44.7) |
| Blade to arm line, TOP to CONTACT | `heavyOverhead` | **(v2) dropped**: the blade is upright at the top with the arms at 43 degrees |
| Sleeve ends **(v2, new)**: by eye on every frame of the three sheets, and `sleeveEnd` + `inView` (`viewmodels/execution.ts`) for both wrists at HOLD, COIL, CONTACT, END and the thrust's two full extensions | `heavyUp`, `heavyOverhead`, `heavyThrust` | none in view |
| Steel in view **(v2, new)**: some part of the blade inside the screen on every frame from the load's entry to `set` | `heavyUp`, `heavyOverhead`, `heavyThrust` | every frame |
| Flat leading (travel out of the blade's own plane), strike | all four cuts | 3 degrees or less |
| Roll about the blade's length, strike or lunge | all eight attacks | 2 degrees or less |
| Blade within its cutting plane | all four cuts | 1 degree or less |
| Crosshair to the guard-to-tip line at CONTACT, px | four cuts | `heavyLeft`/`Right` 100 or less (measured 82); `heavyOverhead` **(v2)** 5 or less (measured 0); `heavyUp` 130 or less (v2 measured 116), and its tip crosses the crosshair's height within 35 ms after (v2 measured 12.5 to 18) |
| Tip to crosshair, from STILL to tip arrival | three stabs, `heavyThrust` | 27 px or less (v2 `heavyThrust` measured 3.2) |
| Tip to crosshair while driven and held (no wrench) | the same | 45 px or less (v2 `heavyThrust` at the air measured 4.5) |
| Tip to crosshair during a `thrust` load, tremor on | `load` thrust | 9 px or less (v2 measured 2.6) |
| Stroke **(v2, new)**: hilt travel from the end of the sink back to the drive's end | `heavyThrust` | 0.95 m or more at the air (measured 0.99), the hilt 0.88 m or more ahead of the eye (measured 0.90); buried 1.05 m or more and 0.98 m or more (measured 1.09, 1.00) |
| Pull-back **(v2, new)**: hilt travel back from the load's entry pose to the end of the sink back | `heavyThrust` | 0.43 m or more (measured 0.45; v1 0.13) |
| Guard distance between the arrivals of `stab1` and `stab2`, and `stab2` and `stab3` | stab chain | 250 px or more each |
| Speed of the hilt: peak in the last 20 ms before the blow | all eight attacks | the move's fastest frame is one of the last two before the blow |
| Dead-still holds: hilt movement between `settle` and `set` | four cuts | under 1 mm a frame |
| Load: hilt travel after T = 0.16 s, without the tremor | five loads | `left`, `right` 3 to 12 cm (measured 7.5); **(v2)** `up` 3 to 12 cm (measured 4.7); `overhead` 2 to 12 cm (measured 2.8); `thrust` 24 to 28 cm (measured 26.0); then none |
| Load to strike: largest one-frame jump of the hilt at release | five heavies | no more than the frame after it (no pop) |
| Cancel: `rig.load(null)` | five loads | at `REST` within 170 ms, no pop |
| On-screen hilt depth | every frame of every move | the hilt is never nearer than 0.22 m to the eye while inside the picture |
| Both hands on the hilt: distance from each hand's grip socket (`gripR`, `gripL`) to its solved palm | every frame | 1 cm or less |
| Wrist bend (as `src/enemies/outpost/executions/armCheck.test.ts` measures it) | every frame | 75 degrees or less; list frames over 60 |
| Parry from rest: frames the reaction plays | 4.5 | 280 ms, not one frame |
| Whiff: back at `REST` | 4.6 | by 220 ms; `getActiveGuardId()` stays `home`, `holding` false |
| **(v2)** Approved moves unchanged: `heavyLeft`, `heavyRight`, `heavy-noload`, `heavy-quick`, `stab1..3`, `stabs`, `parry-hit`, `parry-whiff` sheets against the same sheets taken at `160b410c8`, with `tools/diff.mjs` | regression | 0 changed pixels |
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
KAT=heavyOverhead KAT_LOG=1 node tools/sheet.mjs --port 5288 --url "/?sandbox=viewmodels&weapon=sword" \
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
- **(v2) The videos, and proving each one.** Two v1 videos were wrong while their sheets were right (`heavyRight.mp4`
  snapped to `REST` at frame 26, `heavyUp.mp4` at frame 30), and the owner judged the moves by them. So:
  1. Delete every `heavy*.mp4` in the review folder and make all ten again (five heavies, normal and `--slow 4`), **one
     command at a time, never two captures at once**, each after the last has exited, on a Vite restarted since the last
     `src` edit. Make the sheet and the video in the same `sheet.mjs` run (`--out` and `--video` together) so they are
     the same frames.
  2. After each one, tile the file itself and read the picture:
     `ffmpeg -v error -y -i heavyUp.mp4 -vf "fps=62.5,scale=288:-1,tile=15x10" -frames:v 1 heavyUp-tiles.png`
     (for a `--slow 4` copy use `fps=15.625`). 150 frames, release at frame 81.
  3. A video passes only if, in its own tiles: frames 7 to 80 show the load (never `REST` after frame 16); frames 81 to
     about 100 show the coil, the strike and the stop of **this** move; the sword is not at `REST` again before frame
     101 (`heavyUp`: 300 ms after release), 102 (`heavyOverhead`), 102 (`heavyLeft`/`Right`) or 111 (`heavyThrust`);
     and it matches `sheet-<move>.png` frame for frame. Write the frame at which each video first shows `REST` again in
     `numbers.md`.
  4. A video that fails is deleted and made again; it never goes in the report.
- `numbers.md`: the table of section 5.2 with your measured value beside each pass mark.

### 5.5 The tuning rule

The v1 poses were projected, not seen. **The v2 keys (`HEAVY_UP`, `HEAVY_OVERHEAD`, `TH`, the three `LOAD` rows) were
rendered and looked at: build them exactly as written, and use this rule on them only if your own sheet shows a fault
the plan's pictures do not describe.** If a still or a check shows a real fault (an arm through the camera, a wrist past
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

1. The branch `anim/katana-combat` and its last commit (v2 on top of `160b410c8`).
2. `numbers.md` with every row of section 5.2, passed or not, with the measured value.
3. Every number you changed under the tuning rule, with the reason.
4. The review media of section 5.4, by absolute path, with the tile picture of every `heavy*.mp4` beside it and the
   frame at which each first returns to `REST`.
5. A plain list of anything not done or not checked. Do not call a move done if any of its rows failed.
