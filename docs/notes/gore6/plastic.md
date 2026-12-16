# Lasting deformation

![A glancing view of the same patch after three contacts](plastic.webp)

The fitted solid now has a resting shape. Light contacts can spring back. When a previously weakened part of the lattice moves past its elastic limit, the local anchor slips. Following hits and landings act on the altered shape. The opening, moving edge, and changing contour can all be visible at once.

## How it works

[The 120 Hz solve](../../../src/characters/anatomy/volumeField.ts) measures local displacement against the anchoring strength remaining after loss of cloth, skin and deeper support. A [small radial return](../../../src/characters/anatomy/plasticity.ts) transfers excess deflection to the unloaded shape. It takes the exact quantized offset back out of the spring motion on that step. A strong rebound or a new load in another direction can shift the material again. This is a simplified plastic response around the character rig. The rig, collision shapes and reference lengths of distant links are unchanged.

The released contour is a signed three-component rest offset at each affected grid point. The ordinary body texture carries the sum of the rest offset and the fading elastic motion. There is no additional shader program, pass, sampler or permanent update loop. The existing near vertex path samples that region on subsequent draws. The distant model is still cheaper and can lose this displacement until it comes back. Near sleeping bodies keep no live simulation for this effect. Bodies that were always beyond the detailed solve can lack the residual.

Storage starts at first yield. On the reference humanoid the torso uses 840 bytes, one limb 324 bytes, and the head and neck 288 bytes. All six together use 2,424 bytes of offsets. The normal-scale rest radius is limited to 11 mm plus rounding. The combined displayed grid stays within 18 mm per point. A detached chain receives only its owned rows on upload. An old stored character can wake with its final contour even when no velocities remain.

## Observations

* One light Range contact unloaded completely. Repeated contacts left a measurable dent. The fixed-step test produced the same settled texture at 30, 60 and 120 Hz. The tests also cover loss and restoration of a chain, active and sleeping handoffs, pool reset, pressure under repeated loading and the off switch.
* In the 1280 × 720 camera take above, measured strikes hit one locus at frames 9, 35 and 77 of a held Trooper pose. At frame 65 the largest remaining grid displacement was 8.67 mm, and at 119 it was 7.38 mm. Hiding only the stored torso displacement at 119 changed 91,536 pixels by more than 24 levels in an 8-bit channel. Reinstating it changed 244 by more than 10 levels from the original. The complete torso field restored bit for bit after a pool reset. The pixel counts include lighting and surface detail moving with the contour.
* In a separate player-input Range run, a Harrow burst caught a normal-health Trooper's forearm and hand. There were five measured contacts including hits after death. Permanent displacement appeared after collapse and finished at 4.17 mm. The enabled and disabled runs matched in hit times and amounts, contact positions, health, wound counts and 10,773 shared random draws including their call sites over 74 frames. This checks one encounter.

## Repeat

Use a private Vite port and separate disposable output directories. Set `plastic6=0` to keep the original spring response. The temporary field size is unchanged.

```sh
ANGLE=1.14 TURN=-0.70 Y=1.389 X=0.028 FOV=26 RADIUS=0.024 TAPS=9,35,77 VIEWS=0,10,36,65,81,119 N=120 FILM=1 \
  node tools/shot.mjs --port "$PORT" --url '/?map=range&noLamp=1&plastic6=1' --w 1280 --h 720 --dpr 1 --timeout 420 \
  --script tools/scripts/gore6-plastic.mjs --out "$OUT/macro/end.png"
N=68 BONE=2 ITEM=harrow HOLD=22 AUDIT=1 node tools/shot.mjs --port "$PORT" --url '/?map=range&plastic6=1' \
  --w 960 --h 540 --dpr 1 --script tools/scripts/gore6-head.mjs --out "$OUT/live/end.png"
npx vitest run --no-fs-module-cache src/characters/anatomy/volumeField.test.ts
```
