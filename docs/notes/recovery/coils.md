# Checkpoint 5 · Keeping slack in the intestine loops

The old field already coiled points at spawn. Differences in launch speed and the length constraints would then straighten the material. Once the brief curl had gone there was little to make it turn back on itself.

- [RopeBend](../../../src/gore/ropeBend.ts) records the distances between points two, four and six links apart. It varies the curvature, winding and tail length once per strand. As the near-field contact solver runs, these distances gently favor a curl. The strand can still stretch over a moving surface. The correction fades under tension or sustained floor support and yields to snags, fixed ends and collisions.
- For a torso opening the two seats are closer and inset. The emerging loop pays out over 0.23 s, swings and rests against the posed hip and thighs even before those legs have a physics body. Both seats can travel with their owner. Release, reanchoring and reuse clear the old character reference.
- The same material, mesh, eleven points, fourteen pooled strands and existing near/far budgets remain. More of the rounded profile survives the turns. Far strands keep a shaped start without the extra near-field constraint iterations. The `?coils=0` switch restores the older shape and path.

## Checks

The [curve tests](../../../src/gore/ropeContact.test.ts) drop nine strands, including four that pay out in flight. After three seconds, the greatest continuous heading change in the floor plane exceeds 270 degrees for eight of nine strands, up from four. This is a measure of curl, not a literal count of closed loops. All nine sleep, remain still for another second and keep clearance between distant turns. Results match at 30, 60 and 120 Hz. A separate test moves and turns an attached body, checks both seats and thigh clearance, then releases and reuses the slot. The nine affected suites passed 151 tests and TypeScript passed.

[Range captures](../../../tools/scripts/recovery-coils.mjs) compare `?coils=0` with the default, using `SKIP=1 W=1280 H=720`.

| Scene | Settings |
| --- | --- |
| Loose | `TAKE=loose N=85 SEED=7 TARGET=0,0.11,0.18 EYE=0,2.35,0.88 FOV=48 ROLL=0.76` |
| Attached | `TAKE=wound N=72 TARGET=0,0.76,0.09 EYE=0.50,0.04,1.14 FOV=43` |
| Separation | `TAKE=split N=126 TARGET=0.24,0.14,0.43 EYE=-0.75,1.1,1.04 FOV=48` |

The first scene isolates the field. The second and third use the game's wound and separation calls. `TAKE=stretch` moves two anchors apart and together, then pulls them apart far enough for a release. The existing moving surfaces and sampled contact shapes are approximations, especially during fast movement.
