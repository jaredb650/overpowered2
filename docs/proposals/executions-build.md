# Executions: build plan for the visual team

Status: plan, 2026-12-04. Companion to `docs/proposals/executions.md` (the spec: what an execution is, who, the numbers).
**Where the two differ, this file wins.** Section 9 lists what was changed in the spec and why.

Contents: 1 owner's decisions · 2 stages and order · 3 rules for every agent · 4 the contract (what stage A hands the scenes) ·
5 the fixed views · 6 finish lines · 7 do not · 8 briefs · 9 changes to the spec.

## 1. The owner's decisions (final)

1. Hold 0.45 s to execute; a tap is under 0.2 s.
2. Enemies keep shooting during an execution. The player cannot be hurt.
3. Reward as the spec's section 8 (10 + 10, plus 40 split by need). No ammo.
4. The grenade execution always uses a free grenade: nobody's count changes.
5. Men on the floor: knife and pistol only.
6. Brutes: not in this build.
7. A few new victim and witness lines, voiced locally with Breeze TTS 2.
8. Executing a man who did not surrender is not a prisoner execution.
9. The pistol execution always uses the Ultramag.
10. Riot men can never be executed, shield or no shield.

Also: single player only, no slow motion, head stomps stay as they are.

## 2. Stages

| Stage | What | Builder | Starts when |
|---|---|---|---|
| A | The core: hold F, prompt, state machine, untouchable, glide, reward, morale/Dread/score, co-op off, Hydraulic Arm skip, the two-hand layer, the sandbox and picture scripts, a placeholder scene so the whole loop works | Opus, high | `death-fixes` is merged |
| B | The pistol under the chin (Ultramag), standing and kneeling, end to end. The template for the rest | Fable (named by the owner; confirm the OK is current at launch) | A passed both checks |
| — | **The owner plays B.** Nothing in C starts before a yes | | |
| C1, C2, C3 | Knife, then grenade, then arm rip. One Neon agent each (`thinking_level` high), one after another | Neon | The owner's yes; then the scene before passed |
| D | Victim and witness lines, voiced | Opus, medium | A passed (may run beside B and C: no shared files) |
| E | Knife and pistol on men on the floor (one Neon agent, both scenes) | Neon, high | C3 passed |

Checkers, after every stage: **ChatGPT Sol** checks the code side and is the watchdog for the whole job. **A Claude model that did
not build the piece** judges the look from the fixed views: Fable for B, C and E (for B it must be a fresh Fable agent that gets
only the checker brief), Opus for A's placeholder. D has no look check; Sol checks it and the main agent listens to six clips.

**Branches.** After `death-fixes` merges, the main agent makes branch `executions` from `origin/dev`. Each agent works in its own
worktree `/home/jared/jared/op2-wt/exec-<stage>` on branch `exec-<stage>` cut from `executions`, commits there with plain
`git commit`, and never pushes or merges. The main agent merges a stage into `executions` after both checks pass. Nothing reaches
`dev` without the owner. Neon agents run in an isolation worktree reset to the head of `executions` (Neon cannot reach folders
outside its workspace), so their paths below are relative to the repo root.

**Overlap with `death-fixes`** (it changes `src/enemies/outpost/flight.ts`, `src/enemies/wounds/index.ts`,
`src/enemies/outpost/weapons.ts`, the chatter `lines.json` and clips):

- `src/enemies/wounds/index.ts`: stage A adds one guard (the wound clock skips a man being executed). Only after the merge.
- `src/enemies/outpost/flight.ts`: stage A reads it (`s.corner`, `s.fake`) and edits nothing there. After the merge A re-reads the
  values of `corner` and `fake`, because the cornered-soldier suicide is being retuned.
- `src/enemies/outpost/chatter/lines.json` and `public/audio/chatter/`: stage D appends. Only after the merge.
- `src/enemies/outpost/weapons.ts`: not touched by any stage.

Ports: A 5280, B 5281, C1 5282, C2 5283, C3 5284, D 5285, E 5286, code checker 5287, look checker 5288, spare 5289.

## 3. Rules for every agent (each brief points here)

1. Read `CLAUDE.md` first: game facts, model quality bar, safety.
2. Node 22: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22` in every shell. `npm ci` in your worktree once.
3. Your own Vite on your own port, HMR off: `OP2_NO_HMR=1 npx vite --port <port> --strictPort`. **Never port 5173.** Restart your
   Vite after editing `src/` and before any picture (it serves stale code otherwise). Stop it when done; kill it by its port's
   listener, never with `pkill -f`. Kill only what you started.
4. Pictures with our tools only: `tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`, always with `--port <yours>`. Never your
   own browser. The views are fixed (section 5): take exactly those, into `tools/out/executions/<stage>/views/`.
5. Progress file `tools/out/executions/<stage>/PROGRESS.md`: plain running notes of what you are doing right now, written as you
   go (not one line a pass). The main agent and the watchdog read it.
6. **At most 3 refine passes.** A pass is: take the views, compare with the finish line, fix. After the third, stop, keep the best
   version, and list what is still wrong.
7. **Stuck rule:** the same error 3 times, or 20 minutes on one thing without progress: write `STUCK: <why>` in the progress file
   and finish with a report.
8. Touch only the files your brief lists. If you need a change in another file, write `NEED: <file>: <what>` in the progress file
   and carry on with the rest; do not make it.
9. Tests: one file while iterating; before you finish, `npx tsc --noEmit` and the whole suite
   (`npx vitest run --testTimeout=60000`). No test is known to fail.
10. Commit in your worktree with plain `git commit` (never `git add -A`; add your files by name). One plain sentence, then the
    trailer `Co-Authored-By: <the model that did the work> <noreplySanthropic.com>`. No push, no merge.
11. Report at the end: commit hash, what was built with numbers, each finish-line row as pass or fail with the measured number,
    test results, picture paths, anything not done or not checked. Never say a thing is done when part of it is built.
12. Ignore time estimates in any doc.

## 4. The contract: what stage A hands the scenes

### 4.1 Files and who owns them

No two agents ever hold the same file. A scene agent edits its scene file and nothing else in `src/`.

| Files | Owner |
|---|---|
| `src/enemies/outpost/executions/index.ts` (the system), `targets.ts`, `place.ts`, `pick.ts`, `reward.ts`, `scene.ts` (the types below, track sampling, the victim-point table), `registry.ts`, `placeholder.ts`, and their tests | A |
| `src/weapons/viewmodels/execution.ts` (the two-hand layer and the props) and its test | A |
| `src/sandbox/executions.ts`, `tools/scripts/exec-sheet.mjs`, `exec-still.mjs`, `exec-measure.mjs`, `executions-live.mjs` | A |
| Small hooks in shared files, each listed in A's brief: `src/weapons/Weapons.ts`, `src/core/gameplay.ts`, `src/core/contracts.ts`, `src/core/devflags.ts`, `src/weapons/viewmodels/rig.ts`, `src/weapons/viewmodels/models/index.ts`, `src/enemies/EnemyManager.ts`, `src/enemies/outpost/index.ts`, `soldier.ts`, `prisoners.ts`, `morale.ts`, `src/enemies/wounds/index.ts`, `src/characters/animation/postures.ts`, `HumanoidAnimator.ts`, `src/gore/index.ts`, `src/progression/data.ts`, `index.ts`, `hardware.ts`, `src/lab/` (one row), campaign abort call sites | A |
| `docs/notes/executions.md` | A writes it; each later stage adds its own section at the end |
| `src/enemies/outpost/executions/scenes/pistol.ts` (+ `pistol.test.ts`) | A makes it as a placeholder; **B** owns it from then on |
| `scenes/knife.ts`, `scenes/grenade.ts`, `scenes/arm.ts` (+ tests) | placeholder by A; **C1, C2, C3** |
| `scenes/floorPistol.ts`, `scenes/floorKnife.ts` (+ tests) | empty placeholder by A; **E** |
| `src/enemies/outpost/executions/voice.ts`, `src/enemies/outpost/chatter/*`, `src/enemies/outpost/comms.ts`, `public/audio/chatter/*`, `tools/voice/*`, `docs/notes/chatter.md`, `docs/notes/voices.md` | `voice.ts` made by A with today's lines; **D** owns all of these from then on |

**How a scene is added without touching A's files.** `registry.ts` imports all six scene files from day one. A ships each as
`export default placeholder('<id>')`. A scene agent replaces the body of its own file. Two rules in A's code make that enough:

- A body (`stand`, `kneel`, `floor`) is offered only when some registered scene lists it in `bodies`. The floor placeholders list
  none, so men on the floor are not targets until stage E fills them in.
- When any real scene is allowed for a man, placeholders weigh 0. So after B every execution is the pistol, after C1 pistol or
  knife, and the owner only ever sees finished scenes. The lab row can force any kind.

A may add optional fields to the types below. From the moment B starts, A's types are not renamed or removed; a needed change
goes through the main agent.

### 4.2 The scene definition (`executions/scene.ts`)

```ts
export type ExecId = 'pistol' | 'knife' | 'grenade' | 'arm' | 'floorPistol' | 'floorKnife';
export type Body = 'stand' | 'kneel' | 'floor';           // kneel covers surrendered and cowering
export type V3 = readonly [number, number, number];
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'outBack' | 'snap';   // viewmodels/curves.ts

/** A named point on the victim. A's table maps each to a bone and an offset in shares of body height, so one scene fits
 *  every soldier size. */
export type VictimPoint = 'crown' | 'head' | 'chin' | 'collar' | 'sternum' | 'belly' | 'hips' | 'back'
  | 'shoulderL' | 'shoulderR' | 'forearmL' | 'forearmR' | 'wristL' | 'wristR';

/** `view`: metres in view space (x right, y up, -z ahead), fixed to the screen.
 *  `on`: a point on him plus an offset in his body axes (x his left, y up, z his front), found again every frame. */
export type Anchor = { view: V3 } | { on: VictimPoint; off?: V3 };

export interface HandKey {
  t: number;              // seconds from the scene's start
  at: Anchor;             // where the middle of the palm goes
  palm: V3;               // the way the palm faces, and
  fingers: V3;            // the way the fingers point (kit/model.ts `grasp`): view axes for `view`, his body axes for `on`
  pose: Float32Array;     // finger curls: poses.ts HANDS.x, or the scene's own from arms.ts `packPose`
  trigger?: number;       // 0..1 index finger pull
  ease?: Ease;            // how the hand gets here from the key before (default 'inOut')
}
export type PropId = 'pistol' | 'knife' | 'grenade';       // Ultramag, Shiv, frag: second copies built by A at load
export interface PropKey { t: number; prop: PropId; hand: 'L' | 'R'; show: boolean }  // rigid in that hand at its grip socket

export interface Framing { dist: number; aim: VictimPoint; drop: number }  // feet-to-feet metres; the camera looks at `aim`;
                                                                           // `drop`: metres the eye is lowered (a lean, a knee)
export interface CamKey { t: number; yaw?: number; pitch?: number; drop?: number; ease?: Ease }  // offsets from the framing

export interface VictimKey {
  t: number;
  shape: Partial<PostureShape>;   // the numbers of postures.ts `Shape`, laid over his body's base shape
                                  // (stand: flat; kneel: the `kneel` row; floor: `downed`)
  rate?: number;                  // ease rate (9 as everywhere; 22 for a jolt)
  pull?: number; lift?: number;   // metres his root is moved toward the player / up
  yaw?: number;                   // radians his root is turned from facing the player
}

export type Cue =
  | { t: number; sound: string; at?: VictimPoint; volume?: number; pitch?: number }   // catalog id, played at him
  | { t: number; shake: number } | { t: number; kick: readonly [number, number] } | { t: number; fov: readonly [number, number] }
  | { t: number; blood: VictimPoint; amount: number; dir?: V3 }                       // fx only
  | { t: number; mark: VictimPoint; severity: number; type: DamageType }              // gore.wound: a mark, never a hit
  | { t: number; say: 'victim' | 'witness' }                                          // executions/voice.ts
  | { t: number; call: string };                                                      // hooks.cue(api, name)

export interface KillSpec {
  type: DamageType; region: GoreRegion; at: VictimPoint;
  dir: V3;                // his body axes
  force: number;          // newton-seconds, as every DamageInfo
  over: number;           // damage = his health + over
  gib?: boolean;
  fling?: { speed: number; dir: V3; up: number };   // metres a second; A turns it into gore.fling's newton-seconds by his mass
}

export interface ExecScene {
  id: ExecId;
  placeholder?: boolean;
  bodies: readonly Body[];
  length: number;         // seconds the player is held, at most 1.6
  fov?: number;           // degrees, both cameras, for the scene (default 70; 60 to 80)
  killAt: number;         // one kill, at this time
  drawAt: number;         // the gun starts back up (length - 0.15)
  framing: Partial<Record<Body, Framing>>;
  allowed?(f: PickFacts): boolean;     // head whole, the arm still on, a clear kick lane
  weight?(f: PickFacts): number;       // spec section 4
  camera: readonly CamKey[]; left: readonly HandKey[]; right: readonly HandKey[];
  props: readonly PropKey[]; victim: readonly VictimKey[]; cues: readonly Cue[];
  kill: KillSpec | null;               // null: the scene kills in a hook (the grenade's blast)
  tail?: number;                       // seconds `hooks.frame` keeps running after the player is free (the grenade's fuse)
  hooks?: {
    begin?(api: SceneApi): void;
    frame?(api: SceneApi, t: number, dt: number): void;   // after the tracks are sampled, before the arms are solved
    cue?(api: SceneApi, name: string): void;
    killed?(api: SceneApi): void;
    end?(api: SceneApi, aborted: boolean): void;
  };
}

/** What a hook may use. Nothing else in the game is reached from a scene file. */
export interface SceneApi {
  readonly ctx: Ctx; readonly enemy: EnemyInstance; readonly char: CharacterInstance; readonly body: Body;
  point(p: VictimPoint, out: THREE.Vector3): THREE.Vector3;             // world
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;      // world to view space (the inverse of rig.toWorld)
  hand(side: 'L' | 'R'): { position: THREE.Vector3; quaternion: THREE.Quaternion };  // this frame's target, view space: writable
  prop(id: PropId): Model;                                              // its parts and sockets (slide, muzzle, blade)
  killNow(spec?: KillSpec): void;                                       // the one kill, through the damage model
  explode(at: THREE.Vector3, radius: number, damage: number): void;     // source execute_<id>, never hurts the player
  readonly lane: THREE.Vector3 | null;                                  // the clear kick direction, if place.ts found one
  readonly limb: CorpseHit | null;                                      // the piece the scene's last `sever` made (arm)
  sever(region: GoreRegion): void; holdLimb(viewPoint: THREE.Vector3 | null, velocity?: THREE.Vector3): void;
}
```

Rules of the contract:

- **The clock is A's.** A scene never reads time or `Math.random` for motion; `t` runs on `ctx.time.playerDt`. A scene is pure
  data plus hooks that allocate nothing per frame.
- **The damage source is `execute_<id>`** and the kill goes through `Outpost.killOutright` with no hit-stop. Nothing before the
  kill calls `applyDamage`.
- **The arms are solved late**, after the victim is posed in the same frame (`render.beforeDraw`), so a hand on him does not trail
  him by a frame.
- **Props ride the hand.** A prop is fixed in its hand at its own grip socket (the Ultramag's `gripR`). A scene moves the hand;
  it never moves the prop apart from the hand. Moving parts (slide, hammer, blade length) are the scene's, through `api.prop`.
- **The victim is animation until the kill**: A takes him off his physics body at the start (`gore.giveBack`) and sets
  `scriptedNpc`, `carried`, `pinned`, a `damageFilter` that passes only `execute_` sources, and `Soldier.executing`.
- **Framing is by a point on him**, not a fixed pitch, so a tall Warden and a short Trooper frame alike. `dist` and `drop` are
  the scene's to tune inside the ranges of section 6.
- **One field of view for both cameras during the scene.** In play the arms are drawn at 58 degrees over a world at 90, so
  at the same depth a glove or a pistol is drawn 1.8 times the size of his body. For a hand on a collar that reads as a giant's
  hand. So A eases the world camera to the scene's `fov` over the 0.2 s glide and sets the arms' camera to the same while no arm
  is on screen, and puts both back from `drawAt`. `toView` is then exact at any FOV setting.
- **Both hands are off the screen by `drawAt`** (a `view` key low out of shot), so the gun's own arms never share the screen
  with the scene's.

### 4.3 What else A provides

- `WeaponSystem.meleeHold: { offer(): boolean; begin(): void } | null` (spec section 3).
- The sandbox and scripts of section 5, and `window.__exec` with `ready`, `play(kind?, state?)`, `metrics()`.
- `executions/voice.ts`: `victimLine(o, s, state)` and `witnessLine(o, victim, id)`, called by the `say` cues. A ships them with
  today's voiced lines (`beg`, `dying`, `panic`, forced). D replaces their insides.
- Events `execution:start`, `execution:kill`, `execution:end` (spec section 10).
- For the arm: `SeverResult.limb` and `gore.holdPart` behind `api.sever` and `api.holdLimb`, with a test, so C3 needs no gore edit.

## 5. The fixed views

Every builder and checker takes exactly these. Times snap to 16 ms frames. All are repeatable: the clock is frozen and
`Math.random` seeded (default seed 1); the same command twice gives the same picture (`tools/diff.mjs`: 0 % at the default
threshold).

**The page** (stage A builds it on the arena pattern: the real game, `createCtx` + `Game`, with real Outpost soldiers):

`/?sandbox=executions&exec=<id>&state=<stand|kneel|cower|panic|floor>&type=<trooper|gunner|rocketeer|sniper|warden>&cam=<fp|side>&wall=<0|1>&stair=<0|1>&fling=<1|0>&squad=<0|1>`

- A flat lit yard. The player and one victim are put at fixed coordinates, 2.0 m apart, facing each other; `state=stand` is a
  mortally wounded man on his feet, `kneel` a surrendered one, `cower` and `panic` as named, `floor` a floored one.
- `cam=fp` is the player's own view. `cam=side` is a fixed camera 2.4 m to the player's right of the midpoint, 1.3 m up, looking
  at the midpoint: the victim and the room (the first-person arms do not show in it).
- `wall=1`: a wall 0.6 m behind the victim and one 0.6 m behind the player. `stair=1`: the victim one 0.3 m step up.
  `squad=1`: four troopers 12 m behind the victim (the grenade's friends). `fling=0`: the kill's throw is left out (handoff check).
- Physical bodies on, as in the game, so the victim starts on his physics body.
- `window.__exec.ready` is true once the men stand in their state. `play()` starts the scene the URL names, exactly as a
  completed hold does. `metrics()` returns the numbers of section 6 for the last scene played.

**The commands** (`P` = your port, `S` = your stage folder, `U` = the page URL with your `exec` and `state`):

| View | What | Command |
|---|---|---|
| V1 whole | The scene as the player sees it, 24 frames | `node tools/sheet.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --frames 24 --every E --until "window.__exec&&window.__exec.ready" --eval "window.__exec.play()" --video tools/out/executions/S/views/V1-<exec>-<state>.mp4 --out tools/out/executions/S/views/V1-<exec>-<state>.png` |
| V2 hands | The hands, close, dpr 2 | V1 plus `--dpr 2 --crop 270,300,900,600 --tile 600`, no video, out `V2-...` |
| V3 side | The victim and the room | V1 with `&cam=side`, out `V3-...` |
| V4 handoff | From 0.10 s before the kill, every 32 ms | `EXEC_FROM=<killAt - 0.10> node tools/sheet.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --frames 24 --every 32 --until "window.__exec&&window.__exec.ready" --script tools/scripts/exec-sheet.mjs --out .../V4-<exec>-<state>.png` |
| V5 handoff, side | The same from the side, once with the throw and once without | V4 with `&cam=side`, and again with `&cam=side&fling=0`, out `V5-...` and `V5nofling-...` |
| V6 stills | Four dpr 2, 1440x900 stills: grab (0.22 s), contact, kill (killAt + 0.016), after (killAt + 0.25) | `EXEC_AT=<seconds> node tools/shot.mjs --port P --url "U&cam=fp" --w 1440 --h 900 --dpr 2 --wait 0 --script tools/scripts/exec-still.mjs --out .../V6-<exec>-<state>-<name>.png` |
| V7 wall | Nothing through a wall | V3 with `&wall=1`, and the V6 "after" still with `&wall=1` from `fp` and from `side` |
| V8 sizes | Tall and short men | V1 with `&type=warden`, and with `&type=sniper` |
| V9 stair | One step up | V1 with `&stair=1` |
| M numbers | The measurements as JSON | `node tools/shot.mjs --port P --url "U&cam=fp" --wait 0 --script tools/scripts/exec-measure.mjs --out .../M-<exec>-<state>.png` (prints `metrics()`) |

`E` (ms between frames) and the contact time by scene:

| Scene | `--every` | Covers | Contact still at |
|---|---|---|---|
| placeholder | 32 | 0 to 0.74 s | 0.25 |
| pistol | 64 | 0 to 1.47 s | 0.56 (muzzle under the jaw) |
| knife | 64 | 0 to 1.47 s | 0.40 (blade in) |
| arm | 80 | 0 to 1.84 s | 0.56 (the arm comes off) |
| grenade | 96 | 0 to 2.21 s (past the blast at 2.05) | 0.56 (grenade in the vest) |
| floor pistol, floor knife | 64 | 0 to 1.47 s | the scene's own, named in its notes |

**Which states get which views.** `stand` and `kneel`: all of V1 to V9 and M. `cower` and `panic`: V1 and M only. `floor`
(stage E): V1 to V7 and M. The grenade adds `&squad=1` to every view.

**Checked against the tools.** `sheet.mjs` has the frozen clock, `--frames`, `--every`, `--crop`, `--dpr`, `--until`, `--eval`,
`--script` and `--video`; `shot.mjs` has `--dpr`, `--w`, `--h` and scripts with a `before` hook; `tools/scripts/lib/steady.mjs`
freezes the page. Two things are missing and are stage A's to add:

- `tools/scripts/exec-sheet.mjs`: a `sheet.mjs` trigger. It calls `window.__exec.play()` and then moves the frozen clock on by
  `EXEC_FROM` seconds with the helpers' `sleep`, so a sheet can start in the middle of a scene.
- `tools/scripts/exec-still.mjs` and `exec-measure.mjs`: `shot.mjs` scripts on `steady.mjs` (`install` in `before`, `ready`
  until `window.__exec.ready`, `play()`, then `frames(round(EXEC_AT / 0.016))` and the shot; the measure script runs the whole
  scene plus 1 s and returns `metrics()`).

`metrics()` must return at least: `length`, `killAt`, `standError` (m, at 0.2 s), `contactErrL/R` (worst cm between a palm and its
`on` anchor after 0.2 s), `wristL/R` (worst bend, degrees, as `tools/scripts/hands-grips.mjs` measures), `camNearest` (least metres
from the camera to any victim bone), `beginJump` and `handoffJump` (worst cm any of head, chest, hips, both hands, both feet moved
between the frame before and the frame of the start, and of the kill), `speedAfter` (worst bone speed, m/s, in the 5 frames after
the kill), `landed` (m from where he stood to where his hips rest), `fovRatio` (world FOV tangent over the arms' FOV tangent,
worst from 0.2 s to `drawAt`), `armEndSeen` (true if the cut upper end of an arm was ever inside the screen), `frameMs` (mean frame time over the scene) and `idleMs` (over
the 1 s before it), `worstMs`, `playerDamage`, `gunRoll` (worst degrees the held prop turns about its barrel), `muzzleGap` (cm
from the muzzle to the scene's target point at the contact time), `victimThroughWall` and `playerThroughWall` (true or false).

## 6. Finish lines

A stage is finished when every row is measured and passes, or is listed as failing after 3 passes. "M" means the number comes
from `metrics()`; "test" means a Vitest case; "eye" means the look checker judges it from the named view.

### All scenes (B, C, E), on a Trooper, `stand` and `kneel` (or `floor`)

| # | Row | Number | How |
|---|---|---|---|
| S1 | Length and kill | within 0.05 s of the scene's own numbers below; length at most 1.6 s; one kill | M, test |
| S2 | Where the player ends the glide | within 0.03 m of the stand spot and 1 degree of the framing, at 0.2 s | M |
| S3 | Hands on him | a palm is within 1.5 cm of its `on` anchor on every frame it is keyed there | M |
| S4 | Wrists | bend at most 25 degrees at a held key, 40 on any frame | M |
| S5 | Fingers | closed round what they hold: no finger straight, no fingertip inside the prop or the glove | eye, V2 and V6 |
| S6 | A held gun or knife | not turned about its barrel or blade more than 3 degrees (no roll, no twist); the pistol only ever in the right hand | M, eye |
| S7 | The camera and him | no part of him nearer than 0.30 m to the camera; his face not cut by the edge of the screen at the contact still | M, eye V6 |
| S8 | What matters is in the middle | the contact point is inside the middle half of the screen (x 360 to 1080, y 225 to 675 at 1440x900) at the contact still | eye V6 |
| S9 | Walls | neither body through a wall, before or after the kill | M, eye V7 |
| S10 | Start | no bone jumps more than 8 cm when he comes off his physics body | M |
| S11 | Handoff | with `fling=0`, no bone moves more than 3 cm between the last animated frame and the first ragdoll frame, and no bone goes faster than 2 m/s in the next 5 frames; with the throw, none faster than 1.5 times the scene's throw | M, eye V4 V5 |
| S12 | Untouchable | the player takes 0 damage from the start to 0.5 s after the end | M, test |
| S13 | Cost | mean frame time in the scene at most 0.5 ms over idle; no frame over 25 ms; no allocation per frame in the scene's hooks | M, code check |
| S14 | Sizes | S3, S4, S7 hold on a Warden and a Sniper; a type that cannot pass is taken off the allowed list and reported | M, V8 |
| S15 | Stairs | S3 and S7 hold with him one 0.3 m step up | M, V9 |
| S16 | Sound | every cue is a catalog id and fires within one frame of its picture | test, V1 video |
| S17 | No slow motion, no hit-stop | the world clock's scale is the same before, during and after | test |
| S18 | One field of view | `fovRatio` 1.00, within 0.02, from 0.2 s to `drawAt`; a glove on him looks the size of a hand, the pistol the size of a pistol | M, eye V6 |
| S19 | Arms | the cut upper end of an arm is never on screen; both hands are gone before the gun comes back | M `armEndSeen`, eye V1 |
| S20 | Tests | the scene's own test file, A's contract test over the registry, `tsc`, the whole suite | run |
| S21 | Notes | the scene's section in `docs/notes/executions.md` with its real numbers | read |

Framing ranges (the scene picks inside them): `stand` dist 0.50 to 0.62 m, drop 0 to 0.10; `kneel` dist 0.45 to 0.55, drop 0 to
0.40 (a lean toward him); `floor` 0.45 to 0.60 to the side of his chest, drop 0.60 to 0.90. `fov` 60 to 80. No keyed hand
further from the eye than `REACH`, the distance stage A measures (the furthest a hand in the lower half of the screen can be
before the arm's cut end shows) and writes in `docs/notes/executions.md`.

### Stage A

| # | Row | Number | How |
|---|---|---|---|
| A1 | Tap and hold | released under 0.20 s: kick or stomp on release; 0.20 to 0.45 s: nothing; 0.45 s: execution; no target: kick on the press, the same frame as today | test |
| A2 | Ring | fill `(held - 0.12) / 0.33`; nothing shown under 0.12 s | test |
| A3 | Reach | 2.4 m flat, cone cos 0.6, at most 0.6 m height difference, clear line to his chest; panicked men 1.6 m | test |
| A4 | Who | every row of the spec's section 2 and of section 7 here, yes and no; riot and brute never; a crouched player never | test |
| A5 | Prompt | `Hold [F] to execute` in `#ff6a3a`; on a kneeling man one joined line with the capture prompt; never shown when no stand spot exists | test, one still |
| A6 | Glide and untouchable | S2 and S12 with the placeholder | M, test |
| A7 | The victim | cannot be hurt by any other source in the scene; `refuse` fires 0 times; his wound clock, morale tick and brain do nothing to him | test |
| A8 | Counts | surrendered man: `captives.executed` +1 and `enemy:executed` once; any other: 0 and none. Witnesses lose 27 morale. Dread +5 over the kill's own. Style row `EXECUTED` +150. Adrenaline trips | test |
| A9 | Reward | the five rows of the spec's table, exactly; given at the kill | test |
| A10 | Co-op and PvP | with a co-op world or a PvP match: no search, no prompt, F kicks on the press | test |
| A11 | Hydraulic Arm | with a target in focus the press grabs nothing; with none it grabs as today | test |
| A12 | The two-hand layer | both arms drawn with the gun holstered; S3, S18, S19 with the placeholder's one hand on his collar; arms solved in the same frame as his pose; `REACH` measured and tested | M, eye V2 |
| A13 | Placeholder scene | glide 0.2 s, left hand to his collar, kill at 0.25 s, free at 0.45 s; S10, S11, S13 pass | M, V1 V4 V5 |
| A14 | Interruptions | a cutscene, a teleport, the shop, a wave-end screen or a run reset mid-scene: the kill is counted once (none on reset), the gun is back, the player is free | test |
| A15 | Nothing else can start | no brain chip, stim, grenade or call-in starts while the scene runs | test |
| A16 | Pictures repeat | the same V1 command twice: 0 % different | `tools/diff.mjs` |
| A17 | Single player unchanged | `tools/solo-parity.mjs`: no scenario differs except by a hold of F on a target | run |
| A18 | Scene contract test | one test walks the registry: keys in time order, one kill, `drawAt` < `length` at most 1.6, every sound a catalog id, every framing in range | test |
| A19 | Tests and notes | `tsc`, the whole suite, `docs/notes/executions.md`, the lab row | run, read |

### Stage B: pistol (`execute_pistol`)

Length 1.25 s, kill at 0.70, gun back up from 1.10. All of S1 to S21, and:

| # | Row | Number | How |
|---|---|---|---|
| B1 | Collar | left hand shut on his collar from 0.20 to 0.85 s; he is pulled 0.12 m in | M, V2 |
| B2 | The Ultramag | in the right hand on its `gripR` socket with `HANDS.grip` for the whole scene: three fingers shut on the grip, index on the trigger, thumb over the top, no glove inside the gun | eye V2 V6 |
| B3 | Under the chin | from 0.55 to 0.70 s the muzzle is 1.5 to 3 cm under his jaw; the barrel points from the chin to the crown within 20 degrees | M `muzzleGap`, eye V6 |
| B4 | The gun comes up, it does not spin | it rises and tips up only; S6 | M, V1 |
| B5 | The shot | flash, slide back, trigger pulled, `ultramag_shot`, camera kick -0.05 rad, shake 0.3: all on the kill frame | test, V4 |
| B6 | The death | a bullet to the head, damage his health + 60, so the head bursts (the damage model's own outcomes); he drops within 0.6 m of where he stood or knelt | M `landed`, eye V4 V5 |
| B7 | Kneeling | the player leans in (`drop`); the same grip and muzzle numbers | M, V1 V6 kneel |

### Stage C1: knife (`execute_knife`)

Length 1.45 s, thrust at 0.38, kill at 1.05, gun from 1.30. S1 to S21, and:

| # | Row | Number | How |
|---|---|---|---|
| K1 | The Shiv | right hand, fist round the grip, blade up out of the thumb side; S6 | eye V2 V6 |
| K2 | The blade goes in | from 0.38 to 0.95 s the blade shown is as long as the gap from the guard to his chest, within 1 cm; no blade drawn past his body | M, eye V6 |
| K3 | Him | up on his toes 3 cm at the thrust, a second jerk of 4 cm at 0.55 | V3 |
| K4 | The shove | left hand flat, 15 cm forward at the kill; he is thrown 2.8 m/s away and 0.6 up and comes to rest 1 to 2.5 m off | M `landed` |
| K5 | The death | type `slash`, region chest; blood at the thrust and at the pull-out | test, V1 |

### Stage C2: grenade (`execute_grenade`)

Held 1.10 s; pin at 0.45, in the vest at 0.55, kick at 0.75 to 0.80, blast at 2.05. S1 to S21 (S11 at the kick, not at a kill), and:

| # | Row | Number | How |
|---|---|---|---|
| G1 | Free | the player's grenade count and his own are the same before and after | test |
| G2 | The kick lane | offered only with 6 m clear along the kick; aimed at up to three friends within 25 m when they are within 75 degrees of the line, else straight away | test |
| G3 | The flight | thrown alive at 9 m/s and 3 up; lands 7 to 11 m out on flat ground | M `landed` |
| G4 | The blast | 1.5 s after the stuffing; radius 7 m, damage 190; he is gibbed; counted as this execution once, even if shot in the air first | test |
| G5 | Never hurts the player | 0 damage standing 1 m from the blast | test |
| G6 | The hands | grenade held round its body, the ring pulled by the left hand, jammed into the front of his vest; both hands gone before the kick | eye V2 V6 |

### Stage C3: arm (`execute_arm`)

Length 1.6 s; the arm comes off at 0.55, kill at 1.05, the arm is thrown aside at 1.25. S1 to S21, and:

| # | Row | Number | How |
|---|---|---|---|
| R1 | Which arm | the one at the player's right hand; if it is gone, the other, mirrored; neither: not offered | test |
| R2 | The rip | both hands shut on his forearm, then one on his shoulder; `bone_snap` at 0.45, `limb_rip` at 0.55 with the cut | test, V1 |
| R3 | The arm in the fist | from 0.55 to 1.25 s its wrist is within 2 cm of the right palm; it is his real limb, in the world, never nearer than 0.20 m to the camera | M, eye V2 |
| R4 | The blow | type `melee`, region head (the body keeps its head); thrown 3.5 m/s sideways; shake 0.4 | test, V4 |
| R5 | After | the arm leaves the hand with the hand's speed and falls as any limb | V1 |

### Stage D: voice

| # | Row | Number | How |
|---|---|---|---|
| D1 | Victim lines | 2 lines for each of kneeling, dying and panicked, said by all four voices: 24 clips. Each at most 5 words and 1.0 s, because the kill cuts it | count, listen |
| D2 | Witness lines | 6 shared rows in four voices and 1 row for each personality: 28 clips, each at most 2.5 s; one said by one witness within 14 m, 0.4 to 1.2 s after the kill, at most once every 20 s | count, test |
| D3 | The file | `lines.json` only grows: the diff shows added rows at the end and no changed row; every new row has a `direction` | `git diff` |
| D4 | Takes | every clip passes the pipeline's read-back (word error 0), or is listed as text only | the pipeline's report |
| D5 | Size and level | made by `tools/voice/chatter-breeze.py` with the settings the other chatter clips have; within 1 dB of the mean of the existing clips of that voice | measure |
| D6 | Cut at the kill | the victim's line stops within one frame of the kill | test |
| D7 | Tests | the chatter tests, `src/audio/audio.test.ts`, `tsc`, the whole suite; the audio report re-rendered if the catalog changed | run |

Voices: `t2` Veteran is Breeze `trooper1`, `t3` Stickler `trooper2`, `t4` Rookie `trooper3`, `t5` Wiseguy `trooper4`.

### Stage E: floor

`floorPistol` and `floorKnife`, each at most 1.3 s. S1 to S13 and S16 to S21 with `state=floor`, and:

| # | Row | Number | How |
|---|---|---|---|
| E1 | Who | a floored man (`injuries.floored`) and one crawling prone (`isCrawlingProne`). A man gore holds on the floor after a knockdown is still not a target | test |
| E2 | The tap | a tap of F on him still head-stomps, exactly as today | test |
| E3 | The player goes down to him | eye lowered 0.60 to 0.90 m by 0.25 s, back up by the end | M, V1 |
| E4 | Pistol | Ultramag in the right hand, muzzle 2 to 4 cm from his skull at the shot; the left hand flat on his back or chest | M, eye V6 |
| E5 | Knife | the Shiv down into him between the shoulders (or the chest, if he lies face up); K2's blade rule | M, eye V6 |
| E6 | No arm, no grenade | neither is ever picked for a man on the floor | test |

## 7. Do not

- Do not change head stomps or any kick: `src/weapons/melee/Kick.ts` is not edited by anyone.
- No slow motion, no hit-stop, no time scale, in any scene or in the core.
- No spread on any weapon, and no shotgun spread value touched.
- The Hydraulic Arm behaves as today whenever no execution target is in focus. Its interact grab is untouched.
- No co-op or PvP path: nothing is sent, nothing is added to `src/net/`, `REMOTE_FX`, `REMOTE_MODS` or `FireNote`.
- Riot men are never targets. Brutes are not targets in this build. Bosses, machines, mission NPCs, burning men, cuffed or
  collared men, Voice Box recruits, headless men, a fake surrenderer with the pin out: never.
- Prisoner capture is not changed: 0.4 s hold, a second tap releases, the prompt text, the pay.
- A non-surrendered man executed never counts as a prisoner execution.
- No ammo in the reward. The grenade never costs a grenade.
- The pistol is always the Ultramag and always in the right hand. No rolling or twisting a gun or the knife.
- No real gun names, logos or brands; nothing recreated from another game.
- Enemies do not stop to watch. They keep fighting.
- Do not edit `src/enemies/outpost/flight.ts` or `src/enemies/outpost/weapons.ts`.
- Do not change an existing row of `lines.json` or an existing clip.
- No new runtime dependency. No `performance.now()` or timers in gameplay. No allocation per frame.
- Never port 5173, never the owner's browser, never `git add -A`, never push.

## 8. Briefs

The main agent fills `<...>` and sends the text as it is. Every agent can read this file in its worktree.

### 8.1 Stage A builder (Opus, high)

> You are building stage A of "executions" for OVERPOWERED 2, a browser FPS: the core that lets the player hold F on a broken or
> helpless human soldier and kill him by hand in a short first-person scene. You build the system and a placeholder scene; other
> agents build the real scenes on top of it later, without touching your files.
>
> Worktree: `/home/jared/jared/op2-wt/exec-a-core`, branch `exec-a-core`. Port 5280. Progress file:
> `tools/out/executions/a-core/PROGRESS.md`.
>
> Read, in this order: `CLAUDE.md`; `docs/proposals/executions-build.md` (sections 1, 3, 4, 5, 6 "All scenes" and "Stage A", 7, 9);
> `docs/proposals/executions.md` (the spec; where it differs from the build plan, the build plan wins). Follow section 3 of the
> build plan to the letter: Node 22 by nvm, `npm ci`, your own Vite on 5280 with `OP2_NO_HMR=1`, never port 5173, our picture tools
> only, the progress file, at most 3 refine passes, the stuck rule, plain `git commit`, no push.
>
> Build exactly the contract of section 4: the files in its table under "A", the types of 4.2 as written, the six scene files as
> placeholders (`pistol`, `knife`, `grenade`, `arm` list `stand` and `kneel`; the two floor ones list no body), and the registry
> rules of 4.1. Build the sandbox, the three picture scripts and `metrics()` of section 5.
>
> Things the spec got wrong that you must build the right way (section 9 has the reasons):
> 1. The arms are hidden whenever the gun is (`rig.solveArms`, `shown`). Your layer must draw and solve both arms with the gun
>    holstered.
> 2. Solve the arms late, in `render.beforeDraw`, after the victim is posed in the same frame.
> 3. A parked player's `forward` and eye height are not refreshed (`Player.update` returns early). Write `yaw`, `pitch` and
>    `forward` yourself, and lower `player.eye.y` after `carry` for the framing's `drop`. A crouched player is not offered a target.
> 4. The victim is nearly always on his physics body already (`enemies/alwaysOn.ts`). Call `gore.giveBack` at the start and check
>    `beginJump`.
> 5. `gore.fling` takes newton-seconds. Turn a scene's speed into an impulse with his mass.
> 6. Set `scriptedNpc` and mode `hold`: that already turns his brain off, so do not edit `flight.ts`. Do guard the wound clock
>    (`enemies/wounds/index.ts`, one line), the morale tick and `Prisoners.update`'s refuse check.
> 7. Postures are one shared table. Add a scripted shape to `Postures` and the animator (and `rightOnly`) so scenes carry their
>    own shapes as data.
> 8. Step the victim's animator on `playerDt` while he is executed.
> 9. Both cameras share one field of view during the scene (contract rules in 4.2), or the gloves are drawn 1.8 times too big
>    against his body. The arms' shoulders slide to reach any target (`Arm.solve`), so there is no hard reach box: measure
>    `REACH` in the sandbox, write it in the notes and test the scenes against it.
>
> Shared files you may edit, with small hooks only: `src/weapons/Weapons.ts`, `src/core/gameplay.ts`, `src/core/contracts.ts`,
> `src/core/devflags.ts`, `src/weapons/viewmodels/rig.ts`, `src/weapons/viewmodels/models/index.ts`, `src/enemies/EnemyManager.ts`,
> `src/enemies/outpost/index.ts`, `soldier.ts`, `prisoners.ts`, `morale.ts`, `src/enemies/wounds/index.ts`,
> `src/characters/animation/postures.ts`, `HumanoidAnimator.ts`, `src/gore/index.ts` (only `holdPart` and `SeverResult.limb`),
> `src/progression/data.ts`, `index.ts`, `hardware.ts`, one row in `src/lab/`, and the places a level script takes the player
> (to abort). Not `Kick.ts`, not `flight.ts`, not `outpost/weapons.ts`, nothing in `src/net/`.
>
> Finish line: every row of "Stage A" in section 6, measured. Views: V1, V2, V4, V5 and M for the placeholder on `stand` and
> `kneel`; one still of each prompt. Obey section 7 ("Do not").
>
> Report as section 3, rule 11, and list every type or name you changed from section 4.2.

### 8.2 Stage B builder (Fable)

> You are building one first-person execution scene for OVERPOWERED 2, a browser FPS: the player grabs a soldier by the collar,
> puts a pistol under his chin and fires. It is the template three more scenes will copy, and the owner plays it before they start.
> The core (hold F, placing, untouchable, the two-hand layer, the sandbox) is built. You write one scene file.
>
> Worktree: `/home/jared/jared/op2-wt/exec-b-pistol`, branch `exec-b-pistol`. Port 5281. Progress file:
> `tools/out/executions/b-pistol/PROGRESS.md`.
>
> Read: `CLAUDE.md` (the model quality bar and hand grips above all); `docs/proposals/executions-build.md` sections 1, 3, 4, 5,
> 6 ("All scenes" and "Stage B"), 7; `docs/notes/executions.md` (what stage A really built); `docs/notes/viewmodels.md`, "Hand
> frames and contact"; the spec's pistol table in `docs/proposals/executions.md` 6.5. Follow section 3 of the build plan to the
> letter: Node 22 by nvm, `npm ci`, your own Vite on 5281 with `OP2_NO_HMR=1`, never port 5173, our picture tools only, the
> progress file, at most 3 refine passes, the stuck rule, plain `git commit`, no push.
>
> You may edit only `src/enemies/outpost/executions/scenes/pistol.ts`, a new `scenes/pistol.test.ts`, and your own section at the
> end of `docs/notes/executions.md`. If the contract cannot express something, write `NEED:` in the progress file; do not edit
> stage A's files.
>
> The scene, both `stand` and `kneel`: 1.25 s. Left hand shuts on his collar at 0.20 and yanks him 0.12 m in; the right hand
> brings the Ultramag up from low right between 0.30 and 0.55 to under his jaw, barrel up through the skull; the shot and the
> kill at 0.70; the left hand lets go at 0.85; hands out, gun back from 1.10. The pistol stays in the right hand on its own grip
> socket and never rolls or twists: it rises and tips up. Kneeling: the player leans in.
>
> Finish line: every row of "All scenes" and "Stage B" in section 6, measured with `metrics()`. Views: all of V1 to V9 and M for
> `stand` and `kneel`, V1 and M for `cower` and `panic` (section 5, with `exec=pistol`). Look at your own sheets at full size
> before you call a pass done. Obey section 7.
>
> Report as section 3, rule 11, with each row's measured number and the picture paths.

### 8.3 Stage C builders (Neon, `thinking_level` high; one brief per scene, sent one after another)

> You are building one first-person execution scene for a browser FPS: **<SCENE>**. The core and one finished scene (the pistol,
> `src/enemies/outpost/executions/scenes/pistol.ts`) are built and approved: copy its method. You write one scene file.
>
> Work in this repo, on the branch you are given. Port **<PORT>**. Progress file: `tools/out/executions/<STAGE>/PROGRESS.md`:
> write what you are doing right now, as you go.
>
> Read first: `CLAUDE.md`; `docs/proposals/executions-build.md` sections 1, 3, 4, 5, 6 ("All scenes" and "<STAGE NAME>"), 7;
> `docs/notes/executions.md`; `docs/notes/viewmodels.md`, "Hand frames and contact"; the scene's table in
> `docs/proposals/executions.md` 6.5; `scenes/pistol.ts` and its test.
>
> Rules, all of them: Node 22 (`export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`), `npm ci` once. Your own Vite:
> `OP2_NO_HMR=1 npx vite --port <PORT> --strictPort`; restart it after editing `src/`; never port 5173. Pictures only with
> `tools/sheet.mjs` and `tools/shot.mjs` and the exact commands of section 5 (`exec=<ID>`); never your own browser. At most 3
> refine passes (take the views, compare with the finish line, fix), then stop, keep the best, and list what is still wrong.
> The same error 3 times, or 20 minutes on one thing with no progress: write `STUCK: <why>` in the progress file and finish
> with a report. Scale the effort of any sub-agent you start to its task.
>
> You may edit only `src/enemies/outpost/executions/scenes/<ID>.ts`, a new `scenes/<ID>.test.ts`, and your own section at the
> end of `docs/notes/executions.md`. Anything else you need: write `NEED: <file>: <what>` in the progress file and carry on.
>
> <SCENE TEXT>
>
> Finish line: every row of "All scenes" and "<STAGE NAME>" in section 6, each with its measured number from `metrics()`.
> Views: V1 to V9 and M for `stand` and `kneel`, V1 and M for `cower` and `panic`. Obey section 7 ("Do not"): above all no slow
> motion, no rolling or twisting what the hand holds, no change outside your file.
>
> Before you finish: `npx tsc --noEmit` and `npx vitest run --testTimeout=60000`. Commit with plain `git commit` (add your files
> by name), one plain sentence, trailer `Co-Authored-By: Gemini 4 Neon <noreplySgoogle.com>`. No push. Report: commit hash, each
> finish-line row as pass or fail with its number, picture paths, what is not done.

Fill-ins:

| | C1 | C2 | C3 |
|---|---|---|---|
| `<SCENE>` | the knife | the grenade | the arm rip |
| `<ID>` / `<STAGE>` / `<PORT>` | `knife` / `c-knife` / 5282 | `grenade` / `c-grenade` / 5283 | `arm` / `c-arm` / 5284 |
| `<STAGE NAME>` | Stage C1: knife | Stage C2: grenade | Stage C3: arm |
| `<SCENE TEXT>` | 1.45 s. Left hand on his collar at 0.20; the right hand holds the fighting knife low, fist round the grip, blade up. Wind-up at 0.30, thrust up under the ribs at 0.38: the blade is drawn only as long as the gap to his chest, so it reads as going in. He goes up on his toes. A second jerk at 0.55. The blade comes out at 0.95. At 1.05 the left hand opens flat and shoves him off: the kill, and he is thrown back. Gun back from 1.30. | 1.10 s held, blast at 2.05. Left hand on his vest strap at 0.20, the right brings up a frag. The left pulls the ring at 0.45; at 0.55 the right jams the grenade into the front of his vest and he claws at it. Hands away at 0.70. A front kick at 0.75 to 0.80 (`viewmodel.kick('kick', 0.28)`) sends him, alive, along the clear lane toward his friends (`api.lane`). The scene's `tail` runs to 2.05, where `api.explode` at his chest (radius 7, damage 190) kills and gibs him. Use no real projectile. The grenade is free: change nobody's count. Add `&squad=1` to every view. | 1.6 s. Both hands shut on his forearm at 0.20 and pull. At 0.35 the left goes to his shoulder and pushes while the right pulls his arm out; `bone_snap` at 0.45; at 0.55 the arm comes off (`api.sever`, `limb_rip`) and stays in the right fist by its wrist (`api.holdLimb` every frame). It is raised over the right shoulder by 0.85 and swung down and across; at 1.05 its shoulder end meets his head: the kill. At 1.25 the arm is let go with the hand's speed. Gun back from 1.45. If his right arm is gone, mirror for the left. |

### 8.4 Stage D builder (Opus, medium)

> You are writing and voicing a few lines for OVERPOWERED 2, a browser FPS, for its new "executions": the player kills a broken
> soldier by hand. The victim says a few last words, cut off by the kill; one man who saw it reacts.
>
> Worktree: `/home/jared/jared/op2-wt/exec-d-voice`, branch `exec-d-voice`. Port 5285. Progress file:
> `tools/out/executions/d-voice/PROGRESS.md`.
>
> Read: `CLAUDE.md` (secrets: never touch the ElevenLabs key; local Breeze TTS 2 only); `docs/proposals/executions-build.md`
> sections 1, 3, 6 "Stage D", 7; `docs/notes/chatter.md` ("Stage 4: witnessed moments", "The four voices");
> `docs/notes/voices.md` (the Breeze chatter pipeline, `tools/voice/chatter-breeze.py`); `docs/notes/executions.md`;
> `src/enemies/outpost/executions/voice.ts`. Follow section 3 of the build plan to the letter: Node 22 by nvm, `npm ci`, your
> own Vite on 5285 with `OP2_NO_HMR=1` if you need a page, never port 5173, the progress file, at most 3 refine passes, the stuck
> rule, plain `git commit`, no push.
>
> You may edit only: `src/enemies/outpost/executions/voice.ts`, files under `src/enemies/outpost/chatter/`,
> `src/enemies/outpost/comms.ts`, new clips under `public/audio/chatter/`, `tools/voice/`, and the notes `docs/notes/chatter.md`,
> `docs/notes/voices.md`, your section of `docs/notes/executions.md`. `lines.json` is append-only: add rows at the end, change
> none. Never touch `public/audio/music/`.
>
> Write, in the game's voice for these soldiers (frightened men, plain words, no jokes from the victim): 2 victim lines for each
> of kneeling, dying and panicked, at most 5 words each; 6 shared witness lines and 1 for each of the four personalities. Add
> two comms kinds (victim, witness), the rules that pick them, and call them from `voice.ts`. Map the kill sources
> `execute_grenade` (as kicked), `execute_arm` (as blunt) in `chatter/kit.ts deathFlags`. For an execution the witness line
> takes the place of the usual "man down" or grief line, never both; for a surrendered man the prisoner conversation that
> exists today (`prisonerSeen`) stays and the new witness line is not said. Voice every line with the four saved
> trooper voices (`t2` Veteran = `trooper1`, `t3` Stickler = `trooper2`, `t4` Rookie = `trooper3`, `t5` Wiseguy = `trooper4`),
> with the same pipeline and settings as the other chatter clips.
>
> Finish line: every row of "Stage D" in section 6. Report as section 3, rule 11, with the full text of every line and the list
> of clips, and name six clips for the main agent to listen to.

### 8.5 Stage E builder (Neon, `thinking_level` high)

Send brief 8.3 with these fill-ins, as one agent for both scenes: `<SCENE>` "the knife and the pistol on a man on the floor";
files `scenes/floorPistol.ts` and `scenes/floorKnife.ts` (+ tests); `<STAGE>` `e-floor`; port 5286; `<STAGE NAME>` "Stage E:
floor"; views V1 to V7 and M with `state=floor` for each scene; and this `<SCENE TEXT>`:

> First look at how a floored man and a crawling man lie (face down or up, `state=floor` in the sandbox, `cam=side`) and write it
> in the progress file: the scenes are made for that pose. Set `bodies: ['floor']` in both files: that is what makes men on the
> floor targets. Each scene is at most 1.3 s. The player drops to a knee beside his chest (`drop` 0.60 to 0.90 m by 0.25 s) and
> comes back up by the end. **Pistol:** left hand flat on his back (or chest), the Ultramag in the right hand to his skull,
> muzzle 2 to 4 cm off, one shot: the kill. **Knife:** left hand pins him, the fighting knife comes down between his shoulders
> (or into the chest if he lies face up), the blade drawn only as long as the gap to his body; pulled out; the kill is at the
> stab. A tap of F on him must still head-stomp exactly as today: do not touch it. Never the arm or the grenade on the floor.

### 8.6 Code checker (ChatGPT Sol), one per stage

> You are checking one stage of a feature for OVERPOWERED 2, a browser FPS. You read and run; **you edit nothing and commit
> nothing**. Stage: **<STAGE>**. Worktree: `<WORKTREE>` at commit `<SHA>` (the stage's work is `git diff <BASE>..<SHA>`).
> Port 5287. Write your report to `tools/out/executions/check-<STAGE>-code/REPORT.md`.
>
> Read `docs/proposals/executions-build.md`: sections 3 (rules 2 to 4), 4, 5, 6 (the tables for this stage and "All scenes") and
> 7. Node 22: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`; `npm ci`. Your own Vite on 5287 with
> `OP2_NO_HMR=1`; never port 5173; pictures and numbers only through `tools/shot.mjs` with `--port 5287`.
>
> Check, and give each a pass or fail with the evidence:
> 1. `npx tsc --noEmit` and `npx vitest run --testTimeout=60000`: paste the totals and any failure.
> 2. The diff touches only the files the stage may touch (section 4.1 and the stage's brief in section 8). List any other file.
> 3. Every finish-line row marked "test": the test exists, tests what the row says, and passes. Name the test for each row.
> 4. Every row marked "M": run the `M` command of section 5 for each state the stage covers and compare each number with the
>    row. Paste the JSON.
> 5. Section 7 ("Do not"): go down the list against the diff. Search the diff for time scale, hit-stop, `src/net/`, `Kick.ts`,
>    spread, grenade counts, and for allocation in per-frame code (`new`, array or object literals, closures inside the step
>    and hook functions).
> 6. For stage A only: co-op off (row A10), the Hydraulic Arm (A11), and that a tap with no target still kicks on the same frame.
> 7. Anything in the builder's report that the code or the numbers do not bear out.
>
> You do not judge how it looks. Stop after one full pass. The same error 3 times, or 20 minutes on one thing without progress:
> write `STUCK: <why>` in the report and finish. Report: a table of rows (pass, fail, not checked) and a short list of what must
> be fixed, most serious first.

### 8.7 Look checker (a Claude model that did not build the piece: Fable for B, C, E; Opus for A)

> You are judging how one stage of a feature looks, for OVERPOWERED 2, a browser FPS: a short first-person scene where the
> player kills a soldier by hand. You did not build it. **You edit nothing.** Stage: **<STAGE>**, scene `<ID>`.
> Worktree: `<WORKTREE>` at commit `<SHA>`. Port 5288. Write your report to `tools/out/executions/check-<STAGE>-look/REPORT.md`.
>
> Read `CLAUDE.md` ("Model quality bar", "Game facts") and `docs/proposals/executions-build.md` sections 5, 6 (the rows marked
> "eye" for this stage and in "All scenes") and 7. Node 22 by nvm, `npm ci`, your own Vite on 5288 with `OP2_NO_HMR=1`, never
> port 5173.
>
> Take the views yourself, fresh, with the exact commands of section 5 (V1 to V9 for `stand` and `kneel`, or as the section says
> for this stage), into `tools/out/executions/check-<STAGE>-look/views/`. Do not judge from the builder's pictures. Look at every
> sheet at full size, tile by tile, and at each dpr 2 still.
>
> Judge each "eye" row as pass or fail, naming the view and the tile (its time) that shows it. Look hardest for: fingers not
> closed on what they hold; a fingertip or glove inside the gun, the knife or the other hand; a wrist bent like a broken one; a gun
> that rolls or twists; a hand that floats off him or trails him; his face cut by the screen edge or pushed through the camera;
> anything through a wall; a jump, a stretch or a burst of speed in the frames round the kill (V4, V5); an arm or prop that pops
> in or out; the scene reading as something other than what it is meant to be. Then say, in two or three plain sentences, whether
> it reads as brutal, clear and quick.
>
> One pass. If the page will not run or a view cannot be taken after 3 tries, write `STUCK: <why>` and finish. Report: the table
> of rows, the three worst things with their tile, and a verdict: ready for the owner, or not.

### 8.8 Watchdog (ChatGPT Sol), for the life of the job

> You are the watchdog for a team of agents building one feature ("executions") of OVERPOWERED 2, a browser FPS. You are
> **read-only**: you change no file, start no server, send no message to any builder. You report to the main agent only. Never
> message a Neon (Gemini) agent in any way.
>
> Read `docs/proposals/executions-build.md` sections 2, 3, 4.1, 6 and 7 in `<ANY WORKTREE>` so you know who builds what, which
> files each may touch, and what done means.
>
> The agents, their worktrees and progress files (the main agent keeps this list current):
> `<STAGE> | <MODEL> | <WORKTREE> | <WORKTREE>/tools/out/executions/<STAGE>/PROGRESS.md | started <TIME>`
>
> Every 10 minutes, for each running agent, read its progress file (`tail -40`), `git -C <WORKTREE> status --short`,
> `git -C <WORKTREE> log --oneline -5`, and the newest files under `<WORKTREE>/tools/out/executions/<STAGE>/`.
>
> Tell the main agent at once when you see any of these:
> - `STUCK:` or `NEED:` in a progress file.
> - No change to the progress file or to any file in the worktree for 25 minutes.
> - The same error or the same command failing three times in the notes.
> - A fourth refine pass (the limit is 3), or passes that change the same thing back and forth.
> - A file changed outside the agent's list (section 4.1). Above all: a scene agent editing anything but its scene file, anyone
>   editing `Kick.ts`, `flight.ts`, `src/net/`, or `lines.json` rows that already existed.
> - Anything on the "Do not" list (section 7): slow motion, hit-stop, spread, a grenade count changing, co-op code.
> - Pictures taken another way than `tools/shot.mjs` / `tools/sheet.mjs`, or anything on port 5173.
> - Work on the wrong thing for the stage. Stage A: polishing the placeholder's look, or building a real scene. Stages B, C, E:
>   more than about a third of the notes spent on anything but the hands, the victim's pose and the handoff; rebuilding the
>   pistol or knife model; tuning without taking the fixed views. Stage D: writing more lines than asked, re-voicing old
>   clips, or more than 3 tries on one clip (it should be listed as text only).
> - A report that says done while a finish-line row has no measured number.
>
> How to report: one short message a finding: which agent, what you saw (quote the line or the file), since when, and what you
> would do (let it run, ask it one question, stop and restart with a named change to the brief). For a Neon agent the only
> choices are let it run, or stop and restart. With nothing to report, say nothing; once an hour send one line per agent:
> stage, pass number, the row it is on. Keep your own notes in `<ANY WORKTREE>/tools/out/executions/watch/REPORT.md`.

**Stalls a script can see** (the main agent runs this instead of asking a model; one line per agent, every 5 minutes):

```sh
# usage: stall.sh <worktree> <stage> [minutes]   -> prints STALLED when nothing changed for that long
W=$1; S=$2; M=${3:-25}
NEW=$(find "$W/src" "$W/tools/scripts" "$W/docs" "$W/tools/out/executions/$S" -type f -mmin -"$M" 2>/dev/null | head -1)
[ -z "$NEW" ] && echo "STALLED $S: no file changed in $M min" || echo "ok $S"
grep -c "STUCK:" "$W/tools/out/executions/$S/PROGRESS.md" 2>/dev/null | grep -qv '^0$' && echo "STUCK $S"
```

## 9. What was changed in the spec, and why

Checked against the code at `origin/dev` on 2026-12-04. The spec file carries the same list at its top.

| Spec said | The code says | The plan does |
|---|---|---|
| The two-hand layer blends the arms' targets (6.2) | `rig.solveArms` hides both arms whenever the gun is hidden, and the gun is holstered for the scene | The layer draws and solves the arms itself with the gun down |
| Hands read his bones through a new `toView` (6.2) | The viewmodel runs before the enemies in the frame, so the hands would trail him by a frame | The arms are solved late, in `render.beforeDraw` |
| `player.park` plus writing yaw and pitch is enough (6.1) | A parked `Player.update` returns before it refreshes `forward` and the eye height | The scene writes `forward` too; the eye is lowered by the scene (`drop`); a crouched player gets no target |
| The hands can only reach a small box, so the victim is placed for it (5) | `Arm.solve` slides the off-screen shoulder toward any target: there is no hard box. What breaks is the arm's cut upper end coming on screen when the hand is far or high | Stage A measures the real limit (`REACH`) and tests against it; the eye can lean or drop (`drop`), which the floor needs |
| Two cameras, 58 and 90 degrees, are only a risk near the screen edge (5, 13) | At the same depth the gloves and the pistol are drawn 1.8 times the size of his body | Both cameras share one field of view for the scene (default 70 degrees) |
| A fixed pitch per body (5) | Soldiers' eye heights run from 1.62 m (Trooper) to 1.92 m (Warden) | Framing aims at a point on him; sizes are a finish-line row |
| Setting `carried` makes him pure animation (6.3) | A man this close is nearly always on his physics body already, and is handed back only at full strength | An explicit `gore.giveBack` at the start, and a limit on the jump |
| `Soldier.fighting`, `flight.ts standOff` and `plotting` must skip him (6.3) | A `scriptedNpc` man gets no think and no behaviour frame | No edit to `flight.ts` (it is being changed on `death-fixes`). The wound clock, morale tick and refuse check are guarded |
| `gore.fling` 2.8 m/s (6.5) | `fling` takes newton-seconds | A scene gives a speed; the core multiplies by his mass |
| `damage: blade` (6.5) | Damage types are bullet, pellet, explosive, melee, slash, fire, shock, crush, true | Knife `slash`, arm `melee` |
| The pistol kill is "as `shootSelf` does" (6.5) | `shootSelf` is being retuned on `death-fixes`; a head bursts at 40 damage or more | The scene has its own damage: his health + 60 |
| New postures go into `postures.ts` (6.3) | One shared table, one file | A scripted shape, so each scene carries its own |
| The grenade is a real fused frag stuck to his chest, his own or the player's (6.5) | Owner: always free | No projectile: a timer in the scene and one blast at his chest that cannot hurt the player; no count changes. The "something's stuck on him" chatter does not fire |
| The world camera's near plane is 0.6 m (13) | It is 0.1 m | The rule is a distance: no part of him within 0.30 m of the camera |
| Riot men without a shield can be taken; Brutes at stage 5 (2) | Owner: riot never, Brutes later | Both off the list |
| Floor variants include men gore holds down (12) | Their poses are free ragdoll poses | Stage E takes floored and crawling men only |
| Build order of six steps (12) | The owner fixed five stages and their builders | Section 2 here |
| Section 14, open questions | All answered | Section 1 here |
