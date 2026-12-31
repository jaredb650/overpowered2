# The AUGER: the 20 mm anti-tank rifle (Solothurn S-18/1000)

**The model and the sights in this plan were replaced on 2026-12-31: `docs/notes/viewmodels.md`, "Auger viewmodel".**

Plan written on `origin/dev` `8202badf`, branch `auger` (2026-12-04). **The gameplay half is built** (section 0 says what, with
the numbers measured on the range); the model is the model builder's (section 6). Where a number below changed in the build,
section 0 says so and the text gives the built number.

## 0. What was built (gameplay, 2026-12-04)

Commits on `auger`: 1adc5ee1 skeleton; e927b887 rules (`auger.ts`); 9a80d45d body rules; f921e6a7 fragments, crack, shove,
impact, muzzle, tracers; 9c41b0e5 review fixes (no allocation per shot, the stop burst only where the world stops the round, its
own impact caps); 84767820 mods; 31bb0499 the bipod's legs and brace kept in step through a reload; 884cdfbf co-op. Notes:
`docs/notes/weapons.md` ("The AUGER"), `coop.md` ("Weapons on other screens"), `audio.md`.

**Changed from the plan, and why.**
- **Throw** `throwPerForce` 0.04 to **0.038**: the round's own push adds about 1 m/s; 0.04 measured 12.9 to 13.4 m/s peaks.
- **Wall cone** 0.45 to **0.55 rad** (10 fragments): at 0.45 the two men beside the line in the `wall` scene were never reached.
- **Limbs**: the joint rules strip a limb hit mid-bone instead of cutting it, for every gun. `damage.ts` now cuts the struck
  segment for the AUGER's round only (its fragments keep the joint rules).
- **Seed on the wire**: the `fire` event sent a seed only for a cone of several rounds; one line in `net/world/remoteFire.ts`
  sends it for a one-round shot with no cone that drew one (only the AUGER). No new field.
- **`slugImpact`** takes a caps budget, so the AUGER's burst counts against its own and never thins a Mattock slug's.
- **The stop burst** (burst, `cannon_burst`, shake) is drawn only where the world stops the round (`Combat.augerStop`); a wall it
  passes gets the ordinary entry impact at 2.6.
- **The bipod's level** goes to the model every frame a bipod gun is held, and stays through a reload while standing still.
- **PvP**: the tier-1 pickup needed its name row in `server/sim/pickups.ts`. **Third-person prop**: the Sabot's (`launcher`).
- **Range lane**: x 37 is outside the range room (a body thrown there falls through the world); `auger-live.mjs` uses the
  room's floor along +X at z 15 from x -30, and the piercing gallery (`lab/range.ts`) for the wall scene.
- **Host rate check**: a token bucket with 8x room, so one braced-rate shot 0.3 s after the last cannot be refused by design;
  the test checks the fastest (0.5 s), a minute of braced shots, 30 fragment claims on one shot, and a flood refused.

**Measured** (`tools/scripts/auger-live.mjs`, mean of 5 shots, 60 fps headless unless said):

| Scene | Target | Measured |
|---|---|---|
| `file` | 3 struck, 450/366/281, men 4-5 fragments only | 3 every shot; 450 / 365.6 / 281.3; men 4-5 no round, 2 to 5 fragments each |
| `crack` | 0.8 m dazed 0.6 s, 1.6 m untouched, 0 knockdowns | 0.6 s on all 10; 1.6 m 0; knockdowns 0 |
| `spall` | 8 fired, 3-6 on the fan, 15-30 each, 6 m man untouched | 8; 3.2 to 3.8 (1 to 5 a shot); 23.9 to 25.2; untouched |
| `wall` | passes 1 m; 2 of 3 hit; Sabot only the man in line; too thick nothing | passes every shot; 2 or 3 of 3 hurt on about half the shots at 0.55 rad (1.75 mean; the side men stand at the cone's edge); Sabot only the middle man; 1.6 m wall: nothing, no fragments |
| `limb` | severed every time; head kills | thigh: whole leg every shot; forearm 4 of 5 (the miss was the probe's first aim); head 5 of 5 dead |
| `armour` | plate gone, full damage, dies | Brute and Riot: 450 in full, plate/shield broken, 5 of 5 dead |
| `throw` | 11-13 m/s, 5-9 m back, 10 and 40 m | 10 m: 11.5 m/s, 6.3 m; 40 m: 11.6 to 12.5 m/s typical (one 26 m/s outlier read), 6.3 m |
| `shove` | 2.2 ground, 3.5 air, still < 0.5 m, none in a dash | 2.2; 3.5; 0.02 m; 0 in a dash (a rep whose dash had ended got 2.2) |
| `rate` | 10 in 6.3 s; 2.6 s; 1.87 s | 6.40 s (0.71 a shot: a semi gun loses up to a frame a shot); 2.616 s; 1.883 s |
| `boss` | 650 a hit | Juggernaut 650 a round (4 rounds, 2.1 s; the Sabot 5 darts, 1.8 s); humvee 650 |
| `crowd` | 3-5 kills; pull < 6 ms; frame < 30 ms | 2.6 to 3.2 kills; pull 10.9 to 11.6 ms (7.8 with fragments off); worst frame 36 ms (46 with fragments off) on a machine at load 20 to 36: not judgeable here |
| Tungsten | 7 of 9; 2.4 m; 4 fragments | 7 of 9 every shot; through 2.3 m, not 2.5; 4 out of a body (Vitest), 5 off a wall |
| Scab | no pass; 20 off 0.5 m, none off 0.8 m; throw 14-16 | no pass; 20 / 0; 2 or 3 of 3 men hurt behind 0.5 m; 15.4 m/s (2 of 5 gibbed) |
| Bipod | 0.5 s only while still | 0.50 still; 0.70 to 0.72 moving |
| Crank | 2.0 s | 2.016 s |
| Scope | 4x | 4.0x (irons 1.8x) |
| Heard level | within 0.5 dB of the Autocannon | -7.3 dB against -5.6 to -5.9: the limiter takes 7.6 dB off `awl50_shot` alone, so volume buys 0.2 dB; left as planned |
| In game | | Crucible, 21 rounds: 16 kills, 10 limbs off, no page errors |

**Co-op**: `coop-fx-matrix.mjs` cases `auger`, `auger-tungsten`, `auger-scab`, `auger-bipod`, host and guest firing: all checks
pass (the Scab case asks no wall impact: its round stops in the lane's bodies on every screen alike). Screenshot pairs looked at:
the burst, blood, fragment streaks, side flash and cannon case on the watcher as on the shooter; the Tungsten's blue-white
tracer. `coop-all.mjs` was not run: it takes tens of minutes, past a weapon's default proof (owner's rule, 2026-12-04).

**Not done here**: step 8 (range videos after the model merge). The single-player parity check was dropped by the owner's
decision (2026-12-04: "If it works in game, it works in game"); its one run showed every frame and event the same in every
scenario, the end states differing only by the new shop rows, and the weapons scenario landing on the AUGER on key 4.

The owner asked for the real Solothurn S-18/1000 in the game under another name, modelled exactly, sitting between the Sabot
and the Autocannon, "a little bit of everything" from our big rifles, with a terminal effect of its own built out from the
Mattock slug's. No explosives. Heavy, not zippy.

Reference pack for the look: `tools/out/auger/reference/REFERENCE.md` and `img/` (git-ignored scratch; read it there, do not
link it from notes).

## 1. Identity

**The AUGER breaks what it hits, and the pieces carry on.** It is a 20 mm solid shot from a heavy semi-automatic rifle. It does
not go through a whole building (the Sabot does), it does not explode (the Autocannon does), it is not the precise bolt gun
(the Awl), and it does not bore one giant tunnel through a file of five (the Mattock slug). What only the AUGER does: **every
time the round comes out of something, a short wide cone of fragments comes out with it.** Out of a man's back, bone and
metal into the men behind him. Out of the far face of a wall, a spray of concrete into whoever is sheltering there. The man it
hits loses the part it struck and is thrown; men standing right beside its path flinch from the crack. Shoot the cover, not
the man: that is its job, and no other rifle does it.

| | Sabot | Awl / Awl .50 | Autocannon | Mattock slug | **AUGER** |
|---|---|---|---|---|---|
| Round | dart, hitscan | rifle round / .50 | explosive shell, flies | 23 mm lead ball | **20 mm solid shot, hitscan** |
| Damage | 600 | 180 / 315 | kills in 5 m (900 on a boss) | 520 | **450** (head x2) |
| Time between shots | 0.45 s | 0.65 / 0.75 s (bolt) | 0.45 s | 0.95 s (pump) | **0.7 s** (semi-auto) |
| Magazine / reload | 5 / 1.0 s | 5 / 1.65 s, .50: 4 | 3 / 1.0 s | 4 / 2.65 s | **10 / 2.6 s** (1.87 s with a round still chambered) |
| Through bodies | about 40 | 2 / 10 | none (blast) | 4, stops in the 5th | **2, stops in the 3rd** (100%, 81%, 63% of damage) |
| Through cover | 5 m of concrete | 0.8 / 1.6 m | none | never | **1.2 m of concrete, shared with the bodies** |
| Armour | ignores it, tears the piece off | plate stops it and is wrecked / .50 ignores | blast | plate breaks, half gets through | **ignores it, plate shatters** |
| What a hit does to a body | clean 7.6 cm hole right through | big swell; .50 throws and spins him | bursts him | 17 cm hole, biggest swell, thrown 19 m/s | **the struck part comes off, a 13 cm exit wound, thrown 12 m/s at any range** |
| Near the line of fire | nothing | nothing | 5 m blast | men within 1.6 m knocked flat, 2.2 m staggered | **men within 1.2 m stagger 0.6 s (never knocked flat); 8 to 10 fragments in a cone 5 to 6 m past every exit** |
| Bosses and vehicles | 600 a dart | 180 / 315 | 900 a shell (1150 long barrel) | 520 | **650 a round** |
| World impact | exit craters | bullet hole | explosion | small artillery burst of dust | **a heavier burst than the slug's with white sparks and a flash; exit crater and fragment spray on the far side of cover** |
| Shove on the shooter | none | none | 7 m/s in the air, 4.2 on the ground | 1.4 m/s on the ground | **2.2 m/s on the ground, 3.5 in the air** |

**How it stays out of the others' jobs.**
- *The Sabot* still wins at long lines, thick walls and bosses: a third more damage, 1.5 times the rate, four times the wall,
  every body in line, a 1 s reload. The AUGER's round is spent after three men or 1.2 m of wall.
- *The Autocannon* still wins at crowds in the open: it kills everything in 5 m. AUGER fragments do 30 each and only reach 5 to
  6 m past an exit; they wound and finish, they do not clear a room. Against a boss the Autocannon does 900 a shell at 0.45 s.
- *The Awl* is still the quick, light, precise one: 8x scope, x3 head shots, a 0.22 s draw against 0.4 s.
- *The Mattock slug* keeps its own things: the five-man skewer, the biggest swell and hole, the knock-flat wave, the bowling,
  the 19 m/s throw. The AUGER borrows a smaller stagger-only wave, a shorter skewer and a weaker throw, and never knocks flat.
- **First tuning lever if it still outshines the Sabot in play:** cut the magazine from 10 to 8 (one source gives 8 for the real
  gun). Do not touch damage first.

## 2. The terminal effect, rule by rule

All rules and numbers live in one new file, `src/weapons/auger.ts` (pure numbers and functions, no three.js scene, as
`src/weapons/mattock.ts` is), and the code that runs them in `src/weapons/augerFire.ts` (as `mattockFire.ts`).

### 2.1 The weapon row (`src/weapons/data.ts`, `WEAPONS.auger`, placed after `awl` and before `autocannon`)

```ts
auger: {
  ...BASE, id: 'auger', name: 'AUGER', slot: 4, base: 'sabot', mode: 'semi',
  magSize: 10, reserve: 30, maxReserve: 60, reloadTime: 2.6, drawTime: 0.4,
  interval: 0.7, damage: 450, severMult: 8, force: 300, headshotMult: 2,
  penetration: 1.2, bodyCost: 0.5, armorPiercing: true, bossDamage: 650,
  spall: AUGER.spall, impactFx: 'auger', killStop: HEAVY_KILL_STOP, impactScale: 2.6,
  muzzle: 'auger', tracer: 'auger', casing: 'cannon',
  sounds: [{ id: 'awl50_shot', pitch: 0.8, pitchJitter: 0.02 }, { id: 'howitzer_shot', volume: 0.45, pitch: 1.25 }],
  reloadFoley: [[0.14, 'harrow2_mag_out'], [0.52, 'harrow2_mag_in'], [0.66, 'fire_select'], [0.74, 'fire_select'],
                [0.82, 'fire_select'], [0.9, 'harrow2_bolt_slap']],
  tacticalReload: { scale: 0.72, foley: [[0.19, 'harrow2_mag_out'], [0.72, 'harrow2_mag_in']] },
  drawSound: 'weapon_draw_heavy',
  ads: { zoom: 0.36, time: 0.36 },
  recoil: 1.5, kick: 0.055, shake: 0.07, fovPunch: 4.6,
},
```

- `base: 'sabot'` only means "hand over to the Sabot when dry". It is its own unlock, **bought in the shop**, and also joins
  the tail of `CACHE_ORDER` (`src/progression/data.ts`, the second list, after `'mattock'`) as every shop gun does.
- **No spread, ever.** `spread` stays 0 from `BASE`. Iron sights by default (`ads`); the scope is a mod.
- No `cycleTime`/`cycleFoley`: the gun cycles itself. The barrel's clank home is one extra sound played by `Weapons.ts` 0.3 s
  after the shot: `ctx.audio.play('harrow2_bolt_lock', { delay: 0.3, pitch: 0.7 })` (the `delay` option the Deuce's echo uses,
  `Weapons.secondBarrel`).
- Budget, as `Combat.playerRay` spends it (`src/weapons/penetration.ts`): 1.2 m of concrete in total; a body costs 0.5. So
  two bodies pass and the third stops it; or 0.6 m of wall and one body; metal costs 1.5 a metre. Damage kept is the stock
  rule (`damageKept`, `PENETRATION.keep` 0.55): 450, then 366, then 281.
- `armorPiercing: true` is the Sabot's existing path (`enemies/damage.ts` `d.pierces`: the plate is torn off, 95% shatter, a
  carried shield does not stop it). No new armour rule.
- `bossDamage: 650` is what bosses, vehicles and the mech take (`bossHit`, and `vehicleDmg` in `Combat.playerRay`).

### 2.2 Spall: the new rule (new code)

`ShotSpec` and `WeaponDef` get `spall?: SpallSpec` and `ShotSpec` gets `spallSeed?: number` (`src/core/gameplay.ts`,
`src/weapons/data.ts`, filled in `src/weapons/shot.ts` `fillShot`).

```ts
// src/weapons/auger.ts
export const AUGER = {
  spall: {
    body: { count: 8,  cone: 0.30, range: 5, damage: 30 },   // out of a man's back
    wall: { count: 10, cone: 0.55, range: 6, damage: 30 },   // off the far face of cover (built: 0.55, plan 0.45)
    edge: 0.5,          // a fragment at the end of its range does this share
    force: 20, headshotMult: 1.5,
    cones: 3,           // most cones one round throws
    perFrame: 60,       // most fragment rays in one frame, all players together; past it a cone is drawn but not traced
    scab: 0,            // metres of wall the round scabs without passing (the Scab rounds mod sets 0.6)
  },
  wave: { radius: 1.2, daze: 0.6 },
  push: { ground: 2.2, air: 3.5 },
  throwPerForce: 0.038, throwMin: 6,   // built: 0.038 (plan 0.04)
  throwMax: 16, throwLift: 0.2, throwMass: 80,
} as const;
```

**When a cone is thrown.** Inside `Combat.playerRay` (`src/weapons/Combat.ts`), only for a spec with `spall`:
1. *Out of a body*: where the ray already calls `this.exitBody(h.point, st.dir, ...)` (the round passed a body on its budget).
   Origin: the entry point plus `PENETRATION.bodyDepth` (0.35 m) along the shot. Uses `spall.body`.
2. *Out of a wall*: where the ray already calls `this.exitWall(st.exit, st.dir, st.exitNormal, ...)`. Origin: the exit point
   plus 0.05 m along the shot. Uses `spall.wall`.
3. *Scab* (only when `spall.scab > 0`): where a wall **stops** the round, probe for the far face with `wallExit(c.physics,
   wall.point, dir, spall.scab, exit, exitNormal)`, exactly as `raufoss.ts` does; if it is found, call `exitWall` there and
   throw the wall cone from it. The round itself does not go on.

**How.** `Combat` owns one `Spall` object (in `augerFire.ts`, built in the constructor next to `bursts`). During the ray the
three places above only *note* a cone (point, direction, kind, the body it came out of) into a fixed scratch list of
`AUGER.spall.cones` entries. `Combat.fireRay` then, right after `playerRay` returns and **before** it restores `rayDepth`
(so the fragment rays use the next slot of `this.stack` and the main round's result is not overwritten), calls
`this.spall.flush(spec)`. `flush` fires each cone's fragments through `this.fireRay` with one reused `ShotSpec`:

| Fragment field | Value |
|---|---|
| `type` / `source` | `'pellet'` / the gun's id (`'auger'`): a kill is the gun's, a co-op claim is checked as the gun's |
| `damage` | `damage` at the cone's mouth, falling in a line to `edge` (0.5) of it at `range` (`falloff: { from: 0, to: range, floor: 0.5 }`) |
| `maxDistance` | the cone's `range` |
| `penetrate`, `pierce`, `ricochet`, `headHops`, `burst`, `blastRadius`, `spall` | none: a fragment stops in the first thing it meets and never throws a cone |
| `severMult` / `force` / `headshotMult` | 1 / 20 / 1.5 |
| `tracer` | `'augerSpall'` (new, short and dull orange), from the cone's origin |
| `skipCorpses` | true |
| `struck` | a `StruckList` holding the body the cone came out of, so no fragment hits him again (the Raufoss's trick) |
| direction | `randomInSpread(dir, cone, undefined, out, random)`, `random` from a `SeededRandom` seeded with `spec.spallSeed`, or `Math.random` when it is 0 |

Nothing is allocated per shot: the scratch list, the spec, the `StruckList` and the vectors are made once.

**What is drawn at an exit** (in `flush`, on every screen): out of a body, `fx.bloodHit(origin, dir, 2.2)`, `fx.bloodMist(origin,
1.0)` and `fx.sparks(origin, dir, 6, 0xffe2b0)`; out of a wall, what `exitWall` already draws at `impactScale` 2.6 (impact,
pale exit crater, dust, a flash) plus `fx.sparks(origin, dir, 14, 0xffe2b0)`. The fragments' own tracers and wall hits do the
rest. No fire, no burning: hot metal, not an incendiary.

**Expected result** (to be measured, section 7): a Trooper (70 health) standing within 2 m behind a shot man takes 2 to 4
fragments and is badly hurt or dead; at 4 m he takes 0 to 2; past 5 m nothing. Three men pressed against the far side of a
0.3 m wall: two of three wounded by one shot through the wall.

### 2.3 The body it hits

- **The part comes off.** `severMult: 8` puts 3,600 into a limb's pool: any limb the main round strikes is severed, on
  every enemy that can lose one. No new code; a test proves it.
- **The exit wound** (`src/gore/wounds.ts` `BITES`): `auger: { entry: 0.03, exit: 0.13, limbExit: 0.1, depth: 0.16,
  ragged: 1, breaks: 3.2 }`. A modest hole going in, the biggest ragged exit of any rifle (Mattock slug 0.10, Howitzer 0.15).
- **The swell** (`src/gore/cavitation.ts` `CAVITY`): `auger: 1.9`. Bigger than the Awl's 1.6, under the slug's 2.6.
- **No see-through bore.** `src/gore/openings.ts` `boreOf` is left alone for the base round: clean tunnels are the Sabot's
  and the slug's. (The Tungsten core mod bores; section 3.)
- **Armour crater** (`src/gore/surface.ts`, the list at "Rounds that leave a crater on armour"): add `auger`.
- **The throw.** A kill by the main round throws the body whole down the shot, a little up, the same at any range: next to
  the slug's branch in `enemies/damage.ts` (about line 1719), `if (isAugerHit(d) && !e.def.machine && !e.isBoss)
  ctx.gore.fling(e.char, dir * augerThrow(d.force) * AUGER.throwMass)` with `y = AUGER.throwLift`. `isAugerHit(d)` is
  `d.type === 'bullet' && d.source === 'auger'` (fragments are `'pellet'`, so they never throw). `augerThrow(force) =
  clamp(force * 0.04, 6, 16)`: 12 m/s for the base round's 300. It reads `force` because force is already on the co-op hit
  wire, so every screen throws the same and a mod changes the throw by changing `force` alone.
- **No gib chance** on the base round: the body leaves whole, minus the part. That is its look.

### 2.4 The crack: men beside its path

`augerWave(c, from, to, found)` in `augerFire.ts`, modelled on `slugWave` (`mattockFire.ts`) and reusing its `pathDistance`
(`mattock.ts`): every living man who is not a boss or a machine, within `AUGER.wave.radius` (1.2 m, level) of the path between
the eye and where the round stopped, and not struck by it (`d >= 0.45`, `0 < t < 1`), gets `enemies.afflict(e, 'daze', 0.6)`.
**Never `knockdown`.** No damage. Run by the shooter alone or by the host only, as `slugWave` is; a guest's round is waved by
the host's watcher (section 4).

### 2.5 The world

- **Where the world stops the round** (`Combat.playerRay`, the `spec.impactFx === 'slug'` branch at about line 812): add
  `'auger'`: `c.fx.augerImpact(wall.point, wall.normal, wall.surface)` and the surface's sound at pitch 0.75, plus
  `'cannon_burst'` at pitch 0.6, volume 0.6. `impactFx` becomes `'slug' | 'auger'` in `data.ts` and `gameplay.ts`.
- **`fx.augerImpact`** (new `src/fx/recipes/augerImpact.ts`, wired in `src/fx/index.ts` and the `FxSystem` type in
  `src/core/contracts.ts` as `slugImpact` is): calls `slugImpact(core, point, normal, surface, 1.6)` and adds what a steel
  shot adds: `sparkCone` of 22 white-yellow sparks off the face, a pale ring, a short light (`0xffe6c0`, power 5, 6 m,
  0.12 s). It keeps the slug's caps (`SLUG_PER_FRAME`, the crowd window) because it goes through `slugImpact`. Sized between
  the slug's burst and a grenade: bigger and brighter than the slug's, no fireball, no scorch.
- **Shake for those near it**: `combat.feel.shake(0.03 * close * close)` where `close` falls from 1 at the impact to 0 at
  10 m from the eye, the way `Bursts.at` does it (`src/weapons/burst.ts`; its own numbers are 0.008 inside 7 m).
- **Through cover**: the entry gets the ordinary impact at scale 2.6, the exit `exitWall` at 2.6 and the cone.
- **Breakables** (`src/world/destructionMaterials.ts`): add `'auger'` to `HEAVY_MGS`, the Sabot's class. Not `AUTOCANNONS`:
  that class is explosive shells.
- **Enemy hearing** (`src/enemies/outpost/acoustics.ts`, the loud list with `'autocannon'` and `'mattock'`): add `'auger'`.

### 2.6 How it feels to fire

- **Rate**: semi-auto, 0.7 s. A held trigger does not fire again; one pull, one round.
- **Camera**: kick 0.055 rad, shake 0.07, FOV punch 4.6 (Autocannon 0.065 / 0.085 / 5.5; Sabot 0.034 / 0.034 / 3.4).
  Everything back to rest by 0.5 s, before the next round.
- **Shove on the shooter** (`augerFire.ts` `push(player)`, called from `Weapons.shootGun` where the Mattock's `mattock.push`
  is): on the ground, 2.2 m/s back along the level aim; in the air, 3.5 m/s back along the aim (half the Autocannon's: it
  nudges a jump, it is not a rocket jump). None during a dash, slide, wall run, mantle or vault (`inMove`, exported from
  `src/weapons/handling.ts`, as the slug's push uses it).
- **Muzzle** (`src/fx/recipes/muzzle.ts`, new `MuzzleKind` `'auger'` in `src/core/contracts.ts`): the harmonica brake throws
  the flash out of both sides. Build it from `MATTOCK_BLAST`'s `mattockBrake` entry (side jets) at 1.3 times its size with a
  short forward spike and a grey smoke burst; light power 24 for 0.09 s.
- **Tracer** (`TRACERS` in `muzzle.ts`, new `TracerKind`s `'auger'` and `'augerSpall'`): `auger` a fat pale-amber streak
  (width 0.045, core 8, speed 9000, length 60); `augerSpall` thin dull orange (width 0.01, speed 300, length 1.2,
  life 0.18 s).
- **Casing**: the big `'cannon'` case, out of the right-hand port.
- **Sounds: no new files.** Shot: `awl50_shot` at pitch 0.8 layered with `howitzer_shot` at volume 0.45, pitch 1.25. Level
  it by the method in the Mattock notes (`tools/scripts/mattock-audio-peak.mjs`: heard through the real mixer): within 0.5 dB
  of the Autocannon. Clank home: `harrow2_bolt_lock` at pitch 0.7. Reload: `harrow2_mag_out`, `harrow2_mag_in`, three
  `fire_select` clicks for the crank, `harrow2_bolt_slap`. Draw: `weapon_draw_heavy`. No catalog change, so no audio report
  re-render. If the owner later gives a real recording, it replaces the two shot layers.
- **Reload**: 2.6 s from empty (magazine out to the left, new one in, three strokes of the crank, bolt home); 1.87 s when a
  round is still chambered (magazine only). Draw 0.4 s, aim 0.36 s.

## 3. Mods (five)

Slots: one sight, one fore-end, one ammo, one loader. Every lock is checked with `lockWave` (`src/contracts/shop/data.ts`):
Endless Humans (contract `outpost`) gets `min(9, ceil(wave / 2))`. The Office variant: the gameplay builder checks which
contract id it runs under (`src/contracts/data.ts`, the `office` block near line 521) and the test asserts every AUGER ware
there is at or under 9 too.

| Ware | Slot | Price | Wave: Crucible / Endless Humans |
|---|---|---|---|
| **AUGER** (the gun) | | 2600 | 8 / 4 |
| Telescopic sight `augerScope` | sight | 700 | 8 / 4 |
| Bipod spades `augerBipod` | forend | 900 | 9 / 5 |
| Tungsten core `augerTungsten` | ammo | 1600 | 10 / 5 |
| Scab rounds `augerScab` | ammo | 1800 | 11 / 6 |
| Geared crank `augerCrank` | loader | 600 | 9 / 5 |

**The gun's catalogue line:** "An anti-tank rifle from a war the Council did not attend. It weighs as much as a clerk and
files fewer complaints. Whatever the round passes through is forwarded, in pieces, to whoever is standing behind it."

1. **Telescopic sight** `augerScope` (the real gun's side-mounted telescope).
   - Does: a 4x optic in place of the irons. `patch: { ads: { zoom: 0.69, time: 0.34 } }` (the ACOG's zoom, slower up).
     Shift while aiming still gives the focus zoom (3.5 s cap) as on any `ads` gun.
   - Line: "The original telescope, on its original bracket, slightly to the left of where you would like it. Four times
     closer to a decision you have already made."
   - Model: part `scope`, hides nothing but lowers the rear leaf (part `rearLeaf` folded). `ModLook`: `{ part: 'scope',
     sight, rear: null, relief, inner: 'scopeInner', eye: { socket: 'scopeEye', radius } }` as `awlAcog` / `lanceScope`.
   - Co-op row: `{ look: 'none', sees: SIGHT }`.
2. **Bipod spades** `augerBipod` (the real bipod, used).
   - Does: standing on the ground at under 1 m/s for 0.25 s **braces** the gun: the legs swing down. Braced: time between
     shots 0.7 to 0.5 s, kick and shake x0.5, FOV punch x0.6, no shove. Moving off unbraces at once. `patch: { brace: {
     interval: 0.5, kick: 0.5, shake: 0.5, fovPunch: 0.6, settle: 0.25, speed: 1 } }` (new optional `WeaponDef.brace`).
     `Weapons.ts` keeps a 0..1 brace level for the gun in hand, uses `brace.interval` for the cooldown while it is 1, scales
     `shotFeedback`, skips `push`, and sends the level to the model with `viewmodel.setCharge(level)`.
   - Line: "The legs were always there. This form authorises you to put them down. Stand still and the rifle stops arguing."
   - Model: the bipod legs (part `bipod`) swing from folded to down as `a.charge` goes 0 to 1; spade feet added (part
     `spades`, shown with the mod). Unfitted, `a.charge` is 0 and the legs stay folded.
   - Co-op row: `{ look: 'rate', sees: 'the faster rate while they stand still' }`. `net/authority.ts` `limitsOf` must take
     `row.brace?.interval` into `fastest`, or a braced guest's shots are refused as too fast.
3. **Tungsten core** `augerTungsten` (leans to the Sabot: further through, breaks less).
   - Does: wall budget 1.2 to 2.4 m, a body costs 0.4 (so 6 bodies pass and the 7th stops it), 650 to 800 on bosses and vehicles,
     damage 450 to 400, force 300 to 200 (throw 8 m/s), fragments halved (4 from a body, 5 from a wall). Tracer `'sabot'`.
     It bores a 5 cm see-through hole: `boreOf` in `gore/openings.ts` gets `case 'auger': return d.force < 250 ? BORE.auger
     : 0` with `BORE.auger = 0.025` (told by force, as the Hyper Mag is).
     `patch: { penetration: 2.4, bodyCost: 0.4, bossDamage: 800, damage: 400, force: 200, tracer: 'sabot', spall: {
     ...AUGER.spall, body: { ...count 4 }, wall: { ...count 5 } } }`.
   - Line: "A harder core for the same round. It goes further into the problem and makes less of a scene on the way out. The
     Sabot's legal team has been notified."
   - Model: part `tipTungsten`: the rounds showing at the magazine lips get a pale steel tip and a blue band.
   - Co-op row: `{ look: 'round', sees: 'the blue-white tracer, further through cover, fewer fragments at each exit' }`.
4. **Scab rounds** `augerScab` (leans to the blunt end, the slug and the Autocannon: goes through nothing, breaks more).
   - Does: a soft-nosed shot that flattens on what it hits. It stops in the first body or wall (`penetration: 0`). A wall up
     to 0.6 m thick is not passed, but its far face bursts off: 20 fragments of 36 in a 0.6 rad cone to 8 m
     (`spall.scab: 0.6`, `spall.wall: { count: 20, cone: 0.6, range: 8, damage: 36 }`). A man it kills is thrown at 15 m/s
     (`force: 380`) and bursts one time in four (`gib: 0.25`). Wave radius is unchanged. No body cone (the round does not
     come out).
   - Line: "A soft nose that flattens on arrival. The round stays on your side of the wall. The wall does not. Occupants
     are advised that cover is now a delivery method."
   - Model: part `tipScab`: a blunt grey nose with a yellow band on the rounds at the magazine lips.
   - Co-op row: `{ look: 'round', sees: 'the round stopping on cover and the wide fragment spray off the far face' }`.
5. **Geared crank** `augerCrank` (the real gun's ratchet crank, improved).
   - Does: one stroke of the crank instead of three: reload from empty 2.6 to 2.0 s. The magazine-only reload is unchanged.
     `patch: {}`, `adjust: d => ({ reloadTime: 2.0, reloadFoley: [[0.18, 'harrow2_mag_out'], [0.66, 'harrow2_mag_in'],
     [0.8, 'fire_select'], [0.9, 'harrow2_bolt_slap']], tacticalReload: { scale: 0.935, foley: d.tacticalReload!.foley } })`
     (0.935 x 2.0 = 1.87 s, so the magazine-only reload keeps its length).
   - Line: "A longer handle and a kinder ratio. One turn where the manufacturer asked for three. The manufacturer was not
     consulted, on the grounds that he is a museum."
   - Model: part `crankGeared` hides `crankStd`: a longer crank arm with a ball knob and a small gear case.
   - Co-op row: `{ look: 'none', sees: 'a geared crank: the reload gesture is shorter' }`.

Each mod also needs: its `ModId` in `src/core/gameplay.ts`; its `MODS` row and place in `MOD_ORDER` (`src/weapons/mods.ts`,
after the `mattock...` line); its shop ware (`src/contracts/shop/data.ts`); its `REMOTE_MODS` row (`src/weapons/watch.ts`); a
test in the new `src/weapons/augerMods.test.ts`; its lab row (the lab lists mods from `MOD_ORDER`; check `src/lab/order.ts`
and the panel show all five and run `src/lab/mods.test.ts`); its part on the model (model builder); a line in
`docs/notes/weapons.md`.

## 4. Co-op contract

Host-authoritative, as everywhere. Nothing new goes on the wire except one seed that the note already has a field for.

| Thing | Who decides | How the others see it |
|---|---|---|
| The round, its path, wall and body exits | each screen re-runs the shooter's ray (`Watcher.rounds`, `Combat.fireRay` under `watching`) | tracer, impacts, exit craters, `augerImpact`: drawn by the same code, nothing sent |
| Fragment cones | drawn by the same re-run ray; directions from `note.seed` | same cones, same directions on every screen |
| Damage from the round and from fragments | solo/host: `strike`. Guest shooter: hit claims (`source: 'auger'`, type `bullet` or `pellet`), host validates in `net/authority.ts` | the host's hit, sever and kill events, as any gun |
| The throw on a kill | each screen, from the hit's own `force` (`enemies/damage.ts`) | same throw everywhere, nothing sent |
| The stagger beside the path | the host (`augerWave`); for a guest's round, the host's watcher runs it | the host's daze shows on every screen |
| Brace (bipod mod) | the shooter | the others see the faster rate |

- **`REMOTE_FX`** (`src/weapons/watch.ts`): `auger: { kind: 'rounds', sees: 'the fat amber tracer through up to two bodies
  or 1.2 m of cover, the side-blast flash, the heavy impact where it stops, and a cone of fragment tracers out of every
  body and wall it leaves; the cannon case; men beside its line stagger (the host\'s)' }`.
- **`REMOTE_MODS`**: the five rows in section 3.
- **The seed.** In `Weapons.shootGun`, where `note.seed` is drawn for a cone: also draw it when `def.spall && this.ctx.coop`,
  and set `shot.spallSeed = note.seed`. In `Watcher.rounds`: `shot.spallSeed = note.seed`. Solo: 0, so `Math.random`.
- **No new `FireNote` kind.** Everything the AUGER draws is drawn inside `Combat.fireRay` (the cones and the impact live in
  `playerRay`/`flush`), so the watcher's existing `rounds` branch covers it. The one **`Watcher` branch** to add, next to the
  slug's at about line 526: `if (def.spall && this.ctx.coop?.hosting) { WATCHED.augerWaves++; augerWave(this.ctx, origin,
  res.end, this.found); }`. Add `augerWaves: 0` and `spall: 0` to `WATCHED`; `Spall.flush` bumps `WATCHED.spall` once a cone
  when `combat.watching > 0`.
- **Host checks** (`net/authority.ts`), all already satisfied, each proved by a test: fragment claims carry the main round's
  `shot` number, so they count against that shot's `max(256, pellets * 64)` (30 at most); a claim's cap is `max(CAPS.gun,
  gun.damage * DAMAGE_ROOM)` with `gun.damage` 450; `limitsOf('auger').pierces` is true (penetration over 0), so a claim
  through a wall is not doubted. To add: `brace.interval` into `fastest`.
- **Wire tables**: `src/net/world/pack.ts` has an append-only string table; append `'auger'` **at the very end**, never in
  the middle. `src/net/remote.ts` (line 33) picks the third-person prop by a pattern on the id: make `auger` take the same
  prop the Sabot and Autocannon take.
- **Matrix cases** (`tools/scripts/coop-fx-matrix.mjs`, next to the Mattock's, in that file's own helpers):
  `{ id: 'auger', weapon: 'auger', dummies: 2, fire: { pump: 800, ms: 2400 }, settle: 1200, shotAt: 120, expect: gun({
  more(s, w, ok) { ok(w.watched.spall >= 1, 'a fragment cone is drawn on the watcher', w.watched);
  ok(w.watched.augerWaves >= s.sent.fire, 'the host waves a guest\'s round', w.watched); } }) }`, and one each for
  `auger-tungsten` and `auger-scab` (`mods: [...]`), and `auger-bipod` standing still (rate only). Look at each screenshot
  pair. Then run `node tools/scripts/coop-all.mjs --port <yours>`.

## 5. Hand-off between the two builders

**Worktrees and ports.** Gameplay builder: `/home/jared/jared/op2-wt/auger`, branch `auger`, Vite port 5290. Model builder:
a second worktree `/home/jared/jared/op2-wt/auger-model`, branch `auger-model`, made from the skeleton commit, its own
`npm ci`, Vite port 5291. Checkers use 5292 and 5293. Always `OP2_NO_HMR=1`, always `--port` on `shot.mjs`/`sheet.mjs`;
restart Vite after editing `src` before a browser proof.

**Step 0, the skeleton commit (gameplay builder, first, small).** After it `npx tsc --noEmit` passes, the suite passes, and
the game runs with the AUGER on key 4 firing a plain heavy round:
- `'auger'` in `WeaponId` and the five `ModId`s (`src/core/gameplay.ts`).
- The `WEAPONS.auger` row of section 2.1 **without** `spall`, `impactFx`, the new muzzle and tracer kinds (use `'sabot'` and
  `'heavy'` for now), and the five `MODS` rows with their patches reduced to what compiles (`patch: {}` is fine).
- Every table `tsc` demands a row in: `REMOTE_FX`, `REMOTE_MODS` (`watch.ts`); `src/ui/data.ts` (`WEAPONS` info and role
  text), `src/ui/icons.ts` (a side silhouette path: long barrel, side magazine, monopod), `src/ui/hud/crosshair.ts`
  (`RETICLES`); the shop wares (`src/contracts/shop/data.ts`, gun and mods, final prices, waves and lines);
  `src/contracts/defense/data.ts` (`auger: { price: 2500, loadout: 'primary', ... }` beside the Sabot's);
  `src/pvp/types.ts`, `src/pvp/balance.ts`, `src/net/pvpWire.ts` (a tier-1 pickup like the Awl's: 110 damage, 85 rpm,
  5 rounds, no fragments in PvP); `CACHE_ORDER`; `pack.ts` (append).
- **The placeholder viewmodel**: new `src/weapons/viewmodels/models/auger.ts` with
  `export const augerDef = (kit: Kit): ViewDef => ({ ...sabotDef(kit), id: 'auger' });` and the line
  `auger: augerDef(kit),` in `buildDefs` (`models/index.ts`), after `awl`.
- Commit, tell the main agent the hash. The model builder branches from it.

**Files.**

| Gameplay builder may touch | Model builder may touch |
|---|---|
| `src/core/gameplay.ts`, `src/core/contracts.ts` | `src/weapons/viewmodels/models/auger.ts` (after step 0 it is the model builder's alone) |
| `src/weapons/data.ts`, `mods.ts`, `Weapons.ts`, `Combat.ts`, `shot.ts`, `watch.ts` | `src/weapons/viewmodels/models/auger.test.ts` (new) |
| `src/weapons/auger.ts`, `augerFire.ts`, `auger.test.ts`, `augerMods.test.ts` (new) | `src/weapons/viewmodels/poses.ts` (only to **add** one pose, `crank`, if `foregrip` does not fit the crank knob) |
| `src/weapons/viewmodels/models/index.ts` (the one registry line, in step 0 only) | `tools/scripts/auger-shots.mjs`, `auger-recoil.mjs`, `auger-reload.mjs` (new) |
| `src/enemies/damage.ts`, `src/enemies/outpost/acoustics.ts` | `docs/notes/viewmodels.md` (one new section, "Auger viewmodel", at the end of the gun sections) |
| `src/gore/wounds.ts`, `cavitation.ts`, `openings.ts`, `surface.ts` | |
| `src/fx/recipes/augerImpact.ts` (new), `src/fx/recipes/muzzle.ts`, `src/fx/index.ts` | |
| `src/net/authority.ts`, `src/net/world/pack.ts`, `src/net/remote.ts`, `src/net/pvpWire.ts` | |
| `src/contracts/shop/data.ts`, `src/contracts/defense/data.ts`, `src/progression/data.ts`, `src/pvp/*` | |
| `src/ui/data.ts`, `src/ui/icons.ts`, `src/ui/hud/crosshair.ts`, `src/world/destructionMaterials.ts` | |
| `tools/scripts/auger-live.mjs` (new), `tools/scripts/coop-fx-matrix.mjs` | |
| `docs/notes/weapons.md`, `coop.md`, `audio.md`, `docs/proposals/auger.md` (turn this plan into "what was built") | |

No file is on both lists. `models/auger.ts`: at the merge the model branch's file replaces the placeholder whole. Neither
builder touches `rig.ts`, `def.ts`, `rest.ts`, `gunstage.ts`, `kit/*` or `src/sandbox/viewmodels.ts`: none is needed (the
studio clones the model from the registry; the sandbox already fits mods through `window.__vm.fakeWeapons.fitted`). If the
model builder finds one is truly needed, stop and ask the main agent.

**What the gameplay code needs from the model** (names are a contract; the model builder may add more):

| Name | Kind | What |
|---|---|---|
| `muzzle` | socket | the brake's front face on the bore line, inside part `barrel` so it recoils with it |
| `eject` | socket | the ejection port on the **right** flank; the rig's `ejectPort()` reads it |
| `gripR`, `gripL` | sockets | the hands at rest (section 6) |
| `magHold`, `crankHold` | sockets | on parts `mag` and `crank`, for the reload hands |
| `scopeEye` | socket | middle of the telescope's back glass (part `scope`) |
| `barrel` | part | bare barrel, fluted collar and brake: slides back on a shot |
| `mag` | part | the side magazine, with rounds `r0`, `r1` showing at its lips; `tipTungsten`, `tipScab` inside it |
| `crank` (`crankStd`, `crankGeared`) | part | the cocking crank on the right flank |
| `bolt` | part | the cocking piece seen in the right-hand slot |
| `bipod`, `spades` | parts | legs folded (`a.charge` 0) to down (`a.charge` 1); spade feet |
| `scope`, `scopeInner`, `rearLeaf`, `frontPost` | parts | the telescope and the irons |
| `monopod` | part | under the butt |
| `ViewDef.mods` | | `augerScope`, `augerBipod`, `augerTungsten`, `augerScab`, `augerCrank` as in section 3 |

The clip reads: `a.sinceFire` (recoil), `a.reload` 0..1 with `a.mag <= 0` meaning "from empty" at its start, `a.mods`,
`a.charge` (brace), `a.aim`, `a.mag`/`a.magSize` (rounds showing). Timings must match the row: recoil done by 0.5 s; reload
cues at the fractions in section 2.1.

**If the FURROW bolt rifle lands first** (another thread, key 4 after the Awl): the `auger` row goes after `furrow` and
before `autocannon`, in `WEAPONS`, in `buildDefs` and in the `WeaponId` union. Conflicts will be side-by-side lines in the
same lists; keep both, FURROW first. In `pack.ts` whoever merges second appends after the other; never reorder.

## 6. Model finish line (model builder and look checker)

**The rule for this gun (owner): copy the real S-18/1000. Not "inspired by".** Shape, parts and proportions come from the
reference pack's photos and its section 2 table. No maker's name, no serial, no stamps, no logo. Where the reference says
"uncertain" (right side, crank, front sight), follow the reference's best reading and list it in the report. I did not have
a right-side photo either; nothing in this section comes from one.

**Size, in model metres** (forward is -z, left is -x, the grip at z 0, as the other key-4 guns). Scale 0.93 of the real 2.2 m:

| Part | Where (z, metres) | Numbers |
|---|---|---|
| Overall | -1.56 to +0.49 | **2.05 m** long (Autocannon 1.92, 2.20 with its long barrel; Sabot muzzle at -1.26). Tolerance 3% |
| Muzzle brake | -1.56 to -1.44 | 12 cm long, flared bell wider at the front (4.2 cm across against the barrel's 2.8), five ports a side in a row, a collar with cross holes behind it |
| Bare barrel | -1.44 to -0.68 | a plain round tube 2.8 cm across, **0.76 m of it bare**: 37% of the gun. No jacket, no fins. This long bare pole is the silhouette |
| Fluted collar | -0.74 to -0.64 | about 8 long flutes, 5 cm across, where the barrel enters the body |
| Body | -0.68 to +0.49 | **two stacked tubes**: the lower (barrel and bolt) round in front, turning into a faceted box toward the rear; the upper (recoil spring) a long tube with scalloped cuts, a latch lever at its front and a small knob mid-way. Both end in one big slab-sided rear block. 23 to 26 cm tall over both |
| Bipod mount | -0.68 to -0.59 | under the front housing; two telescoping legs with locking collars and disc feet, **folded back along the lower tube** at rest |
| Magazine | -0.29 to +0.06 | **on the LEFT**, a flat steel box sticking out sideways about 26 cm and drooping a little, its top face ribbed, sitting in a slab housing that hangs just below the body; the grip is under its rear end |
| Pistol grip | -0.06 to +0.06 | short, thick, leaning back a little, ribbed black composition; a thin stamped guard |
| Rear sight | -0.21 to -0.12 | a small leaf on the **left** of the upper line, 4.5 cm left of the bore's plane; front post on a bracket on the front housing's left top at about -0.59 |
| Monopod | +0.29 to +0.37 | one thick leg under the rear block with a gripping sleeve and a plate foot |
| Butt pad | +0.38 to +0.49 | a big padded rest sloping up and back; the flat block top is the cheek rest |
| Crank and ejection port | right flank | the crank just ahead of and above the grip (about z -0.15), the port ahead of it; the cocking piece runs in a slot |
| Telescope (mod) | about -0.30 to +0.05 | a long thin tube, objective bell in front, rubber eyecup behind, on a bracket on top and left of the centre line |

**Must exist as separate, shaped parts:** every row above, plus the two visible rounds at the magazine lips (a long brass
case with a belt, a dark bullet), the latch lever, the trigger. Hidden mod parts as listed in section 5.

**Quality bar** (CLAUDE.md, "Model quality bar"): real form, never boxes: bevelled side profiles (`Mesher.side`) and turned
bodies, chamfered edges, cut-outs (brake ports, scallops, slot). Keep every convex corner's radius at or above the bevel
(the Awl note's trap). **Three finishes:** blued black steel for the body (cold, a little blue), a brighter worn steel on
the barrel run, the fluted collar, the cocking piece and the crank, and black ribbed composition with dark leather for the
grip, the monopod sleeve and the pad. Brass only on the rounds. **No glow lines anywhere on the gun**: the real one has
none, and the owner asked for no fictionalising; this is the one departure from the house style and it is deliberate. The
telescope's reticle may be lit. Budget: at most 60,000 triangles with every part built, 40,000 drawn as issued, 22 draws;
`auger.test.ts` holds those caps, that every name in section 5's table exists, and that the clip never rolls or yaws
(`gunR.y` and `gunR.z` stay 0 through a shot and a reload, as `autocannon.test.ts` checks).

**Hands in first person.**
- Right hand on the pistol grip (`gripR`, `HANDS.grip`), finger on the trigger.
- Left hand **under the lower tube just ahead of the magazine housing**, at about z -0.40, palm up (`gripL` through the
  shared `model.support` frame, `HANDS.support`), cradling the tube and the two folded bipod legs that lie either side of
  it. Why there: the magazine fills the left side at the grip, so the hand cannot wrap the body there; the front housing is
  0.6 m out, too far to hold; under the tube ahead of the magazine is where the weight is and where an arm reaches, and it
  keeps the magazine in view. With the bipod braced (mod) the legs swing down out of the palm and the hand stays on the tube.
- Check the grips in close-up at dpr 2: no fingers through steel, thumb outside the tube, wrist not through the magazine.

**What the player must see.**
- *Hip view*: the long bare barrel running to the brake, the fluted collar, the front of both stacked tubes, the magazine
  jutting out to the left with its ribbed top, the left hand under the tube. The brake must be on screen, not clipped.
- *Aim view (irons)*: rear leaf's notch and front post on the screen's centre (pixel 720, 450 at 1440x900), the barrel
  running away to the right of the sight line, the upper tube's line beside it. Nothing blocks the centre.
- *Aim view (telescope)*: the eyepiece frames the picture; tube and bell hidden once up (`inner`).

**Motion** (no rolling, no twisting; only shoves, climbs and slides).
- *Shot* (0.7 s between shots): `barrel` slides 6 cm back into the front housing within 0.02 s, holds to 0.08 s, runs home
  by 0.30 s with a small overshoot; `bolt` runs back and forward in its slot over 0.04 to 0.26 s; the case leaves at 0.08 s;
  the whole gun goes 4 cm back into the shoulder and the muzzle climbs 0.08 rad, home by 0.5 s. The rig's `RecoilSpec`:
  about back 0.2, lift 0.02, pitch 0.09, roll 0, yaw 0, omega 24, zeta 0.5.
- *Reload from empty* (2.6 s; fractions of it): 0 to 0.12 the muzzle tips up 0.12 rad and the gun shifts a little right, the
  left hand goes to `magHold`; 0.12 to 0.30 the magazine is pulled straight out to the left and down out of view (sound at
  0.14); 0.30 to 0.55 a full one comes up and slides in from the left, seating at 0.54 (sound at 0.52); 0.55 to 0.62 the
  left hand returns under the tube and the right hand goes up to `crankHold`; three strokes of the crank at 0.64 to 0.70,
  0.72 to 0.78 and 0.80 to 0.86, the cocking piece coming back a third each stroke (clicks at 0.66, 0.74, 0.82); 0.88 to
  0.93 the bolt is let go and runs home, the barrel nudging forward (slap at 0.90); by 1.0 the right hand is back on the grip.
- *Magazine-only reload* (1.87 s): the first three steps stretched over 0 to 0.8, then settle; no crank. Sounds at 0.19, 0.72.
- *Geared crank*: one stroke at 0.74 to 0.84 of a 2.0 s reload (click at 0.8, slap at 0.9); magazine out 0.18, in 0.66.
- *Draw* (0.4 s): up from low right, muzzle last, straight.
- *Brace*: legs swing down over the 0.25 s that `a.charge` takes to rise.

**The fixed views, one contact sheet.** `tools/scripts/auger-shots.mjs` (new; pattern: `tools/scripts/awl-mods-shots.mjs`
for the sandbox and its `fakeWeapons.fitted`, `tools/scripts/flail-box-shots.mjs` for the studio through `GunStage`) writes
ten stills into `tools/out/auger-model/pass<N>/` and tiles them into `sheet.png` (2 rows of 5, each 1440x900 at dpr 2 shrunk
to 720 wide):

```sh
# 1. hip, 2. aim (irons), 9. reload mid-frame (magazine half out, from empty at 0.22)
OP2_NO_HMR=1 npx vite --port 5291 --strictPort &
node tools/shot.mjs --port 5291 --dpr 2 --w 1440 --h 900 --wait 0 \
  --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=auger" \
  --script tools/scripts/auger-shots.mjs --out tools/out/auger-model/pass1/sheet.png
# inside the script: __vm.rig.setAim(1); __vm.step(0.5) for the aim view; __vm.rig.reload(2.6); __vm.step(0.57) for the reload
# 3. left side, 4. right side, 5. top, 6. three-quarter front, 7. muzzle close-up, 8. magazine close-up: the same page with
#    view=inspect, driven by __vm.show('auger') and __vm.aim(yaw, pitch, dist, fx, fy, fz):
#    left  aim(90, 0, 2.6, 0, 0.05, -0.53)     right aim(-90, 0, 2.6, 0, 0.05, -0.53)    top aim(90, 89, 2.6, 0, 0, -0.53)
#    3/4   aim(150, 12, 2.2, 0, 0.05, -0.6)    muzzle aim(120, 8, 0.45, 0, 0.02, -1.5)   magazine aim(60, 20, 0.6, -0.12, 0, -0.12)
#    (if a yaw shows the wrong flank, flip its sign: the magazine must be in "left" and the crank in "right")
# 10. shop studio: GunStage as flail-box-shots.mjs does, side view (yaw PI/2, pitch 0, zoom 1.5)
```

Motion sheets and the videos the owner sees:

```sh
node tools/sheet.mjs --port 5291 --url "/?sandbox=viewmodels&engine=1&weapon=auger" --eval "window.__vm.rig.fire(1)" \
  --frames 36 --every 16 --w 1440 --h 900 --out tools/out/auger-model/pass1/recoil.png
node tools/sheet.mjs --port 5291 --url "/?sandbox=viewmodels&engine=1&weapon=auger&mag=0" --eval "window.__vm.rig.reload(2.6)" \
  --frames 170 --every 16 --pick 24 --w 1440 --h 900 --video tools/out/review/auger/reload.mp4 \
  --out tools/out/auger-model/pass1/reload.png
```

**Checklist the look checker grades** (pass or fail, each with the tile it was judged on): length 2.05 m within 3%; bare
barrel at least 35% of the length; two stacked tubes read from the side; magazine on the left, ribbed, jutting sideways;
crank and port on the right; bipod, monopod and slanted pad present; brake flared with five ports a side; hands as above
with no clipping; irons on the pixel; reload steps in order with the right hand doing the crank; no roll or yaw; three
finishes, no glow, no markings; shop studio shows the whole gun unclipped; triangle and draw caps met; each of the five
mods' parts shows when fitted, in first person and in the studio.

**At most 3 refine passes.** After the third, stop, keep the best, list what is still wrong. Progress notes as you go in
`tools/out/auger-model/PROGRESS.md`. Our tools only for pictures. Same error three times, or 20 minutes with no progress:
write `STUCK: <why>` there and finish with a report.

## 7. Gameplay finish line (gameplay builder and code checker)

**Measured on the Test Range** with one new script, `tools/scripts/auger-live.mjs` (pattern: `tools/scripts/mattock-slug.mjs`:
Troopers placed with `lab.spawner.place(..., 'off')`, the gun given and fitted through `ctx.weapons`, `enemies.knockdown`
wrapped to count; scene picked by `AUGER_SCENE`; each scene the mean of 5 shots; it prints one JSON line a scene):

| Scene | Set-up | Must measure |
|---|---|---|
| `file` | 5 Troopers 0.9 m apart from 10 m, shot at the first one's chest | the round strikes exactly 3; the first 3 die; damage dealt 450 / 366 / 281 within 2%; men 4 and 5 take fragments only |
| `crack` | bystanders 0.8 m and 1.6 m beside the file | 0.8 m: dazed 0.6 s; 1.6 m: untouched; **knockdowns: 0** |
| `spall` | one man at 10 m, four Troopers in a fan 2 m behind him, one at 6 m behind | 8 fragments fired; 3 to 6 land on the fan; each 15 to 30 damage; the 6 m man untouched |
| `wall` | the range's middle-lane wall (`SLUG_WALL` set-up), three men 1.5 m behind it, 1 m apart | the round passes if the wall is 1.2 m of concrete or less; at least 2 of 3 men hit by fragments; the Sabot in the same scene hits only the man in line; through a wall too thick, nothing |
| `limb` | one Trooper, shot in the forearm, the thigh, the head | the limb is severed every time; the head shot kills |
| `armour` | a plated enemy (Riot, or a Trooper with a chest plate), shot on the plate | plate gone in one round, full damage taken, he dies |
| `throw` | one Trooper killed at 10 m and at 40 m | peak speed 11 to 13 m/s at both; lands 5 to 9 m back |
| `shove` | the shooter standing, running, and in the air | ground 2.2 m/s (within 0.3) back; air 3.5 (within 0.4); standing still moves under 0.5 m in all; none in a dash |
| `rate` | trigger pumped as fast as it goes; reload from empty; reload with one left | 10 rounds in 6.3 s (within 0.1); 2.6 s; 1.87 s |
| `boss` | a Juggernaut; a vehicle from the lab's spawn list | 650 a hit on each |
| `crowd` | the 28-husk block of `tools/scripts/mattock-crowd.mjs` at 8 m | kills a shot: 3 to 5 (the Mattock's wall does 8 to 9, so the AUGER is not a crowd gun); the pull's own work under 6 ms and the slowest frame in the next second under 30 ms on this machine |
| mods | each mod fitted, the scene it changes | Tungsten: 7 struck in a file of 9, wall 2.4 m, 4 fragments; Scab: no pass, 20 fragments off the far face of a 0.5 m wall, none off a 0.8 m wall, throw 14 to 16 m/s; Bipod: 0.5 s between shots only while still; Crank: 2.0 s; Scope: 4x |

**Tests** (Vitest, next to the code; `src/weapons/mattock.test.ts`, `awl.test.ts`, `mgl-awl50.test.ts` and
`wishlist-key4.test.ts` are the patterns; `src/weapons/testkit.ts` is the kit):
- `src/weapons/auger.test.ts`: the row (no spread, slot 4, order sabot, awl, auger, autocannon in `WEAPON_ORDER`, semi);
  the budget (2 bodies pass, the third stops; 1.2 m of wall; damage kept at each); a cone is thrown at a body exit and a
  wall exit and never from a fragment; at most 3 cones and 30 fragments a shot; the frame cap; fragments are `'pellet'`,
  skip the body they came out of, stop at `range`; the same seed gives the same directions; under `combat.watching`
  nothing is struck; the wave dazes inside 1.2 m and never calls `knockdown`; `augerThrow` (300 gives 12, clamped 6..16);
  the limb rule; the shove's three cases; no cone and no wave from any other gun (the Sabot's row has no `spall`).
- `src/weapons/augerMods.test.ts`: each mod's numbers; ammo mods exclude each other; every AUGER ware's lock: `lockWave(
  'outpost', wave) <= 9` (and the Office variant's contract); the shop has a line for each; `REMOTE_MODS` has each.
- `src/net/authority.test.ts`: a guest's 30 fragment claims on one shot pass; a braced shot 0.5 s after the last passes; one
  0.3 s after is refused.
- `src/weapons/watch.test.ts`: a watched AUGER shot draws its cones (`WATCHED.spall`) and, hosting, waves.
- Gore tables: `cavityOf('bullet', 'auger')` is 1.9; `boreOf` is 0 for the base round and `BORE.auger` under force 250.
- Whole suite (`npx vitest run --testTimeout=60000`), `npx tsc --noEmit`, `npm run build`.
- **Single player must not change for other guns**: `node tools/solo-parity.mjs --old <port> --new <port>` against
  `origin/dev`, because `Combat.playerRay` and `fireRay` are touched.

**Co-op proofs**: the matrix cases of section 4 (look at each pair), then `node tools/scripts/coop-all.mjs --port 5290`.

**Videos the main agent shows the owner** (all into `tools/out/review/auger/`; delete the folder after the verdict):

```sh
# the skewer and the fragments behind it (and a 4x slow copy)
AUGER_SCENE=file node tools/sheet.mjs --port 5290 --url "/?map=range&dev=1" --script tools/scripts/auger-live.mjs \
  --frames 150 --every 16 --pick 12 --w 1440 --h 900 --video tools/out/review/auger/file.mp4 --out tools/out/review/auger/file.png
AUGER_SCENE=file node tools/sheet.mjs ... --slow 4 --video tools/out/review/auger/file-slow.mp4 --out tools/out/review/auger/file-slow.png
# through the wall: seen from behind the wall (the script moves a free camera there when AUGER_VIEW=behind)
AUGER_SCENE=wall AUGER_VIEW=behind node tools/sheet.mjs ... --video tools/out/review/auger/wall.mp4 --out tools/out/review/auger/wall.png
# the limb and the throw
AUGER_SCENE=limb node tools/sheet.mjs ... --slow 4 --video tools/out/review/auger/limb.mp4 --out tools/out/review/auger/limb.png
# the shot with its sound, real time. tools/clip.mjs is on the main checkout's dev (5ed0cab7), not on this branch:
# run it from there against this worktree's Vite; read its script's header for how it picks the gun.
CLIP_DO=fire node /home/jared/jared/overpowered2/tools/clip.mjs --port 5290 --url "/?map=range" \
  --script /home/jared/jared/overpowered2/tools/scripts/clip-range.mjs --seconds 4 --w 1440 --h 900 --dpr 2 \
  --out tools/out/review/auger/shot-sound.mp4
```
Plus the model's `reload.mp4` (section 6) and, after the merge, one first-person clip of three shots and a reload on the range.

Progress notes as you go in `tools/out/auger/PROGRESS.md`. The stuck rule is the same as the model builder's.

## 8. Do not, and risks

**Do not:**
- Add spread to the AUGER or to any bullet gun; touch any shotgun's spread; change the Sabot's, Awl's, Autocannon's or
  Mattock's rows, mods, wounds or numbers. If a shared function must change shape (`fireRay`, `fillShot`, `exitWall`), every
  other gun's result must be the same: `solo-parity` proves it.
- Give the AUGER a knock-flat, the bowling, the slug's bore, or a swell at or over the slug's. No explosion, no blast
  radius, no fire, no burning fragments. Do not use `Combat.explode` or `ShotSpec.burst` for the fragments.
- Add sprint, sway or mid-fight mod swapping. Mods are fitted in the shop.
- Put any marking, maker's name, logo or serial on the model. No glow lines on it.
- Add audio files or catalog ids. No voice generation.
- Reorder `pack.ts` or any wire table; only append.
- Touch port 5173, `git add -A`, anything under `public/audio/music/`, or the other builder's files. Do not push.
- Use `performance.now()` or `setTimeout` in gameplay; clocks come from `ctx.time` (`playerDt` for the gun).
- Let a time estimate in this file hurry a check.

**Risks:**
- *Fragment cost.* Worst case 30 extra rays a shot, each a world ray and an enemy ray. Caps: 3 cones a shot, 60 fragment
  rays a frame for all players (past it a cone draws its sparks and no rays). The `crowd` scene's frame number is the check.
- *Hot path allocation.* `Spall`'s list, spec, `StruckList`, vectors and the `SeededRandom` are made once. No closures, no
  array literals inside `note` or `flush`. A test counts nothing; the reviewer reads the diff for `new` and `[]`.
- *The ray stack.* Fragment rays must run one level down (`rayDepth` still `depth + 1`), or they overwrite the main round's
  result that `Weapons.shootGun` reads after (`res.end`, `emitWorldImpact`). A test fires through a body and checks `res.end`
  is still the main round's stop.
- *Fragments striking the body they left*, or the shooter's own corpse budget: the `StruckList` skip and `skipCorpses`.
- *Co-op bandwidth.* Nothing new is sent but hit claims: a guest's worst shot is 3 round hits and up to 30 fragment claims,
  1.4 times a second. The Mattock already sends 40 a pull. Check the claim rate in the `auger` matrix case's log.
- *Seed drift.* A watcher's cones match only if both screens note the same exits in the same order; a body that moved on
  one screen shifts them. It is cosmetic (damage is the host's), so accept it and say so in `docs/notes/coop.md`.
- *Guests and the daze.* The host throws the wave for a guest from the watcher's copy of the ray, which can end a little
  differently from the guest's. Same as the slug today.
- *`armorPiercing` on bosses.* The Sabot's tear-off rule strips a boss plate a hit. `bossDamage` 650 at 0.7 s keeps it under
  the Sabot there; the `boss` scene checks a Juggernaut takes no fewer AUGER rounds than Sabot darts.
- *The brace and the host's rate check*: without the `limitsOf` change a braced guest loses shots. There is a test for it.
- *The long model in the studio and the view.* 2.05 m is the longest gun; the studio fits by measured size, but check the
  shop still shows the whole gun, and that the butt does not cut into the camera at the hip.
- *The reference is thin on the right side.* The crank, port and front sight are inferred. If the owner has a photo, the
  model builder's third pass is where it goes.
- *Scab rounds read as explosive.* If the owner feels they break the "no explosives" line, drop that one mod; nothing else
  depends on it.

## 9. Build order

**Gameplay builder** (each step ends in a commit on `auger` and the named check).
0. Skeleton (section 5). Check: `tsc`, whole suite, the gun fires on the range. Report the hash.
1. `auger.ts` numbers and pure functions with `auger.test.ts` for them. Check: the test file.
2. The row in full; budget, armour, boss damage; gore tables (`BITES`, `CAVITY`, armour crater); the throw in `damage.ts`.
   Check: tests; `file`, `limb`, `armour`, `throw`, `boss` scenes.
3. Spall: `SpallSpec`, `Spall` in `augerFire.ts`, the three hooks in `Combat.playerRay`, `flush` in `fireRay`, tracer kinds.
   Check: tests; `spall`, `wall`, `crowd` scenes; `solo-parity`.
4. The crack, the shove, `augerImpact`, the muzzle kind, the sounds and the clank; breakables and hearing lists.
   Check: `crack`, `shove`, `rate` scenes; heard level against the Autocannon.
5. Mods: the five rows, `brace` in `Weapons.ts` and `limitsOf`, Scab's far-face probe, Tungsten's bore.
   Check: `augerMods.test.ts`; the mods scene; every lock with `lockWave`.
6. Co-op: the seed, the watcher branch, `WATCHED`, matrix cases. Check: the matrix pairs by eye; `coop-all.mjs`.
7. Notes (`weapons.md`, `coop.md` "Weapons on other screens", `audio.md` for the reused ids) and this file rewritten as
   what was built, with the measured numbers. Check: whole suite, `tsc`, `npm run build`.
8. After the model merges: the range videos; hand to the code checker with this file and the diff.

**Model builder** (on `auger-model`, from the skeleton commit; each step ends in a commit and a sheet).
1. Read the reference pack and look at every photo. Block the whole gun at the section 6 sizes with all named parts and
   sockets, plain finishes. Check: `auger.test.ts` (names, caps, no roll); the ten-view sheet (pass 1).
2. Hands, hip pose, irons on the pixel; recoil clip. Check: hip, aim and hand close-ups; `recoil.png`.
3. Reload (empty, magazine-only, geared), draw, brace. Check: `reload.png` and the video; timings against section 2.1.
4. Detail and finishes; the five mods' parts; the shop studio. Check: the ten-view sheet with each mod (pass 2).
5. One more pass on what the sheet shows wrong (pass 3 at most), `docs/notes/viewmodels.md`, final sheet and videos.
   Hand to the look checker with this file's section 6 and the sheets.

**Merge** (main agent): `auger-model` into `auger` (only `models/auger.ts`, its test, the scripts, `poses.ts` if touched and
`viewmodels.md` differ); whole suite, `tsc`, build; the gameplay builder's step 8; the checkers; the main agent looks; the
owner plays it. Not pushed until the owner says so.
