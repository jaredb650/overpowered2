# Checkpoint 2 · Staying on the supporting foot

OP2 already checks whether a step fits, phases the swing and turns an extra hit into a counterstep. The existing drive measured its balance from the two ankle positions. Those positions include the foot that has left the floor. The rear boot could also lift once the animation of the first step finished, even if the surface underneath was gone.

## Changes

- The ordinary physical drive reads the upward impulse and patch position below each sole while adjusting to a hit. It uses the last solver timestep, rejects walls, sensors and self contacts, and shifts the balance point a bounded distance toward the supported boot. A separate signal tells the moving animator which knee is actually carrying weight. There is no second balance controller.
- An initial standing catch can test the present physical surface instead of a stale navigation height. A trailing step waits for the lead boot to take load. When the lead foot misses, the pelvis sinks back over the supporting knee and the missed foot can replant nearer the other. The search tests the sole, toe, heel and outside edge. One attempt, at most four positions. If a platform returns, the foot can go home.
- The pressure sampling stays off in ordinary undisturbed locomotion, for the separate experimental balancer, and for copies whose balance the network host controls. A purely animated character retains its original timing. There is no general path planner for arbitrary rubble, and no guarantee that a fallback foothold exists.

## Evidence

In a seeded 160-frame Range walk with three impacts the fraction of weight sent to the left knee was compared with an independent sum of floor impulses. The mean absolute error fell from 0.214 to 0.097. The stronger side disagreed in 25 of 115 eligible frames before and 12 of 116 after. This measures the controller's response in that replay. The ordinary two-hit standing catch still made its second step on frame 31.

The ledge trial starts on two temporary slabs. Its navigation height stays at the starting level. One tread drops away while the lead foot is airborne, then returns. The reference lifted the rear boot on frame 31 with zero upward load on the other. In the new run the rear boot remained loaded through every frame from 22 to 71. Both boots were taking weight again at frame 45, on the remaining surface. As the tread returned, the character stepped back out. All 435 tests across 25 focused files and the TypeScript check passed.

Reproduce with [gore6-balance.mjs](../../../tools/scripts/gore6-balance.mjs) in the Range. Use `BALANCE_TAKE=stand BALANCE_SUPPORT=1 BALANCE_LEDGE=1 BALANCE_BOOTS=1 BALANCE_RESTORE=1 FILM=1`. Compare `?recovery=0` with default. Use `?footLoad=0` to isolate this step over the [contacts checkpoint](contact.md).
