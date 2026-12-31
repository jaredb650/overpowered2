# World

`createWorld(ctx)` in `src/world/index.ts`. Call `await world.build(onProgress)` once at load, after physics and render exist.
Then call `world.update()` once per frame in the world slot, and `world.reset()` on a new run. Sandbox: `/?sandbox=map`.

## Maps

`src/world/map/maps.ts` holds one `MapDef` row per map, and `World` only reads that row. `?map=crucible`, `?map=killhouse`, `?map=outpost`, `?map=fort` (Outpost Defense's fort: `docs/notes/fort.md`) or `?map=office` (both survival modes: The Office below) picks one.
The default is `crucible`, the swarm game. The Kill House is the map of Endless Humans, picked from the menu under Play / Survival. `selectMap()` takes
the map from `ACTIVE` in `contracts/select.ts`: `docs/notes/contracts.md` has the URL rules. Add `&map=killhouse` to any sandbox that builds a world.

**"No climb" surfaces.** Wrap any builder calls in `kit.noClimb(() => ...)` and every collider they make refuses the player's
wall climb (`physics.markNoClimb(collider)` does it for one collider made outside the kit; `physics.climbable(collider)` reads it).
A jump at such a face still mantles if the ledge is in a jump's reach, and wall runs and kicks off it still work. Use it on a face
a lesson needs out of one jump's reach, since one jump plus a climb reaches a ledge about 5.5 m up (`docs/notes/player.md`).

# Walls, gates and shacks

Piece 4 of `docs/proposals/outpost-defense.md`. Reusable pieces any map places; the fort map will be built from them. Files:
`src/world/structures.ts` (everything), the builders in `src/world/map/spec.ts`, tests in `src/world/structures.test.ts`.
Try them on the Test Range (`/?map=range`): a run of four segments with a gate, from (-26, 0) to (-6, 0), and a plank and a sheet
shack outside it at (-10, -9) and (-22, -14). `spec.view('walls')` looks at it. The lab's `Wall segment` button puts one more across
the crosshair.

```ts
spec.wall(-26, 0, -18, 0);      // pillar centre to pillar centre: cut into segments about 4 m long, a pillar at every joint
spec.wallGate(-18, 0, -14, 0);  // a steel gate between two pillars. Runs that share an end share the pillar
spec.wall(-14, 0, -6, 0);       // optional last argument: the floor y, so a ring can stand on a terrace
spec.shack(-10, -9, 0.3, 'planks');   // or 'sheet'. 3.2 x 2.6 m, 2.3 m tall, door on its +Z side
```

`spec.wallGate(ax, az, bx, bz, y, true)` makes a **lift gate**: guides and a head beam over its pillars, and a leaf that rises 3.4 m
(no collider, nav open) while the player or an ally is within `GATE_OPEN` (4.5 m) of its middle, and drops once none is within
`GATE_SHUT` (6 m) and nobody stands in the gap. `objects.walls.setOpen(gate, open)` and `isOpen(gate)` drive it by hand (a mode can shut
the gates for a wave). Blown is blown, open or not; a repair brings it back shut. The fort's gates are all lift gates.

**Drawing.** Pieces are drawn in 72 m squares on the static map's grid, one mesh per material each, redrawn on the next `update` after
any piece in the square changes stage or a gate moves. The fort's 220 pieces are 55 to 67 meshes. A standing wall and its pillar
are all `concrete` (the caps and the slits' throats are tinted), so the common case is one material.

A wall is 3 m tall and 0.5 m thick on 0.8 m pillars. `WALL.catwalk` (1.7 m) is the deck height for a walkway behind it: a standing
eye clears the top by about 0.3 m.

**Styled walls.** `spec.wall(ax, az, bx, bz, y, style)` and `spec.wallGate(..., opens, style)` take a `WallStyle` (structures.ts): its
height, thickness and pillar, and its top. `top: 'crenels'` builds a battlement: the body up to `sill`, then in every segment a crenel
(a gap `crenel` wide, the segment's middle) between two merlons, each with a loophole slit `slit.w` wide from `sill + slit.y0` to
`sill + slit.y1`, and a solid cap stone. `top: 'port'` is the body alone, a low wall to fire over. Pillars rise with the wall (the first
run to reach a pillar's spot sets its style). The fort's (`FORT_WALL`, `FORT_PORT` in its plan) are 5.65 m and 0.8 m on 1 m pillars,
sill 4.95: the fort map builds the catwalk behind them at 3.8 m. A styled wall's damaged stage is holed low and bitten, one merlon gone;
breached leaves stubs 55 and 32 % of the sill high.

**Health scales with length**: a wall segment's stages are `HEALTH.wall` times its length over `WALL.segment` (4 m), whatever its
height, so a breach in the fort's tall walls costs what one in a plain wall does (the gap a breach opens is body-sized either way).
Gates and shacks keep their numbers.

| Kind | Stages | Collision |
|---|---|---|
| Wall segment | intact (300), damaged (300), breached | Intact: one slab. Damaged: two loopholes at chest height you can shoot through, the top bitten down to 2.45 to 2.75 m, still no way through. Breached: stubs at each end and 0.22 m of rubble, a 2.5 m gap a body walks through |
| Gate | intact (400), breached | A 0.2 m steel leaf, then nothing: the leaf lies flat beside the gap, for show |
| Shack | intact (120), breached | One solid box (the boards are skin), then 0.22 m of rubble. Its boards, posts, door and roof fly off as debris |

**What wears them.** Every blast goes through `Combat.blast`, which calls `world.objects.damageExplosivesInRadius`, so rockets,
grenades, tank shells, autocannon rounds, call-ins, enemy RPGs and bombers all reach them without any change in the weapons. A
barrel or tank going off wears them from `Objects.detonate`, because Combat skips the world for a blast the world set off. Each piece
takes the blast's damage scaled from 1 at its nearest point down to 0.4 at the edge of the radius. A tank shell (`tank_cannon`)
counts 4 times. Damage a stage cannot take carries into the next, so a big enough blast goes straight through. Small arms, melee and
flame reach the world through `damageExplosive`. That does nothing to walls and gates, and chips a shack at a quarter of the
damage; blasts count 1.5 times on a shack. Roughly: a player rocket against a wall face is a third of a stage, two enemy tank shells
take a stage, one rocket flattens a shack, five open a gate. Every stage change plays dust, chips and smoke, with
`concrete_crumble` and `explosion_debris` for a wall, `metal_groan` and `metal_clang` for a gate, `impact_metal` for a shack.
No new sound ids.

**Debris** (`src/world/debris.ts`, `objects.walls.debris`). A shack that falls throws its standing stage as real Rapier boxes: every
board (in pairs, about half of them snapped in two), each corner post, the door and the roof sheet, about 60 pieces, from where they
stood. A wall dropping a stage knocks off 7 lumps (14 on a breach). Pieces fly away from the blast that did it, faster the closer and
bigger it was (to about 12 m/s and up); a shack shot down by small arms just falls in. They tumble, pile on each other
(`CG.Debris` against `CG.World | CG.Debris`, never the player or bullets), give their body back after 0.6 s slow or 8 s in the air, lie
there 16 s and shrink away in 1.2 s. A later blast throws resting wreckage again (`Physics.radialListeners`), so a pile can be blown
about. Caps (`DebrisTuning`): 90 bodies in flight (a new piece freezes the oldest where it is), 160 pieces per material (the oldest
goes). Drawn as one instanced unit box per material (`plywood`, `rust`, `steelDark`, `concrete`) under `walls.debris.root`, which
Objects adds beside the structures: 4 draw calls at most. `world.reset()` clears it. Measured in the fort's map sandbox: one shack is
60 bodies, frame CPU 4 to 8 ms while they fly; four at once hit the 90 cap.

**Nav.** Pieces go up after the nav sample (`World.build` calls `objects.walls.attach(navGraph)`), so the floor under each one is on
the graph. `NavGraph.setBlocked` counts blockers per node in an oriented box: the flow field does not step onto a blocked node,
`locate` skips it, and `groundHeight` falls back to the physics ray there, which reports the wall, so a crowd pressing on it stops.
`RouteFinder` reads the same `blocked` array, so soldiers' and allies' routes close and open with it. A piece blocks a cell either
side of its line until it is breached; pillars stay blocked. Any change makes the next flow pass a full one, and that pass forgets
the nodes it could not reach, so nothing keeps a way through a wall that has just been repaired. This is cheaper than a nav link
per breach, and it works for a breach anywhere along a run.

**Repairs** (for the later shop). `ctx.world.objects.structures` lists every piece as a `Structure` (contracts.ts):

```ts
const piece = ctx.world.objects.structures![i]!;
piece.stage;            // 'intact' | 'damaged' | 'breached'
piece.health; piece.maxHealth;   // this stage's
piece.repair(4);        // up one stage over 4 s, or a chipped intact one topped up. False if whole or already under way
piece.repairing;        // 0..1, or -1
const off = piece.onStageChange((stage, from) => { /* riot police to the breach, a HUD marker */ });
```

Any damage stops a repair. The last moment of a repair out of a breach waits until nobody (player or enemy) stands in the gap.
`world.reset()` puts everything back up whole.

## Proving it

```
nice npx vitest run src/world/structures.test.ts --testTimeout=60000
node tools/shot.mjs --url "/?map=range" --script tools/scripts/walls-live.mjs --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/walls/x.png
```

The tests run real Rapier and a real nav graph: thresholds and carry-over, falloff and the tank multiplier, small arms against each
kind, rays and capsules through every stage, the flow field and RouteFinder across a wall that only the gate or a breach crosses,
opening on a breach and closing on repair, and repairs with listeners, interruption and an occupied gap. The live script wears a
segment with real blasts to damaged and breached, sends a husk through the breach (it walks the gap at x -19, not round the run's
end), flattens the plank shack with one rocket, blows the gate with five and repairs a breach. 0 console errors, 115 draw calls on
the range.

## The Office's signs

Every sign on the map is an object a real place would order, fit and maintain. The jokes are in the words. Code: `office/signage.ts`
(the objects and where they go), `office/hoarding.ts` (the billboard), `office/signs/` (`art.ts` the pictures, `pictures.ts` crest and
pictograms, `lettering.ts` the typeface). `kit/signs.ts`, the glowing boxes, is still what every other map uses.

**Signage Standard ES/9** (the Bureau's Estates Directorate):

- Crest: a shield with a rubber stamp over three sheets. One typeface, Bureau Sans, drawn in code: sentence case, on the canvas (`say`)
  and as cut metal (`strokes`). It throws on a letter it lacks. Shops use the system's serif and sans faces. No font file ships.
- Colour is the floor: ground floor teal, first floor rust orange, plant and lift grey. Green is a way out, red is fire, blue is the car park.
- Rooms have numbers. G01 Reception, G02 Waiting area, G03 Records, G04 Break room, G05 Server room, G06 Copy room, G07 Stairs, G09 Supply,
  G10 Cubicles; 100 Stairs, 101 Director, 102 Print room, 103 IT, 104 Executive suite, 106 and 107 Meeting A and B, 108 Open office; R01 the roof.
- Nothing is lit that a facilities manager would not pay to light. No people, no real brands, no glowing outlines.

| Sign | Put up by | What it is | Fixed | Lit |
|---|---|---|---|---|
| Building name, crest | The Bureau | Cut letters 0.74 m high along the parapet | On pins, letter by letter | Opal faces at night, three lamps over it |
| Canopy, reception desk, reception board, lobby board | The Bureau | Cut letters 0.07 to 0.27 m; walnut boards | Pins, rods | No |
| Room plates | Estates | 340 x 230 mm plate, number, name, card; brass for the Director; a free / in use slide for the meeting rooms | Beside the door, middle at 1.55 m | No |
| Directory, evacuation plan | Estates | Slotted board by the stairs; plan drawn from `plan.ts` with "You are here" | Standoffs | No |
| Direction panels | Estates | 2.2 m panels with arrows and pictograms, both sides | Two rods from the ceiling, middle at 3.05 m | No |
| Stairs and lift flags | Estates | Square panels standing out over the corridor | Bracket, 2.75 m | No |
| Exit, fire escape | Fire officer | Shallow steel box, running figure | Over the door | From inside, dim |
| Extinguisher and call point plates | Fire officer | Red plates; a call point to press | Over the thing | No |
| The lift is under review | Estates, form LR-9 | Laminated notice with eleven years of findings, on the hall wall and by the doors on each floor; a folding hazard stand | Tape | No |
| Now serving, take a number | Public counter | Red LED segments in a steel box; ticket dispenser with its notice | Arms; on a table | LED only |
| Compliance, morale, triplicate, breakages, thank you | The Bureau | Posters in snap frames | Wall, 1.75 m | No |
| Break room sheets, "Smile" stickers | Staff; Audit | Paper on a felt board; 2 small stickers | Pins, glue | No |
| Car park | Operated by the office | Tray sign with a P and letters, height bar and level panels over the ramps, tariff, pay here, queue plate, road signs on posts | Brackets, chains, posts | One lamp over each tray |
| Loading only, high voltage, parcels, no loitering | Estates | Enamel plates, rust at the screws | Screwed | No |
| Bus stop, timetable, street name | District Transit; the district | Flag on a pole, timetable, plates on short posts | Pole, shelter | No |
| Ten shops, west to east | Their owners | Pell & Daughter, Late Noodle, The Gallery, Ostrow & Co., Travel Centre, The Second Counter, Threefold Print, Tidewell Dry Cleaners, Lund Opticians, The Adjourned: painted boards, panels or cut letters, hours on each door, four hanging signs | Fascia | Swan-neck lamps; Late Noodle and the "Bar" are the map's two neon tubes |
| The billboard | Overlook Outdoor | The AUNTIE poster, 11.6 x 5.6 m of paper in sheets on both faces, framed, contractor's plate under it | `parkour.ts` `SIGN`: a face of 13.2 x 6.4 m, both sides to run along, bolted between a braced post on each roof | Four lamps a side |

- **Printing.** All 115 pictures are on one canvas, packed when the module loads, so texture coordinates are final when a sign is
  written. `print` is ink under the room's light, `printLit` the same sheet lit from behind, `signPaint` the
  lobby's cream letters (lighter than real paint so they read from the doors at night, but only the room's light shows them), `display` the monitors' screen, `hoarding`
  the poster. The map brings these itself through `MapDef.materials`; `World.material` asks it first. **For another map to take the look
  up**, give its row in `maps.ts` a `materials` that returns `officePrint(ctx)`, or a sheet of its own made the same way, and place the
  signs with `signage.ts`.
- **The poster** is `signs/auntie.webp`, 273 KB, loaded with the map. Until it is down, or if it fails, both faces are bare off-white paper.
  At 1440x900 the headline reads from the far side of the street (60 m), "The home observer" from about 28 m, the bottom strip from about
  12 m, where the skybridge does not hide it.
- **The billboard touches neither roof's edge.** Its lower edge is at 10.1, 20 cm over both copings. Under it, only between the parapets, runs
  a girder 60 cm high: a runner off the roof is lower than the face, and without the girder the wall run does not catch.
  `office-structure.test.ts` measures the poster as drawn and the air round it.
- **Breaking.** Signs are furniture in thin items. A wall's collider stands 6 cm off its drawn face (`SKIN`), so a flat sign says so with
  `skin` in its `ItemSpec` and its own collider comes out past it; without that rounds stop at the wall first. `office-map.test.ts`
  checks every one. Inside `item` write with `b.g`, never a `g` taken before it: that one still draws into the building.
- **Cost**, against the build before: 400,000 triangles for 380,000 (the test's limit was 401,000 then), 184 baked lights for 178, 44 meshes
  for 41, the same colliders and navigation; 5 to 7 more draws in a view; 40 MB more texture memory on High and Medium (the
  pictures are laid out on 4096x3616 and painted at 0.6875 of that, 2816x2486: from a metre off nothing looks softer, at a half the
  small print breaks up), half that on Low and in safe graphics; the map loads about a quarter of a second slower.
- `tools/scripts/office-signs.mjs` looks at every sign close up and from where a player first reads it, by night and day.

## Known limitations

- **Bullet holes and scorch marks stay where a wall was.** Decals have no clear-by-box, so they hang in the air over a breach.
- **Enemies have no collider.** One crowded into the band beside a stub can clip its edge by about 0.15 m. A repair waits for the gap
  to clear, but only checks the player and enemies, not ragdolls or allies.
- **Rubble is low enough to walk over but not exactly under the feet.** Enemies walk at the nav floor (0), 0.22 m into the rubble.
- **The minimap does not show pieces.** It is charted from the nav graph before they go up.
- **Blasts do not care which side they hit,** and do not need a line to the piece. A rocket in the yard wears the wall behind a shack.
- **One mesh per stage, not a gradual wear.** Within a stage the look does not change as health falls.
- **No ramps or jump pads over a damaged wall yet.** That is the engineers' job, in the wave director piece.
- **Tuning is a guess.** Health and the tank multiplier have not been played against real waves.
- **Debris is one box per piece,** stretched from a unit cube, so a plank's texture is squashed. Pieces make no sound when they land.
- **Debris that was frozen at the body cap hangs where it was** until it shrinks away, sometimes in the air.

# The Kill House

A roofless concrete shoot house in a walled yard, 71 x 71 m inside the perimeter. Files: `src/world/map/killhouse/`.

`plan.ts` holds every number and is authored as one quarter turned four times. North side first, `rot(i, x, z)` carries it clockwise.

```
 yard, 8.4 m wide: 4 bay gates on the sides, 4 sally ports on the cut corners, 3 T-walls per side
 |  1 TYRES   2 LANES      3 CRATES |     corners 10.5 m square, 4 exits each
 |  8 PLANT   ring/COURT   4 STREET |     halls 28 x 10.5 m, 6 exits each, a ramp along the shell
 |  7 TILES   6 PLYWOOD    5 SANDBAGS|    ring corridor 4.6 m wide, court 17 m square under the floodlight tower
 catwalk ring at 4.5 m on the ring walls, 4 ramps, each with a pier and a bridge
```

Why the plan looks the way it does:

- **It is a pinwheel so nothing lines up.** Each court door sits on the far side from the ring door it faces. Otherwise court, ring
  and yard doors fall on one radial line.
- **Ring doors stop at the court's corner.** Any further out and a line runs through two of them down the length of the corridor.
- **Divider doors are flush with the shell and in line with the ramp.** Sprint through one and you go straight up.
- **Corner rooms have centre cover above eye height.** The hall doors around a corner share one 45 degree line through that spot.
- **Corner gates are flush sally ports, not bays.** Opposite corners are the two farthest places on the map, 82 m apart in a
  straight line, so a bay behind each only made the longest walk longer.
- **Corner rooms have a yard door on both outer walls and halls have one either side of the gate.** One door per hall put the
  longest walk at 98 m. Two brought it to 90.
- **Three T-walls per side.** A straight line can thread two but never three. Two more per side near the corners took the 95th
  percentile sightline from 35 m to 32 m, but they made a wedge around every shell corner, so they went.
- **The catwalk is a ring, with no arms out to the shell.** The arms were the far end of a 108 m walk to nowhere.
- **Cover is flush against a wall or at least 3 m clear of everything.** Nothing in between, because that gap is a nook.
- **Colliders are all boxes.** Panels, paint, plinths, target stands, pipes and rails have none. A wall's collider sits 6 cm proud of
  its core and everything visible fits inside that skin.
- **One floor collider** runs under the whole site, so no sprint crosses a seam.

Nav uses `levels: [0, deck]`, so cover tops and wall tops are not floor. A player standing on one seeds the flow field at the nearest
real floor. Spawns are authored in `killhouse/index.ts` (`spec.spawns`), not derived. The minimap is a vector plan (`spec.plan`), which
also lists every door, wall and block for the verifier.

## Proving it

```
nice -n 19 npx tsx tools/scripts/killhouse-headless.ts 300      # real Rapier and the real Player, no browser, about a minute
OP2_SKIP=1 OP2_VIEWS=room1,room2 node tools/shot.mjs --url "/?sandbox=map&map=killhouse" --script tools/scripts/killhouse-verify.mjs --out tools/out/kh.png --wait 1500
node tools/shot.mjs --url "/?map=killhouse&autostart=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/killhouse-playtest.mjs --out tools/out/kh-play.png --wait 500 --timeout 240
```

`src/world/verify-killhouse.ts` holds the checks. `window.__op2.verify()`, `.sweep()` and `.fuzz(seconds)` run them in the sandbox.
`killhouse-read.mjs` stands enemies in the dark spots and `killhouse-boot.mjs` compares boot times between maps.

The table comes from the headless run. The same checks in real Chrome on the final build gave identical numbers.

| Check, real Rapier and the real Player at 12.5 m/s | Result |
|---|---|
| Colliders | 158, every one a box |
| Longest walk anywhere | 89 m walked, 94 m along the nav grid. Opposite yard corners, 82 m apart in a straight line |
| Longest route from any spawn to 19 spots on both levels | 87 m, 0 flow failures |
| Nav | 4507 nodes, floor 3604, deck 724, ramps 179. Nothing else counts as floor |
| Doors | 36. 24 at 4.00 m, 8 at 3.94 m (flush with the shell), 4 at 5.00 m |
| Narrowest gap anywhere on the floor | 3.04 m, none under 3 m. Gate bays and spots beside barrels are not counted |
| Runs through doors, both ways, 3 offsets, 5 angles to 40 degrees, with and without a dash | 1338 of 1338 got through, worst 0.06 s lost |
| Runs along every wall and block face, leaning 6 degrees in | 101, 0 catches, 0.83 of top speed made good |
| Runs out of each gate bay | 12 of 12 |
| Ramps foot to pier, deck ring end to end across its seams | 8 of 8, 0.89 of top speed at worst |
| Holes in the floor, rays out of the perimeter below 24 m | 0, 0 |
| Sightlines between standing eyes at least 18 m apart | 95% within 34 m, 13% over 30 m, longest 46 m. The long ones are slim lines through three doors |
| Pickups | 27, one or two in every space, 3 mega health spots on the deck corners, none stranded |
| Random hands, 6 seeds of 300 s | 0 frames inside geometry, 0 falls, 0 trapped, up to 7.7 m high |

Real game, waves 1 and 2. The bot holds a station for 30 s, then moves on. Far means over 30 m by path, counted among bodies at least
20 s old. `KH_PASSIVE=1` holds fire, because a bot that shoots kills nearly everything before it can be counted.

| Run | Result |
|---|---|
| Passive, 1280x720, 52 enemies | 0 seen at spawn, spawn path 29 m minimum and 53 m mean. Far at 20 s: 0, 3, 0, 0. Far at 30 s: 1, 1, 0, 0. Over 50 m: 0 |
| Shooting, 1440x900 at 2x, 61 enemies | Waves 1 and 2 cleared, wave 3 at 124 s. 0 stuck, 0 off the graph, 0 page errors. Spawn path 33 m minimum, 57 m mean |

Seen at spawn counts a clear line to the player's eye, whichever way they face. The shooting run scored 6 of 61, about one pack, and the
spawner allows entrances behind the camera, so that is not proof of a spawn in plain view. Earlier runs scored 0 of 84 and 0 of 52.

One far body was a trooper holding at range in a gate bay. The other stalled for at least 8 s against a door jamb, then recovered. No
body stood on a wall top or left the map. Before the `groundHeight` change a husk got stuck on a wall top.

Boot, back to back on the same loaded machine (load average about 15), real game, 1280x720:

| | Crucible | Kill House |
|---|---|---|
| Page load to playing | 24.2 s | 11.4 s |
| World build, all in | 20.6 s | 5.9 s |
| Light bake | 19.4 s | 5.4 s |
| Nav | 3.4 s | 0.2 s |
| Static triangles, colliders, baked lights | 661k, 1712, 281 | 128k, 150, 75 |

Timings swing widely with load: the same Kill House bake took 0.6 s on one quiet run. Compare within a run, not across runs.

## Tuning knobs

| Where | What |
|---|---|
| `killhouse/plan.ts` `KH` | Wall lines, heights, door widths, the corner cut. `chamfer` cannot go under 59 without the yard corner lane dropping below 4 m |
| `killhouse/plan.ts` `quarter` | Door positions. Change one and rerun the proof: the sightlines depend on doors not lining up |
| `killhouse/rooms.ts` `d.fill` | Room light. Keep it well off the walls, because a light 1.4 m from a wall burns a hot spot into it |
| `killhouse/index.ts` | Player spawns, drop points, flyer points and the named views |

## Known limitations

- **Feel has not been played by a human.** Every number here comes from bots. Whether it reads as weighty needs the owner's hands.
- **Frame rate is unproven.** Every run shared the machine with other agents. One 1x run held a 16.7 ms median, a 2x run under heavy load
  showed 50 ms. Neither says what an idle M1 does.
- **Bosses are untested here.** Only waves 1 to 3 have been run. A Juggernaut is 2.3 m wide and a Titan nearly 5 m, against 4 m lanes.
- **Sightlines overshoot the brief in places.** 13% of the long ones are over 30 m. They are slim lines through three doors, up to 46 m.
- **Enemies can leap onto a ramp from its open side.** 12 of about 300 tested routes use that vault. Everything else is a plain walk.
- **Players can stand on wall tops and cover.** Enemies path to the nearest real floor under them instead.
- **Enemies clip door jambs.** They have no collider and only check the floor every 0.3 m, so a crowd can push one a little way into a
  wall end, where it can stall until its unstick logic moves it. Doors flush with the shell have no stub to clip on that side.
- **The perimeter is invisible from 7.5 m to 26 m,** to contain rocket jumps. Rounds fired at that part of the sky hit nothing you can see.
- **Spawner path bands (40 to 80 m) were tuned for The Crucible.** They work here, but they are not this map's numbers. They belong to `src/enemies`.
- **`setReactorState` does nothing here,** because the map has no reactor.
- **Enemies treat wall tops and cover as no ground.** `groundHeight` returns NaN for a flat surface that is not a listed level, which
  is what stops anything leaping up to stand on a wall. A body that does come down on one falls through and is put back by the rescue
  below the floor.

# The Outpost

The mission's map, at `/?map=outpost`. Files: `src/world/map/outpost/`. docs/campaign/MISSION.md section 2 is the plan, `outpost.places.ts` has every mark, and `parkour.ts` has every size. To play it: `/?contract=outpost&map=outpost&mission=outpost&autostart=1`, with `&beat=<id>` for anywhere.

| File | Holds |
|---|---|
| `plan.ts` | Every number, the rooms, the roads, `carve` |
| `site.ts` | `Site`: walls as footprints, stairs, `barrier`, sandbags, crates. Everything below is built with it |
| `apron.ts`, `wall.ts` | Outside: the cut, the lanes, the wreck, the south wall, the towers, the Gate Yard |
| `citadel.ts`, `rooms.ts` | Slabs and walls of both wings, then what makes each room itself |
| `deep.ts` | The Coolant Hall and the gallery, where the lips are |
| `stack.ts` | The Stack, the War Room, the roof |
| `proof.ts`, `outpost-map.test.ts` | The proof sheet |

Why it is built the way it is:

- **A wall is a footprint.** `Site.wall` takes the rectangle a wall stands on, so a 1 m partition and the 4 m band beside the Stack are the same call. It breaks round its openings, and each side dresses itself from the room it faces.
- **Scripted doors take their holes from `DOORS`.** The door's collider comes from `campaign/doors.ts`. The map leaves the hole, with its head and jambs, and nav is sampled before any door exists, so every doorway is on the graph and `routes.setClosed` shuts it for walkers.
- **`Site.barrier` stops a player and nothing else.** It is `CG.Barrier`: on the player's mask only, off every ray, and it touches no body. The men on the south wall fire out over a line the player must not cross, which an ordinary invisible wall would stop. Bullets, rockets, nav and light all pass.
- **Everything over a gap hangs below the lip or has no collider.** The bridge stumps are steel you cannot stand on. The wreck is one box, with the wing and fin off it and no collider on them, because anything against the hull is a leg up that kills the lesson.
- **"No climb" where a climb would skip a lesson.** The wreck's hull (`apron.ts`), the pit's far wall (`citadel.ts`) and the trench's far deck end (`deep.ts`) are built inside `kit.noClimb`: one jump and a wall climb would reach all three.
- **The gallery's north wall is one box with no skin.** It is what gets run on. Its light is inside its face.
- **The deck is the whole run-up.** The stairs arrive side-on at the lip end, so a strafe has 13 m and not 23.
- **Nav joins two floors two cells apart, whatever stands between them.** `nav.ts` makes drop links with no wall test. A thin wall with a lower floor behind it gets one, which is why the near deck has a bank of cabinets along its south wall. Do not take them out without running the walk.
- **The wing roofs are at y 5.1,** because 5 is a nav level for the wall-walk and the Stack.
- **The barracks are baked in emergency red.** The door only opens after he says "Lights", so nobody ever sees them lit. Sally Hall stays white: see limitations.

## Proving it

```
nice -n 19 npx vitest run src/world/map/outpost --testTimeout=60000
nice -n 19 npx tsx tools/scripts/outpost-map-headless.ts build,static,parkour,sweep,fuzz 30     # the whole sheet as JSON, about a minute
OP2_SKIP=1 OP2_VIEWS=lanes,yard,coolant node tools/shot.mjs --url "/?sandbox=map&map=outpost" --script tools/scripts/killhouse-verify.mjs --out tools/out/op.png --wait 1500
OP2_BEAT=breach node tools/shot.mjs --url "/?contract=outpost&map=outpost&mission=outpost&beat=breach&autostart=1" --script tools/scripts/outpost-map-live.mjs --out tools/out/opl.png --wait 500 --dpr 2 --w 1440 --h 900
```

`index.ts` names 50 views, one or more per place. All of this is real Rapier and the real Player at 12.5 m/s, on the map itself. `parkour.test.ts` proves the numbers on bare boxes; this proves a wall skin or a stair has not broken them.

| Lesson | On the map | What cannot do it |
|---|---|---|
| Mantle | All four walls of the cut on one jump | Running at it. The ramp stops at the truck |
| Double jump | Two sides of the hull from a stand | One jump, from 1.2 to 4 m out on both sides |
| Mantle, optional | Pump House (3.6 m) and Guardhouse (3.4 m) roofs | |
| The gate | | A run with both dashes from the trigger reaches it shut |
| Slide | Pressed in the last 3, 6 and 9 m, real `Doors` on the real door | A run. A run with both dashes |
| Dash | 19 of 56 timings of a coarse sweep, from three lines through the door | Double jump at any timing, on all three lines. Run-up is 8.4 m, and that is enough |
| Wall run | 10 of 10 from 0.5 to 8 m before the lip, 3 of 4 on the moment of leaving | Every jump, one dash and two dashes. 168 timings of the last |
| Kick shaft | Kicks and double jumps reach the top landing | |

| Check | Result |
|---|---|
| Static | 257k triangles, 85 meshes, 457 colliders, every one a box, 131 baked lights |
| In the game | 151 to 196 draw calls and 370k to 505k triangles with men and vehicles on. 60 fps at 1280x720 with the swarm on it. Not a frame rate proof: see limitations |
| Nav | 37.7k nodes on 9 levels. Every mark on the graph and on a floor, and none buried. Every door has nav both sides, and a real hole at its full width and head |
| Roads | `spec.roads`. A tank's width swept along every ground route: nothing in the way |
| Cover | 2415 spots from the real `CoverMap`, at least 19 in every room |
| Tower lanes | From the mark, share of the lane a round reaches: 33% at 14 to 25 m, 100% at 25 to 40 m, 80% at 40 to 60 m. Past that it is cover |
| Doorways | 394 of 394 runs through, both ways, 3 offsets, 3 angles, nothing lost |
| Floors | 20 lines across every seam, 0.86 of top speed at worst, and that is a grazed table |
| Soldier routes | 26 legs of the raid, each walked by the real Player down `RouteFinder`'s route |
| No way round | With the doors shut, no walker gets past the gate, the blast door, the dash gap, the gallery, or from the barracks to the mess |
| Containment | 0 leaks, rays at 8 heights out of the apron, yard and roof |
| Random hands | 540 s from 18 places: 0 falls, 0 escapes, 0 wedged, 1 frame against a barrier on a berm |

Fuzz found the one real hole so far: a gap in the pit's east wall under the War Room block. It is why that run stays in the test.

Real game, 0 console errors at 1440x900 at 2x on `barracks`, `plates` and `commander`, and at 1280x720 on `breach`. The Crucible still builds 660,636 triangles and 1712 colliders, and the Kill House 127,744 and 150.

## Tuning knobs

| Where | What |
|---|---|
| `plan.ts` `ROOMS` | Room boxes, ceilings, floor, wall face and paint |
| `plan.ts` `GALLERY.trench` | Depth under the gallery. Seven metres, because a best climb reaches about five |
| `rooms.ts` red `s.lamp` and `s.fill` | How dark the barracks are. These are the first numbers to try if it plays too dark |
| `apron.ts` `coverLines` | The cover lines. Re-run the lanes after moving one |
| `wall.ts` `gunTower` | Keep the south kerb low, or the near half of the lane goes |

## Known limitations

- **Nobody has played it.** Every number is a bot. How dark the apron and the barracks are, and whether the lanes feel like lanes, need the owner's hands.
- **Frame rate is unproven.** Every run shared the machine, and 2x runs in the harness read 1 to 10 fps with 3 ms of CPU, which is the harness and not the map. The 1x run held 60.
- **An expert can beat the dash.** A chain of kicks and double jumps climbs the north-east corner of the pit to the far platform. It needs a move nothing has taught yet, so it stays, as a rocket jump does. Rocket jumps are not measured, though nothing can leave the route by one. The gallery cannot be climbed this way in the runs tried.
- **"Lights." has no moment.** Nothing provides `call('lights')`, so it warns in the console and Sally Hall stays white. The barracks are dark because they were baked so.
- **Men's routes cut stairwell edges.** `RouteFinder` pulls a route straight over a kerb. Men have no capsule, so they clip it. The walk bot has waypoints at two stair tops for that reason.
- **`setClosed` only closes nodes below y 2,** so the two War Room doors stay open to route-finding.
- **The flow field still has drop links through the Stack's shaft walls.** Soldiers do not use it. A swarm on this map would stall against them.
- **Doors are plain boxes.** `DoorDef.look` picks a material, and a leaf stretches its texture over its size. The gate's chevrons look good by luck.
- **The glass pane just goes.** It lifts in a quarter of a second with no shatter effect.
- **Everything north of the citadel is plain,** because it is only seen from the air at 30 m and up.

# The Crucible

## The map

About 320 m across, four main levels: lower -7/-8, ground 0, catwalk 8, Ring Road 14, plus the Crown at 30 and rooftops. Centre plan:

```
 Slag Yard  |  FOUNDRY  | Tank Farm
 TRANSIT    |   CORE    | REFINERY          X-shaped viaducts run from the Core rim to the Ring Road corners.
 Rail Yard  | SCRAPYARD | SE yard           A rounded-square Ring Road wraps everything.
```

Loops, so nothing dead-ends:

- **Ring Road** (y 14): 1 km speed loop. Banked corners, a 24 m outer wall to run on, a 16 m collapsed span on the south straight with kickers.
- **Colonnade** (y 0): the same loop underneath the road.
- **Catwalk ring** (y 8): Foundry catwalks, viaduct, Refinery rack, viaduct, Scrapyard conveyor, viaduct, Transit roof, viaduct. Never touches the ground.
- **Rim walkway** (y 8): circles the Core, tied to the Halo by four bridges.
- **Lower loop** (y -7): Foundry gallery, Refinery sump, Scrapyard pit, Transit trench, joined by tunnels, with four spokes to the arena doors.
- **Viaducts**: 107 m ramps, plus 28 m cuts through the rim to the arena floor. Slide from the Ring Road to the reactor in one line.

Zone ids: `core`, `foundry`, `refinery`, `scrapyard`, `transit`, `ring`.

Pad chain in the Core: arena floor to Halo to Crown, then the four Crown pads throw you to the Ring Road corners. Rim kickers lob you onto the Halo.

## API

Contract additions, all additive, in `src/core/contracts.ts`:

- `NavQuery.linkAhead(position, out, hops?)` returns `'walk' | 'drop' | 'jump' | 'pad'`, and writes the landing point to `out`.
- `WorldSystem.objects: WorldObjects`:
  - `isExplosive(collider)`, `damageExplosive(collider, amount, source)`, `damageExplosivesInRadius(center, radius, amount, source)`
  - `hazardAt(position)` returns a shared `HazardState` or null. `padAt(position, out)`. `platformVelocity(position, out)`. `setReactorState('stable' | 'unstable' | 'critical')`
- Events: `'world:explosion'` `{ position, radius, damage, kind, source }`, `'world:pad'` `{ position, velocity }`. `'world:hazard'` is emitted by crushers, lava and electric floors.

### For a gameplay programmer

```ts
// Weapons: a hit on the world might be a barrel.
const hit = ctx.physics.raycast(origin, dir, range);
if (hit && ctx.world.objects.damageExplosive(hit.collider, damage, 'smg')) { /* it was an explosive */ }
// Rockets and grenades, so barrels chain off blasts.
ctx.world.objects.damageExplosivesInRadius(point, radius, damage, 'rocket');
// Combat resolves the blast. The world plays the effects but deals no damage.
ctx.events.on('world:explosion', e => applyBlast(e.position, e.radius, e.damage, e.source));
// Enemies poll hazards. Player hazards, pads and ramps are handled by the world.
const h = ctx.world.objects.hazardAt(enemy.position);
if (h) enemy.damage(h.lethal ? 1e6 : h.dps * ctx.time.dt);
```

Nav: `world.update()` points the flow field at the player and advances it, so nobody needs to call `setTarget` unless they want a different target. `flowDirection` is allocation-free and returns a
horizontal unit vector, or false when off the graph. Call `navGraph.settle()` after a teleport if you need the field complete immediately.

## How it is built

- `kit/geo.ts`: primitives write straight into per-material, per-chunk typed-array buckets. World-space UVs at 1 m. Chunks per material are in `CHUNKS_ACROSS`.
- `kit/kit.ts`, `kit/props.ts`: architecture and props. Each call produces geometry and clean colliders together.
- `kit/voxels.ts`: 1 m occupancy grid. It serves `isSolid` for the light bake and a mip pyramid for voxel-cone vertex AO, sky occlusion and grime.
- `map/*.ts`: one file per zone, measured against `map/layout.ts`. Move a number there and the zones follow.
- `map/ground.ts`: marching squares over a signed distance field of holes, with greedy-rectangle colliders.
- `nav.ts`: rays and capsule tests per 1 m column, then a CSR graph. Flow field is a bucketed Dijkstra written in place, in slices of `budget` nodes.
- `verify.ts`: run `window.__op2.verify()` in the sandbox, or `tools/scripts/map-views.mjs` with `OP2_VERIFY=1`.

## Tuning knobs

| Where | What |
|---|---|
| `map/layout.ts` | Levels, ring size, bowl radius, viaduct span, hall size |
| `nav.ts` | `budget` nodes per frame, `NEAR_LIMIT`, `FULL_EVERY`, `MAX_DROP`, body size |
| `objects.ts` top | Barrel and tank HP, radius, damage, respawn. `ELECTRIC_DPS`. `PAD_COOLDOWN` |
| `map/spec.ts` `pad(...)` | Pads are aimed: give a target and an arc height, and speed is solved for gravity 28 |
| `k.light(x, y, z, color, intensity, radius)` | Irradiance is intensity / d^2 and fog scatters it. Large radii cost the bake about radius^4 |
| `kit/voxels.ts` `bakeBucket` | AO strength and grime |

## Verified

`tools/scripts/map-player.mjs` drives the real `Player` with real input at fixed steps. `OP2_VERIFY=1` adds the static checks. Last run:

- 35 of 35 pads land on target with the real Player, and the same 35 pass the ballistic capsule sweep.
- 41 anchors across every zone and level: all 1640 ordered pairs have a path. Longest is 490 m.
- Ring gap (18 m) and lava bridge gap (14 m) cleared with a running double jump at 17 m/s.
- Rim kicker traced at ground speed: leaves the lip at vy 20, peaks at 8.7 m, lands on the Halo at r 33.6.
- Ring straight, viaduct climb, stairs and spoke tunnel: run through with no stall. Stairs hold 16 m/s.
- 0 holes in the ground inside the wall, 0 rays escape the containment at five heights. Pickups and player spawns all sit on the graph.
- Nav: 148k nodes, 1.09M links. Flow field 0.5 ms per frame on average, 48 steering queries 0.02 ms in total.
- Explosives chain, crushers and electric floors cycle, `hazardAt` reports each.

Budgets at the widest view: 218 draw calls and 706k triangles, world objects included. 661k triangles of static map in 166 meshes, about 1700 colliders.
Load: 2.3 s for geometry, AO, nav, spawns and minimap. The light bake takes 6 s on an idle machine and up to 14 s while other work shares the CPU.
It runs in a worker alongside nav, so total load is about 7-8 s idle.

## Known limitations

- **The crane gantry does not carry the player yet.** `Player` keeps its position private. It needs to add `world.objects.platformVelocity(position, out)` while grounded. Until then the deck slides under your feet at up to 3.3 m/s.
- **Light bake is over the 6 s build target by itself**, and its cost grows with radius^4. 281 lights. Cut large radii first if load time matters.
- **Nothing is occluded.** Only frustum culling, so tunnels draw when in view through the ground. Triangles are well inside budget, so I did not add portals.
- **No mesh LOD.** Distant detail is carried by fog.
- **Rails have no collision**, on purpose. Bullets pass through them and enemies can walk off ledges, which the nav treats as drops.
- **Wall colliders sit 8 cm proud of the panels** so wall-running stays smooth. Decals on panels can float by that much at grazing angles.
- **Stair treads are visual.** Feet follow the ramp plane under them, so they hover a little on each step.
- **Rim kickers aim for ground speed.** Above about 25 m/s you overshoot the Halo and hit the reactor. That reads fine, but it is not a tuned line.
- **Crusher and gantry colliders are moved with `setTranslation`**, so they do not push bodies. The crusher kills through `hazardAt`. Ragdolls can clip through a falling head.
- **Enemy width:** nav clearance assumes a body about 0.8 m wide. `NavGraph.clearance` holds distance to edges, but `NavQuery` does not expose it, so very large enemies can catch on corners.
- **Spawn sightlines:** one or two ground/gate pairs still have a clear line by the verifier's ray, out of 126 spawns. The count moves slightly as the map changes. Air spawns are not line-of-sight tested.
- **Lava** is a static surface with the library's animated material. It has no flow direction or level change.

# The Office

Regional Processing Office 9, a branch of the Office of Societal Compliance, at `/?map=office`: a two-floor office, its plaza and street,
the service yard, the alley, a three-level car park joined to the first floor by a skybridge, and over the office an eleven-floor tower
you can go all the way up, inside and out ("The Office's tower"). Both survival
modes play here (`ContractDef.alsoOn`, `docs/notes/contracts.md`): Play / Survival / Office / The Crucible or Endless Humans.
`docs/proposals/office-map.md` is the plan and draws the layout. Files: `src/world/map/office/`.

| File | Holds |
|---|---|
| `plan.ts` | Every number: floors (0, 4.4, 8.8, the nav levels), rooms, every wall and hole, entrances, flyers, pickups |
| `build.ts` | `Builder`: walls cut into strips at every hole on any floor, slabs with holes, finishes, frames, the plan's walls and doors |
| `stairwell.ts` | The main stairs, the cleaner's store under them and the den behind its screen |
| `comforts.ts`, `stationery.ts` | What furnishes the rooms: seats, sideboards, pictures, rugs; paper racks, collators, bins, cartons |
| `shell.ts` | Slabs, walls, glass partitions, the roof stair, the roof, the fire escape, every glass pane |
| `planKit.ts`, `towerPlan.ts` | What a plan is written with (walls, holes, what each door is made of); every number of the tower |
| `tower.ts`, `towerRooms.ts` | The tower's columns, cladding, floors, stairs and roof; what stands on each floor |
| `liftShaft.ts`, `tape.ts` | Both lift shafts with their cars, sills, beams, counterweight and ladder; the caution tape |
| `climbs.ts` | Drainpipes, and the way up the outside of the tower |
| `outside.ts` | Ground, boundary facades and containment, skyline, plaza, yard, alley, car park, skybridge |
| `garage.ts` | The columns round the car park's edge (`EDGE`), marked parking bays, level colours, overhead services, ramp lights, rooftop charging canopy and deck lamps |
| `streetscape.ts`, `../../kit/foliage.ts` | Shopfronts, street trees, plaza seating, pedestrian crossings, loading gates and lights |
| `approaches.ts` | Ticket booth and service enclosures, pallet stack and freight container, parcel dock |
| `cars.ts`, `finishes.ts` | Saloon, estate and panel van bodies, glazing and wheels, reception finishes, lighting and stair signs. What happens to a car is `src/world/cars.ts` and `carSkin.ts` (see "The cars") |
| `doors.ts` | Every door: pairs on hinges, sliding lift doors, hatches; latch, motion, interaction, collision, co-op |
| `cells.ts`, `timber.ts`, `sheetmetal.ts`, `tempered.ts` | What a leaf breaks into, whatever it is; then wood, steel and toughened glass |
| `doorFx.ts`, `doorFittings.ts` | Falling pieces, splinters, sparks and dice; handles, push bars, closers and plates |
| `fountain.ts` | Plaza water, jets, splash sounds, washing, wetness and footprints |
| `fixtures.ts` | What stands about outside and on the roofs: skips, bins, benches, lamp posts and masts, bollards, wall lights, the freight container, crates and cases, cooling units, ducts, vents, the dish, the generator, skylights ("The Office's outdoor furniture") |
| `props.ts`, `rooms.ts` | Furniture, ceilings, lamps, signs, blinds and pipes, all written as parts that come off, and where every breakable stands |
| `facings.ts` | Which walls, columns and ceilings are stone, tile, plaster or board, what is under them, and which floors are carpet |
| `parkour.ts` | The scaffold, the two window-cleaning platforms with their davits and brackets ("The cradles"), and the sign over the gap |
| `signage.ts`, `hoarding.ts`, `signs/` | Every sign, notice and poster ("The Office's signs") |
| `look.ts`, `wallLook.ts` | The map's light and air by night and day; what each side of an inside wall wears, by the room it faces |
| `dressing.ts` | Small things, one function each, called with a position: tubes, desk lamps, binders, paper, pigeonholes, bookcases, rails, conduit, bottles |
| `weather.ts` | Night rain and its rings on the ground, street steam, the server room's mist (`kit/plume.ts` draws them) |
| `frame.ts` | Which walls, floors, columns and the tower are members of the building that comes down, and how strong each is |
| `office-map.test.ts` | Budget, spawn clearance, lighting, nav, pods, floors, breakables and seven parkour routes with the real Player |
| `office-tower.test.ts` | The way up the tower's outside, both shafts, hatches, tape, drainpipes and doors, with the real Player |

### The Office's tower

The owner's request (2026-12-26): the tower was a prop; make it a real building to explore, climb and bring down. `docs/proposals/office-tower.md` has it in
full. It stands on x -28 to -4, z -18 to -6, over the first floor's TOWER LOBBY and TOWER CORE (where the Director's office and the print
room were), eleven storeys of 4.4 m from the roof (8.8) to its own roof (57.2). The two lifts are out of service, as the owner asked: nothing rides.

- **Ways up.** The emergency stairs (a steel fire door on every floor); the lift shaft; the outside. Enemies use the stairs: every floor is on the nav.
- **Floors:** 1 the post, and the doors out onto the roof; 2 open from end to end; 3 small offices; 4 paper to the ceiling; 5 glass walls and long tables; 6 staff
  welfare; 7 gutted, a refurbishment in its eleventh year (stud walls and two windows out, which the outside route goes through); 8 machines; 9 the canteen;
  10 the thick carpets; 11 the Director. Heavy armour is in the Director's office and mega health on the roof.
- **The office's own lift** (x 4): a steel door behind caution tape on the ground floor, opened with E; the car; its hatch; 8.8 m of shaft. The first floor and
  roof doors stand open behind tape. **The tower's** starts in the lobby upstairs: 50 m from wall to wall. To save your progress it has a sill at
  every floor, bracket beams between, a counterweight parked half way, two runs of ladder, and open doors on 3, 6, 9, 11 and the roof.
- **Tape** (`tape.ts`) is a chain of points that hangs, sways when somebody passes and stretches over whoever runs into it, then snaps with a crack. It stops
  nobody, and each screen in co-op tears its own.
- **Drainpipes:** six on the office, four on the car park, street to roof. Copper with gold collars; on this map gold and copper mean "you can hold this".
- **The way up the outside** (`ROUTE` in `climbs.ts`, drawn in words at its top) starts over the window cleaner's gondola and takes about 20 s: a pipe, a wall run
  round the south-west corner, a pipe, in and out through floor 7, a pipe, a wall run round the south-east corner, a pipe, three rails, the parapet.
  A ledge lies under both runs for whoever falls off or will not run them.
- **Rules for its geometry,** each learnt from a fall: a deck's edge is 1 m or more from a pipe's axis on every side the body can be on, and under 1.75 m away; a pipe is
  strapped 0.39 m off the columns, or there is no room to stand on its head; glass is 0.16 m off the wall line, or the sills can be stood on;
  a louvred screen (4.1 m, `noClimb` and `markRunStop`) stands across the far end of a landing deck, or a wall run carries on past it.
- **Films:** `tools/scripts/office-tower.mjs` (`OT_DO=lift|shaft|climb|steel|glass|stairs|fall`). Pictures from anywhere: `OP2_AT` in `office-views.mjs`.
- **Cost** (2026-12-27): 621,000 triangles in the map (was 429,000), 2,336 colliders (1,277), 288 baked lights (184), 19,350 nav nodes, 2.4 s to build (1.7). A frame draws 5 more
  calls and half as many triangles again with its shadows; on the RTX 4090 the GPU time did not move (1.1 to 1.9 ms). Not measured on a Mac.

### The Office's outdoor furniture

`fixtures.ts` draws it, and `outside.ts`, `streetscape.ts`, `approaches.ts`, `rooms.ts` and `shell.ts` say where it stands. The owner's words for what was
there before (2026-12-26): "some cubes put together". Rules:

- **The look stays inside the collider**, a plain box that nav, cover and the climbs count on. A new look never moves a collider.
- **Anything that can fall over is closed underneath** (`k.unit`): the container showed the sky through its missing floor.
- **Broad faces wear `clean(g, tint)`, not `paintWhite`.** The three `paint*` materials share one 2 m tile with rust holes baked in, and world
  materials take their texture from world position, so mesh UVs cannot dodge them. On a big flat side it reads as holes in paper. `clean` is
  `wallPaint` tinted to match; chipped paint is kept for rails, posts, ribs and feet.
- **The tank** is `src/world/tank.ts`: `plainTank()` everywhere, `fittedTank()` where `MapSpec.tankFitted` is set (only the Office): pad, braced legs,
  ladder, filling line, drain, gauge, flame diamonds and a caged valve. Collider, health and blast are the same. `objects.ts` draws one
  geometry bucket a material and `Geo` splits some materials into quarters that meet at the origin, so a model centred there must call
  `setChunkBounds(-10, 40)` or it loses three quarters of them. The crusher in `objects.ts` is built the same way and has not been checked.
- **The bus stop** stands on pavement built out into the road (`BUS_STOP` in `outside.ts`); the shelter used to stand in the lane.
- **Pictures:** `tools/scripts/office-props.mjs` (fixed cameras, or `OP2_CAMS` for your own), `office-props-break.mjs` (each thing whole, hit, after, reset).

Players start facing reception. The main pair of doors starts open. The west lobby exit and the supply room shortcut give enemies
another route if wreckage blocks the front.

**Doors.** Interact (E by default) opens or closes a latched pair. Kicking (F), hitting a handle, a heavy impact,
several hits in quick succession or a blast breaks the latch. The two leaves then turn independently under momentum,
rebound at the stops and slow to rest. Interact gives them a push. Walking into them also pushes them, and the latch stays
broken until the run resets.

**What a door is made of** (`DoorMake`; the plan says which with `door`, `steel`, `glazed`, `liftDoor` and `HATCHES`):

| | Where | How it breaks |
|---|---|---|
| Wood (43) | Rooms and offices | As below |
| Steel (32 pairs) | Every way outside but the front, the pair beside the front doors, the cleaner's store, the stores and machine rooms, the tower's stairs on every floor | Each hit leaves a real dent in the sheet, deeper the harder, and a bright pock. A spot that has taken about 92 damage is torn out in a chunk, its edges curled the way the shot went. Shots by the handle, or two kicks, throw it open (a boot is 0.28 m wide now, so one at a hole still meets the door: `bootOn` in `Kick.ts`). A rocket takes the leaf |
| Toughened glass (3) | The two pairs at the front, and the tower's lobby upstairs | Two rounds craze a panel white, the third brings all of it down as dice; the next panel stands. The steel frame stays on its hinges. What a pane gives back is capped (`dimmed`), or the gun's lamp made a crazed one a blank white sheet |
| Lift (16) | The two shafts | Slides. Dents and holes as steel does, never comes off its catch |
| Hatch (2) | The ceiling of each lift car | Steel. E from below throws it up and over onto the car's roof; a round anywhere on it jolts the catch, five or so open it |

A hit on wood tears through elongated Voronoi cells along the grain. A flood from the brass hinges finds which wood can still hang.
A damaged leaf gets a triangle collider matching its solid outline. The finish and grain stay in place on falling sections,
which tumble on Rapier bodies. In co-op the host's door rows carry holes, crazed panes, dents as they are made and hatches; someone who
joins late gets the holes and not the dents. Each Office world can have up to 32 loose timber pieces, 520 splinters and 96 dust puffs.
The host sends compact fibre masks, impact points and hinge motion. Late arrivals get the shape and motion without replaying
old impacts.

**Fountain.** Walking through the basin rinses blood from gloves, equipment and shoes. Water beads on first-person models
and leaves fading footprints. The player dries over 14 seconds. Each client handles its own wetness.

**Garage lighting.** The east entrance is in the through lane at (71.5, 0, 4), clear of the ramp and lit by wall lights.
Both ramps have lamps above and below them.

**The look (2026-12-25).** Built to the owner's 18 concept pictures: a wet cobalt night and a low golden afternoon. This map does not follow
the "cold blue world" rule.

- **Light.** Lamps are small and crisp (`panelLit`, `lampWarm`), ceilings dark, and light falls in pools. Each room's strength and colour is
  in `plan.ts` (`ROOMS`). Day has a golden sun low in the south-west (`look.ts`, strength 20: at 27 with more haze it blinded) that lies
  across the plaza and deep into the open office, with haze and glow towards it. The canopy keeps it out of the lobby, so two lamps by the doors
  stand in for light off the paving, and three blue ones show the walls of the shaded lane. The skyline towers are matt
  (`dryConcrete`) by day: gloss paint threw the low sun off one of them straight into the plaza.
- **Two least-light levels.** `ambientFloor` in `maps.ts` lights only people and the gun here, and is high so a man in navy shows in the dark
  car park. `surfaceFloor` in `look.ts` is for everything that is scenery, doors, leaves and signs included. To make a room darker, change
  its lamps or `surfaceFloor`, never `ambientFloor`.
- **Materials.** Terrazzo and veined stone over a green dado in the lobby, glazed tile on stairs, painted plaster with a green dado and brass
  rail in corridors, woven carpet and wall squares, wet concrete in the car park, a solid grating in the server room, panelled cladding,
  wet paving and asphalt outside. Walls ask `faceLooks()` for every piece they draw, so a wall cut in pieces keeps its finish.
- **Rain** is at night only and never under a roof: `ROOFS` in `weather.ts` lists them, and a new roof has to go in it. When a piece of roof goes, `RoofMap`
  (a half-metre height map) lets the rain in there, down to the floor below; a restart closes it. All of it on High and Ultra, 40 %
  on Medium, none on Low. Wet reflections need High or Ultra.
- **Shade by day** lives on the sky alone (`look.ts`, `sky`): at 0.2 to 0.5 against a sun of 20 the back alley, in the building's shadow all day, looked
  like night. It is 0.72 to 1.1 now, with `bakedGain` cut from 0.3 to 0.16 so the air does not turn milky, and nine high cool lights over the alley
  (`outside.ts`, `alley()`) stand in for the strip of sky between its walls. Stronger than this and the plaza loses its gold. By day the gate masts
  are off. Indoors moved by 2 percent or less; night is untouched.
- **Dry ground by day:** the road, lanes and car park approach wear `dryRoad` and `dryPaving` (`OP_DRY` in `worldSurface.ts`): the asphalt tile's tar seals and worn hollows are evened out and nothing shines, because under the low sun they read as frost.
- **Wet ground** is `paver`, `blacktop` and `wetConcrete` with `rain` 1 at night. By day only the plaza's `paver` is damp, with `rain` 0.35: pools with broken edges, a damp rim, grain and joints between.
- **Leaves** are drawn small, lobed and veined (`fineSpray` in `foliage.ts`), let the sun through, and throw their own shadow. Maps without a look keep
  the old spray.
- **Steam** (`plume` with `pale` above 1: street, lane, server room floor, far end of the ground corridor) is four puffs a plume and one texture read a pixel.
  It was the dearest thing on the map before that: the server room cost twice the original. Add plumes with the bench open.
- **Rain on glass** (`kit/rainGlass.ts`): drops and runs, only on panes the light volume says are under open sky.
- **Proof.** `tools/scripts/office-views.mjs` shoots the 18 concept cameras; its header has the command and the bench switch. `office-play.mjs` stands in ten
  places of a real run with four men ahead (`OP2_STALL` times the frames instead), and `office-walk.mjs` is a camera walk for `tools/clip.mjs`: reflections that
  crawl show only in motion.
  **Check daylight in the real game too:** `/?sandbox=map` has no call-ins, and the nuke's sky once put the sun back to moonlight at the start of every run.

**Outdoor routes.** Gold edges and chevrons mark usable ledges. From the planter, climb onto the ticket booth and jump
into the first deck or use the two vent enclosures to reach the roof. In the west yard, the pallet stack leads onto a
freight container with a running jump to the scaffold. Behind the office, the parcel dock leads through a gap in the
first fire escape landing's rail.

## Navigation and materials

- **Walls are centred on whole metres.** Nav cells are 1 m with centres on the half metre, so a wall blocks the cells on both sides of its
  line and no drop link (two cells out, no wall test) reaches through one. Anything with a collider upstairs is at least 0.5 m tall for the
  same reason: a lower box would let the nav drop a man through the slab beside it.
- **A stair's foot needs a clear approach along its own line.** A thin stair collider blocks the cells beside it, so the roof stair starts
  2.6 m clear of the wall at its foot. The first version started against it and the stair was unreachable from below.
- **Glass and dividers block the nav while they stand.** They go up after the nav sample (`Breakables.attach`) and mark their cells, as
  walls do; a broken pane clears them, so the lobby's storefront is a way in once it has been shot out.
- **Enemies can push doors open.** The world builds door collision after sampling the navigation graph, so enemies can plan routes
  through a closed pair and swing it open on approach.
- **The minimap is one picture of two floors.** Ground-floor walls are drawn where they are solid at foot height, so every doorway shows;
  walls that only stand upstairs, the car park's decks and the glass are thin.
- **Emissive ignores vertex tint** (for a glow with its own strength per vertex: `kit/glow.ts`). Far windows, monitors and the fountain use `emissiveDim` and `screen`; `plaster` and `carpet` are clean
  office surfaces. Breakables' tints are converted to linear, which vertex colours are.

## Breakables

**Co-op:** the host decides what breaks, by the prop's place in `props` (and a barrel's in `explosives`); guests report their hits,
guess at their own, and draw the rest on the host's word. `PropLink` in `breakables.ts` is the seam; the rules are in
`docs/notes/coop.md`, "The shared world". Solo, `net` is null and nothing here changes.

`src/world/breakables.ts`, owned by `world/objects.ts`. A map places them as `MapSpec.breakables` (`spec.breakable(kind, x, y, z, yaw, w, h, flat)`);
any map can. A round reaches one through `Objects.damageExplosive`, a blast through `damageExplosivesInRadius`, so rockets, grenades,
barrels and melee all work on them unchanged.

| Kind | Health | What it does |
|---|---|---|
| monitor | 12 | sparks, glass and plastic; the dead screen stays on the desk |
| chair | 60 | a hit or a blast throws it as a Rapier body; it settles where it lands, collider and all, and can be thrown again |
| plant | 10 | the pot shatters, soil sprays, the plant lies in the dirt |
| divider, pane | 30, 8 | fall or shatter in pieces; their nav cells open |
| microwave, cooler, extinguisher | 20, 20, 15 | a pop (2 m), a burst (2.5 m), a burst and a white cloud (3 m) |
| copier, rack, vending | 60, 70, 90 | spark at half; explode (4.5 m, 5 m, 5 m); the wreck stays and blocks, a rack keeps sparking |
| generator, gasline | 100, 40 | explode (9 m, 7 m); a gas line goes valve by valve. `gasline` hangs on a wall: a riser that bends into the wall through a flange, on clamps, with a valve wheel, a dial and a regulator. `gaspost` stands in the open: both its ends go into the ground |

An explosion raises `world:explosion` like a barrel (Combat hurts enemies and the player and throws bodies, chairs and debris), then after
`BreakTuning.chainDelay` hurts the other world objects in reach: a rack row ripples down the row. A wall between a blast and a prop passes
`BreakTuning.throughWall` of it, so the gas main outside does not set off the server room. Caps: `BreakTuning.chairs` tumbling at once, `chain`
queued blasts, one burning spark every `sparkEvery`; flying pieces share a capped `Debris` pool of their own materials. `reset()` puts
everything back. Each kind is one instanced mesh per material, whole and wrecked (wrecks drawn only once one exists), with 442 props in 37 meshes.

## Breakaway facing

`src/world/facing.ts`. Stone, tile, plaster, drywall and ceiling board chip off where rounds land and show rough concrete, block, studs
or the ceiling void. A map lists its flat faces as `MapSpec.facings` (`FacingSpec`: axis, face, rectangle, holes for doorways, `kind`,
`backing`, `tint`, a second tint `low` under `lowTo`, `proud` for trim, `panels` for a hung ceiling). The Office's are in
`map/office/facings.ts`, tints taken from the finish the wall is painted with.

- **It knows places, not meshes.** A hit is looked up by its point and the damage is drawn over whatever stands there, so a merged wall
  and a wall made of falling pieces work the same. No collider changes, and rounds go through walls as before.
- A face is cut into 1.2 m tiles of 15 x 15 cells of 8 cm. A cell is a Voronoi site jittered by its place, so holes are ragged, never
  repeat and run on across tiles. Every hit adds to the cells round it; past `FacingTuning.strength` (stone 21, tile 17, plaster 16,
  drywall 13, ceiling 9) a cell is off. A pistol round takes one cell, a rifle round a few, a .50 or a close shotgun a plate.
- A blast strips 0.55 of its radius with a ragged edge, on at most 26 tiles.
- One instanced quad for each damaged tile, one 8-bit texture of cells, one draw, none until something is hit. Damaged tiles at once:
  128, 256, 512, 512 (Low to Ultra). The one hit longest ago heals first.
- A ceiling panel that has lost 8 % falls, or 4 in 10 times hangs by an edge. A break leaves a veil of dust (`fx.haze`).
- `finish(point)` says what a round meets there: the facing while it is on, concrete or board once it is off.

**To dress a new wall:** add a line to `facings.ts` with its real face, tint and `proud` (how far trim stands off it).

## Furniture that comes apart

`src/world/furniture.ts`, run by `Breakables`. A map writes an item as parts: `part(b, spec, ...)` inside `item(...)`, or `loose(...)`
for a thing of one part standing on something (`props.ts`). A part has a `Stuff` (health, sound, particles, pieces), what it rests on
(`on`, `need`), and may be `solid`, a drawer that `opens`, `light`, hold `paper`, `leak`, `sway` or `hang`.

| Thing | What happens |
|---|---|
| Desk | The top breaks plank by plank and splinters. The pedestal's drawers spring open and spill paper. Without a leg it drops and what stood on it slides off |
| Filing cabinet, tall cupboard | Dents, drawers and doors spring out along their runners and then come off with their papers |
| Bookshelf | Books, binders and boxes fly singly. A board falls when its uprights go, then what stood on it |
| Sofa | Cushions puff stuffing and come off, then arms and back |
| Table, counter, reception, pigeonholes | Tops and fronts in planks, letters thrown, legs give way |
| Whiteboard, sign, clock, picture | Holed, then off the wall |
| Keyboard, desk lamp, mug, binder, tray | Knocked off by a hit beside them (0.2 m) |
| Reception's slats, the slats over it, the reliefs behind the sofas | Splinter one by one, hang by an end |
| Pendant rings in the lobby | Twelve arcs each: the tube shatters, the tray swings down on one end |
| Lamp | The tube shatters with sparks, the housing drops or swings from one fixing, the room goes dark |
| Ceiling grid, vents | Drop with their tiles |
| Blind | Clatters for 2.6 s when touched, hangs by a corner, falls. Stops nobody: a body through the window throws it aside, the way it goes, and it swings back |
| Sprinkler, water main | Rains or jets from where it was hit: 9 s full, dry at 14 s, four at once |

- **One draw a material for the whole building.** Each part has one bone. The plain merged meshes are drawn until something breaks; from
  then on the same buffers are drawn skinned, so the drawer on the floor is that drawer. Nothing is copied or swapped.
- **Health.** `FurnitureTuning.tough` (0.55) scales what is written on each part, so one or two rounds take a panel; boxes over 200 that serve as
  cover keep all of theirs. One swept magazine should leave a wrecked desk, not marks.
- **Cover and routes.** Whole, an item has the single collider it always had, so nav and cover are the same to the last node. From
  its first lost part each big part left standing has its own collider, so a shot-away cabinet stops sheltering. Loose parts collide
  with the world only while they move and never with a man, so wreckage cannot trap anyone. Thin things (signs, lamps) stop
  rounds and sight only (`CG.Sturdy` is what queries for a body or for cover ask for), except the player's own body, which does meet them
  (`player/collide.ts`): some, the stud walls and the benches, he must. A blind (`sway`) is `CG.Hung`, which his body leaves out too, so it never
  holds him in a window (`office-blinds.test.ts`; film: `tools/scripts/office-blinds.mjs`).
- **Enemies notice.** Losing a big part, or a blocking prop, raises `world:coverGone`. A soldier whose cover spot is within 2.4 m
  checks at once whether he is still hidden and moves if not (`docs/notes/outpost.md`).
- **Caps.** 12, 22, 36, 48 moving bodies (Low to Ultra), the rest fall on a cheap arc; a part rests after 0.45 s slow or 6 s.
- **What carries it** (`carriers.ts`). When a map's walls and floors can fall, every prop, part, facing tile and lamp asks
  `carrierAt` once what holds it, and falls or breaks when that piece is released and nothing is left at its point. Furniture on a
  floor that drops lands on what is below. On a map without clusters it does nothing. What stands on a floor asks for a floor, never
  the wall beside it; what hangs more than 0.35 m from anything goes with the nearest piece within 2.2 m. For 12 s after a piece goes,
  whatever has come to rest is checked again, because the floor it landed on may go next. A face whose wall has gone cannot chip again until a restart.
- **Dark rooms.** When all the fittings of a lamp are out its baked light drops to 18 % and the light volume is baked again in the
  workers, 0.25 s after the last one (a burst is one bake): about 0.6 s from shot to dark, 5 ms on the main thread.

### Tables thrown over

`src/world/flipTables.ts` (`Tables`, at `world.objects.tables` as the contract's `FlipTables`). A soldier heaves a table over its far long
edge and crouches behind the top. It is a furniture item like any other, turned whole on its own bones: no second mesh, no draw.

- **For whoever sends the men.** `grip(table, threat, out)` gives the floor point to throw it from (0.45 m off the middle of the side away
  from the threat), or false: gone already, the threat within 25 degrees of the line of its long side, no nav there, no clear floor for
  the top, or no room for even one man behind it. `flip(table, from)` checks the floor again. Then `facing` and `shelter` (two points 0.6 m behind the
  top's face, 1 m apart, fewer if one is not on open nav) are set at once, `table:flipped` goes out, and `state` is `falling` for 0.45 s,
  then `down`.
- **The fall** is reckoned, not simulated: about its far feet to a quarter turn, faster all the way, lowest point always on the floor, then two small rocks on
  its edge. What stands on it flies off ahead, chairs it would land on are knocked clear, and they never count as "no room".
- **Two boxes**, there from the start and one switched on: the whole table, and the top on its side (`thick` 0.08 m of `metal`, 1.05 m high). The legs
  block nobody. The second box holds nobody until nobody is in its way: the player is shouldered out at up to 4.5 m/s, along the floor,
  forwards from in front and back from behind, and other enemies are moved the same way.
- **Rounds.** Standing, it breaks like any table, and one that has lost a part cannot be thrown. On its side it takes `FlipTuning.hp`
  (420) in all. Pistols, SMGs and pellets stop in it; Harrow, Shear, Awl and Flail rounds go on with 73 to 93 % of their damage. A
  board goes after 50 on it and shows the steel, which stops rounds to the last. Any blast that brings 45 to it breaks it at once. Then: `table:broken`,
  one `world:coverGone`, pieces on the floor, no box.
- **Nav.** Its boxes go up after the nav sample, so its floor is on the graph and only counted as blocked. A flip moves the block
  from its footprint to the line of its top (always one row of cells). Nothing is sampled again and `nav.revision` stays.
- **Cost** (`tools/scripts/flip-tables-live.mjs`, Endless Humans, 8 men): the call 0.2 to 0.5 ms, the world's worst frame in the 1.3 s round
  a flip 0.8 to 2.3 ms (3.4 for the crowded one in records, whose monitor and lamp smash), 2.9 to 4.1 for the first of a session (cold code).
- **Co-op.** The host decides. `table` rows `[id, way, lying or gone]` go out as it happens and in the late guest's `state`, before the furniture's
  own parts, which carry the boards already shot off. A guest's rounds are told to the host and wear down only his copy.
- **Reset** puts every one back standing (`Tables.reset`, before `Breakables.reset`), so a new run and "Reset destruction" both do.

The Office has sixteen, all 2.1 by 1.05 m: lobby 2, break room 2, records, cubicles, executive, meeting A and B 2 each (one long table made of two),
open office 2 and 1, and the tower's post room and canteen.

**Another map:** call `flipTable(b, x, y, z, yaw, 'meeting' | 'folding', tint?)` (`map/office/props.ts`) while it furnishes, with
1.3 m of floor clear of everything but chairs from the table's middle on both long sides. That is all: `Objects` finds them in `spec.furniture.tables`. A map
whose furniture is not written this way needs `World.build` as it is (it calls `parts.finish` and both `attach`es). Put it square to the
nav grid, best with its middle on whole metres. Copy `office-tables.test.ts`, which throws every table both ways and walks round it.
Pictures: `tools/scripts/flip-tables.mjs`.

### The cars

Every parked and street car can be shot to pieces and blown up: `src/world/cars.ts` (rules) and `src/world/carSkin.ts` (what is drawn).
The numbers are in `CarTuning` and `BLAST` at the top of `cars.ts`. The bodies are still built by `map/office/cars.ts`. The cargo van in the
yard is one of them (`body: 'van'`): cab doors, a sliding side door, two back doors and a load bay behind them, on the same rules and numbers.

| Stage | What it is |
|---|---|
| Whole | 1000 health. Triangles in the map's merged meshes, as before: nothing extra is drawn or ticked |
| Hit | Holes and scraped paint where the rounds land, sparks. Each window stars, then falls (45, the windscreen 110). Lamps go out. A tyre (40) bursts and its corner drops. One car in a few sounds its alarm, two at once |
| Panels | Doors (260), bonnet (320), boot lid (280) and bumpers (200) hang on a hinge, then fly off and stay on the ground |
| Smoking | Below half its health |
| Burning | At no health: 4.5 to 6 s of warning, less if it is shot again |
| Wreck | The explosion: 7 m, 130 damage. Then a black shell, on fire for 14 s and smoking for 26, still solid cover |

- **Any gun hurts a car.** Rounds count 1.25 times on the engine, 1.3 on the tank, 0.8 elsewhere, a quarter on a wheel and 0.3 on glass. The
  big-bore rule is about the building only.
- **A car never brings the building down.** Its explosion does to props, glass, facing, people and other cars what a barrel's does, and skips
  the frame (`boom` in `objects.ts`).
- **Chains.** It reaches cars within 10 m that no wall hides. They burn for 0.8 to 2.2 s, and no two go up within 0.12 s.
- **Thrown.** A strong blast makes it one Rapier body until it lies still, then its colliders, nav block and cover move to where it lies.
  12 cars and 24 panels move at once.
- **When the floor goes** (`carriers.ts`) the car falls with it, and rolls. A slab that lands on one squashes the roof by how heavy it was.
- **How it is drawn.** The first hit cuts that car's triangles into 26 bones and hides the originals (their index run is zeroed). All damaged
  cars share one skinned mesh a material. Holes and soot are a small texture layer for each car.
- **Reset** (`world.reset()`) puts back the index run, place, colliders, nav, glass and paint exactly. The test compares the buffers.

### The cradles

The window cleaners' two platforms, on the plaza face (`GONDOLA`) and on the tower (`PERCH`): `src/world/cradles.ts`, drawn by `cradle()` in
`map/office/parkour.ts`. Each hangs on two cables, each cable on its own arm: a weighted davit on the roof with a clamp over the parapet, or a
bracket on the tower. Untouched, they are triangles in the map's merged meshes and a few static colliders: nothing draws or ticks them.

| What goes | By what | What happens |
|---|---|---|
| A cable (60) | Any gun or blade: three rounds of the SMG. A blast close to it | That end drops. The platform swings on the other cable as one Rapier body, knocks into what is in the way and is frozen where it comes to rest. The loose cable hangs from the arm |
| An arm (220) | A heavy gun, a rocket or a satchel. Never a grenade, the MGL or a shotgun. Or what it stands on goes: parapet, roof, tower | The arm falls as a piece of its own, and its cable with it |
| Both ends | | It falls and stays as wreckage |

- **It never harms the building.** Glass, props, cars and people under it are hit through the source `debris_crash`.
- **Whoever stands on it rides it down** and can walk off. A platform that hangs by one end is a ramp to walk on.
- **The wreck at the plaza door.** Flat on the ground, the platform lies across the door from the cubicles. Its street-side rail folds outwards as
  it lands and the floor is a step of 12 cm: `NavGraph.raise` lifts the nodes under it instead of blocking them, and only its two end frames are
  solid. Lying any other way it blocks the nav where it is lower than a man's head, which leaves the door free.
- **Reset** puts back triangles, colliders, joints, nav heights and place. `office-cradles.test.ts` compares them, walks an enemy's route and the
  real player through the door both ways after every order the cables can break in, and holds a guest to the host's wreck.
- **To film it:** `tools/scripts/office-cradles.mjs` (`CRADLE_SCENE=left|right|both|shot|last|ride|parapet|roof|perch`) with `tools/sheet.mjs`.

**Two rules when adding to a room.** Dressing must not draw from `kit.rng` (it moves the chairs, and cover with them): use a private
`mulberry32`. And a thing standing on a desk goes in `loose(...)`, or it hangs in the air when the desk is gone.

## The security gates

`map/office/gates.ts` draws them, `world/gates.ts` moves them, `gates.test.ts` holds them to it. One line at z = 4.35, level with the
reception desk: on each side of it a pane of glass, three cabinets with two 1.5 m lanes between them, and a 2 m wide gate shut against
a post by the wall.

- **They never stop anyone.** The wings are thin furniture: rounds meet them, bodies do not. They swing 86 degrees away from whoever
  comes, 0.12 s of their speed ahead of them (a dash too), and fall shut on a loose spring in about a second. Turned past 0.6 rad a
  wing is out of a round's way as well.
- **Cabinets are solid**, 0.19 m wide and pointed at both ends, so a run into one slides off. A collider under 0.2 m wide centred on a
  whole metre blocks no nav cell: keep it so, and every lane keeps a row of cells.
- **Staff and visitors.** Enemies get the green arrow. A player gets a red cross for 1.6 s and, at most every 25 s and three times a
  run, two chirps and a red flash; after that the gates give up. `GateTuning` has all of it.
- **Co-op:** each game swings its own wings from the bodies it sees (`PropLink.remotes`), nothing is sent. What breaks is furniture,
  so the host decides it.
- **To add one:** write the wings with their hinge at the item's origin and push a `GateSpec` on `FurnitureSet.gates`.

## The main stairs, the cleaner's store and the den

`office/stairwell.ts` (`stairwell.test.ts`). The flight is a 0.3 m slab on the old running plane (same width, slope and surface, so the
route and the feel are unchanged), closed risers, a string and a banister on the open side, a wall handrail, lights set into the tiles and a
plastered soffit. Before, the collider was a block 5 m deep that also stuck out behind the stairs where nothing was drawn.

- **What falls together.** Slab, treads, strings, soffit and banister are one unit (`stair`). The tiled wall below is `spandrel`, four pieces.
- **The store** (G08) is the tall end, z -15 to -12.8, behind an ordinary pair of Office doors (a wall line in `plan.ts`, so the Office has 44).
  Mop sink with two taps that run when shot, bucket and press, rack, chair, radio, a bare bulb. Enemies walk in and out of it.
- **The den** is behind the "temporary screen", a plain breakable `divider`: rounds, blows and blasts break it, the host decides, and it blocks
  the nav until it goes. It is on no map, and G08 is missing from the lobby's directory on purpose. The low end past z -11 is walled off.
- **Its pickup** is one Mega Health from `MapSpec.stashes`: placed by `Pickups.layout` at the start of a run, taken once, with no beam of light
  and no dot on the minimap (`source: 'stash'`), and not pulled through walls. In co-op each player has their own, like every pickup.

- **The nosing** is a yellow strip over the front edge of each tread (`plaster`, a duller piece in the middle). The striped `hazard` texture
  is too coarse for anything a hand wide: it shows as loose triangles.

## What furnishes the rooms

`office/comforts.ts` (beam seats, sideboards, framed pictures, coat stand, rugs) and `office/stationery.ts` (bins, cartons, reams, paper racking
`stock`, the collating machine `sorter`). All of it is furniture made of parts, so it breaks, and the host decides it in co-op.

| Room | What is there and why |
|---|---|
| Copy, print | Racks of paper stock and binders, copiers, a collator, bins, a work table, a pinned board, a poster. All round the walls: the floor between the three doors stays clear (`office-map.test.ts` walks it) |
| Waiting | Four beams of four moulded seats facing the counter's number, a way through the middle and one from door to door |
| Director | The charter over a sideboard where he sees it, a rug, the building's portrait, a table for two |
| Executive, both | Sideboard under "Who to ask" or the painting, rug, coat stand or a table for two |
| IT, records, break room | A ticket board, binders, forms and cartons; lamp and cartons; two pedal bins and a clean fridge |

- **Pinned boards** are `pinboard()` in `signage.ts`: five sheets by name. `picture()` takes any `art` and a size.
- **The dice.** The twenty swivel chairs of the waiting room and half a binder rack in each copy room are gone, but their draws from `kit.rng`
  are still made (`waiting`, `shelves(..., rolled)`), so everything placed after them stays where it was.
- **`paintWhite` is chipped.** On a board, a fridge or a binder it reads as dirt: use `plaster` for a clean painted face.
- **The sign sheet is nearly full** (4,072 of 4,096 pixels high). A new picture needs a smaller `ppm` somewhere.
- **What comes off a wall** used to hang in the air when more flew than there are bodies for: the look down for the floor began inside the wall's
  collider. `Furniture.rest` now begins 0.15 m out into the room and stops at the next wall. Loose sheets fall at their own pace each
  (`PaperTuning.pace`), so a drawerful scatters and does not come down as one clump.

## Trees and planters

`src/world/trees.ts` (`Trees`, owned by `Breakables`), written by `tree()` in `streetscape.ts`. Twelve street trees, each with a bone for
its trunk and one for each of its nine boughs (`FurnitureSet.bone`), in the furniture's geometry. **Until one is touched they are still
meshes and cost no draw, bone or shadow of their own.** The first hit puts all twelve on their bones; a reset puts the still meshes back.

| What hits it | What happens |
|---|---|
| A round through the crown | Leaves in that tree's colour drift down and lie there (`fx.paper`, kind `leaf`). The sprays within 0.95 m of its line wear out (13 to 58 health each), shrink, then go: a magazine in one place makes a hole. Any round does it, an enemy's or a friend's too (`WorldObjects.rustle`, called at the end of `Combat.fireRay`) |
| A round into the trunk | Splinters, and a pale scar (96 at most, the oldest goes) |
| Heavy fire along a bough, a near blast | The bough (170) comes off, drops and lies |
| Enough damage to the trunk (1400) | It snaps. `TreeTuning.worth` is what a point of damage counts for: 0.4 from a rifle, so about 125 rounds; 3.2 from a .50, so 4 or 5; 11 from a grenade and 20 from a rocket, so one close by. No weapon's own numbers changed |
| Fire at its foot | After about a second of a real fire it catches: 9 s from the lowest leaves up, black, then bare |
| The nuke | Its ring strips and blackens every tree as it passes; those within 38 m and about half of the others snap away from it |

- **The fall** is a pendulum over the cut (0.45 to 1.5 m up, where it was hit), slow for the first second, then hard. Five points of the
  trunk look ahead each step. A prop or pane in the way takes a blow first and stops the tree only if it still stands. Then it bounces,
  the foot slides off the stump and it lies there, or leans on what stopped it and falls on when that goes. It breaks props, and any
  window within 2.1 m of a bough's end, through the source `tree`, which never reaches `destruction.blast`: **no tree harms the building.** 260 to an enemy under the
  trunk and 60 in the crown, 45 and 12 to the player, once a fall.
- **Afterwards** the trunk is one low box, the nav is blocked along it, the stump has a box as high as the cut, the standing
  collider is off and `world:coverGone` is raised. The map's still shadow, leaves included, is drawn again at most every 0.12 s while a
  tree falls and every 0.4 s otherwise.
- **`tree()` and `trees.ts` go together:** the lower trunk is written first, the second corner of a spray is its stalk, 22 sprays a bough.
- **Planters** (`planter()` in `outside.ts`) are furniture: walls in lengths of about 1.5 m (240), earth in lumps (300) and each shrub (90)
  on its lump. A lost wall spills earth. Nothing solid stands for a shrub, so `Furniture.rustle` finds the rounds that go through one.
- **Co-op.** The host decides (`docs/notes/coop.md`). A guest thins crowns on its own screen at once, asks the host about the trunk, and runs the same
  fall from the host's word.
- Proofs: `trees.test.ts`; `tools/scripts/office-trees.mjs` (scenes, and `TREES=perf`); trees in `coop-world-props.mjs` on the Office.

## The Office comes apart

Explosives break the building: a rocket opens a hole, several drop a floor, a big call-in takes a wing, and it can all be brought
down to rubble people walk and fight on. It is one cluster (`office`) of the same destruction engine Holdfast and the Endless War
buildings use (`src/world/destruction.ts`). What is different is that nothing is redrawn to make it breakable: the cluster
stands on the map's own merged meshes and colliders, so the building looks and plays the same until something breaks.

| File | Holds |
|---|---|
| `map/office/frame.ts` | `FABRIC`: every kind of member, how strong, what it is made of. Turns the kit's marks into members |
| `kit/kit.ts`, `kit/geo.ts` | The marks. `kit.stuff` names what is being built; `kit.unit(stuff, fn, holds)` makes one uncut piece and lists the points it hangs from; `kit.fixedTo(unit, fn)` ties trim to it; `geo.own(STREET, ...)` keeps street things out of the building |
| `structuralSkin.ts` | Which triangles of the static meshes belong to which member. Breaking one switches its triangles off in the index buffer and draws the pieces from the same vertices, so baked shade and tints stay |
| `structuralFrame.ts` | What carries what: spans, cantilevers, load on columns |
| `framedBuilding.ts` | The blast on the building, sagging, falling, rubble piles, wrecks, crush damage, `breaks()` and `apply()` |
| `office-demolition.test.ts` | The balance, with satchels thrown by the real weapon: what each weapon and call-in may take off the building |
| `fallingTower.ts`, `rubbleSlabs.ts` | The tower's fall; slabs that stand out of the big piles |
| `navKeeper.ts`, `floorWatch.ts` | The walking graph after a collapse; tells what rests on a floor to look down again |

**What carries what.** Outer walls, the core round the stairs and lift, and the columns carry the floors and roof. Partitions stand
between them and carry nothing: losing one drops only itself. The tower is made of the same kinds of member, floor by floor. What hangs
outside (canopy, scaffold, fire escape, gondolas, sign, skybridge) stands while more than half of its hold points do. A blast at the feet of
the scaffold counts for the bay above, and a bay that loses its legs goes over outwards and lies in the yard. Ground, street, boundary facades and skyline never break.

The car park stands on **14 columns**, 6 inside and 8 round the edge, and on nothing else. Each stands over the one below, with the same section;
the edge ones are 0.45 m in from the slab's edge, from a kicker on the slab to a head under a beam that goes all the way round. Its ramps hold nothing up: each length needs both its
ends, and what is left hangs at most 9.5 m from the top. Losing a member puts its load on the columns within reach, and a
column carrying too much buckles, so a side that lost its columns falls and the rest follows once about half are gone.

**Strength**, in hundredths of a rocket at the point of the hit:

| Outer wall 84 | Core wall 132 | Partition 36 | Floor 285 | Column 360 | Parapet 80 | Stair 420 | Tower column 260, cladding 60 |
|---|---|---|---|---|---|---|---|
| Car park ramp 150 | Deck, landing 85 | Post, lamp post 80 | Booth, container 110 | Plywood 26 | Stone fin, dock 95 | Sign 75 | Sheet steel box 70 |

**Outside.** Nothing you can walk up to is left out, except the ground, the street, the shop fronts and gate walls that close the site in, and
the skyline.

| Thing | How it is made | What takes it down |
|---|---|---|
| 6 street lamps, 10 gate masts, 4 lamps on the car park's roof | `post` | One rocket. The light goes out with the post, or when its glass is shot |
| Freight container, generator enclosure, van, ticket booth, louvred plant | `cabin` | Two rockets or a satchel; it goes over and lies there, solid |
| Dumpsters, condensers, steel crates, ticket readers, the roof's AC units | `hull` | One rocket |
| Parcel dock: two concrete blocks, cages on the back one held by the front one, awning on them | `pier`, `cabin`, `deck` | One or two rockets on the front block bring down the cages and awning |
| Generator pen's wall, canopy fin | `pier` | One rocket a length |
| Bus shelter | furniture | Any gun for the glass, pane by pane; a post takes the roof with it. Its notices go with their pane |
| Fountain rim | furniture, 48 blocks | A rocket opens a gap of about 8 blocks; the water stays |
| Benches, bins, bollards, plywood crates, the pallets by the container | furniture | Guns; one rocket |

What stands on a floor needs floor within 12 cm of its middle once something beside it has gone (`EDGE` in `carriers.ts`), or a chair stays up next to the edge.
Parked cars are cut up one a frame (9 ms each) when a blast or a lost floor reaches several, and so are the leaves of the second door and on that one blast tears.

The furniture among these has `PartSpec.blast`, what a blast's damage counts for on it: a steel bollard or a stone block takes a third of a
magazine and still goes to one rocket. A unit of steel falls in one piece however thin it is (`fractureGrid` 1 x 1 in `frame.ts`).

**What a blast is worth** (`POWER` in `framedBuilding.ts`, scaled by its radius over 8 m, falling off with distance): rockets 100, light explosives (barrels, enemy rockets,
mortars, gas lines, generators) 55, satchel and C4 170, armour rounds 160, siege weapons 250, Quiver warheads 60, the nuke everything. (Satchel here is the demolition charge: a plain one is 45, the anti-tank mine 30, the IED an 18 m bomb like the missile, the other mines 0. `docs/notes/weapons.md`, "The satchel's charges".) A burst wider than 17 m
is a bomb and counts at least 400 before scaling (the airstrike's last one, the AC-130's 105 mm). **A satchel or C4 also breaks whatever it is stuck to
outright** (`planted`), whatever that is worth: it is the tool for bringing the building down, and one on each support is the way to do it. Its damage
to people is the weapon's own and has nothing to do with this table. **Grenades and the grenade
launcher do nothing to the building**; they still break glass and props. Server racks, copiers, vending machines and coolers (5 m or less)
pop without hurting it: a magazine into the server room sets off 24 of them. This table is the Office's only.
**The Distraint Frame:** the Guided Heavy Missile counts as an 18 m bomb, power 900 (`MISSILE_MOST`; its 26 m would be 1,300), and the rings of its pressure wave
(36 to 70 m, `pressure_wave`) break glass and props only. Before that one missile took 99 % of the building. A mortar HE shell is an armour round of
6 m, 120. Cluster bomblets (arm, mortar and howitzer), the twin grenade launcher and mortar white phosphorus do nothing, by the grenade rule (`FRAME_SMALL`).
Percent lost: one missile 5 to 7, three 14, a mortar barrage 2, a whole rack 3, one MIRV 2.

**Bullets, on every map** (`destructionMaterials.ts`; owner, 2026-12-25). A bullet breaks structure, which is anything but glass, only if it
is big bore: 12 mm and up, or a cannon. That is the Piledriver, Sabot, Auger (not its fragments), Autocannon and Lance, the Trommel with its
12 mm rechamber and the Awl with its .50 conversion (`WeaponDef.bigBore`), the .50 HMGs, and vehicle and aircraft cannons. Every shotgun
(slugs, the Mattock and the Mech's too), pistol, SMG and rifle, the Furrow, the plain Awl and Trommel, the Metalstorm and every 7.62
machine gun mark a wall and never take it down, and neither do their Hellfire bursts. In the Office a big bore round breaks the cell of
drywall or plywood it hits; concrete takes the Autocannon's burst.

**How it goes.** A broken wall or floor splits into ragged cells round the hit; the cells in reach are thrown out, the rest stand. What
lost its support sags with a groan, one piece every 0.22 s, then falls. When 30 or more pieces lose their support at once it is a big
collapse: 0.8 s of groaning, then it rolls outwards from the charge at 24 m/s, whole bays falling together with what stands on them ("rafts"), dust
clouds rolling out ahead and the camera shaking by distance. Loose cells are given play along the wall's face, or they wedge in
their own hole like a jigsaw. Concrete shatters where it lands and leaves a pile; steel decks, posts and ramp lengths fall in one piece and
lie there solid (a "wreck") until a blast close by breaks them up.

**The tower** (`towerBreak` in `structuralFrame.ts`, `fallingTower.ts`). A rocket opens a room on the ninth floor like anywhere else. A storey that has lost half its
supports, or so many off one side that the weight above lies outside what is left (0.21 of its width), gives way, and **everything above it goes**: from the
street up, whichever storey was cut. About 20 rockets into one floor do it. Those storeys are lifted out of the map as they are, with what stood in them;
they lean with the groans of the frame while the windows burst from the foot up, the foot is crushed, and they fall, bending at each floor. Each
storey that meets something bursts there into its own columns, floors, cladding, glass and paper, breaks what it hit, and throws up a bank of dust
(`fx.collapse`). What is below the cut stands.
Debris is drawn from meshes of at most 65,536 points each (`FULL` in `structuralSkin.ts`): one mesh that doubled cost 40 to 60 ms the frame it grew. In the
film of it (day and night, headless, 1440x900) the median frame is 8 ms, the 99th percentile 30, and the worst one, the first rocket, 90.

**A nuke does not wait for any of that** (`flatten` in `framedBuilding.ts`). Whatever its wave has passed goes in the same frame, up to 150
members of it: about 80 of the building's slabs fly off whole, away from the burst, the rest is dust and chips, and the rooms go with their furniture.
No support is worked out until it is over; the rubble is laid then. The whole Office is gone about 0.7 s after the burst. Until 2026-12-27 it went
4 members a frame with groans between: 86 % still stood after 2 s.

**What it takes** (percent of the building's pieces lost once it has settled; `office-demolition.test.ts` holds the limits):

| One rocket | Five rockets | Airstrike | Warthog | AC-130, 40 s | Nuke | 16 satchels at random | 13 on the core line and columns |
|---|---|---|---|---|---|---|---|
| 0.2 | 1.5 | 5 to 8 | 5 to 6 | 5 | 100, tower too | 3 to 8 | 73, tower too |

AC-130, a whole 120 s sortie with its bomb: 10 to 13. Its rounds reach the building through `Objects.blastFrame`, because their blasts are
`worldObject` and skip the map; the bomb counts as 18 m there (`FRAME_MOST`), or it would take a fifth by itself.

Car park: a charge on one column 4 %, three on one side 16 %, the west half's seven 49 %, every other column or all fourteen 98 %.

### Aircraft that come down

An aircraft smashes what it lands on, by its size and speed. `ExplosionSpec.crash` (`CrashHit`: point, velocity, `chopper` or `plane`, force) goes with the
blast it already had. `Combat.crush` gives the hit to `FramedBuilding.crash` first, kills whoever is under the hull (3.4 or 5.5 m, no cover), and then the
fuel goes up as before. A `plane` strikes three times along its way, 5 m apart (`HULL`). Percent lost at 14 places, and all the building ever loses to one
crash is there: the tower stands in every case.

| | Office | Car park (an airstrike there takes 17 to 29) |
|---|---|---|
| Helicopter: enemy gunship, transport, door gunner; called-in; flown | 0.3 to 3, a hole of about 4 m through the roof and the floor under it | 1 to 11, one bay at most |
| Plane: AC-130, Warthog, Raptor, Lancer | 3 to 9 | 6 to 25 |
| Drone | nothing, glass and props only | nothing |

- **It hits what is there.** On this map a falling aircraft feels for the building with rays (`world/comingDown.ts`): the tower in its way, the roof as it stands
  now. Elsewhere the nav graph or `skyline.ground` still answers. The tower only wears: the hull slides down its face onto the roof.
- **It falls on.** A hull that breaks a floor goes through and strikes the next with 0.55 of its blow, down to a quarter, so it ends up in or under the hole.
  A wreck, its tail and its rotor look down five times a second and fall when their floor goes. Pieces that come off break glass and props, never structure.
- **An AC-130 is steered** to come down 8 m past the middle of its circle, or at the nearest place with nothing tall within 20 m (`roomAt`): left alone it
  fell about 100 m outside the map. It is drawn 1.8 times life size to be seen from below, 73 m across and wider than the building, so it comes to its life size
  during the fall (`CrashPlan.life`). At the old size its tail stood inside the tower with only the tips of the tailplane out in the open, like two loose fins.
- **A plane's hull stays on the rim** of its hole: it slumps level with its nose down in (`NOSE_IN`), while the blow goes on through the floors under it. It
  burns there for 12 s (`fx.napalm` over hull and wings), propellers still, and is gone.
- **The player's own aircraft** (sources ending `_crash`, `spares()`) still never set off a barrel or hurt the player: nor does the rubble for 6 s, or a car it
  throws.
- **Shot to pieces in the air** it does nothing to the building from up there; the hull does when it lands. Overtime's strike jets burst high, so only their
  heaviest piece strikes, as a helicopter.
- **Reset destruction** takes away a wreck that lies under a roof or inside something (`Wreck.shutIn`); a called-in one goes at once.
- **Cost** (2026-12-26, production build, 24 enemies, day, 1440x900 at 2x, busy machine, the game's own time a frame, ms): median 5 to 6, p95 8 to 10, worst frame
  gunship 43, transport 36, AC-130 53. The AC-130's was 137 until doors went one a frame and `quickRemoval` (`physics/Physics.ts`) kept Rapier's wrapper from
  looking through every collider on the map for each body that goes. What is left is the furniture and props of a 16 m blast, which break in its frame.
- An aircraft the player flies leaves no wreck, as before. In co-op the building only changes for the host, as with every other blast.

Tests: `office-crash.test.ts`. Films: `OFFICE_SCENE=gunship|gunshipIn|transport|ac130` with `contract=outpost` in `office-structure.mjs`.

**People.** Whoever stands on a lost floor falls. Falling masonry kills husks and hurts the player, at most 60 health for one collapse
(`CRUSH`, fading over 6 s), so a healthy player survives a floor coming down; the tower's landing has its own hit of 70. A pile waits
to rise while the player stands in it, and a wreck never lies down on them, so nobody is shut into rubble.

**Afterwards.** A lost floor is closed to enemies at once. Once the building has been still for 0.4 s (or 3 s have passed) the walking graph
is sampled again a few rows a frame beside the live one and swapped in, so enemies come through breaches and over rubble. Spawn points,
pickups, supply pods, doors, fire, cover and Overtime's roof marks move to a valid place or go. `world.reset()` puts everything back.

**Reset destruction** (pause menu and the F1 panel, on every map with buildings that come down; not in co-op, PVP or a mission). `Hud.resetDestruction()`
draws a curtain, then `world.restore()` (`src/world/restore.ts`) runs `world.reset()` under the run as it is: wave, score, credits, weapons and
enemies stay. Marks, blood and loose pieces go. The player, enemies, allies, the Frame, bodies, pickups and pods that would be in a wall, shut in
or under a floor go to the nearest clear nav point (`World.clearSpot`); a tank or a captured Frame that came down with its roof is back up on it.
It is one frame of 30 to 60 ms. **Anything else on a map that can be lost restores itself from `Objects.resetProps()`**, which `world.reset()`
calls; there is no second list. Proof: `tools/scripts/office-reset.mjs`.

**For things attached to it:** `destruction.carrierAt(point, reach)` is the intact piece nearest a point, and
`destruction.onRelease(fn)` calls once when a piece stops being intact (not when it is only split into cells).

**Caps.** 84 pieces in the air, 170 lying, 170 piles, 4 breaks a frame. All limits are counts, not clocks, so a slow machine breaks the
building the same way.

**Co-op: not wired yet.** Cells and ids are the same on every machine (they come from the member's place and the hit, rounded to 0.05 m). Until
a sync exists **a guest's blasts and the nuke do nothing to the building on the guest's own screen**. The host must send every break:
`structuralBreaks()` is the whole state (cuts, pieces gone, piles, wrecks) and `applyBreaks(state)` brings a fresh map to it silently, which
covers a late arrival. For a live break the host has to send the cut and what was released, and for the tower when it starts and
which way it leans, because that is worked out as it happens.

**Limits.** The minimap picture and the baked light do not change when walls go. Lying concrete has no collider of its own (piles and wrecks
do). Pieces settle by the physics engine, so two runs lie slightly differently.

## Proving it

```
nice npx vitest run src/world/map/office --testTimeout=60000
nice npx vitest run src/contracts/office.test.ts
OP2_SKIP=1 OP2_VIEWS=lobby,open,server,plaza node tools/shot.mjs --port 5293 --url "/?sandbox=map&map=office" --script tools/scripts/killhouse-verify.mjs --out tools/out/office/v.png --wait 1500 --dpr 2 --w 1440 --h 900
node tools/shot.mjs --port 5293 --url "/?contract=outpost&map=office&autostart=1&dev=1" --script tools/scripts/office-live.mjs --dpr 2 --w 1440 --h 900 --wait 500 --timeout 300 --out tools/out/office/live.png
OFFICE_BOOM=server node tools/shot.mjs --port 5293 --url "/?contract=crucible&map=office&autostart=1&dev=1" --script tools/scripts/office-boom.mjs --dpr 2 --w 1440 --h 900 --wait 500 --out tools/out/office/boom.png
node tools/shot.mjs --port 5293 --url "/" --script tools/scripts/office-menu.mjs --dpr 2 --w 1440 --h 900 --wait 500 --out tools/out/office/menu.png
SHOOT=columns,cabinet node tools/shot.mjs --port 5293 --url "/?contract=crucible&map=office&autostart=1&dev=1" --script tools/scripts/office-shootout.mjs --dpr 2 --w 1440 --h 900 --wait 0 --timeout 240 --out tools/out/office/shoot.png
```

`office-cars.mjs` shoots, burns, blows up, drops and crushes cars in fixed scenes (`CARS_SCENE`; `CARS_SCENE=perf` measures them).

`office-shootout.mjs` fires real guns in 24 fixed scenes and has the frame-cost run (`SHOOT=perf`, options in its header). `office-ruins.mjs`
checks that people fall with their floor and that waves find their way over the ruins; `office-restart.mjs` flattens the building, plays out
the wave on the ruins with a real gun, restarts, and lists anything the restart did not put back.

The building coming apart: `office-structure.test.ts` beside the map, and three scripts whose headers have the commands.
`office-structure.mjs` films one of 16 fixed scenes, or a wave on the ruins, for `tools/sheet.mjs` (`OFFICE_SCENE=wall|floor|tower|flat|ruins|...`), `office-structure-perf.mjs`
times a rocket, a wing and a nuke with 24 enemies, `office-guns.mjs` empties real guns into its walls and lists what broke, and `office-ruins.mjs` checks that people fall with their floor and that waves find their
way over the ruins. `office-views.mjs` shoots the same 38 cameras on two builds, to show that the whole building looks as it did.

| Check | Result |
|---|---|
| Static | The combined build at night: 429,019 triangles, by day 429,207 (the test's limit is 430,000, raised on 2026-12-26 for the owner's fix list after GPU time at the garden, garage and tower stayed at 1.0 to 1.5 ms a frame; new dressing must first save some), 184 lights (limit 185) and 39 meshes. 1,277 colliders (walls and floors stand in bays) and 18,014 navigation nodes. |
| Doors and fountain | All 43 doorways clear with doors open. Tests cover use, kicks, enemy passage, damage, reset, wading, washing and drying. |
| Nav | Every entrance and every room reaches the lobby and back; the floors join by stair A, the roof stair, the fire escape and the skybridge |
| Supply pod | 14 spots outside, all under open sky, one within 60 m of every room; it lands in both modes |
| Breakables | 442 props in 37 meshes. A rack row chains. The gas line goes valve by valve and stops at the server room wall. Up to 24 chairs tumble at a time. Reset restores all. |
| Parkour | The ticket booth, freight container and parcel dock routes pass, alongside the canopy and gondola, scaffold, sign wall run (both faces) and tower perch. |
| The owner's fix list, all three branches (2026-12-26, quiet machine, 1440x900 at 2x, seven views by day and seven by night, before 1540c2db6 / after) | 60 fps in every view, 95 % of frames within 16.8 ms, both. A frame drawn without waiting for the screen 0.95 to 1.16 / 0.96 to 1.15 ms. Draws 138 to 162 / 150 to 173, triangles in view 679,000 to 738,000 / 721,000 to 780,000. Two rockets into the plaza platform's arms: one long frame of 117 / 100 to 117 ms, the first explosion's |
| Every room | `tools/scripts/office-rooms.mjs`: 60-odd cameras through every room, stair and deck; `OP2_VIEWS=lobby,copy` keeps some. The gates in motion: `office-gates.mjs`, and `SHOOT=gates` or `gatesblast` with `office-shootout.mjs` |
| Shootout, intact (2026-12-25, 1440x900 at 2x, before / after) | Open office 118 / 134 draws, lobby 123 / 140; map 250,330 / 376,256 triangles; an uncapped frame waited out on the GPU 2.8 / 3.0 ms; load 2.0 / 2.2 s |
| Shootout, 10 s of automatic fire, a rocket, 20 enemies | p95 16.7 to 16.8 ms before and after, worst 33 either way (one 150 ms gap in one of seven runs after, not in the game's own time and not seen again); game time median 7.5 / 8.2 ms, p95 10.9 / 13.1 ms |
| Combined build against the one before the overhaul (2026-12-25, uncapped, 1440x900 at 2x, two rounds in turn, ms) | 10 s of fire, 20 enemies, High: median 5.4 to 6.2 / 6.5 to 7.0, p95 9 / 12, worst 26 to 35 / 97 to 117. Medium: median 4.1 to 4.3 / 6.9 to 9.3, p95 6 to 7.5 / 13 to 18, worst 21 to 25 / 47 to 48. Whole building, 24 enemies: median 2.2 / 2.4 to 3.0, p95 3.4 / 3.4 to 4.2. The nuke: p95 3.6 / 11 to 13, worst 13 to 56 / 50 to 57. To playing 5.5 / 6.3 to 8.3 s. A third round on a busy machine: High p95 24.5 / 30, Medium 23 / 23 |
| The same build with cars, trees, signs and the outdoor sweep against the one without (11329563c), High three rounds, Medium three and two, in turn, on a busy machine (load 15 to 34), ms, without / with | 20 enemies, 10 s of fire, High: median 10.6 to 14.3 / 12.9 to 13.6, p95 30 to 33 / 25 to 29, worst 63 to 70 / 62 to 65. Medium: median 8.1 to 10 / 9.7 to 12.3, p95 25 to 28 / 15 to 29, worst 52 to 61 / 63 to 64. Not taken on a quiet machine |
| Swarm, original lobby, 60 s at 1440x900 at 2x | 24 alive, 23 within 6 m, nothing stuck. 182 draws, 594k triangles median; frames 16.7 ms median, 33 ms p95 |
| Squads, original lobby, 60 s | 8 men, 7 in cover at once, closest 1.2 m, through the lobby's columns. 176 draws, 415k triangles; 16.7 / 33 ms |
| Cars (2026-12-25, night car park, 1440x900 at 2x, 60 Hz screen, shared machine) | Untouched: 142 draws and 706,207 triangles, the same as the build before. One car hit: 150 / 713,211. 20 enemies: 192 / 1.19 M. Six cars going up among them: 282 / 1.68 M median, 332 / 2.33 M worst. Frames 16.7 ms median, 16.8 p95 throughout; the first hit costs 9 ms once. The one long frame of a first chain (up to 0.8 s) is the first dismembered enemy's shaders: plain grenades in the same crowd give it with no car near |
| Kill House, same runs | Swarm 142 draws, 521k triangles; squads 137 draws, 369k. Frames the same |

## Known limitations

- **Movement tests use scripted input.** They check reachability. How easy it is to spot a route during a fight still needs player feedback.
- **Draws run about 40 over the Kill House** (inside the Outpost's 151 to 196). The breakables are 37 meshes; merging kinds into a
  BatchedMesh would take most of that back, untried because the world's material patch has not been checked against it.
- **The squads hold long.** In Endless Humans a squad that has not seen the player can hold its gate for 40 s before it moves: the AI's,
  not the map's, but the Office's long approaches make it show.
- **Drones fly straight.** Flyers enter over open sky; indoors they meet the same walls they meet on every map.
- **Facing opens no hole through a wall.** A bared stud wall is still a wall: breaches are the structure's (`destruction.ts`).
- Leaks leave no puddle. World fire does not burn furniture.
- **Allies and elite soldiers do not listen to `world:coverGone`**; they find out as they always did.
- **The extinguisher's cloud is only a look.** It does not block an enemy's sight.
- **The tower is out of bounds by being solid**, and its gondola is a perch with no way on but back down.


---

# The Sump: the Rim and the Works

Maps 1 and 2 of the horror mission (`map: 'sump_rim'`, `map: 'sump_works'`), in `src/world/map/sumpRim/` and `src/world/map/sumpWorks/`.
Every place, route and collider comes from each folder's `plan.ts`. What follows is how they are dressed. Fly them with
`/?sandbox=map&map=sump_rim` and `/?sandbox=map&map=sump_works`.

**The rule for dressing.** Nothing decorative has a collider, and it never draws from `kit.rng`: that stream also shapes the heaps'
colliders and the crates, so one extra draw would move them. Each file has its own `mulberry32` stream, seeded again inside its
author function, so building a map twice gives the same map.

**Light.** Each room has cold white lamps in pools, one dim blue fill (`FILL`) so a body between the pools still shows, and one warm
light over the way on. A large saturated lamp tints the baked fog for its whole radius: that was the old brown and red wash. In the
mission the Works runs at exposure 0.88 with its baked light at 0.73, so judge it there and not at the sandbox's 1.0.

| Kit file | What |
|---|---|
| `kit/weather.ts` | `weather(kit, shades)`: ages finished vertex colours in place. No triangles, no draws. Call it last |
| `kit/glow.ts` | `glow`: light with a strength per vertex, which the shared emissives cannot do. `film`: wet dirt with a soft edge. `pool`: a puddle or a smear as one quad, its outline, spatter and drag streaks drawn by the film's shader. One mesh and one draw for each of the two materials, added to the map's `scenery` |
| `kit/remains.ts` | Goggled clones, wrapped bodies, slag lumps, floor stains (`blot`), runs down a wall (`runs`). `smooth` blends normals over whatever is drawn inside it |
| `kit/rooms.ts` | `inRoom`: dressing that is drawn only while the camera can see into its room, because the world's own mesh is always drawn whole. No baked contact shade, so only for things that hang or stand behind glass |
| `kit/ash.ts` | Ash and embers in a box that travels with the camera. One draw |
| `kit/plume.ts` | `plume`: smoke, steam and moving flames, placed while authoring. One instanced draw for all of a map's fires |

**What the radio says is there, and where it is built:**

| Line | Built in |
|---|---|
| The crashed Packmule and its door gun, Line One | `sumpRim/yard.ts`, `downedPackmule` |
| The burnt truck with the rocket launcher | `sumpRim/spoil.ts`, `burntDocket` |
| The west drain, blown open | `sumpRim/spoil.ts`, `drain` and `burst`. The collider is still the whole flat grating: men and Dockets cross it. TALLY 2's painted road and its ruts stop either side of it (`ground.ts`), or they would roof the hole; a test checks that |
| Freight stamped HOLDFAST 7742-F | `sumpWorks/shell.ts`, `crate` and `batchMark` |
| Rails and hooks | `sumpWorks/shell.ts`, `hookRail` |
| Three winches over the Misprint | `sumpWorks/receiving.ts` |
| A goggled figure in every tank | `sumpWorks/vats.ts`, `vatTube` |
| Cracked glass in the next wing | `sumpWorks/breachGlass.ts` |
| The sheared ramp, the iron stair, the far ledge with a gun | `sumpWorks/dropShaft.ts` |

**The vats that burst.** Each of the six fronts is one mesh named `sump.breachGlass.0` to `.5`, by its index in `BREACH_VATS`: the lit
fluid, the three figures in it and the cracks. The mission bursts a vat by setting that mesh's `visible` to false. The empty drum and
its jagged rim are in the map's own geometry and stay. The map's `reset()` shows every front again.

**Blood on a floor** is `blot(..., 'wet')`, which is a `pool`. The shader keeps it dark red whatever the lamp does (deep in the middle,
thinner and brighter at a broken edge) and gives it small glints, red with a white heart. Broad pale ones read as milk and flat ones as chips. `isBlood` tells it from oil and soot by its
colour. A stretch over about 1.5 combs it into drag streaks. A pool lies on one plane: on a ramp, pitch the frame with the ramp.

**The slag heaps' embers.** `seam` draws a honeycomb of cracks that all join, and `crust` the plates between them. Both take their points from
`moundSkin`, the heap's faces as built, so nothing hangs off a corner; a test fires a ray at every heap to check it.

**Triangles.** Clones and wrapped bodies take `far` where nobody gets within about 25 m (fewer sides, no bevels). A lump given its `bed`
drops the faces that are wholly under the slag. In the Works the hung bodies of the hall, the tank row and the wing's glass fronts are rooms:
`SEES` in `breachGlass.ts` holds where the camera can see each from. Open a new door or window into one and that rule must change with it.

**The film breaks itself up.** `film` wears through on world-space noise in its shader. An even, smooth film reflects a lamp as a white sheet, so do not lower
its roughness. It is drawn after the haze, so it fades out by itself from 28 m to 72 m; without that, blood 75 m away shows at full strength.

**The way in, told by light:** the Packmule's fire and its smoke are what the Pad sees first, road flares lead to it (`flares`), and a rail
of hung bodies follows the ramp down to the Blast Gate (`haulLine`), over head height and broken at the landing for the adit door.
Over the Lip (`lipWalls`) two more rails come out of the winding house, all of it 4 m up or higher so the leap and the fight stay in view,
and the berm behind the player still burns inside.

**The menu picture** `src/ui/screens/previews/sump_rim.webp` is the Rim's `flyin` view at 1024x512. Shoot it again when the skyline changes.

---

# The Deep Lines and the Kettle: dressing (The Sump, maps 3 and 4)

`sumpDeep/` and `sumpKettle/` each have a `plan.ts` (every number the mission reads), room files that raise the walls, and a last
stage that dresses them. The dressing adds one collider (the crew's fuel tank, deep in its recess) and moves none.

| File | What |
|---|---|
| `sumpDeep/dress.ts` | `Dresser`: flanged pipe (`run`), set tallow (`drips`, `pool`), sign plates (`plate`), gut-red mains (`vein`). Its own dice, so a change here never re-rolls a room. Both maps use it. |
| `sumpDeep/stage.ts` | `buildStage`: all pilot flames and pours in one draw, all lamp haze in one, all stencilled words in one. |
| `sumpDeep/dressing.ts`, `sumpKettle/dressing.ts` | What stands where. Static shapes go into the map's merged geometry. |
| `sumpDeep/scenery.ts`, `sumpKettle/scenery.ts` | `spec.scenery`: runs the clock. The Deep one also lays the moving boil (`SUMP_DEEP_BOIL`). |

- **The radio tells the truth.** Crew dead at the valve with the FIRE IS LIGHT tank; the patched cross-over at x -32 already leaking; mains
  over the bridge with room to hang from; clones on the rails; HEAVY and HEAVIER over the Cage's lockers; the Titan's harness on the
  hook; gold round the west bulkhead; the last cache on the player's left going down; INTAKE 1 to 3 painted on the floor; LID BRAKE 1
  and 2 on the wall behind each brake; LEDGE at the foot of both south ribs.
- **Blackout.** The haze under the eight Tallow Line lamps reads the mission's lamp lenses and goes out with them. Never add a baked light
  or a flame to that hall: a baked light cannot be switched off.
- **Lights** are pools: small radius, dark between, each with a lamp, flame or seam to come from. Overlapping big radii fill the fog and
  turn the room one colour, which is what both maps looked like before.
- **The boil** glows from its own picture (`moltenGlow` in `sumpDeep/scenery.ts`): hot seams and hot plates, slid by the kit's own offset.
  Its level is `BOIL_GLOW`, set outright every frame, never multiplied. It must stay the brightest thing in the chamber. Eight small
  lights at the edges of the walk and the deck put it on the rails and on legs; wider ones fill the air and hide the far shutter.
- **The arena has to show bodies.** In the Press Hall four cold lights 4 m over the floor and the red spill from the presses' mouths are
  there so a Hound at 30 m stands off the floor and the wall. Judge any change to them, or to the Kettle's six gold floor lights
  (`glow` in `sumpKettle/cavern.ts`), with live enemies at 10, 20 and 30 m, not on an empty room.
- **Colour.** The glowing materials ignore `tint`: only their own colour shows, so gold cracks are `lava`, not a tinted `emissiveDim`
  (that is always white). Gut (`FLESH`) goes on `paintWhite`; `rubber` is near black before any tint reaches it.
- **The Kettle's roof.** Eight great mains hang between the return bells, over the top of the hologram's band (`HOLOGRAM.y1`) and 32 degrees
  or more off both brakes, with bodies stored under them. Keep new roof work out of that band: the 48 cities are drawn in it.
- **Words** in `Stencil` are free text, drawn once to a 2048 px sheet when the map loads.

## Fire and water

`src/world/water.ts` (`objects.wet`) is the one list of places that are wet now: `rain` under a running sprinkler (2.9 m), `jet` where a
holed pipe lands, `pool` (the fountain), `splash` (a burst cooler), `foam` (an extinguisher's cloud, 3.6 m for 6 s). Whatever burns asks it
about the spot it burns on and goes out there with `fx.steam` and `fire_douse`: ground fire (`fire.ts`), the Kiln's pools (`Flames.ts`),
furniture, props and office doors (`flammable.ts`), cars, trees, burning structure, men (`EnemyManager.douse`) and burning bodies
(`gore/fire.ts`). **White phosphorus and thermite never go out** (thermite on the ground is its own `FuelKind`). Falling water washes the
player as the fountain does: blood off, gun wet, wet footprints for 14 s.

- **What burns** is marked by material in `flammable.ts`: `FUELS` for furniture (wood, board, cloth, paper, plastic, electronics and shrub burn;
  metal, stone, glass, ceramic, soil do not) and `PROP_FUELS` for props (carton, plant, chair, divider, monitor). A new map's furniture needs
  nothing written on it. A thing warms, catches, flames, blackens (its own vertex or instance colours), warms its neighbours, lights men who
  lean on it, and falls apart. It never hurts the player. Carpet (`MapSpec.floors`) burns where it is lit and does not spread. Plaster does not
  burn. The Office's building frame does not either (`DestructionManager.addThermalHeat` skips it).
- **A flame's damage** on something that burns is cut to 12 to 15 %: it lights it instead of chopping it up.
- **Sprinklers go off by themselves** after about 3 s of big fire below (`FurnitureTuning.trip`), run 30 s, then rest 40 s. Shot, they run 14 s.
- **Water cooler:** a pistol or rifle round in the bottle makes it spurt for 5 s. The fourth, or any bigger round, bursts it (`fx.splash`) and
  the cabinet stands on. The cabinet shot out falls into panels. It no longer explodes, hurts anyone or flies.
- Caps: 56 things alight in each set, 170 flames a second, 3 lights; 10 leaks.
- Co-op: the host decides. Furniture codes 4 and 5 are "alight" and "put out"; props and doors use `break` with `lit`, `doused`, `bottle`,
  `taken`. A late joiner is told of burning furniture and burst bottles, not of burning props, doors or how black a thing already is.
- Proof: `tools/scripts/fire-water.mjs`. Tests: `water.test.ts`.

## Broken buildings: what they cost to draw

Standing walls are drawn in batches (`destruction.ts`, one mesh per 256 m chunk and material). A wall that cracks or falls gets
meshes of its own, and a demolished Badlands leaves over 1,000 of them. Pieces that have been left alone for 1.5 s
(`WRECK_REST_SECONDS`) go back into shared pages (`wreckBatch.ts`): 64 m chunks, one list per material and shadow setting, at
most 24,000 vertices to a page, and at most one group of 48 pieces merged every quarter second, so a collapse never pays for it
in one frame.

- `touchPiece(node)` must be called before a piece changes shape, colour or place. It takes the piece out of its page at once and
  starts the 1.5 s again. `promoteNodeFromBatch` does it for every hit.
- `retirePiece(node)` is for a piece that is gone for good: it also frees its buffers on the graphics card.
- Glass and burning pieces are never merged.
- `manager.wreckStats` gives the loose pieces, the merged ones and the pages.

## Surplus, the Desert Raid map (rebuilt 2026-12-22)

`src/world/map/desert/`; its `index.ts` lists what each file holds. What is particular to it:

- **The ground outside the town is a height field** (`land.ts`): one grid (3 m where vehicles drive, 9 m to the edge of play, 60 m to
  the horizon) that is drawn, solid and read by `groundY(x, z)`. Anything on wheels out there takes its height from it. The road rolls up
  to 2.2 m, slope up to 0.2 (`desert.test.ts` holds it under 0.3). The town floor (x -84..84, z -291..96) is flat, with the pits.
- **Rock** (`rock.ts`): `cliff` follows a line and never stands proud of it by more than 0.15 m, so the line is the edge of the walkable
  ground; `both` makes a ridge, `open` stops at the rim under a terrace. `boulder`, and `bank` for blown sand. Mesas and the arch's
  stones are the Badlands' own (`badlands/terrain.ts` `mesa`, `landmarks.ts` `stone`).
- **Things people built** (`craft.ts`): `part(id, kind, pos, half, stuff, colour, opts, draw)` makes a destructible node of tin, rust,
  timber, mud, cloth or bags with a modelled shell. **`skinBreaks`** (new, `StructuralNodeSpec`) lets a node with a modelled shell still
  break with the irregular fracture: the shell is the unbroken look, and the first damaging hit breaks a plain panel of `color`.
- **Sun:** a map may set `sun` (a direction) and `sunGain` on its `MapDef`; Surplus's stands low over the right shoulder on the way in.
- **Life** (`life.ts`, `spec.scenery`): blowing sand near the camera, vultures that climb after a blast, flags, wind pumps, dust devils.
- Budget: about 366,000 static triangles, 334 colliders, 57 baked lights, 75 to 90 draws in the town.
- `tools/scripts/desert-look.mjs` (fixed views from the player's eye), `desert-break.mjs` (what breaks and how), `desert-tour.mjs`
  (a section cold, with numbers).
