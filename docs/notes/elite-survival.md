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

## Wounded (`survivalRescue.ts`)

Every 0.5 s each downed Elite (not an Advisor) is judged: **go**, **wait** or **hopeless**.

- **Hopeless:** burnt out of the fight or past saving; two failed tries; or less on his bleed clock than reaching and
  hauling him takes (plus 2 s). Said on the radio, and nobody is ever sent. The clock stops once hands are on him.
- **Wait:** nobody free to drag; the player within 6 m of him with a clear line; seen by the player (under 42 m) with no
  shield and no smoke; a spine or pelvis casualty with the player within 18 m; a fresh kill lane with no shield.
- A man under 35% health, or short a leg, is never picked to drag (the try would be called off as it began and count
  as one of the casualty's two).
- **Go:** one rescue a team. A shield bearer (within 16 m) plants 1.5 m in front of him and the dragger does not move until
  the shield is within 1.2 m of its place. With no shield free and 5 s to spare they wait for one that is near; otherwise
  the dragger throws smoke (2 a Corpsman) and waits 1.2 s for it. Out of the player's sight he just goes.
- Drag: backwards, one-handed, gun on the threat, to a hidden spot within 14 m (behind by choice, never toward the player)
  or 7 m straight back. Corpsman 2.4 m/s, treats 2 s, 65% health; anyone else 1.9 m/s, 3.5 s, 50%.
- **A failed try** (dragger hit hard, knocked down or under 35% health; player within 6 m; shield flanked for 0.6 s): 12 s
  lockout, the spot is a kill lane for 12 s, and the second failure writes him off. Cover that never forms is not a try.

## Fire (`survivalFire.ts`)

Each Elite has a coating, 100 to start. A burn costs 30 rolled out, 15 foamed; below 25 it is **breached**.

| | Burns | What he does |
|---|---|---|
| Plain suit | 1st, 2nd | Says it flatly, drops after 0.6 to 1.5 s, rolls (2.3 s), fights on (coating 70, 40) |
| | 3rd | Breached: cries out, then a shambling, moaning burn survivor |
| Coated | 1st to 4th | Each costs 0.6 as much; the 5th breaches |
| Foamed | | A foamed 3rd burn leaves 25: still fighting |

- Flamethrower stream wears 12 a second. White phosphorus and thermite wear 35 a second and cannot be rolled out; they are
  the counter to coated suits. The Pyrotech takes only those.
- **Screaming words only when past saving** (or once as the breach line). After 1.2 s of it a mate within 14 m ends it, and
  the kill is the fire's (`source: 'burn'`), so the player is paid as if he had burnt out. The same for a garrison man the
  fire is finishing (within 10 m).
- **Extinguishers** (with the fire adaptation): the Corpsman and one more a team, 3 charges, 6 s between uses, goes up to
  9 m, sprays from 2.3 m, fire out 0.7 s into the spray. The burning man holds still for it (2.2 s at most).

## Deserters and the lift (`survivalDiscipline.ts`)

- Any garrison man an Elite sees (40 m) running or giving up is **written down** until dealt with. One Elite each, two
  chases at once on the map, the rest queued. A man on the list cannot quietly rearm.
- An Elite within 12 m of the player with a clear line is in the fight and does not go; contact breaks when the player is
  unseen 2 s or past 16 m.
- Gun to his head from 3 to 7 m, 1.8 s. He turns back 60% (75% with a Morale Officer alive, 35% under heavy Dread) with
  morale 38 and 6 s of not breaking; else three rounds. Men within 10 m lose 8 morale and will not run for 8 s.
- The execution is `ally_elite_discipline`: no money, score, penalty or Dread, for or against the player.
- **Stopping it:** hitting, killing or flashing the Elite mid-warning saves the man (stays kneeling, +150 score). They come
  back for him 6 s later; he is not paid for twice. Anything else that puts the Elite off pays nobody.
- Lift: garrison within 16 m of a fighting Elite take 35% less fear, recover 50% faster, +15 ceiling, +10 once.

## Adapting (`survivalAdapt.ts`)

Counted over a round, worn from the next, announced by the first man to arrive, kept for the run.

| Id | Earned in a round by | What they bring |
|---|---|---|
| `fire` | 3 Elites set alight, or 4 fire kills | Coated suits and hip extinguishers |
| `flash` | 2 Elites caught in the player's flash | Shuttered visors: 15% of the daze |
| `sniper` | 6 head hits that are 40% of hits, or 3 head-shot kills | Bolt-on visor plate (55 health) over the face |

`sniper` is shared with tactics (it also earns it from long-range kills).

## Two ideas of the builder's own

1. **Self-tourniquet:** a downed man nobody can come to yet ties off his own wound (1.2 s) and buys 9 s.
2. **The medic's kit:** when a Corpsman dies, a squadmate within 14 m takes the pack off the body and does the job
   (smoke, extinguisher, faster revive).

## Hooks added to shared files

`Enemy.burnRules` and `flashScale`; `EnemyManager` (burn multipliers, no spread from a sound coating, `eliteBody.stunt`);
`damage.ts` (flame multiplier, `PlateSpec.over` met first); `alwaysOn.ts` (a posed Elite, `eliteBody.scripted`, stays off
the physics muscles); `outpost/index.ts` (ordinary rescue skips Elites, discipline kills ignored); `suppression.ts` and
`mattockFire.ts` (`flashScale`, event `weapon:flash`); `ui/runreport.ts`; `comms.sayElite(..., only)`; `fx.foam`; sound
`elite_extinguisher`; `elite/weapons.ts` (mercy and execution attacks, so guests can replay them). Exports for others:
`survivalBusy(state)`; events `elite:fire`, `elite:roll`, `elite:foam`, `elite:mercy`, `elite:deserter`, `elite:rescue`.

## Checking it

- Lab, "ELITE SURVIVAL TESTS": Casualties, Burn him, Burn past saving, Extinguisher, Deserters, and the three adaptations.
- `survival.test.ts`, `survivalDamage.test.ts`.
- In the real game: `tools/scripts/elite-survival.mjs` (15 checks, URL in its header).
- Films: `tools/scripts/elite-survival-clip.mjs` (the formation brain is held still so actors stay in frame).

## Not built

- **Co-op:** guests do not yet see the roll, the foam, the posed jobs or the added gear, and a guest's flash ignores the
  shutters. The host's events are there for whoever does it.
- Shooting a hip canister to burst it.
- The adaptations have not been earned across real Overtime rounds, only in tests and by hand.
