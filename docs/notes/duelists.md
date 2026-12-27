# The two swordsmen: the Retainer and the Incumbent

Endless Humans, Overtime. Built 2026-12-27 on the owner's brief: a samurai and a knight who are fun to fight with a sword and a
pain to fight with a gun. Both are cyber: no capes, no gilding. The **Retainer** is the light swordsman (fast, softer hits,
wears less, cuts bullets). The **Incumbent** is the heavy (covered head to toe, every piece shoots off by itself, never bothers
with bullets, hits like a door). Both bat rockets and grenades away.

| | The Retainer | The Incumbent |
|---|---|---|
| Body, scale | `ot_retainer`, 1.07 | `ot_incumbent`, 1.2, broad at the shoulder and narrow at the belt (`BLADE_BODY.hips` 0.84) |
| Flesh / plates | 1500 / 21 pieces | 5600 / 26 pieces, worth over three times his |
| Runs at | 11.5 m/s (the player runs 12.5) | 6.4 m/s, charges at 15.5 |
| A cut / his worst | 17 / 34 | 38 / 58 |
| Composure | 115 | 165 |
| Parries to break him, with cuts in between | 5 or 6 | 6 or 7 |
| Reels from each | 1.5 s | 1.85 s |

## Rounds

15 the Retainer, 21 the Incumbent, 27 and every sixth after both together (`duelAt`, `bosses/duel/numbers.ts`; `OvertimeRound.duel`).
A duel round brings 60 % of its men and pays the clear bonus. Item 9 keeps his chance. He walks in through the gate furthest from
the player 5 s into the round. Whitcombe orders the Garrison to give him room, and that is what happens: soldiers hold their fire
on a player who has a blade out within 11 m of him (`duelHush`, `enemies/bladework.ts`), and the round's strikes wait until he is
dead (`loop.ts`). With both on the field only one starts an attack at a time.

## Fighting him with a sword

- **Every blow is shown first, always 0.42 s ahead** (`LEAD`): a star flashes at the point of his sword, the whole blade lights and
  the ribbon it leaves is the same colour. **Amber: hold it or turn it. Red: a guard will not hold it.** A parry turns anything. While
  nothing is coming his blade and its ribbon are dark: whatever is bright is dangerous, and nothing about it is ever white.
- **Parry him** (press right click, or click in the guard) and he is thrown back with his arms wide and doubles over: hits land in
  full, go between the plates and take a plate with them. Each parry takes a bite out of his **composure** (the pale half of his bar).
- **It is the press that parries** (`BladeGuard.press`): any blow that lands within 0.3 s of the button going down is turned, whether it
  was tapped, held on into a guard, pressed in the middle of a swing or with the katana still in its sheath. 0.07 s late still counts. A
  press soon after one that met nothing is good for half as long, down to 0.05 s, and never late, so hammering the button gets hit more
  often than not. Bullets keep their own rules (`parry.ts`): nothing about them changed.
- **A parry looks like nothing else** (`Combat.bladeTurned`): a gold star and sparks, the katana's own perfect-parry sound, a big
  gold PARRY, a freeze and a breath of slow motion (alone only). A block is a dull knock, a few cold sparks and a small BLOCKED.
- **Composure gone, he goes down on a knee** for 4 s: **[F] executes him**, whatever is in the player's hands and however healthy he
  was. Left alone he gets up with it all back. Under a quarter of his health one parry is enough.
- **He guards.** A light swing at a man on his guard is held or, more likely the more you mash, **turned aside**, and his answer
  comes at once. A loaded heavy is held but never turned, and costs him. A boot opens him once every 4 s. He cannot guard while he
  is swinging, or behind him.
- **He breaks your guard.** Each blow held strains it (`weapons/melee/bladeGuard.ts`: a cut 27, a knight's sweep 46, red blows all of it, out of
  100). Broken, it is down for 1.35 s and 55 % of that blow comes through. The strain shows by the ammunition and drains by itself.
  A greatsword stands 30 % more. Bullets cost a guard nothing, as before.
- **Get out of the way:** a dash goes through any blow, a slide under a waist-high sweep, a jump over the furrow and the ring.
- The Retainer's flying cut can be parried back into him. The Incumbent's charge ends in a wall if you let it, and leaves him open.
- **Second wind** at about half health: the Retainer's blade takes light, longer combinations, the flying cut; the Incumbent hits
  sooner and strings three together.

## Fighting him with a gun

- **The Retainer cuts bullets** that come from in front (`EYE`): each costs him attention, a heavier one more, and it comes back with
  time. A slow weapon sees most of its shots cut, a stream gets more than half through. He cuts worse while he is swinging and not
  at all while he reels or from behind. A 130-damage shell he can only take on the flat, once, and it staggers him.
- **The Incumbent never cuts one.** Plate soaks a round whole until that piece is gone.
- **Both turn a rocket, shell or grenade** coming at them from in front (`Projectiles.bladeTurn`), some of them straight back (42
  damage; the player may parry it home). Once each, then a second or so to recover: two together beat him. Charges that stick
  still stick.
- **A blast beside him he cannot turn.** Most of it reaches the man whatever he wears, and it shakes his composure: about seven
  rockets into the floor next to the Retainer put him on his knees.
- Against a player with a gun he closes: the Retainer slips aside when aimed at, draws across the gap or leaps; the Incumbent charges,
  or splits the floor.
- Measured on the Test Range, a bot that never misses or runs dry, no mods: SMG 13 to 25 s (Retainer) and 40 to 45 s (Incumbent), LMG 13 s
  and 26 s, a pump gun as fast as it cycles 11 s (Retainer at 5 m). With a sword, a bot that presses as a person does
  (`duel-live.mjs` `PLAY=human`: sees the star, reacts in 0.25 s give or take, holds the button 0.08 to 0.34 s): on his knees after about
  13 s and 19 s, dead without an execution after 36 s and about a minute.

## What the owner's first fight changed (2026-12-27)

"I don't notice parries. The glow is white sometimes so it's hard to read. When I felt like I should have parried there's no stagger."
He was right on all three. Measured with the same bot on what he played: 53 of 96 blows parried, and against the Retainer, going by the
glint, 9 of 32. Why: a button held longer than 0.14 s became a plain block; with the katana in its sheath a press drew it and took the hit,
in a shower of gold sparks; the glint was a pale dot that came 0.26 s ahead; and a parry looked like any other clash. Now 67 of 68.

## High ground and long ways round

Standing on something is no answer to either. The Retainer finds a spot he can be seen from and leaps, or sends the cut; the Incumbent's
sword reaches 2.8 m up, and above that he strikes what the player stands on and throws them off it (`Duel.shakeOff`). They walk by the
soldiers' route planner (`outpost/routes.ts`), slow down for corners, stairs and edges, break glass and board that is in the way, and
jump what stops them, measured to its height (`Duel.hop`). After nine tries in one place, out of sight, the game's own rescue takes them.
`tools/scripts/duel-reach.mjs` puts the player at random spots, half of them up on something: 100 of 105 were dealt with inside 20 s, and
every one at floor level. **Known gaps**, all in the Office: the roof of a lift car inside its shaft, and sometimes the entrance canopy.

## Code

- `src/characters/blade/`: `ids.ts` (bodies, plates and their strengths), `samurai.ts`, `knight.ts`, `swords.ts` (the armour, built in code with
  `mesher.ts`), `kit.ts` (dresses a body; the plates go through the Elites' armour pipeline), `trail.ts` (the ribbon behind a blade), `warn.ts` (the lit blade before a blow, and the two colours).
  Bodies under the armour: `tools/bake/archetypes/blades.ts` (`npx tsx tools/bake/bake.ts ot_retainer ot_incumbent`).
- `src/enemies/outpost/overtime/bosses/duel/`: `numbers.ts` (every number), `brain.ts` (`Fencer`: what he does and what he makes of what is done to
  him; no engine in it), `clips.ts` (every move as keys), `duelists.ts` (`Duel` carries it out in the world; `DuelistManager`).
- `src/characters/animation/swordPose.ts` and `moveClip.ts` (`hilt`, `tip`, `edge`, `left` keys): two hands on a sword in a keyed move.
- `src/enemies/bladework.ts` (`Enemy.blade`): asked by `damage.ts` before a hit is worked out and by `Projectiles.ts` before a rocket touches him.
- `Player.takeDamage` sends a blow whose source is in `BLOWS` to `Weapons.meetBlow`; `Weapons.bladeMet` is the player's own swing being met.
- Executions take a kneeling one through `Executions.candidates()`; `Bladework.taken()` makes him an ordinary man for the scene.
- He dies as a man, not a boss (`Duel.fall`): the last cut slices him, a blast tears him.

## Co-op

`src/net/world/duelists.ts` (`otduel`). The host fights him. A blow on a guest is an ordinary `hurt`; the guest's machine answers what
became of it (`met`), so a parry on their screen staggers him on every screen. The warning goes to every screen as a note (`warn`, `warnCrush`). A guest whose swing he meets is told (`arms`). Not
offered in co-op: executions (as everywhere) and his death's slow motion. **Not done:** a guest's own rockets are not turned (they go off on
his plates), and a guest sees a cut round spark on his armour for the length of the ping.

## Trying them

- Test Range, dev panel: **The Retainer (samurai)**, **The Incumbent (knight)**.
- `/?contract=outpost&map=killhouse&dev=1&cmdwave=15&ot=1&autostart=1` (or 21, 27).
- `/?sandbox=duelists` shows them standing, and any clip: `&only=ot_incumbent&clip=overhead`.
- Scripts: `duel-live.mjs` (a bot fences, guards, mashes or shoots), `duel-act.mjs` (one move, for `tools/sheet.mjs`), `duel-exec.mjs` (executions),
  `duel-round.mjs` (a round as played), `duel-reach.mjs` (does he always come), `duel-strip.mjs` (clips on the sandbox), `coop-duelists.mjs` (two players).

## Voices

None yet: both speak in subtitles (`LINES`, `duelists.ts`), and so do Whitcombe's three new orders. The owner is to be asked for samples
(`voices.md`).
