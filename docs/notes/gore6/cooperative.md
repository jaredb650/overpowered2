# The guest sees the same wound through a roll

The guest fires once. The host drops the moving trooper into a roll and lands another hit while the trooper is down. Watch the elbow push against the tile, the step after recovery and the last contact on the forearm. That contact takes the hand. The last row shows a separate door test from the guest's side.

![Eight guest frames in reading order show the shot, fall, roll, recovery, forearm hit and settled body, then two wet tracks under the Office doors.](cooperative.webp)

The private handoff in `tools/out/gore6-1216/cooperative/` includes `guest.mp4` at 1280 × 720, 30 fps, 1×, silent. Frames 0–328 show the full encounter. Frames 329–383 show the door. The sheet uses output frames 26, 65, 100, 183, 262, 310, 329 and 367. The [encoder](../../../tools/scripts/gore6-cooperative-film.mjs) samples the nearest rendered picture. It repeated 16 of 384 output frames across the two takes. `guest.frames.json` lists the source game frame and elapsed milliseconds for each one.

## What both players saw

The [live test](../../../tools/scripts/gore6-cooperative.mjs) runs two browser pages on the game's private loopback transport. Both simulate and draw on their own clocks. The host clears the wave and steers one 110 HP trooper through the Office lobby. The guest follows from the player camera at 40° field of view with the normal viewmodel and a simulated fire press. The host uses three controlled game raycasts and the existing knockdown call timed to a snapshot. The capture reads the rendered canvas, without the HTML interface. No pose, ragdoll, health or camera data passes between the two pages through the script.

| Office encounter | Host | Guest |
| --- | ---: | ---: |
| Incoming wound calls | 4 | 4 |
| HP after the third hit | 61.75 | 61.75 |
| Requested roll time | 1.3 s | 1.3 s |
| Samples lying with roll time remaining | 78 | 78 |
| Chest displacement on the frame control returned | 1.7 mm | 0.8 mm |
| Chest travel on the floor plane after standing again | 0.93 m | 0.87 m |
| Peak shift down during balance recovery | 36 mm | 16 mm |
| Largest simulated material node offset before shading | 6.04 mm | 6.21 mm |
| Wet deposits during the take | 16 | 9 |
| Wound sites before hand separation and at rest | 5 | 5 |

The host registered four gameplay hits, including the guest's one accepted claim. The guest registered its own predicted hit, one answer after 42 ms and one confirmed host kill. The host alone received kill credit. Both recorded the third wound during the lying phase. Their chest orientations each spanned roughly 180° while rolling. On each screen, the last wound, the hand separation and the ragdoll started in that order on one game frame. The last six chest samples were stationary to 0.1 mm. The roll trajectories, [balance](balance.md), [material motion](joints.md) and local deposits can differ between screens.

For the door, both pages start with the same two local pools. The host opens the Office door through its normal request handler. The guest receives the door state and calculates [wet transfer](transfer.md) locally. Both recorded two pickups. The host recorded 17 presses and the guest 18. This checks the moving surface on both clients. It does not synchronize historical stains or individual droplets. Both Endless Humans pages had the execution feature and hand rig available. The game's co-op restriction returned false on both, so no execution was forced.

## Five problems the runs exposed

* **Moving skin.** The ordinary hit picture already used the guest's skin anchor. Cuts, openings and kills kept the host's world point. In an earlier probe during a roll the last guest wound and opening landed 509 mm from the guest's anchor. With the same trigger both received the local anchor exactly. Visuals now reconstruct it from the existing millimetre skin address. The scoring event still gets the transmitted point. The measurement uses the position carried by one bone. A triangle blended across bones can differ. An unposed spawn or missing skin keeps the original point.
* **Two players firing together.** With 115 ms of simulated lag on each page, both fired before either knew the other had hit. The host saw two wounds and the guest originally saw three. The guest had predicted survival and drew its own round again when the kill came before its answer. A guest now suppresses the extra wound only for one matching, live, unblocked prediction from that player. The recorded pair had two wounds each, one accepted claim, one answer in 262 ms and one kill credited to the guest. A different player, a 1 mm offset, different direction, a blocked prediction and two indistinguishable pending rounds retain the mark. Identical inputs within wire precision lack a claim ID on the kill itself. With multiple matches a duplicate visual remains possible. Hits, health and credit still follow the host.
* **Wound before separation.** The host announces a cut before its hit or death. The observer used to detach the hand with zero wound sites while the host already had two. A guest now pairs the direct skin cut with the same player's matching round in that reliable packet, including a cut at the far joint. Its damage model applies the wound before separating the piece. Both saw two sites in the hand probe. The shooter's own cut still arrives directly. Split packets, a missing cosmetic hit or an unseen actor use the independent cut path. In those cases the departing piece can miss a late mark.
* **A roll and a snapshot in the same frame.** A generic fall from the down flag could consume an already queued, due move. The original guest recorded zero roll time against the host's 1.3 s. A copy still on its feet now lets that move play on the same frame. The snapshot fallback remains for a missing move. A move that arrives after the fallback has already dropped the body cannot replay the fall.
* **Joining in progress.** A third browser joined after the hand came off. Health was held stable at 319 by stopping the fixture's bleed. The previous guest missed the cut across all 39 samples as motion-only updates kept interrupting the wait for the cut event. Each missing limb now retains its own 800 ms deadline on the host timeline. In the final run slot 2 saw the missing hand within 0.9 s of its first sample with health unchanged across all 30 samples. The snapshot recovers the missing part, without reconstructing past wounds or the original trajectory.

No packet layout changed. The new guest-only cut field is local to the damage model. Decisions about health, movement timing, limb loss, score and ownership remain on their existing paths. The probes cover local browser loopback and injected latency. They do not measure public Internet transport.

## Repeating the checks

Use an already running private loopback Vite server for the game checkout. Run these commands from that checkout. Set `STUDIO` to the checkout owning `tools/out`, `PORT` to the private port and `OUT` to a fresh handoff directory. Keep intermediate frames in scratch. The harness reloads the initial page to enter the lobby. Each take logged one cancelled local menu music request during navigation. All three co-op runs and the sampled WebGL contexts reported no errors.

```bash
scratch=$(mktemp -d "$STUDIO/tools/out/.scratch/cooperative-XXXXXXXX")
mkdir -p "$OUT"
for scene in motion door credit; do
  mkdir -p "$scratch/$scene"
  COOP6_CASE="$scene" COOP6_FILM=1 node tools/shot.mjs --port "$PORT" \
    --url '/?net=loop' --script tools/scripts/gore6-cooperative.mjs \
    --out "$scratch/$scene/host.png" --timeout 320 --quiet
done
node tools/scripts/gore6-cooperative-film.mjs "$OUT/guest.mp4" "$scratch/motion" "$scratch/door"
npx vitest run --no-fs-module-cache --maxWorkers=3 src/net/world src/net/lobby.test.ts \
  src/net/batch.test.ts src/net/loopback.test.ts src/enemies/damage.coop.test.ts
npm run typecheck
```

The saved `motion.json`, `door.json` and `credit.json` hold both views and the fresh-join samples. `diagnostics.json` records the earlier reproductions alongside the corresponding fixes. The final scoped run passed 613 tests in 46 suites and the TypeScript check.
