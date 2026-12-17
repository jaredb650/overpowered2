# Sword bisections and ballistic head hits

## Sword cuts

On a steel cut, the game traces the vessel just in front of the vertebrae using the posed hips, spine, chest and lower part of the upper chest. A crossing gives each face a socket in the local coordinates of its own piece. A lengthwise cut close to the column opens the vessel along the seam. A stacked cut gets at most one pair from its surviving pieces. A neck cut, a slash that misses the column, a cosmetic line, a machine, a charred body and a vaporizing blade get no new jets.

The streams replace the generic stump emitters on those two faces. The original blade contact and seam timing stay in place. The katana opens both streams at the end of its hold. An instant claymore chop opens them on contact. A staged vertical cleave waits for the scene to release the halves. A hinged partial split keeps its existing belly fountain.

The primary pulse lasts 2.45 seconds of game time and the return lasts 1.55 seconds. Both use the shared twelve-stream pool, ray budget, pulse and landing code. The renderer receives an explicit diameter to keep the stream broad without sending the leading edge out too fast. The inverse bind matrix maps each socket and its axis onto the cavity bone at ragdoll handoff. The same pulse keeps running and the airborne portion continues under gravity. The vessel line and the selection of pieces by bounds are approximations. The opposite cut face does not block the flow.

## Rifle and shotgun head hits

The roll uses weapon family, damage and the number of head contacts when a killing hit or corpse damage crosses its threshold. The wound result keeps any existing entrance, exit and break. The partial result now normally keeps the original head and neck on the ragdoll. The burst removes the head. Damage, armour, headshot credit, pellet tracing, execution timing and the network format are unchanged.

| Example at the decision | Wound | Partial | Burst |
| --- | ---: | ---: | ---: |
| Gimlet, 40 damage | 29.1% | 65.3% | 5.6% |
| Harrow, 60 damage | 18.6% | 72.3% | 9.1% |
| Awl, 180 damage | 9% | 72% | 19% |
| Mattock slug | 9% | 58% | 33% |
| Two shotgun pellets at 26 each | 20.2% | 68.6% | 11.2% |
| Four shotgun pellets at 26 each | 9% | 67% | 24% |

These are design probabilities for eligible, fitted enemies. A single pellet leaves a wound. A blast that kills early does not wait for later pellets or reroll once resolved. Rigs without a partial model keep a wound on a partial roll for these rounds. Flechettes, nonlethal ammunition and shell fragments keep their earlier behavior.

A partial uses the track in head coordinates to open the crown, break out a temple or scoop a wider section toward a shotgun impact. It replaces the first pending skull section before the shell is thrown. A low mouth strike can leave the jaw hanging on one side or break it loose while preserving the crown. A cut that destroys a socket releases the loose eye when the volley is complete. Later hits can open another section within the existing three-cut budget. The existing generic partial model remains available for unsupported surfaces, disabled anatomy and other damage types.

## Verification

The regression fixtures are in `src/gore/sliceInsides.test.ts`, `cleave.test.ts`, `spurt.test.ts`, `headBurstSwell.test.ts`, `wounds.test.ts`, `facialTrauma.test.ts` and `src/enemies/headshots.test.ts`. The Range footage uses controlled cuts and raycast head hits on a Trooper. Camera positions and random seeds are fixed per shot. The capture bypasses the swing animation and uses removal of protective head plates for head hits.
