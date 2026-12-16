# When one body rests on another

The [two-sided landing](bearing.md) supplies a first impulse. With no further force the material springs back, even if the character underneath is still carrying weight. This pass follows up to two loaded pairs. The solver supplies the current pressure, the position on the lower surface and the direction of sliding. The same tissue springs now hold their compression and release when the weight comes off.

![A second Trooper lands and is pushed clear. Two close views show a jacket compress and spring back.](weight.webp)

The five-second film at `tools/out/gore6-1216/weight/weight.mp4` follows three [Range takes](../../../tools/scripts/gore6-bearing.mjs) at half speed without added sound. The opening and first close-up share one simulation setup. At tick 82 the recording gives the upper ragdoll a controlled lateral shove. In the last shot gravity alone rolls the character away. The lower skeleton stays asleep under load. The existing heap manager wakes it at tick 83 in both takes, as the upper character leaves. The moving shoulder can hide the contact.

| Take | Continued pressure samples | Final loaded tick | Median peak, press alone / with weight | Peak 133 ms after last load |
| --- | ---: | ---: | ---: | ---: |
| Shove, wide and close | 75 | 81 | 0 / 8.05 mm | 0.87 mm |
| Roll | 27 | 41 | 0.61 / 8.20 mm | 1.55 mm |

Each peak is the largest displacement within the lower torso grid on that tick. Medians use the last 21 ticks ending at release. With and without `weight6=0`, all 360 samples matched on both skeletons, count of openings, sleep and active states, shared draw count and the initial collisions. Every sustained load had a positive impulse on the actual pair. The largest total across all landing checks was nine reads in one tick. Both playback rates decoded 300 frames without dropping any in local Chromium.

## Limits and cost

- A [support sample](../../../src/gore/landing.ts) uses one of the 40 existing reads. New landings take priority. A body can carry one continuing contact. It starts only after a measured two-sided load reached an existing injury system. The top half must still be simulated. Two baked or stationary figures do not keep a simulation alive.
- The load follows the current point on the actual capsule. Continuous pressure is filtered over 24 ms. With no force on the pair, the next sample supplies none. More than 55 ms without an accepted sample, an invalidated shape, a deactivated upper body or a quality reduction ends tracking. Distance is capped at 8 m. Detail levels below two or a starved renderer skip the follow-up.
- A [footprint](../../../src/characters/anatomy/volumeContact.ts) consumes up to 560 bytes of weights on a loaded body. Each sample acts over its measured interval, capped at 50 ms. The fixed 120 Hz pressure and shear solver applies it to the same connected material. Applying everything once per rendered frame made compression differ by 26% in a steady-load trial. The current 30, 60 and 120 Hz tests agree within 3%. An interrupted sample is never restored after separation or taken from an old saved body.

The handoff has `pairs.sh`, `analyse.py`, `encode.py` and the compressed traces. The independent control keeps the first response. Use `bearing6=0` for the earlier one-sided response, or `landing6=0` for no secondary deformation. Run `npx vitest run --no-fs-module-cache src/gore/landing.test.ts src/characters/anatomy/volumeField.test.ts` for the physics and material checks.
