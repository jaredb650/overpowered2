# The regular troops' subtypes

The owner's order (2026-12-27): stop shooting at the same four models. Each family keeps its colour, and one big shape says which
subtype a man is. **Built so far: the bodies, guns and gear, and how they are put on. Not built: how any of them fights, their place
in the waves, their plates as armour, their lines, or co-op.** Nothing in the game spawns them yet.

See them: `/?sandbox=variants&who=trooper` (or `gunner`, `brute`, `rocketeer`, or ids by name); options are in the page's header.

## The list

| Family | Subtype (`VariantId`) | What shows | What he will do |
|---|---|---|---|
| Trooper, blue | `heavyRifleman` | Plate on arms, thighs and shins, stepped helmet, long rifle | Two heavy rounds a burst, slower |
| | `machineGunner` | Belt across the chest, square box on the hip, belt gun | Short bursts on the move, long reload |
| | `lightGrenadier` | Tube under the rifle, five fat shells on a sash | A rifleman who lobs one at a man in cover, instead of hand grenades |
| | `runner` | No plate, no helmet, goggles up | SMG, always goes round the side |
| Shotgunner, brown and amber | `doubleBarrel` | No coat, only the front plate of the bucket | Sprints in, two blasts, long reload |
| | `slugGunner` | Apron of iron scales, very long barrel | One slug, out to about 25 m |
| | `drumGunner` | Banded breastplate, great shoulders, drum gun | Slow, armoured, keeps firing |
| Brute, dark red | `gunShieldBrute` | A steel wall round the rotary gun | Has to be flanked, or shot in the legs |
| | `cannonBrute` | Four shells standing on his back, one huge barrel | Slow exploding shells |
| Rocketeer, green | `heavyGrenadier` | Blast vest, crossed shells, six-shot launcher | Only grenades, and a pistol |
| | `smokeMan` | Hood, six smoke pots on his back | The same launcher, smoke to cover a push |
| | `flasher` | White welder's shade, white-tipped rounds, white-mouthed tube | An SMG and launched flash grenades: annoying, never harmless |

The owner turned down a hammer-carrying Brute ("the Wrecker"). Do not bring him back.

## Rank

A quiet layer, never a uniform: the owner does not want rank to be obvious (`rankLook`, `src/characters/variants/looks.ts`).

- **Conscript:** the light body (no shoulder, arm or shin plate). Without a helmet he has the flat field cap, or nothing. Never a beret.
- **Veteran:** magazine pouches on the plate and the belt, over the usual armour. Only a veteran who was issued no helmet wears the beret.
- **Everyone else:** as issued, with one of three helmets, so a squad is not one man four times.
- Only troopers wear caps and berets. The other families are told apart by their heads.

## Files

- `src/characters/variants/looks.ts`: the table, data only. `dress.ts`: puts it on a pooled body, all of it `untilReset`.
- `tools/bake/archetypes/variants.ts`: two light bodies (`trooperLight`, `gunnerLight`), the headgear and the worn pieces.
  `tools/bake/variantProps.ts`: the guns and the gun shield.
- Paint is the garrison's (`PAINT`), not the Foreclosure militia's.

## Rules the sculpting taught

- **One model a bone.** The Heavy Rifleman's plates and the gun shield are separate models so each can be shot off and leaves with a limb.
- **Find the body with `touch`, not `surfaceHit`.** A body's field reads a flat 1 outside its own box, so `surfaceHit` jumps through him and
  the piece floats beside him. From the side, start just outside the hip: further out the ray meets the hand.
- **A sash is a slanted slab cut out of a layer over the trunk** (`shellBelt`), kept off the arms. A loose `strap` between points came out ragged.
- **Plate over a lumpy coat goes on a smooth barrel** (`barrelPlate`): built on the coat it copies every cartridge under it.
- The Slug Gunner's skirt stops at mid-thigh: longer, his leg comes through; as flaps on the thighs it stuck out like boards.
