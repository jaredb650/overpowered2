# Enemies, AI, waves, bosses

`src/enemies/`. `createEnemies(ctx)` and `createWaves(ctx)` come from `index.ts`. Sandbox: `/?sandbox=arena`.

The human faction of the Outpost contract lives in `src/enemies/outpost/`, with its own notes in `docs/notes/outpost.md`.

## Public API

`ctx.enemies` (`EnemySystem`, concrete class `EnemyManager`):

```ts
ctx.enemies.alive;                                  // readonly EnemyInstance[]
ctx.enemies.remaining;                              // alive plus queued in this wave
ctx.enemies.spawn('husk', position);                // null at the cap of 48
ctx.enemies.raycast(origin, dir, maxDist);          // from a ring of 16 hits: do not keep one past the frame
ctx.enemies.raycastAll(origin, dir, maxDist, limit);
ctx.enemies.query(center, radius, out);
ctx.enemies.applyDamage(enemy, damage);             // the only way damage reaches an enemy
ctx.enemies.killAll(source);
```

`ctx.waves` (`WaveSystem`): `wave`, `phase`, `nextWaveIn`, `start()`. `Waves.jumpTo(n)` skips to a wave, for tests.

Events out: `enemy:spawned`, `enemy:hit`, `enemy:killed`, `enemy:severed`, `wave:start`, `wave:clear`. There is one kill path,
`DamageModel.kill`, and it picks one death: gib, slice, headshot, crash, boss death or ragdoll.

**Blast rings.** `blast.ts`, one table for every contract, read through `d.reach` and `d.blastKind`. How far out a body stood picks the ring, and how much of its health the blast took shapes the roll inside it.

| Ring | Grenade, share of radius | What happens |
|---|---|---|
| Fireball | under 0.22 | Gib, if the blast kills it |
| Maim | 0.22 to 0.62 | One roll per body: waist, head, limbs, arm and leg, arm, burn, flesh. Usually fatal or nearly so |
| Toss | 0.62 to 1 | Thrown, limb, scorch, dazed. Capped at 55% of max health, so a healthy body lives and gets up |

The Lance's plasma burst (`plasmaBurst`, a ball's splash or one link of a beam's chain) has a row in `BLAST.rings` with no fireball at all, `[0, 0.62]`: it never gibs, and a body it kills is rolled on the ring that maims. It is the one change the Lance made here, a table row, and every other kind's row is as it was.

Machines roll `parts` and `sparks`, and nothing else. Bosses skip the rings. Each outcome rolled in a blast divides its own weight by 1 plus `repeat`, so a crowd cannot all go one way. `BLAST.cuts` caps limbs per blast at 12, because each costs 3 to 5 ms of mesh cutting in one frame. A kill from a shotgun pellet of 100 N·s or more in the trunk tears the waist 35% of the time.

Over 100 simulated blasts on a crowd of 12, 1200 bodies: thrown 14%, burn 9%, scorch 9%, flesh 9%, head 8%, arm and leg 8%, arm 8%, dazed 8%, limb 7%, gib 7%, limbs 7%, waist 5%. No blast had under 6 kinds or over 4 of one kind.

Reads from other systems: `world.nav`, `world.objects` (`hazardAt`, `padAt`, `setReactorState`), `gore`, `combat`, `characters`,
`progression.isActive('ghost')`. No change to `src/core/gameplay.ts` was needed.

## How it fits together

| File | Job |
|---|---|
| `data.ts` | The cast. One row per enemy: stats, voice, footfall, plates, behaviours, attacks. `waveScale` |
| `brain.ts` | Utility AI. Behaviours own the legs, attacks own the hands, and they run side by side |
| `behaviours.ts`, `roles.ts`, `attacks.ts` | The parts a row is built from. `roles.ts` is what only one enemy does |
| `bosses.ts` | Juggernaut and Titan: phases, damage rules, deaths. Same brain, plus a `BossController` |
| `damage.ts` | Order of a hit: ward, shield, tank, region, plate, boss filter, health, limb pool. Riot shields follow `src/enemies/shieldRules.ts` (see "Riot shield rules" below): stopped hits never spend `armL` or reduce HP; short-memory strain shatters the shield into shards leaving full HP and both arms intact. A piercing round deletes the plate covering the spot it hit; a shaped charge on the body strips every plate (`armour_crunch`), or only the nearest one on a boss. The Piledriver spends plates at double (`PILEDRIVER_SHRED`). Every other round meets a plate by its class (`armourHit`, `classOf`), one rule in every mode since 2026-11-13: light (SMG, Rivet, Trommel, anything under `HEAVY_ROUND`) is stopped and wears the plate by half its damage (`LIGHT_WEAR`); medium (`armour: 'medium'` on the Harrow and the Judge) is stopped and wrecks the plate; heavy wears it by the round and half of what it would have done gets through. A shotgun's pellets are counted per blast on each plate: the first is light and glances off, the second is medium, the rest find the plate gone. Bosses and blasts keep the old soak. The Brute's plates were halved to keep the SMG's count against them. In The Crucible, Gunners and Rocketeers wear their helmet as the HELMET plate from wave `helmetsFrom` on (Custom Crucible rules, default 8, 0 never; `CRUCIBLE_HELMETS` in `EnemyManager.ts`). Troopers never do Every hit that meets armour reports `DamageResult.armour`: `stopped`, `through` or `broken`, which picks the marker and the 2D sound A head kill typed `'melee'` (key 5's clubs, the only hits on an enemy of that type) ragdolls the body limp with its head on, instead of `gore.headshot`: a club does not burst heads |
| `shieldRules.ts` | Single source of truth for riot shield rules (`SHIELD_TUNING` and `SHIELD_WEAPON_RULES` covering every `WeaponId` plus per-mod overrides) |
| `reactions.ts` | What a hit that does not kill does to a body: flinch, stagger, fall or thrown |
| `movement.ts` | Flow field steering, separation, ground following, jump links, pads |
| `contact.ts` | The player running into a body |
| `director.ts` | Attack tokens and gaps, ray budget, squads, barks |
| `spawner.ts`, `waves.ts` | Entrances, composition tables, the queue |
| `armor.ts`, `telegraph.ts` | Plate meshes and debris (including 6-shard riot shield shatters and Gaff-pinned shields on `B.chest`), every warning visual. A plate with `worn` (the soldiers' `HELMET`) uses the baked prop his archetype mounts on that socket as its mesh instead of a slab, so the debris throws his real helmet and leaves a bare head; `fitPlates` puts it back on his head at body scale on respawn, and a body without the prop falls back to the slab |

## Riot shield rules

Riot shields (`src/enemies/shieldRules.ts`, `src/enemies/damage.ts`, `src/enemies/armor.ts`) are deliberate tactical obstacles, never bullet sponges:

- **Zero arm/health bleed on stopped hits:** Damage stopped by an active frontal shield (`facing <= -0.35`, excluding `armR`/`forearmR`/`handR`/shins/feet) never spends the left-arm limb pool, never severs `armL`, and never reduces health. Real bare-arm hits (flanks/behind/post-shatter) still sever `armL` and drop the shield via `updateMaim`.
- **Short-memory strain (`SHIELD_TUNING`):** Threshold `100`, linear drain `1.25 s` (`80/s`). Spread-out fire always drains back to `0`; only sustained bursts from strain-capable weapons cross the threshold.
- **Shatter:** Bursts into 6 curved jagged shards (`PlateDebris.shatterShield`), sparks, ring, `riot_shield_break` sound, `breakShield` left-arm animation, `e.shield = false`, `e.face = 'move'`, and `shieldDown` squad chatter. The soldier keeps full health and both arms.
- **Co-op authority:** Host resolves strain, Bodkin's 20% pierce roll (`bodkinPierceChance = 0.20`), shatter (`shieldBreak`), and Gaff chest-pinning (`shieldPin`); `HitClaim` whitelists `shieldMode` (`SHIELD_MODES`).

| Class | Weapons & modes | Behaviour |
|---|---|---|
| **Nothing** | `smg`, `gimlet`, `harrow`, `rivet`, `shear`, `tacker`, `sprig`, `autoraffica`, plain `awl`, `furrow`, `stakegun`, `judge` (base; `mods` hook reserved for future `.500`), `metalstorm` @ 600 rpm, tap/half `lance` (`lanceTap`), Mattock rubber/flash loads, `knife`, `crowbar`, `shovel`, `baton` | Stopped, 0 strain, never breaks |
| **Bypass** | `kiln` (flamethrower) | Ignores shield and sets him on fire as before |
| **Pierce** | `auger`, `sabot`, `autocannon`, `awl` + `awl50`, every `*Ap` / `*Api` ammo mod (`load: 'ap' | 'api'` or `armorPiercing`) | Goes through shield into the man; shield stays intact |
| **Pierce chance** | `bodkin` (hyper-velocity flechettes) | 0 strain; `20%` per-round chance to pierce (host-rolled); shield stays intact |
| **Strain** | `ultramag` (`49`/shot, ~4 quick shots), `shotgun` (`11.6`/pellet, ~3 close blasts), `thresher` (`12`/pellet, ~3 close blasts), `deuce` (`6.2`/pellet, ~3 close blasts), `billhook` (`8.5`/pellet, ~3 close blasts), `billhook` + `billhookSlug` (`74`/slug, 2 quick slugs, breaking slug stopped), `mattock` (`2.4`/pellet, ~3 close blasts; flechette scaled `1/3.5`), `piledriver` (`33`/shot, 4 quick shots), `buzzsaw` / Trommel (`12`/hit, <1 s spun up), `metalstorm` fast modes (`msFast` 3.6K/60K/1M, `5.5`/hit) | Short-memory burst shatters shield; breaking round/blast is stopped |
| **Flail streak** | `flail` | Explicit `50` uninterrupted shield hits (`flailMaxGapSeconds = 0.25`); any pause or `weapon:reload` resets count to `0` |
| **Shatter (1 hit, stopped)** | `deuce` Quad (`quadBlast`), `mattock` Flechette + Pound (`poundFlechette`) | Shatters shield in 1 hit; blast absorbed by shield |
| **Shatter (1 hit, pass-through)** | `mattock` + `mattockSlug`, full-charge `lance` beam/giant ball (`lanceFull`), direct `rocket` / `quiver` / `howitzer` / `mgl` / `satchel` on shield / 40mm / 20mm (`directBlast`) | Shatters shield in 1 hit and damages the man behind. Splash explosions (`reach !== undefined`, nukes, airstrikes, rocket splash) NEVER shatter or strain shields |
| **Stance break** | Kicks, `autoclave` (Bellows), 3 `sword` swings within `1.5 s` | Slams shield open (`shieldBroken`) and staggers; zero arm damage, zero strain |
| **Gaff pin** | `gaff` harpoon | Pierces without shattering, kills non-boss shielded soldier, pins shield + barbed harpoon spear onto `B.chest` (`gaff_pinned_shield`) riding the ragdoll |

Maimed states have no special cases. They are behaviours and attacks whose score or `requires` reads `e.maim`, so a lost limb
changes what is available on the next think.

## Decisions worth knowing

- **Sight and reaction time.** The director shares eight sight checks per frame in round-robin order. Enemies
  within 12 m, attacking or under pressure can look again after 0.13 s. Others within 32 m use 0.25 s. Beyond
  that, distant enemies check less often. Co-op targeting owns sight to the selected player.
- **Movement and attacks.** A dodge checks both floor and clearance. One flanker can circle while a squadmate
  has eyes on the same player. Losing sight leaves the flanker heading for the last waypoint. A forced state
  can interrupt a committed move. Attack selection considers only free slots, with the same limits and delays
  between attacks. A regular melee attack needs sight to start and a clear path at impact for each target.
- **Contact deals no damage.** Every hit the player takes is a telegraphed attack. A running player shoulders light bodies
  aside and staggers them, and at a sprint knocks them off their feet along the run, and they get up again: the body check
  (`checkStrength`, `DamageModel.bodyCheck`). Its strength is how fast the player closes on the body, from nothing at
  `CHECK_FROM` (9.5 m/s) to all of it at `CHECK_FULL` (13), plus up to `CHECK_SLIDE` (0.4) on a slide, all of it from
  `CHECK_FROM` closing down, all times `1 - mass`; from `CHECK_MIN` (0.3) it goes over. So a 12.5 m/s run knocks a light body
  down when it lands within about 0.43 m of the body's middle, a 10 m/s slide within about 0.65 m, a Riot goes over at a
  sprint and a Brute never does. A slide past a body, or a body walking into a slide from the side, is not a sweep. It keeps
  at most `CHECK_CARRY` (3.5 m/s) of the shove, is tipped over along the run at 1.8 to 2.8 m/s, and lands 1.0 to 2.5 m on. A
  slide takes the legs: they go on with the player, and the body goes over backwards. If gore has no room for it, it staggers
  as before, and a fall it already had coming still comes. Bosses and machines are staggered as before. `?knock=0` puts back
  the stagger alone.
  Middling ones (Riot, Burner) cancel the inward part of the player's motion in a bump, and can be leaned
  through. A player standing in a body is bumped out. `player.push` cancels a slide, dash or wall run, so a bump is only used on feet
  or in free flight, and those moves pass through light bodies. It also lifts the player off the floor, so called every frame it
  stacks into a throw: it is one bump, `NUDGE_GAP` apart, shared by all bodies.
- **Brutes, Juggernauts and Titans are solid** (`mass` of `SOLID_MASS` or more). Enemies are points on the nav graph and the
  player's capsule only sees the world, so `contact.ts` works on `player.velocity` and never on position: it removes what would
  carry the player in during the next frame, keeps the sideways part so a glancing run slides round, and walks any overlap back
  out. The move itself stays with the player's own sweep, so nothing can be pushed through a wall, and no height is added, so
  nothing can be thrown. It looks a frame ahead, or a dash at 20 fps steps most of the way through a Brute. Dash and wall run write
  their own velocity every tick, so those two are ended with `player.push`. A slide is stopped like a run. `slideRound` gives back
  the part of the keys that runs along the body, because `groundGrip` scrubs anything off the keys, and at 60 fps a run stuck fast
  to a round body. The player's own sweep does this for walls.
- **Nothing traps the player.** Deeper than `WEDGE_DEPTH` for `WEDGE_SECONDS`, which only a body and a wall closing together can
  do, solid bodies let go for `WEDGE_RELEASE`. Keep `WEDGE_DEPTH` above what holding a key can reach at low frame rates, or leaning
  on a Brute reads as wedged and the player walks through it. With `groundGrip` at 240 m/s² that is about 0.09 m at 30 fps and 0.14 m
  at 20 fps, at the present `OUT_RATE`.
- **Pads throw enemies with the pad's real velocity**, the arc the map was tuned for. Gravity is the same -28. An enemy that
  misses the pad's radius at the link's start leaps for the far end instead.
- **Stranded enemies come back as reinforcements.** A body in flow mode with no route gain of `PATH_GAIN` for `STRANDED_BLIND`
  seconds without sight, or `STRANDED_SIGHTED` with it for melee, re-enters through a spawn point if it also stayed put, or if it
  is more than `STRAGGLER_PATH` behind. Route gain alone is not enough: a player moving away lengthens the route of a body
  walking straight at them. Ranged enemies with sight, anything not in flow mode, and crawlers are exempt. `enemies.rescues` counts these.
- **Movement checks the whole step.** Walkers slide along walls. A leap sweeps through its final correction to the
  landing spot, and a collision cancels the target. The leading end of the capsule checks ceilings and floors in flight.
  Indoor drops start beneath the local ceiling. A body below `FELL_OUT_Y` with no ground in reach still gets rescued.
- **Animation uses the same world colliders.** `characters/animation/poseCollision.ts` checks the torso and bends the
  limbs along nearby surfaces, down a wall no further than the floor; a lying man's legs go along it at 5 rad/s at most. Before a ragdoll starts a get-up clip, `characters/bodyCollision.ts` checks for a floor,
  room to stand and a clear path from the hips. If the space is blocked the body stays on physics and retries every 0.25 s.
- **A tank the player did not set off is small** (`STRAY_TANK_*`). A chain of full tanks at the player's feet was a one-frame
  death for a kill they had no part in.
- **Bosses ignore hazards**, and an enemy in the air is above them. Lava and crushers kill through `DamageModel.kill` with the
  hazard as `source`, so progression's environment bonus applies. Electric floors jolt in 0.3 s ticks.
- **Body removal comes before a death's last act** in `updateDying`, so an exception in that blast cannot replay every frame.

## Hit reactions

One rule, in `reactions.ts`: `power = (force / body mass + damage / health) x region`, added to `Enemy.shock`, which fades at 1.3/s. Chance rises either side of each threshold, so sustained fire topples what one round would not. A blast ignores region. `DamageModel.respond` carries the answer out.

| Level | What happens |
|---|---|
| Flinch | Every hit shows, from the first round (the gore update's R1, below): the trunk twists with the struck shoulder and drops it, a struck arm is thrown back, a struck leg gives at the knee, sized by the weapon with a floor (`flinchSize` in `damage.ts`), and a cry. A drone's and a skitter's keep the size they had before stage 3 |
| Stagger | `e.reel` carries the body the way it was hit, the feet step after it, a hand goes to the wound or up to the face. No thinking while `e.stagger` lasts. At strength 0.35 or more (`STAND_FROM`), where the player can see it (full detail, in view, within 20 m, on the ground on two legs), gore takes the body on the same frame and it catches its balance on its muscles or does not (`stumble.budget`, `gore/stand.ts`): `e.downed` for up to 2.5 s, then handed back standing with 0.2 s of stagger, or down as from any knockdown. A further round costs it `amount / maxHealth` of its budget, a head hit `HEAD_COST`. Refused, or with `?stand=0`, the stagger is the animation's |
| Fall | A stagger, and where the player can see it (full detail, in view, within 20 m) gore takes the body on the same frame and it loses its balance on its muscles (`stumble`, at most 0.16 to 0.42 s plus 0.35); anywhere else, or with gore full or `?stand=0`, 0.16 to 0.42 s later `gore.knockdown`, so it visibly fails to catch itself |
| Felled | `gore.knockdown` at once, with no steps to catch itself: a head hit it lives through, cooldown or not, or a hard hit on its way up |
| Thrown | `gore.knockdown` at once, for a blast, and the blast does the throwing |

**How a hit shows (gore update R1, 2026-11-19; `?flinch=0` or the dev panel's "Hits: every hit shows" for the nod it replaces).**
Before, a hit that did not stagger leaned the chest 3 to 10 degrees straight away from the gun for a third of a second, and a
struck arm moved 1.5 degrees: from behind the gun, nothing. Now `HumanoidAnimator.flinch(bone, dir, size, point)` is given where
the round landed and moves the body sideways and down (`HitShape` in `HumanoidAnimator.ts` has every number, each the peak at
size 1):

- **Trunk:** turns the struck shoulder with the round (back from a shot in front, forward from one behind; 0.5 rad), drops that
  shoulder (0.36), leans away along the shot (0.16); the hips go back and to the other side and sink (0.03 to 0.04 of body
  height); the head goes most of the way with the shoulders. A round nearer the spine than 0.6 of the shoulder's width goes
  to one side and then the other, so held fire rocks a body; the pellets of one shell go the same way. A belly hit folds the
  body over it. A grounded, idle enemy takes a catch step along the horizontal push for trunk hits of size 1.2 or more.
  The step covers 0.14 of body height and has a 0.6 s cooldown. A sideways hit moves the outside foot first.
- **Struck arm:** the upper arm thrown back and out (0.55 and 0.45 rad), the elbow folding and the wrist letting go behind it
  on a slower spring. A hand with a gun in it is thrown 0.75 of that, and the hand on its foregrip goes 0.55 of the way with
  it; on a chest hit the arm on the struck side goes 0.45 of the way with its shoulder.
- **Struck leg:** that knee gives (the stumble's own buckle, eased in: hips down and rolled toward it, feet planted), the body
  bends and leans over it, the hips shift toward it.
- **Head** (a glance, a helmet, a light pistol): snapped along the shot, turned and tipped by the side it was struck on.

It rides on `HitSpring` (`springs.ts`): out on one stiffness, back on a softer one with the same damping, so it peaks in four
frames (0.07 s) and comes back overdamped over about 0.7 s. No part crosses rest on the way home, whatever the size, which is
why this can be large where the plain spring had to be small (it rang past rest by a seventh at half its damping). A kick asks
for no more than takes the spring to its limit (`trunkMax` 0.7 rad), so one very hard round cannot fold a body and a stream of
them leans it to the limit and holds it there. Nothing moves on the frame of the hit: every part is a kick to a spring or the
knee's ease (gore reads a jump as speed if the same burst kills).

Visible characters at reduced detail update every frame for the first 120 ms of a hit. Time saved by skipping earlier
frames advances the walk separately from the new reaction. `HitSpring` accounts for velocity already in flight when
several pellets arrive together. The tests in `flinch.test.ts` exercise 30 through 240 Hz. Drones, skitters and hounds use
`BodyImpact` to bank with the horizontal push and rise or dip with its vertical component.

A hit on a hand moves that arm. A hit on a foot buckles that knee. For side impacts, the depth of the contact point
determines which way the torso turns. Pass the world-space point to `flinch` when it is available.

Size (`flinchSize(share, machine, force, type)`): what it was, `0.2 + 2.2 x share of health`, plus `0.005` per newton-second
of the weapon's push, and never under a floor by that push: 0.9 under 10 N·s (the Rivet, the Autoraffica), 1.05 from 10
(every SMG and rifle), 1.3 from 30 (the Judge and up), 0.5 for each pellet of a shell; at most 1.7. Fire, shock, bleeding and
being run into keep the old size (they are not rounds, and the first two land thirty times a second). The animator still
scales by build (`1.4 - 0.9 x weight`: a Trooper 1.18, a Brute 0.77, a Husk 1.31).

Measured on the Test Range from the player's eye at 12 m, one SMG round (`tools/scripts/hit-seq.mjs`, before to after): a
Trooper's chest turns 10.4 to 30 degrees, peak at frame 4 where it was frame 6, back within a tenth by 0.68 s where it was 0.37;
its struck upper arm 1.5 to 36 degrees and that hand 45; a leg hit moves its head 0.2 to 9 pixels sideways on a 1440-wide
screen; a Brute's chest 2.8 to 19 degrees, its struck arm to 36; a Husk's chest 14.8 to 45. Past rest the other way: none.

**A hand to the wound, and a hurt posture (gore update R2; `?clutch=0` or the dev panel's "Hits: hand to the wound").** The
hold and the guard only ran for a stagger or more: `respond` returned on a plain flinch before it reached them. Now a plain
flinch sends them too (`CLUTCH` in `damage.ts`), on a body that feels (`ReactionProfile.pain` over 0, so not a Husk, Leaper or
Bomber), for a round that took at least 0.06 of its health and was not stopped by a plate: 0.2 s after the hit (the flinch
first, then the hand: `holdWound`'s new `delay`), held 1.1 s plus 2 s per share of health it took, at most 2.2 s; arms up
(`guard`) for a blast or a head hit it stands through. Not again for 1.1 s (`Enemy.clutchAt`), or an SMG would restart it with
every round; a stagger still holds the wound by its own rule. The hand is the free one: never the struck arm's, and with a
gun in the right hand the left leaves the foregrip.

A body without the campaign's wounds also carries itself hurt (`DamageModel.carryHurt` after every hit, `setHurt(hurt, limp)`
on the animator, `HurtShape`): from half its health down to a quarter it bends over (0.36 rad at full), hangs its head and
stands 0.045 of its height lower, eased in at 2.5/s, and from 0.4 hurt a hand goes back to its last wound for 1.5 s every 2
to 4.5 s. A leg limps by what its wounds have taken off it, or by what it looks like, whichever is more: the hips dip
0.04 of the body's height while the weak leg carries it and the trunk lurches 0.14 rad over it; standing, the weight rests on
the good leg. **The limp goes with the look** (`legLooks`, `CLUTCH.limpFrom` 0.1 and `limpFull` 0.9 of the more spent of
the leg's two pools): wear tears a leg's skin from the first round, while a leg only weakens from 0.45 of its pool
(`POOL_WEAK_FROM`), so at a third spent a leg was torn open and walked like a whole one. Now it limps a little there
(0.16 of a full limp at 30% spent, 0.39 at 45%, 0.84 at 70%; before: none, none, 0.42). Only the walk moved: when a leg
gives way, how a body catches its balance and what a ragdoll's leg can hold are still `poolStrength`'s, from 0.45
(`hurt.test.ts` holds both). With `?wear=0` the limp is by weakness alone, as it was. The limp is for any body with legs, a Husk included; the hurt posture only for one that feels. A man with
anatomy (the Campaign, Endless Humans) keeps his own: his wounds already hunch him, hold his worst wound and beat his limp
(`wounds/index.ts`), so `carryHurt` leaves him alone and only the flinch's hand is new for him.

**A hit spoils his aim (gore update R3b, the owner's yes; `?aimspoil=0` or the dev panel's "Hits: spoil his aim").** Before,
nothing short of a stagger touched an attack: a man hit in the gun arm kept aiming. Now a round leaves a body that feels
`Enemy.shaken`, 0..1, gone again in 0.35 s at most (`SPOIL` and `shakenBy` in `reactions.ts`, set in `DamageModel.spoilAim`,
faded in `EnemyManager`). A round in the gun arm (his right, while he has it) shakes him fully; any other by its flinch's
size over 0.9 plus 1.2 times the share of health it took, halved when a plate stopped it: one SMG round in a Trooper's chest
0.61, in a Brute's 0.14 behind its plate. While shaken, what he fires misses by up to 3 times his usual radius plus 0.05 rad
(`spoiled`: `aimAtPlayer` for the swarm's guns and shotguns, `nerveOf` for every soldier's gun, and a rocket or a sniper's
ray goes off its line by the same angle), and a wind-up he was in is put back by up to 0.2 s, once an attack
(`Enemy.attackLate`). Not zombies (they feel nothing), bosses or machines (no profile), and not fire, shock or bleeding.
**Co-op:** it changes how an enemy fights, so only the machine that decides the hit sets it (`this.facts`: solo and the host;
a guest's own predicted hit shakes nothing). Nothing new is sent: a spoiled shot is the host's projectile like any other, and
a guest's copy of the attack already waits up to 1.2 s past its wind-up for the host's shot (`FIRE_WAIT`).
Measured on the Test Range (`HIT_SPOIL=1 tools/scripts/hit-seq.mjs`: 25 s each, the enemy 12 m from a player standing
still): a Trooper's rounds pass 0.18 m from the chest left alone and 0.71 m with a pistol round in his gun arm every 0.15 s
(0.17 m with the switch off); a Gunner's shell, whose pattern is 0.55 m wide by itself, 0.54 against 0.61.

**The struck part goes physical (gore update R3: the gradient; `?sway=0` or the dev panel's "Hits: struck part physical").**
Between "the animation flinches" and "the whole body is on its muscles" there was nothing. Now a round also puts the struck
part on physics for a moment (`characters/animation/sway.ts`, called from `DamageModel.swayPart`): the arm for an arm hit, the
head and neck for a head hit, the upper body (spine, chest, neck, head, with both arms hanging on the chest it leaves) for a
trunk hit, and the upper body at half size for a leg hit. The part is a chain of point masses at its joints, held at bone
length from each other, hung on the joint the animation still owns (the shoulder, the base of the neck, the bottom of the
spine), each pulled toward where the animation has it by a spring whose strength is the part's `drive`.

- **Looseness and return.** A hit takes `0.6 x size` off the drive, down to a floor (an arm 0.16, a hand with a gun in it
  0.34, the head 0.18, the upper body 0.36), and it comes back over 0.3 s (a light round) to 0.6 s (a hard one), eased. A
  further hit preserves the greater loss of drive and the longer remaining recovery. The impulse waiting at each joint
  is capped at twice the normal snap (`SwayTuning.maxSnap`). While loose the part hangs with up to 0.4 of its
  weight, lags what carries it, and its bones cannot stretch, so the elbow and wrist whip.
- **The snap.** The struck bone's far end is kicked along the shot (1.1 m/s an arm, 1.2 the head, 0.8 the trunk, per unit of
  size; 0.7 of that on a gun hand), the joints beyond it most of that, those above it 0.55 a joint.
- **In and out.** It starts on the frame after the hit from the animation's own pose (nothing moves on the hit's frame), at
  the body's speed plus 0.3 of what the flinch is doing to each joint. When the drive is back the simulated pose is eased
  out over 0.2 s and the animation has the part again. No simulated bone may point more than 1.15 rad from its animation
  (a hand 0.5).
- **Who.** A body within 25 m, in view, at full detail, 8 at once (`SWAY` in `damage.ts`); everyone else keeps the flinch on
  its springs. A crawling or maimed body gets it on the bones it has left; a get-up clip is never touched. **By this
  screen's own eye** (`EnemyManager.localView`, which the level of detail a body is drawn at also goes by): on a co-op
  host `e.dist` and `e.inView` are the AI's, measured from the player the enemy is after, and an enemy beside the host
  that hunted a far guest got the animated flinch alone.
- **Walls, and its own trunk.** A loose arm is not in the physics world. One ray an arm a frame (`SwayWorld.ray`, set by
  the enemy manager: the world's own) runs from the shoulder the way the wrist is heading, the length of the arm, and
  what it meets is a plane the arm's joints stay 5 cm in front of, unless the animation itself is through it. The stop
  only moves a joint out, at 3.5 m/s at most, so it cannot pop (`sway.test.ts`: an arm let off its leash goes 31 cm
  through a wall with no stop and is held at it with one, with no larger a jump). **How much it matters:** as tuned,
  the loose arm ends at most 9 cm further out than the animated flinch (R1) throws the same arm, which has never
  collided with anything; so most of an arm seen in a wall is the flinch's own pose. The trunk needs no stop: measured
  on a Trooper, a Husk and a Brute, both arms, seven directions, at the hardest hit, the loose arm comes within 2 mm of
  as near its own trunk as the flinch takes it, and no nearer.
- **The hand-overs.** It runs inside the animator on the frame's own pose and makes no rigid bodies, so there is nothing to
  hand over. When a stagger takes the body onto its muscles, or it dies, gore reads the bones as they stand and their speed
  with the probe that reads any animation (`measureAnimVelocity` steps the animator, which steps this), then asks the part to
  let go within 0.2 s (`easeSway`). Each screen runs its own in co-op, from the hit events it already gets.

Measured (`sway.test.ts`, `carry.test.ts`, twins with and without it): going in, no bone's movement changes more sharply
than the flinch's own kick does without it (0.069 m a frame against 0.114 on an arm); coming out, at most 0.0055 m a frame
over its last fifth of a second; taken onto its muscles mid-swing 0.041 m (the swing itself has 0.092), killed mid-swing
0.007 m. A Husk's struck hand travels 0.55 m against 0.42 on the springs alone and peaks at frame 8 against frame 4. It adds
0.043 ms a frame with eight upper bodies live (Node, one core), and nothing to the physics step: a crowd of 24 under 2 s of
swept SMG fire on the Test Range, 8 parts live at most, steps 0.5 ms median and 0.8 at the 90th percentile with it and 0.4
to 0.6 and 0.6 to 1.0 without (`HIT_CROWD=24 tools/scripts/hit-seq.mjs`).

A shot leg at 2.2 m/s or more trips a body by `profile.trip`: it keeps its speed and falls forward. So does a leg more than 45% gone, at a stand.

**A head hit that does not kill puts it on the floor** if it came from a real gun: a shotgun pellet, a heavy round (60 raw damage or more, the Judge), or anything that pushes with `HEAD_KNOCK_FORCE` (15 N·s) or more, which takes in the SMG (20). That is the owner's rule; raise `HEAD_KNOCK_FORCE` past 20 to leave the SMG out again. One SMG round to a Trooper's head is 50 of its 59.5 head pool, so the first floors it and the second kills. A pellet or a heavy round knocks it cold (`KnockdownOptions.knockout`, strength 0.7): the head snaps back on its neck, the neck and arms go slack, it lies half as long again and gets up dazed for its whole `daze`. Anything else tips it over at 1.7 m/s (strength 0.5). It goes down with no flinch and no guard on the animator first, since the ragdoll would start with their speed (an SMG round's flinch had the head spinning 15.5 rad/s against its parent; now about 1). A head hit goes down through the cooldown and a get-up only when gore takes the body: with no room (twelve down, or `?muscles=0`) it staggers, or inside the cooldown or a get-up flinches, so an SMG cannot hold a body in a stagger round after round. The Kiln (1) staggers as before, and so did the Buzzsaw at 6 N·s; reworked into the Trommel it pushes with 34 and floors a body like any real gun, by that number alone (`docs/notes/weapons.md`, "Key 8"; the comment in `reactions.ts` still names the Buzzsaw), a body with no legs only flinches, and bosses and machines keep `poise`. In the Campaign a clean head hit always kills, so this only meets glances and helmets there. `?knock=0` puts back the old rule: only a pellet or a heavy round floors a body, and nothing knocks it cold.

**Getting up.** Recovery uses the biggest hit in the past 0.8 s, measured as a share of maximum health after armour.
Up to 10% gives a quick recovery. From 10% to 50% the time on the floor, effort to push up, rise and daze increase
smoothly with damage and pain sensitivity. A healthy trooper who can push up finishes the clip in about 0.69 s after
a graze and 2.1 s after a heavy hit. Knockouts and involuntary postures use full pain sensitivity. Incapacitating
wounds still decide whether the character can stand. The table below gives base timings before these adjustments.

Gore has the body fight its way up on its muscles first, up on straight arms or sat up, and hurt it can give out and try again (`docs/notes/gore.md`, Knockdown and getting up); the clip then only finishes the rise, so `knockDown` gives a body with all four limbs, none broken at the shoulder, elbow, hip or knee, 0.73 of the rise it had (`RISE_PUSHED` 0.27). On the floor a hit adds up against `ReflexTuning.struggleKnock`: one SMG round rocks it, a shell puts it back down. On its feet in the clip (`e.rising`), a hit that takes its shock to `profile.fall` fells it, at strength 0.4 or more: four pellets of a shell in a Trooper's chest at 8 m (2.1 of shock), not one SMG round (0.66). Those four pellets are 80 damage, more than a first wave's Trooper starts with, so with the shotgun the rule shows on bodies with health to spare, as later waves have (a Gunner on 72 of 90 died to one shell in the game). It goes over from the clip's pose with no topple and no flinch on the animator first; a head hit on a rising body goes over as any head hit does, with its topple. Anything else on a rising body only flinches, a body with no legs included, and a blast, a head hit or being run into puts it down as before. `?struggle=0` puts back the old get-up: the clip does all of it over the whole rise, and only a blast, a head hit or being run into interrupts it.

| Profile | Stagger | Fall | Thrown | Lie, s | Rise, s | Cooldown |
|---|---|---|---|---|---|---|
| Flesh | 0.75 | 1.7 | 1 | 0.7 to 1.9 | 2.5 | 0.9 |
| Undead: Husk, Leaper, Bomber | 1.15 | 2.6 | 1.25 | 0.1 to 0.35 | 1.05 | 1.3 |
| Nimble: Stalker | 0.75 | 1.7 | 1 | 0.2 to 0.6 | 1.15 | 1.2 |
| Heavy: Brute | 0.8 | 2 | 1.1 | 0.8 to 1.6 | 3 | 1.6 |

Bosses and machines have no profile and stagger by `poise`, the old way. For scale, one SMG round in a Trooper's chest is about 0.66, so the second on its heels staggers it, and it dies on the third.

**While `e.downed`** gore has the body. `updateDowned` copies where it is into `e.position` and `e.center`, and nothing else runs but status: it can bleed, burn and be shot. `e.airborne` is set so crowds and contact ignore it. When `gore.downed` answers null, the root is where it stands, `e.rising` counts the clip down, and `e.stagger` covers the clip and the daze after it. Knockback and crowd separation stay off while rising, because the clip is keyed to the root.

**Kicks (kicks-and-parkour plan, K2, 2026-12-05).** `damage.ts` takes every kick source in `KICK_SOURCES`, now with
`kickDash`, `kickVault`, `kickLedge`, `kickBoost`, `kickKnee` (their throws and `kickScale`s from `weapons/melee/kickData.ts`;
the dash, vault and boost kicks are `heavy` on a riot shield). What a kick does to a man, all from the hit's source, direction,
force and bone, so every screen does it to its own copy:

- **Throw by force** (3.1): `k = clamp(force / KICK_BASE_FORCE[source], 1, 1.75)` multiplies the throw away and the topple (not
  the lift), and the throw cap is `14 + 4 (k - 1) / 0.75` (18 at full speed; the boost kick and the slide tackle 20). Every kick
  has that cap now; before, only the four with a throw of their own did and the rest stopped at a blast's 10, so a standing
  tornado or dive kick goes about 11.5 where it went 10.
- **Every kick throws what it kills whole** (`ragdoll`'s `throw`): standing, the kick's own throw; in the air, the juggle's; on
  the floor, the dead-body table at full speed. Before, only the side kick, flying knee, slide tackle and wall kick did.
- **In the air** (`inTheAir`, `weapons/melee/kickFlight.ts`): a knee pops him again (its own up speed); a grounded Sparta kick
  (`kick`) or roundhouse is the launch, `fling` at 18 (16 for the roundhouse) x the force ratio with the launch's x1.5 taken off,
  + 3 (4) up; any other throwing kick juggles him at `max(16, its own throw)` x the ratio (the juggle's x1.3 off), + 3 up. Capped
  at 20, `aloft(1.2)`.
- **On the floor, landed** (3.10): `fling` at the dead-body table x 0.7 x the ratio, lifted as the table says: he slides 2 to 4 m.
- **The ground knee** pops a standing trooper 8.4 up, 0.84 flat. **The sweep** now pops him 7.0 up (was 3.4).
- **The ledge kick** struck at his left shin (`region` `shinL`) is the hook: thrown 6.96 flat along the hit's direction
  (`Kick` puts the way back over the lip and the side in it) and 2.5 up. Anywhere else it is the push: the Sparta throw x1.2.
- **`kickHop`** (the hop's plant): nothing at all to a man surrendered, cowering, cuffed, collared, carried or not hostile
  (`hopSpares`: returns before any damage). A hostile man: the damage, bent forward along the player's way, shoved 2.5 m/s back
  the way the player came, stunned 0.9 s more, still on his feet or knees.
- **`bodyBowl`**: `knockFlat` along the hit at 0.6 of the body's speed, which is read back from the force. Bosses and machines
  take the damage only.
- **`wallSplat`**: a copy still standing is knocked over against the wall first, then `walls.start` (`enemies/wallHold.ts`)
  finds this screen's wall along the hit (a ray to 1.2 m past his hips) and holds him 1.0 s. No wall here: no stick.
- **`EnemyManager.hoppable(e)`** (3.8): alive, not a boss or machine, mass 0.5 or less, not burning, carried, collared, frozen,
  down, entering, dying or in an execution; and staggered over 0.25 s, his shield kicked open, getting up, concussed,
  surrendered, cowering or cuffed.

**Section 14's wound states** are in `src/enemies/wounds`, see `docs/notes/wounds.md`. Only soldiers reach them: `DamageModel.apply` asks `WoundSystem.take` whether a hit kills, and every other body dies when its health is gone, as before.

## Burning

`ignite` and `afflict('burn')` set the seconds left on `e.burning`. Every 0.25 s, `EnemyManager.updateBurn` applies
damage and checks for spread. A soldier, including an Elite, needs the same eligible neighbour within 1 m for a full
second, measured between body centres. Only the nearest counts. After a transfer both soldiers stop spreading that
fire. Ordinary burning clothes also give the ground less heat. Direct hits and burning terrain can still ignite
multiple soldiers. Swarm enemies retain their immediate 2.4 m spread.

`burnLook` calls `gore.alight` every frame and plays the sizzle once a fire (`e.alight`). See `docs/notes/gore.md`,
“Fire on bodies”.

**Char** (`e.charred`, the skin's `setBurn`) rises two ways, never falls, and is the same rule on a co-op guest's copy:

- by time alight, to full in 3.5 s (`CHAR_SECONDS`);
- by fire damage taken, `0.7 x damage / max health` (`FIRE_CHAR`, in `DamageModel.run`), so the Kiln's 9 a bite blackens a
  70-health Trooper by 9% a bite.

**A death by fire** (`DamageModel.burnsOn`, in `kill` before the death is picked) leaves at least 0.85 char (`FIRE_DEATH_CHAR`),
however fast it was, and a death by anything while burning or by fire calls `gore.burnOn`: the corpse burns on, then
smoulders. Not a boss, and not a body the Lance vaporizes. A blast's `burn` outcome chars to 1 and burns on the same way. The
fireproof (the Burner) flame and burn on but never char.

`DevFlags.fire` off (`?fire=0`): time only, one emitter on the chest, out at death.

**Who fears it** (`fearsFire`, `behaviours.ts`; the owner, 2026-11-18: "zombies are not unnerved by fire and keep
attacking"). A man alight forgets the fight: `panic` scores 4, he runs in circles, and his attacks are not thought of. The
dead do not (`EnemyDef.mindless`: Husk, Stalker, Leaper, Bomber, Juggernaut), nor the fireproof (Burner), nor a boss: a
burning Husk keeps its behaviour and its attacks, comes on, and lights whatever it passes within 2.4 m. Decided by type, not
by mode: a Trooper panics in The Crucible as he does in the Outpost. This is how an enemy fights, so in co-op it is the
host's, and guests see it as they see any movement and attack. What watching a burning man does to a squad's nerve is in
`outpost.md`, "Fire".

## Tuning knobs

| Where | What |
|---|---|
| `data.ts` rows | HP, speed, poise, limb pools, attack numbers, `mass`, `contactRadius`, `footfall`, `voice` |
| `data.ts` `waveScale` | Health, damage and speed per wave |
| `rules.ts` `ROSTER`, `waves.ts` | `ROSTER` (first wave, weight, pack, cap, escort; the Tallow rows at its end), `COUNT_SCALE`, `BOSS_WAVE_ESCORT`, intermissions |
| `waves.ts` `rosterWeight` | How fast fodder gives way to older types |
| `director.ts` `setWave` | Simultaneous attackers and the gaps between them. This drives lethality more than raw damage |
| `EnemyManager.ts` `EVASION_FROM`, `EVASION_SPAN` | Speed to `evasion`, which every aimed attack reads. Full at 11.5 m/s, just under the player's 12.5 m/s run. Retune if `runSpeed` moves |
| `attacks.ts` `aimAtPlayer`, `SPEED_MISS`, `grazed` | Miss radius and the damage cut at speed |
| `spawner.ts` | `PATH_MIN`, `PATH_MAX`, `REUSE_SECONDS`, `DROP_HEIGHT` |
| `contact.ts` | `SOLID_MASS`, `OUT_RATE`, `OUT_MAX`, `CARRY_MAX`, `WEDGE_*`, `SHOVE_SPEED`, `SHOVE_FORCE`, `SHOVE_STAGGER`, `EASE_OUT`, `NUDGE_GAP`. The body check: `CHECK_FROM`, `CHECK_FULL`, `CHECK_SLIDE`, `CHECK_MIN`, `CHECK_CARRY`, `CHECK_TOPPLE_*`, `SLIDE_TOPPLE`, `SLIDE_KICK` |
| `damage.ts` | `SHOVE_GAIN`, `SHOVE_MAX`: knockback on the living, from a hit's `force` over the body's health. `STAGGER_*`, `FALL_LEAD_*`, `STUMBLE_EXTRA`, `STUMBLE_RANGE`, `STAND_FROM`, `HEAD_COST`, `REEL_GAIN`, `TOPPLE_*`, `DIES_ON_FEET*`, `COLLAPSE_*`, `KNOCKOUT_LIE` |
| `reactions.ts` | `ReactionProfile` rows, `BODIES`, `REGION_SHOCK`, `SHOCK_PER_*`, `TRIP_SPEED`, `LEG_FAILS_FROM`, `HEAD_KNOCK`, `HEAD_KNOCK_LIGHT`, `HEAD_KNOCK_FORCE` |
| `EnemyManager.ts` | `PATH_GAIN`, `STRANDED_*`, `STRAGGLER_PATH`, `RESCUE_*`, `CHAR_SECONDS`, `BUFF_SECONDS`, `HAZARD_TICK` |

## Difficulty curve

Averages over 300 rolls of `composeWave` on the standard rules (remeasured 2026-12-04 with the Tallow zombies in; "before" is
the same rules with the seven off, the old game). Wave size is `(10 + 2 x wave) x COUNT_SCALE`, cut by `BOSS_WAVE_ESCORT` on
boss waves. The Tallow types take budget from the wave, not add to it, so the size is unchanged; they are tougher per body.

| Wave | Size | New type | HP x | Damage x | Total HP | Before Tallow |
|---|---|---|---|---|---|---|
| 1 | 24 | husk, trooper | 1.00 | 1.00 | 1,269 | 1,275 |
| 2 | 28 | gunner | 1.08 | 1.05 | 1,810 | 1,820 |
| 3 | 32 | bomber, *Turned Bailiff* | 1.17 | 1.10 | 2,354 | 2,081 |
| 4 | 36 | brute | 1.25 | 1.15 | 3,076 | 2,939 |
| 5 | 18 | **Juggernaut**, *Slag Hound* | 1.34 | 1.20 | 1,766 + boss | 1,507 + boss |
| 6 | 44 | stalker, *Bile Spitter* | 1.43 | 1.25 | 4,491 | 4,095 |
| 7 | 48 | rocketeer | 1.51 | 1.30 | 5,195 | 4,715 |
| 8 | 52 | skitter, *Vat Bloater* | 1.60 | 1.35 | 5,352 | 4,383 |
| 9 | 56 | leaper | 1.68 | 1.40 | 6,520 | 5,891 |
| 10 | 27 | **Titan**, *Pipe Lurker* | 1.77 | 1.45 | 3,482 + boss | 2,954 + boss |
| 11 | 64 | riot | 1.85 | 1.50 | 8,882 | 7,888 |
| 12 | 68 | sniper, *Static Howler* | 1.94 | 1.55 | 9,689 | 8,544 |
| 13 | 72 | drone | 2.02 | 1.60 | 10,701 | 9,635 |
| 14 | 76 | burner, *Hook Butcher* | 2.10 | 1.65 | 13,394 | 10,982 |
| 15 | 36 | warden, 2 Juggernauts | 2.19 | 1.70 | 6,205 + bosses | 5,635 + bosses |

## Tallow zombies in the Crucible

The Sump's seven regular enemies from planet Tallow are in the standard Crucible roster since 2026-12-04 (owner: "put all the
new non-boss enemies in Crucible mode, mix them in"). `TALLOW_IDS` in `rules.ts`; rows at the end of `ROSTER`, so each is a
type on the rules screen (under "From Tallow") like any other. Never in it: the Sump bosses (`damaged_titan`, `misprint`,
`remainder`, broken) and the Haywire Clone (a human). `tallow.test.ts` holds all of this.

| Type | First wave | Weight | Pack | Cap | Escort | Shares its wave with |
|---|---|---|---|---|---|---|
| Turned Bailiff | 3 | 1.3 | 2-3 | 6 | | bomber |
| Slag Hound | 5 | 1.4 | 2-4 | 8 | | the first Juggernaut |
| Bile Spitter | 6 | 1.1 | 1-2 | 4 | | stalker |
| Vat Bloater | 8 | 0.8 | 1 | 2 | 2 husks | skitter |
| Pipe Lurker | 10 | 1.2 | 1-3 | 5 | | the first Titan |
| Static Howler | 12 | 0.7 | 1 | 2 | 3 husks | sniper |
| Hook Butcher | 14 | 0.8 | 1 | 2 | | burner |

- Weakest first; weights inside the old specials' range (0.5 to 2.2), each about as common as the old type it plays like. They
  make about 15 % of the bodies from wave 6 on (10 % on wave 3, 29 % on wave 5, where the hounds lead a boss wave's small
  escort). Caps grow with the wave as every cap does.
- Every wave from 1 to 15 already brought a type, so each shares a wave: an old type keeps the lead and its big debut squad,
  the Tallow type comes second with its small pack. `Waves.begin` names both ("NEW THREAT: BOMBER", "NEW THREAT: TURNED
  BAILIFF"); on wave 5 and 10 the Tallow type leads the boss's escort. Husk and trooper are never named beside another type.
- The old game is the standard rules with the seven off: `rules.test.ts` still plays it draw for draw against the frozen copy
  of the old director.

**Models.** They are on-request archetypes (`characters/archetypes.ts`), outside the cast boot loads. `EnemyManager.init`
loads all seven on the Crucible contract (boot waits; host and guests alike) and `LabSpawner` loads them on any map. The
spawner used to test `archetypes()` (the cast only), so these always wore their stand-in (`fallbackArchetype`: bomber,
skitter, brute, husk, leaper, trooper), in the Sump too; it now asks the library `has(id)`. One still loading wears its
stand-in. The hound's rig is a quadruped's: `characters/animation/index.ts` now gives it the Sump's `HoundAnimator`
(it was built but never wired, so the humanoid animator folded the dog up).

**Away from the Sump.** Every one runs on the shared enemy code (`data.ts` rows, `behaviours.ts`, `roles.ts`, `attacks.ts`);
the controllers in `campaign/sump/enemies/` are specs and tests that nothing in the game imports, and the Sump director only
counts Bailiffs and plays a Lurker drop sound. Checked on the Crucible map (`tools/scripts/tallow-crucible.mjs`,
`tallow-deaths.mjs`): all load their own model, attack, and die by head shot, a severed leg and a blast without errors.
- Turned Bailiff: trooper band, takes cover, bursts and an offhand pistol.
- Slag Hound: pounce from 3.5-9.5 m, maul. Legs sever (hound rig regions).
- Bile Spitter: acid lob (`acidLob`, `weapons/acid.ts`); puddles burn 12 a second; its back sac bursts.
- Vat Bloater: belly slam; belly and chest tank blows on death (6 m, 115).
- Pipe Lurker: the leaper's `wallCling` and `pounce`: any wall in 11 m works (no Sump pipes needed); with none it runs in and slashes.
- Static Howler: the warden's `support` ward on up to 4 neighbours, keeps 14 m away; its head bursts. Howlers ward each
  other, so a warded one shrugs off one hit of any size (as a Warden's friends do).
- Hook Butcher: cleave and a 5-16 m hook lunge; chest tank.

**Co-op.** `net/world/wire.ts` `ENEMY_IDS` and the `pack.ts` words have the seven (appended, older indices unmoved; a type
missing from `ENEMY_IDS` was drawn as a husk on guests). The Spitter's glob flies on guests (`enemyFire.ts` kind `acid`), a
relayed acid blast leaves a harmless puddle there (`booms.ts`), and the host's puddle burns every player in it through
`hostPlayers()` (`acid.ts`), so a guest standing in acid takes its 12 a second. Proof: `tools/scripts/coop-tallow.mjs`
(`coop-all` case `attacks-tallow`).

## Measured

The machine was shared the whole time, with load average 15 to 45. Treat every time and frame rate here as noisy.

**Fairness.** Real game at `/?autostart=1`, no god mode, bot never shoots. Moving means running a 75 m arc at about 12 m/s,
turning at each end, inside the fight.

| Wave | Standing: dead at | First hit | Damage per second | Moving: outcome | Hits per shot, standing / moving | Damage per second |
|---|---|---|---|---|---|---|
| 1 | 24.4 s | 16.3 s | 12.4 | alive at 55 s, 23 taken | about 1.0 / 0.11 | 0.7 |
| 3 | 19.6 s | 13.7 s | 17.0 | alive at 55 s, 21 taken | 0.61 / 0.10 | 0.7 |
| 5 | 15.5 s | 8.5 s | 14.4 | dead at 37.8 s | 0.88 / 0.11 | 6.1 |

The wave 5 moving death is 131 of 142 damage from the Juggernaut, which the bot does not dodge. Hits per shot is rough: hits are
all damage events, melee and blasts included, while shots are only rays and projectiles, so it can pass 1. One run per cell, so
expect several seconds of spread.

**Reach.** Real waves at `/?autostart=1` against a passive player, 42 s of wall time per case. Game time is clamped at low frame
rates, so a loaded run covers less. A failure is a body with no route gain and no movement over its last 10 s.

| Player at | Run | Spawned | Engaged | Still walking | Stalled | Links crossed (pad flights) | Rescues |
|---|---|---|---|---|---|---|---|
| Ground, wave 4 | before leap-end change | 36 | 35 | 1 | 0 | 35 (22) | 0 |
| Ring Road, wave 4 | before | 36 | 29 | 7 | 0 | 14 (0) | 4 |
| Crown, wave 9 | before | 43 | 25 | 18 | 0 | 70 (66) | 9 |
| Ground, wave 4 | final code, slow window | 36 | 4 | 32 | 0 | 20 (16) | 0 |
| Ring Road, wave 4 | final code, slow window | 36 | 9 | 27 | 0 | 13 (1) | 0 |
| Crown, wave 9 | final code, slow window | 56 | 36 | 11 | 0 | 44 (25) | 2 |

The final-code window covered only 13 to 26 game seconds, so its engaged counts are low because time ran out, not because bodies
failed. Rescues there are the straggler rule moving bodies more than 110 m behind, not stuck ones: a group rescued from
(73, 0, -139) was followed alone and walked its 169 m route normally, pad flight included.

**Contact**, player at 12.5 m/s into still bodies: five husks, 4 staggered and thrown up to 2 m, before the body check. With it,
head on, a Trooper and a Husk go down 10 times of 10 each, their hips coming to rest 1.5 to 1.7 m along the run, and the player
keeps 12.5 m/s; met 0.6 m off the middle, as in the pack below, they only stagger. Heavies and the pack: see `docs/notes/lab.md`.

**Maimed and bosses.** On the final code all nine maimed cases and the head pop chose the right behaviour and attack, and the
Juggernaut ran from landing to `wave:clear` with 69 footfalls and no console errors. The Titan's full fight (50 footfalls, four
attacks, `wave:clear`) ran before its floor-sink fix. Only its pose after losing all four limbs was rechecked after that.

## Known limitations

- **The Titan does not kneel.** Once both shins are gone the animator's body plan is `crawl` or `writhe`, which puts the hips on
  the floor. It reads as brought down, torso upright on its stumps. A real kneel needs a new plan in `HumanoidAnimator`.
- **Severed limbs stay white** if the body was flashing when they came off, which under rapid fire is nearly always. `SeveredPart`
  copies the flash texel in `copySurfaceTo` and nothing fades it. It is one line in `src/characters/Character.ts`.
- **Spawns can be seen.** 1 of 243 at the real rate. A spawn takes the fallback when every hidden point in range is cold.
- **Many spawns land past `PATH_MAX`.** Points inside the band run out or are in view, and the fallback prefers far to near.
- **Routes use shared nav clearance.** A route can still take a Titan to a tunnel it cannot fit through. The movement
  sweep can stop it at the entrance.
- **Enemies do not avoid hazards.** Routes cross crushers and electric floors, so a wave loses the odd body on the way.
- **Not played by a human.** All of this comes from bots and scripted runs, and nobody has listened to the audio.
- **Written but never seen running:** burn panic, the Ghost `lost` behaviour, sniper relocation, a drone surviving a hit, the
  Warden buff fading, and the falling-body rescue.
- **60 fps at 48 alive is not verified.** The most tested was 42 alive, under load average 30: 67 ms frames, 519 draw calls and
  1.54M triangles, just over both budgets. Enemy CPU was 1.9 ms median, 6.4 ms p95, so the frame time is not the AI.

## Sandbox

`/?sandbox=arena&spawn=husk,brute&count=10&dist=25`, or `&waves=1&wave=5` for the real director. `&god=1` keeps the player alive.
`window.__arena` has `spawn`, `hit`, `maim`, `clear`, `freeze`, `near`, `list`, `teleport`, `look`, `setWave`, `stats`.
`clear()` fires no kill events, so scenarios do not earn perks. `killAll` does, and perks repaint the screen in later shots.
