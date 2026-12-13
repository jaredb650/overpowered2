# Holdfast

Foreclosure takes place in a squatters' free port on the salt flats of Brine. The map is in
`src/world/map/holdfast/`. See `src/campaign/missions/foreclosure.places.ts` for the mission marks
and [Foreclosure](../campaign/FORECLOSURE.md) for the campaign sequence.

| URL | What |
|---|---|
| `/?contract=foreclosure&autostart=1` (or `/?map=holdfast`) | Foreclosure on Holdfast. `&beat=<id>` starts from a beat |
| `/?sandbox=map&map=holdfast&view=overview` | Fly camera. Views below |

Views: `overview`, `high`, `ac130` and `ac130East` (on the gunship's orbit), `lz`, `shanties`, `trench`, `fuel`, `gate`, `wallOut`,
`gunPad`, `step`, `mainStreet`, `lane`, `saltLane`, `saltStreet`, `square`, `squareHigh`, `roof`, `craneStreet`, `stacksFoot`, `stacksA`,
`chimney`, `stacksTop`, `stacksEnd`, `aisle`, `grandad`, `craneCab`, `craneLeg`, `quay`, `slip`, `slipFloor`, `flak`, `harbourWalk`,
`westRoad`, `westGate`, `pans`, `pansWide`, `cannery`, `southGate`, `quayStairs`, `dockEntry`, `portLights`.

| File | Holds |
|---|---|
| `plan.ts` | Every number and the data other systems read. No three.js |
| `ground.ts` | Salt, the Pans, the sea, the dry dock's hole, the salt dyke, wrecks on the Flats, the invisible walls |
| `brine.ts` | Mineral pools, tire tracks, distant salt conveyors, shipping and shore lights |
| `terminal.ts`, `tide.ts` | Offshore loaders, silos, beacon, water, pilot launch, terns and stack emissions |
| `tenements.ts`, `sailmarket.ts` | Homes, workshops, the Port Office clock and the four sail canopies |
| `shards.ts` | Profiles and contact hulls for chipped stone, split wood and folded sheet |
| `dockworks.ts` | Two banks of brine evaporators with detachable stacks and delayed pressure releases |
| `port.ts` | Route signs, lamp runs, posters, market mosaic, dry dock, breakable service equipment |
| `demolition.ts` | Holdfast-specific clusters, fittings and collapse behavior |
| `curtain.ts` | Seawall bays, buttresses, lock doors, their broken profiles and the pieces they shed |
| `headworks.ts` | Signal rooms and radio masts on breakable piers, the main gate signs and the west hoist truss |
| `town.ts` | The walls and gates, wall guns, firing steps; the outer shanties (shacks, trench, fuel farm, roof guns); the Market and the Square; cover for the battles. `clearOf()` keeps scattered dressing off roads, Frame routes, marks, spawns and firing lines |
| `yard.ts` | The stacks, the chimney, the gantry crane and its cab, the quay and its crane, the Slip, the harbour wall and flak tower, the boat shed, the cannery |
| `props.ts` | Painted terraces and shanties, stalls, awnings, bunting, bulbs, banners, flags, braziers, loudspeakers, hulls |
| `index.ts` | Stages, zones, spawns, views |
| `holdfast-map.test.ts` | The proof |

## The layout

x east, z south, north is -z; the salt at y 0. About 330 by 235 m inside the invisible walls (x -166..163, z -112.5..122), salt to the
horizon west and south, sea north and east.

```
 z -112  sea ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
 z -105  |  harbour wall, walk at 4 m ---- FLAK TOWER (x 12..28, 24 m) ------ caisson ------|
         |  west    tower   BOAT SHED        quay     THE SLIP (x 84..152, floor -6,        |
 THE     |  road    road    (x 30..62)       crane    ramps S, W, E; caisson N)        east |
 PANS    |   |                               (deck 6)                                  quay |
 (white, W  =====================  QUAY APRON z -56..-44 (stairs at the aisle’s mouth)  ===|
 salt,   A  gantry crane over the west stacks, cab at 22 m                          |  quay|
 Old     L  WEST STACKS (parkour)  | CRANE AISLE |  E1 (7.8, stairs)  E2   | QUAY   |canne-|
 Mother's L  C2 7.8 / C1 10.4 / gap |  x 50.5..62.5 | snipers on its edge     | ROAD   |ry    |
 loop)   |  B 10.4 + chimney / A 5.2 |  12 m        |                         |x110-125|      |
 west    |  barricade, cul-de-sac      CRANE STREET z 8..15 ================================ |
 gate at |  MARKET: blocks w1..w6 | THE SQUARE (x 58..82) | blocks e1..e8, SALT STREET z 26..32
 z -20 ->|  lanes 4 m, terraces    |  fountain, loudspeaker |  QUAY STREET x 116..122          |
 z 50    |==== south wall 8.6–9.6 m, guns x 40 and 100, MAIN GATE x 67..73, breach x 55 ====|
 dyke    |  OUTER SHANTIES: trench (x 30..58), roof guns, sniper's shack, fuel farm (x 140..161)
 (7 m)   |  THE FLATS: LZ (40, 95), wrecks, two tracks for the technicals, the flats road at z 113
 z 122   -------------------------------------------------------------------------------------
```

What changed from the plan's paper layout (section 5): the town wall runs on to the sea at x 163, and a salt dyke (7 m, no climb) carries
it south to the map's edge, so the approach to the Pans runs through the west gate or a breach in the reinforced west wall. Grandad holds the crane aisle under the load
at `hoist` (x 56.5, z -20). The Slip spans x 84..152, z -92..-56. The flak tower stands on the harbour wall at x 12..28.

## The places, area by area

- **The Flats.** White salt crust, the LZ ring and H at (40, 95), kept clear (the test drops rays on it). A beached trawler, a dead skiff,
  three burnt trucks. The flats road along z 113; two tracks for technicals from the south edge to the gate's apron (`westTrack`,
  `eastTrack`, routes `technicalWest`, `technicalEast`).
- **The outer shanties.** Ten furnished salt workers’ cottages surround the smaller shacks and two open workshops.
  The lane from the landing zone keeps both signal rooms in view.
  The **trench** (`TRENCH`, a 2.4 m walk between earth banks, zig-zag, gaps at the corners) for white phosphorus. Two **roof guns**
  (`ROOF_GUNS`: shanty houses with stairs and a mounted gun in sandbags on the roof). The **sniper's shack** (`sniperShack`). The **fuel
  farm** (`FUEL`: three tanks that are real explosive tanks, barrels, a berm): the glide bomb's target. The gate's approach is open ground.
- **The wall.** The seawall rises from 8.6 m to 9.6 m beside the main gate. The two wall guns on 2.1 m timber pads
  face south over lowered parapets. Four stretches of firing step at 1.7 m line up with the lookout slots.
  The gate has two steel leaves and a sign facing each approach. The other way through is the bay marked with
  orange chevrons at x 55 (`breach`). The step ends beside it so the charge opens a path all the way through.
  Each bay switches its collision, navigation and visible damage together. Cracked edges expose the aggregate
  and reinforcing bars. The signal rooms, signs and masts come down with their supports. The 9.1 m west wall
  runs north to the harbour wall. A truss spans the reinforced 8 m haul gate at z -20.
- **The Market.** Fourteen blocks of shops, market halls, shacks and barracks sit along the lanes. The glazed shops have
  street entrances and rear stairs to the flat roofs. The upper homes rise above the arcades. The Port Office on
  block e5 carries the tide clock. Each dial can break separately and the copper lantern falls with its drum. The Frame can take
  Salt Street and Quay Street on the return run.
- **The Square.** The fountain, PA mast and pavement compass mark the centre. The night market faces inward. Four sail canopies have independent supports. Canvas awnings,
  tins, folded cloth and salt packs belong to individual destructible stalls. Cartons, plants and meals on the ground can
  break independently. Side strings of lanterns leave an opening over the square for the courier.
- **The stacks.** Cyan lamps and numbered bays mark the 12 m crane aisle from Crane Street to the quay. The suspended
  container hangs over Grandad. Shoot the winch or the freight to drop it on the tank. Stairs on the east face
  of E1 reach both sniper nests. A, B and E1 keep their fixed climb faces. C1, C2, the low row in the gap and E2
  use individual cargo supports. The west barricade closes the direct ground route from Crane Street to the salt line.
- **The gantry crane** spans the west stacks and the aisle at 20.5 to 22 m on a west leg (two plates with a chimney between) and an east
  column on E1. The **cab** with the Sabot (`craneCab`) sits on the girder at x 27..34.
- **The quay.** The floodlit apron (z -56..-44) connects the aisle and east road. The **quay crane**: a roofed deck at 6 m on four legs west of the Slip,
  illuminated stairs up from the apron, a shift desk and a boom over the dock, with the checkpoint over the quay (`quay`, `thresherRack`, `quayHealth`,
  `quayArmour`), reached on foot so the squad rejoins. The **quay road** up the stacks' east side; the **cannery** (a long painted shed)
  across it on the east quay.
- **The Slip.** The dry dock, floor at -6: ramps down from the south (the 14th's way in, and the Frame's way out), west and east; the
  caisson to the north under the harbour wall. The south ramp has cyan edge lights and the two side ramps have orange lights. Keel blocks and cradle rails break up the floor.
  Gas lines and fire points line the basin walls. The two banks of evaporators above the caisson vent through
  individual stacks. Their pressure releases can start a chain within either bank. The gap at x 118 stays open. `frame` (112, -6, -82),
  `courierWreck`, `doorGun` (the courier's door gun), militia from `slipNorth` (the harbour quay), `slipEast`, `slipWest`.
- **The harbour wall and flak tower.** The wall has a 4 m walk, a parapet and three flights of stairs. The campaign
  creates the 24 m tower and its four guns at runtime. The map keeps that footprint open and marks it on the minimap.
  Beyond the walk, a pilot launch follows a closed route between the seawall and the freighter. The boat, wake,
  rotating beacon and terns share the machinery clock. Blasts startle only nearby flocks.
- **The west gate and the Pans.** Amber signs lead from the west road onto the salt. Service lights and mineral pans
  break up the white ground around Old Mother's track loop. The conveyor towers and freighters sit beyond the playable
  area. Keep the middle clear for the convoy, the crawler, the Harbourmaster's Frame and the ejected pilot.

### What breaks

`rigPort` opts the port into impact-centred fracture. For eligible panels, the first hit cuts the panel into
irregular cells. Shared cut planes determine visible edges, physical hulls and which neighbouring pieces
carry the remaining load. Trim, valves and clock faces use individually authored supports. Destroyed
masonry leaves a low, traversable pile at the foundation. The ground check ignores other temporary
structure colliders. Static quay checkpoints, designated climbing faces and offshore scenery stay in place.

The loose debris pools have shared caps across shape variants. Large pieces use convex contact hulls.
Small flecks use cheaper collision or visual particles. `demolition.test.ts` covers collapse, collateral
damage, restoration and emissions. `shards.test.ts` checks the closed surfaces, contact shapes and slot reuse.

## Route cues at night

Cyan marks dock traffic. The signs at Crane Aisle face both directions, since the player comes back through
the yard in the Frame. Amber marks the market and salt line. The minimap uses cyan for wide lanes and amber for
the three ramps into the Slip. `WANTED_PLACES` is shared by the noticeboards and the campaign's poster meshes.
Keep new overhead dressing clear of the central camera view and the Frame's swept height of 6.4 m.

## The mission's names (`foreclosure.places.ts`)

`PLACES` names every place; `MARKS` is the part the beats name today plus every route's marks (the validator refuses a mark nothing
names). A stage that names another place adds it to `NAMED` there.

| Export | What |
|---|---|
| Checkpoints | `lz`, `shanties`, `gate`, `square`, `quay`, `slip`, `frame`, `harbour`, `pans`, `deck` (the Harbourmaster duel on the salt) |
| The beats' places | `outerShacks`, `sniperShack`, `wallGuns`, `wallGunWest`, `wallGunEast`, `breach`, `breachKit`, `eastBureau`, `eastMilitia`, `lanes`, `marketRoofWest`, `marketRoofEast`, `marketRoofNorth`, `stacks`, `stacksSniperA/B`, `quayRoad`, `hoist` (Grandad), `craneCab`, `craneSalvage`, `thresherRack`, `quayHealth`, `quayArmour`, `slipNorth/East/West`, `doorGun`, `courierWreck`, `backStreet`, `backTank`, `flakTower`, `flakGun1..4`, `mother`, `deckCrew`, `deckGun` |
| `OVERWATCH` | The gunship's orbit (`over: 'lz'`, radius 160, altitude 185, as `docs/notes/progression.md`) and its targets: `outerShacks`, `sniperShack`, `trench`, `fuelDepot`, `roofGunWest`, `roofGunEast`, `aaWest`, `aaEast` (the anti-air teams), `openGround`, `techW1`, `techE1`, `wallGunWest`, `wallGunEast` |
| `BATTLES` | The war: `flats`, `eastStreet`, `westWall` (pinned by the west wall gun), `marketCorner`, `squareCounter` (the counter-attack into the Square), `quayRoad` (the long way round). Each `{ at, from }` as a `battle` step takes them |
| `ROUTES` | `technicalWest`, `technicalEast`; the Frame's `frameStacks` (out of the Slip, down the aisle to the Square), `frameMarket` (Salt Street, Quay Street, the quay road), `frameHarbour` (to the flak tower), `frameWest` (the west road, out of the gate), `framePans` (a loop on the salt) |
| The stacks | `stacksFoot`, `stacksClimbed`, `stacksTop`, `stacksEnd`, `aisleSouth`, `aisleNorth`, `aisleBureau` |
| `ZONES` | `westGate`, just outside it |

From `plan.ts`: `LEVEL` (the nav's floors: -6, 0, 1.7, 2.1, 3, 4, 6, 7.8), `STACKS`, `CHIMNEY`, `GANTRY`, `WALL_GUNS`, `ROOF_GUNS`,
`FUEL`, `TRENCH`, `STALLS`, `BLOCKS`, `ROADS`, `FRAME` (3.6 m), `HOLDFAST_SPAWNS` (twelve on foot in back lanes, yards and the harbour;
four flyers over the sea and the salt). `spec.emplacements`: the two wall guns, then the two roof guns.

## The stacks' parkour route

Its numbers are `PARKOUR.stacks` in `src/campaign/parkour.ts`; the map test plays it with the real Player on the map's own faces.

1. **Wall climb** from Crane Street up A's south face: two high, 5.2 m. Walking does not get up; a jump at it with W held is the climb.
2. **The chimney.** B is four high in two halves with a 1.5 m slot between them, opening onto A's top. B's outer faces refuse the climb
   (`Kit.noClimb`), so the slot is the only way up: wall to wall, a jump off each cling turning the view to the other wall (the bot does
   it in two to three climbs from the slot's floor). Climbable liners just proud of each face carry the hands.
3. **The gap**: 5 m between B and C1 at 10.4 m, a run and a jump. A row of single containers fills it below, so there is no alley.
4. **Down**: C1 to C2 (7.8) to the apron, behind Grandad. Head south along the aisle for the rear flank.
5. **Optional, the Sabot:** the gantry's west leg is a chimney from the ground to the girder at 22 m (eight or nine climbs); walk the
   girder to the cab.

No nav node stands on any stack top west of the aisle or on the crane: the tops are not levels, and the one at 7.8 (C2, the
barricade) is cut off and dropped. So the Bailiffs, who stay off jump links, take the aisle or the quay road.

## Proving it

Use an available private dev port in `OP2_PORT` and a fresh task folder for the captures.

```
npx vitest run --no-fs-module-cache src/world/map/holdfast --testTimeout=60000
OP2_VIEWS=overview,ac130,ac130East,square,saltStreet,stacksTop,aisle,slip,flak,pans node tools/shot.mjs --port "$OP2_PORT" \
  --url "/?sandbox=map&map=holdfast" --script tools/scripts/fort-shots.mjs --out tools/out/holdfast/v.png --wait 2500 --dpr 2 --w 1440 --h 900 --timeout 280
node tools/shot.mjs --port "$OP2_PORT" --url "/?contract=foreclosure&beat=overwatch&autostart=1" --script tools/scripts/foreclosure-live.mjs \
  --out tools/out/holdfast/f.png --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900
```

The map tests build the real world. They check the minimap openings, poster clearance and sightline to the
courier, the destructible market stock, walkable marks and spawns, the sealed and breached gates, battle cover,
gunship visibility, technical routes and the LZ. A swept box follows each Frame route every 0.5 m. The player rig
also climbs the west stacks, crosses the gap and reaches the crane cab. `demolition.test.ts` exercises the
destructible structures separately.

For current counts, run the map test with `--reporter verbose --silent=false`. The static budget is under 400,000
triangles, 950 kit colliders and 140 baked lights. Structures, breakable props and runtime actors carry additional
geometry and physics. Use gameplay captures for the loaded scene.

## Placement notes

- The 3 m walls can be mantled. The dyke and the stack barricade refuse the climb.
- Shack placement uses a seeded grid filtered by `clearOf`. Moving a road or mission mark can move shacks.
  The salt and skyline details have their own random generators.
- The east column of the gantry stands among the snipers on E1. Leave both the upper route and the ground aisle usable.
