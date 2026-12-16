# Returning five minutes later

The first view follows one forward input in the Range. The player approaches the same fallen trooper after 18,000 physics and damage updates at 60 Hz. Detail comes back before the player reaches the body. The second view shows a loose board meeting it. In the last view two contacts find the same opening again, half a second apart.

![Earlier behavior on the left and the returning body on the right. The three rows show the walk, the board and contact at the old opening.](aging.webp)

The private handoff under `tools/out/gore6-1216/aging/` includes `aging.mp4` with the two views and `after.mp4` with the new view alone. Both run 8.93 seconds. The walk plays at normal speed and the close views at half speed. `captures.json` records the six Studio takes. `trace.json` holds separate fixed-step probes and diagnostics. The comparison changes only `aging6`. Both sides disable the separate loose outfit effect with `fabric6=0` to isolate the fitted edges and archived surface.

## What the Range recorded

| Probe | Earlier | Current |
| --- | --- | --- |
| Walk from 18 m, room for one detailed body | Restored at 1.74 m on collision | Restored at 12.84 m, still at rest |
| Same player contact | Woke on step 93, moved 1.13 m | Woke on step 93, moved 1.13 m |
| Board against the restored pose | Passed through, no wake | One wake on step 26, up to 33 cm of joint travel |
| Return of the stained layer, close view | Lost 27,037 stained texels and used the generic fallback | Kept all 27,037 locations and 99.81% of total coverage |
| First contact at the dry opening, then a second on fresh film | 7 and 7 m/s | 2.4 and 7 m/s |

The walk uses the game frame, ordinary movement input and a second body to put pressure on the drawing budget. The board is an ordinary plywood fragment from the Range wall system with a scripted starting velocity. The board take restores both models with a surface query before the fragment arrives. The separate `baked` probe lets the fragment itself restore the far slot. Both woke once and settled with the original age and local hit counts.

The close view uses precise surface queries and the game's corpse damage entry point. It searches again after the first contact moves the pose. Both contacts landed within 1.4 mm of the original point in bind space. The site's count went from three to four to five. The other five counts stayed at one. The speed figures are the launch parameter of the same three-drop burst. The whole body's dry value stayed at one. The original surface setup, initial tilt, camera aim and elapsed time are controlled for repeatability. This measures a return within the same loaded world. The normal population caps, cleanup and map reset still apply.

## What survives

* The [far batch](../../../src/gore/far.ts) still draws a coarse pose in one shared mesh. At the drawing limit, the previous swap test required a visible candidate to be both within 11 m and beyond 11 m. An approaching candidate between 11 and 15.5 m can now exchange places with an eligible body over 4.5 m farther away. The nearest protected body cannot block a second candidate. The ordinary quarter-second policy does the work. A direct approach that skips the band, or has no spare room or eligible replacement, still waits for an off-camera opportunity or actual contact. Loose pieces with spare room use an 11 to 13.7 m return band and retain detail out to 15.5 m.
* [Fitted fibres and hems](../../../src/characters/anatomy/looseMaterial.ts) can finish settling on visible skeleton updates for 0.55 s after the last moving bone. Then the call stops. Sleeping draws leave the geometry and bone texture unchanged. There is no simulation of the absent minutes. Each free point stores its offset from the fit in 10 µm increments. The bone, damage slot, root, bundle order and strip angles must match on restoration. A changed or omitted fit cannot borrow another site's bend. Separation after rest also carries the point velocities. The shared pose check, detail switches and interior limit still apply.
* Dry folds keep a crease, damp motion and take less of a shake. The existing six drying steps reach full dryness at 89 s. Four local film clocks let one matching side and region regain motion for up to 34 s. The first dry contact shortens the burst without changing the count. Further contacts read the old film before refreshing it. The most recent site can carry at most two drops under the shared release budget. If the chain separates, that supply goes with it once. A pickup preserves the old drying time and mass. The transient free outfit fragments have their own life and budget.
* [Surface storage](../../../src/characters/anatomy/settledPaint.ts) reads the existing CPU copy of the 256 × 256 coverage and freshness layer. Sparse stains keep both bytes exactly. A saturated layer preserves the exact footprint with seven nonzero coverage values. Each 2 × 2 block shares a four-bit freshness value weighted by coverage. Age continues at four brightness levels per second. Further trips do not blur the edge again. The 32-layer atlas and normal upload allowance are unchanged. An old print waits behind active owners. A free slot or distant, low-priority sleeper can admit one waiting print a frame. The layer becomes visible only on its upload turn. In the pressure probe all 32 slots were busy. Releasing slot 24 restored the print there on the next frame and kept the other 31 clients.

## Falling objects and limits

The [contact check](../../../src/gore/restProps.ts) watches boards, structural fragments and breakable clutter. It needs a dynamic solid at least 1 kg, a bounding radius from 0.18 through 5 m, a nearby player and a closing face. It checks the normal velocity at the actual contact point, including spin. Merely overlapping a bounding box, standing still or receding supplies no wake. It shares the two-wake frame allowance and respects the heap, push and simulation limits. A sleeper that gave up its capsules cannot be struck this way.

An inert fragment and the woken dynamic parts use a private pair of collision group bits. Rapier handles the recoil and turn. Existing gameplay masks and the number of rigid bodies stay unchanged. A deliberate carry cancels that extra contact. Fire-bearing debris, breakables and structural chunks keep their trajectories because they can affect play. Those contacts transfer a bounded impulse to the chain only. The check consumes a mover after the first wake. A busy shower can miss a contact, particularly a fast thin piece between samples.

With no registered movers there are no new spatial searches. Up to 48 fragments are tracked. A pass reads at most 12 movers, runs six nearby searches and tests 24 shape pairs. The 72-fragment browser probe reached both search limits. In 28 batches of 72 passes the median was 0.026 ms per pass and the 95th percentile of batch means was 0.032 ms. This isolates the search with a non-consuming callback. It excludes the cost of waking a chain, physics and rendering. On the saturated test layer CPU packing took 0.125 ms and restoring into a cleared layer took 0.050 ms, medians of 16 batches after warmup.

Storage is demand-driven. An empty mark or bend needs no packed array. The close view used 32 KiB of paint, 852 bytes of points and 372 characters of fit identifiers. At the highest steady limits, 200 bodies and 64 pieces all needing saturated backups would take 8.25 MiB of paint. Up to 160 archived bodies at 12 KiB of points and 8,192 characters each add at most 4.38 MiB counting two bytes per character. These figures exclude JS object overhead, transient copies during a handoff, existing rig data and the existing 4 MiB atlas. Live separation can temporarily use 24 KiB of packed positions and velocities for one chain.

## Replay and checks

Use a private server. In a separate Studio checkout set `OP2_STUDIO` to its absolute path. The default game enables the changes. Use `aging6=0` for the earlier side. The global `gore6` and previous `aging4` switches still take precedence.

```sh
studio=${OP2_STUDIO:-$PWD}
mkdir -p "$studio/tools/out/.scratch"
out=$(mktemp -d "$studio/tools/out/.scratch/aging-replay-XXXXXXXX")
script=$PWD/tools/scripts/gore6-aging.mjs
(
  cd "$studio" || exit 1
  npm run anim -- list
  npm run anim -- sheet --port 58443 --url '/?map=range&ageCase=walk&fabric6=0' \
    --script "$script" --frames 70 --every 32 --out "$out/walk"
  node tools/shot.mjs --port 58443 --url '/?map=range&ageProof=1&ageCase=surface&fabric6=0' \
    --script "$script" --w 1280 --h 720 --dpr 1 --wait 0 --timeout 340 --quiet --out "$out/surface/final.png"
)
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/longRest.test.ts src/characters/anatomy/settledPaint.test.ts
```

The other Studio cases use `board` for 80 frames and `surface` for 94, both at 16 ms. The probe also accepts `baked`, `approach`, `pressure`, `quality` and `load`. The quality diagnostic compares the packed layer with the original uncompressed coverage at fixed lighting and pose. At camera heights 0.82, 2 and 4.2 m the largest channel errors were 28, 27 and 26 levels. Averaging coverage over 2 × 2 instead gave 54, 78 and 73. The finer edge also reduced the number of pixels differing by five or more levels at all three distances. It did not minimize total error at every distance.

The focused suite passed 29 checks under eight seeds. It includes 30, 60 and 120 Hz wake cases, a pooled actor reused before the next update, a baked piece lifted and released, stale requests, rewetting and the two-drop transfer. The broader run passed 332 tests across 28 suites including moving supports and destruction. TypeScript passed. These are local controlled tests. No multiplayer timing claim is made.
