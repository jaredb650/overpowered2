# A thinning strand at the edge of a moving pool

The mass leaves the [wet drawer](reservoir.md) in 19 drops. Follow the upper end of each one. The drawer carries the wide base around the edge, the centre thins and the narrow end retracts into the descending drop. The smaller beads part sooner.

![The film at the edge, the extended neck and the fall to the shelf below](rim.webp)

## What moves

The [profile](../../../src/fx/rimFilm.ts) keeps the actual exit cell in local coordinates. It reads the box pose before the next pool update, even if the support moves without a rigid body. The strand turns around the outside of the bevel. Its peak extension survives a reversal. It loses the attachment on a hard disturbance, a removed or resized support, a recycled dose, a missing fluid field, a motion through the edge, or 76 mm of lip travel. A small drop can pull free earlier. Every attachment expires by 200 ms.

The [flight](../../../src/fx/liquidFlight.ts) owns the entire amount as soon as the pool pays for it. The 13 existing pairs form the front, tail and cap. The front follows the checked path and is the only part that can land. The tail does not perform a second collision search or pay for another mark. Small intervening geometry can clip that short section. A detached support, wet tyre, or ordinary flight retains its original shape. Only detailed death pools can start this effect. Use `rim6=0` for the previous profile, or turn off `reservoir6` to bypass the moving death pool as well.

## What matched

Both Range runs matched on all 302 updates, including the body, the drawer, all 19 deposits, per-frame balances, ray and random counts. Of 2.01819 units, 1.67980 reached the lower shelf. All 233 flight strips used 13 pairs each. In 151 of those the rear was still drawing away from the edge. The longest difference at the rear measured 75.4 mm. The derived centre of the first pair agreed within 1.4e-17 m. All 38 early attachment samples agreed with the independently reconstructed moving edge within 0.001 mm. The largest balance error was 2.7e-15 units.

The [tests](../../../src/fx/rimFilm.test.ts) check moving, removed, disabled and recycled supports, stretching through reversal and a midair pressure event at 30, 60 and 120 Hz. The first reversal test caught a 0.11 mm increase in the neck. Retaining the longest sampled profile fixed that. All 326 scoped tests passed.

To replay use the [drawer setup](reservoir.md#replay) with `tools/scripts/gore6-rim.mjs`, 179 frames at 16 ms, 1280 × 720, a fresh `RESERVOIR_LOG` and an additional `RIM_LOG` path for the measured sections. It advances 1.92 seconds before the close view. The saved clip plays those 179 frames at 60 fps. The main checkout holds both logs and the film under `tools/out/gore6-1216/rim`.
