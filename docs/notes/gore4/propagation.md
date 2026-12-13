# Propagation through an upright actor

The earlier response turned a shoulder, moved the hips on a slower spring and lowered a held prop. The animation-only flinch and the physics-led brace now share a travelling response. Add `&propagation4=0` to a range URL to compare. The family switches also disable it.

A new contact changes a local velocity, leaving all current poses intact. Twelve damped links carry pressure, lateral direction and forward motion. An arm or high torso contact starts in the shoulder. The forearm can lead it. The head and abdomen have separate inputs. A boot or leg starts at the knee and sends the motion up through the hips. The forearm, shoulder and knee change the bend plane in the existing limb solver. Part of the old trunk and hip movement now arrives through those links. The elbow opens, the wrist follows and the end of the rigid prop dips as the hands brake. Both hands solve against one shared target. The skeleton has no collarbone joint or independent cloth rig. The trailing motion here is the palm and carried prop.

## Measurements

The player camera in the range saw the stock 70 HP Trooper take a single chest hit and retain 45 HP in both runs. The input, direction, camera and start position matched. First contact points differed by 2 mm. Samples came from the game every 16 ms. The times below measure peak pressure in the animator's target. Physics, grip constraints, the original flinch and gait also move visible joints.

| Local shoulder | Ribs | Hips from above | Elbow | Wrist | Prop |
| --- | --- | --- | --- | --- | --- |
| 32 ms | 64 ms | 112 ms | 144 ms | 192 ms | 240 ms |

The left and right wrist positions differed from the previous response by up to 65 and 58 mm respectively. By 640 ms both were within 5 mm. A second range run gave the actor 900 HP and protected limb health for a burst. Both runs registered chest, head and head on ticks 0, 5 and 10 and finished at 775 HP. The second contact handed the body to ragdoll physics. The animator stopped advancing there. Later poses can change where a subsequent contact lands.

The isolated motion comparison uses two impacts 160 ms apart on each of three actors. From left to right the first contacts are chest, upper arm and lower leg. The Troopers show the target of the physics-led brace without a physics override. The Husk shows the animation-only path. The 1× comparison shows elbow opening and a later dip of the prop most clearly on the left and centre silhouettes. A first version shifted the shoulder socket, which the velocity probe could not restore. Solving the arm around its existing pivot and reducing the original arm swing kept bone lengths and the tested swing limit intact.

## Ownership and budget

The animation target changes no root transform, gameplay impulse, aim input, action time, damage rule or network event. A support plant owns its hand. A scripted pose, reload, shield, blade stance, keyed move, get-up, non-biped plan or non-stagger action excludes the new motion. The physics-led entry also excludes fire, shock and true damage. The plain flinch has no damage-kind argument. The existing sway simulation or a ragdoll can take over the visible response.

Each reacting animator allocates one fixed network on first use. There is no event queue, new random draw or per-tick allocation in the network. Pressure and each direction are bounded at 1.35. Integration uses steps up to 1/180 second. The network rests after 0.8 seconds from the latest hit. Reduced detail keeps the first reaction, skips free wrist rotation at the far level and spends skipped time on earlier impulses before accepting a fresh one. Velocity probes snapshot the links and restore them.

## Reproduce

Run the studio from the checkout containing the animation tools against a private range server in the feature checkout. Set `OP2_FEATURE` to its root and `PORT` to the private port. Use a fresh output directory per pass. For combat, set `PROP_PLAY=single` or `PROP_PLAY=burst` and optionally set `PROP_TRACE` to a fresh JSONL path. Without those variables the script isolates poses. The comparison clips resample 16 ms game frames at 60 fps at 1×. The local Chromium playback check counted one dropped frame in each short clip.

```sh
npm run anim -- sheet --port "$PORT" --url '/?map=range' --script "$OP2_FEATURE/tools/scripts/gore4-propagation.mjs" --frames 52 --every 16 --video --out "$OUT"
```

Run the checks from the feature checkout. The 154 passing tests include the two interrupted impulses, movement, 30–120 Hz, sustained volleys, support and grip ownership, a velocity probe compiled before the first contact, hidden time, reuse and script exclusions.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/animation/{propagation,flinch,gait,impact,sway,braced,fall,ik,postures,selfShot}.test.ts src/gore/{handSupport,stand,carry,ragdollFixes}.test.ts
```
