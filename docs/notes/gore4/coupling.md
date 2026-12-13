# Two openings in the same sheet

Two contacts 30 mm apart can leave the same amount of material and a different set of connections. In the flat test patch, a second contact one 120 Hz step later finds the first edge travelling with it. Both rims move together. After half a second, the first edge has settled. Repeating the second contact now parts the two facing spokes. Both deeper layers and the outer edges remain attached.

The closest compatible opening can wake up and move again. The solver checks the bone, surface direction, spacing along the average normal and the original region. This keeps opposing faces and stacked clothing apart. Only the struck cell accumulates another contact. A nearby cell can lose support without taking a second hit.

Three pairs of constraints connect the two outer rims and three link the backing. Each side contributes a displacement in metres from its own moving frame. The middle connection carries the strongest load. A broken spoke stops transmitting it. At the instant of contact we compare tensile strain with the remaining support in that layer. Subsequent relaxation steps transmit motion and cannot invent new breaks. When an opening grows, the existing velocity and displacement keep their physical scale.

Only the active pair exchanges motion. Other sites keep their previous breaks. The two patches share a 120 Hz clock. Hidden surfaces can defer work until a contact needs their state again. The vertex shader reads each mask from the spare fourth component of the axis and blends the common motion once. This change adds no draw, collider, texture allocation or wire field.

[Regression tests](../../../src/characters/anatomy/tissueCoupling.test.ts) compare contact timing, angle, interruption, backing, save and restore, culling, uneven drawing, third-site replacement and the upload boundary. The dimensions in the tests are game units for an authored response.
