# Along an ordinary blade cut

![The same three range cuts at the same tick, before on top and with fitted edges below](incisions.webp)

Each long cut keeps eight stations along its original line. The two lips fit independently to the exterior triangles. Loose ends receive their first impulse in order over 49 ms. A crossing or return can remove support for just part of the lip or the deeper lining. A return along the same line in reverse retains the damage. The roots move with their original bone weights. The existing puncture draw carries the new geometry.

The pictures show three of five nonlethal range cuts that acquired a lining. A sixth contact produced no eligible wound in either version. The line, damage, hit time and outcome come from existing gameplay. The surface fitter uses the original line on the collision rig. Around a bend or a gap it can miss a section or tuck the lining behind equipment. The close view draws up to two active cuts. Each line needs its current wound slot. The damage mask survives save, restore and adoption. An old slot losing its line also loses the fitted geometry.

Only ordinary edge imprints qualify. Untagged scripted marks, stabs, head sections and other materials keep the original path. The release controls are `tissue4=0` and `gore4=0`. [Checks](../../../src/characters/anatomy/incision.test.ts) cover timing, crossings, hidden parts, undoing a pose bake, and random draws. A passing cut is an authored deformation. Its two sides never create independent physics bodies.
