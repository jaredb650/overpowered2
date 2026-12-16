# The last fastening

![The short burst leaves the panel on, the shatter roll breaks it up and disabling the new motion throws it immediately. The remaining frames follow a scarred panel as a later hit frees it, then compare a dry and a wet landing.](emergent.webp)

The same chest plate that took four hits can hang by one corner. Watch the marks on the bent rail. The panel is already spent when it swings clear. The next shot can reach the exposed chest and interrupt the swing. A loose edge that catches an existing wet patch pulls a short trail across the floor.

## What happens

The game already dented and canted surviving plates, rocked them briefly when drawing a frame, and decided between shattering a broken piece and throwing it intact. [PlateDebris](../../../src/enemies/armor.ts) still takes the mesh out of the rig immediately. [PlateTether](../../../src/enemies/plateTether.ts) can now catch that same mesh in an existing debris slot. The scars, paint and attached marks travel with it.

- A non-boss, unscripted actor within 16 m needs a chest or abdominal slab that has survived at least two buckles. An ordinary non-piercing bullet must spend its remaining HP, and the existing shatter roll must leave it intact. Helmets, sleeves, custom worn props and direct breaks on a corpse keep their original handling.
- The last bend chooses the opposite upper fastening. Two damped rotations respond to gravity and the acceleration of the moving mount. The panel follows the bone through a fall while that character is still in use. An abrupt change in velocity, violent swing, ground contact or [nearby follow-up hit](../../../src/enemies/damage.ts) can free it. The loose tab holds for at most 1.05 seconds of world time. Starting an execution or recycling the character also releases the mount.
- The free panel carries its measured linear and angular motion into a gravity arc. A side sweep can deflect it. Its first floor contact can skip, score the floor, then settle. A second ray checks that there is ground at the actual edge before the [scrape](../../../src/render/Decals.ts) is drawn.
- The edge samples floor wetness once, with 5.5 cm of height tolerance. A wet landing disturbs the pool, loses less speed and can leave two progressively lighter wipes. A step in height or a sharp change in plane breaks that track. The wipes cannot seed another pickup. The original wet spot retains its normal lifetime.

Only four of the 48 debris slots can use the extra simulation at once. Each expires at 2.75 seconds. There is no new rigid body, draw object, network message, wound or damage decision. A moving piece makes at most one support query and one side query per update, plus one edge confirmation on landing. A settled piece stops querying. The original throw consumes the same random draws in either mode. The motion and new marks consume none of the gameplay random stream.

## In the range

The [input replay](../../../tools/scripts/gore4-emergent.mjs) places a stock 260 HP Brute at (0, 0, 4.75) facing a player at (0, 0.1, 9). It fixes the idle phase, aims at (0, 1.55, 4.75) and uses the SMG through the game's fire input. At 60 steps per second, hold from frame 24 until 45 and tap again on 58. The first round hit the sleeve. Chest hits on frames 29, 34, 38 and 43 left 26.5, 14, 1.5 and 0 of the plate's 39 HP. A roll at or above 0.520513 left this panel intact. The replay seeds each tick to reproduce that choice. The normal game can produce either result.

| Run | Observed outcome |
| --- | --- |
| Short burst, release at 36 | 14 HP left on the chest panel. It stays bolted. |
| Same full burst, seed 127 | Roll 0.4558. Shards on frame 43. |
| Seed 1529, `emergent4=0` | Roll 0.7136. Ordinary intact throw on frame 43. |
| Seed 1529, no extra tap | Held at 43, released at 105, floor at 121. |
| Seed 1529, tap on 58 | Held at 43, released at 58, dry scrape at 72, settled at 121. |
| Same tap, staged spill | Roll 0.8294. Wet landing at 72, wipes at 78 and 84, settled at 123. |

The wet run adds one ordinary 0.66 m spill at (−0.9, 0.03, 4.27) on frame 44. It tests contact with existing liquid. The burst did not produce that spill. Wet and dry resting positions differed by 23.6 cm. The wet, dry and disabled captures had identical hit points, frame numbers, armour results and health. Frame 58 hit skin and reduced health from 260 to 235. All six captures reported no browser or WebGL errors. Draw order and other effects can change which random number the original shatter decision sees.

The handoff at `tools/out/gore4-1213/emergent/` includes `straps.mp4`, the six tracks in `tracks.json`, the test output and encoding scripts. The film pairs a cropped player view with a close camera on the same simulation, then repeats the action at quarter speed. The side view keeps the painted edge and the later floor contact in frame better than a frontal orbit. The arm and carried equipment still obscure the edge for a few frames. The loose piece approximates its shape with a slab, with no collision against the wearer or other moving bodies. Floor marks are world-space. A moving platform can leave them behind. The capture uses development graphics and fixed stepping. It measures timing and motion, not performance.

## Reproduction

Use a checkout with Animation Studio and point `GAME` at the feature checkout. Set `PORT` to the private game port and `OUT` to a fresh task output directory. Omit `TETHER_POOL` for the dry comparison, omit `TETHER_NEXT` to let the swing complete, or set `TETHER_SEED=127` for the shatter control. `emergent4=0` or `gore4=0` restores the old throw. `transfer4=0` keeps the swing and dry scrape.

```sh
TETHER_NEXT=58 TETHER_POOL=1 npm run anim -- sheet --port "$PORT" --url '/?map=range&gore4=1' \
  --wait 550 --frames 38 --every 48 --script "$GAME/tools/scripts/gore4-emergent.mjs" --out "$OUT/studio"

TETHER_NEXT=58 TETHER_POOL=1 TETHER_FRAMES=146 TETHER_ALL=1 node tools/shot.mjs --port "$PORT" \
  --url '/?map=range&gore4=1' --w 1376 --h 860 --wait 600 --script "$GAME/tools/scripts/gore4-emergent.mjs" \
  --out "$OUT/movie/end.png"
```

From the feature checkout, 123 tests passed across the following ten files. These include pivot stability, interruption, reuse, capacity, side contact, wet and dry transfer, a missing ledge, settling at 30, 60 and 120 Hz, and random stream parity.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/enemies/{plateTether,armor,armorFit,damage.coop,damage.bore}.test.ts \
  src/gore/{corpseArmor,armourMarks,wetContact}.test.ts src/render/{PlateMotion,Decals}.test.ts
```
