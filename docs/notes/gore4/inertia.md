# Loose organ motion

The lung, liver, heart and stomach keep their original tumbling bodies, vertical squash and settling time. [Two springs per piece](../../../src/gore/organInertia.ts) now let the ends move independently. The narrow end of the liver follows its thicker end through a stop. During a roll the ends trail in opposite directions. At rest, the upper end sags farther. A nearby landing sends a pulse away from the impact. A kick or loss of support carries the current shape into motion again.

The [membrane](../../../src/gore/membrane.ts) stays fixed to the surface. Each end bends away from a fixed middle section. As the long axis compresses, the cross-section widens by the inverse square root of the local axial stretch. This preserves volume in the continuous deformation. The shader also turns the normals with the changing surface. Only the visible mesh bends. Contacts, attachment points and the moon shadow still use the original rigid pose or instance matrix. A tip can cross the floor during a hard stop.

The four pools hold at most 92 pieces. Two four-float instance attributes use 2,944 bytes in total. Each moving end takes at most four spring steps per update. Settled pieces stop writing offsets until disturbed. There are no extra draws, bodies or contact queries. Use `?viscera4=0` to disable both this motion and the membrane pass.

[Focused tests](../../../src/gore/organInertia.test.ts) compare 225 ticks of a Rapier fall, rest, nearby impact and kick with the switch on and off. The rigid poses, instance matrices and random draw counts matched. A CPU evaluation of the vertex map on all four meshes kept signed volume within 1% during repeated reversals. Separate checks cover motion at 30, 60 and 120 Hz, sleep, wake and slot reuse.
