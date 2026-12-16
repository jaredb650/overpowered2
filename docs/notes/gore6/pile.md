# A landing or a miss

![The upper body lands, misses, catches a forearm and rolls across a second body](pile.webp)

A fast body used to wake the nearest sleeper as soon as the centre of the part losing the most momentum entered a padded box. Airborne movement, a joint reaching its limit or the other side of a narrow wall could all look like a landing. In particular, sliding off one arm and lifting cleanly looked the same.

## Where the force goes

The box is now a cheap reason to check contact. The [query](../../../src/gore/heapContact.ts) asks the solver about the two parts that changed momentum most. A significant normal impulse on a resting capsule wins. If the body is still travelling, it instead looks ahead by at most one step or 1/30 second, whichever is shorter. A world surface, loose part or other body can shield the sleeper. A sensor cannot. The incoming speed at the point of contact must exceed the scaled 1.6 m/s threshold. A projected meeting lets the two moving bodies share the next collision.

The [mess manager](../../../src/gore/mess.ts) checks which body owns that exact capsule even if it has gone into the distant batch. Pins, sinking bodies, revivable characters, skipped physics frames, the two-wake allowance and existing simulation headroom all apply. Extra work across the heap stops at 12 neighbour queries, 24 manifold reads and eight sweeps per frame. A fast spin without enough translation, a glancing strike away from the two tested parts, a missed broad box or the budget can leave a sleeper still. The rest of the pile can continue to bear weight through its fixed colliders. No extra impulse is applied.

## Matched controls

The [Range take](../../../tools/scripts/gore6-bearing.mjs) uses a marked lower trooper frozen through the ordinary body manager. The upper rig moves freely under physics. Each row was repeated with only `pile6=0` changed. Ticks start at zero and represent 1/120 s. Travel measures the world position of a fixed chest landmark. Local deformation can continue while the skeleton remains stationary.

| Motion | Earlier wake | Current wake | Travel now |
| --- | ---: | ---: | ---: |
| Roll off shoulder | 9 | 12 | 49.9 mm |
| Roll across chest | 13 | 15 | 97.9 mm |
| Clear the shoulder | 1 | None | 0 mm |
| Lift at tick 82 | 83 | None | 0 mm |
| Catch an arm on release at 82 | 83 | 83 | 13.5 mm |

The two full collisions first pressed the lower tissue at ticks 14 and 16. The last case produced a genuine contact on part 10 from part 11. It kept the same two poses throughout the matched run. The lift and miss formerly moved the chest by 13.4 mm each.

The miss also found a pool starting two ticks earlier. Creating its first track and choosing its cue delay originally used two shared random draws. With `continuity6` active, these now come from the field and the cue uses the local audio stream. All 528 paired ticks matched in shared draw counts after that change. Every saved pose and the sampled images matched the earlier film on each side of the pool timing fix. Different collisions can still lead to different later outcomes.

## Replay

The saved five-second film runs at half speed. The local handoff includes `pile/pairs.sh`, `pile/pairs-settle.sh`, `pile/analyse.py`, `pile/encode.py` and compressed traces. Use the two scripts with the same fresh frames directory, private server and handoff. Either the control or `support6=0` restores the box check. The master switch also restores the earlier pool timing draws.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=3 src/gore/heapContact.test.ts src/gore/mess.test.ts src/gore/landing.test.ts src/gore/surfaceBlood.test.ts
```
