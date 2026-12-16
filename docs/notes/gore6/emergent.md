# A loose plate in a crowd

The same battered chest plate catches on the Brute's glove, folds back against the torso and breaks free. A passing Husk clips the plate with its head and arm. The lower corner lands in a spill, carries a dark patch and leaves three progressively fainter wipes. The next time a board slides into a resting plate it can set it moving again.

![The marked plate opens, catches on the passing Husk and slides through a spill. The last row shows a plywood collision, a loose arm guard and a tumbling helmet.](emergent.webp)

## What changes the path

The ordinary break and shatter decision still comes first. A surviving stock chest, back or belly plate needs two previous buckles. A Brute sleeve or helmet needs one. Bosses, scripted actors, dress pieces, shards and execution releases keep their previous paths. The equipment has already left the hit rig. No new rigid body, damage, aim query, random draw or reciprocal force on the person or prop is involved.

* The stud follows its wearer in both position and rotation. A swinging edge can check against the arm, a neighbour, a rail or a door. Contact pressure acts on both swing axes. Earlier dents, acceleration and resistance all spend the remaining fastening strength. A snag can load it before it tears. Another nearby hit on the wearer can part it early.
* The released piece keeps the motion of the mounting point and the swing. A helmet starts free with the original sampled spin, a fraction of the throw and the wearer's velocity. Its rounded envelope lets it roll. A loose panel responds to the velocity at the point of contact, including a hand moving on a stationary character. A later hit on an actor beside a loose edge can wake it. It cannot intercept that hit.
* A corner hanging off a ledge can tip the piece over. Settled pieces follow a moving support in its local frame. They keep the last measured velocity when the support tips, accelerates away or disappears. A moving prop or limb can dislodge them first.
* A single wet pickup spends at most 0.66 from the shared film and carries 80% of the debit. The visible patch fits a triangle of the deformed mesh. The same side of the collision envelope must touch a real receiver outside the source to print. Successive deposits on one surface require 9 cm of relative displacement. The plate can leave at most three marks. Each secondary impression receives at most 63% of its debit and obeys the film generation limit.

## Measured replays

The [Range script](../../../tools/scripts/gore6-emergent.mjs) runs normal input at 60 Hz. It stages the encounter by placing a spill and giving a newly placed Husk one lateral push. Close views use a second render after the game frame. These are controlled demonstrations. The script does not steer the gear or measure how often this happens in play.

| Replay | Recorded result |
| --- | --- |
| Same wide shot, earlier and current | The panel broke on frame 43 in both. The earlier fastening released on 105. The current one caught on the glove on 46 and released on 63. Hit points, the intact roll, actor positions, foot poses and health matched across all 138 frames. |
| Passing Husk | The head, upper arm, forearm and hand made contact on frames 70 to 78. The first closing speed was 9.68 m/s. The Brute kept 260 health and the Husk 50. |
| Wet and dry | The two paths coincided through frame 81. The wet edge printed on 88, 92 and 95. The final resting positions differed by 0.509 m. |
| Follow-up | An ordinary hit on frame 53 set the panel free ten frames sooner. The exposed wearer took the original 25 damage. |
| Plywood | A plate settled on 119, met the moving board on 126 at 8.56 m/s and travelled another 2.61 m. Board positions matched the earlier run on every common frame. |
| Removable test platform | The plate followed 45 frames of translation and yaw, kept its horizontal velocity on removal at 164 and struck the floor at 172. |

The local handoff under `tools/out/gore6-1216/emergent/` includes the clean `gear.mp4` showing the player view at speed, the plate at one third speed and the board, sleeve and helmet at half speed. `comparison.mp4` pairs the earlier result on the left with the new one on the right, first from matching cameras and then tracking each panel. `player.mp4` keeps just the game camera. `support.mp4` uses the separate artificial platform. The films are silent. `studio.webp` includes the normal HUD. The `source/` folder holds capture, assembly and comparison scripts. `data/checks.json` records the assertions and timings alongside raw frame tracks.

## Cost and limits

The 48 debris slots allow four of these pieces within 16 m and a lifetime of 2.75 seconds. Sleeves and domes may use only the first two. Lowest quality or a starved renderer restricts detail to those two within 7 m. Remaining eligible chest, back and belly pieces use the previous swing. Resting pieces follow their support every update and check for disturbances about every 44 ms.

Each detailed probe can inspect 24 broad-phase entries, test six world shapes and up to four capsules each on the wearer and the nearest two other live actors. Three linear casts are shared between fast contacts. The strongest side and floor contacts survive. A box around a curved panel, a ball around a helmet and the first 17 rig segments approximate the geometry. Thin edges, rapid rotation or contacts beyond these limits can be missed. A one-time stain fit inspects at most 2,048 triangles.

In local Chromium four simultaneous contact readers at the busiest of three sampled poses took 0.093 ms median and 0.100 ms p95. Each sample averaged 40 repetitions on that pose, with 48 timed samples after eight warmups. This measures just the queries, excluding rendering, shell response and stain fitting. No Mac or network performance measurement was made.

All 171 focused tests passed, including 20 new cases covering 30, 60 and 120 Hz, a post, a moving door, fast limbs, a pooled rig, both renderer fallbacks, support loss and wet transfer. TypeScript passed. Four paired audits with the feature on and off reproduced every random draw and caller on the break tick. Launch consumed nine draws in each run. Debris updates consumed zero. Audio timing before the break changed the roll between separately paced captures, so the player and plywood pairs compare outcomes and positions. Both pairs in the comparison film also matched the roll.

## Replay controls

Use a private Range server. Set `GAME` to the game checkout and `SCRATCH` to a fresh capture folder. Run this from the checkout with the shot tool.

```sh
PIECE=relay VIEW=follow N=155 PROFILE=1 WRITE=1 node tools/shot.mjs \
  --port 58444 --url '/?map=range' --w 1344 --h 756 --dpr 1 --wait 600 \
  --timeout 360 --script "$GAME/tools/scripts/gore6-emergent.mjs" --out "$SCRATCH/relay/end.png"
```

Use `VIEW=fp` for the game camera, `VIEW=wide` for a shared camera path or `PIECE=crowd` to omit the spill. Add `&emergent6=0` for the earlier fastening or `&emergent4=0` for the ordinary throw. With detailed motion active, `&transfer6=0` restores the old fixed-floor wet check and two wipes. `&transfer4=0` disables wet pickup.
