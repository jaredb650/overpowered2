# Elite Troops: the Advisors (as built, 2026-12-08)

Behaviour and animation of the Advisor teams of Endless Humans Overtime. Design: `docs/proposals/elite-troops.md` section 0 and
section 5. Foundation: `docs/notes/elite-foundation.md`. Numbers are all in `src/enemies/outpost/elite/adv/numbers.ts`.

## Files

| File | What |
|---|---|
| `elite/advisors.ts` | The module: own squad mind, two behaviours, hits that stop a move, rescue and casualty rules, the last man's line |
| `elite/adv/hunt.ts` | The team brain: bearings, blind routes, when to make which move, swagger, stalk, footsteps |
| `elite/adv/moves.ts` | The move runner: start, checked path, hits, shots, abort, finish |
| `elite/adv/path.ts` | Room checks: no move through a wall, off the map, or onto air |
| `elite/adv/clips.ts` | The poses below as keys |
| `elite/adv/wipe.ts` | The three beats of a whole team dying |
| `elite/adv/canister.ts` | The smoke canister seen in his hand and on the floor |
| `elite/adv/lab.ts` | The Lab's "ADVISOR MOVES" buttons |
| `characters/animation/moveClip.ts` | Keyed full-body moves: spline through the keys, feet pinned in the world while planted, gun and hands, nothing under the floor. `HumanoidAnimator.playMove` / `endMove` / `syncMove` |

Small hooks outside my folder: `CharacterLibrary.handProp` (the sidearm in the dive), `Commander.smoke` has 5 clouds (was 3),
`OutpostSquad.eliteEntry` (shared with the tactics side), and the Lab buttons.

**Beside the other sides:** the tactics brain leaves Advisor teams alone. Survival's helpers never pick an Advisor; its fire
roll and tourniquet do apply to him, and no move starts during one (a move already running stops).

## How they behave

- **A team of Advisors only** (foundation), arriving round 16 and every third non-boss round, 3 men then 4 from 22, one team.
  Their squad is `directed`: no platoon orders, nobody joins it, no morale, no surrender, no rescue by or of anyone outside it.
- **Hunting:** each man takes his own bearing round the player (behind, flanks) dealt every 5 s or when the player moves 6 m,
  and walks there by ground the player cannot see (the Outpost's route finder with the player's view as the cost). Close in he
  wants 3.6 m. A route that goes nowhere falls back to the plain flow field.
- **Gaits:** sprint 6 m/s (far or unseen), stalk 2.6 m/s (unseen within 18 m: crouched, footsteps barely audible), run 5.2,
  swagger 1.7 (seen, 9 to 34 m, nothing has threatened him for 2.2 s: carbine on the shoulder). Being aimed at, shot at or hit
  ends the swagger at once.
- **Shooting** between moves is the foundation's suppressed carbine (9 rounds, 6 damage).

## Moves: numbers, tells and counters

| Move | Numbers | Tell | Counter |
|---|---|---|---|
| Flying roundhouse | from 3 to 6.4 m; 0.55 s wind-up and run-in, flight up to 4.2 m; **32 damage, one hit**, throws you about 4.5 m. Landing spot locked at 0.3 s. Cooldown 9 s, **team lockout 4.5 s** | rising servo whine, red visor flare, the spin | dash after the wind-up starts: it misses and he holds the crouch 0.15 s longer. 90 damage or a boot or blast in the wind-up calls it off with a stagger |
| Dive and shoot | from 6 to 19 m; 4.1 m sideways (2.6 where room is short), 8 rounds of 6 from both guns, one aim error for the spray, no spread between rounds. Cooldown 6.5 s | coil, piston hiss, flat body | he cannot steer; from touchdown to his knee (0.45 s) he cannot shoot or dodge. Standing still all 8 land (48) |
| Vault | waist cover 0.45 to 1.3 m high, under 1.7 m thick, 0.6 s | hand slaps the top | a heavy hit mid-air drops him |
| Gap leap | 2.2 to 5.5 m, up 1.2 or down 2.8, only over a real hole or ledge, never over cover; not straight back for 12 s | piston hiss, boot clack | same |
| Smoke | 2 a man, team 14 s apart, 6 m cloud 13 s, when the team is under fire, he is hurt, or to cross to you | pin snaps out by his shoulder, canister on the floor | Sonar sees through it; back off |
| Sidestep | crosshair on him 0.14 s: a 2.4 m combat roll beyond 10 m, a 1.3 m slip step nearer. Cooldown 3.2 s | servo chirp | follow up inside the cooldown |
| Patch | one man a team; teammate under 60% within 14 m and 6 m clear of you: 35% back, 45% for a downed man, 11 s apart | patient takes a knee, red glint at his neck | both are still for 1.4 s |

**Out of the air:** one hit of 55, or 80 within one flight, or any boot or blast, drops him as a ragdoll. He gets up; nobody
despawns. **No slow motion anywhere.**

## Radio

- `advisorKick`, `advisorDive`, `advisorSmoke`: said as the move starts (their rows' own cooldowns).
- `advisorLast`: the last man of a team, once; his kick and dive come back at once.
- **Team wiped** (`adv/wipe.ts`): 0.35 s the banner ADVISOR TEAM ELIMINATED; 1.1 s every garrison man loses morale (16 within
  25 m of where the last one fell, 8 elsewhere) and the nearest to the player says a frightened line; then, within 3.4 s, an
  Elite answers on the radio with `advisorTeamWiped`. With no Elite alive the banner and the garrison are all there is.

## Lab and probes

Dev panel, "ADVISOR MOVES": a hunting team of 4, each move, swagger, and the wipe beats. Endless Humans or the Sandbox (the
Test Range has no Outpost, so no Advisor mind there).

| Script (`tools/scripts/`) | What |
|---|---|
| `elite-advisor-stage.mjs` | one move staged on open ground, player or side camera (`ADV_MOVE`, `ADV_VIEW`); for `sheet.mjs` and `clip.mjs` |
| `elite-advisor-hunt.mjs` | a team hunting a moving player: falls, off map, inside walls, stuck, moves, radio (`HUNT_TEAM`, `HUNT_WITH`) |
| `elite-advisor-wipe.mjs` | the last man's line and the wipe beats |
| `elite-advisor-numbers.mjs` | kick and dive damage, knockback and travel, in game (kick: 32, 4.6 m; dive: 8 of 8 on a still player) |
| `elite-advisor-lab.mjs` | clicks every Lab button and checks the move happens |
| `elite-advisor-wipe-clip.mjs` | the team's end as a `clip.mjs` video with sound |

Tests: `src/enemies/outpost/elite/advisors.test.ts`.

## Known weak spots

- **Co-op is not part of this side:** nothing here sends the moves, the dive's rounds or the canister to guests.
  `elite:advisorMove` carries the kind and side for the co-op side. Once that side's Advisor work is in, its note is the
  word on what guests see.
- Walking men, ordinary Elites too, sometimes stand 5 to 15 cm inside a wall face. It is the stock walk: the hunt probe
  traces the frame it happens and none has come from a move.
- A move does not blend with the gore "on his muscles" body: he is taken back from it for the length of the move.
- Vaults are rare: the route finder walks round cover, so a vault happens only when cover is straight between him and where he
  is going. On the Kill House most jumps are gap leaps on the raised walks.
- During a vault his root passes through the cover at floor level while the body goes over it.
- The swagger is hard to see from the side (the free arm is behind him).
- The half cape is baked rigid to his chest (`tools/bake/archetypes/elites.ts`, `elite-looks.md`), so in the kick's spin,
  the dive and the roll it sticks out flat like a blade instead of trailing, and when he kneels or rolls its tip goes
  into the floor. Fixing it means making the cape its own swinging piece and re-baking the model.

## Poses (written first, then built)

Positions are for a 1.85 m body and scale with him (an Advisor is 2.0 m). `x` is to his left, `y` up, `z` ahead of him. Standing
hips are 0.97 up. "Roll" turns the body about its forward axis: negative puts his head toward his left. "Yaw" positive turns
him to his left. Times are milliseconds from the move's start. Each pose says what leads and how it moves in.

### 1. Flying roundhouse kick (right leg; 1.55 s)

The man is running in. The servo whine and the red visor flare run from 0 to 550: that is the tell. The landing spot is
locked at 300, so a dash after that is a clean miss.

| ms | Pose | Hips and trunk | Legs | Arms, gun, head | Lead and speed |
|---|---|---|---|---|---|
| 0 | RUN IN | (0, 0.92, 0), bend 0.2 | running | two hands on the carbine at low ready; eyes on the player | continues the run |
| 250 | LOAD | (-0.03, 0.86, -0.02); yaw -0.35 (winds up to his right), twist -0.35, bend 0.3 | left planted ahead (0.12, 0.06, 0.32); right trails on its toe (-0.18, 0.1, -0.45) | gun drawn in to the right hip; head stays on target (yaw +0.35 against the body) | hips lead; eases out into the coil |
| 470 | PLANT | (0.04, 0.74, 0.12); yaw -0.55, bend 0.38 | left stamps down; right swung further back (-0.22, 0.14, -0.52) | gun lower and further right; left hand leaves the grip and crosses the body | deepest point; slow in, hard stop |
| 580 | TAKEOFF | (0.02, 1.12, 0.1); yaw +0.9, upright | left leg drives straight (toe down); right knee drives up (-0.08, 0.55, 0.15) | arms whip across to his left, gun to the chest | the push: accelerates |
| 690 | TUCK | (0, 1.12, 0); yaw +2.9 (his back to the player) | both knees tucked under him | gun hugged to chest; head already whipping round over his right shoulder | spin at full speed |
| 800 | CHAMBER | (0, 1.14, 0.02); yaw +5.0, roll -0.2 | right knee up and out to the side; left tucked under | left arm thrown back for balance; eyes on the player | head leads, knee follows |
| 870 | STRIKE | (0, 1.14, 0.06); yaw 2pi+0.75, roll -0.42 (trunk leans away) | **right leg straight out at chest height toward the player**; left tucked | left arm down and back; gun swung down his right side; head on target | fastest point; the hit lands here |
| 960 | THROUGH | yaw 2pi+1.6, roll -0.3 | right leg sweeps on past, knee folding | arms start to come back | carries on, slowing |
| 1130 | LAND | (0, 0.56, 0); yaw 2pi+1.35 (side on), bend 0.45 | wide low stance, both feet planted | **left hand on the floor**, gun out low to the right; head turned over the shoulder to the player | hard stop into the crouch |
| 1300 | LOOK | (0, 0.6, 0), bend 0.38 | feet do not move | chin comes up: he is not impressed | held; this is his punishable beat (150 ms longer after a miss) |
| 1550 | RISE | (0, 0.95, 0); yaw 2pi | steps home | both hands back on the carbine | ease in and out |

Flight: from takeoff (580) to landing (1100) the root crosses up to 4.2 m on a 0.45 m arc, reaching 1.15 m short of the
player at the strike.

### 2. Dive and shoot (to his left; mirrored to the right; 1.65 s)

He faces the player the whole time and travels sideways. The tell is the coil and the piston hiss. A sidearm is in his left
hand from the coil to the landing.

| ms | Pose | Hips and trunk | Legs | Arms, guns, head | Lead and speed |
|---|---|---|---|---|---|
| 0 | READ | stance | stance | carbine two-handed | |
| 180 | COIL | (-0.08, 0.64, 0), roll +0.18 (leans away first), bend 0.25 | right planted wide (-0.28, 0.06, 0); left (0.18, 0.06, 0.08) | left hand drops to the hip and draws the sidearm; carbine stays up; eyes level on the player | eases out: a clear gather |
| 260 | PUSH | (0.12, 0.88, 0), roll -0.5 | right leg drives straight; left lifts | both guns come up toward the player | explosive |
| 370 | LAYOUT | (0, 0.96, 0), **roll -1.38 (flat out in the air)**, back slightly arched | trail behind, scissored | **both arms straight at the player**, carbine above, sidearm below; eyes down the guns | fast out |
| 720 | GLIDE | (0, 0.92, 0), roll -1.5 | knees soften | arms hold still; each shot kicks | slow drift; the arc does the travel |
| 970 | TOUCH | (0, 0.4, 0), roll -1.8 | knees snap in | arms pull to chest | the ground takes him |
| 1110 | OVER | (0, 0.5, 0), roll -3.3 (upside down), fully tucked, chin in | tucked to chest | guns hugged in | one even roll |
| 1250 | UNDER | (0, 0.44, 0), roll -4.8 | feet reach for the floor | tucked | even |
| 1420 | KNEE | (0, 0.6, 0), roll -2pi (upright), bend 0.2 | right foot planted ahead, left knee down | sidearm gone; carbine up two-handed on the player | eases out; **450 ms from touch to here he cannot shoot or dodge** |
| 1650 | RISE | (0, 0.95, 0) | stance | stance | ease in and out |

The root covers 3.5 to 4.5 m: 70% in the air (250 to 970), 30% in the roll. Eight shots, alternating guns, from 320 to 950.

### 3. Vault over waist cover (0.6 s) and gap leap

| ms | Pose | Hips and trunk | Legs | Arms, gun, head | Lead and speed |
|---|---|---|---|---|---|
| 0 | RUN | running | running | | |
| 110 | HAND | (0, 0.84, 0.05), bend 0.45 | right pushes off | **left hand lands on top of the cover and stays there**; gun tucked to chest | hand leads |
| 250 | SWING | (-0.12, top+0.28, 0), roll -0.4, bend 0.45 | both legs swung up to his right, tucked | trunk over the planted hand | fast |
| 360 | CLEAR | (-0.08, top+0.3, 0.05), roll -0.25 | feet pass over, reaching forward | hand lifts off | fast |
| 480 | LAND | (0, 0.76, 0), bend 0.35 | right foot then left | carbine back in two hands | hard stop |
| 600 | OUT | (0, 0.92, 0) | into the run | | |

Gap leap, as shares of its flight time: PUSH 0.12 (right foot drives, hips 0.84, arms back), DRIVE 0.3 (left knee forward and up,
right leg straight behind), STRIDE 0.55 (legs split, trunk leaning in, gun forward, left arm out), REACH 0.85 (both feet come
forward to meet the floor), ABSORB +130 ms (deep, hips 0.62, a hand to the floor after a drop), RISE +300 ms.

### 4. Smoke drop (0.8 s)

| ms | Pose | Body | Arms and head |
|---|---|---|---|
| 170 | REACH | hips 0.9, twist +0.2 | left hand to the canister at his left hip; carbine one-handed, low, still on the player; eyes up |
| 300 | PULL | hips 0.92, twist -0.4 (winds across) | left hand up to the right shoulder: the pin snaps out |
| 420 | SLAM | hips 0.72, bend 0.5, twist +0.15 | left arm whips down and forward; the canister leaves at 400 |
| 620 | SINK | hips 0.56, bend 0.55, knees wide | left hand near the floor, head low, eyes on the player as the cloud rises |
| 800 | GONE | hips 0.8 | into the crouched stalk |

### 5. Combat roll (aimed at from over 10 m; 0.6 s, 2.4 m) and slip step (closer; 0.34 s, 1.3 m)

Roll (to his left): DIP 80 (hips 0.7, leans left), ENTRY 160 (roll -1.6, tucked), OVER 270 (roll -3.2), UNDER 380 (roll -4.8,
feet reaching), UP 470 (upright crouch, right foot ahead, gun already on the player), STAND 600.

Slip step: LOAD 60 (hips 0.86, weight on the push foot), SLIP 170 (both feet skim, trunk and head tilted **back the way he
came** by 0.28 so the head lags the body, gun never leaves the player), CATCH 260 (lead foot plants, hips 0.82), SET 340.

### 6. Patching a teammate (1.4 s)

KNEEL 260 (left knee down by him, carbine resting low in the right hand), IN 440 (left hand drives the injector into his neck;
head bent to him), PUMP 700 and 920 (hand draws back 8 cm and presses again), OUT 1100 (hand away, **head already back on the
player**), RISE 1400.

### 7. Swagger (a loop over the ordinary walk)

Carbine laid back on his right shoulder in one hand, muzzle up and behind. Left arm swinging loose and wide. Shoulders roll
with each step (twist 0.2), hips sway, chin up, head turned to the player. Comes in over 350 ms. Drops in 140 ms the moment
anything threatens him, and the gun is back in two hands.

### 8. Stalk (quiet approach)

Low and forward (hips 0.13 down, bend 0.32, head level), carbine up, short steps, footsteps barely audible.
