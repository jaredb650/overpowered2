# Kicks and parkour: the build plan

Written 2026-12-05 on branch `kick-plan`, against **`air-kicks` at `8e1303266`**: part 1 (flying side kick on W, flying
knee on S) and part 2 (one wall kick for a wall run, a climb and a cling, homing or springing off; the leg sweep on
crouch + A/D; the slide tackle) are both in it. Part 2 landed while this was being written; the names, numbers and
tables below are its own (`wallKickL/R`, `legSweepL/R`, `slideTackle`).

This is a plan only. No game code was changed. Every time in it is seconds, every distance metres, every speed m/s.

To print one whole, self-contained brief for a builder (their block, the rules, and every section they need), run
`node tools/kick-brief.mjs <name>` where `<name>` is `P0`, `K1`, `K2`, `K3`, `R1`, `ground`, `air` or `parkour`, and send
the output. `--list` prints the names.

## 1. Decisions

### 1.1 The owner's list (approved, all of it gets built)

All kicks are on F.

1. **Dash kick.** F during or just after a dash: a lunging kick at dash speed. A hit refunds the dash charge.
2. **Vault kick.** F while vaulting cover: a two-foot kick over the cover into whoever is behind it.
3. **Ledge kick.** F while pulling up a ledge: kick a man standing at the edge off it.
4. **Speed = damage.** Kick damage and knockback grow with the player's speed, up to a cap.
5. **Bounce off enemies.** Jump right after a kick lands: spring off his body like a wall jump. Chains across a crowd
   without touching the ground.
6. **Kicks keep your speed.** A landed kick never slows the player.
7. **Hop over a man.** Kick a stunned or kneeling enemy: vault over his head and land behind him.
8. **Kick hits refill movement.** Every landed kick gives back the dash, the double jump and jet fuel.
9. **Boost kick.** Space held on the jump jets, then F: a side kick with the jets driving you hard down the look. Hits
   very hard.
10. **Wall splat.** A man kicked into a wall takes extra damage, staggers, and sticks to the wall for about a second.
11. **Knock-up chain.** A knee or a sweep pops a man into the air; a dive kick or a side kick on a man in the air sends
    him across the room, with a bonus.
12. **Kick dead bodies.** Dead bodies react strongly to every kick.
13. **Body bowling.** A kicked body, dead or alive, that flies into live enemies knocks them down.

14. **Ground knee** (added by the owner on 2026-12-05, after the list above). On the ground, S + F is a **knee**, in
    place of the push-off back kick. It slides the player a little **forward** into the man, cancelling the backpedal,
    and knocks him **up** into the air like the flying knee. It is the set-up: a grounded Sparta kick (W or no key) or a
    roundhouse (A/D) on the man in the air launches him hard, as part of the knock-up chain (11), with its own bonus.

Not wanted: a jet stomp (C already slams), a mid-air grenade volley kick (kicks already punt grenades).

### 1.2 My calls on what was left open

Each is a default, taken because the owner said not to ask. The ones that change how today's game feels are marked **feel**.

| # | Call | Why |
|---|---|---|
| C1 | **feel: every kick's hit lands 0.08 to 0.12 s after the press, not 0.03 to 0.07 s.** The body's lunge still starts on the press. | A kick with no wind-up cannot be seen: today the foot is out before the first frame is drawn. Three frames of knee-up, then the leg fires. One number a move puts it back (`impactAt` in `kickData.ts`). |
| C2 | Executions keep the F key where they have it today: the player standing on the ground with the "[F] Execute" prompt showing. Nothing in this plan takes that press. | Executions are finished, liked work. Their rule already needs the player's state to be plain `ground`, so every dash, air, slide, vault and climb kick is free of them. |
| C3 | **Hop over** has two ways in: (a) the dash kick on a stunned or kneeling man becomes the hop, always, single player included; (b) a run straight at him with W held (9 m/s or more) and F, when no execution is on offer for him (co-op, PvP, zombies, a staggered but healthy soldier). | (a) never fights an execution. (b) keeps a no-dash way in wherever executions are not in play. |
| C4 | The hop does 20 damage to a hostile man and none to a surrendered, cowering or cuffed one. It never knocks him down and never frees or kills a prisoner. | The capture rules stay as designed. The hop is a movement tool; it leaves him stunned with his back to you. |
| C5 | No automatic turn after the hop. The player lands going the way they were going. | A turn the player did not ask for throws the aim. A flick does it. |
| C6 | Speed scale: x1.0 at run speed (12.5) or less, rising in a straight line to **x1.75 at 30 m/s**, flat above. It uses the speed at the press, before the kick's own lurch. Damage and knockback both. | "Bunny-hop into a kick hits hardest", and a kick's own launch cannot max it for free. |
| C7 | "Never slows": after a landed kick the player's flat speed is at least what it was at the press. The up-bounce of the air kicks stays; the backward rebound goes. Three exceptions. The back kick still throws you backward (that is the move), never slower than you were going. For the dash kick the measure is the speed before the dash, and never under 18 (a dash-jump's speed). The ground knee stops the backpedal and steps in, hit or miss: the owner asked for exactly that. | A dash's 26 m/s is a burst nothing keeps. |
| C8 | A landed kick on a **live** enemy refills: +1 dash charge (of 2), the double jump, 1 s of jet fuel (a third of a tank) and the jet's climb, the free air-kick lurch, the "this wall is spent" memory and the slide boost. Once a kick, however many it hits. Dead bodies, walls and grenades refill nothing. | "Whatever exists." Once a kick keeps it from flooding. |
| C9 | Bounce window: jump within **0.25 s** after the hit (a press up to 0.1 s early also counts). Up 10.5, along the keys held, at least 12.5 flat, +2 on top of your speed, capped at 30. It is not the double jump. Any kick opens it. | A wall jump is 9 up; this is a little more so a chain gains height. |
| C10 | Boost kick needs the **Jump Jet** implant, Space held, and at least 0.5 s of fuel. It burns 0.8 s of fuel. It wins over every other air kick while Space is held. Without the implant Space changes nothing. | The owner's wording: "holding Space (jump jets) and pressing F". |
| C11 | Dash kick: only when the dash goes within 60 degrees of the look. A sideways dash + F gives the normal kick for the keys held (roundhouse, tornado), with the dash's speed in its damage. A backward dash on the ground is C21. | A kick you cannot see would be drawn in front of you while the body goes sideways. |
| C12 | Ledge kick has two shapes by where he stands: within 1.4 m of the lip he is hooked off the ledge past you, down the drop; further in (to 2.6 m) he gets a push kick away. | Only a man at the edge can go off it. |
| C13 | Wall splat: the kicked body must reach a wall within 6 m at 7 m/s or more. 30 to 70 extra damage by speed, stuck 1.0 s, then slides down and lies 0.9 s more. Once a throw. | "Extra damage, staggers, sticks for about a second." |
| C14 | Knock-up bonus: an **air** kick on a man who is in the air does x1.5 damage and throws him at 16 m/s or more, flat (callout `JUGGLE`). A **grounded** Sparta kick or roundhouse on a man in the air is the launch of owner item 14: x1.75 damage and 18 m/s or more (callout `LAUNCH`). The sweep (part 2) is given a pop of 7 m/s up so it can start a chain. The slide tackle stays a floor flip. | "Knee or sweep pops a man"; the ground combo gets "its own bonus". |
| C15 | Body bowling: a kicked body moving 7 m/s or more knocks down live men within 1.15 m, once each, at most 4 a throw, for 1.6 s: 25 to 55 damage by speed. The Bellows' numbers, which are already in the game and liked. | One rule for a thrown body, whoever threw it. |
| C16 | Kicking a corpse refills nothing and opens no bounce. It makes a kick sound and throws the body. | Otherwise a floor of bodies is a free dash machine. |
| C17 | In co-op, friends hear your kick and see the dead bodies it throws; they still do **not** see a kicking leg on your character. | Nobody asked for the third-person leg, and it is a job of its own (remote body animation). Flagged, not built. |
| C18 | F during a ground slam (C) does what it does today (an air kick, which ends the slam). No new stomp. | The owner ruled the jet stomp out. |
| C19 | Stomp keeps its animation and timing. Checked: it has a wind-up, a hold, a fast piston, a crush hold and a retract, and it was reworked and approved days ago. | Do not redo liked work. |
| C21 | **The push-off back kick moves to a backward dash + F** (on the ground, a dash more than 120 degrees off the look, during it or within 0.25 s after). It is not dropped. | That input is free: the dash kick only takes dashes within 60 degrees of the look, so nothing fights it. And it is where the move belongs: you are already holding S and leaving, and the kick shoves off whoever is chasing. S + F alone is now the knee. |
| C22 | The ground knee pops a trooper **8.4 m/s up**, lower than the flying knee's 10.6: he tops out 1.1 m up and is at kicking height for about 0.45 s. After a ground knee **hits**, F can be pressed again from 0.12 s after the hit (the knee's recovery is cut short), but only into the Sparta kick or the roundhouse. | The flying knee throws him high to be shot. This one throws him to be kicked: too high and the follow-up passes under him. Without the early second press the man is nearly down before a second kick can land. |
| C23 | The knee steps in 6 m/s for 0.12 s (about 0.6 m), toward a man within 3.2 m if there is one, and stops 1 m short of him. Hit or miss, it leaves the player standing, not sliding back. | "Slides the player a little forward to cancel the backward movement and close the gap." |
| C24 | **The slide tackle no longer slows the slide on a hit** (part 2 kept 0.55 of the speed so the body went on ahead). To keep him ahead instead, his throw goes up from 11.75 to 15 m/s (more with speed, cap 20). | Owner item 6 has no exception for it. |
| C25 | The wall kick loses its 4.5 m/s backward rebound on a hit (part 2), for the same reason. Its up-bounce stays. | Owner item 6. |
| C20 | No new sound files. Every cue is an id already in the catalog. | The brief. |

### 1.3 The picker: every state and key, top row wins

Before the kick is asked at all (`Weapons.meleePress`, unchanged): an execution on offer takes the press (player standing on
the ground, prompt showing); then a fitted bayonet takes it. Everything below is `Kick.start()`.

Read it top down: the first row whose state and keys match is the move. No two rows can both match.

| # | Player state | Keys with F | Move (`KickMove`) | Source |
|---|---|---|---|---|
| 1 | Vaulting cover, or within 0.15 s after | any | **Vault kick** `vaultKick` | `kickVault` |
| 2 | Mantling a ledge, or within 0.2 s after topping out | any | **Ledge kick** `ledgeKick` | `kickLedge` |
| 3 | On a wall: wall running, climbing or clinging | any | Wall kick `wallKickL` / `wallKickR` (as built: homes on a man on the open side of the wall within 8 m, springs off with nobody there) | `wallKick` |
| 4 | In the air, looking steeply down (look y under -0.45) at a floored man within 1.9 m, executions not owning finishers | any | Head stomp `stomp` | `stomp` |
| 5 | Sliding | any | Slide tackle `slideTackle` | `slideTackle` |
| 6a | Dashing, or within 0.25 s after, dash within 60 degrees of the look, **a stunned or kneeling man in the lane** with room to land behind him | any | **Hop over** `hopOver` | `kickHop` |
| 6b | Dashing, or within 0.25 s after, dash within 60 degrees of the look | any | **Dash kick** `dashKick` | `kickDash` |
| 6c | **On the ground**, dashing, or within 0.25 s after, dash **more than 120 degrees off the look** (a backward dash) | any | Push-off back kick `backKick` (moved here, C21) | `kick` |
| 7 | In the air, Jump Jet fitted, **Space held**, 0.5 s of fuel or more | any | **Boost kick** `boostKick` | `kickBoost` |
| 8 | In the air | A or D (also S + A/D; W + A/D when the strafe carries you more sideways than forward) | Tornado `tornadoL` / `tornadoR` | `tornado` |
| 9 | In the air | W | Flying side kick `flyingSideKick` | `sideKick` |
| 10 | In the air | S | Flying knee `flyingKnee` | `flyingKnee` |
| 11 | In the air | none | Dive kick `diveKick` | `diveKick` |
| 12 | On the ground, looking down (look y under -0.15) at a floored man within 3.2 m, executions not owning finishers | any | Head stomp `stomp` | `stomp` |
| 13 | On the ground, crouched (crouch held, not sliding) | A or D | Leg sweep `legSweepL` / `legSweepR` | `legSweep` |
| 14 | On the ground, W held, 9 m/s or more straight at **a stunned or kneeling man** within 3.2 m, room to land | W | **Hop over** `hopOver` | `kickHop` |
| 15 | On the ground | A or D (also S + A/D; W + A/D when the strafe carries you more sideways than forward) | Roundhouse `roundhouseL` / `roundhouseR` | `roundhouse` |
| 16 | On the ground | S, no strafe | **Ground knee** `groundKnee` (owner 14) | `kickKnee` |
| 17 | On the ground | W or none | Sparta kick `kick` | `kick` |

States with no kick: dead, downed and crawling, parked in a seat or the Frame, down on the fists after a big slam, a
cutscene or an execution running, a cooked grenade in the hand (as today).

Notes that close the gaps between rows:

- A sideways dash (between 60 and 120 degrees off the look) is not row 6: it falls to rows 7 to 17 by its keys. So does
  a backward dash in the air (S there is the flying knee).
- Rows 15 and 17 on a man who is in the air are the launch of owner item 14 (3.14). The row does not change, only what
  the hit does.
- For 0.12 s to 0.45 s after a ground knee hits, F is read again early, and only rows 15 and 17 can answer (C22).
- A slam in progress counts as "in the air" (C18).
- Crouched on the ground with W, S or no key uses rows 14 to 17.
- Rows 3, 4, 5 and 13 are as `air-kicks` built them (its order: wall, stomp, slide, air, ground). The new rows go round
  them: vault and mantle first (the body cannot be on a wall or sliding at the same time, so nothing is taken from row
  3 or 5), the dash and the boost after the slide.
- The air stomp of row 4 comes before a dash kick or a boost kick only when the player is looking steeply down at a
  floored man 1.9 m away: an aimed act. Otherwise rows 6 and 7 are reached.
- After any row, the same things happen on a hit (1.4).

### 1.4 What every landed kick does

"Landed" means the kick damaged at least one live enemy. In this order, once a kick, on its first contact:

1. **Speed scale** (C6) is already in the hit: damage and force were multiplied when the kick started.
2. **Knock-up bonus** (C14) if the man was in the air: `JUGGLE` from an air kick, `LAUNCH` from the ground.
3. **Keep speed** (C7): the player's flat speed is set to no less than it was at the press. Each air kick keeps its
   up-bounce. Not the ground knee.
4. **Refill** (C8): `player.refillMoves()`.
5. **Bounce window** (C9): `player.kickContact()` opens 0.25 s in which a jump is a spring-off.
6. The thrown man is **watched in flight** (K2's tracker) for a wall splat (C13) and for bowling (C15).

On every kick, landed or not, at the moment the leg is out: dead bodies and loose limbs in front of it are thrown
(section 3.10), and they are watched in flight too.

## 2. What the code does today

Read on `air-kicks` at `8e1303266` (parts 1 and 2).

- **`src/weapons/melee/Kick.ts`**. `start()` picks the move, `update()` runs it. One constant block a move
  (`KICK`, `STOMP`, `DIVE_KICK`, `FLYING_SIDE_KICK`, `FLYING_KNEE`, `SLIDE_TACKLE`, `LEG_SWEEP`, `ROUNDHOUSE`, `TORNADO`,
  `WALL_KICK`, `BACK_KICK`): `duration`, `impactAt`, `liveEnd`, `cooldown`, reach, damage, force. `scanKick` hits every
  live enemy in the cone and skips the dead. Homing (`steerMagnet`) and the free air lurch (`airKickUsed`, once an airtime). Camera
  kicks, FOV punches and sounds are written inline, move by move. On the first hit `onFirstEnemyContact` bounces the
  player: the dive kick up 7.6 and **back** 5.4, the side kick up 5.2 and back 3.0, the knee keeps 0.3 of the flat speed.
- **Part 2, in the same file:** one **wall kick** for a wall run, a climb and a cling (`onWall()` is checked first in
  `start()`; `findWallTarget`; `player.wallOut(out)` and `player.kickOffWall(velocity, face?)`, which also turns the view
  off a climb; `Weapons.update` lets F through while `player.state === 'climb'`). The **leg sweep** (`legSweepL/R`,
  source `legSweep`, crouched + A/D) and the **slide tackle** (`slideTackle`, source `slideTackle`: one leg driven
  straight ahead along the slide; on a hit the slide keeps 0.55 of its speed). `KickTiming` and five `*_TIMING` exports
  give the animation its phases, where **`chamberEnd` means the moment a hit can land** (it is `impactAt`). The legs of
  those three moves are placeholders in `legs.ts`, by its own note. Probe: `tools/scripts/wall-kicks.mjs`.
- **`src/weapons/viewmodels/legs.ts`**. Two legs of three rigid pieces (thigh 0.44 m, shin 0.43 m, boot).
  `Legs.kick(move, seconds)` starts a kick; `updateKick(move, u)` poses it from `u = time / seconds`, 0 to 1, by an
  if-chain a move, with the points in `LEG_POSES`. A leg is placed by `place(leg, hip, ankle, pole, toe)`: a two-bone
  solve; `pole` says which way the knee points, `toe` which way the toes point. If the ankle is out of reach the hip is
  pulled after it. **Kick poses are in view space** (the legs' root is not turned), the slide and the vault legs are in
  the body's frame (turned against the look's pitch). `kickDip` (0 to 1) tells the rig to drop the gun down and aside.
  There is no impact event: the animation never knows whether the kick hit.
- **`src/player/Player.ts`** (2417 lines), numbers in `tuning.ts` (`MOVE`). Run 12.5. Dash: 2 charges, 26 m/s for 0.12 s,
  leaves 13 (18 if a jump or slide cuts it). Soft cap in the air 24. Double jump 9. Jump Jet (an implant, replaces the
  double jump): 3 s of fuel, Space held burns it. Vault and mantle are scripted paths (the position is set each tick,
  `velocity` still tells the speed and the direction); `mantleProgress`, `mantleTopY`, `vaultProgress` are readable. A
  climb takes the hands away (`arms()` sets `Weapons.occupied`; part 2 lets F through all the same); a vault and a
  mantle do not take them.
  `launch()` replaces the up speed and adds flat speed; it ends a dash, a slide, a wall run, a vault and a mantle.
  `player:vault` and `player:mantle` events drive the hand animations (`moveAnim.ts`).
- **`src/enemies/damage.ts`**. `KICK_SOURCES`, `kickScale(source)`, `KICK_THROW[source]` (away, up, topple),
  `KICK_THROW_MAX` 14 m/s. A kick on a standing man is `spartaKick` (a thrown ragdoll through `knockDown`) or `legSweep`
  (the leg sweep). A kick on a man already down is `hitWhileDown`: one bone impulse, weak. A kill is thrown by
  `ragdoll()` with `RagdollOptions.throw`. `knockFlat(e, dir, speed)` knocks a living man down from outside a hit.
- **`src/gore/index.ts`**. `fling(target, impulse, keep)` throws a whole body as one (a corpse, or a living man gore has
  on the floor). `punt(origin, dir, range, cosHalf, impulse, near, edge, lift)` throws every dead body and loose limb in
  a cone; it skips the living. `carry(target, pull, share, float)` holds a body by a bone for a frame (the Bellows);
  `aloft(char, lie)` stops a held living body getting up. `centerOf(target, out)` gives where a body is.
  `downed(char)` gives `{ standing, led, landed, groundY }`.
- **Body bowling already exists for one gun**: `src/weapons/bellows.ts`, `watchFlight` and `tickFlying` (a thrown body
  knocks down the living it reaches, `BELLOWS.bowl*` in `weapons/data.ts`). It runs on the thrower's screen only.
- **Co-op.** A guest's kick is a claim the host checks (`src/net/authority.ts`); sources that start with `kick` are class
  `body`, the other kick sources are class `other`; both pass. The host's hit goes to every screen as source, bone,
  direction, amount, force and world point (`src/net/world/hitWire.ts`; **the point is where the host's body stood**,
  and a guest's copy of that body can be somewhere else), and each screen runs the same reaction on its own copy (`hits.ts`, `manager.showDamage`). Nothing draws a friend's
  kick: no leg, no sound. Dead bodies are each screen's own.
- **Lists a new kick source must be in**: `damage.ts` `KICK_SOURCES`, `kickScale`, `KICK_THROW`, the shield's `heavy`
  line and `ragdoll()`'s lift; `src/enemies/outpost/chatter/kit.ts` `KICK_SOURCES`; `src/net/world/credit.ts`
  `PLAYER_MADE` and `src/progression/hardware.ts` `MELEE_SRC` (both match any source that **starts with `kick`**, so a
  new source named `kick…` is in them for free); `src/net/world/hitWire.ts` `SOURCES` (optional: a source not in it
  travels as text).

## 3. The mechanics, with numbers and tests

All numbers live in `src/weapons/melee/kickData.ts` (section 4.2). "Test" names the check that holds the number; unless it
says otherwise it is a unit test in `src/weapons/melee/kick.test.ts` or `src/player/movement.test.ts`, run in seconds.

### 3.1 Speed = damage (owner 4)

- `kickSpeedScale(speed) = 1 + 0.75 x clamp((speed - 12.5) / 17.5, 0, 1)`. 12.5 gives 1.0, 21.25 gives 1.375, 30 and
  above give 1.75.
- `speed` is the player's flat speed when F is pressed, before the kick's own lurch or homing. For the dash kick and the
  boost kick it is never less than 26 (they are fast by nature; their base damage is set with that in mind).
- The kick's `damage` and `force` are both multiplied by it, on top of the damage perks that apply today.
- The throw follows the force, so it is the same on every screen: `damage.ts` reads
  `k = clamp(d.force / KICK_BASE_FORCE[source], 1, 1.75)`, multiplies the throw's `away` and `topple` by `k`, and raises
  the throw cap from 14 to `14 + 4 x (k - 1) / 0.75` (18 at full speed; the boost kick's own cap is 20).
- Stomp and hop-over are not scaled.
- **Test:** scale at 8, 12.5, 21.25, 30 and 40 m/s; a Sparta kick at 30 m/s does `35 x 1.75` and carries force
  `190 x 1.75`; `damage.ts` throws a trooper at 1.75 times the 12.5 m/s throw (damage test with a stub gore).

### 3.2 Kicks keep your speed (owner 6)

- At the press the kick stores `carry` = flat speed (C7 for the dash kick: `max(speed before the dash, 18)`).
- On the first contact the flat velocity becomes: direction = the way the player is travelling at contact (the homing
  direction for a homing kick); size = `min(30, max(carry, speed at contact x 0.85))`.
- The up speed on contact stays what each move gives today (dive 7.6, side 5.2, knee 5.6, tornado 5.4, wall 6.8), the
  boost kick 4.0, ground kicks none.
- `bounceBack` is removed from the dive, side and wall kicks. The back kick (now on a backward dash, C21) no longer sets
  5.5 m/s at the press: the dash is its push. On a hit it goes backward at `max(8.5, carry)`, `carry` as the dash kick's.
- The ground knee is outside this rule (C7, 3.14).
- Hit-stop stays as it is alone and does nothing in co-op (unchanged).
- **Test:** for every move and `carry` of 8, 12.5, 20 and 28: land a hit, flat speed after is at least `carry - 0.01`.

### 3.3 Kick hits refill movement (owner 8, and the refund of owner 1)

New `PlayerSystem.refillMoves?(): void` in `Player.ts`, called by `Kick` once a kick on its first contact with a live
enemy:

| What | Change |
|---|---|
| Dash | `dashCharges = min(2, dashCharges + 1)`. With the long dash (Surge Thruster, where charges are fuel) the same: half a tank |
| Double jump | `hasDoubleJump = true` |
| Jet fuel | `jetFuel = min(jetFuelMax, jetFuel + jetFuelMax / 3)`, and `jetBurnT = 0` so the jet climbs again |
| Free air-kick lurch | `airKickUsed = false` (in `Kick`, as the air kicks do today) |
| Spent wall | `hasLastWall = false`: the wall you left can be run again |
| Slide boost | `slideCooldownT = 0` |

- **Test (Player):** spend both dashes and the double jump, burn the jet to 0.5 s, call `refillMoves()`: 1 charge, a
  second air jump works, fuel 1.5 s. **Test (Kick):** one kick through three enemies calls it once; a miss, a corpse, a
  wall and a grenade punt call it zero times.

### 3.4 Bounce off enemies (owner 5)

- New `PlayerSystem.kickContact?(): void`: sets `enemyBounceT = 0.25`.
- In `Player.handleJump`, first: if `enemyBounceT > 0` and a jump is wanted (a fresh press, or the 0.1 s jump buffer),
  `enemyJump()`: up `10.5 x modifiers.jump`; flat direction = the keys held, or the travel direction with no key; flat
  speed = `min(30, max(speed, 12.5) + 2)`; the double jump is kept; `enemyBounceT = 0`; ends a dash;
  `player:jumped { double: false, enemy: true }`. `Kick` hears that event, ends its move (its hit is done) and plays the
  `springOff` leg animation (0.22 s).
- With the Jump Jet, Space still lights the jet after `jetHoldDelay` if held; the press itself is the spring-off.
- **Chain:** kick (hit) → Space → in the air → F (an air kick homes 7 to 9.5 m) → hit → Space. 10.5 up is 0.66 s of air.
- **Test (Player):** after `kickContact()`, a press at 0.2 s gives up speed 10.5 and keeps the double jump; a press at
  0.3 s is the double jump (up 9). **Probe:** three troopers 6 m apart, the bot chains kick and jump across all three and
  `grounded` is never true between the first hit and the last (`KICK=chain`).

### 3.5 Dash kick (owner 1)

| | |
|---|---|
| When | F while `player.dashing`, or within `window` 0.25 s after a dash ended (`Kick.tick` keeps the time since and the dash's direction), and the dash direction is within 60 degrees of the flat look (dot 0.5 or more). Ground or air |
| Lunge | along the dash direction at `max(speed, 26 x modifiers.speed)` for 0.18 s from the press: new `PlayerSystem.kickLunge?(dirX, dirZ, speed, seconds)` re-arms the dash state without spending a charge and without `player:dashed`. About 4.7 m |
| Homing | a live man within 4.5 m and 45 degrees of the dash (dot 0.7): the lunge turns toward him, at most 15 degrees |
| Times | `duration` 0.34, `chamberEnd` 0.05, `impactAt` 0.08, `liveEnd` 0.22, `cooldown` 0.08 |
| Hit | reach 3.0, cone dot 0.3 about the lunge. Base damage 45, force 240; with the dash's own speed scale (1.58 at 26) that is 71 and 379 |
| Throw | `kickScale` 1.3; `KICK_THROW` away 9.5, up 1.8, topple 3.0: flat and far (about 12.4 m/s x speed scale, capped). A `heavy` kick for a Riot shield |
| After | hit: speed per 3.2 with C7 (`max(speed before the dash, 18)`), refill (the dash charge comes back), bounce window. Miss: the lunge ends as a dash ends (13) |
| Hop | if the man in the lane is hoppable (3.8), this is the hop instead |

**Test:** `dashing` true → `dashKick`; 0.2 s after a dash → `dashKick`; 0.3 s after → the normal row; a dash 90 degrees
off the look → the normal row. A hit calls `refillMoves` once. **Test (Player):** `kickLunge(…, 26, 0.18)` on flat ground
covers 4.5 to 4.9 m and spends no charge.

### 3.6 Vault kick (owner 2)

| | |
|---|---|
| When | F while `player.vaulting`, or within 0.15 s after the vault ended |
| Path | the vault is not changed: same path, same speed, same landing |
| Times | `duration` = the rest of the vault + 0.2, at least 0.40; `chamberEnd` 0.05; `impactAt` 0.08; live until the vault's end + 0.12; `cooldown` 0.08 |
| Hit | along the vault's direction (`velocity`, flat): reach 3.2 from the eye, cone dot 0.25, up or down 2.0. Line of sight is tested to his **head**, and not at all inside 2.0 m (he is crouched behind the cover you are crossing) |
| Damage | base 70, force 320, speed scale as 3.1 |
| Throw | `kickScale` 1.5; `KICK_THROW` away 9.0, up 2.6, topple 3.2: flat on his back, sliding away from the cover. `heavy` |
| After | speed is the vault's own; refill; bounce window (a jump pressed on the way over is spent at the vault's end, as today, and is then the spring-off) |

**Test:** `vaulting` true → `vaultKick`; a man 2.5 m ahead whose chest is hidden by a box and whose head is not, is hit;
the player's speed at the vault's end equals the speed it began with.

### 3.7 Ledge kick (owner 3)

| | |
|---|---|
| When | F while `player.mantling`, or within 0.2 s after it ended |
| Reach | a live man standing on the ledge: his feet within 0.6 m of `mantleTopY`, within 2.6 m of the lip along the mantle's direction (`velocity`, flat), cone dot 0.2 |
| Times | `duration` 0.42, `chamberEnd` 0.06, `impactAt` 0.09, live 0.12 s from then, `cooldown` 0.08. The leg cannot reach before the hips are at the lip, so **the press is held**: the move (its clock, its animation, its sound) starts when the mantle is 0.09 s short of `mantleProgress` 0.7, or at once if it is past that. The hit then lands at 0.7 or later |
| At the edge | he is within 1.4 m of the lip: hooked off. Damage 40, force 230, region `shinL`. Throw (K2, `KICK_THROW.kickLedge`): the whole body **back over the lip**: 6.5 m/s against the mantle's direction, 2.5 to the side away from the player's centre, 2.5 up. He falls the drop and takes the fall |
| Further in | 1.4 to 2.6 m: a push kick away from you: the Sparta throw (7.6 away, 2.3 up) x 1.2. `Kick` says which by the strike direction: against the mantle = hooked, along it = pushed |
| After | the mantle finishes as it would; refill; bounce window |

**Test:** `mantling` true → `ledgeKick`; a man 0.8 m in is struck with a direction whose dot with the mantle's is
negative; a man 2 m in, positive; F at `mantleProgress` 0.1 starts nothing until the mantle is 0.09 s short of 0.7, and no
hit lands before 0.7. **Probe:** a trooper at the lip of the
range's 2 m block ends below the ledge (`KICK=ledge`).

### 3.8 Hop over a man (owner 7)

**Who can be hopped** (`ctx.enemies.hoppable?(e)`, K2): alive, a humanoid, not a boss, not a machine, mass 0.5 or less,
not on fire, not carried, not in an execution, and one of: staggered with more than 0.25 s left, dazed, a Riot shield
kicked open, surrendered or cowering (kneeling), cuffed, or getting up off the floor. Not a man lying flat (that is the
stomp's).

**When:** picker row 6a (a dash) or row 14 (a run: W held, flat speed 9 or more, he is within 3.2 m and 35 degrees, dot
0.82). **Room:** a ray from the eye over his head (his head + 0.35) to 1.8 m past him meets no wall, and a ray down at
the landing point (1.6 m past his centre) finds floor within 2.0 m. No room: the normal row.

**The move:** new `PlayerSystem.hopOver?(over: THREE.Vector3, topY: number): boolean` in `Player.ts`, built on the vault's
path code: a scripted arc from where the player is, over `over` (his centre) at feet height
`clamp(his head y + 0.15 - feet y, 1.2, 1.75)`, down to the floor 1.6 m past him, at `max(speed, 13)`. It emits
`player:vault`, so the left hand plants (on his shoulder) exactly as on cover. It ends as a vault ends: speed kept, the
double jump kept, a jump pressed on the way is spent at the end.

**To him** (source `kickHop`, at 0.06 s, the boot's plant): hostile: 20 damage, no speed scale, staggered for at least
0.9 s more, bent forward (`anim.flinch` at the chest, along the player's travel), shoved 2.5 m/s back the way the player
came. He stays on his feet or knees. Surrendered, cowering or cuffed: nothing at all (C4).

**After:** refill (hostile men only), no bounce window (the path is scripted). `duration` = the path + 0.1 (about 0.45),
`cooldown` 0.10.

**Test:** ground + W + 12.5 m/s + a hoppable man 2.5 m ahead → `hopOver`; a wall 1 m behind him → `kick`. **Test
(Player):** the path ends 1.4 to 1.8 m past him at the start speed or more. **Test (damage):** `kickHop` on a surrendered
man changes nothing (health, fate, cuffs).

### 3.9 Boost kick (owner 9)

| | |
|---|---|
| When | in the air, `player.jumpJet`, Space held, `jetFuel` 0.5 s or more (C10) |
| Fuel | 0.8 s burnt at once (new `PlayerSystem.jetBoost?(seconds): boolean`, false when there is under 0.5 s) |
| Drive | along the **3D look** (`player.forward`, pitch included): speed `min(36, max(speed along the look + 12, 30))` for `driveEnd` 0.30 s, gravity off. The jet's flame and loop run at full for the drive (`feedback.ts` reads a `boosting` flag) |
| Homing | a live man within 12 m and 41 degrees (dot 0.75): the drive turns toward him, at most 20 degrees |
| Times | `duration` 0.50, `chamberEnd` 0.06, `impactAt` 0.09, `liveEnd` 0.38, `cooldown` 0.25 |
| Hit | reach 3.3, cone dot 0.3. Base damage 120, force 480, speed scale as 3.1 on the speed at the press (never under 26: at least x1.58, 190 damage). Bosses take the damage; nobody is instakilled by rule |
| Throw | `kickScale` 2.0; `KICK_THROW` away 10.0, up 1.2, topple 3.6; cap 20 m/s. `heavy` |
| After | hit: flat speed `max(carry, 22)`, up 4.0, refill (fuel +1.0 s, so a hit pays the boost back), bounce window. Miss: at 0.30 s the speed drops to `max(carry, 20)` |

**Test:** jet + Space + 1 s of fuel → `boostKick`, with W held too; 0.3 s of fuel → the air row for the keys; speed along
the look is 30 or more at 0.1 s; fuel fell by 0.8.

### 3.10 Kick dead bodies (owner 12)

- At `impactAt` of every kick but the stomp and the hop, once: `ctx.gore.punt(origin, dir, range, 0.64, impulse, 1.0,
  0.7, lift, out)`. `origin` = the eye lowered 0.7 m (hip height; the sweep 1.2 m: the floor);
  `dir` = the kick's strike direction; `range` = the move's reach + 0.4; the cone is 50 degrees each side; anything
  within 1.0 m is thrown whichever way it lies; `impulse` = 80 x the speed below x the speed scale.

| Move | Speed a body is thrown, m/s | Lift |
|---|---|---|
| Sparta, roundhouse (sideways) | 9 | 0.22 |
| Back kick, ledge kick | 8, 7 | 0.22 |
| Slide tackle | 12 | 0.3 |
| Leg sweep (sideways) | 6 | 0.6 (it flips) |
| Dive, tornado, wall kicks, vault kick | 12, 11, 11, 11 | 0.25 |
| Flying side kick, dash kick | 14, 13 | 0.15 |
| Flying knee | 4 | 0.9 (straight up) |
| Boost kick | 17 | 0.12 |

- `punt` gains an optional last argument `out?: CorpseHit[]` (K2, `gore/index.ts`): the whole bodies it threw, at most 8.
  `Kick` hands them to the flight tracker (3.11).
- A kick that threw a body and hit nobody alive plays `kick_hit` at volume 0.8 with `impact_flesh`, and a small blood
  puff at the nearest thrown body. No hit marker, no refill, no bounce (C16).
- **A living man lying on the floor** kicked by any kick but the stomp: today one weak bone impulse. New (K2, in the
  `e.downed` branch of `damage.ts`): once he has landed, `gore.fling(char, dir x mass x speed, 0.2)` with `speed` = the
  table above x 0.7 and the lift added, so he slides and rolls 2 to 4 m. The damage is unchanged.
- **Co-op:** the kicker's screen tells the others with one `melee:fx` of kind `kick` (K3): origin, direction, impulse,
  range, the move. Each screen punts its own dead with the same numbers and plays `kick_swing` at the friend's body.
- **Test (Kick):** every move calls `punt` once with its row's numbers; the stomp and the hop never. **Probe:** a dead
  trooper 1.5 m ahead, Sparta-kicked from a stand, comes to rest 4 m or more away; side-kicked, 8 m or more
  (`KICK=corpse`).

### 3.11 The flight tracker, and body bowling (owner 13)

New file `src/weapons/melee/kickFlight.ts` (K2), class `KickFlight`, owned by `Kick`, 8 slots, no allocation while
running. The Bellows' `watchFlight` / `tickFlying` is the pattern; the Bellows itself is not touched.

- `watch(enemy, dir)`: a live or just-killed man this kick threw. `watchCorpse(hit, dir)`: a dead body `punt` threw.
- `tick(dt)` each frame, for 1.6 s a body: where it is (`gore.centerOf`), its velocity by difference.
- **Bowling:** while it moves 7 m/s or more: every live enemy within 1.15 m of it (and within 1.3 m of its height), not
  itself, not one this flight already struck, at most 4: `ctx.enemies.applyDamage` with source `bodyBowl`, type `crush`,
  amount `min(55, 25 + 2 x (speed - 7))`, force `min(750, 400 + 40 x (speed - 7))`, direction = the flight's, +0.25 up.
  `damage.ts` (K2) treats `bodyBowl` as the Bellows' bowl hit: a real knockdown (`knockFlat` at `speed x 0.6`); bosses
  and machines take the damage and are not knocked. Hit marker `body`, or `kill`.
- It runs on the kicker's screen only (alone, host or guest). A guest's bowl hit is a claim like any other (class
  `other`); the knockdown reaches every screen as the host's hit.
- `bodyBowl` goes in `credit.ts` `PLAYER_MADE` (so the kill is the kicker's). It does **not** start with `kick`, on
  purpose: it is not a kick for the Hydraulic Arm, the chatter or the refill.
- **Test (`kickFlight.test.ts`, stub gore and enemies):** a body passing 0.8 m from a man at 12 m/s strikes him once with
  35 damage; the next frame, nothing; at 5 m/s, nothing; a fifth man is not struck. **Probe:** a trooper side-kicked into
  a file of three, 4 m behind him: two or more of the three are down within 1.5 s (`KICK=bowl`).

### 3.12 Wall splat (owner 10)

Same tracker, each frame a body is watched:

- A ray from where the body was last frame along its motion, as long as the step + 0.55 m, against the world. A splat
  when: it meets a wall (the surface's normal y under 0.35 either way), the body's speed into the wall is 7 m/s or more,
  it has flown 6 m or less since the kick, and this flight has not splatted. Not for the two knees, the sweep or the hop
  (they do not throw flat).
- **Alive:** `applyDamage` with source `wallSplat`, type `crush`, amount `min(70, 30 + 2.5 x (speed - 7))`, force 120,
  direction = into the wall (the wall's normal, negated). `damage.ts` (K2) on a `wallSplat` hit, **on every screen, from
  the hit**: finds its own wall (a ray from the man's chest along the direction, 1.2 m; none found: no stick), and sets
  a hold for 1.0 s: each frame `gore.carry(char, pull, 0.6, 1.0)` drives his chest to the point 0.22 m off the wall at
  the height he hit (spring 95, damping 11, the Bellows' carry numbers), and `gore.aloft(char, 1.0)` keeps him from
  getting up. When it ends, `aloft(char, 0.9)`: he slides down and lies 0.9 s. A kill by the splat, or a man killed while
  stuck, is let go at once and falls as a corpse.
- **Dead** (a corpse, or a man the kick killed): no damage; the tracker itself holds it to the wall the same way for
  1.0 s. This is drawn on the kicker's screen only.
- **Shown:** `fx.bloodHit` at the wall (1.6), `fx.impact` for the wall's surface (1.2), a blood stain on the wall the way
  a body's landing leaves one, `stomp_impact` (pitch 0.8) with `kick_impact`, camera shake 0.25 within 12 m, the callout
  `WALL SPLAT`.
- `wallSplat` goes in `PLAYER_MADE`; like `bodyBowl` it does not start with `kick`.
- **Test (`kickFlight.test.ts`):** the detector with a stub ray: 12 m/s into a wall 0.4 m ahead splats once with 42.5
  damage; 5 m/s does not; a floor (normal y 1) does not; 7 m flown does not. **Test (damage):** a `wallSplat` hit sets the
  hold and calls `gore.carry` each tick for 1.0 s, then `aloft(…, 0.9)`. **Probe:** a trooper 3 m from the range's wall,
  Sparta-kicked at it: one `wallSplat` hit, his chest within 0.5 m of the wall point for 0.9 to 1.1 s, then on the floor
  (`KICK=splat`).

### 3.13 Knock-up chain (owner 11)

- **Poppers:** the flying knee (today: 10.6 m/s up on a trooper), the ground knee (3.14: 8.4 up) and the sweep. K2
  raises the sweep's launch in `DamageModel.legSweep` from 3.4 up to **7.0 up** (3.8 sideways stays): he tops out 0.77 m up after 0.22 s and is down at 0.44 s, still flipping onto his
  back. The slide tackle is not a popper (C14); its throw changes for C24: `KICK_THROW.slideTackle` away 9.4 to 12.0, up
  3.0 to 3.6, its own cap 20, and `SLIDE_TACKLE.hitKeep` goes (K1).
- **"In the air"** (`Kick` and `damage.ts` use the same test): alive, gore has him (`gore.downed(char)` is not null),
  `landed` is false, and his hips (`gore.centerOf`) are 0.35 m or more above where they are when he stands (about 1.0 m
  over `groundY`): `KICK_RULES.airborneRise`.
- **`Kick` (K1):** `findMagnetTarget` no longer skips such a man; it aims at his hips (`gore.centerOf`), lets him be 2 m
  further than the move's homing reach, and prefers him (score -3). `scanKick` uses his hips as the contact point with
  3.0 m of height tolerance. An **air** kick on such a man: damage x1.5 (on top of the speed scale), force x1.3, callout
  `JUGGLE`. A **ground** kick (`kick`, `roundhouse`) on such a man is the launch of 3.14: x1.75, force x1.5, `LAUNCH`.
- **`damage.ts` (K2):** in the `e.downed` branch, a kick with a throwing source (`kick`, `roundhouse`, `tornado`,
  `diveKick`, `sideKick`, `wallKick`, `kickDash`, `kickVault`, `kickBoost`) on a man in the air:
  `gore.fling(char, v x mass, 0.1)` with `v` = the strike direction, flat, x `max(16, the move's normal throw)` x the
  force ratio of 3.1, + 3.0 up, capped at 20; `gore.aloft(char, 1.2)`. A flying knee or a ground knee on a man in the air
  pops him again (its own up speed). The two ground sources have a higher floor: 3.14.
- The thrown man is watched by the tracker like any other: a juggle into a wall splats, a juggle into a crowd bowls.
- **Test (damage):** a `sideKick` hit on a downed man with `landed` false and hips 1 m up calls `fling` with a flat speed
  of 16 or more; the same hit on a landed man does not. **Test (Kick):** such a man 9 m away is homed on by the dive kick
  (reach 7.2 + 2) and the hit carries x1.5. **Probe:** flying knee, then side kick: his body comes to rest 12 m or more from
  where he stood (`KICK=juggle`).

### 3.14 Ground knee, and the launch that follows it (owner 14)

**The knee** (`groundKnee`, source `kickKnee`, picker row 16):

| | |
|---|---|
| When | on the ground, S held, no A or D (S + A/D stays the roundhouse, as today) |
| Step in | at the press the backward speed is thrown away and the player goes **forward** along the flat look at 6 m/s for 0.12 s (about 0.6 m), through `kickLunge(dirX, dirZ, 6, 0.12, 0)`: the last argument is the speed left when it ends, 0 here. With a live man within 3.2 m and 66 degrees (dot 0.4) the step goes toward him at up to 7 m/s and stops 1.05 m short. The player stays on the ground: no hop |
| Times | `duration` 0.36, `chamberEnd` 0.04, `impactAt` 0.09, `liveEnd` 0.18, `cooldown` 0.08 |
| Hit | reach 2.2, cone dot 0.3, the flying knee's shape. Base damage 50, force 260, speed scale as 3.1 (a backpedal is 12.5 at most: x1.0) |
| Throw | strike direction 0.3 along the look and 1 up, as the flying knee. `kickScale` 1.4; `KICK_THROW.kickKnee` away 0.6, up 6.0, topple 0.6: a trooper leaves the floor at **8.4 m/s up**, tops out 1.1 m up after 0.26 s and lands after 0.53 s. Not a `heavy` kick for a shield, but it opens one like any kick |
| After | refill and bounce window as any landed kick. Speed: none kept, the player stands where the step ended (C7's exception) |
| Early second press | from 0.12 s after the knee's hit (0.21 s after its press), F is read again and the knee's recovery is cut, cooldown skipped, **only if the keys give the Sparta kick or the roundhouse**. Open until 0.45 s after the hit; then the normal cooldown rules |

**The launch** (the follow-up; picker rows 15 and 17, unchanged):

- A grounded Sparta kick or roundhouse whose target is "in the air" (3.13's test) aims at his hips, wherever they are
  (`scanKick` already takes the height; the leg's thrust line follows through `KickFrame.aim`, section 6.4).
- Damage **x1.75** (on top of the speed scale), force x1.5, callout `LAUNCH`.
- Throw (`damage.ts`, K2, in the `e.downed` branch, sources `kick` and `roundhouse`, man in the air):
  `gore.fling(char, v x mass, 0.1)`, capped at 20, `gore.aloft(char, 1.2)`:

| Follow-up | `v` |
|---|---|
| Sparta (`kick`) | the hit's direction, flat, at 18 m/s x the force ratio of 3.1 (so 18 from a stand, 20 at the cap), + 3.0 up: straight away from you, across the room |
| Roundhouse (`roundhouse`) | the hit's direction (82 % sideways the way the kick went, 18 % along the look), flat, at 16 m/s x the force ratio, + 4.0 up: spinning off to the side |

- The launched man is watched in flight like any other: a wall within 6 m splats him (3.12), men in his way go down
  (3.11).
- Timing the builder can count on: knee hit at 0.09 s; second press from 0.21 s; a Sparta lands 0.09 s after its press,
  a roundhouse 0.11 s; so the earliest launch is 0.21 s after the pop, when a trooper is about 1.0 m up, and the latest
  that still finds him 0.35 m up is 0.48 s after the pop.

**The old push-off back kick** is kept and moved (C21): picker row 6c, a backward dash on the ground + F. Same strike
(base damage 40, force 210, reach 2.65), now with the dash's speed scale (x1.58 at 26 m/s: 63 damage); it no longer sets
its own 5.5 m/s push at the press.

**Test (Kick):** ground + S → `groundKnee`; ground + S + D → `roundhouseR`; a backward dash on the ground + F →
`backKick`; a backward dash in the air + S → `flyingKnee`. The knee's strike direction has y of 0.9 or more. After a knee
hit, `canStart` is true at 0.13 s with W held or no key or A/D held, and false with only S held. A Sparta hit on a man in
the air carries x1.75. **Test (Player):** backpedalling at 12.5, `kickLunge(…, 6, 0.12, 0)`: the player ends 0.5 to 0.8 m
**ahead** of where F was pressed and at rest. **Test (damage):** `kickKnee` on a standing trooper launches him with an up
speed of 8.0 to 8.8 and a flat speed under 1.5; `kick` on a man in the air calls `fling` with a flat speed of 18 or more;
`roundhouse` 16 or more, at least 80 % of it sideways. **Probe:** `KICK=knee-sparta`: his body comes to rest 10 m or more
down the look from where he stood. `KICK=knee-round`: 7 m or more to the side.

### 3.15 Phase times of every move

`chamberEnd` is new: the moment the wind-up is complete. The leg holds one frame, then fires, and is fully out at
`impactAt`. Today's values (`air-kicks` at `8e1303266`) in brackets where C1 moves them. Part 2's `KickTiming` used
the name `chamberEnd` for the hit time; P0 replaces it with `timesOf()`, and from then on `chamberEnd` means only this.

| Move | `duration` | `chamberEnd` | `impactAt` | `liveEnd` | `cooldown` |
|---|---|---|---|---|---|
| `kick` (Sparta) | 0.32 (0.28) | 0.05 | 0.09 (0.04) | 0.17 (0.14) | 0.07 |
| `backKick` (on a backward dash) | 0.32 (0.28) | 0.05 | 0.09 (0.04) | 0.17 (0.14) | 0.07 |
| `groundKnee` | 0.36 | 0.04 | 0.09 | 0.18 | 0.08; an early second press from 0.21 after a hit |
| `roundhouseL/R` | 0.34 (0.30) | 0.07 | 0.11 (0.05) | 0.19 (0.16) | 0.07 |
| `stomp` | 0.42 | 0.10 | 0.14 | none | 0.08 |
| `slideTackle` | 0.36 | 0.04 | 0.08 (0.06) | 0.26 | 0.08 |
| `legSweepL/R` | 0.44 (0.42) | 0.07 | 0.11 (0.08) | 0.28 (0.26) | 0.10 |
| `hopOver` | path + 0.10 | none | 0.06 (the plant) | none | 0.10 |
| `diveKick` | 0.44 (0.42) | 0.05 | 0.08 (0.03) | 0.34 (0.32) | 0.08 |
| `flyingSideKick` | 0.48 | 0.06 | 0.10 (0.06) | 0.38 (0.36); `holdEnd` 0.34 | 0.10 |
| `flyingKnee` | 0.38 | 0.04 | 0.08 (0.05) | 0.26 (0.24) | 0.08 |
| `tornadoL/R` | 0.46 (0.44) | 0.09 | 0.12 (0.07) | 0.30 (0.28) | 0.10 |
| `boostKick` | 0.50 | 0.06 | 0.09 | 0.38; `driveEnd` 0.30 | 0.25 |
| `springOff` (animation only) | 0.22 | none | none | none | none |
| `wallKickL/R` (run, climb or cling) | 0.48 (0.46) | 0.06 | 0.09 (0.05) | 0.40 (0.38) | 0.08 |
| `dashKick` | 0.34 | 0.05 | 0.08 | 0.22 | 0.08 |
| `vaultKick` | rest of the vault + 0.2, 0.40 or more | 0.05 | 0.08 | vault end + 0.12 | 0.08 |
| `ledgeKick` (its clock starts late, 3.7) | 0.42 | 0.06 | 0.09 | `impactAt` + 0.12 | 0.08 |

**Test:** for every move that has them, `0 < chamberEnd < impactAt < liveEnd <= duration` and `impactAt - chamberEnd` is
0.03 to 0.05.

## 4. Code pieces and the contracts between them

Five code pieces and three animation pieces (section 8). No two pieces own the same file at the same time.

### 4.1 Names (the contract everybody shares)

**`KickMove` after this job** (`src/core/gameplay.ts`): today's fifteen (`kick`, `stomp`, `diveKick`, `flyingSideKick`,
`flyingKnee`, `slideTackle`, `legSweepL`, `legSweepR`, `roundhouseL`, `roundhouseR`, `tornadoL`, `tornadoR`,
`wallKickL`, `wallKickR`, `backKick`) and seven new: `dashKick`, `vaultKick`, `ledgeKick`,
`boostKick`, `hopOver`, `groundKnee`, `springOff`.

**New damage sources:**

| Source | From | A kick? | Must be added to |
|---|---|---|---|
| `kickDash`, `kickVault`, `kickLedge`, `kickBoost` | the four new kicks | yes | `damage.ts` `KICK_SOURCES`, `kickScale`, `KICK_THROW`, the shield's `heavy` line (not `kickLedge`), `ragdoll()`'s lift; `chatter/kit.ts` `KICK_SOURCES`. Free in `credit.ts` and `hardware.ts` (they start with `kick`) |
| `kickKnee` | the ground knee | yes | the same lists; `KICK_THROW.kickKnee` (3.14); the knee's up-tilted chest impulse, as `flyingKnee` has; not the `heavy` line |
| `kickHop` | the hop's plant | yes, but it throws nobody | `damage.ts`: its own branch before the kick branch (3.8). Not in the chatter's list |
| `wallSplat` | a body meeting a wall | no | `credit.ts` `PLAYER_MADE`; `damage.ts` (the hold) |
| `bodyBowl` | a flying body meeting a man | no | `credit.ts` `PLAYER_MADE`; `damage.ts` (a knockdown) |

All eight are appended, in this order, at the **end** of `hitWire.ts` `SOURCES` (K3). Never in the middle.

### 4.2 P0: the prep step (Opus, medium). Runs first, alone

Makes the files the others will own, with today's behaviour unchanged: after P0 the game plays and looks exactly as on
its base, and every test passes.

1. **`src/weapons/melee/kickData.ts`** (new): every kick constant block moved out of `Kick.ts` unchanged (`Kick.ts`
   re-exports them, so `authority.ts` and the tests still import from `Kick`), plus: blocks for the new moves with this
   plan's numbers (`DASH_KICK`, `VAULT_KICK`, `LEDGE_KICK`, `BOOST_KICK`, `HOP_OVER`, `GROUND_KNEE`, `SPRING_OFF`), `chamberEnd` on
   every block (3.15, but `impactAt`, `liveEnd` and `duration` of today's moves stay at **today's** values in P0: K1
   moves them), `KICK_SOURCE_OF: Record<KickMove, string>`, `KICK_BASE_FORCE: Record<source, number>`,
   `kickSpeedScale()`, `KICK_RULES` (the numbers of C6 to C16), and `timesOf(move)` returning
   `{ duration, chamberEnd, impactAt, liveEnd }`, which replaces part 2's `KickTiming` and its five `*_TIMING` exports
   (their users in `legs.ts` move to it). Numbers only: no three.js, no imports from the game.
2. **`src/core/gameplay.ts`, `src/core/contracts.ts`**: every type this plan needs, all optional, so nothing else has to
   touch these files again: the seven `KickMove` members; `ViewmodelRig.kick?` gains a third argument `variant?: number`; `kickHit?(strength: number): void` and
   `kickAim?(metres: number): void` are new;
   `PlayerSystem.refillMoves?()`, `kickContact?()`, `kickLunge?(dirX, dirZ, speed, seconds, exit?)`,
   `hopOver?(over, topY): boolean`, `jetBoost?(seconds): boolean`, `readonly jumpJet?`, `readonly jetFuel?`,
   `readonly mantleProgress?`, `readonly mantleTopY?`, `readonly vaultProgress?`, `readonly climbing?`,
   `readonly clinging?`; `'player:jumped'` gains `enemy?: boolean`; `MeleeFx['kind']` gains `'kick'`;
   `GoreSystem.punt` gains `out?: CorpseHit[]`; the enemies' system gains `hoppable?(e: EnemyInstance): boolean`.
3. **`src/weapons/viewmodels/kicks/`** (new folder), today's poses **moved, not changed**:
   - `types.ts`: `LegPose { hip, ankle, pole, toe: THREE.Vector3; visible: boolean }`;
     `KickFrame { t, u, duration, hitT, time, variant, aim }` (`t` seconds since the kick began; `hitT` seconds since
     `kickHit()` was called, -1 before; `time` a running clock for shudders; `variant` the shape of a move that has more
     than one: the ledge kick's hook (0) or push (1); the wall kick from a run with a target (0), from a run with none
     (1), from a climb or cling with a target (2), from a climb or cling with none (3); `aim` how far above or
     below the usual line the target is at full reach, metres, -0.35 to 0.45, 0 with no target: `Kick` sets it through
     `ViewmodelRig.kickAim?(metres)`);
     `KickOut { L: LegPose; R: LegPose; dip: number }`; `KickAnim = (f: KickFrame, out: KickOut) => void`;
     `Cue { at: number | 'hit' | 'kill' | 'miss'; cam?: [pitch, yaw, roll]; fov?: [degrees, seconds]; shake?: number; sound?: [id, volume, pitch] }`;
     `KickDef { anim: KickAnim; space: 'view' | 'body'; cues: readonly Cue[]; law: LawSpec }`.
   - `solve.ts`: the two-bone solve as a pure function (`kneeOf(hip, ankle, pole, out)`), used by `legs.ts` and the
     measurements.
   - `ground.ts`, `air.ts`, `parkour.ts`: one `KickDef` a move, each exporting `DEFS` and `DONE: KickMove[]` (empty at
     first). Which move is in which file: section 8.1. New moves start as a copy of the nearest old one (`dashKick` and
     `ledgeKick` = `kick`; `vaultKick` = `diveKick`; `boostKick` = `flyingSideKick`; `groundKnee` = `flyingKnee`;
     `hopOver` and `springOff` = legs hidden) so the game runs.
   - `index.ts`: `KICK_DEFS: Record<KickMove, KickDef>` from the three. **No mesh, no `Kit`, no rig imports** anywhere
     in this folder but in `legs.ts`'s own use of it: `Kick.ts` imports the cues from here and its tests must load.
   - `metrics.ts` and `laws.test.ts`: section 5.2.
4. **`src/weapons/viewmodels/legs.ts`**: keeps the meshes, `place()`, the slide and the vault legs. `updateKick` becomes:
   build the `KickFrame`, call `KICK_DEFS[move].anim`, turn the root against the pitch when `space` is `body`, place both
   legs, take `dip`. New `hit(strength)` stamps `hitT`. `rig.ts`: `kickHit()` passes to it (two lines).
5. **`Kick.ts`**: a cue player. `start` and the first hit, a kill and a miss (the live window closing with no hit) play
   `KICK_DEFS[move].cues` through `ctx.camera` and `ctx.audio`; the inline `camera.kick`, `fovPunch`, `feel.shake` and
   `audio.play('kick_swing' | 'kick_hit' …)` calls of each move are **moved into that move's `cues`** with the same
   numbers. Sounds that depend on what was hit (a machine's clang, a shield) stay in `Kick.ts`. On the first hit it calls
   `ctx.viewmodel.kickHit?.(1)`.
6. **`tools/scripts/kick-sheet.mjs`** (new): the trigger for `tools/sheet.mjs` on `/?sandbox=viewmodels&engine=1`:
   `KICK=<move>` plays it at its real length, `KICK_SLOW=4` at four times the length, `KICK_HIT=0` leaves the hit out,
   else `kickHit(1)` is called at the move's `impactAt`; the move's cues are played on the sandbox camera. Section 8.3.
7. Notes: `docs/notes/viewmodels.md` (where kick poses now live) and `docs/notes/weapons.md` (the cue table).

Files: the ones named above, and nothing else. Finish line: 4.8.

### 4.3 K1: the player's side (Opus, high). Owner items 1 to 9 and 14, and its half of 11 and 12

Files it owns: `src/weapons/melee/Kick.ts`, `src/weapons/melee/kickData.ts`, `src/weapons/melee/kick.test.ts`,
`src/weapons/melee/show.ts` (one new method, `kick()`, that emits the `melee:fx` of 3.10), `src/player/Player.ts`,
`src/player/tuning.ts`, `src/player/feedback.ts` (the boost's flame), `src/player/movement.test.ts`,
`src/player/moveAnim.ts` only if the hop's hand needs it, `src/weapons/Weapons.ts` (only the F-key hooks: the early
second press of 3.14, and letting F through during a mantle if the hands turn out to be taken there, as part 2 did for
the climb), `tools/scripts/kick-parkour.mjs` (new, the probe of 4.8, built on part 2's `wall-kicks.mjs`),
and its parts of `docs/notes/weapons.md` and `docs/notes/player.md`.

Builds: the picker of 1.3; C1's new times (3.15); 3.1 to 3.9; the `punt` call of 3.10; the homing and x1.5 of 3.13; the
ground knee, its early second press and the x1.75 of 3.14; the back kick's move to row 6c; the
calls into K2's tracker (`this.flight.watch(...)`, `watchCorpse(...)`, `tick(dt)`): against the interface below, with a
stub until K2 merges.

```ts
// src/weapons/melee/kickFlight.ts: K2 writes it; K1 codes against this.
export class KickFlight {
  constructor(ctx: Ctx);
  /** A live or just-killed man this kick threw, and the way it threw him. */
  watch(enemy: EnemyInstance, dir: THREE.Vector3, move: KickMove): void;
  /** A dead body `gore.punt` threw. */
  watchCorpse(hit: CorpseHit, dir: THREE.Vector3, move: KickMove): void;
  tick(dt: number): void;
  reset(): void;
}
```

### 4.4 K2: the enemy and body side (Opus, high). Owner items 10 to 13, the throws of 14, and the hop's target. One second-agent review

Files it owns: `src/weapons/melee/kickFlight.ts` and `kickFlight.test.ts` (new), `src/enemies/damage.ts` and its test
file, `src/gore/index.ts` (`punt`'s `out`; nothing else unless a probe proves a gap, then `NEED:` first),
`src/enemies/outpost/chatter/kit.ts`, `src/net/world/credit.ts` (one line), the enemies' manager file that gets
`hoppable()`, and its parts of `docs/notes/gore.md` and `docs/notes/enemies.md`.

Builds: 3.11, 3.12, 3.13's damage side, 3.10's living-man-on-the-floor throw and `punt`'s `out`, 3.1's throw by force
ratio, the new sources in every `damage.ts` list (4.1), `kickHop` (3.8), `KICK_THROW.kickLedge` (3.7),
`KICK_THROW.kickKnee` and the two launch throws (3.14), `hoppable()`.

This piece changes how bodies are handed between the damage model and gore, on every screen. It gets **one review pass
by a different agent** (Sol; Opus if Sol fails twice with a 400): "report only problems that block the work; at most 5;
proof for each".

### 4.5 K3: co-op (Opus, high). After K1 and K2 are merged. One second-agent review

Files it owns: `src/net/world/remoteFire.ts`, `src/weapons/watch.ts`, `src/net/world/hitWire.ts`,
`tools/scripts/coop-fx-matrix.mjs`, `tools/scripts/coop-kicks.mjs` (new), one line in `tools/scripts/coop-all.mjs`
(`PROOFS`), `docs/notes/coop.md`.

Builds: the `melee:fx` kind `kick` on the wire and its drawing on a friend's screen (their own dead punted with the same
numbers, `kick_swing` and, if something was thrown, `kick_hit` heard from the friend's body); the eight sources appended
to `SOURCES`; a matrix case; and the proof below.

### 4.6 Who owns which file

| File | P0 | then |
|---|---|---|
| `src/core/gameplay.ts`, `src/core/contracts.ts` | adds every type | nobody (a need is a `NEED:` line to the main agent) |
| `src/weapons/melee/kickData.ts` | creates | K1 (others read) |
| `src/weapons/melee/Kick.ts`, `kick.test.ts`, `show.ts` | cue player | K1 |
| `src/player/*`, the F-key hooks in `src/weapons/Weapons.ts` | no | K1 |
| `src/weapons/viewmodels/legs.ts`, `rig.ts` | splits | nobody |
| `src/weapons/viewmodels/kicks/types.ts`, `solve.ts`, `index.ts`, `metrics.ts`, `laws.test.ts` | creates | nobody |
| `src/weapons/viewmodels/kicks/ground.ts` / `air.ts` / `parkour.ts` | creates from today's poses | Neon `ground` / `air` / `parkour` |
| `src/weapons/melee/kickFlight.ts` + test | no | K2 |
| `src/enemies/**`, `src/gore/index.ts`, `src/net/world/credit.ts` | no | K2 |
| `src/net/world/remoteFire.ts`, `hitWire.ts`, `src/weapons/watch.ts`, co-op scripts | no | K3 |
| `tools/scripts/kick-sheet.mjs` | creates | nobody |
| `tools/scripts/kick-parkour.mjs` | no | K1, then R1 |
| `tools/scripts/kick-reel.mjs` | no | R1 |

A change needed in a file a piece does not own: `NEED: <file>: <what>` in its progress file, and it carries on.

### 4.7 Co-op: what travels and what does not

| Thing | How every screen gets it | New on the wire |
|---|---|---|
| A new kick's hit, its speed scale, its throw | the hit event: source and force are on it; every screen's `damage.ts` throws its copy from them | nothing |
| The ground knee's pop, the launch after it | the hit event, as any kick: `kickKnee` throws each copy up; `kick` or `roundhouse` on a copy in the air flings it | nothing |
| Knock-up bonus | the same: each screen sees its own copy in the air. If a guest's copy has landed and the host's has not, the guest sees a floor kick: cosmetic, the damage is the host's | nothing |
| Wall stick (a living man) | the `wallSplat` hit: each screen finds its own wall along the hit's direction and holds its copy 1.0 s | nothing |
| Wall stick (a dead body) | the kicker's screen only | nothing |
| Bowling | runs on the kicker's screen; the knockdown is the host's hit, on every screen | nothing |
| Dead bodies thrown by a kick | `melee:fx` kind `kick` | one event kind (K3) |
| The kick's sound from a friend | the same event | the same |
| A friend's kicking leg | **not drawn** (C17) | no |
| Refill, bounce, keep speed, dash, boost, hop, vault and ledge paths | the kicker's own game; friends see the body move by the pose stream, as today | nothing |
| Hit-stop, slow motion | none of this adds any. Hit-stop already does nothing in co-op | no |

A guest's claims: `kickDash`, `kickVault`, `kickLedge`, `kickBoost`, `kickKnee`, `kickHop` are class `body`; `wallSplat` and
`bodyBowl` are class `other`. Both pass today with no change to `authority.ts`. K3 proves it in a browser.

### 4.8 Finish lines, with what each check costs

Costs: `npx tsc --noEmit` about 3 s. One test file 1 to 3 s. The whole suite (`npx vitest run --testTimeout=60000`) about
30 s. A `shot.mjs` picture or a `sheet.mjs` strip 1 to 2 min. A video about 2 min. `solo-parity` and the whole co-op
suite are **not** run for this job (20 to 40 minutes each, and every scenario with a kick in it is expected to change).

**P0**

| Check | Cost | Proves |
|---|---|---|
| `tsc`, whole suite | 35 s | nothing broke; the contracts compile |
| `laws.test.ts` runs, every row `todo` | 1 s | the measuring works on today's poses |
| Before/after of four kicks: `kick-sheet.mjs` with `KICK=kick`, `diveKick`, `tornadoL`, `stomp` on the base and on P0, `tools/diff.mjs --max 0.5` | 4 x 2 strips, about 14 min | the move of the poses changed no pixel that matters. Over 5 minutes because it is the only proof the split is clean; run once |
| `air-kicks.mjs` with `AIRKICK=side` once | 2 min | cues play in the game: the side kick still punches the view and sounds |

**K1**

| Check | Cost | Proves |
|---|---|---|
| `tsc`, whole suite, every "Test" of 3.1 to 3.9, 3.10 (Kick), 3.13 (Kick), 3.14 (Kick, Player), 3.15 | 35 s | the rules and numbers |
| A picker test: one case a row of 1.3, and one for each note under it | in the suite | no two rows fight |
| `kick-parkour.mjs` (Test Range, live troopers, AI off), one strip each with numbers printed: `KICK=dash`, `vault`, `ledge`, `hop`, `boost`, `chain`, `knee`, `backdash` | 8 x 2 min | each new move works in the real game: the man is hit, the player ends where and as fast as the plan says |
| The same script, `KICK=speed`: a Sparta kick at 12.5 and at 28 m/s, the throw distances printed | 2 min | speed = damage is felt, not only computed |

**K2**

| Check | Cost | Proves |
|---|---|---|
| `tsc`, whole suite, every "Test" of 3.8 (damage), 3.11, 3.12, 3.13 (damage), 3.14 (damage) | 35 s | the rules and numbers |
| `kick-parkour.mjs` with `KICK=corpse`, `bowl`, `splat`, `juggle`, `knee-sparta`, `knee-round` (after K1 is merged; before that, the same six driven by a direct `applyDamage` in the script) | 6 x 2 min | bodies do it in the real game |
| A motion sheet of the splat and of the juggle: `--frames 150 --every 16 --pick 12` | 2 x 2 min | it reads: he hits, sticks, slides; he flies across the room |
| The review pass (Sol) on the diff | one agent pass | the gore hand-offs |

**K3**

| Check | Cost | Proves |
|---|---|---|
| `tsc`, whole suite | 35 s | wire tests still pass (`SOURCES` only grew at the end) |
| `coop-fx-matrix.mjs`, its new `kick` case, and a look at the screenshot pair | about 3 min | a friend's kick throws my dead bodies and is heard |
| `coop-kicks.mjs` (new, `coop-kit.mjs` `startParty`, loopback, 2 players, Test Range): the **guest** does a dash kick, a wall splat, a bowl, a juggle and the ground knee into a Sparta kick; printed from both screens: the hit's source, the host's man's health, the man down on both, stuck on both for 0.8 to 1.2 s | about 4 min | a guest's new claims pass, and the stick and the knockdowns happen on the host too |
| The same with the **host** kicking | about 4 min | guests see the host's |
| The review pass (Sol) on the diff | one agent pass | netcode |

The whole co-op suite is left out on purpose (tens of minutes; this job adds one event kind and sources at the end of a
list, which the two proofs above and the wire tests cover).

## 5. The laws of a kick

A kick that breaks one of these looks weak. Each has a number, and `laws.test.ts` measures every one from the animation
itself (5.2), so a builder knows in one second whether a kick obeys them.

### 5.1 The nine laws

1. **Chamber first.** Before the leg goes out, the knee comes up and the foot is drawn in under it, away from the
   target. At the end of the chamber the foot is folded close to the hip (hip to ankle 0.55 m or less) and the knee has
   risen at least 0.25 m. **The knee is on screen** at that moment: the wind-up is something the player sees, not
   something that happens under the picture.
2. **Hold at the top.** The leg is still (the ankle moves under 1 m/s) for 0.012 to 0.05 s at the end of the chamber. One
   frame is enough. None is a blur.
3. **The extension is fast.** From the hold to the leg fully out: 0.02 to 0.05 s (one to three frames). The foot travels
   at least 0.55 m (a thrust) or 0.9 m (a swing). It speeds up into the target: faster in the second half than the
   first. Peak foot speed 14 m/s or more.
4. **The foot leads.** In the second half of the extension the foot is ahead of the knee along the line of the kick by
   0.15 m or more, and the part that strikes (the sole, the heel, the blade of the foot, the instep, the knee pad) faces
   the target within 20 degrees at impact. The knee opens behind the foot. A knee that arrives first and a foot that
   flops after it is a push, not a kick. (For a knee strike, read "knee" for "foot" and "hip" for "knee".)
5. **The impact frame.** The leg is fully out at the move's `impactAt`, within one frame (0.017 s). On a hit (and only
   on a hit) the leg takes the load: the foot is driven back 0.04 to 0.09 m along its own line within 0.035 s. At impact
   the foot is in the middle 70 % of the screen. A miss has no load: the foot overshoots 0.04 m and comes back.
6. **Recoil, or follow through.** A thrust comes back along the line it went out on, to the chamber, within 0.14 s of
   the hit, then drops out of the bottom of the screen. A swing carries on at least 0.30 m past the contact on its own
   arc, slowing, then folds away. Nothing fades, pops or leaves sideways through the picture. The leg is off screen
   below at the end, moving under 4 m/s.
7. **One line, one plane.** A thrust's chamber end, extension and recoil lie on one straight line (the ankle stays
   within 0.06 m of it). A swing's whole arc lies in one plane (within 0.08 m).
8. **The camera, the body and the gun go with it.** A small camera cue against the kick during the chamber, a cue along
   the kick as the extension starts, a cue on the hit. Whenever any part of a leg is in the middle of the screen the gun
   is fully lowered (`dip` 0.9 or more). The gun is lowered and raised, never rolled or twisted by the kick's own
   animation. Per move: pitch 0.08, yaw 0.18, roll 0.20 radians at most; FOV 9 degrees at most.
9. **Nothing through the camera.** No part of a thigh or a shin comes within 0.20 m of the eye, no ankle within 0.26 m.

And one that is not measured but is looked at in every strip: **it must read with no hit-stop**. Co-op has none.

### 5.2 How each is measured

`src/weapons/viewmodels/kicks/metrics.ts` (P0) runs a move's `anim` at 240 steps a second over its whole length, twice
(with `hitT` starting at `impactAt`, and never), solves the knees with `kneeOf`, and returns the numbers below.
`laws.test.ts` checks them for every move in a family's `DONE` list; a move not in `DONE` is a `todo`. Each move's `law`
says what kind it is (`thrust`, `swing`, `knee`, `stomp`, `step`), which leg strikes, and its line or plane.

| Law | Number | Passes when |
|---|---|---|
| 1 | `fold`: hip to ankle at `chamberEnd` | 0.55 m or less |
| 1 | `kneeRise`: knee y at `chamberEnd` minus at the start | 0.25 m or more |
| 1 | `kneeSeen`: the knee is inside the picture at `chamberEnd` (6.1), 0.02 m margin | true |
| 2 | `hold`: time round `chamberEnd` the ankle moves under 1 m/s | 0.012 to 0.05 s |
| 3 | `extendTime`: end of the hold to 96 % of full reach | 0.02 to 0.05 s |
| 3 | `extendPath` | 0.55 m (thrust), 0.9 m (swing) or more |
| 3 | `peakSpeed`; `speedUp`: speed at 90 % of the extension over speed at 50 % | 14 m/s or more; over 1 |
| 4 | `lead`: ankle minus knee along the kick, least value in the second half | 0.15 m or more |
| 4 | `face`: angle between the striking face and the kick's line at impact | 20 degrees or less |
| 5 | `impactError`: time of full reach minus `impactAt` | within 0.017 s |
| 5 | `load`: how far the foot comes back within 0.035 s of a hit; the same on a miss | 0.04 to 0.09 m; 0 |
| 5 | `impactOnScreen`: the ankle within the middle 70 % at impact | true |
| 6 | `recoil` (thrust): ankle to within 0.15 m of the chamber point by hit + 0.14 s | true |
| 6 | `follow` (swing): arc length after contact | 0.30 m or more |
| 6 | `exit`: last step: ankle below the picture, speed under 4 m/s; biggest jump between two steps (a pop) | true; under 0.30 m |
| 7 | `offLine` / `offPlane`: worst distance from the line or plane, chamber end to recoil end | 0.06 / 0.08 m or less |
| 8 | `gunClear`: least `dip` while any leg point is in the middle 40 % x 50 % of the picture | 0.9 or more |
| 8 | cues: one before `chamberEnd`, one at or just after it, one `hit`; the sums of pitch, yaw, roll, FOV | present; within the limits |
| 9 | `clearance`: least distance from the eye to each thigh and shin; to each ankle | 0.20 m; 0.26 m or more |

Kinds that skip rows: a `knee` skips `fold`, `face` is the knee pad's; a `step` (the hop, the spring-off) is held only to
laws 6, 8 and 9; the `stomp` is not in any `DONE` list (it is kept as it is).

## 6. How to read a kick table

Written for a builder who has never seen the game. Read all of it before any table.

### 6.1 View space and the picture

- **View space** is fixed to the screen: `x` right, `y` up, `-z` forward, metres from the eye. `[0.10, -0.20, -0.50]` is
  10 cm right of the middle, 20 cm below it, 50 cm in front of the eye. Every kick is posed in view space (the legs do
  not turn when the player looks up or down), except the slide tackle, which is posed in the body's frame (`space:
  'body'`: the same axes, turned against the look's pitch) so it starts from the slide's own legs with no jump.
- The legs are drawn by the weapon camera: **58 degrees tall**. At 16:10 a point is in the picture when
  `|y| < 0.554 x depth` and `|x| < 0.887 x depth`, where depth is `-z`.

| Depth | Half height | Half width |
|---|---|---|
| 0.4 m | 0.22 | 0.35 |
| 0.5 m | 0.28 | 0.44 |
| 0.7 m | 0.39 | 0.62 |
| 1.0 m | 0.55 | 0.89 |

  So a knee at `[0.15, -0.19, -0.48]` is in the lower middle, a third of the way up from the bottom edge. A foot at
  `[0.22, -0.90, 0.10]` is far below the picture and behind the eye: that is where a leg waits.

### 6.2 The leg

- Thigh 0.44 m, shin 0.43 m. Hip to ankle is 0.857 m at most. Ask for more and the hip is pulled toward the foot, which
  is fine: the hip is never in the picture. A leg is four things each frame: **hip**, **ankle** (points), **pole** (a
  direction: the knee bends toward it) and **toe** (a direction: where the toes point). The knee is worked out.
- The boot: the ankle is its top; the sole is 0.115 m beyond the ankle; toe to heel 0.27 m.
- **Right leg** numbers are given. The left leg is the mirror: flip the sign of every `x`.
- Named points (start values; tune them, keeping the rule beside each):

| Name | Value | What |
|---|---|---|
| `REST` | hip `[0.15, -0.46, 0.14]`, ankle `[0.22, -0.90, 0.10]`, toe `FWD` | waiting, out of the picture |
| `CH` (front chamber) | hip `[0.14, -0.40, -0.10]`, ankle `[0.10, -0.60, -0.38]`, pole `[0, 0.4, -1]` | the knee lands near `[0.15, -0.19, -0.48]`: lower middle of the picture; the shin hangs under it, the foot below the picture |
| `OUT` (front thrust) | hip `[0.12, -0.42, -0.06]`, ankle `[0.02, -0.10, -1.02]`, pole `[0.2, 1, 0.1]` | the sole just under the middle of the picture, a metre out |
| `FWD` | toe `[0, 0.42, -0.90]` | an ordinary foot, toes ahead |
| `UPTOE` | toe `[0, 0.70, -0.70]` | toes pulled up toward the shin (a chambered foot) |
| `SOLE` | toe `[0, 0.94, -0.34]` | toes up: the flat of the sole faces the target |
| `HEEL` | toe `[0, 0.98, -0.20]` | toes up and back: the heel goes in first |
| `BLADE` | toe `[-0.95, -0.12, -0.28]` | toes turned to the left: the outer edge of the right foot goes in first (a side kick) |
| `POINT` | toe = the shin's own direction, leaned 20 % toward the way the foot is moving | toes pointed: the instep or the shin strikes (a roundhouse, a sweep). Never exactly along the shin: the boot cannot be turned then |

### 6.3 The columns

`t` seconds from the press, matching the move's times in section 3.15 · **Kicking leg** what it does and where ·
**Other leg** (most kicks: not drawn) · **Camera** cues: `cam [pitch, yaw, roll]` in radians (pitch + looks up, yaw +
turns left, roll - leans toward the right leg, the signs `Kick.ts` uses today), `fov [degrees, seconds]`, `shake n` ·
**Gun** the `dip`, 0 (in the hands as usual) to 1 (fully lowered) · **Him** what the player sees the target do (the damage
code does it; the animator does not) · **Sound** catalog ids `[id, volume, pitch]`.

Camera cues, sounds and the dip are data in the same file as the pose (`cues` and `KickOut.dip`). A cue `at: 'hit'`
plays when the kick lands, whenever that is; `at: 'miss'` when its live window closes with no hit.

### 6.4 Hits that come late, and targets that are high or low

- **A grounded kick** lands at `impactAt` or not at all. **A flying or lunging kick** (dive, side, knee, tornado, wall,
  climb, dash, vault, boost) is live from `impactAt` to `liveEnd` and lands when the body arrives. So those tables have a
  **flight** row: the leg is out and held, and everything after it is timed from the hit (`f.hitT`, seconds since the
  hit, -1 before it). With no hit by `liveEnd` the leg comes back as on a miss.
- `f.aim` is how far above (+) or below (-) the usual line the target is at full reach, in metres, from -0.35 to 0.45
  (0 with no target). A thrust adds it to the `y` of its `OUT` point, so the foot goes where he is: at a man knocked into
  the air the Sparta kick goes in high. Law 7's line is the one actually used.

### 6.5 Exact and start values

- **Exact:** every time, the order of events, which leg, which part of the foot strikes, the shape (a straight thrust, a
  level arc), every "at impact the foot is…" rule, every cue's moment, every sound id.
- **Start values:** the view-space numbers, cue sizes, volumes and pitches. Tune them inside the three passes; the rule
  written beside a number still holds after tuning.

## 7. The kicks, moment by moment

Every kick the player can do after this job: 22 moves, 19 tables (a left and a right share one). **Kept as it is:** the
head stomp (7.5). Every other kick that exists today was read in `legs.ts` and found to break the laws the same way: the
foot is out 0.04 s after the press with no chamber on screen, and the hit is timed before the leg has arrived (the
roundhouse and the tornado land with the foot still at the edge of the picture; the flying side kick lands 0.08 s before
its leg is out). The wall kick, the leg sweep and the slide tackle are placeholders by part 2's own note. They all get a
table. The slide's and the vault's own legs (not kicks) are kept.

## 7.A The ground family (file `kicks/ground.ts`)

### 7.1 `kick`: the Sparta kick (ground, W or no key)

A front push kick with the right leg, sole first, straight down the middle. Kind `thrust`. Length 0.32 · chamber ends
0.05 · impact 0.09 · live to 0.17.

| t | Kicking leg (right) | Other leg | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.05 | **Chamber.** From `REST` to `CH`, fast at first, easing in. The knee comes straight up into the lower middle of the picture, the knee pad square to the viewer; the shin hangs under it; the foot stays below the picture. Toe `FWD` to `UPTOE`. | not drawn | at 0.00: `cam [+0.012, 0, -0.010]` (the body rocks back a touch) | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 1.0]` at 0.00 |
| 0.05 to 0.06 | **Hold.** Nothing moves. | | | 1 | | |
| 0.06 to 0.09 | **Extension.** The ankle goes from `CH` to `OUT` (+ `aim` on y) in one straight line, slow then fast (position along the line = progress to the power 1.8): 0.81 m in 0.03 s. The hip drives in behind it. Toe to `SOLE` by 0.075: the sole is flat to the target before the leg is half out. The knee is always behind the foot. | | at 0.06: `cam [-0.028, +0.016, -0.024]`, `fov [3.2, 0.12]` | 1 | | |
| 0.09, hit | **Impact.** Leg at full reach, sole square, just under the crosshair. For 0.03 s the ankle is driven back 0.06 m along the line and the knee gives a little. Then it straightens again by 0.13. | | `hit`: `cam [+0.056, 0, +0.036]`, `fov [5.2, 0.16]`, `shake 0.36` | 1 | Thrown straight back off his feet, a full ragdoll: 7.6 m/s away and 2.3 up, more with speed. A Riot shield is kicked wide open. **A man in the air** (after the ground knee): launched across the room, 18 m/s or more (`LAUNCH`). | `hit`: `[kick_hit, 1.0, 1.0]` |
| 0.09, miss | Overshoots 0.04 m past `OUT` for 0.02 s. No load. | | none | 1 | | |
| 0.13 to 0.22 | **Recoil.** Held out until 0.14, then straight back down the same line to `CH` by 0.22, fast then slow. Toe back to `UPTOE`. | | | 1 | | |
| 0.22 to 0.32 | The foot drops from `CH` to `REST`, out of the bottom of the picture. | | | 1 to 0, from 0.20 to 0.32 | | |

- **Reads wrong, avoid:** a boot that is simply there, already out (no knee first); a foot that slides in from the right
  edge; toes pointed at the target (this is a sole kick); a leg that wobbles while it is out; a leg that drifts sideways
  on the way back; the gun still up while the boot is in the middle; the knee pad passing closer than 0.2 m to the eye.

### 7.2 `groundKnee`: the ground knee (ground, S)

The set-up move. The player was backing away; the knee stops that, steps in and drives up under his ribs. He goes
straight up. Right knee. Kind `knee`. Length 0.36 · load ends 0.04 · impact 0.09 · live to 0.18. The leg is placed by the
directions of the thigh and the shin, as the flying knee is, not by the foot.

Directions (start values): hip `[0.16, -0.52, 0.12]`, driving to `[0.12, -0.44, -0.14]`. Thigh (hip to knee): hanging
`[0.02, -1, 0.08]`, loaded `[0.05, -0.96, 0.28]`, drive `[-0.14, 0.30, -0.94]`, peak `[-0.15, 0.55, -0.82]`. Shin (knee
to ankle): hanging `[0, -1, 0.15]`, folded `[0.04, -0.88, 0.47]`. Toe: `FWD` hanging, `[0, -0.75, -0.66]` (pointed down)
when folded.

| t | Kicking leg (right) | Other leg | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.04 | **Load.** The thigh swings back a little (hanging to loaded) as the right foot takes a short step behind: the leg is cocked. Nothing is in the picture yet. The body dips. | not drawn: planted | at 0.00: `cam [-0.015, 0, 0]` (a small duck) | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 1.1]` at 0.00 |
| 0.04 to 0.05 | **Hold.** | | | 1 | | |
| 0.05 to 0.09 | **Drive.** The thigh swings up and forward to `drive`, slow then fast; the shin folds hard back under it (to `folded` by 0.07), so the leg is a tight V. The hip drives forward with it: this is the step into him. The knee pad rises from the bottom edge into the lower middle of the picture, coming **toward the middle, not across it**. | | at 0.05: `cam [+0.045, 0, +0.015]`, `fov [3.5, 0.14]` | 1 | | |
| 0.09, hit | **Impact.** Knee pad at about `[0.0, -0.16, -0.50]` (+ `aim`), facing forward and up. For 0.03 s the knee is knocked back 0.04 m along the thigh. | | `hit`: `cam [+0.05, 0, 0]` (the view tips up after him), `shake 0.45` | 1 | **Popped straight up**: 8.4 m/s, about 1.1 m off the floor, limp, turning slowly, for half a second. He hardly moves away. | `hit`: `[kick_hit, 1.0, 0.94]`, `[hit_punch, 0.9, 0.85]` |
| 0.09, miss | The knee carries on up with no knock-back. | | none | | | |
| 0.12 to 0.18 | **Lift.** The thigh keeps rising to `peak`, slowing: the knee follows him up 0.10 m, as if lifting him. | | | 1 | | |
| 0.18 to 0.36 | The leg unfolds downward and drops out of the bottom: thigh back to hanging, shin to hanging. If F is pressed again (from 0.21 after a hit) this is cut and the next kick starts from `REST`. | | | 1 to 0, from 0.18 to 0.30: **the gun is back early**, so the player can also shoot him in the air | | |

- **Reads wrong, avoid:** a knee that floats up slowly (the drive is 0.04 s); the shin sticking out forward (it must be
  folded back out of sight under the thigh, or it reads as a front kick); the knee crossing the picture sideways; the
  view tipping down; the leg staying up after 0.18.

### 7.3 `backKick`: the push-off back kick (ground, a backward dash)

The player is dashing away from a man who is chasing. A stopping push kick into his hips, lower than the Sparta kick, and
the leg **stays on him and straightens** as it shoves the player away. Right leg, sole first. Kind `thrust`. Length 0.32
· chamber ends 0.05 · impact 0.09 · live to 0.17.

| t | Kicking leg (right) | Other leg | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.05 | **Chamber**, as 7.1 but lower and tighter: ankle to `[0.10, -0.66, -0.34]`, the knee a little lower in the picture than the Sparta's. | not drawn | at 0.00: `cam [+0.016, 0, 0]` | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 1.06]` at 0.00 |
| 0.05 to 0.06 | **Hold.** | | | 1 | | |
| 0.06 to 0.09 | **Extension**, straight line, slow then fast, to `[0.03, -0.22, -0.96]` (+ `aim`): hip height, under the middle. Toe `HEEL`: the heel goes in first. | | at 0.06: `cam [-0.036, +0.012, -0.022]`, `fov [3.8, 0.13]` | 1 | | |
| 0.09, hit | **Impact and shove.** The foot is driven back 0.06 m for 0.03 s, then **pushes out** 0.10 m further than `OUT` over the next 0.06 s as the leg locks straight: he is being shoved off while the player is thrown backward. | | `hit`: `cam [+0.03, 0, 0]`, `fov [4.5, 0.2]` (the world rushes away), `shake 0.36` | 1 | Shoved back off his feet the way he came, 7.6 m/s x the dash's speed scale. The player flies backward. | `hit`: `[kick_hit, 1.0, 1.0]` |
| 0.09, miss | Overshoots 0.04 m, no shove. | | | | | |
| 0.18 to 0.32 | Back down the line to the chamber by 0.24, then dropped to `REST`. | | | 1 to 0, from 0.20 | | |

- **Reads wrong, avoid:** the same picture as the Sparta kick (this one is lower, heel first, and pushes on after the
  hit); the foot leaving him at once on a hit.

### 7.4 `roundhouseL` / `roundhouseR`: the roundhouse (ground, A or D)

`roundhouseL` (A): the kick travels **right to left** and the **right** leg throws it. `roundhouseR` is the mirror with
the left leg. A level whip at rib height; the instep and the lower shin strike. Kind `swing`: its plane is level at
`y = -0.10`, tipped 8 degrees down toward the side it ends on. Length 0.34 · chamber ends 0.07 · impact 0.11 · live to
0.19. Written for `roundhouseL`.

| t | Kicking leg (right) | Other leg | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.07 | **Chamber.** The knee lifts out to the right side, high, the shin folded back behind it: hip to `[0.20, -0.40, -0.06]`, ankle to about `[0.42, -0.44, -0.12]`, pole `[0.7, 0.6, -1]`. **The knee is in the picture at the right edge**, between 60 % and 90 % of the way from the middle to the edge, in the lower third; the foot is hidden behind it. Toe `POINT`. | not drawn | at 0.00: `cam [0, -0.020, +0.015]` (the shoulders wind to the right) | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 1.12]` at 0.00 |
| 0.07 to 0.08 | **Hold.** | | | 1 | | |
| 0.08 to 0.11 | **Whip.** The shin snaps open and the foot flies a level arc round the hip, 0.9 m or more, slow then fast: in at the right edge at about `[0.58, -0.14, -0.62]`, to the contact at `[0.10, -0.10, -1.00]` (+ `aim`) at 0.11. The knee leads the turn for the first third, then the foot passes it. The top of the foot faces left, the way it is going. | | at 0.08: `cam [-0.022, +0.068, -0.082]`, `fov [4.2, 0.14]` | 1 | | |
| 0.11, hit | **Impact** just right of the middle of the picture. The arc slows to a third of its speed for 0.03 s (the leg is going through him), and the foot gives 0.05 m back along the arc. | | `hit`: `cam [+0.03, +0.03, 0]`, `fov [5.2, 0.16]`, `shake 0.42` | 1 | Whipped off his feet **sideways**, to the left. **A man in the air** (after the ground knee): spun away to the side at 16 m/s or more (`LAUNCH`). | `hit`: `[kick_hit, 1.0, 1.0]` |
| 0.11, miss | No slowing: straight into the follow-through. | | | | | |
| 0.14 to 0.20 | **Follow-through.** On along the same arc to about `[-0.50, -0.18, -0.70]`, slowing all the way. | | | 1 | | |
| 0.20 to 0.34 | The knee folds and the foot drops out of the bottom left: to `[-0.22, -0.90, 0.10]`. | | | 1 to 0, from 0.22 | | |

- **Reads wrong, avoid:** a straight line across the picture (it is an arc: nearest the edges, furthest at the middle);
  the foot arriving sole first; the hit landing while the foot is still at the edge; a stop dead at the contact (it goes
  through); the leg rising and falling during the whip (one plane).
- The player steps 4.2 m/s sideways and 2.0 forward at the press (the game does it); the camera cue at 0.08 is the turn of
  the hips, not that step.

### 7.5 `stomp`: the head stomp. **Kept.**

Not rebuilt (C19). For reference only: knee up over 0.10 s to a high chamber over his head, a 0.025 s coil, a 0.04 s
piston straight down, the hit at 0.14, a grinding hold to 0.29, the boot peeled off low to the right by 0.42. Its `anim`
is the code that is in `legs.ts` today, moved by P0. It is not in `DONE` and nobody edits it.

### 7.6 `slideTackle`: the slide tackle (sliding)

As part 2 built the move: **one leg driven straight ahead along the slide**, into his thighs and hips, and the slide goes
on. Posed in the **body's frame** (`space: 'body'`), so it starts from the slide's own legs and ends in them with no jump:
left foot ahead at `[-0.15, -0.50, -0.86]`, right foot nearer at `[0.17, -0.44, -0.60]`. The left leg stays as it is. The
right leg strikes, heel first, **rising**: the eye is 0.7 m off the floor and his hips are 0.85 m up, so the boot ends
level with the eye. Kind `thrust`. Length 0.36 · chamber ends 0.04 · impact from 0.08 · live to 0.26.

| t | Kicking leg (right) | Other leg (left) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.04 | **Chamber.** The right knee is pulled back to the chest: the foot comes in from its slide place to `[0.16, -0.36, -0.32]`; the knee rises into the lower middle, between the viewer and the left boot. Toe `UPTOE`. | stays in its slide place, shuddering 4 mm as the floor passes | at 0.00: `cam [+0.015, 0, 0]` | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 0.92]` at 0.00 |
| 0.04 to 0.05 | **Hold.** | | | 1 | | |
| 0.05 to 0.08 | **Extension.** One straight line, slow then fast, forward and up to `[0.04, +0.02, -1.02]` (+ `aim`). Toe `HEEL`. | | at 0.05: `cam [+0.032, +0.020, -0.050]`, `fov [4.8, 0.16]` | 1 | | |
| 0.08 to the hit, or 0.26 | **Flight.** Leg locked out as the slide carries it in. | | | 1 | | |
| hit | **Impact.** Driven back 0.07 m for 0.035 s, then pushes out again as he leaves it; back to the chamber by 0.12 s after. | | `hit`: `cam [+0.03, 0, +0.02]`, `shake 0.44` | 1 | Lifted off his feet and thrown on **ahead** down the slide, 15 m/s or more, low. The slide does not slow. | `hit`: `[kick_hit, 1.0, 0.92]` |
| after, or no hit by 0.26 | The right foot goes back to its slide place by 0.36. It does **not** drop out: the slide goes on. | | | 1 to 0 over the last 0.10 | | |

- **Reads wrong, avoid:** the legs jumping when the kick starts or ends (start and end exactly in the slide's pose);
  both legs moving; a sideways scythe (that was the old move; this is a straight drive); the boot staying at floor
  height.

### 7.7 `legSweepL` / `legSweepR`: the leg sweep (ground, crouched, A or D)

The body is low. One leg goes out nearly straight and sweeps a wide flat arc just over the floor in the key's direction.
It **pops him into the air** (this plan gives it 7 m/s up). `legSweepL` (A): right leg, right to left. Kind `swing`, plane
level at `y = -0.48` (the eye is at crouch height, 0.86 m: that is shin height). Length 0.44 · chamber ends 0.07 · impact
0.11 · live to 0.28. The game shifts the player 2.2 m/s toward the key. Written for `legSweepL`.

| t | Kicking leg (right) | Other leg | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.07 | **Chamber.** The knee goes out low to the right, the foot tucked in: ankle to `[0.50, -0.52, -0.30]`; the knee shows at the bottom right. | not drawn | at 0.00: `cam [-0.040, -0.020, 0]` (the body drops and winds) | 0 to 1 by 0.03 | | `[kick_swing, 1.0, 0.95]` at 0.00 |
| 0.07 to 0.08 | **Hold.** | | | 1 | | |
| 0.08 to 0.11 | **Sweep.** The leg opens almost straight and the foot flies the arc: `[0.62, -0.50, -0.55]`, through `[0.0, -0.48, -0.98]` at 0.11. Toe `POINT`, the instep leading. | | at 0.08: `cam [-0.030, +0.090, -0.060]`, `fov [4.0, 0.14]` | 1 | | `[slide_start, 0.5, 1.2]` at 0.08 (the boot skims the floor) |
| 0.11, hit | **Impact** in the middle, low. Slows to a third for 0.03 s. | | `hit`: `cam [+0.04, 0, 0]` (the view tips up as he rises), `shake 0.40` | 1 | Both legs swept: he leaves the floor, 7 m/s up, turning flat in the air, for 0.4 s. | `hit`: `[kick_hit, 1.0, 0.9]` |
| 0.14 to 0.20 | **Follow-through** to `[-0.62, -0.46, -0.60]`, slowing. | | | 1 | | |
| 0.20 to 0.44 | Folds and leaves by the bottom left by 0.36. | | | 1 to 0, from 0.30 | | |

- **Reads wrong, avoid:** a roundhouse played low (the leg here is straight, and the arc is wider and flatter); the
  foot lifting off the floor line mid-arc.

### 7.8 `hopOver`: the hop (a dash, or a run with W, at a stunned or kneeling man)

Not a strike: a plant and a vault. The game moves the body on an arc over him and the **left hand plants on his shoulder**
(the vault's own hand animation, which the player's code plays). The legs: one boot on him, a push, a tuck over his head,
down. Kind `step`. Length about 0.45 (the path + 0.10) · the plant at 0.06. Times after the plant are shares of the path:
`p` runs 0 at the plant to 1 at the landing.

| t | Legs | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.06 | The **right** foot comes up as a high step: `REST` to `[0.10, -0.52, -0.55]`, sole down and forward, on his chest or shoulder. It enters from the bottom of the picture. | at 0.00: `cam [+0.02, 0, 0]`, `fov [3.0, 0.30]` | 0 to 0.6 by 0.05: lowered, not thrown aside (the right hand keeps it) | | `[kick_swing, 0.8, 1.15]` at 0.00 |
| 0.06, the plant | The boot lands on him and gives 0.04 m. | `cam [-0.02, 0, 0]` | 0.6 | Hostile: he folds forward with a grunt and is shoved half a metre back the way the player came; he stays on his feet or knees. Surrendered, cowering or cuffed: he ducks; nothing else. | `[kick_hit, 0.75, 1.1]`, `[gear_rustle, 0.6, 1.0]` |
| `p` 0 to 0.3 | **Push.** The right leg straightens down and back as the body rises: the foot leaves by the bottom of the picture toward `[0.14, -0.86, -0.20]`. | the path lifts the eye; `cam [-0.05, 0, 0]` at `p` 0.1: the look dips to watch him pass under | 0.6 | He passes under the bottom edge of the picture. | |
| `p` 0.3 to 0.7 | **Tuck.** Both knees up, side by side, at the bottom of the picture (knees near `[±0.16, -0.24, -0.46]`), feet hidden. | | 0.6 | His head goes under the knees. | `[vault_over, 0.8, 1.0]` at `p` 0.3 |
| `p` 0.7 to 1 | Both legs open downward for the landing and leave the picture. | the path lowers the eye; the landing's own dip | 0.6 to 0 | He is behind the player, still stunned, back turned. | the landing's own |

- **Reads wrong, avoid:** hopping with no boot on him; knees or feet passing through his head (the path clears his head
  by 0.15 m; the tuck keeps the legs above it); a hard pitch of the camera; the gun rolling.

## 7.B The air family (file `kicks/air.ts`)

### 7.9 `diveKick`: the dive kick (air, no key)

A two-foot dropkick. Both knees to the chest, both soles out together. Kind `thrust`, both legs (measured on the right).
Length 0.44 · chamber ends 0.05 · impact from 0.08 · live to 0.34.

| t | Legs (both) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.05 | **Chamber.** Both knees snap up: two knee pads side by side at the bottom of the picture (near `[±0.14, -0.20, -0.47]`), shins hanging, feet tucked under and out of sight (ankles `[±0.12, -0.60, -0.36]`). The left runs 0.01 s behind the right. | at 0.00: `cam [+0.020, 0, 0]` (leaning back into it) | 0 to 1 by 0.03 | | `[kick_swing, 1.12, 0.86]` at 0.00 |
| 0.05 to 0.06 | **Hold.** | | 1 | | |
| 0.06 to 0.08 | **Extension.** Both feet drive straight out together, slow then fast, soles first (`SOLE`): right ankle to `[0.14, -0.07, -1.08]`, left to `[-0.14, -0.10, -1.04]` (+ `aim`). | at 0.06: `cam [-0.055, 0, +0.025]`, `fov [6.2, 0.18]` | 1 | | |
| 0.08 to the hit, or 0.34 | **Flight.** Both legs locked out, soles at the target, the body flying behind them. A fine shudder (under 0.012 m), dying away. No sag. | | 1 | | |
| hit | **Impact.** Both feet are driven back 0.07 m for 0.035 s, knees giving. Then the legs **push off**: they straighten hard (0.04 s) as the body is thrown upward, so in the picture the feet drop away down and forward to `[±0.14, -0.50, -0.80]`, and out of the bottom by 0.16 s after the hit. | `hit`: `cam [+0.056, 0, +0.036]`, `fov [6.8, 0.16]`, `shake 0.50` | 1, to 0 from 0.10 after the hit | Blasted flat backward, 11 m/s or more. The player pops up off him and keeps going forward. **A man in the air:** thrown across the room (`JUGGLE`). | `hit`: `[kick_hit, 1.15, 0.86]` |
| no hit by 0.34 | Both knees fold back to the chamber by 0.40 and drop to `REST` by 0.44. | | 1 to 0 | | |

- **Reads wrong, avoid:** feet that appear with no knees first; one leg; legs that droop during the flight; the feet
  staying glued out after a hit.

### 7.10 `flyingSideKick`: the flying side kick (air, W)

One leg, the blade of the right foot first, the body side-on behind it, flying flat and far. Kind `thrust`. Length 0.48 ·
chamber ends 0.06 · impact from 0.10 · live to 0.38. Part 1's points are the start values (`LEG_POSES.sideKick`).

| t | Kicking leg (right) | Other leg (left) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.06 | **Chamber.** The knee comes up **across the body** to the lower middle of the picture (knee near `[0.10, -0.17, -0.46]`), the shin folded, the foot already turned so its outer edge faces the target. Hip `[0.15, -0.46, 0.14]`, pole from `[0.85, 0.45, -0.1]`. Toe `FWD` to `[-0.55, -0.15, -0.82]`. | tucks under the body: glimpsed at the bottom left from 0.04 (foot near `[-0.20, -0.72, -0.20]`) | at 0.00: `cam [+0.010, -0.015, +0.030]` (leaning away) | 0 to 1 by 0.03 | | `[kick_swing, 1.15, 0.8]` at 0.00 |
| 0.06 to 0.075 | **Hold.** | | | 1 | | |
| 0.075 to 0.10 | **Extension.** Straight line, slow then fast, to `[0.06, -0.20, -1.06]` (+ `aim`). The hip turns in behind the leg (to `[0.20, -0.44, 0.02]`), pole to `[0.6, 0.8, 0.1]`. Toe to `BLADE`: toes to the left, the blade of the foot leading. | stays tucked | at 0.075: `cam [-0.030, +0.020, -0.100]`, `fov [8.5, 0.22]` | 1 | | |
| 0.10 to the hit, or 0.38 | **Flight.** Leg locked out through the middle of the picture, a shudder under 0.008 m. | | | 1 | | |
| hit | **Impact.** Driven back 0.08 m for 0.04 s. Then **snapped back** to the chamber by 0.10 s after the hit, and dropped to `REST` by 0.22 s after it. | the tucked leg drops away with it | `hit`: `cam [+0.060, 0, +0.040]`, `fov [6.8, 0.16]`, `shake 0.60` | 1, to 0 from 0.12 after the hit | Thrown flat and far, 15 m/s or more, nearly level. **A man in the air:** `JUGGLE`. | `hit`: `[kick_hit, 1.15, 0.8]`, `[stomp_impact, 0.5, 0.9]` |
| no hit by 0.38 | Back to the chamber by 0.44, `REST` by 0.48. | | | 1 to 0 | | |

- **Reads wrong, avoid:** toes up (that is the dive kick's sole); the leg coming straight from below instead of from a
  knee held across the body; both legs out.

### 7.11 `flyingKnee`: the flying knee (air, S)

Part 1's knee, with a load and an impact. Kind `knee`. Length 0.38 · load ends 0.04 · impact from 0.08 · live to 0.26.
Start values: `LEG_POSES.knee` (hip `[0.16, -0.52, 0.12]` to `[0.12, -0.43, -0.16]`; thigh `[0.02, -1, 0.08]`, drive
`[-0.16, 0.4, -0.9]`, peak `[-0.17, 0.64, -0.8]`; shin folded `[0.04, -0.86, 0.5]`).

| t | Kicking leg (right) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.04 | **Load.** The thigh swings back 15 degrees (to about `[0.05, -0.96, 0.28]`). | at 0.00: `cam [-0.015, 0, 0]` | 0 to 1 by 0.03 | | `[kick_swing, 1.05, 1.08]` at 0.00 |
| 0.04 to 0.05 | **Hold.** | | 1 | | |
| 0.05 to 0.08 | **Drive.** Thigh up and forward to `drive`, slow then fast; shin folded hard back. The knee pad rises into the lower middle. | at 0.05: `cam [+0.050, 0, +0.020]`, `fov [4.5, 0.14]` | 1 | | |
| 0.08 to the hit, or 0.26 | **Rise.** The thigh keeps climbing toward `peak`. | | 1 | | |
| hit | **Impact.** The knee is knocked back 0.04 m for 0.03 s, then drives on up to `peak` over 0.08 s. | `hit`: `cam [+0.050, 0, 0]`, `shake 0.50` | 1 | Thrown straight up, 10.6 m/s: over 3 m. | `hit`: `[kick_hit, 1.0, 0.94]`, `[hit_punch, 0.9, 0.85]` |
| 0.24 to 0.38, or from 0.14 after a hit | The leg drops away below. | | 1 to 0 | | |

- **Reads wrong, avoid:** as 7.2. And: it must not look like the ground knee from a jump; this one rises higher (the
  thigh ends steeper) and the view tips up more.

### 7.12 `tornadoL` / `tornadoR`: the tornado kick (air, A or D)

A spinning whip, higher and wider than the roundhouse. `tornadoL` (A): travels right to left, the **right** leg strikes;
the **left** knee flashes first as the body turns. Kind `swing`, plane level at `y = +0.02` at the middle (head height),
tipped 10 degrees down toward the side it ends on. Length 0.46 · chamber ends 0.09 · impact 0.12 · live to 0.30. Written
for `tornadoL`.

| t | Kicking leg (right) | Other leg (left) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.05 | Starts up out to the right, behind the picture's edge. | **The turn.** The left knee swings up through the bottom of the picture from left to middle (foot from `[-0.24, -0.82, 0.06]` to `[-0.08, -0.34, -0.42]`) and drops away again by 0.09: the first half of the spin. | at 0.00: `cam [-0.020, -0.060, +0.060]` (wound to the right) | 0 to 1 by 0.03 | | `[kick_swing, 1.1, 1.24]` at 0.00 |
| 0.05 to 0.09 | **Chamber.** Right knee high at the right edge, shin folded behind it: ankle near `[0.50, -0.20, -0.14]`; the knee in the picture at the right edge, in the **upper** half of the lower third. Toe `POINT`. | gone by 0.09 | | 1 | | |
| 0.09 to 0.10 | **Hold.** | | | 1 | | |
| 0.10 to 0.12 | **Whip.** In at the right edge at about `[0.72, -0.06, -0.58]`, a level arc of 1.0 m or more to the contact at `[0.10, +0.02, -1.08]` (+ `aim`). Instep leading. | | at 0.10: `cam [-0.042, +0.160, -0.190]`, `fov [7.0, 0.18]` | 1 | | |
| 0.12 to the hit, or 0.30 | If nobody is there yet the leg carries on round its arc at a third of the speed (a long, slowing sweep) until the hit or 0.30. | | | 1 | | |
| hit | **Impact.** Gives 0.05 m back along the arc for 0.03 s, then goes through. | | `hit`: `cam [+0.056, +0.030, +0.036]`, `fov [6.8, 0.16]`, `shake 0.54` | 1 | Whipped sideways, 11 m/s or more, turning. **A man in the air:** `JUGGLE`. | `hit`: `[kick_hit, 1.15, 1.1]` |
| after | **Follow-through** to about `[-0.72, -0.14, -0.68]`, then folds down and out by the bottom left by 0.46. | | | 1 to 0 over the last 0.14 | | |

- **Reads wrong, avoid:** a roundhouse in the air (the first knee is what makes it a tornado: keep it); the camera
  spinning a full turn (it only kicks and springs back: the aim is the player's); the whip dipping.

### 7.13 `boostKick`: the boost kick (air, Space held on the jets)

The heaviest kick. A side kick dead down the look with the jets behind it: heel first, the leg an iron bar, the picture
shaking with the burn. Kind `thrust`. Length 0.50 · chamber ends 0.06 · impact from 0.09 · live to 0.38 · the jets drive
to 0.30.

| t | Kicking leg (right) | Other leg (left) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.06 | **Chamber**, as 7.10 but tighter and nearer the middle: knee near `[0.06, -0.15, -0.46]`. Toe to `[-0.50, 0.50, -0.70]` (heel turning toward the target). | tucked hard, as 7.10 | at 0.00: `cam [+0.015, 0, +0.020]` | 0 to 1 by 0.03 | | `[kick_swing, 1.2, 0.7]` at 0.00 |
| 0.06 to 0.075 | **Hold.** The jets light (the player's code: flame, loop). | | `shake 0.12` at 0.06 | 1 | | |
| 0.075 to 0.09 | **Extension**, straight line, slow then fast, to `[0.02, -0.12, -1.08]` (+ `aim`): dead centre. Toe to `[-0.60, 0.75, -0.25]`: heel first, toes up and to the left. | | at 0.075: `cam [-0.040, +0.015, -0.080]`, `fov [9.0, 0.30]` | 1 | | `[dash, 0.9, 0.8]` at 0.075 (the burst) |
| 0.09 to the hit, or 0.38 | **Flight.** Locked out. No shudder in the leg: the **picture** shakes instead. | | `shake 0.12` at 0.15 and 0.225 | 1 | | |
| hit | **Impact.** Driven back 0.09 m for 0.045 s; snapped back to the chamber by 0.12 s after the hit; `REST` by 0.24 s after. | drops with it | `hit`: `cam [+0.070, 0, +0.050]`, `fov [7.0, 0.20]`, `shake 0.75` | 1, to 0 from 0.14 after the hit | Thrown like a shell: 20 m/s, nearly level. Most men die of it. Whatever he meets, he splats on or bowls over. | `hit`: `[kick_hit, 1.25, 0.72]`, `[stomp_impact, 0.7, 0.8]` |
| no hit by 0.38 | Back to the chamber by 0.45, `REST` by 0.50. | | `miss`: `fov [-3.0, 0.2]` (the burn dies) | 1 to 0 | | |

- **Reads wrong, avoid:** the same picture as the flying side kick (this one is centred, heel first, harder on the hit,
  and the shake is in the camera); FOV over 9 degrees; shake so strong the foot cannot be seen.

### 7.14 `springOff`: the spring off a body (jump after a landed kick)

Animation only, 0.22 s. It replaces whatever kick was playing. Both feet tread on him and push. Kind `step`.

| t | Legs (both) | Camera | Gun | Sound |
|---|---|---|---|---|
| 0.00 to 0.04 | Both feet come up under the body: two knees flash at the bottom of the picture (near `[±0.14, -0.26, -0.44]`). | `fov [2.5, 0.20]` at 0.00 | at most 0.35, and back to 0 by 0.12: the hands stay up, the player can shoot at once | `[jump, 1.0, 1.1]` at 0.00 |
| 0.04 to 0.10 | Both legs stamp straight down and back (ankles to `[±0.16, -0.95, -0.05]`), out of the bottom. | at 0.04: `cam [-0.020, 0, 0]`; the jump's own lift follows | | `[kick_impact, 0.5, 1.2]` at 0.04 |
| 0.10 to 0.22 | Gone. | | 0 | |

- **Reads wrong, avoid:** the gun thrown aside (this is a jump, not a kick); legs lingering.

## 7.C The parkour family (file `kicks/parkour.ts`)

### 7.15 `wallKickL` / `wallKickR`: the wall kick, from a wall run

One move for every wall (part 2). This table is the wall run (`f.variant` 0 with a man to home on, 1 with nobody); 7.16
is the same move from a climb or a cling. `wallKickR`: the wall is on the **left**, the player goes off it to the right.
The **left** (inner) foot is on the wall and pushes; the **right** leg strikes, a side kick slanting across the picture
toward the man the game is homing on (up to 8 m away, 20 m/s). `wallKickL` is the mirror. Kind `thrust` (right leg).
Length 0.48 · chamber ends 0.06 · impact from 0.09 · live to 0.40. Written for `wallKickR`.

| t | Kicking leg (right) | Other leg (left, on the wall) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|---|
| 0.00 to 0.06 | **Chamber.** The knee comes up to the middle right (knee near `[0.20, -0.18, -0.47]`), shin folded, foot turning to `BLADE`. | **Planted** on the wall at the left edge of the picture, knee bent: foot at `[-0.50, -0.44, -0.42]`, sole against the wall (toe `[-0.2, 0.5, -0.8]`). It bends 0.05 m deeper: the push loading. | at 0.00: `cam [0, +0.030, -0.040]` (sinking toward the wall) | 0 to 1 by 0.03 | | `[kick_swing, 1.08, 0.96]` at 0.00 |
| 0.06 to 0.07 | **Hold.** | | | 1 | | |
| 0.07 to 0.09 | **Extension**, straight line, slow then fast, slanting from the right toward the middle: to `[-0.06, -0.06, -1.06]` (+ `aim`). Toe `BLADE`. **With nobody to kick (`variant` 1): no extension.** The knee stays chambered to 0.14 and drops to `REST` by 0.26. | **Push.** The left leg snaps straight: the foot shoots away to the left and behind, `[-0.62, -0.70, 0.0]`, out of the picture by 0.12. The wall falls away. | at 0.07: `cam [-0.045, -0.090, +0.130]`, `fov [6.5, 0.18]` | 1 (`variant` 1: back to 0 by 0.20) | | `[wall_kick, 0.9, 1.0]` at 0.07 |
| 0.09 to the hit, or 0.40 | **Flight.** Locked out; it drifts to `[0.20, -0.08, -1.04]` over the flight as the body turns square to him. | gone | | 1 | | |
| hit | **Impact.** Driven back 0.07 m for 0.035 s; back to the chamber by 0.10 s after; `REST` by 0.20 s after. | | `hit`: `cam [+0.056, 0, +0.036]`, `fov [6.8, 0.16]`, `shake 0.48` | 1, to 0 from 0.12 after the hit | Thrown along the kick, away from the wall, 11 m/s or more. | `hit`: `[kick_hit, 1.1, 0.96]` |
| no hit by 0.40 | Back to the chamber by 0.45, `REST` by 0.48. | | | 1 to 0 | | |

- **Reads wrong, avoid:** no foot on the wall (the push is half the move); the wall foot pushing after the strike leg is
  already out (they fire together); the strike leg going straight ahead (it slants away from the wall); a leg held out
  for 0.4 s with nobody there (`variant` 1 has no strike leg).

### 7.16 `wallKickL` / `wallKickR`: the same move, from a climb or a cling

The player is on the wall facing it, both hands and both feet on it. F throws the body off backward and round; the game
turns the view to where the kick goes, over 0.22 s (`kickOffWall`). `f.variant` 2: a man to home on, the right leg ends
out in a side kick at him as the turn finishes. `variant` 3: nobody, the two-foot push alone. Same times as 7.15.

| t | Legs | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.06 | **Chamber.** Both knees bend deep against the wall: two knees rise into the bottom of the picture (near `[±0.16, -0.22, -0.44]`), both soles on the wall below, out of sight. | at 0.00: `cam [-0.020, 0, 0]` (pulled in to the wall) | away (the hands were on the wall) until 0.12, then 1 | | `[kick_swing, 1.05, 0.9]` at 0.00 |
| 0.06 to 0.07 | **Hold.** | | | | |
| 0.07 to 0.09 | **Push.** Both legs snap straight: both feet shoot down and away, out of the bottom. The wall falls away as the view starts to turn. | at 0.07: `cam [+0.030, 0, -0.060]`, `fov [6.0, 0.20]`; the turn itself is the game's | | | `[wall_kick, 1.0, 0.95]` at 0.07 |
| 0.09 to 0.16 | `variant` 2: the **right** leg chambers again on the way round (knee to `[0.18, -0.18, -0.46]` by 0.13) and from 0.13 extends in a straight line to `[0.04, -0.12, -1.06]` (+ `aim`) by 0.16, toe `BLADE`. **Nothing extends before 0.13**: until then the view still faces the wall. `variant` 3: both legs tuck and drop to `REST` by 0.26. | | 1 (`variant` 3: 0 by 0.22) | | |
| 0.16 to the hit, or 0.40 | **Flight.** Leg out as the view finishes turning. A hit before 0.16 (he was close) is taken with the leg still coming out: the impact row starts from wherever the foot is. | | 1 | | |
| hit | As 7.10: back 0.08 m for 0.04 s, snapped to the chamber by 0.10 s after, `REST` by 0.22 s after. | `hit`: `cam [+0.060, 0, +0.040]`, `shake 0.50` | to 0 from 0.12 after the hit | Thrown along the kick, away from the wall. | `hit`: `[kick_hit, 1.1, 0.9]` |
| no hit by 0.40 | Back to the chamber by 0.45, `REST` by 0.48. | | 1 to 0 | | |

- **Reads wrong, avoid:** a leg out while the view still faces the wall (it would be inside the wall); no push.
- Law 5's "full reach at `impactAt`" is measured on `variant` 0 only; here the leg is out at 0.16 by design.

### 7.17 `dashKick`: the dash kick (a forward dash)

A lunging front kick with the whole dash behind it: the body is thrown forward and the heel arrives first. Right leg.
Kind `thrust`. Length 0.34 · chamber ends 0.05 · impact from 0.08 · live to 0.22.

| t | Kicking leg (right) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.05 | **Chamber**, as 7.1, a little higher: knee near `[0.13, -0.16, -0.48]`. Toe `UPTOE`. | at 0.00: `cam [+0.010, 0, 0]` | 0 to 1 by 0.03 | | `[kick_swing, 1.15, 0.9]` at 0.00 |
| 0.05 to 0.06 | **Hold.** | | 1 | | |
| 0.06 to 0.08 | **Extension**, straight line, slow then fast, to `[0.0, -0.06, -1.06]` (+ `aim`): dead centre, higher than the Sparta kick. Toe `HEEL`. | at 0.06: `cam [-0.020, 0, -0.015]` (the head goes in with it), `fov [5.0, 0.25]` on top of the dash's own | 1 | | |
| 0.08 to the hit, or 0.22 | **Flight.** Locked out while the lunge carries the body 4 m. A shudder under 0.006 m. | | 1 | | |
| hit | **Impact.** Driven back 0.07 m for 0.035 s; back down the line to the chamber by 0.11 s after; `REST` by 0.20 s after. | `hit`: `cam [+0.060, 0, +0.030]`, `fov [5.2, 0.16]`, `shake 0.50` | 1, to 0 from 0.10 after the hit | Thrown flat back, far: 12 m/s x the speed scale. The dash charge comes back. | `hit`: `[kick_hit, 1.15, 0.9]` |
| no hit by 0.22 | Back to the chamber by 0.28, `REST` by 0.34. | | 1 to 0 | | |

- **Reads wrong, avoid:** the Sparta kick replayed (this one is higher, heel first and **held** through the lunge);
  the leg coming back before the lunge has ended on a miss.

### 7.18 `vaultKick`: the vault kick (vaulting cover)

The left hand is on the cover (the vault's own animation). Instead of swinging the legs past on the right, **both feet
come over together and forward**, soles first, into the man crouched behind it. Kind `thrust`, both legs (measured on the
right). Length: the rest of the vault + 0.2 (0.40 or more) · chamber ends 0.05 · impact from 0.08 · live until the vault
ends + 0.12.

| t | Legs (both) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.05 | **Chamber.** Both knees up together, to the right of the middle (the body is turned over the planted left hand): knees near `[0.10, -0.18, -0.46]` and `[0.30, -0.20, -0.44]`, feet tucked out of sight. | none: the vault moves the eye | 0 to 1 by 0.03 (the right hand drops it low) | | `[kick_swing, 1.1, 0.9]` at 0.00 |
| 0.05 to 0.06 | **Hold.** | | 1 | | |
| 0.06 to 0.08 | **Extension.** Both feet fire forward and 10 degrees down, over the far edge of the cover, soles first (`SOLE`): ankles to `[0.02, -0.16, -1.02]` and `[0.22, -0.18, -0.98]` (+ `aim`). | at 0.06: `cam [-0.030, 0, -0.030]`, `fov [5.0, 0.20]` | 1 | | |
| 0.08 to the hit, or the vault's end + 0.12 | **Flight.** Both legs locked out as the body crosses. | | 1 | | |
| hit | **Impact.** Both driven back 0.07 m for 0.035 s; then both legs fold and open downward for the landing, out of the bottom by 0.14 s after. | `hit`: `cam [+0.050, 0, +0.030]`, `shake 0.50` | 1, to 0 as the vault lands | Knocked flat on his back and sent sliding away from the cover, 13 m/s or more. | `hit`: `[kick_hit, 1.15, 0.85]`, `[stomp_impact, 0.4, 1.0]` |
| no hit | The legs fold at the vault's end and drop for the landing. | | 1 to 0 | | |

- **Reads wrong, avoid:** the feet passing through the top of the cover (they go over its far edge: nothing lower than
  `y = -0.30` nearer than 0.7 m while the vault is under way); the ordinary vault's one-side leg swing; one leg.

### 7.19 `ledgeKick`: the ledge kick (pulling up a ledge)

The hands are on the lip and the body is rising (the mantle's own animation). Two shapes; the game says which
(`f.variant`: 0 the hook, 1 the push). Length 0.42 · chamber ends 0.06 · impact 0.09 · live 0.12 s. The leg cannot reach
before the hips are at the lip, so the game **holds the press** and starts this animation when the mantle is 0.09 s short
of 70 % done (at once, if it is past that). The table's clock starts then.

**The hook** (he stands within 1.4 m of the lip). The right leg swings up **sideways** onto the ledge and hooks his
ankles from the right, toward the player. Kind `swing`, plane level at `y = -0.36`.

| t | Kicking leg (right) | Camera | Gun | Him | Sound |
|---|---|---|---|---|---|
| 0.00 to 0.06 | **Chamber.** As the chest clears the lip the right knee comes up and out to the right, low: the knee shows at the right edge near `[0.42, -0.26, -0.40]`, the shin folded behind it. | the mantle lifts the eye | stays where the mantle has it | | `[kick_swing, 1.0, 1.1]` at 0.00 |
| 0.06 to 0.07 | **Hold.** | | | | |
| 0.07 to 0.09 | **Hook.** The shin sweeps along the top of the ledge, right to left: from `[0.55, -0.38, -0.50]` through `[0.05, -0.36, -0.92]` at 0.09. Toe `POINT`, turned so the back of the heel and the calf lead: it is going to catch behind his ankles. | at 0.07: `cam [-0.020, +0.050, -0.050]` | | | |
| 0.09, hit | **Impact**, low, in the middle. Then the leg **pulls**: the arc curls back toward the player and to the left, to `[-0.45, -0.40, -0.55]` by 0.15: he comes with it. | `hit`: `cam [+0.030, 0, 0]`, `shake 0.40` | | His feet are ripped from under him toward the edge; the whole man comes off the ledge past the player's shoulder and falls the drop. | `hit`: `[kick_hit, 1.0, 1.0]` |
| 0.15 to 0.42 | The leg drops back below the lip by 0.30; the mantle finishes. | | back as the mantle gives it | | |

**The push** (he stands 1.4 to 2.6 m in). As the body tops out, a front push kick from the lip: 7.1's table from its
chamber on, with the thrust aimed 0.08 m higher (`OUT` y -0.02): he is standing above the player's hips.

- **Reads wrong, avoid:** a leg that kicks while the eye is still below the lip (it would be inside the ledge); the hook
  pushing him away from the edge (it pulls him to it); the leg above knee height.

## 8. The animation pieces (Neon)

### 8.1 The split: three jobs, three files, nothing shared

`legs.ts` is one file today, so P0 splits it first (4.2): the meshes and the leg solve stay in `legs.ts`, which nobody
edits again, and every kick's pose, cues and law spec move into one file a family.

| Job | File it owns | Moves | Tables |
|---|---|---|---|
| `ground` | `src/weapons/viewmodels/kicks/ground.ts` | `kick`, `groundKnee`, `backKick`, `roundhouseL`, `roundhouseR`, `slideTackle`, `legSweepL`, `legSweepR`, `hopOver`. (`stomp` lives in this file and is **not touched**) | 7.1 to 7.4, 7.6 to 7.8 |
| `air` | `src/weapons/viewmodels/kicks/air.ts` | `diveKick`, `flyingSideKick`, `flyingKnee`, `tornadoL`, `tornadoR`, `boostKick`, `springOff` | 7.9 to 7.14 |
| `parkour` | `src/weapons/viewmodels/kicks/parkour.ts` | `wallKickL`, `wallKickR` (from a run and from a climb), `dashKick`, `vaultKick`, `ledgeKick` | 7.15 to 7.19 |

Each job also writes its own test file beside its family file (`ground.test.ts`, `air.test.ts`, `parkour.test.ts`) for
rules the laws do not cover, and nothing else. No notes file: the numbers go in the report, and R1 writes
`docs/notes/viewmodels.md` once at the end.

### 8.2 What an animator writes

For each move, in its family file: the `anim` function (given a `KickFrame`, fill both legs and `dip`), its `cues`
(camera, FOV, shake, sounds, by time or `hit` / `kill` / `miss`), and its `law` spec. When a move is right, add it to the
file's `DONE` list: from then on `laws.test.ts` holds it to the nine laws. Left and right moves are one function mirrored.

### 8.3 The fixed views

All through our tools, on the job's own port. `<f>` is the family, `<m>` the move.

| View | What | Command (after `--port <port>`) | Cost |
|---|---|---|---|
| V1 slow, hit | the leg alone at quarter speed, 24 tiles | `KICK=<m> KICK_SLOW=4 node tools/sheet.mjs … --url "/?sandbox=viewmodels&weapon=smg&engine=1" --script tools/scripts/kick-sheet.mjs --frames 144 --every 16 --pick 24 --w 1440 --h 900 --out tools/out/kick-anim/<f>/<m>-slow.png` | 1.5 min |
| V2 real time, hit | the same at full speed, every frame | the same with no `KICK_SLOW`, `--frames 36 --every 16` (no `--pick`), `…/<m>-real.png` | 1 min |
| V3 real time, miss | no hit | V2 with `KICK_HIT=0`, `…/<m>-miss.png` | 1 min |
| V4 in the game | the Test Range, a live trooper, the real move with its real hit | `KICK=<scenario> node tools/sheet.mjs … --url "/?map=range" --script tools/scripts/kick-parkour.mjs --frames 150 --every 16 --pick 12 --w 1440 --h 900 --dpr 2 --out …/<m>-game.png` | 2 min |

Each pass: the laws test (1 second) and **V1 for every move**. The final pass: V1 to V4 for every move, and the videos.
The four pictures of a move are shown together in the report as that move's contact sheet.

The owner's videos, final pass only, one move at a time: V4's command with
`--video tools/out/review/kick-parkour/<m>.mp4 --frames 150 --every 16 --pick 12 --w 1440 --h 900`, and once more with
`--slow 4` and `…/<m>-slow.mp4`. About 2 minutes each, so 4 minutes a move.

### 8.4 The finish line of an animation job

| Check | Passes when | Cost |
|---|---|---|
| Every move of the job is in `DONE` and `laws.test.ts` passes | all rows of 5.2, for a hit and for a miss | 1 s |
| The family's own test file | every cue's sound is a catalog id; every cue time is inside the move; a left and a right move are mirror images to 1 mm; no cue of kind `cam` rolls or turns the **gun** (there is no such cue: the gun only has `dip`) | 1 s |
| `npx tsc --noEmit`, the whole suite | clean | 35 s |
| V1 of every move, looked at against its table | every row of the table is on the strip at its time; none of the move's "reads wrong" lines is true | 1.5 min a move |
| V2 and V3 | the chamber is on at least 2 tiles, the extension on 1 to 3, the leg fully out on the tile at or after `impactAt`; the miss has no load | 2 min a move |
| V4 | the leg meets the man where he is (the boot within about a boot's length of his body at the hit tile); the gun is down while the leg is up and back after | 2 min a move |
| The videos | made, both speeds, for every move | 4 min a move |

Seven moves is about 11 minutes of pictures a pass and about 65 minutes for the final pass with videos. That is over 5
minutes on purpose: the pictures are the only proof an animation reads, and the final set is what the owner sees.

## 9. Order, team and the final proof

### 9.1 Before anything starts (the main agent)

1. Make the integration branch: `git branch kick-parkour air-kicks` (at `8e1303266` or later). Every piece is cut from
   `kick-parkour` and merged back into it. Nothing here touches `dev`; the owner merges and pushes when they say so.
2. `air-kicks` is cut from `origin/dev`. `tools/clip.mjs` (video with sound) and the newest `CLAUDE.md` are on local
   `dev` only. If the reel is to have sound, bring `tools/clip.mjs` and `tools/scripts/lib/audio-tap.mjs` onto
   `kick-parkour` first; if not, the reel is silent (`sheet.mjs --video`) and the report says so.
3. Worktrees on disk under `/home/jared/jared/op2-wt/kick-<piece>`, one a piece, removed when the piece is merged. Neon
   cannot reach outside its own folder, so a Neon job is started in its own isolated worktree and its brief's first lines
   put it on the right commit.

### 9.2 The waves (at most three builders at once)

| Wave | Pieces, in parallel | Starts when | Model, effort |
|---|---|---|---|
| 1 | **P0** prep | `kick-parkour` exists | Opus, medium |
| 2 | **K1** player side · **K2** enemy and body side · **Neon `ground`** | P0 is merged | Opus high · Opus high · Neon, `thinking_level` high |
| 3 | **Neon `air`** · **Neon `parkour`** · **K3** co-op | K1 and K2 are merged (their new moves are playable, so V4 exists for them) | Neon high · Neon high · Opus high |
| 4 | **R1** the reel, the notes, the last in-game check | everything is merged | Opus, medium |

- Reviews: one pass by a second agent on **K2** (gore hand-offs) and on **K3** (netcode): Sol, a fresh short brief; if
  it dies with a 400, once more, then Opus. No review of the other pieces: machines check them (`tsc`, the suite, the
  laws test, the probes), then the main agent looks at the strips, then the owner plays.
- Neon `ground` starts in wave 2 because six of its seven tables are moves that already play; its `hopOver` and
  `groundKnee` in-game views (V4) are taken after K1 merges (the brief says so). Its `groundKnee` and the `kick` and
  roundhouse launch are the owner's newest request: do those three tables first.
- Fable: this plan; a short critique when a builder fails its finish line twice (send the diff and the numbers); a read
  of K2's diff before it merges if Sol's pass turns up anything. No Fable building without the owner's OK.
- No watchdog. Each brief has a progress file and the stuck rule; the main agent reads progress files when asked.
- Merges into `kick-parkour` never share a file (4.6), so they are plain merges. After each, `tsc` and the suite (35 s).

### 9.3 The final proof: one reel of every kick (R1)

`tools/scripts/kick-reel.mjs` (R1 writes it; it reuses the scenarios of `kick-parkour.mjs`). On the Test Range
(`/?map=range`), live troopers with their AI off, first person, 1440 x 900, dpr 2. One scenario after another, about 3 s
each, each with its name in a caption the script draws on the page (not game code). Four chapters, joined into
`tools/out/review/kick-parkour/reel.mp4` with ffmpeg:

| Chapter | Scenarios, in order |
|---|---|
| 1 Ground | Sparta kick · roundhouse left, right · **ground knee** · **ground knee → Sparta kick (`LAUNCH`)** · **ground knee → roundhouse (`LAUNCH`)** · leg sweep (he pops up) → Sparta kick · slide tackle · back kick off a backward dash · hop over a kneeling man (from a run) · hop over a staggered man (from a dash) · head stomp |
| 2 Air | dive kick · flying side kick · flying knee → dive kick (`JUGGLE`) · tornado left, right · boost kick · three men: kick, jump, kick, jump, kick, never touching the floor |
| 3 Parkour | wall kick off a wall run (homing) · off a wall run with nobody (spring) · off a climb · off a cling · dash kick (the dash pip comes back) · vault kick · ledge kick, the hook · ledge kick, the push |
| 4 Bodies and rules | a Sparta kick at a run, then at 28 m/s, side by side distances · kicking a corpse (Sparta, then side kick) · wall splat (he sticks, slides) · body bowling into a file of three · the refill: both dashes spent, a kick, a dash again |

How it is made: with sound, `node tools/clip.mjs --port <port> --url "/?map=range" --script tools/scripts/kick-reel.mjs
--seconds <chapter length> --w 1440 --h 900 --dpr 2 --out …/reel-<n>.mp4` with `REEL=<n>`, a chapter a run; without
`clip.mjs`, the same script through `tools/sheet.mjs --live --video`. **Cost: about 10 minutes** for the four chapters
and the join. Over 5 minutes because it is the owner's proof of the whole job; it is run once at the end, and again only
for a chapter that was fixed.

R1 also: adds the kicks' animation section to `docs/notes/viewmodels.md` from the three Neon reports; checks
`docs/notes/weapons.md` and `player.md` say what was built; runs `tsc` and the whole suite on the merged branch.

## 10. Do not

- **No sprint.** Shift is the dash. Nothing here adds a run faster than 12.5 on the ground.
- **No bullet spread**, and no touching any gun's numbers. Shotgun spread stays as it is.
- **No slow motion and no new hit-stop.** The hit-stop kicks have today stays, alone, and does nothing in co-op. Every
  animation must read without it.
- **Enemies never despawn.** A man kicked off a ledge or across the map is still there.
- **The prisoner capture stays as designed.** A hop over a surrendered, cowering or cuffed man does nothing to him.
  Nothing here changes the E prompt, the 0.4 s hold or the bounty.
- **Executions keep their press** (C2). Do not put a kick ahead of `meleeHold.offer()`.
- **No new audio files.** Every sound is a catalog id that exists (`docs/notes/audio.md`).
- **No rolling or twisting of the gun.** A kick lowers the gun (`dip`) and raises it. Do not change how `rig.ts` applies
  the dip.
- **No jet stomp, no grenade volley kick.** The owner ruled both out.
- No recreations of other games' moves by name, no logos, no real brands.
- No `performance.now()` or `setTimeout` in gameplay: `ctx.time` only. No allocation in a frame: reuse vectors.
- Never port 5173. Never the owner's browser. Never `git add -A`, `git stash`, a push, or a commit on `dev`.
- Do not run `solo-parity` or the whole co-op suite for this job (4.8 says why).
- Do not edit a file your piece does not own (4.6). Write `NEED:` and carry on.

## 11. Briefs

Each is sent as it stands. `node tools/kick-brief.mjs <name>` prints the builder's own block below together with every
section of this plan that builder needs.

### 11.0 Rules for every builder

1. Read `CLAUDE.md` first: the game facts, the safety rules, the model quality bar. You are a child agent: start no
   sub-agents. Do not ask the owner anything; decide by the plan, and where the plan is silent take the plainest reading
   and say so in your report.
2. Node 22 in every shell: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`.
3. Your first commands, in your own worktree: `git fetch origin`, then
   `git checkout -B <your branch> kick-parkour`, then `git log --oneline -1` (it must show the tip of `kick-parkour`),
   then `npm ci` once.
4. Your own Vite on your own port, HMR off: `OP2_NO_HMR=1 npx vite --port <port> --strictPort`. **Never port 5173.**
   Restart it after editing `src/` and before any picture (it serves stale code otherwise). Stop it when you finish: kill
   the process listening on your port by its pid, never `pkill -f`. Kill only what you started.
5. Pictures and videos with our tools only: `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs` (and `tools/clip.mjs`
   where the brief says), always with `--port <yours>`. Never your own browser.
6. Progress file `tools/out/kick/<piece>/PROGRESS.md` in your worktree: plain running notes of what you are doing right
   now, written as you go. The main agent reads it to answer "what is the status?".
7. **At most 3 refine passes.** A pass is: run the checks or take the views, compare with the finish line, fix. After
   the third, stop, keep the best version and list what is still wrong.
8. **Stuck rule:** the same error 3 times, or 20 minutes on one thing without progress: write `STUCK: <why>` in the
   progress file and finish with a report.
9. Touch only the files your brief lists. A change needed anywhere else: `NEED: <file>: <what>` in the progress file,
   and carry on with the rest.
10. One test file while iterating; before you finish, `npx tsc --noEmit` and the whole suite
    (`npx vitest run --testTimeout=60000`, about 30 s). No test is known to fail. Do not run `solo-parity` or
    `coop-all.mjs`.
11. Commit on your branch with plain `git commit`, adding your files by name. One plain sentence, then the trailer
    `Co-Authored-By: <the model that did the work> <noreply@…>` as `CLAUDE.md` gives it. No push, no merge, nothing on
    `dev`.
12. Report in short plain words: the commit hash; what was built, with numbers; every finish-line row as pass or fail
    with the measured number; test results; picture and video paths; anything not done or not checked. Never say a
    thing is done when part of it is built.
13. Ignore time estimates in any document.

### 11.1 P0, the prep step (Opus, medium; port 5321; worktree `op2-wt/kick-p0`, branch `kick/p0`)

You move code; you change nothing a player can see. After you, the game plays and looks exactly as before, every test
passes, and four other builders each have a file of their own to work in. Build section 4.2, all seven points, in that
order. The numbers for the new moves are in sections 3.5 to 3.9, 3.14 and 3.15; today's moves keep **today's** numbers
(K1 changes them later). Section 4.1 has the names. Section 5.2 is the measuring code and its test: every row starts as
`todo` because every family's `DONE` list starts empty; prove the measuring works by printing the numbers for `kick` and
`diveKick` as they are today in your report (they will fail several laws; that is expected and is the point).

Your files: section 4.6, column P0. Your finish line: section 4.8, "P0".

### 11.2 K1, the player's side (Opus, high; port 5322; worktree `op2-wt/kick-k1`, branch `kick/k1`)

You build what the **player** does: the picker of section 1.3, the rules of 1.4, and sections 3.1 to 3.9, 3.14 and
3.15, with the `Kick` side of 3.10 and 3.13. Section 4.3 lists your files and gives the interface of K2's flight
tracker, which you call and K2 writes: code against it with a stub class in your own test until K2 is merged. You do not
write leg poses: the new moves already have stand-in poses and cues from P0, and three animators will replace them. You
do own the **times** (`kickData.ts`): set them to section 3.15.

Where a rule and today's code disagree, the plan wins and you say so in the report: the dive, side and wall kicks lose
their backward rebound (C7, C25), the slide tackle loses `hitKeep` (C24), the back kick leaves S and goes to a backward
dash (C21).

Write `tools/scripts/kick-parkour.mjs` on the pattern of `tools/scripts/wall-kicks.mjs`: one `KICK=<name>` a scenario,
`KICK_MEASURE=1` prints the numbers the finish line asks for. Your finish line: section 4.8, "K1".

### 11.3 K2, the enemy and body side (Opus, high; port 5323; worktree `op2-wt/kick-k2`, branch `kick/k2`)

You build what happens to the **man who is kicked** and to bodies in flight: sections 3.10 (your half), 3.11, 3.12,
3.13 (your half), the throws of 3.7 and 3.14, the hop's target of 3.8, the throw by force of 3.1, and every list in
section 4.1. Section 4.4 lists your files and what is yours. The Bellows (`src/weapons/bellows.ts`, `watchFlight`,
`tickFlying`, its `carry` spring) is your pattern for the tracker and the wall hold; read it, copy what fits, and leave
that file alone.

Everything you add to the damage model must work from the hit's `source`, `dir`, `force` and bone, and from where **this
screen's copy** of the man is: in co-op every screen runs your code on its own copy, and the hit's point is where the
host's body stood, which may not be where the copy is. That is why the wall of a splat is found again on each screen. Until K1 is merged, drive your probes
with direct `applyDamage` calls from the script. Your finish line: section 4.8, "K2". Expect one review pass from a
second agent on your diff; answer each finding with a fix or a proof it is not real.

### 11.4 K3, co-op (Opus, high; port 5324; worktree `op2-wt/kick-k3`, branch `kick/k3`)

K1 and K2 are merged. You make the two things that do not already travel reach a friend's screen, and you prove the rest
does: section 4.5, with 3.10's co-op line and the table of 4.7. Read `docs/notes/coop.md`, "Weapons on other screens",
first: a watcher's drawing must hurt nothing. `SOURCES` in `hitWire.ts` only ever grows at its end. Your finish line:
section 4.8, "K3". The whole co-op suite is not yours to run. Expect one review pass on your diff.

### 11.5 R1, the reel and the wrap-up (Opus, medium; port 5326; worktree `op2-wt/kick-r1`, branch `kick/r1`)

Everything is merged. Build section 9.3: the reel script, the four chapters, the joined file, and the notes. Before you
record, play each scenario once with `KICK_MEASURE=1` and list any that does not do what its row in section 1.3 or its
section in 3 says: those go at the top of your report, and you record anyway. Your finish line: the reel exists and
shows every scenario of 9.3's table in order, each with its caption; `tsc` and the whole suite pass on the merged
branch; the notes are written.

### 11.6 Every animation builder

You are animating first-person kicks for a fast browser shooter. The player presses a key and sees their own leg (or
both legs) come up into the picture and strike. The legs exist: two legs of three rigid pieces each (thigh, shin, boot).
You do not model anything. For each move you write one function that says, for a moment in time, where the hip and the
ankle of each leg are, which way the knee bends and which way the toes point, and how far the gun is lowered; and a short
list of cues: camera kicks, FOV punches, shakes and sounds, each at a time or on the hit. The game does the rest.

**How a family file works.** Read `src/weapons/viewmodels/kicks/types.ts` (the types), `solve.ts` (how a knee is found),
`metrics.ts` (how the laws are measured) and your own family file as P0 left it: each move is there already with its old
motion, so the game runs before you touch anything. Do not import anything from outside the `kicks/` folder except
`src/weapons/melee/kickData.ts` (the times: read them with `timesOf(move)`, never type a time twice) and `three`.

**What you must do.**
1. Build each move **exactly as its table says**, moment by moment (section 7). Times, order, which leg, which part of
   the foot, straight line or level arc, and every cue's moment are fixed. View-space numbers and cue sizes are start
   values: tune them, keeping the rule written beside each.
2. Obey the nine laws (section 5). The usual failure is no wind-up you can see, and no stop before the leg fires. Bring
   the knee up **into the picture**. Hold one frame. Then fire.
3. Use `f.hitT` for everything after a hit, and `f.aim` for where the foot ends (section 6.4).
4. When a move obeys its table, add it to `DONE`. `laws.test.ts` then measures it; make every row pass for a hit and
   for a miss.
5. Each pass, take view V1 of every move (section 8.3) and compare it with the table and its "reads wrong" list. Three
   passes at most.
6. On the final pass take V1 to V4 and both videos of every move, and report the numbers `metrics.ts` gives for each.

**Your files.** Your family file, its test file beside it, and your progress file. Nothing else. If the types cannot
say something a table asks for, write `NEED:` and build the rest.

**Never:** slow motion or hit-stop; a new sound file; a cue that rolls or twists the gun; a leg nearer the eye than law
9 allows; a foot that pops into place; your own browser; port 5173.

### 11.7 The three animation blocks

Each block is the top of that job's brief.

#### `ground` (Neon, `thinking_level` high; port 5331; branch `kick/anim-ground`)

Setup, in your own worktree: `git fetch origin && git checkout -B kick/anim-ground kick-parkour && npm ci`. Your Vite: `OP2_NO_HMR=1 npx vite --port 5331 --strictPort`. Progress file: `tools/out/kick/anim-ground/PROGRESS.md`. Pictures: `tools/out/kick-anim/ground/`. Commit on `kick/anim-ground`; no push.

File `src/weapons/viewmodels/kicks/ground.ts`. Tables 7.1 to 7.4 and 7.6 to 7.8: the Sparta kick, the ground knee, the
back kick, the roundhouse (left and right), the slide tackle, the leg sweep (left and right) and the hop. **Do not edit
`stomp`** (7.5): it stays exactly as it is and stays out of `DONE`. Do these three first, in this order, because the owner
asked for them last and will play them first: `groundKnee` (7.2), then `kick` (7.1) with its high line onto a man in the
air (`f.aim`), then the roundhouse (7.4). The combo they make is: knee, he goes up, then a Sparta kick or a roundhouse
catches him in the air. Check it as a combo in V4 (`KICK=knee-sparta`, `KICK=knee-round`) once K1 is merged; if it is
not merged when you reach your final pass, say so and take those two V4 views with the old trigger for each move alone.
The slide tackle is posed in the body's frame and must start and end in the slide's own leg pose.

#### `air` (Neon, `thinking_level` high; port 5332; branch `kick/anim-air`)

Setup, in your own worktree: `git fetch origin && git checkout -B kick/anim-air kick-parkour && npm ci`. Your Vite: `OP2_NO_HMR=1 npx vite --port 5332 --strictPort`. Progress file: `tools/out/kick/anim-air/PROGRESS.md`. Pictures: `tools/out/kick-anim/air/`. Commit on `kick/anim-air`; no push.

File `src/weapons/viewmodels/kicks/air.ts`. Tables 7.9 to 7.14: the dive kick, the flying side kick, the flying knee, the
tornado (left and right), the boost kick and the spring off a body. Every one of these is a flying kick: the leg is out
and **held** while the body travels, and what follows is timed from the hit (`f.hitT`). The three that share a shape must
not look alike: the dive kick is two soles, toes up; the side kick is one leg, blade of the foot, off to the right; the
boost kick is one leg dead centre, heel first, with the shake in the camera and not in the leg. Check that side by side on
one strip in your final report.

#### `parkour` (Neon, `thinking_level` high; port 5333; branch `kick/anim-parkour`)

Setup, in your own worktree: `git fetch origin && git checkout -B kick/anim-parkour kick-parkour && npm ci`. Your Vite: `OP2_NO_HMR=1 npx vite --port 5333 --strictPort`. Progress file: `tools/out/kick/anim-parkour/PROGRESS.md`. Pictures: `tools/out/kick-anim/parkour/`. Commit on `kick/anim-parkour`; no push.

File `src/weapons/viewmodels/kicks/parkour.ts`. Tables 7.15 to 7.19: the wall kick from a wall run and from a climb or
cling (one move, four shapes by `f.variant`), the dash kick, the vault kick and the ledge kick (two shapes by
`f.variant`). In every one of these the game is already moving the body and the hands (a wall under a foot, a hand on
cover, hands on a ledge, a view that is turning). Your legs must agree with that: a foot on the wall where the wall is, no
leg through the cover or the ledge, no leg out while the view still faces a wall. For the views, use the Test Range's
wall, its cover and its 2 m block through `kick-parkour.mjs` (`KICK=wallrun`, `climb`, `cling`, `dash`, `vault`,
`ledge`); V1 to V3 in the sandbox show the leg alone, so V4 is where these four are really judged: take V4 on every
pass for this family, not only the last.

## 12. For the owner

- **All 13 of your kicks-and-parkour ideas and the ground knee are in the plan**, with numbers, and nothing was cut.
- **F picks the kick like this:** over cover: vault kick. Pulling up a ledge: ledge kick. On any wall: wall kick. Sliding:
  slide tackle. During or just after a forward dash: dash kick, or a hop over a stunned or kneeling man. In the air with
  Space held on the jets: boost kick; A/D: tornado; W: flying side kick; S: flying knee; nothing: dive kick. On the
  ground crouched with A/D: leg sweep; A/D: roundhouse; **S: the new knee**; W or nothing: Sparta kick.
- **The knee combo:** S + F knees him straight up (about a metre, half a second). Then F with W or nothing launches him
  across the room, or F with A/D spins him off sideways. Both do 1.75 times the damage.
- **The old push-off back kick is kept, on a new input:** dash backward, then F.
- **Calls I made that you will feel:** every kick now lands about 0.05 s later than today so the wind-up can be seen
  (the lunge still starts on the press); a dash kick on a stunned man is always the hop, while F standing next to him is
  still the execution; friends hear your kicks and see the bodies fly but still do not see a leg on your character.
- **The team:** one small prep job, then two code builders and three animators (Neon), a co-op job, and a last job that
  records one video of every kick working.

