# The SPRIG: the plain service pistol (Glock 17) and its Auto Sear

Plan written on `origin/dev` `d11e4c5f`, branch `sprig` (2026-12-04). **Status (builder A, 2026-12-04): sections 1 to 5, 7, 8
and 9 (A) steps 0 to 5 are built on `sprig`; where the build moved a number, the number below is the built one and says what it
was. Measurements: section 7, "Measured". Section 6 is builder B's.** Two builders work from this
file: **builder A** (gameplay, Claude Opus high) and **builder B** (model and animation, Claude Fable high, owner's OK given).
Sol checks the code and watches; a separate Claude checks the look. Each number is a starting value; the finish lines
(sections 6 and 7) say what must be measured before it is called done.

Who reads what: A reads 1 to 5, 7, 8, 9. B reads 1, 5, 6, 8, 9 and section 2.5. Sol reads 2 to 5, 7, 8. The look checker
reads 1, 6 and the "Do not" list.

The owner asked for "a Glock 17, straight-up", renamed, looking as much like the real pistol as we can make it, nicer than
the RIVET, with nice animations (the Rivet's are "janky"): the slide moving on every shot, locking back on empty, a proper
reload. Every normal pistol upgrade, plus one new one: an **Auto Sear** that makes it full auto at 1,200 rounds a minute and,
by the owner's order, the one bullet gun whose rounds scatter. "By nature uncontrollable, a meme upgrade."

Reference pack for the look: `tools/out/sprig/reference/REFERENCE.md` and `img/` in this worktree (git-ignored scratch, built
by another agent, may still be filling; read it there, never link it from notes).

## 1. Identity (settled)

- Name **SPRIG** (a small headless nail; RIVET, TACKER, SPRIG). Id `sprig`. Key 6 family: `slot: 6, base: 'judge'`, placed
  after `tacker` in `WEAPONS`, in `WEAPON_ORDER`, in `buildDefs` and in the `WeaponId` union.
- A shop buy. Not a starter anywhere, not in `ISSUED`.
- As issued: semi-automatic, 17 rounds, dead accurate, quick. The Rivet's job done better: more per magazine, a little more a
  round, a reload you can watch.
- With the Auto Sear in full auto: the fastest way on key 6 to empty a magazine into a room, and useless past 15 m.

| | Rivet | Tacker | SMG | Ultramag | **SPRIG** | **SPRIG, sear in full auto** |
|---|---|---|---|---|---|---|
| Damage (head) | 30 (x3) | 18 (x2.75) | 25 (x2) | 150 (x2.5) | **34 (x3)** | 34 (x3) |
| Between shots | 0.105 s, a pull each | 0.048 s held | 0.075 s held | 0.36 s | **0.1 s, a pull each** | **0.05 s held (1,200 a minute)** |
| Magazine | 15 (22) | 30 (45) | 30 | 7 (11) | **17 (33)** | 17 (33): 0.85 s (1.65 s) of fire |
| Reload, empty / with a round in | 0.8 / 0.62 s | 1.0 / 0.78 s | 1.0 / 0.78 s | 1.3 / 1.01 s | **1.15 / 0.9 s** | same |
| Draw | 0.1 s | 0.12 s | 0.16 s | 0.2 s | **0.14 s** | same |
| Full damage to / floor at | 25 m / 55 m (0.5) | 18 / 42 (0.38) | 35 / 80 (0.5) | none | **28 / 60 (0.5)** | same, but see the cone |
| Where rounds go | the crosshair | the crosshair | the crosshair | the crosshair | **the crosshair** | **inside a circle that opens to 3.7 degrees** |
| Damage a second, every round landing | 286 | 375 | 333 | 417 | 340 (finger: about 240) | 680 for under a second |

**How the sear stays a meme and not the best gun.** Every round landing it does 680 a second, twice the SMG. They do not all
land: at full bloom about half hit a standing man at 10 m (an SMG that runs dry in 0.85 s) and about one in six at 20 m. The
aim itself walks up as it fires. Three or four rounds at a time stay tight; that is the skill. **First lever if it outshines
the Tacker in play: raise the cone's `max` (built at 0.064, from the plan's 0.06) toward 0.075. Never damage first.**
(Measured: 85% at 5 m, 45% at 10 m, 19% at 20 m with `max` 0.064.)

A Trooper has 70 health: three body rounds or one to the head, as the Rivet. HP or +P rounds make it two.

## 2. The gun and the sear, rule by rule

All sear numbers and maths live in one new file, `src/weapons/sprig.ts` (pure numbers and functions, no three.js scene, as
`src/weapons/mattock.ts` and `rumble.ts` are).

### 2.1 The weapon row (`src/weapons/data.ts`, `WEAPONS.sprig`, after `tacker`)

```ts
sprig: {
  ...BASE, id: 'sprig', name: 'SPRIG', slot: 6, base: 'judge', mode: 'semi',
  magSize: 17, reserve: 102, maxReserve: 204, reloadTime: 1.15, drawTime: 0.14,
  interval: 0.1, damage: 34, canSever: false, force: 6, headshotMult: 3,
  falloff: { from: 28, to: 60, floor: 0.5 },
  muzzle: 'pistol', tracer: 'pistol', casing: 'pistol',
  sounds: [{ id: 'sprig_shot', pitchJitter: 0.03 }],                   // the owner's recordings: 2.6
  reloadFoley: [[0.017, 'sprig_mag_out'], [0.3635, 'sprig_mag_in'], [0.3826, 'sprig_mag_insert'], [0.667, 'sprig_slide_rack']],
  tacticalReload: { scale: 0.78, foley: [[0.0183, 'sprig_mag_out'], [0.455, 'sprig_mag_in'], [0.4777, 'sprig_mag_insert']] },
  recoil: 1, kick: 0.007, shake: 0.007, fovPunch: 0.35,
  ads: { zoom: 0.34, time: 0.14 },
},
```

- **`spread` stays 0 from `BASE`.** The row is the semi gun, always. Nothing the sear does is written into the row's own
  `interval`, `kick`, `shake`, `fovPunch`, `muzzle` or `sounds`: full auto reads its changes from `def.sear` (2.2). So semi
  with the sear fitted is exactly the gun as issued, and a compensator's `adjust` reaches both modes by itself.
- `WeaponDef` gets one new optional field, `sear?: SearSpec` (type exported from `sprig.ts`). Only `sprigSear` sets it.
- No `climb`, no `rumble` on the row: semi has neither.
- Sounds: the owner's own recordings, new catalog ids (2.6; owner's override of 2026-12-04, after this plan was written).

### 2.2 The Auto Sear (`sprigSear`, slot `trigger`)

```ts
// src/weapons/sprig.ts
export const SPRIG = {
  sear: {
    interval: 0.05,                                   // 1,200 a minute
    hold: 0.3,                                        // hold R, the Gimlet's and the Harrow's
    cone: { start: 0.006, perShot: 0.058 / 12, max: 0.064, delay: 0.1, decay: 0.25, ads: 0.75, air: 1.25 }, // built (plan: 0.0045, 0.06, 0.22)
    feel: { recoil: 1.6, kick: 1.4, shake: 1.3, fovPunch: 1.5 },        // built (plan: kick 1.8, shake 2.4); full auto only
    climb: { pitch: 0.0045, yaw: 0.003 },                                // real climb, full auto only
    rumble: { perShot: 0.12, decay: 3, shake: 0.8, kick: 0.4, fov: 0.6 },// built (plan: shake 1.2, kick 0.5); full auto only
    muzzle: 'sprigAuto', sound: { volume: 0.8, pitchJitter: 0.06, id: 'sprig_shot_auto' },
    labels: { auto: 'AUTO: UNAUTHORISED', semi: 'SEMI: AS ISSUED' },
  },
} as const;
```

```ts
// src/weapons/mods.ts
sprigSear: {
  id: 'sprigSear', weapon: 'sprig', name: 'Auto Sear', slot: 'trigger',
  patch: { mode: 'auto', select: { hold: SPRIG.sear.hold, modes: ['auto', 'semi'] }, sear: SPRIG.sear },
},
```

**The selector reuses what is there.** `select` with `modes: ['auto', 'semi']` is the Harrow's (`data.ts` line 463):
`Weapons.updateReload` already reads R on its release, `select()` already steps the mode, clicks (`fire_select`) and calls
`hud.callout`. What A adds in `src/weapons/Weapons.ts`:

| Rule | Where | What |
|---|---|---|
| Full auto is 0.05 s, semi stays 0.1 s | `interval(def)` | `def.sear && selectOf(def) === 'auto' ? def.sear.interval : def.interval`, then the fire-rate modifier as now |
| Every draw starts in full auto | `switchTo`, before `beginDraw` | `if (this.slots[id].def.sear) this.selector.delete(id)`; if it had been on semi, `hud.callout(labels.auto)` |
| The notice | `select()` | for a `sear` gun, call out `labels.auto` / `labels.semi` in place of `AUTO` / `SEMI` |
| Full auto's feel | `shotFeedback` | when `searAuto(def)`: recoil, kick, shake, FOV punch times `sear.feel`; `sear.rumble` in place of `def.rumble`; flash `sear.muzzle` unless `def.muzzle === 'suppressed'`; the shot layer played at `sear.sound` volume and jitter |
| Full auto's climb | `shootGun` | when `searAuto(def)`: `this.climb(def.sear.climb, lerp(1, TUNING.ads.climb, this.aim))` |
| The cone | `shootGun` | `const cone = def.spread > 0 ? this.coneOf(def) : searAuto(def) ? this.searCone : 0`, then `bloom = bloomShot(...)` after the shot |
| Bloom falls | the per-frame update where `rumble` decays (about line 1160) | `bloomDecay` on `playerDt`; reset to `start` in `switchTo` and on a respawn |
| What others read | new getters | `searCone` (radians, the cone the next round will use, 0 unless `searAuto`), `searLevel` (0 to 1) |

`searAuto(def)` is `def.sear !== undefined && this.selectOf(def) === 'auto'`. With `mode: 'auto'` the gun goes through
`updateAuto`, which already sends `sel === 'semi'` to `updateSemi`.

**Hold R, settled.**
- Hold 0.3 s: switch (auto to semi, semi to auto). Let go sooner: reload, on the release. This is the existing rule for
  every `select` gun.
- During a reload a hold does nothing (`rHeld` only starts when not reloading). The switch waits; it is not queued.
- Akimbo: one selector for both guns.
- Without the sear there is no `select` on the def, so R reloads at once on the press and a hold does nothing else. A test
  proves it.
- Notice under the crosshair (`hud.callout`): **`AUTO: UNAUTHORISED`** and **`SEMI: AS ISSUED`**. The shop text for a
  `select` mod already says "Changes fire selector to ... (hold R)" (`src/ui/screens/catalogue.ts`).

### 2.3 The cone: the one deliberate exception to "no spread"

One number, `bloom`, a half-angle in radians kept by `Weapons` for the gun in hand.

- It rests at `start` **0.006 rad** (6 cm at 10 m: the first round is all but true).
- A round is fired inside the current cone, then `bloom = min(max, bloom + perShot)`: +0.00483 a round, so the 13th round
  (0.6 s in) is at `max` **0.064 rad** (3.7 degrees; a disc 1.28 m across at 10 m). Built: the plan's 0.06 left a standing man
  52 to 56% at 10 m and 24% at 20 m, over the bands; 0.064 measures 45% and 19%.
- 0.1 s after the last round it shrinks at 0.25 rad/s (built; 0.22 measured 0.367 s to rest): from full to rest in 0.23 s, 0.33 s after
  letting go.
- Aimed down sights: the cone is `ads` 0.75 of that (never the game's usual 0.35: it stays uncontrollable). In the air:
  1.25. Crouch and slide: nothing. Akimbo: **one bloom, one circle**; each round from either gun grows it (so it is full in
  0.3 s), and the akimbo zoom does not tighten it.
- Compensator: `perShot` times 0.8 (15 rounds to full instead of 12). The cap is not moved.
- Direction (built, after review): `randomInConeExact(fwd, cone, this.dir, random)` (`core/math.ts`): off-axis angle
  `cone * sqrt(u)` and a roll about the aim, so no round can leave the circle (the shotguns' `randomInSpread` could stray a hair
  past it). `random` is `spreadRng` seeded from `note.seed`, in solo and co-op alike.
- `SPRIG` pure functions, each tested: `bloomShot(b, c)`, `bloomDecay(b, c, sinceShot, dt)`,
  `searConeOf(b, c, aim, airborne, akimbo)`, `searLevelOf(b, c)` = `(b - start) / (max - start)`.
- Semi mode, and the gun without the sear: `cone` is 0 and the round goes down `player.forward` untouched.

**The circle on the crosshair** (`src/ui/hud/crosshair.ts`, A's): a new ring element beside the smart aim's
(`SMART_RING` is the pattern: a dark rim under a light one). Radius in pixels `tan(searCone) / tan(fov / 2) * halfH`, from
the camera's real FOV every frame, so it is right at the hip, aimed and zoomed, and **every round lands inside it**. Thin
(1.5 px), amber (the player's own doing is warm), 70% opaque, no ticks. Shown whenever `weapons.searCone > 0` and the
crosshair is not hidden by a call-in's targeting; **it stays up while aiming down sights** although the reticle's arms hide
there. Export the sizing as a pure function `searRingPx(cone, fovDeg, halfH)` and test it. Expected at 1440x900, hip FOV 90:
3 px at rest, 27 px at full. Built at `max` 0.064: 2.7 px at rest, 28.8 at full; aimed 3.5 and 37.6 (measured on the page).

### 2.4 How full auto feels (A owns the camera and the flash; B owns the gun and the hands, 2.5)

- **Camera, per round at full rumble:** as planned (kick x1.8, shake x2.4, rumble shake 1.2, kick 0.5) the camera's peak offset was
  5 times the Tacker's held down, against section 7's 2 to 3. **Built:** kick x1.4, shake x1.3, rumble shake 0.8 and kick 0.4: kick
  0.0098 rad rising to about 0.013, shake 0.0091 rising to about 0.0154; measured 2.8 to 2.9 times the Tacker's. FOV punch 0.5
  rising to 0.8. Aiming takes its usual share off (`TUNING.ads.recoil`).
- **Climb:** the aim itself walks up 0.0045 rad a round and 0.003 to a random side and does not come back: 4.4 degrees over
  17 rounds, 8.5 over 33, for the player to drag down.
- **Muzzle flash** (`src/fx/recipes/muzzle.ts`, new `MuzzleKind` `'sprigAuto'` in `src/core/contracts.ts`): the Rivet's
  `pistol` flash made absurd. **Built** (two passes): size 0.22 (0.34 planned filled the whole aimed view), 3 petals of 0.6,
  6 sparks, light power 9 and radius 10, wisp 0.04 (0.12, then 0.08, piled a grey cloud over the sights), life `FLASH * 1.1`.
  **Aimed** (aim at least 0.5) full auto shows the Rivet's `pistol` pop instead: the muzzle is a hand from the eye. Through the
  suppressor it stays the small `suppressed` flash. Stills: hip and aimed, frozen on a round and three frames after.
- **Tracer:** `pistol`, or the ammo mod's. **Casing:** `pistol`, twenty a second, out of the right-hand port.

### 2.5 What the viewmodel is told (the contract between A and B)

- The rig calls `viewmodel.fire(def.recoil * strength, left)` as now; in full auto A has already multiplied by
  `sear.feel.recoil` (1.6), so the rig's recoil spring kicks harder by itself.
- **New: `Anim.frenzy`** (`src/weapons/viewmodels/def.ts`), 0 to 1. The rig sets it each frame, on both hands' `Anim`s,
  from `(ctx.weapons as { searLevel?: number }).searLevel ?? 0` (`rig.ts`, next to `a.alt` at about line 812). A adds both
  lines in the skeleton commit and nobody touches `def.ts` or `rig.ts` again. `a.charge` is not used: the riot shield
  already owns it.
- B's clip reads `a.frenzy` for the spastic motion and `a.mods.has('sprigSear')` for the sear block. In the sandbox B fakes
  it: `window.__vm.fakeWeapons.searLevel = 0.8`.
- The viewmodel's wander is for show. Rounds leave the eye inside the cone whatever the hands do.

### 2.6 Sounds: the owner's recordings (owner's override, 2026-12-04; built, `SOUNDS` commit)

The owner's five recordings replace every borrowed sound. Processing, levels and the as-heard check: `docs/notes/audio.md`, "The
SPRIG's sounds". New ids, all in `public/audio/sfx/guns/`, mono 160 kbit/s:

| Id | What | Level (mix) |
|---|---|---|
| `sprig_shot` | the shot, 1.10 s | 0.2 (`gun`) |
| `sprig_shot_auto` | the same recording cut to its first 0.18 s: **full auto plays this** (`sear.sound.id`), at volume 0.8, pitch jitter 0.06 | 0.15 (`gun`) |
| `sprig_suppressed_shot` | through the suppressor, both modes | 0.14 (`gun`) |
| `sprig_mag_out` | release click and the magazine leaving | 0.125 (`foley`) |
| `sprig_mag_insert` | the click as the magazine meets the well | same gain as `sprig_mag_in` |
| `sprig_mag_in` | the slide in and the seat | 0.125 (`foley`) |
| `sprig_slide_rack` | the left hand racking the slide | 0.13 (`foley`) |

- **Full auto, as heard** (through the real mixer, `tools/scripts/sprig-audio-stream.mjs`): 33 rounds at 0.05 s read -9.9 dB over the
  loudest 400 ms against the Tacker held down at -10.4, the limiter taking 0.4 dB on average (the Tacker 4.5). The whole 1.1 s shot
  drove the limiter 1.3 dB harder at the same heard level (four 200 ms bodies at once), so full auto ships the short cut.
- Selector: `fire_select`. Draw: `weapon_draw`. Dry: `weapon_dry`. No release-button sound of its own: the mag-out starts with it.

**Where each sound's own moment is, measured in the shipped file (ms from its start), and the reload fractions (B times the clip
from these):**

| Moment on the clip | Fraction of 1.15 s (from empty) | Fraction of 0.897 s (tactical) | In its file | Cue |
|---|---|---|---|---|
| thumb presses the release | **0.03** | **0.035** | `sprig_mag_out` click at 15 ms | 0.017 / 0.0183 |
| magazine drops clear | 0.07 to 0.22 | 0.08 on | `sprig_mag_out` leaving 81 ms, loudest scrape 172 ms (0.165 / 0.21) | |
| new magazine meets the well | **0.40** | **0.50** | `sprig_mag_insert` click at 20 ms | 0.3826 / 0.4777 |
| magazine seats (the thud) | **0.50** | **0.63** | `sprig_mag_in` seat at 157 ms | 0.3635 / 0.455 |
| left hand closes on the serrations | **0.69** | | `sprig_slide_rack` grab at 27 ms | 0.667 |
| pull starts | **0.74** | | `sprig_slide_rack` 84 ms | |
| slide at the rear stop | **0.764** | | 111 ms | |
| let go | **0.765** | | 113 ms | |
| slide running forward | 0.776 to 0.80 | | 127 to 154 ms | |
| **slide slams home** | **0.80** (loudest 0.813) | | 154 ms (loudest 168 ms) | |

The recording's pull-to-slam is 70 ms and the clip's 0.74 to 0.80 is 69 ms: both land with no change to section 6's moments, except
that **the slide is home at 0.80, not running home from 0.80**: section 6 below is changed to match (the run home is 0.776 to 0.80;
0.80 to 0.86 is the nod and the barrel levelling). The test is `src/weapons/sprigReload.test.ts`.

## 3. Mods (thirteen) and shop rows

Every lock is read through `lockWave` (`src/contracts/shop/data.ts`): Endless Humans (contract `outpost`, and its Office
variant, which is `alsoOn.office` of the same contract) gets `min(9, ceil(wave / 2))`. All land by round 4.

| Ware | Id | Slot | What it does | Price | Wave: Crucible / Endless Humans |
|---|---|---|---|---|---|
| **SPRIG** (the gun) | `sprig` | | | 700 | 3 / 2 |
| Extended magazine | `sprigMag` | mag | 33 rounds; reload 1.15 to 1.25 s | 400 | 3 / 2 |
| Suppressor | `sprigCan` | muzzle | `muzzle: 'suppressed'`, `sprig_suppressed_shot` | 550 | 3 / 2 |
| Compensator | `sprigComp` | muzzle | kick x0.65; with the sear: climb x0.65, cone `perShot` x0.8 (`adjust`) | 500 | 4 / 2 |
| Reflex sight | `sprigDot` | none | the dot is the sight (`patch: {}`, the Rivet's pattern; stays on with akimbo for the look) | 400 | 3 / 2 |
| Laser module | `sprigLam` | none | beam; sights up 30% sooner (`adjust`, the Tacker's). No rate change | 450 | 4 / 2 |
| AP / HP / +P rounds | `sprigAp` `sprigHp` `sprigPlusP` | ammo | `rounds('sprig', ...)`; add `'sprig'` to `AMMO_GUNS` | 300 / 300 / 250 | 4 / 2, 3 / 2, 0 / 0 (every +P row is wave 0: `plusP.test.ts`) |
| Weapon light | `sprigLight` | none | add to `LIGHT_GUNS` | 150 | 0 |
| Akimbo | `sprigAkimbo` | sight | add to `AKIMBO_GUNS`: 34 (66) rounds, twice the rate, twice the reload | 1200 | 7 / 4 |
| Riot shield | `sprigShield` | sight | add to `SHIELD_GUNS` | 1200 | 6 / 3 |
| Flared magwell | `sprigMagwell` | loader | add to `MAGWELL_GUNS`: reload x0.85 | 300 | 3 / 2 |
| **Auto Sear** | `sprigSear` | trigger | section 2.2 | 1600 | 8 / 4 |

`MOD_ORDER`: one new line after the `tacker...` line: `'sprigAp', 'sprigHp', 'sprigPlusP', 'sprigMag', 'sprigCan',
'sprigComp', 'sprigDot', 'sprigLam', 'sprigSear'` (the shared helper lists add the rest). `sprigComp`'s `adjust` reads
`d.sear`, so it must run after the sear's patch: `patch` always runs before every `adjust`, so it does.

**Catalogue lines** (the existing voice; A may trim, not sweeten):
- *SPRIG:* "A plain polymer service pistol. Seventeen rounds, no safety catch to forget and no opinions. The Council has
  issued four million of them and received no complaints from either end."
- *Auto Sear:* "A small steel block that replaces the slide's rear plate and the pistol's better judgement. Twelve hundred
  rounds a minute, in the general direction of the allegation. Hold R to resume being reasonable. Procurement did not sell
  you this."
- *Extended magazine:* "Thirty-three rounds in a magazine that leaves the grip by a hand and a half. Holsters have lodged an
  objection. With the sear fitted it is one and two-thirds seconds of consequences."
- *Suppressor:* "A plain black tube for the Sprig. Seventeen small announcements, made in an indoor voice."
- *Compensator:* "A ported block that sends the gas up and the muzzle down. Less flip. With the Auto Sear, a slightly smaller
  area of regret."
- *Reflex sight:* "A small open sight milled into the slide. A red dot to look at while the rest of the pistol is busy."
- *Laser module:* "A rail laser for the Sprig. The sights come up thirty percent sooner, the dot having already told
  everyone where you were looking."
- *AP:* "Armour-piercing rounds for the Sprig. Seventeen polite requests that a plate reconsider." *HP:* "Hollow-points for
  the Sprig. They stop in the first person they meet, which is the idea." *+P:* "More pressure in the same case. The Sprig
  does not mind. The Sprig does not mind anything."
- *Weapon light:* "A lamp on the rail. The Sprig was already the most common thing in the dark; now it is also the
  brightest."
- *Akimbo:* "A second Sprig for the left hand. Thirty-four rounds between reloads and nobody steering. The Auto Sear fits
  both. The Council asks that you not."
- *Riot shield:* "A ballistic shield on the off arm, the Sprig fired round its edge. Hold right click to stand behind the
  slit. With the sear, the shield is the only part of you holding still."
- *Flared magwell:* "A funnel at the foot of the grip. Fifteen percent sooner back to work, in one hand or two."

Each mod also needs its `ModId` (`src/core/gameplay.ts`), its `MODS` row, its ware, its `REMOTE_MODS` row, its part on the
model (B) and a line in `docs/notes/weapons.md`. **Lab rows:** the cheat panel lists mods from `MOD_ORDER`
(`src/lab/panel.ts`); `src/lab/order.test.ts` proves all thirteen show.

## 4. Co-op contract

Host-authoritative, as everywhere. **No new field on the wire.** Built: a one-round shot with a cone is sent as its drawn direction
alone (the rotary cannon's rule), which told watchers nothing of full auto; a SPRIG round now also sends the existing optional `c`
(its cone) with no `s`, and the Watcher draws one round with a cone and seed 0 where it was told (`remoteFire.ts`, `watch.ts`).

| Thing | Who decides | How the others see it |
|---|---|---|
| A semi round | shooter's ray; watchers re-run it (`Watcher.rounds`) | `note.cone` 0: straight down the aim, as any pistol |
| A full-auto round | shooter draws it in the cone from `note.seed` | `note.cone` and `note.seed` are already sent; the watcher draws the same direction (`randomInConeExact`, same seed) |
| Full auto's flash and report | each screen | the watcher knows it is full auto because the note's `cone > 0` on a def with `sear` (the cone never rests at 0): it uses `sear.muzzle` and `sear.sound` |
| Damage | solo and host: `strike`; a guest sends hit claims | host's hit events, as any gun |
| The selector, the bloom, the circle | the shooter alone | not shown to others; they see the rate and the scatter |

- **Will the host refuse an off-crosshair hit? No.** `ClaimValidator.check` (`src/net/authority.ts`) tests where the shot
  came from (the eye), range, that the hit point is on or near the enemy, rate, and sight between eye and hit point. It
  never tests the shooter's aim direction. A round that left the cone and struck a man passes like any other. One test
  documents this so nobody adds an aim test later without seeing it.
- **Rate.** `limitsOf` takes `fastest` from each row's `interval`. The row keeps 0.1, so add `row.sear?.interval ??
  Infinity` to that `Math.min` (as `smart.interval` is). Akimbo halves it to 0.025. A test: 33 claims in 1.65 s pass, 66 in
  1.65 s with akimbo pass.
- **`REMOTE_FX`** (`src/weapons/watch.ts`): `sprig: { kind: 'rounds', sees: \`${BULLET}; with the Auto Sear in full auto,
  the big star flash and every round scattered inside the shooter's cone, from the same seed\` }`.
- **`REMOTE_MODS`**: `sprigSear: { look: 'rate', sees: 'full auto at 1,200 a minute, the big flash, and rounds scattered in
  the cone the shooter used (angle and seed are on the fire note)' }`; `sprigCan: { look: 'report', ... }`; `sprigDot` SIGHT;
  the three rounds AP; `sprigMag` MAG; `sprigMagwell` MAGWELL; `sprigLight` LIGHT; `sprigAkimbo` AKIMBO; `sprigShield`
  SHIELD; `sprigComp` and `sprigLam`: `look: 'none'`, as the Tacker's.
- **Wire tables, append only:** `'sprig'` at the very end of the string table in `src/net/world/pack.ts` and of the weapon
  list in `src/net/pvpWire.ts`. `src/net/remote.ts` line 36 and `src/pvp/hitboxes.ts` line 205: add `sprig` to the pistol
  pattern.
- **Matrix cases** (`tools/scripts/coop-fx-matrix.mjs`, next to the Tacker's, in that file's own helpers):
  `{ id: 'sprig', weapon: 'sprig', fire: { pump: 150, ms: 1200 }, settle: 700, shotAt: 150, expect: gun() }`,
  `{ id: 'sprig-sear', weapon: 'sprig', mods: ['sprigSear'], fire: { hold: 650 }, settle: 700, shotAt: 350, expect: gun({
  more(s, w, ok) { /* the watcher drew as many rays as the shooter fired, with cones over 0, and its flashes are
  sprigAuto */ } }) }`, and `sprig-sear-can` (`sounds: ['sprig_suppressed_shot']`). Look at each screenshot pair: the
  watcher's tracers must fan, not run down one line. Then `node tools/scripts/coop-all.mjs --port 5301`.
- **PvP.** A semi pistol only: `sprig: gun({ damage: 24, rpm: 600, headshotMult: 2.5, ...fall(28, 60, 0.5), magSize: 17,
  reserveAmmo: 68 })` in `src/pvp/balance.ts`; add to `PvpPistolId`, `PVP_PISTOLS`, the loadout screen's line ("Service
  pistol. Seventeen rounds, as fast as you can pull."). **The sear is not offered in PvP:** `modsFor` in
  `src/pvp/loadout.ts` builds its list from all of `MODS`, so filter `sprigSear` out there, with a test. If `server/sim`
  has its own weapon table that `tsc` or its tests demand a row in, mirror the PvP row.

## 5. Hand-off between the two builders

**Worktrees and ports.** A: `/home/jared/jared/op2-wt/sprig`, branch `sprig`, Vite port **5301**. B:
`/home/jared/jared/op2-wt/sprig-model`, branch `sprig-model`, made from the skeleton commit, its own `npm ci`, Vite port
**5302**. Sol 5303, look checker 5304. Never 5173. Always `OP2_NO_HMR=1`, always `--port` on `shot.mjs` and `sheet.mjs`;
restart Vite after editing `src` before a browser proof. Node 22 through nvm in every shell.

**Step 0, the skeleton commit (A, first, small).** After it `npx tsc --noEmit` passes, the whole suite passes, and the game
runs with the SPRIG on key 6 firing as a plain semi pistol with the Rivet's looks:
- `'sprig'` in `WeaponId`, the thirteen `ModId`s (`src/core/gameplay.ts`).
- The row of 2.1; `sear?: SearSpec` on `WeaponDef`; `src/weapons/sprig.ts` with `SPRIG` and the type (functions may be stubs).
- The thirteen `MODS` rows and the helper lists; `sprigSear`'s patch may be `{}` for now.
- Every table `tsc` or a test demands a row in: `REMOTE_FX`, `REMOTE_MODS`; `src/ui/data.ts` ("Service pistol. 34 damage,
  17 rounds, as fast as the finger"; "Press 6 again to step to it"); `src/ui/icons.ts` (copy the Rivet's path for now);
  `src/ui/hud/crosshair.ts` `RETICLES` (the Rivet's: `{ core: DOT, arms: four(tick(4, 1.25, 2)), gap: 5, kick: 3.6,
  speedGap: 2 }`); the fourteen shop wares with final prices, waves and lines; `src/contracts/defense/data.ts` (`sprig: {
  price: 700, loadout: 'secondary', ammo: 'basic', box: 51 }`); `CACHE_ORDER` tail (`src/progression/data.ts`); the PvP
  rows and wire tables of section 4; gore tables as the Rivet's (`src/gore/wounds.ts` both tables, `cavitation.ts` 0.2,
  `surface.ts` `LEAD`); `src/world/destructionMaterials.ts` (the Rivet's list); `src/enemies/outpost/acoustics.ts`
  (`sprig: 'sprigCan'`). `tsc` and the failing tests name any I missed. Not `src/weapons/hose.ts`: that is the Tacker's.
- `Anim.frenzy = 0` in `def.ts` and the rig's line that fills it (2.5); `searLevel?: number; searCone?: number` on the
  weapons interface in `src/core/contracts.ts`.
- **The placeholder viewmodel:** new `src/weapons/viewmodels/models/sprig.ts` with
  `export const sprigDef = (kit: Kit): ViewDef => ({ ...rivetDef(kit), id: 'sprig' });` and, in `models/index.ts`,
  `sprig: sprigDef(kit),` after `tacker` and `sprigLeft: leftOf(sprigDef(kit)),` after `tackerLeft`.
- Commit, tell the main agent the hash. B branches from it.

**Files.**

| A (gameplay) may touch | B (model and animation) may touch |
|---|---|
| `src/core/gameplay.ts`, `src/core/contracts.ts` | `src/weapons/viewmodels/models/sprig.ts` (after step 0 it is B's alone) |
| `src/weapons/data.ts`, `mods.ts`, `Weapons.ts`, `watch.ts`, `sprig.ts`, `sprig.test.ts`, `sprigMods.test.ts` | `src/weapons/viewmodels/models/sprig.test.ts` (new) |
| `src/weapons/viewmodels/def.ts`, `rig.ts`, `models/index.ts` (**step 0 only**, the lines named above) | `src/ui/icons.ts`: the one `sprig` entry (after step 0 it is B's: a true side silhouette) |
| `src/fx/recipes/muzzle.ts` (the `sprigAuto` flash) | `src/weapons/viewmodels/poses.ts` (only to **add** a pose, if none fits) |
| `src/ui/hud/crosshair.ts` and its CSS (the circle), `src/ui/data.ts` | `tools/scripts/sprig-shots.mjs`, `sprig-motion.mjs` (new) |
| `src/net/authority.ts`, `authority.test.ts`, `world/pack.ts`, `remote.ts`, `pvpWire.ts`, `src/pvp/*` | `docs/notes/viewmodels.md` (one new section, "The Sprig", at the end) |
| `src/contracts/shop/data.ts`, `defense/data.ts`, `src/progression/data.ts` | |
| `src/gore/*`, `src/world/destructionMaterials.ts`, `src/enemies/outpost/acoustics.ts` | |
| `src/weapons/watch.test.ts`, `tools/scripts/sprig-live.mjs` (new), `tools/scripts/coop-fx-matrix.mjs` | |
| `CLAUDE.md` (the one Game facts entry, section 8), `docs/notes/weapons.md`, `coop.md`, `audio.md`, this file | |

No file is on both lists after step 0. Who owns what, in one line each: **camera shake, kick, climb, FOV punch, the muzzle
flash, the crosshair circle, hold R and its notice, the cone maths: A. The model, every clip (shot, slide cycle, lock-back,
both reloads, draw, akimbo twin, shield hold, the spastic full-auto motion of gun and hands), the rig's `RecoilSpec`, every
mod's part, the shop studio view, the icon: B.** Neither touches `gunstage.ts`, `kit/*`, `rest.ts`, `shield.ts` or
`src/sandbox/viewmodels.ts`: the studio clones the model from the registry and the sandbox fits mods through
`window.__vm.fakeWeapons.fitted`. If B truly needs one, stop and ask the main agent.

**Names the gameplay code and the rig need from the model** (a contract; B may add more):

| Name | Kind | What |
|---|---|---|
| `muzzle`, `muzzleComp`, `muzzleCan` | sockets | bore line at the barrel crown, the compensator's front, the can's front |
| `eject` | socket | the ejection port, right flank of the slide |
| `gripR`, `gripL` | sockets | `model.hand('gripR', ...)`, `model.pistolSupport('gripL', ...)`, as the Rivet's (its values are the start) |
| `magHold` (on part `mag`), `slideRackHold` (on part `slide`) | sockets | the reload's left hand |
| `laser` (on part `lam`) | socket | down the bore |
| `slide`, `barrel`, `trigger`, `triggerBlade`, `slideStop`, `magRelease`, `takedown` | parts | each moves or is seen moving |
| `mag` with `magStd`, `magExt` inside it | parts | 17-round and 33-round bodies |
| `sear` | part | child of `slide`, shown with `sprigSear` |
| `can`, `comp`, `dot`, `lam`, `light`, `magwell` | parts | mods; the shield through `buildRiotShield(m)` and `attachRiotShieldHand(model)` |
| `ViewDef.mods` | | all thirteen ids that show something: `sprigMag: { part: 'magExt', hides: 'magStd' }`, `sprigCan: { part: 'can', muzzle: 'muzzleCan' }`, `sprigComp: { part: 'comp', muzzle: 'muzzleComp', flip: 0.65 }`, `sprigLam: { part: 'lam', laser: 'laser' }`, `sprigSear: { part: 'sear' }`, ... |

The clip reads: `a.sinceFire`, `a.shots`, `a.strength`, `a.reload` with `a.reloadFromEmpty || a.mag <= 0`, `a.draw`,
`a.aim`, `a.mag`, `a.mods`, `a.frenzy`.

## 6. Model finish line (B and the look checker)

**The rule for this gun (owner): copy the real Glock 17. Not "inspired by".** This overrides "real guns are inspiration
only" for this gun's shape. **No logo, no maker's name, no model number, no proof marks, no serial plate text, no markings
of any kind.** Shape and proportions come from the reference pack and the numbers below; where they disagree, the reference
photos win and the report says so.

**Size.** Model metres; forward is -z, origin at the top of the grip under the slide, as the Rivet. Scale **1.18** of real
(the Rivet's: 0.257 m for a real 217 mm), so in the hand it is 0.93 of the Rivet's length. Tolerance 3% on every length.

| Measure | Real | Model |
|---|---|---|
| Overall length | 202 mm | **0.238** |
| Slide length | 186 mm | **0.219** |
| Barrel | 114 mm | 0.135 |
| Height, sights to the floor of the 17-round magazine | 139 mm | **0.164** |
| Width overall / slide | 32 / 25.5 mm | 0.038 / 0.030 |
| Sight radius | 165 mm | 0.195 |
| Grip angle | 22 degrees back from square to the bore | the same |
| Slide travel / where it locks | about 44 mm / about 40 mm (check the reference) | **0.052 / 0.047** |
| 33-round magazine | about 85 mm out of the grip | **0.10 below the 17-round floor** |

**Must exist as separate, shaped parts.**
- *Slide:* a plain squared block with flat sides, a flat top and small chamfers along the top edges; **rear cocking
  serrations** (vertical, about 12, on both flanks); the **ejection port** on the right with the **barrel hood** showing in
  it, squared and a different finish; the extractor's line behind the port; a flat **rear cover plate**; the square muzzle
  face with the barrel crown just proud and the guide rod's end under it.
- *Frame:* one polymer piece. A **squared trigger guard**, flat underneath, with a slight hook and ribs on its front; the
  thumb scallop above the grip on both sides; an **accessory rail** with one cross slot under the dust cover; a flat
  backstrap with the hump low at the back and the beavertail's slight overhang; **grip texture** as raised square pips or
  stipple panels on the sides, front strap and back strap; a lanyard hole behind the magazine well; the magazine's flat base
  plate at the bottom.
- *Controls:* the wide curved **trigger with its safety blade** in the middle (a separate part that sits proud and presses
  flush as the trigger is pulled); the small flat **slide stop** lever on the left above the grip; the **takedown tabs**
  across the frame ahead of the trigger; the **magazine release** button behind the guard on the left.
- *Sights:* a low ramped front post with a white dot; a square rear notch outlined in white.
- *Magazines:* the 17-round body flush in the grip; the 33-round body **standing well out of the grip** (same section,
  longer, with witness holes up its back).
- *Auto Sear:* a small machined steel block on the **back of the slide in place of the cover plate**, standing about 0.012
  proud to the rear, with a small round selector pin across it. Bare steel against the black slide: it must be the first
  thing seen in the rear close-up. Outside look only.
- *Mods:* suppressor (plain black tube, about 0.16 long), compensator (a ported block the slide's own section, about 0.035
  long), reflex sight (low open window, `openReflex` in `optics.ts`), laser module and weapon light on the rail (the light
  off to the side so both fit, as the Rivet does), flared magwell, the riot shield.

**Quality bar** (CLAUDE.md, "Model quality bar"): real form, never boxes: bevelled profiles (`Mesher.side`, extrudes),
chamfers, cut-outs (port, serrations, rail slot, trigger guard opening, lanyard hole). **Three finishes that contrast:**
matte black polymer (frame and magazine base: rough, no metal), a near-black satin nitride slide with a faint cold sheen,
and plain steel for the barrel hood, the trigger bar's glimpse and the sear. Brass only on the round seen in the port and at
the magazine lips. **No glow lines**; the only light is the sights' white dots, the reflex dot, the laser and the lamp. This
departure from the house style is deliberate: the owner asked for the real thing. Budget: at most 30,000 triangles with
every part built, 16,000 drawn as issued, 14 draws; `sprig.test.ts` holds the caps.

**Hands** (`model.hand`, `model.pistolSupport` in `kit/model.ts`; the Rivet's sockets are the starting values).
- Right hand high on the backstrap under the beavertail, index finger on the trigger, three fingers on the front strap.
- Left hand wraps the right, heel on the left grip panel, thumbs forward under the slide, clear of the slide stop.
- Akimbo: the left gun through `leftOf` (the registry mirrors `gripR`). Shield: off arm on the shield, gun one-handed.
- Check at dpr 2 in close-up: no finger through the guard or the slide, no thumb in the slide's path at full travel, the
  33-round magazine clear of the left wrist.

**What the player must see.** Hip: the whole slide top and left flank, the rear serrations, the front of the guard, both
hands; the sear's block at the back when fitted. Aimed: front dot in the rear notch on the screen's centre (pixel 720, 450
at 1440x900), nothing else across the centre; with the reflex sight, its dot there.

**Motion.** No roll, ever: `gunR.z` is 0 in every clip. No yaw (`gunR.y` 0) except the full-auto spasm below. Pitch,
shoves and slides only. The Rivet's reload rolls the gun over; do not copy that.

- *One shot.* The slide's position is a function of `a.sinceFire` alone: full travel (0.052) by **0.010 s**, held to 0.014,
  home by **0.040 s**, at rest from 0.042. The barrel stays on the frame; while the slide is back, the barrel's front 0.03
  shows bare and tips up about 2 degrees, and the hood drops out of the port. The case leaves at the back of the stroke.
  The trigger and its blade press and reset. The muzzle flips up 0.06 rad by 0.018 s and is home by 0.14 s. `RecoilSpec`
  about `{ back: 0.022, lift: 0.008, pitch: 0.11, yaw: 0.012, roll: 0, omega: 40, zeta: 0.55 }`.
- *At 1,200 a minute a full cycle must still read.* A round every 0.05 s is three frames at 60 fps and seven at 144. The
  cycle above finishes in 0.042 s, inside the gap, so every round is a whole stroke; at 60 fps each round shows one frame
  near the back and one home. While `a.frenzy > 0` and rounds are coming, the slide does not quite close between them (it
  stops 15% back until 0.06 s after the last round), so it reads as a blur that never sits still instead of a strobe that
  looks frozen. Proved by the 4 ms strip and the burst video below.
- *Empty.* After the last round the slide stops at the lock (0.047 back) and stays: barrel bare and tipped, slide stop up
  1.5 mm, the empty port open. It stays so through a draw of an empty gun.
- *Reload from empty* (1.15 s; fractions of it, matching the row's sounds): 0 to 0.10 the muzzle tips up 0.25 rad and the
  gun comes 4 cm toward the centre and 6 cm up, **no roll**; 0.03 the right thumb presses the release (the button moves);
  0.07 to 0.22 the magazine drops clear and falls out of view; 0.22 to 0.40 the left hand brings a full one up from below
  (rounds visible at its lips); 0.40 to 0.50 it slides in and seats with a small upward thud of the whole gun at 0.50; 0.56
  to 0.74 the left hand goes over the top of the slide to `slideRackHold`, pinches the serrations; 0.74 to 0.80 pulls the
  slide the last 5 mm back to the stop (at it by 0.764) and lets go at 0.765; **the slide runs home 0.776 to 0.80 and slams home
  at 0.80** (the sound's slam lands there, loudest 0.813: section 2.6), then 0.80 to 0.86 the barrel levels and the gun nods down
  0.03 rad; by 1.0 both hands are back in the firing grip. (The left hand closes on the serrations at 0.69: the recording's grab.)
- *Reload with a round in* (0.9 s): the magazine swap only, stretched: release 0.035, out 0.08, in 0.50, seated 0.63, hands
  home by 0.95. The slide does not move.
- *Draw* (0.14 s): up from low right and punched out straight, muzzle last, a small settle. No twirl.
- *Full-auto spasm* (only while `a.frenzy > 0` and `a.sinceFire < 0.12`; `f` is `a.frenzy`). Each round throws the gun to a
  new place, picked by a hash of `a.shots` (not `Math.random`, so the steady tools repeat): sideways up to 6 mm, up or down
  up to 5 mm, back 4 to 10 mm, all times `0.4 + 0.6 f`; **pitch** up a further 0.02 to 0.07 rad times `f`; **yaw** up to
  0.035 rad either way times `f`; the whole gun rides up the screen 2 cm over the burst and drops back in 0.25 s. The hands
  work for it: fingers clamp tighter, the support hand slips 4 mm and re-grips, the wrists lag the gun by a frame. Aimed,
  all of it is halved. Akimbo: each gun by its own shots, so the two never move together. At `f` 1 it must look like the
  pistol is trying to leave. It must never roll.

**The fixed views, one contact sheet.** `tools/scripts/sprig-shots.mjs` (new; patterns: `tools/scripts/awl-mods-shots.mjs`
for the sandbox, its manual clock and `fakeWeapons.fitted`; `tools/scripts/flail-box-shots.mjs` for the shop studio through
`GunStage`) writes twelve stills into `tools/out/sprig-model/pass<N>/` and tiles them into `sheet.png` (3 rows of 4, each
1440x900 at dpr 2 shrunk to 720 wide):

```sh
OP2_NO_HMR=1 npx vite --port 5302 --strictPort &
node tools/shot.mjs --port 5302 --dpr 2 --w 1440 --h 900 --wait 0 --timeout 300 \
  --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=sprig" \
  --script tools/scripts/sprig-shots.mjs --out tools/out/sprig-model/pass1/sheet.png
# first person (the rig; __vm.step moves the clock):
#  1 hip                       2 aimed: __vm.rig.setAim(1); __vm.step(0.5)
#  3 locked back: __vm.ammo.mag = 0 after a shot, step 0.3     4 reload from empty at 0.30 (magazine out, new one coming)
#  5 hands close-up at the hip: __vm.cam(0.02, -0.05, -0.12,  0.128, -0.15, -0.4)
#  6 akimbo with the sear: fitted = ['sprigAkimbo', 'sprigSear'], __vm.rig.setAkimbo(true)
# the model alone (same page with &view=inspect; __vm.show('sprig'), then __vm.aim(yaw, pitch, dist, fx, fy, fz)):
#  7 left   aim(90, 0, 0.42, 0, -0.02, -0.03)        8 right  aim(-90, 0, 0.42, 0, -0.02, -0.03)
#  9 top    aim(90, 89, 0.42, 0, 0, -0.03)          10 three-quarter front  aim(150, 12, 0.40, 0, -0.01, -0.05)
# 11 rear close-up, &mods=sprigSear: aim(20, 15, 0.20, 0, 0.03, 0.06)   (the sear block and the serrations)
#    (if a yaw shows the wrong flank, flip its sign: the slide stop is in "left", the ejection port in "right")
# 12 shop studio: GunStage as flail-box-shots.mjs does, side view, with sprigMag and sprigSear fitted
```

A second sheet, `mods.png`, the left view with each of: suppressor, compensator, reflex sight, laser + light, magwell, 33
rounds, sear, and the shield in first person.

**Motion sheets and the videos the owner sees** (`tools/scripts/sprig-motion.mjs`, new, picks its set by `SPRIG_SET`):

```sh
# the slide cycle in 4 ms steps (sheet.mjs steps 16 ms, too coarse): shot.mjs, manual clock, 14 tiles from 0 to 52 ms
SPRIG_SET=slide node tools/shot.mjs --port 5302 --dpr 2 --w 1440 --h 900 --wait 0 \
  --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=sprig" --script tools/scripts/sprig-motion.mjs \
  --out tools/out/sprig-model/pass1/slide.png
# one shot, then the lock-back on the last round
node tools/sheet.mjs --port 5302 --url "/?sandbox=viewmodels&engine=1&weapon=sprig" --eval "window.__vm.rig.fire(1)" \
  --frames 24 --every 16 --w 1440 --h 900 --slow 4 --video tools/out/review/sprig/shot-slow.mp4 \
  --out tools/out/sprig-model/pass1/shot.png
# a 17-round full-auto burst: the script fits sprigSear, ramps fakeWeapons.searLevel as the game would, and patches
# rig.update to call rig.fire(1.6) every 0.05 s of the frozen clock
SPRIG_SET=burst node tools/sheet.mjs --port 5302 --url "/?sandbox=viewmodels&engine=1&weapon=sprig" \
  --script tools/scripts/sprig-motion.mjs --frames 90 --every 16 --pick 18 --w 1440 --h 900 \
  --video tools/out/review/sprig/burst.mp4 --out tools/out/sprig-model/pass1/burst.png     # and again with --slow 4
# reload from empty, reload with a round in, draw
node tools/sheet.mjs --port 5302 --url "/?sandbox=viewmodels&engine=1&weapon=sprig&mag=0" \
  --eval "window.__vm.rig.reload(1.15)" --frames 80 --every 16 --pick 20 --w 1440 --h 900 \
  --video tools/out/review/sprig/reload-empty.mp4 --out tools/out/sprig-model/pass1/reload-empty.png
# (reload(0.9) with &mag=5 for the other; &pose=draw for the draw)
```

**Checklist the look checker grades** (pass or fail, each with the tile it was judged on):
1. The five sizes in bold within 3%. Slide a plain square block; frame and guard squared; grip at 22 degrees.
2. Every named part present and shaped: serrations, port with hood, rail slot, trigger blade, slide stop, takedown tabs,
   magazine release, grip texture, sights.
3. Side by side with a reference photo (left and right tiles), the silhouette matches: nothing borrowed from the Rivet.
4. Three finishes that read apart at dpr 2. No glow lines, no markings of any kind.
5. Hands: correct two-hand grip, no clipping at rest, at full slide travel or during either reload.
6. Front dot in the notch on pixel (720, 450); the reflex dot there when fitted.
7. Slide strip: at least 90% of travel by 12 ms, closed by 42 ms. Locked back on empty with the barrel showing.
8. Burst video: the slide visibly moves on every round; the gun and hands thrash; **no roll**; reads worse-behaved than the
   Tacker.
9. Both reloads: steps in order, magazine seen leaving and arriving, slide racked by the left hand (no slide release), no roll,
   sounds' fractions matched (section 2.6: magazine seats at 0.50, slide slams home at 0.80).
10. The sear's block is obvious from behind and in the studio. The 33-round magazine stands well out of the grip.
11. Every mod's part shows when fitted, in first person and in the studio; suppressor and compensator move the flash.
12. The studio shows the whole gun unclipped. Triangle and draw caps met. The icon is this gun's silhouette.

**At most 3 refine passes.** After the third, stop, keep the best, list what is still wrong. Running notes as you go in
`tools/out/sprig-model/PROGRESS.md`. Our tools only for pictures (`tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`).
The same error three times, or 20 minutes with no progress on one thing: write `STUCK: <why>` there and finish with a report.

## 7. Gameplay finish line (A and Sol)

**Measured on the Test Range** with one new script, `tools/scripts/sprig-live.mjs` (pattern:
`tools/scripts/mattock-slug.mjs`: Troopers placed with `lab.spawner.place(..., 'off')`, the gun given and fitted through
`ctx.weapons`; scene picked by `SPRIG_SCENE`; one JSON line a scene):

| Scene | Set-up | Must measure |
|---|---|---|
| `semi` | no sear; 200 rounds at a wall 20 m off, trigger pumped | every hole within 1 cm of the aim point; never under 0.1 s between rounds |
| `rate` | sear, 17 and 33 rounds held | 17 in 0.80 s, 33 in 1.60 s (each within one frame); akimbo 66 in 1.63 s |
| `cone` | sear, 500 rounds held (bottomless), wall at 10 m | no hole outside the circle's radius at the time it was fired; widest hole 0.55 to 0.60 m from the aim point (aim held still by the script: climb compensated) |
| `hits` | sear at full bloom, a standing Trooper at 5, 10, 20 m | share of rounds that strike him: at least 80%; 40 to 55%; 12 to 22%. Report the three numbers; if they miss, tune `max`, not damage |
| `bloom` | sear: fire 13, wait | circle at rest radius within 0.36 s of the last round; 3 rounds, 0.2 s pause, 3 rounds never passes 0.02 rad |
| `ads` / `air` | sear, aimed; sear, in a jump | cone 0.75 and 1.25 of the hip's |
| `selector` | hold R 0.3 s; tap R; hold R mid-reload; switch away on semi and back | switches with the notice; reloads; nothing; back in full auto with the notice |
| `nosear` | no sear, R held 1 s | reloads on the press, no notice, no circle, ever |
| `ttk` | one Trooper at 8 m, body shots | semi: 3 rounds; sear: dead within 0.25 s |
| `feel` | sear, 33 rounds | camera's peak offset per round at full rumble 2 to 3 times the Tacker's; aim climbs 0.13 to 0.17 rad untouched |
| `sound` | sear, 33 rounds, as heard | peak within 1 dB of the Tacker held; say which sample was used |
| `frames` | akimbo sear dump at a crowd of 12 | slowest frame under 20 ms on this machine |

**Measured (builder A, 2026-12-04; `tools/scripts/sprig-live.mjs` on the range, port 5321, the x 0 lane: x 37 is now a pit).**

| Scene | Finish line | Measured |
|---|---|---|
| `semi` | every hole within 1 cm; never under 0.1 s | 200 of 200 at 0 cm on the wall at 20 m; closest two rounds 0.1165 s; no circle |
| `rate` | 17 in 0.80 s, 33 in 1.60 s, akimbo 66 in 1.63 s | 0.817 s, 1.600 s, 1.633 s (60 fps frames) |
| `cone` | none outside the circle; widest 0.55 to 0.60 m at 10 m | 0 of 500 outside; widest 0.637 m (the cap is 0.064 now: tan 0.064 x 10 = 0.641) |
| `hits` | 80% plus / 40 to 55% / 12 to 22% at 5 / 10 / 20 m | 85 / 45 / 19% (400 rounds each, probed against a standing Trooper's hitboxes: a real round knocks him flat after about 10). At `max` 0.06: 87 to 89 / 52 to 56 / 23.5 to 24 |
| `bloom` | at rest within 0.36 s; 3, 0.2 s, 3 never past 0.02 | 0.333 s; 0.0157 rad |
| `adsair` | 0.75 and 1.25 of the hip | 0.75 and 1.25 |
| `selector` | switch with notice; tap reloads; nothing mid-reload; back in auto | `SEMI: AS ISSUED`; reload; nothing; drawn back in auto with `AUTO: UNAUTHORISED` |
| `nosear` | reload on the press, no notice, no circle | as said, 0 frames with the circle |
| `ttk` | semi 3 rounds; sear within 0.25 s | 3 rounds; 0.10 s |
| `feel` | 2 to 3 times the Tacker's; climb 0.13 to 0.17 rad | 2.8 to 2.9 (after the change in 2.4); 0.145 to 0.149 rad |
| `sound` | within 1 dB of the Tacker held | -9.9 against -10.4 dB (loudest 400 ms, real mixer), full auto on `sprig_shot_auto` (2.6) |
| `frames` | slowest under 20 ms | not met by either gun in headless Chromium here: SPRIG akimbo sear dump into 12 men slowest 34.7 / 39.6 ms, median 16.5; the Tacker akimbo, same scene and machine (`SPRIG_FRAMES_GUN=tacker`), 33.2 / 38.0, median 16.6. The SPRIG costs what the Tacker does |

Co-op: the matrix cases `sprig`, `sprig-sear`, `sprig-sear-can` pass host and guest firing (with `tacker` and `trommel` around them,
unchanged). `coop-all.mjs` not run (the owner's check-cost rule: tens of minutes; the matrix rows are a weapon's co-op proof).
`solo-parity.mjs` dropped by the owner's decision (2026-12-04): weapon jobs skip it.

**Tests** (Vitest, next to the code; `tackerMods.test.ts`, `akimbo.test.ts`, `autoraffica.test.ts` and
`src/weapons/testkit.ts` are the patterns):
- `src/weapons/sprig.test.ts`: the row (semi, 17, slot 6, base judge, after `tacker` in `WEAPON_ORDER`, `spread` 0, no
  `sear`); the bloom functions (first round at `start`, 13th at `max`, never over, falls only after `delay`, at rest in
  0.36 s); no sear: 200 rounds all exactly down the aim and `note.cone` 0; sear on semi: the same, and 0.1 s apart, and the
  row's feel; sear on auto: 0.05 s apart, 500 directions all inside `searCone`, climb called, the `sprigAuto` flash; a draw
  resets to auto; hold and tap and mid-reload; akimbo shares one bloom; ADS and air factors; the same seed gives the same
  directions; **the guard: over every weapon and every single-mod def, `sear` is set only on `sprig` with `sprigSear`, and
  `searCone` is 0 for every other gun in hand.**
- `src/weapons/sprigMods.test.ts`: each mod's numbers; slot clashes (can and comp, akimbo and shield, the three rounds); 33
  and 66; every SPRIG ware's lock `lockWave('outpost', wave) <= 9` and at or after the gun's; a catalogue line each;
  `REMOTE_MODS` has each; `modsFor('sprig')` in PvP has no `sprigSear`.
- `src/net/authority.test.ts`: `limitsOf('sprig').fastest <= 0.025`; 33 claims in 1.65 s pass; a claim whose hit point is
  0.6 m off the aim line at 10 m, on the enemy, passes.
- `src/weapons/watch.test.ts`: a watched note with cone and seed draws the shooter's direction and the `sprigAuto` flash; a
  note with cone 0 draws straight with the `pistol` flash.
- `searRingPx` (pure, in `crosshair.ts` or beside it): 0.06 rad at FOV 90 and half-height 450 is 27 px.
- B's `src/weapons/viewmodels/models/sprig.test.ts`: every name in section 5's table exists; the caps; `gunR.z` is 0
  through a shot, a 17-round burst at frenzy 1, both reloads and a draw; `gunR.y` is 0 whenever frenzy is 0; slide travel
  at 12 ms and at 42 ms; locked at `mag` 0; the spasm is the same for the same `a.shots`.
- Whole suite (`npx vitest run --testTimeout=60000`), `npx tsc --noEmit`, `npm run build`.
- **Single player must not change for other guns:** `node tools/solo-parity.mjs --old <port> --new 5301` against
  `origin/dev`, because `shootGun`, `shotFeedback`, `interval` and `switchTo` are touched.

**Co-op proofs:** the three matrix cases (look at each pair), then `node tools/scripts/coop-all.mjs --port 5301`.

**Videos the main agent shows the owner** (all into `tools/out/review/sprig/`; delete the folder after the verdict): B's
five from section 6, and after the merge, on the range with the HUD on so the circle shows:

```sh
SPRIG_SCENE=semi node tools/sheet.mjs --port 5301 --url "/?map=range&dev=1" --script tools/scripts/sprig-live.mjs \
  --frames 150 --every 16 --pick 12 --w 1440 --h 900 --video tools/out/review/sprig/semi.mp4 --out tools/out/review/sprig/semi.png
SPRIG_SCENE=dump  ... --video tools/out/review/sprig/sear-dump.mp4     # 33 rounds held, then the circle closing; and --slow 4
SPRIG_SCENE=akimbo ... --video tools/out/review/sprig/sear-akimbo.mp4
# with its sound, real time. tools/clip.mjs is on the main checkout's dev (5ed0cab7), not on this branch: run it from there
# against this worktree's Vite; read its script's header for how it picks the gun and fits a mod.
CLIP_DO=fire node /home/jared/jared/overpowered2/tools/clip.mjs --port 5301 --url "/?map=range" \
  --script /home/jared/jared/overpowered2/tools/scripts/clip-range.mjs --seconds 4 --w 1440 --h 900 --dpr 2 \
  --out tools/out/review/sprig/sear-sound.mp4
```

Running notes as you go in `tools/out/sprig/PROGRESS.md`. The stuck rule is the same as B's.

## 8. Do not, and risks

**The CLAUDE.md entry (A adds it, under "Game facts", right after the shotgun exception; the main agent carries it to
`dev` with the merge):**

> - **One more exception, by the owner's order (2026-12-04): the SPRIG with its Auto Sear mod, in full auto only.** Its
>   rounds land inside a circle drawn on the crosshair that opens as it fires (`src/weapons/sprig.ts`). Semi mode and the
>   SPRIG without the sear are dead accurate. It is a deliberate meme upgrade: never remove the cone, never tighten it to
>   nothing, and never copy it to another gun or mod.

**Do not:**
- Give any other gun, mod or mode a cone, or use `def.sear` for anything but this mod. Do not set `spread` on the SPRIG's
  row. Do not touch any shotgun's spread, or the Rivet's, Tacker's, Ultramag's or SMG's rows, mods or numbers.
- Let semi mode, or the gun without the sear, put a round anywhere but the crosshair.
- Balance the sear with damage, or let the laser, the compensator or anything else raise full auto past 1,200 a minute
  (akimbo's turn-taking and the perks' fire-rate modifier are the only things that do).
- Roll or twist the gun in any clip. Add sway or sprint. Swap mods mid-fight.
- Put a logo, a maker's name, a model number, a proof mark or any text on the model. No glow lines on it.
- Put the real pistol's name in any text a player reads (shop, HUD, loadout) or in an id. Code comments and this file may
  say what it copies.
- Add audio beyond the owner's seven SPRIG files of 2.6. No voice generation.
- Reorder `pack.ts`, `pvpWire.ts` or any wire table: append only. Add nothing to the `FireNote`.
- Use `performance.now()`, `setTimeout` or `Math.random` inside the clip; gameplay clocks are `ctx.time` (`playerDt` for the
  gun). Allocate nothing per shot (no array literals, closures or `new` in `shootGun`, the bloom update or the clip).
- Touch port 5173, `git add -A`, anything under `public/audio/music/`, the other builder's files. Do not push. In your own
  worktree plain `git commit` is fine (you are alone there): one plain sentence, then `Co-Authored-By: <your model>
  <noreply@anthropic.com>`.
- Let a time estimate in this file hurry a check.

**Risks:**
- *The selector kept across a draw.* `selector` is a map that outlives a switch for every other gun; the SPRIG must clear
  its own on draw and nobody else's. The test switches Harrow to semi, away and back, and expects semi still.
- *`interval()` is shared.* One wrong branch changes every gun's rate: `solo-parity` and the rate tests are the check.
- *The watcher's flash.* `Watcher.feedback` does not get the note today; pass it (or the one boolean) without changing what
  it does for any other gun. If that is awkward, the flash may stay `pistol` for watchers and the report says so.
- *The circle hidden when aimed.* The reticle hides past half aim; the ring must not be inside the hidden element.
- *Twenty flashes, casings and copies of one sample a second, forty akimbo.* The Tacker already does 21 and 42. The
  `frames` and `sound` scenes are the check; the flash drops its sparks first, the sound has its fallback (2.6).
- *The slide strobing at 60 fps.* Shots land on frame boundaries, so every round shows the same two poses: the "never
  quite closes" rule in section 6 is the fix; if it still looks frozen, B varies each round's travel 10% from the same hash.
- *Akimbo with the sear* is 2,400 a minute and 1,360 a second up close for 1.65 s, then a 2.3 s reload. It is the meme at
  full size. If the owner finds it too much, akimbo's bloom gets `max` 0.075; no other change.
- *The reference pack may be thin or late.* Section 6's numbers are enough to block the gun; B's second pass is where the
  photos correct it. Slide travel and the 33-round magazine's length are from memory: B checks both and reports.
- *The owner's shot is dense* (200 ms of body). Levelled as heard, not on the meter alone (2.6); if it still reads too loud or too
  quiet in play, move `sprig_shot`'s level in `catalog.ts`, nothing else.

## 9. Build order

**A** (each step ends in a commit on `sprig` and the named check).
0. Skeleton (section 5). Check: `tsc`, whole suite, the gun fires on the range. Report the hash.
1. `sprig.ts` maths with its tests; the row's feel; the thirteen mods' numbers; `sprigMods.test.ts`. Check: the two test files.
2. The sear in `Weapons.ts`: interval, draw reset, notice, cone, bloom, climb, feel, getters. Check: `sprig.test.ts`;
   `semi`, `rate`, `cone`, `bloom`, `selector`, `nosear` scenes; `solo-parity`.
3. The circle on the crosshair; the `sprigAuto` flash; the sound levels. Check: `hits`, `ads`, `feel`, `sound`, `frames`
   scenes; a screenshot of the circle at rest and at full, hip and aimed.
4. Co-op: `limitsOf`, the watcher's flash and report, the matrix cases, the PvP filter. Check: authority and watch tests;
   the matrix pairs by eye; `coop-all.mjs`.
5. The CLAUDE.md entry; notes (`weapons.md`, `coop.md` "Weapons on other screens", `audio.md` for the reused ids); this
   file rewritten as what was built, with the measured numbers. Check: whole suite, `tsc`, `npm run build`.
6. After the model merges: the range videos; hand to Sol with this file and the diff.

**B** (on `sprig-model`, from the skeleton commit; each step ends in a commit and a sheet).
1. Read the reference pack, look at every photo. Block the whole gun at section 6's sizes with every named part and socket,
   plain finishes. Check: `sprig.test.ts` (names, caps); the twelve-view sheet (pass 1).
2. Hands, hip pose, sights on the pixel; the shot, the slide cycle, the lock-back. Check: hand close-up, `slide.png`,
   `shot.png`.
3. Both reloads and the draw; then the full-auto spasm. Check: the reload sheets against the row's fractions; `burst.png`
   and its video; the no-roll test.
4. Detail and finishes; every mod's part; the akimbo twin, the shield; the studio; the icon. Check: `sheet.png` and
   `mods.png` (pass 2).
5. One more pass on what the sheets show wrong (pass 3 at most); `docs/notes/viewmodels.md`; final sheets and the five
   videos. Hand to the look checker with section 6 and the sheets.

**Merge** (main agent): `sprig-model` into `sprig` (only `models/sprig.ts`, its test, the two scripts, the icon entry,
`poses.ts` if touched and `viewmodels.md` differ); whole suite, `tsc`, build; A's step 6; Sol on the code, the look checker
on the sheets; the main agent looks; the owner plays it. Not pushed until the owner says so.
