# Loaded folds, release and moving supports

The middle and right frames in the top row have exactly the same opening, pose and elapsed time. A single extra contact on the right lets the stretched fold slip. Its tip curls back toward the upper body. The bottom row follows two loose strands on a cart. As the cart tips, one catches over the rim and the other slides off.

![The same opening with and without interruption, followed by the loose folds on a moving cart](organs.webp)

## What happened in the Range

The [trigger](../../../tools/scripts/gore6-organs.mjs) starts an ordinary waist separation on a trooper. The character has three hanging strands and two loose ones. Both the original and updated takes keep all five. Times below start at the separation, one 16 ms tick before the first image on the Studio sheet.

| Take | Measured response |
| --- | --- |
| Free fall | Both halves had handed off to ragdolls by 32 ms. The moving fold stayed attached across the opening until 352 ms. The player view gave the same timing. |
| Sustained pull | The widest chord of the last full ring narrowed from 68.9 mm at 304 ms to 24.0 mm at 752 ms. Release came at 768 ms. A momentary bulge followed the recoil back up the strand. |
| Interrupted pull | A contact on the middle link at 496 ms released the same end 272 ms sooner. The two tips were 475 mm apart by 656 ms. The cut faces followed identical paths throughout both takes. |
| Moving support | First contact at 208 ms. Up to 15 strand points touched the tray at once. From 480 to 1,120 ms the first loose midpoint travelled 0.51 m sideways. At 2,112 ms one midpoint was 1.005 m up over the rim, the other 0.041 m above the floor. With `organs6=0` the two stayed near the earlier tray height at 0.572 and 0.560 m. |

Free fall uses the game's own body motion. The matched pull and interruption pose both cut halves kinematically. Only the interruption calls the ordinary strand contact handler once. The cart test moves the lower half aside earlier so the approaching support clears the legs. The top, back and two side rails are actual kinematic box colliders. The base and bolts are decorative. The game drives every strand, organ, release and mark. These are controlled starts. They do not measure encounter frequency.

## How it works

- [RopeField](../../../src/gore/rope.ts) borrows the first hanging strand for an opposing anchor on an eligible wet separation. Each recessed end leaves along its own moving face and can pass independently to a bone. Relaxing the pull lets the accumulated load decay. Sustained extension, a sudden large gap, loss of the second owner or a local interruption under load releases that end. The first owner, wet age, mesh slot and moving folds carry through. Staged executions and dry or seared pieces skip this extra attachment.
- [Strand contact](../../../src/gore/ropeContact.ts) separates nonadjacent segments at their closest points, including crossings halfway between samples. It also checks one nearby strand and up to four nearby loose organs. Body contact can drape a fold, a planted boot can roll one aside and the disappearance of a support can wake it again. A hard surface impact can spend one of three wet impressions through the [moving transfer system](transfer.md). A camera round trip cannot replenish them.
- [Local surfaces](../../../src/gore/organSurfaces.ts) sample oriented boxes, spheres and capsules. The solver uses the point velocity on a moving or rotating support, checks midpoints over rails and sweeps fast crossings of thin panels. The rendered section spreads along the actual supporting normal. The original height and wall probes cover irregular terrain and distant strands.
- [Loose organ pressure](../../../src/gore/organPressure.ts) fits a support plane and a second pressure from another piece or a strand. The [membrane shader](../../../src/gore/organInertia.ts) flattens and spreads the moving lip against both, carrying the surface normal through the change. Two four-float attributes per instance hold the planes. Reused slots forget the previous contacts. The ordinary chunk transforms, rigid shapes and shadow pass are unchanged.

The gameplay controller, execution timing and network ownership stay with the existing systems. No new rigid bodies or draws are required by this pass. Contact, release and the new cast-off path make no game random draws. The existing effects budget can suppress a drop.

## Limits and local cost

The detailed area reaches 15 m, reduced to 6 m on the lowest quality or when dynamic resolution is starved. Each of the 14 existing strand slots can make one broad-phase query per frame. Of up to 21 candidates, at most seven surfaces reach the solver. Four additional queries rotate through nearby loose pieces. The fixed contact clock takes at most four 1/120 s steps per frame. Both pins and the material seam advance on these steps. Replaying the same moving pins at 30, 60 and 120 Hz reproduced the release and mesh coordinates within 0.4 mm. Broad-phase samples, neighbouring poses and moving-body trajectories can still differ between game frames.

A crowded knot can overlap. One neighbouring strand, fitted ellipsoids and two pressure planes approximate a much more complicated contact. Fine edges, fast capsules and unsupported triangle meshes can clip. Some points can remain active in a tight pile. A wet catch can follow the top edge as it tips. The effect has no physical reaction back into a character or cart.

The in-game stress test moved all 14 anchors in view with 28 loose organs. It warmed the scene for 124 frames after spawning, measured 150 frames under load, dropped the strands, let them fall for 140 frames and measured another 150. Each result is the median of three runs per setting in Chromium at 1280 × 720, quality 3, on an RTX 4090. Frame time includes rendering and one pixel of GPU readback. CPU covers the rope update and the existing organ update together. These figures include other work on the shared machine.

| Metric | Previous | Current |
| --- | ---: | ---: |
| Mean CPU under load | 0.127 ms | 0.336 ms |
| Median frame under load | 2.0 ms | 2.9 ms |
| Frame p95 under load | 3.0 ms | 4.8 ms |
| Median frame after falling | 1.8 ms | 1.9 ms |
| Median draw calls in either phase | 238 | 238 |

The current runs ended with 11 to 13 of 14 loose strands asleep. All 14 slept in each control. All 370 tests in 34 related suites passed. The 16 new tests and the existing heap drape case also passed at eight seeds. The private handoff in `tools/out/gore6-1216/organs/` includes the paired half-speed `organs.mp4`, normal-speed `player.mp4`, `trace.json`, `timing.json` and the check log.

## Replay

Use a private game server. From the game checkout, set `OP2_STUDIO` to the checkout containing Animation Studio if it lives separately. Choose `split`, `pull`, `interrupt` or `tray`. Append `&organs6=0` to isolate the earlier response. The global and original viscera and detail switches still apply.

```sh
studio=${OP2_STUDIO:-$PWD}
mkdir -p "$studio/tools/out/.scratch"
out=$(mktemp -d "$studio/tools/out/.scratch/organs-replay-XXXXXXXX")
script=$PWD/tools/scripts/gore6-organs.mjs
(
  cd "$studio" || exit 1
  npm run anim -- list
  ORGANS_SCENE=pull npm run anim -- sheet --port 58439 --url '/?map=range' \
    --script "$script" --frames 84 --every 16 --video --out "$out/pull"
)
ORGANS_SCENE=interrupt node tools/shot.mjs --port 58439 --url '/?map=range' \
  --script "$script" --quiet --w 1280 --h 720 --dpr 1 --wait 0 \
  --out "$out/end.png" > "$out/trace.json"
npx vitest run --no-fs-module-cache --maxWorkers=3 \
  src/gore/{organPressure,ropeContact,organMotion,organInertia,mess}.test.ts
```

Set `ORGANS_PROFILE=1` on the probe command for the stress test. Use `ORGANS_HUD=1` for the normal player view or `ORGANS_SIDE=1` for the alternate view of the opening. The paired film uses the same Studio capture engine through `tools/sheet.mjs` with `--w 1440 --h 900 --dpr 2`, seed 1 and 16 ms spacing. The three comparisons have 68, 84 and 132 frames per side with short holds at the cuts.
