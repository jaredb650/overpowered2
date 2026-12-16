# Where the paint lifts

Watch the lower edge of the dent. A red piece tips away from the plate, flips over to show its dark underside and leaves a patch of exposed primer. The top row uses `finish6=0`. The bottom row repeats the same contacts with the default finish. The first column follows a live Range encounter at step 33. The next four show a held pose at steps 20, 42, 46 and 66.

![Paired armour close-ups with a red chip lifting, breaking away and leaving a dark nick with a bright metal rim](finish.webp)

## How the edge breaks

The existing dents already press the shell inward and store local strain on its private vertices. The [finish](../../../src/enemies/plateFlakes.ts) reads the same field as the paint shader. On a new dent it looks for a broad, exposed pair of triangles within 77 mm of the hit. An average strain of 0.19 can start a loose edge. Rolled edges, tiny fasteners and back faces are excluded.

A fourteen-point outline straddles the diagonal. Both halves follow the bent triangles and share an edge with a thin steel rim. The chip takes the original colour of its face. The less strained side acts as a hinge. The other side lifts, overshoots and settles in 160 ms. A further local rise over 0.045 at a mean strain of at least 0.84 lets the same piece go. Hits elsewhere can move the shell without releasing the chip. Losing the panel frees any chip still attached.

The chip starts its flight in its current world pose. It spins for up to 360 ms under gravity and shrinks over the last 75 ms. The primer follows the original panel through further dents and an intact throw. Shattering or recycling the panel clears the primer. A limb, slice or distant body keeps the ordinary copied wear and skips the temporary meshes. The gear copy preserves normal children, their order and their UUID draws.

## What carries through play

The [Range replay](../../../tools/scripts/gore6-finish.mjs) uses the existing seeded held input against a stationary Brute. Each pair changes only `&finish6=0`. Both distances gave the same five impact steps. The sleeve lifted at 24. Chest health stepped from 39 to 26.5, 14, 1.5 and 0. At 4.25 m the chest chip lifted at 29 and broke away at 34. At 2.12 m the later contacts overlapped less. Strain on the chosen face rose from 0.410 through 0.655 to 0.665. The chip stayed until the panel came off at 43.

The second camera follows the 4.25 m encounter. The held view instead rests the arms and applies two contacts through the corpse plate adapter on the live model. It isolates lift at step 12 and release at 42 without flashes. It leaves the plate at 14 health. All four pairs matched hit records, health, local contacts, plate transforms, throw records, marks and wipes. A separate Animation Studio check matched camera position and rotation at all 18 samples. Wrist positions varied by up to 0.037 mm.

On the 1440 × 900 player canvas the effect is small. At step 33, 8 pixels changed at 4.25 m and 55 at 2.12 m in a 19 × 19 box centred on the chip. The near pair uses a fixed startup clock to align the surrounding sparks. The count uses an absolute change of at least 20 in any 8-bit colour channel of the paired JPEGs. Bright flashes can hide it completely. The close-up makes the turning edge much easier to follow.

A 74-step audit with the startup clock fixed matched all 833 shared random draws by step, value and caller, including eight Three.js UUID draws. The 69-step near pair matched all 828 draws. The held pair matched four draws for the first private geometry and zero on the second hit. With natural startup the first live pair differed by seven ambient audio draws overall. The first difference preceded contact. All 764 shared draws on the five live impact steps matched even in that pair.

A separate held-rig check compared the far batch with the chip attached and then removed. Both versions wrote identical positions, normals, colours, material data and indices at the ordinary slot limit and with room for all the gear. The gear snapshots matched all eight nodes and 88 shared draws.

## Cost and limits

The pool holds at most eight panels, with one chip per panel. It skips new detail beyond 11 m, on low quality and under dynamic resolution pressure. An idle slot can be reused when full. A moving piece gets to finish. There is no search on untouched bodies. The first fit checks at most 1,024 face pairs. Later dents on the same panel read just the chosen pair. The existing armour marks, plate wear and anatomy controls still apply.

| Warm Chromium CPU measurement | Median | 95th percentile |
| --- | ---: | ---: |
| Fit a chip in a reused slot and return it | 21.88 µs | 23.44 µs |
| Advance eight lifting chips | 1.00 µs | 1.00 µs |
| Advance eight airborne chips | 0.59 µs | 0.78 µs |

The probe ran 12 warm batches and 48 measured batches on an already dented shell. It averaged 64 fits, 400 lift updates or 512 flight updates per batch. These figures exclude initial allocation, ordinary dent work and rendering. Eight slots held 103,488 bytes of typed geometry attributes. The player replay peaked at four extra draws and 196 triangles across two panels. Program counts matched throughout. The original dry paint material serves both meshes.

The outline follows the pressed geometry and approximates the shader's fine crack lines. The primer sits fractionally above the surface for depth separation. The underlying shell and its collision shape stay intact. Flight has no secondary collision or force. Snapshots omit the extra relief and busy scenes can lose an older patch when a slot is reused.

## Reproduction

Use a private in-game server with `tools/shot.mjs`, `--url '/?map=range'`, `--w 1440 --h 900 --dpr 2` and `--script tools/scripts/gore6-finish.mjs`. Repeat with `--url '/?map=range&finish6=0'`. Set `N=92 VIEW=fp` for the player replay, add `DISTANCE=2.12` for the near case, or use `N=62 VIEW=close` for the second camera. Use `N=78 VIEW=bench PROFILE=1` for the held rig and timing probe. `WRITE=1` saves canvas frames. `AUDIT=1 N=74` fixes startup and records the shared draws, while `AUDIT=live` leaves startup timing alone.

The local films are in `tools/out/gore6-1216/finish/`. The five-second `finish.mp4` starts in real time, follows the same impacts at one-third speed and finishes with the held view at half speed. The paired `comparison.mp4` adds the near replay at half speed. The left side disables the added geometry. The right side uses the default. Both played through in Chromium at normal and half speed without dropped frames. The 19 focused suites passed 289 tests. The retained traces can be checked with `node measure.mjs` from that folder.
