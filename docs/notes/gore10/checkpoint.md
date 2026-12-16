# Gore 10 · Following one drop

The three stills compare Gore 9 on the left with Gore 10 on the right. These are slowed, controlled experiments in the Range. The trigger sets up the surfaces, input and camera. The game calculates and draws the motion. The [Gore 9 checkpoint](../gore9/checkpoint.md) remains available with `?gore10=0` on this branch.

## Sheet to strands

![At 52 ms a fuller central web connects the two sides](sheet.webp)

On the two higher detail settings a measured sheet within five metres can [exchange momentum](../../../src/fx/filmTension.ts) across its surviving areas. Heavier strips support a wider film. The same points that determine perforation carry momentum on to the droplets. A captured edge, a severed join or a finished strip stops transmitting the load. This uses fixed material times up to 120 ms inside the game clock. It keeps the single sweep for skin contact. It can miss a thin interception along a curved sub-frame path.

In this sample the film exchanged momentum across 44 joins over its lifetime. The largest tip separation between versions at 107 ms was 79.8 mm. Both handed off twelve drops. A separate test found matching endpoints on one 96 ms step and twelve 8 ms steps.

## Wall to underside to tray

![A joined pair stretches into a neck while the support moves](pendant.webp)

[Hanging drops](../../../src/fx/pendant.ts) can collect on a downward-facing surface or round a thin box edge if the return probe finds its underside. A matching contact can join a hanging bulb. As the support moves the neck leans, the tip inherits the anchor velocity and a heavy dose can leave in two releases. A later pressure wave can release it early. The detachment sweep checks a newly inserted obstruction. Movement before that sweep is approximate.

Four upward hits made three bulbs, one merge and five releases. All five landed on the lower tray. A separate two-hit case pooled the full load at 10, 30 and 120 Hz. Six slots share the existing surface and flight budgets. Older, smaller or unsupported contacts can still end as a stain.

## Landing on an existing pool

![Two measured droplets leave the raised edge of the incoming wave](crown.webp)

The [front](../../../src/fx/poolCrown.ts) starts at a wet cell on the same support. Sixteen directions check how far material can move on the existing field. The centre loses material to a radial wave. Up to two new swept droplets are deducted from the incoming supply first. Each is below the threshold for another crown. This sample showed one crown and three landings. Dry gaps, slower contacts and unavailable field detail take the existing path.

## Verification and limits

- The 780 matching samples at 1280 × 720 held the same starting amounts, with maximum absolute accounting error below 2 × 10⁻¹⁵. This tracks the finite supply, excluding purely visual spray. The tests check the existing limit of six support queries per step, including up to two shape surveys.
- The focused FX and contact run passed 363 tests. The three comparisons used the same particle buffers, no additional draw calls for the new geometry, and no browser errors. The airborne calculation, ledge checks and contact grid still take CPU time.
- [Range trigger](../../../tools/scripts/gore10-fluid.mjs) accepts `TEN_TAKE=sheet`, `TEN_TAKE=pendant` or `TEN_TAKE=crown`. Use `tools/shot.mjs` at `/?map=range&noLamp=1` on a private Vite port. For Animation Studio use `OP2_SHEET=1`. Compare each part separately with `tension10=0`, `hang10=0` or `crown10=0`.
- The field, supporting surfaces, shader film and analytic flights are different approximations. This does not model a continuous 3D fluid volume, arbitrary capillary flow or unlimited persistence.
