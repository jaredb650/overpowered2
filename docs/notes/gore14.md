# Gore 14: blood with a body (2026-12-30)

The owner: a chest blown open left a huge mess on the floor, but nothing in the air had made it. "Big globs… almost 3D looking, to spill out of his
chest wound and fall to the ground like a liquid." The puffs and sprays before it are liked and unchanged. `?gore14=0` is the blood before this;
`?spill=0` and `?carried=0` turn off its two halves (`src/core/gore14.ts`).

## What there is

- **Globs** (`src/fx/layers/globs.ts`, one draw call, 224 gouts at most). One record is a rope of up to five lobes. Its front leaves faster than its
  back, so it stretches, necks and breaks into drops. It is opaque lit geometry in the depth buffer, not a card. Each lobe flies its own arc under
  gravity alone, so the shader and `lobe()` in TypeScript agree on where and when it lands: **change one and change the other.** The rings of the tube are
  dealt out to the lobes, so a lobe stays round however far the rope is pulled. A landed lobe slaps flat and sinks into the stain laid under it.
- **Recipes** (`src/fx/recipes/globs.ts`): `fx.globBurst` (a burst out of a wound; big ones slow and near, small ones fast and far), `fx.globTo` (flies to a
  stain already found by a ray and lays it on landing), `fx.globDrop` (draws gore's own flying drops, which used to be invisible), `globSeam` (along a
  blade's cut, from `sliceSeamSpray`). Their own dice (`core.globRandom`). Past 16 m a burst is fewer, bigger gouts; past 55 m none.
- **Spills** (`src/gore/spill.ts`, `Spills`, 24 at once). An opened chest, a stump, a broken head or a stripped limb keeps slopping blood over the lowest part
  of the hole's edge for 2.6 to 4.5 s, in heaves, less and less. The hole sits in its bone, so it follows the body; a body that hits the ground
  slops once more. Facing the floor within 10 cm it only feeds the pool.
- **Carried stains** (`BloodField`): splatter rays send a glob and the stain waits for it. The big `burst` and `fan` marks wait 0.34 s and 0.26 s, the time
  the first globs take to fall. Without `fx.globBurst` (test stubs) they are laid at once as before.

## Where it is thrown

`Gore.gush` and `Gore.slop`: chest blown open (both sides), later shots into it, whole body burst, head burst, partial head, fitted head break (`headBleed.ts`), limb
burst, limb stripped, every stump, blade seams. Counts follow the gore setting (`BloodTuning.amount`). Burnt, vaporized and machine bodies throw none.
Partial heads in executions (`execute_*`) are left out; other parts of an execution that go through the shared stump and blade code do get them.

## Look

Near-black red where it is thick, brighter at a thin edge, two wet highlights, ripples in the normal. Marked with alpha 2 like raw flesh, so screen shade on it
goes through deep red and not black. The geometry needs a `normal` attribute, or three shades it flat.

## Measured (dev machine)

80 gouts at once: 0.4 to 2.6 ms to throw, no measurable change in the frame, no shader built on first use. Twelve men shot up: medians 19.8 against 19.6 ms on
a busy machine. Not measured on the owner's laptop. **Co-op not run**: guests run gore themselves and should see it.

Look at it with `tools/scripts/gore13.mjs`: `CASE=chest WORLD=1 FIXED=1 FILM=w3 UNTIL=130`, or `CASE=s1` for a man who stays standing.
