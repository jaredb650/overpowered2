# The Office: a real tower, real lifts, real doors

Owner's request, 2026-12-27 (voice). Built on branch `office-tower`, finished 2026-12-27. Numbers live in `src/world/map/office/plan.ts`; how each part
works as built goes into `docs/notes/world.md`. This page is what was asked for, what was decided, and what is done.

## What the owner asked for

1. Drainpipes and gutters to climb, on the office, the car park and round the map.
2. The office lift: a steel lift door with caution tape, opened with E; a real car behind it; a hatch in its ceiling, opened with E or
   shot open, a real swinging metal hatch that dents and can be destroyed; the shaft above it. The other two floors: lift doors
   standing open behind caution tape that snaps when you run through it.
3. Metal doors that dent and lose chunks (as in Counter-Strike), on every way outside, the double doors beside the front doors, the
   cleaner's store, and wherever a building would have one.
4. The big front doors are tempered glass: a couple of hits before a panel goes, then all of it at once.
5. The tower is a real building: under it, upstairs, a lift core with emergency doors, emergency stairs and a lift shaft; in it, real
   floors with offices; stairs and a lift shaft to its roof.
6. The tower's shaft is far taller, so it has real things to hold on to that save your progress.
7. A way up the outside of the tower by gutters, pipes and window ledges, starting where the window cleaner's gondola already points.
8. All of it comes apart. The tower shatters like a real tower, not in big slabs.

## Decisions

- **Footprint.** The tower stands on walls that go down to the street: x -28..-4, z -18..-6 (it was -27.4..-6, -17.7..-8).
- **Storeys.** Eleven of 4.4 m on the roof (8.8), so 8.8 to 57.2, then a parapet and plant to about 61. It was 60.
- **Core** on its north side: lift shaft x -18..-14, stairs x -14..-7, both z -18..-14; a riser cupboard and washroom beside them.
  A lobby (z -14..-11) and the offices along the plaza side (z -11..-6), and at the west end, right through.
- **Under it.** The Director's office and the print room upstairs become TOWER LOBBY and TOWER CORE. The Director moves to the top floor.
- **The lifts are out of service**, both of them: the owner asked for "the same elevator" in the tower. The car stands at the bottom
  with the hatch in its ceiling, and the shaft is the climb.
- **Tower shaft holds:** landing sills on every floor, bracket beams between them, a counterweight parked half way, a broken run of
  ladder. Every third floor's doors stand open behind tape; the rest are shut and open with E.
- **Doors** share one system (`doors.ts`): hinges, latch, co-op, fire. What a leaf is made of is separate: `timber.ts` (as it was),
  `sheetmetal.ts` (dents, then torn holes), `tempered.ts` (crazes, then bursts into dice). A lift door slides; the hatch is thrown up
  and over onto the car's roof (hanging down it blocked its own hole).
- **Destruction.** Every storey is made of the same kinds of member as the building under it (`frame.ts`), so a rocket opens a room
  on the ninth floor. When too little of any one storey is left, all above it goes over as `FallingTower`, which is now made of those
  very members: storeys burst into panels, glass and furniture where they land.
- **Not asked for, so not built:** a lift that runs; enemies who use the lifts.

## Budgets

Before: 429,000 triangles, 1,277 colliders, 184 baked lights, 18,000 nav nodes, light volume 148 x 32 x 106 m. After: 621,000, 2,336, 282
and 19,350, and a light volume twice as tall (64 cells).

## Progress

- [x] Doors: metal, tempered glass, sliding, hatch
- [x] Caution tape
- [x] Office lift: car, hatch, shaft
- [x] Tower lobby and core upstairs
- [x] Tower floors, stairs, shaft, roof
- [x] The way up the outside; drainpipes on the office and the car park
- [x] Destruction by storey; the fall
- [x] Light, nav, zones, minimap, rain, aircraft approaches, bounds
- [x] Tests, films, notes
