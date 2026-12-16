# Two openings in the same sheet

Two contacts 30 mm apart can leave the same amount of material and a different set of connections. In the flat test patch, a second contact one 120 Hz step later finds the first edge travelling with it. Both rims move together. After half a second, the first edge has settled. Repeating the second contact now parts the two facing spokes. Both deeper layers and the outer edges remain attached.

The closest compatible opening can wake up and move again. The solver checks the bone, surface direction, spacing along the average normal and the original region. This keeps opposing faces and stacked clothing apart. Only the struck cell accumulates another contact. A nearby cell can lose support without taking a second hit.

Three pairs of constraints connect the two outer rims and three link the backing. Each side contributes a displacement in metres from its own moving frame. The middle connection carries the strongest load. A broken spoke stops transmitting it. At the instant of contact we compare tensile strain with the remaining support in that layer. Subsequent relaxation steps transmit motion and cannot invent new breaks. When an opening grows, the existing velocity and displacement keep their physical scale.

Only the active pair exchanges motion. Other sites keep their previous breaks. The two patches share a 120 Hz clock. Hidden surfaces can defer work until a contact needs their state again. The vertex shader reads each mask from the spare fourth component of the axis and blends the common motion once. This change adds no draw, collider, texture allocation or wire field.

[Regression tests](../../../src/characters/anatomy/tissueCoupling.test.ts) compare contact timing, angle, interruption, backing, save and restore, culling, uneven drawing, third-site replacement and the upload boundary. The dimensions in the tests are game units for an authored response.

## Visible material at the overlap

![Two nearby openings one frame apart and half a second apart](bridge.webp)

Both frames use the same two measured range points and outward normals on the chest. On the left the gap between contacts is one tick at 60 Hz, on the right it is 30 ticks. Both views are from the fifth draw following the second contact. This [controlled replay](../../../tools/scripts/gore4-pair.mjs) calls the character's surface response directly. It isolates timing from aim, movement, hit selection and the spray that can obscure the first few frames.

The two edges locate the waist of the opening. Both ends of the strip use roots fitted to the skin. The broad lip and the finer cord beneath it respond to separate links. When a link fails, its material recoils from the centre and both ends keep swinging. A hit on either side can move the strip. The fitting pass skips missing roots, steep bends, exhausted layers and a gap too wide or too narrow to support the strip. Only mutual neighbours within the six detailed openings get this geometry. Each pair adds up to 120 triangles to the existing draw.
