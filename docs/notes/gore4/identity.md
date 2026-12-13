# Damage identity

![Trooper surface study. Each row compares the old treatment at 1.9 seconds with the new contact at 67 ms, 250 ms and 1.9 seconds.](identity.webp)

The existing wound planner already chose entry, exit, gash, burn and graze sizes. Existing swells, wear, lighting, blood and close-up folds are visible in this comparison. The new [surface treatment](../../../src/characters/anatomy/identitySurface.ts) adds a directional pattern and relief to the nearest relevant mark. The [release](../../../src/fx/recipes/contactFlecks.ts) uses the game's GPU chip and streak layers. Both run on world time.

| Family | What to look for | Nearby material |
| --- | --- | --- |
| Rapid | A one-sided wipe around the puncture. Close repeats widen the wet tail. | Two quick thread ends |
| Heavy | Broad raised ridges split outward over 149 ms and slump back. | A second release of larger pieces |
| Spread | Separate pitted edges. Neighbouring arrivals increase the soak between them. | Small staggered fans from the individual landings |
| Blunt | A pale compressed centre gives way to a mottled violet rim over 720 ms. | A low scatter of dry grit |
| Edge | A narrow secondary score tapers along the real cut. A highlight follows the leading lip. | Fibres lift successively along the cut |
| Blast | Uneven radial streaks open behind a short hot front. | Ash and hot plate fragments |
| Heat | A curling, cracked crust advances for 800 ms and cools by 1.56 s. | Slow flakes alternate with rising embers |
| Energy | Blue forks race away, leaving glassy dark tracks as the charge fades. | Two short fans of cyan streaks |
| Vehicle | Paired scrape lanes lengthen along projected travel, with angled ridges and a rubbed perimeter. | Two trails of dark crumbs |

## How it survives

[WoundPlanner](../../../src/gore/wounds.ts) sees standing and downed bodies. It tags each placed mark and requests a single release at the first contact, including for an event that also opens an exit or produces fragments. Area shock and centre-only collisions use a facing capsule for a dry burn or non-cutting graze. An absent direction or missed capsule leaves no extra mark. These estimates never assign a bone to the damage event, apply strain or create an entry or exit.

The existing 32 × 32 bone texture has space for one more texel per active mark. Each holds two components of the bind-space tangent, a family with a local repeat stage, and the time of contact. Stage growth checks distance, surface orientation, sheet separation and region. It saturates after three increments. Ordinary paint merging into an imprint keeps its time. The records follow slot moves, body snapshots and detached copies. Reset clears them. The extra snapshot storage is 16 bytes per used slot, up to 512 bytes. The stage belongs to the current 32 marks. Recycled marks lose their family even if [deeper material loss](anatomy.md) survives.

Near and middle characters run the treatment. The distant shader and baked colour keep their existing approximation until detail returns. A pixel chooses one patch, so overlapping marks can hide an earlier response. The effect adds no new body geometry. Flecks can activate an otherwise idle GPU ring. They use a local seed, take no collision queries and expire within a second. A frame can emit up to 56 flecks. Contacts beyond 8 m reduce their count and stop once 22 have been used. Beyond 24 m they emit none.

## Evidence

The [range script](../../../tools/scripts/gore4-identity.mjs) uses a Trooper with raised health. For the close-up study it sends measured skin samples or centre-based events through `ctx.enemies.applyDamage`, holds the pose and advances the material and particle clocks. It clears unrelated particles and replays only the flecks requested by each hit. Rapid uses two contacts. Spread uses four lighter contacts from farther away so the surrounding surface remains visible. The other rows use one event each. Both passes reported the same initial damage per row, no browser errors and WebGL error code zero across 54 draws. The left column uses `identity4=0` on the same build.

The local handoff in `tools/out/gore4-1213/identity/` contains `contacts.json` and `range.mp4`. The player-camera clip uses real input and unfiltered effects. Its four 36-frame captures play together at 60 Hz, repeated four times. The prior and current SMG each registered one hit on the first frame. The Awl registered one, and the shotgun six. The HUD and flashes can hide the subtle wipe at play speed. The darkened dry marks and the narrow vehicle scrape read more clearly under the range light than the first pass, which let the ordinary graze project a large pink stain.

The other six families use controlled damage events in this study. The vehicle row tests the Jackal's melee roadkill event shape, without driving the vehicle. The tread is stylised and can clip at a region boundary. Flecks start at the world contact and do not follow a rapidly moving body after release. These are development captures with fixed stepping. They do not measure frame rate.

## Controls and exceptions

`identity4=0` or `gore4=0` disables the pass. Existing armour rejection, low gore, machines, rubber and flash loads, status-only damage and explicitly staged stabs, slices, head bursts and death seizures receive no extra response. A blade seam that never submits a wound stays on its existing path. Loose parts receive tags for the wound types their own planner already accepts. New events without an identifiable projectile class default to rapid. The [mapping](../../../src/gore/damageFamily.ts) distinguishes a pellet load from a slug and a collision from a shot fired by a vehicle.

The 14 focused files passed 193 tests, including a five-minute restore and detached copy on the Trooper model. Run from the feature checkout.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/{damageFamily,wounds,cavitation,blood,pelletSwell,stabHole,woundPouring,katana,armourMarks,bladeGash}.test.ts src/characters/{cavitate,surfaceWounds}.test.ts src/characters/anatomy/{strata,damageMemory}.test.ts
```

From a checkout with Animation Studio, set `GAME` to the feature checkout and `PORT` to its private game port. Use a fresh output directory per run. For the other gameplay captures set `IDENTITY_PLAY` to `awl` or `shotgun`. Repeat with `identity4=0` for the comparison.

```sh
node tools/shot.mjs --port "$PORT" --url '/?map=range&gore4=1&identity4=1' --w 840 --h 540 --wait 50 --script "$GAME/tools/scripts/gore4-identity.mjs" --out "$GAME/tools/out/identity-check/matrix/end.png"
IDENTITY_PLAY=smg npm run anim -- sheet --port "$PORT" --url '/?map=range&gore4=1&identity4=1' --wait 50 --frames 36 --every 16 --script "$GAME/tools/scripts/gore4-identity.mjs" --out "$GAME/tools/out/identity-check/player"
```
