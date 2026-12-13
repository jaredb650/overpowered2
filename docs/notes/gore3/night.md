# Gore 3 playtest notes

This continues the [first pass](README.md) on `feat/gore3-1212`. The starting point `3f6144878` contains that pass and the opt-in graphics controls from `84b9e52ee`. The private build keeps its own release history. The public site is unchanged. Use `?map=range&gore3=1` for the current treatment and `?map=range&gore3=0` to disable the whole feature family.

## 1. Make a single contact read

`layeredWounds=0` disables the new opening and lighting. Precise punctures break the outer layer back by up to 5.5 mm within the part's limit. The shader uses a flag in the existing packed wound record. It shades a compressed edge, a recessed centre and small material-dependent tears there. The closest edge is resolved once per fragment. There is no new texture lookup or draw pass. A separate blood-film response keeps the brightest light from turning the stain pink.

The first row shows the previous playtest. The second shows this revision. Left to right, a single SMG hit on a normal Trooper, a cluster on a high-health target, and a side angle on another high-health target. The scripted inputs match. Poses vary between runs. The single recorded opening grew from 12.5 to 17.8 mm in radius. The cluster ends at 17.8, 22.3 and 24.2 mm.

![Tight crops from the moving close camera](contacts.webp)

These are 1-to-1 crops of the regular first-person camera at 1440 × 900. A raised arm can briefly obscure the opening.

![Original and revised player view](distance.webp)

With the player light hidden, the Gunner, Sniper and Trooper show different surfaces.

![Unlit comparison](unlit.webp)

Type checking and 1,257 tests in the character and gore suites passed. The six captures recorded matching hit counts, frames, regions, damage, blocks and kills. They are separate simulations. The largest position difference in the three pictured cases was 5.71 mm in world space. The close lethal case diverged by 212 mm as the target moved. The liquid can still form large discs and a rectangular run in these early frames.

## 2. Weight and separation in the spray

`fluidDrops=0` restores the previous flight rendering. The head follows the same drag curve and keeps its original landing. The new shader narrows large drops, pulls out the faster ones, separates the satellites along the projected motion and retires each strand as it lands. The liquid sheet tears into longer fingers. Mist from large overlapping events clears more quickly.

The close camera follows the first contact in a lethal burst at 250 and 433 ms. The original large oval beads are in the upper row.

![Old and revised drop silhouettes](drops.webp)

The heavy spread triggered a primary cloud, three smaller clouds and a blowout together. Below are first-person crops at 50, 167, 250 and 433 ms. This pair isolates the second tuning pass on the cloud, after reducing bead size. Inputs are seeded, but the pose and the spray vary.

![Mist and visibility during a heavy hit](curtain.webp)

All 101 FX tests passed. The new A/B check compares the landing, draw record data and random call count for a representative burst. The range captures compiled the shader in a real game with no browser errors.

## 3. Gravity and contact with cloth

`rivulets=0` selects the earlier trail painter and pouring streams. A moving drop now lays a variable-width line between texel centres. Revisiting a slow section preserves a soft fringe. The walker still chooses its route on the posed triangles, splits at UV seams and sheds drops at a lip. Wet film uses the same shading on the live character and the rigid fragments. The suspended column thins under gravity and the separated drops fall in elapsed seconds. There are no extra emitters, rays or atlas layers.

A controlled view from behind the target with `clutch=0` shows one contact above and a burst below at 350, 1,100 and 1,767 ms. These are high-health fixtures. The atlas still has only 256 pixels on a side, so separate runs can blend on small UV islands. On the side view a sleeve can visibly stretch around a fully bent elbow.

![Separate paths forming on the back of the vest](runoff.webp)

Type checking and 60 targeted tests passed, including coverage on repeated, stationary and boundary samples. This revision also fixes an optional field access in the drop test from `2c60cc3cd`.

## 4. Stopped on a plate

`plateWear=0` restores the earlier response to the lamp and metal marks. The plate finish now rolls off strong direct light. The existing decal renders the original flakes around a darker dent with a raised metal crescent. A tighter projection depth reduces paint spilling over an edge. No changes to the contact, the plate's health, the deformation model or the break roll.

The Brute's sleeve under the same inputs with this feature disabled above, enabled below. These are crops from a camera tracking the marked mesh. From left to right, an edge contact, direct light, and the player light hidden. Each one was stopped. Part of a mark on the lip can be lost at the edge. In the separate five-hit burst the chest plate came off and shattered. Its marks are retired with it.

![Warm light and shadow on the outer plate](steel.webp)

42 targeted armour, decal and corpse checks passed. The WebGL capture recorded no browser errors.
