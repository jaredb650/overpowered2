# Elite Troops: looks and body animation

What the eleven Elites of Overtime look like and how their bodies move. Stats, spawning and behaviour are the
`src/enemies/outpost/elite/` side; the design is `docs/proposals/elite-troops.md`.

**The look** (owner): the angular concept (`A` of the early set), more cyberpunk. Black armour with red eyes and thin red lights. Blocks of paint on the armour repeat the shape that identifies a role.
Keep the implants, tubes, hardware and ruined flesh wherever skin shows. Never clean skin. Big layered slab armour: faceted shoulder caps, deep chest slabs with a raised
plate on each, slab skirts, heavy vambraces and gauntlets, great knees, thick greaves and block-soled boots.

## Units

Each unit id is also its archetype id (`characters/archetypes.ts`, `elite()`), all `onRequest`: no other mode loads them.
Check the silhouettes head-on at 30 m (`/?sandbox=elites&sil=1&far=1`) and at a run (`&demo=run`).
The shoulders should also read above cover, even when another body hides the gear on the back. Owner,
2026-12-08: no pointed hood or floor-length robe (it read as a wizard or worse), nothing standing in pairs behind the
shoulders (rabbit ears).

| Id | Outline (what to keep) | Head | Carries |
|---|---|---|---|
| `elite_trooper` | Compact shoulders, one oxblood cap and a block on a mast above the left temple | Gas mask, goggle slits, stitched cheek | Bullpup burst carbine |
| `elite_gunner` | Wide and low, squared red shoulders with two slashes, red blast collar and knees, ram across the back | Steel jaw with bared teeth, one great lens | Drum auto-shotgun |
| `elite_smg` | Low and lean with a swept red crest, bare shoulders, red forearms and narrow red shin guards | Mouth sewn shut, lenses for eyes | Short SMG, lit magazine |
| `elite_lmg` | Tall bronze guard on the right shoulder, bare left shoulder, bronze-banded box at the left hip | Faceted mask broken over a ruined eye | Belt-fed gun (the enemy FLAIL) |
| `elite_brute` | Tallest and widest, sloped shoulders with triple red vents, drum and slat skirt | Toothed steel muzzle | Long six-barrel minigun |
| `elite_rocketeer` | Three finned guided missiles, upright and parallel, high above the head, steel and red stripes on the thighs | Rangefinder eye | Eight-sided launcher |
| `elite_sniper` | Long diagonal case, layered slate shoulder plates, low hood and short cape | Lens cluster, wrapped mouth | Very long rifle |
| `elite_riot` | A 2.2 m wall with feet and two dark red chevrons | Closed wedge helm, braced face under it | Shield and heavy sidearm |
| `elite_warden` | Pale drip bar with a glowing cross on both faces, pale shoulders and knees | Shaved, seamed, ported, surgical mask | Carbine |
| `elite_flamer` | Round sleeves with burnt orange bands, twin tanks with an arch overhead | Sealed hood, three red slats | Thermal lance |
| `elite_advisor` | Wide flat wedge helmet and a pleated crimson half cape flaring off the right shoulder | Lens cluster, wire cage on a bared jaw | Suppressed carbine |

## Files

- `tools/bake/parts/elite.ts`: chamfered boxes, bevelled outlines (`prism`), a capped `band`, materials, ports, cables,
  blood lines, stitches, pistons. `hitOn` is a surface probe that cannot jump through the body (gear.ts `surfaceHit` does,
  from far out); `band` closes its runs (sdf.ts `strap` does not, and fins shoot out at every bend). `clearance` cuts hard
  pieces on one bone back from another's (every Elite body is built through it: chest against shoulders, bracer against
  upper arm), and `ownSide` keeps each leg's plates off the midline (two that crossed it drew a web between the legs at
  every stride). **Anything that crosses a joint is two pieces, one on each bone** (tubes, pistons): a single piece, or
  two that overlap in the rest pose, is welded into one skin and drawn out in spikes and fans when the joint moves; two
  big hard pieces carved by each other also bake as smeared texture.
- `tools/bake/archetypes/elites.ts` builds eleven body and armor sets, plus nine helmet props.
  `cyborg.ts` adds the ribs, spinal column, actuators and ports to the skinned body. The helmet stays a separate prop.
- `tools/bake/eliteShell.ts` groups the outer sculpt by bone and explicit slot, then meshes each group independently.
  Each guard is a closed solid with local vertex colors and separate light strips. The optional `eliteShell` section
  of each character file holds the solids in `shellSlots(id)` order. Re-bake the bodies when that order changes.
- `tools/bake/eliteProps.ts`: weapons, the minigun's barrel cluster, the shield and its wing, the three back packs.
- `tools/bake/parts/ordnance.ts`: the rockets on both rocketeers' packs. Owner, 2026-12-22: military rockets, never fireworks.
  So: a curved nose, fins, matte paint; no plain cones on pipes, no stripes, no glowing bands on a rocket, no fanning out.
- `src/characters/elite/`: `ids`, `dims` (shield sizes, from the plan's hit surface), `carry` (hands per unit),
  `geometry` (code-built plates and attachments), `cape` (the Advisor's), `kit` (fitted by the library to every body, so
  a Lab body, a guest's replica and a sandbox all show the whole unit).
- `src/enemies/outpost/elite/dress.ts`: what the game calls.

Re-bake selected units with `npx tsx tools/bake/bake.ts elite_trooper elite_gunner`. Run with `--list` for the full roster.
The body uses a 3.8 mm grid, a 1024 color atlas and a 448 normal atlas. Each rigid guard uses a 4 mm grid and shares
its geometry with other copies of that unit.

## Sizes and hits

The complete elite set takes about 27.3 MB within the 30 MB budget. Bodies have 12.4k to 15.5k skinned triangles.
Each role wears 23 to 29 independent armor items, counting its helmet and hard equipment. The adaptive visor can
add one more. `src/characters/elite/shell.ts` defines the slots, bones and base durability. The original carrier,
helmet and heavy plate indices come first in `units.ts`. The remaining guards scale by role. A full co-op snapshot
adds three bytes when any plate above index 7 is still intact.

| Piece | Hit behavior |
|---|---|
| Shoulder, bicep, bracer, glove, thigh, knee, shin, calf and boot guards | Each fitted guard has its own durability and follows its bone |
| Chest, back, flanks, collar, abdomen and belt | Each comes off separately to reveal the body |
| Face guard, cowl or jaw hardware | Comes off independently of any helmet |
| Rifle case, ram, drip frame | Separate armor items |
| Advisor’s cloth cape | Rounds pass through |
| Rifleman’s mast and SMG crest | Hits count against the fitted helmet |
| Flamer's tanks and Ordnance's rockets | Rear hits reach the pack weak point |
| Breacher's collar and Machine Gunner's hip box | Hit the collar and belt assemblies respectively |

See the three stages of each suit with `/?sandbox=elites&only=elite_trooper&stages=1`. This comparison hides
handheld equipment. Add `&view=back` to inspect the spine and rear guards.

**The cape** is a sheet laid again each frame it is drawn: it falls with the world's down and a little with the body's own,
stays behind his back and lies out along the floor where it reaches it. No physics and no memory.

## Staying black in the light

- Paint in two dark values with **worn bevel edges** a step paler (`Mat.soft`: dull grey, not bright steel; the baker
  measures those creases across two texels, or the line comes out as stitching). The edges are what draw the planes.
- Elite models and code-built pieces take little shine and **no more than a set amount of lamp light**
  (`kit.ts` `ELITE_SURFACE`: `spec` 0.24, `rim` 0.4, `most` 1.2; `material.ts` `lampCeiling`). Lamps, muzzle flashes and
  the moon are all direct light; only a strong beam reaches the ceiling. Every other body keeps `spec` 1 and no ceiling.
- If the paint is made paler, lower `most` to match, and look again under the torch (`tools/scripts/elite-torch.mjs`).

## What the game calls (`enemies/outpost/elite/dress.ts`)

| Call | What it does |
|---|---|
| `preloadEliteModels(ctx)` | Loads the eleven and their kit |
| `dressElite(enemy, id, ctx)` | Swaps in the Elite body (before plates are fitted); returns `{ spinner, wings }`; plays the reload whenever his soldier reloads |
| `bindElitePlates(enemy)` | Run by `EnemyManager.fitPlates`: registers the actual worn meshes as damageable plates |
| `setEliteAdaptation(char, kind, on)` | `coating`, `extinguisher`, `flashVisor`, `visorArmour`. Off on every spawn |
| `setEliteShieldCant(enemy, rad)` | Turns the shield edge-on |
| `reloadElite(enemy, seconds)` | The reload by hand (a Lab body) |

`spinner` turns about its local Z (26 rad/s at full: faster and six barrels look to run backwards at 60 frames a second).
`wings` are `[left, right]`, about local Y: `+angle` and `-angle`, `cant` (30 degrees) spread, 0.53 pi folded. The game
moves both (`body.ts`).

## The shield

World size, the hit surface's own (`plan.ts` `ELITE_SHIELD`, with the hold added in `dims.ts`): 2.2 m wide with the wings out, 1.2 m flat middle,
from 0.42 to 1.92 m over his feet (shins show), face 0.52 m ahead, a firing window 0.24 to 0.52 m to his right at 1.12 to
1.42 m, a lit viewing slit at his eyes. It is held in the body's own frame, so it does not swing with his stride; on a knee
it comes down until its foot is 4 cm off the floor, and no posture takes that hand away.

## Body animation (`HumanoidAnimator.setCarry`)

Only Elite bodies have a carry; every other body is as before.

- Where each weapon sits, how much it follows the aim, how it drops at a run, how steady the trunk is under it.
- The minigun at the hip in both hands (right on the rear grip, left over the top bar), leaning back.
- Reloads: `mag` (carbines, SMG, shotgun drum, sniper, lance), `belt` (the LMG: cover, box, pouch, slap), `rocket`
  (a round from his back to the mouth), `vent` (the minigun: slaps the motor, pulls the bar), `pistol` (one-handed behind
  the shield). No gun ever rolls.
- For the middle of it the free hand holds what he is loading (`geometry.ts` `heldRound`, `anim.reloadProp`): magazine,
  drum, belt box, rocket or fuel cell. The minigun and the Bulwark have none.
- Idle, walk, run, aim, fire, hit, stagger and death are the ordinary animator's, with a gait row each (`styles.ts`).

Dragging, extinguishing, executing, kicks, dives and vaults are not made.

## Gore

Ordinary flesh humanoids: caps, partial heads and neck stumps (rows measured in `gore/stumps`), ragdolls (counted as
armoured), wounds, wear and burning all as other soldiers. Each guard can fly off intact or break into shards.

## Looking at them

- `/?sandbox=elites` the line-up (`view=front|three|back`); `&only=<id>` one (`view=head|headthree|close`);
  `&demo=walk|walkfire|reload|hit|kneel|fold|death`, `&adapt=...`, `&helmets=off`, `&plates=off`, `&far=1` (from 30 m,
  `&fov=6` a long lens), `&sil=1` (flat black on white).
- `tools/scripts/elite-torch.mjs`: Elites at night on the Test Range under the player's weapon light
  (`ELITE_TORCH="id@distance,side;..."`).
- `tools/scripts/elite-shots.mjs` (several views in one load); on the Test Range, `elite-live.mjs` (every unit spawned and
  read back, the heavy and the Bulwark fighting) and `elite-gore.mjs` (plates, severing, ragdoll, wounds, burn,
  adaptations).
- `src/characters/elite/elite.test.ts`.

## Known weak spots

- Up close the worn edges still ripple faintly and one or two bevels read as a slight sawtooth.
- Dead in the middle of a weapon light a man reads dark grey rather than black, the Advisor most (his small plates are
  mostly edge).
- The concept's armour is greyer, with finer layering, straps and rivets; ours is blacker and simpler, and most legs share
  the same base kit. The slab skirt is shorter than the concept's on the heavy.
- Faces are small: the teeth, stitches and tubes read within about 5 m; past that a head is its red eyes and outline.
- The cape has no weight or swing of its own, and from behind it can pass through his own arm or leg in a tight tuck.
- The outline gear stays strapped to a corpse and has no collision of its own: the ram can sit part way into the floor.
- The fire suit is a quilted mantle and wraps over the kit, not a change of the whole surface.
- The magazine and drum in a reloading hand are too small to see past a few metres; the rocket and belt box show.
- Some stretch is left at the shoulders under a raised arm, most on the Heavy Gunner.
- The Marksman's hood opening has a ragged edge up close.
- Not made: drag, extinguish, execute, kick, dive and vault animations (the Advisors' are theirs: `elite-advisors.md`).
