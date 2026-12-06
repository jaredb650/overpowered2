# Katana animation makeover: plan

Plan only. Nothing here is built. The build briefs are in `docs/proposals/katana-animation-neon-briefs.md`.

Screen positions in this plan are written as (across %, down %) of the screen: (0, 0) is the top left corner, (50, 50) is
the crosshair, (100, 100) is the bottom right. Times are milliseconds from the click, at normal speed. The energy blade and
fire-rate perks shorten every swing by the same share, so all the times shrink together.

## 0. Short version

- **Swings:** today the blade is pointed away from you for most of each cut, so it shows as a short stub, it is fastest at
  the start and slows down all the way, and it has no wind-up. Each cut is rebuilt as wind-up, a fast cut that speeds up into
  the hit, a hard stop low and past the body, a short hold, then a flow into the next cut. The blade is kept laid across the
  screen so its whole length shows.
- **Blade through bodies:** no for fast slashes, yes for slow moves. Details in section 2.
- **Guard:** a centred stance, blade up in front of you, both hands at the bottom middle. Each blocked bullet makes the
  blade jump to a new cut position in one frame with a white smear behind it, the bullet stops at the blade and splits into
  two glowing halves. A parry is a bigger cut and sends the bullet back, as now.
- **Three decisions for the owner** are in section 7. The build can start without them; each has a default.

## 1. What is wrong today (from recordings, not guesses)

Recorded on `origin/dev` (d68a78355). Videos and sheets: `tools/out/review/katana-anim/before/` in the main checkout.

Numbers from the sheets (`chain.png`, `light1.png`, `light2.png`, `light3.png`, `stab.png`, `guard.png`, `game-chain.png`,
`game-guard.png`):

| Move | What the recording shows |
|---|---|
| Swing 1 (250 ms) | No wind-up: the blade leaves its rest position on the first frame. It covers most of its path in the first 100 ms and then slows down for 150 ms, the reverse of a real cut. Mid-cut the blade points away from the camera and shows as a stub about 15 % of the screen wide. The blade turns through about 90 degrees on screen. |
| Swing 2 (300 ms) | The backs of the two gloves fill about a third of the screen on the right. The blade goes out of the top right corner after 190 ms and stays off screen for about 110 ms. It reads as a punch, not a cut. |
| Swing 3 (350 ms) | The blade stays upright and short (a quarter of the screen height) while the hands slide right to left along the bottom. It looks carried across, not swung. About 85 degrees of turn. Then a 150 ms near-still hold at the bottom left with the blade off screen. |
| Stab (260 ms) | The blade jumps to its end position in 3 frames and then stands still for 250 ms. No pull back, no thrust. |
| Guard | The blade stands upright at the right edge of the screen (about 88 % across). The middle of the screen is empty. |
| Block and parry | The same small lean to the left every time, about 20 degrees, over 160 ms. A parry looks the same as a block. The sparks appear at the bottom of the screen, near the feet, not on the blade. |
| In the game | The hit, the blood and the kill happen on the frame of the click, while the blade is still up at the right. The white crescent that shows the cut is drawn in the world and does not line up with the blade. The camera barely moves. Blood on the blade and gloves already works well. |
| Cleave | The wind-up over the head is good. The end is not: the blade is hidden, only the pommel shows. |
| Tornado, flying slash | Use the flat cut, so they share swing 3's problem. |
| Flurry | The blade hardly moves between the six stabs. |

Why it reads as "whipping it around":

1. **Speed is backwards.** Every cut uses a curve that is fastest on frame one and slows to the end. Force reads the other
   way: slow load, speeding up into the hit, sudden stop.
2. **No wind-up.** Hits land on the click, so the animation was built with none.
3. **The blade is pointed into the screen.** It is a stub for the part of the cut that matters, and it never crosses the
   crosshair as a long line.
4. **The hands turn in place.** The hilt travels little, so no arm or shoulder shows. Where it does travel (swing 2), the
   gloves cover the blade.
5. **Nothing happens at the moment of the hit.** No slow-down of the blade in the body, almost no camera reaction, and the
   cut effect is somewhere else on screen.

One more thing seen, not confirmed: in three of the test-page sheets the sword is missing for a single frame (`guard.png`
at 512 and 1248 ms, `cleave.png` at 368 ms, `wave.png` at 512 ms). It did not show in the in-game recordings. The first
build job checks it for 15 minutes at most.

The katana is already held in both hands at all times (right hand under the guard, left hand lower on the hilt). That stays.

## 2. Should the blade go through bodies? (the owner's question)

**Fast slashes: no. Slow moves: yes.**

Why not for slashes:

- The sword in your hands is drawn first, on top of everything, with its own camera lens (`src/render/Renderer.ts`, the
  viewmodel pass). The world is drawn after it and can never cover it. So today nothing can hide the blade.
- The blade you see is under 1 m long and close to your eye. The body it cuts is 1 to 3 m away. On screen the blade is never
  really "at" the body, so hiding it by true distance would do nothing, or look wrong.
- A slash is inside a body for one or two frames. Nobody would see the blade vanish. It is cost for nothing.

What sells a slash instead (all of it is in the build):

- **Drag.** When the blade meets a body it slows to about a third of its speed for 40 ms (55 ms on a kill), then catches
  up, so the swing still ends on time. This is the sword's own animation only. It is not slow motion and not hit-stop, so
  it works the same in co-op.
- **The hit on the blade's arrival** (decision 1 in section 7), so blood, sound and the blade crossing the body agree.
- **A smear** behind the blade for the fast part of the cut, drawn where the blade really passed.
- **Blood thrown along the cut**, in the direction the blade is moving. Blood on the blade and gloves is already there.
- **A small camera bite** on contact: a nudge with the cut, and a shake as now.
- The cut on the body is the gore system's (a kill is sliced on the cut's plane already).

Why yes for slow moves (the stab, the last stab of the flurry, the cleave into the floor, and the execution moves such as
skewer and lift): the blade sits in the body for 80 ms or more, and a whole blade drawn in front of a man it is supposed to
be inside looks plainly wrong.

How (recommended): **cut the blade off where it goes in.** The game knows how deep the stab went. The blade's own drawing
code skips everything past that point, so the body, which is drawn behind, shows in its place. A dark wet ring is drawn on
the blade at the cut-off, and blood sprays from the entry. On the way out the blade comes back into view.

- Cost: about ten lines in the blade's material (`src/weapons/viewmodels/kit/materials.ts`, the polished-blade branch), one
  number passed from the sword's animation, and a small driver in `src/weapons/melee/Melee.ts`. Free at run time.
- The energy blade: its beam is a separate part, so it is simply shortened by the same length.
- Risk: when the body is not under the blade on screen (a stab that locked on to a man off to the side), a cut-off blade
  would look chopped in mid-air. Rule: only hide the blade when a ray along the blade's line on screen meets that body.
  Otherwise show the whole blade, as today.
- Executions use the same switch: a scene calls it with the depth it wants at each moment.

Not recommended: testing the blade against the world's real depth. The sword would need a second drawing pass after the
world, and it still would not work, because the blade does not really reach the body (the stab reaches 3.2 m, the blade is
0.86 m).

## 3. The swings

Kept as they are: damage, reach, swing lengths (250, 300, 350 ms), the chain window, held-fire chaining, the direction of
each cut (so bodies are sliced on the same lines), the dash and the step, the rest position, the draw.

Changed: the animation of every move, when the hit lands inside the swing (decision 1), when the camera reacts.

Rules for every cut:

- **Five parts:** load (wind-up), cut, follow-through, hold, set for the next.
- **The cut speeds up into the hit** and is fastest at contact: at least 28 degrees of blade turn between two frames
  (16 ms) around contact, and under 6 degrees per frame in the load and the hold.
- **The blade is laid across the screen at contact:** it shows at least half the screen height long and passes within 6 %
  of the crosshair.
- **The hilt travels.** Hands move a third of the screen or more during a cut, and the forearms come into view. The gloves
  never cover more than about a tenth of the screen and stay in the lower third, except in a load over the shoulder or head.
- **One loop, no reversals.** The end of each cut is the start of the next. After the third cut the blade comes up and
  over, back to the right shoulder, so held fire draws a figure of eight.
- **No twirls.** The sword never spins about its own length for show. The edge leads every cut. The one turn of the edge
  between cuts happens in the "set" part, while the blade is low and near the screen edge.
- **Camera:** a small lean against the cut during the load, a kick with the cut at contact, back to level in 200 ms. Never
  more than 2.5 degrees in total, roll never more than 1.5 degrees.

### Swing 1: shoulder cut, down and to the left (250 ms)

| Time | Sword and hands | Camera |
|---|---|---|
| 0 to 45 | Load. Both hands lift toward the right ear: the guard goes from (70, 70) to about (76, 52). The blade tips back over the right shoulder; its tip leaves the top right corner. Right forearm rises into view. | Up 0.3, right 0.3 degrees |
| 45 to 105 | Cut. Hands drive forward, down and left to (40, 80). The blade whips from back-right to down-left, about 155 degrees. | |
| **70** | **Contact.** The blade is a long line from the guard at (62, 66) to the tip at (30, 30), through the crosshair. | Down 0.9, left 0.5, lean 0.5 |
| 105 to 150 | Follow-through. Hands sink to (34, 86). The blade goes a little too far, tip off the bottom left, and comes back 6 to 8 degrees. | Returning |
| 150 to 215 | Hold. Low left, nearly still. | Level |
| 215 to 250 | Set. Wrists turn the edge up, hands drop 2 cm more: the load for the rising cut. With no next click the blade goes back to rest instead (160 ms after the swing). | |

### Swing 2: rising cut, up and to the right (300 ms)

| Time | Sword and hands | Camera |
|---|---|---|
| 0 to 45 | Load. From low left the hands sink and pull back 2 to 3 cm. Tip in the bottom left corner, edge up. | Down 0.3, left 0.3 |
| 45 to 115 | Cut. Hands rise to the right but stay low: the guard ends no higher than (66, 68). The blade swings from pointing down-left, up through vertical, to pointing right: about 180 degrees. | |
| **70** | **Contact.** Guard at (44, 78), tip at (60, 16): a long line just past upright, through the crosshair. | Up 0.7, right 0.8, lean 0.6 the other way |
| 115 to 160 | Follow-through. The tip leaves the right edge at about 35 % down. Overshoot, come back 6 degrees. | Returning |
| 160 to 255 | Hold. | Level |
| 255 to 300 | Set. Hands pull back to the right of the chest, (78, 62). The blade lies flat, pointing back to the right, edge toward the target. | |

### Swing 3: flat cut, right to left, the big one (350 ms)

| Time | Sword and hands | Camera |
|---|---|---|
| 0 to 70 | Load. Hands pull 3 cm further back and right. The last 20 ms are almost still: the moment before. | Right 0.6, lean 0.5 |
| 70 to 150 | Cut. Hands sweep from (74, 66) to (28, 72), nearly half the screen. The tip draws a wide flat arc: right edge at 42 % down, through (50, 20), to the left edge at 40 % down. About 175 degrees. | |
| **100** | **Contact.** Guard at (50, 76), tip at (50, 20): the blade stands full length through the crosshair, moving fast, with the smear on both sides. | Left 1.8, lean 1.2, zoom punch as now |
| 150 to 210 | Follow-through. The blade carries round to point down-left. Overshoot and settle. | Returning |
| 210 to 300 | Hold. | Level |
| 300 to 350 | Set. The blade lifts up and over the head toward the right shoulder, so swing 1 follows in one loop. | |

### Stab (right click, 260 ms)

| Time | Sword and hands | Camera |
|---|---|---|
| 0 to 55 | Draw back. The hilt pulls to the right hip, guard at (74, 80). The blade is level and points at the crosshair. The left hand slides to the pommel. | Back a touch (zoom out 0.5) |
| 55 to 110 | Thrust. Arms shoot forward, guard to (58, 66), tip exactly on the crosshair. | |
| **80** | **Contact.** If it meets a body, the end of the blade is hidden inside him (section 2). | In 0.6 (zoom, as now), down 0.5 |
| 110 to 190 | Held out, with a small shudder. | |
| 190 to 260 | Ripped back out 12 cm, fast, then settles. Blood follows the blade out. | |

### Combo moves

- **Cleave (500 ms, hit at 180 ms, unchanged):** keep the wind-up over the head. The downstroke passes the crosshair as a
  full-length upright blade. New end: the blade stands driven into the floor ahead, in view from the hands at (52, 82) to
  the floor near (50, 60), the last 10 to 15 cm hidden in the floor. Shudder, hold, pull out.
- **Tornado (500 ms):** a 60 ms load to the right (swing 3's), then the two flat passes with the new full-length blade and
  smear. Hit moves from the click to 60 ms.
- **Flying slash (420 ms, hit at 50 ms, unchanged):** its gather, then swing 3's new cut.
- **Flurry (550 ms, six stabs, timing unchanged):** each stab goes out to the crosshair in 30 ms and comes back 12 cm in
  60 ms, each tip landing at a slightly different point within 6 % of the crosshair. The last one stays out 150 ms.

### Contact times (for the sound job)

For `docs/proposals/katana-sound.md`, stage 2. Play each swing's sound from the click, placed so its loudest point falls
on the contact time. Hit sounds play at contact.

| Move | Length | Contact | Cut ends | Sound in the sound plan |
|---|---|---|---|---|
| Swing 1 | 250 | 70 | 105 | `katana_swing_light` |
| Swing 2 | 300 | 70 | 115 | `katana_swing_light` |
| Swing 3 | 350 | 100 | 150 | `katana_swing_heavy` |
| Stab | 260 | 80 | 110 | `katana_stab` |
| Cleave | 500 | 180 | 200 | `katana_cleave_swing`, then `katana_cleave_land` |
| Tornado | 500 | 60, second pass about 300 | 330 | `katana_tornado` |
| Flying slash | 420 | 50 | 130 | `katana_wave` |
| Flurry | 550 | 0, 92, 183, 275, 367, 458 | | `katana_stab` each |
| Guard raise | 140 | | | `katana_guard_raise` at 0 |
| Block | 16 | 0 (the frame the bullet arrives) | | `katana_deflect_block` |
| Parry | 16 | 0 | | `katana_deflect_parry` |

With the energy blade every time is divided by 1.4. If the owner keeps hits on the click (decision 1), the contact column
becomes 0 for the three swings, the stab and the tornado.

## 4. Guard stance and anime deflect

Kept: right click held past the stab is the guard; the first 0.24 s parries; which shots it stops; a parried shot goes back
down the crosshair for three times its damage.

### The stance

- Guard (tsuba) at about (56, 80). Tip at about (40, 10). The blade leans 22 to 28 degrees to the left of upright, its
  flat toward you so the temper line shows.
- The blade passes 4 to 9 % of the screen width to the left of the crosshair at crosshair height. The crosshair itself is
  never covered.
- Both gloves in view at the bottom middle, right above left, forearms coming in from the two bottom corners. Nothing of the
  hands above 62 % down.
- It comes up in 140 ms from rest or from the stab's pull-out, with a small overshoot and a glint up the blade as it settles.

### Each blocked bullet

1. **The cut point.** The bullet stops in front of you, not at your body: at the point on its path nearest to a spot 0.6 m
   ahead of your eyes, kept inside the middle of the screen (25 to 75 % across, 25 to 70 % down).
2. **The snap.** In one frame the blade jumps from where it is to the far side of that point, a 90 degree cut whose middle
   passes through the point. There are no in-between frames.
3. **The smear.** A white fan fills the space the blade jumped across. It fades in 90 ms.
4. **The bullet.** Sparks at the cut point (not at your feet). The bullet's streak ends there and two short glowing halves
   fly on, 15 degrees apart, past your two sides, and fade in 90 ms. They hurt nothing.
5. **After.** The blade holds its end position for 60 ms, ringing slightly, then returns to the stance in 130 ms.

A stream of bullets: each new bullet snaps the blade again from wherever it is, to the other side, at a different slant.
Left, right, left. Up to four smears are on screen at once. Ten bullets a second reads as a flurry of cuts.

### Parry (a block in the first 0.24 s)

- A bigger cut: 150 degrees, across most of the screen, ending with the blade pointing at the crosshair.
- A brighter, wider smear that lasts 140 ms, a ring flash on the blade, the returned shot as one bright line from the cut
  point, a small zoom punch. Held 120 ms.
- The short freeze on a parry stays as it is today (single player only; the game already drops it in co-op).

### Rules kept

- No new slow motion and no new hit-stop anywhere in this work. Nothing here can start slow-mo, so no co-op notice is
  needed.
- **What other players see** (CLAUDE.md, "Weapons on other screens"): today they see and hear nothing of a guard or a
  deflect. New: the teammate's body holds the blade up in front while guarding; at each deflect, sparks, the two bullet
  halves and the deflect sound at their blade; a parry's returned shot. They do not see the first-person smear (it is
  drawn on the owner's own view).

## 5. Effects and the files they touch

| Effect | Where | Notes |
|---|---|---|
| Steel smear behind a fast blade | New `src/weapons/viewmodels/models/swordSmear.ts`, made from the energy blade's trail in `sword.ts` | Shown only when the tip is moving fast. Warm white. The energy blade keeps its own blue trail. |
| Deflect fan (smear between two blade positions) | Same file, used by the guard clip | Pool of four. |
| Glint on the blade | Same file | Two frames, at the guard's settle and on a parry. |
| Blade hidden inside a body or the floor | `src/weapons/viewmodels/kit/materials.ts` (blade branch), `rig.ts`, `def.ts` | Section 2. |
| Drag on contact | `rig.ts` (the mechanism), numbers in the swing clip | Animation only. |
| Blood thrown along the cut | `src/weapons/melee/Melee.ts` (`strike`), using what `ctx.fx` has | Blood on blade and gloves already exists (`viewmodels/blood.ts`). |
| Camera lean and kick at contact | `Melee.ts`, numbers in `src/weapons/data.ts` (`SWORD.chain`) and `melee/data.ts` (`KATANA`) | Today the kick fires at the click. |
| Sparks and bullet halves at the cut point | `src/weapons/Combat.ts` (`deflected`), new small effect in `src/fx/` | The incoming streak ends at the cut point. |
| What teammates see | `src/weapons/melee/show.ts`, `src/weapons/watch.ts`, `src/net/pose.ts` (one flag), `tools/scripts/coop-fx-matrix.mjs` | Section 4. |

Notes to update when built: `docs/notes/viewmodels.md`, `docs/notes/weapons.md` (key 5), `docs/notes/coop.md`.

## 6. Build split

Four jobs. One goes first, then three run side by side on files that do not overlap.

| Job | Who | What | Files it owns |
|---|---|---|---|
| **K1 Groundwork** | Opus, medium | Split the sword's animation out of `sword.ts` into its own files with no change in look. Add the hooks the others need (hit time inside a swing, contact, drag, deflect, blade cut-off), each drivable from the test page. The proof scripts. Check the one-frame flicker. | `sword.ts`, new `swordClip.ts`, `swordGuard.ts`, `swordSmear.ts`, `def.ts`, `rig.ts`, `kit/materials.ts`, the type lines in `melee/data.ts` and `src/weapons/data.ts`, `src/sandbox/viewmodels.ts`, new `tools/scripts/katana-sheets.mjs` and `katana-range.mjs` |
| **N1 Swings** | Neon, high | Every cut in section 3, the drag numbers, the camera numbers, the look of the steel smear. | `swordClip.ts`, `swordSmear.ts`, numbers only in `SWORD.chain` (`src/weapons/data.ts`) and the `KATANA` rows (`melee/data.ts`) |
| **N2 Guard and deflect** | Neon, high | The stance, the raise, the snap cuts, the parry, the deflect fan and glint (using the smear file, not editing it). | `swordGuard.ts` |
| **K2 Game side** | Opus, high | Wire the game to the hooks: hit time, contact and drag, camera at contact, blood along the cut, the cut point, sparks and bullet halves, the blade cut-off for stab, flurry and cleave, and everything teammates see. | `Melee.ts`, `Combat.ts`, `melee/show.ts`, new `melee/deflect.ts` and test, `src/fx/` (one new effect), `watch.ts`, `src/net/pose.ts`, `core/gameplay.ts` (types), `coop-fx-matrix.mjs` |

Order: K1, then N1, N2 and K2 together (three builders, the limit). Then the main agent merges, takes the "after" videos
with the same commands as the "before" ones, and looks.

Second look by another agent: only K2 (co-op). One pass on its diff by ChatGPT/Codex, at most five findings, with proof.
If it fails with a 400, retry once, then Opus.

Fable: not needed for building. No request.

Fit with the other katana work:

- **Executions** (`katana-exec-plan`; its plan file was not committed yet when this was written): the blade cut-off, the
  smear file and the named positions (rest, guard, each cut's contact) are exported for scenes to use. Scenes should not
  copy them. The blood-shake ending stays theirs.
- **Sounds** (`katana-sound`): the contact table in section 3. K2 does not change sound ids; the sound job's stage 2 moves
  the cues.

## 7. Decisions for the owner

1. **Hits land when the blade arrives, not on the click.** Recommended: yes. 70 ms after the click for swings 1 and 2,
   100 ms for swing 3, 80 ms for the stab, 60 ms for the tornado. Swing lengths, chain rhythm and damage per second do not
   change. Why: with a wind-up and the hit on the click, a man is cut in half while the blade is still over your shoulder,
   and the drag, the blood and the sound cannot line up with the blade. Under 100 ms still feels instant, and the sword
   moves on the click frame. It is one number per swing; set to 0 the animation drops its wind-up and hits on the click as
   today. Default if no answer: build it at 70/70/100 and let the owner feel it.
2. **Blade through bodies** as in section 2. Default: build it.
3. **The guard still needs the stab first.** Holding right click stabs (260 ms), then guards. The owner described it as
   holding the button to guard. Default: no change. If the owner wants the guard at once on a hold, that is a controls
   change (stab on a quick tap only) and a separate small job.

## 8. Finish lines and what each check costs

Costs measured on the dev machine: `tsc` 3 s, the whole test suite 30 s, one motion sheet on the test page 10 to 40 s, one
in-game sheet or video about 1 minute. No bot runs and no `solo-parity`: this is a weapon's animation and effects.

Fixed views, the same for every pass and for before/after (all 1440 by 900; sheets at dpr 2, videos at dpr 1):

- **A. Test page, first person,** `/?sandbox=viewmodels&weapon=sword`, one frame every 16 ms: one sheet each for the chain,
  swing 1, swing 2, swing 3, stab, cleave, tornado, flying slash, flurry, guard with three blocks and a parry, and a
  ten-bullet stream.
- **B. The same chain with the energy blade** (one sheet), to see it still works.
- **C. In the game, Test Range:** the chain on three troopers, the stab into one trooper, the guard under seven shots.
  Sheets and two videos, plus a 4x slow copy of the swings.
- **D. Hands close-up:** five frames (load, contact, end of each cut) cropped to the hands at dpr 2.

| Job | Numbers to hit | Checks and cost |
|---|---|---|
| K1 | Before and after sheets of view A match within 0.5 % of pixels (`tools/diff.mjs`): nothing looks different yet. Each new hook moves the sword on the test page. | `tsc` 3 s; suite 30 s; 11 sheets about 5 min in all (proves the split changed nothing); diff 10 s each |
| N1 | Per cut: load, contact and end times within 16 ms of section 3. Blade turn at least 150 degrees (swing 1), 170 (swing 2), 170 (swing 3). At least 28 degrees between two frames around contact. Blade at contact at least half the screen height long and within 6 % of the crosshair. Gloves under a tenth of the screen. No frame with a missing hand, a stretched arm or no sword. Stab tip within 2 % of the crosshair. | `tsc`; suite; views A, B, D about 6 min; view C about 3 min (proves it in the real game with camera and blood) |
| N2 | Stance: guard within (50 to 58, 76 to 84), tip within (36 to 44, 8 to 16), blade 4 to 9 % left of the crosshair, crosshair clear, hands below 62 %. Raise 140 ms. Snap in one frame. Fan gone in 90 ms (parry 140). Blade back in stance 190 ms after the last bullet. Ten-bullet stream: every snap goes to the other side from the last. | `tsc`; suite; guard and stream sheets of view A about 1 min; the guard part of view C about 1 min |
| K2 | Hit lands at the row's time (a test). Sparks within 10 cm of the cut point. Stab into a trooper hides 0.3 m of blade (0.45 m on a kill) and none when the body is off the blade's line. Teammate's screen shows the guard pose, sparks, halves and hears the deflect. | `tsc`; suite with the new tests; view C about 3 min; the katana rows of `coop-fx-matrix.mjs` (a few minutes; the report says how long). The whole co-op suite (tens of minutes) is **not** run: the change adds one effect kind and one pose flag, and those rows plus the pose tests in the suite cover them. |

After the merge the main agent shows the owner before and after videos side by side, then the owner plays it.
