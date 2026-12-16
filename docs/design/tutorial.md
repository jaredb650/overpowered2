# Meridian contractor qualification

Choose **Singleplayer → Training**. A new contractor wakes in the print hall of Meridian, a Bureau port above the city. Follow the blue route, listen to the Council and try the action on the card. Yellow stripes mark takeoff or slide points. The white door behind the starting position leaves the course. Training has a first-visit recommendation and remains optional.

The course has 80 drills across 14 chapters. The opening run connects consecutive obstacles on foot. Transfers take the player to more distant stations and supply each lesson's kit. The motor pool and Frame exercises carry the same machine between related steps. The final test overlooks the destructible district and returns the contractor to the print hall.

## Route

| Chapter | Practice |
| --- | --- |
| Intake | Look, move, follow markers and find the exit |
| Free running | Crouch, vault, slide, mantle, double jump, dash and wall run |
| Vertical access | Climb and kick off a wall, slam, rocket jump, use a Jump Jet, hang, climb a mast and grapple |
| Impact | Springboard, plunge, kick, roundhouse, sweep, knee, tackle, air kick and dash kick |
| Blades | Draw, guard, parry, Dash Slash, Claymore and energy blade |
| The Gallery | Steady aim, shoot, reload, change weapons, compare ammunition and fit an upgrade at a supply pod |
| Field kit | Throw, heal and collect armour |
| Neural link | Sonar, Thermal, Blink, Focus and Gun Kata |
| Custody | Break a patrol, question, release, capture for extraction and perform a finisher |
| Live exercise | Clear a patrol, use a tripod and dismount |
| Motor pool | Jackal, Nomad, Razor, Bastion, Aegis and Viper, including seat changes and special actions |
| Flight deck | Kestrel, Valkyrie, Harrier, Warthog, Hornet, Raptor and Lancer |
| Distraint IV | Board, boost, stomp, strike, use both arms, launch a pod, deploy countermeasures and park |
| Clearance | Designate air support, watch the district test and leave through the white door |

## Progress and practice

Pause for **Course index**, **Field manual & trials**, **Skip this drill** or **Retry this drill**. The index supports mouse, keyboard and section jumps. Selecting a drill starts it with the required equipment and actors. A skip leaves its completion box empty. The card uses live input labels, adds a tip after 12 seconds or a retry, and shows contextual help during multi-step actions. Dialogue can expire if the player moves on quickly. Progress never waits for a line to finish.

The browser record `op2.meridian.v1` holds the current drill ID and completed IDs. Unknown IDs are ignored. Leaving through the final door clears the resume point and keeps the completion marks. With storage disabled, the record lasts for the page session. `op2.retraining.v1` still records that the player has seen Training.

The manual builds trials from the game's weapon, chip, implant, perk, power-up, support and Frame catalogues, including the saved Garage design. Trials leave the course bookmark intact. Choose **Return to course** to resume. Reading cards cover maker sets, supplies, enemy types, other modes, co-op and PvP, and link to relevant solo exercises.

## Reliability

- Every drill is a mission checkpoint. A cold entry supplies its own kit and starting state, including a questioned witness for release, a partial magazine for reload and a seat for exercises that start aboard.
- Actor ownership includes the pooled enemy's current UID. A dead, downed, invalid or prematurely cuffed witness is replaced at the current step. An active extraction has a 24 second grace period. Late events from a previous actor cannot pass a new drill.
- The instructor restocks missing kit, restores consumables and replaces lost vehicles. Missed jumps and out-of-bounds attempts reset locally. A manual retry rebuilds the checkpoint.
- The map uses collision-free decoration on traversal surfaces and an open roof over the custody yard. Each drill has a tested spawn surface. Keep the air path above prisoners clear.

## Maintenance

| Source | Responsibility |
| --- | --- |
| `src/campaign/meridian/course.ts` | Ordered drills, bindings, kit, markers and tips |
| `src/campaign/missions/retraining.ts` and `retraining.lines.ts` | Checkpoints, radio cues and Council script |
| `src/campaign/retraining.ts` | Entry, action checks, transfers, restocking and exits |
| `src/campaign/meridian/subjects.ts` and `fleet.ts` | Actor recovery, vehicle and Frame state |
| `src/campaign/meridian/panel.ts`, `meridian.css` and `manual.ts` | HUD, navigation, practice and local progress |
| `src/world/map/annex/` | Port geometry, landing marks, skyline and destructible town |
| `public/audio/voice/` | Council recordings under `mission.council.meridian.*` and their manifest entries |

Run the tests and a browser exercise from the repository root. Use a private port and a fresh scratch directory for each run.

```sh
npx vitest run --no-fs-module-cache src/campaign/meridian src/campaign/missions/retraining.test.ts src/world/map/annex
scratch=$(mktemp -d tools/out/.scratch/meridian-XXXXXXXX)
node tools/shot.mjs --port 5267 --url '/?contract=retraining&autostart=1&dev=0' \
  --script tools/scripts/retraining-run.mjs --timeout 600 --out "$scratch/course.png"
```

The browser script uses simulated inputs, scripted positioning, direct purchases and deliberate damage. It exercises the running game, kills witnesses at several stages, attempts premature extraction and reads the final saved record. Check the result for browser errors, failed recoveries and missed transitions. Set `ROWS=custody,fleet` to run selected groups. The other groups are `movement`, `combat` and `finale`. Follow the repository cleanup procedure after the run.
