# Elite Troops: survival (rescue, fire, discipline, adapting)

Code: `src/enemies/outpost/elite/survival*.ts`. Design: `docs/proposals/elite-troops.md` sections 0, 6, 7 and 8.

## Poses (written first, then built)

Times in milliseconds from the start of each motion. "Prone" is lying flat on his front. A posture is applied over the
normal animation (`HumanoidAnimator.scriptPosture`), so gait, flinches and wounds keep running on top.

### 1. Stop, drop and roll (calm, deliberate; 2.3 s)

| t | Pose | Body | Hands and gun | Head |
|---|---|---|---|---|
| 0 | STOP | Halts where he is, hips sink a little (0.06 of height), slight bend | Both hands pull the gun in tight to his chest, muzzle hanging | Looks down at the flame on his chest |
| 100-400 | DOWN | Goes flat onto his front, legs straight | Arms folded under the chest | Chin down |
| 520-860 | ROLL 1 | Whole body turns 180 degrees about his own long axis to his left, onto his back, sliding 0.3 m that way | Arms folded, elbows in | Tucked |
| 860-1340 | ROLL 2 | Turns back through his front to 40 degrees past, other side. Fire is out at 1080 | Folded | Tucked |
| 1340-1550 | SETTLE | Back onto his front | Folded | Lifts to look for the threat |
| 1550-1850 | PUSH UP | One knee down, lead foot planted | Hands back on the gun | On the player |
| 1850-2300 | RISE | Standing, weapon up | Ready | On the player |

What it is for: the player reads "he is not panicking, he is dealing with it", and has a 2 s opening to shoot him.

### 2. Held still for the extinguisher (the burning man)

Stands, squares to his mate, both arms held out from his sides at hip height, elbows out, head up. Does not move. Reads as
"foam me".

### 3. Extinguisher (the carrier; 1.6 s)

| t | Pose | Body | Hands | |
|---|---|---|---|---|
| 0-200 | REACH | Stops 2.2 m short, square to the man | Left hand down to the canister on his hip; right keeps the gun low at the hip | |
| 200-350 | UP | Lead foot forward, slight lean in | Left hand with the nozzle at chest height, arm nearly straight at the man | Hiss starts |
| 350-1400 | SWEEP | Holds the lean | Nozzle sweeps chest to knees and back twice | White jet; fire out at 700 |
| 1400-1600 | STOW | Straightens | Left hand back to the hip, gun up | |

### 4. Screen (the shield bearer)

Faces the player, braced half crouch (hips 0.1 lower, lead foot out), shield square. Walking backwards with the drag he
stays upright enough to step (hips 0.06 lower).

### 5. Drag (one-handed, gun still on the threat)

Faces the casualty and walks backwards. Hips low, trunk bent forward; **left hand** reaches down to the casualty's collar;
the right hand keeps the gun up, pointing past the casualty toward the player. The casualty slides along 1.1 m ahead of him.

### 6. Treat

Kneels at his side (the existing revive pose: both hands working on the chest), with a short injector hiss and red light.

### 7. Mercy shot (1.0 s)

Turns to the burning man, raises the gun to his head and holds 0.6 s (head tipped down a little), one shot, holds a beat,
turns back to the fight.

### 8. Deserter warning (1.8 s) and what follows

Squares up 3 to 6 m from him, lead foot forward, trunk leaning into the threat, gun levelled at his head, a thin red line from
the muzzle to the head. At 900 ms a short jab of the gun toward him. The deserter stops dead and turns to face him, hands up
(running) or cringing (already kneeling).
- **Comply:** the Elite drops the muzzle and points with his left arm at the player; the man goes for his gun.
- **Refuse:** three rounds, 80 ms apart, into head and chest; the Elite holds 400 ms and turns back.

### 9. Taking the dead medic's kit (1.2 s)

Kneels at the body (revive pose, no pumping), then stands with the medic's pack on his back.
