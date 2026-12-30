# Gore 13 · Solid flesh

The goal it was built to is [SPEC.md](SPEC.md). Single player only so far: co-op is a second phase, after the owner has approved this one.
Reload with `?gore13=0` for the gore before it. `?solid13=0`, `?flaps13=0`, `?chest13=0` and `?head13=0` switch one part off
(`src/core/gore13.ts`).

## The idea

Before, each layer of an opened body stopped wherever its own shader said, on a sheet with no thickness, and dark paint hid the join.
Now there is **one shared edge** and **a solid built along it**.

1. **The edge** (`src/characters/anatomy/flesh/fieldGlsl.ts`, `field.ts`). One signed distance for five layers: cloth, skin, muscle, the meat
   between the ribs, bone. Cloth tears 13% wider than the wound, muscle 26% narrower, and so on down. The graphics card cuts on it and the
   CPU traces it. It is sines of the place alone, so the two agree to under 0.01 mm (`flesh.test.ts` runs the shader's own text to
   prove it). Under the skin it narrows with depth: a hole in his front does not take his back.
2. **The line** (`trace.ts`). Finds where that edge crosses the real mesh, splitting only the triangles it crosses. It hands back closed lines
   with bone weights, colour, texture place and muscle grain.
3. **The solid** (`walls.ts`). A profile swept along each line: a hem, a lip of skin over lobed fat, a wall of muscle in bundles, a sheet between
   the ribs, a broken bone end with marrow. Each foot is tucked back under, so no eye gets behind it.
4. **The look** (`lookGlsl.ts`, `look.ts`). One palette for the solids, for what hangs off them and for what is under the skin. Cloth reads its colour from his own texture.
5. **What hangs** (`src/gore/flaps.ts`). Skin, muscle, cloth, rubber, plate and ribs. See below.

| Visible thickness (1.85 m man) | Built | Spec |
|---|---:|---:|
| Cloth hem | 1.3 to 2.2 mm | 1 to 3 |
| Painted plate | 3.4 mm edge, 5.2 mm panel | |
| Skin with fat, trunk | 12.5 mm, wandering 5 to 21 | 8 to 15 |
| Skin with fat, limb and head | 9.5 mm, wandering | 8 to 13 |
| Muscle | what is there down to the bone, 9 to 40 mm | 15 to 50 |
| Between the ribs | 6.5 mm | |

## Under the skin

`addMasses` and `addWeb` in `anatomy/build.ts` replace the one thin sheet round the cage. The trunk is raised into the chest muscles, the belly's
blocks, the flanks, the fingers over the ribs, the back, the spine's two columns and the shoulders' yoke, each with its own grain. The ribs lie half sunk in
a closed bag of meat, whose inside is the red far wall of an opened chest. What is inside is drawn only where the line of sight comes to it through a hole
(`FLESH_SIGHT`), so a thin man's collar bones no longer come through his skin.

## A chest, in stages

`Gore.blowOut` and `worsenTrunk` (`gore/index.ts`), with `Gore13.chest`:

1. First blast: a wide front (10 cm radius), 9 cm deep. Shirt, skin, fat and muscle open on ribs with meat between them. The way out is small.
2. Second heavy hit: ribs break, a lung shows and goes.
3. Third: more of the cage, the heart, the far lung. The spine and the back of the ribs show.
4. Fourth: a hole through, 11 cm.
5. Fifth: wider, 13 cm.

Damage, deaths and what the co-op wire carries are as they were.

## Flaps

Cut from the surface that lay in the hole when an edge is new or has grown, at most four a hit, eight a body, 56 in the world on the top setting (32, 14
and none below it). A sheet of 4 by 6 points, solved at 120 Hz in the world, so it lags, swings and settles. Its thickness does not change (within 15%, tested).

- It opens away from the hole, folds back over the edge, falls, lies on him, on his arms and legs and on the floor, and keeps part of the bend.
- Each of the four points of its root is held by the edge beside it. A hit near it wears them; a new hole that takes the edge lets them go. With none left it drops.
- Up to six fibres tie it to the bed it came off. One pulled past 2.3 times its length parts and shrinks back.
- One skin flap in five leaves its fat on him.
- Still for 0.7 s it sleeps and rides its bone. Past 11 m, or past the number that may be solved, it goes as it lies.
- A body laid by in the far batch leaves its flaps lying there and gets them back. Cut in half or blown apart, he drops them.
- Cloth is chosen by what it is there: cloth, rubber or plate. Ribs hang only from the cage.

## Heads

The skull's fractures, jaws and eyes are as they were (`facialTrauma.ts`, `cranial.ts`). The covering now comes away farther than the bone:
`peelBack` tears the scalp to the skull at one or two places beside a break, and folds of it, with whatever he had on it, hang there. Peeled
faces go through the same solid edges and flaps.

## Gear

Pouches and rigs whose backing has mostly gone are knocked off (`loseGear`). A plate that still protects him keeps its own rules.

## Colour and light: dark inside, readable at the edge

The first version answered "no black edges" with brightness, and the owner turned it down: "it looks like a flashlight", "drained of blood". The black
edges were never a lack of light. They were dark paint and gaps on sheets with no thickness, and the solid edges cured them. So:

- **The meat is the old gore's colour**: dark blood red first, what it is made of second, under a wet film of blood. Fat stays the palest thing, at the rim.
- **Nothing glows.** Flesh gives back a third of the light that reaches it in its own red, because red under this game's blue night is black. No more.
- **The shadow is inside him.** `op2Sky` (`fieldGlsl.ts`) says how much of the outside a place looks out on, from how deep under the hole it lies and how
  wide the hole is. Walls, muscle, ribs, organs and the far wall all take their light through it: full at the skin, a sixth at the back.
- **The screen's contact shadows** go by way of deep red on raw flesh (`FLESH_MARK`, `render/post/Combine.ts`), or they draw black lines round every edge.
- **Clothes inside clothes** (the top of the trousers under a jacket) go with what lay over them (`op2Nested`), and the inside of a coat is red only where
  the line of sight goes through a hole (`backing.ts`).

- **Every organ keeps its own colour** among the red (owner: "bring back the pink lungs"): pink lungs, dark heart, brown liver, pale stomach
  (`interior.ts`, the last branch of the `sSolid` colours). Blood lies on them in streaks, never as a coat.

- **Detail at four sizes** (owner: "old muscle and guts textures looked more detailed"). Muscle (`op2Muscle`) is bundles, 1.5 mm strands, hair-fine fibres and
  the pale threads that tie them, dark where strands part. Bone is pitted and stained along its length. A lung has a mottle and vessels, a heart fibres
  and fat, a liver grain. The film of blood stains what is under it and must not paint it out. The finest detail is in the colour only: in the bumps it
  glitters. Lines finer than the detail texture (vessels) are drawn as curves, or they come out as a maze of texels.

The owner set the middle brightness of the flesh at **20** (0 to 255, close-ups of a chest, a belly and a lung, red pixels only). Darkest tenth / middle /
brightest tenth: old gore 8 / 21 / 51, the version turned down 35 / 70 / 121, now 9 / 22 / 57. Judge a change by those numbers as well as by eye:
`tools/scripts/gore13.mjs`, `CASE=s1 VIEWS=close LIGHT=neutral DRY=1`.

## What it costs

Measured with `tools/scripts/gore13-perf.mjs` on the Linux machine (RTX 4090, shared with other work): twelve Troopers at 1440 × 900, top setting,
each shot in the chest, arm and face.

| Median of three runs each, in turn, on a quiet machine | Before | Now |
|---|---:|---:|
| Whole frame once they stand there torn open | 12.4 ms | 7.5 ms |
| Whole frame during 36 blasts in 3.6 s | 16.2 ms | 22.6 ms |
| CPU part of that | 9.2 ms | 12.4 ms |

Under a barrage like that it is about two fifths dearer; once the shooting stops it is about two fifths cheaper.

An untouched body costs what it did. Edges are built a layer a frame, nearest man first, at most ten times a second each. Everything is compiled
at load (`warmWound`), so the first hit does not stutter. **Not measured on the owner's laptop.**

## Checking it

- `tools/scripts/gore13.mjs`: one man, real weapons or placed wounds, from any side, stills or film. Its header lists the settings. `DRY=1` leaves
  out all blood, `ORBIT=90` stops the world and goes round him.
- `tools/scripts/gore13-fight.mjs`: a rough fight with errors and slow frames. `gore13-perf.mjs`: the numbers above. `gore13-sheet.mjs`: a sandbox scenario as a sheet.
- `HIDE=Basic,solid` in the same script draws the moment again without the meshes named, to find what draws a spot. `BAKE=700,740` lays the corpse by and
  stands it up again. `DETAIL=0` to `3` is the quality setting.
- `src/characters/anatomy/flesh/flesh.test.ts`, `src/gore/flaps.test.ts`.

## Known limits

- Co-op has not been run. Each screen makes its own edges and flaps from the same hits, so nothing new is sent, but that is unproven.
- A flap lies on the plane of the edge it hangs from, on limbs and on the floor. It does not know the shape of his belly or of another man.
- Far bodies (the last level of detail) paint their holes. Their edges are still solid there, drawn coarser if the wound was made at that range.
- Blade cuts keep their own fitted banks, in the new palette. A body cut in two uses the slicer's own cut faces, unchanged.
- Bodies burnt past the soot line get no new flaps.
