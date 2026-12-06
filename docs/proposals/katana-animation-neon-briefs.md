# Katana animation makeover: build briefs

The plan is `docs/proposals/katana-animation.md`. Read it first; these briefs do not repeat its reasons.

Four briefs, each ready to send:

| Brief | For | Model | Runs |
|---|---|---|---|
| K1 Groundwork | code | Claude Opus, medium effort | first, alone |
| N1 Swings | animation | Gemini 4 Neon, `thinking_level: high` | after K1, beside N2 and K2 |
| N2 Guard and deflect | animation | Gemini 4 Neon, `thinking_level: high` | after K1, beside N1 and K2 |
| K2 Game side | code and co-op | Claude Opus, high effort | after K1, beside N1 and N2 |

The two Neon briefs are the main part. The two Opus briefs are here so the four fit together.

## Rules that every brief carries

Paste this block at the top of each brief.

```
SETUP
- You are in your own git worktree. First: git fetch origin && git reset --hard origin/dev
  Then, if the brief names a branch to build on: git merge --no-edit <that branch>
- Node 22: export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22    then: npm ci
- Read CLAUDE.md fully, then docs/proposals/katana-animation.md, docs/notes/viewmodels.md and the key 5 part of
  docs/notes/weapons.md.
- Your own Vite, on your own port, with hot reload off: OP2_NO_HMR=1 npx vite --port <PORT> --strictPort
  Never touch port 5173. Restart your Vite after you edit src and before you take a picture (it serves old code otherwise).
  Stop it when you finish: kill the process that listens on your port, nothing else.

HARD RULES
- Touch only the files listed under "Files you may touch". If you need a change elsewhere, write it in your report.
- Commit on your branch in your worktree, only your files (git add <file> <file>; never git add -A or git add .).
  Never push. Never commit to dev.
- Pictures and videos only with our tools: tools/shot.mjs, tools/sheet.mjs, tools/diff.mjs, and sheet.mjs --video.
  Never your own browser. Always pass --port <PORT>.
- No slow motion, no hit-stop, no time scaling anywhere in your work.
- No twirls: the sword never spins about its own length for show. The edge leads every cut.
- Keep both hands on the hilt (the sockets gripR and gripL in sword.ts). Do not move the sockets.
- No real-world brand names in code, comments or notes.
- Original content only.

PROGRESS FILE
- tools/out/<job>/PROGRESS.md. Write to it as you go, in plain running notes: what you are doing right now, what you
  just measured, what is next. The main agent reads it to answer "what is the status?".

AT MOST 3 REFINE PASSES
- A pass = build, take the fixed views, measure against the finish line, fix.
- After pass 3, stop. Keep the best version. List what is still wrong under "STILL WRONG" in your report.

STUCK RULE
- The same error 3 times, or 20 minutes on one thing with no progress: stop, write "STUCK: <why>" in PROGRESS.md, and
  finish with a report.

REPORT (short, plain words)
- Branch and commit hash, what changed with numbers, the finish-line table with a measured value on every line,
  test results, paths of the sheets and videos, anything not done or not checked.
```

Screen positions are (across %, down %) of a 1440 by 900 view: (0, 0) top left, (50, 50) the crosshair. Times are
milliseconds from the start of the move at normal speed. Everything is authored as shares of the move's length, so a
shorter swing (energy blade, fire-rate perks) keeps its shape.

## The hooks (K1 builds them, N1, N2 and K2 use them)

Names are fixed here so the three later jobs can work at once.

| Hook | In the animation (`Anim`, `src/weapons/viewmodels/def.ts`) | How it is set |
|---|---|---|
| Hit time | `a.impact`: share of the move before the blow lands, 0 to 1 | `rig.swing(move, seconds, impact = 0)` |
| Contact | `a.contact`: seconds since the blade met something in this move, or -1. `a.contactKind`: `'flesh'`, `'kill'` or `'hard'` (plate, machine, wall) | `rig.contact(kind)` |
| Drag | The rig slows `a.swingP` after a contact and lets it catch up, so the move ends on time. Numbers come from the weapon: `ViewDef.drag = { flesh: [speedShare, ms], kill: [...], hard: [...] }` | automatic after `rig.contact` |
| Deflect | `a.deflect = { n, x, y, z, parry }`: `n` goes up by one on every deflected shot; `x, y, z` is the cut point in view space (metres; x right, y up, -z ahead) | `rig.deflect(x, y, z, parry)` |
| Blade hidden | `a.sink`: metres of blade hidden, measured back from the tip | `rig.setSink(metres)` |
| Guard held | `a.charge` (1 while held), as today | `rig.setCharge(1)` with `rig.swing('windup', 0.3)` |

The smear file `src/weapons/viewmodels/models/swordSmear.ts`:

- `smear.follow(look)`: the ribbon behind the moving blade, each frame, between the blade's root (10 cm above the guard)
  and its tip.
- `smear.fan(rootA, tipA, rootB, tipB, look)`: one fan between two blade positions (for a one-frame jump). Pool of four.
- `smear.glint(at, size, ms)`: a short bright star at a point on the blade.
- A `look` is `{ color: [r, g, b], life: seconds, width: 0..1, bright: number }`.

`swordClip.ts` exports the named positions as `KATANA_POSES` (`rest`, `guard`, and each cut's `load`, `contact`, `end`),
for the guard clip and for the execution scenes.

The test page (`/?sandbox=viewmodels&weapon=sword`) exposes the rig as `window.__vm.rig`, so every hook can be driven by
hand: `window.__vm.rig.deflect(0.05, -0.02, -0.6, false)`.

The proof script `tools/scripts/katana-sheets.mjs` (K1 writes it) plays a named scene on the test page for `sheet.mjs`:

```
KAT=chain node tools/sheet.mjs --port <PORT> --url "/?sandbox=viewmodels&weapon=sword" \
  --script tools/scripts/katana-sheets.mjs --frames 72 --every 16 --w 1440 --h 900 --dpr 2 --out tools/out/<job>/pass1/chain.png
```

Scenes: `chain` (three swings back to back, then rest), `light1`, `light2`, `light3`, `stab`, `cleave`, `spin`, `wave`,
`flurry` (each from rest, with a fake contact at its hit time; `KAT_CONTACT=none|flesh|kill|hard`), `guard` (raise, three
blocks 120 ms apart, release, raise, one parry), `stream` (raise, ten deflects 100 ms apart at cut points spread over the
screen), `energy` (the chain with the energy blade fitted).

`tools/scripts/katana-range.mjs` (K1 writes it, from the scratch script in the appendix) does the same in the real game on
the Test Range: `KAT=chain|stab|guard|air`.

---

## Brief K1: Groundwork (Claude Opus, medium effort)

Job name `katana-k1`, port 5282, branch `katana-groundwork` from `origin/dev`.

**Goal:** make room for the animation jobs without changing how anything looks, and build the hooks above.

Do, in this order:

1. Take "before" sheets of today's katana with the snippet in the appendix (11 sheets, about 5 minutes in all).
2. Split `src/weapons/viewmodels/models/sword.ts`. It keeps the model and `swordDef`. Move, with no change in behaviour:
   - the swing clip (rest, arcs, stab, flurry, spin, wave, cleave, the draw) to `swordClip.ts`;
   - the guard and the block reaction (`COCK`, `PARRY`, the `windup` branch, the `a.parry` overlay) to `swordGuard.ts`;
   - the energy blade's trail (`bladeTrail`) to `swordSmear.ts`, turned into the small API above. The energy blade's trail
     must look as it does now. The steel blade gets a ribbon too, switched off by default (`bright: 0`).
3. Add the hooks to `def.ts` and `rig.ts`, each with a default that changes nothing. `rig.swing('block', s)` keeps working.
4. Blade hidden: in `kit/materials.ts`, in the polished-blade branch, discard the part of the blade past the cut-off and
   draw a dark wet band 1.5 cm wide at the cut-off. The cut-off arrives as one number from `a.sink`. With the energy blade
   fitted, shorten the `beam` part by the same length instead. 0 hides nothing. The shop's turntable never hides anything.
5. Types and pass-through only, no number changed: add optional `lean?: readonly [number, number, number]` to
   `MeleeSwing` in `src/weapons/melee/data.ts` (camera lean during the load: pitch, yaw, roll); add optional `impact` and
   `lean` to `SwingDef` in `src/weapons/data.ts`; and carry both through the katana's chain map in `melee/data.ts`
   (today it copies named fields only, so a new number in `SWORD.chain` would be dropped).
6. `tools/scripts/katana-sheets.mjs` and `tools/scripts/katana-range.mjs` as described above.
7. The one-frame flicker: in three of the plan's "before" sheets the sword is missing for one frame (guard at 512 and
   1248 ms, cleave at 368 ms, flying slash at 512 ms, all taken with `--every 24` or `32`). Find out in 15 minutes at most
   whether it is the game or the capture tool. Fix it if it is a one-line fix in a file you own; otherwise report it.
8. Take the same sheets again and compare.

**Files you may touch:** `src/weapons/viewmodels/models/sword.ts`, new `swordClip.ts`, `swordGuard.ts`, `swordSmear.ts`
beside it, `src/weapons/viewmodels/def.ts`, `src/weapons/viewmodels/rig.ts`, `src/weapons/viewmodels/kit/materials.ts`,
the type lines and the chain map in `src/weapons/melee/data.ts`, the `SwingDef` type in `src/weapons/data.ts`,
`src/sandbox/viewmodels.ts`, the two new scripts in `tools/scripts/`,
`docs/notes/viewmodels.md`.

**Finish line (cost beside each check):**

| Check | Target | Cost |
|---|---|---|
| `npx tsc --noEmit` | clean | 3 s |
| `npx vitest run --testTimeout=60000` | all pass | 30 s |
| Before and after sheets of all 11 scenes, `tools/diff.mjs --max 0.5` | each under 0.5 % of pixels changed | about 5 min of sheets, 10 s a diff. Proves the split changed nothing. |
| Each hook driven from the test page | one sheet each: `rig.contact('kill')` slows the swing and it still ends on time; `rig.deflect(...)` reaches the clip (log `a.deflect.n`); `rig.setSink(0.3)` hides 30 cm of blade with a dark band, and shortens the beam with the energy blade | 4 sheets, about 1 min |
| In the game | `KAT=chain` on the range runs with no errors | 1 min |

No bot runs, no `solo-parity`, no co-op suite: nothing in the game calls the new hooks yet.

---

## Brief N1: Swings with weight (Gemini 4 Neon, `thinking_level: high`)

Job name `katana-swings`, port 5283. Build on branch `katana-groundwork`. Your branch: `katana-swings`.

**Goal:** the owner said the swings "don't look realistic or forceful ... he's just kind of whipping it around". Rebuild
every katana move so it has a wind-up, a cut that speeds up into the hit, a hard stop, a hold, and a flow into the next.

**First, look at today's motion.** The recordings are in `/home/jared/jared/overpowered2/tools/out/review/katana-anim/before/`
(if you cannot open that folder, make your own with the scenes above before you change anything). What they show:

- every cut is fastest on its first frame and slows down to its end (the code uses `outQuad` on the whole arc);
- there is no wind-up at all;
- mid-cut the blade points into the screen and shows as a stub 15 % of the screen wide;
- the hands turn in place; in swing 2 the backs of the gloves fill a third of the screen and the blade is off screen;
- the stab jumps to its end pose in 3 frames and stands still for 250 ms.

**How the clip works.** `swordClip.ts` sets the sword's position and three angles in view space each frame from `a.swing`
(which move), `a.swingP` (0 to 1 through the move, past 1 while it recovers), `a.impact` (share of the move at which the
blow lands) and `a.contact`. The blade lies along -Z from the hilt with its edge on -Y. Replace the "three poses on one
curve" arcs with keyed parts: each move is a list of key positions with a time share and a curve for each stretch. Author
times as shares of the move so they scale. The load must take exactly `a.impact` minus the first part of the cut, so that
the contact pose is reached at `a.impact`. If `a.impact` is 0 (the owner may choose hits on the click), skip the load: the
cut starts on frame one from wherever the blade is, and everything after it keeps its shape.

**Rules for every cut**

1. Five parts: load, cut, follow-through, hold, set for the next.
2. Load: fast at first, then settling (it is a cock, not a drift). Cut: slow at first, fastest at contact. Follow-through:
   brakes hard in 45 to 60 ms, goes 6 to 8 degrees too far, comes back.
3. At contact the blade is laid across the screen, not pointed into it: it shows at least half the screen height long and
   passes within 6 % of the crosshair.
4. The hilt travels: the hands move a third of the screen or more in a cut, and the forearms come into view. The gloves
   never cover more than a tenth of the screen and stay below 62 % down, except in a load over the shoulder or head.
5. One loop: each cut ends where the next begins. Never send the blade back the way it came.
6. The edge leads. The one turn of the edge between cuts happens in the "set" part, low and near the screen edge.
7. Rest position: unchanged (`REST` in the clip). The draw: unchanged.

**Swing 1, `light1`: shoulder cut, down and to the left.** 250 ms, hit at 70 ms (`impact` 0.28).

| Time | What the body does | On screen |
|---|---|---|
| 0 to 45 | Both hands lift and pull back toward the right ear, as if raising the sword to the right shoulder. The right elbow comes up and out. The blade tips back over the shoulder, edge forward. | Guard from (70, 70) to (76, 52). Tip leaves through the top right corner. Right forearm enters from the right edge. |
| 45 to 70 | The hands throw the hilt forward, down and left. The blade lags behind the hands for the first 10 ms, then whips over. | Blade turns from pointing up-right to pointing up-left. |
| 70 | **Contact pose.** Arms nearly straight in front of the chest. | Guard (62, 66), tip (30, 30): a straight long line through the crosshair. |
| 70 to 105 | The cut carries on down through the target. Hands keep moving left and down. | Guard to (40, 80). Blade ends pointing down-left. About 155 degrees of turn since the load. |
| 105 to 150 | The arms brake. The blade overshoots, tip out of the bottom left, and comes back 6 to 8 degrees. | Guard to (34, 86). |
| 150 to 215 | Held low on the left, nearly still (under 2 degrees of drift). A 1 cm rebound upward. | |
| 215 to 250 | Wrists turn the edge up. Hands drop 2 cm more and pull left: the load for swing 2. | |

**Swing 2, `light2`: rising cut, up and to the right.** 300 ms, hit at 70 ms (`impact` 0.23).

| Time | What the body does | On screen |
|---|---|---|
| 0 to 45 | From low left the hands sink and pull back 2 to 3 cm, like drawing a bow. From rest instead: the blade drops to low left in the same time. | Tip in the bottom left corner. Edge up. |
| 45 to 70 | The hands rise forward and to the right. The blade swings up from the left. | |
| 70 | **Contact pose.** | Guard (44, 78), tip (60, 16): just past upright, through the crosshair. |
| 70 to 115 | The cut carries up and out to the right. The hands stay low: this is the fix for the gloves hiding the blade. | Guard no higher than (66, 68). Blade ends pointing right, tip leaving the right edge 35 to 40 % down. About 180 degrees of turn. |
| 115 to 160 | Brake, overshoot, come back 6 degrees. | |
| 160 to 255 | Held. | |
| 255 to 300 | Hands pull back to the right side of the chest. The blade lies back flat, pointing to the right and behind, edge toward the target: the load for swing 3. | Guard to (78, 62). |

**Swing 3, `light3`: flat cut, right to left, the big one.** 350 ms, hit at 100 ms (`impact` 0.29).

| Time | What the body does | On screen |
|---|---|---|
| 0 to 70 | Hands pull 3 cm further back and right, the shoulders turn right. The last 20 ms are almost still. | Blade mostly off the right edge. |
| 70 to 100 | The hips and shoulders unwind; the hands lead across, the blade follows and whips through. | Tip enters from the right edge 42 % down. |
| 100 | **Contact pose.** | Guard (50, 76), tip (50, 20): the full blade upright through the crosshair, at top speed. |
| 100 to 150 | The cut carries to the left. | Guard from (74, 66) at 70 ms to (28, 72). Tip arc: right edge, (50, 20), left edge 40 % down. About 175 degrees of turn. |
| 150 to 210 | Brake. The blade carries round to point down-left, overshoots, settles. | |
| 210 to 300 | Held. | |
| 300 to 350 | The blade lifts up and over the head toward the right shoulder, so swing 1's load continues the same circle. With no next click, it returns to rest instead. | |

**Stab, `stab`.** 260 ms, hit at 80 ms (`impact` 0.31).

| Time | What the body does | On screen |
|---|---|---|
| 0 to 55 | The hilt pulls back to the right hip. The left hand slides down to the pommel. The blade is level, pointing at the target. | Guard to (74, 80). Blade points at the crosshair. |
| 55 to 110 | Both arms shoot forward. | Guard to (58, 66). Tip at (50, 50), within 2 %. |
| 80 | **Contact.** | |
| 110 to 190 | Held out. A shudder of about 1 cm that dies away. | |
| 190 to 260 | Ripped straight back 12 cm, fast, then settles. | |

**Combo moves**

- `cleave` (500 ms, hit at 0.36): keep the load over the head. The downstroke passes the crosshair as a full upright
  blade. New end pose: the sword stands driven into the floor ahead, in view from the hands at (52, 82) to the floor near
  (50, 60). (K2 hides the last 10 to 15 cm in the floor.) Shudder, hold, pull out.
- `spin` (tornado, 500 ms): a 60 ms load to the right (swing 3's), then two flat passes with the blade at full length.
  The blade may be off screen for up to 60 ms between the passes (it is behind you), never longer.
- `wave` (flying slash, 420 ms, hit at 0.12): its gather with the blade heating, then swing 3's cut.
- `flurry` (550 ms, six stabs): each goes out to the crosshair in 30 ms and back 12 cm in 60 ms. Each tip lands at a
  different point within 6 % of the crosshair. The last stays out 150 ms.

**Drag.** Set `drag` on the sword's `ViewDef`: flesh `[0.3, 40]`, kill `[0.3, 55]`, hard `[0.25, 70]` (share of speed,
milliseconds). On `hard` add a 2 cm shudder. Tune by eye, within plus or minus 15 ms.

**Camera numbers.** In `SWORD.chain` (`src/weapons/data.ts`) and the `KATANA` rows (`src/weapons/melee/data.ts`) set the
numbers only. `kick` is pitch, yaw, roll in radians and fires at contact; `lean` fires at the start of the load.

| Move | `impact` | `lean` (degrees: up, right, roll) | `kick` (degrees: up, right, roll) |
|---|---|---|---|
| light1 | 0.28 | 0.3, 0.3, -0.3 | -0.9, -0.5, 0.5 |
| light2 | 0.23 | -0.3, -0.3, 0.3 | 0.7, 0.8, -0.6 |
| light3 | 0.29 | 0, 0.6, -0.5 | -0.2, -1.8, 1.2 |
| stab | 0.31 | 0, 0, 0 | -0.5, 0, 0 |
| tornado | 0.12 | as light3 | as now |

Check the sign of each against today's values in the same rows before you write them (today's swing 1 kick is
`[-0.012, 0, 0.006]`). Never more than 2.5 degrees in total, roll never more than 1.5.

**Steel smear** (`swordSmear.ts`, look only). Call `smear.follow` for the steel blade with a warm white look: colour about
`[1.6, 1.5, 1.3]`, life 0.07 s, brightest at the tip and the leading edge, fading to nothing at the root and the tail. It
shows only while the tip moves faster than about 6 m/s in view space, so the load and the hold leave nothing. The energy
blade keeps its blue trail as it is.

**Files you may touch:** `src/weapons/viewmodels/models/swordClip.ts`, `src/weapons/viewmodels/models/swordSmear.ts`,
numbers only in `SWORD.chain` in `src/weapons/data.ts` and in the `KATANA` rows of `src/weapons/melee/data.ts`,
`docs/notes/viewmodels.md` (the katana section). Not `swordGuard.ts`, not `rig.ts`, not `Melee.ts`.

**Fixed views (take all of them every pass, into `tools/out/katana-swings/pass<N>/`):**

- A. Test page sheets with `katana-sheets.mjs`, `--every 16 --w 1440 --h 900 --dpr 2`: `chain` (72 frames), `light1`,
  `light2`, `light3`, `stab`, `cleave`, `spin`, `wave`, `flurry` (36 frames each), each also with `KAT_CONTACT=kill`
  for the three swings.
- B. `energy` (72 frames).
- C. In the game with `katana-range.mjs`: `KAT=chain` and `KAT=stab`, `--frames 150 --every 16 --pick 30`.
- D. Hands close-up: from the `chain` sheet's kept frames (`--keep`), crop the hands at the load, contact and end of each
  cut and put them on one image.
- Videos on the last pass only, `--w 1440 --h 900` at dpr 1: `--video tools/out/katana-swings/after-swings.mp4` for the
  in-game chain, and a second copy with `--slow 4`.

**Finish line (cost beside each check):**

| Check | Target | Cost |
|---|---|---|
| `npx tsc --noEmit` | clean | 3 s |
| `npx vitest run --testTimeout=60000` | all pass | 30 s |
| Times | load end, contact and cut end of each move within 16 ms of the tables above, read off the 16 ms sheets | views A, about 4 min |
| Blade turn on screen, load to end of follow-through | swing 1 at least 150 degrees, swing 2 at least 170, swing 3 at least 170 | same sheets |
| Speed | at least 28 degrees between two frames around contact; under 6 degrees a frame in the load's last 20 ms and in the hold | same sheets |
| Blade at contact | at least 50 % of screen height long, within 6 % of the crosshair | same sheets |
| Gloves | under 10 % of the screen in every frame; below 62 % down outside a load | same sheets |
| Hands | both on the hilt in every frame; no missing hand, stretched arm or missing sword | view D, 1 min |
| Stab | tip within 2 % of the crosshair at contact; visible pull back before it and pull out after | stab sheet |
| Loop | in `chain`, the blade never reverses direction between cuts | chain sheet |
| Drag | with `KAT_CONTACT=kill` the blade slows for 55 ms at contact and the swing still ends on time | 3 sheets, 1 min |
| Energy blade | chain plays, beam and blue trail as before | view B, 20 s |
| In the game | chain and stab on troopers: camera lean and kick visible, no errors | view C, 2 min |

Not run, on purpose: bot runs, `solo-parity`, the co-op suite. This job changes one weapon's animation.

---

## Brief N2: Guard stance and anime deflect (Gemini 4 Neon, `thinking_level: high`)

Job name `katana-guard`, port 5284. Build on branch `katana-groundwork`. Your branch: `katana-guard`.

**Goal, in the owner's words:** "If you're deflecting bullets you should have the sword in a guard stance in front of
you. And when you deflect a bullet it should be anime style: you instantly change the blade position as if you sliced the
bullet in half, ultra-fast hyper-speed slashes deflecting the bullets or chopping them in mid-air."

**Today** (see `guard.png` and `game-guard.png` in the "before" folder): the guard holds the blade upright at the right
edge of the screen, 88 % across. A block leans it 20 degrees left over 160 ms, the same every time. A parry looks the same.

**How the clip works.** `swordGuard.ts` runs after the swing clip. While `a.swing === 'windup'` and `a.charge > 0` the
guard is held. `a.deflect.n` goes up by one each time a shot is deflected; `a.deflect.x, y, z` is the cut point in view
space and `a.deflect.parry` says whether it was a parry. `KATANA_POSES` from `swordClip.ts` has the rest position.

**1. The stance**

| | Target |
|---|---|
| Hands | Both in view at the bottom middle, right hand above left on the hilt. Forearms come in from the two bottom corners and meet at the hilt, a triangle. Nothing of the hands above 62 % down. |
| Guard (tsuba) | inside (50 to 58, 76 to 84) |
| Tip | inside (36 to 44, 8 to 16) |
| Blade | leans 22 to 28 degrees left of upright, its flat toward the eye so the temper line shows, edge away from you |
| Crosshair | never covered: the blade passes 4 to 9 % of the screen width to its left at crosshair height |
| Idle | a slow breath: the tip drifts 0.5 cm, a 3 s cycle |

**2. Raising it (140 ms)**

| Time | What happens |
|---|---|
| 0 to 100 | From rest (or from the stab's pull-out) the hands come to the middle and the blade swings from the right to the centre line, fast at first. |
| 100 to 140 | It goes 3 degrees past the stance and settles back. Call `smear.glint` at the middle of the blade, running to the tip, as it settles. |
| Release | Back to rest in 160 ms. A left click from the guard starts swing 1 from here; nothing special is needed. |

**3. One blocked bullet**

Let P be the cut point on screen (from `a.deflect.x, y, z`). Let H be where the hilt is. Let A be the direction on screen
from H to P.

| Time | What happens |
|---|---|
| Frame 0 (the frame `a.deflect.n` changes) | The blade is at once on the far side of P: its direction on screen is A turned 45 degrees to one side. The frame before, it was wherever it was. There are no in-between frames. The hilt shifts up to 6 cm toward P. Call `smear.fan` from the blade's position on the last frame to its position now. If the blade was not already on the other side of P, start the fan from A turned 45 degrees the other way, so the fan always crosses P. |
| 0 to 60 ms | Held at the end position. A ring: 1 degree of shake at about 40 cycles a second, dying away. |
| 60 to 190 ms | Back to the stance, slow-fast-slow. |

- Which side: alternate. Odd deflects end to the right of P, even ones to the left. Add a slant of up to 25 degrees taken
  from `n` (a fixed table of 8 values, not `Math.random`), so no two in a row look the same.
- Deflect fan look: white, `[1.8, 1.8, 1.7]`, life 0.09 s, brightest along the edge the blade ended on.

**4. A stream of bullets**

- A new deflect before the blade is back: jump again from wherever the blade is to the other side of the new P. No wait,
  no return first.
- Up to four fans alive at once (the pool). The oldest fades first.
- Ten bullets a second must read as a flurry of cuts, left, right, left, each at a different slant.
- The old call: if `a.parry >= 0` arrives (the game's block call before K2 is merged), treat it as one deflect at a cut
  point straight ahead, 0.6 m out and a little below the crosshair. The game must work whichever of this job and K2 is
  merged first.

**5. Parry (`a.deflect.parry`)**

| Time | What happens |
|---|---|
| Frame 0 | A bigger jump: 150 degrees across P, ending with the blade pointing at the crosshair (the shot goes back down it). The hilt punches 8 cm forward. `smear.fan` with a wider, brighter look: `[2.4, 2.2, 1.8]`, life 0.14 s. `smear.glint` at the cut point, large. |
| 0 to 120 ms | Held, ringing. |
| 120 to 280 ms | Back to the stance. |

**Files you may touch:** `src/weapons/viewmodels/models/swordGuard.ts`, `docs/notes/viewmodels.md` (the guard section).
Use `swordSmear.ts` through its API only; if you need a change in it, write it in your report (N1 owns that file).

**Fixed views (every pass, into `tools/out/katana-guard/pass<N>/`):**

- A. Test page with `katana-sheets.mjs`, `--every 16 --w 1440 --h 900 --dpr 2`: `guard` (150 frames, `--pick 48`) and
  `stream` (110 frames, all on the sheet, `--cols 10`).
- B. One still of the held stance at dpr 2 (`tools/shot.mjs`), with a 1 % grid drawn over it or measured in an image tool,
  for the position numbers.
- C. In the game with `katana-range.mjs`, `KAT=guard`, `--frames 150 --every 16 --pick 30`. Until K2 is merged the game
  still plays the old block call, so judge the stance and the raise here and the deflects on the test page.
- Videos on the last pass only, at dpr 1: `--video tools/out/katana-guard/after-guard.mp4` of `stream` on the test page,
  and a copy with `--slow 4`.

**Finish line (cost beside each check):**

| Check | Target | Cost |
|---|---|---|
| `npx tsc --noEmit` | clean | 3 s |
| `npx vitest run --testTimeout=60000` | all pass | 30 s |
| Stance position | guard, tip, lean and gap to the crosshair inside the boxes in table 1 | view B, 1 min |
| Crosshair | not covered in any frame of the held stance | view A |
| Raise | in the stance 140 ms after the guard starts (within 16 ms), with an overshoot and a glint | `guard` sheet, 40 s |
| Snap | the blade changes side in one frame: the frame before and the frame of the deflect differ by at least 70 degrees | `guard` and `stream` sheets |
| Fan | covers the cut point; gone 90 ms after a block, 140 ms after a parry | same sheets |
| Return | back in the stance 190 ms after the last block (280 ms after a parry) | same sheets |
| Stream | ten deflects: every one ends on the other side from the one before; never more than four fans | `stream` sheet, 40 s |
| Parry | reads as a different, bigger move than a block at a glance on the sheet | `guard` sheet |
| Hands | both on the hilt in every frame, no stretched arm | same sheets |
| In the game | stance and raise look the same as on the test page; no errors | view C, 1 min |

Not run, on purpose: bot runs, `solo-parity`, the co-op suite.

---

## Brief K2: Game side (Claude Opus, high effort)

Job name `katana-k2`, port 5285. Build on branch `katana-groundwork`. Your branch: `katana-game`.

**Goal:** make the game drive the hooks, put the deflect effects at the blade, and show all of it to teammates.

1. **Hit time.** `Melee.beginSwing` passes the row's `impact` to `viewmodel.swing(move, seconds, impact)`. `Melee` already
   lands the blow at `impact`. N1 sets the katana's numbers; build and test with 0.28, 0.23, 0.29 and 0.31 for the stab.
   A test proves the blow lands at the row's time and that 0 still lands on the click.
2. **Contact.** On the first body, plate, machine or wall a swing meets, call `viewmodel.contact('flesh' | 'kill' | 'hard')`.
   Once a swing.
3. **Camera.** Move the swing's `camera.kick` from the click to the moment the blow lands. At the click apply the row's
   `lean` if it has one.
4. **Blood along the cut.** In `Melee.strike`, on a flesh hit with a blade, throw one more spray from the struck point along
   the blade's direction of travel (`sweepDir`), with what `ctx.fx` already has. Not for the energy blade.
5. **The cut point.** New pure function in `src/weapons/melee/deflect.ts` with a Vitest test: from the shot's line, the eye
   and the view direction, the point on the shot's path nearest to a spot 0.6 m ahead of the eye and 0.1 m below it, kept
   within 0.25 m of that spot. `Combat.deflected` uses it for both shots and projectiles:
   - sparks there (10 on a block, 24 on a parry), not at the body;
   - the incoming tracer ends there;
   - a new small pooled effect in `src/fx/`: two glowing halves from the point, 15 degrees either side of the shot's
     line, flying 0.8 m past the player in 90 ms and fading. They hurt nothing and leave no marks;
   - `viewmodel.deflect(x, y, z, parry)` with the point in view space, in place of `viewmodel.swing('block', 0.16)` in
     `Melee.guard`;
   - a parry's returned shot starts from the point.
   Keep the parry's short freeze exactly as it is. Add no slow motion and no hit-stop.
6. **Blade hidden.** Stab and the flurry's last stab into a body: `viewmodel.setSink(0.3)` on a hit, `0.45` on a kill,
   rising over 30 ms at contact and falling to 0 over the pull-out. Only when a ray from the eye along the blade's line
   on screen meets that body (`gore.raycastCharacter`); otherwise 0. Cleave: 0.12 while the blade stands in the floor.
7. **Co-op** (CLAUDE.md, "Weapons on other screens"; `docs/notes/coop.md`):
   - a new `MeleeFx` kind `deflect` through `melee/show.ts`, and a `Watcher` branch in `src/weapons/watch.ts` that draws the
     sparks and the halves at the teammate's blade and plays the deflect sound there;
   - one new bit at the end of `Pose.flags` (`src/net/pose.ts`) for "guarding"; the teammate's body holds the blade up in
     front while it is set, with the gesture system `watch.ts` already has. If that needs a new body clip and more than two
     hours, stop and report: it becomes its own job;
   - a `sword-guard` case in `tools/scripts/coop-fx-matrix.mjs`; look at its screenshot pair;
   - update the `sword` line in `REMOTE_FX`.
8. Notes: `docs/notes/weapons.md` (key 5), `docs/notes/coop.md`.

**Files you may touch:** `src/weapons/melee/Melee.ts`, `src/weapons/Combat.ts`, `src/weapons/melee/show.ts`, new
`src/weapons/melee/deflect.ts` and its test, one new effect file in `src/fx/` and its line where effects are registered,
the `MeleeFx` and viewmodel interface types in `src/core/gameplay.ts` and `src/core/contracts.ts`, `src/weapons/watch.ts`,
`src/net/pose.ts`, the file under `src/net/world/` that sends `melee:fx`, `tools/scripts/coop-fx-matrix.mjs`, the two
notes. Not the three sword animation files, not the number rows in `data.ts`.

**Finish line (cost beside each check):**

| Check | Target | Cost |
|---|---|---|
| `npx tsc --noEmit` | clean | 3 s |
| `npx vitest run --testTimeout=60000` | all pass, with the new tests (hit time, cut point, sink rule, the pose flag round trip) | 30 s |
| `KAT=chain` in the game | blood, hit marker and camera kick on the frame the blow lands, not on the click | 1 min |
| `KAT=guard` in the game | sparks within 10 cm of the cut point and inside the middle of the screen; the tracer ends there; two halves fly past | 1 min |
| `KAT=stab` in the game | 0.3 m of blade hidden in a living trooper, 0.45 m on a kill; none with the trooper 1 m to the side | 2 sheets, 2 min |
| Co-op | the `sword`, `sword-energy`, `sword-stab` and `sword-guard` rows of `coop-fx-matrix.mjs` pass; the guard pair shows the teammate's guard, sparks and halves | a few minutes; write the measured time in the report |

Not run, with the reason: the whole co-op suite (`coop-all.mjs`, tens of minutes). This job adds one effect kind and one
pose flag; the four matrix rows and the pose tests in the suite cover them. No bot runs, no `solo-parity`.

**Review:** this is the one risky piece. After the finish line passes, the main agent sends the diff to ChatGPT/Codex for
one pass: "report only problems that block the work; at most 5 findings; give proof for each".

---

## Appendix: how the "before" recordings were made

Test page, any scene: schedule the rig's calls on the page's own clock so they happen while the sheet is taken. `Q` is a
list of `[seconds, move, length]`, or `[seconds, "charge", 0 or 1]` for the guard.

```sh
Q='[[0.1,"light1",0.25],[0.35,"light2",0.3],[0.65,"light3",0.35]]'
EV="(()=>{const v=window.__vm,r=v.rig,t0=v.ctx.time.elapsed,q=$Q,u=r.update.bind(r);r.update=()=>{const t=v.ctx.time.elapsed-t0;while(q.length&&t>=q[0][0]-1e-6){const s=q.shift();if(s[1]==='charge')r.setCharge(s[2]);else r.swing(s[1],s[2]);}u();};})()"
node tools/sheet.mjs --port <PORT> --url "/?sandbox=viewmodels&weapon=sword" --eval "$EV" \
  --frames 72 --every 16 --w 1440 --h 900 --dpr 2 --out tools/out/<job>/before/chain.png
```

Other scenes: one move from rest is `[[0.1,"stab",0.26]]` (lengths: light1 0.25, light2 0.3, light3 0.35, stab 0.26,
cleave 0.5, spin 0.5, wave 0.42, flurry 0.55). The guard with three blocks:
`[[0.1,"windup",0.3],[0.1,"charge",1],[0.6,"block",0.16],[0.72,"block",0.16],[0.84,"block",0.16],[1.2,"charge",0]]`.

In the game (`/?map=range`), as a `sheet.mjs --script`. The player stands at the range's origin (other spots have things
that move the player). Inputs are counted in frames so they happen during the sheet. The guard scene fires test shots at
the player from 14 m ahead.

```js
// KAT=chain  hold fire through three slashes at three troopers, then a right click (after three slashes that is the tornado)
// KAT=stab   one right click at a trooper 3 m off
// KAT=guard  hold right click (a stab, then the guard); six shots are blocked; let go, hold again, one shot is parried
// KAT=air    hold fire with nobody there
const KAT = process.env.KAT ?? 'chain';

export default async function katana(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(KAT => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    lab.draw('sword');
    const at = (ahead, side) => new V(side, 0, -ahead);
    if (KAT === 'chain') {
      lab.spawner.place('trooper', at(2.3, 0), 'off');
      lab.spawner.place('trooper', at(2.6, 1.0), 'off');
      lab.spawner.place('trooper', at(2.6, -1.0), 'off');
      lab.spawner.place('trooper', at(3.6, 0.1), 'off');
    } else if (KAT === 'stab') {
      lab.spawner.place('trooper', at(3.2, 0), 'off');
    }
    window.__aim = () => {
      P.teleport(new V(0, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = -0.06;
    };
    window.__aim();
  }, KAT);
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  await page.evaluate(KAT => {
    const { ctx } = window.__op2;
    const input = ctx.input;
    const P = ctx.player;
    const shot = side => () => {
      const from = P.eye.clone().addScaledVector(P.forward, 14);
      from.x += side;
      from.y += 0.2;
      const to = P.eye.clone();
      to.y -= 0.35;
      ctx.combat.fireRay(from, to.sub(from).normalize(), { damage: 12, source: 'trooper', team: 'enemy', tracer: 'enemy' });
    };
    const key = (a, on) => () => input.simulate(a, on);
    const plan = {
      chain: [[6, key('fire', true)], [58, key('fire', false)], [100, key('aim', true)], [103, key('aim', false)]],
      air: [[6, key('fire', true)], [58, key('fire', false)]],
      stab: [[6, key('aim', true)], [9, key('aim', false)]],
      guard: [
        [6, key('aim', true)],
        [50, shot(0.6)], [57, shot(-0.4)], [64, shot(0.2)], [71, shot(-0.7)], [78, shot(0.5)], [85, shot(-0.2)],
        [100, key('aim', false)], [108, key('aim', true)], [128, shot(0.3)], [146, key('aim', false)],
      ],
    }[KAT];
    let f = 0;
    const tick = () => {
      f++;
      while (plan.length && f >= plan[0][0]) plan.shift()[1]();
      if (plan.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, KAT);
}
```

```sh
KAT=chain node tools/sheet.mjs --port <PORT> --url "/?map=range" --script tools/scripts/katana-range.mjs \
  --frames 150 --every 16 --pick 30 --w 1440 --h 900 --video tools/out/<job>/swings.mp4 --out tools/out/<job>/game-chain.png
```

A 4x slow copy of a video: `ffmpeg -t 1.9 -i swings.mp4 -filter:v "setpts=4*PTS" -an swings-slow4.mp4`.
