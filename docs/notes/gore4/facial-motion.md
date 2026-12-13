# Motion at a fitted head opening

The earlier [fitted head material](cranial.md) already chose the shape of each section, socket, mouth and exit, and read local wear from the wound cells. All the soft tips on a head shared a single displacement. The close view now gives each soft strip and cord its own four moving rings. One ring stays buried. The rigid fragments retain their shape until wear removes material.

[FacialTrauma](../../../src/gore/facialTrauma.ts) supplies the local direction and the measured entry and exit. A later contact on a moving body can load an existing edge even when it opens nothing new. A direct release of a hanging piece tugs the nearby support. [The solver](../../../src/gore/cranialMotion.ts) adds these loads to the current velocities. Springs link neighbouring rings, and each link stays within 91% to 107% of its fitted length. The change in head velocity at each strip includes rotation during a fall. Both the ring and its shading turn with the new tangent. The original material coordinates stay fixed.

A crossing section can shorten a strip and remove its root. Surviving attachments carry their motion to the replacement wall when the fit matches. A distant body snapshot saves the remaining lengths for affected walls, up to 118 floats or 472 bytes plus identifiers and object overhead. Returning from a bake starts at gravitational rest, without replaying earlier contacts. Reuse, a scripted head replacement or removal of the original face drops the motion.

## Measured response

The [socket test](../../../src/gore/cranialMotion.test.ts) applies a 12 mm local sample to one tip of a stationary 35 mm deep socket. Values are displacement along the socket axis in millimetres. Negative values point inward.

| Elapsed | Loaded tip | Adjacent cord | Opposite soft tip |
| --- | ---: | ---: | ---: |
| 0 ms | 0 | 0 | 0 |
| 17 ms | −5.4 | −5.6 | −2.7 |
| 33 ms | −6.8 | −7.7 | −3.5 |
| 67 ms | −3.1 | −5.5 | −1.4 |
| 100 ms | +1.7 | −0.7 | +1.0 |

The tip had already reversed direction while the cord was still displaced inward. The 100 ms tip positions at 30 and 120 Hz agreed within 0.001 mm. A second [game path test](../../../src/gore/facialTrauma.test.ts) sends a later contact through a rotated corpse pose, followed by a distant mark in the same frame. The same socket moved over 2 mm in the requested direction and the pose stayed fixed. These checks measure mesh positions in the game modules. They do not measure frame rate or screen visibility.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/cranialMotion.test.ts src/gore/facialTrauma.test.ts
```

## Limits and controls

- The existing budget admits up to 16 faces inside 24 m. Motion runs inside 12 m. One fully occupied face has at most 81 moving strips. The solver uses up to eight substeps of at most 1/120 s, and sleeps after 1.2 s without motion or edits. A long gap, teleport or large pose discontinuity resets inertia.
- Up to eight contacts wait for an update. If more arrive, the first seven and the latest are kept. Samples older than 90 ms lose their impulse. Wear still comes from the existing wound cells.
- The strips reuse the existing meshes and draw calls. The test found no additional random draws. Their curves approximate the local material. They can intersect the floor, nearby geometry and each other. They have no independent collision bodies. Through channels keep their clear centre. The scripted split, jaw motion and larger flaps retain their existing solvers.
- Use `?tissue4=0` for the previous shared motion, `?anatomy4=0` to omit these fitted strips or `?gore4=0` for the overall comparison.
