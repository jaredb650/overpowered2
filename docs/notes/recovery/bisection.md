# Sword bisections and ballistic head hits

## Sword cuts

On a steel cut, the game traces the vessel just in front of the vertebrae using the posed hips, spine, chest and lower part of the upper chest. A crossing gives each face a socket in the local coordinates of its own piece. A lengthwise cut close to the column opens the vessel along the seam. A stacked cut gets at most one pair from its surviving pieces. A neck cut, a slash that misses the column, a cosmetic line, a machine, a charred body and a vaporizing blade get no new jets.

The streams replace the generic stump emitters on those two faces. The original blade contact and seam timing stay in place. The katana opens both streams at the end of its hold. An instant claymore chop opens them on contact. A staged vertical cleave waits for the scene to release the halves. A hinged partial split keeps its existing belly fountain.

The primary pulse lasts 2.45 seconds of game time and the return lasts 1.55 seconds. Both use the shared twelve-stream pool, ray budget, pulse and landing code. The renderer receives an explicit diameter to keep the stream broad without sending the leading edge out too fast. The inverse bind matrix maps each socket and its axis onto the cavity bone at ragdoll handoff. The same pulse keeps running and the airborne portion continues under gravity. The vessel line and the selection of pieces by bounds are approximations. The opposite cut face does not block the flow.

## Rifle and shotgun head hits

The kill roll uses the weapon family and the number of head contacts at the decision. It can retain the actual fitted wound, open a partial head, or burst it. The killing hit and a later hit to a corpse use the same profiles. Prediction and replay still use the existing kill facts. No change to damage, armour, headshot credit, pellet tracing, execution timing or the network format.

| Example at the decision | Fitted wound | Partial | Burst |
| --- | ---: | ---: | ---: |
| Gimlet, 40 damage | 39.6% | 42.3% | 18.1% |
| Harrow, 60 damage | 27.1% | 45.3% | 27.6% |
| Awl, 180 damage | 9% | 33% | 58% |
| Mattock slug | 9% | 19% | 72% |
| Two shotgun pellets at 26 each | 20.4% | 38% | 41.6% |
| Four shotgun pellets at 26 each | 6% | 22% | 72% |

These are design probabilities for eligible, fitted enemies. A single pellet leaves a wound. The decision uses pellets already registered when the enemy dies or the corpse threshold is crossed. A blast that kills early does not wait for later pellets or reroll once resolved. An unfitted character converts a partial into a burst. A rifle can widen a long exit while keeping the entrance and a grazing contact small. The same fragment kit carries downrange for rifle hits and spreads laterally for buckshot. Flechettes, nonlethal ammunition and shell fragments keep their earlier behavior.

## Verification

The regression fixtures are in `src/gore/sliceInsides.test.ts`, `cleave.test.ts`, `spurt.test.ts`, `headBurstSwell.test.ts`, `wounds.test.ts` and `src/enemies/headshots.test.ts`. The Range footage uses controlled cuts and raycast head hits on a Trooper. Camera positions and random seeds are fixed per shot. The capture bypasses the swing animation and uses removal of protective head plates for head hits.
