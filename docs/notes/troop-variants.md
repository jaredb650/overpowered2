# The regular troops: subtypes, medics, team leads and the Warden

The owner's order (2026-12-27): stop shooting at the same four models. Each family keeps its colour, and one big shape says which
subtype a man is. Every squad also has a team lead you can see and a Combat Medic, and the Warden protects instead of healing.

**See them:** `/?sandbox=variants&who=trooper` (or `gunner`, `brute`, `rocketeer`, or ids by name; `&bandage=1`, `&patches=1`,
`&soak=0..3`, `&stumps=forearmL,shinR`), or the Test Range's cheat panel, "Troop Variants". The Warden: `/?sandbox=models&archetype=warden`.

**Where:** Endless Humans (all of it, Overtime too), Rooftop, Badlands, Endless War, Defense, Proving Ground. Never a campaign mission,
stealth or PVP (`Variants.on`). Elite teams, Overtime's troop and platoon seats and the Commander's own teams are always themselves.

## A subtype is a layer over an ordinary man

`Enemy.id` stays `trooper`, `gunner`, `brute` or `rocketeer`, so executions, wounds, capture, morale, score and most of the talk treat
him as the man he is. Over that: `Soldier.variant` (his sheet, `outpost/variants/plan.ts`), his role and kit, an `EnemyDef` with his name,
pace and weak point, his own attack list, his own body, gun and gear (`CharacterLibrary.outfit`) and his own plates. **A squad never grows
for it:** a subtype takes a seat that was there. At most one in a squad of three, two in four to seven, three in eight or more, medic aside.

| Family | Subtype | From | What he does | How he is beaten |
|---|---|---:|---|---|
| Trooper, blue | Runner | 2 | SMG, no plate, always round your side | Anything that hits him |
| | Machine Gunner | 3 | A belt gun in short bursts while he walks. **The squad's gunner** | His 4.2 s reload |
| | Light Grenadier | 4 | A rifleman with a tube, for a man who sits still 2.6 s | Move at the thump; his shell belt goes up |
| | Heavy Rifleman | 5 | Two rounds of 16 a burst, ten plates | A plate at a time |
| | Combat Medic | 1 | See below | Kill him first, or the man under his hands |
| Shotgunner, amber | Double-Barrel | 3 | Sprints in, two blasts | 3.1 s with the gun open |
| | Slug Gunner | 4 | One slug of 27, out to 34 m | Break his line between shots |
| | Drum Gunner | 6 | Walks at you in iron, five blasts a go | He is slow: distance, legs, head |
| Brute, red | Gun-Shield Brute | 5 | The rotary gun behind a steel wall | Round him, his legs, or wear it down |
| | Cannon Brute | 6 | Three exploding shells, half a second apart | Sideways; the rack on his back goes up |
| Sniper, violet | Deadeye | 2 | A second's aim, 36 a round, the next close behind | He wears nothing |
| | Heavy Sniper | 5 | Two seconds' aim, 74 a round | Move while he aims; shoot while he loads |
| | Spotter | 2 | See "Sniper teams" | Him first, then the beam gives the sniper away |
| Rocketeer, green | Flasher | 4 | SMG and launched flashes | Look away; shoot his white rounds and he blinds his own |
| | Smoke Man | 5 | Smoke in front of a squad about to cross; a live one now and then | Sonar and thermal; his pots |
| | Heavy Grenadier | 6 | Six in the drum, three at a time, never at his own feet | Get close; his shells |
| | Ultra Heavy Grenadier | 8 | A bomb suit with the launcher or the Brutes' cannon | Bullets, plates first. Not explosives |

A hammer-carrying Brute ("the Wrecker") was turned down. Do not bring him back.

**Launched rounds are the soldiers' own grenades** with more behind them: the same marker, blast and rules, so they can be batted, shot
or sent back. The squad's frag and flash drills find the man with the tube because he carries `Soldier.grenades` and `flashes`.

## Who is in a squad (`variants/roster.ts`, `Variants.pick`)

- **A lead and a medic in every squad of three or more.** `arrange` makes sure of two troopers in the list (a seat changes hands, the
  round's head count does not); the first to join leads, the next is the medic. It runs again after the Commander has refitted a squad.
  In Overtime a troop (Flame Trooper, Optic and the rest) sits in riflemen's seats, so `arrange` runs once more with those counted, and a
  two-man troop needs a squad of four.
- **The gunner is whoever has the machine gun:** a Brute, a Gun-Shield Brute or a Machine Gunner (`role: 'machinegun'`). "Gun's down!" is
  for him and nobody else. A **Cannon Brute is not a gunner** (role `rocket`): he only comes if there is one or a seat is left for one, and
  then `owedGunner` makes the next trooper a Machine Gunner.
- **From round 3** a squad's Brute is sometimes (35 %) a Machine Gunner instead, and a squad of four with no Brute brings one 60 % of the time.
- The list a squad was sent with is `OutpostSquad.roster`. Whoever forms a squad should pass it (`formSquad`, `muster`).

## Sniper teams (`outpost/sniperTeam.ts`)

The owner's order (2026-12-27): snipers always come in twos, never alone, and never as one man in a squad. A sniper and his **Spotter**
are a squad of two (`SNIPER_PAIR`, `isSniperPair`). `pairSnipers` takes any sniper out of a mode's squads and pairs him with one of its
men, so the head count holds. Endless Humans, Overtime, Rooftop, Proving Ground, Defense and Endless War all send pairs; the Commander's
`snipers` and `smoke` answers are pairs too. The missions and The Crucible have pairs too (below). **Only the Elites' own sniper is as he was written.**

- **The two snipers** (`Variants.pickSniper`): the Deadeye, and from round 5 the Heavy Sniper 40 % of the time. The rag suit is gone
  (owner: "the ghillie look is meh"), but for a man whose models are not in yet.
- **The Spotter** is a trooper to everything that asks (`base: 'trooper'`): olive plate, field glasses on his helmet, the scope and tripod on his
  back, a heavy rifle. `escortBehaviour` keeps him 1.5 m from the sniper: beside him, behind him where it is narrow, and in front only with
  the player inside 17 m. The sniper slows for him at 5 m and waits at 9.
- **Where they go** (`Vantage`): every cover spot is measured once with rays, 72 a frame, from up against its sill or parapet (`sill`), since the floor plan stops
  1.5 m short of a wall and sees only sky from there. The best 90 are kept, and the best of every 22 m of ground. In Endless War the lanes march the pair, and it only keeps together. `worth` scores height (to 19 m over the player), how open it is, a line
  to the player now (+34) and the walk. On the Office that is the tower, floors 4 to 6 mostly. A window in the way is knocked out: glass falls.
- **They move** after 4 rounds, when hit, with the player inside 12 m, or after 16 s with nobody in sight.
- **The beam** is hidden while the Spotter lives and is within 7 m: it shows for the last 0.5 s of the aim (`TEAM.beam`), and the last 0.24 to 0.34 s is
  still locked. Without him it shows for the whole aim, as before.
- **The glint** (`enemies/scopeGlint.ts`): a white flare on the scope of any sniper whose gun is within 26 degrees of the camera, from 9 m out to any
  range, swelling as he aims. Every sniper has it, missions and Elites included. Drawn from the body on each screen, so co-op needs no wire.
- **The end of a wave:** when nobody but pairs is left, they come down and fight as riflemen. A Spotter alone does that at once.
- Routes for a pair search up to 60,000 nodes (7,000 for others), which a tower from the far gate needs: 3 to 9 ms, once a move.

Found on the way, and better for every soldier: a man on a stair now goes all the way to the turn (he used to cut it and slide back down), notices he is on the
wrong storey, and boots a chair out of his way (`walkRoute`, `bootAside`).

- **The missions** (owner, 2026-12-27). The runner passes every squad through `withSpotters` (`variants/roster.ts`): a trooper right behind each
  sniper, one of the squad's own if it has one, else one man more. So a mission is written with just `'sniper'`. The man behind him is dressed as
  the Spotter, and the sniper is a Heavy Sniper 40 % of the time, whatever the mission. They hold where the mission posts them (`sniperTeam` but not
  `directed`): no walking off to a window. `SNIPER_MISSIONS` (`EnemyManager.ts`) wait at boot for the models (11 MB); a mission that gets its first
  sniper goes in that list, and a test says so. Desert Raid's "SNIPER DOWN" counts snipers, not Spotters.
- **The Crucible** (`enemies/swarmPair.ts`). The swarm has no soldiers or routes, so this is a small version of the same: `withSpotters` on top of the
  wave's count (`Waves.begin`), `SwarmPairs` for who is with whom, the same bodies and plates, the swarm's own guns (`PAIR_GUNS`), and an `escort` that
  walks in on the same road and then stays 1.5 m off. A guarded sniper does not jump away; alone he does, as before. If the game rescues one of
  them from a place he is stuck in, the other comes along. The Sandbox's waves get the soldiers' kind of pair (`EnemyManager.pairUp`).

Proof for those: `tools/scripts/sniper-pairs-live.mjs`; co-op `coop-sniper-pairs.mjs`; `enemies/swarmPair.test.ts`.

Proof: `tools/scripts/sniper-team-live.mjs`; co-op in `coop-troops.mjs`; `outpost/sniperTeam.test.ts`.

## The team lead

He is the leader the code always picked (`OutpostSquad.leader`): only now he shows it. **An officer's peaked cap** when he was issued no
helmet, **a crested helmet** when he was. Never a conscript, a Brute or a green trooper (`NEVER_LEADS`): a squad with nobody else has
no lead. When he dies the next man takes over as before, without the hat; a conscript who has to is made a regular on the spot.

## Rank

A quiet layer: the owner does not want it obvious (`rankLook`).

- **Conscript:** the light body, never a carrier. Without a helmet the flat field cap, or nothing. Never a beret.
- **Veteran:** nearly always armoured (82 % in full), pouches over it. Only one without a helmet wears the beret.
- **Everyone else:** as issued, one of three helmets.

## The Combat Medic (`outpost/medic.ts`)

His squad's health is his job. He looks round every 0.35 s for whoever needs him most: dying on his feet, down (the less time left the
sooner), waiting to be moved, then bleeders, dead arms and bad legs. He runs at 7 m/s, up to 50 m for his own squad, never to a man the
player is standing over (4.5 m), and never to one who will be dead before he gets there.

- **Once he has started he does not stop** to fight, take cover, run or give up (`mend` scores 6.8; orders and collapse leave him alone).
- **From the first touch nothing but the player's own damage can kill the patient** (`Injuries.inHands`): the bleed-out and mortal clocks
  stop, he does not bleed, and he is put out if he is burning.
- **A man who can stand again:** dragged behind something first if he lies in the open (4.4 m/s; anyone else hauls at 1.7), 3.4 s of
  work, and **87 % get up**, at 65 % health with their own gun back. The rest die there.
- **A man who cannot** (a leg gone at any joint, the spine, the pelvis): the stump tied off in 1.5 s, then hauled up to 38 m to where the player
  cannot see. He never fights again, he is out of the round's count, and he is carried off in the break when no player can see him.
- **A man on his feet:** 1.5 to 2.8 s. Bleeding stopped, an arm that is still there answers again, a leg that only stung is as good as new,
  a leg that was shot out from under him limps. +35 % health. He stays put for it.
- **No way to him:** in Overtime nobody walks through the room the player is in, so some men cannot be reached. The medic leaves such a man
  for 5 s and goes to the next one, and his mates may fetch him meanwhile. A man lying up to 2.3 m off the floor a route can end on (against
  a wall, under a truck) is worked on from there. A man dying on his feet stops and keeps down for a medic within 15 m.
- Any squadmate can still fetch a man the old way when no medic can be there in time; the Warden and the medics themselves do not.

**Dressings** (`characters/bandages.ts`): **one clean hole gets a taped patch** exactly where it is; a round that went through, several
holes, a cut or a blast gets **a wrap** round the limb, chest, belly or head; **a neck is only ever patched**; a stump is strapped and
capped. The bloodstain has four sizes by what the wound cost him and how it bled (`stainOf`). No loose ends hang from any of them (owner).
They are cut to each body's own skin and stay on him for life.

## The Warden (`outpost/ward.ts`)

A shield technician: pale plate, a generator on his back, two hexagonal emitters over his shoulders, four lenses and a two-handed field
projector. Role `ward`, no longer `medic`, and he does not fetch the wounded. He looks after the man his squad can least spare
(owner, 2026-12-27): **the machine gunner; with him down the medic; then the team lead; then the heavy weapons, the shield, the shotguns and the
rifles** (`LADDER`). Being shot at only decides between two on the same rung. The first man gets a bubble (70 at the wave's scale), the next down gets the
second, every 3.6 to 5.2 s, 6.5 s after losing one. He keeps within 9 m of the first man, on the side away from the player. They go with him. The bubble is a ball of six-sided panes in every mode now (`telegraph.ts` `wardShell`). Foreclosure's
militia keeps its priest (`militia/warden.bin`, `creatures.ts`).

## Armour (`variants/plates.ts`)

A subtype's plates are his own gear (`PlateSpec.prop`): what is seen is what stops the round and what comes off.

- **Ammunition goes up** when its plate is shot off (`cookOff`): shell belt, crossed shells and rack explode and kill him, the flash rig
  blinds everyone near him, the smoke pots cover him.
- **The gun shield** is a wall (`tough`): rifles only wear it, heavy rounds put 35 % through, a blast from its front stops there. It hangs on the gun.
- **The bomb suit** (`EnemyDef.suit`) is no plate and never comes off: 30 % of a blast and 74 % of a round reach him, and explosions only rock
  him until the third in a row (the fourth, a second apart) puts him on his back. Five steel plates over it can be shot off.

## Talk

The commands `tubeOut`, `smokeOut`, `cannonOut`, `runnerGo`, `doubleGo`, `patchGo`, `patchDone`, `tieOff`, `medicLost`, `wardUp`, `wardGone`; what the others
say about the man beside them (`kindNear`, `kindDown`, and `kindNet` on the radio in Overtime), by the facts `kindRunner` and so on; and a few
words of their own for reloading and throwing (`asMachineGunner`...). 163 rows, voiced in the four trooper voices with Breeze (`voices.md`).

## Co-op

The host decides everything. A guest is told who a man is and how he was issued in two bytes, and his dressings in seven bytes and three a
patch, only for men who have any (`net/world/snapshot.ts`, version 5). `VARIANT_IDS` is a wire order: **append, never move.** Guests had never
been shown a Warden's bubble in any mode; now they are. Proof: `tools/scripts/coop-troops.mjs` (in `coop-all.mjs` as `regular-troops`).

## Checks

- `tools/scripts/troop-variants-live.mjs`: each man in the game, everything he fires counted. `troop-variants-armour.mjs`: every plate shot off him.
- `medic-live.mjs`: one man hurt in each way, second by second. `suit-ward-live.mjs`: the bomb suit against blasts; the Warden's bubbles.
- `troops-play.mjs`: real rounds with the fighting bot, every squad written down. `TP_PLAIN=1` plays them without subtypes, to compare frame times.
- Tests: `outpost/variants/variants.test.ts`, `net/world/dressings.test.ts`.

## Files

- `src/characters/variants/looks.ts`: what each man wears, data only. `dress.ts` puts it on in the sandbox; the game uses `CharacterLibrary.outfit`.
- `src/enemies/outpost/variants/`: `plan.ts` sheets and guns' numbers, `weapons.ts`, `plates.ts`, `roster.ts`, `index.ts` who gets which seat and what he does unasked.
- `tools/bake/archetypes/variants.ts`: the bodies (`trooperLight`, `gunnerLight`, `bombSuit`, `warden`), headgear and worn pieces. `tools/bake/variantProps.ts`: the guns.
- Paint is the garrison's (`PAINT`), not the Foreclosure militia's.

## Rules the sculpting taught

- **One model a bone.** The Heavy Rifleman's plates and the gun shield are separate models so each can be shot off and leaves with a limb.
- **Find the body with `touch`, not `surfaceHit`.** A body's field reads a flat 1 outside its own box, so `surfaceHit` jumps through him and
  the piece floats beside him. From the side, start just outside the hip: further out the ray meets the hand.
- **A sash is a slanted slab cut out of a layer over the trunk** (`shellBelt`), kept off the arms. A loose `strap` between points came out ragged.
- **Plate over a lumpy coat goes on a smooth barrel** (`barrelPlate`): built on the coat it copies every cartridge under it.
- The Slug Gunner's skirt stops at mid-thigh: longer, his leg comes through; as flaps on the thighs it stuck out like boards.
