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
