# Katana executions: the build plan

A plan, not built yet. With the katana in hand, tap F plays a katana kill: a quick stab-and-twist on a man lying on the floor,
and one of seven full scenes on a man on his feet or knees. Every scene ends with a blood shake.

Read first: `CLAUDE.md`; `docs/notes/executions.md` (executions as built); `docs/proposals/executions-build.md` (the first
plan, whose rules and views this one reuses). Planned against `origin/dev` 3e86e498e, with branch `executions-v2-polish` read
beside it. Ignore every time estimate. The check costs in section 9 are measured costs, not estimates of the work.

Contents: 1 the owner's decisions · 2 what the code does today · 3 which scene for which man · 4 what the engine cannot do
yet (five code pieces) · 5 contracts and who owns which file · 6 how to read a scene table · 7 the scenes, moment by moment ·
8 the team and the order · 9 finish lines, views and costs · 10 do not · 11 briefs · 12 for the owner.

---

## 1. The owner's decisions (final)

- **Every execution is a tap of F.** There is no hold.
- On a man lying where he fell (a ragdoll, or floored), tap F is the quick finisher: today the head stomp.
- On a prisoner, a cowering man, a panicked man or a dying man on his feet or knees, tap F is a full scene.
- **With the katana in hand:**
  - The quick finisher is a **downward stab and twist**: reverse grip, plunge, twist, a blood spray, pull free. Quick, like
    the stomp. It replaces the stomp only while the katana is out.
  - The full scenes are seven, all wanted: **quiet draw, kneeling beheading, skewer and lift, thousand cuts, rising split,
    disarm and cut, spin cut**.
  - **A blood shake ends every katana execution:** a flick that throws the blood off the blade and leaves a red line on the
    floor.
- **No slow motion, no hit-stop, no time scaling.** Speed is sold with wind-ups, afterimages, a beat of stillness and the
  delayed split.
- Single player only. Head stomps stay for every other weapon.

## 2. What the code does today

Checked in the code, not taken from the notes (parts of `docs/notes/executions.md` still describe the old hold).

**Tap F is already how it works.** `Weapons.meleePress()` (`src/weapons/Weapons.ts`) is the one place F is decided:

1. If the executions system offers a man (`meleeHold.offer()`), it starts a scene at once (`meleeHold.begin()`).
2. Else the bayonet, if fitted.
3. Else the kick.

`executions/hold.ts` (`TAP`, `EXECUTE`, `ringFill`) is dead code: only two test files import it (`hold.test.ts` and a
case in `executions.test.ts`). The interface
is still called `MeleeHold` and the fields `holdOn`, `holdState` remain in `index.ts`. They are names only. The prompt on a
target is `[F] Execute`.

**How tap F picks the quick finisher or a full scene.** It does not look at the key. It looks at the man's body
(`targets.ts`, `execState` then `BODY_OF`):

| His state | Body | Scenes that list this body today |
|---|---|---|
| `downed`: a physics ragdoll on the floor or getting up, and hurt, dazed or maimed | `downed` | `stomp` only |
| `floor`: floored or crawling prone (a scripted pose) | `floor` | `stomp` (weight 1.6), `floorPistol`, `floorKnife` |
| `surrendered` (a prisoner on his knees), `cower` | `kneel` | `pistol`, `knife`, `grenade`, `headRip` |
| `mortal`, `hurt` (dazed, or at 40 % health or less), `panic` | `stand` | `pistol`, `knife`, `grenade`, `headRip` |

`pick.ts` then draws one of the allowed scenes by weight. The weapon in hand only makes one kind likelier (`WEAPON_BIAS`: the
katana, id `sword`, makes the `knife` scene 3 times as likely). Each of the last two picks is 0.15 times as likely, and never
the same three running. **There is no way today for a weapon to own a set of scenes.** That is piece E1.

Three places treat the stomp specially by its id (`index.ts`: `placeFor`, `keepBodyInPlace`, `stompContactValid`): stand
beside his head where he lies, leave his ragdoll alone, call it off if a blast throws him away. A katana finisher needs the
same three, by a scene field, not by id.

**A scene** (`executions/scene.ts`, `ExecScene`) is data plus hooks: camera keys, left and right hand keys, prop keys, victim
posture keys, cues (sound, shake, blood, wound mark, voice), one kill, and `hooks.frame` for exact contact. The core glides the
player to a stand spot over 0.2 s, aims the look at a point on him every frame while he lives, eases both cameras to one field
of view, and after the kill holds the look 0.15 s and eases it level by the end. Limits: length at most 1.6 s, standing
distance 0.50 to 0.62 m, a palm at most 0.69 m from the eye. The player is held in place: **the core cannot move the player
during a scene.**

**The hands** (`src/weapons/viewmodels/execution.ts`, `ExecHands`): both arms are driven by palm targets. Props are a second
Ultramag, Shiv and frag, each hung rigidly from one hand at one grip socket. **There is no katana prop, no two-handed grip
and no reverse grip.** The arms and props are drawn over the world, so a blade pushed into a body shows in front of it unless
the blade is cut short at the skin (the knife scenes shorten the Shiv's blade by hand for this).

**The katana** (`src/weapons/viewmodels/models/sword.ts`, weapon id `sword`): blade 0.86 m along the model's -Z, curved 3 cm,
the edge on -Y; hilt 0.27 m; hand socket `gripR` just behind the guard and `gripL` 15 cm further back by the pommel. Parts
`steel` (the sword) and `energy` (emitter hilt and a blade of light, part `beam`, mod `swordEnergy`). The energy blade leaves
a 0.11 s trail of light; the steel blade leaves none. **There is no sheath.**

**Gore:**

- `gore.slice(char, point, normal, damage)` (`src/gore/sliced.ts`) bakes his pose, cuts the mesh on one plane and replaces
  him with two rigid pieces. They hang together for a fixed 0.14 s (`SliceTuning.holdSeconds`), then the upper one slides
  off at 1.9 m/s. A kill becomes a slice when its `DamageInfo.slicePlaneNormal` is set (`src/enemies/damage.ts`). With
  `vaporize` too (the energy blade) the halves burn away and nothing bleeds. One cut costs about 5 ms. **One plane only, the
  hold cannot be set, and a scene's `KillSpec` cannot ask for a slice.**
- `gore.sever(char, 'head', damage)` takes a head off whole as a loose physics piece (the head rip uses it), and the neck
  stump spurts on its own (`src/gore/spurt.ts`).
- `gore.blowOut(char, damage)` opens the trunk at one spot with guts and pieces. **There is no long torn-open wound.**
- `gore.bleedWound(char, bone, point, 3, …)` starts an arterial rope of blood from a wound on a living man. **There is no
  wide pulsing throat spray.**
- `BloodField.castOff` (`src/gore/blood.ts`) lays a line of drops on the floor, but only gore's own code can call it.
- `fx.slash(center, normal, start, arc, radius, kind)` draws a crescent of light in the world (the katana's swings use it).

**Branch `executions-v2-polish`** (6 commits ahead of dev, not merged): the stomp reworked to a bent-knee push kick (0.84 s,
`legs.ts`), the head rip reworked (hands on the true sides of his head, a trophy beat), and new sound ids in
`src/audio/catalog.ts`: `exec_knife_stab`, `exec_knife_twist`, `exec_knife_rip`, `exec_neck_snap`, `exec_head_rip`,
`exec_head_strain`, `stomp_crunch`, `stomp_splat`, `stomp_sub`. It changes **nothing in `scene.ts`, `index.ts` or `pick.ts`**:
the scene contract is the same. What it means for this job: build on a base that has it merged, because it edits
`catalog.ts` (piece E4 does too) and the stab-and-twist wants `exec_knife_twist` and `exec_knife_rip`. If it is not merged
when this starts, use `flesh_slosh` and `flesh_tear` in their place and swap later.

## 3. Which scene for which man

Scene ids (also the damage source, `execute_<id>`):

| Id | Name | Bodies |
|---|---|---|
| `katanaStab` | Stab and twist (the quick finisher) | `downed`, `floor` |
| `katanaDraw` | Quiet draw | `stand` |
| `katanaBehead` | Kneeling beheading | `kneel` |
| `katanaSkewer` | Skewer and lift | `stand` |
| `katanaCuts` | Thousand cuts | `stand`, `kneel` |
| `katanaRise` | Rising split | `stand`, `kneel` |
| `katanaDisarm` | Disarm and cut | `stand`, and he must still hold a gun |
| `katanaSpin` | Spin cut | `stand`, `kneel` |

**The rule (piece E1):** every katana scene carries `weapons: ['sword']`. When the weapon in hand is in the `weapons` list of
at least one scene that can be played on this man, only such scenes are drawn from. So with the katana out the stomp, pistol,
knife, grenade and head rip never play; with any other weapon no katana scene plays. If no katana scene fits a man (no room,
no gun to knock away), the ordinary set plays, so F never does nothing.

Weights by state, katana in hand:

| His state | Body | Scenes and weights |
|---|---|---|
| `downed` (ragdoll, hurt) | `downed` | `katanaStab` 1: always |
| `floor` (floored, crawling) | `floor` | `katanaStab` 1: always |
| `surrendered` (prisoner) | `kneel` | `katanaBehead` 3 · `katanaCuts` 1 · `katanaRise` 1 · `katanaSpin` 1 |
| `cower` | `kneel` | `katanaBehead` 2 · `katanaCuts` 1 · `katanaRise` 1 · `katanaSpin` 1 |
| `mortal`, `hurt` | `stand` | `katanaDraw` 1 (needs room) · `katanaSkewer` 1 · `katanaCuts` 1 · `katanaRise` 1 · `katanaSpin` 1 · `katanaDisarm` 1 (needs his gun) |
| `panic` | `stand` | the same, with `katanaDisarm` 3 |

- **Room:** `katanaDraw` moves the player 2.9 m, past him. It is offered only when the whole path and the end spot are free
  (E1 checks at placement). Against a wall it is simply not in the draw.
- **His gun:** `katanaDisarm` is offered only while he still holds a long gun (`PickFacts.armed`). Many panicked men have
  thrown theirs away; they get the other scenes.
- **No repeats:** among katana scenes the last scene played weighs 0 whenever another is allowed, and the one before it
  0.3. A prisoner gets the beheading most often but never twice running if another prisoner follows at once. With one
  scene allowed (the stab) it repeats, as the stomp does.
- **The energy blade** (`swordEnergy` fitted) plays the same scenes with the same picks. What changes, everywhere:

| | Steel | Energy blade |
|---|---|---|
| The blade | part `steel` | part `energy`; the beam flickers; hum `railgun_charge_loop` as in play |
| Afterimage | a pale ribbon behind the edge, 0.18 s | a cyan ribbon, 0.24 s, and crescents of kind `wave` |
| A cut line on him | a thin red line | a thin glowing orange seam |
| A slice | halves bleed | halves burn away (`vaporize`), sparks, no blood |
| A kill that is not a slice | ragdoll | the body floats up and burns away (the weapon's own rule) |
| Throat spray, torn belly | blood | sparks, embers and smoke; the wound's rim glows |
| Blood shake | blood off the blade, a red line of drops | sparks off the blade, a thin scorch line that fades |
| Sheathing (quiet draw) | into a sheath, a click | the beam snaps off, a click |
| Swing sounds | as listed | each adds `lance_plasma` at pitch 1.35, volume 0.3 |

## 4. What the engine cannot do yet

Five code pieces. Each goes to a code builder (Opus), never to a scene builder. Each owns its files alone (section 5).

### E1. The core: katana scenes in the executions system

Files: `src/enemies/outpost/executions/scene.ts`, `index.ts`, `pick.ts`, `place.ts`, `registry.ts`, `placeholder.ts` and
their tests; **delete** `hold.ts`, `hold.test.ts` and the hold case in `executions.test.ts`; eight placeholder scene files and
`scenes/katanaShake.ts`;
`src/sandbox/executions.ts`; one row in `src/lab/panel.ts`; `tools/scripts/exec-sheet.mjs`, `exec-still.mjs`,
`exec-measure.mjs`; `src/core/gameplay.ts` (types only); the file that owns `Outpost.dropped.drop` if a thrown gun needs a
velocity; `docs/notes/executions.md` (fix "The key" to tap F; add a "Katana" section).

1. **Weapon sets.** `ExecScene.weapons`, and the rule of section 3 in `pick.ts`, with the no-repeat rule for such sets.
2. **Eight ids** in `ExecId`, `EXEC_IDS` and the registry, each file `export default placeholder('<id>')` with
   `weapons: ['sword']`, so a scene builder replaces the body of one file and touches nothing else.
3. **Blade limits.** `ExecScene.blade: true` picks wider ranges: standing distance 0.50 to 1.50 m, kneeling 0.45 to 1.30,
   floor and downed 0.45 to 0.90; length up to `MAX_LENGTH_BLADE` = 2.1 s (section 12, question 1). Other scenes keep 1.6.
4. **Kill by slice.** `KillSpec.slice` (a plane in his body axes) sets `DamageInfo.slicePlaneNormal` and the point; `more`,
   `hold`, `part` and `slide` go into `DamageInfo.sliceOpts` for E3. With the energy blade fitted every katana kill carries
   `vaporize`.
5. **The player moves.** `ExecScene.steps`: keys of metres forward and right of the stand spot. The core carries the parked
   player along them. `place.ts` refuses the scene unless a capsule (0.45 m, 1.8 m) fits at every key, the floor is within
   0.35 m, and a waist-high sweep along the path meets no wall (the victim himself does not block it).
6. **The look lets go.** `CamKey.free` 0..1: at 1 the look keeps the direction it had and no longer aims at him; back to 0
   it turns to him again the short way. And the player's yaw is wrapped to within one turn when a scene ends (the spin cut
   adds a full turn).
7. **A man lying where he fell.** `ExecScene.ground: { anchor }` replaces the three `id === 'stomp'` tests; `stomp` gets
   `ground: { anchor: 'head' }` and plays exactly as before (its tests must not change).
8. **His gun.** `ExecScene.keepsGun` skips the drop at the start; `api.dropGun(dir, speed)` drops it thrown.
   `PickFacts.armed`, `PickFacts.energy`.
9. **Points on him:** `core` (chest bone, no offset), `nape` (back of the neck), `throat` (front of the neck), `flankL`,
   `flankR` (the sides of the belly), `gun` (midway between his hands).
10. **Two hands on one prop, and a chosen grip.** A hand key may be anchored `{ grip: 'katana', socket: 'gripL' }`: that
    hand is put on the prop's other socket after the prop's own hand is placed. `PropKey.socket` picks the socket the prop
    hangs from (`gripR`, or `gripRrev` for a reverse grip).
11. **Scene helpers on `SceneApi`** (thin wrappers that turn his body axes into the world and call E2 and E3):
    `api.katana` (pose, clip, trail, blood, beam), `api.topOf`, `api.cutLine`, `api.tear`, `api.throatSpray`, `api.flick`,
    `api.crescent`, `api.precut`, `api.energy`. Each is a no-op when its engine piece is missing, so E1 can be built and
    tested before E2 and E3 land.
12. **New numbers in `metrics()`**, so the finish lines are machine checks: `bladeRoll` (the katana joins the props whose
    twist is measured), `edgeLead`, `windup`, `cutTip`, `stop`, `gripErrL`, `planeErr`, `flick` (defined in section 9).
    `ExecScene.cuts` marks the windows they are measured in.
13. **Sandbox:** `&weapon=sword` puts the katana in hand, `&energy=1` fits the energy blade, `&armed=1` leaves a standing
    man his gun; `exec=` takes the eight ids; `state=downed` and `floor` work with `katanaStab`.

### E2. The katana in the scene's hands

Files: `src/weapons/viewmodels/execution.ts` and its tests; `src/weapons/viewmodels/models/sword.ts`; new
`src/weapons/viewmodels/models/saya.ts` (the sheath) and `src/weapons/viewmodels/katanaKit.ts` with tests;
`docs/notes/viewmodels.md`.

1. **Prop `katana`:** a second Tachi built at load like the other props. `setKatana({ energy })` shows `steel` or `energy`.
2. **New sockets on the Tachi:** `gripRrev` (the same place on the hilt as `gripR`, the fist turned over, so the blade
   leaves the little-finger side), `pommelL` (a left palm flat on the end of the pommel), `guard`, `tip`, and `mono` (the
   cutting part, 20 cm back from the tip).
3. **A blade that can be cut short:** `clipBlade(metres | null)` hides everything further from the guard than that, steel
   or beam, without touching the mesh for good. This is what makes a stab read as going in.
4. **Afterimage:** `trail(on, life)`: the ribbon the energy blade has today (`bladeTrail`), made to work for the steel
   blade too, pale for steel, cyan for energy.
5. **Blood on the blade:** `bladeBlood(0..1)`: a red sheen on the last third, wet; 0 clears it (the flick). Use the gun
   blood coat that exists (`viewmodels/blood.ts`) if it reaches a prop, else a tint on the blade's own material.
6. **The beam's length:** `beam(0..1)` for the energy blade's snap off and on.
7. **Prop `sheath`** (steel only), a new model to the model quality bar: a curved lacquered scabbard 0.90 m long that
   follows the blade's curve, oval section 3.6 by 2.4 cm with a bevelled profile, a steel collar 1.2 cm long at the mouth,
   a steel cap 3 cm long at the far end, a cord knob 14 cm from the mouth; three materials (dark lacquer, steel, cord); no
   glow. Sockets `mouth` (a left hand ringed round the mouth) and `line` (the axis a blade slides in on).
8. **`katanaKit.ts`**, pure maths, no game imports beyond the hand layer:
   - `poseKatana(hands, guard, dir, edge, grip)`: puts the right hand so the guard is at `guard`, the blade points along
     `dir` and the edge faces `edge` (all view space). `grip` is `'two'`, `'one'`, `'reverse'` or `'reversePommel'`.
   - `bladeArc(out, pivot, normal, radius, a0, a1, u)`: guard position and blade direction part way along an arc in one
     plane, so a 100 degree cut is one call a frame and not six keys.
   - `sheathLine(...)`: the katana's pose for a given depth into the sheath, so the blade never passes through its wall.

### E3. Gore for katana kills (risky: second-agent review)

Files: `src/gore/sliced.ts`, `src/gore/index.ts` (new methods and `slice`), `src/gore/cut.ts` only if needed, new
`src/gore/katana.ts`, tests beside them; `src/core/contracts.ts` (`GoreSystem` additions, `DamageInfo.sliceOpts`);
`docs/notes/gore.md`.

1. **Many planes in one cut.** `slice` reads `damage.sliceOpts.more`: up to 3 more planes, each cutting every piece the ones
   before made. At most 10 pieces; smaller than 6 cm across are dropped as blood. Pieces count toward the halves cap.
2. **Prepared ahead.** `precut(char, planes)`: the cut worked out over the next frames, one plane a frame, from his pose
   now, while he is still drawn as himself. If his pose has moved more than 2 cm when the slice comes, it is cut afresh.
   The frame the pieces appear on costs at most 12 ms.
3. **The hold and the parting.** `sliceOpts.hold` (seconds the pieces hang together, default the 0.14 of today, up to
   0.6), `part` (speed apart across the cut, default 0.55 m/s) and `slide` (speed along it, default 1.9). During a hold
   longer than 0.14 s nothing drifts: no gravity, no speed. With several planes the pieces let go one after another over
   0.12 s and each gets its own small push out from the middle of the trunk, 0.4 to 0.9 m/s: he comes apart, he does not
   burst. No piece faster than 2.5 m/s.
4. **A cut line on a living man.** `cutLine(char, point, normal, glow?)`: where the plane meets his skin, a thin line (about
   8 mm wide) round the part of him facing the camera side it is given, with three slow drips; `glow` makes it an orange
   seam and no drips. He is not hurt and nothing else changes. At most 6 lines a man.
5. **A torn-open belly.** `tearOpen(char, from, to, damage)`: one long opening from `from` to `to` (the navel to the
   flank, about 30 cm), deep enough to show the inside, guts hanging out of it, and a spray of pieces the way the blade
   went. Built from the layer under the skin that `blowOut` uses (three overlapping craters along the line is the
   expected way). The body stays in one piece: it must never also be torn in half at the waist.
6. **The throat spray.** `throatSpray(char, dir, opts)`: from the front of the neck, a wide flat fan of blood along `dir`
   that beats 3 times in 0.6 s and reaches 1.2 m, each beat weaker; an arterial rope with it (`spurt.ts`) for 2.5 s that
   goes on from the ragdoll; a sheet on a wall within 2.5 m; drops on the floor. With hands at his throat
   (`clutchWound`) the fan squeezes between the fingers at 0.6 of the strength.
7. **The blood shake's line.** `flickLine(from, dir, length, kind)`: a line of drops on the floor (`BloodField.castOff`),
   and six drops in the air off the point; `kind: 'scorch'` lays a thin scorch mark that fades in 2 s and throws sparks.
8. Everything honours `vaporize` (no blood; sparks, embers, a glowing rim) and the caps that exist (`SpurtTuning.max`,
   the halves cap, the decal budget). Nothing here runs in co-op.

### E4. Sounds

Files: `src/audio/catalog.ts`, `docs/notes/audio.md`, `docs/CREDITS.md` (nothing new to credit: stand-ins).

Eight new ids, each a `stack` of recordings already in the catalog (as `katana_stab` is), so no file is added and nothing
is generated. Real recordings can replace them later (section 12).

| Id | What it is | Stand-in recipe to start from |
|---|---|---|
| `katana_tap` | the edge laid on the back of a neck: a soft tick and cloth, 0.08 s | `gear_rustle` pitch 1.6, volume 0.4 + `katana_shing` pitch 1.4, volume 0.12 |
| `katana_thumb` | the guard pushed 2 cm out of the sheath: one small click | `katana_shing` pitch 1.8, volume 0.2, 0.06 s |
| `katana_clang` | the flat of the blade on a rifle | `impact_metal` + `sword_hit` pitch 1.15 |
| `katana_flick` | the blood shake: a short hard whip and a spatter | `sword_swing` pitch 1.8, 0.12 s + `blood_splatter` volume 0.5, delay 0.05 |
| `katana_sheath` | steel sliding into wood, 0.15 s, rising | `sword_windup` pitch 1.6, 0.15 s, volume 0.45 |
| `katana_click` | the guard meeting the sheath's mouth: one dry click | `katana_shing` pitch 2.2, volume 0.3, 0.05 s + `gear_rustle` pitch 2, volume 0.25 |
| `katana_throat` | a cut throat: a wet rush and a choke | `blood_spray_long` volume 1 + `blood_spray_jet` + `vox_choke` pitch 0.9 |
| `katana_energy_off` | the beam snapping off | `lance_plasma` pitch 0.6, 0.12 s, volume 0.4 |

### E5. Not a piece: what is already there

Listed so nobody builds it twice: the crescent flash (`fx.slash`), dash lines (`fx.dashStreaks`), blood on the lens
(`fx.lensBlood`), a head taken off whole (`gore.sever`), the neck stump's spurt, hands at a wound (`gore.clutchWound`),
the 0.14 s hold of a slice, the energy blade's burn-away, his voice line and its cut at the kill, the reward, the look
eased level after a kill.

## 5. Contracts and who owns which file

No two builders hold the same file. A scene builder edits its own scene file and its test, and nothing else in `src/`. A
change needed elsewhere is written `NEED: <file>: <what>` in the progress file and goes through the main agent.

| Files | Owner |
|---|---|
| `src/enemies/outpost/executions/` (all but the files below), `src/sandbox/executions.ts`, `src/lab/panel.ts` (one row), `tools/scripts/exec-*.mjs`, `src/core/gameplay.ts` | E1 |
| `src/weapons/viewmodels/execution.ts`, `models/sword.ts`, `models/saya.ts`, `katanaKit.ts`, their tests, `docs/notes/viewmodels.md` | E2 |
| `src/gore/sliced.ts`, `src/gore/index.ts`, `src/gore/cut.ts`, `src/gore/katana.ts`, their tests, `src/core/contracts.ts`, `docs/notes/gore.md` | E3 |
| `src/audio/catalog.ts`, `docs/notes/audio.md`, `docs/CREDITS.md` | E4 |
| `scenes/katanaRise.ts`, `scenes/katanaShake.ts` and their tests | the template builder |
| `scenes/katanaStab.ts`, `katanaDraw.ts`, `katanaBehead.ts`, `katanaSkewer.ts`, `katanaCuts.ts`, `katanaDisarm.ts`, `katanaSpin.ts`, each with its test | one scene builder each |
| `docs/notes/executions.md` | E1 writes the "Katana" section; each scene builder adds its own part at the end of it |
| `scenes/stomp.ts` and every other existing scene, `src/weapons/melee/*`, `src/weapons/Weapons.ts`, `src/enemies/damage.ts` | nobody: not edited in this job |

`scenes/katanaShake.ts` is the blood shake (section 7.0). The template builder writes it; the seven others import it and do
not edit it.

**What E1 adds to `scene.ts`.** Nothing is renamed or removed; old scenes compile untouched.

```ts
export type ExecId = /* the seven of today */ | 'katanaStab' | 'katanaDraw' | 'katanaBehead' | 'katanaSkewer'
  | 'katanaCuts' | 'katanaRise' | 'katanaDisarm' | 'katanaSpin';
export type VictimPoint = /* today's */ | 'core' | 'nape' | 'throat' | 'flankL' | 'flankR' | 'gun';
export type PropId = /* today's */ | 'katana' | 'sheath';
export type KatanaGrip = 'two' | 'one' | 'reverse' | 'reversePommel';

export type Anchor = /* today's */ | { grip: PropId; socket: string };   // this hand on the prop's other grip, every frame
export interface PropKey { /* today's */ socket?: string }               // the socket the prop hangs from in its hand
export interface CamKey { /* today's */ free?: number }                  // 0..1 of "aim at him" let go
export interface StepKey { t: number; fwd: number; right: number; ease?: Ease }   // metres from the stand spot

/** A plane through a point on him, in his body axes (x his left, y up, z his front). */
export interface SlicePlane { at: VictimPoint; off?: V3; normal: V3 }
export interface KillSpec {
  /* today's */
  slice?: SlicePlane;                 // the kill cuts him in two on this plane
  more?: readonly SlicePlane[];       // up to 3 more planes (thousand cuts)
  hold?: number; part?: number; slide?: number;   // seconds hung together; m/s apart; m/s along the cut
}
export interface PickFacts { /* today's */ readonly energy: boolean; readonly armed: boolean }

export interface ExecScene {
  /* today's */
  weapons?: readonly WeaponId[];      // offered only with one of these in hand, and then only such scenes are drawn from
  blade?: boolean;                    // the wider distances and the 2.1 s length
  steps?: readonly StepKey[];         // the player's body moves; every key must be free or the scene is not offered
  ground?: { anchor: VictimPoint };   // a man lying where he fell: stand beside this point, leave his body alone
  keepsGun?: boolean;                 // his gun is not dropped at the start
  cuts?: readonly {                   // when the blade cuts, for the metrics of section 9.2
    from: number; to: number;
    flat?: boolean;                   // flat side first on purpose (the bat on the rifle)
    tip?: number;                     // metres the point must travel, where less than 1.0 (a thrust, a tip cut)
    noWind?: boolean;                 // starts from the end of the cut before: no wind-up is measured
    noStop?: boolean;                 // runs straight into the next move: no stop is measured
  }[];
}

export interface SceneApi {
  /* today's */
  readonly energy: boolean;
  readonly katana: {
    pose(guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip): void;   // view space
    poseOn(at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip): void;    // world space
    clip(metres: number | null): void;   // the blade drawn only this far from the guard
    trail(on: boolean): void;            // the afterimage ribbon
    blood(amount: number): void;         // 0..1 on the blade; 0 clears it
    beam(amount: number): void;          // energy blade length 0..1
    tip(out: THREE.Vector3): THREE.Vector3;   // world
  };
  topOf(p: VictimPoint, out: THREE.Vector3): THREE.Vector3;   // the point on his drawn surface straight above the bone
  bodyDir(d: V3, out: THREE.Vector3): THREE.Vector3;          // his body axes to the world
  crescent(plane: SlicePlane, start: V3, arc: number, radius: number, kind: SlashKind): void;   // a flash on him
  cutLine(plane: SlicePlane): void;                           // E3
  precut(planes: readonly SlicePlane[]): void;                // E3
  tear(from: VictimPoint, to: VictimPoint): void;             // E3
  throatSpray(dir: V3): void;                                 // E3
  flick(length: number): void;                                // E3: from the blade's point, the way it was moving
  dropGun(dir: V3, speed: number): void;
}
```

**What E3 adds to `core/contracts.ts`:**

```ts
interface DamageInfo { /* today's */
  sliceOpts?: { more?: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[]; hold?: number; part?: number; slide?: number };
}
interface GoreSystem { /* today's */
  precut?(char: CharacterInstance, planes: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[]): void;
  cutLine?(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, glow?: boolean): void;
  tearOpen?(char: CharacterInstance, from: THREE.Vector3, to: THREE.Vector3, damage: DamageInfo): void;
  throatSpray?(char: CharacterInstance, dir: THREE.Vector3, opts?: { beats?: number; reach?: number }): void;
  flickLine?(from: THREE.Vector3, dir: THREE.Vector3, length: number, kind?: 'blood' | 'scorch'): void;
}
```

**What E2 adds to `ExecHands`:** props `katana` and `sheath`; `setProp(id, hand, show, socket?)`; `setKatana({ energy })`;
`gripTarget(id, socket, outPosition, outQuaternion)`; `clipBlade`, `trail`, `bladeBlood`, `beam`; and `katanaKit.ts`.

**Who calls what.** A scene reaches the game only through `SceneApi` and its own keys and cues. `api.katana.*` is E2's hand
layer. `api.cutLine`, `precut`, `tear`, `throatSpray`, `flick` are E3's gore, with his body axes turned into the world by
E1. A slice is never called by a scene: it is the scene's `kill` (or `api.killNow(spec)`) with `slice` set, so the death goes
through the damage model and is counted, rewarded and voiced once, as every execution is.

## 6. How to read a scene table

Written for a builder who has never seen the game. Read this whole section before any table.

### 6.1 Two sets of axes

- **View space** is fixed to the screen. `x` is right, `y` is up, `-z` is forward, away from the eye; metres from the eye.
  `(0.20, -0.15, -0.40)` is 20 cm right of the middle of the screen, 15 cm below it, 40 cm in front of the eye. At the
  scenes' field of view (76 to 78 degrees) a point is on screen when `|y| < 0.80 x depth` and `|x| < 1.28 x depth`; at
  40 cm in front of the eye the screen is 64 cm tall and 102 cm wide. A hand is **off screen below** at
  `(±0.24, -0.50, -0.30)`. A palm is never keyed further than 0.69 m from the eye while on screen (`REACH`).
- **His body axes** turn with him: `x` is **his left**, `y` is up, `z` is his front. He starts facing the player, so **his
  left is on the right of the screen.** "Screen right" and "his left" are the same side until he is turned.
- A slice plane is given by a point on him and a normal in his body axes. A plane with normal `[0, 1, 0]` is level. A
  plane with normal `[0.8, -0.6, 0]` is the line `/` on the screen (low on the left, high on the right), seen from the
  front; `[0.8, 0.6, 0]` is the line `\`.

### 6.2 The katana

| Part | What and where |
|---|---|
| Blade | 0.86 m, gently curved (3 cm). One sharp side, the **edge**, on the outside of the curve. The blunt side is the **back**. The wide side faces are the **flats**. |
| Cutting part | the last 20 cm before the point (socket `mono`). A good cut lands with this part. |
| Point | the tip (socket `tip`). |
| Guard | the round plate between blade and hilt (socket `guard`). Tables place the katana by where the guard is. |
| Hilt | 0.27 m of wrapped grip behind the guard, ending in the **pommel**. |

The tables give three things for the blade at each moment: **where the guard is** (view space), **where the blade points**
(from the guard to the point), and **which way the edge faces**. `api.katana.pose(guard, dir, edge, grip)` turns those into
the hands. Do not key the palms by hand.

**Grips:**

| Name | Right hand | Left hand |
|---|---|---|
| `two` | closed round the hilt just behind the guard, thumb toward the blade | closed round the hilt at the pommel end, 15 cm behind the right; both thumbs toward the blade |
| `one` | the same | off the sword: open, low on the left, or off screen |
| `reverse` | the fist turned over on the same part of the hilt: the blade leaves the **little-finger** side, so with the fist held thumb-up the blade points at the floor | off the sword |
| `reversePommel` | as `reverse` | palm flat on top of the pommel, fingers folded over it, pressing down |

Finger pose is `HANDS.hilt` for a hand on the hilt and `HANDS.open` for a free hand.

### 6.3 The eight laws of a cut

A scene that breaks one of these looks weak, and the measurements of section 9 catch each.

1. **Wind up first.** Before a strong cut the blade travels **away** from the target, to the far side from where the cut
   will end, at least 0.5 m at the point for a swing and 0.3 m for a thrust. The body goes with it: the camera sinks or turns
   the same way.
2. **Stop at the top.** The blade is still for 0.03 to 0.08 s at the end of the wind-up.
3. **The cut is fast.** The whole arc takes 0.05 to 0.10 s (3 to 6 frames). The point of a swing travels at least 1.0 m. Ease `in`:
   it speeds up into the target.
4. **The hands lead, the point trails.** The hands move 0.3 to 0.5 m; the point follows on a wider arc.
5. **The edge leads.** The sharp side faces the way the blade is moving for the whole cut, within 15 degrees. A blade
   moving flat-side first is a bat, not a cut. (One table asks for exactly that, once, on a rifle.)
6. **One plane.** The wind-up, the cut and the follow-through lie in one plane. The slice plane given to gore is that
   plane.
7. **Go through, then stop dead.** The blade carries on 20 to 40 cm past him and stops in under 0.05 s. It then stays
   perfectly still for at least 0.08 s. The stillness is what sells the speed.
8. **No rolling.** The blade does not turn about its own length during a cut. It may turn between cuts, while it
   recovers. Two tables ask for a turn on purpose (the twist in the stab, the wrist turn in the disarm); nowhere else.

An arc of 100 degrees in 0.08 s cannot be made from two keys: the core blends directions in a straight line, so the blade
would shrink and lean on the way. Drive every cut from `hooks.frame` with `bladeArc` (piece E2), one call a frame.

### 6.4 Exact and start values

- **Exact:** every time in the table, the order of events, the grips, the planes, and each contact ("the cutting part lies
  on his nape", "the blade passes through his belly point"). Contacts are made exact in `hooks.frame` from the live point
  on him (`api.point`, `api.topOf`), as the pistol scene puts its muzzle under his jaw.
- **Start values:** view-space guard positions, camera offsets and posture numbers. Tune them inside the three passes.
  When one is changed, the rule beside it still holds (on screen, in reach, wind-up distance, wrist limits).

### 6.5 His poses

Posture numbers (`postures.ts`): `bend` forward bend of the spine (negative arches back); `head` chin down (negative: head
back); `roll` leans to his right; `drop` hips lowered; `tremble` shaking; `claw` hands tearing at his own body; `hands: 1`
with `x, y, z` where the hands go, in arm lengths from each shoulder (out, up, forward). On the key: `pull` metres toward
the player (negative: pushed back), `lift` metres up, `yaw` radians turned (positive: his front turns to screen right),
`rate` how fast he gets there (9 normal, 22 to 30 a jolt).

Shapes that are known to read, and the ones this job adds:

| Name | Numbers | Looks like |
|---|---|---|
| `HANDS_UP` | `hands 1, x 0.14, y 0.44, z 0.06, flare 0` | fists up beside his head, elbows back (used by pistol and knife) |
| `HANDS_LOW` | `hands 1, x 0.08, y -0.52, z 0.10, flare 0` | arms slack at his sides |
| `HANDS_HALF` | `hands 1, x 0.12, y 0.10, z 0.14, flare 0` | hands half raised in front of him, frozen in mid-flinch (new) |
| `HANDS_BELLY` | `hands 1, x 0.03, y -0.28, z 0.28, flare 0` | both hands at his belly (new) |
| `HANDS_THROAT` | `hands 1, x 0.02, y 0.36, z 0.14, flare 0` | both hands at his throat (new) |

**The scarecrow bug.** The pistol scene's first version had `flare 0.9` with the hands out wide: his upper arms stuck
straight out sideways with the fists on the ends. **`flare` is 0 on every key in this job**, and `x` is never above 0.16.
Check the side view at the wind-up and at the contact: both elbows below the shoulders. His hands are fists; the model has
no fingers to open.

He never stands still like a dummy before the kill: a `tremble` of 1 to 2.5 while afraid. He never moves in the last 0.10 s
before a kill that makes a ragdoll (`ROOT_STILL`), so the hand-off does not pop.

### 6.6 The opening every scene shares

| t (s) | What |
|---|---|
| 0.00 | The tap. The core lowers the player's own katana out of view (gone by 0.18) and starts the glide. |
| 0.00 to 0.20 | The glide: the player is carried to the stand spot and turned to face him; the look goes to the framing's point on him; both cameras ease to the scene's field of view. His gun drops to the floor unless the scene keeps it. He blends into his first posture key. |
| 0.05 | His voice line (`say: 'victim'`: the core picks it by his state and cuts it on the kill frame). |
| 0.18 | The katana prop is shown in the right hand, off screen at low right `(0.24, -0.50, -0.30)`, already in the grip the table names, and starts up. The left hand starts off screen at low left `(-0.24, -0.50, -0.30)`. |

Tables start at 0.20 and say "after the opening". Every scene ends the same way too: both hands off screen below by
`drawAt`, the player's own katana drawn from `drawAt`, the player free at `length`, the look level again.

### 6.7 The columns

`t` seconds from the tap · **Hands** grip and what each hand does · **Blade** guard position, where it points, the edge ·
**Camera** offsets from "aim at him" (yaw positive turns left, pitch positive looks up, drop positive lowers the eye) ·
**Him** his pose · **Gore** the call and its moment · **Sound** catalog ids (bold ones are new, piece E4) and his voice.

## 7. The scenes, moment by moment

### 7.0 The blood shake (`scenes/katanaShake.ts`), used by all eight

A hard flick that throws the blood off the blade. `S` is the time it starts in each scene. It is one-handed: if the scene
was two-handed, the left hand opens and leaves the hilt at `S` and is off screen below by `S + 0.10`.

| t | Hands | Blade | Camera | Gore | Sound |
|---|---|---|---|---|---|
| S to S+0.08 | `one`. The right hand carries the sword up and across to the left from wherever the last cut stopped. | **Wind-up.** Guard to `(-0.06, 0.02, -0.40)`. The blade points up and left, 45 degrees above level, leaning 20 degrees away from the player. Edge faces down and right. | nothing | | cloth: `gear_rustle`, volume 0.3 |
| S+0.08 to S+0.10 | still | still (law 2) | | | |
| S+0.10 to S+0.17 | The right hand snaps down and to the right, 0.37 m in 0.07 s, ease `in`. | **The flick.** Guard to `(0.24, -0.20, -0.40)`. The blade whips through about 100 degrees and ends pointing forward, right and down: 35 degrees below level, 30 degrees right of straight ahead. Edge down. The point travels at least 1.2 m. | at S+0.17: `kick [0.008, 0.006]`, `shake 0.04` | | **`katana_flick`** at S+0.15 |
| S+0.17 | stops dead | stops dead (law 7) | | `api.flick(1.2)`: a line of drops 1.2 m long on the floor, starting about 0.9 m ahead and 0.5 m right of the player's feet and running on away to the right; six drops in the air off the point. `api.katana.blood(0)`: the blade is clean. | |
| S+0.17 to S+0.27 | still | still. At S+0.22 one last drop falls from the point. | | | `blood_drip`, volume 0.5 |
| S+0.27 to S+0.42 | The right hand lowers out of the bottom of the screen to `(0.24, -0.50, -0.30)`. Prop hidden at S+0.42. | follows the hand, no turn | all camera keys back to 0 | | |
| about S+0.45 | `drawAt`: the player's own katana starts up. Each scene's own header gives the exact time. | | | | |
| about S+0.60 | `length`: the player is free. Each scene's own header gives the exact time. | | | | |

- **Before the shake the blade is bloody:** every scene calls `api.katana.blood(1)` on its kill frame (0.6 on a cut that
  only draws a line).
- **Reads wrong, avoid:** a slow wave of the sword (the flick is 0.07 s or it is nothing); no stop at the end; the line of
  drops under the player's feet or behind them; the blade still red afterwards; the hand leaving the screen during the
  flick.
- **Energy blade:** nothing to shake off, so the flick throws sparks (`ctx.fx.sparks` at the point, 10, colour
  `0x8fe6ff`), `api.flick` lays a thin scorch line that fades in 2 s, and the sound adds `lance_plasma` at pitch 1.6,
  volume 0.25.

### 7.1 `katanaStab`: stab and twist (the quick finisher)

For a man lying where he fell: a live ragdoll (`downed`) or a floored man (`floor`). Reverse grip, the blade driven straight
down through his chest into the floor, a quarter turn, a spray, pulled free, a short flick.

- `bodies: ['downed', 'floor']` · `ground: { anchor: 'core' }` · `blade: true` · `weapons: ['sword']`
- Length **1.10** · kill **0.44** · `drawAt` **0.95** · fov 76
- Framing, both bodies: `{ dist: 0.45, aim: 'core', drop: 0.25 }`. The player stands 0.45 m to the side of his chest,
  sunk 0.25 m, looking down at about 68 degrees.
- **Where he lies is not known in advance.** He may be on his back, his front or his side. So every blade position here is
  given **from his body, not from the screen**: the blade is upright in the world (within 8 degrees) over his `core`
  point, and the table gives the height of the guard above `H = api.topOf('core')`, the top of his chest wherever it is.
  Use `api.katana.poseOn`. With the look this steep, the fists are in the upper middle of the screen and rise out of the
  top at the wind-up; that is right.
- Engine pieces used: E1 (`ground`, `topOf`, grips), E2 (`reverse`, `clip`), E3 (`flick`), `gore.bleedWound` (exists).
- `cuts: [{ from: 0.36, to: 0.44, tip: 0.40 }]`

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.18 to 0.31 | `reversePommel`: right fist round the hilt, blade out of the bottom of the fist; left palm flat on the pommel. Both rise together. | **Wind-up.** Upright, point down, over his `core`. The guard rises from 0.75 m to 1.05 m above `H`; the point ends 0.19 m above his chest. Edge faces away from the player. | from 0.20: `drop -0.04` (the body rises to load), `pitch +0.05` by 0.31 | ragdoll: left alone. Floored man: `tremble 2.0, rate 16` from 0.12 | | `gear_rustle` at 0.18, volume 0.6; `vox_pain` at 0.26, volume 0.6 |
| 0.31 to 0.36 | still | still at the top (law 2) | | | | |
| 0.36 to 0.44 | Both hands drive straight down the blade's own line, 0.44 m in 0.08 s, ease `in`. | **The plunge.** Upright all the way. The point meets his chest at 0.41 and the floor under him at 0.44: guard 0.61 m above `H`. From 0.41 the blade is drawn only down to his skin: `api.katana.clip(distance from the guard to H)` every frame. | at 0.44: `drop +0.07`, `pitch -0.07`, `kick [-0.06, 0]`, `shake 0.40`, `fov [4, 0.16]` | | | `katana_stab` at 0.36 |
| **0.44** | stop dead | buried, still | | jolts (the kill's own force) | **Kill:** `{ type: 'slash', region: 'chest', at: 'core', dir: [0, -1, 0], force: 20, over: 100 }`, no slice. `blood: 'core', amount 1.6, dir [0, 1, 0]`. `mark: 'core', severity 1.0, type 'slash'` at 0.43, one frame before the kill (a mark needs him alive). `api.katana.blood(1)`. | `exec_knife_stab`; `sword_flesh`; `vox_choke` |
| 0.44 to 0.52 | still | still: a beat with the blade in him | | | | |
| 0.52 to 0.64 | Both fists turn in place about the hilt, 90 degrees clockwise seen from above, ease `inOut`. The fists do not travel: the guard stays within 1 cm. | **The twist.** The blade turns 90 degrees about its own length (the one turn allowed here), still upright, still buried. | `shake 0.18` at 0.56 | | at 0.56: `ctx.fx.bloodJet(H, up, 1.6)`, `ctx.fx.bloodHit(H, up and to the right, 2.2)`: **the spray**, straight up past the blade. `ctx.gore.bleedWound(char, chest bone, H, 3, { normal: up, spurtPower: 1.2, duration: 1.5 })`: a rope of blood that goes on pulsing after the blade is out. | `exec_knife_twist` at 0.52; `flesh_slosh` at 0.56; `blood_spray_short` at 0.56 |
| 0.64 to 0.76 | Both hands pull straight up, 0.45 m in 0.12 s, ease `out`. The left hand leaves the pommel at 0.72. | **Pulled free.** Straight up its own line; no sideways move. The point clears his chest at 0.70; `api.katana.clip(null)` from then. | `drop` back toward 0, `pitch` to 0 | | at 0.70: `blood: 'core', amount 1.4, dir [0, 1, 0]`; two `ctx.fx.bloodDrip` off the point | `exec_knife_rip` at 0.68 |
| 0.76 to 0.84 | `reverse`, right hand alone. The wrist snaps the blade out to the right, 0.25 m in 0.08 s. | **Short flick.** From pointing down to pointing down and right, 40 degrees off upright. Edge leads. Stops dead at 0.84. | | | `api.flick(1.0)` at 0.84: a 1.0 m line of drops on the floor to the right of the body. `api.katana.blood(0)`. | **`katana_flick`** at 0.82 |
| 0.84 to 0.95 | hand down and out of the bottom of the screen | | `drop -0.25` by 1.08 (back to standing), all else 0 | | | |
| 0.95 / 1.10 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** the blade shown in front of his body after it has gone in (clip it at his skin every frame from
  0.41 to 0.70); a slanted stab (upright within 8 degrees); the fists circling during the twist (they turn in place); no
  rise before the plunge; a stab into the floor beside him (the hook follows `core` live: a ragdoll can still be
  settling); him sliding or snapping to a pose (a ragdoll is never posed).
- **If a blast throws him away before 0.41** the core calls the scene off with no kill, as it does for the stomp.
- **Energy blade:** the same. The entry is cauterised: sparks and embers in place of the two blood calls and no
  `bleedWound`; the body burns away after the kill.

### 7.2 `katanaDraw`: quiet draw

The sword starts in its sheath at the left hip. One dash past him with a single draw-cut. You stop behind him. Stillness.
The blood is flicked off. You look back at him over your shoulder while the blade goes home into the sheath. The click.
Then he splits on a slant and the halves slide apart. He is alive and standing, frozen, from the cut to the click.

- `bodies: ['stand']` · `blade: true` · `weapons: ['sword']` · `allowed`: head on; the steps must be free (E1 checks)
- Length **2.05** · the cut **0.45** · the click **1.50** · kill **1.52** · `drawAt` **1.88** · fov 76
- Framing: `{ dist: 1.40, aim: 'sternum', drop: 0 }`
- Steps: `[{ t: 0.38, fwd: 0, right: 0 }, { t: 0.50, fwd: 2.90, right: -0.45, ease: 'out' }]`. The player travels 2.9 m in
  0.12 s on a straight line that passes 0.45 m to the **left** of him (his right side), and ends 1.5 m behind him.
- The slice plane: `{ at: 'sternum', off: [0, -0.15, -0.14], normal: [0.81, -0.58, 0] }`: from his right hip up to his left
  shoulder. Seen from the front it is the line `/`; seen from behind, where the player ends, it is `\`.
- Engine pieces used: E1 (`steps`, `free`, `slice`), E2 (sheath, `sheathLine`, `trail`), E3 (`cutLine`, `flick`).
- `cuts: [{ from: 0.44, to: 0.50, noWind: true }]` (a draw has no swing back: its wind-up is the stillness at 0.34)
- The shake starts at `S = 0.86`, and here it comes **before** the sheathing; its last two rows (hand down, draw) are not
  used.

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.34 | Left hand holds the **sheath** by its mouth at the left hip, low left on the screen at `(-0.14, -0.20, -0.36)`; the sheath runs back and down past the left edge of the screen, so its far end is never seen. Right hand comes from low right and closes on the hilt behind the guard by 0.30. | Inside the sheath: only the hilt and guard show, pointing forward and a little right, at him. | `drop +0.10` by 0.34: the knees bend. `pitch -0.03`. | He sees it. `HANDS_UP`, `bend -0.06`, `head -0.12`, `tremble 1.5`, `pull -0.05` (half a step back), `rate 14` | | `gear_rustle` at 0.22 |
| 0.34 to 0.38 | Left thumb pushes the guard 2 cm out of the mouth. Then nothing moves. | 2 cm of steel shows. Still (law 2: this is the wind-up of a draw). | still | still, `tremble 2.0` | | **`katana_thumb`** at 0.34 |
| 0.38 to 0.44 | **The dash starts.** Right hand pulls the sword forward and right, out of the sheath. The left hand pulls the sheath back 10 cm along its own line at the same time (this is what makes a draw look real). | The guard goes from the mouth `(-0.12, -0.18, -0.38)` to `(0.10, -0.16, -0.45)`. The blade slides out along the sheath's line (`sheathLine`) and is clear at 0.44, pointing forward and left of the dash. Edge up and outward. | `free: 1` from 0.38: the look stays straight down the dash and does not follow him. `fov [5, 0.15]` at 0.38. | `rate 22`: `head -0.2`, starts to turn away | `ctx.fx.dashStreaks(eye, forward)` at 0.38 | `blade_dash` at 0.38; `katana_shing` at 0.40 |
| 0.44 to 0.50 | Right arm sweeps out to the right and up, 0.3 m in 0.06 s, ease `in`. Left hand stays on the sheath. | **The cut.** One arc, left to right and rising 15 degrees, in the slice plane. The guard goes to `(0.30, -0.06, -0.42)`; the blade swings from pointing forward to pointing out to the right and a little forward. Edge leads (it faces right, then right and back). The player is level with him at 0.44; he is 0.45 m to the right; the cutting part goes through his trunk at **0.45**. `api.katana.trail(true)` 0.44 to 0.60. | still `free: 1`. `shake 0.12` at 0.45. He leaves the right edge of the screen at about 0.45 with the flash across him. | **0.45, `rate 30`: he locks.** `HANDS_HALF`, `bend -0.06`, `head -0.2`, `tremble 0`. He does not fall, bleed or turn. | at 0.45: `api.crescent(plane, start [-1, -0.4, 0.3], arc 2.2, radius 1.1, 'finisher')`: **the one flash**. `api.cutLine(plane)`. `blood: 'sternum', amount 0.25` (a mist, no more). `api.katana.blood(0.6)`. | `sword_swing` pitch 1.3 at 0.44; `flesh_slice` pitch 1.25, volume 0.6 at 0.45 |
| 0.50 to 0.62 | still | **Stops dead** at 0.50, out to the right: pointing right and forward, 10 degrees up. Edge right and back. | The travel ends at 0.50. `drop` eases from 0.10 to 0.04. | still | | `gear_rustle` at 0.50, volume 0.7 (the stop) |
| 0.62 to 0.86 | still | still | still, `free: 1`: looking ahead, away from him | still | | `blood_drip` at 0.75. Otherwise nothing: **the beat of stillness.** |
| 0.86 to 1.08 | The blood shake, `S = 0.86`, right hand. The left hand stays on the sheath at the hip the whole time. | as 7.0: wind-up to 0.96, flick 0.96 to 1.03, still to 1.08 | as 7.0 | still. At 0.95 one shiver: `tremble 0.3` for 0.1 s, then 0. | as 7.0 at 1.03 | as 7.0 |
| 1.08 to 1.20 | Left hand brings the sheath's mouth up and forward to `(-0.14, -0.22, -0.36)`, the mouth turned to the right. Right hand lays the **back** of the blade, close to the guard, on the web of the left hand at the mouth. | The guard to `(0.00, -0.20, -0.38)`; the blade points forward and right, level. Edge up, away from the left hand. | **The look comes back.** `free` eases from 1 to 0 between 1.08 and 1.40: the head turns the short way, over the right shoulder, about 165 degrees, to aim at his `back`. | still, seen from behind as the look arrives: rigid, hands half raised, a thin red line across his back from low on the right to high on the left | | cloth: `gear_rustle`, volume 0.4 |
| 1.20 to 1.34 | Right hand draws the sword forward and right along its own length so the back of the blade slides across the left hand until the **point** reaches the mouth. The left hand pulls the sheath back to meet it. | The guard to `(0.26, -0.16, -0.50)`. The blade does not turn; it slides. The point drops into the mouth at 1.34. | the turn goes on; he is in frame from about 1.30 and centred by 1.40 | still | | |
| 1.34 to 1.50 | Right hand pushes the sword home, down and left along the sheath's line, 0.8 m in 0.16 s: slow for the first third, then smooth. The left hand slides the sheath forward to meet the guard. | The guard goes to the mouth at `(-0.12, -0.24, -0.36)`. The blade is inside the sheath on its line (`sheathLine`); it never shows through the wall. | aimed at his back, still, from 1.40 | still. `tremble 0` | | **`katana_sheath`** at 1.34 |
| **1.50** | The guard meets the mouth. Both hands stop. | home | | still | | **`katana_click`** |
| **1.52** | still | | | | **Kill:** `{ type: 'slash', region: 'chest', at: 'sternum', dir: [0.5, 0.5, -0.7], force: 10, over: 100, slice: plane }`. Gore's own 0.14 s hold follows: nothing moves until 1.66. | gore plays `sword_flesh`, `blood_spill` |
| 1.66 to 1.88 | Hands lower, the sheathed sword with them, out of the bottom of the screen by 1.86. | | the core holds the look 0.15 s, then eases it level | The top piece (head, right arm, most of the chest) slides down the cut toward **his right**, the right of the screen from here, and falls. The legs stand a moment and topple the other way. Both stumps spray. | gore's own: jets, a fan on the floor, stump sprays | `blood_spray_jet` at 1.66 |
| 1.88 / 2.05 | `drawAt` / free | | | | | |

- **In first person the split cannot be seen with your back to him.** So the stillness is held looking away, and the look
  turns back while the blade goes home (section 12, question 2).
- **Reads wrong, avoid:** him falling or bleeding at 0.45 (he stands until 1.52; only the line shows); the camera
  whipping round during the dash (`free: 1` holds it straight); a cut with no travel (the dash lines, the field-of-view
  punch and 2.9 m of ground must show); the look arriving after the click (he is centred by 1.40, 0.10 s before it); the
  sheath floating or ending in mid-screen (the left hand holds its mouth every frame it is shown, and its far end is past
  the screen's edge); the blade through the sheath's wall; the sheathing rushed (0.42 s from 1.08 to 1.50); the sword
  drawn again before the pieces start to move.
- **No room:** with less than 1.5 m free behind him the scene is not offered (E1).
- **Energy blade:** no sheath. Ready: the hilt at the left hip in the right hand, the beam off (`api.katana.beam(0)`),
  the left hand cupped round the emitter. The beam snaps on between 0.40 and 0.44 (`beam(1)`, `lance_plasma` pitch 1.35).
  At 1.34 to 1.48 the hilt goes back to the hip and the beam shortens to nothing; at 1.50
  **`katana_energy_off`** in place of the click. The line on him is a glowing seam; the halves burn away.

### 7.3 `katanaBehead`: kneeling beheading

A prisoner on his knees, side-on to the player, head bowed. The blade is laid on the back of his neck twice to measure. It
rises slowly high overhead. One clean drop. The head falls and rolls; the body slumps forward.

- `bodies: ['kneel']` (prisoners and cowering men) · `blade: true` · `weapons: ['sword']` · `weight`: 3 for
  `surrendered`, 2 for `cower`
- Length **1.95** · taps **0.42** and **0.56** · kill **1.06** · `drawAt` **1.78** · fov 78
- Framing: `{ dist: 0.85, aim: 'nape', drop: 0.10 }`
- He is turned side-on over the glide: `yaw: -1.45`. He faces the **left** of the screen; his left shoulder is toward the
  player; his neck runs left to right across the middle of the screen.
- The cut is straight down, in the upright plane across his neck. The blade points away from the player, across his neck.
- Engine pieces used: E1 (`nape`), E2 (`two`), E3 (`flick`); `api.sever('head')` exists.
- `cuts: [{ from: 1.00, to: 1.08 }]`

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.36 | `two`. The sword comes up from low right to in front of the player's belt. | Guard to `(0.05, -0.15, -0.38)`. The blade points away from the player and a little down, at his neck; the cutting part hovers 5 cm above his `nape`. Edge down. | nothing | By 0.20: turned side-on (`yaw -1.45`); `kneel` base; `HANDS_LOW`; `bend 0.45` (bowed forward); `head 0.55` (chin on his chest: the back of the neck is bare); `tremble 1.2` | | `gear_rustle` at 0.22 |
| 0.36 to 0.42 | Both hands dip 5 cm, 0.06 s. | **First measure.** The edge comes down onto the back of his neck and **stops on it**: the cutting part within 1 cm of `nape` (exact, from the hook). No cut, no blood. | | at 0.42, `rate 24`: he flinches. `head 0.62`, `bend 0.5`, `tremble 2.5` | | **`katana_tap`** at 0.42; `vox_pain` volume 0.5 at 0.44 (a whimper) |
| 0.42 to 0.50 | hold 0.02 s on the neck, then lift 6 cm | lifted clear | | shaking | | |
| 0.50 to 0.60 | dip again; on the neck at 0.56; hold 0.04 s | **Second measure**, the same place, the same 5 cm. | | at 0.56: he goes still. `tremble 0.6` (he is holding his breath) | | **`katana_tap`** pitch 1.06 at 0.56 |
| 0.60 to 0.92 | Both hands lift the sword straight up, slowly: 0.32 s, ease `inOut`. | **The rise (the wind-up).** Guard from `(0.05, -0.15, -0.38)` up to `(0.04, 0.26, -0.30)`: the hands go out of the top of the screen. The blade tilts from pointing away, through straight up at 0.80, to 30 degrees past upright, back over the player's head, at 0.92. Edge up and forward the whole way. | `pitch +0.08` and `drop -0.03` by 0.92: the player straightens and rises onto the toes | still, `tremble 0.6` | | `sword_windup` pitch 0.9 at 0.62; `gear_rustle` at 0.70 |
| 0.92 to 1.00 | still | still at the top: the breath before (law 2) | still | still | | nothing |
| 1.00 to 1.08 | Both hands pull down and in toward the belt, 0.50 m in 0.08 s, ease `in`. | **The drop.** One arc in the upright plane across his neck: from over the head, through upright, down to pointing away and 35 degrees below level. Guard to `(0.04, -0.22, -0.40)`. Edge leads, down. The cutting part goes through his neck at **1.06** and carries on; the point stops 20 cm above the floor beyond him. `api.katana.trail(true)` 1.00 to 1.12. | `pitch` back to `-0.04` and `drop +0.05` at 1.06: the weight comes down with it. `kick [-0.05, 0]`, `shake 0.30` at 1.06. | still for the last 0.10 s | | `sword_swing` pitch 0.8 at 1.00 |
| **1.06** | | through | | | `api.sever('head')`, then `api.holdLimb(null, velocity)` with the velocity 1.6 m/s along his front (the left of the screen) and 0.6 m/s down: **the head drops in front of his knees and rolls.** Then the **kill:** `{ type: 'melee', region: 'head', at: 'nape', dir: [0, -1, 0.3], force: 12, over: 100, fling: { speed: 1.2, dir: [0, 0, 1], up: 0 } }`: the body slumps forward onto its front. (`melee` on the head, as the head rip does, so the head is not burst.) `blood: 'nape', amount 1.8, dir [0, 0.6, 0.8]`. `api.katana.blood(1)`. The neck stump spurts by itself. | `flesh_slice`; `bone_snap` volume 0.5; `blood_spray_jet` at 1.10 |
| 1.08 to 1.32 | still | **Stopped dead**, low, pointing away and down. | the core holds the look 0.15 s then eases it level | The head lands and rolls about 0.8 m to the left; the body tips forward and lies. | the stump's spurt | gore's own landings |
| 1.32 to 1.78 | The blood shake, `S = 1.32` | as 7.0 | as 7.0 | | as 7.0 at 1.49 | as 7.0 |
| 1.78 / 1.95 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** the taps as chops (5 cm of travel, a stop **on** the neck, no blood, no shake); the rise rushed
  (0.32 s is the menace: do not shorten it); no stop at the top; a slanted cut (within 10 degrees of upright and of square
  across his neck); the head popping upward or flying (it leaves at under 2 m/s, downward); the body going over backward
  or toward the player (it slumps along his own front); his arms out wide (`HANDS_LOW`, `flare 0`); the sleeve ends showing
  when the hands are overhead (if `armEndSeen`, stop the hands at `y 0.22`).
- **Energy blade:** each tap hisses and he jerks harder (`lance_plasma` pitch 1.8, volume 0.2 with the tap;
  `tremble 3.0`; a small scorch mark: `mark: 'nape', severity 0.2, type 'slash'`). The cut is cauterised: sparks in place
  of the blood call. If the stump still spurts blood after an energy cut, write `NEED: gore: no spurt after a vaporizing
  sever`.

### 7.4 `katanaSkewer`: skewer and lift

Run him through the belly to the guard. Get under him and lift him off his feet on the blade. Hold him there. Then tear the
blade **out sideways through his side**, so he falls with his belly torn open. Not a flick-off: the blade never comes back
out the way it went in.

- `bodies: ['stand']` · `blade: true` · `weapons: ['sword']`
- Length **1.95** · in at **0.38** · off his feet **0.52 to 0.78** · kill **1.04** · `drawAt` **1.78** · fov 78
- Framing: `{ dist: 0.62, aim: 'sternum', drop: 0 }`
- **The blade lies flat for the whole scene, edge to the right of the screen (his left).** That is the side it leaves by.
  It is set that way from its first frame and never rolls.
- Engine pieces used: E1 (`flankL`, grips), E2 (`clip`), E3 (`tear`, `flick`).
- `cuts: [{ from: 0.34, to: 0.42, tip: 0.28 }, { from: 1.00, to: 1.08, tip: 0.6, noWind: true }]` (the blade is in him, so the
  second cut's wind-up is the coil at 0.92, not a swing back)

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.31 | `two`. The hilt is pulled **back** to the right hip. | **Wind-up for the thrust.** Guard to `(0.20, -0.20, -0.26)`, close to the body, low right. The blade points forward and a little left, level, at his belly; the point 10 cm short of it. Flat, edge to the right. | `drop +0.04`, `yaw -0.04` (the right shoulder goes back) | `HANDS_UP`, `bend -0.04`, `head -0.14`, `tremble 1.8`, `rate 16` | | `gear_rustle` at 0.22 |
| 0.31 to 0.34 | still | still (law 2) | | | | |
| 0.34 to 0.42 | Both hands drive forward and left, 0.30 m in 0.08 s, ease `in`. | **The thrust.** Straight along the blade's own line into his `belly` point; guard to `(0.06, -0.22, -0.52)`. In at **0.38**. At 0.42 the guard is 10 cm from his belly: three quarters of the blade is through him. From 0.38 `api.katana.clip(distance from the guard to his skin)` every frame until 1.06. | at 0.38: `kick [-0.03, 0]`, `shake 0.20`, `fov [-3, 0.2]`; `yaw` back to 0 | **0.38, `rate 24`:** folded over it. `HANDS_BELLY`, `bend 0.30`, `head 0.20`, `tremble 0.8`, `pull -0.08` (driven back 8 cm) | at 0.38: `mark: 'belly', severity 0.8, type 'slash'`; `blood: 'belly', amount 1.2`; `ctx.fx.bloodSpray?.(his back point, the thrust's direction, 0.8)` (it paints what is behind him). `api.katana.blood(1)`. | `katana_stab` at 0.34; `exec_knife_stab` and `sword_flesh` at 0.38; `vox_choke` at 0.40 |
| 0.42 to 0.52 | Both hands sink 4 cm and the hilt drops a little, so the blade tilts up 15 degrees. | **The dip before the lift.** Still in him, on the same line through `belly`. | `drop +0.08`: the player steps in and bends the knees to get under him | hanging on it, `tremble 1.2` | drips from his belly every 0.08 s (`ctx.fx.bloodDrip`) | `gear_rustle` at 0.44; `flesh_slosh` at 0.46 |
| 0.52 to 0.78 | Both hands rise 0.22 m and come 6 cm back toward the chest: 0.26 s, ease `inOut`. Heavy. | **The lift.** Guard from `(0.06, -0.26, -0.52)` to `(0.06, -0.04, -0.46)`. The blade tilts to 35 degrees above level. It stays through his `belly` point as he rises (exact, from the hook). | `drop` from `+0.08` to `-0.04` (the legs straighten), `pitch +0.12`: looking up at him. `shake 0.12` at 0.60. | **Off his feet:** `lift` 0 to 0.28 m. `bend 0.30`, `head 0.40` (hanging forward), `claw 0.6`, `tremble 2.2` (kicking) | `blood: 'belly', amount 0.8, dir [0, -1, 0.3]` at 0.60: it runs down the blade | `vox_choke` pitch 0.9 at 0.60; `flesh_slosh` at 0.62 |
| 0.78 to 0.92 | Both hands sag 2 cm and hold. | **Held aloft.** Still. His weight is on the blade. | still | `lift 0.28`, `head 0.45` (it lolls), `tremble 0.8` | drips | nothing: a beat |
| 0.92 to 1.00 | Both hands shift 6 cm to the **left**. | **The coil.** The blade cannot be drawn back, so the wind-up is the body turning away from the side it will leave by. Guard to `(0.00, -0.06, -0.46)`. | `yaw +0.10` (turning left) | still (the last 0.10 s) | | `gear_rustle` at 0.92 |
| 1.00 to 1.08 | Both hands rip hard to the **right** and a little down, 0.38 m in 0.08 s, ease `in`. | **The slash out.** Guard to `(0.36, -0.16, -0.36)`. The blade sweeps sideways out of him through his **left flank** (the right of the screen), edge leading. It leaves his body at **1.04**; `api.katana.clip(null)` from 1.06. It carries on 30 cm and stops dead at 1.08, pointing right, forward and down. `api.katana.trail(true)` 1.00 to 1.12. | `yaw` from `+0.10` to `-0.12` with the cut. At 1.04: `kick [0, -0.05]`, `shake 0.45`, `fov [4, 0.18]`. | | | `sword_swing` pitch 0.75 at 1.00 |
| **1.04** | | out through his side | | | `api.tear('belly', 'flankL')`: **the belly torn open** from the navel to his left side. Then the **kill:** `{ type: 'slash', region: 'abdomen', at: 'belly', dir: [1, -0.1, 0], force: 15, over: 100, fling: { speed: 1.4, dir: [1, 0, -0.3], up: 0.3 } }`. **No slice: he stays in one piece.** `blood: 'flankL', amount 2.4, dir [1, 0.1, 0]`; `ctx.fx.bloodJet` at `flankL` to the right, 1.8. | `flesh_tear`; `gib_squelch`; `blood_spill` |
| 1.08 to 1.30 | still | still, out to the right | the core holds the look 0.15 s then eases it level; `pitch` and `drop` back to 0 by 1.30 | He drops the 0.28 m and crumples a little to the right, the wound uppermost. | guts out of the tear; a fan of blood on the floor to the right | `organ_splat` at 1.22 |
| 1.30 to 1.78 | The blood shake, `S = 1.30` | as 7.0 | as 7.0 | | as 7.0 at 1.47 | as 7.0 |
| 1.78 / 1.95 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** the blade shown in front of his belly once it is in (clip it every frame from 0.38 to 1.06);
  lifting him with no dip first, or in under 0.2 s (it must look heavy: the hands sink, then rise, and the camera goes
  from 8 cm low to 4 cm high); his feet still on the floor (0.28 m of lift); the blade pulled back out the way it went in
  (**the hands go 38 cm sideways, never toward the player**); a round hole where the tear should be (a long opening,
  30 cm, navel to flank); him cut in two (no slice; force 15 so the waist rule does not tear him: `NEED` it if it does);
  his head closer than 0.30 m to the camera as he folds (push him back more at 0.38, do not fold him more than
  `bend 0.30`).
- **Energy blade:** the blade burns in (sparks in place of blood at 0.38 and 0.60); the tear's rim glows and smokes; the
  body burns away after the kill.

### 7.5 `katanaCuts`: thousand cuts

Six cuts in under half a second, each leaving a streak in the air and a thin line on him. Then the sword is held up, still,
and he stands there with the lines on him. Then he comes apart along them.

- `bodies: ['stand', 'kneel']` · `blade: true` · `weapons: ['sword']`
- Length **1.85** · the burst **0.36 to 0.84** · the pause **0.84 to 1.14** · kill **1.14** · `drawAt` **1.68** · fov 78
- Framing: `stand { dist: 1.15, aim: 'sternum', drop: 0 }`, `kneel { dist: 0.95, aim: 'sternum', drop: 0.25 }`
- Grip `one` for the whole scene: the right hand cuts; the left is open, low on the left at `(-0.22, -0.20, -0.36)`, still.
- Engine pieces used: E1 (`slice`, `more`), E2 (`trail`), E3 (many planes, `precut`, `cutLine`, `flick`).
- `cuts`: six windows, `{ from: t, to: t + 0.05 }` for `t` = 0.36, 0.44, 0.52, 0.60, 0.68, 0.76. Cut 1 is `noStop`; cuts 2
  to 5 are `noWind` and `noStop`; cut 6 is `noWind` and must stop dead.

**The six cuts.** Each takes 0.05 s; the 0.03 s after it is the wrist turning the edge for the next. Each ends where the
next begins, so the hand draws one unbroken zig-zag and the end of each cut is the wind-up of the next (law 1 is met by the
chain; only cut 1 needs its own wind-up). In each the guard travels at least 0.25 m and the point at least 1.0 m. Guard
positions are view space; he is in the middle of the screen, about 1.05 m away.

| Cut | Starts | On the screen | Guard ends at | The blade ends pointing | Plane on him (his body axes) | Real cut? |
|---|---|---|---|---|---|---|
| 1 | 0.36 | `/` downward: from his left shoulder (top right) to his right hip (bottom left) | `(-0.16, -0.20, -0.42)` | forward, left and down | **A:** `{ at: 'sternum', normal: [0.8, -0.6, 0] }` | yes |
| 2 | 0.44 | level, left to right, across his belly | `(0.26, -0.12, -0.42)` | forward and right, level | **B:** `{ at: 'belly', normal: [0, 1, 0] }` | yes |
| 3 | 0.52 | level, right to left, across his collar (the hand rises 16 cm first) | `(-0.22, 0.04, -0.42)` | forward and left, level | **E:** `{ at: 'collar', normal: [0, 1, 0] }` | a line only |
| 4 | 0.60 | `\` downward: from his right shoulder (top left) to his left hip (bottom right) | `(0.20, -0.22, -0.42)` | forward, right and down | **C:** `{ at: 'sternum', normal: [0.8, 0.6, 0] }` | yes |
| 5 | 0.68 | level, right to left, across his thighs | `(-0.24, -0.24, -0.42)` | forward and left, 20 degrees down | **D:** `{ at: 'hips', off: [0, -0.22, 0], normal: [0, 1, 0] }` | yes (standing only) |
| 6 | 0.76 | `/` upward: the line of cut 1, from bottom left to top right | `(0.24, 0.10, -0.40)` | up, right and back over the shoulder | (plane A again) | no new line |

On the contact frame of each cut (its start + 0.03):

- `api.crescent(plane, …, arc 2.0, radius 0.9, 'light')`, centred on him, in the cut's plane;
- `api.cutLine(plane)` for cuts 1 to 5;
- `blood` at the plane's point, amount 0.3, along the cut;
- `shake 0.05`, and a camera `kick` of 0.012 in yaw, left and right in turn;
- `sword_swing`, volume 0.7, pitch rising cut by cut: 1.15, 1.22, 1.30, 1.38, 1.46, 1.55; `flesh_slice`, volume 0.45.

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.32 | `one`. The sword goes up to the right; the left hand comes up open, low left. | **Wind-up for cut 1.** Guard to `(0.24, 0.10, -0.40)`. The blade points up, right and back, over the right shoulder. Edge up and forward. | `drop +0.03` | `HANDS_UP`, `bend -0.04`, `head -0.14`, `tremble 1.8`, `rate 16` | | `gear_rustle` at 0.22 |
| 0.32 to 0.36 | still | still (law 2) | | | | |
| 0.36 to 0.84 | the six cuts, as the table above | `api.katana.trail(true)` from 0.36 to 0.86: with a 0.18 s ribbon, two or three arcs hang in the air at once. **That is the afterimage.** | steady but for the small kicks | Each contact is a jolt (`rate 30`): `roll` +0.08 and -0.08 in turn, `bend` +0.05 and -0.05, `head` a nod each way; his hands sink from `HANDS_UP` to `HANDS_HALF` by cut 4 and `HANDS_LOW` by cut 6. `tremble 0`. He does not fall and does not step. | as listed above, per cut. `api.katana.blood(0.6)` from cut 1, `(1)` from cut 4. | as listed above |
| 0.84 to 1.14 | The right hand holds where cut 6 ended, high on the right. Still. The left hand still. | **The pause.** Up, right and back. Not a tremor. The ribbons fade by 1.04. | still | Standing, rigid, five thin red lines on him. `tremble 0`. At 1.08 the first shudder: `tremble 0.4`. | at 0.86: `api.precut([A, C, B, D])` (kneeling: `[A, C, B]`): gore prepares the pieces while he stands | `blood_drip` at 0.95 and 1.05. Nothing else. |
| **1.14** | still | still | `shake 0.20` | | **Kill:** `{ type: 'slash', region: 'chest', at: 'sternum', dir: [0, -0.3, -1], force: 10, over: 100, slice: A, more: [C, B, D] }` (kneeling: `more: [C, B]`). About nine pieces. They let go one after another over 0.12 s and slide off each other. | gore plays `sword_flesh`, `blood_spill`; add `gib_squelch` volume 0.8 |
| 1.14 to 1.22 | still | still | the core holds the look | **He comes apart:** the top wedge with his head tips back, the two side wedges with the arms slide down and out, the belly drops, the legs stand a moment and fall. | jets from the cut faces, fans on the floor both sides | gore's own landings (`wet_slap`) |
| 1.22 to 1.68 | The blood shake, `S = 1.22`. The blade is already high, so its wind-up is short: across to the upper left by 1.30. The left hand goes down and out. | as 7.0 | as 7.0 | | as 7.0 at 1.39 | as 7.0 |
| 1.68 / 1.85 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** slow or even "chopping" (each cut 0.05 s, one every 0.08 s); the blade wagging while the hand
  stays put (the guard moves 0.25 m or more a cut); streaks drawn in the player's face (centre them on **him**, radius
  0.9); no pause, or a pause with the sword moving; him falling, stepping or bleeding hard before 1.14; the pieces flying
  outward like a blast (they slide and tumble, none faster than 2.5 m/s); red lines that are not where he then splits
  (lines A, B, C, D are the real planes; E is a line only).
- **Energy blade:** crescents of kind `wave`, the ribbon cyan, the lines glowing seams, `ctx.fx.sparks` (6, `0x8fe6ff`) in
  place of each blood call, `lance_plasma` pitch 1.35, volume 0.3 with each swing; the pieces burn away.

### 7.6 `katanaRise`: rising split (the template scene)

One cut, upward, from his hip to his opposite shoulder, with the whole body behind it. Both halves fall away from each
other. The simplest full scene and the pattern for the rest: wind-up, cut, slice, stop dead, blood shake.

- `bodies: ['stand', 'kneel']` · `blade: true` · `weapons: ['sword']`
- Length **1.50** · the cut **0.46 to 0.55** · kill **0.52** · `drawAt` **1.35** · fov 76
- Framing: `stand { dist: 1.10, aim: 'sternum', drop: 0 }`, `kneel { dist: 0.90, aim: 'sternum', drop: 0.25 }`
- The slice plane: `{ at: 'sternum', off: [0, -0.15, -0.14], normal: [0.81, 0.58, 0] }`: from his **left hip** (bottom right
  of the screen) up to his **right shoulder** (top left). On the screen it is the line `\`, cut from the bottom upward.
- Engine pieces used: E1 (`slice`, `part`), E2 (`two`, `trail`), E3 (`flick`).
- `cuts: [{ from: 0.46, to: 0.55 }]`

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.40 | `two`. The sword is carried **down and back** past the right hip. 0.20 s: long enough to be seen. | **Wind-up.** Guard to `(0.22, -0.19, -0.28)`, at the bottom right corner of the screen. The blade points down and back, behind the player's right leg: only the hilt, the hands and the first 20 cm of blade show. **The edge is turned up**, toward him: the sword is upside down for a rising cut. | `drop +0.10` (the knees bend, the body sinks), `yaw -0.08` (the shoulders turn right), `pitch -0.04`, all by 0.40 | `HANDS_UP`, `bend -0.10`, `head -0.20`, `pull -0.04` (leaning back from it), `tremble 1.8`, `rate 16` | | `sword_windup` at 0.24; `gear_rustle` at 0.26 |
| 0.40 to 0.46 | still | still, coiled (law 2) | still | `tremble 2.2` | | |
| 0.46 to 0.55 | Both hands drive forward, up and left, 0.60 m in 0.09 s, ease `in`. | **The cut.** One arc in the slice plane. Guard: `(0.22, -0.19, -0.28)` at 0.46, `(0.10, -0.10, -0.46)` at 0.50 as the cutting part enters at his left hip, `(-0.18, 0.20, -0.40)` at 0.55. The blade swings from pointing down and back, through pointing at him, to pointing up, left and away, over his right shoulder. Edge leads the whole way (up, then up and left). `api.katana.trail(true)` 0.46 to 0.70. | The legs drive up: `drop` from `+0.10` to `-0.05`; `yaw` from `-0.08` to `+0.10`; `pitch` to `+0.10`, following the blade. At 0.52: `shake 0.35`, `kick [0.04, 0.02]`. | still for the last 0.10 s before 0.52 | at 0.51: `api.crescent(plane, start [0.6, -0.8, 0], arc 2.4, radius 1.2, 'heavy')` | `sword_swing` pitch 0.8 at 0.46 |
| **0.52** | | passing his breastbone | | | **Kill:** `{ type: 'slash', region: 'chest', at: 'sternum', dir: [-0.5, 0.8, -0.3], force: 40, over: 100, slice: plane, part: 1.2, slide: 0.8 }`. `blood: 'sternum', amount 2.0, dir [-0.5, 0.8, -0.3]`. `api.katana.blood(1)`. | `flesh_slice`; gore plays `sword_flesh`, `blood_spill` |
| 0.55 to 0.85 | still | **Stopped dead**, high on the left, pointing up, left and away. 0.30 s. This is the picture: the blade high, the two halves going down either side under it. | the core holds the look 0.15 s then eases it level; the scene's `drop`, `yaw` and `pitch` back to 0 by 0.85 | After gore's 0.14 s hold (at 0.66): the upper piece (head, left arm, left chest) goes down and to the **right** of the screen; the lower piece (legs, right arm) topples to the **left**. They part at 1.2 m/s. | gore's own: a fan of blood up and to the left the way the blade went, both stumps spraying | `blood_spray_jet` at 0.66 |
| 0.85 to 1.35 | The blood shake, `S = 0.85`. The left hand leaves the hilt. | as 7.0 | as 7.0 | | as 7.0 at 1.02 | as 7.0 |
| 1.35 / 1.50 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** no wind-up (the blade must go down and back first, and the camera must sink 10 cm); a cut that
  starts in the middle of the screen (it starts at the bottom right corner and leaves by the top left); the back of the
  blade leading (the edge is up); the hands crossing or the wrists past 40 degrees at the top; the halves sliding the
  same way; a camera that stays level (it sinks, then rises 15 cm with the cut).
- **Kneeling:** the same plane through his `sternum`; the cut starts lower; the framing drops the eye 0.25 m.
- **Energy blade:** the crescent is kind `wave`; sparks in place of the blood call; the halves burn away.

### 7.7 `katanaDisarm`: disarm and cut

He is still holding his rifle, shaking. The flat of the blade bats it out of his hands. The same swing carries on into a
wind-up, and the point is drawn across his throat. He stands, hands at his neck, the blood pumping out between them; then
he goes down.

- `bodies: ['stand']` · `blade: true` · `weapons: ['sword']` · `keepsGun: true` · `allowed: f => f.armed` ·
  `weight`: 3 for `panic`, else 1
- Length **1.75** · the bat **0.42** · the throat **0.63** · kill **1.05** · `drawAt` **1.58** · fov 78
- Framing: `{ dist: 1.35, aim: 'collar', drop: 0 }`. Far enough that only the last 10 cm of the blade reaches his throat.
- Grip `one` for the whole scene. The left hand is open, low on the left at `(-0.24, -0.22, -0.34)`.
- Engine pieces used: E1 (`keepsGun`, `dropGun`, `gun`, `throat`), E3 (`throatSpray`, `flick`); `gore.clutchWound` exists.
- `cuts: [{ from: 0.38, to: 0.45, flat: true, tip: 0.8, noStop: true }, { from: 0.60, to: 0.67, tip: 0.9 }]`

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.34 | `one`. The sword goes across the body to the **left**. | **Wind-up 1.** Guard to `(-0.20, -0.08, -0.34)`. The blade points up, left and back. **It is turned flat:** a wide face of the blade looks at him, the edge is up. | `yaw +0.05` (turned a little left) | His gun is still in his hands: `hands 0`, `droop 0.5` (the muzzle hangs), `bend -0.05`, `head -0.10`, `tremble 2.0`, `rate 14` | | `gear_rustle` at 0.22 |
| 0.34 to 0.38 | still | still (law 2) | | | | |
| 0.38 to 0.45 | A backhand, left to right, 0.45 m in 0.07 s, ease `in`. | **The bat.** Guard to `(0.24, -0.10, -0.44)`. The blade swings left to right, level, **flat side first** (the only cut in the job that is not edge first). The flat meets his rifle at his `gun` point at **0.42**. | `yaw` to `-0.03`. At 0.42: `shake 0.25`, `kick [0, -0.03]`. | | at 0.42: `api.dropGun([1, 0.3, -0.2], 6)`: **the rifle spins away to the right of the screen** and lands 2 m or more off. `ctx.fx.sparks(gun point, to the right, 10, 0xfff2cc)`. | `sword_swing` pitch 1.1 at 0.38; **`katana_clang`** at 0.42 |
| 0.42 | | | | **`rate 30`:** his arms go with the gun, then come up empty. `HANDS_HALF`, `roll -0.12` (twisted toward the side the gun went), `head -0.25` (head back: the throat is open), `bend -0.10`, `pull -0.06` (half a step back), `tremble 1.0` | | `vox_pain` volume 0.6 at 0.44 |
| 0.45 to 0.56 | The hand carries on to the right and up; the wrist turns the blade a quarter turn so the **edge** now faces him. | **The follow-through is wind-up 2.** Guard to `(0.30, 0.08, -0.36)`. The blade points up, right and back. This quarter turn about the blade's length is allowed: it is between cuts. | `yaw -0.06` | `head -0.35` as he stumbles; hands up at chest height | | |
| 0.56 to 0.60 | still | still (law 2) | | | | |
| 0.60 to 0.67 | A forehand, right to left, level, at the height of his throat, 0.46 m in 0.07 s, ease `in`. | **The throat cut.** Guard to `(-0.16, 0.04, -0.44)`. The blade swings from pointing right and forward to pointing left and forward, level, edge leading. **Only the last 10 cm crosses him:** the point passes through his `throat` point at **0.63** (exact, from the hook). A light, fast cut. `api.katana.trail(true)` 0.60 to 0.75. | `yaw` to `+0.04`. At 0.63: `shake 0.15`, `kick [0, 0.03]`. | | | `sword_swing` pitch 1.35 at 0.60 |
| **0.63** | | | | **He is not dead yet.** `rate 26`: `HANDS_THROAT` (both hands to his neck), `head 0.10`, `bend 0.15`, `tremble 2.5`, `pull -0.08` | `api.throatSpray([-0.8, 0.2, 0.4])`: **the big spray**, a wide fan out of the front of his neck toward the left of the screen, in three beats (0.63, 0.83, 1.03), reaching 1.2 m. `ctx.gore.clutchWound(char, neck bone, hand bone)`: it squeezes out between his fingers and his hands go red. `mark: 'throat', severity 1.0, type 'slash'`. `ctx.fx.lensBlood(0.25)`. `api.katana.blood(1)`. | `flesh_slice` pitch 1.3; **`katana_throat`**; `vox_choke` at 0.66 |
| 0.67 to 1.05 | still | **Stopped dead**, out to the left, pointing left and forward, level. 0.38 s: the player watches. | still | Dying on his feet: by 1.00 `drop 0.18` (the knees going), `bend 0.25`, `tremble 1.5`. Still for the last 0.10 s. | the second and third beats of the spray | `vox_choke` pitch 0.85 at 0.85 (a gurgle) |
| **1.05** | | | | | **Kill:** `{ type: 'slash', region: 'chest', at: 'collar', dir: [0, -0.3, -1], force: 8, over: 100, fling: { speed: 0.8, dir: [0, 0, -1], up: 0 } }`: he folds backward off his knees. Region `chest`, not `head`, so the head rules do not burst it. The rope of blood from his neck goes on from the body. | gore's own |
| 1.08 to 1.58 | The blood shake, `S = 1.08` | as 7.0 | as 7.0 | | as 7.0 at 1.25 | as 7.0 |
| 1.58 / 1.75 | `drawAt` / free | | | | | |

- **Reads wrong, avoid:** the rifle hit edge-on (it is the **flat**: a wide face toward the gun); the rifle dropping at
  his feet (it flies sideways at 5 to 7 m/s); the rifle still in his hands after 0.44; the throat cut as a great chop that
  takes his head (the point only, the head stays on, nothing is severed); the spray as one puff (three beats, 0.5 s or
  more, 1.0 m or more); him dropping the instant he is cut; his arms out wide (`flare 0`); the blade's quarter turn
  happening during either cut.
- **No gun, no scene:** a man who has thrown his rifle away is not offered this scene.
- **Energy blade:** the bat throws more sparks and scorches the rifle; the throat is cauterised, so in place of blood a
  jet of sparks, embers and smoke on the same three beats (`throatSpray` honours the energy blade), no blood on the lens;
  the body burns away after the kill.

### 7.8 `katanaSpin`: spin cut

A full turn, away from him and round, with the blade trailing; it comes round level at his waist as he comes back into
view. The top half stays where it is for a moment, then slides off.

- `bodies: ['stand', 'kneel']` · `blade: true` · `weapons: ['sword']`
- Length **1.65** · the turn **0.38 to 0.74** · the arms' swing **0.64 to 0.74** · kill **0.70** · the top lets go **1.00** ·
  `drawAt` **1.48** · fov 78
- Framing: `stand { dist: 1.05, aim: 'belly', drop: 0 }`, `kneel { dist: 0.90, aim: 'belly', drop: 0.30 }`
- The turn is to the **left**: the camera's `yaw` goes from `-0.30` to `+6.283` (one full turn). He leaves by the right
  edge of the screen and comes back in from the left. The power comes from the turn, so the cut lands at its **end**.
- The slice plane: `{ at: 'belly', off: [0, -0.03, -0.12], normal: [0, 1, 0] }`: level, at his waist. The blade goes in at
  his left side (the right of the screen) and out at his right.
- Engine pieces used: E1 (`slice`, `hold`, the yaw wrap), E2 (`two`, `trail`), E3 (`hold`, `flick`).
- `cuts: [{ from: 0.64, to: 0.74 }]`

| t | Hands | Blade | Camera | Him | Gore | Sound |
|---|---|---|---|---|---|---|
| after the opening, 0.20 to 0.34 | `two`. The sword is taken to the right hip. | **Wind-up: the coil.** Guard to `(0.24, -0.19, -0.28)`. The blade points back and to the right, level, edge outward. Mostly off the right edge of the screen. | `yaw -0.30` (the body winds 17 degrees to the **right**, against the turn to come), `drop +0.06` | `HANDS_UP`, `bend -0.04`, `head -0.14`, `tremble 1.8`, `rate 16` | | `gear_rustle` at 0.22 |
| 0.34 to 0.38 | still | still (law 2) | still | | | |
| 0.38 to 0.64 | The hands stay at the right hip. They do not move on the screen: the body is turning and the sword trails behind it. | Level, pointing back and right. `api.katana.trail(true)` from 0.38 to 0.86. | **The turn.** `yaw` keys: `-0.30` at 0.38, `+1.20` at 0.50 (ease `in`), `+5.00` at 0.66 (ease `linear`), `+6.283` at 0.74 (ease `out`). `pitch` held. `drop +0.06` held. `fov [4, 0.30]` at 0.40. He is off the right edge by 0.46. | Off screen. `HANDS_UP`, `head -0.25`, `tremble 2.2` | | `katana_tornado` at 0.40 |
| 0.64 to 0.74 | The arms let go: both hands swing from the right hip forward and across to the left, 0.55 m in 0.10 s, ease `in`. | **The cut.** Level at his waist, within 8 degrees. Guard: `(0.24, -0.19, -0.28)` at 0.64, `(0.05, -0.18, -0.46)` at 0.70, `(-0.26, -0.16, -0.36)` at 0.74. The blade swings from pointing back and right, through straight right (0.67) and straight at him (0.70), to pointing left and forward (0.74). Edge leads, facing the way it sweeps. The body's turn and the arms' swing add up: the point is at its fastest as it meets him. | He comes in from the left edge at about 0.64 and is in the middle by 0.74. At 0.70: `shake 0.35`, `kick [0, 0.04]`. | still for the last 0.10 s | at 0.69: `api.crescent(plane, start [1, 0, 0.3], arc 2.6, radius 1.2, 'sweep')` | `sword_swing` pitch 0.75 at 0.64 |
| **0.70** | | through his waist | | | **Kill:** `{ type: 'slash', region: 'abdomen', at: 'belly', dir: [-1, 0, -0.2], force: 50, over: 100, slice: plane, hold: 0.30 }`. The two halves stay exactly as he stood for 0.30 s. `blood: 'belly', amount 1.0, dir [-1, 0, 0]`: a line of it, not a burst. `api.katana.blood(1)`. | `flesh_slice`; gore plays `sword_flesh` |
| 0.74 to 1.00 | still | **Stopped dead**, out to the left, pointing left and forward, level. | `yaw` stays at 6.283; the core holds the look | He stands, cut through, not moving: **the beat.** | | `blood_drip` at 0.85 |
| **1.00** | still | still | | **The top half slides off** to the left of the screen, the way the blade went, and tips over. The legs stand a moment more and fall. | gore's own: the fan, the jets, both stumps spraying | `blood_spill`; `blood_spray_jet` |
| 1.00 to 1.48 | The blood shake, `S = 1.00` | as 7.0 | as 7.0; `drop` back to 0 | | as 7.0 at 1.17 | as 7.0 |
| 1.48 / 1.65 | `drawAt` / free. The core wraps the player's yaw so nothing unwinds. | | | | | |

- **Reads wrong, avoid:** cutting him at the start of the turn (the blade trails and arrives last); the blade entering
  from the wrong side (in at the right of the screen, out at the left); the blade tipping off level in the last quarter
  turn; the look bobbing up or down during the turn (`pitch` is held); a turn slower than 0.45 s (it reads as turning
  round) or faster than 0.28 s (it cannot be read); the top half batted away (it slides at 1.9 m/s and tips); the
  sleeve ends showing while the hands are at the hip.
- **Kneeling:** the same, at the waist of a kneeling man; the framing drops the eye 0.30 m.
- **Energy blade:** the ribbon makes a full ring of light round the player; the crescent is kind `wave`; a seam glows on
  him through the beat; the halves burn away.

## 8. The team and the order

Under the team rules of `CLAUDE.md`: no watchdog, at most three builders at once, each in its own worktree under
`/home/jared/jared/op2-wt/`, one builder owning its piece from start to finish, machine checks first, a second-agent review
only for the risky pieces.

**Base.** One integration branch, `katana-exec`, cut from `dev` once `executions-v2-polish` is in it (or with that branch
merged in first). Every builder branches from `katana-exec` and commits in its own worktree. The main agent merges each
piece into `katana-exec` when it passes, and removes the worktree. Nothing goes to `dev` until the owner says so.

| Wave | Builders at once | Piece | Model, effort | Review beyond the machine checks |
|---|---|---|---|---|
| 1 | 3 | **E2** the katana in the hands · **E3** gore · **E1** the core | Opus, high, each | **E3:** second agent, one pass on the diff (Sol; Opus if Sol fails twice): risky, it changes how bodies are cut. **E1:** second agent, one pass (Sol): it changes how every execution is picked and the stomp's path. **E2:** the main agent looks at the sheath and the grips at dpr 2. |
| 1, as a slot frees | 1 | **E4** sounds | Opus, medium | the audio test |
| 2 | 1 | **`katanaRise` and `katanaShake`** (the template) | Neon, high (or Fable: section 12, question 3) | the main agent looks; **the owner plays it before wave 3 starts** |
| 3 | 3 | `katanaSpin` · `katanaBehead` · `katanaStab` | Neon, high, one each | the main agent looks at each |
| 4 | 3 | `katanaSkewer` · `katanaCuts` · `katanaDisarm` | Neon, high, one each | **`katanaSkewer`, `katanaCuts`:** a second look by a Claude model that did not build them (Opus), one pass: both hand a posed man to new gore |
| 5 | 1 | `katanaDraw` | Neon, high | a second look (Opus), one pass: travel, the delayed split, the sheath |
| 6 | main agent | merge, the whole suite, the live check with the real F key, the owner's videos, sweep the worktrees | | the owner plays |

**Merge order in wave 1:** E2, then E3, then E4, then E1 last. E1 is written against the contracts of section 5 with every
call into E2 and E3 optional, so it builds and passes its tests alone; once the others are in, it rebases and its wrappers
find the real things.

**Why this order of scenes.**

- `katanaRise` first: it is the plainest full scene (wind-up, one cut, a slice, a stop, the shake) and needs the fewest
  engine pieces. Its builder also writes the blood shake every other scene ends with, and proves `poseKatana` and
  `bladeArc` in a real scene. The owner sees one finished scene before seven more copy its method.
- Wave 3 uses only what the template proved plus one new thing each: the yaw turn and the longer hold (spin), a head taken
  off (behead), a man on the floor with a reverse grip and a clipped blade (stab).
- Wave 4 takes the three new gore pieces: the tear, many planes, the throat spray.
- `katanaDraw` last: it uses the most (the player moving, the look let go, the sheath, the cut line, the delayed split)
  and gains most from seven scenes of settled method.

**Stalls.** Each builder keeps a progress file and has the stuck rule. A simple script flags a progress file unchanged for
25 minutes or the same command failing three times; then the main agent reads the file. A stuck builder is restarted with a
better brief, not left to loop.

## 9. Finish lines, views and costs

A piece is finished when every row is measured and passes, or is listed as failing after three passes. "M" is a number
from `metrics()`; "test" a Vitest case; "eye" is judged from the named view.

### 9.1 What each check costs

| Check | Cost | What it proves here |
|---|---|---|
| `npx tsc --noEmit` | about 3 s | types; a new id or prop missed anywhere |
| One test file | 2 to 10 s | the piece's own rules |
| The whole suite | about 30 s | nothing else broke |
| M: `exec-measure.mjs` | 1 to 2 min | every number in 9.2 and 9.3 for one scene and state |
| One still (`shot.mjs`, dpr 2) | 1 to 2 min | one moment, as the owner will see it |
| One sheet (`sheet.mjs`, 24 frames) | about 2 min | the motion: wind-up, cut, stop |
| One video (`sheet.mjs --video`) | about 2 min | what the owner is shown |
| Before and after (`diff.mjs`) | under 10 s once the two pictures exist | the slice starts from the pose he stood in |
| The live check (`executions-live.mjs` with the katana) | about 2 min | the real F key starts a katana scene in a real mode |

**Not run for this job:** `solo-parity` and the co-op suite. Executions are single player only and nothing is sent; a new
scene is expected to change the single-player scenarios that have an execution in them, so those checks would only make
noise. The whole suite covers the one shared rule that changes (how scenes are picked).

A pass of a scene costs about 11 minutes of pictures (V1, V3, V4, two V6 stills, M). The final pass takes the full set, about
30 minutes: over the 5 minute line because each view catches a different fault of a hero animation (hands, hand-off, walls,
sizes) and it is run once.

### 9.2 The new measurements (piece E1 adds them to `metrics()`)

| Name | What it is |
|---|---|
| `bladeRoll` | degrees the katana turns about its own length, added up, outside the windows where a table asks for a turn |
| `edgeLead` | worst angle, in every `cuts` window, between the edge and the way the cutting part is moving (for `flat: true`, between a flat face and the way it is moving) |
| `windup` | per cut: metres the point travelled away from the cut's end before it, and seconds it stood still (under 0.3 m/s) at the top |
| `cutTip` | per cut: seconds the arc took and metres the point travelled |
| `stop` | per cut: seconds from the end of the cut to the point being under 0.2 m/s, and seconds it then stayed there |
| `gripErrL` | worst cm between the left palm and the hilt's `gripL` (or `pommelL`) while the table says two hands |
| `planeErr` | at a slice: degrees between the slice plane and the plane the blade moved in, and cm from the plane to the cutting part's path |
| `flick` | the shake: seconds the snap took, metres of line laid, metres from the player's feet to its start |

### 9.3 Every scene

On a Trooper, in each body the scene lists. The limits a scene may pick inside: standing distance 0.50 to 1.50 m, kneeling
0.45 to 1.30, floor and downed 0.45 to 0.90; fov 60 to 80; no palm on screen further than 0.69 m from the eye.

| # | Row | Number | How |
|---|---|---|---|
| K1 | Length and kill | within 0.05 s of the table; length at most 2.1 s; exactly one kill | M, test |
| K2 | The glide | within 0.03 m of the stand spot and 1 degree of the framing at 0.2 s | M |
| K3 | Wind-up | before every cut not marked `noWind`: the point goes at least 0.5 m away first (0.3 m for a thrust) and stands still 0.03 s or more | M `windup`, eye V1 |
| K4 | The cut is fast | each arc 0.10 s or less; the point travels 1.0 m or more (the `tip` value in `cuts` where a table sets less) | M `cutTip` |
| K5 | The edge leads | 15 degrees or less in every cut window | M `edgeLead` |
| K6 | Stop dead | after every cut not marked `noStop`: still within 0.05 s of its end, and still for 0.08 s or more | M `stop` |
| K7 | No rolling | 5 degrees or less outside the turns a table asks for; those turns within 5 degrees of the table | M `bladeRoll` |
| K8 | Hands on the hilt | left palm within 1.0 cm of its socket whenever two-handed; fingers closed round the hilt, none straight, none through it | M `gripErrL`, eye V2 |
| K9 | Wrists and sleeves | wrist bend 25 degrees or less at a held pose, 40 on any frame; the cut end of a sleeve never on screen | M |
| K10 | The camera | no part of him nearer than 0.30 m; one field of view (`fovRatio` 1.00 within 0.02); the look level within 2 degrees at the end; nothing moves in the 0.5 s after | M |
| K11 | His pose | `flare` 0 on every key; both elbows below his shoulders at the wind-up and the contact; he never stands dead still while alive unless the table says so | test, eye V3 |
| K12 | Contact | every "exact" contact in the table within 1.5 cm on its frame; a blade inside him is never drawn in front of him | M, eye V6 |
| K13 | The gore fits the blade | the slice plane within 8 degrees and 4 cm of the blade's path; every gore call within one frame of the blade reaching him | M `planeErr`, eye V4 |
| K14 | The hand-off | a ragdoll kill: no bone moves more than 3 cm between the last posed frame and the first ragdoll frame, none faster than 2 m/s in the next 5 frames (with the throw off). A slice: the frame before and the frame of the kill differ by 0.5 % of pixels or less from the side (`diff.mjs --max 0.5`) | M, `diff.mjs` |
| K15 | The blood shake | the snap 0.08 s or less; a line 1.0 to 1.6 m long starting 0.5 m or more from the player's feet; the blade clean after | M `flick`, eye V6 |
| K16 | No slow motion, untouchable | the world clock's scale the same before, during and after; the player takes 0 damage to 0.5 s after the end | test, M |
| K17 | Cost | mean frame time in the scene at most 0.5 ms over idle; no frame over 25 ms; nothing allocated per frame in the hooks | M, read |
| K18 | Sizes and a step | K8, K9, K10 and K12 hold on a Warden, a Sniper, and with him one 0.3 m step up; a type that cannot pass is taken off the scene's list and reported | M, three runs |
| K19 | Walls | neither body through a wall, before or after | M, eye V3 with `&wall=1` |
| K20 | The energy blade | plays the table's energy notes: no blood anywhere, the glow, the burn-away | eye V7 |
| K21 | Sound | every cue a catalog id, each within one frame of its picture | test, the video |
| K22 | Tests | the scene's own test file, the contract test over the registry, `tsc`, the whole suite | run |
| K23 | Notes | the scene's part of `docs/notes/executions.md`, with its measured numbers | read |

### 9.4 Each scene's own rows

| Scene | Rows |
|---|---|
| `katanaStab` | the blade upright within 8 degrees from 0.31 to 0.76 · the twist 90 degrees, within 5 · no blade drawn past his skin from 0.41 to 0.70 · plays on `downed` and on `floor` · thrown away by a blast before 0.41: no kill, no reward (test) |
| `katanaDraw` | the player travels 2.90 m, within 0.05 · not offered with a wall 1.0 m behind him (test, V3 `&wall=1`) · his hips stay within 3 cm of his spot from 0.45 to 1.52 · he is in the middle half of the screen at 1.40 · the blade within 1 cm of the sheath's line from 1.20 to 1.50 · the top moves by 1.70 |
| `katanaBehead` | each tap: the cutting part within 1 cm of `nape`, no blood, no shake · the rise takes 0.30 s or more · the cut within 10 degrees of upright and of square across his neck · the head leaves at under 2 m/s and rests 0.4 to 1.5 m from his knees · the body ends on its front |
| `katanaSkewer` | `lift` 0.28 m, within 0.03 · the blade within 2 cm of his `belly` point from 0.38 to 1.00 · at the slash out the guard moves 0.30 m or more sideways and 0.12 m or less toward the player · the opening 0.28 m long or more · he is in one piece |
| `katanaCuts` | six cuts, each 0.055 s or less, guard 0.25 m or more, point 1.0 m or more · the pause 0.28 s or more with the point under 0.05 m/s · 6 to 10 pieces, none faster than 2.5 m/s · the frame they appear on 12 ms or less · each red line within 2 cm of the plane he splits on |
| `katanaRise` | the eye sinks 0.09 m or more in the wind-up and rises 0.14 m or more through the cut · 0.5 s after they let go the two halves are 0.5 m or more apart, on opposite sides of where he stood |
| `katanaDisarm` | a flat face within 15 degrees of the travel at 0.42 · the rifle rests 2.0 m or more from him · the point within 2 cm of `throat` at 0.63 and his head stays on · the spray: 3 beats, 1.0 m or more, 0.5 s or more · he is on his feet until 1.05 |
| `katanaSpin` | the turn 6.58 rad, within 0.05, in 0.36 s, within 0.03 · the blade level within 8 degrees from 0.64 to 0.74 · the top half moves 2 cm or less before 1.00 · the player's yaw within one half turn of zero offset at the end, and no camera movement after |

### 9.5 The engine pieces

**E1, the core** (checks: `tsc` 3 s; its test files 10 s; the suite 30 s; two M runs 3 min; the live check 2 min)

| # | Row | How |
|---|---|---|
| C1 | With the katana and a katana scene allowed, no other scene is ever picked in 1,000 draws; with any other weapon no katana scene is; with none allowed the ordinary set plays | test |
| C2 | The last katana scene weighs 0 when another is allowed: no pair in 1,000 draws | test |
| C3 | `stomp` plays exactly as before through `ground`: its test file passes unchanged | run |
| C4 | A `steps` scene is refused when any key is blocked, and the player is carried within 2 cm of each key | test, M |
| C5 | `free: 1` holds the look within 0.5 degree while the player moves; back at 0 it aims at him again; yaw is wrapped at the end | test |
| C6 | A `slice` kill reaches gore with the plane within 0.5 degree, and `vaporize` with the energy blade | test |
| C7 | `keepsGun` and `dropGun`; `armed` and `energy` in the facts | test |
| C8 | The eight placeholders are registered, each offered only with the katana; the old seven are untouched (their test files pass unchanged) | run |
| C9 | The new numbers of 9.2 come back from `metrics()` | M |
| C10 | `hold.ts` and its test cases are gone and nothing imports it; the note says tap F | read |
| C11 | Abort at any time still gives one kill and frees the player | test |

**E2, the katana in the hands** (checks: `tsc`; its tests 10 s; six stills 9 min; one sheet 2 min)

| # | Row | How |
|---|---|---|
| H1 | `poseKatana`: the guard within 1 mm of where asked, the blade within 0.5 degree, the edge within 1 degree, in all four grips | test |
| H2 | Two hands: both palms on their sockets within 2 mm; wrists 25 degrees or less in the six poses of the fixed sheet | test, M |
| H3 | `reverse`: the blade leaves the little-finger side; `reversePommel`: the left palm on the pommel | eye, stills at dpr 2 |
| H4 | `clipBlade(x)`: nothing drawn further than `x` from the guard, steel and beam; `null` restores it; no change to the player's own katana | test, still |
| H5 | The ribbon: on for steel and energy, gone 0.18 s (0.24 s) after the blade stops | sheet |
| H6 | The sheath: to the model quality bar (section 4, E2.7), 0.90 m, the katana seats in it to the guard, the blade never through its wall along `sheathLine` | eye, three stills at dpr 2 |
| H7 | The energy blade shows in place of the steel one; `beam(0)` hides the light | still |

**E3, gore** (checks: `tsc`; its tests 20 s; the suite 30 s; five stills 8 min; one sheet 2 min)

| # | Row | How |
|---|---|---|
| G1 | Four planes: 6 to 10 pieces, none under 6 cm, every piece closed (capped) | test, still |
| G2 | With `precut`, the frame the pieces appear on costs 12 ms or less; without it, one plane is as today | test, M |
| G3 | `hold 0.30`: no piece moves more than 2 mm for 0.30 s, then the upper lets go; `part` and `slide` set the speeds within 10 % | test |
| G4 | Pieces let go over 0.12 s, each pushed 0.4 to 0.9 m/s outward; none faster than 2.5 m/s | test |
| G5 | `cutLine`: a line 6 to 10 mm wide where the plane meets him; he takes no damage; `glow` gives the seam | still, test |
| G6 | `tearOpen`: an opening 0.28 m or more long from navel to flank, guts out; the body in one piece | still, test |
| G7 | `throatSpray`: 3 beats in 0.6 s, reach 1.0 to 1.4 m, the rope 2.5 s, going on from the ragdoll | sheet, test |
| G8 | `flickLine`: a line of the asked length within 10 %, on the floor | still, test |
| G9 | With `vaporize`: not one blood call in any of the above | test |
| G10 | One plane with no options is exactly today's slice: the existing gore tests pass unchanged | run |

**E4, sounds** (checks: `tsc`; `src/audio/audio.test.ts` 5 s): the eight ids exist, each a stack of catalog recordings,
each peak within 2 dB of `katana_stab`; listed in `docs/notes/audio.md`.

### 9.6 The fixed views

The page: `/?sandbox=executions&exec=<id>&state=<state>&weapon=sword` (add `&armed=1` for `katanaDisarm`). `P` is the
builder's port, `D` its folder `tools/out/katana/<id>/views`, `U` the page with its `exec` and `state`. The clock is frozen
and the dice seeded: the same command twice gives the same picture.

| View | What | Command |
|---|---|---|
| V1 whole | the scene as the player sees it, 24 frames, 96 ms apart (0 to 2.2 s) | `node tools/sheet.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --frames 24 --every 96 --until "window.__exec&&window.__exec.ready" --eval "window.__exec.play()" --out D/V1-<state>.png` |
| V2 hands | the hands, close, dpr 2 | V1 with `--dpr 2 --crop 270,300,900,600 --tile 600`, out `V2-…` |
| V3 side | him and the room | V1 with `&cam=side`, out `V3-…` |
| V4 kill | from 0.10 s before the kill, 32 ms apart | `EXEC_FROM=<kill - 0.10> node tools/sheet.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --frames 24 --every 32 --until "window.__exec&&window.__exec.ready" --script tools/scripts/exec-sheet.mjs --out D/V4-<state>.png` |
| V5 kill, side | the same from the side | V4 with `&cam=side`, out `V5-…` |
| V6 stills | four stills at dpr 2: the top of the wind-up, the contact, kill + 0.016, kill + 0.45 | `EXEC_AT=<seconds> node tools/shot.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --dpr 2 --wait 0 --script tools/scripts/exec-still.mjs --out D/V6-<state>-<name>.png` |
| V7 energy | the energy blade | V1 with `&energy=1`, out `V7-…` |
| M numbers | the measurements | `node tools/shot.mjs --port P --url "U&cam=fp" --wait 0 --script tools/scripts/exec-measure.mjs --out D/M-<state>.png` |

Still times by scene (top of the wind-up, contact, kill):

| Scene | States | Wind-up | Contact | Kill |
|---|---|---|---|---|
| `katanaStab` | `downed`, `floor` | 0.33 | 0.42 | 0.44 |
| `katanaDraw` | `stand` | 0.36 | 0.45 | 1.52 |
| `katanaBehead` | `kneel`, `cower` | 0.96 | 0.42 (the first tap) | 1.06 |
| `katanaSkewer` | `stand` | 0.32 | 0.40 | 1.04 |
| `katanaCuts` | `stand`, `kneel` | 0.34 | 0.63 (cut 4) | 1.14 |
| `katanaRise` | `stand`, `kneel` | 0.43 | 0.50 | 0.52 |
| `katanaDisarm` | `panic` | 0.36 | 0.42 (the bat) | 1.05 |
| `katanaSpin` | `stand`, `kneel` | 0.36 | 0.69 | 0.70 |

**Every pass:** V1, V3, V4, two V6 stills (contact and kill + 0.45), M, in the scene's first state: about 11 minutes.
**The final pass:** all of V1 to V7 and M in the first state; V1 and M in each other state; M alone with `&type=warden`,
`&type=sniper` and `&stair=1`; V3 with `&wall=1`: about 30 minutes.

### 9.7 The owner's video

One video a scene, made on the final pass, 1440x900, about 2 minutes to make:

`node tools/sheet.mjs --port P --url "U&cam=fp" --until "window.__exec&&window.__exec.ready" --eval "window.__exec.play()" --video tools/out/review/katana-exec/<id>.mp4 --frames 150 --every 16 --pick 12 --w 1440 --h 900 --out tools/out/review/katana-exec/<id>.png`

A second copy with `--slow 4` for `katanaCuts`, `katanaDraw` and `katanaSpin`, which are too fast to judge at speed. The
main agent copies them to the main checkout's `tools/out/review/katana-exec/`, shows them in its report, and deletes the
folder once the owner has approved or rejected the work.

## 10. Do not

- **No slow motion, no hit-stop, no time scale**, in any scene or piece. Not for the delayed split, not for the thousand
  cuts.
- **No hold-F anything:** no hold timer, no ring, no "hold" in a prompt. `[F] Execute` is the prompt.
- Do not edit `src/weapons/melee/Kick.ts`, `scenes/stomp.ts` or any existing scene file. The stomp stays for every other
  weapon and plays exactly as it does.
- Do not change the katana in play: `Melee.ts`, `melee/data.ts`, its swings, reach, combos and dashes are untouched. The
  player's own katana model looks and moves as today; the new sockets and the clip must not change it.
- No co-op or PvP path: nothing is sent, nothing added to `src/net/`, `REMOTE_FX`, `REMOTE_MODS` or `FireNote`.
- Never a target: riot men, Brutes, bosses, machines, mission NPCs, burning men, cuffed or collared men, Voice Box
  recruits, headless men, a fake surrenderer with the pin out. `targets.ts` is not changed.
- Prisoner capture is not changed. A man who had not surrendered never counts as a prisoner execution.
- No ammo in the reward.
- **`flare` is 0 on every victim key** (the scarecrow arms).
- No rolling of the blade during a cut. No blade drawn in front of a body it is inside.
- Never pull a blade back out of the skewered man the way it went in.
- No real sword-maker's marks, logos or brands; nothing recreated from another game or film. The scenes are our own.
- No sound generated and no voice generated: the new ids are built from recordings already in the catalog.
- No new runtime dependency. No `performance.now()` or timers in gameplay; clocks are `ctx.time`. No allocation per frame.
- Enemies do not stop to watch. They keep fighting.
- No spread on any weapon; no shotgun spread value touched.
- Never port 5173, never the owner's browser, never `git add -A`, never push, never `rm -rf` a worktree.
- Do not run `solo-parity` or the co-op suite for this job.

## 11. Briefs

Each brief is sent as it stands. To print one whole, self-contained brief (the builder's own block, the rules, and every
section of this plan it needs, tables included), run `node tools/katana-brief.mjs <name>` where `<name>` is `E1`, `E2`,
`E3`, `E4` or a scene id, and send the output. What it puts together:

- an engine brief: 11.0, its own block (11.1 to 11.4), its part of section 4, section 5, its rows of 9.1 and 9.5, section 10;
- a scene brief: 11.0, 11.5, its own block in 11.6, sections 6, 7.0 and its own 7.x, sections 9.1 to 9.4, 9.6, 9.7 and 10.

### 11.0 Rules for every builder

1. Read `CLAUDE.md` first: game facts, the model quality bar, safety. Then `docs/notes/executions.md`.
2. Node 22: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22` in every shell. `npm ci` in your worktree once.
3. Work only in your worktree, on your branch, cut from `katana-exec`. Your first command is `git status` and
   `git log --oneline -1`: if you are not on a commit of `katana-exec`, run `git reset --hard katana-exec` before anything.
4. Your own Vite on your own port, HMR off: `OP2_NO_HMR=1 npx vite --port <port> --strictPort`. **Never port 5173.**
   Restart it after editing `src/` and before any picture (it serves stale code otherwise). Stop it when done: kill the
   process listening on your port, never `pkill -f`. Kill only what you started.
5. Pictures with our tools only: `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port <yours>`.
   Never your own browser.
6. Progress file `tools/out/katana/<name>/PROGRESS.md` in your worktree: plain running notes of what you are doing right
   now, written as you go, not one line a pass. The main agent reads it to answer "what is the status?".
7. **At most 3 refine passes.** A pass is: take the views, compare with the finish line, fix. After the third, stop, keep
   the best version and list what is still wrong.
8. **Stuck rule:** the same error 3 times, or 20 minutes on one thing without progress: write `STUCK: <why>` in the
   progress file and finish with a report.
9. Touch only the files your brief lists. A change needed in any other file: write `NEED: <file>: <what>` in the progress
   file and carry on with the rest. Do not make it.
10. Tests: one file while iterating; before you finish, `npx tsc --noEmit` and the whole suite
    (`npx vitest run --testTimeout=60000`). No test is known to fail. Do not run `solo-parity` or the co-op suite.
11. Commit in your worktree with plain `git commit`, adding your files by name (never `git add -A`). One plain sentence,
    then the trailer `Co-Authored-By: <the model that did the work> <noreply@…>` as `CLAUDE.md` gives it. No push, no merge.
12. Report at the end: the commit hash; what was built, with numbers; every finish-line row as pass or fail with the
    measured number; test results; picture paths; anything not done or not checked. Never say a thing is done when part
    of it is built.
13. Ignore time estimates in any document.

### 11.1 E1, the core (Opus, high; port 5301; worktree `op2-wt/katana-e1`, branch `katana/e1`)

**Goal.** Make the executions system able to play katana scenes: the thirteen items of section 4, E1, to the types of
section 5. No scene is built here: you ship eight placeholders and the machinery.

**Your files.** `src/enemies/outpost/executions/` except `scenes/` files that exist today and `voice.ts`; the eight new
`scenes/katana*.ts` placeholders and `scenes/katanaShake.ts` (an empty export); `src/sandbox/executions.ts`;
`src/lab/panel.ts` (the one execution row); `tools/scripts/exec-sheet.mjs`, `exec-still.mjs`, `exec-measure.mjs`;
`src/core/gameplay.ts` (types only); the file that owns `Outpost.dropped.drop`, only to add a throw velocity;
`docs/notes/executions.md`.

**Settled, do not reopen.** Tap F only. The weapon-set rule and the no-repeat rule of section 3. The type names of
section 5 (scene builders are briefed on them). The stomp plays exactly as today. `targets.ts`, `Kick.ts`, `Weapons.ts`,
`damage.ts`, `src/core/contracts.ts` and every existing scene file are not yours.

**Notes.**
- E2 and E3 are being built beside you. Call them only through optional members (`hands.clipBlade?.()`,
  `gore.cutLine?.()`), so your branch builds and tests without them.
- `regionOf` for the new points: `core`, `nape`, `throat`, `gun` are `chest` (a mark on the neck must not go through the
  head rules); `flankL`, `flankR` are `abdomen`.
- `api.flick(length)` takes the katana's point and the way it was moving on the last frame, drops it to the floor line,
  and calls `gore.flickLine` (kind `scorch` with the energy blade).
- With `&cam=side` on a `blade` scene, put the side camera 3.4 m out, not 2.4, so a man 1.4 m away and a 2.9 m dash fit.
- A yaw key may run past a full turn. Wrap the player's yaw when the scene ends, and prove nothing moves after.
- `checkScene` learns the new fields: `steps` in time order, `blade` ranges, `cuts` inside the scene, `slice` normals of
  length 1, at most 3 in `more`.
- Finish line: section 9.5, C1 to C11. Second-agent review: yes, one pass, by another model, on your diff.

### 11.2 E2, the katana in the scene's hands (Opus, high; port 5302; worktree `op2-wt/katana-e2`, branch `katana/e2`)

**Goal.** A katana the execution scenes can hold, pose, shorten and sheathe: the eight items of section 4, E2.

**Your files.** `src/weapons/viewmodels/execution.ts` and its tests; `src/weapons/viewmodels/models/sword.ts`; new
`src/weapons/viewmodels/models/saya.ts`; new `src/weapons/viewmodels/katanaKit.ts` and its test;
`docs/notes/viewmodels.md`.

**Settled, do not reopen.** The player's own katana must look and move exactly as it does: prove it with one before and
after picture of `/?sandbox=viewmodels&weapon=sword` (`tools/diff.mjs`, 0 % changed). The socket and method names of
section 5. The sheath's measures and three materials (section 4, E2.7); it has no glow and no maker's mark.

**Notes.**
- `gripRrev` is `gripR` with the fist turned end for end on the same 4 cm of hilt; author it with `model.hand` or
  `model.grasp` as the others are, and check the fingers wrap the hilt at dpr 2.
- `clipBlade` must not edit the mesh for good (the knife scenes cache and restore vertices; a clip plane in the material
  or a uniform is cleaner). It must clip the energy beam and its halo too.
- `poseKatana` is pure maths on the wrist frame (`wristFrame` in `execution.ts`) and the prop's sockets. The left hand of
  a two-handed grip is found from the prop's socket after the right hand is set (`gripTarget`).
- Fixed pictures: six stills at dpr 2 of the prop in a neutral sandbox pose: `two`, `one`, `reverse`, `reversePommel`,
  clipped at 0.40 m, and seated in the sheath; one sheet of a 100 degree `bladeArc` with the ribbon on.
- Finish line: section 9.5, H1 to H7. The main agent judges H3 and H6 by eye.

### 11.3 E3, gore for katana kills (Opus, high; port 5303; worktree `op2-wt/katana-e3`, branch `katana/e3`)

**Goal.** The eight items of section 4, E3: many planes in one cut, prepared ahead; a settable hold and parting; a cut
line on a living man; a torn-open belly; a throat spray; the blood shake's line.

**Your files.** `src/gore/sliced.ts`; `src/gore/index.ts` (the `slice` method and new methods only); `src/gore/cut.ts` only
if needed; new `src/gore/katana.ts`; tests beside them; `src/core/contracts.ts` (the additions of section 5 only);
`docs/notes/gore.md`.

**Settled, do not reopen.** A slice with no options is exactly today's (the existing gore tests pass unchanged). Nothing
here runs or is sent in co-op. `src/enemies/damage.ts` is not edited: the extra planes ride in `DamageInfo.sliceOpts`,
which `Gore.slice` reads. Every cap that exists is kept.

**Notes.**
- Read `docs/notes/gore.md`: "Torso breaks, organs, guts and spurts", "Strips, bores and a chest that gets worse",
  "Blood from the wounds", and `sliced.ts` from top to bottom before writing.
- `cutMesh` already takes a geometry and a plane: many planes is each piece cut again. Watch the weld table and the bone
  crossings (caps show bone where a plane crosses one).
- `tearOpen` must never also tear the waist: check what `tearsWaist` in `src/enemies/blast.ts` does with a 15 N·s
  abdomen kill and say so in your report.
- Fixed pictures on `/?sandbox=gore`: a standing Trooper cut on four planes (kill + 0.016 and + 0.5 s); the cut line; the
  torn belly; the flick line; one sheet of the throat spray (24 frames, 32 ms apart). Each also with `vaporize`.
- Finish line: section 9.5, G1 to G10. Second-agent review: yes, one pass, by another model, on your diff: this is the
  risky piece.

### 11.4 E4, sounds (Opus, medium; no port; worktree `op2-wt/katana-e4`, branch `katana/e4`)

**Goal.** The eight ids of section 4, E4, each a `stack` of recordings already in `src/audio/catalog.ts`, on the pattern
of `katana_stab`. Start from the recipes in the table and tune by ear from the audio report. No new file, nothing
generated.

**Your files.** `src/audio/catalog.ts`, `docs/notes/audio.md`, `docs/CREDITS.md` (only if something needs saying).

**Finish line.** Section 9.5, E4. Run `src/audio/audio.test.ts`; re-render the audio report as `CLAUDE.md` asks when the
catalog changes.

### 11.5 Every scene builder

You are building one first-person execution scene for a fast browser shooter. The player has a katana. They tap a key next
to a helpless enemy soldier and the game plays your scene: about one and a half seconds, seen through the player's eyes,
with the player's two gloved hands and the sword on screen. You write one file of data and hooks. The engine does the rest.

**How a scene file works.** Read `src/enemies/outpost/executions/scene.ts` (the types) and, as worked examples,
`scenes/knife.ts` and `scenes/katanaRise.ts` (the template, once it exists). A scene is: camera keys, victim posture keys,
prop keys, cues (sounds, shake, blood, his voice), one kill, and `hooks.frame`, which runs every frame after the keys and
before the arms are solved. Put the katana with `api.katana.pose` (or `poseOn`) from `hooks.frame`; drive every cut with
`bladeArc` from `src/weapons/viewmodels/katanaKit.ts`; make every contact exact from the live point on him. End with the
blood shake from `scenes/katanaShake.ts` (do not edit it).

**What you must do.**
1. Build the scene **exactly as its table says**, moment by moment. The times, the order, the grips, the planes and the
   contacts are fixed. The view-space positions and posture numbers are start values: tune them, keeping the rule beside
   each.
2. Obey the eight laws of a cut (6.3). The most common failure is a cut with no wind-up and no stop. Wind up. Stop dead.
3. Write the scene's test file beside it, on the pattern of `scenes/knife.test.ts`: the contract check, the times, one
   kill, every sound a catalog id, `flare` 0 on every key, and the scene's own rows of 9.4 that a test can hold.
4. Take the fixed views (9.6) each pass and compare them with the finish line (9.3 and your rows of 9.4). Three passes at
   most.
5. On the final pass make the owner's video (9.7) and add your part to `docs/notes/executions.md` with your measured
   numbers.

**Your files.** `src/enemies/outpost/executions/scenes/<id>.ts`, `scenes/<id>.test.ts`, and your part at the end of the
"Katana" section of `docs/notes/executions.md`. Nothing else. If the engine cannot do something the table asks, write
`NEED:` and build the rest.

**Never:** slow motion or hit-stop; `flare` above 0; a blade drawn in front of a body it is inside; a blade rolling during
a cut; your own browser; port 5173.

### 11.6 The scene blocks

Each block is the top of that scene's brief. The rest is put together by `tools/katana-brief.mjs`.

#### `katanaRise` (Neon, `thinking_level` high; port 5310; worktree `op2-wt/katana-rise`, branch `katana/rise`)

You build **two** files' worth: the rising split (7.6) and the blood shake (7.0, `scenes/katanaShake.ts` and its test),
which seven other scenes will import. Write the shake so a scene gives it a start time and the pose the blade is in, and
gets back what to do each frame and its cues. You are the template: write `katanaRise.ts` to be copied, with the wind-up,
the cut, the stop and the shake as four clearly named parts. First state `stand`; also `kneel`. The owner plays your scene
before any other scene is started.

#### `katanaSpin` (Neon, `thinking_level` high; port 5317; worktree `op2-wt/katana-spin`, branch `katana/spin`)

The spin cut (7.8). First state `stand`; also `kneel`. The new things here: camera yaw keys through a full turn, and a
slice with `hold: 0.30`.

#### `katanaBehead` (Neon, `thinking_level` high; port 5313; worktree `op2-wt/katana-behead`, branch `katana/behead`)

The kneeling beheading (7.3). States `kneel` (first) and `cower`. The new things here: he is turned side-on by a victim
key's `yaw` (see `scenes/floorPistol.ts`, which turns a man the same way), and a head taken off whole with `api.sever`
(see `scenes/headRip.ts`).

#### `katanaStab` (Neon, `thinking_level` high; port 5311; worktree `op2-wt/katana-stab`, branch `katana/stab`)

The stab and twist (7.1). States `downed` (first) and `floor`. The new things here: a man lying however he fell, so the
blade is placed from his body with `api.katana.poseOn` and `api.topOf`; the reverse grip; the blade cut short at his skin
with `api.katana.clip`. Read `scenes/stomp.ts`: it is the scene yours replaces while the katana is out.

#### `katanaSkewer` (Neon, `thinking_level` high; port 5314; worktree `op2-wt/katana-skewer`, branch `katana/skewer`)

The skewer and lift (7.4). State `stand`. The new things here: the blade clipped at his skin for 0.68 s while he is
lifted on it (the hook keeps it through his `belly` point as he rises), and `api.tear`. A second model looks at your
result once.

#### `katanaCuts` (Neon, `thinking_level` high; port 5315; worktree `op2-wt/katana-cuts`, branch `katana/cuts`)

The thousand cuts (7.5). First state `stand`; also `kneel` (three planes, not four). The new things here: six chained
cuts from one loop over a table of cuts, `api.cutLine`, `api.precut` and a kill with `more`. A second model looks at your
result once.

#### `katanaDisarm` (Neon, `thinking_level` high; port 5316; worktree `op2-wt/katana-disarm`, branch `katana/disarm`)

The disarm and cut (7.7). State `panic`, with `&armed=1` on every view. The new things here: `keepsGun` and
`api.dropGun`, a cut that is flat-side first on purpose, `api.throatSpray`, and a man kept alive and posed for 0.42 s
after he is cut.

#### `katanaDraw` (Neon, `thinking_level` high; port 5312; worktree `op2-wt/katana-draw`, branch `katana/draw`)

The quiet draw (7.2). State `stand`. The hardest scene, built last. The new things here: `steps` (the player moves 2.9 m),
`free` on the camera keys, the sheath prop and `sheathLine`, `api.cutLine`, and a kill 1.07 s after the cut. Take V3 from
the side with care: the dash, the stop, and the man standing until the click must all read from outside too. A second
model looks at your result once.

## 12. For the owner

**Decisions wanted** (each has a default; the plan is written to the default):

1. **How long the player is held.** Other executions are capped at 1.6 s. With a wind-up, a beat of stillness and the
   blood shake, the katana scenes run 1.10 s (the stab) to 2.05 s (quiet draw); most are 1.5 to 1.95. The player cannot
   be hurt for all of it. Default: allow up to 2.1 s for katana scenes. The other choice is to squeeze every scene into
   1.6 s, which shortens the stillness beats and the shake.
2. **Quiet draw, seen in first person.** You cannot see a man split behind your back. Default: you stop facing away, hold
   still, flick the blood off, and then look back at him over your shoulder while the blade goes into the sheath; the
   click; he splits in view. The other choice is to stay facing away and only hear it.
3. **Who builds the template scene.** Neon builds all eight by default. Fable would be best for the first one (the rising
   split and the blood shake) because the other seven copy its method and its feel. OK to use Fable for that one scene?

**Calls made in this plan** (say if any is wrong):

- With the katana out, katana scenes replace every other execution, not only the stomp.
- The energy blade never draws blood: its throat cut, its torn belly and its "blood shake" are sparks, embers, smoke and a
  scorch line, by the weapon's own rule.
- Disarm and cut plays only on a man still holding his gun; three times as likely on a panicked man.
- The beheading plays on prisoners and on cowering men (both kneel).
- The eight new sounds are stand-ins built from recordings we have. A real sheath slide and click would be worth having
  later; that needs a file from you or your OK to generate one.
- The quiet draw needs 1.5 m of clear floor behind him; with less, another scene plays.
