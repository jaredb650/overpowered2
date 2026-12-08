# Elite Troops: looks and body animation

What the eleven Elites of Overtime look like and how their bodies move. Stats, spawning and behaviour are the
`src/enemies/outpost/elite/` side; the design is `docs/proposals/elite-troops.md`.

**The look** (owner): the angular concept (`A` of the early set), more cyberpunk. All black, red eyes and thin red lines (an
owner-approved exception to "warm colour only for the player"), implants, tubes into the body, hardware, ruined flesh
wherever skin shows. Never clean skin.

## Units

Each unit id is also its archetype id (`characters/archetypes.ts`, `elite()`), all `onRequest`: no other mode loads them.

| Id | Silhouette at range | Head | Carries |
|---|---|---|---|
| `elite_trooper` | Sensor block on the helmet, whip antenna, back relay | Gas mask, goggle slits, stitched cheek | Bullpup burst carbine |
| `elite_gunner` | Huge spurred shoulders, rack of shells | Steel jaw with bared teeth, one great lens | Drum auto-shotgun |
| `elite_smg` | Smallest, squared cap, bare hydraulic calves | Mouth sewn shut, lenses for eyes | Short SMG, lit magazine |
| `elite_lmg` | Broad low helmet with side skirts, lit box at the hip | Faceted mask broken over a ruined eye | Belt-fed gun (the enemy FLAIL) |
| `elite_brute` | Hulking, slat skirt, drum on the back, belt | Toothed steel muzzle | Long six-barrel minigun |
| `elite_rocketeer` | Tubes over a shoulder, servo brace | Rangefinder eye | Eight-sided launcher |
| `elite_sniper` | Tall, faceted cowl, split cloak | Lens cluster, wrapped mouth | Very long rifle |
| `elite_riot` | A 2.2 m shield | Closed wedge helm, braced face under it | Shield and heavy sidearm |
| `elite_warden` | Lit crosses, bottles over the shoulders | Shaved, seamed, ported, surgical mask | Carbine |
| `elite_flamer` | Ribbed hazard suit, twin tanks | Sealed hood, three red slats | Thermal lance |
| `elite_advisor` | Wide wedge helmet, tall collar blades, smoke canisters, lit spine | Lens cluster, wire cage on a bared jaw | Suppressed carbine |

## Files

- `tools/bake/parts/elite.ts`: chamfered boxes, bevelled outlines (`prism`), a capped `band`, materials, ports, cables,
  blood lines, stitches, pistons. `hitOn` is a surface probe that cannot jump through the body (gear.ts `surfaceHit` does,
  from far out); `band` closes its runs (sdf.ts `strap` does not, and fins shoot out at every bend).
- `tools/bake/archetypes/elites.ts`: the eleven bodies and the nine helmets (props, so they shoot off).
- `tools/bake/eliteProps.ts`: weapons, the minigun's barrel cluster, the shield and its wing, the three back packs.
- `src/characters/elite/`: `ids`, `dims` (shield sizes, shared with the baker), `carry` (hands per unit), `geometry`
  (code-built plates and attachments), `kit` (fitted by the library to every body), `dress` (what the game calls).

Re-bake: `npx tsx tools/bake/bake.ts elite_trooper ... eliteHelmetTrooper ...` (names in `--list`). Elite bodies write their
normal atlas at 704 texels beside a 1024 colour atlas.

## Sizes

36 models, **29.4 MB** on disk (budget 30), largest file 0.85 MB. Bodies 12.5k to 15.5k triangles, 2.0 to 2.3 MB each.
Helmets 3.2k triangles with 384 atlases. A body is the usual draws plus one per mounted piece (gun, helmet, pack, carrier,
red lines), the belt one instanced draw.

## What the game calls (`characters/elite/dress.ts`)

| Call | What it does |
|---|---|
| `preloadEliteModels(ctx)` | Loads the eleven and their kit |
| `dressElite(enemy, id, ctx)` | Swaps in the Elite body (before plates are fitted); returns `{ spinner, wings }`; plays the reload whenever his soldier reloads |
| `bindElitePlates(enemy)` | Run by `EnemyManager.fitPlates`: the game's carrier, helmet and heavy plates become the pieces he wears |
| `setEliteAdaptation(char, kind, on)` | `coating`, `extinguisher`, `flashVisor`, `visorArmour`. Off on every spawn |
| `setEliteShieldCant(enemy, rad)` | Turns the shield edge-on |
| `reloadElite(enemy, seconds)` | The reload by hand (a Lab body) |

`spinner` turns about its local Z. `wings` are `[left, right]`, about local Y: `+angle` and `-angle`, `cant` (30 degrees)
spread, 0.53 pi folded.

## The shield

World size, matching the hit surface (`dims.ts` `ELITE_SHIELD_WORLD`): 2.2 m wide with the wings out, 1.2 m flat middle,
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
- Idle, walk, run, aim, fire, hit, stagger and death are the ordinary animator's, with a gait row each (`styles.ts`).

Dragging, extinguishing, executing, kicks, dives and vaults are not made.

## Gore

Ordinary flesh humanoids: caps, partial heads and neck stumps (rows measured in `gore/stumps`), ragdolls (counted as
armoured), wounds, wear and burning all as other soldiers. Helmets and carriers fly and shatter as the game's plates.

## Looking at them

- `/?sandbox=elites` the line-up (`view=front|three|back`); `&only=<id>` one (`view=head|headthree|close`);
  `&demo=walk|walkfire|reload|hit|kneel|fold|death`, `&adapt=...`, `&helmets=off`, `&plates=off`.
- `tools/scripts/elite-shots.mjs` (several views in one load), `tools/scripts/elite-gore.mjs` (plates, severing, ragdoll,
  wounds, burn, adaptations on the Test Range).
- `src/characters/elite/elite.test.ts`.
