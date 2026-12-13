# What the next contact takes away

A stumbling Trooper reaches across a fresh spill on a ledge. His glove touches a moving panel, then slips off the ledge. When the panel rises, his print goes with it. These frames compare the same Test Range fixture with `transfer4=0` on the left and the default on the right.

![Two views of the same lifted panel. The right panel carries a palm and finger marks above the wet ledge.](transfer.webp)

The fixture calls the ordinary stumble and knockdown paths and moves a test panel beside a real support. Rapier supplies the contacts. In the enabled take, the left glove first took liquid from the top at game time 0.919 s. Its first loaded contact on the perpendicular panel came 352 ms later. The second panel press was 29 mm along the face. A 34 cm lift carried the marks up with the panel. With the panel omitted, a second take showed three narrow strokes as the hand slipped along the support. The fixture hides the HUD and viewmodel and uses a fixed player camera.

## Crossing a trail

The existing system lets boots and tires pick up from wet pools and body drags. Now another actor can lift a little from a fresh sole print. The first walker left three prints across the range. The second came down on the middle one, turned across the first path and left three fainter steps. The next step was dry. On the left, raising just the crossing contact 12 cm prevented the pickup. Both takes feed the same timed plants into the footfall API with no actor covering the floor.

![The first trail runs horizontally. Only the right take has a second trail leading away from the middle print.](transfer-boots.webp)

## Scope and limits

- `BloodField` reports growing pools, large stains, sheets, drags and substantial direct deposits. A repeated report of the same patch only adds transfer capacity for an increase in area. The primary boot and tire systems still use their original timed spill model. A transfer does not shrink or erase the donor artwork.
- The left glove, right glove and chest each carry a separate finite amount. Existing wound touches and newly clutched wounds can also wet a glove. A loaded contact paints a local region of the existing body atlas and any overlying front plate. The chest must present the same side to print again. No new wound, pose input or physics body is created.
- A fresh print stores only part of the spent wetness. Its maker cannot collect it. Another actor can lift it and leave a terminal trail. Secondary prints never enter the general splash, tire or slide pickup map. Gloves dry in at most 12 s. Direct boot carry lasts up to 18 s. Borrowed boot carry lasts up to four steps or four seconds. Visual marks age through the existing decal rings and floor tiles.
- The contact map holds 40 primary patches and 48 impressions. It tests oriented discs and short capsules within 36 mm of their plane. These regions approximate wet pixels. They can bridge a narrow coplanar gap. Static floors use world coordinates. Loaded marks on walls and rigid supports can follow up to 16 world colliders, including rotating doors. Replacing a collider or retiring a support loses its attached marks. A change to a collider's shape can shift a mark. Old impact decals and pools keep their original placement.
- Active humanoid ragdolls sample loaded contacts through 18 m, about every 29 ms inside 7 m and every 115 ms farther out. Up to 15 collider queries per frame inspect up to four world contact pairs each. At most six contact stamps are drawn per frame. A hand uses up to six existing atlas quads. A drag or chest press uses one. A short contact can be missed. A glove print follows the hand capsule and bone orientation, with approximate finger spacing. Standard separate hand capsules are required. Presentation is local and adds no network state.
- Disable this part with `transfer4=0` or the pass with `gore4=0`. No change to input, execution ownership or gameplay event times.

## Reproduction

The private handoff in `tools/out/gore4-1213/transfer/` contains the synchronized `panel.mp4`, close comparisons, a clocked probe and four traces. The video uses 57 samples per side at 32 ms spacing, with a short final hold. Studio and trace captures completed without browser errors. The range harness reported its warning about multiple Three.js imports. The tests also rotated a panel, moved a hand along with it, lifted its print onto another glove and carried it to the floor. Removing the panel removed its marks. All 104 tests across the seven focused suites passed.

Run the studio against the private feature port with `FEATURE` set to the feature checkout. Use a fresh output directory per take. Remove `door=1` to see the unobstructed slide. For the footprint comparison use `boots=1` with and without `raised=1`, five frames at 576 ms spacing.

```sh
npm run anim -- sheet --port 57641 --url '/?map=range&door=1&transfer4=1' \
  --script "$FEATURE/tools/scripts/gore4-transfer.mjs" --frames 57 --every 32 \
  --out tools/out/gore4-1213/transfer/panel-take
node tools/shot.mjs --port 57641 --url '/?map=range&door=1' --wait 0 \
  --script "$FEATURE/tools/out/gore4-1213/transfer/check.mjs"
cd "$FEATURE"
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/{wetContact,surfaceBlood,blood,tracks,handSupport}.test.ts src/render/{Decals,BloodMap}.test.ts
```
