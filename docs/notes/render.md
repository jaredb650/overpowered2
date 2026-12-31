# Renderer

`src/render/`. Entry point: `createRenderSystem(canvas)` from `src/render/index.ts`. Showcase: `/?sandbox=render`.

## Frame

One `render()` call runs these in order.

| Step | Target | Notes |
|---|---|---|
| Moon shadows | depth maps | Static map only when dirty. Dynamic map every frame, moving casters only |
| Viewmodel opaque | scene | Drawn first, squeezed into depth range 0..0.02 |
| World opaque + sky | scene | Same target and depth buffer. One resolve for both when the preset has MSAA |
| Depth copy | `depthTexture` | Published here, so soft particles and decals can read this frame's depth |
| Decals | resolved scene colour | Before AO and fog, so both apply to them |
| Half-res depth, GTAO, fog march + temporal, SSR | half-res targets | All driven by depth |
| Combine | HDR | AO multiply, SSR, fog, with depth-aware upsample |
| World transparent, viewmodel transparent | HDR | Single-sampled, against the world depth. FX sit on top of the fog |
| Bloom | R11G11B10 pyramid | Threshold 1.1, soft knee |
| Composite | canvas | Edge AA and sharpen when the preset has no MSAA, radial blur, CA, Khronos PBR Neutral, grade, low health, damage, speed lines, vignette, grain, dither |

Opaque and transparent are split by wrapping `sort()` on three's cached render list (`Renderer.hookRenderList`). Any object with `material.transparent` lands in the right pass with no opt-in. `material.transmission` is drawn as plain alpha, because a transmission pass would need the opaque list.

**Resolution.** The canvas is the preset's pixel budget, not the screen. `maxPixels` is a ceiling: the canvas takes the largest stretch of the screen from 1, 1.5, 2, 3 or 4 device pixels per canvas pixel that fits, and the page compositor does the stretch. Only those ratios are allowed. At 1.8x the bilinear stretch sharpens and softens in a repeating pattern that grain and wet floors show as a faint grid.

**Dynamic resolution** renders into the bottom-left corner of targets allocated at full size. The viewport of each target is the area in use, and `readArea()` in `fullscreen.ts` gives a pass the uv scale for it and the last uv a bilinear tap can use without reading stale pixels. A step only sets viewports and uniforms. Fog history and SSR read last frame's image with last frame's area, so a step does not restart them. `gl_FragCoord`-based reads, including the fx layers' `gl_FragCoord / uDepthRes`, work unchanged because the area starts at texel zero.

**Edge AA** runs inside Composite from one set of five taps: FXAA across real edges, luma sharpen everywhere else. It folds HDR into 0..1 first, because a raw blend of a 9x emissive strip and a dark wall still tone-maps to white. With no MSAA a neon strip thinner than a pixel breaks into dashes, so `EmissiveLines` draws each emissive mesh's edges in its own colour as GL lines, which rasterise unbroken.

The viewmodel shares the world's depth buffer instead of clearing it. Depth under 0.02 means viewmodel, and AO, fog and SSR skip those pixels. To keep the multisampled colour alive between the two `render()` calls, the target's `samples` is set to 0 for the first call. Both this and the list hook depend on three r187 internals, so re-check them when upgrading three.

## What is not drawn (2026-12-31)

From the owner's telemetry (Office, M5 Max): processor time follows draw calls (correlation 0.94), and a session goes from 180 draws and 2.7 ms
a frame to 1,000 to 1,700 draws and 15 to 25 ms as the dead pile up. So what cannot be seen is not drawn. `?cull=0` draws it all, to compare.

- **Hidden by the world** (`culling.ts`, `HiddenByWorld`). After the world is drawn, its depth is reduced to one furthest and one nearest distance
  a 16-pixel tile and fetched without waiting. A thing whose ball lies wholly behind that is left out. The picture is a few frames old, so it is
  looked at wider the further the eye has moved since. Fetching it stops the page 0.5 to 1 ms whatever its size (measured, Chrome on ANGLE), so it
  is done every third frame where walls hide much and every tenth where they do not.
- **Already in shade** (`AlreadyInShade`). A thing the still world keeps the sun off is left out of the moving shadow map: what it would shade lies
  further along the same light, in the same shade. The still map is read back in four strips each time it is drawn anew.
- **Loose pieces** (`placedPieces`, `drawList.ts`) are tested one by one; they were drawn even behind the player. A mesh that opts in must keep each
  instance inside its geometry's ball.
- **A body's ball** goes round its joints (`Character`, `REACH_PAST_JOINT`), not 2.1 m round its hips. Machines keep the old one.
- Always drawn: anything with `depthTest` off, an `onBeforeRender` of its own, `frustumCulled = false`, or `userData.alwaysDraw`.
- **One walk of the scene a frame.** `FlatPass` hands three.js the list gathered with the matrices, in place of walking bones and groups for each pass.
- **`shareAcrossMeshes(material)`**: one material on plain, instanced and skinned meshes made three.js look its program up again some forty times a
  frame. Each kind now has a view of the material (its prototype is the material, so every property is live). Use it on a built-in material that is
  on several kinds of mesh, never on one whose `onBeforeCompile` keeps the shader to write to later.
- **No shader is waited for in play** (`shaderQueue.ts`). A thing whose program is not linked is left out for the few frames that takes in the background. It
  was a freeze of 40 to 180 ms the first time an eye or a bandage was drawn. Warm what matters at load all the same.
- **Lamps shot out** (`LightVolume.hire`): three workers keep the world's solid cells from load, so a relight sends only the lamps (20 to 90 ms before).

Proof: `tools/scripts/cull-check.mjs` (any map: no pixel over the frame's own noise on ten maps), `long-session.mjs` with `LONG_PROOF` and `LONG_MOVE` (a camera
at 7 m/s: 1 frame of 600 differed, on a teleport). Measuring: `frame-profile.mjs` (by function, slow frames broken down, programs linked in play),
`long-session.mjs` (what piles up; `LONG_AB=1` switches each saving in one page), `leak-hunt.mjs` (who made the buffers nobody frees).

Measured on the Linux machine, Office, 14 or more men, eight guns in turn, three runs each in turn: processor time 11.7 to 8.2 ms a frame, worst 1 % 29 to 21 ms,
frames over 14 ms 19 % to 5 %, draws 362 to 261. A floor of 80 dead with nothing moving: 8.6 to 4.6 ms. **Not measured on the owner's Mac.**

**Room shadows** (`post/Gtao.ts`, `SceneLook.roomShadow`, High and Ultra, the Office only so far). In the contact shadow pass each pixel asks the light
volume which way most of its light comes from and looks 1.5 m that way on the screen; what stands there takes that share of the light. No measurable
cost here (0.06 ms the pass either way). Proof pictures: `tools/scripts/office-look.mjs`.

## Using it

```ts
const render = await createRenderSystem(canvas);
render.init(ctx);                     // Game does this
render.scene.add(mesh);
await render.bakeLightVolume({ bounds, lights, isSolid, voxelSize: 1.5 });
render.render();                      // once per frame, after the camera is placed
```

**Materials**

- `materials.world(name)` needs no UVs. Textures are projected from world position, so scaled boxes tile at true size. The texture sets are baked on the GPU at load.
- `materials.patch(m)` adds the light volume, moon shadow, reflection occlusion and baked specular to any `MeshStandardMaterial` or `MeshPhysicalMaterial`. Skinned and instanced meshes work, and so does the viewmodel scene. It composes with `onBeforeCompile` set before or after the call (tested in both orders). Keep the standard `#include` lines intact. A missing anchor logs `[render] patch: anchor ... missing`.
- Do not use `world()` materials on things that move in the world. The projection is world-locked, so the texture slides. The viewmodel scene is handled: it projects in eye space.
- Unpatched standard materials still render, with moonlight, dynamic lights and sky reflection but no volume light and no shadows.

**Lights.** `lights.flash` and `BakedLight` use three's units: irradiance is `intensity / distance²`, faded to zero at `radius`. Flashes peak on the first frame and decay with the square of the remaining time, on world time. Up to 64 requests are held, and the brightest at the camera get real lights. They also light the fog.

**Baking again.** `Renderer.relight()` bakes the volume once more from the same `BakedLight` objects after some were dimmed (shot-out lamps), in the workers, and swaps it in when done. The Office: about 0.32 s in three workers, 5 ms on the main thread, no dropped frame.

**Never change how many lights are visible during play.** Three keys every lit program on that number, so a light that is added, removed, hidden or shown (or whose parent group is) makes the next frame rebuild every lit shader on screen. On the owner's M5 Max that froze Desert Raid's pump yard for 14 s and the Sump's drop shaft for 12 s (telemetry, 18 to 22 Dec 2026). Use the pool (`lights.flash`, `lights.addFixture`) for small lights. If a light must be real, make it in the director's constructor, which runs before the shader warmup, add it to the scene itself and turn it off with `intensity = 0`: `campaign/foreclosure.ts`, `campaign/sump/depthDark.ts`, `campaign/desert/setpieces.ts`, `campaign/deprecation/director.ts`.

**Shadows.** `castShadow = true` is all a mesh needs. Everything casting at the time of `bakeLightVolume()` goes in the static map, except skinned meshes and meshes with `userData.dynamicShadow = true`. **Set that flag on anything built before the bake that later moves**, such as crushers and doors, or its shadow stays behind. Anything added later is dynamic. Dynamic shadows reach 34 m from the camera. Call `refreshStaticShadows()` after changing static geometry.

**Decals.** `decals.add(kind, point, normal, size, rotation)`. `size` is the full quad edge in meters. For `bloodSmear` and `slash`, rotation sets the drag direction along local +X. Pools spread from their middle over a few seconds. Decals test depth in the shader, so nothing z-fights or overhangs a ledge. They do not wrap around corners: the part past a corner is cut off. For the same reason a decal must be given the normal of the face it lies on: one laid along a slanted shot stands off the wall and is cut down to a sliver.

**Rings (2026-11-19).** The decal buffer is one instanced mesh and one draw call, cut into four rings by kind
(`DECAL_RINGS`, `RING_OF`, `RING_CAPACITY` in `Decals.ts`; a fifth, `floor`, is under them all and holds the sixteen
floor tiles of old blood, below), drawn in this order, bottom first: `scorch` 256 (burns),
`big` 256 (a kill's large coverage stains, `decals.big`), `blood` 8,192 (stains, smears, runs, pools), `mark` 1,536 (holes,
exit craters, cracks, cuts). Each ring overwrites only its own oldest, so bullet holes cannot erase blood. An empty slot
is a quad of no size, and `mesh.count` is how far the draw runs, not how many decals there are: use `decals.total`,
`live(ring)`, `limit(ring)`, `retired(ring)` (overwritten since the last clear). `setLimit(ring, n)` uses less of a
ring (the "Mess" setting). `onRetire(ring, matrices, data, slot)` is called for a decal about to be overwritten, before
its slot is rewritten: the hook for drawing old blood into a floor texture. A new kind needs a row in `RING_OF` and in
`KIND_CELLS` (`decalSheet.ts`).
Since 2026-12-02 a `crater` ring (128 slots) sits between the char tiles and the old-blood tiles: blasts' marks, written
by `decals.crater` from a pool of its own (fade oldest first, refresh in place) and drawn from a separate atlas texture
(`opCraterA`, kind 6 in the shader). `docs/notes/fx.md`, "Craters".

**The decal sheet (2026-11-19, the gore update's D1).** One texture pair, 2048 x 4096, drawn at load: 48 small cells (8
across, 6 down, 256 px) over 20 big ones (4 across, 5 down, 512 px). `decalSheet.ts` is the layout (`CELL`, `KIND_CELLS`,
`BIG_CELLS`) and the choice of shape; `materials/decalAtlas.glsl.ts` draws the cells; `decalShader.glsl.ts` is what the
decal material adds to the lit shader. It was 4 by 4 cells at 2048 x 2048, and every blood stain in the game was one of
four blots.

- **Under the weapon light blood stays red** (the fit pass, `DECAL_LIGHT`): a stain's opacity rises with the light on it
  (`opHard`: 0 in the dark, 0.83 at a brightness of 3), where there is blood and not mist, because the floor under it is
  then many times white and the fifth of it a thin stain lets through washed the stain to pink; and the glint off a
  wet lip levels off (`directSpecular / (1 + 0.7 x light)`), or every drop was ringed in white.
- **Bullet holes** use parallax occlusion mapping. The first eight cells and the soil cell keep depth below
  the surface in the metalness channel. Steel recovers its metalness from the roughness ramp. At close range
  the shader traces up to ten steps into the cavity, then samples the colour and normal at the first visible
  surface. The lip stays put. The trace fades out as the quad shrinks from about 70 to 18 pixels on screen.
  Scorches, cuts and cracks use the baked normal and coverage alone.
- **Blood is not a picture.** A blood cell stores fields and the decal shader draws liquid from them: the **outline**
  as distance to the stain's edge (albedo alpha; 0.5 is the edge), its **thickness** (albedo red), a **haze** of mist
  round it (albedo green), and the direction out of the stain everywhere (the normal map, baked from the distance). The
  shader thresholds the outline, so an edge is crisp however big the decal is drawn (a 512 px burst laid at 3 m has the
  edge of a 5 cm drop), a pool spreads by moving the threshold from its middle to its outline, and each decal has its
  own threshold and its own small warp, so no two match. Thin blood is bright and lets the floor show through; thick
  blood is deep red, glossy, and dries last. A wet edge has a lip a few millimetres wide that catches the light
  (`lipOf`: its width is kept in metres, whatever the stain's size). The haze is drawn as specks at real size from a
  detail tile (cell 47, repeated every 20 cm) whose density follows the haze, so mist never looks airbrushed.
- **Drying** is by thickness: specks and thin smears go matt in about 5 s, a pool's middle stays wet for a minute and
  a half. Dry blood is flat, darker at the rim, a paler cracked middle (the detail tile's cracks).
- **Shapes** (blood cells 8 to 31 and 48 to 64): four round drops (a drop that fell, scalloped, crowned with spines, a
  gout), four that arrived at an angle with the tail pointing along their travel (short oval, tadpole, long streak, a
  cluster of streaks), two mists, two cast-off lines, two arterial arcs, two drip trails, three wipes, three pools, two
  boot prints; big: three bursts, three fans, three soaked patches, three wall sheets with their runs, two drags,
  three blast rings. Cells may be laid mirrored (`flipsOf`: what points along +X only across it, a wall sheet never top
  to bottom), which makes each drawing up to four stains.
- **The choice** (`chooseSplat`, called by `decals.splat(position, normal, size, velocity, how?)`): square on and slow, a
  clean drop; harder, scalloped, then the crown; a stain's length over its width is one over the sine of the angle it
  came in at, so a glancing drop takes the oval nearest that and the quad makes up the rest; a stain of 0.34 m and up
  is a splash and gets a whole composition (a burst square on, a fan thrown on from where it hit). `how` is what made
  it where that changes the shape: `mist`, or a pattern laid along the travel (`cast`, `arc`, `trail`).
- **Big stains:** `decals.big(kind, position, normal, size, dir?, minor?)`, kinds `burst`, `fan`, `soak`, `sheet`,
  `drag`, `ring`. A fan and a drag start at `position` and run along `dir`; a sheet on a wall always hangs runs down.
  They go in the `big` ring; `minor` (one round's own mark) puts one with the small stains. Who lays them and when is
  in `docs/notes/gore.md`, "Big stains".
- **Corners and edges.** A decal is a flat quad that tests depth itself: where the surface leaves its plane by more
  than about 3 cm the decal is not drawn. So a big floor stain is cut off cleanly at a wall's foot and at a ledge, and
  never wraps. `BloodField` makes up for it: a big floor stain that reaches a wall is carried up it as a sheet.
- **Cost.** 89 MB of texture with mipmaps (it was 44). The sheet is drawn by five shaders, not one (`DECAL_PARTS`,
  `TextureBaker.bakeParts`): one shader with every shape took 2.7 s to compile and held the page; the five compile side
  by side in the background in 1.2 s cold (0.1 s from the browser's shader cache) and are then drawn in 60 to 77 ms,
  which is what the old sheet's whole bake cost (79 ms). `?bakeTime` logs it, `?bakeTime=cold` without the cache. The
  material sets no longer carry the decal code in their shaders.
- **Half size on Low and Medium quality** (`QualityPreset.decalSheet`, 0.5): 1024 x 2048, 21 MB with mipmaps, a quarter
  of the full sheet and half of what the old one took. Blood loses almost nothing, because a cell is a field the shader
  thresholds and not a picture: at 30 cm across, a drop's edge is as sharp and only its finest spines are rounder.
  The marks, which are pictures, are softer when looked at from a hand's width (a glass crack's hairlines break into
  dashes). The size is chosen at load from the saved setting (`savedQuality`), so a machine on Low never allocates the
  full sheet, and changing the setting bakes the sheet again in the background and swaps it in (`Renderer.resizeSheet`,
  0.1 s; `Decals.setAtlas`): decals already down keep their place, since a decal stores a cell's number.
  `tools/out/gore-update/verify/sheet/` has the pairs.
- **A bug that went with the old shader:** the cell number reached the fragment shader as an interpolated varying, and
  for the first cell of each row (4, 8, 12) a rounding error picked the row above on some pixels: horizontal stripes
  through one blot, one pool and one cut. It is `flat` now, and the cell's rectangle is worked out per vertex.
- **Blood that never has to go (P2): the floor tiles** (`BloodMap.ts`, `decals.floor`). The rings are finite, so a long
  fight overwrites its oldest stains. Once a stain lying flat on a floor is 100 s old (dry: baking it changes nothing you
  can see), it is drawn once into a **floor tile**: 15.9 m of one floor level, 496 px at 3.2 cm a texel, holding the
  stains' outline field. Sixteen tiles share one 2048 x 2048 single-channel texture (5.6 MB with mipmaps) and each is
  shown by one quad in the decal draw (ring `floor`, kind 4 in the shader), as dried blood, lit like every stain. When
  the stain's own decal is overwritten the tile still holds it; one overwritten before it had dried is baked on its
  way out. A batch of up to 40 stains goes in every 0.4 s, one small scissored draw each.
  - **The rule for levels, stairs and ramps:** a tile is one floor height (to 2 cm) and its quad passes the decals' own
    depth test, so it shows on that floor and not on the one above or below. Only flat stains are baked. Blood on a
    ramp, a stair or a wall stays a decal and is overwritten in its turn, as before.
  - **What is lost:** shapes under about 10 cm (fine spatter), the wet look, and, when a seventeenth tile is needed,
    the tile least lately added to (about 65 m by 65 m of floor is kept in all).
  - **By quality** (`QualityPreset.bloodTiles`, `BloodMap.tileLimit`): all sixteen tiles on High and Ultra, eight on
    Medium (about 32 m by 64 m of floor kept), none on Low, where old blood goes when its decal is overwritten, as before
    the update. Each tile in view is one more layer of the decal shader over the floor it covers.
  - `?bloodmap=0` (dev panel "Blood: old stains kept on floors") stops stains going in. `decals.clear()` empties the
    tiles. Tests: `BloodMap.test.ts`. To see it: `DS_LIMIT=120` on `decal-scenes.mjs` cuts the blood ring to 120 decals.
- **Looking at it:** `/?sandbox=decals` lays every cell on a floor or a wall through the real shader (its header lists
  the switches: `from`, `count`, `size`, `age`, `view`, `floor`, `lum`).

**A soaked spot** (`Decals.soak`, layers; `SOAK_CELL` 0.5 m; `layersAt`, `soaked`). Each blood decal is counted into the
half-metre cell its centre is in, as layers (its quad's area at half ink over the cell's area). Once a cell holds `soak`
layers, a new small stain there (`blood`, not a pool, smear or run) is written into the slot of the oldest stain that cell
remembers (its last six), not a new one. Stacked decals are what cost: 0.006 ms a full-screen layer on the development
machine (`docs/notes/gore.md`, "The mess: measured budgets"). `fadeOut(seconds)` fades the whole layer and then clears it
(the "Clear at wave break" setting).


**Post.** All `PostFx` methods run on real time, so effects decay through hit-stop and pause. `chromatic()` saturates, so anything from 0.01 to over 1 is safe.

**Reset.** The renderer listens for `run:start` and clears decals, flashes, post state and the x-ray itself.

**X-ray.** `render.highlight(meshes, color, strength)` draws meshes as flat silhouettes through whatever is in front of them. It is immediate: a call lasts one rendered frame, so call it every frame the meshes should show. That is what makes it safe around pooled characters, because nothing can stay lit after a body is released, and a frame with no call costs one branch. Pass `char.mesh`, or any mesh: skinned, plain and instanced all work. Up to four calls a frame, one extra walk of the scene each. Calling with different colours is fine. Helicopter gunners should just call it from their update with the enemy meshes.

Hidden pixels get a near-opaque fill and a bright edge, and pixels in plain sight only an edge, so wounds stay readable. Blending by max looked like the obvious way to keep overlapping limbs flat, but it leaves the wall's green and blue in place, so a body on a lit wall went pink. It tests against `depthCopy` by hand rather than with the depth buffer, because hidden means behind the world but not behind the gun, and the fixed depth test can say one of those at most.

`render.sweep(origin, color, speed, reach)` is one ring at a time, running over every surface in view from depth. Only the world's surfaces show it, so open sky does not. Both run after the transparent pass and before bloom.

## API additions

`thermal` is a grade for the gunner's seat, held over the perks by `PerkRunner.holdGrade`. It drains the world to grey and uses `isolate` to keep orange, so fire stays hot and everything else goes cold. Silhouettes from `highlight` land before the grade, so they are coloured to survive it.

On `LightVolumeBakeInput` in `contracts.ts`: `voxelSize?`. The rest live on the `Renderer` class, not on `RenderSystem`, so cast to reach them:

| Member | Use |
|---|---|
| `fog` | Live `FogSettings`: density, heightFalloff, baseHeight, noise, bakedGain, moonGain, anisotropy, maxDistance. Safe to change per zone |
| `passes` | `{ ao, fog, bloom, shadows, decals, ssr }` booleans |
| `moon` | The world's directional light. Colour changes also need `opMoonColor` |
| `volume` | `LightVolume`: `stats`, `skyZenith`, `skyHorizon`, `bounce` |
| `dynamicResolution` | `.enabled`, `.scale`. Off until the player enables adaptive optimization. A fresh automated benchmark can opt in with `?drs=1`. |
| `measurePasses()` | Isolated GPU cost of each post pass |
| `refreshStaticShadows()` | Re-render the static map once |
| `renderSize()` | Internal size after quality and dynamic resolution |
| `backdrop` | `{ scene, camera, still }` or null. See Backdrop below |

## A map's own look

`MapDef.look` (`SceneLook`, `src/render/look.ts`) lays one map's sun, sky, fog, exposure and wetness over its atmosphere preset.
`World` calls `render.setLook(def.look)` after `setAtmosphere` and before the bake. A map without one draws exactly as before: twelve other
maps compared at 1000x640 had no changed pixel. Only the Office has a look so far (`docs/notes/world.md`, "The Office").

- **`surfaceFloor`** is the least light on scenery (`OP_WORLD`: every `materials.world()` material, plus the signs, leaves, stencils and boards
  `World` makes). People, the gun and anything only `patch`ed keep `ambientFloor`. Without a `surfaceFloor` the two are the same.
  Give a new piece of scenery with its own patched material `defines.OP_WORLD = ''`.
- **`wet`** is the strength of screen-space reflections, and turns on their long smear (`Ssr.smear`), as on wet ground. A smeared ray ignores the
  floor it left, or the floor reflects itself and turns milky.
- **`rain`** is how far the pools spread on the rain materials (`opRain`), **`sunAir`** the share of the sun that open air scatters (`opSunAir`, 0.22 without a
  look), and `fog.anisotropy` how tightly that glow gathers round the sun.
- **Leaf shadows** in a map with a look come from a second, alpha-tested mesh on `SHADOW_ONLY_LAYER` (9), which only the static shadow camera sees.
- **GTAO** averages depth on flat surfaces when a look is set (`Gtao.planar`). Without it walls seen at a glance get stripes. It would help
  every map, but it changes their pictures.
- **Surface switches** in `MaterialLibrary.ts`: `sheen` (`OP_SHEEN`) keeps only a share of the baked lights' soft highlight on a polished surface, `wet`
  above 1 (`OP_RAIN`) makes the whole surface wet with water standing in the dips, `deck` (`OP_DECK`) draws a grating's gaps dark instead of open so it
  can reflect.
- **Surfaces added:** terrazzo, marble, wallPaint, ceilTile, weave, glazed, cladding, paver, wood, and `carPaint` (no baked set). All baked files are now 38.6 MB, the largest
  4.05 MB. `node tools/bake/startup.mjs terrazzo` draws only the sets named, to try something; run `textures` before committing.
- **The nuke** tints the sun and hands it back (`burnMoon` in `callins/nuke.ts`). It gives back a look's sun, but on maps lit only by a preset it gives
  back the default moon, at the start of every run. So on a map such as `desert` the light on scenery is right but the lamp three.js uses is not. Not fixed: it would
  change those maps.

**Cost on the Office** after the second pass, against the map before any look (`5b80ca9e7`), M5 Max, GPU timer, 18 views, old and new in turn:

| Preset | Average | Dearest view | Textures |
|---|---|---|---|
| High (1440x900 drawn) | +7.2 % | server room +14.7 % | 398 to 472 MB |
| Medium | +5.1 % | ground corridor +10.8 % | 269 to 340 MB |

The map bakes 178 lights (148 before), which cost load time only. Not measured on a mid-range Windows machine.

## Backdrop

`render.backdrop = { scene, camera, still }` makes `render()` draw that scene instead of the world: one `renderer.render` into the scene
target, then bloom and the composite, so it gets the game's tone mapping, grade, vignette and grain and nothing that reads the world. The
main menu's helicopter uses it (`docs/notes/ui.md`, "Main menu background"). Setting it to null brings the world back on the next frame.

- **Its materials must not be patched.** `materials.patch` lights from the map's light volume, the moon's shadow maps and the world
  camera's `opCamToWorld`, none of which match a scene drawn this way. Use plain three.js lights.
- **The world draws first, three times** (`BACKDROP_AFTER`). FX and characters compile and draw their warm-ups on the first world frames,
  and a backdrop set from the first frame would move those stalls onto the first frame of a run.
- **A still backdrop stops drawing.** With `still: true` it is drawn three times (`STILL_DRAWS`), after which `render()` returns at once and
  the canvas keeps the picture. A resize, or a different backdrop object, draws it again.
- Fog and SSR history are not updated while it is up, so the first world frame after it can show a frame of stale reflection or fog.
  It only ends when a run starts, on a freshly reset map, and nothing was seen.

## Tuning

- `quality.ts`: one row per preset: MSAA, pixel budget, AO, fog steps, bloom levels, shadow sizes, SSR steps, light count. Index 2 is the default, and saved settings point at it, so retune that row rather than moving the default. The gore update's parts are on the same rows (2026-11-19): the decal sheet's size (`decalSheet`), the floor tiles (`bloodTiles`), the share of big stains kept (`bigStains`), struck parts on physics at once (`swayBodies`) and burning bodies that light the floor (`fireLights`); the last three are written by `applyLoad` in `ui/settings.ts`. High and Ultra are the update as its lanes built it. `docs/notes/gore.md`, "What follows which setting".
- `post/grades.ts`: every grade as plain numbers.
- `XRay.ts`: silhouette and ring shaders. `HIDDEN_BIAS` is how far behind the depth buffer a body must be to count as hidden.
- `materials/surfaces.glsl.ts`: every material. `MaterialLibrary.ts` holds tile size, bump, wetness and macro variation.
- `materials/decalAtlas.glsl.ts`: every decal.
- `Sky.ts`: sky shader. `LightVolume.skyZenith` and `skyHorizon` should follow it if the sky is regraded, because the bake does not read the shader.
- `engine.ts`: `opAmbientFloor` is the least irradiance anywhere. Raise it if dark areas hurt readability.
- Moon direction and intensity: `Renderer` constructor.

## Measured cost

`tools/scripts/gpu-bench.mjs` measures all of this in the real game at `--dpr 2 --w 1440 --h 900`: frame throughput with one thing changed at a time, run round-robin, and each stage on its own between GPU syncs.

Whole frame at a fixed spot with eight enemies on screen, in ms. Before was 1920x1200 with 4x MSAA. After is the default on this display: 1440x900, no MSAA. The before figures were taken at load average 15 to 30 and the after figures at 3 to 9, so read it as about 3x, not as exact.

| | Kill House | Crucible |
|---|---|---|
| Before, best / median | 28.9 / 34 | not taken |
| After, best / median | 7.5 to 7.8 / 8.0 to 8.3 | 9.5 to 9.9 / 9.7 to 9.9 |

What the before frame was made of, at the Kill House:

| Change | Saved |
|---|---|
| 4x MSAA off | 8 to 10, of which the resolve is 5 to 6 |
| World shaders replaced by one colour, MSAA off | 8.5 to 11 |
| Internal size to 49% of the pixels, MSAA off | 8 to 9 |
| AO, fog, SSR and bloom all off, MSAA off | 5 to 6.5 |

Inside the world shader: shadow lookups 2.7 to 4, the three extra light volume fetches and their evaluation 1.8 to 3.4, and eight unrolled point lights up to 2.9 with no light lit. Wetness, macro variation, the sky reflection, the dominant-light specular and anisotropy measured nothing, so texture fetches are not the cost.

`measurePasses()` at the default, best of six, with the 2.3 megapixel figures from before:

| Pass | Before | After |
|---|---|---|
| Fog march + temporal | 1.37 | 0.67 to 1.03 |
| Combine | 1.45 | 0.67 to 0.70 |
| Bloom | 1.10 | 0.68 to 0.77 |
| AO + blur | 0.97 | 0.70 to 0.93 |
| SSR | 0.72 | 0.28 to 0.33 |
| Composite | 0.27 | 0.25 to 0.32 |
| Half-res depth | 0.22 | 0.12 to 0.13 |
| **Total** | **6.09** | **3.7 to 3.9** |

Composite now holds edge AA, which is why it did not fall. Whole-frame toggles at the default show each of AO, SSR, fog and bloom worth 0.1 to 0.5 ms, shadows 0.5 to 0.9, and world shading 3.3 to 4.8, so the post stack has nothing large left in it.

**A fight.** Eighteen husks at 5 to 14 m, firing, about 2.7M triangles and 350 to 460 draws, frozen and timed the same way: 12.3 to 13.7 ms at the Kill House, 13.6 to 15.6 at the Crucible. At 1600x1000 the Crucible was 16.6 to 17, which is why the default is not that size. Dynamic shadows cost about 1 ms of that frame, and drawing them from LOD 1 or 2 changed nothing measurable, so a shadow LOD is not worth building.

Live frame intervals in the same fight, dynamic resolution off, measured at low priority under other agents' load:

| | p50 | p90 | p99 | Frames over 20 ms |
|---|---|---|---|---|
| Kill House | 16.7 | 16.7 | 16.8 to 33.4 | 0.7% to 5.8% |
| Crucible | 16.7 | 16.8 to 33.3 | 33.4 | 8% to 15% |
| Crucible, dynamic resolution on | 16.7 | 16.7 | 33.4 | 5.7% |

**The misses left at the Crucible are on the main thread, not the GPU.** There the JS frame is 16.2 ms at the median on frames that made it and 18.2 ms on frames that did not, with `render()` itself about 8.5 ms of that. Dynamic resolution went all the way to 0.62 in that fight without fixing it, then gave up, which agrees. This is at `nice 19`, so a normal-priority browser should do better, but I could not measure one. The budget in DESIGN.md is 12 ms.

Light bake on the real map, measured at 200 x 40 x 200 cells with 272 lights: about 5 s in a worker while nav builds on the main thread, plus 0.6 s of sliced `isSolid` sampling. The cap has since gone to 48 cells high, which should add about 20%. That larger size has not been timed separately.

GPU memory at the default is about 395 MB. That is calculated, not measured: full-res targets 32 MB, half-res targets and bloom 12 MB, material sets 140 MB, decal atlas 89 MB (44 before the gore update), floor tiles of old blood 6 MB, light volume 60 MB, shadows 60 MB. It was about 430 MB at 1080p with MSAA.

## Known limitations

- **Timer queries are useless here.** Under ANGLE on Metal each one read about 6 ms whatever the pass did. That is why `measurePasses()` syncs instead, and why dynamic resolution follows the frame interval. As a result a CPU-bound frame also drops resolution. If the whole range does not beat the interval it started from, it returns to full size and rests for 30 s.
- **Dynamic resolution steps are free.** Ten forced steps in the real game loop: `render()` 1.9 to 2.5 ms on the step frame against 2.1 at the median and 2.7 at p99 around it, and the next interval 15.6 to 16.9 ms. The old reallocating step measured up to 28 ms against 9, on battery and under load, so only the direction of that comparison is safe. It has not been tried by a person in a real play session. With MSAA the resolve still covers the whole target, so a step saves less on Ultra.
- **The frame rate drops to 30 Hz on low battery.** With the laptop at 4% and discharging, a plain page with no canvas ran rAF at 33.3 ms in `tools/shot.mjs`. On AC the same runs went to 16.7 ms, and `render()` in a calm scene fell from 8.8 to 2 ms of CPU. The cause is probably the browser's energy saver, which I did not confirm. Any frame interval taken on battery says nothing about the game, and a player on battery is held at 30 fps whatever the GPU does.
- **Thin geometry at range is not antialiased on High.** Rails and cables break into dashes, gratings are noisier and small print on the viewmodel is softer. Emissive strips stay whole but read a little brighter at range and show small ticks at their ends. Ultra keeps 4x MSAA. Only stills were compared, so the shimmer of all this in motion has not been judged.
- **Light volume leaks.** Cells on the real map are about 1.75 m wide and 1.9 m tall. Thin walls can bleed light, and small rooms get soft light rather than crisp pools.
- **Only moon shafts are sharp,** because they use the shadow map. Coloured lights make soft haze at this cell size, not hard shafts. Close to a lamp the haze can show as a fuzzy ball.
- **Bounce light is a diffusion approximation,** not a real gather. It stays out of walls but is not energy-correct.
- **SSR is screen-space only.** Nothing off-screen reflects, so the forward reflection takes over at the screen edge. Normals come from depth, so normal maps do not perturb reflections. It samples last frame's image.
- **Gratings.** Shadows are solid, because the shadow pass ignores alpha. Far gratings go solid on purpose, to avoid moire, and some moire remains at middle distance. SSR skips them because their depth gives no usable normal.
- **Glass** only dims with distance. It gets no fog colour of its own.
- **Decals are depth-tested to about 3 cm,** so a foot touching a decal can show a sliver of it. They do not wrap corners.
- **Blood on a dry floor gets no SSR.** Decals leave the floor's reflectivity untouched, so its shine comes from forward specular only.
- **Bird's-eye views** show the sky's below-horizon band under the skyline. A player inside the map cannot see it.
- **Moon direction is fixed at construction.** Changing it after the static shadow bake needs `refreshStaticShadows()`, and the sky environment is not re-baked.
