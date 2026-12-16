# How the surface changes after contact

![The previous and current surface at 83 ms, then the current surface at 650 ms and 3.5 seconds. Heat leaves scales, energy leaves branching seams, vehicle pressure leaves tread and a blast opens a scorched rim.](identity.webp)

The first two columns compare `identity6=0` and `identity6=1` at the same instant. Heat, energy and vehicle pressure get a second contact 5 cm to the left at 533 ms. The blast lands once. The energy row uses an unlit item to keep the blue glow visible. All rows are in-game Test Range renders.

## What moves and what stays

- **Heat.** A ridge moves ahead of the fire front. Soft material lifts and contracts behind it. A folded edge pulls toward its own attachment, and a bridge tightens toward its chord. Thin ends break away unevenly. Cooling leaves shortened folds, dull pits and ash. The fire system still determines burn extent and loss of support.
- **Energy.** The first flash spreads into a branching white-blue seam. A second nearby contact can connect back to the closest earlier site facing the same way. The light fades through violet, leaving reflective bevels and dark cracks. Two narrow vapour wisps rise from the contact. A later puncture can chip the cooled facets without resetting their clock.
- **Vehicle.** An advancing ridge leaves staggered tread aligned with the strike. Subsequent sliding can score a different part of the body. The road mark follows the loaded bone and the direction of slip. Its grooves are finer than the initial tread.
- **Blast.** A brief inward motion precedes an outward ripple. Uneven light runs along the rim and leaves a sooty fan with pale exposed edges. Fragments recorded together in the same simulation tick count as one blast for the repeat effect.

The skin and exposed layers share the existing wound projections. The nearest qualifying impression supplies the local displacement, so repeated contacts cannot add unlimited displacement. Loose ends respond more than rigid lips. A separate choice of surface finish lets the edge of a later opening interrupt the previous finish locally. It leaves the original wound shape, damage, exposure, pose and hit tests in charge. Flakes use surface relief, loss at the free ends and a few short-lived pieces from the existing effects pool.

The identity record keeps its family, direction, repeat level and time. The low byte of the packed value multiplied by 2048 now stores three bits of material history and five bits for seam length in 4 mm steps. The search stops at 117 mm and also respects the local projected radius, facing and region. Marks retain that information on save, restore and separation. Retiring an ordinary wound slot can still retire its finish.

## What counts as road contact

For up to 3.5 seconds after a vehicle hit, a nearby active humanoid can record one independent scrape. The physics reader uses a separate cursor over the existing contact machinery. It checks an upward world support and subtracts both bodies' velocities at the contact, then measures slip parallel to the surface. It ignores unloaded travel, actors, vehicle bumpers and matched conveyor motion. A stronger stroke can replace a light tap. Continued slip on the same patch deepens it without rotating or sliding its origin.

That record occupies two texels after the volume data. Only a marked snapshot saves the extra 32 bytes. A detached chain keeps the record only if it contains the marked bone. Adoption and restoration never reopen the sampling window. The 44-model check found a maximum of 54 matrices plus 808 shared texels. This fills the 32 × 32 texture on that rig.

The reader stops beyond 14 m, at low quality, under rendering pressure or at full wear. The limits are eight probes per body and twelve per simulation step across all bodies. The additional material paths are omitted on unwounded or distant exterior materials and when built at quality zero. Near full-detail effects use up to four small releases per contact, six for blast. Low or starved views use at most two. A local seed supplies the vapour phase.

## Range checks and limits

The studio handoff is under `tools/out/gore6-1216/family/`. No browser or WebGL errors were reported in the recorded comparisons.

- `range.mp4` combines controlled close views, a real Lance input, later punctures and a moving Jackal. The close views hold the target pose, apply damage through the enemy system, isolate the contact's own release and control burn extent and ember. The moving shots use game updates. Test actors have AI off and adjusted health. `player.webp` shows how much the normal view, lighting and flames obscure.
- `input.json` and `road.json` record both gate states. Two warmed runs each matched all 96 input frames and all 152 vehicle frames for health, random calls, recorded motion, wound counts and damage cells. Cold starts sometimes differed before a loaded contact, including initial random counts with the feature disabled. `summary.json` retains those observations separately. These checks cover local play.
- `road.webp` follows the vehicle contact at frame 20 and the first scrape at frame 76. After the body settled, hiding the two road texels changed 17,665 of 518,400 pixels in the underside view. Reinstating them changed seven compared with the first render. The threshold was above seven levels in any RGB channel. The right hand retained all eight floats after a five-minute clock advance, character restore and limb adoption. Low detail made zero road probes.
- `fitted.webp` compares the earlier and current heat treatment. Both retained the same two sites, 858 fitted triangles and 2,157 offset bytes. The last two columns hold burn at 0.4 while ember changes from zero to one. `contacts.json` records this fixture and the mixed-contact sequences.
- `timing.json` contains three paired runs at 1280 × 720. At frame 53, the script alternates just the material defines on one held pose. Each variant gets 32 synchronized draws after warmup, with identical effects and geometry. Median within-run differences ranged from 0.00 to 0.10 ms across four close and four player views. This measures shader changes on one machine. The separate browser runs were much noisier and include different effect releases.
- `fire.log` records a separate regression check. At revision `14494cf99` the old fixed world-height assertion already failed four of five seeds. All observed flames were inside moving source bounds. The revised test checks every sampled origin against the transformed bounds and requires multiple emitting pieces. The full fire file passed on seeds 1–5.

## Reproduce

Use a private game server. In the studio checkout set `GAME` to the game checkout, `PORT` to the private port and `OUT` to new scratch under `tools/out/.scratch/`. The trigger advances one 60 Hz game step per frozen tick.

```sh
npm run anim -- list
script="$GAME/tools/scripts/gore6-identity.mjs"
for gate in 0 1; do
  node tools/sheet.mjs --port "$PORT" --url "/?map=range&maxHp=920&identity6=$gate" \
    --script "$script" --wait 1500 --w 900 --h 616 --frames 2 --every 16 --keep --out "$OUT/matrix-$gate/hold.png"
done
npm run anim -- sheet --port "$PORT" --url '/?map=range&familyMotion=vehicle&follow=1&noLamp=1' \
  --script "$script" --wait 1500 --frames 74 --every 32 --video --out "$OUT/drive"
node tools/shot.mjs --port "$PORT" --url '/?map=range&maxHp=920&familyProfile=pair' \
  --script "$script" --wait 500 --w 1280 --h 720 --dpr 1 --timeout 360 --quiet --out "$OUT/timing/end.png"
```

For the vehicle trace use the two-frame sheet command at 960 × 540 with `familyMotion=vehicle&familyTrace=1&follow=1&noLamp=1`. Add `inspectRoad=1` on the enabled run. Use `familyMotion=input&familyTrace=1` for player input. For the puncture test use `matrix=heat,energy,vehicle&second=repeat&spacing=-0.025`. The previous and global switches remain available through `identity6=0`, `identity4=0`, `gore6=0` and `gore5=0`. The heat treatment also respects `heat5=0` and the original fire and opening controls.

From the game checkout run the focused checks with the persistent transform cache disabled.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=3 src/characters/anatomy/{materialResponse,volumeField,heat}.test.ts src/characters/surfaceWounds.test.ts src/gore/{fire,roadDrag,wetPairs}.test.ts
./node_modules/.bin/tsx tools/scripts/gore6-extents.ts
npx tsc --noEmit
```
